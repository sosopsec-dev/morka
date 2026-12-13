// Remote entities: other players (gorilla or monster form), AI monsters, and shared objects.
// All driven by server snapshots through an interpolation buffer.
import * as THREE from 'three';
import { GorillaModel } from '../models/gorilla.js';
import { MonsterModel } from '../models/monsters.js';
import { buildObjectMesh } from '../models/objects.js';
import { mergeStatic } from '../models/common.js';
import { INTERP_DELAY_MS, MONSTERS } from '../../../shared/constants.js';
import { drawText, textWidth } from '../ui/pixelfont.js';

const tmpQ = new THREE.Quaternion();
const lerp3 = (a, b, t, out) => out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
const slerp4 = (a, b, t, out) => out.set(a[0], a[1], a[2], a[3]).slerp(tmpQ.set(b[0], b[1], b[2], b[3]), t);

function sample(buf, rt) {
  if (!buf.length) return null;
  if (rt <= buf[0].t) return { a: buf[0], b: buf[0], k: 0 };
  for (let i = buf.length - 1; i >= 0; i--) {
    if (buf[i].t <= rt) { const a = buf[i], b = buf[i + 1] || a; const span = b.t - a.t; return { a, b, k: span > 0 ? Math.min(1, (rt - a.t) / span) : 0 }; }
  }
  return { a: buf[buf.length - 1], b: buf[buf.length - 1], k: 0 };
}

function nameSprite(text) {
  const s = 4, w = textWidth(text, s) + 16, h = 7 * s + 12;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, w, h);
  drawText(g, text, 8, 6, s, '#fff');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(w / h * 0.12, 0.12, 1); sp.renderOrder = 1500;
  return sp;
}

export class Remote {
  constructor(game) {
    this.game = game; this.scene = game.scene;
    this.players = new Map(); this.monsters = new Map(); this.objects = new Map();
    this.heads = new Map();
  }

  // ---------------------------------------------------------------- players
  addOrUpdatePlayer(info) {
    if (info.id === this.game.myId) return;
    let p = this.players.get(info.id);
    if (!p) { p = { id: info.id, buf: [], info, model: null, form: undefined, tag: null, outline: null }; this.players.set(info.id, p); }
    p.info = info;
    const formKey = info.form || 'gorilla';
    if (p.form !== formKey) {
      if (p.model) { this.scene.remove(p.model.root); }
      p.model = info.form ? new MonsterModel(info.form) : new GorillaModel({ color: info.color });
      p.form = formKey;
      this.scene.add(p.model.root);
      if (p.outline) { p.outline.removeFromParent(); p.outline = null; }
    }
    if (!info.form) { p.model.setColor(info.color); p.model.setEquipped(info.equipped || {}); }
    if (p.tag) { p.tag.removeFromParent(); p.tag.material.map.dispose(); }
    p.tag = nameSprite(info.name); this.scene.add(p.tag);
    this.applyVisibility(p);
  }
  removePlayer(id) {
    const p = this.players.get(id); if (!p) return;
    if (p.model) this.scene.remove(p.model.root);
    if (p.tag) this.scene.remove(p.tag);
    if (p.outline) this.scene.remove(p.outline);
    this.players.delete(id); this.heads.delete(id);
  }
  applyVisibility(p) {
    const blocked = this.game.blocked.has(p.id);
    const hidden = blocked || p.info.state === 'spectating';
    if (p.model) p.model.root.visible = !hidden;
    if (p.tag) p.tag.visible = !hidden && this.game.ownerVisuals.names && this.game.isOwnerLike();
    if (p.outline) p.outline.visible = !hidden && this.game.ownerVisuals.outlines && this.game.isOwnerLike();
  }
  refreshVisibility() { for (const p of this.players.values()) this.applyVisibility(p); }

  // ---------------------------------------------------------------- snapshots
  onSnapshot(m) {
    const t = m.ts;
    for (const row of m.p || []) {
      const id = row[0]; if (id === this.game.myId) continue;
      const p = this.players.get(id); if (!p) continue;
      p.buf.push({ t, h: row.slice(1, 4), hq: row.slice(4, 8), l: row.slice(8, 11), lq: row.slice(11, 15), r: row.slice(15, 18), rq: row.slice(18, 22), g: row.slice(22, 26), v: row[26], b: row.slice(27, 30) });
      if (p.buf.length > 30) p.buf.shift();
    }
    const seen = new Set();
    for (const row of m.m || []) {
      const [id, kind, x, y, z, yaw, anim, speed, vis] = row; seen.add(id);
      let mon = this.monsters.get(id);
      if (!mon) { mon = { id, kind, buf: [], model: new MonsterModel(kind) }; this.scene.add(mon.model.root); this.monsters.set(id, mon); }
      mon.buf.push({ t, pos: [x, y, z], yaw, anim, speed, vis });
      if (mon.buf.length > 30) mon.buf.shift();
    }
    for (const [id, mon] of this.monsters) if (!seen.has(id)) { this.scene.remove(mon.model.root); this.game.audio.removeMonsterVoice(id); this.monsters.delete(id); }
    for (const row of m.o || []) {
      const o = this.objects.get(row[0]); if (!o) continue;
      if (o.localHeld) continue;
      o.buf.push({ t, pos: row.slice(1, 4), q: row.slice(4, 8) }); o.holder = row[8] || null;
      if (o.buf.length > 30) o.buf.shift();
    }
  }

  // ---------------------------------------------------------------- objects
  setObjects(list) {
    for (const o of this.objects.values()) this.scene.remove(o.mesh);
    this.objects.clear();
    for (const o of list) this.addObject(o);
  }
  addObject(o) {
    const mesh = mergeStatic(buildObjectMesh(o.type, o.ore));
    mesh.position.set(...o.pos); mesh.quaternion.set(...o.q);
    this.scene.add(mesh);
    this.objects.set(o.id, { id: o.id, type: o.type, ore: o.ore, mesh, buf: [{ t: 0, pos: o.pos, q: o.q }], holder: o.holder, hand: o.hand, localHeld: false });
  }
  removeObject(id) { const o = this.objects.get(id); if (o) { this.scene.remove(o.mesh); this.objects.delete(id); } }

  // ---------------------------------------------------------------- per-frame
  update(dt) {
    const G = this.game;
    const rt = G.net.serverNow() - INTERP_DELAY_MS;
    const V = new THREE.Vector3(), Q = new THREE.Quaternion();
    for (const p of this.players.values()) {
      while (p.buf.length > 2 && p.buf[1].t < rt) p.buf.shift();
      const s = sample(p.buf, rt); if (!s || !p.model) continue;
      const { a, b, k } = s;
      const head = lerp3(a.h, b.h, k, new THREE.Vector3());
      const hq = slerp4(a.hq, b.hq, k, new THREE.Quaternion());
      const l = lerp3(a.l, b.l, k, new THREE.Vector3()); l.quat = slerp4(a.lq, b.lq, k, new THREE.Quaternion());
      const r = lerp3(a.r, b.r, k, new THREE.Vector3()); r.quat = slerp4(a.rq, b.rq, k, new THREE.Quaternion());
      const g = a.g.map((v, i) => v + (b.g[i] - v) * k);
      const prev = p.lastHead || head.clone();
      const speed = Math.hypot(head.x - prev.x, head.z - prev.z) / Math.max(dt, 1e-3);
      p.speed = (p.speed || 0) * 0.85 + speed * 0.15; p.lastHead = head.clone();
      const scale = (p.info.scale || 1) * (p.info.form ? (p.info.formScale || 1) : 1);
      if (p.model instanceof MonsterModel) p.model.posePlayer(head, hq, [l, r], g, scale, dt, p.speed);
      else p.model.pose(head, hq, [l, r], g, scale, dt);
      this.heads.set(p.id, head);
      if (p.tag) p.tag.position.set(head.x, head.y + 0.45 * scale, head.z);
      if (G.ownerVisuals.outlines && G.isOwnerLike()) {
        if (!p.outline) {
          const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.9, 1.5, 0.7)), new THREE.LineBasicMaterial({ color: 0xffd040, depthTest: false, transparent: true }));
          box.renderOrder = 1400; this.scene.add(box); p.outline = box;
        }
        p.outline.position.set(head.x, head.y - 0.55 * scale, head.z); p.outline.scale.setScalar(scale * (p.info.form ? 1.5 : 1)); p.outline.visible = p.model.root.visible;
      } else if (p.outline) p.outline.visible = false;
      if (p.model.cosmetics) for (const parts of Object.values(p.model.cosmetics)) for (const c of parts) c.traverse((o) => o.userData.update && o.userData.update(dt, G.time));
    }
    for (const mon of this.monsters.values()) {
      while (mon.buf.length > 2 && mon.buf[1].t < rt) mon.buf.shift();
      const s = sample(mon.buf, rt); if (!s) continue;
      const { a, b, k } = s;
      lerp3(a.pos, b.pos, k, V);
      let dy = b.yaw - a.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      const yaw = a.yaw + dy * k;
      mon.model.root.position.copy(V); mon.model.root.rotation.y = yaw + Math.PI;
      mon.model.root.visible = !!b.vis;
      mon.model.animate(dt, b.anim, b.speed);
      G.audio.monsterTick(mon.id, mon.kind, V.clone().setY(V.y + 1), b.speed, b.anim, dt);
      mon.pos = V.clone(); mon.anim = b.anim;
    }
    for (const o of this.objects.values()) {
      if (o.localHeld) continue;
      while (o.buf.length > 2 && o.buf[1].t < rt) o.buf.shift();
      const s = sample(o.buf, rt); if (!s) continue;
      lerp3(s.a.pos, s.b.pos, s.k, o.mesh.position);
      slerp4(s.a.q, s.b.q, s.k, Q); o.mesh.quaternion.copy(Q);
    }
  }

  // Nearest monster (AI or player monster) for presence cues / subtitles.
  nearestMonster(pos) {
    let best = null, bd = Infinity;
    for (const m of this.monsters.values()) { if (!m.pos || !m.model.root.visible) continue; const d = m.pos.distanceTo(pos); if (d < bd) { bd = d; best = { kind: m.kind, dist: d, anim: m.anim, pos: m.pos }; } }
    for (const p of this.players.values()) { if (!p.info.form || !p.lastHead || !p.model.root.visible) continue; const d = p.lastHead.distanceTo(pos); if (d < bd) { bd = d; best = { kind: p.info.form, dist: d, anim: 'run', pos: p.lastHead }; } }
    return best;
  }
  monsterLabel(kind) { return MONSTERS[kind]?.label || 'MONSTER'; }
}
