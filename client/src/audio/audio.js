// MORKA procedural audio: everything is synthesised with Web Audio (no audio files),
// spatialised with HRTF panners. Each monster has its own voice, footsteps and presence cue.
import * as THREE from 'three';

const MAT_SOUND = {
  concrete: { type: 'lowpass', f: 700, q: 0.7, ring: 0, dec: 0.07 },
  rock: { type: 'lowpass', f: 480, q: 0.9, ring: 0, dec: 0.09 },
  darkrock: { type: 'lowpass', f: 420, q: 0.9, ring: 0, dec: 0.09 },
  metal: { type: 'bandpass', f: 1900, q: 6, ring: 2600, dec: 0.18 },
  grate: { type: 'bandpass', f: 1300, q: 4, ring: 1750, dec: 0.12 },
  wood: { type: 'bandpass', f: 520, q: 2.5, ring: 0, dec: 0.08 },
};

export class AudioEngine {
  constructor() {
    this.ctx = null; this.ready = false; this.active = 0;
    this.vol = { master: 0.9, music: 0.35, sfx: 0.9, voice: 1 };
    this.monsterVoices = new Map();
    this.listenerPos = new THREE.Vector3();
  }

  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.comp = ctx.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.connect(this.comp);
    this.music = ctx.createGain(); this.music.connect(this.comp);
    this.voiceBus = ctx.createGain(); this.voiceBus.connect(this.master);
    this.uiBus = ctx.createGain(); this.uiBus.gain.value = 0.5; this.uiBus.connect(this.sfx);
    // 2 s of white noise shared by every noise-based sound.
    const len = ctx.sampleRate * 2; this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.setVolumes(this.vol);
    this.startAmbience(); this.startMusic();
    this.ready = true;
  }

  setVolumes(v) {
    Object.assign(this.vol, v);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.05);
    this.music.gain.setTargetAtTime(this.vol.music * 0.5, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
    this.voiceBus.gain.setTargetAtTime(this.vol.voice, t, 0.05);
  }

  setListener(pos, quat) {
    if (!this.ctx) return;
    this.listenerPos.copy(pos);
    const L = this.ctx.listener, f = new THREE.Vector3(0, 0, -1).applyQuaternion(quat), u = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    const t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(pos.x, t, 0.02); L.positionY.setTargetAtTime(pos.y, t, 0.02); L.positionZ.setTargetAtTime(pos.z, t, 0.02);
      L.forwardX.setTargetAtTime(f.x, t, 0.02); L.forwardY.setTargetAtTime(f.y, t, 0.02); L.forwardZ.setTargetAtTime(f.z, t, 0.02);
      L.upX.setTargetAtTime(u.x, t, 0.02); L.upY.setTargetAtTime(u.y, t, 0.02); L.upZ.setTargetAtTime(u.z, t, 0.02);
    } else { L.setPosition(pos.x, pos.y, pos.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }

  panner(pos, { ref = 1.2, roll = 1.3, max = 45 } = {}) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = max;
    if (pos) this.place(p, pos);
    return p;
  }
  place(p, pos) {
    const t = this.ctx.currentTime;
    if (p.positionX) { p.positionX.setTargetAtTime(pos.x ?? pos[0], t, 0.03); p.positionY.setTargetAtTime(pos.y ?? pos[1], t, 0.03); p.positionZ.setTargetAtTime(pos.z ?? pos[2], t, 0.03); }
    else p.setPosition(pos.x ?? pos[0], pos.y ?? pos[1], pos.z ?? pos[2]);
  }
  far(pos, d = 40) { if (!pos) return false; const x = pos.x ?? pos[0], y = pos.y ?? pos[1], z = pos.z ?? pos[2]; return this.listenerPos.distanceTo(new THREE.Vector3(x, y, z)) > d; }

  // Generic one-shot builder: returns output node to connect sources into; auto-cleans.
  shot(pos, dur, gain = 1, bus = null) {
    if (!this.ready || this.active > 28) return null;
    if (pos && this.far(pos)) return null;
    const ctx = this.ctx, g = ctx.createGain(); g.gain.value = gain;
    let out = g;
    if (pos) { const p = this.panner(pos); g.connect(p); p.connect(bus || this.sfx); out = g; }
    else g.connect(bus || this.sfx);
    this.active++;
    setTimeout(() => { this.active--; try { g.disconnect(); } catch { /* gone */ } }, (dur + 0.3) * 1000);
    return out;
  }
  noiseSrc(dur) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.loopStart = Math.random(); return s; }
  env(g, t, a, peak, dec, sustain = 0) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t + a + dec); }

  noiseHit(out, { type = 'lowpass', f = 800, q = 1, a = 0.002, dec = 0.1, peak = 1, sweep = null, start = 0 }) {
    const ctx = this.ctx, t = ctx.currentTime + start;
    const s = this.noiseSrc(); const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    if (sweep) fl.frequency.exponentialRampToValueAtTime(sweep, t + a + dec);
    const g = ctx.createGain(); this.env(g, t, a, peak, dec);
    s.connect(fl); fl.connect(g); g.connect(out); s.start(t); s.stop(t + a + dec + 0.05);
  }
  tone(out, { f = 440, type = 'sine', a = 0.005, dec = 0.2, peak = 0.5, to = null, start = 0, vib = 0, vibRate = 6 }) {
    const ctx = this.ctx, t = ctx.currentTime + start;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + dec);
    if (vib) { const l = ctx.createOscillator(); l.frequency.value = vibRate; const lg = ctx.createGain(); lg.gain.value = vib; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + a + dec + 0.05); }
    const g = ctx.createGain(); this.env(g, t, a, peak, dec);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + a + dec + 0.05);
  }

  // ------------------------------------------------------------------ ambience + music
  startAmbience() {
    const ctx = this.ctx;
    const hum = ctx.createGain(); hum.gain.value = 0.05; hum.connect(this.sfx);
    for (const [f, g] of [[55, 0.6], [110.5, 0.3], [165, 0.12]]) { const o = ctx.createOscillator(); o.frequency.value = f; const gg = ctx.createGain(); gg.gain.value = g; o.connect(gg); gg.connect(hum); o.start(); }
    const vent = this.noiseSrc(); const vf = ctx.createBiquadFilter(); vf.type = 'bandpass'; vf.frequency.value = 380; vf.Q.value = 0.6;
    const vg = ctx.createGain(); vg.gain.value = 0.035; vent.connect(vf); vf.connect(vg); vg.connect(this.sfx); vent.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 0.015; lfo.connect(lg); lg.connect(vg.gain); lfo.start();
    this.ambGain = hum;
    // Random distant creaks / impacts around the listener.
    const tick = () => {
      if (this.ready) {
        const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 14;
        const pos = this.listenerPos.clone().add(new THREE.Vector3(Math.cos(a) * r, 2 + Math.random() * 4, Math.sin(a) * r));
        if (Math.random() < 0.5) this.creak(pos); else this.distantImpact(pos);
      }
      setTimeout(tick, 5000 + Math.random() * 11000);
    };
    setTimeout(tick, 4000);
  }
  creak(pos) {
    const out = this.shot(pos, 1.6, 0.35); if (!out) return;
    this.tone(out, { f: 140 + Math.random() * 60, type: 'sawtooth', a: 0.2, dec: 1.2, peak: 0.12, to: 90 + Math.random() * 40, vib: 8, vibRate: 13 });
    this.noiseHit(out, { type: 'bandpass', f: 900, q: 8, a: 0.3, dec: 1.0, peak: 0.25, sweep: 600 });
  }
  distantImpact(pos) {
    const out = this.shot(pos, 1.2, 0.5); if (!out) return;
    this.tone(out, { f: 70, type: 'sine', a: 0.005, dec: 0.8, peak: 0.6, to: 40 });
    this.noiseHit(out, { type: 'lowpass', f: 300, a: 0.002, dec: 0.6, peak: 0.5 });
  }
  startMusic() {
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.7; lp.connect(this.music);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05; const lfoG = ctx.createGain(); lfoG.gain.value = 220; lfo.connect(lfoG); lfoG.connect(lp.frequency); lfo.start();
    const voices = [0, 1, 2].map(() => { const o = ctx.createOscillator(); o.type = 'sawtooth'; const g = ctx.createGain(); g.gain.value = 0.05; o.connect(g); g.connect(lp); o.start(); return o; });
    const chords = [[55, 65.4, 82.4], [49, 58.3, 73.4], [43.7, 55, 65.4], [52, 61.7, 77.8]];
    let i = 0;
    const next = () => { const c = chords[i++ % chords.length]; voices.forEach((o, k) => o.frequency.setTargetAtTime(c[k] * (1 + (k - 1) * 0.004), ctx.currentTime, 2.5)); setTimeout(next, 16000); };
    next();
  }

  // ------------------------------------------------------------------ player + world sfx
  tap(mat, speed, pos) {
    const m = MAT_SOUND[mat] || MAT_SOUND.concrete;
    const out = this.shot(pos, 0.4, Math.min(1, 0.15 + speed * 0.12)); if (!out) return;
    this.noiseHit(out, { type: m.type, f: m.f * (0.85 + Math.random() * 0.3), q: m.q, dec: m.dec, peak: 0.9 });
    if (m.ring) this.tone(out, { f: m.ring * (0.9 + Math.random() * 0.2), dec: m.dec * 1.6, peak: 0.12 });
  }
  grab(pos) { const o = this.shot(pos, 0.2, 0.4); if (o) this.noiseHit(o, { type: 'bandpass', f: 1500, q: 2, dec: 0.05 }); }
  impact(type, v, pos) {
    const heavy = type === 'barrel' || type === 'supply';
    const o = this.shot(pos, 0.6, Math.min(1, v * 0.15)); if (!o) return;
    if (type === 'pickaxe' || type === 'can' || type === 'fuse' || type === 'barrel') this.tone(o, { f: type === 'barrel' ? 160 : 1400 + Math.random() * 600, dec: heavy ? 0.5 : 0.25, peak: 0.25 });
    this.noiseHit(o, { type: 'lowpass', f: heavy ? 350 : 1100, dec: heavy ? 0.25 : 0.1, peak: 1 });
  }
  mine(pos, ore) {
    const o = this.shot(pos, 0.6, 0.9); if (!o) return;
    this.tone(o, { f: 2100 + Math.random() * 400, dec: 0.25, peak: 0.35 });
    this.tone(o, { f: 3300, dec: 0.12, peak: 0.12 });
    this.noiseHit(o, { type: 'lowpass', f: 1300, dec: 0.18, peak: 1 });
    if (ore === 'morkite') this.tone(o, { f: 880, dec: 0.6, peak: 0.15, vib: 30, vibRate: 9 });
  }
  machine(kind, pos) {
    const o = this.shot(pos, 1.2, 0.8); if (!o) return;
    switch (kind) {
      case 'lever': this.noiseHit(o, { type: 'bandpass', f: 900, q: 3, dec: 0.3, peak: 0.8 }); this.tone(o, { f: 220, type: 'square', dec: 0.15, peak: 0.1 }); break;
      case 'switch': this.noiseHit(o, { type: 'highpass', f: 2500, dec: 0.04, peak: 1 }); this.tone(o, { f: 120, type: 'sawtooth', dec: 0.3, peak: 0.15, start: 0.05 }); break;
      case 'button': this.tone(o, { f: 900, type: 'square', dec: 0.06, peak: 0.12 }); this.noiseHit(o, { type: 'bandpass', f: 1800, dec: 0.03 }); break;
      case 'door': this.noiseHit(o, { type: 'lowpass', f: 500, a: 0.05, dec: 0.9, peak: 0.8, sweep: 300 }); this.tone(o, { f: 80, type: 'sawtooth', a: 0.05, dec: 0.8, peak: 0.12 }); break;
      case 'doorSmash': this.tone(o, { f: 60, dec: 0.9, peak: 0.9, to: 35 }); this.noiseHit(o, { type: 'lowpass', f: 1200, dec: 0.7, peak: 1 }); this.tone(o, { f: 380, type: 'sawtooth', dec: 0.6, peak: 0.2, to: 200 }); break;
      case 'valve': this.noiseHit(o, { type: 'bandpass', f: 600, q: 5, a: 0.05, dec: 0.3, peak: 0.5 }); this.noiseHit(o, { type: 'highpass', f: 3000, a: 0.1, dec: 0.5, peak: 0.25 }); break;
      case 'beacon': [523, 659, 784].forEach((f, i) => this.tone(o, { f, dec: 0.4, peak: 0.25, start: i * 0.12 })); break;
      case 'fuse': this.noiseHit(o, { type: 'highpass', f: 4000, dec: 0.2, peak: 0.6 }); this.tone(o, { f: 60, type: 'square', dec: 0.8, peak: 0.1 }); break;
      case 'crush': this.noiseHit(o, { type: 'lowpass', f: 600, dec: 0.6, peak: 1 }); this.tone(o, { f: 70, type: 'sawtooth', dec: 0.5, peak: 0.25 }); break;
      case 'denied': this.tone(o, { f: 180, type: 'square', dec: 0.25, peak: 0.15 }); break;
      case 'powerDown': this.tone(o, { f: 220, type: 'sawtooth', a: 0.01, dec: 2.0, peak: 0.25, to: 40 }); break;
    }
  }
  ui(kind) {
    if (!this.ready) return;
    const o = this.shot(null, 0.5, 0.5, this.uiBus); if (!o) return;
    const m = { click: [1500, 0.03], tick: [1100, 0.025], open: [700, 0.08], close: [500, 0.08], ok: [1300, 0.08], deny: [200, 0.15] }[kind] || [1000, 0.04];
    this.tone(o, { f: m[0], type: kind === 'deny' ? 'square' : 'sine', dec: m[1], peak: 0.4 });
    if (kind === 'open') this.tone(o, { f: 1050, dec: 0.06, peak: 0.3, start: 0.06 });
  }
  reward() { const o = this.shot(null, 1, 0.5, this.uiBus); if (o) [880, 1175, 1568].forEach((f, i) => this.tone(o, { f, type: 'triangle', dec: 0.25, peak: 0.35, start: i * 0.07 })); }
  levelUp() { const o = this.shot(null, 2, 0.6, this.uiBus); if (o) [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(o, { f, type: 'triangle', dec: 0.5, peak: 0.35, start: i * 0.1 })); }
  caught() { const o = this.shot(null, 2.5, 0.9); if (o) { this.tone(o, { f: 90, dec: 2, peak: 0.8, to: 30 }); this.noiseHit(o, { type: 'lowpass', f: 800, dec: 1.5, peak: 0.6, sweep: 100 }); } }

  // ------------------------------------------------------------------ monsters
  monsterVoice(id) {
    let v = this.monsterVoices.get(id);
    if (!v && this.ready) {
      const p = this.panner(null, { ref: 1.5, roll: 1.1, max: 50 }); p.connect(this.sfx);
      const g = this.ctx.createGain(); g.gain.value = 1; g.connect(p);
      // Continuous presence layer (breathing / rumble / chitter) - level driven by distance + state.
      const kind = id.kind;
      v = { panner: p, gain: g, presence: this.ctx.createGain(), nextIdle: 0, stepPhase: 0 };
      v.presence.gain.value = 0; v.presence.connect(g);
      this.monsterVoices.set(id.id, v);
    }
    return v;
  }
  removeMonsterVoice(id) { const v = this.monsterVoices.get(id); if (v) { try { v.panner.disconnect(); } catch { /* gone */ } this.monsterVoices.delete(id); } }

  // Called every frame per visible monster.
  monsterTick(id, kind, pos, speed, anim, dt) {
    if (!this.ready) return;
    let v = this.monsterVoices.get(id);
    if (!v) { this.monsterVoice({ id, kind }); v = this.monsterVoices.get(id); if (!v) return; }
    this.place(v.panner, pos);
    const dist = this.listenerPos.distanceTo(pos);
    if (dist > 45) return;
    // Footsteps from gait.
    const rate = kind === 'brute' ? 0.9 : kind === 'crawler' ? 3.2 : 1.8;
    v.stepPhase += dt * rate * Math.min(2.2, speed / (kind === 'brute' ? 1.3 : 2));
    if (v.stepPhase >= 1 && speed > 0.2) { v.stepPhase = 0; this.monsterStep(v, kind, speed); }
    // Idle vocalisations.
    v.nextIdle -= dt;
    if (v.nextIdle <= 0) { v.nextIdle = (kind === 'crawler' ? 2.5 : kind === 'brute' ? 4 : 3) + Math.random() * 4; this.monsterVocal(v, kind, anim === 'run' ? 'chase' : 'idle'); }
  }
  monsterStep(v, kind, speed) {
    const g = v.gain, t = this.ctx;
    void t;
    if (kind === 'brute') { this.tone(g, { f: 58, dec: 0.4, peak: 0.9, to: 38 }); this.noiseHit(g, { type: 'lowpass', f: 260, dec: 0.25, peak: 0.9 }); }
    else if (kind === 'crawler') { for (let i = 0; i < 2; i++) this.noiseHit(g, { type: 'highpass', f: 2600 + Math.random() * 1500, dec: 0.025, peak: 0.5, start: i * 0.05 }); }
    else { this.noiseHit(g, { type: 'bandpass', f: 2200, q: 6, dec: 0.05, peak: 0.6 }); this.tone(g, { f: 1700 + Math.random() * 300, dec: 0.05, peak: 0.08 }); }
  }
  monsterVocal(v, kind, what) {
    const g = v.gain;
    if (kind === 'crawler') {
      if (what === 'alert') { this.tone(g, { f: 900, type: 'sawtooth', a: 0.02, dec: 0.7, peak: 0.25, to: 1500, vib: 60, vibRate: 22 }); this.noiseHit(g, { type: 'bandpass', f: 2500, q: 2, a: 0.02, dec: 0.6, peak: 0.5 }); }
      else if (what === 'chase') { for (let i = 0; i < 5; i++) this.noiseHit(g, { type: 'highpass', f: 3500, dec: 0.02, peak: 0.6, start: i * 0.06 }); this.noiseHit(g, { type: 'bandpass', f: 1600, q: 3, a: 0.05, dec: 0.4, peak: 0.25 }); }
      else this.noiseHit(g, { type: 'bandpass', f: 1200, q: 4, a: 0.3, dec: 0.6, peak: 0.18, sweep: 800 });
    } else if (kind === 'brute') {
      if (what === 'alert' || what === 'roar') { this.tone(g, { f: 95, type: 'sawtooth', a: 0.1, dec: 1.4, peak: 0.5, to: 55, vib: 6, vibRate: 11 }); this.noiseHit(g, { type: 'lowpass', f: 700, a: 0.1, dec: 1.2, peak: 0.5 }); }
      else if (what === 'chase') { this.noiseHit(g, { type: 'lowpass', f: 500, a: 0.05, dec: 0.35, peak: 0.6 }); this.tone(g, { f: 70, type: 'sawtooth', a: 0.05, dec: 0.4, peak: 0.25 }); }
      else this.tone(g, { f: 68, type: 'sawtooth', a: 0.4, dec: 1.0, peak: 0.16, vib: 4, vibRate: 12 });
    } else {
      if (what === 'alert' || what === 'roar') { for (const f of [1310, 1870, 2410]) this.tone(g, { f, a: 0.02, dec: 1.1, peak: 0.16, to: f * 0.8, vib: 25, vibRate: 7 }); }
      else if (what === 'chase') this.tone(g, { f: 640, a: 0.02, dec: 0.35, peak: 0.22, vib: 120, vibRate: 40 });
      else this.tone(g, { f: 480 + Math.random() * 200, a: 0.1, dec: 0.5, peak: 0.12, vib: 80, vibRate: 35 });
    }
  }
  monsterEvent(id, kind, k) {
    const v = this.monsterVoices.get(id); if (!v) return;
    const map = { alert: 'alert', chase: 'chase', curious: 'idle', lost: 'idle', roar: 'roar', ability: 'alert', transform: 'alert' };
    this.monsterVocal(v, kind, map[k] || 'idle');
    if (k === 'ability' && kind === 'brute') { this.tone(v.gain, { f: 45, dec: 1.2, peak: 1, to: 25 }); this.noiseHit(v.gain, { type: 'lowpass', f: 400, dec: 1, peak: 1 }); }
  }
}
