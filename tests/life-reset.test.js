'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, makeLevel, makeGame } = require('./headless');

function enemies(g) { return g.tanks.filter(t => t.team === 'enemy'); }
function players(g) { return g.tanks.filter(t => t.team === 'player' && t.alive); }

test('solo: a lost life keeps dead enemies dead and does not recount kills', () => {
  const app = createApp(11);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, { level, players: 1, lives: 3 });
  const p0 = players(g)[0];
  const e0 = enemies(g)[0], e1 = enemies(g)[1];
  assert.equal(app.killTank(g, e0, p0), true);
  assert.equal(g.scores[0], 1);
  assert.equal(g.missionKills[0], 1);
  g.missionTime = 12.5;
  g.bullets = [{ alive: true }]; g.mines = [{ alive: true }];
  e1.ai.path = [[3, 3]]; e1.ai.repath = 2; e1.ai.fleeing = true;

  g.afterFailed();

  assert.equal(g.lives, 2);
  assert.equal(g.state, 'intro');
  assert.equal(enemies(g).length, 1);
  assert.equal(enemies(g)[0].id, e1.id);
  assert.equal(enemies(g).some(t => t.id === e0.id), false);
  assert.equal(players(g).length, 1);
  assert.equal(g.scores[0], 1, 'kill score stays counted once');
  assert.equal(g.missionKills[0], 1, 'mission kill count is not reset or doubled');
  assert.equal(g.missionTime, 12.5);
  assert.equal(g.bullets.length, 0);
  assert.equal(g.mines.length, 0);
  assert.equal(enemies(g)[0].ai.path.length, 0, 'surviving enemy drops its old path');
  assert.equal(enemies(g)[0].ai.repath, 0, 'surviving enemy plans again for the new spawns');
  assert.equal(enemies(g)[0].ai.fleeing, false);

  // Killing the survivor adds one more kill, not a recount of the first.
  assert.equal(app.killTank(g, enemies(g)[0], players(g)[0]), true);
  assert.equal(g.scores[0], 2);
  assert.equal(g.missionKills[0], 2);
  assert.equal(app.Stats.d.kills[0], 2);
});

test('co-op: both players respawn, wrecks clear, dead enemies stay dead', () => {
  const app = createApp(12);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, { level, players: 2, lives: 3 });
  let [p0, p1] = players(g);
  const [e0, e1] = enemies(g);
  app.killTank(g, e0, p0);
  assert.equal(app.killTank(g, p0, null), true);
  assert.equal(app.killTank(g, p1, null), true);
  assert.equal(g.wrecks.length, 2);

  g.afterFailed();

  assert.equal(g.lives, 2);
  const alive = players(g);
  assert.equal(alive.length, 2);
  assert.deepEqual(Array.from(alive.map(t => t.playerIndex)).sort(), [0, 1]);
  assert.equal(g.wrecks.length, 0);
  assert.equal(enemies(g).length, 1);
  assert.equal(enemies(g)[0].id, e1.id);
  assert.equal(g.scores[0], 1);
  assert.equal(g.missionKills[0], 1);
  assert.equal(app.Stats.d.kills[0], 1, 'lifetime kills are counted once');
});

test('custom level: lost lives keep dead enemies dead, game over retries fresh', () => {
  const app = createApp(13);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, { level, players: 1, lives: 2, mode: 'custom', custom: { level, returnTo: 'missions' } });
  const p0 = players(g)[0];
  app.killTank(g, enemies(g)[0], p0);
  g.afterFailed();
  assert.equal(g.lives, 1);
  assert.equal(g.mode, 'custom');
  assert.equal(enemies(g).length, 1);
  assert.equal(g.missionKills[0], 1);

  g.afterFailed();
  assert.equal(g.lives, 0);
  assert.equal(g.state, 'gameover');
  assert.deepEqual(app.uiCalls.filter(c => c[0] === 'gameover').slice(-1)[0], ['gameover', 0, true]);
  assert.equal(g.scores[0], 0, 'failed mission kills are removed on game over');

  g.retryAfterGameOver();
  assert.equal(g.lives, 3);
  assert.equal(g.mode, 'custom');
  assert.equal(g.state, 'intro');
  assert.equal(enemies(g).length, 2);
  assert.equal(enemies(g).every(t => t.alive), true);
  assert.equal(g.missionKills[0], 0);
  assert.equal(g.scores[0], 0);
});

test('custom test from the editor returns to the editor on failure', () => {
  const app = createApp(14);
  const level = makeLevel(app, [['B', 18, 3]]);
  const g = makeGame(app, { level, players: 1, lives: 2, mode: 'custom', custom: { level, returnTo: 'editor' } });
  let left = false;
  g.leaveCustom = () => { left = true; };
  g.afterFailed();
  assert.equal(left, true);
  assert.equal(g.lives, 2);
});

test('restart mission is a full reset and undoes only this mission kills', () => {
  const app = createApp(15);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, { level, players: 2, lives: 3 });
  g.scores = [5, 2]; // kills carried from earlier missions
  app.killTank(g, enemies(g)[0], players(g)[0]);
  app.killTank(g, enemies(g)[1], players(g)[1]);
  assert.equal(g.scores[0], 6);
  assert.equal(g.scores[1], 3);

  g.restartMission();

  assert.equal(g.state, 'intro');
  assert.equal(enemies(g).length, 2);
  assert.equal(enemies(g).every(t => t.alive), true);
  assert.equal(g.missionKills[0], 0);
  assert.equal(g.missionKills[1], 0);
  assert.equal(g.scores[0], 5, 'earlier mission kills stay');
  assert.equal(g.scores[1], 2);
  assert.equal(g.lives, 3);
});

test('game over on a campaign mission resets the whole mission on retry', () => {
  const app = createApp(16);
  const level = makeLevel(app, [['B', 18, 3], ['A', 18, 11]]);
  const g = makeGame(app, { level, players: 1, lives: 1 });
  app.killTank(g, enemies(g)[0], players(g)[0]);
  g.afterFailed();
  assert.equal(g.state, 'gameover');
  assert.equal(g.lives, 0);
  assert.equal(g.scores[0], 0);
  assert.equal(app.uiCalls.filter(c => c[0] === 'gameover').slice(-1)[0][2], false);

  g.retryAfterGameOver();
  assert.equal(g.lives, 3);
  assert.equal(g.state, 'intro');
  assert.equal(enemies(g).length, 2);
  assert.equal(enemies(g).every(t => t.alive), true);
  assert.equal(g.missionKills[0], 0);
  assert.equal(g.scores[0], 0);
});
