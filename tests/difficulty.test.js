'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp, makeLevel, makeGame } = require('./headless');

function enemies(g) { return g.tanks.filter(t => t.team === 'enemy'); }
function players(g) { return g.tanks.filter(t => t.team === 'player' && t.alive); }

test('default difficulty is Wii style and old saves keep their choices', () => {
  const app = createApp(21);
  assert.equal(app.DEFAULT_OPTIONS.difficulty, 'wii');
  // No saved options: Wii style.
  let loaded = app.Save.load();
  assert.equal(loaded.options.difficulty, 'wii');
  // Saved Sharp stays Sharp.
  app.Save.data.options = { ...app.DEFAULT_OPTIONS, difficulty: 'sharp' };
  app.Save.write();
  loaded = app.Save.load();
  assert.equal(loaded.options.difficulty, 'sharp');
  // Old save without difficulty gets the default and keeps other settings.
  app.localStorage.setItem(app.Save.KEY, JSON.stringify({ options: { aimLine: true, friendlyFire: false } }));
  loaded = app.Save.load();
  assert.equal(loaded.options.difficulty, 'wii');
  assert.equal(loaded.options.aimLine, true);
  assert.equal(loaded.options.friendlyFire, false);
});

test('options screen and docs expose the Difficulty setting', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'js', 'ui.js'), 'utf8');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(html, /data-key="difficulty"/);
  assert.match(html, /Wii style[\s\S]*Sharp/);
  assert.match(ui, /key === 'difficulty'/);
  assert.match(ui, /'Sharp' : 'Wii style'/);
  assert.match(readme, /Difficult/);
  assert.match(readme, /Wii style/);
  assert.match(readme, /Sharp/);
});

test('Wii style uses the Wii aim/fire path and Sharp uses the old one', () => {
  for (const [difficulty, used, unused] of [['wii', 'wiiAimAngle', 'aimAngle'], ['sharp', 'aimAngle', 'wiiAimAngle']]) {
    const app = createApp(25);
    const level = makeLevel(app, [['T', 8, 7]]);
    const g = makeGame(app, { level, players: 1, options: { difficulty } });
    const t = enemies(g)[0];
    t.ai.aimTimer = 0; t.ai.wiiRetarget = 0;
    t.ai.aimAngle = 123; t.ai.wiiAimAngle = 123;
    app.updateAI(g, t, app.STEP);
    assert.notEqual(t.ai[used], 123, difficulty + ' updates ' + used);
    assert.equal(t.ai[unused], 123, difficulty + ' leaves ' + unused + ' alone');
  }
});

test('Wii style keeps dead enemies dead after a lost life', () => {
  const app = createApp(22);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, { level, players: 1, lives: 3, options: { difficulty: 'wii' } });
  app.killTank(g, enemies(g)[0], players(g)[0]);
  g.afterFailed();
  assert.equal(g.lives, 2);
  assert.equal(enemies(g).length, 1);
  assert.equal(g.missionKills[0], 1);
});

test('Sharp keeps the old AI and does a full mission reset after a lost life', () => {
  const app = createApp(23);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, { level, players: 1, lives: 3, options: { difficulty: 'sharp' } });
  app.killTank(g, enemies(g)[0], players(g)[0]);
  g.missionTime = 9.5;
  g.afterFailed();
  assert.equal(g.lives, 2);
  assert.equal(g.state, 'intro');
  assert.equal(enemies(g).length, 2);
  assert.equal(enemies(g).every(t => t.alive), true, 'dead enemies come back in Sharp');
  assert.equal(g.missionKills[0], 0);
  assert.equal(g.scores[0], 0, 'the failed attempt kills are undone');
  assert.equal(g.missionTime, 0, 'mission timer resets with the full mission');
  assert.equal(app.Stats.d.kills[0], 1, 'lifetime kills still count once');
});

test('Sharp custom level also resets the whole mission and game over retries fresh', () => {
  const app = createApp(24);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, {
    level, players: 1, lives: 2, mode: 'custom', custom: { level, returnTo: 'missions' },
    options: { difficulty: 'sharp' },
  });
  app.killTank(g, enemies(g)[0], players(g)[0]);
  g.afterFailed();
  assert.equal(g.lives, 1);
  assert.equal(enemies(g).length, 2);
  assert.equal(enemies(g).every(t => t.alive), true);
  assert.equal(g.missionKills[0], 0);
  assert.equal(g.scores[0], 0);
});
