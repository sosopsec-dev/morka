// Shared modelling helpers: faceted chamfered boxes, tapered limbs, materials, two-bone IK.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { tex } from '../world/textures.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';


// Box-projected UVs per triangle (keeps the pixel texture square on every facet).
export function boxUV(geo, scale = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const v = [a, b, c][k];
      let u, w;
      if (ax >= ay && ax >= az) { u = v.z; w = v.y; } else if (ay >= az) { u = v.x; w = v.z; } else { u = v.x; w = v.y; }
      uv[(i + k) * 2] = u * scale + 0.5; uv[(i + k) * 2 + 1] = w * scale + 0.5;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// Chamfered (bevelled) box: convex hull of 24 corner points. Faceted low-poly look.
export function chamferBox(w, h, d, bev = 0.25, uvScale = 2) {
  const b = Math.min(w, h, d) * bev;
  const pts = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    pts.push(new THREE.Vector3(sx * (w / 2 - b), sy * h / 2, sz * (d / 2 - b)));
    pts.push(new THREE.Vector3(sx * w / 2, sy * (h / 2 - b), sz * (d / 2 - b)));
    pts.push(new THREE.Vector3(sx * (w / 2 - b), sy * (h / 2 - b), sz * d / 2));
  }
  return boxUV(new ConvexGeometry(pts), uvScale);
}

// Tapered limb segment along -Y (from the joint downwards), w0 at top, w1 at bottom.
export function limb(len, w0, d0, w1, d1, uvScale = 3) {
  const pts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    pts.push(new THREE.Vector3(sx * w0 / 2, 0, sz * d0 / 2));
    pts.push(new THREE.Vector3(sx * w0 * 0.42, 0.04 * len, sz * d0 * 0.42));
    pts.push(new THREE.Vector3(sx * w1 / 2, -len, sz * d1 / 2));
    pts.push(new THREE.Vector3(sx * w1 * 0.4, -len - 0.04 * len, sz * d1 * 0.4));
  }
  return boxUV(new ConvexGeometry(pts), uvScale);
}

export function irregular(r, seed = 1, uvScale = 3) {
  const g = new THREE.DodecahedronGeometry(r, 0);
  const p = g.attributes.position;
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3);
    if (!map.has(k)) map.set(k, 0.8 + rnd() * 0.4);
    const f = map.get(k); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  return boxUV(g, uvScale);
}

const matCache = new Map();
export function skinMat(texName, color, { emissive = 0x000000 } = {}) {
  const key = texName + ':' + color + ':' + emissive;
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshLambertMaterial({ map: tex(texName), color, flatShading: true, emissive });
  matCache.set(key, m); return m;
}
export function glowMat(color) {
  const key = 'glow:' + color; if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshBasicMaterial({ color }); matCache.set(key, m); return m;
}

// Analytic two-bone IK. Upper/lower are Object3Ds whose bone points along local -Y.
// root: shoulder world position; target: desired end world position; pole: elbow hint (world).
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
export function solveTwoBone(upper, lower, l1, l2, rootWorld, targetWorld, poleWorld) {
  const dir = _v.subVectors(targetWorld, rootWorld);
  let d = dir.length();
  d = Math.min(d, (l1 + l2) * 0.999); d = Math.max(d, Math.abs(l1 - l2) + 1e-3);
  dir.normalize();
  // Angle at root via law of cosines.
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  // Plane containing pole.
  const pole = _w.subVectors(poleWorld, rootWorld);
  const bend = _x.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  if (bend.lengthSq() < 1e-6) bend.set(0, 0, 1);
  const elbow = new THREE.Vector3().copy(rootWorld).addScaledVector(dir, Math.cos(a) * l1).addScaledVector(bend, Math.sin(a) * l1);
  const end = new THREE.Vector3().copy(rootWorld).addScaledVector(dir, d);
  aimBone(upper, rootWorld, elbow, bend);
  aimBone(lower, elbow, end, bend);
  return { elbow, end };
}
// Orient bone so its local -Y points from a to b, local +Z towards "up" hint, in world space.
function aimBone(bone, a, b, hint) {
  const y = new THREE.Vector3().subVectors(a, b).normalize();   // local +Y points back toward parent joint
  const z = new THREE.Vector3().copy(hint).addScaledVector(y, -hint.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  _m.makeBasis(x, y, z); _q.setFromRotationMatrix(_m);
  bone.parent.getWorldQuaternion(_pq).invert();
  bone.quaternion.copy(_pq.multiply(_q));
}

// ---------------------------------------------------------------------------------------------
// Draw-call reduction. Characters are authored as a hierarchy of rigid parts; skinify() turns all
// parts into ONE SkinnedMesh per texture (rigid skinning, weight 1 to the owning joint), keeping
// the original Object3D joints as bones so posing code keeps working unchanged.

function prepGeometry(mesh, toRoot, extra) {
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(toRoot);
  const n = g.attributes.position.count;
  const c = mesh.material.color || new THREE.Color(1, 1, 1);
  const col = new Float32Array(n * 3); for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (extra) extra(g, n);
  return g;
}
const matKey = (m) => (m.isMeshBasicMaterial ? 'B' : 'L') + ':' + (m.map ? m.map.uuid : 'none') + ':' + (m.transparent ? 't' : '');

export function skinify(root, { radius = 3 } = {}) {
  root.updateMatrixWorld(true);
  const meshes = []; root.traverse((o) => { if (o.isMesh && !o.userData.noMerge) meshes.push(o); });
  const bones = []; const index = new Map();
  root.traverse((o) => { if (!o.isMesh && !o.isSprite && !o.isPoints && !o.isLine) { index.set(o, bones.length); bones.push(o); } });
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map();
  const tint = [];
  for (const m of meshes) {
    const toRoot = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const bi = index.get(m.parent) ?? 0;
    const g = prepGeometry(m, toRoot, (geo, n) => {
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      geo.setAttribute('tint', new THREE.Float32BufferAttribute(new Float32Array(n).fill(m.userData.tint ? 1 : 0), 1));
    });
    const key = matKey(m.material);
    let e = groups.get(key); if (!e) groups.set(key, e = { mat: m.material, geos: [] });
    e.geos.push(g);
    m.parent.remove(m);
  }
  const parts = [], mats = [];
  for (const e of groups.values()) {
    parts.push(mergeGeometries(e.geos, false));
    const src = e.mat;
    const mat = src.isMeshBasicMaterial
      ? new THREE.MeshBasicMaterial({ map: src.map || null, vertexColors: true, transparent: src.transparent, opacity: src.opacity })
      : new THREE.MeshLambertMaterial({ map: src.map || null, vertexColors: true, flatShading: true, emissive: src.emissive ? src.emissive.clone() : 0x000000, transparent: src.transparent, opacity: src.opacity });
    mats.push(mat);
  }
  const geo = mergeGeometries(parts, true);
  const sm = new THREE.SkinnedMesh(geo, mats.length === 1 ? mats[0] : mats);
  sm.bindMode = THREE.AttachedBindMode;
  root.add(sm);
  root.updateMatrixWorld(true);
  sm.bind(new THREE.Skeleton(bones), sm.matrixWorld);
  sm.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), radius);
  sm.userData.isSkinned = true;
  return sm;
}

// Recolour the vertices flagged as "tint" (the player's chosen fur colour).
export function setTint(sm, color) {
  const c = new THREE.Color(color), t = sm.geometry.attributes.tint, col = sm.geometry.attributes.color;
  for (let i = 0; i < t.count; i++) if (t.array[i] > 0.5) col.setXYZ(i, c.r, c.g, c.b);
  col.needsUpdate = true;
}

// Merge all meshes under a static group into one mesh per material (vertex colours carry tints).
export function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const meshes = []; group.traverse((o) => { if (o.isMesh && !o.userData.noMerge) meshes.push(o); });
  const groups = new Map();
  for (const m of meshes) {
    const g = prepGeometry(m, new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const key = matKey(m.material);
    let e = groups.get(key); if (!e) groups.set(key, e = { mat: m.material, geos: [] });
    e.geos.push(g); m.parent.remove(m);
  }
  for (const e of groups.values()) {
    const src = e.mat;
    const mat = src.isMeshBasicMaterial ? new THREE.MeshBasicMaterial({ map: src.map || null, vertexColors: true, transparent: src.transparent, opacity: src.opacity })
      : new THREE.MeshLambertMaterial({ map: src.map || null, vertexColors: true, flatShading: true, emissive: src.emissive ? src.emissive.clone() : 0x000000, transparent: src.transparent, opacity: src.opacity });
    group.add(new THREE.Mesh(mergeGeometries(e.geos, false), mat));
  }
  return group;
}
