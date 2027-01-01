'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, makeLevel, makeGame } = require('./headless');

test('enemy speeds match the issue and the player stays at 105', () => {
  const app = createApp(40);
  assert.equal(app.PLAYER_STATS.speed, 105);
  const want = { A: 70, T: 58, Y: 105, R: 70, P: 105, W: 70, K: 140, B: 0, G: 0 };
  for (const [key, speed] of Object.entries(want)) {
    assert.equal(app.ENEMY_TYPES[key].speed, speed, key + ' speed');
  }
});

test('moving enemies follow paths around walls at the new speeds', () => {
  const types = ['A', 'T', 'Y', 'R', 'P', 'W', 'K'];
  for (const key of types) {
    for (let seed = 1; seed <= 5; seed++) {
      const app = createApp(seed + 50);
      const blocks = [];
      for (let gy = 2; gy <= 11; gy++) blocks.push(['#', 10, gy]);
      const level = makeLevel(app, [[key, 18, 7]], { blocks });
      const g = makeGame(app, { level, players: 1, seed: seed + 50, options: { difficulty: 'wii' } });
      const e = g.tanks.find(t => t.team === 'enemy');
      const p = g.tanks.find(t => t.team === 'player');
      e.invuln = 1e9; p.invuln = 1e9;
      let dist = 0, still = 0, maxStill = 0, insideWall = 0;
      const steps = Math.round(20 / app.STEP);
      for (let i = 0; i < steps; i++) {
        const ox = e.x, oy = e.y;
        e.cooldown -= app.STEP;
        app.updateAI(g, e, app.STEP);
        app.moveTank(g, e, app.STEP);
        const d = Math.hypot(e.x - ox, e.y - oy);
        dist += d;
        still = d < 0.01 ? still + 1 : 0;
        maxStill = Math.max(maxStill, still);
        if (g.world.blocksTankAt(e.x, e.y)) insideWall++;
      }
      assert.equal(insideWall, 0, `${key} seed ${seed} drove into a wall tile`);
      assert.ok(dist > 500, `${key} seed ${seed} barely moved (${dist})`);
      assert.ok(maxStill < 300, `${key} seed ${seed} stopped for ${maxStill} steps`);
    }
  }
});
