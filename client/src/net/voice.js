// Proximity voice chat: WebRTC peer mesh (signalled through the game server),
// each remote stream spatialised with an HRTF PannerNode at that player's head.
export class Voice {
  constructor(game) {
    this.game = game; this.net = game.net; this.audio = game.audio;
    this.peers = new Map();         // id -> {pc, panner, gain, el, makingOffer}
    this.local = null; this.ice = []; this.enabled = false;
    this.status = 'VOICE OFF'; this.modMutedSelf = false; this.modMuted = new Set();
    this.talking = false; this.analyser = null; this.levelBuf = null;
    this.net.on('rtc', (m) => this.onSignal(m));
    this.net.on('vmute', (m) => {
      if (m.id === this.game.myId) { this.modMutedSelf = m.muted; this.updateTrack(); }
      if (m.muted) this.modMuted.add(m.id); else this.modMuted.delete(m.id);
      this.applyGains();
    });
  }

  async start(iceServers) {
    this.ice = iceServers || [];
    const S = this.game.settings;
    if (!S.voiceOn) { this.stop(); this.status = 'VOICE OFF'; return; }
    this.enabled = true;
    if (S.micOn && !this.local) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { this.status = 'MICROPHONE NOT AVAILABLE (NEEDS HTTPS)'; }
      else {
        try {
          this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
          const src = this.audio.ctx.createMediaStreamSource(this.local);
          this.analyser = this.audio.ctx.createAnalyser(); this.analyser.fftSize = 512; src.connect(this.analyser);
          this.levelBuf = new Uint8Array(this.analyser.fftSize);
          for (const p of this.peers.values()) this.addLocalTracks(p);
          this.status = 'VOICE ON';
        } catch (e) { this.status = window.top !== window.self ? 'MIC BLOCKED IN EMBED - OPEN IN FULL WINDOW' : 'MICROPHONE PERMISSION DENIED'; console.warn('[voice] mic', e); }
      }
    } else if (!S.micOn) this.status = 'LISTENING ONLY (MIC OFF)';
    this.updateTrack();
    this.sync();
  }

  stop() {
    this.enabled = false;
    for (const id of [...this.peers.keys()]) this.close(id);
    if (this.local) { this.local.getTracks().forEach((t) => t.stop()); this.local = null; }
  }

  // Ensure we have a connection to every player in the room (lower id offers).
  sync() {
    if (!this.enabled) return;
    const ids = new Set(this.game.roster.map((p) => p.id).filter((id) => id !== this.game.myId));
    for (const id of [...this.peers.keys()]) if (!ids.has(id)) this.close(id);
    for (const id of ids) if (!this.peers.has(id)) this.create(id);
  }

  create(id) {
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const ctx = this.audio.ctx;
    const gain = ctx.createGain(); const panner = this.audio.panner(null, { ref: 1.5, roll: 1.4, max: 30 });
    gain.connect(panner); panner.connect(this.audio.voiceBus);
    const peer = { pc, gain, panner, el: null, src: null, makingOffer: false, id };
    pc.onnegotiationneeded = () => this.offer(peer, id);
    pc.onicecandidate = (e) => { if (e.candidate) this.net.send({ t: 'rtc', to: id, d: { type: 'ice', c: e.candidate } }); };
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      // Chrome needs the remote stream attached to a (muted) media element before Web Audio receives data.
      peer.el = new Audio(); peer.el.muted = true; peer.el.srcObject = stream; peer.el.play().catch(() => {});
      if (peer.src) try { peer.src.disconnect(); } catch { /* replaced */ }
      peer.src = ctx.createMediaStreamSource(stream); peer.src.connect(gain);
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { this.close(id); setTimeout(() => this.sync(), 3000); } };
    this.peers.set(id, peer);
    this.addLocalTracks(peer);
    if (!this.local) pc.addTransceiver('audio', { direction: 'recvonly' });
    this.applyGains();
    return peer;
  }
  addLocalTracks(peer) {
    if (!this.local) return;
    const senders = peer.pc.getSenders();
    for (const t of this.local.getAudioTracks()) if (!senders.some((s) => s.track === t)) peer.pc.addTrack(t, this.local);
  }
  async offer(peer, id) {
    try {
      peer.makingOffer = true;
      await peer.pc.setLocalDescription(await peer.pc.createOffer({ offerToReceiveAudio: true }));
      this.net.send({ t: 'rtc', to: id, d: { type: 'sdp', sdp: peer.pc.localDescription } });
    } catch (e) { console.warn('[voice] offer', e); } finally { peer.makingOffer = false; }
  }
  async onSignal(m) {
    if (!this.enabled) return;
    let peer = this.peers.get(m.from);
    if (!peer) peer = this.create(m.from);
    const pc = peer.pc;
    try {
      if (m.d.type === 'sdp') {
        const desc = m.d.sdp;
        const polite = this.game.myId > m.from;
        const collision = desc.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
        if (collision && !polite) return;
        await pc.setRemoteDescription(desc);
        if (desc.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          this.net.send({ t: 'rtc', to: m.from, d: { type: 'sdp', sdp: pc.localDescription } });
        }
      } else if (m.d.type === 'ice' && m.d.c) {
        await pc.addIceCandidate(m.d.c).catch(() => {});
      }
    } catch (e) { console.warn('[voice] signal', e); }
  }
  close(id) {
    const p = this.peers.get(id); if (!p) return;
    try { p.pc.close(); } catch { /* closed */ }
    try { p.gain.disconnect(); p.panner.disconnect(); } catch { /* gone */ }
    if (p.el) { p.el.srcObject = null; }
    this.peers.delete(id);
  }

  applyGains() {
    const S = this.game.settings;
    for (const [id, p] of this.peers) {
      const muted = S.globalMute || this.game.localMutes.has(id) || this.game.blocked.has(id) || this.modMuted.has(id);
      p.gain.gain.value = muted ? 0 : 1;
    }
  }
  updateTrack() {
    if (!this.local) return;
    const S = this.game.settings;
    const on = S.micOn && !this.modMutedSelf && (!S.pushToTalk || this.pttHeld);
    for (const t of this.local.getAudioTracks()) t.enabled = on;
  }
  setPushToTalk(held) { if (held !== this.pttHeld) { this.pttHeld = held; this.updateTrack(); } }

  update(remoteHeads) {
    if (!this.enabled) return;
    for (const [id, p] of this.peers) { const h = remoteHeads.get(id); if (h) this.audio.place(p.panner, h); }
    if (this.analyser && this.local && this.local.getAudioTracks()[0]?.enabled) {
      this.analyser.getByteTimeDomainData(this.levelBuf);
      let peak = 0; for (let i = 0; i < this.levelBuf.length; i += 4) peak = Math.max(peak, Math.abs(this.levelBuf[i] - 128));
      this.talking = peak > 10;
    } else this.talking = false;
  }
}
