'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('./headless');

test('aim line is off by default and there is no lock-on option', () => {
  const app = createApp(60);
  assert.equal(app.DEFAULT_OPTIONS.aimLine, false);
  assert.equal('lockOn' in app.DEFAULT_OPTIONS, false);
  assert.equal('lockon' in app.DEFAULT_OPTIONS, false);
});

test('saved aim line choices are kept, old saves get the new default', () => {
  const app = createApp(61);
  // Fresh save.
  let loaded = app.Save.load();
  assert.equal(loaded.options.aimLine, false);

  // Explicit On is kept.
  app.localStorage.setItem(app.Save.KEY, JSON.stringify({ options: { aimLine: true } }));
  loaded = app.Save.load();
  assert.equal(loaded.options.aimLine, true);
  assert.equal(loaded.options.difficulty, 'wii');

  // Explicit Off is kept.
  app.localStorage.setItem(app.Save.KEY, JSON.stringify({ options: { aimLine: false } }));
  loaded = app.Save.load();
  assert.equal(loaded.options.aimLine, false);

  // Old save without aimLine gets Off, and keeps its other settings.
  app.localStorage.setItem(app.Save.KEY, JSON.stringify({ options: { friendlyFire: false, steering: 'direct' } }));
  loaded = app.Save.load();
  assert.equal(loaded.options.aimLine, false);
  assert.equal(loaded.options.friendlyFire, false);
  assert.equal(loaded.options.steering, 'direct');
});

test('options and README say the aim line is off by default', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(html, /Aim line<small>[^<]*Off by default/);
  assert.match(readme, /aim line \(off by default\)/);
});
