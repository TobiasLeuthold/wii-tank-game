'use strict';

// Gesture core for solo touch controls. No DOM access and no clock reads:
// the UI passes pointer offsets (CSS px from the press point) and event times.

const TOUCH_RADIUS = 56;       // CSS px
const TOUCH_DRAG = 10;         // CSS px, marks a drag; suppresses tap after any drag
const TOUCH_TAP_MS = 250;
const TOUCH_DEADZONE = 0.22;   // fraction of radius
const TOUCH_FIRE_ON = 0.85;    // fraction of radius
const TOUCH_FIRE_OFF = 0.70;   // hysteresis: max(0.35, ON - 0.15)

class TouchAdapter {
  constructor() {
    this.movement = null;
    this.aiming = null;
    this.aimHeading = null;
    this.holdFire = false;
    this.pendingTaps = 0;
    this.pendingMines = 0;
  }

  begin(control, pointerId, x, y, time) {
    if (control !== 'move' && control !== 'aim') return false;
    if (this.find(pointerId) !== null) return false;
    if ((control === 'move' ? this.movement : this.aiming) !== null) return false;
    const gesture = {
      control, id: pointerId,
      startX: x, startY: y, x, y,
      startedAt: time, dragged: false,
    };
    if (control === 'move') this.movement = gesture;
    else { this.aiming = gesture; this.holdFire = false; }
    return true;
  }

  move(pointerId, x, y) {
    const g = this.find(pointerId);
    if (!g) return;
    g.x = x; g.y = y;
    if (g.control !== 'aim') return;
    if (Math.hypot(x - g.startX, y - g.startY) > TOUCH_DRAG) g.dragged = true;
    const len = Math.hypot(x, y);
    if (len / TOUCH_RADIUS >= TOUCH_DEADZONE) this.aimHeading = Math.atan2(y, x);
    this.updateHoldFire();
  }

  updateHoldFire() {
    if (!this.aiming) { this.holdFire = false; return; }
    const mag = Math.min(1, Math.hypot(this.aiming.x, this.aiming.y) / TOUCH_RADIUS);
    if (mag > TOUCH_FIRE_ON) this.holdFire = true;
    else if (mag < TOUCH_FIRE_OFF) this.holdFire = false;
  }

  end(pointerId, x, y, time) {
    this.move(pointerId, x, y);
    const g = this.find(pointerId);
    if (!g) return;
    if (g.control === 'aim') {
      const duration = time - g.startedAt;
      if (!g.dragged && duration >= 0 && duration <= TOUCH_TAP_MS) this.pendingTaps++;
      this.aiming = null;
      this.holdFire = false;
    } else {
      this.movement = null;
    }
  }

  cancel(pointerId) {
    const g = this.find(pointerId);
    if (!g) return;
    if (g.control === 'move') this.movement = null;
    else { this.aiming = null; this.holdFire = false; }
  }

  pressMine() {
    this.pendingMines++;
  }

  readStep() {
    let moveAngle = null;
    if (this.movement) {
      const len = Math.hypot(this.movement.x, this.movement.y);
      if (len / TOUCH_RADIUS >= TOUCH_DEADZONE) moveAngle = Math.atan2(this.movement.y, this.movement.x);
    }
    this.updateHoldFire();
    const tap = this.pendingTaps > 0;
    if (tap) this.pendingTaps--;
    const mine = this.pendingMines > 0;
    if (mine) this.pendingMines--;
    return {
      moveAngle,
      aim: this.aimHeading,
      tap,
      autoFire: this.holdFire,
      mine,
    };
  }

  clearGestures() {
    this.movement = null;
    this.aiming = null;
    this.holdFire = false;
    this.pendingTaps = 0;
    this.pendingMines = 0;
  }

  reset() {
    this.clearGestures();
    this.aimHeading = null;
  }

  activePointerCount() {
    return (this.movement ? 1 : 0) + (this.aiming ? 1 : 0);
  }

  isHoldFiring() {
    return this.holdFire;
  }

  find(pointerId) {
    if (this.movement && this.movement.id === pointerId) return this.movement;
    if (this.aiming && this.aiming.id === pointerId) return this.aiming;
    return null;
  }
}
