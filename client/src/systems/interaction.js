// Hand interactions: grabbing/throwing shared objects, switches, levers, valves, buttons,
// physical mining with the pickaxe, and monster catching. The server validates everything.
import * as THREE from 'three';
import { OBJECT_TYPES, PICKAXE_HEAD } from '../../../shared/objects.js';

const PICK_ROT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.25, 0, 0));

export class Interaction {
  constructor(game) {
    this.game = game;
    this.held = [null, null];
    this.hist = [[], []];
    this.lastMine = 0; this.lastCatch = new Map();
    this.prevTip = [new THREE.Vector3(), new THREE.Vector3()];
    this.valveSend = 0;
  }

  handOf(i) { return i === 0 ? this.game.input.left : this.game.input.right; }

  update(dt, vh) {
    const G = this.game, input = G.input, now = performance.now();
    const s = G.scale;
    for (let i = 0; i < 2; i++) {
      const h = this.handOf(i), hand = vh[i];
      if (!hand) continue;
      const tip = hand.pos.clone().add(new THREE.Vector3(0, 0, -0.1 * s).applyQuaternion(hand.quat));
      // History for throw velocity.
      this.hist[i].push({ t: now, p: hand.pos.clone(), q: hand.quat.clone() }); if (this.hist[i].length > 6) this.hist[i].shift();
      if (G.form) { this.monsterCatch(i, hand, now); continue; }
      if (G.uiBlocking && i === (G.settings.leftHanded ? 0 : 1)) continue;
      if (h.pressed.squeeze && !this.held[i]) this.tryGrab(i, hand);
      if (h.released.squeeze && this.held[i]) this.release(i);
      const pressAny = h.pressed.trigger || h.pressed.squeeze;
      for (const v of G.worldfx.inter.values()) {
        const it = v.it; const wp = v.group.getWorldPosition(new THREE.Vector3());
        const near = hand.pos.distanceTo(wp) < (v.radius || 0.15) * Math.max(1, s);
        const pokeIn = tip.distanceTo(wp) < 0.08 * Math.max(1, s) && this.prevTip[i].distanceTo(wp) >= 0.08 * Math.max(1, s);
        if (it.kind === 'switch' && near && (pressAny || pokeIn)) this.interact(it, i);
        if (it.kind === 'button' && (pokeIn || (near && pressAny))) { this.interact(it, i); v.pressT = 0.25; }
        if ((it.kind === 'lever' || it.kind === 'valve') && near && h.pressed.squeeze && !this.held[i]) { this.held[i] = { inter: v, lastAng: null }; v.held = true; input.haptic(h, 0.3, 20); }
      }
      this.prevTip[i].copy(tip);
      const hd = this.held[i];
      if (hd && hd.obj) this.follow(hd, hand, dt);
      if (hd && hd.inter) this.driveInter(hd, hand, i, dt);
    }
    this.mineCheck(now);
  }

  // ---------------------------------------------------------------- objects
  tryGrab(i, hand) {
    const G = this.game; let best = null, bd = Infinity;
    for (const o of G.remote.objects.values()) {
      if (o.localHeld || (o.holder && o.holder !== G.myId)) continue;
      const r = (OBJECT_TYPES[o.type].radius + 0.12) * Math.max(1, G.scale);
      const d = o.mesh.position.distanceTo(hand.pos);
      if (d < r && d < bd) { best = o; bd = d; }
    }
    if (!best) return;
    const o = best;
    const handM = new THREE.Matrix4().compose(hand.pos, hand.quat, new THREE.Vector3(1, 1, 1));
    let offPos, offQ;
    if (o.type === 'pickaxe') { offQ = PICK_ROT.clone(); offPos = new THREE.Vector3(0, 0.24, 0).applyQuaternion(offQ); }
    else {
      const rel = handM.clone().invert().multiply(new THREE.Matrix4().compose(o.mesh.position, o.mesh.quaternion, new THREE.Vector3(1, 1, 1)));
      offPos = new THREE.Vector3(); offQ = new THREE.Quaternion(); rel.decompose(offPos, offQ, new THREE.Vector3());
    }
    o.localHeld = true; o.hand = i;
    this.held[i] = { obj: o, offPos, offQ, heavy: !!OBJECT_TYPES[o.type].heavy, mass: OBJECT_TYPES[o.type].mass, hist: [] };
    G.net.send({ t: 'grab', o: o.id, hand: i === 0 ? 'l' : 'r' });
    G.audio.grab(o.mesh.position); G.input.haptic(this.handOf(i), 0.5 * G.settings.hapticStrength, 25);
  }
  follow(hd, hand, dt) {
    const o = hd.obj;
    const tp = hand.pos.clone().add(hd.offPos.clone().applyQuaternion(hand.quat));
    const tq = hand.quat.clone().multiply(hd.offQ);
    // Heavy objects lag behind the hand (they feel heavier).
    const k = hd.heavy ? Math.min(1, dt * 24 / Math.sqrt(hd.mass)) : 1;
    o.mesh.position.lerp(tp, k); o.mesh.quaternion.slerp(tq, k);
    hd.hist.push({ t: performance.now(), p: o.mesh.position.clone(), q: o.mesh.quaternion.clone() }); if (hd.hist.length > 5) hd.hist.shift();
  }
  release(i) {
    const hd = this.held[i]; this.held[i] = null;
    if (!hd) return;
    if (hd.inter) { hd.inter.held = false; return; }
    const o = hd.obj; o.localHeld = false;
    const a = hd.hist[0], b = hd.hist[hd.hist.length - 1];
    let v = [0, 0, 0], w = [0, 0, 0];
    if (a && b && b.t > a.t) {
      const dt = (b.t - a.t) / 1000;
      const dv = b.p.clone().sub(a.p).divideScalar(dt); v = dv.toArray();
      const dq = b.q.clone().multiply(a.q.clone().invert()); const ang = 2 * Math.acos(Math.min(1, Math.abs(dq.w)));
      if (ang > 1e-3) { const ax = new THREE.Vector3(dq.x, dq.y, dq.z).normalize().multiplyScalar(ang / dt * Math.sign(dq.w)); w = ax.toArray(); }
    }
    this.game.net.send({ t: 'release', o: o.id, v, w });
    o.buf = [{ t: this.game.net.serverNow() - 200, pos: o.mesh.position.toArray(), q: o.mesh.quaternion.toArray() }];
  }
  forceRelease(id) { for (let i = 0; i < 2; i++) if (this.held[i] && this.held[i].obj && this.held[i].obj.id === id) { this.held[i].obj.localHeld = false; this.held[i] = null; } }
  denied(id) { this.forceRelease(id); }
  releaseAll() { for (let i = 0; i < 2; i++) if (this.held[i]) this.release(i); }
  heldPoses() {
    const out = [];
    for (const hd of this.held) if (hd && hd.obj) out.push([hd.obj.id, ...hd.obj.mesh.position.toArray().map((v) => +v.toFixed(3)), ...hd.obj.mesh.quaternion.toArray().map((v) => +v.toFixed(4))]);
    return out;
  }

  // ---------------------------------------------------------------- levers / valves / switches
  interact(it, i, v) {
    const G = this.game;
    G.net.send({ t: 'interact', i: it.id, v });
    G.input.haptic(this.handOf(i), 0.6 * G.settings.hapticStrength, 30);
  }
  driveInter(hd, hand, i, dt) {
    const v = hd.inter, it = v.it, G = this.game;
    if (!this.handOf(i).squeeze || hand.pos.distanceTo(v.group.getWorldPosition(new THREE.Vector3())) > 0.6 * Math.max(1, G.scale)) { this.release(i); return; }
    const local = v.group.worldToLocal(hand.pos.clone());
    if (it.kind === 'lever') {
      const ang = THREE.MathUtils.clamp(Math.atan2(local.z, Math.max(0.05, local.y)), -0.75, 0.75);
      v.moving.rotation.x = ang;
      const on = G.fac?.crusherOn;
      if (ang > 0.55 && !on && !hd.sent) { this.interact(it, i, 1); hd.sent = true; }
      if (ang < -0.55 && on && !hd.sent) { this.interact(it, i, 0); hd.sent = true; }
      if (Math.abs(ang) < 0.3) hd.sent = false;
    } else if (it.kind === 'valve') {
      const ang = Math.atan2(local.y, local.x);
      if (hd.lastAng !== null) {
        let d = ang - hd.lastAng; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        v.moving.rotation.z += d;
        hd.acc = (hd.acc || 0) + Math.abs(d) * 180 / Math.PI;
        if (performance.now() - this.valveSend > 90 && hd.acc > 2) { this.valveSend = performance.now(); this.interact(it, i, Math.min(40, hd.acc)); hd.acc = 0; }
      }
      hd.lastAng = ang;
    }
  }

  // ---------------------------------------------------------------- mining
  mineCheck(now) {
    const G = this.game;
    for (const hd of this.held) {
      if (!hd || !hd.obj || hd.obj.type !== 'pickaxe') continue;
      const head = hd.obj.mesh.localToWorld(new THREE.Vector3(...PICKAXE_HEAD));
      const prev = hd.prevHead || head.clone(); hd.prevHead = head.clone();
      const speed = head.distanceTo(prev) / Math.max(1 / 120, G.dt);
      if (speed < 1.4 || now - this.lastMine < 300) continue;
      for (const [id, d] of G.worldfx.deposits) {
        if (!d.alive) continue;
        const c = new THREE.Vector3(d.def.pos[0], d.def.pos[1] + 0.45 * d.def.size, d.def.pos[2]);
        if (head.distanceTo(c) < 0.62 * d.def.size + 0.12) {
          this.lastMine = now;
          G.net.send({ t: 'mine', d: id, s: +speed.toFixed(2) });
          G.audio.mine(head, d.def.type);
          G.worldfx.burst(d.def.pos, 0x888888);
          G.input.haptic(this.handOf(hd.obj.hand), 0.9 * G.settings.hapticStrength, 60);
          break;
        }
      }
    }
  }

  // ---------------------------------------------------------------- monster catching
  monsterCatch(i, hand, now) {
    const G = this.game;
    for (const p of G.remote.players.values()) {
      if (p.info.form || p.info.state !== 'active' || !p.lastHead) continue;
      const body = p.lastHead.clone().add(new THREE.Vector3(0, -0.45, 0));
      if (Math.min(hand.pos.distanceTo(p.lastHead), hand.pos.distanceTo(body)) < 0.55 * Math.max(1, G.formScale)) {
        if (now - (this.lastCatch.get(p.id) || 0) < 800) continue;
        this.lastCatch.set(p.id, now);
        G.net.send({ t: 'catch', target: p.id });
        G.input.haptic(this.handOf(i), 1, 80);
      }
    }
  }
}
