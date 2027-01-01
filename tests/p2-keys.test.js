'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadKeys() {
  const file = path.join(__dirname, '..', 'js', 'config.js');
  const code = fs.readFileSync(file, 'utf8') +
    '\n;globalThis.__keys = { KEYMAP, KEYMAP_MOUSE, GAME_KEYS };';
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx, { filename: 'js/config.js' });
  return ctx.__keys;
}

test('P2 turret keys are , and . and Period no longer lays a mine', () => {
  const { KEYMAP, GAME_KEYS } = loadKeys();
  const p2 = KEYMAP[1];
  assert.deepEqual(Array.from(p2.turretCCW), ['Comma']);
  assert.deepEqual(Array.from(p2.turretCW), ['Period']);
  assert.equal(p2.mine.includes('Period'), false, 'Period must not be a mine key');
  assert.equal(p2.mine.includes('Slash'), false, 'Slash must not be a mine key');
  assert.equal(GAME_KEYS.has('Period'), true);
  assert.equal(GAME_KEYS.has('Comma'), true);
});

test('help and README show , . for P2 turret and the fixed turret line', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

  assert.match(html, /<kbd>,<\/kbd><kbd>\.<\/kbd>\s*turn turret \(Turret aim, 2 players\)/);
  assert.doesNotMatch(html, /<kbd>,<\/kbd><kbd>\/<\/kbd>\s*turn turret/);
  assert.doesNotMatch(html, /shots go where your tank faces/i);
  assert.match(html, /the turret aims on its own \(Turret aim, on by default\)/);
  assert.match(html, /P2 , \/ \./);
  assert.match(readme, /P2 \*\*, \/ \.\*\*/);
});
