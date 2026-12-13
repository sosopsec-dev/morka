// MORKA authoritative game server: accounts, matchmaking, rooms, voice signalling.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { Store } from './db.js';
import { Room, DEFAULT_FX } from './room.js';
import { handleAdmin } from './admin.js';
import { PROTOCOL_VERSION, ROOM, TICK_RATE, MONSTERS } from '../shared/constants.js';
import { checkName } from '../shared/namefilter.js';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export class Manager {
  constructor(store) {
    this.store = store;
    this.rooms = new Map();
    this.sessions = new Map();     // sessionId -> player
    this.byAccount = new Map();    // accountId -> player
    this.seq = 0; this.roomSeq = 0;
  }

  // ------------------------------------------------------------ rooms
  createRoom(mode, isPublic) {
    let code = null;
    if (!isPublic) { do { code = Array.from({ length: ROOM.CODE_LENGTH }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join(''); } while ([...this.rooms.values()].some((r) => r.code === code)); }
    const room = new Room(this, { id: 'r' + (++this.roomSeq), code, isPublic, mode });
    this.rooms.set(room.id, room);
    return room;
  }
  findPublic(mode) {
    let best = null;
    for (const r of this.rooms.values()) {
      if (!r.isPublic || r.mode !== mode || r.locked || r.activeCount() >= r.capacity) continue;
      if (!best || r.activeCount() > best.activeCount()) best = r;
    }
    return best;
  }
  moveTo(p, room) {
    const res = room.canJoin(p);
    if (!res.ok) { this.send(p, { t: 'joinFailed', reason: res.reason }); return false; }
    if (p.room) p.room.leave(p, 'switched');
    p.fx.invisible = p.role === 'owner' ? p.fx.invisible : false;
    p.joinedAt = Date.now();
    room.join(p);
    return true;
  }
  quickJoin(p, mode) { return this.moveTo(p, this.findPublic(mode) || this.createRoom(mode, true)); }

  // ------------------------------------------------------------ sessions
  send(p, msg) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); }

  roleFor(account) {
    if (config.ownerAccountId && account.id === config.ownerAccountId) return { role: 'owner', perms: null };
    const perms = this.store.getModPerms(account.id);
    return perms ? { role: 'mod', perms } : { role: 'player', perms: null };
  }
  refreshRole(p) {
    const { role, perms } = this.roleFor(p.account);
    p.role = role; p.modPerms = perms;
    this.send(p, { t: 'role', role, perms });
  }
  refreshRoleByAccount(accountId) { const p = this.byAccount.get(accountId); if (p) this.refreshRole(p); }

  profile(p) {
    const a = p.account;
    return { name: a.name, level: a.level, xp: a.xp, bolts: a.bolts, color: a.color, owned: a.owned, equipped: a.equipped, achievements: a.achievements, accountId: a.id, settings: a.settings };
  }
  sendProfile(p) { this.send(p, { t: 'profile', profile: this.profile(p) }); }

  iceServers(accountId) {
    const servers = [];
    if (config.stunUrls.length) servers.push({ urls: config.stunUrls });
    if (config.turnUrls.length && config.turnSecret) {
      const username = Math.floor(Date.now() / 1000 + config.turnTtl) + ':' + accountId;
      const credential = crypto.createHmac('sha1', config.turnSecret).update(username).digest('base64');
      servers.push({ urls: config.turnUrls, username, credential });
    }
    return servers;
  }

  kick(p, reason) {
    this.send(p, { t: 'kicked', reason });
    if (p.room) p.room.leave(p, 'kicked');
    p.kicked = true;
    this.dropSession(p);
    setTimeout(() => { try { p.ws.close(4001, 'kicked'); } catch { /* already closed */ } }, 150);
  }
  dropSession(p) {
    this.sessions.delete(p.id);
    if (this.byAccount.get(p.accountId) === p) this.byAccount.delete(p.accountId);
    if (p.dirty) { this.store.save(p.account); p.dirty = false; }
  }

  onHello(ws, meta, m) {
    if (m.v !== PROTOCOL_VERSION) { ws.send(JSON.stringify({ t: 'fatal', reason: 'GAME UPDATED - PLEASE RELOAD' })); ws.close(); return null; }
    let account = this.store.findByToken(m.token);
    let newToken = null;
    if (!account) {
      const created = this.store.createAccount('GORILLA' + crypto.randomInt(1000, 9999));
      account = created.account; newToken = created.token;
    }
    const ban = this.store.activeBan(account.id, meta.ipHash);
    if (ban) {
      ws.send(JSON.stringify({ t: 'banned', until: ban.until, reason: ban.reason || 'BANNED' }));
      setTimeout(() => ws.close(4003, 'banned'), 100);
      return null;
    }
    // Resume a ghost session (reconnect grace) or replace a duplicate live session.
    const existing = this.byAccount.get(account.id);
    if (existing && !existing.disconnectedAt) { this.kick(existing, 'LOGGED IN FROM ANOTHER DEVICE'); }
    let p;
    if (existing && existing.disconnectedAt && existing.room && Date.now() - existing.disconnectedAt < ROOM.RECONNECT_GRACE_MS) {
      p = existing; p.ws = ws; p.disconnectedAt = null; account = p.account;
    } else {
      if (existing) { if (existing.room) existing.room.leave(existing, 'timeout'); this.dropSession(existing); }
      p = {
        id: 'u' + (++this.seq), accountId: account.id, account, name: account.name, ws, ipHash: meta.ipHash,
        fx: DEFAULT_FX(), form: null, formScale: 1, state: 'active', room: null, dirty: false,
        head: [0, 1.5, 0], headQ: [0, 0, 0, 1], lh: [0, 1, 0], rh: [0, 1, 0], lq: [0, 0, 0, 1], rq: [0, 0, 0, 1], grips: [0, 0, 0, 0], body: [0, 0, 0],
        monsterSpeed: 1, monsterSize: 1, monsterAbilities: true,
      };
    }
    const { role, perms } = this.roleFor(account);
    p.role = role; p.modPerms = perms;
    this.sessions.set(p.id, p); this.byAccount.set(account.id, p);
    this.send(p, { t: 'welcome', id: p.id, token: newToken, role, perms, profile: this.profile(p), ice: this.iceServers(account.id), ownerConfigured: !!config.ownerAccountId });
    if (p.room) { p.room.sendFullState(p); p.room.broadcastInfo(p, 'pjoin'); p.room.sendRoster(); }
    else this.quickJoin(p, m.mode === 'btm' ? 'btm' : 'normal');
    return p;
  }

  onMessage(p, m) {
    const room = p.room;
    switch (m.t) {
      case 'pose': if (room) room.onPose(p, m); break;
      case 'grab': if (room) room.onGrab(p, m); break;
      case 'release': if (room) room.onRelease(p, m); break;
      case 'mine': if (room) room.onMine(p, m); break;
      case 'interact': if (room) room.onInteract(p, m); break;
      case 'catch': if (room) room.onCatchAttempt(p, m); break;
      case 'ability': if (room) this.onAbility(p, room); break;
      case 'shop.buy': case 'shop.equip': case 'customize': case 'setName': if (room) room.onShop(p, m); break;
      case 'settings': {
        if (m.s && typeof m.s === 'object') { const j = JSON.stringify(m.s); if (j.length < 2048) { p.account.settings = m.s; p.dirty = true; } }
        break;
      }
      case 'report': {
        const t = room && room.players.get(m.target);
        if (!t || t === p) return;
        const ok = this.store.addReport(p.accountId, { id: t.accountId, name: t.name }, typeof m.reason === 'string' ? m.reason : 'OTHER');
        this.send(p, { t: 'toast', text: ok ? 'REPORT SENT - THANK YOU' : 'TOO MANY REPORTS - TRY LATER' });
        if (ok) for (const o of room.players.values()) if (o.role === 'owner' || (o.role === 'mod' && o.modPerms?.viewReports)) this.send(o, { t: 'toast', text: 'NEW REPORT: ' + t.name });
        break;
      }
      case 'rtc': {
        const to = room && room.players.get(m.to);
        if (!to || to.disconnectedAt || !m.d || typeof m.d !== 'object') return;
        if (p.modMuted && m.d.type === 'offer') return;
        if (JSON.stringify(m.d).length > 12000) return;
        this.send(to, { t: 'rtc', from: p.id, d: m.d });
        break;
      }
      case 'room.quick': this.quickJoin(p, m.mode === 'btm' ? 'btm' : 'normal'); break;
      case 'room.create': this.moveTo(p, this.createRoom(m.mode === 'btm' ? 'btm' : 'normal', false)); break;
      case 'room.join': {
        const code = String(m.code || '').toUpperCase();
        const r = [...this.rooms.values()].find((x) => x.code && x.code === code);
        if (!r) this.send(p, { t: 'joinFailed', reason: 'NO ROOM WITH CODE ' + code.slice(0, 5) });
        else if (r !== room) this.moveTo(p, r);
        break;
      }
      case 'admin': if (room) handleAdmin(room, p, m); break;
      case 'ping': this.send(p, { t: 'pong', c: m.c, s: Date.now() }); break;
      case 'stuck': {
        if (!room || p.state !== 'active') return;
        if (room.mode === 'btm' && room.round.phase !== 'waiting') return this.send(p, { t: 'toast', text: 'NOT DURING A HUNT' });
        if (Date.now() - (p.lastStuck || 0) < 30000) return this.send(p, { t: 'toast', text: 'WAIT 30S BETWEEN RESPAWNS' });
        p.lastStuck = Date.now();
        room.teleport(p, room.F.spawns.lobby[Math.floor(Math.random() * room.F.spawns.lobby.length)], 0);
        break;
      }
    }
  }

  onAbility(p, room) {
    if (!p.form) return;
    if (p.role === 'owner' && p.monsterAbilities === false) return room.toast(p, 'MONSTER ABILITIES ARE OFF');
    if (room.mode === 'btm' && room.round.phase === 'prep' && room.round.monsterId === p.id) return room.toast(p, 'WAIT FOR THE HUNT TO BEGIN');
    const t = Date.now(); if (t - (p.lastAbility || 0) < 8000) return room.toast(p, 'ABILITY RECHARGING');
    p.lastAbility = t;
    if (p.form === 'brute') {
      // Ground slam: shoves nearby players away (non-graphic knockback).
      for (const o of room.players.values()) {
        if (o === p || o.state !== 'active' || o.form) continue;
        const dx = o.head[0] - p.head[0], dz = o.head[2] - p.head[2]; const d = Math.hypot(dx, dz);
        if (d < 5 * p.formScale && d > 0.01) { room.send(o, { t: 'push', v: [dx / d * 5, 3.5, dz / d * 5] }); o.allowUntil = t + 1500; o.allowPos = o.head; }
      }
      room.soundEvent(p.head, 28, 'slam');
    } else if (p.form === 'crawler') {
      p.allowUntil = t + 1500; p.allowPos = p.head;
    }
    room.broadcast({ t: 'pfx', id: p.id, k: 'ability', kind: p.form });
    room.send(p, { t: 'abilityOk', kind: p.form, cooldown: 8 });
  }

  onClose(p) {
    if (p.kicked || !p.room) { this.dropSession(p); return; }
    p.disconnectedAt = Date.now();
    if (p.dirty) { this.store.save(p.account); p.dirty = false; }
    const room = p.room;
    for (const o of room.objects.values()) if (o.holder === p.id) { o.holder = null; o.sleeping = false; }
    room.broadcast({ t: 'pleave', id: p.id, reason: 'disconnected' });
    room.sendRoster();
    setTimeout(() => {
      if (p.disconnectedAt && this.byAccount.get(p.accountId) === p) {
        room.leave(p, 'timeout'); this.dropSession(p);
      }
    }, ROOM.RECONNECT_GRACE_MS + 100);
  }

  tick(dt) {
    for (const room of this.rooms.values()) {
      if (room.players.size === 0) {
        if (!room.emptySince) room.emptySince = Date.now();
        if (Date.now() - room.emptySince > 60000) this.rooms.delete(room.id);
        continue;
      }
      room.emptySince = 0;
      try { room.tick(dt); } catch (e) { console.error('[room tick]', room.id, e); }
    }
  }

  flush() { for (const p of this.sessions.values()) if (p.dirty) { this.store.save(p.account); p.dirty = false; } }
}

// ---------------------------------------------------------------------------- bootstrap
export function startServer({ port = config.port, dbPath = config.dbPath, quiet = false } = {}) {
  const store = new Store(dbPath);
  const manager = new Manager(store);

  const staticRoot = config.serveStatic ? path.resolve(config.serveStatic) : null;
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp' };
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify({ ok: true, rooms: manager.rooms.size, players: manager.sessions.size, protocol: PROTOCOL_VERSION, ownerConfigured: !!config.ownerAccountId }));
      return;
    }
    if (staticRoot) {
      const rel = decodeURIComponent((req.url || '/').split('?')[0]);
      let file = path.join(staticRoot, rel === '/' ? 'index.html' : rel);
      if (!file.startsWith(staticRoot)) { res.writeHead(403); res.end(); return; }
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res); return;
      }
    }
    res.writeHead(404); res.end('MORKA server');
  });

  const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
  wss.on('connection', (ws, req) => {
    const origin = req.headers.origin || '';
    if (config.allowedOrigins.length && !config.allowedOrigins.some((o) => origin === o || (o.startsWith('*.') && origin.endsWith(o.slice(1))))) {
      ws.close(4002, 'origin'); return;
    }
    const ip = (config.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';
    const meta = { ipHash: crypto.createHash('sha256').update(config.ipHashSalt + ip).digest('hex').slice(0, 32) };
    let player = null;
    let tokens = 120, last = Date.now(), bad = 0;
    ws.on('message', (data) => {
      const t = Date.now(); tokens = Math.min(120, tokens + (t - last) * 0.09); last = t;
      if (tokens < 1) { if (++bad > 200) ws.close(4004, 'rate'); return; }
      tokens -= 1;
      let m; try { m = JSON.parse(data); } catch { if (++bad > 20) ws.close(4005, 'bad'); return; }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      if (!player) { if (m.t === 'hello') player = manager.onHello(ws, meta, m); return; }
      try { manager.onMessage(player, m); } catch (e) { console.error('[msg]', m.t, e); }
    });
    ws.on('close', () => { if (player) manager.onClose(player); });
    ws.on('error', () => {});
  });

  let lastTick = Date.now();
  const tickTimer = setInterval(() => { const t = Date.now(); manager.tick(Math.min(0.1, (t - lastTick) / 1000)); lastTick = t; }, 1000 / TICK_RATE);
  const flushTimer = setInterval(() => manager.flush(), 10000);

  return new Promise((resolve) => {
    server.listen(port, () => {
      if (!quiet) console.log(`[morka] server listening on :${server.address().port} (db ${dbPath})`);
      resolve({
        server, wss, manager, store, port: server.address().port,
        close: () => new Promise((r) => { clearInterval(tickTimer); clearInterval(flushTimer); manager.flush(); for (const c of wss.clients) c.terminate(); wss.close(); server.close(() => r()); }),
      });
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const srv = await startServer();
  const shutdown = async () => { console.log('[morka] shutting down'); await srv.close(); process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
