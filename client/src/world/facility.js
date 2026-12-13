// Builds the MORKA facility visuals from the shared map definition:
// voxel shell (floors/walls/ceilings), props, decals, and the dynamic machinery.
import * as THREE from 'three';
import { Bucket, addBox, addCylinder, LightBaker, worldUV } from './geometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeStatic } from '../models/common.js';
import { tex, logoTexture, signTexture, emblemTexture } from './textures.js';
import { ORES } from '../../../shared/constants.js';

const FLOOR_TEX = ['concreteFloor', 'rock', 'metalFloor', 'grate', 'darkrock'];
const WALL_TEX = ['concrete', 'rock', 'concrete', 'concrete', 'darkrock'];
const CEIL_TEX = ['ceiling', 'rock', 'ceiling', 'ceiling', 'darkrock'];
const TEX_SCALE = { concrete: 2, concreteFloor: 2, ceiling: 2, rock: 2.5, darkrock: 2, metalFloor: 2, grate: 1, metal: 1, darkmetal: 1, yellow: 0.5, wood: 1, rust: 1, hazard: 0.6, conveyor: 1 };

export function buildFacility(F) {
  const group = new THREE.Group(); group.name = 'facility';
  const baker = new LightBaker(F);
  const buckets = new Map();                 // "zone|tex" -> Bucket
  const B = (zone, t) => { const k = zone + '|' + t; let b = buckets.get(k); if (!b) buckets.set(k, b = new Bucket()); return b; };
  const G = F.grid;
  const zoneName = (x, z) => F.zoneAt(x + 0.5, z + 0.5);
  const jitter = () => { const j = 0.9 + Math.random() * 0.2; return [j, j, j * (0.98 + Math.random() * 0.04)]; };
  const lightZone = (z) => (z === 'tunnel' ? 'mining' : z) ;

  // ---------------------------------------------------------------- voxel shell
  for (let z = G.MIN; z < G.MIN + G.N; z++) for (let x = G.MIN; x < G.MIN + G.N; x++) {
    if (!G.isOpen(x, z)) continue;
    const i = G.idx(x, z), f = G.floor[i], c = G.ceil[i], m = G.mat[i], zn = zoneName(x, z);
    const ft = FLOOR_TEX[m], wt = WALL_TEX[m], ct = CEIL_TEX[m];
    const fb = B(zn, ft), s = TEX_SCALE[ft];
    const fq = [[x, f, z + 1], [x + 1, f, z + 1], [x + 1, f, z], [x, f, z]];
    fb.quad(...fq, [0, 1, 0], fq.map((p) => worldUV(p, [0, 1, 0], s)), jitter());
    const cq = [[x, c, z], [x + 1, c, z], [x + 1, c, z + 1], [x, c, z + 1]];
    B(zn, ct).quad(...cq, [0, -1, 0], cq.map((p) => worldUV(p, [0, -1, 0], TEX_SCALE[ct])), jitter());
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      const n = [-dx, 0, -dz];
      // Face lies on the shared edge, facing into this cell.
      const ex = dx === 1 ? x + 1 : dx === -1 ? x : null, ez = dz === 1 ? z + 1 : dz === -1 ? z : null;
      const seg = (y0, y1, t) => {
        if (y1 - y0 < 0.01) return;
        const bucket = B(zn, t), ss = TEX_SCALE[t];
        const steps = Math.max(1, Math.ceil((y1 - y0) / 2));
        for (let k = 0; k < steps; k++) {
          const a = y0 + (y1 - y0) * k / steps, b = y0 + (y1 - y0) * (k + 1) / steps;
          let q;
          if (ex !== null) q = dx === 1 ? [[ex, a, z + 1], [ex, a, z], [ex, b, z], [ex, b, z + 1]] : [[ex, a, z], [ex, a, z + 1], [ex, b, z + 1], [ex, b, z]];
          else q = dz === 1 ? [[x, a, ez], [x + 1, a, ez], [x + 1, b, ez], [x, b, ez]] : [[x + 1, a, ez], [x, a, ez], [x, b, ez], [x + 1, b, ez]];
          q.reverse(); // face into the open cell
          bucket.quad(...q, n, q.map((p) => worldUV(p, n, ss)), jitter());
        }
      };
      if (!G.isOpen(nx, nz)) {
        seg(f, c, wt);
        // Industrial base trim: dark metal band + yellow line along the bottom of built walls.
        if (wt === 'concrete') {
          const o = 0.012, ox = n[0] * o, oz = n[2] * o;
          const trim = (y0, y1, t) => {
            let q;
            if (ex !== null) q = dx === 1 ? [[ex + ox, y0, z + 1], [ex + ox, y0, z], [ex + ox, y1, z], [ex + ox, y1, z + 1]] : [[ex + ox, y0, z], [ex + ox, y0, z + 1], [ex + ox, y1, z + 1], [ex + ox, y1, z]];
            else q = dz === 1 ? [[x, y0, ez + oz], [x + 1, y0, ez + oz], [x + 1, y1, ez + oz], [x, y1, ez + oz]] : [[x + 1, y0, ez + oz], [x, y0, ez + oz], [x, y1, ez + oz], [x + 1, y1, ez + oz]];
            q.reverse();
            B(zn, t).quad(...q, n, q.map((p) => worldUV(p, n, TEX_SCALE[t])), jitter());
          };
          trim(f, f + 0.45, 'darkmetal'); trim(f + 0.45, f + 0.52, 'yellow');
        }
        continue;
      }
      const j = G.idx(nx, nz), nf = G.floor[j], nc = G.ceil[j];
      if (nf > f) seg(f, Math.min(nf, c), WALL_TEX[G.mat[j]] === 'concrete' && FLOOR_TEX[G.mat[j]] !== 'rock' ? 'concrete' : wt);
      if (nc < c) seg(Math.max(nc, f), c, wt);
    }
  }

  // ---------------------------------------------------------------- props (static, merged)
  const dyn = { lamps: [], reds: [], doors: {}, interactables: {}, deposits: {}, boards: {}, mirror: null, conveyor: null, crusher: null, generator: null, panelScreen: null, beacons: {}, fuseVisual: null };
  const zAt = (x, z) => F.zoneAt(x, z);
  const box = (t, min, max, o = {}) => addBox(B(o.zone || zAt((min[0] + max[0]) / 2, (min[2] + max[2]) / 2), t), min, max, { s: TEX_SCALE[t] || 1, jitter: 0.08, ...o });
  const cyl = (t, a, b, r, seg = 8, o = {}) => addCylinder(B(o.zone || zAt(a[0], a[2]), t), a, b, r, seg, { s: TEX_SCALE[t] || 1, ...o });
  // Crate-style box with per-face 0..1 UVs (frames line up).
  const localBox = (t, c, size, o = {}) => {
    const b = B(o.zone || zAt(c[0], c[2]), t); const [hx, hy, hz] = size.map((v) => v / 2);
    const x0 = c[0] - hx, x1 = c[0] + hx, y0 = c[1] - hy, y1 = c[1] + hy, z0 = c[2] - hz, z1 = c[2] + hz;
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]]; const col = o.color || jitter();
    b.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], uv, col);
    b.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], uv, col);
    b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], uv, col);
    b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], uv, col);
    b.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], uv, col);
  };
  const planeMesh = (texture, w, h, pos, facing, opts = {}) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, transparent: opts.transparent ?? true, depthWrite: !(opts.transparent ?? true), color: opts.color ?? 0xffffff, fog: true, alphaTest: opts.alphaTest ?? 0, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(...pos); m.rotation.y = opts.yaw ?? Math.atan2(facing[0], facing[1]);
    group.add(m); return m;
  };
  // Emissive bits (lamp bulbs, LEDs, warning lights) are merged: one draw per zone / one for all reds.
  const emit = { zones: {}, reds: [] };
  const emissive = (geo, pos, color, list) => {
    geo = geo.index ? geo.toNonIndexed() : geo; geo.translate(...pos);
    for (const k of Object.keys(geo.attributes)) if (k !== 'position') geo.deleteAttribute(k);
    const c = new THREE.Color(color), n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); list.push(geo);
  };
  const probeColor = (p, n = [0, 1, 0]) => { const l = baker.sample(p, n); return new THREE.Color(Math.min(1.6, l[0] * 1.15 + 0.05), Math.min(1.6, l[1] * 1.15 + 0.05), Math.min(1.6, l[2] * 1.15 + 0.05)); };

  for (const P of F.props) {
    switch (P.type) {
      case 'walkway': {
        box('grate', P.min, P.max, { faces: 'py' });
        box('darkmetal', P.min, P.max, { faces: 'nypxnxpznz' });
        box('yellow', [P.min[0], P.max[1] - 0.02, P.max[2] - 0.12], [P.max[0], P.max[1] + 0.01, P.max[2]], { faces: 'pypz' });
        break;
      }
      case 'railing': {
        const t = 0.05, [ax, az] = P.a, [bx, bz] = P.b, y = P.y, h = P.h;
        const minx = Math.min(ax, bx) - t, maxx = Math.max(ax, bx) + t, minz = Math.min(az, bz) - t, maxz = Math.max(az, bz) + t;
        box('yellow', [minx, y + h - t, minz], [maxx, y + h + t, maxz]);
        box('yellow', [minx, y + h * 0.5 - t * 0.6, minz], [maxx, y + h * 0.5 + t * 0.6, maxz]);
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 1.6));
        for (let i = 0; i <= n; i++) { const px = ax + (bx - ax) * i / n, pz = az + (bz - az) * i / n; box('yellow', [px - t, y, pz - t], [px + t, y + h, pz + t]); }
        break;
      }
      case 'pillar': {
        const w = P.w / 2;
        if (P.style === 'concrete') {
          box('concrete', [P.x - w, P.y0, P.z - w], [P.x + w, P.y1, P.z + w], { faces: 'pxnxpznz' });
          box('hazard', [P.x - w - 0.02, 0, P.z - w - 0.02], [P.x + w + 0.02, 0.6, P.z + w + 0.02], { faces: 'pxnxpznz' });
          box('concrete', [P.x - w - 0.12, P.y1 - 0.6, P.z - w - 0.12], [P.x + w + 0.12, P.y1, P.z + w + 0.12]);
        } else {
          box('darkmetal', [P.x - w, P.y0, P.z - w], [P.x + w, P.y1, P.z + w], { faces: 'pxnxpznz' });
          box('yellow', [P.x - w - 0.01, 0, P.z - w - 0.01], [P.x + w + 0.01, 0.35, P.z + w + 0.01], { faces: 'pxnxpznz' });
        }
        break;
      }
      case 'stairs': {
        for (let i = 0; i < P.steps; i++) {
          const top = (i + 1) * P.rise, zf = P.zTop + (P.steps - i) * P.run;
          box('metal', [P.x0, top - P.rise, zf - P.run], [P.x1, top, zf], { faces: 'pypz' });
          box('hazard', [P.x0, top - 0.04, zf - 0.12], [P.x1, top + 0.005, zf + 0.005], { faces: 'pypz' });
          box('darkmetal', [P.x0, 0, P.zTop], [P.x0 + 0.001, top, zf], { faces: 'nx' });
          box('darkmetal', [P.x1 - 0.001, 0, P.zTop], [P.x1, top, zf], { faces: 'px' });
        }
        break;
      }
      case 'tower': {
        const c = [P.x, 0, P.z];
        cyl('concrete', [P.x, 0, P.z], [P.x, 9.3, P.z], P.r, 12);
        cyl('concrete', [P.x, 10.7, P.z], [P.x, P.h, P.z], P.r, 12);
        cyl('darkmetal', [P.x, P.h, P.z], [P.x, P.h + 0.25, P.z], P.r + 0.25, 12);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(P.r + 0.08, P.r + 0.08, 1.4, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xff2414 }));
        band.position.set(P.x, 10, P.z); group.add(band); dyn.reds.push({ mesh: band, base: new THREE.Color(0xff2414), phase: 0 });
        box('darkmetal', [P.x - 0.6, 4.5, P.z + P.r - 0.05], [P.x + 0.6, 6.6, P.z + P.r + 0.06], { faces: 'pz' });
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), new THREE.MeshBasicMaterial({ color: 0xc02018 }));
        win.position.set(P.x, 6.0, P.z + P.r + 0.07); group.add(win); dyn.reds.push({ mesh: win, base: new THREE.Color(0xc02018), phase: 1 });
        void c; break;
      }
      case 'dome': {
        for (const [x, z, y0, h] of P.cols) {
          box('concrete', [x, y0, z], [x + 1, h, z + 1], { zone: 'lobby' });
        }
        const e = P.emblem;
        planeMesh(emblemTexture(), e.size, e.size, e.pos, [-1, 0], { color: 0xc8c6c2 });
        // Dark arch mouth + hazard threshold.
        box('hazard', [9.0, 0.0, P.arch.z0], [10.0, 0.012, P.arch.z1], { faces: 'py', zone: 'lobby' });
        box('darkmetal', [8.9, 0, P.arch.z0 - 0.15], [9.2, 3.6, P.arch.z0 + 0.05], { zone: 'lobby' });
        box('darkmetal', [8.9, 0, P.arch.z1 - 0.05], [9.2, 3.6, P.arch.z1 + 0.15], { zone: 'lobby' });
        box('darkmetal', [8.9, 3.45, P.arch.z0 - 0.15], [9.2, 3.75, P.arch.z1 + 0.15], { zone: 'lobby' });
        break;
      }
      case 'logo': planeMesh(logoTexture(), P.w, P.h, P.pos, P.facing, { color: 0xb8b6b2 }); break;
      case 'board': {
        const yaw = P.yaw ?? Math.atan2(P.facing[0], P.facing[1]);
        const anchor = new THREE.Object3D(); anchor.position.set(...P.pos); anchor.rotation.y = yaw; group.add(anchor);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(P.w + 0.16, P.h + 0.16, 0.08), new THREE.MeshBasicMaterial({ map: tex('darkmetal'), color: probeColor(P.pos).multiplyScalar(1.4) }));
        frame.position.z = -0.045; anchor.add(frame);
        if (P.post) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, P.pos[1], 0.2), new THREE.MeshBasicMaterial({ map: tex('darkmetal'), color: probeColor(P.pos) })); post.position.set(0, -P.pos[1] / 2, -0.12); anchor.add(post); }
        dyn.boards[P.id] = { anchor, w: P.w, h: P.h };
        break;
      }
      case 'mirror': {
        const a = new THREE.Object3D(); a.position.set(...P.pos); a.rotation.y = P.yaw; group.add(a); dyn.mirror = a;
        localBox('metal', [P.pos[0], 0.175, P.pos[2]], [1.2, 0.35, 1.2]);
        break;
      }
      case 'sign': planeMesh(signTexture(P.text, { big: P.big, warn: P.warn, small: P.small }), P.w, P.h, P.pos, P.facing, { color: P.small ? 0xa0a0a0 : 0x9a9894, transparent: !P.small }); break;
      case 'crate': {
        const s = P.size; const c = [P.pos[0], P.pos[1] + s / 2, P.pos[2]];
        localBox(P.variant ? 'darkmetal' : 'wood', c, [s, s, s]);
        if (P.variant) box('yellow', [c[0] - s / 2 - 0.01, c[1] - 0.06, c[2] - s / 2 - 0.01], [c[0] + s / 2 + 0.01, c[1] + 0.06, c[2] + s / 2 + 0.01], { faces: 'pxnxpznz' });
        break;
      }
      case 'lift': {
        const [x0, , z0] = P.min, [x1, y1, z1] = P.max;
        box('hazard', [x0, 0, z0], [x1, 0.02, z1], { faces: 'py' });
        box('darkmetal', [x0, 0, z1 - 0.05], [x1, y1, z1 + 0.15]);
        for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) box('yellow', [px - 0.1, 0, pz - 0.1], [px + 0.1, y1 + 0.3, pz + 0.1]);
        box('yellow', [x0 - 0.1, y1, z0 - 0.1], [x1 + 0.1, y1 + 0.3, z0 + 0.1]); box('yellow', [x0 - 0.1, y1, z0 - 0.1], [x0 + 0.1, y1 + 0.3, z1 + 0.1]);
        for (let x = x0 + 0.4; x < x1; x += 0.45) box('darkmetal', [x - 0.03, 0, z0 - 0.03], [x + 0.03, y1, z0 + 0.03]);
        planeMesh(signTexture('FREIGHT LIFT', { small: true }), 2.4, 0.4, [(x0 + x1) / 2, y1 + 0.55, z0 - 0.12], [0, -1], { transparent: false, color: 0x9a9a9a });
        break;
      }
      case 'lamp': {
        const [x, y, z] = P.pos; const zn = zAt(x, z);
        box('darkmetal', [x - 0.02, y + 0.35, z - 0.02], [x + 0.02, P.ceil, z + 0.02], { zone: zn });
        box('darkmetal', [x - 0.45, y, z - 0.3], [x + 0.45, y + 0.35, z + 0.3], { zone: zn });
        emissive(new THREE.BoxGeometry(0.7, 0.06, 0.4), [x, y - 0.02, z], P.color, (emit.zones[zn] ||= []));
        break;
      }
      case 'redlight': {
        const [x, y, z] = P.pos; const [fx, fz] = P.facing;
        box('darkmetal', [x - 0.17 + Math.min(0, fx) * 0.0, y - 0.17, z - 0.17], [x + 0.17, y + 0.17, z + 0.17]);
        const lg = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8); lg.rotateX(Math.PI / 2); lg.rotateY(Math.atan2(fx, fz));
        emissive(lg, [x + fx * 0.24, y, z + fz * 0.24], 0xff2010, emit.reds);
        break;
      }
      case 'conveyor': {
        const [x0, , z0] = P.min, [x1, y1, z1] = P.max;
        box('darkmetal', [x0, 0, z0], [x1, y1 - 0.12, z1], { faces: 'pxnxpznz' });
        box('yellow', [x0, y1 - 0.12, z0 - 0.06], [x1, y1 + 0.08, z0 + 0.04]); box('yellow', [x0, y1 - 0.12, z1 - 0.04], [x1, y1 + 0.08, z1 + 0.06]);
        for (let x = x0 + 0.5; x < x1; x += 2) box('metal', [x - 0.1, 0, z0 - 0.1], [x + 0.1, y1 - 0.1, z1 + 0.1]);
        const t = tex('conveyor').clone(); t.needsUpdate = true; t.repeat.set((x1 - x0) / 1, 1); t.wrapS = t.wrapT = THREE.RepeatWrapping;
        const belt = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0 - 0.1), new THREE.MeshBasicMaterial({ map: t, color: probeColor([0, 1, -38]) }));
        belt.rotation.x = -Math.PI / 2; belt.position.set((x0 + x1) / 2, y1 + 0.005, (z0 + z1) / 2); group.add(belt);
        dyn.conveyor = { belt, tex: t };
        break;
      }
      case 'hopper': {
        const [x0, , z0] = P.min, [x1, y1, z1] = P.max;
        box('rust', [x0, 0, z0], [x1, 1.0, z1]);
        box('metal', [x0 - 0.2, 1.0, z0 - 0.2], [x1, y1, z0]); box('metal', [x0 - 0.2, 1.0, z1], [x1, y1, z1 + 0.2]); box('metal', [x0 - 0.2, 1.0, z0], [x0, y1, z1]);
        box('hazard', [x0 - 0.2, y1, z0 - 0.2], [x1, y1 + 0.03, z1 + 0.2], { faces: 'py' });
        const pit = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 - 0.1, z1 - z0 - 0.1), new THREE.MeshBasicMaterial({ color: 0x060607 }));
        pit.rotation.x = -Math.PI / 2; pit.position.set((x0 + x1) / 2, 1.01, (z0 + z1) / 2); group.add(pit);
        break;
      }
      case 'crusher': {
        const [x0, , z0] = P.min, [x1, y1, z1] = P.max;
        box('metal', [x0, 0, z0], [x1, y1, z1]);
        box('rust', [x0 - 0.05, 0.4, z0 - 0.05], [x1 + 0.05, 1.0, z1 + 0.05], { faces: 'pxnxpznz' });
        box('hazard', [x0 - 0.06, y1 - 0.5, z0 - 0.06], [x1 + 0.06, y1 - 0.2, z1 + 0.06], { faces: 'pxnxpznz' });
        for (let i = 0; i < 4; i++) box('darkmetal', [x0 + 0.6 + i * 1.0, 2.0, z1], [x0 + 1.2 + i * 1.0, 3.2, z1 + 0.06], { faces: 'pz' });
        const jaw = new THREE.Group();
        const jm = new THREE.MeshBasicMaterial({ map: tex('darkmetal'), color: probeColor([10, 2, -35]) });
        for (let i = 0; i < 2; i++) { const j = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 0.5), jm); j.position.set(i ? 0.4 : -0.4, 0, 0); jaw.add(j); }
        jaw.position.set(x0 + 0.3, 1.2, (z0 + z1) / 2); jaw.rotation.y = Math.PI / 2; group.add(jaw);
        const lightM = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.08), new THREE.MeshBasicMaterial({ color: 0x300808 }));
        lightM.position.set((x0 + x1) / 2, y1 - 0.8, z1 + 0.05); group.add(lightM);
        dyn.crusher = { jaw, light: lightM };
        break;
      }
      case 'panel': {
        const [x, , z] = P.pos;
        box('darkmetal', [x - 1, 0, z - 0.25], [x + 1, 1.05, z + 0.25]);
        box('yellow', [x - 1.01, 0.95, z - 0.26], [x + 1.01, 1.06, z + 0.26], { faces: 'pxnxpznzpy' });
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.32), new THREE.MeshBasicMaterial({ color: 0x103010 }));
        scr.position.set(x - 0.45, 1.075, z + 0.02); scr.rotation.x = -Math.PI / 2 + 0.5; group.add(scr);
        dyn.panelScreen = scr;
        break;
      }
      case 'ladder': {
        box('yellow', [P.x - 0.47, P.y0, P.z - 0.04], [P.x - 0.41, P.y1 + 0.9, P.z + 0.04]);
        box('yellow', [P.x + 0.41, P.y0, P.z - 0.04], [P.x + 0.47, P.y1 + 0.9, P.z + 0.04]);
        for (let y = 0.35; y < P.y1; y += 0.35) box('metal', [P.x - 0.41, y - 0.025, P.z - 0.03], [P.x + 0.41, y + 0.025, P.z + 0.03]);
        break;
      }
      case 'tank': {
        cyl('metal', [P.x, 0, P.z], [P.x, P.h, P.z], P.r, 10);
        for (const y of [0.8, P.h - 0.8]) cyl('darkmetal', [P.x, y - 0.1, P.z], [P.x, y + 0.1, P.z], P.r + 0.04, 10);
        cyl('rust', [P.x, P.h, P.z], [P.x, P.h + 0.3, P.z], P.r * 0.4, 8);
        break;
      }
      case 'machine': {
        const [x0, , z0] = P.min, [x1, y1, z1] = P.max;
        box(P.variant === 2 ? 'darkmetal' : 'metal', [x0, 0, z0], [x1, y1, z1]);
        box('rust', [x0 + 0.1, y1, z0 + 0.1], [x1 - 0.1, y1 + 0.15, z1 - 0.1]);
        const n = Math.max(1, Math.floor((x1 - x0) / 1.5));
        for (let i = 0; i < n; i++) {
          const cx = x0 + (i + 0.5) * (x1 - x0) / n;
          box('darkmetal', [cx - 0.4, 0.6, z1], [cx + 0.4, 1.6, z1 + 0.05], { faces: 'pz' });
          box('darkmetal', [cx - 0.4, 0.6, z0 - 0.05], [cx + 0.4, 1.6, z0], { faces: 'nz' });
          emissive(new THREE.BoxGeometry(0.06, 0.06, 0.02), [cx + 0.3, 1.8, z1 + 0.02], i % 2 ? 0x30ff50 : 0xffb020, (emit.zones[zAt(cx, z1)] ||= []));
        }
        break;
      }
      case 'dock': {
        const [x0, , z0] = P.min, [x1, , z1] = P.max;
        for (const [a, b] of [[[x0, 0, z0], [x1, 0.012, z0 + 0.2]], [[x0, 0, z1 - 0.2], [x1, 0.012, z1]], [[x0, 0, z0], [x0 + 0.2, 0.012, z1]], [[x1 - 0.2, 0, z0], [x1, 0.012, z1]]]) box('hazard', a, b, { faces: 'py' });
        break;
      }
      case 'pipe': cyl(P.r > 0.25 ? 'rust' : P.r > 0.1 ? 'metal' : 'darkmetal', P.a, P.b, P.r, 6, { caps: false }); break;
      case 'pilaster': {
        const [x0, y0, z0] = P.min, [x1, y1, z1] = P.max;
        if (P.style === 'metal') {
          box('darkmetal', P.min, P.max);
          box('yellow', [x0 - 0.01, y0, z0 - 0.01], [x1 + 0.01, y0 + 0.6, z1 + 0.01], { faces: 'pxnxpznz' });
        } else {
          box('concrete', P.min, P.max);
          box('hazard', [x0 - 0.01, y0, z0 - 0.01], [x1 + 0.01, y0 + 0.5, z1 + 0.01], { faces: 'pxnxpznz' });
          box('darkmetal', [x0 - 0.04, y1 - 0.35, z0 - 0.04], [x1 + 0.04, y1, z1 + 0.04]);
        }
        break;
      }
      case 'walllamp': {
        const [x, y, z] = P.pos, [nx, nz] = P.normal;
        const w = 0.16, along = nx !== 0 ? 'z' : 'x';
        const hx = along === 'x' ? 0.22 : 0.1, hz = along === 'z' ? 0.22 : 0.1;
        box('darkmetal', [x - hx - nx * 0.05, y + 0.08, z - hz - nz * 0.05], [x + hx - nx * 0.05, y + 0.16, z + hz - nz * 0.05]);
        emissive(new THREE.BoxGeometry(along === 'x' ? 0.36 : w, 0.1, along === 'z' ? 0.36 : w), [x, y, z], P.color, (emit.zones[zAt(x, z)] ||= []));
        for (const s2 of [-1, 1]) box('darkmetal', along === 'x' ? [x + s2 * 0.2 - 0.015, y - 0.07, z - 0.1] : [x - 0.1, y - 0.07, z + s2 * 0.2 - 0.015], along === 'x' ? [x + s2 * 0.2 + 0.015, y + 0.08, z + 0.1] : [x + 0.1, y + 0.08, z + s2 * 0.2 + 0.015]);
        break;
      }
      case 'truss': {
        const [ax, y, z] = P.a, bx = P.b[0];
        box('darkmetal', [ax, y, z - 0.15], [bx, y + 0.12, z + 0.15]);
        box('darkmetal', [ax, y - 0.7, z - 0.15], [bx, y - 0.58, z + 0.15]);
        for (let x = ax + 0.5; x < bx; x += 1.6) box('darkmetal', [x - 0.05, y - 0.6, z - 0.05], [x + 0.05, y, z + 0.05]);
        break;
      }
      case 'doorframe': {
        const t = 0.3, d = 0.35;
        const post = (c) => P.axis === 'x' ? [[P.at - d, P.f, c - t / 2], [P.at + d, P.f + P.h, c + t / 2]] : [[c - t / 2, P.f, P.at - d], [c + t / 2, P.f + P.h, P.at + d]];
        for (const c of [P.a + t / 2, P.b - t / 2]) { const [mn, mx] = post(c); box('darkmetal', mn, mx); box('hazard', [mn[0] - 0.01, mn[1] + 0.2, mn[2] - 0.01], [mx[0] + 0.01, mn[1] + 1.4, mx[2] + 0.01], { faces: 'pxnxpznz' }); }
        const hd = P.axis === 'x' ? [[P.at - d, P.f + P.h - 0.35, P.a], [P.at + d, P.f + P.h, P.b]] : [[P.a, P.f + P.h - 0.35, P.at - d], [P.b, P.f + P.h, P.at + d]];
        box('yellow', hd[0], hd[1]);
        box('hazard', P.axis === 'x' ? [P.at - 0.5, P.f, P.a] : [P.a, P.f, P.at - 0.5], P.axis === 'x' ? [P.at + 0.5, P.f + 0.012, P.b] : [P.b, P.f + 0.012, P.at + 0.5], { faces: 'py' });
        // Direction signs on both faces of the header.
        for (const [label, side] of P.signs || []) {
          const facing = P.axis === 'x' ? [side, 0] : [0, side];
          const mid = (P.a + P.b) / 2;
          const pos = P.axis === 'x' ? [P.at + side * (d + 0.02), P.f + P.h - 0.6, mid] : [mid, P.f + P.h - 0.6, P.at + side * (d + 0.02)];
          planeMesh(signTexture('TO ' + label, { small: true }), Math.min(2.6, (P.b - P.a) * 0.7), 0.36, pos, facing, { transparent: false, color: 0xc0c0c0 });
        }
        break;
      }
      case 'shelf': {
        for (const x of [P.x0, P.x0 + (P.x1 - P.x0) / 4, P.x0 + (P.x1 - P.x0) / 2, P.x0 + 3 * (P.x1 - P.x0) / 4, P.x1]) box('yellow', [x - 0.06, 0, P.z - 0.6], [x + 0.06, P.h, P.z + 0.6]);
        for (let l = 0; l < P.levels; l++) {
          const y = 0.25 + l * 1.3;
          box('metal', [P.x0, y - 0.04, P.z - 0.6], [P.x1, y + 0.04, P.z + 0.6]);
          // Stock on the shelves (static clutter, deterministic).
          for (let x = P.x0 + 0.5; x < P.x1 - 0.5; x += 1.1) {
            const h = (Math.sin(x * 12.9898 + l * 78.233 + P.z) * 43758.5453) % 1; const r = Math.abs(h);
            if (r < 0.3 || l === P.levels - 1 && r < 0.6) continue;
            const s = 0.5 + r * 0.4;
            localBox(r > 0.75 ? 'darkmetal' : 'wood', [x, y + 0.04 + s / 2, P.z + (r - 0.5) * 0.3], [s, s, s]);
          }
        }
        break;
      }
      case 'table': box('wood', P.min, P.max, { faces: 'pypxnxpznz' }); break;
      case 'generator': {
        const [x0, , z0] = P.min, [x1, y1, z1] = P.max;
        box('darkmetal', [x0, 0, z0], [x1, 0.5, z1]);
        cyl('metal', [x0 + 0.5, 1.5, (z0 + z1) / 2], [x1 - 0.5, 1.5, (z0 + z1) / 2], 1.3, 10);
        for (let x = x0 + 1; x < x1 - 0.5; x += 1) cyl('rust', [x - 0.1, 1.5, (z0 + z1) / 2], [x + 0.1, 1.5, (z0 + z1) / 2], 1.38, 10, { caps: false });
        box('hazard', [x0 - 0.02, 0.5, z0 - 0.02], [x1 + 0.02, 0.75, z1 + 0.02], { faces: 'pxnxpznz' });
        cyl('darkmetal', [x1 - 1, 2.6, (z0 + z1) / 2], [x1 - 1, y1 + 2.5, (z0 + z1) / 2], 0.25, 6);
        const glow = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.05), new THREE.MeshBasicMaterial({ color: 0x40ff70 }));
        glow.position.set((x0 + x1) / 2, 1.6, z0 - 0.05); group.add(glow);
        const glow2 = glow.clone(); glow2.material = glow.material; glow2.position.z = z1 + 0.05; group.add(glow2);
        dyn.generator = glow;
        break;
      }
      case 'cage': {
        const [x0, , z0] = P.min, [x1, y1, z1] = P.max;
        for (let x = x0 + 0.2; x < x1; x += 0.3) { if (x > -13.6 && x < -12.0) continue; box('darkmetal', [x - 0.03, 0, z0 - 0.08], [x + 0.03, y1, z0 + 0.0]); }
        box('yellow', [x0, y1 - 0.15, z0 - 0.1], [x1, y1, z0 + 0.02]);
        planeMesh(signTexture('CONTAINMENT', { small: true, warn: true }), 2.2, 0.32, [(x0 + x1) / 2, y1 + 0.3, z0 - 0.12], [0, -1], { transparent: false });
        break;
      }
      case 'breakerPanel': {
        const [x, y, z] = P.pos;
        box('darkmetal', [x - P.w / 2 + 2, y - 0.9, z - 0.25], [x + P.w / 2 - 2, y + 0.9, z + 0.06]);
        box('yellow', [x - P.w / 2 + 2, y + 0.9, z - 0.26], [x + P.w / 2 - 2, y + 1.0, z + 0.06]);
        break;
      }
      case 'lantern': {
        const [x, f, z] = P.pos;
        box('wood', [x - 0.1, f, z - 0.1], [x + 0.1, f + P.h, z + 0.1]);
        emissive(new THREE.BoxGeometry(0.22, 0.3, 0.22), [x + 0.2, f + P.h - 0.1, z], 0xffa040, (emit.zones.mining ||= []));
        box('darkmetal', [x + 0.05, f + P.h + 0.03, z - 0.14], [x + 0.35, f + P.h + 0.08, z + 0.14]);
        break;
      }
      case 'beam': {
        const t = 0.15;
        if (P.axis === 'x') {
          box('wood', [P.x - t, P.y0, P.z0], [P.x + t, P.y0 + 0.001 + (P.y1 - P.y0), P.z0 + 2 * t]);
          box('wood', [P.x - t, P.y0, P.z1 - 2 * t], [P.x + t, P.y1, P.z1]);
          box('wood', [P.x - t, P.y1 - 2 * t, P.z0], [P.x + t, P.y1, P.z1]);
        } else {
          box('wood', [P.x - t, P.y0, P.z0], [P.x + t, P.y1, P.z0 + 2 * t]);
          box('wood', [P.x - t, P.y0, P.z1 - 2 * t], [P.x + t, P.y1, P.z1]);
          box('wood', [P.x - t, P.y1 - 2 * t, P.z0], [P.x + t, P.y1, P.z1]);
        }
        break;
      }
      case 'rails': {
        for (let x = P.a[0]; x < P.b[0]; x += 0.8) {
          const f = F.floorAt(x, P.a[1]); if (f === null) continue;
          box('wood', [x - 0.1, f, P.a[1] - 0.6], [x + 0.1, f + 0.06, P.a[1] + 0.6]);
          box('darkmetal', [x - 0.42, f + 0.06, P.a[1] - 0.45], [x + 0.42, f + 0.12, P.a[1] - 0.39]);
          box('darkmetal', [x - 0.42, f + 0.06, P.a[1] + 0.39], [x + 0.42, f + 0.12, P.a[1] + 0.45]);
        }
        break;
      }
      case 'cart': {
        const [x, f, z] = P.pos;
        box('rust', [x - 0.8, f + 0.3, z - 0.7], [x + 0.8, f + 1.1, z + 0.7]);
        for (const [dx, dz] of [[-0.5, -0.72], [0.5, -0.72], [-0.5, 0.72], [0.5, 0.72]]) cyl('darkmetal', [x + dx, f + 0.22, z + dz - 0.04], [x + dx, f + 0.22, z + dz + 0.04], 0.2, 8);
        for (let i = 0; i < 6; i++) box('darkrock', [x - 0.6 + i * 0.22, f + 1.0, z - 0.4 + (i % 3) * 0.3], [x - 0.42 + i * 0.22, f + 1.25, z - 0.2 + (i % 3) * 0.3]);
        break;
      }
      case 'orebin': { const [x, f, z] = P.pos; box('metal', [x - 1, f, z - 1], [x + 1, f + 1.2, z + 1]); box('darkrock', [x - 0.9, f + 1.2, z - 0.9], [x + 0.9, f + 1.3, z + 0.9], { faces: 'py' }); break; }
      case 'toolrack': {
        const [x, y, z] = P.pos; const [, fz] = P.facing;
        box('wood', [x - 1.2, y, z - 0.12 * fz - 0.12], [x + 1.2, y + 2.0, z + 0.12]);
        planeMesh(signTexture('TOOLS', { small: true }), 1.2, 0.22, [x, y + 1.85, z + fz * 0.14], P.facing, { transparent: false });
        break;
      }
      case 'beaconPost': {
        const [x, y, z] = P.pos; const [fx, fz] = P.facing;
        box('darkmetal', [x - 0.1 + fx * 0.0, y, z - 0.1], [x + 0.1, y + 2.3, z + 0.1]);
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.3, 8), new THREE.MeshBasicMaterial({ color: 0x302020 }));
        lamp.position.set(x + fx * 0.15, y + 2.45, z + fz * 0.15); group.add(lamp);
        dyn.beacons[Object.keys(dyn.beacons).length] = lamp;
        break;
      }
    }
  }

  // ---------------------------------------------------------------- bake + build meshes
  const zoneGroups = {};
  const matCache = {};
  for (const [key, bucket] of buckets) {
    const [zone, t] = key.split('|');
    baker.bake(bucket, lightZone(zone) === 'mining' && zone === 'tunnel' ? 'tunnel' : null);
    const mat = matCache[key] = new THREE.MeshBasicMaterial({ map: tex(t), vertexColors: true });
    const mesh = new THREE.Mesh(bucket.geometry(), mat);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.userData.zone = zone;
    (zoneGroups[zone] ||= []).push(mesh);
    group.add(mesh);
  }

  for (const [zone, list] of Object.entries(emit.zones)) {
    const m = new THREE.Mesh(mergeGeometries(list), new THREE.MeshBasicMaterial({ vertexColors: true }));
    m.matrixAutoUpdate = false; group.add(m); dyn.lamps.push({ mesh: m, zone, base: new THREE.Color(1, 1, 1) });
  }
  if (emit.reds.length) {
    const m = new THREE.Mesh(mergeGeometries(emit.reds), new THREE.MeshBasicMaterial({ vertexColors: true }));
    m.matrixAutoUpdate = false; group.add(m); dyn.reds.push({ mesh: m, base: new THREE.Color(1, 1, 1), phase: 0 });
  }

  // ---------------------------------------------------------------- dynamic: doors
  for (const d of F.doors) {
    const sx = d.max[0] - d.min[0], sy = d.max[1] - d.min[1], sz = d.max[2] - d.min[2];
    const g = new THREE.Group();
    const isBars = d.id === 'liftGate' || d.id === 'shifterCage';
    const col = probeColor([(d.min[0] + d.max[0]) / 2, 1.5, (d.min[2] + d.max[2]) / 2]);
    if (isBars) {
      const m = new THREE.MeshBasicMaterial({ map: tex('yellow'), color: col.clone().multiplyScalar(1.3) });
      const along = sx > sz ? 'x' : 'z'; const len = Math.max(sx, sz);
      for (let i = 0; i <= len / 0.25; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, sy, 0.05), m);
        bar.position.set(along === 'x' ? -len / 2 + i * 0.25 : 0, 0, along === 'z' ? -len / 2 + i * 0.25 : 0); g.add(bar);
      }
      const top = new THREE.Mesh(new THREE.BoxGeometry(along === 'x' ? len : 0.08, 0.1, along === 'z' ? len : 0.08), m); top.position.y = sy / 2 - 0.05; g.add(top);
    } else {
      const m = new THREE.MeshBasicMaterial({ map: tex('metal'), color: col.clone().multiplyScalar(1.2) });
      const panel = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); g.add(panel);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.02, 0.3, sz + 0.02), new THREE.MeshBasicMaterial({ map: tex('hazard'), color: col })); stripe.position.y = -sy / 2 + 0.25; g.add(stripe);
    }
    g.position.set((d.min[0] + d.max[0]) / 2, (d.min[1] + d.max[1]) / 2, (d.min[2] + d.max[2]) / 2);
    group.add(g);
    dyn.doors[d.id] = { group: g, closedY: g.position.y, openY: g.position.y + sy - 0.15, open: d.open, t: d.open ? 1 : 0 };
  }

  return { group, dyn, baker, zoneGroups, matCache, probeColor };
}

// ---------------------------------------------------------------- deposits (dynamic)
export function buildDeposit(dep, probeColor) {
  const def = ORES[dep.type];
  const g = new THREE.Group(); g.position.set(...dep.pos);
  const lit = probeColor([dep.pos[0], dep.pos[1] + 0.6, dep.pos[2]]);
  const rockM = new THREE.MeshBasicMaterial({ map: tex('rock'), color: lit.clone().multiplyScalar(0.9) });
  const oreC = new THREE.Color(def.color);
  const oreM = def.glow ? new THREE.MeshBasicMaterial({ color: oreC.clone().multiplyScalar(1.4) }) : new THREE.MeshBasicMaterial({ map: tex('rock'), color: oreC.clone().multiply(lit).multiplyScalar(2.2) });
  const s = dep.size;
  let r = dep.pos[0] * 13.37 + dep.pos[2] * 7.1;
  const rr = () => { r = (Math.sin(r) * 43758.5453) % 1; return Math.abs(r); };
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.0 * s, 0.5 * s, 1.0 * s), rockM); base.position.y = 0.25 * s; g.add(base);
  const chunks = [];
  for (let i = 0; i < 9; i++) {
    const c = 0.18 + rr() * 0.22;
    const m = new THREE.Mesh(new THREE.BoxGeometry(c * s, c * s * (1 + rr()), c * s), i % 3 === 0 ? rockM : oreM);
    m.position.set((rr() - 0.5) * 0.8 * s, (0.5 + rr() * 0.4) * s, (rr() - 0.5) * 0.8 * s);
    m.rotation.set(rr() * 0.6, rr() * 3, rr() * 0.6);
    g.add(m); chunks.push(m);
  }
  if (def.glow) {
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.35 * s, 0), oreM); crystal.position.y = 1.0 * s; crystal.scale.y = 1.8; g.add(crystal); chunks.push(crystal);
  }
  mergeStatic(g);
  g.userData = { shake: 0, dep };
  return g;
}
