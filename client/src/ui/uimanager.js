// Routes controller rays and finger pokes into world-space panels, and draws the laser pointer.
import * as THREE from 'three';
import { pickPanel } from './panel.js';

export class UIManager {
  constructor(game) {
    this.game = game;
    this.sources = [];               // () => Panel[]
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    this.laser = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthTest: false }));
    this.laser.renderOrder = 999; this.laser.frustumCulled = false; this.laser.visible = false;
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.dot.renderOrder = 1000; this.dot.visible = false;
    game.scene.add(this.laser, this.dot);
    this.active = null; this.pokeState = [{ near: false }, { near: false }];
    this.blocking = false;           // true while the pointer is over a panel (suppresses other trigger uses)
  }
  addSource(fn) { this.sources.push(fn); }

  update(input, virtualHands) {
    const G = this.game;
    const panels = this.sources.flatMap((f) => f()).filter(Boolean);
    const meshes = panels.map((p) => p.mesh);
    const hand = G.settings.leftHanded ? input.left : input.right;
    const origin = new THREE.Vector3(), dir = new THREE.Vector3();
    let hit = null;
    if (input.rayPose(hand, origin, dir)) hit = pickPanel(meshes, origin, dir, 8 * G.scale);
    const state = { down: hand.trigger > 0.5, pressed: hand.pressed.trigger, released: hand.released.trigger };
    // Finger poke (index tip of either virtual hand) takes priority when touching a panel.
    for (let i = 0; i < 2; i++) {
      const vh = virtualHands && virtualHands[i]; if (!vh) continue;
      const tip = vh.pos.clone().add(new THREE.Vector3(0, 0, -0.1 * G.scale).applyQuaternion(vh.quat));
      let best = null;
      for (const p of panels) {
        if (!p.mesh.visible || !isVisibleDeep(p.mesh)) continue;
        const inv = p.mesh.matrixWorld.clone().invert();
        const local = tip.clone().applyMatrix4(inv);
        const sx = p.width / 2, sy = p.height / 2;
        if (Math.abs(local.x) <= sx && Math.abs(local.y) <= sy && local.z < 0.03 && local.z > -0.04) {
          const dist = Math.abs(local.z);
          if (!best || dist < best.dist) best = { panel: p, uv: new THREE.Vector2(local.x / p.width + 0.5, local.y / p.height + 0.5), dist, z: local.z };
        }
      }
      const ps = this.pokeState[i];
      const near = !!best && best.z < 0.008;
      if (best) {
        const pressed = near && !ps.near;
        best.panel.pointer(best.uv, { down: near, pressed, released: !near && ps.near });
        if (pressed) { input.haptic(i === 0 ? input.left : input.right, 0.4 * G.settings.hapticStrength, 25); G.audio.ui('click'); }
        ps.near = near; ps.panel = best.panel;
        if (!hit) hit = { panel: best.panel, uv: best.uv, point: tip, distance: 0, poke: true };
        continue;
      }
      if (ps.near && ps.panel) ps.panel.pointer(null, { down: false, pressed: false, released: true });
      ps.near = false;
    }
    // Clear hover on panels we left.
    if (this.active && (!hit || hit.panel !== this.active)) this.active.pointer(null, { down: false, pressed: false, released: true });
    if (hit && !hit.poke) {
      const r = hit.panel.pointer(hit.uv, state);
      if (r === 'click') { input.haptic(hand, 0.3 * G.settings.hapticStrength, 20); G.audio.ui('click'); }
    }
    this.active = hit ? hit.panel : null;
    this.blocking = !!hit;
    // Laser visuals.
    const showLaser = hit && !hit.poke && (input.left.connected || input.right.connected);
    this.laser.visible = !!showLaser; this.dot.visible = !!hit && !hit.poke;
    if (showLaser) {
      const pos = this.laser.geometry.attributes.position;
      pos.setXYZ(0, origin.x, origin.y, origin.z); pos.setXYZ(1, hit.point.x, hit.point.y, hit.point.z); pos.needsUpdate = true;
      this.laser.geometry.computeBoundingSphere();
    }
    if (this.dot.visible) { this.dot.position.copy(hit.point); this.dot.scale.setScalar(Math.max(0.5, hit.distance * 0.6)); }
    for (const p of panels) p.update();
  }
}
function isVisibleDeep(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }
