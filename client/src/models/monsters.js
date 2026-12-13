// The three MORKA monsters, each a separate rig with distinct proportions and motion:
//  Crawler - thin, hunched, low quadruped crawl, pale mask face with bright eyes.
//  Brute   - huge rocky knuckle-walker, grey chest, heavy sway.
//  Shifter - pale skull, branching head appendages, digitigrade legs, very long clawed arms.
import * as THREE from 'three';
import { chamferBox, limb, skinMat, glowMat, irregular, solveTwoBone, skinify } from './common.js';
import { monsterFaceTexture } from '../world/textures.js';
import { MONSTERS } from '../../../shared/constants.js';

const SPEC = {
  crawler: {
    skin: 0x3a3044, tex: 'stoneSkin', hipY: 0.7, torso: [0.34, 0.66, 0.26], torsoPitch: 1.15, neckLen: 0.2, head: [0.26, 0.3, 0.3],
    arm: { upper: 0.56, lower: 0.62, w: 0.085, shoulderX: 0.2 }, leg: { thigh: 0.44, shin: 0.46, w: 0.09, hipX: 0.13, digitigrade: false },
    hand: { fingers: 4, len: 0.2, w: 0.025, claw: false }, eyes: 0xffffff, gait: 2.6,
  },
  brute: {
    skin: 0x5a5262, tex: 'stoneSkin', hipY: 0.92, torso: [1.15, 1.0, 0.82], torsoPitch: 0.42, neckLen: 0.12, head: [0.42, 0.44, 0.42],
    arm: { upper: 0.72, lower: 0.78, w: 0.36, shoulderX: 0.66 }, leg: { thigh: 0.45, shin: 0.46, w: 0.32, hipX: 0.32, digitigrade: false },
    hand: { fingers: 4, len: 0.14, w: 0.08, claw: false, fist: true }, eyes: 0xffffff, gait: 1.3, chest: 0xb8b0a6,
  },
  shifter: {
    skin: 0x7a64b0, tex: 'boneskin', hipY: 1.12, torso: [0.36, 0.72, 0.26], torsoPitch: 0.35, neckLen: 0.3, head: [0.24, 0.3, 0.38],
    arm: { upper: 0.74, lower: 0.86, w: 0.07, shoulderX: 0.24 }, leg: { thigh: 0.58, shin: 0.62, w: 0.08, hipX: 0.14, digitigrade: true },
    hand: { fingers: 4, len: 0.36, w: 0.03, claw: true }, eyes: 0xc890ff, gait: 1.9, bone: 0xe0d6e4,
  },
};

export function makeMonsterHand(kind, side, mat, clawMat) {
  const H = SPEC[kind].hand;
  const g = new THREE.Group(); const fingers = [];
  const palmW = kind === 'brute' ? 0.2 : 0.07;
  const palm = new THREE.Mesh(chamferBox(palmW * 0.7, palmW * 1.3, palmW * 1.2, 0.3, 6), mat); g.add(palm);
  for (let i = 0; i < H.fingers; i++) {
    const base = new THREE.Group();
    base.position.set(0, (i - (H.fingers - 1) / 2) * palmW * 0.36, -palmW * 0.55); g.add(base);
    let seg;
    if (H.claw) {
      seg = new THREE.Mesh(new THREE.ConeGeometry(H.w, H.len, 5), clawMat);
      seg.rotation.x = -Math.PI / 2; seg.position.z = -H.len / 2; base.add(seg);
      base.rotation.x = (i - 1.5) * 0.12;
    } else {
      seg = new THREE.Mesh(chamferBox(H.w, H.w, H.len, 0.3, 8), mat); seg.position.z = -H.len / 2; base.add(seg);
    }
    fingers.push(base);
  }
  const curl = (grip, trigger) => fingers.forEach((f, i) => { f.rotation.y = side * (i === 0 ? trigger : grip) * (H.claw ? 0.7 : 1.3); });
  return { group: g, curl };
}

export function makeFPMonsterHand(kind, side) {
  const mat = skinMat(kind === 'shifter' ? 'boneskin' : 'stoneSkin', kind === 'shifter' ? 0xddd2dc : kind === 'brute' ? 0x5a5262 : 0x3a3044);
  const claw = skinMat('boneskin', 0xe8a6b8);
  const h = makeMonsterHand(kind, side, mat, claw);
  const g = new THREE.Group(); g.add(h.group);
  const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.35, 6), mat); fore.rotation.x = Math.PI / 2; fore.position.z = 0.2; g.add(fore);
  skinify(g, { radius: 0.8 });
  return { group: g, curl: h.curl };
}

export class MonsterModel {
  constructor(kind) {
    this.kind = kind; const S = this.S = SPEC[kind];
    this.root = new THREE.Group(); this.root.name = 'monster:' + kind;
    const skin = this.skin = skinMat(S.tex, S.skin);
    const bone = S.bone ? skinMat('boneskin', S.bone) : skin;
    const claw = skinMat('boneskin', 0xe8a6b8);
    // Pelvis + torso.
    this.hips = new THREE.Group(); this.hips.position.y = S.hipY; this.root.add(this.hips);
    this.hips.add(new THREE.Mesh(chamferBox(S.torso[0] * 0.8, 0.2, S.torso[2] * 0.9, 0.3, 3), skin));
    this.spine = new THREE.Group(); this.spine.rotation.x = -S.torsoPitch; this.hips.add(this.spine);
    const torso = new THREE.Mesh(kind === 'brute' ? chamferBox(...S.torso, 0.3, 1.6) : limb(S.torso[1], S.torso[0], S.torso[2], S.torso[0] * 0.75, S.torso[2] * 0.8, 2.5), skin);
    if (kind === 'brute') torso.position.y = S.torso[1] / 2; else { torso.rotation.x = Math.PI; }
    this.spine.add(torso);
    this.chest = new THREE.Group(); this.chest.position.y = S.torso[1] * 0.92; this.spine.add(this.chest);
    if (kind === 'brute') {
      const plate = new THREE.Mesh(chamferBox(0.62, 0.72, 0.14, 0.3, 3), skinMat('furLight', S.chest)); plate.position.set(0, -0.42, -S.torso[2] / 2 + 0.02); this.chest.add(plate);
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const ab = new THREE.Mesh(chamferBox(0.2, 0.15, 0.06, 0.3, 5), skinMat('furLight', S.chest)); ab.position.set(s * 0.12, -0.6 + i * 0.17, -S.torso[2] / 2 - 0.05); this.chest.add(ab); }
      let seed = 3;
      for (const [x, y, z, r] of [[-0.45, 0.0, 0.1, 0.22], [0.5, -0.02, 0.15, 0.25], [0, -0.1, 0.38, 0.28], [-0.25, -0.45, 0.42, 0.2], [0.3, -0.5, 0.4, 0.18], [0.05, 0.05, 0.25, 0.2]]) {
        const rock = new THREE.Mesh(irregular(r, ++seed), skinMat('stoneSkin', 0x4a4450)); rock.position.set(x, y, z); this.chest.add(rock);
      }
    }
    if (kind === 'shifter') {
      for (let i = 0; i < 5; i++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(0.15 - i * 0.012, 0.014, 3, 8, Math.PI * 1.3), bone); rib.rotation.set(Math.PI / 2, 0, Math.PI * 0.85); rib.position.set(0, -0.12 - i * 0.1, -0.02); this.chest.add(rib); }
      const spineRidge = new THREE.Mesh(limb(0.7, 0.06, 0.06, 0.04, 0.04, 6), bone); spineRidge.position.set(0, 0.05, 0.12); this.chest.add(spineRidge);
      const sash = new THREE.Mesh(chamferBox(0.22, 0.3, 0.16, 0.3, 4), skinMat('boneskin', 0x8a60c8)); sash.position.set(0, -0.78, -0.02); this.chest.add(sash);
    }
    if (kind === 'crawler') {
      for (let i = 0; i < 4; i++) { const v = new THREE.Mesh(chamferBox(0.05, 0.05, 0.06, 0.3, 8), skin); v.position.set(0, -0.1 - i * 0.14, 0.13); this.chest.add(v); }
    }
    // Neck + head.
    this.neck = new THREE.Group(); this.chest.add(this.neck);
    this.neck.rotation.x = kind === 'crawler' ? 0.55 : kind === 'brute' ? 0.35 : 0.3;
    const neckMesh = new THREE.Mesh(limb(S.neckLen, S.head[0] * 0.45, S.head[0] * 0.45, S.head[0] * 0.38, S.head[0] * 0.38, 5), bone === skin ? skin : skinMat(S.tex, S.skin));
    neckMesh.rotation.x = Math.PI; this.neck.add(neckMesh);
    this.head = new THREE.Group(); this.head.position.y = S.neckLen; this.neck.add(this.head);
    this.buildHead(kind, skin, bone);
    // Arms.
    this.arms = [-1, 1].map((side) => {
      const shoulder = new THREE.Group(); shoulder.position.set(side * S.arm.shoulderX, -0.05, 0); this.chest.add(shoulder);
      if (kind === 'brute') { const cap = new THREE.Mesh(chamferBox(0.42, 0.4, 0.42, 0.3, 3), skin); shoulder.add(cap); const rock = new THREE.Mesh(irregular(0.18, 10 + side), skinMat('stoneSkin', 0x4a4450)); rock.position.set(side * 0.1, 0.2, 0.05); shoulder.add(rock); }
      const upper = new THREE.Group(); shoulder.add(upper);
      const um = new THREE.Object3D(); upper.add(um); um.add(new THREE.Mesh(limb(S.arm.upper, S.arm.w, S.arm.w, S.arm.w * 0.85, S.arm.w * 0.85, kind === 'brute' ? 2.5 : 6), kind === 'shifter' ? bone : skin));
      const lower = new THREE.Group(); lower.position.y = -S.arm.upper; upper.add(lower);
      const lw = kind === 'brute' ? S.arm.w * 1.25 : S.arm.w * 0.85;
      const lm = new THREE.Object3D(); lower.add(lm); lm.add(new THREE.Mesh(limb(S.arm.lower, lw, lw, lw * (kind === 'brute' ? 1.15 : 0.75), lw * (kind === 'brute' ? 1.15 : 0.75), kind === 'brute' ? 2.5 : 6), kind === 'shifter' ? bone : skin));
      const hand = makeMonsterHand(kind, side, skin, claw);
      const wrist = new THREE.Group(); wrist.position.y = -S.arm.lower; lower.add(wrist);
      hand.group.rotation.x = -Math.PI / 2; wrist.add(hand.group);
      return { side, shoulder, upper, lower, um, lm, wrist, hand };
    });
    // Legs.
    this.legs = [-1, 1].map((side) => {
      const hip = new THREE.Group(); hip.position.set(side * S.leg.hipX, -0.05, 0); this.hips.add(hip);
      const thigh = new THREE.Group(); hip.add(thigh);
      thigh.add(new THREE.Mesh(limb(S.leg.thigh, S.leg.w, S.leg.w * 1.1, S.leg.w * 0.8, S.leg.w * 0.85, kind === 'brute' ? 2.5 : 6), skin));
      const shin = new THREE.Group(); shin.position.y = -S.leg.thigh; thigh.add(shin);
      shin.add(new THREE.Mesh(limb(S.leg.shin, S.leg.w * 0.8, S.leg.w * 0.85, S.leg.w * 0.6, S.leg.w * 0.6, kind === 'brute' ? 2.5 : 6), kind === 'shifter' ? bone : skin));
      const foot = new THREE.Group(); foot.position.y = -S.leg.shin; shin.add(foot);
      const fl = kind === 'brute' ? 0.42 : kind === 'shifter' ? 0.3 : 0.24;
      const fm = new THREE.Mesh(chamferBox(S.leg.w * 1.3, S.leg.w * 0.6, fl, 0.3, 6), skin); fm.position.set(0, -S.leg.w * 0.2, -fl * 0.35); foot.add(fm);
      if (kind === 'shifter') for (let i = -1; i <= 1; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.14, 4), claw); t.rotation.x = -Math.PI / 2; t.position.set(i * 0.03, -0.03, -fl * 0.85); foot.add(t); }
      return { side, hip, thigh, shin, foot };
    });
    this.t = Math.random() * 10; this.phase = 0; this.lungeT = 0; this.shimmer = 0;
    this.skinned = skinify(this.root, { radius: 4 });
  }

  buildHead(kind, skin, bone) {
    const S = this.S; const h = this.head;
    const faceMat = new THREE.MeshLambertMaterial({ map: monsterFaceTexture(kind), color: kind === 'brute' ? 0xa8a0a0 : 0xe8e0dc, flatShading: true });
    const eye = glowMat(S.eyes);
    if (kind === 'crawler') {
      const skull = new THREE.Mesh(chamferBox(0.26, 0.3, 0.26, 0.3, 4), skin); skull.position.set(0, 0.12, 0.02); h.add(skull);
      const mask = new THREE.Mesh(chamferBox(0.22, 0.27, 0.1, 0.3, 4), skinMat('boneskin', 0xd8d0cc)); mask.position.set(0, 0.1, -0.12); h.add(mask);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.26), faceMat); face.position.set(0, 0.1, -0.171); face.rotation.y = Math.PI; h.add(face);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CircleGeometry(0.03, 8), eye); e.position.set(s * 0.052, 0.14, -0.173); e.rotation.y = Math.PI; h.add(e); }
      const jaw = new THREE.Mesh(chamferBox(0.16, 0.07, 0.12, 0.3, 6), skinMat('boneskin', 0xc8c0bc)); jaw.position.set(0, -0.04, -0.1); h.add(jaw); this.jaw = jaw;
    } else if (kind === 'brute') {
      const skull = new THREE.Mesh(chamferBox(0.42, 0.44, 0.42, 0.3, 3), skin); skull.position.set(0, 0.14, 0.04); h.add(skull);
      const brow = new THREE.Mesh(chamferBox(0.46, 0.1, 0.14, 0.3, 4), skin); brow.position.set(0, 0.24, -0.15); h.add(brow);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.32), faceMat); face.position.set(0, 0.1, -0.171); face.rotation.y = Math.PI; h.add(face);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CircleGeometry(0.035, 8), eye); e.position.set(s * 0.09, 0.18, -0.175); e.rotation.y = Math.PI; h.add(e); }
      const jaw = new THREE.Mesh(chamferBox(0.32, 0.12, 0.24, 0.3, 4), skin); jaw.position.set(0, -0.06, -0.06); h.add(jaw); this.jaw = jaw;
    } else {
      // Shifter: elongated pale skull with branching appendages.
      const skull = new THREE.Mesh(chamferBox(0.24, 0.26, 0.34, 0.35, 4), bone); skull.position.set(0, 0.14, 0.0); h.add(skull);
      const snout = new THREE.Mesh(chamferBox(0.16, 0.16, 0.2, 0.3, 4), bone); snout.position.set(0, 0.06, -0.2); h.add(snout);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.22), faceMat); face.position.set(0, 0.12, -0.171); face.rotation.y = Math.PI; h.add(face);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CircleGeometry(0.016, 6), eye); e.position.set(s * 0.05, 0.155, -0.175); e.rotation.y = Math.PI; h.add(e); }
      const jaw = new THREE.Mesh(chamferBox(0.13, 0.05, 0.2, 0.3, 6), bone); jaw.position.set(0, -0.02, -0.18); h.add(jaw); this.jaw = jaw;
      const antlerMat = skinMat('boneskin', 0xb8a8c4);
      const branch = (parent, len, r, depth, seed) => {
        const seg = new THREE.Group(); parent.add(seg);
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r, len, 5, 1), antlerMat); m.position.y = len / 2; seg.add(m);
        if (depth <= 0) return seg;
        const tip = new THREE.Group(); tip.position.y = len; seg.add(tip);
        for (let k = 0; k < 2; k++) {
          const sub = branch(tip, len * 0.62, r * 0.65, depth - 1, seed * 3 + k);
          sub.rotation.z = (k ? 1 : -1) * (0.45 + (seed % 3) * 0.12); sub.rotation.x = ((seed + k) % 2 ? 0.25 : -0.2);
        }
        return seg;
      };
      const angles = [-1.2, -0.65, -0.2, 0.2, 0.65, 1.2];
      angles.forEach((a, i) => {
        const root = new THREE.Group(); root.position.set(Math.sin(a) * 0.1, 0.24, 0.06); root.rotation.set(-0.5 - Math.abs(a) * 0.15, 0, -a * 0.95); h.add(root);
        branch(root, 0.42 - Math.abs(a) * 0.05, 0.026, 2, i + 1);
      });
      this.antlers = h;
    }
  }

  // ------------------------------------------------------------------ AI-driven animation
  animate(dt, anim, speed) {
    this.t += dt;
    const S = this.S, k = this.kind;
    const moving = speed > 0.15;
    this.phase += dt * (moving ? S.gait * (0.6 + speed * 0.45) : 0.6);
    const ph = this.phase, sw = moving ? Math.min(1, speed / 3) : 0;
    const breath = Math.sin(this.t * (k === 'brute' ? 1.3 : 2.2));
    // Hips bob + sway.
    this.hips.position.y = S.hipY + (moving ? Math.abs(Math.sin(ph)) * (k === 'brute' ? 0.08 : 0.05) : breath * 0.01) - (k === 'crawler' && anim === 'run' ? 0.12 : 0);
    this.hips.rotation.z = Math.sin(ph) * (k === 'brute' ? 0.09 : 0.04) * sw;
    this.spine.rotation.x = -S.torsoPitch - breath * 0.02 - (anim === 'run' ? 0.12 : 0);
    // Legs (FK gait).
    this.legs.forEach((L, i) => {
      const p = ph + i * Math.PI;
      const crouch = k === 'crawler' ? 0.55 : k === 'brute' ? 0.35 : 0.5;
      L.thigh.rotation.x = crouch + Math.sin(p) * 0.55 * sw;
      L.shin.rotation.x = -(crouch * (S.leg.digitigrade ? 2.4 : 1.7) + Math.max(0, Math.cos(p)) * 0.7 * sw);
      L.foot.rotation.x = -L.thigh.rotation.x - L.shin.rotation.x;
    });
    // Arms: quadruped crawl (crawler/brute) or dangling claws (shifter).
    this.arms.forEach((A, i) => {
      const p = ph + (i ? 0 : Math.PI);
      if (k === 'shifter') {
        A.upper.rotation.set(S.torsoPitch + 0.25 + Math.sin(p) * 0.35 * sw + Math.sin(this.t * 1.7 + i) * 0.05, 0, -A.side * 0.35);
        A.lower.rotation.set(0.55 + Math.max(0, Math.sin(p)) * 0.3 * sw, 0, 0);
      } else {
        const reach = k === 'crawler' ? 0.55 : 0.3;
        A.upper.rotation.set(S.torsoPitch + reach + Math.sin(p) * 0.5 * sw, 0, -A.side * (k === 'brute' ? 0.3 : 0.15));
        A.lower.rotation.set(0.1 + Math.max(0, -Math.sin(p)) * 0.5 * sw, 0, 0);
      }
      A.hand.curl(k === 'brute' ? 1 : 0.3, k === 'brute' ? 1 : 0.3);
    });
    // Head behaviour.
    const look = anim === 'search' ? Math.sin(this.t * 1.6) * 0.8 : anim === 'idle' ? Math.sin(this.t * 0.5) * 0.4 : 0;
    this.head.rotation.set(anim === 'run' ? -0.2 : Math.sin(this.t * 0.9) * 0.08, look, k === 'crawler' ? Math.sin(this.t * 7) * 0.05 * (anim === 'idle' || anim === 'search' ? 1 : 0) : 0);
    if (this.jaw) this.jaw.rotation.x = anim === 'run' ? 0.25 + Math.sin(this.t * 9) * 0.1 : 0.02;
    // Special actions.
    if (anim === 'smash' || anim === 'catch') {
      const s = (Math.sin(this.t * 8) + 1) / 2;
      this.arms.forEach((A) => { A.upper.rotation.x = S.torsoPitch + 2.6 - s * 2.4; A.lower.rotation.x = 0.4; });
    }
    if (anim === 'climb') {
      this.arms.forEach((A, i) => { A.upper.rotation.x = S.torsoPitch + 2.4 + Math.sin(ph * 1.5 + i * Math.PI) * 0.6; A.lower.rotation.x = 0.6; });
      this.spine.rotation.x = -0.1;
    }
    if (this.shimmer > 0) this.shimmer -= dt;
  }

  // ------------------------------------------------------------------ player-driven (VR)
  // headPos/headQuat: tracked head (world). hands: [Vector3 with .quat]. speed: horizontal m/s.
  posePlayer(headPos, headQuat, hands, grips, scale, dt, speed) {
    const def = MONSTERS[this.kind];
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(headQuat); fwd.y = 0; if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); fwd.normalize();
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    this.root.scale.setScalar(scale);
    this.root.rotation.set(0, yaw, 0);
    // Place the rig so its head joint sits at the tracked head.
    this.animate(dt, speed > 2.5 ? 'run' : 'walk', speed);
    this.root.position.set(0, 0, 0); this.root.updateMatrixWorld(true);
    const headLocal = this.head.getWorldPosition(new THREE.Vector3());
    this.root.position.set(headPos.x - headLocal.x, headPos.y - headLocal.y, headPos.z - headLocal.z);
    this.root.updateMatrixWorld(true);
    const inv = this.head.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.head.quaternion.copy(inv.multiply(headQuat));
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const A = this.arms[i]; const target = hands[i];
      const sh = A.shoulder.getWorldPosition(new THREE.Vector3());
      const L1 = this.S.arm.upper * scale, L2 = this.S.arm.lower * scale;
      const stretch = Math.max(1, sh.distanceTo(target) / ((L1 + L2) * 0.98));
      A.um.scale.y = stretch; A.lm.scale.y = stretch; A.lower.position.y = -this.S.arm.upper * stretch; A.wrist.position.y = -this.S.arm.lower * stretch;
      const pole = sh.clone().add(new THREE.Vector3(A.side * 0.7, -0.5, 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiplyScalar(scale));
      solveTwoBone(A.upper, A.lower, L1 * stretch, L2 * stretch, sh, target, pole);
      A.hand.curl(grips[i * 2], grips[i * 2 + 1]);
    }
    void def;
  }
}

export const MONSTER_SPECS = SPEC;
