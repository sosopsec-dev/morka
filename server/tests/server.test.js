// Integration tests: real server + real WebSocket clients.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../index.js';
import { config } from '../config.js';
import { PROTOCOL_VERSION } from '../../shared/constants.js';

let srv, url;
before(async () => { srv = await startServer({ port: 0, dbPath: ':memory:', quiet: true }); url = `ws://127.0.0.1:${srv.port}`; });
after(async () => { await srv.close(); });

class Client {
  constructor() { this.msgs = []; this.waiters = []; }
  async connect(token = null, mode = 'normal') {
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => { const m = JSON.parse(d); this.msgs.push(m); this.waiters = this.waiters.filter((w) => !w(m)); });
    this.closed = new Promise((r) => this.ws.on('close', (code) => r(code)));
    await new Promise((r) => this.ws.on('open', r));
    this.send({ t: 'hello', v: PROTOCOL_VERSION, token, mode });
    const w = await this.wait((m) => m.t === 'welcome' || m.t === 'banned');
    if (w.t === 'banned') return w;
    this.id = w.id; this.token = w.token || token; this.role = w.role; this.accountId = w.profile.accountId;
    await this.wait((m) => m.t === 'joined');
    return w;
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  wait(pred, ms = 3000) {
    const found = this.msgs.find(pred); if (found) { this.msgs.splice(this.msgs.indexOf(found), 1); return Promise.resolve(found); }
    return new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('timeout waiting')), ms);
      this.waiters.push((m) => { if (pred(m)) { clearTimeout(to); this.msgs.splice(this.msgs.indexOf(m), 1); res(m); return true; } return false; });
    });
  }
  async admin(a, args = {}) { const req = Math.random(); this.send({ t: 'admin', a, req, ...args }); return this.wait((m) => m.t === 'admin.result' && m.req === req); }
  close() { this.ws.close(); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const playerOf = (c) => srv.manager.sessions.get(c.id);

let owner, alice, bob;
test('accounts are created and players share a public room', async () => {
  owner = new Client(); await owner.connect();
  config.ownerAccountId = owner.accountId;           // owner identity comes from server env only
  const tok = owner.token;
  owner.close(); await owner.closed; await sleep(50);
  owner = new Client(); await owner.connect(tok);
  alice = new Client(); await alice.connect();
  bob = new Client(); await bob.connect();
  assert.equal(playerOf(alice).room, playerOf(bob).room, 'same room');
  assert.equal(alice.role, 'player');
});

test('owner identity: token login gets owner role, others do not', async () => {
  assert.equal(owner.role, 'owner');
  const other = new Client(); await other.connect();
  assert.equal(other.role, 'player');
  other.close();
});

test('normal players are rejected for every owner action', async () => {
  for (const a of ['setScale', 'setFly', 'setNoclip', 'kick', 'ban', 'becomeCrawler', 'setMode', 'lock', 'promoteMod', 'resetLobby', 'log']) {
    const r = await alice.admin(a, { v: 2, target: bob.id, confirm: true });
    assert.equal(r.ok, false, a); assert.equal(r.msg, 'PERMISSION DENIED', a);
  }
  assert.equal(playerOf(alice).fx.scale, 1);
  assert.ok(srv.store.recentLog(50).some((e) => e.result === 'DENIED'), 'denied attempts are logged');
});

test('renaming to OWNER does not grant anything and is filtered', async () => {
  alice.send({ t: 'setName', name: 'OWNER' });
  const t = await alice.wait((m) => m.t === 'toast');
  assert.match(t.text, /NOT ALLOWED/);
  alice.send({ t: 'setName', name: 'ALICE' });
  await sleep(100);
  assert.equal(playerOf(alice).name, 'ALICE');
  assert.equal((await alice.admin('setFly', { v: true })).ok, false);
});

test('owner self powers work and are logged', async () => {
  const r = await owner.admin('setScale', { v: 2 }); assert.equal(r.ok, true);
  const fx = await owner.wait((m) => m.t === 'fx'); assert.equal(fx.fx.scale, 2);
  assert.equal((await owner.admin('setFly', { v: true })).ok, true);
  assert.equal((await owner.admin('setSpeed', { v: 99 })).msg, 'SPEED 4.00X', 'clamped');
  assert.equal((await owner.admin('resetAll')).ok, true);
  assert.equal(playerOf(owner).fx.scale, 1);
  assert.ok(srv.store.recentLog(50).some((e) => e.action === 'setScale' && e.result === 'OK'));
});

test('kick requires confirmation', async () => {
  const c = new Client(); await c.connect();
  const r1 = await owner.admin('kick', { target: c.id });
  assert.equal(r1.needConfirm, true);
  const r2 = await owner.admin('kick', { target: c.id, confirm: true });
  assert.equal(r2.ok, true);
  const k = await c.wait((m) => m.t === 'kicked'); assert.match(k.reason, /KICKED/);
  assert.equal(await c.closed, 4001);
});

test('ban blocks reconnect, unban restores access', async () => {
  const c = new Client(); await c.connect(); const tok = c.token; const acc = c.accountId;
  const r = await owner.admin('ban', { target: c.id, confirm: true }); assert.equal(r.ok, true);
  await c.closed;
  const c2 = new Client(); const w = await c2.connect(tok); assert.equal(w.t, 'banned');
  assert.equal((await owner.admin('unban', { accountId: acc, confirm: true })).ok, true);
  const c3 = new Client(); const w3 = await c3.connect(tok); assert.equal(w3.t, 'welcome'); c3.close();
});

test('moderators get only assigned permissions', async () => {
  assert.equal((await owner.admin('promoteMod', { target: bob.id })).ok, true);
  const role = await bob.wait((m) => m.t === 'role'); assert.equal(role.role, 'mod');
  assert.equal((await bob.admin('warn', { target: alice.id, idx: 0 })).ok, true);
  await alice.wait((m) => m.t === 'warn');
  assert.equal((await bob.admin('kick', { target: alice.id, confirm: true })).msg, 'PERMISSION DENIED');
  assert.equal((await bob.admin('ban', { target: alice.id, confirm: true })).msg, 'PERMISSION DENIED');
  assert.equal((await bob.admin('setScale', { v: 3 })).msg, 'PERMISSION DENIED');
  assert.equal((await bob.admin('promoteMod', { target: bob.id })).msg, 'PERMISSION DENIED');
  assert.equal((await owner.admin('setModPerm', { accountId: bob.accountId, perm: 'kick', v: true })).ok, true);
  const mk = await bob.admin('kick', { target: owner.id, confirm: true });
  assert.equal(mk.msg, 'CANNOT TARGET THE OWNER');
  assert.equal((await bob.admin('mute', { target: alice.id, v: true })).ok, true);
  await alice.wait((m) => m.t === 'vmute' && m.muted);
  assert.equal((await owner.admin('demoteMod', { accountId: bob.accountId })).ok, true);
  const r2 = await bob.wait((m) => m.t === 'role' && m.role === 'player'); assert.ok(r2);
  assert.equal((await bob.admin('warn', { target: alice.id, idx: 0 })).msg, 'PERMISSION DENIED');
});

test('private rooms and join codes', async () => {
  alice.send({ t: 'room.create', mode: 'normal' });
  const j = await alice.wait((m) => m.t === 'joined' && m.room.code);
  assert.equal(j.room.public, false);
  bob.send({ t: 'room.join', code: j.room.code });
  const j2 = await bob.wait((m) => m.t === 'joined'); assert.equal(j2.room.code, j.room.code);
  bob.send({ t: 'room.join', code: 'ZZZZZ' }); const f = await bob.wait((m) => m.t === 'joinFailed'); assert.match(f.reason, /NO ROOM/);
  // owner locks the room -> nobody new can join, owner can.
  owner.send({ t: 'room.join', code: j.room.code }); await owner.wait((m) => m.t === 'joined' && m.room.code === j.room.code);
  assert.equal((await owner.admin('lock', { v: true })).ok, true);
  const c = new Client(); await c.connect(); c.send({ t: 'room.join', code: j.room.code });
  const lf = await c.wait((m) => m.t === 'joinFailed'); assert.equal(lf.reason, 'LOBBY IS LOCKED'); c.close();
  assert.equal((await owner.admin('lock', { v: false })).ok, true);
});

test('server rejects speed hacks and wall clipping', async () => {
  const p = playerOf(alice);
  p.allowUntil = 0;
  const h = [...p.head];
  const pose = (head) => ({ t: 'pose', h: [...head, 0, 0, 0, 1], l: [head[0] - 0.3, head[1] - 0.5, head[2], 0, 0, 0, 1], r: [head[0] + 0.3, head[1] - 0.5, head[2], 0, 0, 0, 1], b: [head[0], head[1] - 1.5, head[2]], g: [0, 0, 0, 0] });
  alice.send(pose([h[0] + 40, h[1], h[2]]));
  const c = await alice.wait((m) => m.t === 'correct'); assert.equal(c.reason, 'speed');
  await sleep(450); p.allowUntil = 0;
  alice.send(pose([-16.5, 1.5, 8])); // inside the west wall, next to spawn area
  const c2 = await alice.wait((m) => m.t === 'correct'); assert.ok(['solid', 'speed'].includes(c2.reason));
});

test('owner monster transformation is replicated; catching follows rules', async () => {
  assert.equal((await owner.admin('becomeBrute')).ok, true);
  const info = await alice.wait((m) => (m.t === 'pinfo' || m.t === 'pjoin') && m.info.id === owner.id && m.info.form === 'brute');
  assert.equal(info.info.form, 'brute');
  // Catch attempt while target is in the lobby safe zone: ignored.
  const op = playerOf(owner), ap = playerOf(alice);
  op.lh = [...ap.head]; op.rh = [...ap.head]; op.head = [ap.head[0] + 1, ap.head[1], ap.head[2]];
  owner.send({ t: 'catch', target: alice.id }); await sleep(150);
  assert.ok(!alice.msgs.some((m) => m.t === 'caught'));
  // Out of the lobby: catch works.
  ap.head = [0, 1.5, -36]; op.head = [1, 1.5, -36]; op.lh = [...ap.head]; op.rh = [...ap.head];
  owner.send({ t: 'catch', target: alice.id });
  const caught = await alice.wait((m) => m.t === 'caught'); assert.equal(caught.by, 'THE BRUTE');
  // A normal player cannot transform or catch.
  alice.send({ t: 'catch', target: owner.id }); await sleep(100);
  assert.equal((await alice.admin('becomeShifter')).msg, 'PERMISSION DENIED');
  assert.equal((await owner.admin('returnToPlayer')).ok, true);
});

test('Be the Monster round lifecycle', async () => {
  assert.equal((await owner.admin('setMode', { mode: 'btm' })).ok, true);
  assert.equal((await owner.admin('forceMonster', { target: bob.id })).ok, true);
  const r = await owner.admin('startRound'); assert.equal(r.ok, true, r.msg);
  const ra = await bob.wait((m) => m.t === 'roleAssign'); assert.equal(ra.monster, true);
  const room = playerOf(owner).room;
  assert.equal(room.round.phase, 'prep');
  room.round.endsAt = Date.now() - 1; await sleep(120);
  assert.equal(room.round.phase, 'active');
  // Bob (the Shifter) tags Alice.
  const bp = playerOf(bob), ap = playerOf(alice);
  ap.state = 'active'; ap.invulnUntil = 0; ap.head = [0, 1.5, -36]; bp.head = [0.8, 1.6, -36]; bp.rh = [...ap.head];
  bob.send({ t: 'catch', target: alice.id });
  await alice.wait((m) => m.t === 'caught' && m.spectate === true);
  assert.ok(room.round.caught.includes(alice.id));
  // Owner is still a survivor; end round manually.
  assert.equal((await owner.admin('endRound')).ok, true);
  assert.equal(room.round.phase, 'results');
  assert.equal((await owner.admin('setMode', { mode: 'normal' })).ok, true);
});

test('mining, grabbing and economy are server validated', async () => {
  const ap = playerOf(alice); const room = ap.room;
  const pick = [...room.objects.values()].find((o) => o.type === 'pickaxe' && !o.holder);
  ap.state = 'active'; ap.rh = [...pick.pos];
  alice.send({ t: 'grab', o: pick.id, hand: 'r' });
  await alice.wait((m) => m.t === 'grab' && m.o === pick.id);
  // Too far from deposit: no damage.
  const dep = [...room.deposits.values()][0]; const hp0 = dep.hp;
  alice.send({ t: 'mine', d: dep.id, s: 4 }); await sleep(100);
  assert.equal(dep.hp, hp0);
  // Move tool next to the deposit (as if the player walked there).
  pick.pos = [dep.pos[0], dep.pos[1] + 0.2, dep.pos[2]];
  for (let i = 0; i < 12 && dep.alive; i++) { alice.send({ t: 'mine', d: dep.id, s: 4 }); await sleep(300); }
  assert.ok(dep.hp < hp0, 'deposit damaged');
  assert.ok([...room.objects.values()].some((o) => o.type === 'ore'), 'ore spawned');
  // Buying without bolts fails; with bolts succeeds.
  alice.send({ t: 'shop.buy', item: 'crown' }); const t1 = await alice.wait((m) => m.t === 'toast'); assert.match(t1.text, /LEVEL|BOLTS/);
  ap.account.bolts = 100; alice.send({ t: 'shop.buy', item: 'hardhat' }); await alice.wait((m) => m.t === 'purchased');
  assert.ok(ap.account.owned.includes('hardhat')); assert.equal(ap.account.bolts, 40);
  alice.send({ t: 'customize', color: 'javascript:alert(1)' }); const t2 = await alice.wait((m) => m.t === 'toast'); assert.equal(t2.text, 'INVALID COLOR');
});

test('cleanup', async () => { for (const c of [owner, alice, bob]) c.close(); await sleep(50); });
