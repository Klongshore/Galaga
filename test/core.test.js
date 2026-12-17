const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core.js');

const idle = {};
function run(state, seconds, inputFn) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    C.update(state, 1 / 60, inputFn ? inputFn(state) : idle);
    if (state.over) break;
  }
  return state;
}
function runUntil(state, seconds, done, inputFn) {
  for (let i = 0; i < Math.round(seconds * 60) && !done(state); i++) C.update(state, 1 / 60, inputFn ? inputFn(state) : idle);
  return state;
}
function playing(opts) {
  const s = C.newGame(Object.assign({ seed: 5 }, opts));
  run(s, 2.05);
  assert.equal(s.phase, 'play');
  return s;
}
function placeEnemy(state, type, x, y, st) {
  const e = C.spawnEnemy(state, {
    slot: { row: 0, col: 0, n: 1, type },
    route: [{ x, y }, { x, y: y + 1 }],
    bonus: false,
  });
  e.state = st || 'formation';
  e.x = x;
  e.y = y;
  return e;
}
function emptyField(state) {
  state.spawns = [];
  state.enemies = [];
  state.enemyShots = [];
  state.pickups = [];
}

test('freshGame_startsOnStageOneWithThreeLivesAndNoScore', () => {
  const s = C.newGame();
  assert.equal(s.stage, 1);
  assert.equal(s.lives, 3);
  assert.equal(s.score, 0);
  assert.equal(s.phase, 'intro');
  assert.equal(s.player.wings, 0);
});

test('sameSeed_producesIdenticalGames', () => {
  const a = C.newGame({ seed: 42 });
  const b = C.newGame({ seed: 42 });
  run(a, 30, C.autopilot);
  run(b, 30, C.autopilot);
  assert.equal(a.score, b.score);
  assert.equal(a.enemies.length, b.enemies.length);
  assert.equal(a.player.x, b.player.x);
});

test('stageOneQueue_holdsFortyTwoFormationSlotsInFiveRows', () => {
  const s = C.newGame();
  assert.equal(s.spawns.length, 42);
  assert.equal(C.buildSlots().length, 42);
  assert.deepEqual(C.ROWS.map((r) => r.length), [6, 8, 8, 10, 10]);
});

test('formationSlots_stayInsideTheScreenWhileSwaying', () => {
  const s = C.newGame();
  for (let t = 0; t < 40; t += 0.25) {
    s.formation.offsetX = 20 * Math.sin(t);
    s.formation.spread = 1 + 0.07 * Math.sin(t * 1.3);
    for (const slot of C.buildSlots()) {
      const p = C.slotPos(s, slot);
      assert.ok(p.x > 10 && p.x < C.W - 10, `x ${p.x}`);
      assert.ok(p.y > 40 && p.y < 260, `y ${p.y}`);
    }
  }
});

test('heldLeftKey_stopsTheLanternAtTheLeftEdge', () => {
  const s = playing();
  run(s, 3, () => ({ left: true }));
  assert.equal(s.player.x, C.playerLimits(s).min);
});

test('pointerTarget_movesTheLanternTowardItWithoutOvershooting', () => {
  const s = playing();
  emptyField(s);
  run(s, 2, () => ({ targetX: 300 }));
  assert.equal(s.player.x, 300);
});

test('holdingFire_neverPutsMoreThanTwoVolleysInTheAir', () => {
  const s = playing();
  emptyField(s);
  s.diveTimer = 999;
  let most = 0;
  run(s, 2, (st) => {
    most = Math.max(most, new Set(st.shots.map((x) => x.volley)).size);
    return { fire: true };
  });
  assert.equal(most, 2);
});

test('fireflyWingmates_eachAddASparkToEveryVolley', () => {
  const s = playing();
  emptyField(s);
  s.player.wings = 2;
  C.update(s, 1 / 60, { fire: true });
  assert.equal(s.shots.length, 3);
});

test('sparkReachingAMothInFormation_scoresTheFormationValue', () => {
  const s = playing();
  emptyField(s);
  const e = placeEnemy(s, 'dustwing', 0, 0);
  const at = C.slotPos(s, e.slot);
  s.shots.push({ x: at.x, y: at.y + 20, volley: 1 });
  C.update(s, 1 / 60, idle);
  assert.equal(s.enemies.length, 0);
  assert.equal(s.score, C.TYPES.dustwing.pts);
});

test('divingMothShotDown_scoresTheDiveValue', () => {
  const s = playing();
  emptyField(s);
  const e = placeEnemy(s, 'lunaria', 100, 300, 'formation');
  C.startDive(s, e);
  C.hitEnemy(s, e);
  assert.equal(s.score, C.TYPES.lunaria.divePts);
});

test('hawkmoth_survivesTheFirstHitAndFallsToTheSecond', () => {
  const s = playing();
  emptyField(s);
  const e = placeEnemy(s, 'hawkmoth', 100, 120);
  assert.equal(C.hitEnemy(s, e), false);
  assert.equal(e.hp, 1);
  assert.equal(C.hitEnemy(s, e), true);
  assert.equal(s.score, C.TYPES.hawkmoth.pts);
});

test('hawkmothShotDown_dropsAFireflyThatTheLanternCanCatch', () => {
  const s = playing();
  emptyField(s);
  const e = placeEnemy(s, 'hawkmoth', s.player.x, 300);
  e.hp = 1;
  C.hitEnemy(s, e);
  s.enemies = [];
  assert.equal(s.pickups.length, 1);
  run(s, 5, (st) => ({ targetX: st.pickups[0] ? st.pickups[0].x : null }));
  assert.equal(s.player.wings, 1);
  assert.equal(s.pickups.length, 0);
});

test('caughtFireflyWithTwoWingmatesAlready_givesFiveHundredPoints', () => {
  const s = playing();
  emptyField(s);
  s.player.wings = 2;
  s.pickups.push({ x: s.player.x, y: C.PLAYER_Y - 5, t: 0 });
  C.update(s, 1 / 60, idle);
  assert.equal(s.player.wings, 2);
  assert.equal(s.score, 500);
});

test('hawkmothDivingWithBothEscorts_isWorthTripleItsDiveValue', () => {
  const s = playing({ seed: 9 });
  run(s, 25);
  const hawk = s.enemies.find((e) => e.type === 'hawkmoth' && e.state === 'formation');
  assert.ok(hawk, 'a hawkmoth in formation');
  C.startDive(s, hawk);
  assert.equal(hawk.escorts.length, 2);
  hawk.hp = 1;
  const before = s.score;
  C.hitEnemy(s, hawk);
  assert.equal(s.score - before, C.TYPES.hawkmoth.divePts * 3);
});

test('enemySparkHittingTheLantern_costsALife', () => {
  const s = playing();
  emptyField(s);
  s.enemyShots.push({ x: s.player.x, y: C.PLAYER_Y - 6, vx: 0, vy: 100 });
  C.update(s, 1 / 60, idle);
  assert.equal(s.player.alive, false);
  assert.equal(s.lives, 2);
});

test('enemySparkHittingAFirefly_costsTheFireflyNotALife', () => {
  const s = playing();
  emptyField(s);
  s.player.wings = 1;
  const w = C.wingPositions(s)[0];
  s.enemyShots.push({ x: w.x, y: w.y - 4, vx: 0, vy: 100 });
  C.update(s, 1 / 60, idle);
  assert.equal(s.player.alive, true);
  assert.equal(s.player.wings, 0);
  assert.equal(s.lives, 3);
});

test('magpieReachingAFirefly_carriesItBackToTheFormation', () => {
  const s = playing();
  emptyField(s);
  s.player.wings = 1;
  const w = C.wingPositions(s)[0];
  const m = placeEnemy(s, 'magpie', w.x, w.y - 6, 'diving');
  m.path = C.makePath([{ x: w.x, y: w.y - 6 }, { x: w.x, y: w.y + 200 }]);
  m.dist = 0;
  C.update(s, 1 / 60, idle);
  assert.equal(m.carrying, true);
  assert.equal(m.state, 'homing');
  assert.equal(s.player.wings, 0);
  assert.equal(s.player.alive, true);
});

test('carryingMagpieShotDown_freesTheFireflyAndScoresAThousand', () => {
  const s = playing();
  emptyField(s);
  const m = placeEnemy(s, 'magpie', 120, 90);
  m.carrying = true;
  C.hitEnemy(s, m);
  assert.equal(s.score, 1000);
  assert.equal(s.pickups.length, 1);
  assert.equal(s.pickups[0].freed, true);
});

test('lostLanternWithLivesLeft_comesBackShieldedAfterAPause', () => {
  const s = playing();
  emptyField(s);
  s.player.wings = 2;
  C.killPlayer(s);
  assert.equal(s.player.wings, 0);
  run(s, 2.5);
  assert.equal(s.player.alive, true);
  assert.ok(s.player.invuln > 0);
});

test('lastLanternLost_endsTheGame', () => {
  const s = playing();
  emptyField(s);
  s.lives = 1;
  C.killPlayer(s);
  run(s, 3);
  assert.equal(s.over, true);
  assert.equal(s.phase, 'gameover');
});

test('shieldedLantern_cannotBeHit', () => {
  const s = playing();
  emptyField(s);
  s.player.invuln = 1;
  assert.equal(C.killPlayer(s), false);
  assert.equal(s.lives, 3);
});

test('scorePassingTwentyThousand_givesOneExtraLantern', () => {
  const s = C.newGame();
  C.addScore(s, 19990);
  assert.equal(s.lives, 3);
  C.addScore(s, 20);
  assert.equal(s.lives, 4);
  C.addScore(s, 30000);
  assert.equal(s.lives, 4);
});

test('extraLanterns_comeAtSeventyThousandAndEveryFiftyThousandAfter', () => {
  const s = C.newGame();
  C.addScore(s, 70000);
  assert.equal(s.lives, 5);
  C.addScore(s, 50000);
  assert.equal(s.lives, 6);
  assert.equal(s.nextExtra, 170000);
});

test('pausedGame_doesNotMove', () => {
  const s = playing();
  const before = JSON.stringify({ x: s.player.x, e: s.enemies.map((e) => [e.x, e.y]), t: s.time });
  C.togglePause(s);
  run(s, 2, () => ({ left: true, fire: true }));
  assert.equal(JSON.stringify({ x: s.player.x, e: s.enemies.map((e) => [e.x, e.y]), t: s.time }), before);
  C.togglePause(s);
  assert.equal(s.paused, false);
});

test('everyFourthStageFromThree_isAMoonlitBonusFlight', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 11].map(C.isBonusStage), [false, false, true, false, false, false, true, false, true]);
  const s = C.newGame({ stage: 3 });
  assert.ok(s.bonus);
  assert.equal(s.bonus.total, 40);
});

test('clearingEveryMoth_movesOnToTheNextStage', () => {
  const s = playing();
  emptyField(s);
  run(s, 0.1);
  assert.equal(s.phase, 'clear');
  run(s, 2);
  assert.equal(s.stage, 2);
  assert.equal(s.phase, 'intro');
  assert.equal(s.spawns.length, 42);
});

test('bonusFlightWithEveryMothCaught_paysTheTenThousandBonus', () => {
  const s = C.newGame({ stage: 3, seed: 2 });
  runUntil(s, 60, (st) => st.phase === 'clear', (st) => {
    for (const e of st.enemies.slice()) if (e.y > 0 && e.y < C.H && e.x > 0 && e.x < C.W) C.hitEnemy(st, e);
    st.enemies = st.enemies.filter((e) => e.state !== 'gone');
    return idle;
  });
  assert.ok(s.bonusResult, 'bonus result');
  assert.equal(s.bonusResult.perfect, true);
  assert.equal(s.bonusResult.pts, C.BONUS_PERFECT);
  assert.equal(s.score, 40 * C.BONUS_HIT + C.BONUS_PERFECT);
});

test('bonusFlightIgnored_paysNothingAndHarmsNoOne', () => {
  const s = C.newGame({ stage: 3, seed: 2 });
  runUntil(s, 60, (st) => st.phase === 'clear');
  assert.equal(s.bonusResult.hits, 0);
  assert.equal(s.bonusResult.pts, 0);
  assert.equal(s.lives, 3);
});

test('laterStages_diveMoreOftenAndFaster', () => {
  const a = C.stageConfig(1), b = C.stageConfig(10);
  assert.ok(b.diveInterval < a.diveInterval);
  assert.ok(b.diveSpeed > a.diveSpeed);
  assert.ok(b.maxDivers > a.maxDivers);
  assert.ok(b.enemyShotSpeed > a.enemyShotSpeed);
  assert.equal(a.formationFireRate, 0);
});

test('pathFollowing_endsExactlyOnTheLastPoint', () => {
  const path = C.makePath([{ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 200, y: 0 }]);
  assert.deepEqual(C.pathAt(path, path.total + 10), { x: 200, y: 0 });
  assert.deepEqual(C.pathAt(path, -5), { x: 0, y: 0 });
  const mid = C.pathAt(path, path.total / 2);
  assert.ok(mid.x > 80 && mid.x < 120);
});

test('enteringMoths_allSettleIntoTheFormation', () => {
  const s = C.newGame({ seed: 11 });
  s.diveTimer = 1e9;
  run(s, 2.05);
  s.diveTimer = 1e9;
  run(s, 22, (st) => { st.diveTimer = 1e9; return idle; });
  assert.equal(s.spawns.length, 0);
  assert.equal(s.enemies.length, 42);
  assert.ok(s.enemies.every((e) => e.state === 'formation'));
});

test('invincibleAutopilot_clearsTheFirstSixStages', () => {
  const s = C.newGame({ seed: 4, godMode: true });
  run(s, 600, C.autopilot);
  assert.ok(s.stage >= 7, `reached stage ${s.stage}`);
});

test('longAutopilotGames_neverProduceBadNumbers', () => {
  for (const seed of [1, 2, 3]) {
    const s = C.newGame({ seed });
    for (let i = 0; i < 60 * 240 && !s.over; i++) {
      C.update(s, 1 / 60, C.autopilot(s));
      for (const e of s.enemies) assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y), 'enemy position');
      assert.ok(Number.isFinite(s.player.x));
      assert.ok(s.player.wings >= 0 && s.player.wings <= C.MAX_WINGS);
      assert.ok(s.lives >= 0);
    }
  }
});

test('newHighScore_isSortedIntoTheTopFiveAndTheLowestDrops', () => {
  let list = [];
  for (const sc of [500, 3000, 100, 9000, 700]) list = C.addHighScore(list, { score: sc, stage: 1 });
  assert.deepEqual(list.map((e) => e.score), [9000, 3000, 700, 500, 100]);
  assert.equal(C.qualifies(list, 50), false);
  assert.equal(C.qualifies(list, 150), true);
  list = C.addHighScore(list, { score: 1000, stage: 2 });
  assert.deepEqual(list.map((e) => e.score), [9000, 3000, 1000, 700, 500]);
});

test('zeroScore_neverEntersTheHighScores', () => {
  assert.equal(C.qualifies([], 0), false);
  assert.equal(C.qualifies([], 10), true);
});

test('highScores_roundTripThroughStorage', () => {
  const mem = {};
  const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  const list = C.addHighScore([], { score: 1234, stage: 3 });
  assert.equal(C.saveHighScores(storage, list), true);
  assert.deepEqual(C.loadHighScores(storage), list);
});

test('brokenOrMissingStorage_givesAnEmptyListInsteadOfAnError', () => {
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.deepEqual(C.loadHighScores(throwing), []);
  assert.equal(C.saveHighScores(throwing, []), false);
  assert.deepEqual(C.loadHighScores(null), []);
  assert.deepEqual(C.loadHighScores({ getItem: () => '{not json' }), []);
});
