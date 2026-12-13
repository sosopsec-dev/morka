// Cosmetic models. Each builder returns an Object3D positioned relative to its anchor:
// hat -> top of head, face -> front of mask, head -> head centre, back -> upper back, arms -> wrist.
import * as THREE from 'three';
import { chamferBox, skinMat, glowMat, irregular } from './common.js';
import { tex } from '../world/textures.js';

const lam = (color, t = 'furLight') => skinMat(t, color);
const mesh = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) => { const m = new THREE.Mesh(geo, mat); m.position.set(...pos); m.rotation.set(...rot); return m; };
const cyl = (r0, r1, h, seg = 8) => new THREE.CylinderGeometry(r0, r1, h, seg, 1);

const BUILDERS = {
  hardhat: () => {
    const g = new THREE.Group(); const m = lam(0xe0b020, 'yellow');
    g.add(mesh(new THREE.SphereGeometry(0.2, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), m, [0, -0.02, 0]));
    g.add(mesh(cyl(0.25, 0.25, 0.025, 10), m, [0, -0.02, -0.02]));
    g.add(mesh(chamferBox(0.04, 0.05, 0.36, 0.3), m, [0, 0.16, 0]));
    return g;
  },
  minerlamp: () => {
    const g = BUILDERS.hardhat(); g.children.forEach((c) => (c.material = lam(0xd06818, 'yellow')));
    g.add(mesh(cyl(0.05, 0.05, 0.06, 8), lam(0x303030, 'darkmetal'), [0, 0.07, -0.19], [Math.PI / 2, 0, 0]));
    g.add(mesh(new THREE.CircleGeometry(0.04, 8), glowMat(0xfff2c0), [0, 0.07, -0.222], [0, Math.PI, 0]));
    return g;
  },
  beanie: () => {
    const g = new THREE.Group();
    g.add(mesh(chamferBox(0.38, 0.2, 0.38, 0.35, 6), lam(0x8a2a24), [0, 0.0, 0.02]));
    g.add(mesh(chamferBox(0.4, 0.07, 0.4, 0.2, 6), lam(0x6a1e1a), [0, -0.07, 0.02]));
    g.add(mesh(new THREE.IcosahedronGeometry(0.05, 0), lam(0xd8d0c8), [0, 0.13, 0.02]));
    return g;
  },
  tophat: () => {
    const g = new THREE.Group(); const m = lam(0x161618, 'darkmetal');
    g.add(mesh(cyl(0.15, 0.15, 0.32, 10), m, [0, 0.14, 0.02])); g.add(mesh(cyl(0.26, 0.26, 0.025, 10), m, [0, -0.01, 0.02]));
    g.add(mesh(cyl(0.155, 0.155, 0.06, 10), lam(0x8a1818), [0, 0.04, 0.02]));
    return g;
  },
  bucket: () => { const g = new THREE.Group(); g.add(mesh(cyl(0.17, 0.21, 0.26, 9), lam(0x9a5a3a, 'rust'), [0, 0.08, 0.02], [0.15, 0, 0.1])); return g; },
  crown: () => {
    const g = new THREE.Group(); const m = lam(0xe8b830, 'yellow');
    g.add(mesh(cyl(0.17, 0.17, 0.07, 10), m, [0, 0.0, 0.02]));
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.add(mesh(new THREE.ConeGeometry(0.035, 0.11, 4), m, [Math.cos(a) * 0.16, 0.08, Math.sin(a) * 0.16 + 0.02])); }
    g.add(mesh(new THREE.OctahedronGeometry(0.035, 0), glowMat(0x8a4cff), [0, 0.0, -0.16]));
    return g;
  },
  goggles: () => {
    const g = new THREE.Group();
    g.add(mesh(chamferBox(0.38, 0.05, 0.36, 0.2), lam(0x2a2018), [0, 0.06, 0.2]));
    for (const s of [-1, 1]) { g.add(mesh(cyl(0.055, 0.055, 0.05, 8), lam(0x404040, 'darkmetal'), [s * 0.075, 0.06, 0.0], [Math.PI / 2, 0, 0])); g.add(mesh(new THREE.CircleGeometry(0.045, 8), new THREE.MeshBasicMaterial({ color: 0xd88a28, transparent: true, opacity: 0.75 }), [s * 0.075, 0.06, -0.027], [0, Math.PI, 0])); }
    return g;
  },
  shades: () => { const g = new THREE.Group(); const m = lam(0x0a0a0c, 'darkmetal'); g.add(mesh(chamferBox(0.28, 0.06, 0.02, 0.2), m, [0, 0.07, -0.012])); g.add(mesh(chamferBox(0.02, 0.02, 0.2, 0.2), m, [-0.14, 0.08, 0.09])); g.add(mesh(chamferBox(0.02, 0.02, 0.2, 0.2), m, [0.14, 0.08, 0.09])); return g; },
  roundspecs: () => {
    const g = new THREE.Group(); const m = lam(0xb89a40, 'yellow');
    for (const s of [-1, 1]) g.add(mesh(new THREE.TorusGeometry(0.045, 0.008, 4, 10), m, [s * 0.07, 0.065, -0.012]));
    g.add(mesh(chamferBox(0.05, 0.01, 0.01, 0.2), m, [0, 0.075, -0.012])); return g;
  },
  gasmask: () => {
    const g = new THREE.Group(); const m = lam(0x3a4034, 'darkmetal');
    g.add(mesh(chamferBox(0.25, 0.2, 0.08, 0.3), m, [0, -0.04, -0.01]));
    g.add(mesh(cyl(0.06, 0.07, 0.09, 8), lam(0x585850, 'metal'), [0, -0.1, -0.08], [Math.PI / 2 - 0.3, 0, 0]));
    for (const s of [-1, 1]) g.add(mesh(new THREE.CircleGeometry(0.05, 8), new THREE.MeshBasicMaterial({ color: 0x1a2a20 }), [s * 0.07, 0.06, -0.052], [0, Math.PI, 0]));
    return g;
  },
  weldmask: () => {
    const g = new THREE.Group();
    g.add(mesh(chamferBox(0.32, 0.32, 0.06, 0.25), lam(0x2a2a2c, 'darkmetal'), [0, 0.0, -0.01]));
    g.add(mesh(new THREE.PlaneGeometry(0.2, 0.06), new THREE.MeshBasicMaterial({ color: 0x0c2a14 }), [0, 0.06, -0.042], [0, Math.PI, 0]));
    return g;
  },
  headphones: () => {
    const g = new THREE.Group(); const m = lam(0xd06818, 'yellow');
    g.add(mesh(new THREE.TorusGeometry(0.21, 0.018, 4, 12, Math.PI), lam(0x222222, 'darkmetal'), [0, 0.02, 0.02]));
    for (const s of [-1, 1]) g.add(mesh(cyl(0.07, 0.07, 0.07, 8), m, [s * 0.21, 0.0, 0.02], [0, 0, Math.PI / 2]));
    return g;
  },
  antenna: () => {
    const g = new THREE.Group(); g.add(mesh(cyl(0.008, 0.012, 0.35, 4), lam(0x404040, 'darkmetal'), [0.1, 0.38, 0.06]));
    const tip = mesh(new THREE.IcosahedronGeometry(0.025, 0), glowMat(0xff3020), [0.1, 0.56, 0.06]); g.add(tip);
    g.userData.update = (dt, t) => { tip.visible = Math.sin(t * 5) > -0.3; };
    return g;
  },
  bandana: () => {
    const g = new THREE.Group(); const m = lam(0xb02020);
    g.add(mesh(chamferBox(0.385, 0.07, 0.385, 0.25), m, [0, 0.12, 0.02]));
    g.add(mesh(chamferBox(0.05, 0.12, 0.03, 0.2), m, [0.04, 0.06, 0.22], [0.2, 0, 0.3])); g.add(mesh(chamferBox(0.05, 0.12, 0.03, 0.2), m, [-0.04, 0.06, 0.22], [0.2, 0, -0.3]));
    return g;
  },
  wristbands: () => { const g = new THREE.Group(); g.add(mesh(cyl(0.065, 0.065, 0.05, 8), lam(0xd8d8d8), [0, 0, 0.02], [Math.PI / 2, 0, 0])); return g; },
  toolwatch: (side) => {
    const g = new THREE.Group(); g.add(mesh(cyl(0.062, 0.062, 0.035, 8), lam(0x303030, 'darkmetal'), [0, 0, 0.03], [Math.PI / 2, 0, 0]));
    g.add(mesh(chamferBox(0.03, 0.05, 0.05, 0.2), lam(0x505050, 'metal'), [side * 0.06, 0, 0.03]));
    g.add(mesh(new THREE.PlaneGeometry(0.035, 0.035), glowMat(0x30ff60), [side * 0.0755, 0, 0.03], [0, side * Math.PI / 2, 0]));
    return g;
  },
  gauntlets: () => {
    const g = new THREE.Group(); const m = lam(0x8a8a90, 'metal');
    g.add(mesh(cyl(0.075, 0.08, 0.16, 8), m, [0, 0, 0.09], [Math.PI / 2, 0, 0]));
    g.add(mesh(cyl(0.082, 0.082, 0.03, 8), lam(0xb08020, 'yellow'), [0, 0, 0.02], [Math.PI / 2, 0, 0]));
    return g;
  },
  backpack: () => {
    const g = new THREE.Group();
    g.add(mesh(chamferBox(0.36, 0.4, 0.18, 0.25), lam(0x4a5a30), [0, 0.02, 0.06]));
    g.add(mesh(chamferBox(0.3, 0.14, 0.08, 0.25), lam(0x3a4826), [0, -0.1, 0.17]));
    g.add(mesh(chamferBox(0.4, 0.06, 0.12, 0.2), lam(0x6a4a2a), [0, 0.24, 0.05]));
    return g;
  },
  oresack: () => { const g = new THREE.Group(); g.add(mesh(irregular(0.2, 7), lam(0x8a6a44), [0, -0.02, 0.1])); g.add(mesh(new THREE.OctahedronGeometry(0.06, 0), lam(0x9a6a4a, 'rust'), [0.06, 0.17, 0.1])); return g; },
  o2tank: () => {
    const g = new THREE.Group();
    for (const s of [-1, 1]) { g.add(mesh(cyl(0.08, 0.08, 0.48, 8), lam(0xb8c0c8, 'metal'), [s * 0.09, 0.02, 0.09])); g.add(mesh(cyl(0.03, 0.03, 0.06, 6), lam(0x303030, 'darkmetal'), [s * 0.09, 0.29, 0.09])); }
    return g;
  },
  sparks: () => particles(0xffd040, 24, 0.5, 2.2, 0.04),
  embers: () => particles(0xff6a20, 30, 0.6, 0.7, 0.035),
  morkglow: () => particles(0x9a5cff, 34, 0.55, 0.5, 0.045),
};

function particles(color, n, radius, speed, size) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3), life = new Float32Array(n);
  for (let i = 0; i < n; i++) life[i] = Math.random();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false;
  const seeds = Array.from({ length: n }, () => [Math.random() * Math.PI * 2, Math.random(), Math.random()]);
  pts.userData.update = (dt) => {
    for (let i = 0; i < n; i++) {
      life[i] += dt * speed * (0.5 + seeds[i][2]);
      if (life[i] > 1) { life[i] = 0; seeds[i][0] = Math.random() * Math.PI * 2; seeds[i][1] = Math.random(); }
      const r = radius * (0.5 + seeds[i][1] * 0.5);
      pos[i * 3] = Math.cos(seeds[i][0] + life[i]) * r; pos[i * 3 + 1] = -0.3 + life[i] * 1.0; pos[i * 3 + 2] = Math.sin(seeds[i][0] + life[i]) * r;
    }
    geo.attributes.position.needsUpdate = true;
    pts.material.opacity = 0.85;
  };
  return pts;
}

export function buildCosmetic(id, side = 1) {
  const b = BUILDERS[id]; if (!b) return null;
  const o = b(side); o.name = 'cosmetic:' + id;
  return o;
}
void tex;
