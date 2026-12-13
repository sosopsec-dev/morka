// MORKA facility definition: the single source of truth for layout, collision,
// navigation, interactables, spawns and lighting. Both the client (visuals,
// locomotion) and the server (AI, physics, validation) build from this.
//
// Structure is a 2.5D voxel grid (1 m cells). Each open cell has a floor and
// ceiling height; walls appear wherever open cells border closed ones. Props
// (walkways, stairs, machinery, shelving...) add their own AABB colliders.

import { CollisionWorld } from './collision.js';

export const GRID_MIN = -64;
export const GRID_SIZE = 128;
export const MAT = { concrete: 0, rock: 1, metal: 2, grate: 3, darkrock: 4 };
export const MAT_NAMES = ['concrete', 'rock', 'metal', 'grate', 'darkrock'];

let cached = null;
export function getFacility() { return cached || (cached = buildFacility()); }

// Deterministic hash noise so client and server generate identical caves.
function hash2(x, z) {
  let h = (x * 374761393 + z * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a + (b - a) * s(xf)) + ((c + (d - c) * s(xf)) - (a + (b - a) * s(xf))) * s(zf);
}

function buildFacility() {
  const N = GRID_SIZE;
  const open = new Uint8Array(N * N);
  const floor = new Float32Array(N * N);
  const ceil = new Float32Array(N * N);
  const mat = new Uint8Array(N * N);
  const zoneId = new Uint8Array(N * N);
  const idx = (x, z) => (x - GRID_MIN) + (z - GRID_MIN) * N;

  const ZONES = ['none', 'lobby', 'processing', 'storage', 'maintenance', 'mining', 'tunnel'];
  const ZID = Object.fromEntries(ZONES.map((z, i) => [z, i]));

  function carve(x0, x1, z0, z1, opt) {
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      const i = idx(x, z);
      if (opt.onlyClosed && open[i]) continue;
      if (opt.close) { open[i] = 0; continue; }
      open[i] = 1;
      floor[i] = opt.floorFn ? opt.floorFn(x, z) : opt.floor;
      ceil[i] = opt.ceilFn ? opt.ceilFn(x, z) : opt.ceil;
      mat[i] = MAT[opt.mat || 'concrete'];
      zoneId[i] = ZID[opt.zone || 'none'];
    }
  }

  // ---- Rooms -------------------------------------------------------------
  carve(-16, 16, -16, 16, { floor: 0, ceil: 14, mat: 'concrete', zone: 'lobby' });
  carve(-17, 17, -52, -27, { floor: 0, ceil: 9, mat: 'metal', zone: 'processing' });
  carve(-52, -27, -18, 18, { floor: 0, ceil: 8, mat: 'concrete', zone: 'storage' });
  carve(-16, 16, 26, 46, { floor: 0, ceil: 6, mat: 'grate', zone: 'maintenance' });

  // Mining cavern: stepped voxel floor and irregular ceiling.
  carve(27, 58, -24, 24, {
    mat: 'rock', zone: 'mining',
    floorFn: (x, z) => {
      if (x < 31) return -2;
      const n = vnoise(x * 0.18, z * 0.18) * 1.6 + vnoise(x * 0.5, z * 0.5) * 0.35;
      let f = -2 + Math.round(Math.max(0, n - 0.55) * 2) / 2;
      if (x >= 49 && z < -14) f = -0.5;          // raised ledge (crawler climb spot)
      return f;
    },
    ceilFn: (x, z) => 7.5 + Math.round(vnoise(x * 0.12 + 9, z * 0.12) * 4),
  });
  // Rock formations (solid columns inside the cavern).
  for (const [x0, x1, z0, z1] of [[38, 40, -4, -1], [48, 50, 4, 7], [33, 35, 14, 16], [51, 53, -4, -2], [44, 45, -12, -10], [55, 58, 14, 18]]) {
    carve(x0, x1, z0, z1, { close: true });
  }

  // ---- Corridors (only fill closed cells so rooms keep their properties) --
  carve(-3, 3, -27, -16, { floor: 0, ceil: 4, mat: 'concrete', zone: 'processing', onlyClosed: true });
  carve(-27, -16, -3, 3, { floor: 0, ceil: 4, mat: 'concrete', zone: 'storage', onlyClosed: true });
  carve(-1, 1, 16, 26, { floor: 0, ceil: 3, mat: 'grate', zone: 'maintenance', onlyClosed: true });
  carve(16, 27, 2, 6, {
    mat: 'rock', zone: 'tunnel', onlyClosed: true,
    floorFn: (x) => x <= 18 ? 0 : -Math.min(2, Math.ceil((x - 18) / 2) * 0.5),
    ceilFn: (x) => (x <= 18 ? 0 : -Math.min(2, Math.ceil((x - 18) / 2) * 0.5)) + 3.5,
  });
  // North-west loop: processing <-> storage.
  carve(-40, -17, -36, -32, { floor: 0, ceil: 3.5, mat: 'concrete', zone: 'tunnel', onlyClosed: true });
  carve(-42, -38, -36, -18, { floor: 0, ceil: 3.5, mat: 'concrete', zone: 'tunnel', onlyClosed: true });
  // South-east loop: mining <-> maintenance (low, tight, unsettling).
  const seFloorA = (z) => z < 28 ? -2 : z < 32 ? -1.5 : -1;
  carve(40, 44, 24, 40, { mat: 'darkrock', zone: 'tunnel', onlyClosed: true, floorFn: (x, z) => seFloorA(z), ceilFn: (x, z) => seFloorA(z) + 2.8 });
  const seFloorB = (x) => x >= 40 ? -1 : x >= 32 ? -0.5 : 0;
  carve(16, 40, 36, 40, { mat: 'darkrock', zone: 'tunnel', onlyClosed: true, floorFn: (x) => seFloorB(x), ceilFn: (x) => seFloorB(x) + 2.6 });

  const isOpen = (x, z) => x >= GRID_MIN && z >= GRID_MIN && x < GRID_MIN + N && z < GRID_MIN + N && open[idx(x, z)] === 1;

  // ---- Colliders from the grid (greedy-merged) --------------------------
  const world = new CollisionWorld();
  const boxes = [];
  const addBox = (min, max, m = 'concrete', id = null) => { boxes.push({ min, max, mat: m, id }); world.add(min, max, m, id); };

  function greedy(keyFn, emit) {
    const seen = new Uint8Array(N * N);
    for (let z = GRID_MIN; z < GRID_MIN + N; z++) for (let x = GRID_MIN; x < GRID_MIN + N; x++) {
      const i = idx(x, z); if (seen[i]) continue;
      const k = keyFn(x, z); if (k === null) continue;
      let w = 1; while (x + w < GRID_MIN + N && !seen[idx(x + w, z)] && keyFn(x + w, z) === k) w++;
      let h = 1; outer: while (z + h < GRID_MIN + N) {
        for (let dx = 0; dx < w; dx++) if (seen[idx(x + dx, z + h)] || keyFn(x + dx, z + h) !== k) break outer;
        h++;
      }
      for (let dz = 0; dz < h; dz++) for (let dx = 0; dx < w; dx++) seen[idx(x + dx, z + dz)] = 1;
      emit(x, z, w, h, k);
    }
  }
  // Floors and ceilings.
  greedy((x, z) => isOpen(x, z) ? floor[idx(x, z)] + '|' + mat[idx(x, z)] : null,
    (x, z, w, h, k) => { const [f, m] = k.split('|'); addBox([x, -12, z], [x + w, +f, z + h], MAT_NAMES[+m]); });
  greedy((x, z) => isOpen(x, z) ? ceil[idx(x, z)] + '|' + mat[idx(x, z)] : null,
    (x, z, w, h, k) => { const [c, m] = k.split('|'); addBox([x, +c, z], [x + w, 40, z + h], MAT_NAMES[+m]); });
  // Walls: closed cells touching open cells (8-neighbourhood).
  const wallMat = (x, z) => {
    if (isOpen(x, z)) return null;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      if (isOpen(x + dx, z + dz)) return mat[idx(x + dx, z + dz)];
    }
    return null;
  };
  greedy(wallMat, (x, z, w, h, m) => addBox([x, -12, z], [x + w, 40, z + h], MAT_NAMES[m]));

  // ---- Props ---------------------------------------------------------------
  const props = [];
  const lights = [];
  const P = (o) => { props.push(o); return o; };
  const solid = (min, max, m = 'metal', id = null) => addBox(min, max, m, id);
  const floorAt = (x, z) => { const xi = Math.floor(x), zi = Math.floor(z); return isOpen(xi, zi) ? floor[idx(xi, zi)] : null; };

  function railing(ax, az, bx, bz, y, h = 1.0) {
    P({ type: 'railing', a: [ax, az], b: [bx, bz], y, h });
    const t = 0.06;
    const minx = Math.min(ax, bx) - t, maxx = Math.max(ax, bx) + t, minz = Math.min(az, bz) - t, maxz = Math.max(az, bz) + t;
    solid([minx, y + h - t, minz], [maxx, y + h + t, maxz], 'metal');
    solid([minx, y + h * 0.5 - t * 0.6, minz], [maxx, y + h * 0.5 + t * 0.6, maxz], 'metal');
    const len = Math.hypot(bx - ax, bz - az); const n = Math.max(1, Math.round(len / 1.6));
    for (let i = 0; i <= n; i++) {
      const px = ax + (bx - ax) * i / n, pz = az + (bz - az) * i / n;
      solid([px - t, y, pz - t], [px + t, y + h, pz + t], 'metal');
    }
  }
  function crate(x, z, s = 1.0, y = null, variant = 0) {
    const fy = y ?? floorAt(x, z) ?? 0;
    P({ type: 'crate', pos: [x, fy, z], size: s, variant });
    solid([x - s / 2, fy, z - s / 2], [x + s / 2, fy + s, z + s / 2], 'wood');
  }
  function light(pos, color, intensity, range, kind = 'lamp') { lights.push({ pos, color, intensity, range, kind }); }
  function lamp(x, y, z, ceilY, color = 0xffe6c0, intensity = 1.6, range = 16) {
    P({ type: 'lamp', pos: [x, y, z], ceil: ceilY, color });
    light([x, y - 0.3, z], color, intensity, range, 'lamp');
  }
  function redLight(x, y, z, facing) {
    P({ type: 'redlight', pos: [x, y, z], facing });
    light([x + facing[0] * 0.4, y, z + facing[1] * 0.4], 0xff2a1a, 1.2, 7, 'red');
  }

  // == LOBBY ==
  // North walkway + east walkway with yellow safety railings.
  P({ type: 'walkway', min: [-16, 4.1, -16], max: [16, 4.5, -12.5] }); solid([-16, 4.1, -16], [16, 4.5, -12.5], 'grate');
  P({ type: 'walkway', min: [12.5, 4.1, -12.5], max: [16, 4.5, 0] }); solid([12.5, 4.1, -12.5], [16, 4.5, 0], 'grate');
  railing(-16, -12.5, -9.2, -12.5, 4.5); railing(-4.8, -12.5, 12.5, -12.5, 4.5);
  railing(12.5, -12.5, 12.5, -10.2, 4.5); railing(12.5, -7.8, 12.5, 0, 4.5); railing(12.5, 0, 16, 0, 4.5);
  for (const x of [-12, -2, 6]) { P({ type: 'pillar', x, z: -12.9, w: 0.5, y0: 0, y1: 4.1, style: 'support' }); solid([x - 0.25, 0, -13.15], [x + 0.25, 4.1, -12.65], 'metal'); }
  for (const z of [-6, -1]) { P({ type: 'pillar', x: 12.9, z, w: 0.5, y0: 0, y1: 4.1, style: 'support' }); solid([12.65, 0, z - 0.25], [13.15, 4.1, z + 0.25], 'metal'); }
  // Central staircase up to the north walkway.
  for (let i = 0; i < 9; i++) {
    const top = (i + 1) * 0.5, zf = -12.5 + (9 - i) * 1.0;
    solid([-9, 0, -12.5], [-5, top, zf], 'metal');
  }
  P({ type: 'stairs', x0: -9, x1: -5, zTop: -12.5, steps: 9, rise: 0.5, run: 1.0 });
  railing(-9, -3.5, -9, -12.5, 0.5, 1.0); railing(-5, -3.5, -5, -12.5, 0.5, 1.0);
  // Heavy structural pillars to the ceiling.
  for (const [x, z] of [[-8, 6], [7, 11], [-11, -12.9]]) {
    if (x === -11) continue;
    P({ type: 'pillar', x, z, w: 1.4, y0: 0, y1: 14, style: 'concrete' }); solid([x - 0.7, 0, z - 0.7], [x + 0.7, 14, z + 0.7], 'concrete');
  }
  // Watch tower with red band and bridge to the walkway.
  P({ type: 'tower', x: 9, z: -9, r: 2.1, h: 12 });
  solid([7, 0, -10.2], [11, 12, -7.8], 'concrete'); solid([7.8, 0, -11], [10.2, 12, -7], 'concrete');
  solid([11, 4.1, -10], [12.5, 4.5, -8], 'grate'); P({ type: 'walkway', min: [11, 4.1, -10], max: [12.5, 4.5, -8] });
  light([9, 10, -6.7], 0xff2010, 1.6, 10, 'red');
  // Mine entrance dome with gorilla emblem (stepped voxel dome).
  const domeCols = [];
  for (let x = 9; x < 16; x++) for (let z = 0; z < 8; z++) {
    const u = (16 - (x + 0.5)) / 7, v = ((z + 0.5) - 4) / 4.2;
    const k = 1 - Math.pow(u, 4) - v * v * 1.0;
    if (k <= 0) continue;
    const h = Math.round(6.5 * Math.sqrt(k) * 2) / 2; if (h < 0.5) continue;
    const inChannel = z >= 2 && z < 6;
    const y0 = inChannel ? 3.5 : 0;
    if (h <= y0) continue;
    domeCols.push([x, z, y0, h]);
    solid([x, y0, z], [x + 1, h, z + 1], 'concrete');
  }
  P({ type: 'dome', cols: domeCols, emblem: { pos: [9.55, 4.65, 4], size: 2.1 }, arch: { x: 9.0, z0: 2, z1: 6, h: 3.5 } });
  redLight(9.7, 3.75, 6.3, [-1, 0]);
  // Branding, menu board, stats board, mirror.
  P({ type: 'logo', pos: [-15.95, 8.2, -8.5], w: 12, h: 5.4, facing: [1, 0] });
  P({ type: 'board', id: 'mainMenu', pos: [-15.85, 2.35, -8.5], w: 5.2, h: 3.4, facing: [1, 0] });
  solid([-16, 0.6, -11.2], [-15.75, 4.1, -5.8], 'metal');
  P({ type: 'board', id: 'stats', pos: [11.3, 2.6, 9.6], w: 2.6, h: 1.5, yaw: -2.25, post: true });
  solid([11.1, 0, 9.4], [11.5, 1.8, 9.8], 'metal');
  P({ type: 'board', id: 'tasks', pos: [-6.0, 2.6, 15.85], w: 3.6, h: 2.2, facing: [0, -1] });
  solid([-7.9, 1.4, 15.75], [-4.1, 3.8, 16], 'metal');
  P({ type: 'mirror', pos: [-13.6, 0, -3.9], yaw: Math.PI / 2 });
  solid([-14.2, 0, -4.5], [-13.0, 0.35, -3.3], 'metal');
  P({ type: 'sign', text: 'FACILITY|SECTOR', big: 'A', pos: [15.95, 3.0, 12], w: 6, h: 2.6, facing: [-1, 0] });
  P({ type: 'sign', text: 'PROCESSING', pos: [0, 4.9, -15.95], w: 4.2, h: 0.6, facing: [0, 1], small: true });
  P({ type: 'sign', text: 'STORAGE', pos: [-15.95, 4.9, 0], w: 3.4, h: 0.6, facing: [1, 0], small: true });
  P({ type: 'sign', text: 'MAINTENANCE', pos: [0, 3.8, 15.95], w: 4.2, h: 0.6, facing: [0, -1], small: true });
  P({ type: 'sign', text: 'MINE ACCESS', pos: [9.4, 6.3, 4], w: 3.4, h: 0.55, facing: [-1, 0], small: true });
  // Crates and clutter.
  crate(6.8, 8.6, 1.1); crate(7.9, 8.6, 1.1); crate(7.35, 8.6, 0.9, 1.1, 1); crate(6.5, 1.0, 1.0);
  crate(14.2, 14.2, 1.2); crate(14.2, 12.9, 1.2, null, 1); crate(12.9, 14.2, 1.0); crate(-14.5, 14.3, 1.2); crate(-13.2, 14.6, 0.9, null, 1);
  crate(-14.6, 10.6, 1.0); crate(15, -14.8, 1.0, 4.5);
  // Freight lift (Be the Monster exit) in the south-east corner.
  P({ type: 'lift', min: [11, 0, 11], max: [15.5, 3.2, 15.5] });
  solid([11, 0, 15.5], [15.6, 3.2, 15.7], 'metal');
  // Lamps and red warning lights.
  for (const [x, z] of [[-8, -4], [0, 4], [8, 2], [-8, 10], [4, -6], [-2, -10]]) lamp(x, 10.8, z, 14);
  redLight(0, 4.4, -15.7, [0, 1]); redLight(-15.7, 4.4, 0, [1, 0]); redLight(0, 3.35, 15.7, [0, -1]);
  light([0, 3, 13], 0xffd8a0, 0.7, 8);

  // == PROCESSING ==
  P({ type: 'conveyor', min: [-10, 0, -39], max: [8, 1.0, -37] }); solid([-10, 0, -39], [8, 1.0, -37], 'metal');
  P({ type: 'hopper', min: [-14, 0, -40], max: [-10, 2.2, -36] });
  solid([-14, 0, -40], [-10, 1.0, -36], 'metal');
  solid([-14.2, 1.0, -40.2], [-10, 2.2, -40], 'metal'); solid([-14.2, 1.0, -36], [-10, 2.2, -35.8], 'metal');
  solid([-14.2, 1.0, -40], [-14, 2.2, -36], 'metal');
  P({ type: 'crusher', min: [8, 0, -40.5], max: [13, 4.2, -35.5] }); solid([8, 0, -40.5], [13, 4.2, -35.5], 'metal');
  P({ type: 'panel', pos: [0, 0, -33.25], id: 'crusherPanel' }); solid([-1, 0, -33.5], [1, 1.05, -33.0], 'metal');
  P({ type: 'walkway', min: [-17, 3.1, -52], max: [17, 3.5, -48.5] }); solid([-17, 3.1, -52], [17, 3.5, -48.5], 'grate');
  railing(-17, -48.5, -1.2, -48.5, 3.5); railing(1.2, -48.5, 17, -48.5, 3.5);
  P({ type: 'ladder', x: 0, z: -48.4, y0: 0, y1: 3.5 });
  for (let y = 0.35; y < 3.5; y += 0.35) solid([-0.45, y - 0.03, -48.45], [0.45, y + 0.03, -48.35], 'metal');
  for (const [x, z] of [[-13, -46], [-8, -46]]) { P({ type: 'tank', x, z, r: 1.3, h: 5 }); solid([x - 1.2, 0, z - 1.2], [x + 1.2, 5, z + 1.2], 'metal'); }
  for (const [x0, z0, x1, z1] of [[4, -47, 7, -44], [10, -47, 14, -43]]) { P({ type: 'machine', min: [x0, 0, z0], max: [x1, 2.4, z1], variant: 1 }); solid([x0, 0, z0], [x1, 2.4, z1], 'metal'); }
  P({ type: 'dock', min: [-16.5, 0, -31.5], max: [-12.5, 0.02, -27.5] });
  P({ type: 'pipe', a: [-17, 7.5, -30], b: [17, 7.5, -30], r: 0.22 }); P({ type: 'pipe', a: [-17, 7.0, -45], b: [17, 7.0, -45], r: 0.3 });
  P({ type: 'sign', text: 'CRUSHER', pos: [10.5, 4.7, -35.45], w: 2.4, h: 0.5, facing: [0, 1], small: true });
  P({ type: 'sign', text: 'ORE INTAKE', pos: [-12, 2.9, -35.75], w: 2.6, h: 0.5, facing: [0, 1], small: true });
  P({ type: 'sign', text: 'SUPPLY DOCK', pos: [-14.5, 2.6, -26.98], w: 3, h: 0.5, facing: [0, -1], small: true });
  for (const [x, z] of [[-9, -31], [9, -31], [-9, -44], [9, -44], [0, -38]]) lamp(x, 8.2, z, 9, 0xfff0d8, 1.5, 14);
  redLight(16.7, 3.0, -38, [-1, 0]);
  crate(15.5, -28.6, 1.0); crate(15.5, -29.7, 1.0, null, 1); crate(-15.6, -50.8, 1.0, 3.5);

  // == STORAGE ==
  for (const z of [-10, -4, 4, 10]) {
    P({ type: 'shelf', x0: -48, x1: -31, z, depth: 1.2, h: 4.5, levels: 4 });
    for (const x of [-48, -43.75, -39.5, -35.25, -31]) solid([x - 0.06, 0, z - 0.6], [x + 0.06, 4.5, z + 0.6], 'metal');
    for (let l = 0; l < 4; l++) { const y = 0.25 + l * 1.3; solid([-48, y - 0.04, z - 0.6], [-31, y + 0.04, z + 0.6], 'metal'); }
  }
  P({ type: 'table', min: [-32.5, 0, 14.8], max: [-29.5, 0.9, 16.4] }); solid([-32.5, 0.82, 14.8], [-29.5, 0.9, 16.4], 'wood');
  for (const [x, z] of [[-50.5, 16.5], [-49.3, 16.5], [-50.5, 15.3], [-28.6, -16.6], [-29.8, -16.6], [-35, 16.6]]) crate(x, z, 1.1);
  crate(-50.5, 16.5, 1.0, 1.1, 1);
  for (const [x, z] of [[-40, -7], [-40, 7], [-34, 0], [-46, 0]]) lamp(x, 7.4, z, 8, 0xffe2b0, 1.2, 12);
  P({ type: 'sign', text: 'STORAGE B', pos: [-51.95, 5.2, 0], w: 4, h: 0.8, facing: [1, 0], small: true });

  // == MAINTENANCE ==
  P({ type: 'generator', min: [-3, 0, 33], max: [3, 3.5, 39] }); solid([-3, 0, 33], [3, 3.5, 39], 'metal');
  for (const [x0, z0, x1, z1] of [[-14, 30, -6, 31], [6, 30, 14, 31], [-14, 41, -6, 42], [6, 41, 14, 42]]) {
    P({ type: 'machine', min: [x0, 0, z0], max: [x1, 2.6, z1], variant: 2 }); solid([x0, 0, z0], [x1, 2.6, z1], 'metal');
  }
  for (const z of [28, 34, 40, 44]) P({ type: 'pipe', a: [-16, 5.3, z], b: [16, 5.3, z], r: 0.16 });
  for (const [x, z] of [[-15.6, 33], [15.6, 33], [-15.6, 39]]) { P({ type: 'pipe', a: [x, 0, z], b: [x, 6, z], r: 0.2 }); solid([x - 0.2, 0, z - 0.2], [x + 0.2, 6, z + 0.2], 'metal'); }
  P({ type: 'cage', min: [-15.6, 0, 43], max: [-11, 3, 45.9] });
  solid([-15.6, 0, 42.9], [-11.2, 3, 43.05], 'metal');
  P({ type: 'breakerPanel', pos: [0, 1.5, 45.9], w: 14, facing: [0, -1] });
  for (const [x, z] of [[-8, 36], [8, 36], [0, 28.5], [0, 44]]) lamp(x, 5.6, z, 6, 0xc8ffd0, 0.85, 10);
  redLight(0, 2.7, 26.2, [0, 1]); redLight(15.7, 2.4, 38, [-1, 0]);
  crate(14.5, 44.5, 1.0); crate(13.4, 44.6, 0.9, null, 1);
  P({ type: 'sign', text: 'DANGER - HIGH VOLTAGE', pos: [0, 4.0, 45.95], w: 5.5, h: 0.6, facing: [0, -1], small: true, warn: true });

  // == MINING ==
  const mineLamp = (x, z, h = 3.2) => { const f = floorAt(x, z) ?? -2; P({ type: 'lantern', pos: [x, f, z], h }); light([x, f + h, z], 0xffa040, 1.5, 12, 'lantern'); solid([x - 0.12, f, z - 0.12], [x + 0.12, f + h, z + 0.12], 'wood'); };
  for (const [x, z] of [[30, 0], [36, -14], [36, 12], [46, 4], [46, -8], [53, 10], [53, -18], [42, 21], [30, -20], [21, 2.4], [25.5, 5.6], [20, 36.4], [26, 39.6], [33, 36.4], [39, 39.6], [40.4, 33], [43.6, 28]]) mineLamp(x, z);
  for (const x of [19.5, 23.5]) { const f = floorAt(x, 4); P({ type: 'beam', x, z0: 2, z1: 6, y0: f, y1: f + 3.5 }); }
  for (const x of [28.5, 41.5]) { P({ type: 'beam', x, z0: 36, z1: 40, y0: floorAt(x, 38), y1: floorAt(x, 38) + 2.6, axis: 'x' }); }
  P({ type: 'rails', a: [16, 4], b: [44, 4] });
  P({ type: 'cart', pos: [33, floorAt(33, 4.3), 4.3] }); solid([32.2, floorAt(33, 4) ?? -2, 3.6], [33.8, (floorAt(33, 4) ?? -2) + 1.1, 5.0], 'metal');
  P({ type: 'orebin', pos: [29, floorAt(29, -6), -6] }); solid([28, -2, -7], [30, -0.8, -5], 'metal');
  for (const [x, z] of [[29, 21], [30, 21], [29.5, 21, 1]]) crate(x, z, 0.95, null, z === 21 && x === 29.5 ? 1 : 0);

  // ---- Auto-detailing pass: columns, wall lamps, door frames, pipes, trusses, signs ----------
  // Runs over every wall in the grid so no corridor or room is left as a bare box.
  const isCave = (m) => m === MAT.rock || m === MAT.darkrock;
  const wallRuns = [];
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const alongX = dx !== 0 ? false : true;           // wall runs along X when the neighbour is in Z
    const seen = new Set();
    for (let z = GRID_MIN; z < GRID_MIN + N; z++) for (let x = GRID_MIN; x < GRID_MIN + N; x++) {
      const k = x + ',' + z; if (seen.has(k)) continue;
      if (!isOpen(x, z) || isOpen(x + dx, z + dz)) continue;
      const i0 = idx(x, z); const f0 = floor[i0], c0 = ceil[i0], m0 = mat[i0];
      const run = [];
      let cx = x, cz = z;
      while (isOpen(cx, cz) && !isOpen(cx + dx, cz + dz) && floor[idx(cx, cz)] === f0 && ceil[idx(cx, cz)] === c0) { run.push([cx, cz]); seen.add(cx + ',' + cz); if (alongX) cx++; else cz++; }
      if (run.length) wallRuns.push({ dx, dz, cells: run, f: f0, c: c0, m: m0, zone: ZONES[zoneId[i0]] });
    }
  }
  for (const R of wallRuns) {
    if (isCave(R.m) || R.cells.length < 3) continue;
    const h = R.c - R.f;
    const corridor = h <= 4.5;
    // Wall plane coordinate and inward normal.
    for (let j = 1; j < R.cells.length - 1; j++) {
      const [cx, cz] = R.cells[j];
      const coord = R.dx === 0 ? cx : cz;
      if (((coord % 6) + 6) % 6 !== 0) continue;
      const wx = R.dx === 1 ? cx + 1 : R.dx === -1 ? cx : cx + 0.5;
      const wz = R.dz === 1 ? cz + 1 : R.dz === -1 ? cz : cz + 0.5;
      const nx = -R.dx, nz = -R.dz;
      const depth = corridor ? 0.22 : 0.35, width = corridor ? 0.36 : 0.6;
      const min = [wx + Math.min(0, nx * depth) - (R.dx === 0 ? width / 2 : 0), R.f, wz + Math.min(0, nz * depth) - (R.dz === 0 ? width / 2 : 0)];
      const max = [wx + Math.max(0, nx * depth) + (R.dx === 0 ? width / 2 : 0), R.c, wz + Math.max(0, nz * depth) + (R.dz === 0 ? width / 2 : 0)];
      // Skip spots where a prop already stands against the wall.
      const midX = (min[0] + max[0]) / 2 + nx * 0.4, midZ = (min[2] + max[2]) / 2 + nz * 0.4;
      if (world.query(midX - 0.3, midZ - 0.3, midX + 0.3, midZ + 0.3).some((b) => b.min[1] < R.f + 2 && b.max[1] > R.f + 0.05 && b.min[1] > R.f - 1 && midX > b.min[0] - 0.3 && midX < b.max[0] + 0.3 && midZ > b.min[2] - 0.3 && midZ < b.max[2] + 0.3)) continue;
      P({ type: 'pilaster', min, max, style: R.m === MAT.metal || R.m === MAT.grate ? 'metal' : 'concrete', normal: [nx, nz] });
      solid(min, max, 'concrete');
      // Wall lamp on every column in corridors, every other column in rooms.
      if (corridor || (((coord / 6) | 0) % 2 === 0)) {
        const ly = Math.min(R.c - 0.5, R.f + (corridor ? 2.5 : 3.2));
        const lx = (min[0] + max[0]) / 2 + nx * (depth / 2 + 0.12), lz = (min[2] + max[2]) / 2 + nz * (depth / 2 + 0.12);
        const col = R.zone === 'maintenance' ? 0xc8ffd0 : corridor ? 0xffd8a0 : 0xffe6c0;
        P({ type: 'walllamp', pos: [lx, ly, lz], normal: [nx, nz], color: col });
        light([lx + nx * 0.2, ly - 0.1, lz + nz * 0.2], col, corridor ? 0.9 : 0.75, corridor ? 8 : 10, 'lamp');
      }
    }
  }
  // Ceiling trusses in the big halls (visual only, above reach).
  for (const [zone, x0, x1, z0, z1, y] of [['lobby', -16, 16, -16, 16, 13.2], ['processing', -17, 17, -52, -27, 8.3], ['storage', -52, -27, -18, 18, 7.3]]) {
    for (let z = z0 + 4; z < z1 - 1; z += 6) P({ type: 'truss', a: [x0, y, z], b: [x1, y, z] });
  }
  // Door frames + direction signs at every room/corridor junction.
  const frames = [
    { axis: 'x', at: -16, a: -3, b: 3, f: 0, h: 4, signs: [['STORAGE', 1], ['LOBBY', -1]] },
    { axis: 'z', at: -16, a: -3, b: 3, f: 0, h: 4, signs: [['PROCESSING', 1], ['LOBBY', -1]] },
    { axis: 'z', at: 16, a: -1, b: 1, f: 0, h: 3, signs: [['MAINTENANCE', -1], ['LOBBY', 1]] },
    { axis: 'z', at: -27, a: -3, b: 3, f: 0, h: 4, signs: [['LOBBY', -1], ['PROCESSING', 1]] },
    { axis: 'x', at: -17, a: -36, b: -32, f: 0, h: 3.5, signs: [['STORAGE B', 1], ['PROCESSING', -1]] },
    { axis: 'x', at: -27, a: -3, b: 3, f: 0, h: 4, signs: [['LOBBY', -1], ['STORAGE', 1]] },
    { axis: 'z', at: -18, a: -42, b: -38, f: 0, h: 3.5, signs: [['PROCESSING', 1], ['STORAGE', -1]] },
    { axis: 'z', at: 26, a: -1, b: 1, f: 0, h: 3, signs: [['LOBBY', 1], ['MAINTENANCE', -1]] },
    { axis: 'x', at: 16, a: 36, b: 40, f: 0, h: 2.6, signs: [['MINES', -1], ['MAINTENANCE', 1]] },
    { axis: 'x', at: 27, a: 2, b: 6, f: -2, h: 3.5, signs: [['LOBBY', 1], ['MINES', -1]] },
    { axis: 'z', at: 24, a: 40, b: 44, f: -2, h: 2.8, signs: [['MAINTENANCE', -1], ['MINES', 1]] },
  ];
  for (const fr of frames) P({ type: 'doorframe', ...fr });
  // Ceiling service pipes + cable trays running down every corridor and tunnel.
  for (const [a, b, y, r] of [
    [[-16, 3.5, -2.3], [-27, 3.5, -2.3], 0, 0.12], [[-16, 3.5, 2.3], [-27, 3.5, 2.3], 0, 0.08],
    [[-2.3, 3.5, -16], [-2.3, 3.5, -27], 0, 0.12], [[2.3, 3.5, -16], [2.3, 3.5, -27], 0, 0.08],
    [[-0.6, 2.6, 16], [-0.6, 2.6, 26], 0, 0.08], [[0.6, 2.75, 16], [0.6, 2.75, 26], 0, 0.06],
    [[-17, 3.0, -35.4], [-40, 3.0, -35.4], 0, 0.1], [[-41.4, 3.0, -36], [-41.4, 3.0, -18], 0, 0.1],
    [[16, 2.2, 39.4], [40, 1.8, 39.4], 0, 0.1],
  ]) { P({ type: 'pipe', a, b, r }); P({ type: 'pipe', a: [a[0], a[1] + 0.25, a[2]], b: [b[0], b[1] + 0.25, b[2]], r: r * 0.5 }); }

  // ---- Deposits ---------------------------------------------------------------
  const deposits = [];
  const dep = (type, x, z, s = 1) => { const f = floorAt(x, z); if (f === null) throw new Error('deposit in solid ' + x + ',' + z); deposits.push({ id: 'd' + deposits.length, type, pos: [x, f, z], size: s }); solid([x - 0.55 * s, f, z - 0.55 * s], [x + 0.55 * s, f + 0.9 * s, z + 0.55 * s], 'rock', 'dep' + (deposits.length - 1)); };
  dep('coal', 31, -9); dep('coal', 34, 8); dep('coal', 37, -18); dep('coal', 25.5, 2.6, 0.8);
  dep('iron', 41, 9); dep('iron', 43, -15); dep('iron', 48, 13); dep('iron', 36, 20);
  dep('copper', 50, -9); dep('copper', 55, 3); dep('copper', 47, 21);
  dep('morkite', 54, -20, 1.1); dep('morkite', 56, 9, 1.0);
  dep('coal', 34, 38, 0.8); dep('iron', 42.5, 31, 0.8);

  // ---- Interactables -------------------------------------------------------------
  const interactables = [
    { id: 'breaker1', kind: 'switch', pos: [-4, 1.5, 45.82], facing: [0, -1], label: 'BREAKER 1' },
    { id: 'breaker2', kind: 'switch', pos: [0, 1.5, 45.82], facing: [0, -1], label: 'BREAKER 2' },
    { id: 'breaker3', kind: 'switch', pos: [4, 1.5, 45.82], facing: [0, -1], label: 'BREAKER 3' },
    { id: 'crusherLever', kind: 'lever', pos: [0.35, 1.05, -33.25], facing: [0, 1], label: 'CRUSHER' },
    { id: 'fusebox', kind: 'socket', pos: [16.85, 1.5, -31], facing: [-1, 0], label: 'FUSE BOX', accepts: 'fuse' },
    { id: 'ventValve', kind: 'valve', pos: [15.8, 1.6, 30.0], facing: [-1, 0], label: 'VENT VALVE' },
    { id: 'beaconP', kind: 'button', pos: [16.82, 1.4, -50.5], facing: [-1, 0], label: 'BEACON P', btm: true },
    { id: 'beaconS', kind: 'button', pos: [-51.82, 1.4, 6], facing: [1, 0], label: 'BEACON S', btm: true },
    { id: 'beaconM', kind: 'button', pos: [57.82, (floorAt(57, 0) ?? -2) + 1.4, 0], facing: [-1, 0], label: 'BEACON M', btm: true },
    { id: 'btnNW_a', kind: 'button', pos: [-25.5, 1.4, -35.82], facing: [0, 1], door: 'doorNW' },
    { id: 'btnNW_b', kind: 'button', pos: [-30.5, 1.4, -35.82], facing: [0, 1], door: 'doorNW' },
    { id: 'btnSE_a', kind: 'button', pos: [27.5, 1.4, 39.82], facing: [0, -1], door: 'doorSE' },
    { id: 'btnSE_b', kind: 'button', pos: [32.5, 0.9, 39.82], facing: [0, -1], door: 'doorSE' },
  ];
  solid([16.75, 1.1, -31.5], [17, 1.9, -30.5], 'metal');
  P({ type: 'beaconPost', pos: [16.85, 0, -50.5], facing: [-1, 0] });
  P({ type: 'beaconPost', pos: [-51.85, 0, 6], facing: [1, 0] });
  P({ type: 'beaconPost', pos: [57.85, floorAt(57, 0), 0], facing: [-1, 0] });

  const doors = [
    { id: 'doorNW', min: [-28.3, 0, -36], max: [-27.7, 3.5, -32], open: true, edges: [['N1', 'N2']] },
    { id: 'doorSE', min: [29.7, -0.5, 36], max: [30.3, 2.6, 40], open: true, edges: [['T1b', 'T2']] },
    { id: 'liftGate', min: [10.85, 0, 11], max: [11.05, 3.2, 15.5], open: false, edges: [], btmOnly: true },
    { id: 'shifterCage', min: [-15.6, 0, 42.9], max: [-11, 3, 43.05], open: true, edges: [], cage: true },
  ];
  for (const d of doors) { if (d.id === 'shifterCage') continue; world.add(d.min, d.max, 'metal', d.id); boxes.push({ min: d.min, max: d.max, mat: 'metal', id: d.id }); world.setEnabledById(d.id, !d.open); }
  // shifterCage collider is the static front bar above; its "door" is a separate gate box.
  doors[3].min = [-13.6, 0, 42.85]; doors[3].max = [-12.0, 3, 43.1]; doors[3].open = true;
  world.add(doors[3].min, doors[3].max, 'metal', 'shifterCage'); world.setEnabledById('shifterCage', false);

  // ---- Navigation graph -----------------------------------------------------------
  const navDefs = {
    P0: [0, -21], P1: [0, -30], P2: [-10, -31], P3: [14.5, -32], P4: [-15.6, -43], P5: [0, -43], P6: [15.5, -42], P7: [-14.5, -34], P8: [-4, -34.5],
    N1: [-22, -34], N2: [-33, -34], N3: [-40, -34], N4: [-40, -26], N5: [-40, -19],
    S1: [-40, -14.5], S2: [-29.5, -13], S3: [-50, -13], S4: [-29.5, -7], S5: [-29.5, 0], S6: [-29.5, 7], S7: [-29.5, 13.2],
    S8: [-50, -7], S9: [-50, 0], S10: [-50, 7], S11: [-50, 13], S12: [-40, -7], S13: [-40, 0], S14: [-40, 7], S15: [-40, 13], W1: [-23.5, 0],
    M0: [0, 22], M1: [0, 28], M2: [-15.2, 28], M3: [15.2, 28], M4: [-15.2, 36], M5: [15.2, 36], M6: [-5, 36], M7: [5, 36], M8: [-4.5, 44], M9: [0, 44], M10: [4.5, 44],
    T1: [18, 38], T1b: [25, 38], T2: [36, 38], T3: [42, 38], T4: [42, 30], T5: [42, 25],
    E1: [22.5, 4], X1: [29, 4], X2: [35, -10], X3: [35, 10], X4: [45, 0], X5: [46, -15], X6: [45, 16], X7: [54, -8], X8: [54, 10], X9: [34, -21], X10: [42, 22], X11: [30, -16], L1: [53, -19],
  };
  const navEdges = [
    ['P0', 'P1'], ['P1', 'P2'], ['P1', 'P3'], ['P2', 'P7'], ['P7', 'P4'], ['P4', 'P5'], ['P5', 'P6'], ['P3', 'P6'], ['P1', 'P8'], ['P8', 'P5'], ['P2', 'P8'],
    ['P7', 'N1'], ['N1', 'N2'], ['N2', 'N3'], ['N3', 'N4'], ['N4', 'N5'], ['N5', 'S1'],
    ['S1', 'S2'], ['S1', 'S3'], ['S2', 'S4'], ['S4', 'S5'], ['S5', 'S6'], ['S6', 'S7'], ['S3', 'S8'], ['S8', 'S9'], ['S9', 'S10'], ['S10', 'S11'],
    ['S4', 'S12'], ['S12', 'S8'], ['S5', 'S13'], ['S13', 'S9'], ['S6', 'S14'], ['S14', 'S10'], ['S7', 'S15'], ['S15', 'S11'], ['S5', 'W1'],
    ['M0', 'M1'], ['M1', 'M2'], ['M1', 'M3'], ['M2', 'M4'], ['M3', 'M5'], ['M4', 'M6'], ['M5', 'M7'], ['M6', 'M8'], ['M8', 'M9'], ['M9', 'M10'], ['M7', 'M10'],
    ['M5', 'T1'], ['T1', 'T1b'], ['T1b', 'T2'], ['T2', 'T3'], ['T3', 'T4'], ['T4', 'T5'], ['T5', 'X10'],
    ['E1', 'X1'], ['X1', 'X2'], ['X1', 'X3'], ['X2', 'X4'], ['X3', 'X4'], ['X2', 'X5'], ['X3', 'X6'], ['X4', 'X7'], ['X7', 'X8'], ['X5', 'X7'], ['X6', 'X8'],
    ['X2', 'X9'], ['X9', 'X5'], ['X6', 'X10'], ['X2', 'X11'], ['X11', 'X9'],
    ['X5', 'L1', 'climb'], ['X7', 'L1', 'climb'],
  ];
  const nav = { nodes: {}, edges: [] };
  for (const [id, [x, z]] of Object.entries(navDefs)) {
    const f = floorAt(x, z);
    if (f === null) throw new Error('nav node in solid: ' + id);
    nav.nodes[id] = { id, pos: [x, f, z], zone: ZONES[zoneId[idx(Math.floor(x), Math.floor(z))]], links: [] };
  }
  for (const [a, b, kind] of navEdges) {
    const e = { a, b, kind: kind || 'walk', door: null };
    for (const d of doors) for (const [da, db] of d.edges) if ((da === a && db === b) || (da === b && db === a)) e.door = d.id;
    nav.edges.push(e); nav.nodes[a].links.push(e); nav.nodes[b].links.push(e);
  }

  // ---- Dynamic objects (server simulated) ----------------------------------------
  const objectSpawns = [];
  const obj = (type, x, y, z) => objectSpawns.push({ id: 'o' + objectSpawns.length, type, pos: [x, y, z] });
  P({ type: 'toolrack', pos: [3.0, 0, 15.6], facing: [0, -1] }); solid([1.8, 0, 15.75], [4.2, 2.0, 16], 'wood');
  for (const x of [2.2, 3.0, 3.8]) obj('pickaxe', x, 1.0, 15.3);
  P({ type: 'toolrack', pos: [29.0, -2, 8.6], facing: [0, -1] }); solid([27.8, -2, 8.75], [30.2, 0, 9.0], 'wood');
  for (const x of [28.6, 29.4]) obj('pickaxe', x, -1.0, 8.3);
  for (const x of [-31.8, -30.9, -30.0]) obj('fuse', x, 1.05, 15.6);
  obj('supply', -34.2, 0.5, 13.6); obj('supply', -36.0, 0.5, 13.6);
  obj('barrel', -45, 0.6, 15.6); obj('barrel', 10, 0.6, 44.5); obj('barrel', -14, 0.6, -50.5);
  for (const [x, y, z] of [[-3, 0.2, 12], [5, 0.2, -2], [-30, 0.2, -2], [2, 0.2, 31], [36, -1.8, 3], [-6, 0.2, -36]]) obj('can', x, y, z);

  // ---- Spawns, zones, teleports ------------------------------------------------------
  const spawns = {
    lobby: [[0, 0, 9], [1.5, 0, 9.5], [-1.5, 0, 9.5], [0, 0, 11], [2.5, 0, 10.5], [-2.5, 0, 10.5], [1, 0, 12], [-1, 0, 12]],
    shifter: [-13.3, 0, 44.5],
    caught: [0, 0, 10],
  };
  const zones = {
    lobbySafe: { min: [-16.5, -1, -16.5], max: [16.5, 20, 16.5] },
    hopper: { min: [-13.9, 0.95, -39.9], max: [-10.1, 3.2, -36.1] },
    dock: { min: [-16.5, -0.5, -31.5], max: [-12.5, 2.5, -27.5] },
    liftEscape: { min: [11.2, -0.5, 11.2], max: [15.4, 3.0, 15.4] },
    cage: { min: [-15.6, -0.5, 43.1], max: [-11, 3, 45.9] },
  };
  const teleports = [
    { id: 'lobby', label: 'LOBBY SPAWN', pos: [0, 0, 9] },
    { id: 'walkway', label: 'NORTH WALKWAY', pos: [0, 4.5, -14.2] },
    { id: 'tower', label: 'TOWER ROOF', pos: [9, 12, -9] },
    { id: 'processing', label: 'PROCESSING', pos: [0, 0, -36] },
    { id: 'storage', label: 'STORAGE', pos: [-40, 0, 0] },
    { id: 'maintenance', label: 'MAINTENANCE', pos: [0, 0, 28.5] },
    { id: 'mining', label: 'MINING CAVERN', pos: [30, -2, 2] },
    { id: 'setunnel', label: 'SOUTH-EAST TUNNEL', pos: [24, 0, 38] },
  ];

  function zoneAt(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z);
    if (xi < GRID_MIN || zi < GRID_MIN || xi >= GRID_MIN + N || zi >= GRID_MIN + N) return 'none';
    return ZONES[zoneId[idx(xi, zi)]];
  }
  const inBox = (p, b) => p[0] >= b.min[0] && p[0] <= b.max[0] && p[1] >= b.min[1] && p[1] <= b.max[1] && p[2] >= b.min[2] && p[2] <= b.max[2];

  return {
    grid: { open, floor, ceil, mat, zoneId, N, MIN: GRID_MIN, idx, isOpen },
    world, boxes, props, lights, deposits, interactables, doors, nav, objectSpawns, spawns, zones, teleports,
    floorAt, zoneAt, inBox, ZONES,
    bounds: { min: [-64, -12, -64], max: [64, 40, 64] },
  };
}
