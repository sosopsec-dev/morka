// Lightweight AABB collision world shared by client locomotion and server validation/AI.
// Pure math, no Three.js dependency, so the server can run the exact same tests.

const CELL = 4;

export class CollisionWorld {
  constructor() {
    this.boxes = [];          // {min:[x,y,z], max:[x,y,z], mat, id, enabled}
    this.grid = new Map();    // "cx,cz" -> array of box indices
    this._stamp = 0;
    this._marks = null;
  }

  add(min, max, mat = 'concrete', id = null) {
    const b = { min: [...min], max: [...max], mat, id, enabled: true };
    const idx = this.boxes.length;
    this.boxes.push(b);
    const x0 = Math.floor(b.min[0] / CELL), x1 = Math.floor(b.max[0] / CELL);
    const z0 = Math.floor(b.min[2] / CELL), z1 = Math.floor(b.max[2] / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = cx + ',' + cz;
      let a = this.grid.get(k); if (!a) this.grid.set(k, a = []);
      a.push(idx);
    }
    this._marks = null;
    return b;
  }

  setEnabledById(id, enabled) {
    for (const b of this.boxes) if (b.id === id) b.enabled = enabled;
  }

  // Collect candidate boxes overlapping an XZ range (deduplicated).
  query(minX, minZ, maxX, maxZ, out = []) {
    if (!this._marks || this._marks.length !== this.boxes.length) this._marks = new Uint32Array(this.boxes.length);
    const stamp = ++this._stamp;
    const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
    const z0 = Math.floor(minZ / CELL), z1 = Math.floor(maxZ / CELL);
    out.length = 0;
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const a = this.grid.get(cx + ',' + cz); if (!a) continue;
      for (const i of a) {
        if (this._marks[i] === stamp) continue;
        this._marks[i] = stamp;
        const b = this.boxes[i];
        if (b.enabled) out.push(b);
      }
    }
    return out;
  }

  // Segment cast of a sphere (radius r) from p0 to p1 against boxes expanded by r.
  // Returns {t, normal, box} for the earliest hit or null.
  sphereCast(p0, p1, r, ignoreInside = false) {
    const minX = Math.min(p0[0], p1[0]) - r, maxX = Math.max(p0[0], p1[0]) + r;
    const minZ = Math.min(p0[2], p1[2]) - r, maxZ = Math.max(p0[2], p1[2]) + r;
    const cand = this.query(minX, minZ, maxX, maxZ, _cand);
    const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    let best = null;
    for (const b of cand) {
      const hit = segAabb(p0, d, b.min, b.max, r);
      if (!hit) continue;
      if (hit.inside && ignoreInside) continue;
      if (!best || hit.t < best.t) { best = hit; best.box = b; }
    }
    return best;
  }

  // Ray (not swept) for line-of-sight tests.
  raycast(p0, p1) { return this.sphereCast(p0, p1, 0, true); }

  lineOfSight(a, b) { return !this.raycast(a, b); }

  // Push a sphere out of all overlapping boxes. Returns {pos, pushed, normal}.
  resolveSphere(pos, r, iterations = 3) {
    const p = [...pos];
    let pushed = false; let normal = null;
    for (let it = 0; it < iterations; it++) {
      const cand = this.query(p[0] - r, p[2] - r, p[0] + r, p[2] + r, _cand);
      let any = false;
      for (const b of cand) {
        const cx = clamp(p[0], b.min[0], b.max[0]);
        const cy = clamp(p[1], b.min[1], b.max[1]);
        const cz = clamp(p[2], b.min[2], b.max[2]);
        let dx = p[0] - cx, dy = p[1] - cy, dz = p[2] - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        any = true; pushed = true;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2); const k = (r - d) / d;
          p[0] += dx * k; p[1] += dy * k; p[2] += dz * k;
          normal = [dx / d, dy / d, dz / d];
        } else {
          // Centre inside box: push out along the axis of least penetration.
          const pen = [
            [p[0] - b.min[0] + r, -1, 0], [b.max[0] - p[0] + r, 1, 0],
            [p[1] - b.min[1] + r, -1, 1], [b.max[1] - p[1] + r, 1, 1],
            [p[2] - b.min[2] + r, -1, 2], [b.max[2] - p[2] + r, 1, 2],
          ].sort((a, c) => a[0] - c[0])[0];
          p[pen[2]] += pen[0] * pen[1];
          normal = [0, 0, 0]; normal[pen[2]] = pen[1];
        }
      }
      if (!any) break;
    }
    return { pos: p, pushed, normal };
  }

  pointInside(p, margin = 0) {
    const cand = this.query(p[0], p[2], p[0], p[2], _cand);
    for (const b of cand) {
      if (p[0] > b.min[0] + margin && p[0] < b.max[0] - margin &&
          p[1] > b.min[1] + margin && p[1] < b.max[1] - margin &&
          p[2] > b.min[2] + margin && p[2] < b.max[2] - margin) return b;
    }
    return null;
  }

  // Slide a sphere along surfaces. Returns final position and contact normals.
  move(pos, delta, r, maxIter = 3) {
    let p = [...pos]; let d = [...delta];
    const contacts = [];
    for (let i = 0; i < maxIter; i++) {
      const len = Math.hypot(d[0], d[1], d[2]);
      if (len < 1e-6) break;
      const target = [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
      const hit = this.sphereCast(p, target, r);
      if (!hit) { p = target; break; }
      const t = Math.max(0, hit.t - 0.001 / len);
      p = [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
      contacts.push(hit);
      // Remove the component of the remaining motion along the normal.
      const rem = [d[0] * (1 - t), d[1] * (1 - t), d[2] * (1 - t)];
      const n = hit.normal; const dn = rem[0] * n[0] + rem[1] * n[1] + rem[2] * n[2];
      d = [rem[0] - n[0] * dn, rem[1] - n[1] * dn, rem[2] - n[2] * dn];
    }
    const res = this.resolveSphere(p, r, 2);
    return { pos: res.pos, contacts };
  }
}

const _cand = [];

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// Slab test of segment p0 + d*t (t in [0,1]) vs AABB expanded by r.
function segAabb(p0, d, bmin, bmax, r) {
  let tmin = 0, tmax = 1; let nAxis = -1, nSign = 0;
  let inside = true;
  for (let a = 0; a < 3; a++) {
    const lo = bmin[a] - r, hi = bmax[a] + r;
    if (p0[a] < lo || p0[a] > hi) inside = false;
    if (Math.abs(d[a]) < 1e-12) {
      if (p0[a] < lo || p0[a] > hi) return null;
    } else {
      const inv = 1 / d[a];
      let t1 = (lo - p0[a]) * inv, t2 = (hi - p0[a]) * inv;
      let sign = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1; }
      if (t1 > tmin) { tmin = t1; nAxis = a; nSign = sign; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (inside) {
    // Start is inside: report t=0 with the shortest exit normal.
    let best = Infinity, axis = 1, sign = 1;
    for (let a = 0; a < 3; a++) {
      const dl = p0[a] - (bmin[a] - r), dh = (bmax[a] + r) - p0[a];
      if (dl < best) { best = dl; axis = a; sign = -1; }
      if (dh < best) { best = dh; axis = a; sign = 1; }
    }
    const normal = [0, 0, 0]; normal[axis] = sign;
    return { t: 0, normal, inside: true };
  }
  if (nAxis < 0) return null;
  const normal = [0, 0, 0]; normal[nAxis] = nSign;
  return { t: tmin, normal, inside: false };
}
