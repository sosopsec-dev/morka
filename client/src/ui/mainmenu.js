// Lobby wall boards: main menu (play / modes / shop / customize / settings / credits),
// level+bolts board, task board, and the customization mirror.
import * as THREE from 'three';
import { Panel } from './panel.js';
import { COSMETICS, CATEGORIES, COSMETIC_BY_ID, HEX_RE } from '../../../shared/cosmetics.js';
import { COLOR_PRESETS, xpForLevel, ROUND } from '../../../shared/constants.js';

const BG = '#121214';
const KEYS_ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const KEYS_HEX = '0123456789ABCDEF';

export class MainMenu {
  constructor(game, boards) {
    this.game = game;
    this.view = 'home'; this.hoverLabel = null;
    this.shopCat = 'hat'; this.shopSel = null; this.shopScroll = 0;
    this.colorDraft = null; this.hexDraft = ''; this.nameDraft = ''; this.codeDraft = '';
    this.settingsTab = 0;
    this.msg = '';
    const b = boards.mainMenu;
    this.board = new Panel({ width: b.w, height: b.h, ppm: 330, name: 'mainMenu' });
    this.board.mesh.position.z = 0.004; b.anchor.add(this.board.mesh);
    this.board.render = (ui) => this.render(ui);
    const sb = boards.stats;
    this.stats = new Panel({ width: sb.w, height: sb.h, ppm: 360, name: 'stats' });
    this.stats.mesh.position.z = 0.004; sb.anchor.add(this.stats.mesh);
    this.stats.render = (ui) => this.renderStats(ui);
    const tb = boards.tasks;
    this.tasks = new Panel({ width: tb.w, height: tb.h, ppm: 360, name: 'tasks' });
    this.tasks.mesh.position.z = 0.004; tb.anchor.add(this.tasks.mesh);
    this.tasks.render = (ui) => this.renderTasks(ui);
  }
  panels() { return [this.board]; }
  invalidate() { this.board.invalidate(); this.stats.invalidate(); this.tasks.invalidate(); }
  update() { this.board.update(); this.stats.update(); this.tasks.update(); }
  go(v) { this.view = v; this.msg = ''; this.game.audio.ui('tick'); this.board.invalidate(); this.game.mirror?.setPreview(null, null); }
  say(m) { this.msg = m; this.board.invalidate(); }

  // ------------------------------------------------------------------ helpers
  header(ui, title) {
    ui.fill(0, 0, ui.W, ui.H, BG);
    ui.rect(ui.S, ui.S, ui.W - 2 * ui.S, ui.H - 2 * ui.S, '#3a3a3e', ui.S);
    ui.text(ui.S * 6, ui.S * 5, title, Math.round(ui.S * 1.3), '#fff');
    if (this.view !== 'home') ui.button(ui.W - ui.S * 36, ui.S * 4, ui.S * 30, ui.S * 11, '← BACK', () => this.go('home'));
    return ui.S * 20;
  }
  item(ui, x, y, label, fn, o = {}) {
    // Big menu item like the reference: white text, a play-arrow on the hovered entry.
    const sc = o.scale || ui.S;
    const w = ui.textW(label, sc) + sc * 14, h = sc * 9;
    const id = ui.hit(x, y, w, h, { onClick: fn, disabled: o.disabled });
    const hot = this.board.hover === id;
    if (hot || o.active) ui.text(x, y + sc, '▶', sc, '#fff');
    ui.text(x + sc * 9, y + sc, label, sc, o.disabled ? '#555' : hot ? '#fff' : (o.color || '#d8d8d8'));
    return y + h + sc * 2;
  }
  keypad(ui, x, y, keys, cols, onKey, size) {
    keys.split('').forEach((k, i) => ui.button(x + (i % cols) * (size + ui.S), y + Math.floor(i / cols) * (size + ui.S), size, size, k, () => onKey(k)));
    return y + Math.ceil(keys.length / cols) * (size + ui.S);
  }

  // ------------------------------------------------------------------ main board
  render(ui) {
    const G = this.game;
    switch (this.view) {
      case 'home': {
        ui.fill(0, 0, ui.W, ui.H, BG); ui.rect(ui.S, ui.S, ui.W - 2 * ui.S, ui.H - 2 * ui.S, '#3a3a3e', ui.S);
        let y = ui.S * 6; const x = ui.S * 10, sc = Math.round(ui.S * 1.12);
        y = this.item(ui, x, y, 'PLAY', () => this.go('play'), { scale: sc });
        y = this.item(ui, x + ui.S * 4, y, 'NORMAL MODE', () => this.go('normal'), { scale: sc });
        y = this.item(ui, x + ui.S * 4, y, 'BE THE MONSTER', () => this.go('btm'), { scale: sc });
        y = this.item(ui, x + ui.S * 4, y, 'SHOP', () => this.go('shop'), { scale: sc });
        y = this.item(ui, x + ui.S * 4, y, 'CUSTOMIZE', () => { this.colorDraft = G.profile.color; this.go('customize'); }, { scale: sc });
        y = this.item(ui, x + ui.S * 4, y, 'SETTINGS', () => this.go('settings'), { scale: sc });
        y = this.item(ui, x + ui.S * 4, y, 'CREDITS', () => this.go('credits'), { scale: sc });
        const R = G.room || {};
        ui.text(ui.W - ui.S * 6, ui.H - ui.S * 22, G.profile.name || '', Math.max(2, ui.S - 3), '#fff', 'right');
        ui.text(ui.W - ui.S * 6, ui.H - ui.S * 13, (R.code ? 'ROOM ' + R.code : 'PUBLIC LOBBY') + ' - ' + G.roster.length + ' ONLINE', Math.max(2, ui.S - 4), '#999', 'right');
        if (!G.net.welcomed) ui.text(ui.W - ui.S * 6, ui.H - ui.S * 31, 'OFFLINE', Math.max(2, ui.S - 3), '#ff6a5a', 'right');
        break;
      }
      case 'play': {
        let y = this.header(ui, 'PLAY');
        const x = ui.S * 8, sc = Math.max(2, ui.S - 2), o = { scale: sc };
        y = this.item(ui, x, y, 'QUICK JOIN - NORMAL', () => { G.net.send({ t: 'room.quick', mode: 'normal' }); this.say('JOINING...'); }, o);
        y = this.item(ui, x, y, 'QUICK JOIN - MONSTER', () => { G.net.send({ t: 'room.quick', mode: 'btm' }); this.say('JOINING...'); }, o);
        y = this.item(ui, x, y, 'NEW PRIVATE ROOM', () => { G.net.send({ t: 'room.create', mode: 'normal' }); this.say('CREATING ROOM...'); }, o);
        y = this.item(ui, x, y, 'NEW PRIVATE MONSTER ROOM', () => { G.net.send({ t: 'room.create', mode: 'btm' }); this.say('CREATING ROOM...'); }, o);
        y += ui.S * 2;
        ui.text(x, y, 'JOIN CODE: ' + (this.codeDraft + '_____').slice(0, 5), sc, '#fff');
        const ks = ui.S * 9;
        let ky = y + ui.S * 10;
        ky = this.keypad(ui, x, ky, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', 11, (k) => { if (this.codeDraft.length < 5) this.codeDraft += k; this.board.invalidate(); }, ks);
        ui.button(x, ky + ui.S, ks * 3, ks, 'DEL', () => { this.codeDraft = this.codeDraft.slice(0, -1); });
        ui.button(x + ks * 3 + ui.S * 2, ky + ui.S, ks * 4, ks, 'JOIN', () => { G.net.send({ t: 'room.join', code: this.codeDraft }); this.say('JOINING ' + this.codeDraft + '...'); }, { disabled: this.codeDraft.length !== 5 });
        const R = G.room || {};
        ui.text(ui.W - ui.S * 6, ui.H - ui.S * 40, R.code ? 'YOUR ROOM CODE' : 'PUBLIC ROOM', Math.max(2, ui.S - 3), '#999', 'right');
        if (R.code) ui.text(ui.W - ui.S * 6, ui.H - ui.S * 32, R.code, Math.round(ui.S * 1.4), '#d8a818', 'right');
        if (this.msg) ui.text(ui.W - ui.S * 6, ui.H - ui.S * 14, this.msg, Math.max(2, ui.S - 2), '#d8a818', 'right');
        break;
      }
      case 'normal': case 'btm': {
        const btm = this.view === 'btm';
        let y = this.header(ui, btm ? 'BE THE MONSTER' : 'NORMAL MODE');
        const lines = btm
          ? ['ONE PLAYER BECOMES THE SHIFTER.', 'SURVIVORS: TURN ON 3 BEACONS', '(PROCESSING, STORAGE, MINING)', 'THEN ESCAPE IN THE FREIGHT LIFT.', 'SHIFTER: CATCH EVERYONE BEFORE', 'THE TIMER RUNS OUT. MIN 2 PLAYERS.']
          : ['EXPLORE THE FACILITY TOGETHER.', 'MINE ORE, RUN THE MACHINES,', 'COMPLETE TASKS, EARN BOLTS + XP.', 'THE CRAWLER AND THE BRUTE HUNT', 'BY SOUND AND SIGHT. STAY QUIET.', 'THE LOBBY IS SAFE.'];
        for (const l of lines) { ui.text(ui.S * 8, y, l, Math.max(2, ui.S - 2), '#ccc'); y += ui.S * 9; }
        y += ui.S * 3;
        const here = (G.room?.mode || 'normal') === (btm ? 'btm' : 'normal');
        this.item(ui, ui.S * 8, y, here ? 'YOU ARE IN THIS MODE' : 'JOIN ' + (btm ? 'BE THE MONSTER' : 'NORMAL MODE'), () => { if (!here) G.net.send({ t: 'room.quick', mode: btm ? 'btm' : 'normal' }); }, { disabled: here });
        if (btm && here) {
          const r = G.round || {};
          const t = r.phase === 'waiting' ? (r.autoStartAt ? 'STARTS IN ' + Math.max(0, Math.ceil((r.autoStartAt - G.net.serverNow()) / 1000)) + 'S' : 'WAITING FOR PLAYERS (' + G.roster.length + '/' + ROUND.MIN_PLAYERS + ')') : r.phase.toUpperCase();
          ui.text(ui.S * 8, ui.H - ui.S * 14, t, ui.S, '#d8a818');
        }
        break;
      }
      case 'shop': this.renderShop(ui); break;
      case 'customize': this.renderCustomize(ui); break;
      case 'settings': this.renderSettings(ui); break;
      case 'credits': {
        let y = this.header(ui, 'CREDITS');
        for (const l of ['MORKA', 'AN ORIGINAL MULTIPLAYER VR GAME', '', 'BUILT WITH THREE.JS + WEBXR', 'NODE.JS SERVER + SQLITE', 'ALL MODELS, SOUNDS AND MUSIC ARE', 'GENERATED IN CODE FOR THIS GAME', '', 'MOVEMENT INSPIRED BY ARM-BASED', 'LOCOMOTION GAMES. NO ASSETS COPIED.']) { ui.text(ui.S * 8, y, l, Math.max(2, ui.S - 2), '#ccc'); y += ui.S * 9; }
        break;
      }
    }
  }

  renderShop(ui) {
    const G = this.game, P = G.profile;
    let y = this.header(ui, 'SHOP');
    ui.text(ui.W - ui.S * 40, ui.S * 6, P.bolts + ' BOLTS', ui.S, '#d8a818', 'right');
    const tabW = (ui.W - ui.S * 16 - ui.S * 5) / 6;
    CATEGORIES.forEach((c, i) => ui.button(ui.S * 8 + i * (tabW + ui.S), y, tabW, ui.S * 11, c.label, () => { this.shopCat = c.id; this.shopSel = null; this.shopScroll = 0; }, { active: this.shopCat === c.id, scale: Math.max(2, ui.S - 3) }));
    y += ui.S * 15;
    const items = COSMETICS.filter((c) => c.slot === this.shopCat);
    const listW = ui.W * 0.56;
    for (const c of items) {
      const owned = P.owned.includes(c.id), eq = P.equipped[c.slot] === c.id;
      const right = eq ? 'EQUIPPED' : owned ? 'OWNED' : c.price + ' B';
      const id = ui.hit(ui.S * 8, y, listW, ui.S * 11, { onClick: () => { this.shopSel = c.id; G.mirror?.setPreview(null, { ...P.equipped, [c.slot]: c.id }); } });
      const hot = this.board.hover === id || this.shopSel === c.id;
      ui.rect(ui.S * 8, y, listW, ui.S * 11, hot ? '#fff' : '#555', hot ? ui.S / 2 : 2);
      ui.text(ui.S * 11, y + ui.S * 2.2, c.name, Math.max(2, ui.S - 2), P.level < c.level && !owned ? '#666' : '#fff');
      ui.text(ui.S * 8 + listW - ui.S * 3, y + ui.S * 2.2, right, Math.max(2, ui.S - 2), eq ? '#9aff9a' : owned ? '#bbb' : '#d8a818', 'right');
      y += ui.S * 12.5;
    }
    const sel = this.shopSel && COSMETIC_BY_ID[this.shopSel];
    const px = ui.S * 12 + listW, pw = ui.W - px - ui.S * 8;
    let py = ui.S * 36;
    const ps = Math.max(2, ui.S - 3);
    if (sel) {
      const owned = P.owned.includes(sel.id), eq = P.equipped[sel.slot] === sel.id;
      const fn = ui.fit(sel.name, pw, ui.S - 1); ui.text(px, py, fn.text, fn.scale, '#fff'); py += ui.S * 10;
      ui.text(px, py, 'PRICE ' + sel.price + ' BOLTS', Math.max(2, ui.S - 3), '#d8a818'); py += ui.S * 8;
      ui.text(px, py, 'LEVEL ' + sel.level + ' REQUIRED', Math.max(2, ui.S - 3), P.level >= sel.level ? '#bbb' : '#ff8a7a'); py += ui.S * 8;
      ui.text(px, py, 'SEE MIRROR →', ps, '#888'); py += ui.S * 11;
      if (!owned) {
        if (this.confirmBuy === sel.id) {
          ui.button(px, py, pw, ui.S * 12, 'CONFIRM BUY', () => { G.net.send({ t: 'shop.buy', item: sel.id }); this.confirmBuy = null; }, { danger: true }); py += ui.S * 14;
          ui.button(px, py, pw, ui.S * 12, 'CANCEL', () => { this.confirmBuy = null; });
        } else ui.button(px, py, pw, ui.S * 12, 'BUY', () => { this.confirmBuy = sel.id; }, { disabled: P.bolts < sel.price || P.level < sel.level });
      } else {
        ui.button(px, py, pw, ui.S * 12, eq ? 'UNEQUIP' : 'EQUIP', () => G.net.send({ t: 'shop.equip', slot: sel.slot, item: eq ? null : sel.id }));
      }
    } else ui.text(px, py, 'SELECT AN ITEM', ps, '#888');
    if (this.msg) ui.text(ui.W / 2, ui.H - ui.S * 11, this.msg, Math.max(2, ui.S - 2), '#d8a818', 'center');
  }

  renderCustomize(ui) {
    const G = this.game, P = G.profile;
    let y = this.header(ui, 'CUSTOMIZE');
    const x = ui.S * 8;
    ui.text(x, y, 'BODY COLOR', ui.S, '#bbb'); y += ui.S * 10;
    const sw = ui.S * 11;
    COLOR_PRESETS.forEach((c, i) => {
      const bx = x + (i % 6) * (sw + ui.S * 2), by = y + Math.floor(i / 6) * (sw + ui.S * 2);
      ui.fill(bx, by, sw, sw, c);
      const id = ui.hit(bx, by, sw, sw, { onClick: () => { this.colorDraft = c; this.hexDraft = ''; G.mirror?.setPreview(c, null); } });
      ui.rect(bx, by, sw, sw, this.colorDraft === c || this.board.hover === id ? '#fff' : '#555', ui.S / 2);
    });
    y += 2 * (sw + ui.S * 2) + ui.S * 2;
    ui.text(x, y, 'HEX #' + (this.hexDraft + '______').slice(0, 6), ui.S, '#fff'); y += ui.S * 10;
    const ks = ui.S * 8.5;
    y = this.keypad(ui, x, y, KEYS_HEX, 8, (k) => { if (this.hexDraft.length < 6) this.hexDraft += k; if (this.hexDraft.length === 6) { this.colorDraft = '#' + this.hexDraft.toLowerCase(); G.mirror?.setPreview(this.colorDraft, null); } this.board.invalidate(); }, ks);
    ui.button(x, y + ui.S, ks * 3, ks, 'DEL', () => { this.hexDraft = this.hexDraft.slice(0, -1); });
    ui.fill(x + ks * 3 + ui.S * 3, y + ui.S, ks * 2, ks, HEX_RE.test(this.colorDraft || '') ? this.colorDraft : '#000');
    ui.button(x + ks * 5 + ui.S * 5, y + ui.S, ks * 4, ks, 'APPLY', () => { if (HEX_RE.test(this.colorDraft || '')) { G.net.send({ t: 'customize', color: this.colorDraft }); this.say('COLOR SAVED'); } }, { disabled: !HEX_RE.test(this.colorDraft || '') || this.colorDraft === P.color });
    // Name editor on the right half.
    const nx = ui.W * 0.5;
    let ny = ui.S * 20;
    { const f = ui.fit('NAME: ' + (this.nameDraft || P.name), ui.W - nx - ui.S * 6, ui.S); ui.text(nx, ny, f.text, f.scale, '#fff'); } ny += ui.S * 10;
    const nk = ui.S * 7.5;
    ny = this.keypad(ui, nx, ny, KEYS_ALNUM, 9, (k) => { if (this.nameDraft.length < 12) this.nameDraft += k; this.board.invalidate(); }, nk);
    ui.button(nx, ny + ui.S, nk * 3, nk, 'DEL', () => { this.nameDraft = this.nameDraft.slice(0, -1); });
    ui.button(nx + nk * 3 + ui.S * 2, ny + ui.S, nk * 5, nk, 'SAVE NAME', () => { G.net.send({ t: 'setName', name: this.nameDraft }); this.nameDraft = ''; }, { disabled: this.nameDraft.length < 3 });
    if (this.msg) ui.text(ui.W / 2, ui.H - ui.S * 11, this.msg, Math.max(2, ui.S - 2), '#d8a818', 'center');
  }

  renderSettings(ui) {
    const G = this.game, S = G.settings;
    let y = this.header(ui, 'SETTINGS');
    const tabs = ['AUDIO', 'MOVEMENT', 'COMFORT', 'VIDEO', 'ACCESS'];
    const tw = (ui.W - ui.S * 16 - ui.S * 4) / tabs.length;
    tabs.forEach((t, i) => ui.button(ui.S * 8 + i * (tw + ui.S), y, tw, ui.S * 11, t, () => { this.settingsTab = i; }, { active: this.settingsTab === i, scale: Math.max(2, ui.S - 2) }));
    y += ui.S * 16;
    const ls = Math.max(2, ui.S - 3);
    const col = (label, key, min, max, step, fmt = (v) => v.toFixed(step < 1 ? 2 : 0)) => {
      const f = ui.fit(label, ui.W * 0.3, ls);
      ui.text(ui.S * 8, y + ui.S, f.text, f.scale, '#ccc');
      ui.text(ui.W * 0.435, y + ui.S, fmt(S[key]), ls, '#fff', 'right');
      ui.slider(ui.W * 0.45, y, ui.W * 0.47, ui.S * 8, S[key], min, max, (v) => { S[key] = v; G.applySettings(false); this.board.invalidate(); }, { step, onCommit: () => G.applySettings(true) });
      y += ui.S * 11;
    };
    const tog = (label, key) => {
      const f = ui.fit(label, ui.W * 0.4, ls);
      ui.text(ui.S * 8, y + ui.S, f.text, f.scale, '#ccc');
      ui.button(ui.W * 0.45, y - ui.S, ui.S * 22, ui.S * 9, S[key] ? 'ON' : 'OFF', () => { S[key] = !S[key]; G.applySettings(true); }, { active: S[key] });
      y += ui.S * 11;
    };
    const btn = (label, fn) => { ui.button(ui.S * 8, y - ui.S, ui.W * 0.84, ui.S * 9, label, fn); y += ui.S * 11; };
    const pct = (v) => Math.round(v * 100) + '%';
    if (this.settingsTab === 0) {
      col('MASTER VOLUME', 'master', 0, 1, 0.05, pct); col('MUSIC VOLUME', 'music', 0, 1, 0.05, pct); col('EFFECTS VOLUME', 'sfx', 0, 1, 0.05, pct);
      col('VOICE CHAT VOLUME', 'voice', 0, 1.5, 0.05, pct); tog('VOICE CHAT', 'voiceOn'); tog('MICROPHONE', 'micOn'); tog('PUSH TO TALK (HOLD X)', 'pushToTalk');
    } else if (this.settingsTab === 1) {
      col('MOVE STRENGTH', 'moveBoost', 1, 2, 0.05); col('JUMP POWER', 'moveSens', 0.7, 1.5, 0.05); col('HAND SENSITIVITY', 'handSens', 0.8, 1.25, 0.05);
      col('PLAYER HEIGHT (CM)', 'height', 120, 210, 1, (v) => Math.round(v) + ''); col('HAND OFFSET (CM)', 'handOffset', -5, 10, 0.5, (v) => v.toFixed(1));
      btn('CALIBRATE HEIGHT (STAND UP STRAIGHT)', () => this.say(G.calibrateHeight()));
      btn('CALIBRATE REACH (ARMS OUT TO SIDES)', () => this.say(G.calibrateReach()));
    } else if (this.settingsTab === 2) {
      tog('SNAP TURN (RIGHT STICK)', 'snapTurn'); col('SNAP TURN ANGLE', 'snapAngle', 15, 90, 15, (v) => Math.round(v) + 'DEG');
      tog('COMFORT VIGNETTE', 'vignette'); tog('HAPTICS', 'haptics'); col('HAPTIC STRENGTH', 'hapticStrength', 0, 1, 0.1, pct);
    } else if (this.settingsTab === 3) {
      const q = ['LOW', 'MEDIUM', 'HIGH'];
      ui.text(ui.S * 8, y + ui.S, 'GRAPHICS', ls, '#ccc');
      q.forEach((label, i) => ui.button(ui.W * 0.45 + i * ui.S * 24, y - ui.S, ui.S * 22, ui.S * 9, label, () => { S.quality = i; G.applySettings(true); }, { active: S.quality === i, scale: Math.max(2, ui.S - 3) }));
      y += ui.S * 11;
      col('BRIGHTNESS', 'brightness', 0.6, 1.6, 0.05, pct); tog('SHOW FPS', 'showFps');
    } else {
      tog('SUBTITLES', 'subtitles'); col('INTERFACE SCALE', 'uiScale', 0.7, 1.5, 0.05, pct); col('INTERFACE DISTANCE', 'uiDist', 0.3, 0.8, 0.05, (v) => v.toFixed(2) + 'M');
      tog('REDUCE FLASHING LIGHTS', 'reduceFlash'); tog('LEFT-HANDED POINTER', 'leftHanded');
    }
    if (this.msg) ui.text(ui.W / 2, ui.H - ui.S * 11, this.msg, Math.max(2, ui.S - 2), '#d8a818', 'center');
  }

  // ------------------------------------------------------------------ stats board
  renderStats(ui) {
    const P = this.game.profile;
    ui.fill(0, 0, ui.W, ui.H, '#0e0e10'); ui.rect(ui.S, ui.S, ui.W - 2 * ui.S, ui.H - 2 * ui.S, '#3a3a3e', ui.S);
    const sc = Math.round(ui.S * 1.6);
    ui.text(ui.S * 8, ui.S * 7, 'LEVEL ' + P.level, sc, '#fff');
    const need = xpForLevel(P.level);
    ui.text(ui.S * 8, ui.S * 7 + sc * 9, P.xp + ' / ' + need + ' XP', ui.S, '#fff');
    const by = ui.S * 7 + sc * 9 + ui.S * 11, bw = ui.W - ui.S * 16;
    ui.rect(ui.S * 8, by, bw, ui.S * 5, '#888', 2);
    ui.fill(ui.S * 8 + 3, by + 3, Math.max(0, (bw - 6) * Math.min(1, P.xp / need)), ui.S * 5 - 6, '#ddd');
    const cy = by + ui.S * 12;
    ui.ctx.fillStyle = '#e8b830'; ui.ctx.beginPath(); ui.ctx.arc(ui.S * 13, cy + ui.S * 4, ui.S * 4, 0, Math.PI * 2); ui.ctx.fill();
    ui.ctx.fillStyle = '#a07818'; ui.ctx.beginPath(); ui.ctx.arc(ui.S * 13, cy + ui.S * 4, ui.S * 2, 0, Math.PI * 2); ui.ctx.fill();
    ui.text(ui.S * 22, cy, P.bolts + ' BOLTS', Math.round(ui.S * 1.2), '#e8b830');
  }

  renderTasks(ui) {
    const G = this.game;
    ui.fill(0, 0, ui.W, ui.H, '#0e0e10'); ui.rect(ui.S, ui.S, ui.W - 2 * ui.S, ui.H - 2 * ui.S, '#3a3a3e', ui.S);
    let y = ui.S * 6;
    const btm = G.room?.mode === 'btm';
    ui.text(ui.S * 7, y, btm ? 'HUNT STATUS' : 'FACILITY TASKS', Math.round(ui.S * 1.2), '#fff'); y += ui.S * 13;
    if (btm) {
      const r = G.round || {};
      const b = r.beacons || {};
      ui.text(ui.S * 7, y, 'PHASE: ' + (r.phase || 'waiting').toUpperCase(), ui.S, '#d8a818'); y += ui.S * 10;
      for (const [k, l] of [['beaconP', 'BEACON - PROCESSING'], ['beaconS', 'BEACON - STORAGE'], ['beaconM', 'BEACON - MINING']]) { ui.text(ui.S * 7, y, (b[k] ? '✓ ' : '• ') + l, ui.S, b[k] ? '#9aff9a' : '#ccc'); y += ui.S * 10; }
      ui.text(ui.S * 7, y, 'CAUGHT ' + (r.caught?.length || 0) + '  ESCAPED ' + (r.escaped?.length || 0), ui.S, '#ccc');
      return;
    }
    if (!G.tasks.length) ui.text(ui.S * 7, y, 'NO ACTIVE TASKS', ui.S, '#888');
    for (const t of G.tasks.slice(0, 5)) {
      ui.text(ui.S * 7, y, '• ' + t.label + (t.goal > 1 ? ' ' + Math.min(t.progress, t.goal) + '/' + t.goal : ''), ui.S, '#fff'); y += ui.S * 9;
      const f = ui.fit(t.desc, ui.W - ui.S * 18, Math.max(2, ui.S - 3)); ui.text(ui.S * 12, y, f.text, f.scale, '#999'); y += ui.S * 10;
    }
    const F = G.fac || {};
    ui.text(ui.S * 7, ui.H - ui.S * 12, 'POWER ' + (F.power ? 'ON' : 'OFF') + '   CRUSHER ' + (F.crusherOn ? 'ON' : 'OFF') + '   FUSE ' + (F.fuseOk ? 'OK' : 'BLOWN'), Math.max(2, ui.S - 2), F.power ? '#9aff9a' : '#ff6a5a');
  }
}

// ------------------------------------------------------------------ mirror (third-person preview)
export class Mirror {
  constructor(game, anchor, GorillaModel) {
    this.game = game; this.anchor = anchor;
    this.model = new GorillaModel({ color: '#2b2b30' });
    game.scene.add(this.model.root);
    this.previewColor = null; this.previewEquip = null; this.t = 0;
  }
  setPreview(color, equipped) { this.previewColor = color; this.previewEquip = equipped; this.refresh(); }
  refresh() {
    const P = this.game.profile;
    this.model.setColor(this.previewColor || P.color || '#2b2b30');
    this.model.setEquipped(this.previewEquip || P.equipped || {});
  }
  update(dt) {
    this.t += dt;
    const base = this.anchor.getWorldPosition(new THREE.Vector3());
    // Face the opposite way from the anchor's -Z so the model looks into the lobby.
    const face = this.anchor.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    const off = (x, y, z) => base.clone().add(new THREE.Vector3(x, y, z).applyQuaternion(face));
    const head = off(0, 1.8 + Math.sin(this.t * 1.5) * 0.01, 0);
    const hq = face.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, Math.sin(this.t * 0.4) * 0.35, 0)));
    const hands = [off(-0.45, 0.8, -0.3), off(0.45, 0.8, -0.3)];
    hands.forEach((h) => (h.quat = face.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.3, 0, 0)))));
    this.model.pose(head, hq, hands, [0.3, 0.1, 0.3, 0.1], 1, dt);
    for (const parts of Object.values(this.model.cosmetics)) for (const p of parts) p.traverse((o) => o.userData.update && o.userData.update(dt, this.t));
  }
}
