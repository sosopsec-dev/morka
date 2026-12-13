// Head-locked HUD: toasts, announcements, rewards, subtitles, round timer, moderation warnings,
// plus the owner debug overlay (FPS / coordinates / player list / debug info).
import * as THREE from 'three';
import { Panel } from './panel.js';

export class HUD {
  constructor(game) {
    this.game = game;
    this.panel = new Panel({ width: 0.56, height: 0.3, ppm: 1400, name: 'hud', transparent: true });
    this.panel.mesh.material.depthTest = false; this.panel.mesh.renderOrder = 2000;
    this.panel.render = (ui) => this.render(ui);
    this.debug = new Panel({ width: 0.3, height: 0.3, ppm: 1400, name: 'debugHud', transparent: true });
    this.debug.mesh.material.depthTest = false; this.debug.mesh.renderOrder = 2000;
    this.debug.render = (ui) => this.renderDebug(ui);
    this.group = new THREE.Group(); this.group.add(this.panel.mesh, this.debug.mesh);
    this.panel.mesh.position.set(0, -0.12, -0.75); this.debug.mesh.position.set(0.32, 0.12, -0.75); this.debug.mesh.rotation.y = -0.35;
    this.toasts = []; this.subs = []; this.announce = null; this.warning = null; this.big = null;
    this.lastSecond = -1; this.debugTimer = 0;
    // Vignette for comfort (fades in with fast movement).
    const vg = new THREE.RingGeometry(0.16, 0.6, 32);
    this.vignette = new THREE.Mesh(vg, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthTest: false }));
    this.vignette.position.z = -0.2; this.vignette.renderOrder = 1999; this.group.add(this.vignette);
    this.fade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthTest: false }));
    this.fade.position.z = -0.15; this.fade.renderOrder = 2001; this.group.add(this.fade);
    this.fadeTarget = 0;
  }
  attach(camera) { camera.add(this.group); }
  toast(text, color = '#fff', ms = 3500) { this.toasts.push({ text, color, until: performance.now() + ms }); if (this.toasts.length > 3) this.toasts.shift(); this.panel.invalidate(); }
  say(text, ms = 4000) { this.announce = { text, until: performance.now() + ms }; this.panel.invalidate(); }
  subtitle(text) { if (!this.game.settings.subtitles) return; this.subs = this.subs.filter((s) => s.text !== text); this.subs.push({ text, until: performance.now() + 2500 }); if (this.subs.length > 2) this.subs.shift(); this.panel.invalidate(); }
  showWarning(text, from) { this.warning = { text, from, until: performance.now() + 9000 }; this.panel.invalidate(); }
  bigMessage(text, ms = 3000, color = '#fff') { this.big = { text, color, until: performance.now() + ms }; this.panel.invalidate(); }

  render(ui) {
    const now = performance.now(), G = this.game;
    let y = ui.S * 2;
    const line = (t, sc, color) => { const f = ui.fit(t, ui.W - ui.S * 6, sc); const w = ui.textW(f.text, f.scale); ui.fill(ui.W / 2 - w / 2 - ui.S * 2, y - ui.S, w + ui.S * 4, f.scale * 7 + ui.S * 2, 'rgba(0,0,0,0.65)'); ui.text(ui.W / 2, y, f.text, f.scale, color, 'center'); y += f.scale * 7 + ui.S * 3; };
    // Round timer / phase.
    const r = G.round;
    if (G.room?.mode === 'btm' && r && (r.phase === 'prep' || r.phase === 'active')) {
      const left = Math.max(0, Math.ceil((r.endsAt - G.net.serverNow()) / 1000));
      line((r.phase === 'prep' ? 'HUNT STARTS IN ' : '') + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + (G.isRoundMonster ? '  - YOU ARE THE MONSTER' : ''), ui.S, r.phase === 'prep' ? '#d8a818' : '#fff');
    }
    if (this.big && now < this.big.until) line(this.big.text, Math.round(ui.S * 1.8), this.big.color);
    if (this.warning && now < this.warning.until) { line('WARNING FROM ' + this.warning.from, ui.S, '#ff6a5a'); line(this.warning.text, ui.S, '#fff'); }
    if (this.announce && now < this.announce.until) line(this.announce.text, ui.S, '#d8a818');
    for (const t of this.toasts) if (now < t.until) line(t.text, Math.max(2, ui.S - 1), t.color);
    if (G.frozen) line('YOU ARE FROZEN', ui.S, '#8ad8ff');
    if (G.voice?.modMutedSelf) line('VOICE MUTED BY A MODERATOR', Math.max(2, ui.S - 1), '#ff8a7a');
    if (G.spectator.mode) line('SPECTATING ' + G.spectator.label() + ' - B TO EXIT', Math.max(2, ui.S - 1), '#9adfff');
    const subs = this.subs.filter((s) => now < s.until);
    y = ui.H - ui.S * 22;
    for (const s of subs) line(s.text, Math.max(2, ui.S - 1), '#ddd');
  }

  renderDebug(ui) {
    const G = this.game, V = G.ownerVisuals;
    let y = ui.S * 2;
    const t = (s, c = '#fff') => { ui.fill(0, y - ui.S, ui.textW(s, Math.max(2, ui.S - 1)) + ui.S * 3, ui.S * 8, 'rgba(0,0,0,0.6)'); ui.text(ui.S, y, s, Math.max(2, ui.S - 1), c); y += ui.S * 8; };
    const showFps = V.fps || G.settings.showFps;
    if (showFps) t(G.fps + ' FPS', G.fps >= 70 ? '#9aff9a' : '#ffb04a');
    if (V.coords && G.isOwnerLike()) { const p = G.headWorld; t('X ' + p.x.toFixed(1) + ' Y ' + p.y.toFixed(1) + ' Z ' + p.z.toFixed(1)); t('ZONE ' + G.F.zoneAt(p.x, p.z).toUpperCase()); }
    if (V.debug && G.isOwnerLike()) {
      const info = G.renderer.info;
      t('CALLS ' + info.render.calls + ' TRIS ' + Math.round(info.render.triangles / 1000) + 'K');
      t('PING ' + Math.round(G.net.latency) + 'MS  ROOM ' + (G.room?.id || '-'));
      t('HANDS ' + (G.locoOut?.colliding || []).map((c) => (c ? 'X' : '-')).join('') + ' VEL ' + G.loco.velocity.length().toFixed(1));
      t('SCALE ' + G.scale.toFixed(2) + (G.form ? ' FORM ' + G.form.toUpperCase() : ''));
    }
    if (V.playerList && G.isOwnerLike()) { t('PLAYERS ' + G.roster.length, '#d8a818'); for (const p of G.roster.slice(0, 10)) t((p.id === G.myId ? '* ' : '') + p.name + ' ' + (p.form ? p.form.toUpperCase() : p.state.toUpperCase()), '#ddd'); }
  }

  update(dt) {
    const now = performance.now();
    const sec = Math.floor(now / 1000);
    if (sec !== this.lastSecond) { this.lastSecond = sec; this.panel.invalidate(); }
    this.debugTimer -= dt;
    const V = this.game.ownerVisuals;
    this.debug.mesh.visible = V.fps || V.coords || V.debug || V.playerList || this.game.settings.showFps;
    if (this.debugTimer <= 0 && this.debug.mesh.visible) { this.debugTimer = 0.5; this.debug.invalidate(); }
    this.panel.update(); this.debug.update();
    const k = this.game.settings.uiScale || 1;
    this.group.scale.setScalar(k);
    const d = this.game.settings.uiDist || 0.75;
    this.panel.mesh.position.z = -d; this.debug.mesh.position.z = -d;
    // Comfort vignette + fade.
    const sp = this.game.loco.velocity.length() / Math.max(0.2, this.game.scale);
    const vt = this.game.settings.vignette ? Math.min(0.85, Math.max(0, (sp - 2.5) / 5)) : 0;
    this.vignette.material.opacity += (vt - this.vignette.material.opacity) * Math.min(1, dt * 6);
    this.vignette.visible = this.vignette.material.opacity > 0.01;
    this.fade.material.opacity += (this.fadeTarget - this.fade.material.opacity) * Math.min(1, dt * 5);
    this.fade.visible = this.fade.material.opacity > 0.01;
  }
}
