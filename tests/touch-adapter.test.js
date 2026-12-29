'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadTouchModule() {
  const file = path.join(__dirname, '..', 'js', 'touch.js');
  const code = fs.readFileSync(file, 'utf8') +
    '\n;globalThis.__touch = { TouchAdapter, TOUCH_RADIUS, TOUCH_DRAG, TOUCH_TAP_MS, TOUCH_DEADZONE, TOUCH_FIRE_ON, TOUCH_FIRE_OFF };';
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx, { filename: 'js/touch.js' });
  return ctx.__touch;
}

const {
  TouchAdapter, TOUCH_RADIUS, TOUCH_DRAG, TOUCH_TAP_MS, TOUCH_DEADZONE, TOUCH_FIRE_ON, TOUCH_FIRE_OFF,
} = loadTouchModule();
const R = TOUCH_RADIUS;

function near(actual, expected, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`);
}

test('constants match the locked touch values', () => {
  assert.equal(TOUCH_RADIUS, 56);
  assert.equal(TOUCH_DRAG, 10);
  assert.equal(TOUCH_TAP_MS, 250);
  assert.equal(TOUCH_DEADZONE, 0.22);
  assert.equal(TOUCH_FIRE_ON, 0.85);
  assert.equal(TOUCH_FIRE_OFF, 0.70);
});

test('short aim tap queues one shot and consumes it once', () => {
  const a = new TouchAdapter();
  assert.equal(a.begin('aim', 1, 0, 0, 1000), true);
  a.end(1, 0, 0, 1200);
  const s = a.readStep();
  assert.equal(s.tap, true);
  assert.equal(a.readStep().tap, false);
});

test('tap duration limit is 250 ms inclusive and negative durations do not tap', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.end(1, 0, 0, 250);
  assert.equal(a.readStep().tap, true);

  a.begin('aim', 2, 0, 0, 0);
  a.end(2, 0, 0, 251);
  assert.equal(a.readStep().tap, false);

  a.begin('aim', 3, 0, 0, 100);
  a.end(3, 0, 0, 50);
  assert.equal(a.readStep().tap, false);
});

test('tap movement limit is 10 px inclusive; more suppresses the tap', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, 10, 0);
  a.end(1, 10, 0, 100);
  assert.equal(a.readStep().tap, true);

  a.begin('aim', 2, 0, 0, 0);
  a.end(2, 10.01, 0, 100);
  assert.equal(a.readStep().tap, false);
});

test('move pad never queues a tap', () => {
  const a = new TouchAdapter();
  a.begin('move', 1, 0, 0, 0);
  a.end(1, 0, 0, 50);
  assert.equal(a.readStep().tap, false);
});

test('drag cancels a tap even after returning to the start point', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, 20, 0);
  a.move(1, 0, 0);
  a.end(1, 0, 0, 100);
  assert.equal(a.readStep().tap, false);
});

test('aim heading persists after release and across move gestures', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, 0, -40);
  a.end(1, 0, -40, 200);
  let s = a.readStep();
  assert.equal(s.tap, false);
  near(s.aim, -Math.PI / 2);

  a.begin('move', 2, 0, 0, 300);
  a.move(2, 50, 50);
  a.end(2, 50, 50, 400);
  s = a.readStep();
  near(s.aim, -Math.PI / 2);
  assert.equal(s.moveAngle, null);
});

test('move deadzone and angle; aim deadzone keeps old heading', () => {
  const a = new TouchAdapter();
  a.begin('move', 1, 0, 0, 0);
  a.move(1, R * 0.21, 0);
  assert.equal(a.readStep().moveAngle, null);
  a.move(1, R * 0.22, 0);
  near(a.readStep().moveAngle, 0);
  a.move(1, 0, -R * 0.9);
  near(a.readStep().moveAngle, -Math.PI / 2);

  const b = new TouchAdapter();
  b.begin('aim', 1, 0, 0, 0);
  b.move(1, R * 0.2, 0);
  assert.equal(b.readStep().aim, null);
  b.move(1, 0, R * 0.5);
  near(b.readStep().aim, Math.PI / 2);
  b.move(1, 0, 0);
  near(b.readStep().aim, Math.PI / 2);
});

test('auto-fire uses 0.85 on and 0.70 off thresholds', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, R * 0.84, 0);
  assert.equal(a.readStep().autoFire, false);
  a.move(1, R * 0.86, 0);
  assert.equal(a.readStep().autoFire, true);
  a.move(1, R * 0.72, 0);
  assert.equal(a.readStep().autoFire, true);
  a.move(1, R * 0.69, 0);
  assert.equal(a.readStep().autoFire, false);
  a.move(1, R * 0.86, 0);
  assert.equal(a.readStep().autoFire, true);
});

test('lifting or cancelling the aim pad stops auto-fire and never adds a tap', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, R, 0);
  assert.equal(a.readStep().autoFire, true);
  a.end(1, R, 0, 100);
  let s = a.readStep();
  assert.equal(s.autoFire, false);
  assert.equal(s.tap, false);

  a.begin('aim', 2, 0, 0, 100);
  a.move(2, R, 0);
  assert.equal(a.readStep().autoFire, true);
  a.cancel(2);
  s = a.readStep();
  assert.equal(s.autoFire, false);
  assert.equal(s.tap, false);
});

test('beginning the move pad does not stop aim auto-fire', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, R * 0.9, 0);
  assert.equal(a.readStep().autoFire, true);
  a.begin('move', 2, 0, 0, 0);
  a.move(2, R, 0);
  const s = a.readStep();
  assert.equal(s.autoFire, true);
  near(s.moveAngle, 0);
});

test('pending tap and mine counters survive several presses across steps', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.end(1, 0, 0, 100);
  a.begin('aim', 2, 0, 0, 200);
  a.end(2, 0, 0, 300);
  a.pressMine();
  a.pressMine();
  let s = a.readStep();
  assert.equal(s.tap, true);
  assert.equal(s.mine, true);
  s = a.readStep();
  assert.equal(s.tap, true);
  assert.equal(s.mine, true);
  s = a.readStep();
  assert.equal(s.tap, false);
  assert.equal(s.mine, false);
});

test('mine press is edge-triggered: one call gives one step of mine', () => {
  const a = new TouchAdapter();
  a.pressMine();
  assert.equal(a.readStep().mine, true);
  assert.equal(a.readStep().mine, false);
});

test('pointer ID and occupied-pad conflicts are rejected', () => {
  const a = new TouchAdapter();
  assert.equal(a.begin('move', 1, 0, 0, 0), true);
  assert.equal(a.begin('move', 2, 0, 0, 0), false);
  assert.equal(a.begin('aim', 1, 0, 0, 0), false);
  assert.equal(a.begin('aim', 3, 0, 0, 0), true);
  assert.equal(a.activePointerCount(), 2);
  a.cancel(1);
  assert.equal(a.activePointerCount(), 1);
  assert.equal(a.begin('move', 1, 0, 0, 0), true);
  a.cancel(1);
  a.cancel(3);
  assert.equal(a.activePointerCount(), 0);
});

test('cancel keeps the aim heading and never queues a tap', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, 0, -R);
  a.cancel(1);
  a.begin('aim', 2, 0, 0, 0);
  a.cancel(2);
  const s = a.readStep();
  assert.equal(s.tap, false);
  assert.equal(s.autoFire, false);
  near(s.aim, -Math.PI / 2);
});

test('clearGestures clears pointers, pending actions, and hold fire but keeps heading', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, 0, -R);
  a.cancel(1);
  a.begin('aim', 2, 0, 0, 10);
  a.end(2, 0, 0, 50);
  a.pressMine();
  a.begin('move', 3, 0, 0, 60);
  a.move(3, R, 0);
  assert.equal(a.activePointerCount(), 1);
  a.clearGestures();
  const s = a.readStep();
  assert.equal(s.moveAngle, null);
  assert.equal(s.tap, false);
  assert.equal(s.mine, false);
  assert.equal(s.autoFire, false);
  assert.equal(a.activePointerCount(), 0);
  near(s.aim, -Math.PI / 2);
});

test('reset clears the aim heading too', () => {
  const a = new TouchAdapter();
  a.begin('aim', 1, 0, 0, 0);
  a.move(1, 0, -R);
  a.end(1, 0, -R, 100);
  near(a.readStep().aim, -Math.PI / 2);
  a.reset();
  const s = a.readStep();
  assert.equal(s.aim, null);
  assert.equal(s.tap, false);
});
