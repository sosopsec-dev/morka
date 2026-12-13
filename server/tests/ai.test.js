// AI behaviour: patrol, hearing, chase, losing the target, lobby safety.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, DEFAULT_FX } from '../room.js';

function fakeRoom() {
  const manager = { store: {}, sendProfile() {} };
  const room = new Room(manager, { id: 't', isPublic: true, mode: 'normal' });
  room.send = () => {}; room.broadcast = () => {};
  return room;
}
function fakePlayer(id, head) {
  return { id, accountId: id, account: { level: 1, xp: 0, bolts: 0, achievements: [], stats: {} }, fx: DEFAULT_FX(), state: 'active', form: null, head, body: [head[0], head[1] - 1.5, head[2]], lh: head, rh: head, speed: 0, ws: null };
}
const run = (room, secs) => { for (let i = 0; i < secs * 20; i++) for (const m of room.monsters) m.update(0.05); };

test('crawler patrols its zones and moves', () => {
  const room = fakeRoom(); const c = room.monsters[0];
  const p0 = [...c.pos]; run(room, 20);
  assert.ok(Math.hypot(c.pos[0] - p0[0], c.pos[2] - p0[2]) > 2, 'moved');
  assert.ok(['idle', 'patrol'].includes(c.state));
});

test('mining noise draws the crawler to investigate', () => {
  const room = fakeRoom(); const c = room.monsters[0];
  run(room, 1);
  room.soundEvent([46, -1, -8], 20, 'mining');
  assert.equal(c.state, 'investigate');
});

test('crawler sees, chases and catches an exposed player; ignores lobby', () => {
  const room = fakeRoom(); const c = room.monsters[0]; room.monsters[1].enabled = false;
  let caught = null; room.catchPlayer = (p) => { caught = p.id; };
  const p = fakePlayer('u1', [c.pos[0] + 5, c.pos[1] + 1.4, c.pos[2]]);
  room.players.set('u1', p);
  c.yaw = Math.atan2(5, 0);
  run(room, 2);
  assert.equal(c.state === 'chase' || caught === 'u1', true, 'detected');
  run(room, 6);
  assert.equal(caught, 'u1');
  // Player in lobby safe zone is never targeted.
  const room2 = fakeRoom(); const c2 = room2.monsters[0];
  room2.players.set('u2', fakePlayer('u2', [0, 1.5, 9]));
  run(room2, 10);
  assert.notEqual(c2.state, 'chase');
});

test('brute and crawler differ in speed', () => {
  const room = fakeRoom();
  assert.ok(room.monsters[0].def.runSpeed > room.monsters[1].def.runSpeed);
  assert.ok(room.monsters[0].def.turnRate > room.monsters[1].def.turnRate);
});
