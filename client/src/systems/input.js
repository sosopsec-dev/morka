// XR controller input (Quest Touch, xr-standard mapping) + a desktop preview fallback.
import * as THREE from 'three';

const BTN = { trigger: 0, grip: 1, stick: 3, a: 4, b: 5 };

function makeHandState(name) {
  return {
    name, connected: false, source: null, gamepad: null,
    grip: new THREE.Group(), ray: new THREE.Group(),
    trigger: 0, squeeze: 0, a: false, b: false, stickX: 0, stickY: 0, stickClick: false,
    prev: { trigger: 0, squeeze: 0, a: false, b: false, stickClick: false, stickX: 0 },
    pressed: {}, released: {},
  };
}

export class Input {
  constructor(renderer, rig, camera) {
    this.renderer = renderer; this.rig = rig; this.camera = camera;
    this.left = makeHandState('left'); this.right = makeHandState('right');
    this.desktop = false;
    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i);
      rig.add(ray); rig.add(grip);
      const onConn = (e) => {
        const h = e.data.handedness === 'left' ? this.left : this.right;
        h.connected = true; h.source = e.data; h.gamepad = e.data.gamepad;
        h.gripObj = grip; h.rayObj = ray;
      };
      const onDisc = (e) => {
        const h = e.data && e.data.handedness === 'left' ? this.left : this.right;
        h.connected = false; h.source = null; h.gamepad = null;
      };
      ray.addEventListener('connected', onConn); ray.addEventListener('disconnected', onDisc);
    }
    // Desktop preview state.
    this.keys = new Set(); this.mouse = { x: 0, y: 0, down: false, clicked: false, dragging: false, yaw: 0, pitch: 0 };
  }

  enableDesktop(dom) {
    this.desktop = true;
    let lastX = 0, lastY = 0, moved = 0;
    dom.addEventListener('pointerdown', (e) => { this.mouse.down = true; lastX = e.clientX; lastY = e.clientY; moved = 0; });
    window.addEventListener('pointerup', () => { if (this.mouse.down && moved < 6) this.mouse.clicked = true; this.mouse.down = false; });
    window.addEventListener('pointermove', (e) => {
      this.mouse.x = (e.clientX / innerWidth) * 2 - 1; this.mouse.y = -(e.clientY / innerHeight) * 2 + 1;
      if (this.mouse.down) {
        const dx = e.clientX - lastX, dy = e.clientY - lastY; moved += Math.abs(dx) + Math.abs(dy);
        this.mouse.yaw -= dx * 0.004; this.mouse.pitch = THREE.MathUtils.clamp(this.mouse.pitch - dy * 0.004, -1.4, 1.4);
        lastX = e.clientX; lastY = e.clientY;
      }
    });
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  update() {
    for (const h of [this.left, this.right]) {
      h.prev.trigger = h.trigger; h.prev.squeeze = h.squeeze; h.prev.a = h.a; h.prev.b = h.b; h.prev.stickClick = h.stickClick; h.prev.stickX = h.stickX;
      const gp = h.source && h.source.gamepad;
      if (gp) {
        const b = gp.buttons;
        h.trigger = b[BTN.trigger] ? b[BTN.trigger].value : 0;
        h.squeeze = b[BTN.grip] ? b[BTN.grip].value : 0;
        h.stickClick = !!(b[BTN.stick] && b[BTN.stick].pressed);
        h.a = !!(b[BTN.a] && b[BTN.a].pressed); h.b = !!(b[BTN.b] && b[BTN.b].pressed);
        h.stickX = gp.axes.length >= 4 ? gp.axes[2] : (gp.axes[0] || 0);
        h.stickY = gp.axes.length >= 4 ? gp.axes[3] : (gp.axes[1] || 0);
      } else if (!this.desktop) { h.trigger = 0; h.squeeze = 0; h.a = h.b = false; h.stickX = h.stickY = 0; }
      h.pressed = {
        trigger: h.trigger > 0.7 && h.prev.trigger <= 0.7, squeeze: h.squeeze > 0.6 && h.prev.squeeze <= 0.6,
        a: h.a && !h.prev.a, b: h.b && !h.prev.b, stickClick: h.stickClick && !h.prev.stickClick,
        stickRight: h.stickX > 0.7 && h.prev.stickX <= 0.7, stickLeft: h.stickX < -0.7 && h.prev.stickX >= -0.7,
      };
      h.released = { trigger: h.trigger <= 0.5 && h.prev.trigger > 0.5, squeeze: h.squeeze <= 0.4 && h.prev.squeeze > 0.4 };
    }
    if (this.desktop) {
      const r = this.right;
      r.prev.trigger = r.trigger;
      r.trigger = this.mouse.clicked ? 1 : 0; this.mouse.clicked = false;
      r.pressed.trigger = r.trigger > 0.7;
      r.pressed.b = this.keys.has('KeyB') && !this._kb; this._kb = this.keys.has('KeyB');
      this.left.pressed.b = this.keys.has('KeyY') && !this._ky; this._ky = this.keys.has('KeyY');
      this.left.a = this.keys.has('KeyV');
      r.squeeze = this.keys.has('KeyG') ? 1 : 0; r.pressed.squeeze = r.squeeze && !this._kg; r.released.squeeze = !r.squeeze && this._kg; this._kg = !!r.squeeze;
    }
  }

  // World-space pose of a hand's grip (or a synthesized one in desktop mode).
  gripPose(h, outPos, outQuat) {
    if (h.connected && h.gripObj) { h.gripObj.getWorldPosition(outPos); h.gripObj.getWorldQuaternion(outQuat); return true; }
    if (this.desktop) {
      const side = h === this.right ? 1 : -1;
      const off = new THREE.Vector3(side * 0.25, -0.35, -0.45).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(this.rig.scale.x);
      this.camera.getWorldPosition(outPos).add(off);
      this.camera.getWorldQuaternion(outQuat).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.4, 0, side * 1.2)));
      return true;
    }
    return false;
  }
  rayPose(h, outOrigin, outDir) {
    if (h.connected && h.rayObj) {
      h.rayObj.getWorldPosition(outOrigin);
      outDir.set(0, 0, -1).applyQuaternion(h.rayObj.getWorldQuaternion(new THREE.Quaternion())).normalize();
      return true;
    }
    if (this.desktop && h === this.right) {
      const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(this.mouse.x, this.mouse.y), this.camera);
      outOrigin.copy(rc.ray.origin); outDir.copy(rc.ray.direction); return true;
    }
    return false;
  }
  haptic(h, intensity = 0.5, ms = 30) {
    const act = h.source && h.source.gamepad && h.source.gamepad.hapticActuators && h.source.gamepad.hapticActuators[0];
    if (act && act.pulse) { try { act.pulse(intensity, ms); } catch { /* unsupported */ } }
  }
}
