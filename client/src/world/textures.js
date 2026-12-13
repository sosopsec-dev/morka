// Procedural low-res pixel textures (the "voxel" look from the reference art).
// Everything is generated at load from seeded noise, so there are no texture downloads.
import * as THREE from 'three';

let seed = 1337;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const cache = new Map();

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function toTex(c, { repeat = true, nearest = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const hex = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;

// Blocky noise: random grey/colour per pixel block with a tint palette.
function pixelNoise(size, block, base, vary, tint = [1, 1, 1], ctxFn = null) {
  const c = canvas(size, size); const g = c.getContext('2d');
  for (let y = 0; y < size; y += block) for (let x = 0; x < size; x += block) {
    const v = base + (rnd() - 0.5) * vary;
    g.fillStyle = hex(v * tint[0], v * tint[1], v * tint[2]); g.fillRect(x, y, block, block);
  }
  if (ctxFn) ctxFn(g, size);
  return c;
}

export function tex(name) {
  if (cache.has(name)) return cache.get(name);
  let t;
  seed = [...name].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) % 2147483646 + 1;
  switch (name) {
    case 'concrete': t = toTex(pixelNoise(64, 4, 92, 26, [1, 1, 1.03], (g) => {
      // Cracks and stains.
      g.fillStyle = 'rgba(20,20,22,0.35)';
      for (let i = 0; i < 6; i++) { let x = rnd() * 64, y = rnd() * 64; for (let k = 0; k < 7; k++) { g.fillRect(x | 0, y | 0, 4, 4); x += (rnd() - 0.5) * 9; y += 4; } }
      g.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 10; i++) g.fillRect((rnd() * 16 | 0) * 4, (rnd() * 16 | 0) * 4, 8, 4);
    })); break;
    case 'concreteFloor': t = toTex(pixelNoise(64, 4, 82, 24, [1, 1, 1.02], (g) => {
      g.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 8; i++) g.fillRect((rnd() * 16 | 0) * 4, (rnd() * 16 | 0) * 4, 8, 8);
    })); break;
    case 'ceiling': t = toTex(pixelNoise(32, 4, 52, 16)); break;
    case 'rock': t = toTex(pixelNoise(64, 4, 78, 34, [1.04, 0.98, 0.92], (g) => {
      for (let i = 0; i < 18; i++) { const v = 40 + rnd() * 30; g.fillStyle = hex(v, v * 0.95, v * 0.9); g.fillRect((rnd() * 16 | 0) * 4, (rnd() * 16 | 0) * 4, 8, 4); }
    })); break;
    case 'darkrock': t = toTex(pixelNoise(64, 4, 50, 26, [1.0, 0.96, 1.05])); break;
    case 'metal': t = toTex(pixelNoise(64, 4, 88, 14, [0.95, 0.98, 1.05], (g) => {
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 0, 2, 64); g.fillRect(0, 31, 64, 2);
      g.fillStyle = 'rgba(200,200,210,0.5)'; for (const [x, y] of [[6, 6], [56, 6], [6, 56], [56, 56], [6, 38], [56, 38]]) g.fillRect(x, y, 3, 3);
    })); break;
    case 'metalFloor': t = toTex(pixelNoise(64, 4, 74, 12, [0.95, 0.98, 1.04], (g) => {
      g.fillStyle = 'rgba(255,255,255,0.10)';
      for (let y = 0; y < 64; y += 8) for (let x = (y / 8 % 2) * 4; x < 64; x += 8) g.fillRect(x, y, 4, 2);
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 0, 2, 64);
    })); break;
    case 'grate': t = toTex(pixelNoise(32, 2, 60, 10, [1, 1, 1.05], (g) => {
      g.fillStyle = 'rgba(10,10,12,0.85)'; for (let y = 2; y < 32; y += 6) for (let x = 2; x < 32; x += 6) g.fillRect(x, y, 4, 4);
    })); break;
    case 'darkmetal': t = toTex(pixelNoise(32, 4, 48, 12, [0.95, 0.98, 1.05], (g) => { g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, 0, 32, 2); })); break;
    case 'rust': t = toTex(pixelNoise(32, 4, 90, 40, [1.2, 0.78, 0.55])); break;
    case 'yellow': t = toTex(pixelNoise(16, 2, 200, 40, [1.0, 0.78, 0.12])); break;
    case 'wood': t = toTex(pixelNoise(32, 4, 120, 30, [1.0, 0.72, 0.42], (g) => {
      g.fillStyle = 'rgba(40,22,10,0.8)'; g.fillRect(0, 0, 32, 3); g.fillRect(0, 29, 32, 3); g.fillRect(0, 0, 3, 32); g.fillRect(29, 0, 3, 32);
      g.fillStyle = 'rgba(40,22,10,0.45)'; for (let y = 8; y < 30; y += 7) g.fillRect(3, y, 26, 1);
      g.fillStyle = 'rgba(40,22,10,0.7)'; for (let i = 0; i < 30; i++) g.fillRect(3 + i * 0.85, 3 + i * 0.85, 2, 2);
    })); break;
    case 'hazard': {
      const c = canvas(32, 32); const g = c.getContext('2d');
      g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#d8a818';
      for (let i = -32; i < 64; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 8, 0); g.lineTo(i + 40, 32); g.lineTo(i + 32, 32); g.fill(); }
      t = toTex(c); break;
    }
    case 'fur': t = toTex(pixelNoise(32, 2, 200, 70, [1, 1, 1]), { srgb: true }); break;
    case 'furLight': t = toTex(pixelNoise(32, 2, 190, 50)); break;
    case 'stoneSkin': t = toTex(pixelNoise(32, 2, 170, 90, [1, 0.97, 1.0], (g) => {
      for (let i = 0; i < 30; i++) { const v = 60 + rnd() * 60; g.fillStyle = hex(v, v, v * 1.05); g.fillRect((rnd() * 16 | 0) * 2, (rnd() * 16 | 0) * 2, 4, 2); }
    })); break;
    case 'boneskin': t = toTex(pixelNoise(32, 2, 205, 40, [1, 0.97, 0.94])); break;
    case 'conveyor': t = toTex(pixelNoise(32, 2, 40, 10, [1, 1, 1], (g) => { g.fillStyle = '#5a5a5a'; for (let y = 0; y < 32; y += 8) g.fillRect(0, y, 32, 2); })); break;
    default: t = toTex(pixelNoise(16, 2, 128, 40));
  }
  cache.set(name, t);
  return t;
}

// ----------------------------------------------------------------- text/logo textures
function distress(g, w, h, amount) {
  // Erode lettering with random pixel holes (worn spray-paint look).
  const img = g.getImageData(0, 0, w, h); const d = img.data;
  for (let i = 0; i < amount; i++) {
    const x = (rnd() * w) | 0, y = (rnd() * h) | 0, s = 1 + ((rnd() * 4) | 0);
    for (let yy = y; yy < Math.min(h, y + s); yy++) for (let xx = x; xx < Math.min(w, x + s); xx++) d[(yy * w + xx) * 4 + 3] *= 0.15;
  }
  g.putImageData(img, 0, 0);
}

export function logoTexture() {
  if (cache.has('logo')) return cache.get('logo');
  seed = 99;
  const w = 1024, h = 460, c = canvas(w, h), g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  // Red brush stroke under the wordmark.
  g.fillStyle = 'rgba(150,18,18,0.92)';
  g.beginPath(); g.moveTo(20, 300); g.lineTo(980, 262); g.lineTo(1000, 280); g.lineTo(40, 330); g.closePath(); g.fill();
  for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(150,18,18,${0.3 + rnd() * 0.6})`; const x = 20 + rnd() * 960; g.fillRect(x, 300 - (x - 20) * 0.04 + (rnd() - 0.5) * 30, 2 + rnd() * 14, 2 + rnd() * 3); }
  // Wordmark: heavy condensed letters, rough.
  g.fillStyle = '#e8e6e2';
  g.font = '900 250px Impact, "Arial Black", "Helvetica Neue", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.save(); g.translate(w / 2, 280); g.scale(1.02, 1); g.fillText('MORKA', 0, 0); g.restore();
  for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(232,230,226,0.9)'; g.fillRect(150 + rnd() * 720, 60 + rnd() * 230, 1 + rnd() * 3, 1 + rnd() * 8); }
  distress(g, w, h, 5200);
  g.fillStyle = '#d6d4d0'; g.font = 'bold 54px "Trebuchet MS", Verdana, sans-serif';
  g.fillText('MINE.  EXPLORE.  SURVIVE.', w / 2, 400);
  distress(g, w, h, 600);
  const t = toTex(c, { repeat: false, nearest: false }); cache.set('logo', t); return t;
}

export function signTexture(text, { big = null, warn = false, small = false } = {}) {
  const key = 'sign:' + text + big + warn;
  if (cache.has(key)) return cache.get(key);
  seed = text.length * 17 + 3;
  const lines = text.split('|');
  const w = small ? 512 : 768, h = small ? 72 : 330, c = canvas(w, h), g = c.getContext('2d');
  if (small) {
    g.fillStyle = warn ? '#c89a14' : '#1d1d1f'; g.fillRect(0, 0, w, h);
    g.fillStyle = warn ? '#111' : '#d8d6d0'; g.font = 'bold 46px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
    g.strokeStyle = warn ? '#111' : '#666'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
    distress(g, w, h, 500);
  } else {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(210,208,204,0.85)'; g.font = '900 92px Impact, "Arial Black", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
    lines.forEach((l, i) => g.fillText(l, 20, 30 + i * 100));
    if (big) { g.font = '900 280px Impact, "Arial Black", sans-serif'; g.fillText(big, 520, 10); }
    distress(g, w, h, 4500);
  }
  const t = toTex(c, { repeat: false, nearest: false }); cache.set(key, t); return t;
}

// The gorilla emblem stencilled on the mine dome (original design, mask-like face).
export function emblemTexture() {
  if (cache.has('emblem')) return cache.get('emblem');
  seed = 5;
  const s = 256, c = canvas(s, s), g = c.getContext('2d');
  g.clearRect(0, 0, s, s);
  g.fillStyle = '#d8d6d2';
  g.beginPath();
  g.moveTo(40, 70); g.lineTo(90, 40); g.lineTo(166, 40); g.lineTo(216, 70); g.lineTo(222, 120); g.lineTo(196, 150);
  g.lineTo(196, 200); g.lineTo(160, 236); g.lineTo(96, 236); g.lineTo(60, 200); g.lineTo(60, 150); g.lineTo(34, 120); g.closePath(); g.fill();
  g.fillStyle = '#2a2a2c';
  g.beginPath(); g.moveTo(58, 88); g.lineTo(118, 78); g.lineTo(122, 120); g.lineTo(74, 124); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(198, 88); g.lineTo(138, 78); g.lineTo(134, 120); g.lineTo(182, 124); g.closePath(); g.fill();
  g.fillRect(106, 160, 16, 12); g.fillRect(134, 160, 16, 12);
  g.fillRect(92, 196, 72, 8);
  distress(g, s, s, 900);
  const t = toTex(c, { repeat: false, nearest: false }); cache.set('emblem', t); return t;
}

// Gorilla face: light mask, dark sockets, bright eye highlights (matches the player reference).
export function gorillaFaceTexture() {
  if (cache.has('gface')) return cache.get('gface');
  seed = 21;
  const s = 64, c = canvas(s, s), g = c.getContext('2d');
  for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) { const v = 158 + (rnd() - 0.5) * 34; g.fillStyle = hex(v, v, v * 1.02); g.fillRect(x, y, 2, 2); }
  g.fillStyle = '#121214';
  g.fillRect(8, 14, 20, 14); g.fillRect(36, 14, 20, 14); g.fillRect(10, 12, 16, 2); g.fillRect(38, 12, 16, 2);
  g.fillStyle = '#f2f2f2'; g.fillRect(18, 18, 4, 4); g.fillRect(42, 18, 4, 4);
  g.fillStyle = '#4a4a4e'; g.fillRect(26, 30, 12, 2);
  g.fillStyle = '#1a1a1c'; g.fillRect(25, 36, 5, 4); g.fillRect(34, 36, 5, 4);
  g.fillStyle = '#3a3a3e'; g.fillRect(20, 50, 24, 3);
  const t = toTex(c, { repeat: false }); cache.set('gface', t); return t;
}

export function monsterFaceTexture(kind) {
  const key = 'mface:' + kind; if (cache.has(key)) return cache.get(key);
  seed = kind.length * 13;
  const s = 64, c = canvas(s, s), g = c.getContext('2d');
  const base = kind === 'brute' ? 120 : 205;
  for (let y = 0; y < s; y += 2) for (let x = 0; x < s; x += 2) { const v = base + (rnd() - 0.5) * 36; g.fillStyle = hex(v, v * 0.96, v * 0.92); g.fillRect(x, y, 2, 2); }
  g.fillStyle = '#0b0a0c';
  if (kind === 'crawler') { g.fillRect(8, 12, 20, 20); g.fillRect(36, 12, 20, 20); g.fillRect(28, 38, 8, 6); for (let x = 16; x < 48; x += 5) g.fillRect(x, 50, 3, 8); g.fillRect(14, 48, 36, 2); }
  else if (kind === 'brute') { g.fillRect(8, 18, 18, 12); g.fillRect(38, 18, 18, 12); g.fillRect(4, 14, 56, 5); g.fillRect(26, 34, 12, 8); g.fillRect(14, 48, 36, 8); g.fillStyle = '#d8d0c0'; for (let x = 16; x < 48; x += 6) g.fillRect(x, 48, 3, 4); }
  else { g.fillRect(10, 16, 16, 18); g.fillRect(38, 16, 16, 18); g.fillRect(28, 38, 8, 10); for (let x = 20; x < 46; x += 4) g.fillRect(x, 54, 2, 8); }
  const t = toTex(c, { repeat: false }); cache.set(key, t); return t;
}
