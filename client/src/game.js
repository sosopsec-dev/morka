// MORKA client: wires rendering, WebXR, locomotion, networking, UI and audio together.
import * as THREE from 'three';
import { getFacility } from '../../shared/map.js';
import { MONSTERS, CLIENT_SEND_RATE } from '../../shared/constants.js';
import { COSMETIC_BY_ID } from '../../shared/cosmetics.js';
import { buildFacility } from './world/facility.js';
import { tex } from './world/textures.js';
import { makeFPHand, GorillaModel } from './models/gorilla.js';
import { makeFPMonsterHand } from './models/monsters.js';
import { Input } from './systems/input.js';
import { Locomotion } from './systems/locomotion.js';
import { Remote } from './systems/remote.js';
import { Interaction } from './systems/interaction.js';
import { WorldFx } from './systems/worldfx.js';
import { Spectator } from './systems/spectator.js';
import { Net } from './net/net.js';
import { Voice } from './net/voice.js';
import { AudioEngine } from './audio/audio.js';
import { UIManager } from './ui/uimanager.js';
import { HUD } from './ui/hud.js';
import { MainMenu, Mirror } from './ui/mainmenu.js';
import { AdminMenus } from './ui/adminmenu.js';
import { Tablet } from './ui/tablet.js';

const SETTINGS_KEY = 'morka.settings';
const DEFAULT_SETTINGS = {
  master: 0.9, music: 0.35, sfx: 0.9, voice: 1, voiceOn: true, micOn: true, pushToTalk: false, globalMute: false,
  moveSens: 1, moveBoost: 1.35, handSens: 1, height: 170, handOffset: 0, reachCal: 1,
  snapTurn: true, snapAngle: 45, vignette: false, haptics: true, hapticStrength: 0.8,
  quality: 1, brightness: 1, showFps: false, subtitles: true, uiScale: 1, uiDist: 0.75, reduceFlash: false, leftHanded: false,
};
const MONSTER_SUBS = {
  crawler: { idle: '[SKITTERING NEARBY]', alert: '[SHRILL SCREECH]', chase: '[RAPID CLICKING]', curious: '[SOMETHING SNIFFS]', lost: '[CLICKING FADES]' },
  brute: { idle: '[HEAVY BREATHING]', alert: '[DEEP ROAR]', chase: '[POUNDING FOOTSTEPS]', curious: '[LOW GROWL]', lost: '[FRUSTRATED SNORT]' },
  shifter: { idle: '[WARBLING CHITTER]', alert: '[GLASSY SHRIEK]', chase: '[BONES CLATTERING]', curious: '[CHITTERING]', lost: '[CHITTER FADES]' },
};

export function boot() { const g = new Game(); window.__morka = g; g.init(); }

class Game {
  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* corrupt */ }
    this.profile = { name: '', level: 1, xp: 0, bolts: 0, color: '#2b2b30', owned: [], equipped: {}, achievements: [] };
    this.role = 'player'; this.perms = null; this.myId = null;
    this.room = null; this.roster = []; this.tasks = []; this.fac = null; this.round = null;
    this.fx = { scale: 1, speedMul: 1, fly: false, flySpeed: 6, noclip: false, invisible: false, selfFrozen: false, gravity: 1, jumpBoost: 1 };
    this.form = null; this.formScale = 1; this.monsterCfg = { speed: 1, size: 1, abilities: true };
    this.ownerVisuals = { names: false, outlines: false, playerList: false, coords: false, fps: false, debug: false };
    this.localMutes = new Set(); this.blocked = new Set();
    this.frozen = false; this.time = 0; this.dt = 0.016; this.fps = 0; this.sendAcc = 0;
    this.headWorld = new THREE.Vector3();
    this.isRoundMonster = false; this.state = 'active';
  }

  can(perm) { return this.role === 'owner' || (this.role === 'mod' && !!this.perms && !!this.perms[perm]); }
  isOwnerLike() { return this.role === 'owner'; }
  get scale() { return this.rig.scale.x; }
  canSpectateAsPlayer() { return this.state === 'spectating' || this.can('spectate'); }
  trySpectate(id) {
    if (this.state === 'spectating') return this.spectator.start('player', id);
    this.net.admin('spectate', { target: id }).then((r) => { if (r.ok) this.spectator.start('player', id); else this.hud.toast(r.msg, '#ff8a7a'); });
  }

  // ================================================================== setup
  init() {
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.LinearToneMapping;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local-floor');
    document.body.appendChild(renderer.domElement);
    addEventListener('resize', () => { if (!renderer.xr.isPresenting) { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); } });

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040405);
    scene.fog = new THREE.FogExp2(0x060607, 0.03);
    this.camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.02, 220);
    this.camera.position.set(0, 1.6, 0);
    this.rig = new THREE.Group(); this.rig.name = 'rig'; this.rig.add(this.camera); scene.add(this.rig);

    // World.
    this.F = getFacility();
    const fac = this.facility = buildFacility(this.F);
    scene.add(fac.group);
    // Dynamic lighting for characters (world uses baked vertex light).
    scene.add(new THREE.HemisphereLight(0x8c8c9c, 0x1a1a1e, 1.25));
    this.pool = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffffff, 0, 14, 2); scene.add(l); return l; });
    this.poolTimer = 0;

    this.audio = new AudioEngine();
    this.net = new Net();
    this.input = new Input(renderer, this.rig, this.camera);
    this.loco = new Locomotion(this.F.world, this.rig, this.camera);
    this.remote = new Remote(this);
    this.worldfx = new WorldFx(this, fac);
    this.interaction = new Interaction(this);
    this.spectator = new Spectator(this);
    this.voice = new Voice(this);
    // UI.
    this.hud = new HUD(this); this.hud.attach(this.camera);
    this.ui = new UIManager(this);
    this.mainMenu = new MainMenu(this, fac.dyn.boards);
    this.mirror = new Mirror(this, fac.dyn.mirror, GorillaModel);
    this.admin = new AdminMenus(this); scene.add(this.admin.group);
    this.tablet = new Tablet(this); scene.add(this.tablet.group);
    this.ui.addSource(() => this.mainMenu.panels());
    this.ui.addSource(() => this.admin.group.visible ? this.admin.panels().filter((p) => p.mesh.visible) : []);
    this.ui.addSource(() => this.tablet.group.visible ? this.tablet.panels() : []);
    // Wrist button (owner/mod menu) on the left forearm.
    this.wristBtn = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.04), new THREE.MeshBasicMaterial({ color: 0xd8a818 }));
    this.wristBtn.visible = false; scene.add(this.wristBtn);
    this.buildHands();
    this.applySettings(false);
    this.netHandlers();
    this.loco.teleport(this.F.spawns.lobby[0], 0);
    this.setupOverlay();
    this.net.connect();
    this.clock = new THREE.Clock();
    this.fpsAcc = 0; this.fpsFrames = 0;
    renderer.setAnimationLoop((t, frame) => this.frame(frame));
  }

  buildHands() {
    if (this.fpHands) for (const h of this.fpHands) this.scene.remove(h.group);
    this.fpHands = [-1, 1].map((side) => this.form ? makeFPMonsterHand(this.form, side) : makeFPHand(side, this.profile.color || '#2b2b30'));
    for (const h of this.fpHands) this.scene.add(h.group);
  }

  applySettings(persist) {
    const S = this.settings;
    this.audio.setVolumes({ master: S.master, music: S.music, sfx: S.sfx, voice: S.voice });
    const heightScale = THREE.MathUtils.clamp(1.72 / (S.height / 100), 0.8, 1.25);
    this.loco.settings.armScale = heightScale * S.reachCal * S.handSens;
    this.loco.settings.jumpMul = S.moveSens;
    this.loco.settings.boost = S.moveBoost ?? 1.35;
    this.loco.settings.handOffset = S.handOffset / 100;
    this.renderer.toneMappingExposure = S.brightness;
    this.scene.fog.density = [0.045, 0.03, 0.024][S.quality] ?? 0.03;
    this.camera.far = [90, 160, 220][S.quality] ?? 160; this.camera.updateProjectionMatrix();
    if (!this.settings.haptics) this.settings.hapticStrength = 0;
    if (this.voice) { if (this.audio.ready && this.iceServers) this.voice.start(this.iceServers); this.voice.applyGains(); this.voice.updateTrack(); }
    if (persist) {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(S)); } catch { /* storage blocked */ }
      this.net.send({ t: 'settings', s: S });
    }
    this.mainMenu?.board.invalidate();
  }
  calibrateHeight() {
    const h = this.camera.position.y;
    if (!this.renderer.xr.isPresenting || h < 0.9 || h > 2.3) return 'STAND UP STRAIGHT IN VR, THEN PRESS';
    this.settings.height = Math.round(h * 100 + 10); this.applySettings(true);
    return 'HEIGHT SET TO ' + this.settings.height + ' CM';
  }
  calibrateReach() {
    const head = this.camera.getWorldPosition(new THREE.Vector3()); const p = new THREE.Vector3(), q = new THREE.Quaternion();
    let reach = 0;
    for (const h of [this.input.left, this.input.right]) if (this.input.gripPose(h, p, q)) reach = Math.max(reach, p.distanceTo(head) / this.scale);
    if (reach < 0.4) return 'HOLD BOTH ARMS OUT, THEN PRESS';
    this.settings.reachCal = THREE.MathUtils.clamp(0.75 / reach, 0.8, 1.3); this.applySettings(true);
    return 'REACH CALIBRATED (' + this.settings.reachCal.toFixed(2) + 'X)';
  }
  toggleLocalMute(id) { if (this.localMutes.has(id)) this.localMutes.delete(id); else this.localMutes.add(id); this.voice.applyGains(); this.tablet.panel.invalidate(); }
  toggleBlock(id) { if (this.blocked.has(id)) this.blocked.delete(id); else this.blocked.add(id); this.voice.applyGains(); this.remote.refreshVisibility(); this.tablet.panel.invalidate(); }
  onVisualsChanged() { this.remote.refreshVisibility(); }

  updateRigScale() {
    const base = this.form ? (MONSTERS[this.form].viewScale || 1) * this.formScale : 1;
    const s = this.fx.scale * base;
    if (Math.abs(this.rig.scale.x - s) > 1e-4) {
      const head = this.camera.getWorldPosition(new THREE.Vector3());
      const floorY = this.rig.position.y;
      this.rig.scale.setScalar(s); this.rig.updateMatrixWorld(true);
      const nh = this.camera.getWorldPosition(new THREE.Vector3());
      this.rig.position.x += head.x - nh.x; this.rig.position.z += head.z - nh.z; this.rig.position.y = floorY;
      this.rig.updateMatrixWorld(true);
      this.loco.reset();
    }
    this.loco.form = this.form ? { armScale: MONSTERS[this.form].armScale, speedScale: MONSTERS[this.form].speedScale * (this.role === 'owner' ? this.monsterCfg.speed : 1) } : { armScale: 1, speedScale: 1 };
  }

  useAbility() {
    if (!this.form) return;
    this.net.send({ t: 'ability' });
  }

  // ================================================================== overlay (2D page)
  setupOverlay() {
    const btn = document.getElementById('enterVR'), status = document.getElementById('status'), err = document.getElementById('err');
    const openTab = document.getElementById('openTab'), desk = document.getElementById('desktop');
    this.net.on('status', (m) => { status.textContent = m.text; status.style.color = m.error ? '#ff6a5a' : '#d8a818'; });
    const inIframe = window.top !== window.self;
    const showOpenTab = (why) => { openTab.style.display = ''; err.textContent = why; openTab.onclick = () => window.open(location.href, '_blank'); };
    if (!navigator.xr) {
      btn.textContent = 'VR NOT AVAILABLE'; btn.disabled = true;
      err.textContent = window.isSecureContext ? 'THIS BROWSER HAS NO WEBXR. USE THE META QUEST BROWSER.' : 'WEBXR NEEDS HTTPS.';
      if (inIframe) showOpenTab('IF YOU ARE ON QUEST, OPEN THE GAME IN A FULL WINDOW.');
    } else {
      navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
        btn.disabled = !ok; btn.textContent = ok ? 'ENTER VR' : 'VR NOT SUPPORTED HERE';
        if (!ok && inIframe) showOpenTab('VR IS BLOCKED INSIDE THIS EMBED. OPEN IN A FULL WINDOW.');
      }).catch(() => { btn.textContent = 'VR BLOCKED'; if (inIframe) showOpenTab('VR IS BLOCKED INSIDE THIS EMBED. OPEN IN A FULL WINDOW.'); });
    }
    btn.onclick = () => this.enterVR().catch((e) => { err.textContent = 'COULD NOT START VR: ' + e.message; if (inIframe) showOpenTab('TRY OPENING IN A FULL WINDOW.'); });
    desk.onclick = () => {
      this.audio.init(); if (this.iceServers) this.voice.start(this.iceServers);
      document.getElementById('overlay').classList.add('hidden');
      document.getElementById('desktopHud').style.display = 'block';
      this.input.enableDesktop(this.renderer.domElement);
    };
  }
  async enterVR() {
    this.audio.init();
    const fb = [0.85, 1.0, 1.2][this.settings.quality] ?? 1;
    this.renderer.xr.setFramebufferScaleFactor(fb);
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
    await this.renderer.xr.setSession(session);
    try { this.renderer.xr.setFoveation(1); } catch { /* not supported */ }
    document.getElementById('overlay').classList.add('hidden');
    if (this.iceServers) this.voice.start(this.iceServers);
    session.addEventListener('end', () => { document.getElementById('overlay').classList.remove('hidden'); });
    this.loco.reset();
  }
  fatal(text) {
    const o = document.getElementById('overlay'); o.classList.remove('hidden');
    document.getElementById('err').textContent = text;
    const s = this.renderer.xr.getSession(); if (s) s.end();
  }

  // ================================================================== networking
  netHandlers() {
    const N = this.net, H = this.hud;
    N.on('welcome', (m) => {
      this.myId = m.id; this.role = m.role; this.perms = m.perms; this.iceServers = m.ice;
      this.setProfile(m.profile);
      if (m.profile.settings && Object.keys(m.profile.settings).length) { Object.assign(this.settings, m.profile.settings); this.applySettings(false); }
      if (this.audio.ready) this.voice.start(m.ice);
      document.getElementById('status').textContent = 'CONNECTED' + (m.role === 'owner' ? ' - OWNER' : m.role === 'mod' ? ' - MODERATOR' : '');
      this.admin.invalidate();
    });
    N.on('role', (m) => { this.role = m.role; this.perms = m.perms; H.toast(m.role === 'mod' ? 'YOU ARE NOW A MODERATOR' : m.role === 'player' ? 'MODERATOR ROLE REMOVED' : 'OWNER', '#d8a818'); if (!this.admin.available()) this.admin.open(false); this.admin.invalidate(); this.remote.refreshVisibility(); });
    N.on('profile', (m) => this.setProfile(m.profile));
    N.on('joined', (m) => {
      this.room = m.room; this.tasks = m.tasks; this.fac = m.fac; this.round = m.round;
      for (const id of [...this.remote.players.keys()]) this.remote.removePlayer(id);
      for (const p of m.players) this.remote.addOrUpdatePlayer(p);
      this.remote.setObjects(m.objects);
      for (const d of m.deposits) this.worldfx.depositUpdate(d);
      this.worldfx.setState(m.fac);
      this.interaction.held = [null, null];
      this.fx = m.fx; this.loco.fx = this.fx; this.form = m.form || null; this.formScale = m.formScale || 1; this.state = m.state;
      this.buildHands(); this.updateRigScale();
      this.loco.teleport(m.spawn, 0);
      this.spectator.stop();
      H.say(m.room.code ? 'PRIVATE ROOM ' + m.room.code : (m.room.mode === 'btm' ? 'BE THE MONSTER' : 'NORMAL MODE') + ' - PUBLIC ROOM');
      this.mainMenu.invalidate(); this.admin.invalidate();
    });
    N.on('pjoin', (m) => { this.remote.addOrUpdatePlayer(m.info); });
    N.on('pinfo', (m) => { this.remote.addOrUpdatePlayer(m.info); });
    N.on('pleave', (m) => { this.remote.removePlayer(m.id); this.voice.close(m.id); if (this.spectator.target === m.id) this.spectator.stop(); });
    N.on('roster', (m) => {
      this.roster = m.list; const me = m.list.find((p) => p.id === this.myId);
      if (me) { this.state = me.state; }
      this.voice.sync(); this.admin.invalidate(); this.tablet.panel.invalidate(); this.mainMenu.board.invalidate();
    });
    N.on('room', (m) => { this.room = m.room; this.admin.invalidate(); this.mainMenu.invalidate(); });
    N.on('s', (m) => this.remote.onSnapshot(m));
    N.on('grab', (m) => { const o = this.remote.objects.get(m.o); if (o && m.by !== this.myId) { o.holder = m.by; this.interaction.forceRelease(m.o); } });
    N.on('release', (m) => { const o = this.remote.objects.get(m.o); if (o) o.holder = null; });
    N.on('grabDenied', (m) => this.interaction.denied(m.o));
    N.on('forceRelease', (m) => this.interaction.forceRelease(m.o));
    N.on('ospawn', (m) => this.remote.addObject(m.obj));
    N.on('odel', (m) => { this.interaction.forceRelease(m.o); this.remote.removeObject(m.o); });
    N.on('dep', (m) => { this.worldfx.depositUpdate(m.by === this.myId ? { ...m, hit: 0 } : m); if (m.hit && m.by !== this.myId) { const d = this.worldfx.deposits.get(m.id); if (d) this.audio.mine(new THREE.Vector3(...d.def.pos), d.def.type); } });
    N.on('fac', (m) => { this.fac = m.fac; this.worldfx.setState(m.fac); this.mainMenu.tasks.invalidate(); });
    N.on('tasks', (m) => { this.tasks = m.tasks; this.mainMenu.tasks.invalidate(); });
    N.on('round', (m) => {
      const prev = this.round?.phase; this.round = m.round;
      this.isRoundMonster = m.round.monsterId === this.myId && (m.round.phase === 'prep' || m.round.phase === 'active');
      if (prev !== m.round.phase) {
        if (m.round.phase === 'active') H.bigMessage(this.isRoundMonster ? 'HUNT!' : 'RUN!', 2500, '#ff6a5a');
        if (m.round.phase === 'results') H.bigMessage(m.round.winner === 'monster' ? 'THE MONSTER WINS' : m.round.winner === 'survivors' ? 'SURVIVORS WIN' : 'ROUND OVER', 5000, '#d8a818');
        if (m.round.phase === 'waiting') this.spectator.stop();
      }
      this.mainMenu.invalidate(); this.admin.invalidate();
    });
    N.on('roleAssign', (m) => H.bigMessage(m.monster ? 'YOU ARE ' + MONSTERS[m.kind].label : 'SURVIVE - FIND THE 3 BEACONS', 5000, m.monster ? '#c890ff' : '#fff'));
    N.on('reward', (m) => { H.toast('+' + m.xp + ' XP' + (m.bolts ? '  +' + m.bolts + ' BOLTS' : '') + '  ' + m.reason, '#d8a818'); this.audio.reward(); });
    N.on('levelup', (m) => { H.bigMessage('LEVEL ' + m.level + '!', 3500, '#d8a818'); this.audio.levelUp(); });
    N.on('achievement', (m) => { H.toast('ACHIEVEMENT: ' + m.label + ' +' + m.bolts + ' BOLTS', '#9aff9a', 5000); this.audio.reward(); });
    N.on('caught', (m) => {
      this.audio.caught(); H.bigMessage('CAUGHT BY ' + m.by, 3000, '#ff6a5a'); H.fadeTarget = 1; setTimeout(() => { H.fadeTarget = 0; }, 1500);
      this.interaction.releaseAll();
      if (m.spectate) { this.state = 'spectating'; setTimeout(() => this.spectator.cycle(1), 1600); }
    });
    N.on('escaped', () => { H.bigMessage('YOU ESCAPED!', 4000, '#9aff9a'); this.state = 'spectating'; setTimeout(() => this.spectator.cycle(1), 1500); });
    N.on('teleport', (m) => { this.interaction.releaseAll(); this.spectator.mode && this.spectator.stop(); this.loco.teleport(m.pos, m.yaw ?? null); });
    N.on('correct', (m) => { this.loco.teleport(m.pos); });
    N.on('fx', (m) => {
      if (m.fx) { this.fx = m.fx; this.loco.fx = this.fx; this.updateRigScale(); this.admin.invalidate(); }
      else if (m.k === 'caught') { /* visual cue at position handled by sound */ }
    });
    N.on('form', (m) => { this.form = m.form; this.formScale = m.formScale || 1; this.interaction.releaseAll(); this.buildHands(); this.updateRigScale(); this.admin.invalidate(); });
    N.on('monsterCfg', (m) => { if (m.speed !== undefined) { this.monsterCfg.speed = m.speed; this.updateRigScale(); } if (m.abilities !== undefined) this.monsterCfg.abilities = m.abilities; this.admin.invalidate(); });
    N.on('frozen', (m) => { this.frozen = m.v; this.loco.frozen = m.v; H.toast(m.v ? 'YOU WERE FROZEN' : 'YOU CAN MOVE AGAIN', '#8ad8ff'); });
    N.on('push', (m) => this.loco.push(m.v));
    N.on('warn', (m) => { H.showWarning(m.text, m.from); this.audio.ui('deny'); });
    N.on('kicked', (m) => this.fatal(m.reason));
    N.on('banned', (m) => this.fatal('YOU ARE BANNED' + (m.until ? ' UNTIL ' + new Date(m.until).toLocaleString() : '') + (m.reason ? ' - ' + m.reason : '')));
    N.on('fatal', (m) => this.fatal(m.reason));
    N.on('toast', (m) => { H.toast(m.text); this.mainMenu.say(m.text); });
    N.on('announce', (m) => H.say(m.text));
    N.on('joinFailed', (m) => { H.toast(m.reason, '#ff8a7a'); this.mainMenu.say(m.reason); });
    N.on('purchased', (m) => { H.toast('PURCHASED ' + (COSMETIC_BY_ID[m.item]?.name || m.item), '#9aff9a'); this.audio.reward(); });
    N.on('abilityOk', (m) => {
      if (m.kind === 'crawler') { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion())); f.y = 0.25; this.loco.push(f.normalize().multiplyScalar(7).toArray()); }
      H.toast('ABILITY USED', '#c890ff');
    });
    N.on('msfx', (m) => {
      const mon = this.remote.monsters.get(m.id); if (!mon) return;
      this.audio.monsterEvent(m.id, mon.kind, m.k);
      if (mon.pos && mon.pos.distanceTo(this.headWorld) < 22) H.subtitle(MONSTER_SUBS[mon.kind][m.k] || '[MONSTER NEARBY]');
    });
    N.on('pfx', (m) => {
      const p = this.remote.players.get(m.id); const kind = m.kind || p?.info.form;
      if (!kind) return;
      const pos = p?.lastHead || this.headWorld;
      this.audio.monsterVoice({ id: 'p:' + m.id, kind }); const v = this.audio.monsterVoices.get('p:' + m.id); if (v) this.audio.place(v.panner, pos);
      this.audio.monsterEvent('p:' + m.id, kind, m.k);
      if (pos.distanceTo(this.headWorld) < 25) H.subtitle(m.k === 'roar' ? '[' + MONSTERS[kind].label + ' ROARS]' : m.k === 'transform' ? '[SOMETHING CHANGED SHAPE]' : MONSTER_SUBS[kind].alert);
    });
    N.on('sfx', (m) => {
      const pos = new THREE.Vector3(...m.pos);
      if (m.k === 'impact') this.audio.impact(m.o, m.v, pos); else this.audio.machine(m.k, pos);
      if (m.k === 'doorSmash' && pos.distanceTo(this.headWorld) < 30) H.subtitle('[METAL DOOR SMASHED]');
    });
    N.on('disconnected', () => { this.hud.toast('DISCONNECTED - RECONNECTING...', '#ff8a7a'); });
  }
  setProfile(p) {
    const colorChanged = p.color !== this.profile.color;
    this.profile = p;
    if (colorChanged && this.fpHands) for (const h of this.fpHands) h.setColor && h.setColor(p.color);
    this.mirror.refresh(); this.mainMenu.invalidate(); this.tablet.panel.invalidate();
  }

  // ================================================================== frame
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta()); this.dt = dt; this.time += dt;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc >= 0.5) { this.fps = Math.round(this.fpsFrames / this.fpsAcc); this.fpsAcc = 0; this.fpsFrames = 0; }
    const I = this.input; I.update();
    if (I.desktop && !this.renderer.xr.isPresenting) this.desktopControls(dt);

    // Raw hand poses (world).
    const raw = [I.left, I.right].map((h) => { const pos = new THREE.Vector3(), quat = new THREE.Quaternion(); if (!I.gripPose(h, pos, quat)) { const head = this.camera.getWorldPosition(new THREE.Vector3()); pos.copy(head).add(new THREE.Vector3(h === I.left ? -0.25 : 0.25, -0.5, -0.2)); } return { pos, quat }; });

    // Menus.
    if (I.left.pressed.b && this.admin.available()) this.admin.open();
    if (I.right.pressed.b) { if (this.spectator.mode && this.state !== 'spectating') this.spectator.stop(); else this.tablet.open(); }
    if (this.state === 'spectating' && I.right.pressed.stickClick) this.spectator.cycle(1);
    // Snap turn.
    if (this.settings.snapTurn && !this.spectator.mode) {
      const a = THREE.MathUtils.degToRad(this.settings.snapAngle);
      if (I.right.pressed.stickRight) this.loco.rotateAroundHead(-a);
      if (I.right.pressed.stickLeft) this.loco.rotateAroundHead(a);
    }
    // Locomotion (or spectator camera).
    let out;
    if (this.spectator.mode) { this.spectator.update(dt); out = { hands: raw.map((r) => ({ pos: r.pos, quat: r.quat })), colliding: [false, false], events: [] }; }
    else if (I.desktop && !this.renderer.xr.isPresenting) { out = { hands: raw.map((r) => ({ pos: r.pos, quat: r.quat })), colliding: [false, false], events: [] }; }
    else {
      let fly = null;
      if (this.fx.fly && this.role === 'owner') {
        const o = new THREE.Vector3(), d = new THREE.Vector3();
        if (I.rayPose(I.right, o, d)) fly = { active: I.right.trigger > 0.5 && !this.ui.blocking, dir: d };
      }
      out = this.loco.update(dt, raw, fly);
    }
    this.locoOut = out;
    for (const e of out.events) {
      if (e.speed > 0.4) { this.audio.tap(e.mat, e.speed, e.pos); I.haptic(e.hand === 0 ? I.left : I.right, Math.min(1, 0.15 + e.speed * 0.12) * this.settings.hapticStrength, 25); }
    }
    // First-person hands at the virtual (collision-resolved) positions.
    for (let i = 0; i < 2; i++) {
      const h = this.fpHands[i], vh = out.hands[i], src = i === 0 ? I.left : I.right;
      h.group.position.copy(vh.pos); h.group.quaternion.copy(vh.quat); h.group.scale.setScalar(this.scale);
      h.group.visible = (src.connected || I.desktop) && !this.spectator.mode;
      h.curl(src.squeeze, src.trigger);
    }
    this.camera.updateMatrixWorld(true);
    const head = this.camera.getWorldPosition(this.headWorld);
    const headQ = this.camera.getWorldQuaternion(new THREE.Quaternion());
    // Wrist button for the admin menu.
    if (this.admin.available()) {
      const lh = out.hands[this.admin.menuHand === 'right' ? 1 : 0];
      this.wristBtn.visible = true;
      this.wristBtn.position.copy(lh.pos).add(new THREE.Vector3(0, 0.03, 0.12).applyQuaternion(lh.quat).multiplyScalar(this.scale));
      this.wristBtn.quaternion.copy(lh.quat); this.wristBtn.scale.setScalar(this.scale);
      const other = out.hands[this.admin.menuHand === 'right' ? 0 : 1];
      const tip = other.pos.clone().add(new THREE.Vector3(0, 0, -0.1 * this.scale).applyQuaternion(other.quat));
      const near = tip.distanceTo(this.wristBtn.position) < 0.035 * this.scale;
      if (near && !this._wristNear) this.admin.open();
      this._wristNear = near;
    } else this.wristBtn.visible = false;

    this.ui.update(I, out.hands); this.uiBlocking = this.ui.blocking;
    if (!this.spectator.mode) this.interaction.update(dt, out.hands);
    this.voice.setPushToTalk(I.left.a);
    if (this.form && I.right.pressed.a) this.useAbility();

    this.remote.update(dt);
    this.worldfx.update(dt);
    this.mirror.update(dt);
    this.mainMenu.update();
    this.admin.update(dt, out.hands[this.admin.menuHand === 'right' ? 1 : 0], head);
    this.tablet.update(dt, out.hands[0], head);
    this.hud.update(dt);
    this.voice.update(this.remote.heads);
    this.audio.setListener(head, headQ);
    this.updateLightPool(dt, head);
    for (const parts of Object.values(this.mirror.model.cosmetics || {})) void parts;

    // Upload pose.
    this.sendAcc += dt;
    if (this.sendAcc >= 1 / CLIENT_SEND_RATE && this.net.welcomed && !this.spectator.mode) {
      this.sendAcc = 0;
      const pack = (p, q) => [p.x, p.y, p.z, q.x, q.y, q.z, q.w].map((v) => Math.round(v * 1000) / 1000);
      this.net.send({
        t: 'pose', h: pack(head, headQ), l: pack(out.hands[0].pos, out.hands[0].quat), r: pack(out.hands[1].pos, out.hands[1].quat),
        g: [I.left.squeeze, I.left.trigger, I.right.squeeze, I.right.trigger].map((v) => Math.round(v * 100) / 100),
        b: [head.x, head.y - 1.2 * this.scale, head.z].map((v) => Math.round(v * 1000) / 1000),
        v: this.voice.talking ? 1 : 0, ho: this.interaction.heldPoses(),
      });
    }
    this.renderer.render(this.scene, this.camera);
  }

  updateLightPool(dt, head) {
    this.poolTimer -= dt; if (this.poolTimer > 0) return; this.poolTimer = 0.3;
    const lights = this.F.lights.map((L) => ({ L, d: (L.pos[0] - head.x) ** 2 + (L.pos[1] - head.y) ** 2 + (L.pos[2] - head.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, 3);
    const powered = this.fac ? this.fac.power : true;
    this.pool.forEach((pl, i) => {
      const e = lights[i]; if (!e) { pl.intensity = 0; return; }
      const off = !powered && e.L.kind === 'lamp' && !['mining', 'tunnel', 'lobby'].includes(this.F.zoneAt(e.L.pos[0], e.L.pos[2]));
      pl.position.set(...e.L.pos); pl.color.setHex(e.L.color); pl.distance = e.L.range * 1.2; pl.intensity = off ? 0 : e.L.intensity * 22;
    });
  }

  desktopControls(dt) {
    const I = this.input, k = I.keys;
    this.camera.rotation.set(I.mouse.pitch, I.mouse.yaw, 0, 'YXZ');
    const f = new THREE.Vector3(-Math.sin(I.mouse.yaw), 0, -Math.cos(I.mouse.yaw)), r = new THREE.Vector3(-f.z, 0, f.x);
    const v = new THREE.Vector3();
    if (k.has('KeyW')) v.add(f); if (k.has('KeyS')) v.sub(f); if (k.has('KeyD')) v.add(r); if (k.has('KeyA')) v.sub(r);
    if (v.lengthSq()) {
      // Dev-only preview movement (not available in VR). Collides with walls like the head sphere.
      const head = this.camera.getWorldPosition(new THREE.Vector3());
      const res = this.F.world.move(head.toArray(), v.normalize().multiplyScalar(dt * 4 * this.scale).toArray(), 0.25 * this.scale, 3);
      this.rig.position.x += res.pos[0] - head.x; this.rig.position.z += res.pos[2] - head.z;
    }
    const fl = this.F.floorAt(this.rig.position.x, this.rig.position.z);
    if (fl !== null && !this.fx.fly) this.rig.position.y = fl;
    this.rig.updateMatrixWorld(true);
  }
}
