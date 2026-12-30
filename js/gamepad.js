'use strict';

// Gamepad input core. No DOM reads and no clock reads: the game passes the pad
// list, callbacks and frame time. Slots follow the player index: pad 0 controls
// P1, pad 1 controls P2. Left stick or D-pad drives, right stick aims the
// turret, RT / A fires, X / LB lays a mine, Start pauses. In menus the D-pad
// or left stick moves focus, A confirms and B goes back.

const PAD_DEADZONE = 0.22;
const PAD_AIM_DEADZONE = 0.25;
const PAD_MENU_AXIS = 0.5;
const PAD_PRESS = 0.3;
const PAD_MENU_REPEAT_MS = 250;

const PAD_BTN = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9,
  UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
};

function padStick(x, y, deadzone) {
  const len = Math.hypot(x, y);
  if (!(len > deadzone)) return { x: 0, y: 0, mag: 0, angle: null };
  const mag = Math.min(1, (len - deadzone) / (1 - deadzone));
  return { x: x / len, y: y / len, mag, angle: Math.atan2(y, x) };
}

class GamepadAdapter {
  constructor() {
    this.pads = [null, null];
    this.prev = [null, null];
    this.neutral = [true, true];
    this.pendingFire = [0, 0];
    this.pendingMine = [0, 0];
    this.aimHeading = [null, null];
    this.moveAngle = [null, null];
    this.startDown = [false, false];
    this.lastDir = [null, null];
    this.nextRepeat = [{}, {}];
    this.time = 0;
  }

  static pressed(pad, index) {
    const b = pad.buttons && pad.buttons[index];
    if (!b) return false;
    return b.pressed === true || (b.value ?? 0) > PAD_PRESS;
  }

  // A focus change or resume must not turn a held stick into movement: the
  // slot stays neutral until one sample with no input arrives.
  reset() {
    for (let s = 0; s < 2; s++) {
      this.neutral[s] = true;
      this.pendingFire[s] = 0;
      this.pendingMine[s] = 0;
      this.aimHeading[s] = null;
      this.moveAngle[s] = null;
      this.prev[s] = null;
      this.lastDir[s] = null;
      this.nextRepeat[s] = {};
    }
  }

  // list: the result of navigator.getGamepads() (or a synthetic pad list).
  // cb: { onStart, isMenuActive, onMenu, onConfirm, onBack, onFire, onActivity }
  poll(list, cb = {}, dtMs = 16) {
    this.time += dtMs;
    const pads = [];
    try {
      if (list) for (const p of list) if (p && p.connected !== false) pads.push(p);
    } catch (e) { /* gamepad access can be blocked by policy */ }

    const menu = cb.isMenuActive?.() === true;

    for (let s = 0; s < 2; s++) {
      const pad = pads[s] || null;
      if (pad !== this.pads[s]) {
        this.pads[s] = pad;
        this.neutral[s] = true;
        this.pendingFire[s] = 0;
        this.pendingMine[s] = 0;
        this.aimHeading[s] = null;
        this.moveAngle[s] = null;
        this.prev[s] = null;
        this.startDown[s] = false;
        this.lastDir[s] = null;
        this.nextRepeat[s] = {};
      }
      if (!pad) continue;
      const btn = i => GamepadAdapter.pressed(pad, i);
      const axes = pad.axes || [];

      const start = btn(PAD_BTN.START);
      if (start && !this.startDown[s]) cb.onStart?.(s);
      this.startDown[s] = start;

      if (menu) {
        this.neutral[s] = true;
        this.pendingFire[s] = 0;
        this.pendingMine[s] = 0;
        this.moveAngle[s] = null;
        const x = axes[0] ?? 0, y = axes[1] ?? 0;
        let dir = null;
        if (btn(PAD_BTN.UP) || y < -PAD_MENU_AXIS) dir = 'up';
        else if (btn(PAD_BTN.DOWN) || y > PAD_MENU_AXIS) dir = 'down';
        else if (btn(PAD_BTN.LEFT) || x < -PAD_MENU_AXIS) dir = 'left';
        else if (btn(PAD_BTN.RIGHT) || x > PAD_MENU_AXIS) dir = 'right';
        if (dir) {
          const due = this.nextRepeat[s][dir];
          if (this.lastDir[s] !== dir || (due !== undefined && this.time >= due)) {
            this.lastDir[s] = dir;
            this.nextRepeat[s][dir] = this.time + PAD_MENU_REPEAT_MS;
            cb.onMenu?.(dir, s);
            cb.onActivity?.();
          }
        } else {
          this.lastDir[s] = null;
          this.nextRepeat[s] = {};
        }
        const a = btn(PAD_BTN.A), b = btn(PAD_BTN.B);
        const prev = this.prev[s] || { a: false, b: false };
        if (a && !prev.a) { cb.onConfirm?.(s); cb.onActivity?.(); }
        if (b && !prev.b) { cb.onBack?.(s); cb.onActivity?.(); }
        this.prev[s] = { a, b };
        continue;
      }

      this.lastDir[s] = null;
      this.nextRepeat[s] = {};

      const left = padStick(axes[0] ?? 0, axes[1] ?? 0, PAD_DEADZONE);
      const right = padStick(axes[2] ?? 0, axes[3] ?? 0, PAD_AIM_DEADZONE);
      const dpadX = (btn(PAD_BTN.RIGHT) ? 1 : 0) - (btn(PAD_BTN.LEFT) ? 1 : 0);
      const dpadY = (btn(PAD_BTN.DOWN) ? 1 : 0) - (btn(PAD_BTN.UP) ? 1 : 0);
      const fire = btn(PAD_BTN.RT) || btn(PAD_BTN.A);
      const mine = btn(PAD_BTN.X) || btn(PAD_BTN.LB);
      const any = left.mag > 0 || right.mag > 0 || dpadX !== 0 || dpadY !== 0 || fire || mine;
      if (any) cb.onActivity?.();

      const prev = this.prev[s] || { fire: false, mine: false };
      if (this.neutral[s]) {
        if (!any) this.neutral[s] = false;
        this.moveAngle[s] = null;
        this.prev[s] = { fire, mine };
        continue;
      }

      if (left.mag > 0) this.moveAngle[s] = left.angle;
      else if (dpadX || dpadY) this.moveAngle[s] = Math.atan2(dpadY, dpadX);
      else this.moveAngle[s] = null;

      if (right.mag > 0) this.aimHeading[s] = right.angle;

      if (fire && !prev.fire) {
        this.pendingFire[s] = Math.min(1, this.pendingFire[s] + 1);
        cb.onFire?.(s);
      }
      if (mine && !prev.mine) this.pendingMine[s] = Math.min(1, this.pendingMine[s] + 1);
      this.prev[s] = { fire, mine };
    }
  }

  isConnected(slot) {
    return this.pads[slot] !== null;
  }

  // Consumed once per fire/mine press; stick movement and aim persist.
  readStep(slot) {
    if (!this.pads[slot] || this.neutral[slot]) return null;
    const fireOnce = this.pendingFire[slot] > 0;
    if (fireOnce) this.pendingFire[slot]--;
    const mineOnce = this.pendingMine[slot] > 0;
    if (mineOnce) this.pendingMine[slot]--;
    return {
      moveAngle: this.moveAngle[slot],
      aim: this.aimHeading[slot],
      fireOnce,
      mineOnce,
    };
  }
}
