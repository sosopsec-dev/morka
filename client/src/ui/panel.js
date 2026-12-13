// Immediate-mode canvas panels rendered onto world-space planes.
// Panels redraw only when invalidated (state change or hover change), so they cost ~nothing per frame.
import * as THREE from 'three';
import { drawText, textWidth, fitText } from './pixelfont.js';

export class Panel {
  constructor({ width, height, ppm = 2000, name = 'panel', transparent = false }) {
    this.name = name; this.width = width; this.height = height;
    this.W = Math.round(width * ppm); this.H = Math.round(height * ppm);
    this.canvas = document.createElement('canvas'); this.canvas.width = this.W; this.canvas.height = this.H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 4;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter; this.texture.magFilter = THREE.LinearFilter; this.texture.generateMipmaps = true;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: this.texture, transparent, toneMapped: false, fog: false }));
    this.mesh.userData.panel = this; this.mesh.name = name;
    this.render = null; this.dirty = true;
    this.hits = []; this.hover = null; this.drag = null; this.seq = 0;
    this.visible = true;
  }
  invalidate() { this.dirty = true; }
  update() { if (this.dirty && this.mesh.visible) { this.redraw(); this.dirty = false; } }
  redraw() {
    const c = this.ctx; this.hits = []; this.seq = 0;
    c.clearRect(0, 0, this.W, this.H);
    if (this.render) this.render(this.api());
    this.texture.needsUpdate = true;
  }

  // ------------------------------------------------------------------ pointer handling
  // uv in [0,1]^2 (from raycast) or null. state: {down, pressed, released}
  pointer(uv, state) {
    const x = uv ? uv.x * this.W : -1, y = uv ? (1 - uv.y) * this.H : -1;
    const hit = uv ? this.hits.slice().reverse().find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h && !h.disabled) : null;
    const hid = hit ? hit.id : null;
    if (hid !== this.hover) { this.hover = hid; this.invalidate(); }
    if (state.pressed && hit) {
      if (hit.onDrag) { this.drag = hit.id; hit.onDrag((x - hit.x) / hit.w); }
      else if (hit.onClick) { hit.onClick(); this.invalidate(); return 'click'; }
    }
    if (this.drag) {
      const d = this.hits.find((h) => h.id === this.drag);
      if (state.down && d && uv) d.onDrag(Math.max(0, Math.min(1, (x - d.x) / d.w)));
      if (!state.down) { const dd = this.hits.find((h) => h.id === this.drag); if (dd && dd.onDragEnd) dd.onDragEnd(); this.drag = null; this.invalidate(); }
    }
    return hit ? 'hover' : null;
  }

  // ------------------------------------------------------------------ drawing API
  api() {
    const P = this, c = this.ctx;
    const hot = (id) => P.hover === id;
    const S = Math.max(2, Math.round(this.W / 175));       // base pixel-font scale
    const api = {
      W: this.W, H: this.H, S, ctx: c,
      text: (x, y, str, scale = S, color = '#fff', align = 'left') => drawText(c, str, x, y, scale, color, align),
      fit: (str, maxW, scale = S) => fitText(str, maxW, scale),
      textW: (str, scale = S) => textWidth(String(str).toUpperCase(), scale),
      rect: (x, y, w, h, color, lw = Math.max(1, S / 2)) => { c.strokeStyle = color; c.lineWidth = lw; c.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw); },
      fill: (x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); },
      dotted: (x, y, w, h, color = '#fff', dot = Math.max(2, S)) => {
        c.fillStyle = color;
        for (let i = 0; i < w; i += dot * 2) { c.fillRect(x + i, y, dot, dot); c.fillRect(x + i, y + h - dot, dot, dot); }
        for (let j = 0; j < h; j += dot * 2) { c.fillRect(x, y + j, dot, dot); c.fillRect(x + w - dot, y + j, dot, dot); }
      },
      hit: (x, y, w, h, o) => { const id = o.id || ('w' + (P.seq++)); P.hits.push({ id, x, y, w, h, ...o }); return id; },
      // Admin-style frame: black panel, dotted outer border, thin inner border, big title.
      frame: (title, opts = {}) => {
        api.fill(0, 0, P.W, P.H, opts.bg || '#000');
        api.dotted(S, S, P.W - 2 * S, P.H - 2 * S, '#fff', S);
        api.rect(S * 4, S * 4, P.W - S * 8, P.H - S * 8, '#fff', Math.max(1, S / 2));
        if (title) {
          const f = fitText(title, P.W - S * 16, Math.round(S * 2.2));
          drawText(c, f.text, P.W / 2, S * 9, f.scale, '#fff', 'center');
          return S * 9 + f.scale * 7 + S * 4;
        }
        return S * 8;
      },
      // Page header "< TITLE >" with page counter + dots under it.
      pager: (y, title, page, pages, onPrev, onNext) => {
        const bw = S * 11, bh = S * 11, m = S * 8;
        const idp = api.hit(m, y, bw, bh, { onClick: onPrev, id: 'pg-prev' });
        api.rect(m, y, bw, bh, hot(idp) ? '#fff' : '#aaa'); drawText(c, '<', m + bw / 2, y + bh / 2 - 3.5 * S, S, '#fff', 'center');
        const idn = api.hit(P.W - m - bw, y, bw, bh, { onClick: onNext, id: 'pg-next' });
        api.rect(P.W - m - bw, y, bw, bh, hot(idn) ? '#fff' : '#aaa'); drawText(c, '>', P.W - m - bw / 2, y + bh / 2 - 3.5 * S, S, '#fff', 'center');
        const f = fitText(title, P.W - 2 * (m + bw) - S * 4, Math.round(S * 1.4));
        drawText(c, f.text, P.W / 2, y + S, f.scale, '#fff', 'center');
        drawText(c, page + 1 + '/' + pages, P.W / 2, y + S + f.scale * 7 + S * 1.5, Math.max(2, Math.round(S * 0.7)), '#bbb', 'center');
        if (pages > 1 && pages <= 24) {
          const ds = Math.max(2, Math.round(S * 0.6)), gap = ds * 2.2, tw = pages * gap;
          for (let i = 0; i < pages; i++) api.fill(P.W / 2 - tw / 2 + i * gap, y + bh + S * 3, ds, ds, i === page ? '#fff' : '#555');
        }
        return y + bh + S * 6;
      },
      // A selectable row with optional toggle switch or right-side text.
      row: (y, h, label, o = {}) => {
        const m = S * 8, x = m, w = P.W - 2 * m;
        const id = api.hit(x, y, w, h, { onClick: o.onClick || (o.toggle !== undefined ? () => o.onToggle(!o.toggle) : null), disabled: o.disabled, id: o.id });
        const isHot = hot(id);
        if (o.selected || isHot) api.fill(x, y, w, h, o.selected ? '#262626' : '#141414');
        api.rect(x, y, w, h, o.disabled ? '#444' : (isHot || o.selected) ? '#fff' : '#9a9a9a', isHot || o.selected ? S * 0.7 : Math.max(1, S / 2));
        const ts = o.scale || S;
        const maxW = w - S * 6 - (o.toggle !== undefined ? S * 16 : 0) - (o.right ? api.textW(o.right, ts) + S * 4 : 0);
        const f = fitText(label, maxW, ts);
        drawText(c, f.text, x + S * 3, y + h / 2 - f.scale * 3.5, f.scale, o.disabled ? '#555' : (o.color || '#fff'));
        if (o.right) drawText(c, o.right, x + w - S * 3, y + h / 2 - ts * 3.5, ts, o.rightColor || '#bbb', 'right');
        if (o.toggle !== undefined) {
          const tw = S * 12, th = S * 6.5, tx = x + w - tw - S * 3, ty = y + h / 2 - th / 2;
          api.rect(tx, ty, tw, th, '#fff', Math.max(1, S / 2));
          const k = th - S * 2.4;
          api.fill(o.toggle ? tx + tw - k - S * 1.2 : tx + S * 1.2, ty + S * 1.2, k, k, o.toggle ? '#fff' : '#666');
        }
        return y + h + S * 2;
      },
      button: (x, y, w, h, label, onClick, o = {}) => {
        const id = api.hit(x, y, w, h, { onClick, disabled: o.disabled, id: o.id });
        const isHot = hot(id);
        if (isHot || o.active) api.fill(x, y, w, h, o.danger ? '#5a0d0d' : '#262626');
        else if (o.bg) api.fill(x, y, w, h, o.bg);
        api.rect(x, y, w, h, o.disabled ? '#444' : o.danger ? '#ff6a5a' : (isHot || o.active) ? '#fff' : '#aaa', (isHot || o.active) ? S * 0.7 : Math.max(1, S / 2));
        const f = fitText(label, w - S * 3, o.scale || S);
        drawText(c, f.text, x + w / 2, y + h / 2 - f.scale * 3.5, f.scale, o.disabled ? '#555' : o.danger ? '#ff8a7a' : '#fff', 'center');
        return id;
      },
      slider: (x, y, w, h, value, min, max, onChange, o = {}) => {
        const t = (value - min) / (max - min);
        const id = api.hit(x, y, w, h, {
          onDrag: (u) => { const v = min + u * (max - min); const st = o.step || 0; onChange(st ? Math.round(v / st) * st : v, false); },
          onDragEnd: () => o.onCommit && o.onCommit(), id: o.id,
        });
        const isHot = hot(id) || P.drag === id;
        api.rect(x, y + h * 0.35, w, h * 0.3, isHot ? '#fff' : '#9a9a9a');
        api.fill(x + S, y + h * 0.35 + S, Math.max(0, (w - 2 * S) * t), h * 0.3 - 2 * S, '#bbb');
        const kx = x + t * (w - S * 4);
        api.fill(kx, y, S * 4, h, '#fff');
        if (o.ticks) for (let i = 0; i <= o.ticks; i++) api.fill(x + i * (w - S) / o.ticks, y + h + S, Math.max(1, S / 2), S, '#666');
        return id;
      },
    };
    return api;
  }
}

// Raycast helper for panels: returns {panel, uv, point, distance} for the nearest visible panel.
const rc = new THREE.Raycaster();
export function pickPanel(meshes, origin, dir, maxDist = 6) {
  rc.set(origin, dir); rc.far = maxDist;
  const hits = rc.intersectObjects(meshes.filter((m) => m.visible && isVisibleDeep(m)), false);
  if (!hits.length) return null;
  const h = hits[0];
  return { panel: h.object.userData.panel, uv: h.uv, point: h.point, distance: h.distance };
}
function isVisibleDeep(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }
