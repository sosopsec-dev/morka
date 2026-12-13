// OWNER MENU + MODERATOR MENU (wrist panels). The menus are remote controls only:
// every action is sent to the server, which checks permissions and logs it.
import * as THREE from 'three';
import { Panel } from './panel.js';
import { BODY_SCALES, MOD_PERMS, WARNINGS, TEMP_BAN_DURATIONS, MONSTERS, ROUND } from '../../../shared/constants.js';

const SIZE_ROWS = [['TINY 0.1X', 0.1], ['MINI 0.25X', 0.25], ['SMALL 0.5X', 0.5], ['SHORT 0.75X', 0.75], ['NORMAL', 1], ['BIG 1.5X', 1.5], ['GIANT 2X', 2]];
const PERM_LABEL = { viewPlayers: 'VIEW PLAYERS', mute: 'MUTE', warn: 'WARN', kick: 'KICK', viewReports: 'REPORTS', spectate: 'SPECTATE', viewHistory: 'HISTORY' };
const fmtTime = (ts) => { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

export class AdminMenus {
  constructor(game) {
    this.game = game;
    this.group = new THREE.Group(); this.group.visible = false; this.group.name = 'adminMenus';
    this.owner = new Panel({ width: 0.25, height: 0.35, ppm: 2200, name: 'ownerMenu' });
    this.mod = new Panel({ width: 0.25, height: 0.35, ppm: 2200, name: 'modMenu' });
    this.owner.mesh.position.set(-0.135, 0, 0); this.mod.mesh.position.set(0.135, 0, 0);
    this.owner.mesh.rotation.y = 0.12; this.mod.mesh.rotation.y = -0.12;
    this.group.add(this.owner.mesh, this.mod.mesh);
    this.page = 0; this.modPage = 0; this.scroll = {};
    this.selected = null;           // selected player id (shared by both menus)
    this.selectedMod = null;        // accountId on moderator page
    this.status = ''; this.statusOk = true; this.statusAt = 0;
    this.confirm = null;            // {text, run, openedAt, panel}
    this.cache = { players: [], info: null, mods: [], bans: [], log: [], reports: [], history: [] };
    this.warnIdx = 0; this.banIdx = 1; this.tpMonster = 0;
    this.pinned = false; this.menuHand = 'left';
    this.owner.render = (ui) => this.renderOwner(ui);
    this.mod.render = (ui) => this.renderMod(ui);
    this.pages = this.buildOwnerPages();
  }

  get isOwner() { return this.game.role === 'owner'; }
  get isMod() { return this.game.role === 'mod'; }
  available() { return this.isOwner || this.isMod; }
  panels() { return [this.owner, this.mod]; }

  open(v = !this.group.visible) {
    if (!this.available()) { this.group.visible = false; return; }
    this.group.visible = v;
    this.owner.mesh.visible = this.isOwner;
    this.mod.mesh.position.x = this.isOwner ? 0.135 : 0;
    this.mod.mesh.rotation.y = this.isOwner ? -0.12 : 0;
    if (v) { this.refreshForPage(); this.game.audio.ui('open'); } else this.game.audio.ui('close');
    this.invalidate();
  }
  invalidate() { this.owner.invalidate(); this.mod.invalidate(); }

  setStatus(res) {
    this.status = res.msg || (res.ok ? 'OK' : 'FAILED'); this.statusOk = !!res.ok; this.statusAt = performance.now();
    this.invalidate();
  }

  async act(a, args = {}, { confirmText = null, after = null } = {}) {
    if (confirmText) { this.askConfirm(confirmText, () => this.act(a, { ...args, confirm: true }, { after })); return; }
    const res = await this.game.net.admin(a, args);
    if (res.needConfirm) { this.askConfirm(res.msg, () => this.act(a, { ...args, confirm: true }, { after })); return; }
    this.setStatus(res);
    this.game.audio.ui(res.ok ? 'ok' : 'deny');
    if (res.ok && after) after(res);
    return res;
  }
  askConfirm(text, run) { this.confirm = { text, run, openedAt: performance.now() }; this.invalidate(); }

  async refreshForPage() {
    const net = this.game.net;
    const p = this.pages[this.page];
    if (!this.available()) return;
    const loadPlayers = async () => { const r = await net.admin('players'); if (r.ok) { this.cache.players = r.data; this.invalidate(); } };
    if (this.isOwner) {
      if (p && p.load === 'players') loadPlayers();
      if (p && p.load === 'info' && this.selected) { const r = await net.admin('info', { target: this.selected }); if (r.ok) this.cache.info = r.data; else this.cache.info = null; this.invalidate(); }
      if (p && p.load === 'mods') { const r = await net.admin('mods'); if (r.ok) this.cache.mods = r.data; loadPlayers(); this.invalidate(); }
      if (p && p.load === 'bans') { const r = await net.admin('bans'); if (r.ok) this.cache.bans = r.data; this.invalidate(); }
      if (p && p.load === 'log') { const r = await net.admin('log'); if (r.ok) this.cache.log = r.data; this.invalidate(); }
    }
    if (this.game.can('viewPlayers')) loadPlayers();
    if (this.game.can('viewReports')) { const r = await net.admin('reports'); if (r.ok) { this.cache.reports = r.data; this.invalidate(); } }
    if (this.game.can('viewHistory') && this.modPage === 3) { const r = await net.admin('history'); if (r.ok) { this.cache.history = r.data; this.invalidate(); } }
  }

  playerName(id) { const p = this.cache.players.find((x) => x.id === id) || this.game.roster.find((x) => x.id === id); return p ? p.name : '?'; }

  // =================================================================== OWNER PAGES
  buildOwnerPages() {
    const G = this.game;
    const fx = () => G.fx;
    const rowH = (ui) => ui.S * 13;
    const pages = [];
    const add = (title, render, load = null) => pages.push({ title, render, load });

    add('SIZE', (ui, y) => {
      for (const [label, v] of SIZE_ROWS) y = ui.row(y, rowH(ui), label, { toggle: Math.abs(fx().scale - v) < 0.01, onToggle: () => this.act('setScale', { v }) });
      ui.text(ui.S * 9, y + ui.S, 'CUSTOM ' + fx().scale.toFixed(2) + 'X', ui.S, '#bbb');
      this.customScale ??= fx().scale;
      ui.slider(ui.S * 9, y + ui.S * 10, ui.W - ui.S * 18, ui.S * 7, this.customScale, 0.1, 3, (v) => { this.customScale = v; this.invalidate(); }, { step: 0.05, onCommit: () => this.act('setScale', { v: this.customScale }) });
    });
    add('MOVEMENT', (ui, y) => {
      y = ui.row(y, rowH(ui), 'SUPER SPEED', { toggle: fx().speedMul > 1.01, onToggle: (v) => this.act('setSpeed', { v: v ? 2 : 1 }) });
      y = this.sliderRow(ui, y, 'SPEED', fx().speedMul, 0.25, 4, 0.25, 'setSpeed', 'X');
      y = ui.row(y, rowH(ui), 'FLY (HOLD R TRIGGER)', { toggle: fx().fly, onToggle: (v) => this.act('setFly', { v }) });
      y = this.sliderRow(ui, y, 'FLY SPEED', fx().flySpeed, 1, 20, 0.5, 'setFlySpeed', '');
      y = ui.row(y, rowH(ui), 'NOCLIP', { toggle: fx().noclip, onToggle: (v) => this.act('setNoclip', { v }) });
      y = ui.row(y, rowH(ui), 'GRAVITY', { toggle: fx().gravity > 0.01, onToggle: (v) => this.act('setGravity', { v: v ? 1 : 0 }) });
      y = this.sliderRow(ui, y, 'GRAVITY', fx().gravity, 0, 2, 0.1, 'setGravity', 'X');
      y = this.sliderRow(ui, y, 'JUMP BOOST', fx().jumpBoost, 1, 3, 0.1, 'setJumpBoost', 'X');
      ui.row(y, rowH(ui), 'RESET MOVEMENT', { onClick: () => this.act('resetMovement') });
    });
    add('ABILITIES', (ui, y) => {
      y = ui.row(y, rowH(ui), 'INVISIBLE', { toggle: fx().invisible, onToggle: (v) => this.act('setInvisible', { v }) });
      y = ui.row(y, rowH(ui), 'FREEZE SELF', { toggle: fx().selfFrozen, onToggle: (v) => this.act('setFreezeSelf', { v }) });
      y = ui.row(y, rowH(ui), 'TELEPORT TO SPAWN', { onClick: () => this.act('tpSpawn') });
      y = ui.row(y, rowH(ui), 'EMERGENCY RETURN', { onClick: () => this.act('emergencyReturn') });
      y = ui.row(y, rowH(ui), 'RESET ALL OWNER EFFECTS', { onClick: () => this.act('resetAll') });
      y += ui.S * 2;
      ui.text(ui.S * 9, y, 'FORM: ' + (G.form ? MONSTERS[G.form].label : 'GORILLA'), ui.S, G.form ? '#ff8a7a' : '#bbb');
    });
    add('MONSTER', (ui, y) => {
      for (const k of ['crawler', 'brute', 'shifter']) y = ui.row(y, rowH(ui), 'BECOME ' + k.toUpperCase(), { toggle: G.form === k, onToggle: (v) => this.act(v ? 'become' + k[0].toUpperCase() + k.slice(1) : 'returnToPlayer') });
      y = ui.row(y, rowH(ui), 'RETURN TO PLAYER', { onClick: () => this.act('returnToPlayer'), disabled: !G.form });
      y = ui.row(y, rowH(ui), 'MONSTER IN NORMAL MODE', { toggle: G.room?.monsterModeAllowed !== false, onToggle: (v) => this.act('setMonsterModeAllowed', { v }, { after: () => { G.room.monsterModeAllowed = v; } }) });
      y = ui.row(y, rowH(ui), 'MONSTER ABILITIES', { toggle: G.monsterCfg.abilities, onToggle: (v) => this.act('setMonsterAbilities', { v }) });
      y = ui.row(y, rowH(ui), 'USE ABILITY (A)', { onClick: () => G.useAbility(), disabled: !G.form });
      ui.row(y, rowH(ui), 'MONSTER ROAR', { onClick: () => this.act('roar'), disabled: !G.form });
    });
    add('MONSTER 2', (ui, y) => {
      y = this.sliderRow(ui, y, 'MONSTER SPEED', G.monsterCfg.speed, 0.5, 2.5, 0.1, 'setMonsterSpeed', 'X');
      y = this.sliderRow(ui, y, 'MONSTER SIZE', G.monsterCfg.size, 0.5, 2, 0.1, 'setMonsterSize', 'X');
      y = ui.row(y, rowH(ui), 'MONSTER VISIBLE', { toggle: !fx().invisible, onToggle: (v) => this.act('setMonsterVisible', { v }), disabled: !G.form });
      const locs = G.F.teleports;
      const loc = locs[this.tpMonster % locs.length];
      ui.text(ui.S * 9, y + ui.S, 'MONSTER TELEPORT', ui.S, '#bbb'); y += ui.S * 10;
      ui.button(ui.S * 8, y, ui.S * 12, ui.S * 12, '<', () => { this.tpMonster = (this.tpMonster + locs.length - 1) % locs.length; });
      ui.button(ui.S * 22, y, ui.W - ui.S * 44, ui.S * 12, loc.label, () => this.act('monsterTp', { id: loc.id }), { disabled: !G.form });
      ui.button(ui.W - ui.S * 20, y, ui.S * 12, ui.S * 12, '>', () => { this.tpMonster = (this.tpMonster + 1) % locs.length; });
      y += ui.S * 15;
      y = ui.row(y, rowH(ui), 'MONSTER RESET', { onClick: () => this.act('monsterReset') });
      ui.row(y, rowH(ui), 'FACILITY MONSTERS (AI)', { toggle: G.aiOn !== false, onToggle: (v) => this.act('setAI', { v }, { after: () => { G.aiOn = v; } }) });
    });
    add('LOBBY', (ui, y) => {
      const R = G.room || {};
      y = ui.row(y, rowH(ui), 'NORMAL MODE', { toggle: R.mode === 'normal', onToggle: () => this.act('setMode', { mode: 'normal' }) });
      y = ui.row(y, rowH(ui), 'BE THE MONSTER MODE', { toggle: R.mode === 'btm', onToggle: () => this.act('setMode', { mode: 'btm' }) });
      const phase = G.round?.phase || 'waiting';
      y = ui.row(y, rowH(ui), 'START ROUND', { onClick: () => this.act('startRound'), right: phase.toUpperCase() });
      y = ui.row(y, rowH(ui), 'END ROUND', { onClick: () => this.act('endRound') });
      y = ui.row(y, rowH(ui), 'RESTART ROUND', { onClick: () => this.act('restartRound') });
      this.roundTime ??= R.roundSeconds || ROUND.DEFAULT_ROUND_SECONDS;
      ui.text(ui.S * 9, y + ui.S, 'ROUND TIMER ' + Math.round(this.roundTime) + 'S', ui.S, '#bbb');
      ui.slider(ui.S * 9, y + ui.S * 10, ui.W - ui.S * 18, ui.S * 7, this.roundTime, ROUND.MIN_ROUND_SECONDS, ROUND.MAX_ROUND_SECONDS, (v) => { this.roundTime = v; this.invalidate(); }, { step: 30, onCommit: () => this.act('setRoundTime', { v: this.roundTime }) });
      y += ui.S * 21;
      ui.text(ui.S * 9, y, 'ROUND MONSTER', ui.S, '#bbb'); y += ui.S * 9;
      const bw = (ui.W - ui.S * 20) / 3;
      ['crawler', 'brute', 'shifter'].forEach((k, i) => ui.button(ui.S * 8 + i * (bw + ui.S * 2), y, bw, ui.S * 12, k.toUpperCase(), () => this.act('setRoundMonster', { kind: k }), { active: R.roundMonster === k }));
    });
    add('LOBBY 2', (ui, y) => {
      const R = G.room || {};
      this.capacity ??= R.capacity || 10;
      ui.text(ui.S * 9, y + ui.S, 'PLAYER LIMIT ' + Math.round(this.capacity), ui.S, '#bbb');
      ui.slider(ui.S * 9, y + ui.S * 10, ui.W - ui.S * 18, ui.S * 7, this.capacity, 2, 16, (v) => { this.capacity = v; this.invalidate(); }, { step: 1, onCommit: () => this.act('setCapacity', { v: this.capacity }) });
      y += ui.S * 21;
      y = ui.row(y, rowH(ui), 'LOCK LOBBY', { toggle: !!R.locked, onToggle: (v) => this.act('lock', { v }) });
      y = ui.row(y, rowH(ui), 'TELEPORT TO SPAWN', { onClick: () => this.act('tpSpawn') });
      y = ui.row(y, rowH(ui), 'SPECTATE LOBBY', { toggle: G.spectator.mode === 'lobby', onToggle: (v) => { if (v) this.act('spectateLobby', {}, { after: () => G.spectator.start('lobby') }); else G.spectator.stop(); } });
      y = ui.row(y, rowH(ui), 'RESET LOBBY', { onClick: () => this.act('resetLobby', {}, { confirmText: 'RESET THE WHOLE LOBBY?' }) });
      y += ui.S * 2;
      ui.text(ui.S * 9, y, 'ROOM ' + (R.code ? 'CODE ' + R.code : 'PUBLIC ' + (R.id || '')), ui.S, '#bbb');
      ui.text(ui.S * 9, y + ui.S * 10, (R.mode === 'btm' ? 'BE THE MONSTER' : 'NORMAL MODE') + ' - ' + G.roster.length + '/' + (R.capacity || '?'), ui.S, '#bbb');
    });
    add('PLAYERS', (ui, y) => {
      const list = this.cache.players.length ? this.cache.players : G.roster;
      if (list.length <= 1) ui.text(ui.W / 2, y + ui.S * 4, 'NO ONE ELSE IN YOUR ROOM', ui.S, '#bbb', 'center');
      for (const p of this.paged(ui, 'players', list, y, rowH(ui))) {
        y = ui.row(y, rowH(ui), (p.id === G.myId ? '* ' : '') + p.name, { selected: this.selected === p.id, right: 'LV' + p.level + (p.muted ? ' M' : '') + (p.frozen ? ' F' : ''), onClick: () => { this.selected = p.id; this.cache.info = null; this.mod.invalidate(); } });
      }
    }, 'players');
    add('PLAYER', (ui, y) => {
      if (!this.selected) { ui.text(ui.W / 2, y + ui.S * 4, 'PICK A PLAYER FIRST', ui.S, '#bbb', 'center'); return; }
      const t = this.selected, info = this.cache.info;
      ui.text(ui.W / 2, y, this.playerName(t), Math.round(ui.S * 1.3), '#fff', 'center'); y += ui.S * 12;
      if (info) {
        ui.text(ui.S * 9, y, 'LV ' + info.level + '  BOLTS ' + (info.bolts ?? '-') + '  ' + (info.role || '').toUpperCase(), ui.S * 0.8 | 0, '#bbb'); y += ui.S * 8;
        ui.text(ui.S * 9, y, 'REPORTS ' + info.reports + '  WARN ' + info.warnings + '  ' + Math.floor(info.inRoomFor / 60) + 'M', ui.S * 0.8 | 0, '#bbb'); y += ui.S * 9;
      } else y += ui.S * 17;
      const half = (ui.W - ui.S * 18) / 2, h = ui.S * 12;
      const B = (col, label, fn, o) => ui.button(ui.S * 8 + col * (half + ui.S * 2), y, half, h, label, fn, o);
      B(0, 'TP TO', () => this.act('tpTo', { target: t })); B(1, 'BRING', () => this.act('bring', { target: t })); y += h + ui.S * 2;
      const pl = this.cache.players.find((x) => x.id === t) || {};
      B(0, pl.frozen ? 'UNFREEZE' : 'FREEZE', () => this.act('freeze', { target: t, v: !pl.frozen }, { after: () => { pl.frozen = !pl.frozen; } }), { active: pl.frozen });
      B(1, G.spectator.target === t ? 'STOP SPECTATE' : 'SPECTATE', () => G.spectator.target === t ? G.spectator.stop() : this.act('spectate', { target: t }, { after: () => G.spectator.start('player', t) }), { active: G.spectator.target === t }); y += h + ui.S * 2;
      B(0, 'RESPAWN', () => this.act('respawn', { target: t })); B(1, pl.muted ? 'UNMUTE' : 'MUTE', () => this.act('mute', { target: t, v: !pl.muted }, { after: () => { pl.muted = !pl.muted; } }), { active: pl.muted }); y += h + ui.S * 2;
      B(0, 'SPAWN TP', () => this.act('tpPlayerSpawn', { target: t })); B(1, 'INFO', () => this.refreshForPage()); y += h + ui.S * 2;
      B(0, 'FORCE MONSTER', () => this.act('forceMonster', { target: t })); B(1, 'MAKE MOD', () => this.act('promoteMod', { target: t }, { confirmText: 'MAKE ' + this.playerName(t) + ' A MODERATOR?' }));
    }, 'info');
    add('DISCIPLINE', (ui, y) => {
      if (!this.selected) { ui.text(ui.W / 2, y + ui.S * 4, 'PICK A PLAYER FIRST', ui.S, '#bbb', 'center'); return; }
      const t = this.selected, name = this.playerName(t);
      ui.text(ui.W / 2, y, name, Math.round(ui.S * 1.3), '#fff', 'center'); y += ui.S * 13;
      y = this.warnPicker(ui, y, t);
      ui.text(ui.S * 9, y, 'TEMP BAN LENGTH', ui.S, '#bbb'); y += ui.S * 9;
      const bw = (ui.W - ui.S * 22) / 4;
      TEMP_BAN_DURATIONS.forEach((d, i) => ui.button(ui.S * 8 + i * (bw + ui.S * 2), y, bw, ui.S * 11, d.label, () => { this.banIdx = i; }, { active: this.banIdx === i, scale: Math.max(2, ui.S - 1) }));
      y += ui.S * 14;
      const full = ui.W - ui.S * 16, h = ui.S * 12;
      ui.button(ui.S * 8, y, full, h, 'KICK ' + name, () => this.act('kick', { target: t }, { confirmText: 'KICK ' + name + '?' }), { danger: true }); y += h + ui.S * 2;
      ui.button(ui.S * 8, y, full, h, 'TEMP BAN ' + TEMP_BAN_DURATIONS[this.banIdx].label, () => this.act('tempBan', { target: t, duration: this.banIdx }, { confirmText: 'BAN ' + name + ' FOR ' + TEMP_BAN_DURATIONS[this.banIdx].label + '?' }), { danger: true }); y += h + ui.S * 2;
      ui.button(ui.S * 8, y, full, h, 'PERMANENT BAN', () => this.act('ban', { target: t }, { confirmText: 'PERMANENTLY BAN ' + name + '?' }), { danger: true });
    });
    add('VISUALS', (ui, y) => {
      const V = G.ownerVisuals;
      for (const [k, label] of [['names', 'SHOW PLAYER NAMES'], ['outlines', 'SHOW PLAYER OUTLINES'], ['playerList', 'SHOW PLAYER LIST'], ['coords', 'SHOW COORDINATES'], ['fps', 'SHOW FPS'], ['debug', 'DEBUG INFORMATION']]) {
        y = ui.row(y, rowH(ui), label, { toggle: !!V[k], onToggle: (v) => { V[k] = v; G.onVisualsChanged(); this.setStatus({ ok: true, msg: label + (v ? ' ON' : ' OFF') }); } });
      }
    });
    add('TELEPORT', (ui, y) => {
      for (const t of G.F.teleports) y = ui.row(y, rowH(ui) * 0.9, t.label, { onClick: () => this.act('tpLocation', { id: t.id }) });
    });
    add('MODERATORS', (ui, y) => {
      if (!this.cache.mods.length) ui.text(ui.W / 2, y + ui.S * 2, 'NO MODERATORS ASSIGNED', ui.S, '#bbb', 'center');
      for (const m of this.cache.mods.slice(0, 3)) y = ui.row(y, rowH(ui), m.name, { selected: this.selectedMod === m.id, onClick: () => { this.selectedMod = m.id; } });
      if (!this.cache.mods.length) y += ui.S * 12;
      const m = this.cache.mods.find((x) => x.id === this.selectedMod);
      if (m) {
        y += ui.S;
        for (const perm of MOD_PERMS) {
          y = ui.row(y, ui.S * 10, PERM_LABEL[perm], { toggle: !!m.perms[perm], scale: Math.max(2, ui.S - 1), onToggle: (v) => this.act('setModPerm', { accountId: m.id, perm, v }, { after: () => { m.perms[perm] = v; } }) });
        }
        ui.button(ui.S * 8, y, ui.W - ui.S * 16, ui.S * 11, 'REMOVE MODERATOR', () => this.act('demoteMod', { accountId: m.id }, { confirmText: 'REMOVE ' + m.name + ' AS MODERATOR?', after: () => { this.selectedMod = null; this.refreshForPage(); } }), { danger: true });
      } else ui.text(ui.W / 2, y + ui.S * 2, 'PROMOTE FROM THE PLAYER PAGE', Math.max(2, ui.S - 1), '#888', 'center');
    }, 'mods');
    add('BANS', (ui, y) => {
      if (!this.cache.bans.length) ui.text(ui.W / 2, y + ui.S * 2, 'NO ACTIVE BANS', ui.S, '#bbb', 'center');
      for (const b of this.paged(ui, 'bans', this.cache.bans, y, rowH(ui))) {
        y = ui.row(y, rowH(ui), b.name, { right: b.until ? Math.max(1, Math.round((b.until - Date.now()) / 60000)) + 'M' : 'PERM', onClick: () => this.act('unban', { accountId: b.id }, { confirmText: 'UNBAN ' + b.name + '?', after: () => this.refreshForPage() }) });
      }
      ui.text(ui.W / 2, ui.H - ui.S * 30, 'SELECT A BAN TO UNBAN', Math.max(2, ui.S - 1), '#888', 'center');
    }, 'bans');
    add('ACTION LOG', (ui, y) => {
      const sc = Math.max(2, ui.S - 1);
      for (const e of this.cache.log.slice(0, 16)) {
        const line = fmtTime(e.ts) + ' ' + e.action + (e.target ? ' ' + e.target : '') + ' ' + (e.result === 'OK' ? '' : e.result);
        const f = ui.fit(line, ui.W - ui.S * 18, sc);
        ui.text(ui.S * 9, y, f.text, f.scale, e.result === 'OK' ? '#ddd' : '#ff8a7a'); y += sc * 9;
      }
      ui.button(ui.S * 8, ui.H - ui.S * 42, ui.W - ui.S * 16, ui.S * 10, 'REFRESH', () => this.refreshForPage());
    }, 'log');
    add('MENU SETTINGS', (ui, y) => {
      y = ui.row(y, rowH(ui), 'PIN MENU IN WORLD', { toggle: this.pinned, onToggle: (v) => { this.pinned = v; } });
      y = ui.row(y, rowH(ui), 'MENU ON RIGHT WRIST', { toggle: this.menuHand === 'right', onToggle: (v) => { this.menuHand = v ? 'right' : 'left'; } });
      y = ui.row(y, rowH(ui), 'CLOSE MENU', { onClick: () => this.open(false) });
      y += ui.S * 4;
      for (const l of ['OPEN/CLOSE: Y BUTTON', 'OR TAP YOUR WRIST BUTTON', 'POINT + TRIGGER TO SELECT', 'OR POKE WITH YOUR FINGER']) { ui.text(ui.S * 9, y, l, Math.max(2, ui.S - 1), '#999'); y += ui.S * 8; }
    });
    return pages;
  }

  sliderRow(ui, y, label, value, min, max, step, action, unit) {
    const key = 'sl:' + action;
    this.scroll[key] ??= value;
    if (this.owner.drag === null) this.scroll[key] = value;
    const shown = this.scroll[key];
    ui.text(ui.S * 9, y + ui.S, label + ' ' + shown.toFixed(step < 1 ? (step < 0.1 ? 2 : 1) : 0) + unit, Math.max(2, ui.S - 1), '#bbb');
    ui.slider(ui.S * 9, y + ui.S * 8, ui.W - ui.S * 18, ui.S * 6, shown, min, max, (v) => { this.scroll[key] = v; this.invalidate(); }, { step, onCommit: () => this.act(action, { v: this.scroll[key] }) });
    return y + ui.S * 17;
  }

  warnPicker(ui, y, t) {
    ui.text(ui.S * 9, y, 'WARNING MESSAGE', ui.S, '#bbb'); y += ui.S * 9;
    ui.button(ui.S * 8, y, ui.S * 10, ui.S * 12, '<', () => { this.warnIdx = (this.warnIdx + WARNINGS.length - 1) % WARNINGS.length; });
    const f = ui.fit(WARNINGS[this.warnIdx], ui.W - ui.S * 40, Math.max(2, ui.S - 1));
    ui.text(ui.W / 2, y + ui.S * 6 - f.scale * 3.5, f.text, f.scale, '#fff', 'center');
    ui.button(ui.W - ui.S * 18, y, ui.S * 10, ui.S * 12, '>', () => { this.warnIdx = (this.warnIdx + 1) % WARNINGS.length; });
    y += ui.S * 14;
    ui.button(ui.S * 8, y, ui.W - ui.S * 16, ui.S * 12, 'SEND WARNING', () => this.act('warn', { target: t, idx: this.warnIdx }), { disabled: !this.game.can('warn') });
    return y + ui.S * 16;
  }

  paged(ui, key, list, y, h) {
    const per = Math.max(1, Math.floor((ui.H - y - ui.S * 46) / (h + ui.S * 2)));
    const pages = Math.max(1, Math.ceil(list.length / per));
    let p = this.scroll['pg:' + key] || 0; if (p >= pages) p = 0;
    if (pages > 1) {
      const by = ui.H - ui.S * 44;
      ui.button(ui.S * 8, by, ui.S * 14, ui.S * 10, '↑', () => { this.scroll['pg:' + key] = (p + pages - 1) % pages; });
      ui.text(ui.W / 2, by + ui.S * 1.5, (p + 1) + '/' + pages, ui.S, '#bbb', 'center');
      ui.button(ui.W - ui.S * 22, by, ui.S * 14, ui.S * 10, '↓', () => { this.scroll['pg:' + key] = (p + 1) % pages; });
    }
    return list.slice(p * per, p * per + per);
  }

  footer(ui, text) {
    const y = ui.H - ui.S * 30;
    if (this.status && performance.now() - this.statusAt < 6000) {
      const f = ui.fit(this.status, ui.W - ui.S * 18, Math.max(2, ui.S - 1));
      ui.text(ui.W / 2, y, f.text, f.scale, this.statusOk ? '#9aff9a' : '#ff8a7a', 'center');
    }
    const f2 = ui.fit(text, ui.W - ui.S * 18, Math.max(2, ui.S - 1));
    ui.text(ui.W / 2, ui.H - ui.S * 17, f2.text, f2.scale, '#ddd', 'center');
  }

  renderConfirm(ui) {
    const c = this.confirm;
    ui.fill(ui.S * 8, ui.H * 0.3, ui.W - ui.S * 16, ui.H * 0.36, '#000');
    ui.rect(ui.S * 8, ui.H * 0.3, ui.W - ui.S * 16, ui.H * 0.36, '#ff6a5a', ui.S);
    ui.text(ui.W / 2, ui.H * 0.3 + ui.S * 6, 'CONFIRM', Math.round(ui.S * 1.5), '#ff8a7a', 'center');
    const words = c.text.split(' '); const lines = []; let cur = '';
    for (const w of words) { if (ui.textW(cur + ' ' + w) > ui.W - ui.S * 26) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
    lines.push(cur);
    lines.forEach((l, i) => ui.text(ui.W / 2, ui.H * 0.3 + ui.S * 20 + i * ui.S * 10, l, ui.S, '#fff', 'center'));
    const by = ui.H * 0.66 - ui.S * 18, bw = (ui.W - ui.S * 30) / 2;
    const armed = performance.now() - c.openedAt > 450;
    ui.button(ui.S * 12, by, bw, ui.S * 13, 'CONFIRM', () => { if (!armed) return; const run = c.run; this.confirm = null; run(); }, { danger: true });
    ui.button(ui.S * 18 + bw, by, bw, ui.S * 13, 'CANCEL', () => { this.confirm = null; this.setStatus({ ok: true, msg: 'CANCELLED' }); });
    if (!armed) setTimeout(() => this.invalidate(), 500);
  }

  renderOwner(ui) {
    const G = this.game;
    let y = ui.frame('OWNER MENU');
    const p = this.pages[this.page];
    y = ui.pager(y, p.title, this.page, this.pages.length, () => this.go(-1), () => this.go(1));
    if (this.confirm) { this.renderConfirm(ui); return; }
    p.render(ui, y);
    const bits = ['OWNER ONLY'];
    if (G.ownerVisuals.fps) bits.push(G.fps + ' FPS');
    if (G.form) bits.push(G.form.toUpperCase());
    if (G.fx.invisible) bits.push('INVIS');
    this.footer(ui, bits.join(' • '));
  }
  go(d) {
    this.page = (this.page + d + this.pages.length) % this.pages.length;
    this.game.audio.ui('tick'); this.refreshForPage(); this.invalidate();
  }

  // =================================================================== MODERATOR MENU
  renderMod(ui) {
    const G = this.game;
    let y = ui.frame('MODERATOR MENU');
    const pages = ['PLAYERS', 'ACTIONS', 'REPORTS', 'HISTORY'];
    y = ui.pager(y, pages[this.modPage], this.modPage, pages.length, () => { this.modPage = (this.modPage + 3) % 4; this.refreshForPage(); }, () => { this.modPage = (this.modPage + 1) % 4; this.refreshForPage(); });
    if (this.confirm && !this.isOwner) { this.renderConfirm(ui); return; }
    const rh = ui.S * 13;
    const others = (this.cache.players.length ? this.cache.players : G.roster).filter((p) => p.id !== G.myId);
    if (this.modPage === 0) {
      if (!G.can('viewPlayers')) { ui.text(ui.W / 2, y + ui.S * 4, 'NO PERMISSION', ui.S, '#ff8a7a', 'center'); }
      else if (!others.length) ui.text(ui.S * 9, y + ui.S * 2, 'NO ONE ELSE IN YOUR ROOM', ui.S, '#fff');
      else for (const p of this.paged(ui, 'mplayers', others, y, rh)) y = ui.row(y, rh, p.name, { selected: this.selected === p.id, right: p.muted ? 'MUTED' : '', onClick: () => { this.selected = p.id; this.modPage = 1; this.owner.invalidate(); } });
      this.footer(ui, this.selected ? 'SELECTED: ' + this.playerName(this.selected) : 'PICK A PLAYER');
      return;
    }
    if (this.modPage === 1) {
      if (!this.selected || this.selected === G.myId) { ui.text(ui.W / 2, y + ui.S * 4, 'PICK A PLAYER FIRST', ui.S, '#bbb', 'center'); this.footer(ui, 'PICK A PLAYER'); return; }
      const t = this.selected, name = this.playerName(t);
      const pl = this.cache.players.find((x) => x.id === t) || {};
      ui.text(ui.W / 2, y, name, Math.round(ui.S * 1.3), '#fff', 'center'); y += ui.S * 13;
      y = ui.row(y, rh, pl.muted ? 'UNMUTE PLAYER' : 'MUTE PLAYER', { onClick: () => this.act('mute', { target: t, v: !pl.muted }, { after: () => { pl.muted = !pl.muted; } }), disabled: !G.can('mute') });
      y = this.warnPicker(ui, y, t);
      y = ui.row(y, rh, 'KICK PLAYER', { onClick: () => this.act('kick', { target: t }, { confirmText: 'KICK ' + name + '?' }), disabled: !G.can('kick'), color: '#ff8a7a' });
      y = ui.row(y, rh, G.spectator.target === t ? 'STOP SPECTATING' : 'SPECTATE PLAYER', { onClick: () => G.spectator.target === t ? G.spectator.stop() : this.act('spectate', { target: t }, { after: () => G.spectator.start('player', t) }), disabled: !G.can('spectate') });
      this.footer(ui, G.can('kick') ? 'MODERATOR' : 'KICK NOT AUTHORIZED');
      return;
    }
    if (this.modPage === 2) {
      if (!G.can('viewReports')) { ui.text(ui.W / 2, y + ui.S * 4, 'NO PERMISSION', ui.S, '#ff8a7a', 'center'); this.footer(ui, 'REPORTS'); return; }
      if (!this.cache.reports.length) ui.text(ui.W / 2, y + ui.S * 4, 'NO OPEN REPORTS', ui.S, '#bbb', 'center');
      for (const r of this.paged(ui, 'reports', this.cache.reports, y, rh)) y = ui.row(y, rh, r.target + ': ' + r.reason, { right: fmtTime(r.ts), onClick: () => this.act('handleReport', { id: r.id }, { after: () => this.refreshForPage() }) });
      this.footer(ui, 'SELECT TO MARK HANDLED');
      return;
    }
    if (!G.can('viewHistory')) { ui.text(ui.W / 2, y + ui.S * 4, 'NO PERMISSION', ui.S, '#ff8a7a', 'center'); this.footer(ui, 'HISTORY'); return; }
    const sc = Math.max(2, ui.S - 1);
    if (!this.cache.history.length) ui.text(ui.W / 2, y + ui.S * 4, 'NO MODERATION HISTORY', ui.S, '#bbb', 'center');
    for (const e of this.cache.history.slice(0, 15)) { const f = ui.fit(fmtTime(e.ts) + ' ' + e.actor + ' ' + e.action + ' ' + (e.target || ''), ui.W - ui.S * 18, sc); ui.text(ui.S * 9, y, f.text, f.scale, '#ddd'); y += sc * 9; }
    this.footer(ui, 'MODERATION HISTORY');
  }

  // =================================================================== placement
  update(dt, handPose, headPos) {
    if (!this.group.visible) return;
    if (!this.pinned) {
      const target = handPose.pos.clone().add(new THREE.Vector3(0, 0.2 * this.game.scale, 0));
      const toHead = headPos.clone().sub(target); toHead.y *= 0.6;
      const m = new THREE.Matrix4().lookAt(target.clone().add(toHead.normalize()), target, new THREE.Vector3(0, 1, 0));
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      if (!this._placed) { this.group.position.copy(target); this.group.quaternion.copy(q); this._placed = true; }
      this.group.position.lerp(target, Math.min(1, dt * 14));
      this.group.quaternion.slerp(q, Math.min(1, dt * 10));
      this.group.scale.setScalar(this.game.scale);
    }
    this.owner.update(); this.mod.update();
  }
}
