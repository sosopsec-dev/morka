// Meshes for shared grabbable objects (origin = physics centre, matches shared/objects.js).
import * as THREE from 'three';
import { chamferBox, skinMat, glowMat, irregular } from './common.js';
import { ORES } from '../../../shared/constants.js';

export function buildObjectMesh(type, ore = null) {
  const g = new THREE.Group();
  switch (type) {
    case 'pickaxe': {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.72, 6), skinMat('wood', 0x9a6a3a)); handle.position.y = 0.0; g.add(handle);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.16, 6), skinMat('furLight', 0x2a2a2a)); grip.position.y = -0.26; g.add(grip);
      const head = new THREE.Group(); head.position.y = 0.36; g.add(head);
      const hub = new THREE.Mesh(chamferBox(0.06, 0.07, 0.07, 0.3, 10), skinMat('metal', 0x8a8a92)); head.add(hub);
      for (const s of [-1, 1]) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.26, 4), skinMat('metal', 0xa8a8b0));
        spike.rotation.z = s * (Math.PI / 2 + 0.25); spike.position.set(s * 0.14, -0.02, 0); head.add(spike);
      }
      break;
    }
    case 'ore': {
      const def = ORES[ore] || ORES.coal;
      const m = def.glow ? glowMat(new THREE.Color(def.color).multiplyScalar(1.3).getHex()) : skinMat('rock', def.color);
      const rock = new THREE.Mesh(irregular(0.12, (ore || 'c').length * 7), m); g.add(rock);
      if (!def.glow) { const fleck = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), skinMat('rock', 0x5a5a5e)); fleck.position.set(0.06, 0.05, 0.02); g.add(fleck); }
      break;
    }
    case 'fuse': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), new THREE.MeshLambertMaterial({ color: 0xffd040, emissive: 0x3a2a00, transparent: true, opacity: 0.85 }));
      body.rotation.z = Math.PI / 2; g.add(body);
      for (const s of [-1, 1]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 8), skinMat('metal', 0xb0b0b8)); cap.rotation.z = Math.PI / 2; cap.position.x = s * 0.07; g.add(cap); }
      break;
    }
    case 'supply': {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), skinMat('wood', 0xc89a60)); g.add(b);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.1, 0.64), skinMat('yellow', 0xd8a818)); g.add(band);
      break;
    }
    case 'barrel': {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.86, 10), skinMat('rust', 0xb06030)); g.add(b);
      for (const y of [-0.3, 0.3]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.355, 0.355, 0.05, 10), skinMat('darkmetal', 0x404040)); r.position.y = y; g.add(r); }
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.14, 10), skinMat('hazard', 0xffffff)); g.add(stripe);
      break;
    }
    case 'can': {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8), skinMat('metal', 0x9a3a2a)); g.add(c);
      break;
    }
  }
  g.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });
  return g;
}
