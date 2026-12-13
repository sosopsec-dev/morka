// Spectator camera. Moves only the local rig (never the watched player). Smoothly eased
// third-person follow for comfort; the viewer keeps their own head rotation.
import * as THREE from 'three';

export class Spectator {
  constructor(game) { this.game = game; this.mode = null; this.target = null; this.saved = null; }

  start(mode, target = null) {
    const G = this.game;
    if (!this.mode) this.saved = { pos: G.rig.position.clone(), rot: G.rig.rotation.y };
    G.interaction.releaseAll();
    this.mode = mode; this.target = target;
    G.hud.fadeTarget = 0.8; setTimeout(() => { G.hud.fadeTarget = 0; }, 250);
    G.admin.invalidate(); G.tablet.panel.invalidate();
  }
  stop() {
    const G = this.game;
    if (!this.mode) return;
    this.mode = null; this.target = null;
    if (this.saved) { G.rig.position.copy(this.saved.pos); G.rig.rotation.y = this.saved.rot; G.rig.updateMatrixWorld(true); }
    G.loco.reset();
    G.admin.invalidate(); G.tablet.panel.invalidate();
  }
  label() {
    if (this.mode === 'lobby') return 'LOBBY';
    const p = this.game.remote.players.get(this.target);
    if (p) return p.info.name;
    const m = this.game.remote.monsters.get(this.target);
    return m ? this.game.remote.monsterLabel(m.kind) : '?';
  }
  cycle(dir = 1) {
    const G = this.game;
    const ids = [...G.remote.players.values()].filter((p) => p.info.state === 'active').map((p) => p.id).concat([...G.remote.monsters.keys()]);
    if (!ids.length) return;
    const i = ids.indexOf(this.target);
    this.target = ids[(i + dir + ids.length) % ids.length];
    if (!this.mode) this.start('player', this.target); else this.mode = 'player';
  }

  update(dt) {
    const G = this.game; if (!this.mode) return;
    let desired = null;
    if (this.mode === 'lobby') desired = new THREE.Vector3(0, 9, 15.2);
    else {
      const p = G.remote.players.get(this.target);
      const m = G.remote.monsters.get(this.target);
      let head = null, yaw = 0;
      if (p && p.lastHead) { head = p.lastHead; yaw = p.model ? (p.model.yaw ?? p.model.root.rotation.y) : 0; }
      else if (m && m.pos) { head = m.pos.clone().add(new THREE.Vector3(0, 2.2, 0)); yaw = m.model.root.rotation.y; }
      if (!head) { if (this.mode === 'player') this.cycle(1); return; }
      const back = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(1.7);
      desired = head.clone().add(back).add(new THREE.Vector3(0, 0.45, 0));
      // Keep the camera out of walls.
      const hit = G.F.world.raycast(head.toArray(), desired.toArray());
      if (hit) desired = head.clone().lerp(desired, Math.max(0, hit.t - 0.1));
    }
    const cam = G.camera.getWorldPosition(new THREE.Vector3());
    G.rig.position.add(desired.sub(cam).multiplyScalar(Math.min(1, dt * 4)));
    G.rig.updateMatrixWorld(true);
  }
}
