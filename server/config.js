// Server configuration from environment variables. Secrets only ever live here.
import fs from 'node:fs';
import path from 'node:path';

// Minimal .env loader (no dependency). Real environment variables win.
const envFile = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  port: parseInt(process.env.PORT || '8787', 10),
  dbPath: process.env.DB_PATH || path.resolve(process.cwd(), 'data/morka.sqlite'),
  // Public account ID (e.g. P-7KX3Q2AB) that receives owner permissions. Never a password.
  ownerAccountId: (process.env.OWNER_ACCOUNT_ID || '').trim().toUpperCase(),
  // Allowed browser origins for the WebSocket (itch.io CDN + your own domain). Empty = allow all (dev only).
  allowedOrigins: list(process.env.ALLOWED_ORIGINS),
  trustProxy: process.env.TRUST_PROXY === '1',
  ipHashSalt: process.env.IP_HASH_SALT || 'morka-dev-salt-change-me',
  // WebRTC ICE configuration for proximity voice.
  stunUrls: list(process.env.STUN_URLS || 'stun:stun.l.google.com:19302'),
  turnUrls: list(process.env.TURN_URLS),
  turnSecret: process.env.TURN_SECRET || '',        // coturn "use-auth-secret" shared secret
  turnTtl: parseInt(process.env.TURN_TTL || '86400', 10),
  serveStatic: process.env.SERVE_STATIC || '',      // optional: path to built client (dist) for single-host deploys
  production: process.env.NODE_ENV === 'production',
};

if (config.production && config.ipHashSalt === 'morka-dev-salt-change-me') {
  console.warn('[config] IP_HASH_SALT is the default value. Set a random value in production.');
}
if (!config.ownerAccountId) {
  console.warn('[config] OWNER_ACCOUNT_ID is not set. Nobody will have owner permissions until you set it.');
}
