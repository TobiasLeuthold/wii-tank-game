'use strict';

// Seeded Green hit-rate check in a clear open field (6 tiles / 240 px away,
// stationary player). Run: node tests/measure-green.js [seconds] [seeds]

const { createApp, makeLevel, makeGame } = require('./headless');

const SECONDS = Number(process.argv[2] || 60);
const SEEDS = Number(process.argv[3] || 40);

let shots = 0, hits = 0, steps = 0;
for (let s = 1; s <= SEEDS; s++) {
  const app = createApp(s);
  const level = makeLevel(app, [['G', 8, 7]]);
  const g = makeGame(app, { level, players: 1, options: { difficulty: 'wii' } });
  const green = g.tanks.find(t => t.team === 'enemy');
  const player = g.tanks.find(t => t.team === 'player');
  green.invuln = 1e9;
  const homeX = player.x, homeY = player.y;
  g.time = 0;
  const seen = new Set();
  const n = Math.round(SECONDS / app.STEP);
  for (let i = 0; i < n; i++) {
    steps++;
    g.time += app.STEP;
    for (const t of g.tanks) {
      if (!t.alive) continue;
      t.cooldown -= app.STEP;
      t.recoil = Math.max(0, t.recoil - app.STEP * 30);
      if (t.team === 'enemy') app.updateAI(g, t, app.STEP);
    }
    for (const b of g.bullets) if (!seen.has(b)) { seen.add(b); shots++; }
    app.updateBullets(g, app.STEP);
    app.updateMines(g, app.STEP);
    if (!player.alive) {
      hits++;
      player.alive = true;
      player.x = homeX; player.y = homeY;
      player.vx = 0; player.vy = 0;
      player.invuln = 0;
      player.alpha = 1;
      player.rebirthControl = false;
      g.wrecks = [];
    }
  }
}

console.log(JSON.stringify({
  enemy: 'Green',
  scenario: 'open field, stationary solo player 6 tiles (240 px) away',
  secondsPerSeed: SECONDS,
  seeds: SEEDS,
  shots,
  hits,
  hitRatePercent: shots ? Number((100 * hits / shots).toFixed(2)) : 0,
  green: { errorDeg: 80, turretTurn: 1.2, retargetTicks: 30, shotMinTicks: 5, shotMaxTicks: 10 },
}, null, 2));
