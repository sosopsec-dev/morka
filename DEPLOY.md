# Deploying MORKA

Itch.io only hosts the static client. Multiplayer, saves, owner permissions and voice signalling need the Node server running somewhere with **HTTPS/WSS**. Quest Browser blocks insecure WebSockets from an HTTPS page.

## 1. Deploy the server

Any host that runs a Docker container or Node 22.13+ with a persistent disk works.

**Render (blueprint included)**
1. Push this folder to a GitHub repo.
2. In Render, choose New, then Blueprint, and pick the repo. It reads `render.yaml` (web service, Docker, 1 GB disk at `/data`).
3. Leave `OWNER_ACCOUNT_ID` empty for now. Deploy.
4. Open `https://<your-service>.onrender.com/health`. It should return `{"ok":true,...}`.

**Fly.io**
```bash
fly launch --no-deploy          # uses the Dockerfile
fly volumes create morka_data --size 1
# in fly.toml add:  [mounts] source="morka_data" destination="/data"
fly secrets set IP_HASH_SALT=$(openssl rand -hex 24) ALLOWED_ORIGINS="https://html-classic.itch.zone,*.itch.zone" TRUST_PROXY=1
fly deploy
```

**Your own VPS:** run `docker build -t morka . && docker run -d -p 8787:8787 -v morka:/data --env-file .env morka` behind Caddy or nginx with TLS.

All variables are listed in `.env.example`. Never put secrets in the client.

## 2. Voice chat (TURN)

STUN alone works for many home networks. Players behind symmetric NAT (some mobile hotspots and corporate Wi-Fi) need a **TURN** relay.

Run coturn with `use-auth-secret` and `static-auth-secret=<secret>`, then set:
```
TURN_URLS=turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp
TURN_SECRET=<secret>
```
The server issues short-lived TURN credentials per player, so the secret never reaches the browser.

## 3. Build and upload the client to itch.io

1. Run `npm install && npm run build`. This creates `dist/`.
2. Edit `dist/morka-config.js` and set `serverUrl: 'wss://<your-service>.onrender.com'`. No rebuild is needed.
3. Zip the **contents** of `dist/` so that `index.html` is at the root of the zip.
4. On itch.io, create a new project with Kind: **HTML**. Upload the zip and tick "This file will be played in the browser".
5. Embed options:
   - Set the viewport to 1280×720.
   - Tick **Fullscreen button**.
   - Tick **Mobile friendly**.
6. Add `*.itch.zone` to `ALLOWED_ORIGINS` on the server. It is already the default in `.env.example`.

Itch's game iframe allows WebXR (`xr-spatial-tracking`). If a browser blocks VR or the microphone inside the embed, the game shows an **OPEN IN FULL WINDOW** button that loads the same build top-level.

## 4. Claim the Owner Menu

Open the game, press **B**, go to the ROOM page, and copy your ACCOUNT ID. Set `OWNER_ACCOUNT_ID` on the server and restart. The status line on the start page then shows `CONNECTED - OWNER`.

## 5. Production checklist

- `IP_HASH_SALT` is set to a long random value.
- `TRUST_PROXY=1` behind Render, Fly or nginx.
- The `/data` disk is persistent. Check that progress survives a redeploy.
- `/health` returns `ownerConfigured: true`.
- Test voice between two different networks. If it fails, add TURN.
