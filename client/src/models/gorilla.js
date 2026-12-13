// The MORKA player character: low-poly gorilla with a big head, mask face, grey chest,
// long arms with two-bone IK, and fully modelled hands. No legs (by design).
import * as THREE from 'three';
import { chamferBox, limb, skinMat, solveTwoBone, skinify, setTint } from './common.js';
import { gorillaFaceTexture, tex } from '../world/textures.js';
import { buildCosmetic } from './cosmetics.js';

export const ARM = { upper: 0.36, lower: 0.40 };

export function makeHand(side, furMat, { forearm = false } = {}) {
  // side: 1 = right, -1 = left. Grip space: fingers along -Z, palm faces -X*side, thumb +Y.
  const g = new THREE.Group();
  const palm = new THREE.Mesh(chamferBox(0.055, 0.1, 0.11, 0.3, 14), furMat); palm.position.set(0, 0, 0.015); g.add(palm);
  const knuckles = new THREE.Mesh(chamferBox(0.06, 0.105, 0.035, 0.3, 14), furMat); knuckles.position.set(0.004 * side, 0, -0.04); g.add(knuckles);
  const fingers = [];
  const ys = [0.036, 0.012, -0.012, -0.036];
  for (let i = 0; i < 4; i++) {
    const base = new THREE.Group(); base.position.set(0, ys[i], -0.055); g.add(base);
    const l0 = i === 0 ? 0.052 : i === 3 ? 0.04 : 0.05;
    const s0 = new THREE.Mesh(chamferBox(0.027, 0.023, l0, 0.25, 16), furMat); s0.position.z = -l0 / 2; base.add(s0);
    const mid = new THREE.Group(); mid.position.z = -l0; base.add(mid);
    const l1 = l0 * 0.85;
    const s1 = new THREE.Mesh(chamferBox(0.024, 0.021, l1, 0.3, 16), furMat); s1.position.z = -l1 / 2; mid.add(s1);
    fingers.push({ base, mid });
  }
  const thumb = new THREE.Group(); thumb.position.set(-0.012 * side, 0.05, -0.005); thumb.rotation.set(0.5, 0.4 * side, 0); g.add(thumb);
  const t0 = new THREE.Mesh(chamferBox(0.026, 0.026, 0.06, 0.3, 16), furMat); t0.position.z = -0.03; thumb.add(t0);
  if (forearm) {
    const fa = new THREE.Mesh(limb(0.3, 0.085, 0.085, 0.1, 0.095, 8), furMat);
    fa.rotation.x = -Math.PI / 2; fa.position.z = 0.06; g.add(fa);
  }
  const curl = (grip, trigger) => {
    const s = side;
    fingers.forEach((f, i) => {
      const v = i === 0 ? trigger * 0.85 : grip;
      f.base.rotation.y = s * v * 1.35; f.mid.rotation.y = s * v * 1.5;
    });
    thumb.rotation.y = s * (0.4 + Math.max(grip, trigger) * 0.6);
  };
  curl(0.25, 0);
  g.traverse((o) => { if (o.isMesh && o.material === furMat) o.userData.tint = true; });
  return { group: g, curl };
}

// First-person hand: same model, merged into a single skinned draw call.
export function makeFPHand(side, color) {
  const mat = new THREE.MeshLambertMaterial({ map: tex('fur'), color: 0xffffff, flatShading: true });
  const h = makeHand(side, mat, { forearm: true });
  const sm = skinify(h.group, { radius: 0.6 });
  setTint(sm, color);
  return { group: h.group, curl: h.curl, setColor: (c) => setTint(sm, c) };
}

export class GorillaModel {
  constructor({ color = '#2b2b30', firstPerson = false } = {}) {
    this.root = new THREE.Group();
    this.color = new THREE.Color(color);
    this.fur = new THREE.MeshLambertMaterial({ map: tex('fur'), color: this.color, flatShading: true });
    this.chestMat = new THREE.MeshLambertMaterial({ map: tex('fur'), color: 0x8a8a8e, flatShading: true });
    this.faceMat = new THREE.MeshLambertMaterial({ map: gorillaFaceTexture(), color: 0xd8d8d8, flatShading: true });
    this.maskMat = new THREE.MeshLambertMaterial({ map: tex('fur'), color: 0xa2a2a6, flatShading: true });
    // Head.
    this.head = new THREE.Group(); this.head.scale.setScalar(1.2); this.root.add(this.head);
    const skull = new THREE.Mesh(chamferBox(0.36, 0.4, 0.37, 0.28, 3.2), this.fur); skull.position.set(0, 0.03, 0.02); this.head.add(skull);
    const crown = new THREE.Mesh(chamferBox(0.26, 0.12, 0.26, 0.35, 3.2), this.fur); crown.position.set(0, 0.23, 0.04); this.head.add(crown);
    const brow = new THREE.Mesh(chamferBox(0.34, 0.07, 0.1, 0.3, 4), this.fur); brow.position.set(0, 0.07, -0.17); this.head.add(brow);
    // Mask face: textured front plate + muzzle.
    const maskGeo = chamferBox(0.29, 0.26, 0.07, 0.22, 3.5);
    const mask = new THREE.Mesh(maskGeo, this.maskMat); mask.position.set(0, -0.02, -0.165); this.head.add(mask);
    const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.25), this.faceMat); facePlane.position.set(0, -0.02, -0.2015); facePlane.rotation.y = Math.PI; this.head.add(facePlane);
    const muzzle = new THREE.Mesh(chamferBox(0.17, 0.11, 0.09, 0.3, 4), this.maskMat); muzzle.position.set(0, -0.1, -0.2); this.head.add(muzzle);
    for (const s of [-1, 1]) { const ear = new THREE.Mesh(chamferBox(0.05, 0.09, 0.07, 0.3, 6), this.fur); ear.position.set(s * 0.19, 0.0, 0.03); this.head.add(ear); }
    this.headParts = [skull, crown, brow, mask, facePlane, muzzle];
    // Body (yaw only).
    this.body = new THREE.Group(); this.root.add(this.body);
    const torso = new THREE.Mesh(chamferBox(0.76, 0.52, 0.46, 0.28, 2.6), this.fur); torso.position.set(0, -0.48, 0.04); this.body.add(torso);
    const belly = new THREE.Mesh(chamferBox(0.5, 0.36, 0.38, 0.3, 2.6), this.fur); belly.position.set(0, -0.82, 0.05); this.body.add(belly);
    const chest = new THREE.Mesh(chamferBox(0.38, 0.5, 0.1, 0.3, 3), this.chestMat); chest.position.set(0, -0.58, -0.155); this.body.add(chest);
    const neck = new THREE.Mesh(chamferBox(0.36, 0.16, 0.34, 0.3, 3), this.fur); neck.position.set(0, -0.2, 0.06); this.body.add(neck);
    this.backAnchor = new THREE.Object3D(); this.backAnchor.position.set(0, -0.5, 0.27); this.body.add(this.backAnchor);
    // Arms.
    this.arms = [-1, 1].map((side) => {
      const shoulder = new THREE.Object3D(); shoulder.position.set(side * 0.4, -0.34, 0.03); this.body.add(shoulder);
      const cap = new THREE.Mesh(chamferBox(0.2, 0.2, 0.22, 0.3, 4), this.fur); shoulder.add(cap);
      const upper = new THREE.Object3D(); shoulder.add(upper);
      // Segment joints only carry the stretch scale (no children), so stretching never shears.
      const upperMesh = new THREE.Object3D(); upper.add(upperMesh); upperMesh.add(new THREE.Mesh(limb(ARM.upper, 0.16, 0.16, 0.12, 0.12, 4), this.fur));
      const lower = new THREE.Object3D(); lower.position.y = -ARM.upper; upper.add(lower);
      const lowerMesh = new THREE.Object3D(); lower.add(lowerMesh); lowerMesh.add(new THREE.Mesh(limb(ARM.lower, 0.12, 0.12, 0.1, 0.1, 4), this.fur));
      const hand = makeHand(side, this.fur);
      const handHolder = new THREE.Object3D(); this.root.add(handHolder); handHolder.add(hand.group);
      const wristAnchor = new THREE.Object3D(); handHolder.add(wristAnchor); wristAnchor.position.z = 0.06;
      return { side, shoulder, upper, lower, upperMesh, lowerMesh, hand, handHolder, wristAnchor };
    });
    this.cosmetics = {};
    this.headAnchors = { hat: new THREE.Object3D(), face: new THREE.Object3D(), head: new THREE.Object3D() };
    this.headAnchors.hat.position.set(0, 0.25, 0.03); this.headAnchors.face.position.set(0, 0.0, -0.205); this.headAnchors.head.position.set(0, 0.04, 0.02);
    for (const a of Object.values(this.headAnchors)) this.head.add(a);
    this.yaw = 0;
    this.firstPerson = firstPerson;
    this.root.traverse((o) => { if (o.isMesh && o.material === this.fur) o.userData.tint = true; });
    this.skinned = skinify(this.root, { radius: 2.5 });
    this.skinned.material.forEach?.((m) => { if (m.map === this.fur.map) m.color.set(0xffffff); });
  }

  setColor(hex) { this.color.set(hex); setTint(this.skinned, this.color); }

  setEquipped(equipped = {}) {
    for (const [slot, obj] of Object.entries(this.cosmetics)) { obj.forEach((o) => o.parent && o.parent.remove(o)); }
    this.cosmetics = {};
    for (const [slot, id] of Object.entries(equipped)) {
      const parts = [];
      if (slot === 'hat' || slot === 'face' || slot === 'head') { const m = buildCosmetic(id); if (m) { this.headAnchors[slot].add(m); parts.push(m); } }
      else if (slot === 'back') { const m = buildCosmetic(id); if (m) { this.backAnchor.add(m); parts.push(m); } }
      else if (slot === 'arms') { for (const a of this.arms) { const m = buildCosmetic(id, a.side); if (m) { a.wristAnchor.add(m); parts.push(m); } } }
      else if (slot === 'effect') { const m = buildCosmetic(id); if (m) { this.body.add(m); m.position.y = -0.5; parts.push(m); } }
      this.cosmetics[slot] = parts;
    }
  }

  // Drive the model from tracked poses (world space). Head quaternion is the HMD orientation.
  pose(headPos, headQuat, hands, grips, scale = 1, dt = 0.016) {
    this.root.position.copy(headPos);
    this.root.scale.setScalar(scale);
    this.root.updateMatrixWorld();
    // Head (local to root, which is unrotated).
    this.head.quaternion.copy(headQuat);
    // Body yaw follows head yaw lazily.
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(headQuat);
    const targetYaw = Math.atan2(-fwd.x, -fwd.z);
    let dy = targetYaw - this.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    this.yaw += dy * Math.min(1, dt * (Math.abs(dy) > 0.9 ? 8 : 3));
    this.body.rotation.y = this.yaw;
    // Body lean toward hands when they're low (knuckle-walk posture).
    const lowHands = (hands[0].y + hands[1].y) / 2 - headPos.y;
    this.body.rotation.x = THREE.MathUtils.clamp(-lowHands - 0.7, 0, 0.5) * 0.6;
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i];
      const sh = a.shoulder.getWorldPosition(new THREE.Vector3());
      const target = hands[i].clone();
      const pole = sh.clone().add(new THREE.Vector3(a.side * 0.6, -0.4, 0.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).multiplyScalar(scale));
      // Wrist sits slightly behind the palm along the hand's +Z.
      const wrist = target.clone().add(new THREE.Vector3(0, 0, 0.06 * scale).applyQuaternion(hands[i].quat || new THREE.Quaternion()));
      // Long gorilla arms stretch rather than detach when the virtual hand is far away.
      const stretch = Math.max(1, sh.distanceTo(wrist) / ((ARM.upper + ARM.lower) * scale * 0.98));
      a.upperMesh.scale.y = stretch; a.lowerMesh.scale.y = stretch; a.lower.position.y = -ARM.upper * stretch;
      solveTwoBone(a.upper, a.lower, ARM.upper * scale * stretch, ARM.lower * scale * stretch, sh, wrist, pole);
      a.handHolder.position.copy(target).sub(headPos).divideScalar(scale);
      if (hands[i].quat) a.handHolder.quaternion.copy(hands[i].quat);
      a.hand.curl(grips[i * 2], grips[i * 2 + 1]);
    }
  }

  dispose() { this.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
}
