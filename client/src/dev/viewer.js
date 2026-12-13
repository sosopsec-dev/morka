// Dev-only visual harness used for automated screenshots (?viewer=1&shot=lobby).
import * as THREE from 'three';
import { getFacility } from '../../../shared/map.js';
import { buildFacility, buildDeposit } from '../world/facility.js';
import { GorillaModel } from '../models/gorilla.js';
import { MonsterModel } from '../models/monsters.js';
import { makeHand } from '../models/gorilla.js';
import { buildObjectMesh } from '../models/objects.js';

export function runViewer() {
  const shot = new URLSearchParams(location.search).get('shot') || 'lobby';
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(innerWidth, innerHeight); renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);
  document.getElementById('overlay').classList.add('hidden');
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x050506); scene.fog = new THREE.FogExp2(0x070708, 0.028);
  const camera = new THREE.PerspectiveCamera(90, innerWidth / innerHeight, 0.03, 200);
  const t0 = performance.now();
  const F = getFacility();
  const fac = buildFacility(F); scene.add(fac.group);
  for (const d of F.deposits) scene.add(buildDeposit(d, fac.probeColor));
  const buildMs = performance.now() - t0;
  if (new URLSearchParams(location.search).get('dbl')) fac.group.traverse((o) => { if (o.isMesh) { o.material.side = THREE.DoubleSide; } });
  if (new URLSearchParams(location.search).get('nofog')) scene.fog = null;
  scene.add(new THREE.HemisphereLight(0x9a9aa8, 0x202024, 1.4));
  const pl = new THREE.PointLight(0xffe6c0, 30, 20, 2); scene.add(pl);
  const views = {
    lobby: { pos: [-2, 1.6, 11], look: [6, 3.5, -4] },
    lobby2: { pos: [8, 5.0, -13.8], look: [-6, 1, 6] },
    menu: { pos: [-11, 1.7, -8.5], look: [-16, 2.4, -8.5] },
    processing: { pos: [0, 1.7, -29], look: [0, 1.5, -40] },
    storage: { pos: [-29, 1.7, 0], look: [-45, 1.5, -3] },
    maintenance: { pos: [0, 1.6, 28], look: [0, 1.5, 40] },
    mining: { pos: [29, 0, 2], look: [45, -1, -2] },
    tunnel: { pos: [17, 1.4, 4], look: [26, -1, 4] },
    models: { pos: [0, 1.6, 4.8], look: [0, 1.1, 0] },
    storcorr: { pos: [-17, 1.5, 0], look: [-30, 1.2, 0] },
    storcorr2: { pos: [-26, 1.5, 0], look: [-16, 1.2, 0] },
    nwloop: { pos: [-20, 1.5, -34], look: [-40, 1.2, -34] },
    nwloop2: { pos: [-40, 1.5, -22], look: [-40, 1.2, -34] },
    procorr: { pos: [0, 1.5, -18], look: [0, 1.2, -30] },
    maintcorr: { pos: [0, 1.5, 17], look: [0, 1.2, 30] },
    setunnel: { pos: [18, 1.4, 38], look: [40, 0, 38] },
    storage2: { pos: [-50, 1.7, 15], look: [-35, 1.5, -10] },
    hands: { pos: [0, 1.6, 4.8], look: [0, 1.1, 0] },
  };
  const v = views[shot] || views.lobby;
  camera.position.set(...v.pos); camera.lookAt(...v.look);
  pl.position.set(v.pos[0], v.pos[1] + 2, v.pos[2]);
  if (shot === 'models') {
    pl.position.set(0, 4, 3); pl.intensity = 60;
    const gor = new GorillaModel({ color: '#2b2b30' });
    gor.setEquipped({ hat: 'minerlamp' });
    scene.add(gor.root);
    const hp = new THREE.Vector3(-2.2, 1.45, 1.2);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI - 0.3, 0));
    const hands = [new THREE.Vector3(-1.65, 0.55, 1.6), new THREE.Vector3(-2.75, 0.55, 1.6)];
    hands.forEach((h) => (h.quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.2, 0, 0))));
    gor.pose(hp, q, hands, [0.2, 0, 0.2, 0], 1, 1);
    const kinds = ['crawler', 'brute', 'shifter'];
    kinds.forEach((k, i) => { const m = new MonsterModel(k); m.root.position.set(-0.6 + i * 1.9, 0, -0.5 + (k === 'brute' ? -0.4 : 0)); m.root.rotation.y = Math.PI + 0.35 - i * 0.2; m.animate(0.016, 'idle', 0); scene.add(m.root); });
    const ox = buildObjectMesh('pickaxe'); ox.position.set(-3.2, 1.0, 2.2); ox.rotation.z = 0.6; scene.add(ox);
    camera.position.set(0.2, 1.5, 4.6); camera.lookAt(0.2, 1.0, 0);
  }
  if (shot.startsWith('m_')) {
    const kind = shot.slice(2); camera.fov = 50; camera.updateProjectionMatrix();
    pl.position.set(1.5, 3.5, 2.5); pl.intensity = 50;
    let obj;
    if (kind === 'gorilla') {
      obj = new GorillaModel({ color: '#2b2b30' }); scene.add(obj.root);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, Math.PI, 0));
      const hands = [new THREE.Vector3(0.45, 0.45, 0.45), new THREE.Vector3(-0.45, 0.45, 0.45)];
      hands.forEach((h) => (h.quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.3, Math.PI, 0))));
      obj.pose(new THREE.Vector3(0, 1.45, 0), q, hands, [0.3, 0.1, 0.3, 0.1], 1, 1);
      camera.position.set(1.0, 1.35, 1.9); camera.lookAt(0, 1.0, 0);
    } else {
      obj = new MonsterModel(kind); obj.root.rotation.y = Math.PI; obj.animate(0.016, new URLSearchParams(location.search).get('anim') || 'idle', +(new URLSearchParams(location.search).get('speed') || 0)); scene.add(obj.root);
      if (new URLSearchParams(location.search).get('dbgcol')) void 0;
      obj.root.updateMatrixWorld(true);
      window.__dbg = obj.arms.map((A) => { const a = A.shoulder.getWorldPosition(new THREE.Vector3()); const b = A.wrist.getWorldPosition(new THREE.Vector3()); return [a.toArray().map((v) => +v.toFixed(2)), b.toArray().map((v) => +v.toFixed(2))]; });
      window.__dbg2 = [obj.chest.getWorldPosition(new THREE.Vector3()).toArray(), obj.head.getWorldPosition(new THREE.Vector3()).toArray(), obj.hips.getWorldPosition(new THREE.Vector3()).toArray()];
      const h = kind === 'brute' ? 2.4 : kind === 'shifter' ? 2.5 : 1.6;
      const ang = +(new URLSearchParams(location.search).get('ang') || 0.6); camera.position.set(Math.sin(ang) * h * 1.7, h * 0.6, Math.cos(ang) * h * 1.7); camera.lookAt(0, h * 0.42, 0);
    }
    scene.fog = null;
  }
  if (shot === 'hands') {
    for (const s of [-1, 1]) { const h = makeHand(s, new THREE.MeshLambertMaterial({ color: 0x2b2b30 }), { forearm: true }); h.group.position.set(s * 0.22, 1.25, 4.35); h.group.rotation.set(-0.5, -s * 0.15, s * 1.2); h.curl(0.85, 0); scene.add(h.group); }
  }
  renderer.render(scene, camera);
  const info = renderer.info.render;
  window.__viewerInfo = { buildMs: Math.round(buildMs), calls: info.calls, triangles: info.triangles };
  document.title = 'READY';
}
