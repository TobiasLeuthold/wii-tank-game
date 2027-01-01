'use strict';

// Seed benchmark for updateAI on the busiest mission (mission 20: 8 enemies).
// Run: node tests/bench-ai.js [seconds] [seeds] [wii|sharp]

const { performance } = require('node:perf_hooks');
const { createApp, makeGame } = require('./headless');

const SECONDS = Number(process.argv[2] || 20);
const SEEDS = Number(process.argv[3] || 12);
const DIFFICULTY = process.argv[4] || 'wii';
const MISSION = 19; // mission 20, the most enemies (8)

function run() {
  let totalMs = 0, totalCalls = 0, shots = 0, hits = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const app = createApp(s);
    const g = makeGame(app, {
      level: app.LEVELS[MISSION], players: 2, seed: 1000 + s,
      missionIndex: MISSION, options: { difficulty: DIFFICULTY },
    });
    g.time = 0;
    for (const t of g.tanks) if (t.team === 'player') t.invuln = 1e9;
    const steps = Math.round(SECONDS / app.STEP);
    for (let i = 0; i < steps; i++) {
      g.time += app.STEP;
      for (const t of g.tanks) {
        if (!t.alive) continue;
        t.cooldown -= app.STEP;
        t.recoil = Math.max(0, t.recoil - app.STEP * 30);
        if (t.team === 'enemy') {
          const t0 = performance.now();
          app.updateAI(g, t, app.STEP);
          totalMs += performance.now() - t0;
          totalCalls++;
        }
        app.moveTank(g, t, app.STEP);
      }
      app.updateBullets(g, app.STEP);
      app.updateMines(g, app.STEP);
      for (const b of g.bullets) if (b.bullet) { /* noop */ }
    }
    // Count shots fired through stats and enemy hits through player hits.
    shots += app.Stats.d.shots[0] + app.Stats.d.shots[1];
    hits += app.Stats.d.hits[0] + app.Stats.d.hits[1];
  }
  return { totalMs, totalCalls, shots, hits };
}

const r = run();
console.log(JSON.stringify({
  mission: MISSION + 1,
  difficulty: DIFFICULTY,
  secondsPerSeed: SECONDS,
  seeds: SEEDS,
  updateAICalls: r.totalCalls,
  updateAITotalMs: Number(r.totalMs.toFixed(2)),
  updateAIMeanMicros: Number((r.totalMs * 1000 / r.totalCalls).toFixed(3)),
  playerShots: r.shots,
  playerHits: r.hits,
}, null, 2));
