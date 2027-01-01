'use strict';

// Headless loader for the browser scripts, used by seeded tests.
// Math.random is replaced by a seeded generator so every run is repeatable.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const FILES = [
  'js/config.js', 'js/levels.js', 'js/art.js', 'js/world.js', 'js/entities.js',
  'js/ai.js', 'js/ui.js', 'js/game.js',
];

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EXPORTS = `({
  Tank, Bullet, Mine, World, updateAI, createAI, moveTank, controlPlayer,
  wiiParams, wiiShotCones, wiiShotSegments, aiWiiAim, aiWiiFire,
  updateBullets, updateMines, tryFire, tryLayMine, killTank,
  resetAfterLifeLost, spawnPlayerTank, LEVELS, ENEMY_TYPES, DEFAULT_OPTIONS,
  Save, Stats, UI, TankGame, Art, parTime, levelEnemies, PLAYER_STATS, STEP,
  MINE_BLAST, CELL, GW, GH, ROWS, COLS, localStorage,
  WII_AI: typeof WII_AI === 'undefined' ? undefined : WII_AI,
  WII_SHOT_CONE: typeof WII_SHOT_CONE === 'undefined' ? undefined : WII_SHOT_CONE,
  WII_SELF_CONE: typeof WII_SELF_CONE === 'undefined' ? undefined : WII_SELF_CONE
})`;

function createApp(seed = 1) {
  const ctx = { console };
  ctx.__rng = mulberry32(seed >>> 0);
  ctx.localStorage = {
    _data: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._data, k) ? this._data[k] : null; },
    setItem(k, v) { this._data[k] = String(v); },
    removeItem(k) { delete this._data[k]; },
  };
  ctx.Sound = new Proxy({}, { get: () => () => {} });
  ctx.Art = new Proxy({}, { get: () => () => {} });
  vm.createContext(ctx);
  const source = 'Math.random = __rng;\n' +
    FILES.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n') +
    '\n;globalThis.__app = ' + EXPORTS + ';';
  vm.runInContext(source, ctx, { filename: 'headless-bundle.js' });
  const app = ctx.__app;
  app.Save.load();
  for (const k of Object.keys(app.Art)) app.Art[k] = () => {};
  // DOM-only UI methods are replaced with recorders.
  app.uiCalls = [];
  app.UI.show = name => app.uiCalls.push(['show', name]);
  app.UI.hide = () => app.uiCalls.push(['hide']);
  app.UI.showGameOver = (mission, custom) => app.uiCalls.push(['gameover', mission, !!custom]);
  app.UI.showVictory = () => app.uiCalls.push(['victory']);
  return app;
}

// A 15 x 22 test level with two spawns and the listed enemies.
function makeLevel(app, enemies = [], extra = {}) {
  const grid = Array.from({ length: app.ROWS }, () => Array(app.COLS).fill('.'));
  grid[7][2] = '1';
  grid[8][2] = '2';
  for (const [ch, gx, gy] of enemies) grid[gy][gx] = ch;
  for (const [ch, gx, gy] of extra.blocks || []) grid[gy][gx] = ch;
  return { map: grid.map(r => r.join('')) };
}

// A plain game object with the real TankGame methods but no DOM layers.
function makeGame(app, opts = {}) {
  const g = Object.create(app.TankGame.prototype);
  g.mode = opts.mode || 'campaign';
  g.numPlayers = opts.players ?? 2;
  g.lives = opts.lives ?? 3;
  g.bonusLife = false;
  g.options = { ...app.DEFAULT_OPTIONS, ...(opts.options || {}) };
  g.scores = [0, 0];
  g.missionKills = [0, 0];
  g.missionDeaths = 0;
  g.missionTime = 0;
  g.lastMedal = null;
  g.missionIndex = opts.missionIndex ?? 0;
  g.levelTitle = 'Test';
  g.newEnemies = [];
  g.state = 'play';
  g.stateTimer = 0;
  g.introAge = 0;
  g.par = 60;
  g.touch = { resetMatch() {}, sync() {} };
  g.gamepads = { reset() {} };
  g.newDecals = () => {};
  g.rebuildLayers = () => {};
  g.custom = opts.custom || null;
  g.setupLevel(opts.level || makeLevel(app, []), opts.seed ?? 1, g.numPlayers);
  g.missionDeaths = 0;
  g.missionTime = 0;
  g.missionKills = [0, 0];
  return g;
}

module.exports = { createApp, makeLevel, makeGame, mulberry32 };
