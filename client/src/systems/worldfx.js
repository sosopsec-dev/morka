// Live facility visuals: deposits, switches/levers/valves/buttons, doors, lights, machinery,
// all reflecting the authoritative facility state from the server.
import * as THREE from 'three';
import { buildDeposit } from '../world/facility.js';
import { tex } from '../world/textures.js';
import { ORES } from '../../../shared/constants.js';

export class WorldFx {
  constructor(game, fac) {
    this.game = game; this.fac = fac; this.dyn = fac.dyn;
    this.deposits = new Map();
    for (const d of game.F.deposits) { const g = buildDeposit(d, fac.probeColor); game.scene.add(g); this.deposits.set(d.id, { group: g, hp: ORES[d.type].hp, max: ORES[d.type].hp, alive: true, def: d }); }
    this.inter = new Map();
    for (const it of game.F.interactables) this.inter.set(it.id, this.buildInteractable(it));
    this.state = null; this.t = 0; this.particles = [];
    // Shared debris particle pool for mining hits.
    const geo = new THREE.BoxGeometry(0.04, 0.04, 0.04);
    this.debris = Array.from({ length: 40 }, () => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x777777 })); m.visible = false; game.scene.add(m); return { m, v: new THREE.Vector3(), life: 0 }; });
  }

  buildInteractable(it) {
    const g = new THREE.Group(); g.position.set(...it.pos); g.rotation.y = Math.atan2(it.facing[0], it.facing[1]);
    const lit = this.fac.probeColor(it.pos, [it.facing[0], 0, it.facing[1]]).multiplyScalar(1.3);
    const dark = new THREE.MeshBasicMaterial({ map: tex('darkmetal'), color: lit });
    const yellow = new THREE.MeshBasicMaterial({ map: tex('yellow'), color: lit.clone().multiplyScalar(1.2) });
    const out = { it, group: g, moving: null };
    switch (it.kind) {
      case 'switch': {
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.08), dark); base.position.z = 0.04; g.add(base);
        const pivot = new THREE.Group(); pivot.position.z = 0.09; g.add(pivot);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.05), yellow); handle.position.y = 0.06; pivot.add(handle);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.02), new THREE.MeshBasicMaterial({ color: 0x40ff60 })); lamp.position.set(0.06, 0.1, 0.085); g.add(lamp);
        out.moving = pivot; out.lamp = lamp; out.radius = 0.16; break;
      }
      case 'lever': {
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.16), dark); g.add(base);
        const pivot = new THREE.Group(); pivot.position.y = 0.03; g.add(pivot);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.38, 6), new THREE.MeshBasicMaterial({ map: tex('metal'), color: lit })); rod.position.y = 0.19; pivot.add(rod);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0xc02020 })); knob.position.y = 0.4; pivot.add(knob);
        out.moving = pivot; out.knob = knob; out.radius = 0.14; break;
      }
      case 'valve': {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 8), dark); pipe.rotation.x = Math.PI / 2; pipe.position.z = 0.1; g.add(pipe);
        const wheel = new THREE.Group(); wheel.position.z = 0.22; g.add(wheel);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 5, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xb02020).multiply(lit) })); wheel.add(rim);
        for (let i = 0; i < 3; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.02), dark); sp.rotation.z = i * Math.PI / 3; wheel.add(sp); }
        out.moving = wheel; out.radius = 0.24; break;
      }
      case 'button': {
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.08), it.btm ? yellow : dark); base.position.z = 0.04; g.add(base);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 10), new THREE.MeshBasicMaterial({ color: it.btm ? 0x30c040 : 0xd02020 })); cap.rotation.x = Math.PI / 2; cap.position.z = 0.1; g.add(cap);
        out.moving = cap; out.radius = 0.14; break;
      }
      case 'socket': {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.12), dark); box.position.z = 0.0; g.add(box);
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.02), new THREE.MeshBasicMaterial({ color: 0x050505 })); slot.position.z = 0.07; g.add(slot);
        const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), new THREE.MeshBasicMaterial({ color: 0xffd040 })); fuse.rotation.z = Math.PI / 2; fuse.position.z = 0.08; g.add(fuse);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0x40ff60 })); lamp.position.set(0, 0.13, 0.07); g.add(lamp);
        out.fuse = fuse; out.lamp = lamp; out.radius = 0.3; break;
      }
    }
    // Floating task marker (shown when this interactable is part of an active task).
    const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xffd040, transparent: true, opacity: 0.85 }));
    marker.position.set(0, 0.32, 0.15); marker.visible = false; g.add(marker); out.marker = marker;
    this.game.scene.add(g);
    return out;
  }

  setState(fac) { this.state = fac; }

  depositUpdate(m) {
    const d = this.deposits.get(m.id); if (!d) return;
    d.hp = m.hp; d.alive = m.alive;
    if (m.hit) { d.group.userData.shake = 0.25; this.burst(d.def.pos, ORES[d.def.type].color); }
  }
  burst(pos, color) {
    let n = 0;
    for (const p of this.debris) {
      if (p.life > 0) continue;
      p.m.material.color.set(color); p.m.position.set(pos[0], pos[1] + 0.7, pos[2]);
      p.v.set((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3); p.life = 0.8; p.m.visible = true;
      if (++n >= 6) break;
    }
  }

  update(dt) {
    this.t += dt;
    const S = this.state; const G = this.game;
    // Deposits.
    for (const d of this.deposits.values()) {
      const u = d.group.userData; const frac = d.alive ? Math.max(0.15, d.hp / d.max) : 0;
      d.group.visible = d.alive;
      const sc = 0.55 + 0.45 * frac; d.group.scale.set(sc, sc, sc);
      if (u.shake > 0) { u.shake -= dt; d.group.position.x = d.def.pos[0] + Math.sin(this.t * 80) * 0.02 * (u.shake / 0.25); } else d.group.position.x = d.def.pos[0];
    }
    for (const p of this.debris) { if (p.life <= 0) continue; p.life -= dt; p.v.y -= 9.8 * dt; p.m.position.addScaledVector(p.v, dt); if (p.life <= 0) p.m.visible = false; }
    if (!S) return;
    const D = this.dyn;
    // Lights: power failure darkens facility zones (not mining/tunnel lanterns) and alarms pulse.
    const powered = S.power;
    const alarm = !powered ? (Math.sin(this.t * 6) > 0 ? 1 : 0.25) : 1;
    const flashOk = !G.settings.reduceFlash;
    for (const L of D.lamps) {
      const off = !powered && L.zone !== 'mining' && L.zone !== 'tunnel';
      L.mesh.material.color.copy(L.base).multiplyScalar(off ? 0.08 : 1);
    }
    for (const [zone, meshes] of Object.entries(this.fac.zoneGroups)) {
      const dim = !powered && zone !== 'mining' && zone !== 'tunnel' && zone !== 'lobby';
      const k = dim ? 0.38 : 1;
      for (const m of meshes) m.material.color.setRGB(k * (dim ? 1.15 : 1), k * (dim ? 0.8 : 1), k * (dim ? 0.8 : 1));
    }
    for (const r of D.reds) {
      const pulse = flashOk ? (0.55 + 0.45 * Math.sin(this.t * (powered ? 2.2 : 7) + r.phase)) : 0.8;
      r.mesh.material.color.copy(r.base).multiplyScalar(pulse * (powered ? 1 : alarm * 1.2));
    }
    // Machinery.
    const running = S.power && S.crusherOn && S.fuseOk;
    if (D.conveyor && running) D.conveyor.tex.offset.x -= dt * 0.6;
    if (D.crusher) {
      D.crusher.jaw.position.y = 1.2 + (running ? Math.sin(this.t * 18) * 0.03 : 0);
      D.crusher.light.material.color.set(running ? 0x30ff50 : S.crusherOn ? 0xffa020 : 0x401010);
    }
    if (D.panelScreen) D.panelScreen.material.color.set(!S.power ? 0x200808 : running ? 0x10501a : 0x504010);
    if (D.generator) D.generator.material.color.set(S.power ? 0x40ff70 : (Math.sin(this.t * 8) > 0 ? 0xff3020 : 0x300808));
    // Doors (animate open/close).
    for (const [id, d] of Object.entries(D.doors)) {
      const target = S.doors && S.doors[id] ? 1 : 0;
      d.t += (target - d.t) * Math.min(1, dt * 3);
      d.group.position.y = d.closedY + (d.openY - d.closedY) * d.t;
    }
    // Beacons (Be the Monster objectives).
    const bks = ['beaconP', 'beaconS', 'beaconM'];
    Object.values(D.beacons).forEach((lamp, i) => {
      const on = S.beacons && S.beacons[bks[i]];
      lamp.material.color.set(on ? (Math.sin(this.t * 5) > 0 ? 0x40ff60 : 0x20a030) : G.room?.mode === 'btm' ? 0x502010 : 0x201010);
    });
    // Interactables reflect state.
    const tasks = new Set(G.tasks.map((t) => t.kind));
    for (const v of this.inter.values()) {
      const it = v.it;
      if (it.kind === 'switch') {
        const on = S.breakers[it.id];
        v.moving.rotation.x = THREE.MathUtils.lerp(v.moving.rotation.x, on ? -0.5 : 0.5 + Math.PI, Math.min(1, dt * 10));
        v.lamp.material.color.set(on ? 0x40ff60 : 0xff3020);
        v.marker.visible = tasks.has('power') && !on;
      } else if (it.kind === 'lever') {
        if (!v.held) v.moving.rotation.x = THREE.MathUtils.lerp(v.moving.rotation.x, S.crusherOn ? 0.7 : -0.7, Math.min(1, dt * 8));
        v.marker.visible = tasks.has('crusher');
      } else if (it.kind === 'valve') {
        if (!v.held) v.moving.rotation.z = -(S.vents || 0) * Math.PI / 180;
        v.marker.visible = tasks.has('vents');
      } else if (it.kind === 'socket') {
        v.fuse.visible = S.fuseOk; v.lamp.material.color.set(S.fuseOk ? 0x40ff60 : (Math.sin(this.t * 6) > 0 ? 0xff3020 : 0x301010));
        v.marker.visible = tasks.has('fuse');
      } else if (it.kind === 'button') {
        if (v.pressT > 0) { v.pressT -= dt; v.moving.position.z = 0.08; } else v.moving.position.z = 0.1;
        if (it.btm) { v.marker.visible = G.room?.mode === 'btm' && G.round?.phase === 'active' && !(S.beacons && S.beacons[it.id]); }
      }
      if (v.marker.visible) { v.marker.rotation.y += dt * 2; v.marker.position.y = 0.32 + Math.sin(this.t * 3) * 0.03; }
    }
  }
}
