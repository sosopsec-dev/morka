// Player wrist tablet (B button): social safety (mute / block / report), quick audio settings,
// room info and spectating controls. Available to everyone; contains no admin powers.
import * as THREE from 'three';
import { Panel } from './panel.js';

const REASONS = ['GRIEFING', 'HARASSMENT', 'BAD NAME', 'CHEATING', 'HATE SPEECH', 'OTHER'];

export class Tablet {
  constructor(game) {
    this.game = game;
    this.panel = new Panel({ width: 0.26, height: 0.34, ppm: 2200, name: 'tablet' });
    this.panel.render = (ui) => this.render(ui);
    this.group = new THREE.Group(); this.group.add(this.panel.mesh); this.group.visible = false;
    this.page = 0; this.sel = null; this.reportFor = null;
  }
  panels() { return [this.panel]; }
  open(v = !this.group.visible) { this.group.visible = v; this.panel.invalidate(); this.game.audio.ui(v ? 'open' : 'close'); }

  render(ui) {
    const G = this.game;
    let y = ui.frame('PLAYER TABLET');
    const pages = ['PLAYERS', 'AUDIO', 'ROOM'];
    y = ui.pager(y, pages[this.page], this.page, pages.length, () => { this.page = (this.page + 2) % 3; this.reportFor = null; }, () => { this.page = (this.page + 1) % 3; this.reportFor = null; });
    const rh = ui.S * 13;
    if (this.reportFor) {
      const p = G.roster.find((x) => x.id === this.reportFor);
      ui.text(ui.W / 2, y, 'REPORT ' + (p ? p.name : '?'), ui.S, '#ff8a7a', 'center'); y += ui.S * 11;
      for (const r of REASONS) y = ui.row(y, ui.S * 11, r, { onClick: () => { G.net.send({ t: 'report', target: this.reportFor, reason: r }); this.reportFor = null; } });
      ui.row(y, ui.S * 11, 'CANCEL', { onClick: () => { this.reportFor = null; } });
      return;
    }
    if (this.page === 0) {
      const others = G.roster.filter((p) => p.id !== G.myId);
      if (!others.length) ui.text(ui.S * 9, y + ui.S * 2, 'NO ONE ELSE IN YOUR ROOM', ui.S, '#fff');
      for (const p of others.slice(0, 5)) {
        y = ui.row(y, rh, p.name, { selected: this.sel === p.id, right: (G.localMutes.has(p.id) ? 'MUTED ' : '') + (G.blocked.has(p.id) ? 'BLOCKED' : ''), onClick: () => { this.sel = p.id; } });
      }
      if (this.sel && others.some((p) => p.id === this.sel)) {
        const bw = (ui.W - ui.S * 20) / 3, by = ui.H - ui.S * 46, id = this.sel;
        ui.button(ui.S * 8, by, bw, ui.S * 12, G.localMutes.has(id) ? 'UNMUTE' : 'MUTE', () => G.toggleLocalMute(id));
        ui.button(ui.S * 10 + bw, by, bw, ui.S * 12, G.blocked.has(id) ? 'UNBLOCK' : 'BLOCK', () => G.toggleBlock(id));
        ui.button(ui.S * 12 + bw * 2, by, bw, ui.S * 12, 'REPORT', () => { this.reportFor = id; }, { danger: true });
        ui.button(ui.S * 8, by - ui.S * 14, ui.W - ui.S * 16, ui.S * 12, G.spectator.target === id ? 'STOP SPECTATING' : 'SPECTATE', () => G.spectator.target === id ? G.spectator.stop() : G.trySpectate(id), { disabled: !G.canSpectateAsPlayer() });
      }
    } else if (this.page === 1) {
      const S = G.settings;
      y = ui.row(y, rh, 'VOICE CHAT', { toggle: S.voiceOn, onToggle: (v) => { S.voiceOn = v; G.applySettings(true); } });
      y = ui.row(y, rh, 'MICROPHONE', { toggle: S.micOn, onToggle: (v) => { S.micOn = v; G.applySettings(true); } });
      y = ui.row(y, rh, 'PUSH TO TALK (HOLD X)', { toggle: S.pushToTalk, onToggle: (v) => { S.pushToTalk = v; G.applySettings(true); } });
      y = ui.row(y, rh, 'MUTE EVERYONE', { toggle: S.globalMute, onToggle: (v) => { S.globalMute = v; G.applySettings(true); } });
      ui.text(ui.S * 9, y + ui.S, 'VOICE VOLUME ' + Math.round(S.voice * 100) + '%', Math.max(2, ui.S - 1), '#bbb');
      ui.slider(ui.S * 9, y + ui.S * 9, ui.W - ui.S * 18, ui.S * 6, S.voice, 0, 1.5, (v) => { S.voice = v; G.applySettings(false); this.panel.invalidate(); }, { step: 0.05, onCommit: () => G.applySettings(true) });
      y += ui.S * 18;
      ui.text(ui.S * 9, y + ui.S, 'MASTER VOLUME ' + Math.round(S.master * 100) + '%', Math.max(2, ui.S - 1), '#bbb');
      ui.slider(ui.S * 9, y + ui.S * 9, ui.W - ui.S * 18, ui.S * 6, S.master, 0, 1, (v) => { S.master = v; G.applySettings(false); this.panel.invalidate(); }, { step: 0.05, onCommit: () => G.applySettings(true) });
      y += ui.S * 18;
      ui.text(ui.S * 9, y, G.voice?.status || '', Math.max(2, ui.S - 1), '#999');
    } else {
      const R = G.room || {};
      ui.text(ui.S * 9, y, R.code ? 'PRIVATE ROOM ' + R.code : 'PUBLIC ROOM', ui.S, '#fff'); y += ui.S * 10;
      ui.text(ui.S * 9, y, (R.mode === 'btm' ? 'BE THE MONSTER' : 'NORMAL MODE') + ' ' + G.roster.length + '/' + (R.capacity || '?'), Math.max(2, ui.S - 1), '#bbb'); y += ui.S * 12;
      y = ui.row(y, rh, 'RETURN TO SPAWN (STUCK)', { onClick: () => G.net.send({ t: 'stuck' }) });
      y = ui.row(y, rh, 'LEAVE TO PUBLIC LOBBY', { onClick: () => G.net.send({ t: 'room.quick', mode: 'normal' }) });
      y = ui.row(y, rh, 'ACCOUNT ID: ' + (G.profile.accountId || '-'), { scale: Math.max(2, ui.S - 1) });
      ui.text(ui.S * 9, y + ui.S, 'SHARE YOUR ID ONLY WITH THE OWNER', Math.max(2, ui.S - 2), '#777');
    }
  }
  update(dt, handPose, headPos) {
    if (!this.group.visible) return;
    const target = handPose.pos.clone().add(new THREE.Vector3(0, 0.18 * this.game.scale, 0));
    const toHead = headPos.clone().sub(target); toHead.y *= 0.6;
    const m = new THREE.Matrix4().lookAt(target.clone().add(toHead.normalize()), target, new THREE.Vector3(0, 1, 0));
    this.group.position.lerp(target, Math.min(1, dt * 14));
    this.group.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(m), Math.min(1, dt * 10));
    this.group.scale.setScalar(this.game.scale);
    this.panel.update();
  }
}
