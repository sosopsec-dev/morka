// Geometry accumulation with world-space UVs and baked per-vertex lighting.
import * as THREE from 'three';

export class Bucket {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.idx = []; this.n = 0; }
  // Quad p0..p3 counter-clockwise when viewed from the normal side.
  quad(p0, p1, p2, p3, n, uv, c = [1, 1, 1]) {
    const b = this.n;
    for (const p of [p0, p1, p2, p3]) { this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.col.push(c[0], c[1], c[2]); }
    for (const u of uv) this.uv.push(u[0], u[1]);
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.n += 4;
  }
  tri(p0, p1, p2, n, uv, c = [1, 1, 1]) {
    const b = this.n;
    for (const p of [p0, p1, p2]) { this.pos.push(p[0], p[1], p[2]); this.nrm.push(n[0], n[1], n[2]); this.col.push(c[0], c[1], c[2]); }
    for (const u of uv) this.uv.push(u[0], u[1]);
    this.idx.push(b, b + 1, b + 2); this.n += 3;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// Planar world UV for a point on a face with normal n.
export function worldUV(p, n, s = 1) {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]);
  if (ay > 0.7) return [p[0] / s, p[2] / s];
  if (ax > 0.7) return [p[2] / s, p[1] / s];
  return [p[0] / s, p[1] / s];
}

// Axis-aligned box faces with world UVs. faces: string of which faces to emit (px,nx,py,ny,pz,nz).
export function addBox(bucket, min, max, { s = 1, faces = 'pxnxpynypznz', color = [1, 1, 1], jitter = 0 } = {}) {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const jc = () => { const j = 1 + (Math.random() - 0.5) * jitter; return [color[0] * j, color[1] * j, color[2] * j]; };
  const F = (p, n) => bucket.quad(p[0], p[1], p[2], p[3], n, p.map((q) => worldUV(q, n, s)), jc());
  if (faces.includes('py')) F([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]);
  if (faces.includes('ny')) F([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
  if (faces.includes('px')) F([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]);
  if (faces.includes('nx')) F([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
  if (faces.includes('pz')) F([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
  if (faces.includes('nz')) F([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]);
}

// Low-poly cylinder (flat shaded facets) along Y, or between two points.
export function addCylinder(bucket, a, b, r, seg = 8, { caps = true, color = [1, 1, 1], s = 1 } = {}) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const axis = B.clone().sub(A); const len = axis.length(); axis.normalize();
  const tmp = Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(axis, tmp).normalize(); const v = new THREE.Vector3().crossVectors(axis, u);
  const ring = (c, i) => { const t = (i / seg) * Math.PI * 2; return c.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r); };
  const circ = 2 * Math.PI * r;
  for (let i = 0; i < seg; i++) {
    const p0 = ring(A, i), p1 = ring(A, i + 1), p2 = ring(B, i + 1), p3 = ring(B, i);
    const mid = (i + 0.5) / seg * Math.PI * 2;
    const n = u.clone().multiplyScalar(Math.cos(mid)).addScaledVector(v, Math.sin(mid));
    const u0 = (i / seg) * circ / s, u1 = ((i + 1) / seg) * circ / s;
    bucket.quad(p0.toArray(), p3.toArray(), p2.toArray(), p1.toArray(), n.toArray(), [[u0, 0], [u0, len / s], [u1, len / s], [u1, 0]], color);
  }
  if (caps) for (const [c, sign] of [[A, -1], [B, 1]]) {
    const n = axis.clone().multiplyScalar(sign).toArray();
    for (let i = 0; i < seg; i++) {
      const p0 = ring(c, i), p1 = ring(c, i + 1);
      const tri = sign > 0 ? [c.toArray(), p0.toArray(), p1.toArray()] : [c.toArray(), p1.toArray(), p0.toArray()];
      bucket.tri(tri[0], tri[1], tri[2], n, tri.map((q) => worldUV(q, n, s)), color);
    }
  }
}

// ---------------------------------------------------------------- baked lighting
export class LightBaker {
  constructor(facility) {
    this.F = facility; this.lights = facility.lights;
    this.ambient = { lobby: 0.24, processing: 0.21, storage: 0.19, maintenance: 0.16, mining: 0.14, tunnel: 0.11, none: 0.12 };
    this.ambientTint = { lobby: [1, 0.98, 0.96], processing: [0.95, 0.97, 1], storage: [1, 0.97, 0.92], maintenance: [0.9, 1, 0.93], mining: [1, 0.92, 0.85], tunnel: [0.9, 0.9, 1], none: [1, 1, 1] };
  }
  sample(p, n, zoneHint = null) {
    const zone = zoneHint || this.F.zoneAt(p[0], p[2]);
    const a = this.ambient[zone] ?? 0.08, at = this.ambientTint[zone] || [1, 1, 1];
    // Hemispheric ambient: ceilings darker, floors slightly lit.
    const hemi = 0.75 + n[1] * 0.25;
    let r = a * at[0] * hemi, g = a * at[1] * hemi, b = a * at[2] * hemi;
    const o = [p[0] + n[0] * 0.06, p[1] + n[1] * 0.06, p[2] + n[2] * 0.06];
    for (const L of this.lights) {
      const dx = L.pos[0] - p[0], dy = L.pos[1] - p[1], dz = L.pos[2] - p[2];
      const d2 = dx * dx + dy * dy + dz * dz; if (d2 > L.range * L.range) continue;
      const d = Math.sqrt(d2) || 1e-3;
      const ndl = (n[0] * dx + n[1] * dy + n[2] * dz) / d; if (ndl <= -0.2) continue;
      const fall = Math.pow(1 - d / L.range, 2);
      let k = L.intensity * fall * Math.max(0.0, ndl * 0.85 + 0.15);
      if (k < 0.01) continue;
      if (this.F.world.raycast(o, L.pos)) k *= 0.12;
      const c = L.color;
      r += k * ((c >> 16) & 255) / 255; g += k * ((c >> 8) & 255) / 255; b += k * (c & 255) / 255;
    }
    return [r, g, b];
  }
  bake(bucket, zoneHint = null) {
    const P = bucket.pos, N = bucket.nrm, C = bucket.col;
    for (let i = 0; i < P.length; i += 3) {
      const l = this.sample([P[i], P[i + 1], P[i + 2]], [N[i], N[i + 1], N[i + 2]], zoneHint);
      C[i] = Math.min(2.2, C[i] * l[0]); C[i + 1] = Math.min(2.2, C[i + 1] * l[1]); C[i + 2] = Math.min(2.2, C[i + 2] * l[2]);
    }
  }
}
