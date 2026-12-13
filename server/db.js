// Persistent storage (SQLite via Node's built-in node:sqlite - no native build step).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DEFAULT_MOD_PERMS, MOD_PERMS } from '../shared/constants.js';

export class Store {
  constructor(file) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        level INTEGER NOT NULL DEFAULT 1,
        xp INTEGER NOT NULL DEFAULT 0,
        bolts INTEGER NOT NULL DEFAULT 0,
        color TEXT NOT NULL DEFAULT '#2b2b30',
        owned TEXT NOT NULL DEFAULT '[]',
        equipped TEXT NOT NULL DEFAULT '{}',
        settings TEXT NOT NULL DEFAULT '{}',
        stats TEXT NOT NULL DEFAULT '{}',
        achievements TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS moderators (
        account_id TEXT PRIMARY KEY,
        perms TEXT NOT NULL,
        granted_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bans (
        account_id TEXT PRIMARY KEY,
        ip_hash TEXT,
        until INTEGER,             -- NULL = permanent
        reason TEXT,
        by_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS action_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        actor_id TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_id TEXT,
        target_name TEXT,
        result TEXT NOT NULL,
        reason TEXT
      );
      CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        reporter_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        target_name TEXT,
        reason TEXT NOT NULL,
        handled INTEGER NOT NULL DEFAULT 0
      );
    `);
    this.q = {
      byToken: this.db.prepare('SELECT * FROM accounts WHERE token_hash = ?'),
      byId: this.db.prepare('SELECT * FROM accounts WHERE id = ?'),
      insert: this.db.prepare('INSERT INTO accounts (id, token_hash, name, created_at, last_seen) VALUES (?, ?, ?, ?, ?)'),
      save: this.db.prepare('UPDATE accounts SET name=?, level=?, xp=?, bolts=?, color=?, owned=?, equipped=?, settings=?, stats=?, achievements=?, last_seen=? WHERE id=?'),
      modGet: this.db.prepare('SELECT * FROM moderators WHERE account_id = ?'),
      modSet: this.db.prepare('INSERT INTO moderators (account_id, perms, granted_at) VALUES (?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET perms=excluded.perms'),
      modDel: this.db.prepare('DELETE FROM moderators WHERE account_id = ?'),
      modAll: this.db.prepare('SELECT m.account_id, m.perms, a.name FROM moderators m LEFT JOIN accounts a ON a.id = m.account_id'),
      banGet: this.db.prepare('SELECT * FROM bans WHERE account_id = ?'),
      banByIp: this.db.prepare('SELECT * FROM bans WHERE ip_hash = ?'),
      banSet: this.db.prepare('INSERT INTO bans (account_id, ip_hash, until, reason, by_id, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET ip_hash=excluded.ip_hash, until=excluded.until, reason=excluded.reason, by_id=excluded.by_id, created_at=excluded.created_at'),
      banDel: this.db.prepare('DELETE FROM bans WHERE account_id = ?'),
      banAll: this.db.prepare('SELECT b.*, a.name FROM bans b LEFT JOIN accounts a ON a.id = b.account_id ORDER BY b.created_at DESC LIMIT 100'),
      log: this.db.prepare('INSERT INTO action_log (ts, actor_id, actor_role, action, target_id, target_name, result, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
      logRecent: this.db.prepare('SELECT l.*, a.name AS actor_name FROM action_log l LEFT JOIN accounts a ON a.id = l.actor_id ORDER BY l.id DESC LIMIT ?'),
      logByRole: this.db.prepare('SELECT l.*, a.name AS actor_name FROM action_log l LEFT JOIN accounts a ON a.id = l.actor_id WHERE l.actor_role = ? ORDER BY l.id DESC LIMIT ?'),
      report: this.db.prepare('INSERT INTO reports (ts, reporter_id, target_id, target_name, reason) VALUES (?, ?, ?, ?, ?)'),
      reportsOpen: this.db.prepare('SELECT * FROM reports WHERE handled = 0 ORDER BY id DESC LIMIT 50'),
      reportCount: this.db.prepare('SELECT COUNT(*) AS n FROM reports WHERE target_id = ?'),
      reportHandle: this.db.prepare('UPDATE reports SET handled = 1 WHERE id = ?'),
      recentReportBy: this.db.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND ts > ?'),
    };
  }

  static hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }

  createAccount(name) {
    const token = crypto.randomBytes(32).toString('base64url');
    let id;
    do { id = 'P-' + crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, 8); } while (this.q.byId.get(id));
    const now = Date.now();
    this.q.insert.run(id, Store.hashToken(token), name, now, now);
    return { token, account: this.load(this.q.byId.get(id)) };
  }

  findByToken(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const row = this.q.byToken.get(Store.hashToken(token));
    return row ? this.load(row) : null;
  }

  findById(id) { const r = this.q.byId.get(String(id)); return r ? this.load(r) : null; }

  load(row) {
    const j = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
    return {
      id: row.id, name: row.name, level: row.level, xp: row.xp, bolts: row.bolts, color: row.color,
      owned: j(row.owned, []), equipped: j(row.equipped, {}), settings: j(row.settings, {}), stats: j(row.stats, {}),
      achievements: j(row.achievements, []), createdAt: row.created_at,
    };
  }

  save(a) {
    this.q.save.run(a.name, a.level, a.xp, a.bolts, a.color, JSON.stringify(a.owned), JSON.stringify(a.equipped),
      JSON.stringify(a.settings), JSON.stringify(a.stats), JSON.stringify(a.achievements), Date.now(), a.id);
  }

  getModPerms(id) {
    const r = this.q.modGet.get(id); if (!r) return null;
    let p = {}; try { p = JSON.parse(r.perms); } catch { /* corrupt row -> no perms */ }
    const out = {}; for (const k of MOD_PERMS) out[k] = !!p[k];
    return out;
  }
  setModerator(id, perms = DEFAULT_MOD_PERMS) {
    const clean = {}; for (const k of MOD_PERMS) clean[k] = !!perms[k];
    this.q.modSet.run(id, JSON.stringify(clean), Date.now());
    return clean;
  }
  removeModerator(id) { this.q.modDel.run(id); }
  listModerators() { return this.q.modAll.all().map((r) => ({ id: r.account_id, name: r.name || '?', perms: JSON.parse(r.perms) })); }

  activeBan(accountId, ipHash) {
    const now = Date.now();
    const check = (b) => b && (b.until === null || b.until > now) ? b : null;
    return check(this.q.banGet.get(accountId)) || (ipHash ? check(this.q.banByIp.get(ipHash)) : null);
  }
  ban(accountId, ipHash, until, reason, byId) { this.q.banSet.run(accountId, ipHash || null, until ?? null, reason || '', byId, Date.now()); }
  unban(accountId) { return this.q.banDel.run(accountId).changes > 0; }
  listBans() {
    const now = Date.now();
    return this.q.banAll.all().filter((b) => b.until === null || b.until > now)
      .map((b) => ({ id: b.account_id, name: b.name || '?', until: b.until, reason: b.reason }));
  }

  log(actor, role, action, target, result, reason) {
    this.q.log.run(Date.now(), actor, role, action, target?.id ?? null, target?.name ?? null, result, reason ?? null);
  }
  recentLog(limit = 40, role = null) {
    return (role ? this.q.logByRole.all(role, limit) : this.q.logRecent.all(limit)).map((r) => ({
      ts: r.ts, actor: r.actor_name || r.actor_id, role: r.actor_role, action: r.action, target: r.target_name, result: r.result, reason: r.reason,
    }));
  }

  addReport(reporterId, target, reason) {
    const recent = this.q.recentReportBy.get(reporterId, Date.now() - 60e3).n;
    if (recent >= 3) return false;
    this.q.report.run(Date.now(), reporterId, target.id, target.name, String(reason).slice(0, 40));
    return true;
  }
  openReports() { return this.q.reportsOpen.all().map((r) => ({ id: r.id, ts: r.ts, target: r.target_name, targetId: r.target_id, reason: r.reason })); }
  reportCount(id) { return this.q.reportCount.get(id).n; }
  handleReport(id) { this.q.reportHandle.run(id); }
}
