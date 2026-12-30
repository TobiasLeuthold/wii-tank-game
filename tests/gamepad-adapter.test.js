'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadGamepadModule() {
  const file = path.join(__dirname, '..', 'js', 'gamepad.js');
  const code = fs.readFileSync(file, 'utf8') +
    '\n;globalThis.__pad = { GamepadAdapter, PAD_DEADZONE, PAD_AIM_DEADZONE, PAD_MENU_REPEAT_MS };';
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx, { filename: 'js/gamepad.js' });
  return ctx.__pad;
}

const { GamepadAdapter, PAD_DEADZONE, PAD_AIM_DEADZONE, PAD_MENU_REPEAT_MS } = loadGamepadModule();

function near(actual, expected, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`);
}

function makePad(index = 0) {
  const pad = {
    index,
    id: `Pad ${index + 1}`,
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  return pad;
}

function press(pad, i, on = true) {
  pad.buttons[i] = { pressed: on, value: on ? 1 : 0 };
}

function step(adapter, pad, cb = {}, dtMs = 16) {
  adapter.poll(pad ? [pad] : [], cb, dtMs);
}

test('left stick move uses the deadzone and reports the screen angle', () => {
  const a = new GamepadAdapter();
  const pad = makePad();
  step(a, pad); // neutral sample arms slot 0
  pad.axes[0] = PAD_DEADZONE * 0.5;
  step(a, pad);
  assert.equal(a.readStep(0).moveAngle, null);
  pad.axes[0] = 0.8;
  step(a, pad);
  near(a.readStep(0).moveAngle, 0);
  pad.axes[0] = 0;
  pad.axes[1] = -0.8;
  step(a, pad);
  near(a.readStep(0).moveAngle, -Math.PI / 2);
  pad.axes[1] = 0;
  press(pad, 15);
  step(a, pad);
  near(a.readStep(0).moveAngle, 0);
});

test('right stick aim persists after release and fire / mine are edge triggered', () => {
  const a = new GamepadAdapter();
  const pad = makePad();
  step(a, pad);
  assert.equal(a.readStep(0).aim, null);
  pad.axes[2] = 0.8;
  pad.axes[3] = 0;
  pad.axes[0] = PAD_AIM_DEADZONE * 0.4;
  step(a, pad);
  near(a.readStep(0).aim, 0);
  pad.axes[2] = 0;
  step(a, pad);
  near(a.readStep(0).aim, 0); // kept heading

  press(pad, 7); // RT fire
  step(a, pad);
  let s = a.readStep(0);
  assert.equal(s.fireOnce, true);
  s = a.readStep(0);
  assert.equal(s.fireOnce, false); // one shot per press

  press(pad, 2); // X mine
  step(a, pad);
  assert.equal(a.readStep(0).mineOnce, true);
  assert.equal(a.readStep(0).mineOnce, false);

  // holding mine does not repeat
  step(a, pad);
  assert.equal(a.readStep(0).mineOnce, false);
});

test('reset arms the neutral guard until the pad is quiet', () => {
  const a = new GamepadAdapter();
  const pad = makePad();
  step(a, pad);
  press(pad, 0); // A / fire held
  step(a, pad);
  a.reset();
  assert.equal(a.readStep(0), null);
  step(a, pad);
  assert.equal(a.readStep(0), null); // still held: ignored
  press(pad, 0, false);
  step(a, pad);
  assert.equal(a.readStep(0).fireOnce, false); // released: no stale shot
  press(pad, 0);
  step(a, pad);
  assert.equal(a.readStep(0).fireOnce, true);
});

test('Start calls pause once per press edge', () => {
  const a = new GamepadAdapter();
  const pad = makePad();
  let starts = 0;
  step(a, pad, { onStart: () => { starts++; } });
  press(pad, 9);
  step(a, pad, { onStart: () => { starts++; } });
  step(a, pad, { onStart: () => { starts++; } });
  assert.equal(starts, 1);
  press(pad, 9, false);
  step(a, pad, { onStart: () => { starts++; } });
  press(pad, 9);
  step(a, pad, { onStart: () => { starts++; } });
  assert.equal(starts, 2);
});

test('menu navigation moves with repeat, confirms and backs on edges', () => {
  const a = new GamepadAdapter();
  const pad = makePad();
  const dirs = [];
  let confirms = 0, backs = 0;
  const cb = {
    isMenuActive: () => true,
    onMenu: d => dirs.push(d),
    onConfirm: () => { confirms++; },
    onBack: () => { backs++; },
  };
  step(a, pad, cb, 16);
  press(pad, 13); // D-pad down
  step(a, pad, cb, 16);
  assert.deepEqual(dirs, ['down']);
  step(a, pad, cb, 100);
  assert.equal(dirs.length, 1);
  step(a, pad, cb, PAD_MENU_REPEAT_MS);
  assert.deepEqual(dirs, ['down', 'down']);

  press(pad, 0); // A confirm
  step(a, pad, cb, 16);
  step(a, pad, cb, 16);
  assert.equal(confirms, 1);
  press(pad, 1); // B back
  step(a, pad, cb, 16);
  step(a, pad, cb, 16);
  assert.equal(backs, 1);

  // menu presses never queue gameplay shots
  press(pad, 7);
  step(a, pad, cb, 16);
  step(a, pad, cb, 16);
  press(pad, 13, false);
  press(pad, 0, false);
  press(pad, 1, false);
  press(pad, 7, false);
  step(a, pad, {}, 16); // leave menu: neutral re-arm
  step(a, pad, {}, 16);
  assert.equal(a.readStep(0).fireOnce, false);
});

test('second pad controls slot 1 and disconnect clears the slot', () => {
  const a = new GamepadAdapter();
  const p1 = makePad(0), p2 = makePad(1);
  a.poll([p1, p2], {}, 16);
  p2.axes[0] = 0.9;
  a.poll([p1, p2], {}, 16);
  near(a.readStep(1).moveAngle, 0);
  assert.equal(a.readStep(0).moveAngle, null);
  assert.equal(a.isConnected(1), true);

  a.poll([p1], {}, 16);
  assert.equal(a.isConnected(1), false);
  assert.equal(a.readStep(1), null);
});

test('connected false pads are ignored and blocked access does not throw', () => {
  const a = new GamepadAdapter();
  const pad = makePad();
  pad.connected = false;
  a.poll([pad], {}, 16);
  assert.equal(a.isConnected(0), false);
  assert.doesNotThrow(() => a.poll(null, {}, 16));
});
