# Test status

## Automated (run `npm test`): 22 tests, all passing

- **Server, with real WebSocket clients:**
  - Account creation and token login.
  - The owner role comes only from `OWNER_ACCOUNT_ID`.
  - All 11 sampled owner actions are rejected for normal players, and the rejections are logged.
  - Renaming to "OWNER" is filtered and grants nothing.
  - Owner self-powers apply and are clamped.
  - Kick needs confirmation.
  - Ban blocks reconnect; unban restores access.
  - Moderators get only the permissions they are assigned, can't target the owner, and can't promote themselves.
  - Private rooms and join codes; a locked lobby rejects new players.
  - Speed-hack and wall-clip corrections.
  - Owner monster transform is replicated, and the lobby safe zone is respected.
  - Be the Monster round lifecycle with catching.
  - Mining and grab distance validation, shop purchase rules, colour validation.
- **AI:** patrol movement, hearing a mining noise leads to investigating, sight leads to chasing and catching, the lobby safe zone is ignored as a target, and Crawler and Brute have different parameters.
- **Locomotion:**
  - Hands on the floor hold you up; raising them lowers you.
  - Push and release gives a capped jump.
  - 400 frames of hostile flailing against a wall never tunnels through it.
  - Frozen players don't move.

## Checked in a real browser (Chrome, desktop preview, two separate clients)

- Facility, models, menus, the HUD and the wrist menus render with no runtime errors.
- Both clients join the same room and see each other. Owner scale and Brute transformation replicate to the other client.
- A normal player's owner request is denied.
- A Be the Monster round assigns the Shifter: claws, cage spawn, prep timer.
- Main menu pointer clicks work.

## NOT yet tested (needs your hardware or deployment)

- **No Meta Quest hardware was available.** The WebXR session, controller mapping, haptics, arm-locomotion feel, frame rate on Quest 2/3 and wrist-menu ergonomics have not been tested on a headset.
- **Voice chat** has not been tested between two real devices or networks. It needs HTTPS, microphone permission and, for some networks, a TURN server.
- **Deployment** (Render/Fly plus itch.io upload) has not been done; follow `DEPLOY.md`.
- Performance numbers come from a software renderer only. Expect roughly 80–150 draw calls and 20–40k triangles per view. Measure on device with the owner FPS and debug overlay.
