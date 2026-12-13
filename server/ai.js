// Facility monster AI (server authoritative).
// Hierarchical state machine: IDLE -> PATROL -> (hear) INVESTIGATE -> (see) CHASE -> SEARCH -> PATROL.
// Monsters only know what they perceive: sight (cone + range + line of sight) and sound events.

import { MONSTERS } from '../shared/constants.js';

const rand = (a, b) => a + Math.random() * (b - a);
const dist2 = (a, b) => { const dx = a[0] - b[0], dz = a[2] - b[2]; return dx * dx + dz * dz; };
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class MonsterAI {
  constructor(room, kind, id, homeZones, startNode) {
    this.room = room; this.F = room.F; this.kind = kind; this.id = id;
    this.def = MONSTERS[kind];
    this.homeZones = homeZones;
    const n = this.F.nav.nodes[startNode];
    this.pos = [...n.pos]; this.yaw = Math.random() * Math.PI * 2; this.speed = 0;
    this.state = 'idle'; this.stateTime = 0; this.timer = rand(...this.def.idleTime);
    this.anim = 'idle';
    this.path = []; this.goal = null;
    this.targetId = null; this.lastKnown = null; this.unseenTime = 0;
    this.awareness = 0;                       // 0..1 detection meter
    this.searchOrigin = null;
    this.cooldown = 0;
    this.perceiveTimer = Math.random() * 0.2;
    this.recentNodes = [];
    this.enabled = true; this.visible = true;
    this.speedMul = 1;
    this.edgeKind = 'walk';
    this.smashDoor = null; this.smashTime = 0;
    this.lastSfx = 0;
  }

  setState(s) {
    if (this.state === s) return;
    this.state = s; this.stateTime = 0;
    if (s === 'chase') this.room.monsterSfx(this, 'alert');
  }

  // ---- Perception ----------------------------------------------------------
  hear(ev) {
    if (!this.enabled || this.state === 'chase' || this.cooldown > 0) return;
    const r = ev.loudness * this.def.hearing;
    if (dist3(ev.pos, this.pos) > r) return;
    if (this.F.inBox(ev.pos, this.F.zones.lobbySafe)) return;
    this.searchOrigin = [...ev.pos];
    this.goTo(ev.pos);
    this.setState('investigate');
    this.room.monsterSfx(this, 'curious');
  }

  eye() { return [this.pos[0], this.pos[1] + this.def.eyeHeight, this.pos[2]]; }

  canSee(p) {
    const head = p.head;
    const d = dist3(head, this.pos);
    if (d > this.def.sightRange) return false;
    const close = d < (this.kind === 'crawler' ? 2.5 : 3.0);
    if (!close) {
      const ang = Math.atan2(head[0] - this.pos[0], head[2] - this.pos[2]);
      if (Math.abs(wrapAngle(ang - this.yaw)) > this.def.sightFov / 2) return false;
    }
    return this.F.world.lineOfSight(this.eye(), head);
  }

  perceive(dt) {
    let best = null, bestD = Infinity;
    for (const p of this.room.huntablePlayers()) {
      if (!this.canSee(p)) continue;
      const d = dist3(p.head, this.pos);
      if (d < bestD) { best = p; bestD = d; }
    }
    if (best) {
      // Closer targets are noticed faster. Fast-moving players are noticed faster too.
      const rate = (1.6 - Math.min(1.2, bestD / this.def.sightRange)) * (1 + Math.min(1, best.speed / 4));
      this.awareness = Math.min(1, this.awareness + rate * dt * (this.state === 'investigate' || this.state === 'search' ? 1.8 : 1.0));
      if (this.awareness >= 1 || bestD < 2.0) {
        this.targetId = best.id; this.lastKnown = [...best.head]; this.unseenTime = 0; this.targetVisible = true;
        this.setState('chase');
      }
    } else {
      this.awareness = Math.max(0, this.awareness - dt * 0.25);
    }
    return best;
  }

  // ---- Navigation -------------------------------------------------------------
  nearestNode(p, needLos = true) {
    let best = null, bd = Infinity;
    for (const n of Object.values(this.F.nav.nodes)) {
      const d = dist2(n.pos, p) + (n.pos[1] - p[1]) ** 2 * 4;
      if (d >= bd) continue;
      if (needLos && d > 1 && !this.F.world.lineOfSight([p[0], p[1] + 1.0, p[2]], [n.pos[0], n.pos[1] + 1.0, n.pos[2]])) continue;
      best = n; bd = d;
    }
    return best || (needLos ? this.nearestNode(p, false) : null);
  }

  edgeUsable(e) {
    if (e.kind === 'climb' && !this.def.canClimb) return false;
    if (e.door && !this.room.doorOpen(e.door) && this.kind !== 'brute') return false;
    return true;
  }

  astar(startId, goalId) {
    const nodes = this.F.nav.nodes;
    const open = new Map([[startId, 0]]); const came = {}; const g = { [startId]: 0 };
    const h = (id) => Math.sqrt(dist2(nodes[id].pos, nodes[goalId].pos));
    const f = { [startId]: h(startId) };
    while (open.size) {
      let cur = null, cf = Infinity;
      for (const id of open.keys()) if (f[id] < cf) { cf = f[id]; cur = id; }
      if (cur === goalId) { const out = [cur]; while (came[cur]) { cur = came[cur]; out.unshift(cur); } return out; }
      open.delete(cur);
      for (const e of nodes[cur].links) {
        if (!this.edgeUsable(e)) continue;
        const nb = e.a === cur ? e.b : e.a;
        let cost = Math.sqrt(dist2(nodes[cur].pos, nodes[nb].pos));
        if (e.door && !this.room.doorOpen(e.door)) cost += 25; // brute must smash through
        if (e.kind === 'climb') cost += 3;
        const ng = g[cur] + cost;
        if (g[nb] === undefined || ng < g[nb]) { came[nb] = cur; g[nb] = ng; f[nb] = ng + h(nb); open.set(nb, true); }
      }
    }
    return null;
  }

  goTo(p) {
    const from = this.nearestNode(this.pos), to = this.nearestNode(p);
    const route = from && to ? this.astar(from.id, to.id) : null;
    this.path = route ? route.map((id) => ({ id, pos: this.F.nav.nodes[id].pos })) : [];
    // Skip the first node if we are already past it.
    if (this.path.length > 1 && dist2(this.path[0].pos, this.pos) < 1.5) this.path.shift();
    this.goal = [...p];
    this.path.push({ id: null, pos: [...p] });
  }

  pickPatrolNode() {
    const all = Object.values(this.F.nav.nodes).filter((n) => this.homeZones.includes(n.zone) && !this.recentNodes.includes(n.id));
    const choices = all.length ? all : Object.values(this.F.nav.nodes);
    const n = choices[Math.floor(Math.random() * choices.length)];
    this.recentNodes.push(n.id); if (this.recentNodes.length > 5) this.recentNodes.shift();
    return n;
  }

  directClear(target) {
    const a = [this.pos[0], this.pos[1] + 0.7, this.pos[2]], b = [target[0], target[1] + 0.7, target[2]];
    const c = [this.pos[0], this.pos[1] + 1.4, this.pos[2]], d = [target[0], target[1] + 1.4, target[2]];
    return this.F.world.lineOfSight(a, b) && this.F.world.lineOfSight(c, d) && Math.abs(target[1] - this.pos[1]) < 1.2;
  }

  // Move along the current path. Returns true on arrival at the final point.
  followPath(dt, desiredSpeed) {
    if (!this.path.length) { this.speed = Math.max(0, this.speed - this.def.accel * dt); return true; }
    const wp = this.path[0];
    // Door handling (brute smashes closed doors on its route).
    if (this.path.length >= 1 && this.prevNode) {
      const e = this.F.nav.edges.find((ed) => ed.door && ((ed.a === this.prevNode && ed.b === wp.id) || (ed.b === this.prevNode && ed.a === wp.id)));
      if (e && !this.room.doorOpen(e.door)) {
        const door = this.F.doors.find((d) => d.id === e.door);
        const c = [(door.min[0] + door.max[0]) / 2, 0, (door.min[2] + door.max[2]) / 2];
        if (Math.sqrt(dist2(c, this.pos)) < 2.2) {
          if (this.kind === 'brute') { this.smashDoor = e.door; this.smashTime = 1.6; this.speed = 0; return false; }
          this.path = []; return true;
        }
      }
    }
    const dx = wp.pos[0] - this.pos[0], dz = wp.pos[2] - this.pos[2];
    const d = Math.hypot(dx, dz);
    const edge = this.prevNode && wp.id ? this.F.nav.edges.find((ed) => (ed.a === this.prevNode && ed.b === wp.id) || (ed.b === this.prevNode && ed.a === wp.id)) : null;
    this.edgeKind = edge ? edge.kind : 'walk';
    if (d < 0.6) {
      if (wp.id) this.prevNode = wp.id;
      this.path.shift();
      return this.path.length === 0;
    }
    this.steer(dx, dz, d, dt, this.edgeKind === 'climb' ? desiredSpeed * 0.6 : desiredSpeed);
    // Height follows floor; climb edges interpolate between nodes.
    if (this.edgeKind === 'climb' && this.prevNode) {
      const a = this.F.nav.nodes[this.prevNode].pos, b = wp.pos;
      const tot = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const t = 1 - Math.min(1, Math.hypot(b[0] - this.pos[0], b[2] - this.pos[2]) / tot);
      this.pos[1] = a[1] + (b[1] - a[1]) * Math.min(1, t * 1.6);
    } else {
      const f = this.F.floorAt(this.pos[0], this.pos[2]);
      if (f !== null) this.pos[1] += (f - this.pos[1]) * Math.min(1, dt * 8);
    }
    return false;
  }

  steer(dx, dz, d, dt, desiredSpeed) {
    const want = Math.atan2(dx, dz);
    const err = wrapAngle(want - this.yaw);
    const maxTurn = this.def.turnRate * dt;
    this.yaw = wrapAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, err)));
    // Heavy monsters slow down when facing away from their heading.
    const align = Math.max(0.15, Math.cos(Math.min(Math.PI / 2, Math.abs(err))));
    const target = desiredSpeed * align * this.speedMul;
    this.speed += Math.max(-this.def.accel * dt, Math.min(this.def.accel * dt, target - this.speed));
    const step = Math.min(d, this.speed * dt);
    const nx = this.pos[0] + (dx / d) * step, nz = this.pos[2] + (dz / d) * step;
    // Never enter the lobby safe zone.
    const S = this.F.zones.lobbySafe;
    if (nx > S.min[0] - 0.5 && nx < S.max[0] + 0.5 && nz > S.min[2] - 0.5 && nz < S.max[2] + 0.5) { this.speed = 0; return; }
    this.pos[0] = nx; this.pos[2] = nz;
  }

  // ---- Update ------------------------------------------------------------------------
  update(dt) {
    if (!this.enabled) { this.anim = 'idle'; return; }
    this.stateTime += dt;
    if (this.cooldown > 0) this.cooldown -= dt;

    if (this.smashTime > 0) {
      this.smashTime -= dt; this.anim = 'smash';
      if (this.smashTime <= 0) { this.room.setDoor(this.smashDoor, true, 'brute'); this.room.soundEvent(this.pos, 30, 'smash'); this.smashDoor = null; }
      return;
    }

    this.perceiveTimer -= dt;
    let seen = null;
    if (this.perceiveTimer <= 0 && this.cooldown <= 0) {
      this.perceiveTimer = 0.2;
      if (this.state === 'chase') {
        const t = this.room.players.get(this.targetId);
        this.targetVisible = !!(t && this.room.isHuntable(t) && this.canSee(t));
      } else seen = this.perceive(0.2);
    }

    const D = this.def;
    switch (this.state) {
      case 'idle': {
        this.speed = Math.max(0, this.speed - D.accel * dt);
        this.anim = 'idle';
        this.timer -= dt;
        if (this.stateTime > 1.2 && this.stateTime < 2.4) this.yaw = wrapAngle(this.yaw + dt * 0.8 * (this.id.charCodeAt(1) % 2 ? 1 : -1));
        if (this.timer <= 0) { this.goTo(this.pickPatrolNode().pos); this.setState('patrol'); }
        break;
      }
      case 'patrol': {
        this.anim = 'walk';
        if (this.followPath(dt, D.walkSpeed)) { this.timer = rand(...D.idleTime); this.setState('idle'); }
        if (this.stateTime > 45) { this.timer = 1; this.setState('idle'); }
        break;
      }
      case 'investigate': {
        this.anim = 'walk';
        const arrived = this.followPath(dt, (D.walkSpeed + D.runSpeed) * 0.5);
        if (arrived || this.stateTime > 30) { this.lastKnown = this.searchOrigin; this.timer = D.searchTime * 0.5; this.setState('search'); }
        break;
      }
      case 'chase': {
        this.anim = 'run';
        const t = this.room.players.get(this.targetId);
        const valid = t && this.room.isHuntable(t);
        if (!valid) { this.timer = D.searchTime; this.setState('search'); this.goTo(this.lastKnown || this.pos); break; }
        const visible = this.targetVisible !== false;
        if (visible) { this.lastKnown = [...t.head]; this.unseenTime = 0; } else this.unseenTime += dt;
        if (this.unseenTime > D.loseSightTime) {
          this.timer = D.searchTime; this.goTo(this.lastKnown); this.setState('search');
          this.room.monsterSfx(this, 'lost');
          break;
        }
        const tgt = [t.head[0], t.head[1] - 1.2, t.head[2]];
        if (visible && this.directClear(tgt)) {
          const dx = tgt[0] - this.pos[0], dz = tgt[2] - this.pos[2]; const d = Math.hypot(dx, dz);
          if (d > 0.3) this.steer(dx, dz, d, dt, D.runSpeed);
          const f = this.F.floorAt(this.pos[0], this.pos[2]); if (f !== null) this.pos[1] += (f - this.pos[1]) * Math.min(1, dt * 8);
          this.path = []; this.prevNode = null;
        } else {
          if (!this.path.length || this.stateTime % 1 < dt) this.goTo(this.lastKnown);
          this.followPath(dt, D.runSpeed);
        }
        if (dist3(t.head, [this.pos[0], this.pos[1] + D.eyeHeight * 0.7, this.pos[2]]) < D.catchRange + 0.35) {
          this.room.catchPlayer(t, this);
          this.cooldown = 6; this.awareness = 0; this.targetId = null;
          this.goTo(this.pickPatrolNode().pos); this.setState('patrol');
          this.anim = 'catch';
        }
        if (Date.now() - this.lastSfx > 2500) { this.lastSfx = Date.now(); this.room.monsterSfx(this, 'chase'); }
        break;
      }
      case 'search': {
        this.anim = 'search';
        this.timer -= dt;
        if (this.followPath(dt, D.walkSpeed * 1.1)) {
          // Wander between nearby nodes around the last known position.
          const origin = this.lastKnown || this.pos;
          const near = Object.values(this.F.nav.nodes).filter((n) => dist2(n.pos, origin) < 160 && n.id !== this.prevNode);
          const n = near.length ? near[Math.floor(Math.random() * near.length)] : this.pickPatrolNode();
          this.goTo(n.pos);
        }
        if (this.timer <= 0) { this.targetId = null; this.goTo(this.pickPatrolNode().pos); this.setState('patrol'); }
        break;
      }
    }
    if (this.edgeKind === 'climb' && this.path.length && this.speed > 0.1) this.anim = 'climb';
  }

  snapshot() {
    return [this.id, this.kind, +this.pos[0].toFixed(2), +this.pos[1].toFixed(2), +this.pos[2].toFixed(2), +this.yaw.toFixed(3), this.anim, +this.speed.toFixed(2), this.visible ? 1 : 0];
  }
}
