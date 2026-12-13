// Gorilla-style physical arm locomotion.
// Virtual hands are swept against the world; while a hand is in contact it stays planted and the
// body moves by the inverse of the tracked hand motion. Releasing converts recent body velocity into
// a capped jump. The head is a sphere that slides along geometry. No sticks, no teleporting.
import * as THREE from 'three';
import { LOCO } from '../../../shared/constants.js';

const v3 = () => new THREE.Vector3();
const toArr = (v) => [v.x, v.y, v.z];

export class Locomotion {
  constructor(world, rig, camera) {
    this.world = world; this.rig = rig; this.camera = camera;
    this.hands = [v3(), v3()]; this.colliding = [false, false]; this.mats = [null, null];
    this.velocity = v3(); this.history = []; this.wasAny = false;
    this.initialized = false;
    this.settings = { armScale: 1, jumpMul: 1, handOffset: 0.0, boost: 1.35 };
    this.fx = { scale: 1, speedMul: 1, fly: false, flySpeed: 6, noclip: false, gravity: 1, jumpBoost: 1, selfFrozen: false };
    this.form = { armScale: 1, speedScale: 1 };
    this.frozen = false;
    this.headContact = false; this.grounded = false;
    this.events = [];
    this._head = v3(); this._tmp = v3();
  }

  get scale() { return this.rig.scale.x; }

  reset() {
    this.initialized = false; this.velocity.set(0, 0, 0); this.history = []; this.colliding = [false, false]; this.wasAny = false;
  }

  // Move the rig so the head lands at `pos` (feet position) + tracked head height.
  teleport(pos, yaw = null) {
    this.camera.updateMatrixWorld(true);
    if (yaw !== null) {
      const head = this.camera.getWorldPosition(v3());
      const camYaw = Math.atan2(-this.camera.getWorldDirection(v3()).x, -this.camera.getWorldDirection(v3()).z);
      this.rotateAroundHead(yaw - camYaw, head);
    }
    this.rig.updateMatrixWorld(true);
    const head = this.camera.getWorldPosition(v3());
    this.rig.position.x += pos[0] - head.x;
    this.rig.position.z += pos[2] - head.z;
    this.rig.position.y = pos[1];
    this.rig.updateMatrixWorld(true);
    this.reset();
  }

  rotateAroundHead(angle, head = null) {
    this.rig.updateMatrixWorld(true);
    const h = head || this.camera.getWorldPosition(v3());
    const p = this.rig.position.clone().sub(h).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle).add(h);
    this.rig.position.copy(p); this.rig.rotation.y += angle;
    this.rig.updateMatrixWorld(true);
    for (const hand of this.hands) hand.sub(h).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle).add(h);
  }

  push(v) { this.velocity.add(new THREE.Vector3(...v).multiplyScalar(this.scale)); this.colliding = [false, false]; this.history = []; }

  // raw: [{pos, quat}] world-space grip poses. flyInput: {active, dir}
  update(dt, raw, flyInput = null) {
    dt = Math.min(dt, 1 / 30);
    this.events.length = 0;
    const s = this.scale, fx = this.fx;
    this.camera.updateMatrixWorld(true);
    const head = this.camera.getWorldPosition(this._head);
    const headR = LOCO.HEAD_RADIUS * s, handR = LOCO.HAND_RADIUS * s;
    // Movement strength = longer reach (each push covers more ground) + stronger release.
    const armScale = this.settings.armScale * this.form.armScale * (1 + (this.settings.boost - 1) * 0.6);
    const maxArm = LOCO.MAX_ARM_LENGTH * s * this.form.armScale * (1 + (this.settings.boost - 1) * 0.6);
    const targets = raw.map((r) => {
      const off = r.pos.clone().sub(head).multiplyScalar(armScale);
      if (this.settings.handOffset) off.add(new THREE.Vector3(0, 0, -this.settings.handOffset * s).applyQuaternion(r.quat));
      if (off.length() > maxArm) off.setLength(maxArm);
      return head.clone().add(off);
    });
    if (!this.initialized) { this.hands[0].copy(targets[0]); this.hands[1].copy(targets[1]); this.initialized = true; }
    if (this.frozen || fx.selfFrozen) {
      this.velocity.set(0, 0, 0); this.hands[0].copy(targets[0]); this.hands[1].copy(targets[1]); this.colliding = [false, false];
      return this.output(raw);
    }
    const speedMul = fx.speedMul * this.form.speedScale;
    // 1) Body motion from planted hands, or ballistic/flying motion.
    const move = v3(); let n = 0;
    for (let i = 0; i < 2; i++) if (this.colliding[i]) { move.add(this._tmp.copy(this.hands[i]).sub(targets[i])); n++; }
    if (n) {
      move.divideScalar(n).multiplyScalar(speedMul);
      const cap = LOCO.MAX_HAND_SPEED * s * Math.max(1, speedMul) * dt;
      if (move.length() > cap) move.setLength(cap);
    } else if (fx.fly || fx.noclip) {
      if (flyInput && flyInput.active) this.velocity.copy(flyInput.dir).multiplyScalar(fx.flySpeed * s);
      else this.velocity.multiplyScalar(Math.max(0, 1 - 4 * dt));
      move.copy(this.velocity).multiplyScalar(dt);
    } else {
      this.velocity.y += LOCO.GRAVITY * fx.gravity * s * dt;
      this.velocity.multiplyScalar(Math.max(0, 1 - LOCO.AIR_DRAG * dt));
      const term = 20 * s; if (this.velocity.y < -term) this.velocity.y = -term;
      move.copy(this.velocity).multiplyScalar(dt);
    }
    // 2) Head collision.
    let actual = move;
    this.headContact = false;
    if (!fx.noclip) {
      const res = this.world.move(toArr(head), toArr(move), headR, 3);
      actual = new THREE.Vector3(res.pos[0] - head.x, res.pos[1] - head.y, res.pos[2] - head.z);
      for (const c of res.contacts) {
        const nrm = new THREE.Vector3(...c.normal);
        const vn = this.velocity.dot(nrm);
        if (vn < 0) this.velocity.addScaledVector(nrm, -vn);
        if (nrm.y > 0.6) { this.velocity.x *= LOCO.SURFACE_FRICTION; this.velocity.z *= LOCO.SURFACE_FRICTION; }
        this.headContact = true;
      }
    }
    this.rig.position.add(actual);
    this.rig.updateMatrixWorld(true);
    // 3) Hands follow their targets (shifted by our motion) and collide with the world.
    let any = false;
    for (let i = 0; i < 2; i++) {
      const t = targets[i].add(actual);
      if (fx.noclip) { this.hands[i].copy(t); this.colliding[i] = false; continue; }
      if (this.colliding[i] && this.hands[i].distanceTo(t) > LOCO.UNSTICK_DISTANCE * s) this.colliding[i] = false;
      const from = this.hands[i];
      const hit = this.world.sphereCast(toArr(from), toArr(t), handR);
      const was = this.colliding[i];
      if (hit) {
        if (hit.inside) {
          const r = this.world.resolveSphere(toArr(t), handR, 3); this.hands[i].set(...r.pos);
        } else {
          const d = t.clone().sub(from); const len = d.length();
          const k = Math.max(0, hit.t - 0.002 / Math.max(len, 1e-6));
          this.hands[i].copy(from).addScaledVector(d, k);
        }
        this.colliding[i] = true; this.mats[i] = hit.box ? hit.box.mat : 'concrete';
        if (!was) this.events.push({ type: 'tap', hand: i, mat: this.mats[i], speed: from.distanceTo(t) / dt, pos: this.hands[i].clone() });
      } else {
        // Resting contact: a hand gently touching a surface still counts as planted.
        const touch = this.world.resolveSphere(toArr(t), handR * 1.08, 1);
        if (touch.pushed && was && t.distanceTo(this.hands[i]) < handR * 0.5) { this.colliding[i] = true; }
        else { this.hands[i].copy(t); this.colliding[i] = false; }
      }
      any = any || this.colliding[i];
    }
    // 4) Velocity bookkeeping: release converts recent motion to a (capped) jump.
    if (any) {
      this.history.push(actual.clone().divideScalar(dt)); if (this.history.length > LOCO.VELOCITY_HISTORY) this.history.shift();
      this.velocity.set(0, 0, 0);
    } else if (this.wasAny && !fx.fly) {
      const avg = v3(); for (const h of this.history) avg.add(h); if (this.history.length) avg.divideScalar(this.history.length);
      if (avg.length() > LOCO.VELOCITY_LIMIT * s) {
        avg.multiplyScalar(LOCO.JUMP_MULTIPLIER * this.settings.jumpMul * fx.jumpBoost * Math.sqrt(this.settings.boost));
        if (avg.y > 0) avg.y *= 1.1; // a little extra lift makes jumps and climbs easier
        const cap = LOCO.MAX_JUMP_SPEED * s * fx.jumpBoost * Math.max(1, speedMul);
        if (avg.length() > cap) avg.setLength(cap);
        this.velocity.copy(avg);
      }
      this.history = [];
    }
    this.wasAny = any;
    this.grounded = any || this.headContact;
    // Safety net: if we somehow ended up inside geometry, push the head out.
    if (!fx.noclip) {
      const hp = this.camera.getWorldPosition(v3());
      if (this.world.pointInside(toArr(hp), 0.02)) {
        const r = this.world.resolveSphere(toArr(hp), headR, 4);
        this.rig.position.add(new THREE.Vector3(r.pos[0] - hp.x, r.pos[1] - hp.y, r.pos[2] - hp.z));
        this.rig.updateMatrixWorld(true);
      }
    }
    return this.output(raw);
  }

  output(raw) {
    return { hands: this.hands.map((h, i) => ({ pos: h.clone(), quat: raw[i].quat.clone() })), colliding: [...this.colliding], events: this.events };
  }
}
