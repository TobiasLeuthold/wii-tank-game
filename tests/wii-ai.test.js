'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, makeLevel, makeGame } = require('./headless');

const DEG = 180 / Math.PI;

function near(actual, expected, eps = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`);
}

function enemyOf(g) { return g.tanks.find(t => t.team === 'enemy'); }
function playerOf(g) { return g.tanks.find(t => t.team === 'player'); }

// Advance AI only, without moving tanks or bullets, for `seconds`.
function aimSteps(app, g, t, seconds, onStep) {
  const steps = Math.round(seconds / app.STEP);
  for (let i = 0; i < steps; i++) {
    const before = t.ai && t.ai.wiiRetarget;
    t.cooldown -= app.STEP;
    app.updateAI(g, t, app.STEP);
    if (onStep) onStep(i, before);
  }
}

test('Wii-style aim table matches the source values', () => {
  const app = createApp(30);
  const expected = {
    B: [0.6, 60, 170, 30, 45], A: [0.6, 45, 40, 30, 45], T: [3.0, 8, 0, 5, 10],
    Y: [1.2, 30, 40, 30, 45], R: [1.2, 20, 40, 5, 10], P: [1.8, 20, 40, 5, 10],
    G: [1.2, 30, 80, 5, 10], W: [1.8, 30, 40, 5, 10], K: [1.8, 20, 5, 5, 10],
  };
  for (const [key, [turn, retarget, error, minShot, maxShot]] of Object.entries(expected)) {
    const p = app.WII_AI[key];
    near(p.turretTurn, turn);
    assert.equal(p.retargetTicks, retarget, key + ' retarget ticks');
    near(p.error * DEG, error);
    assert.equal(p.shotMinTicks, minShot, key + ' shot min ticks');
    assert.equal(p.shotMaxTicks, maxShot, key + ' shot max ticks');
  }
});

test('turret turns no faster than the table and retargets every N ticks', () => {
  for (const key of Object.keys(createApp(31).WII_AI)) {
    const app = createApp(31);
    const level = makeLevel(app, [[key, 8, 7]]);
    const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
    const t = enemyOf(g);
    const p = app.WII_AI[key];
    t.turret = 0;
    t.ai.wiiAimAngle = 0;
    t.ai.wiiRetarget = 0;
    let retargets = 0, maxStep = 0;
    const steps = 240; // 2 s at 120 steps/s
    for (let i = 0; i < steps; i++) {
      const prevTurret = t.turret;
      const prevTimer = t.ai.wiiRetarget;
      t.cooldown -= app.STEP;
      app.updateAI(g, t, app.STEP);
      const step = Math.abs(angleDiffLocal(prevTurret, t.turret));
      maxStep = Math.max(maxStep, step);
      if (t.ai.wiiRetarget > prevTimer) retargets++;
    }
    assert.ok(maxStep <= p.turretTurn * app.STEP + 1e-6, `${key} turret step ${maxStep}`);
    const expectedRetargets = 1 + Math.floor((steps - 1) / (2 * p.retargetTicks));
    assert.equal(retargets, expectedRetargets, key + ' retarget count');
  }
});

function angleDiffLocal(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

test('Wii aim target is direct direction to player plus at most the error', () => {
  for (const key of Object.keys(createApp(32).WII_AI)) {
    const app = createApp(32);
    const level = makeLevel(app, [[key, 8, 7]]);
    const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
    const t = enemyOf(g), player = playerOf(g);
    player.vy = 300; // a moving target must not be led
    const p = app.WII_AI[key];
    const direct = Math.atan2(player.y - t.y, player.x - t.x);
    t.ai.wiiRetarget = 0;
    t.ai.wiiAimAngle = t.turret;
    for (let i = 0; i < 600; i++) {
      t.cooldown -= app.STEP;
      app.updateAI(g, t, app.STEP);
      const off = Math.abs(angleDiffLocal(direct, t.ai.wiiAimAngle));
      assert.ok(off <= p.error + 1e-6, `${key} aim error ${off} > ${p.error}`);
    }
    if (p.error === 0) {
      near(angleDiffLocal(direct, t.ai.wiiAimAngle), 0, 1e-9);
      assert.equal(t.ai.wiiAimAngle, direct, 'Teal has no target leading and no error');
    }
  }
});

test('Teal turns to face the player and fires after its shot timer, respecting shell limit', () => {
  const app = createApp(33);
  const level = makeLevel(app, [['T', 8, 7]]);
  const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
  const t = enemyOf(g), player = playerOf(g);
  player.invuln = 1e9;
  t.turret = 0; t.ai.wiiAimAngle = 0; t.ai.wiiRetarget = 0;
  let shots = 0, steps = 0;
  const seen = new Set();
  for (let i = 0; i < 240; i++) {
    t.cooldown -= app.STEP;
    app.updateAI(g, t, app.STEP);
    for (const b of g.bullets) if (!seen.has(b)) { seen.add(b); shots++; }
    steps++;
  }
  assert.ok(shots >= 1, 'Teal must fire at the player in front');
  assert.equal(t.ai.wiiAimAngle, Math.atan2(player.y - t.y, player.x - t.x), 'Teal aims directly');
  assert.equal(t.bulletCount <= app.ENEMY_TYPES.T.maxBullets, true);
  assert.equal(shots, 1, 'shell limit 1 stops a second live shot');
  assert.equal(t.bulletCount, 1);
});

test('shot timer and cooldown allow shots only after the cooldown', () => {
  const app = createApp(34);
  const level = makeLevel(app, [['T', 8, 7]]);
  const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
  const t = enemyOf(g), player = playerOf(g);
  player.invuln = 1e9;
  t.turret = Math.PI; t.ai.wiiAimAngle = Math.PI; t.ai.wiiRetarget = 1e9;
  const seen = new Set(), shotSteps = [];
  const steps = 960; // 8 s
  for (let i = 0; i < steps; i++) {
    t.cooldown -= app.STEP;
    app.updateAI(g, t, app.STEP);
    for (const b of g.bullets) {
      if (!seen.has(b)) { seen.add(b); shotSteps.push(i); }
    }
    app.updateBullets(g, app.STEP);
  }
  assert.ok(shotSteps.length >= 2, 'Teal should fire more than once when shots clear');
  const cooldownSteps = Math.round(app.ENEMY_TYPES.T.cooldown / app.STEP);
  for (let i = 1; i < shotSteps.length; i++) {
    assert.ok(shotSteps[i] - shotSteps[i - 1] >= cooldownSteps - 1,
      `shots ${shotSteps[i - 1]} and ${shotSteps[i]} are closer than cooldown ${cooldownSteps}`);
  }
});

test('no shot when the player is outside the 20 degree cone', () => {
  const app = createApp(35);
  const level = makeLevel(app, [['T', 8, 7]]);
  const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
  const t = enemyOf(g);
  t.turret = 0; // faces away from the player on the left
  t.ai.wiiAimAngle = 0; t.ai.wiiRetarget = 1e9;
  let shots = 0;
  const seen = new Set();
  for (let i = 0; i < 240; i++) {
    t.cooldown -= app.STEP;
    app.updateAI(g, t, app.STEP);
    for (const b of g.bullets) if (!seen.has(b)) { seen.add(b); shots++; }
  }
  assert.equal(shots, 0, 'player behind the turret must not be shot');
});

test('a friendly tank in the cone stops the shot', () => {
  const app = createApp(36);
  const level = makeLevel(app, [['T', 8, 7], ['T', 5, 7]]);
  const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
  const tanks = g.tanks.filter(t => t.team === 'enemy').sort((a, b) => b.x - a.x);
  const main = tanks[0], ally = tanks[1];
  assert.ok(main && ally);
  main.turret = Math.PI; main.ai.wiiAimAngle = Math.PI; main.ai.wiiRetarget = 1e9;
  const cones = app.wiiShotCones(g, main, Math.PI);
  assert.equal(cones.hostile, true, 'player is in the path');
  assert.equal(cones.friendly, true, 'friendly is in the path');
  let shots = 0;
  const seen = new Set();
  for (let i = 0; i < 240; i++) {
    main.cooldown -= app.STEP;
    app.updateAI(g, main, app.STEP);
    for (const b of g.bullets) if (!seen.has(b)) { seen.add(b); shots++; }
  }
  assert.equal(shots, 0, 'friendly fire line blocks the shot');
});

test('self in the path after a bounce is detected in the cone scan', () => {
  const app = createApp(37);
  const level = makeLevel(app, [['R', 8, 7]], { blocks: [['#', 12, 7]] });
  const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
  const t = enemyOf(g);
  const cones = app.wiiShotCones(g, t, 0); // right into a wall, bounces back through self
  assert.equal(cones.self, true, 'bounced path passes through the owner');
  assert.equal(cones.hostile, true, 'player on the left is also in the bounced path');
  // A rocket has zero bounces, so it cannot reach itself.
  const app2 = createApp(37);
  const level2 = makeLevel(app2, [['T', 8, 7]], { blocks: [['#', 12, 7]] });
  const g2 = makeGame(app2, { level: level2, players: 1, options: { difficulty: 'wii' } });
  const cones2 = app2.wiiShotCones(g2, enemyOf(g2), 0);
  assert.equal(cones2.self, false);
});
