// Server-side rigid-ish body simulation for shared grabbable objects.
// Spheres vs. the static AABB world: gravity, sliding, friction, restitution, sleeping.
import { OBJECT_TYPES, maxThrowSpeed } from '../shared/objects.js';

const G = -9.81;

export function stepObject(o, world, dt, onImpact) {
  if (o.holder) return;
  if (o.sleeping) return;
  const def = OBJECT_TYPES[o.type];
  const r = def.radius;
  o.vel[1] += G * dt;
  // Light air drag.
  const drag = Math.max(0, 1 - 0.05 * dt);
  o.vel[0] *= drag; o.vel[2] *= drag;
  const delta = [o.vel[0] * dt, o.vel[1] * dt, o.vel[2] * dt];
  const res = world.move(o.pos, delta, r, 3);
  let grounded = false;
  for (const c of res.contacts) {
    const n = c.normal;
    const vn = o.vel[0] * n[0] + o.vel[1] * n[1] + o.vel[2] * n[2];
    if (vn < 0) {
      if (-vn > 2.2 && onImpact) onImpact(o, -vn);
      const e = def.heavy ? 0.05 : 0.28;
      o.vel[0] -= (1 + e) * vn * n[0]; o.vel[1] -= (1 + e) * vn * n[1]; o.vel[2] -= (1 + e) * vn * n[2];
    }
    if (n[1] > 0.6) grounded = true;
  }
  o.pos = res.pos;
  if (grounded) {
    const f = Math.max(0, 1 - (def.heavy ? 9 : 5) * dt);
    o.vel[0] *= f; o.vel[2] *= f;
    if (Math.abs(o.vel[1]) < 0.4) o.vel[1] = 0;
    o.w[0] *= f; o.w[1] *= f; o.w[2] *= f;
  }
  integrateRotation(o, dt);
  const sp = Math.hypot(o.vel[0], o.vel[1], o.vel[2]);
  if (sp < 0.06 && grounded) { o.restTime = (o.restTime || 0) + dt; if (o.restTime > 0.4) { o.sleeping = true; o.vel = [0, 0, 0]; o.w = [0, 0, 0]; } }
  else o.restTime = 0;
  o.dirty = true;
}

function integrateRotation(o, dt) {
  const [wx, wy, wz] = o.w; const q = o.q;
  if (Math.abs(wx) + Math.abs(wy) + Math.abs(wz) < 1e-4) return;
  const [x, y, z, w] = q;
  q[0] = x + 0.5 * dt * (wx * w + wy * z - wz * y);
  q[1] = y + 0.5 * dt * (wy * w + wz * x - wx * z);
  q[2] = z + 0.5 * dt * (wz * w + wx * y - wy * x);
  q[3] = w + 0.5 * dt * (-wx * x - wy * y - wz * z);
  const l = Math.hypot(...q) || 1; q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l;
}

export function releaseObject(o, vel, angVel) {
  const cap = maxThrowSpeed(o.type);
  const sp = Math.hypot(vel[0], vel[1], vel[2]);
  const k = sp > cap ? cap / sp : 1;
  o.vel = [vel[0] * k, vel[1] * k, vel[2] * k];
  o.w = (angVel || [0, 0, 0]).map((v) => Math.max(-20, Math.min(20, v)));
  o.holder = null; o.hand = null; o.sleeping = false; o.restTime = 0; o.dirty = true;
}
