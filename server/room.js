// A live game room: players, authoritative world state, AI, tasks, rounds.
import { getFacility } from '../shared/map.js';
import { LOCO, MONSTERS, ORES, ROUND, ROOM, TICK_RATE, xpForLevel, MAX_SCALE, MIN_SCALE } from '../shared/constants.js';
import { OBJECT_TYPES, PICKAXE_HEAD } from '../shared/objects.js';
import { COSMETIC_BY_ID, sanitizeEquipped, HEX_RE, SLOTS } from '../shared/cosmetics.js';
import { checkName } from '../shared/namefilter.js';
import { MonsterAI } from './ai.js';
import { stepObject, releaseObject } from './physics.js';
import { TASK_DEFS, ACHIEVEMENTS } from './tasks.js';

const now = () => Date.now();
const r3 = (v) => Math.round(v * 1000) / 1000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const vecOk = (a, n) => Array.isArray(a) && a.length === n && a.every(isNum);
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const rand = (a, b) => a + Math.random() * (b - a);

export const DEFAULT_FX = () => ({ scale: 1, speedMul: 1, fly: false, flySpeed: 6, noclip: false, invisible: false, selfFrozen: false, gravity: 1, jumpBoost: 1 });

export class Room {
  constructor(manager, opts) {
    this.manager = manager; this.store = manager.store;
    this.id = opts.id; this.code = opts.code || null; this.isPublic = !!opts.isPublic;
    this.mode = opts.mode === 'btm' ? 'btm' : 'normal';
    this.capacity = ROOM.DEFAULT_CAPACITY; this.locked = false;
    this.F = getFacility();
    this.players = new Map();
    this.createdAt = now();
    this.roundSeconds = ROUND.DEFAULT_ROUND_SECONDS;
    this.roundMonsterKind = 'shifter';
    this.forcedMonsterId = null;
    this.monsterModeAllowed = true;
    this.resetWorld();
  }

  // ---------------------------------------------------------------- world state
  resetWorld() {
    const F = this.F;
    this.objects = new Map();
    for (const s of F.objectSpawns) this.objects.set(s.id, this.makeObject(s.id, s.type, s.pos, s));
    this.oreSeq = 0;
    this.deposits = new Map(F.deposits.map((d) => [d.id, { ...d, hp: ORES[d.type].hp, alive: true, respawnAt: 0, dmgAcc: 0 }]));
    this.fac = {
      power: true, breakers: { breaker1: true, breaker2: true, breaker3: true }, crusherOn: false, fuseOk: true, vents: 0,
      doors: Object.fromEntries(F.doors.map((d) => [d.id, d.open])),
      beacons: { beaconP: false, beaconS: false, beaconM: false },
    };
    for (const d of F.doors) F.world.setEnabledById(d.id, !d.open);
    this.tasks = [];
    this.taskSeq = 0;
    this.events = { power: now() + rand(240e3, 420e3), fuse: now() + rand(300e3, 480e3), supply: now() + 60e3, vents: now() + 150e3, morkite: now() + 200e3 };
    this.addTask('crusher'); this.addTask('deliver');
    this.monsters = [
      new MonsterAI(this, 'crawler', 'mC', ['mining', 'tunnel', 'maintenance'], 'X4'),
      new MonsterAI(this, 'brute', 'mB', ['processing', 'storage', 'tunnel'], 'S13'),
    ];
    this.aiEnabled = true;
    this.round = { phase: 'waiting', endsAt: 0, monsterId: null, survivors: [], caught: [], escaped: [], winner: null, autoStartAt: 0 };
    this.applyModeToMonsters();
    this.hopperTimers = new Map();
    this.lastCrusherNoise = 0;
  }

  makeObject(id, type, pos, spawn = null) {
    return { id, type, pos: [...pos], q: [0, 0, 0, 1], vel: [0, 0, 0], w: [0, 0, 0], holder: null, hand: null, lastHolder: null, sleeping: false, dirty: true, spawn: spawn ? [...spawn.pos] : null, ore: null };
  }

  applyModeToMonsters() {
    const on = this.mode === 'normal' && this.aiEnabled;
    for (const m of this.monsters) { m.enabled = on; m.visible = on; }
  }

  doorOpen(id) { return !!this.fac.doors[id]; }
  setDoor(id, open, by) {
    if (this.fac.doors[id] === open) return;
    this.fac.doors[id] = open;
    this.F.world.setEnabledById(id, !open);
    this.broadcast({ t: 'fac', fac: this.facPublic() });
    const d = this.F.doors.find((x) => x.id === id);
    if (d) this.broadcast({ t: 'sfx', k: by === 'brute' ? 'doorSmash' : 'door', pos: [(d.min[0] + d.max[0]) / 2, d.min[1] + 1.5, (d.min[2] + d.max[2]) / 2] });
  }
  facPublic() { return { power: this.fac.power, breakers: this.fac.breakers, crusherOn: this.fac.crusherOn, fuseOk: this.fac.fuseOk, vents: this.fac.vents, doors: this.fac.doors, beacons: this.fac.beacons }; }

  // ---------------------------------------------------------------- players
  playerInfo(p) {
    return { id: p.id, name: p.name, color: p.account.color, equipped: p.account.equipped, level: p.account.level, form: p.form, formScale: p.formScale, scale: p.fx.scale, state: p.state };
  }

  canJoin(p) {
    if (p.role === 'owner') return { ok: true };
    if (this.locked) return { ok: false, reason: 'LOBBY IS LOCKED' };
    if (this.activeCount() >= this.capacity) return { ok: false, reason: 'ROOM IS FULL' };
    return { ok: true };
  }
  activeCount() { let n = 0; for (const p of this.players.values()) if (!p.disconnectedAt) n++; return n; }

  join(p, resume = false) {
    p.room = this;
    if (!resume) {
      const sp = this.F.spawns.lobby[this.players.size % this.F.spawns.lobby.length];
      p.body = [...sp]; p.head = [sp[0], sp[1] + 1.5, sp[2]]; p.headQ = [0, 0, 0, 1];
      p.lh = [sp[0] - 0.3, sp[1] + 1.0, sp[2] - 0.3]; p.rh = [sp[0] + 0.3, sp[1] + 1.0, sp[2] - 0.3];
      p.lq = [0, 0, 0, 1]; p.rq = [0, 0, 0, 1]; p.grips = [0, 0, 0, 0];
      p.state = this.mode === 'btm' && this.round.phase === 'active' ? 'spectating' : 'active';
      p.form = null; p.formScale = 1; p.frozen = false;
      p.allowUntil = now() + 3000; p.allowPos = [...p.head];
    }
    this.players.set(p.id, p);
    this.sendFullState(p);
    this.broadcastInfo(p, 'pjoin');
    this.sendRoster();
    // Tell new peer about existing voice mutes.
    for (const o of this.players.values()) if (o.modMuted) this.send(p, { t: 'vmute', id: o.id, muted: true });
    this.maybeAutoStart();
  }

  sendFullState(p) {
    this.send(p, {
      t: 'joined',
      room: this.roomPublic(),
      players: [...this.players.values()].filter((o) => o !== p && !o.disconnectedAt && this.visibleTo(o, p)).map((o) => this.playerInfo(o)),
      objects: [...this.objects.values()].map((o) => this.objFull(o)),
      deposits: [...this.deposits.values()].map((d) => ({ id: d.id, hp: d.hp, alive: d.alive })),
      fac: this.facPublic(), tasks: this.tasksPublic(), round: this.roundPublic(),
      spawn: p.body, fx: p.fx, form: p.form, formScale: p.formScale, state: p.state,
    });
  }

  leave(p, reason = 'left') {
    if (!this.players.has(p.id)) return;
    for (const o of this.objects.values()) if (o.holder === p.id) releaseObject(o, [0, 0, 0]);
    this.players.delete(p.id);
    this.broadcast({ t: 'pleave', id: p.id, reason });
    if (this.round.phase !== 'waiting' && this.mode === 'btm') this.checkRoundEnd();
    this.sendRoster();
    p.room = null;
  }

  visibleTo(subject, viewer) {
    if (subject === viewer) return true;
    if (subject.fx.invisible && viewer.role !== 'owner') return false;
    return true;
  }

  broadcastInfo(p, t = 'pinfo') {
    for (const o of this.players.values()) {
      if (o === p || o.disconnectedAt) continue;
      if (this.visibleTo(p, o)) this.send(o, { t, info: this.playerInfo(p) });
      else this.send(o, { t: 'pleave', id: p.id, reason: 'hidden' });
    }
  }

  sendRoster() {
    // Lightweight player list for menus (names + ids only; no account data).
    for (const viewer of this.players.values()) {
      const list = [...this.players.values()].filter((o) => !o.disconnectedAt && this.visibleTo(o, viewer)).map((o) => ({ id: o.id, name: o.name, level: o.account.level, state: o.state, form: o.form }));
      this.send(viewer, { t: 'roster', list });
    }
  }

  send(p, msg) { if (p.ws && p.ws.readyState === 1 && !p.disconnectedAt) p.ws.send(JSON.stringify(msg)); }
  broadcast(msg, except = null) {
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) if (p !== except && p.ws && p.ws.readyState === 1 && !p.disconnectedAt) p.ws.send(s);
  }
  toast(p, text) { this.send(p, { t: 'toast', text }); }

  roomPublic() { return { id: this.id, code: this.code, mode: this.mode, public: this.isPublic, capacity: this.capacity, locked: this.locked, roundSeconds: this.roundSeconds, roundMonster: this.roundMonsterKind }; }
  sendRoomInfo() { this.broadcast({ t: 'room', room: this.roomPublic() }); }

  setForm(p, form, scale = 1) {
    p.form = form; p.formScale = scale;
    this.send(p, { t: 'form', form, formScale: scale });
  }

  // ---------------------------------------------------------------- movement validation
  maxSpeedFor(p) {
    let v = LOCO.SERVER_MAX_SPEED * Math.max(1, p.fx.scale);
    if (p.role === 'owner') v *= Math.max(1, p.fx.speedMul) * (p.fx.fly ? Math.max(1, p.fx.flySpeed / 4) : 1);
    if (p.form) v *= (MONSTERS[p.form]?.speedScale || 1) * Math.max(1, (MONSTERS[p.form]?.viewScale || 1) * p.formScale) * (p.role === 'owner' ? Math.max(1, p.monsterSpeed || 1) : 1);
    return v;
  }

  onPose(p, m) {
    const t = now();
    if (!vecOk(m.h, 7) || !vecOk(m.l, 7) || !vecOk(m.r, 7) || !vecOk(m.b, 3)) return;
    const dt = Math.max(0.02, Math.min(1, (t - (p.lastPoseAt || t - 50)) / 1000));
    p.lastPoseAt = t;
    const head = m.h.slice(0, 3), body = m.b;
    // Hands must be attached to the body (arm reach * scale).
    const reach = 2.2 * Math.max(0.3, p.fx.scale) * (p.form ? 1.6 * p.formScale * (MONSTERS[p.form]?.viewScale || 1) : 1);
    const okHands = d3(m.l, head) < reach + 0.5 && d3(m.r, head) < reach + 0.5;
    let violation = null;
    const inBounds = head[0] > -64 && head[0] < 64 && head[2] > -64 && head[2] < 64 && head[1] > -14 && head[1] < 45;
    if (!inBounds) violation = 'bounds';
    const allowance = t < (p.allowUntil || 0);
    if (!violation && !allowance) {
      const moved = d3(head, p.head);
      if (moved > this.maxSpeedFor(p) * dt + 0.6) violation = 'speed';
      if (p.frozen || p.fx.selfFrozen) { if (d3(body, p.body) > 0.25) violation = 'frozen'; }
      const noclip = p.role === 'owner' && p.fx.noclip;
      if (!noclip && !violation && this.F.world.pointInside(head, 0.06 * Math.max(0.3, p.fx.scale))) violation = 'solid';
      // Sustained flight detection for anyone who is not an owner with fly enabled.
      if (!violation && !(p.role === 'owner' && (p.fx.fly || noclip))) {
        const vy = (head[1] - p.head[1]) / dt;
        const r = 1.7 * Math.max(0.3, p.fx.scale) * (p.form ? 1.5 : 1);
        const near = this.F.world.query(head[0] - r, head[2] - r, head[0] + r, head[2] + r).some((b) =>
          head[0] > b.min[0] - r && head[0] < b.max[0] + r && head[1] > b.min[1] - r && head[1] < b.max[1] + r && head[2] > b.min[2] - r && head[2] < b.max[2] + r);
        if (!near && vy > -0.5) p.airTime = (p.airTime || 0) + dt; else p.airTime = 0;
        const gravScale = p.role === 'owner' ? p.fx.gravity : 1;
        if (p.airTime > (gravScale < 0.5 ? 30 : 2.5)) violation = 'flight';
      }
    }
    if (violation || !okHands) {
      p.violations = (p.violations || 0) + 1;
      if (violation) {
        // Snap the client back to the last accepted body position.
        this.send(p, { t: 'correct', pos: p.body, reason: violation });
        p.allowUntil = t + 400; p.airTime = 0;
        return;
      }
    } else if (allowance && p.allowPos && d3(head, p.allowPos) < 3 * Math.max(1, p.fx.scale)) {
      p.allowUntil = 0;
    }
    const prevHead = p.head;
    p.speed = d3(head, prevHead) / dt;
    p.head = head; p.headQ = m.h.slice(3, 7);
    p.lh = m.l.slice(0, 3); p.lq = m.l.slice(3, 7); p.rh = m.r.slice(0, 3); p.rq = m.r.slice(3, 7);
    p.body = [...body];
    p.grips = vecOk(m.g, 4) ? m.g.map((v) => Math.max(0, Math.min(1, v))) : [0, 0, 0, 0];
    p.talking = !!m.v;
    // Held objects follow the holder's report (validated against hand position).
    if (Array.isArray(m.ho)) {
      for (const e of m.ho.slice(0, 2)) {
        if (!Array.isArray(e) || e.length !== 8 || !e.slice(1).every(isNum)) continue;
        const o = this.objects.get(e[0]);
        if (!o || o.holder !== p.id) continue;
        const hand = o.hand === 'l' ? p.lh : p.rh;
        const pos = e.slice(1, 4);
        if (d3(pos, hand) > 1.2 * Math.max(1, p.fx.scale) * (p.form ? 1.5 : 1)) continue;
        o.pos = pos; o.q = e.slice(4, 8); o.dirty = true;
      }
    }
    // Movement noise for the AI (fast flailing is loud).
    if (p.speed > 3.2 && this.mode === 'normal' && t - (p.lastNoise || 0) > 700) {
      p.lastNoise = t; this.soundEvent(p.head, Math.min(14, 4 + p.speed * 1.6), 'move');
    }
    // Zone checks for Be the Monster escape.
    if (this.mode === 'btm' && this.round.phase === 'active' && p.state === 'active' && !p.form && this.fac.doors.liftGate) {
      if (this.F.inBox(p.body, this.F.zones.liftEscape) || this.F.inBox(p.head, this.F.zones.liftEscape)) this.escape(p);
    }
  }

  teleport(p, pos, yaw = null) {
    p.allowUntil = now() + 2500; p.allowPos = [pos[0], pos[1] + 1.5 * p.fx.scale, pos[2]];
    p.body = [...pos]; p.head = [pos[0], pos[1] + 1.5 * p.fx.scale, pos[2]]; p.airTime = 0;
    this.send(p, { t: 'teleport', pos, yaw });
  }

  // ---------------------------------------------------------------- huntability & catching
  isHuntable(p) {
    if (p.disconnectedAt || p.state !== 'active' || p.form) return false;
    if (p.fx.invisible) return false;
    if (now() < (p.invulnUntil || 0)) return false;
    if (this.F.inBox(p.head, this.F.zones.lobbySafe)) return false;
    return true;
  }
  huntablePlayers() { const out = []; for (const p of this.players.values()) if (this.isHuntable(p)) out.push(p); return out; }

  catchPlayer(p, by) {
    for (const o of this.objects.values()) if (o.holder === p.id) releaseObject(o, [0, 0, 0]);
    const byName = by.kind ? MONSTERS[by.kind].label : (by.name || 'MONSTER');
    this.broadcast({ t: 'fx', k: 'caught', id: p.id, by: by.id, pos: p.head });
    if (this.mode === 'btm' && this.round.phase === 'active') {
      p.state = 'spectating';
      this.round.caught.push(p.id);
      this.send(p, { t: 'caught', by: byName, spectate: true });
      this.broadcastInfo(p); this.sendRoster();
      const hunter = this.players.get(this.round.monsterId);
      if (hunter) { hunter.catches = (hunter.catches || 0) + 1; this.award(hunter, 'hunter'); }
      this.checkRoundEnd();
    } else {
      p.invulnUntil = now() + 8000;
      this.send(p, { t: 'caught', by: byName, spectate: false });
      setTimeout(() => { if (p.room === this) this.teleport(p, this.F.spawns.caught); }, 1600);
    }
  }

  // Player-controlled monsters (Shifter in Be the Monster, or an owner transformation) report touches.
  onCatchAttempt(p, m) {
    if (!p.form) return;
    const target = this.players.get(m.target);
    if (!target || target === p || !this.isHuntableBy(target, p)) return;
    const range = (MONSTERS[p.form].catchRange * 0.75 + 0.35) * Math.max(1, p.formScale);
    const hands = [p.lh, p.rh];
    const targetPts = [target.head, [target.head[0], target.head[1] - 0.45 * target.fx.scale, target.head[2]]];
    const touched = hands.some((h) => targetPts.some((tp) => d3(h, tp) < range));
    if (!touched || d3(p.head, target.head) > 4 * Math.max(1, p.formScale)) return;
    if (now() - (p.lastCatch || 0) < 1500) return;
    p.lastCatch = now();
    this.catchPlayer(target, { id: p.id, kind: p.form, name: p.name });
  }
  isHuntableBy(target, hunter) {
    if (target.disconnectedAt || target.state !== 'active' || target.form) return false;
    if (now() < (target.invulnUntil || 0)) return false;
    if (this.mode === 'btm') return this.round.phase === 'active' && hunter.id === this.round.monsterId;
    // Owner monster in Normal Mode: normal rules, lobby stays safe.
    return hunter.role === 'owner' && !this.F.inBox(target.head, this.F.zones.lobbySafe);
  }

  // ---------------------------------------------------------------- sound events for AI
  soundEvent(pos, loudness, kind) {
    for (const m of this.monsters) m.hear({ pos, loudness, kind });
  }
  monsterSfx(m, k) { this.broadcast({ t: 'msfx', id: m.id, k }); }

  // ---------------------------------------------------------------- grabbing
  onGrab(p, m) {
    const o = this.objects.get(m.o); if (!o || (m.hand !== 'l' && m.hand !== 'r')) return;
    if (p.state !== 'active' || p.frozen) return;
    if (o.holder && o.holder !== p.id) return this.send(p, { t: 'grabDenied', o: o.id });
    const hand = m.hand === 'l' ? p.lh : p.rh;
    const reach = (OBJECT_TYPES[o.type].radius + 0.45) * Math.max(1, p.fx.scale) * (p.form ? 1.6 : 1);
    if (d3(hand, o.pos) > reach) return this.send(p, { t: 'grabDenied', o: o.id });
    for (const other of this.objects.values()) if (other.holder === p.id && other.hand === m.hand) releaseObject(other, [0, 0, 0]);
    o.holder = p.id; o.hand = m.hand; o.lastHolder = p.id; o.lastHolderAcc = p.accountId; o.sleeping = false; o.dirty = true;
    this.broadcast({ t: 'grab', o: o.id, by: p.id, hand: m.hand });
  }
  onRelease(p, m) {
    const o = this.objects.get(m.o); if (!o || o.holder !== p.id) return;
    const v = vecOk(m.v, 3) ? m.v : [0, 0, 0];
    releaseObject(o, v, vecOk(m.w, 3) ? m.w : null);
    this.broadcast({ t: 'release', o: o.id });
  }

  objFull(o) { return { id: o.id, type: o.type, ore: o.ore, pos: o.pos.map(r3), q: o.q.map(r3), holder: o.holder, hand: o.hand }; }

  onImpact(o, speed) {
    this.broadcast({ t: 'sfx', k: 'impact', o: o.type, v: r3(speed), pos: o.pos.map(r3) });
    if (this.mode === 'normal') this.soundEvent(o.pos, Math.min(22, 5 + speed * 2.2 * Math.sqrt(OBJECT_TYPES[o.type].mass)), 'impact');
  }

  // ---------------------------------------------------------------- mining
  onMine(p, m) {
    const d = this.deposits.get(m.d); if (!d || !d.alive || p.state !== 'active') return;
    const t = now(); if (t - (p.lastMine || 0) < 280) return;
    const tool = [...this.objects.values()].find((o) => o.holder === p.id && o.type === 'pickaxe');
    if (!tool) return;
    // Validate the pickaxe head is actually near the deposit (server-known tool pose).
    const head = rotate(tool.q, PICKAXE_HEAD); const hp = [tool.pos[0] + head[0], tool.pos[1] + head[1], tool.pos[2] + head[2]];
    const centre = [d.pos[0], d.pos[1] + 0.45 * d.size, d.pos[2]];
    if (d3(hp, centre) > 1.6 * d.size + 0.6) return;
    p.lastMine = t;
    const sp = isNum(m.s) ? Math.max(0, Math.min(8, m.s)) : 2;
    const dmg = Math.min(1.6, 0.4 + sp * 0.3);
    const def = ORES[d.type];
    d.hp -= dmg; d.dmgAcc += dmg;
    const perChunk = def.hp / def.chunks;
    while (d.dmgAcc >= perChunk) {
      d.dmgAcc -= perChunk;
      const id = 'ore' + (++this.oreSeq);
      const o = this.makeObject(id, 'ore', [d.pos[0] + rand(-0.2, 0.2), d.pos[1] + d.size * 1.05, d.pos[2] + rand(-0.2, 0.2)]);
      o.ore = d.type; o.vel = [rand(-1, 1), 2.2, rand(-1, 1)]; o.w = [rand(-4, 4), rand(-4, 4), rand(-4, 4)];
      o.minedBy = p.accountId; o.lastHolderAcc = p.accountId;
      this.objects.set(id, o);
      this.broadcast({ t: 'ospawn', obj: this.objFull(o) });
    }
    if (d.hp <= 0) { d.alive = false; d.respawnAt = t + def.respawn * 1000; d.hp = 0; }
    this.broadcast({ t: 'dep', id: d.id, hp: r3(d.hp), alive: d.alive, hit: 1, by: p.id });
    this.soundEvent(centre, 20, 'mining');
    this.grant(p, 1, 0, null);
  }

  // ---------------------------------------------------------------- interactables
  onInteract(p, m) {
    const it = this.F.interactables.find((i) => i.id === m.i); if (!it || p.state !== 'active') return;
    const s = Math.max(1, p.fx.scale) * (p.form ? 1.5 : 1);
    if (Math.min(d3(p.lh, it.pos), d3(p.rh, it.pos)) > 0.9 * s && d3(p.head, it.pos) > 2.6 * s) return this.toast(p, 'TOO FAR AWAY');
    const t = now();
    if (t - (p.lastInteract?.[it.id] || 0) < (it.kind === 'valve' ? 40 : 600)) return;
    (p.lastInteract ||= {})[it.id] = t;
    switch (it.kind) {
      case 'switch': {
        const v = !this.fac.breakers[it.id];
        this.fac.breakers[it.id] = v;
        this.broadcast({ t: 'sfx', k: 'switch', pos: it.pos });
        if (v) { this.taskContribute('power', p); this.grant(p, 10, 0, null); }
        this.updatePower();
        break;
      }
      case 'lever': {
        const want = m.v ? true : false;
        if (want === this.fac.crusherOn) return;
        if (want && !this.fac.power) { this.toast(p, 'NO POWER - RESTORE BREAKERS'); this.broadcast({ t: 'sfx', k: 'denied', pos: it.pos }); return; }
        this.fac.crusherOn = want;
        this.broadcast({ t: 'sfx', k: 'lever', pos: it.pos });
        if (want) this.completeTask('crusher', p);
        break;
      }
      case 'valve': {
        if (!isNum(m.v)) return;
        const dv = Math.max(0, Math.min(40, Math.abs(m.v)));
        const task = this.tasks.find((x) => x.kind === 'vents');
        if (!task) { this.fac.vents = (this.fac.vents + dv) % 720; break; }
        task.progress = Math.min(task.goal, (task.progress || 0) + dv);
        task.contributors.add(p.accountId);
        this.fac.vents = task.progress;
        if (task.progress >= task.goal) this.completeTask('vents', p); else if (Math.floor(task.progress / 90) !== Math.floor((task.progress - dv) / 90)) this.broadcastTasks();
        if (t - (this.lastValveSfx || 0) > 400) { this.lastValveSfx = t; this.broadcast({ t: 'sfx', k: 'valve', pos: it.pos }); this.soundEvent(it.pos, 8, 'valve'); }
        break;
      }
      case 'button': {
        if (it.door) {
          const door = this.F.doors.find((d) => d.id === it.door);
          this.setDoor(it.door, !this.fac.doors[it.door], p.id);
          this.broadcast({ t: 'sfx', k: 'button', pos: it.pos });
          this.soundEvent([(door.min[0] + door.max[0]) / 2, 1, (door.min[2] + door.max[2]) / 2], 14, 'door');
        } else if (it.btm) {
          if (this.mode !== 'btm' || this.round.phase !== 'active' || p.form) return this.toast(p, 'BEACONS ONLY WORK DURING A HUNT');
          if (this.fac.beacons[it.id]) return;
          this.fac.beacons[it.id] = true;
          this.grant(p, 15, 5, 'BEACON ON');
          this.broadcast({ t: 'sfx', k: 'beacon', pos: it.pos });
          if (Object.values(this.fac.beacons).every(Boolean)) {
            this.setDoor('liftGate', true, p.id);
            this.broadcast({ t: 'announce', text: 'ALL BEACONS ON - FREIGHT LIFT OPEN' });
          }
          this.broadcast({ t: 'fac', fac: this.facPublic() });
          this.broadcast({ t: 'round', round: this.roundPublic() });
        }
        break;
      }
    }
    this.broadcast({ t: 'fac', fac: this.facPublic() });
  }

  updatePower() {
    const on = Object.values(this.fac.breakers).every(Boolean);
    if (on !== this.fac.power) {
      this.fac.power = on;
      if (!on) { this.fac.crusherOn = false; }
      this.broadcast({ t: 'announce', text: on ? 'POWER RESTORED' : 'POWER FAILURE - CHECK MAINTENANCE BREAKERS' });
      if (on) { this.completeTask('power', null); if (!this.tasks.some((t) => t.kind === 'crusher')) this.addTask('crusher'); }
      else if (!this.tasks.some((t) => t.kind === 'power')) this.addTask('power');
    }
  }

  // ---------------------------------------------------------------- tasks & economy
  addTask(kind) {
    if (this.tasks.some((t) => t.kind === kind)) return;
    const def = TASK_DEFS[kind];
    this.tasks.push({ id: ++this.taskSeq, kind, progress: 0, goal: def.goal || 1, contributors: new Set() });
    this.broadcastTasks();
  }
  taskContribute(kind, p) { const t = this.tasks.find((x) => x.kind === kind); if (t && p) t.contributors.add(p.accountId); }
  completeTask(kind, p) {
    const i = this.tasks.findIndex((x) => x.kind === kind); if (i < 0) return;
    const task = this.tasks[i];
    if (p) task.contributors.add(p.accountId);
    this.tasks.splice(i, 1);
    const def = TASK_DEFS[kind];
    for (const pl of this.players.values()) {
      if (task.contributors.has(pl.accountId)) { this.grant(pl, def.xp, def.bolts, def.label + ' COMPLETE'); this.award(pl, 'firstTask'); }
    }
    this.broadcast({ t: 'announce', text: def.label + ' - COMPLETE' });
    this.broadcastTasks();
    if (kind === 'deliver') setTimeout(() => this.mode === 'normal' && this.addTask('deliver'), 20000);
  }
  tasksPublic() { return this.tasks.map((t) => ({ id: t.id, kind: t.kind, label: TASK_DEFS[t.kind].label, desc: TASK_DEFS[t.kind].desc, where: TASK_DEFS[t.kind].where, progress: Math.floor(t.progress), goal: t.goal })); }
  broadcastTasks() { this.broadcast({ t: 'tasks', tasks: this.tasksPublic() }); }

  grant(p, xp, bolts, reason) {
    const a = p.account;
    a.xp += xp; a.bolts += bolts;
    let leveled = false;
    while (a.xp >= xpForLevel(a.level)) { a.xp -= xpForLevel(a.level); a.level++; leveled = true; a.bolts += 20 + a.level * 5; }
    p.dirty = true;
    if (reason) this.send(p, { t: 'reward', xp, bolts, reason });
    if (leveled) {
      this.send(p, { t: 'levelup', level: a.level });
      if (a.level >= 5) this.award(p, 'level5');
      if (a.level >= 10) this.award(p, 'level10');
      this.broadcastInfo(p);
    }
    this.manager.sendProfile(p);
  }
  award(p, key) {
    const a = p.account; if (a.achievements.includes(key)) return;
    a.achievements.push(key); a.bolts += ACHIEVEMENTS[key].bolts; p.dirty = true;
    this.send(p, { t: 'achievement', label: ACHIEVEMENTS[key].label, bolts: ACHIEVEMENTS[key].bolts });
    this.manager.sendProfile(p);
  }

  // ---------------------------------------------------------------- shop / customization
  onShop(p, m) {
    const a = p.account;
    if (m.t === 'shop.buy') {
      const c = COSMETIC_BY_ID[m.item]; if (!c) return;
      if (a.owned.includes(c.id)) return this.toast(p, 'ALREADY OWNED');
      if (a.level < c.level) return this.toast(p, 'REQUIRES LEVEL ' + c.level);
      if (a.bolts < c.price) return this.toast(p, 'NOT ENOUGH BOLTS');
      a.bolts -= c.price; a.owned.push(c.id); a.equipped[c.slot] = c.id; p.dirty = true;
      this.send(p, { t: 'purchased', item: c.id });
      this.manager.store.save(a); p.dirty = false;
    } else if (m.t === 'shop.equip') {
      if (!SLOTS.includes(m.slot)) return;
      if (m.item === null) delete a.equipped[m.slot];
      else { const c = COSMETIC_BY_ID[m.item]; if (!c || c.slot !== m.slot || !a.owned.includes(c.id)) return; a.equipped[m.slot] = c.id; }
      a.equipped = sanitizeEquipped(a.equipped, a.owned); p.dirty = true;
    } else if (m.t === 'customize') {
      if (typeof m.color !== 'string' || !HEX_RE.test(m.color)) return this.toast(p, 'INVALID COLOR');
      a.color = m.color.toLowerCase(); p.dirty = true;
    } else if (m.t === 'setName') {
      const r = checkName(m.name); if (!r.ok) return this.toast(p, r.reason);
      if (Date.now() - (p.lastRename || 0) < 10000) return this.toast(p, 'WAIT BEFORE RENAMING AGAIN');
      p.lastRename = Date.now(); a.name = r.name; p.name = r.name; p.dirty = true; this.sendRoster();
    }
    this.manager.sendProfile(p);
    this.broadcastInfo(p);
  }

  // ---------------------------------------------------------------- Be the Monster rounds
  roundPublic() {
    const r = this.round;
    return { phase: r.phase, endsAt: r.endsAt, serverNow: now(), monsterId: r.monsterId, monsterKind: this.roundMonsterKind, caught: r.caught, escaped: r.escaped, winner: r.winner, autoStartAt: r.autoStartAt, beacons: this.fac.beacons };
  }
  eligibleForRound() { return [...this.players.values()].filter((p) => !p.disconnectedAt); }
  maybeAutoStart() {
    if (this.mode !== 'btm' || this.round.phase !== 'waiting' || !this.isPublic) return;
    if (this.eligibleForRound().length >= ROUND.MIN_PLAYERS && !this.round.autoStartAt) {
      this.round.autoStartAt = now() + 20000;
      this.broadcast({ t: 'round', round: this.roundPublic() });
    }
  }
  startRound(by = null) {
    if (this.mode !== 'btm') return { ok: false, msg: 'SWITCH TO BE THE MONSTER MODE FIRST' };
    const players = this.eligibleForRound();
    if (players.length < ROUND.MIN_PLAYERS) return { ok: false, msg: 'NEED AT LEAST 2 PLAYERS' };
    if (this.round.phase === 'prep' || this.round.phase === 'active') return { ok: false, msg: 'ROUND ALREADY RUNNING' };
    let monster = this.forcedMonsterId && this.players.get(this.forcedMonsterId);
    if (!monster || monster.disconnectedAt) monster = players[Math.floor(Math.random() * players.length)];
    this.forcedMonsterId = null;
    // Reset objective state.
    this.fac.beacons = { beaconP: false, beaconS: false, beaconM: false };
    this.setDoor('liftGate', false); this.setDoor('shifterCage', false);
    this.round = { phase: 'prep', endsAt: now() + ROUND.PREP_SECONDS * 1000, monsterId: monster.id, survivors: players.filter((p) => p !== monster).map((p) => p.id), caught: [], escaped: [], winner: null, autoStartAt: 0 };
    let i = 0;
    for (const p of players) {
      p.state = 'active'; p.invulnUntil = 0; p.frozen = false;
      for (const o of this.objects.values()) if (o.holder === p.id) releaseObject(o, [0, 0, 0]);
      if (p === monster) { this.setForm(p, this.roundMonsterKind, 1); this.teleport(p, this.F.spawns.shifter, -Math.PI / 2); }
      else { this.setForm(p, null); this.teleport(p, this.F.spawns.lobby[i++ % this.F.spawns.lobby.length], 0); }
      this.broadcastInfo(p);
      this.send(p, { t: 'roleAssign', monster: p === monster, kind: this.roundMonsterKind });
    }
    this.broadcast({ t: 'round', round: this.roundPublic() });
    this.broadcast({ t: 'fac', fac: this.facPublic() });
    this.sendRoster();
    return { ok: true, msg: 'ROUND STARTING - ' + monster.name + ' IS THE MONSTER' };
  }
  endRound(winner = 'none') {
    if (this.round.phase !== 'prep' && this.round.phase !== 'active') return { ok: false, msg: 'NO ROUND RUNNING' };
    const r = this.round;
    r.phase = 'results'; r.winner = winner; r.endsAt = now() + ROUND.RESULTS_SECONDS * 1000;
    for (const p of this.players.values()) {
      if (p.disconnectedAt) continue;
      if (winner === 'none') continue;
      if (p.id === r.monsterId) {
        if (winner === 'monster') this.grant(p, 80 + (p.catches || 0) * 10, 40 + (p.catches || 0) * 10, 'MONSTER VICTORY');
        else this.grant(p, 25, 10, 'HUNT OVER');
      } else if (r.survivors.includes(p.id)) {
        const survived = !r.caught.includes(p.id);
        if (survived) { this.grant(p, 60 + (r.escaped.includes(p.id) ? 20 : 0), 30, 'SURVIVED THE HUNT'); this.award(p, 'survivor'); }
        else this.grant(p, 20, 5, 'CAUGHT - BETTER LUCK NEXT TIME');
      }
      p.catches = 0;
    }
    this.broadcast({ t: 'round', round: this.roundPublic() });
    return { ok: true, msg: 'ROUND ENDED' };
  }
  finishResults() {
    this.round = { phase: 'waiting', endsAt: 0, monsterId: null, survivors: [], caught: [], escaped: [], winner: null, autoStartAt: 0 };
    this.setDoor('liftGate', false); this.setDoor('shifterCage', true);
    let i = 0;
    for (const p of this.players.values()) {
      if (p.disconnectedAt) continue;
      p.state = 'active'; if (!(p.role === 'owner' && p.ownerForm)) this.setForm(p, null);
      this.teleport(p, this.F.spawns.lobby[i++ % this.F.spawns.lobby.length]);
      this.broadcastInfo(p);
    }
    this.broadcast({ t: 'round', round: this.roundPublic() });
    this.sendRoster();
    this.maybeAutoStart();
  }
  escape(p) {
    if (this.round.escaped.includes(p.id)) return;
    this.round.escaped.push(p.id); p.state = 'spectating';
    this.award(p, 'escaped');
    this.send(p, { t: 'escaped' });
    this.broadcast({ t: 'announce', text: p.name + ' ESCAPED' });
    this.broadcastInfo(p); this.sendRoster();
    this.checkRoundEnd();
  }
  checkRoundEnd() {
    const r = this.round; if (r.phase !== 'active' && r.phase !== 'prep') return;
    const monster = this.players.get(r.monsterId);
    if (!monster || monster.disconnectedAt) { this.endRound('survivors'); return; }
    const present = r.survivors.filter((id) => { const p = this.players.get(id); return p && !p.disconnectedAt; });
    const remaining = present.filter((id) => !r.caught.includes(id) && !r.escaped.includes(id));
    if (present.length === 0) { this.endRound('none'); return; }
    if (remaining.length === 0) this.endRound(r.escaped.length ? 'survivors' : 'monster');
  }

  // ---------------------------------------------------------------- facility events (Normal Mode)
  facilityEvents(t) {
    if (this.mode !== 'normal') return;
    const E = this.events;
    if (t > E.power) { E.power = t + rand(360e3, 540e3); if (this.fac.power) { const k = ['breaker1', 'breaker2', 'breaker3'][Math.floor(Math.random() * 3)]; this.fac.breakers[k] = false; this.fac.breakers[k === 'breaker1' ? 'breaker3' : 'breaker1'] = false; this.updatePower(); this.broadcast({ t: 'fac', fac: this.facPublic() }); this.broadcast({ t: 'sfx', k: 'powerDown', pos: [0, 5, 0] }); } }
    if (t > E.fuse) { E.fuse = t + rand(420e3, 600e3); if (this.fac.fuseOk && this.fac.crusherOn) { this.fac.fuseOk = false; this.addTask('fuse'); this.broadcast({ t: 'announce', text: 'FUSE BLOWN IN PROCESSING' }); this.broadcast({ t: 'fac', fac: this.facPublic() }); } }
    if (t > E.supply) { E.supply = t + rand(240e3, 360e3); this.addTask('supply'); }
    if (t > E.vents) { E.vents = t + rand(300e3, 480e3); this.fac.vents = 0; this.addTask('vents'); }
    if (t > E.morkite) { E.morkite = t + rand(420e3, 700e3); this.addTask('morkite'); }
  }

  processObjects(t, dt) {
    const Z = this.F.zones;
    for (const o of this.objects.values()) {
      if (o.pos[1] < -14) { // fell out of the world
        if (o.spawn) { o.pos = [...o.spawn]; o.vel = [0, 0, 0]; o.sleeping = false; o.dirty = true; } else { this.removeObject(o); continue; }
      }
      // Ore intake.
      if (o.type === 'ore' && !o.holder && this.F.inBox(o.pos, Z.hopper)) {
        const running = this.fac.power && this.fac.crusherOn && this.fac.fuseOk;
        if (running) {
          const since = this.hopperTimers.get(o.id) || t; this.hopperTimers.set(o.id, since);
          if (t - since > 1200) this.processOre(o);
        } else if (!this.hopperTimers.has(o.id + ':warned')) {
          this.hopperTimers.set(o.id + ':warned', t);
          const who = [...this.players.values()].find((p) => p.accountId === o.lastHolderAcc);
          if (who) this.toast(who, !this.fac.power ? 'NO POWER - CHECK MAINTENANCE' : !this.fac.fuseOk ? 'FUSE BLOWN - REPLACE IT' : 'CRUSHER IS OFF - PULL THE LEVER');
        }
      }
      // Fuse into fuse box.
      if (o.type === 'fuse' && !this.fac.fuseOk) {
        const fb = this.F.interactables.find((i) => i.id === 'fusebox');
        if (d3(o.pos, fb.pos) < 0.4) {
          this.fac.fuseOk = true;
          const p = this.players.get(o.holder || o.lastHolder);
          this.respawnObject(o);
          this.broadcast({ t: 'sfx', k: 'fuse', pos: fb.pos });
          this.completeTask('fuse', p || null);
          this.broadcast({ t: 'fac', fac: this.facPublic() });
        }
      }
      // Supply crate delivered.
      if (o.type === 'supply' && this.F.inBox(o.pos, Z.dock) && this.tasks.some((x) => x.kind === 'supply')) {
        const p = this.players.get(o.holder || o.lastHolder);
        if (o.holder) { const h = this.players.get(o.holder); if (h) this.send(h, { t: 'forceRelease', o: o.id }); }
        this.completeTask('supply', p || null);
        setTimeout(() => this.respawnObject(o), 3000);
      }
      stepObject(o, this.F.world, dt, (obj, sp) => this.onImpact(obj, sp));
    }
    if (this.fac.crusherOn && this.fac.power && t - this.lastCrusherNoise > 4000) { this.lastCrusherNoise = t; this.soundEvent([10.5, 2, -38], 16, 'machine'); }
  }
  processOre(o) {
    const def = ORES[o.ore] || ORES.coal;
    const p = [...this.players.values()].find((x) => x.accountId === o.lastHolderAcc);
    this.removeObject(o);
    this.broadcast({ t: 'sfx', k: 'crush', pos: [-12, 1.5, -38] });
    if (p) {
      this.grant(p, def.xp, def.bolts, def.label + ' PROCESSED');
      this.award(p, 'firstOre');
      if (o.ore === 'morkite') this.award(p, 'morkite');
      p.account.stats.ore = (p.account.stats.ore || 0) + 1;
    }
    const deliver = this.tasks.find((x) => x.kind === 'deliver');
    if (deliver) { deliver.progress++; if (p) deliver.contributors.add(p.accountId); if (deliver.progress >= deliver.goal) this.completeTask('deliver', p); else this.broadcastTasks(); }
    if (o.ore === 'morkite') this.completeTask('morkite', p);
  }
  removeObject(o) { this.objects.delete(o.id); this.hopperTimers.delete(o.id); this.hopperTimers.delete(o.id + ':warned'); this.broadcast({ t: 'odel', o: o.id }); }
  respawnObject(o) {
    if (!o.spawn) return this.removeObject(o);
    if (o.holder) { const h = this.players.get(o.holder); if (h) this.send(h, { t: 'forceRelease', o: o.id }); }
    o.holder = null; o.hand = null; o.pos = [...o.spawn]; o.vel = [0, 0, 0]; o.w = [0, 0, 0]; o.q = [0, 0, 0, 1]; o.sleeping = false; o.dirty = true;
    this.broadcast({ t: 'release', o: o.id });
  }

  // ---------------------------------------------------------------- main tick
  tick(dt) {
    const t = now();
    for (const m of this.monsters) m.update(dt);
    this.processObjects(t, dt);
    for (const d of this.deposits.values()) if (!d.alive && t > d.respawnAt) { d.alive = true; d.hp = ORES[d.type].hp; d.dmgAcc = 0; this.broadcast({ t: 'dep', id: d.id, hp: d.hp, alive: true }); }
    this.facilityEvents(t);
    // Rounds.
    const r = this.round;
    if (this.mode === 'btm') {
      if (r.phase === 'waiting' && r.autoStartAt && t > r.autoStartAt) { r.autoStartAt = 0; const res = this.startRound(); if (!res.ok) this.broadcast({ t: 'round', round: this.roundPublic() }); }
      else if (r.phase === 'prep' && t > r.endsAt) { r.phase = 'active'; r.endsAt = t + this.roundSeconds * 1000; this.setDoor('shifterCage', true); this.broadcast({ t: 'round', round: this.roundPublic() }); this.broadcast({ t: 'announce', text: 'THE HUNT HAS BEGUN' }); }
      else if (r.phase === 'active' && t > r.endsAt) this.endRound('survivors');
      else if (r.phase === 'results' && t > r.endsAt) this.finishResults();
    }
    this.sendSnapshot(t);
  }

  sendSnapshot(t) {
    const pl = [];
    let anyInvisible = false;
    for (const p of this.players.values()) {
      if (p.disconnectedAt) continue;
      if (p.fx.invisible) anyInvisible = true;
      pl.push([p.id, ...p.head.map(r3), ...p.headQ.map(r3), ...p.lh.map(r3), ...p.lq.map(r3), ...p.rh.map(r3), ...p.rq.map(r3), ...p.grips.map((g) => Math.round(g * 100) / 100), p.talking ? 1 : 0, ...p.body.map(r3)]);
    }
    const ms = this.monsters.filter((m) => m.enabled).map((m) => m.snapshot());
    const os = [];
    for (const o of this.objects.values()) if (o.dirty) { os.push([o.id, ...o.pos.map(r3), ...o.q.map(r3), o.holder || 0]); o.dirty = false; }
    const base = { t: 's', ts: t, m: ms, o: os };
    if (!anyInvisible) { this.broadcast({ ...base, p: pl }); return; }
    for (const viewer of this.players.values()) {
      const filtered = pl.filter((row) => { const p = this.players.get(row[0]); return this.visibleTo(p, viewer); });
      this.send(viewer, { ...base, p: filtered });
    }
  }
}

// Rotate vector v by quaternion q (x,y,z,w).
export function rotate(q, v) {
  const [x, y, z, w] = q; const [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

export { MIN_SCALE, MAX_SCALE };
