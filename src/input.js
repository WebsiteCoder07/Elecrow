// ============================================================
// VESPER BAY — unified keyboard / mouse / gamepad input
// ============================================================

export const Input = {
  keys: new Set(),
  pressed: new Set(),
  mouseDX: 0,
  mouseDY: 0,
  locked: false,
  pad: { active: false, moveX: 0, moveY: 0, lookX: 0, lookY: 0, throttle: 0, brake: 0, prevButtons: {} },

  attach(canvas, onLockChange) {
    window.addEventListener('keydown', e => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { this.keys.add(e.code); this.pressed.add(e.code); }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); });
    document.addEventListener('mousemove', e => {
      if (this.locked) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; }
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (onLockChange) onLockChange(this.locked);
    });
    canvas.addEventListener('click', () => {
      if (!this.locked && this.lockAllowed) this.requestLock(canvas);
    });
  },
  lockAllowed: false,
  requestLock(canvas) {
    try {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { /* browser cooldown; user can click to lock */ });
    } catch (e) { /* unsupported */ }
  },
  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  },
  isDown(code) { return this.keys.has(code); },
  wasPressed(code) { return this.pressed.has(code); },
  consumeMouse() {
    const r = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0; this.mouseDY = 0;
    return r;
  },

  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) { this.pad.active = false; return; }
    this.pad.active = true;
    const dz = v => Math.abs(v) < 0.12 ? 0 : v;
    this.pad.moveX = dz(gp.axes[0] || 0);
    this.pad.moveY = dz(gp.axes[1] || 0);
    this.pad.lookX = dz(gp.axes[2] || 0);
    this.pad.lookY = dz(gp.axes[3] || 0);
    this.pad.throttle = gp.buttons[7]?.value || 0;
    this.pad.brake = gp.buttons[6]?.value || 0;
    // edge-detect buttons into the pressed set
    const map = { 0: 'PadA', 1: 'PadB', 2: 'PadX', 3: 'PadY', 4: 'PadLB', 5: 'PadRB', 9: 'PadStart', 8: 'PadBack' };
    for (const [idx, name] of Object.entries(map)) {
      const down = gp.buttons[idx]?.pressed;
      if (down && !this.pad.prevButtons[name]) this.pressed.add(name);
      this.pad.prevButtons[name] = down;
    }
  },

  endFrame() { this.pressed.clear(); },
};
