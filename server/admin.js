// Owner + moderator actions. Every action is permission-checked and logged here,
// on the server. The client menu is only a remote control - it grants nothing.
import { MONSTERS, MOD_PERMS, DEFAULT_MOD_PERMS, ROOM, ROUND, WARNINGS, TEMP_BAN_DURATIONS, MIN_SCALE, MAX_SCALE } from '../shared/constants.js';
import { DEFAULT_FX } from './room.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ok = (msg, data) => ({ ok: true, msg, data });
const fail = (msg) => ({ ok: false, msg });

// perm: 'owner' = owner only; any MOD_PERMS key = owner or a moderator with that permission.
// log: false for read-only queries.
const A = {};
const def = (name, perm, fn, opts = {}) => { A[name] = { perm, fn, log: opts.log !== false, needsTarget: !!opts.target }; };

function target(room, args, actor, { allowSelf = false } = {}) {
  const t = room.players.get(args.target);
  if (!t || t.disconnectedAt) return { err: 'PLAYER NOT FOUND' };
  if (!allowSelf && t === actor) return { err: 'YOU CANNOT TARGET YOURSELF' };
  if (t.role === 'owner' && actor.role !== 'owner') return { err: 'CANNOT TARGET THE OWNER' };
  if (t.role === 'mod' && actor.role === 'mod') return { err: 'CANNOT TARGET ANOTHER MODERATOR' };
  return { t };
}
function setFx(room, p, patch) {
  Object.assign(p.fx, patch);
  room.send(p, { t: 'fx', fx: p.fx });
  room.broadcastInfo(p);
  room.sendRoster();
}

// ================= PLAYER (self) =================
def('setScale', 'owner', (room, me, a) => {
  if (!isNum(a.v)) return fail('BAD VALUE');
  const v = clamp(a.v, MIN_SCALE, MAX_SCALE);
  setFx(room, me, { scale: v }); return ok('SIZE ' + v.toFixed(2) + 'X');
});
def('setSpeed', 'owner', (room, me, a) => { if (!isNum(a.v)) return fail('BAD VALUE'); const v = clamp(a.v, 0.25, 4); setFx(room, me, { speedMul: v }); return ok('SPEED ' + v.toFixed(2) + 'X'); });
def('setFly', 'owner', (room, me, a) => { setFx(room, me, { fly: !!a.v }); return ok(a.v ? 'FLY ON' : 'FLY OFF'); });
def('setFlySpeed', 'owner', (room, me, a) => { if (!isNum(a.v)) return fail('BAD VALUE'); const v = clamp(a.v, 1, 20); setFx(room, me, { flySpeed: v }); return ok('FLY SPEED ' + v.toFixed(1)); });
def('setNoclip', 'owner', (room, me, a) => { setFx(room, me, { noclip: !!a.v }); return ok(a.v ? 'NOCLIP ON' : 'NOCLIP OFF'); });
def('setInvisible', 'owner', (room, me, a) => { setFx(room, me, { invisible: !!a.v }); return ok(a.v ? 'INVISIBLE TO PLAYERS' : 'VISIBLE AGAIN'); });
def('setFreezeSelf', 'owner', (room, me, a) => { setFx(room, me, { selfFrozen: !!a.v }); return ok(a.v ? 'SELF FROZEN' : 'SELF UNFROZEN'); });
def('setGravity', 'owner', (room, me, a) => { if (!isNum(a.v)) return fail('BAD VALUE'); const v = clamp(a.v, 0, 2); setFx(room, me, { gravity: v }); return ok('GRAVITY ' + v.toFixed(2) + 'X'); });
def('setJumpBoost', 'owner', (room, me, a) => { if (!isNum(a.v)) return fail('BAD VALUE'); const v = clamp(a.v, 1, 3); setFx(room, me, { jumpBoost: v }); return ok('JUMP ' + v.toFixed(2) + 'X'); });
def('resetMovement', 'owner', (room, me) => { setFx(room, me, { speedMul: 1, fly: false, flySpeed: 6, noclip: false, gravity: 1, jumpBoost: 1, selfFrozen: false }); return ok('MOVEMENT RESET'); });
def('resetAll', 'owner', (room, me) => {
  me.fx = DEFAULT_FX(); me.form = null; me.ownerForm = false; me.formScale = 1; me.monsterSpeed = 1;
  setFx(room, me, {}); room.send(me, { t: 'form', form: null, formScale: 1 });
  return ok('ALL OWNER EFFECTS RESET');
});
def('emergencyReturn', 'owner', (room, me) => { setFx(room, me, { noclip: false, fly: false, selfFrozen: false }); room.teleport(me, room.F.spawns.lobby[0], 0); return ok('RETURNED TO SAFE SPAWN'); });
def('tpSpawn', 'owner', (room, me) => { room.teleport(me, room.F.spawns.lobby[0], 0); return ok('TELEPORTED TO SPAWN'); });
def('tpLocation', 'owner', (room, me, a) => {
  const loc = room.F.teleports.find((x) => x.id === a.id); if (!loc) return fail('UNKNOWN LOCATION');
  room.teleport(me, loc.pos); return ok('TELEPORTED: ' + loc.label);
});

// ================= PLAYER MANAGEMENT =================
def('players', 'viewPlayers', (room, me) => ok('', [...room.players.values()].filter((p) => !p.disconnectedAt).map((p) => ({
  id: p.id, name: p.name, level: p.account.level, state: p.state, form: p.form, muted: !!p.modMuted, frozen: !!p.frozen,
  role: me.role === 'owner' ? p.role : (p.role === 'owner' ? 'player' : p.role),
}))), { log: false });
def('info', 'viewPlayers', (room, me, a) => {
  const { t, err } = target(room, a, me, { allowSelf: true }); if (err) return fail(err);
  const ban = room.store.activeBan(t.accountId, null);
  return ok('', {
    name: t.name, level: t.account.level, xp: t.account.xp, bolts: me.role === 'owner' ? t.account.bolts : undefined,
    accountId: me.role === 'owner' ? t.accountId : undefined,
    role: me.role === 'owner' ? t.role : undefined, state: t.state, form: t.form,
    muted: !!t.modMuted, frozen: !!t.frozen, reports: room.store.reportCount(t.accountId), warnings: t.warnings || 0,
    inRoomFor: Math.round((Date.now() - (t.joinedAt || Date.now())) / 1000), banned: !!ban,
  });
}, { log: false });
def('kick', 'kick', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  if (a.confirm !== true) return { ok: false, needConfirm: true, msg: 'CONFIRM KICK ' + t.name + '?' };
  room.manager.kick(t, 'KICKED BY ' + (me.role === 'owner' ? 'OWNER' : 'MODERATOR') + (a.reason ? ': ' + String(a.reason).slice(0, 40) : ''));
  return ok('KICKED ' + t.name, null, t);
}, { target: true });
def('ban', 'owner', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  if (a.confirm !== true) return { ok: false, needConfirm: true, msg: 'CONFIRM PERMANENT BAN ' + t.name + '?' };
  room.store.ban(t.accountId, t.ipHash, null, a.reason || 'BANNED', me.accountId);
  room.manager.kick(t, 'YOU HAVE BEEN BANNED');
  return ok('BANNED ' + t.name);
}, { target: true });
def('tempBan', 'owner', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  const d = TEMP_BAN_DURATIONS[a.duration | 0]; if (!d) return fail('BAD DURATION');
  if (a.confirm !== true) return { ok: false, needConfirm: true, msg: 'CONFIRM ' + d.label + ' BAN ' + t.name + '?' };
  room.store.ban(t.accountId, t.ipHash, Date.now() + d.ms, a.reason || 'TEMP BAN ' + d.label, me.accountId);
  room.manager.kick(t, 'TEMPORARILY BANNED (' + d.label + ')');
  return ok('BANNED ' + t.name + ' FOR ' + d.label);
}, { target: true });
def('unban', 'owner', (room, me, a) => {
  if (typeof a.accountId !== 'string') return fail('BAD ACCOUNT');
  if (a.confirm !== true) return { ok: false, needConfirm: true, msg: 'CONFIRM UNBAN?' };
  return room.store.unban(a.accountId) ? ok('UNBANNED') : fail('NOT BANNED');
});
def('bans', 'owner', (room) => ok('', room.store.listBans()), { log: false });
def('mute', 'mute', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  t.modMuted = !!a.v;
  room.broadcast({ t: 'vmute', id: t.id, muted: t.modMuted });
  return ok((t.modMuted ? 'MUTED ' : 'UNMUTED ') + t.name);
}, { target: true });
def('warn', 'warn', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  const text = WARNINGS[a.idx | 0]; if (!text) return fail('BAD WARNING');
  t.warnings = (t.warnings || 0) + 1;
  room.send(t, { t: 'warn', text, from: me.role === 'owner' ? 'OWNER' : 'MODERATOR' });
  return ok('WARNING SENT TO ' + t.name);
}, { target: true });
def('tpTo', 'owner', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  room.teleport(me, [t.body[0] + 1, t.body[1], t.body[2]]); return ok('TELEPORTED TO ' + t.name);
}, { target: true });
def('bring', 'owner', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  const yaw = quatYaw(me.headQ);
  room.teleport(t, [me.body[0] + Math.sin(yaw) * 1.5, me.body[1], me.body[2] + Math.cos(yaw) * 1.5]);
  return ok('BROUGHT ' + t.name);
}, { target: true });
def('freeze', 'owner', (room, me, a) => {
  const { t, err } = target(room, a, me); if (err) return fail(err);
  t.frozen = !!a.v; room.send(t, { t: 'frozen', v: t.frozen }); room.sendRoster();
  return ok((t.frozen ? 'FROZE ' : 'UNFROZE ') + t.name);
}, { target: true });
def('respawn', 'owner', (room, me, a) => {
  const { t, err } = target(room, a, me, { allowSelf: true }); if (err) return fail(err);
  room.teleport(t, room.F.spawns.lobby[Math.floor(Math.random() * room.F.spawns.lobby.length)], 0); return ok('RESPAWNED ' + t.name);
}, { target: true });
def('tpPlayerSpawn', 'owner', (room, me, a) => A.respawn.fn(room, me, a), { target: true });
def('spectate', 'spectate', (room, me, a) => {
  if (a.target === null) return ok('STOPPED SPECTATING');
  const { t, err } = target(room, a, me); if (err) return fail(err);
  return ok('SPECTATING ' + t.name, { id: t.id });
}, { target: true });

// ================= MONSTER POWERS =================
function transform(room, me, kind) {
  if (!MONSTERS[kind]) return fail('UNKNOWN MONSTER');
  if (room.mode === 'normal' && !room.monsterModeAllowed) return fail('MONSTER MODE IN NORMAL MODE IS DISABLED (MONSTER PAGE)');
  if (room.mode === 'btm' && room.round.phase === 'active' && room.round.monsterId !== me.id) return fail('CANNOT TRANSFORM DURING A HUNT UNLESS YOU ARE THE MONSTER');
  me.form = kind; me.ownerForm = true; me.formScale = me.monsterSize || 1;
  for (const o of room.objects.values()) if (o.holder === me.id) o.holder = null;
  room.send(me, { t: 'form', form: kind, formScale: me.formScale });
  room.broadcastInfo(me); room.sendRoster();
  room.broadcast({ t: 'pfx', id: me.id, k: 'transform' });
  return ok('YOU ARE NOW ' + MONSTERS[kind].label);
}
def('becomeCrawler', 'owner', (room, me) => transform(room, me, 'crawler'));
def('becomeBrute', 'owner', (room, me) => transform(room, me, 'brute'));
def('becomeShifter', 'owner', (room, me) => transform(room, me, 'shifter'));
def('returnToPlayer', 'owner', (room, me) => {
  if (room.mode === 'btm' && room.round.monsterId === me.id && room.round.phase !== 'waiting') return fail('YOU ARE THE ROUND MONSTER - END THE ROUND FIRST');
  me.form = null; me.ownerForm = false; me.formScale = 1;
  room.send(me, { t: 'form', form: null, formScale: 1 }); room.broadcastInfo(me); room.sendRoster();
  room.broadcast({ t: 'pfx', id: me.id, k: 'transform' });
  return ok('BACK TO GORILLA FORM');
});
def('setMonsterModeAllowed', 'owner', (room, me, a) => { room.monsterModeAllowed = !!a.v; return ok(a.v ? 'MONSTER MODE ALLOWED IN NORMAL MODE' : 'MONSTER MODE DISABLED IN NORMAL MODE'); });
def('setMonsterAbilities', 'owner', (room, me, a) => { me.monsterAbilities = !!a.v; room.send(me, { t: 'monsterCfg', abilities: me.monsterAbilities }); return ok(a.v ? 'ABILITIES ON' : 'ABILITIES OFF'); });
def('setMonsterSpeed', 'owner', (room, me, a) => { if (!isNum(a.v)) return fail('BAD VALUE'); me.monsterSpeed = clamp(a.v, 0.5, 2.5); room.send(me, { t: 'monsterCfg', speed: me.monsterSpeed }); return ok('MONSTER SPEED ' + me.monsterSpeed.toFixed(2) + 'X'); });
def('setMonsterSize', 'owner', (room, me, a) => {
  if (!isNum(a.v)) return fail('BAD VALUE'); me.monsterSize = clamp(a.v, 0.5, 2);
  if (me.form) { me.formScale = me.monsterSize; room.send(me, { t: 'form', form: me.form, formScale: me.formScale }); room.broadcastInfo(me); }
  return ok('MONSTER SIZE ' + me.monsterSize.toFixed(2) + 'X');
});
def('setMonsterVisible', 'owner', (room, me, a) => { if (!me.form) return fail('TRANSFORM INTO A MONSTER FIRST'); setFx(room, me, { invisible: !a.v }); return ok(a.v ? 'MONSTER VISIBLE' : 'MONSTER HIDDEN'); });
def('roar', 'owner', (room, me) => {
  if (!me.form) return fail('TRANSFORM INTO A MONSTER FIRST');
  room.broadcast({ t: 'pfx', id: me.id, k: 'roar', kind: me.form }); room.soundEvent(me.head, 25, 'roar'); return ok('ROAR');
});
def('monsterTp', 'owner', (room, me, a) => { if (!me.form) return fail('TRANSFORM INTO A MONSTER FIRST'); return A.tpLocation.fn(room, me, a); });
def('monsterReset', 'owner', (room, me) => {
  me.monsterSpeed = 1; me.monsterSize = 1; me.monsterAbilities = true; if (me.form) { me.formScale = 1; room.send(me, { t: 'form', form: me.form, formScale: 1 }); room.broadcastInfo(me); }
  if (me.fx.invisible && me.form) setFx(room, me, { invisible: false });
  room.send(me, { t: 'monsterCfg', speed: 1, abilities: true });
  return ok('MONSTER SETTINGS RESET');
});
def('setAI', 'owner', (room, me, a) => { room.aiEnabled = !!a.v; room.applyModeToMonsters(); return ok(a.v ? 'FACILITY MONSTERS ON' : 'FACILITY MONSTERS OFF'); });

// ================= LOBBY =================
def('setMode', 'owner', (room, me, a) => {
  if (a.mode !== 'normal' && a.mode !== 'btm') return fail('BAD MODE');
  if (room.round.phase === 'prep' || room.round.phase === 'active') room.endRound('none');
  room.mode = a.mode; room.round = { phase: 'waiting', endsAt: 0, monsterId: null, survivors: [], caught: [], escaped: [], winner: null, autoStartAt: 0 };
  for (const p of room.players.values()) { if (!(p.role === 'owner' && p.ownerForm) && p.form) room.setForm(p, null); p.state = 'active'; room.broadcastInfo(p); }
  room.applyModeToMonsters();
  room.sendRoomInfo(); room.broadcast({ t: 'round', round: room.roundPublic() }); room.sendRoster();
  room.maybeAutoStart();
  return ok('MODE: ' + (a.mode === 'btm' ? 'BE THE MONSTER' : 'NORMAL'));
});
def('startRound', 'owner', (room) => room.startRound());
def('endRound', 'owner', (room) => room.endRound('none'));
def('restartRound', 'owner', (room) => { if (room.round.phase === 'prep' || room.round.phase === 'active') room.endRound('none'); room.round.phase = 'waiting'; return room.startRound(); });
def('setRoundTime', 'owner', (room, me, a) => { if (!isNum(a.v)) return fail('BAD VALUE'); room.roundSeconds = clamp(Math.round(a.v / 30) * 30, ROUND.MIN_ROUND_SECONDS, ROUND.MAX_ROUND_SECONDS); room.sendRoomInfo(); return ok('ROUND TIME ' + room.roundSeconds + 'S'); });
def('setRoundMonster', 'owner', (room, me, a) => { if (!MONSTERS[a.kind]) return fail('UNKNOWN MONSTER'); room.roundMonsterKind = a.kind; room.sendRoomInfo(); return ok('ROUND MONSTER: ' + MONSTERS[a.kind].label); });
def('forceMonster', 'owner', (room, me, a) => {
  const t = room.players.get(a.target); if (!t || t.disconnectedAt) return fail('PLAYER NOT FOUND');
  room.forcedMonsterId = t.id; return ok(t.name + ' WILL BE THE NEXT MONSTER');
}, { target: true });
def('setCapacity', 'owner', (room, me, a) => { if (!isNum(a.v)) return fail('BAD VALUE'); room.capacity = clamp(Math.round(a.v), ROOM.MIN_CAPACITY, ROOM.MAX_CAPACITY); room.sendRoomInfo(); return ok('PLAYER LIMIT ' + room.capacity); });
def('lock', 'owner', (room, me, a) => { room.locked = !!a.v; room.sendRoomInfo(); return ok(a.v ? 'LOBBY LOCKED' : 'LOBBY UNLOCKED'); });
def('spectateLobby', 'owner', () => ok('LOBBY SPECTATOR CAMERA'));
def('resetLobby', 'owner', (room, me, a) => {
  if (a.confirm !== true) return { ok: false, needConfirm: true, msg: 'RESET THE WHOLE LOBBY?' };
  room.resetWorld();
  let i = 0;
  for (const p of room.players.values()) {
    if (p.disconnectedAt) continue;
    if (p !== me) { p.fx = DEFAULT_FX(); room.setForm(p, null); p.frozen = false; room.send(p, { t: 'fx', fx: p.fx }); room.send(p, { t: 'frozen', v: false }); }
    p.state = 'active';
    room.sendFullState(p);
    room.teleport(p, room.F.spawns.lobby[i++ % room.F.spawns.lobby.length], 0);
  }
  for (const p of room.players.values()) room.broadcastInfo(p);
  room.sendRoomInfo(); room.sendRoster();
  return ok('LOBBY RESET');
});

// ================= SERVER / MODERATORS / LOGS =================
def('mods', 'owner', (room) => ok('', room.store.listModerators()), { log: false });
def('promoteMod', 'owner', (room, me, a) => {
  const t = room.players.get(a.target); if (!t || t.disconnectedAt) return fail('PLAYER NOT FOUND');
  if (t.role === 'owner') return fail('THE OWNER IS ALREADY ABOVE MODERATOR');
  const perms = room.store.setModerator(t.accountId, DEFAULT_MOD_PERMS);
  room.manager.refreshRole(t);
  return ok(t.name + ' IS NOW A MODERATOR', perms);
}, { target: true });
def('demoteMod', 'owner', (room, me, a) => {
  if (typeof a.accountId !== 'string') return fail('BAD ACCOUNT');
  room.store.removeModerator(a.accountId);
  room.manager.refreshRoleByAccount(a.accountId);
  return ok('MODERATOR REMOVED');
});
def('setModPerm', 'owner', (room, me, a) => {
  if (typeof a.accountId !== 'string' || !MOD_PERMS.includes(a.perm)) return fail('BAD PERMISSION');
  const cur = room.store.getModPerms(a.accountId); if (!cur) return fail('NOT A MODERATOR');
  cur[a.perm] = !!a.v; room.store.setModerator(a.accountId, cur);
  room.manager.refreshRoleByAccount(a.accountId);
  return ok((a.v ? 'GRANTED ' : 'REVOKED ') + a.perm.toUpperCase());
});
def('log', 'owner', (room, me, a) => ok('', room.store.recentLog(40, a.role === 'mod' ? 'mod' : null)), { log: false });
def('history', 'viewHistory', (room) => ok('', room.store.recentLog(40).filter((e) => ['kick', 'ban', 'tempBan', 'unban', 'mute', 'warn', 'freeze', 'handleReport'].includes(e.action))), { log: false });
def('reports', 'viewReports', (room) => ok('', room.store.openReports()), { log: false });
def('handleReport', 'viewReports', (room, me, a) => { if (!Number.isInteger(a.id)) return fail('BAD REPORT'); room.store.handleReport(a.id); return ok('REPORT MARKED HANDLED'); });

export const ADMIN_ACTIONS = Object.keys(A);

export function handleAdmin(room, me, msg) {
  const name = msg.a;
  const entry = typeof name === 'string' && Object.prototype.hasOwnProperty.call(A, name) ? A[name] : null;
  const reply = (res) => room.send(me, { t: 'admin.result', a: name, req: msg.req, ...res });
  if (!entry) return reply(fail('UNKNOWN ACTION'));
  const allowed = me.role === 'owner' || (entry.perm !== 'owner' && me.role === 'mod' && me.modPerms && me.modPerms[entry.perm]);
  const tgt = msg.target && room.players.get(msg.target);
  if (!allowed) {
    room.store.log(me.accountId, me.role, name, tgt ? { id: tgt.accountId, name: tgt.name } : null, 'DENIED', null);
    return reply(fail('PERMISSION DENIED'));
  }
  let res;
  try { res = entry.fn(room, me, msg) || fail('NO RESULT'); }
  catch (e) { console.error('[admin]', name, e); res = fail('SERVER ERROR'); }
  if (entry.log && !res.needConfirm) {
    room.store.log(me.accountId, me.role, name, tgt ? { id: tgt.accountId, name: tgt.name } : (msg.accountId ? { id: msg.accountId, name: null } : null), res.ok ? 'OK' : 'FAIL: ' + res.msg, msg.reason || null);
  }
  reply(res);
}

function quatYaw(q) {
  const [x, y, z, w] = q;
  // Forward (-Z) rotated by q, projected on XZ.
  const fx = -(2 * (x * z + w * y)), fz = -(1 - 2 * (x * x + y * y));
  return Math.atan2(fx, fz);
}
