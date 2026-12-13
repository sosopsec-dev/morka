# MORKA — Mine. Explore. Survive.

Multiplayer VR facility-survival game for **Meta Quest Browser** (WebXR), built with Three.js and a Node.js authoritative server. The client is a static HTML5 build for **itch.io**. The server runs on your own host (see `DEPLOY.md`).

## What is in this build

| Area | Implemented |
|---|---|
| **Movement** | Gorilla-style arm locomotion only (no stick walking, no teleport). Virtual hands are swept against the world. A planted hand moves the body. Releasing turns your motion into a capped jump. Includes wall pushing, climbing, a sliding head collider, and anti-tunnelling. Optional snap turn (comfort). Height and reach calibration, movement and hand sensitivity, and a hand offset setting. |
| **Player model** | Low-poly gorilla with a big head, mask face, grey chest and long IK arms with modelled hands. Body colour and cosmetics are customisable. First-person forearms and hands. Each character is merged into one skinned mesh, so it costs 2–3 draw calls. |
| **Facility** | Voxel-built complex with the central lobby (MORKA wall logo, yellow-railed walkways, stairs, red-band tower, mine dome with emblem, menu board, stats board). It also has the mining cavern (stepped rock, ledges, rails, lanterns), processing (conveyor, ore intake, crusher, lever panel, catwalk, fuse box), storage (shelving aisles), and maintenance (generator, machinery rows, breakers, containment cage). Two loop tunnels have closable blast doors. Lighting is baked per vertex, and characters are lit dynamically. |
| **Monsters** | **Crawler** (thin, hunched, quick, climbs ledges, hears well), **Brute** (huge, slow-turning, sees far, smashes closed doors) and **Shifter** (playable: skull, branching head appendages, long claws). Each is a separate rig with its own gait, animations and synthesised voice and footsteps. |
| **AI** | Server-side state machine: idle, patrol, investigate (sound), chase (sight with line-of-sight), search, then back to patrol. It uses A* over a navigation graph. Monsters react to mining, machinery, thrown objects, doors and loud movement. They never get player positions they haven't perceived. The lobby is a safe zone. |
| **Normal Mode** | Physical pickaxe mining of 4 ore types with depletion and respawn. You carry ore to the intake, which is processed if power is on, the crusher is running and the fuse is OK. Rotating tasks: restore power (3 breakers), start the crusher, deliver ore, replace the fuse, ship a supply crate, purge vents (turn a valve), and a rare morkite task. Bolts, XP, levels and achievements. |
| **Be the Monster** | 2+ players. One becomes the Shifter (random or forced). Survivors turn on 3 beacons to open the freight lift and escape. There is a prep countdown, round timer, catching by touch (server-validated), spectating, rewards, and a return to the lobby. |
| **Multiplayer** | Public matchmaking per mode, private rooms with 5-character join codes, capacity, a 30 s reconnect grace period, and duplicate-login handling. Server-authoritative objects, deposits, doors, tasks and rounds. Poses are validated for speed, wall clipping, sustained flight, hand reach and frozen state. |
| **Voice** | WebRTC proximity voice: HRTF-spatialised per player, distance attenuation, push-to-talk (hold X), per-player and global mute, a moderator mute that is enforced for everyone, and volume settings. |
| **Owner Menu** | Wrist panel in the reference style: 16 pages and 68 listed functions (size, movement, fly, noclip, abilities, monster transformation in Normal Mode, lobby control, player management, discipline with confirmations, visuals, teleport, moderators, bans, action log, menu settings). The server checks and logs every action. |
| **Moderator Menu** | Separate panel. The owner assigns permissions per moderator (view players, mute, warn, kick, reports, spectate, history). Moderators can never target the owner, and cannot target other moderators. |
| **Shop / customise** | 23 cosmetics across 6 slots, bought with Bolts earned in game (no real money). Colour presets and HEX input, a name editor with filtering, and a live preview mirror. |
| **Social safety** | Player tablet (B): mute, block, report (rate-limited), name filter, stuck-respawn. |
| **Audio** | Everything is synthesised with Web Audio: ambience, creaks, machinery, per-surface hand taps, mining, doors, UI, and the monster voices. Subtitles are optional. |

## Controls (Quest Touch)

- **Move:** push the floor and walls with your hands.
- **Grip:** grab objects, levers and valves.
- **Trigger:** select on menus (pointer), and flip switches or press buttons. You can also poke panels with your finger.
- **Y (left):** Owner/Moderator wrist menu, for those roles only. You can also tap the yellow wrist button.
- **B (right):** player tablet.
- **X (hold):** push-to-talk, when it is enabled.
- **A:** monster ability while transformed (Crawler lunge, Brute ground slam).
- **Right stick:** snap turn. Clicking it while spectating switches target.
- **Owner fly:** hold the right trigger to fly where you point.

## Becoming the owner

1. Deploy the server (`DEPLOY.md`) and open the game once.
2. Press **B** and go to the ROOM page. Read your **ACCOUNT ID** (for example `P-6FED40B8`).
3. Set `OWNER_ACCOUNT_ID=P-6FED40B8` in the server environment and restart it.

Your browser keeps a random login token. Only its hash is stored on the server, and the owner check happens on the server for every action. Changing your display name, local storage or client code does not grant anything. Keep in mind that anyone who copies your token (by using your headset's browser profile) logs in as you.

## Develop

```bash
npm install
npm run server            # ws://localhost:8787  (set OWNER_ACCOUNT_ID to test owner tools)
npm run dev               # http://localhost:5173  (desktop preview button for non-VR checks)
npm test                  # server integration tests + AI + locomotion tests
npm run build             # dist/ for itch.io
```

## Project layout

```
shared/    map (single source of truth: grid, colliders, nav, props), collision, constants, cosmetics
server/    index (accounts, matchmaking, signalling), room (simulation), ai, admin, db, physics, tasks
client/    index.html, morka-config.js (server URL), src/ (game, world, models, systems, ui, net, audio)
```
