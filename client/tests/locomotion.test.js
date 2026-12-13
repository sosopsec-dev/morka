// Headless locomotion tests (Three.js math only, no rendering).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getFacility } from '../../shared/map.js';
import { Locomotion } from '../src/systems/locomotion.js';
import { LOCO } from '../../shared/constants.js';

function setup(feet = [0, 0, 9]) {
  const F = getFacility();
  const rig = new THREE.Group(); const cam = new THREE.Object3D(); cam.position.set(0, 1.2, 0); rig.add(cam);
  rig.position.set(...feet); rig.updateMatrixWorld(true);
  return { F, rig, cam, loco: new Locomotion(F.world, rig, cam) };
}
const pose = (rig, local) => ({ pos: new THREE.Vector3(...local).applyMatrix4(rig.matrixWorld), quat: new THREE.Quaternion() });

test('standing with hands on the floor holds the body up; raising hands lowers you', () => {
  const { rig, cam, loco } = setup();
  // Hands at real floor level (tracked 0.02 m above local floor).
  for (let i = 0; i < 60; i++) loco.update(1 / 60, [pose(rig, [-0.3, 0.05, -0.2]), pose(rig, [0.3, 0.05, -0.2])]);
  const headY = cam.getWorldPosition(new THREE.Vector3()).y;
  assert.ok(headY > 1.05 && headY < 1.65, 'head stays near standing height: ' + headY);
  // Lift hands to chest height: no support -> body falls until hands touch floor.
  for (let i = 0; i < 120; i++) loco.update(1 / 60, [pose(rig, [-0.3, 1.0, -0.2]), pose(rig, [0.3, 1.0, -0.2])]);
  const y2 = cam.getWorldPosition(new THREE.Vector3()).y;
  assert.ok(y2 < headY - 0.5, 'body sank: ' + y2);
});

test('pushing down and releasing produces a capped jump', () => {
  const { rig, cam, loco } = setup();
  for (let i = 0; i < 30; i++) loco.update(1 / 60, [pose(rig, [-0.3, 0.05, -0.2]), pose(rig, [0.3, 0.05, -0.2])]);
  // Push: hands move down fast relative to head (tracked), body goes up.
  let local = 0.05;
  for (let i = 0; i < 6; i++) { local -= 0.06; loco.update(1 / 60, [pose(rig, [-0.3, local, -0.2]), pose(rig, [0.3, local, -0.2])]); }
  // Release by lifting hands sharply.
  loco.update(1 / 60, [pose(rig, [-0.3, 1.2, -0.2]), pose(rig, [0.3, 1.2, -0.2])]);
  const v = loco.velocity.length();
  assert.ok(v > 1 && v <= LOCO.MAX_JUMP_SPEED + 1e-6, 'jump speed within cap: ' + v);
  assert.ok(loco.velocity.y > 0.5, 'upward');
});

test('violent hand flailing cannot tunnel through walls', () => {
  const { rig, cam, loco } = setup([-14.5, 0, 9]); // near west wall (x=-16)
  for (let f = 0; f < 400; f++) {
    const a = f % 2 ? 0.9 : -0.9;
    loco.update(1 / 72, [pose(rig, [a, 0.05, 0]), pose(rig, [a, 0.05, 0])]);
    loco.velocity.x -= 30; // hostile: keep shoving velocity into the wall
    const h = cam.getWorldPosition(new THREE.Vector3());
    assert.ok(h.x > -16 + 0.1, 'head never passes the wall: ' + h.x);
  }
});

test('frozen players do not move', () => {
  const { rig, cam, loco } = setup();
  loco.frozen = true;
  const p0 = rig.position.clone();
  for (let i = 0; i < 60; i++) loco.update(1 / 60, [pose(rig, [-0.3, -0.5, -0.2]), pose(rig, [0.3, -0.5, -0.2])]);
  assert.equal(rig.position.distanceTo(p0), 0);
});
