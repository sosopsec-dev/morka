// WebSocket client with automatic reconnection and a tiny event bus.
import { PROTOCOL_VERSION } from '../../../shared/constants.js';

const TOKEN_KEY = 'morka.token';

export function serverUrl() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return q;
  const cfg = (window.MORKA_CONFIG && window.MORKA_CONFIG.serverUrl) || '';
  if (cfg) return cfg;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.hostname || 'localhost'}:8787`;
}

export class Net {
  constructor() {
    this.handlers = new Map();
    this.ws = null; this.connected = false; this.welcomed = false;
    this.retry = 0; this.closedByServer = false;
    this.url = serverUrl();
    this.latency = 0; this.clockOffset = 0;
    this.reqSeq = 0; this.pending = new Map();
  }
  on(t, fn) { let a = this.handlers.get(t); if (!a) this.handlers.set(t, a = []); a.push(fn); }
  emit(t, m) { const a = this.handlers.get(t); if (a) for (const fn of a) { try { fn(m); } catch (e) { console.error('[net handler]', t, e); } } }

  connect() {
    this.closedByServer = false;
    this.emit('status', { text: 'CONNECTING TO ' + this.url.replace(/^wss?:\/\//, '') });
    let ws;
    try { ws = new WebSocket(this.url); } catch (e) { this.emit('status', { text: 'BAD SERVER URL', error: true }); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true; this.retry = 0;
      let token = null; try { token = localStorage.getItem(TOKEN_KEY); } catch { /* storage blocked */ }
      this.send({ t: 'hello', v: PROTOCOL_VERSION, token });
      this.pingTimer = setInterval(() => this.send({ t: 'ping', c: performance.now() }), 3000);
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'welcome') {
        this.welcomed = true;
        if (m.token) { try { localStorage.setItem(TOKEN_KEY, m.token); } catch { /* storage blocked */ } }
      } else if (m.t === 'pong') {
        this.latency = performance.now() - m.c; this.clockOffset = m.s - (Date.now() - this.latency / 2);
      } else if (m.t === 'kicked' || m.t === 'banned' || m.t === 'fatal') {
        this.closedByServer = true;
      } else if (m.t === 'admin.result' && m.req && this.pending.has(m.req)) {
        const cb = this.pending.get(m.req); this.pending.delete(m.req); cb(m);
      }
      this.emit(m.t, m);
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      const was = this.connected; this.connected = false; this.welcomed = false;
      this.emit('disconnected', { was });
      if (this.closedByServer) return;
      const delay = Math.min(10000, 800 * Math.pow(1.6, this.retry++));
      this.emit('status', { text: 'CONNECTION LOST - RETRYING IN ' + Math.ceil(delay / 1000) + 'S', error: true });
      setTimeout(() => this.connect(), delay);
    };
    ws.onerror = () => {};
  }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  // Admin request with a promise for the result.
  admin(a, args = {}) {
    return new Promise((resolve) => {
      const req = ++this.reqSeq; this.pending.set(req, resolve);
      this.send({ t: 'admin', a, req, ...args });
      setTimeout(() => { if (this.pending.has(req)) { this.pending.delete(req); resolve({ ok: false, msg: 'NO RESPONSE FROM SERVER' }); } }, 6000);
    });
  }
  serverNow() { return Date.now() + this.clockOffset; }
}
