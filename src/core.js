/*
 * Lanternfall: game rules and simulation.
 * Pure logic with no DOM access, so it runs in the browser and under `node --test`.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LanternCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const W = 360;
  const H = 640;
  const PLAYER_Y = 588;
  const PLAYER_R = 10;
  const WING_DX = 24;
  const WING_R = 8;
  const PLAYER_SPEED = 230;
  const SHOT_SPEED = 500;
  const FIRE_COOLDOWN = 0.17;
  const MAX_VOLLEYS = 2;
  const FIRST_EXTRA_LIFE = 20000;
  const EXTRA_LIFE_EVERY = 50000;
  const MAX_LIVES = 9;
  const START_LIVES = 3;
  const MAX_WINGS = 2;
  const BONUS_PERFECT = 10000;
  const BONUS_HIT = 100;

  const TYPES = {
    dustwing: { hp: 1, r: 11, pts: 50, divePts: 100 },
    lunaria: { hp: 1, r: 12, pts: 80, divePts: 160 },
    hawkmoth: { hp: 2, r: 15, pts: 150, divePts: 400 },
    magpie: { hp: 1, r: 14, pts: 200, divePts: 500, carryPts: 1000 },
  };

  // Formation rows, top to bottom.
  const ROWS = [
    ['magpie', 'hawkmoth', 'hawkmoth', 'hawkmoth', 'hawkmoth', 'magpie'],
    Array(8).fill('lunaria'),
    Array(8).fill('lunaria'),
    Array(10).fill('dustwing'),
    Array(10).fill('dustwing'),
  ];
  const COL_GAP = 30;
  const ROW_GAP = 30;
  const FORMATION_TOP = 78;

  // ---------- random numbers (seeded, so tests are repeatable) ----------
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- paths ----------
  function catmullRom(ctrl, samples) {
    const p = [ctrl[0]].concat(ctrl, [ctrl[ctrl.length - 1]]);
    const out = [];
    for (let i = 1; i < p.length - 2; i++) {
      const p0 = p[i - 1], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2];
      for (let s = 0; s < samples; s++) {
        const t = s / samples, t2 = t * t, t3 = t2 * t;
        out.push({
          x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        });
      }
    }
    out.push({ x: ctrl[ctrl.length - 1].x, y: ctrl[ctrl.length - 1].y });
    return out;
  }

  function makePath(ctrl) {
    const pts = catmullRom(ctrl, 14);
    const len = [0];
    for (let i = 1; i < pts.length; i++) {
      len.push(len[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    return { pts, len, total: len[len.length - 1] };
  }

  function pathAt(path, d) {
    const { pts, len } = path;
    if (d <= 0) return { x: pts[0].x, y: pts[0].y };
    if (d >= path.total) return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
    let lo = 0, hi = len.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (len[mid] <= d) lo = mid; else hi = mid;
    }
    const seg = len[hi] - len[lo] || 1;
    const t = (d - len[lo]) / seg;
    return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * t, y: pts[lo].y + (pts[hi].y - pts[lo].y) * t };
  }

  const mirror = (pts, side) => pts.map((p) => ({ x: side < 0 ? W - p.x : p.x, y: p.y }));
  const P = (x, y) => ({ x, y });

  // Entry flights, drawn for the left side; mirrored for the right.
  const ENTRY = {
    top: [P(150, -30), P(150, 90), P(118, 220), P(58, 318), P(76, 404), P(150, 418), P(196, 344), P(164, 262)],
    side: [P(-30, 476), P(60, 446), P(150, 384), P(202, 300), P(172, 228), P(102, 222), P(82, 286), P(134, 306)],
  };

  // Moonlit flight (bonus stage) routes. Each one leaves the screen at the end.
  const BONUS_ROUTES = [
    [P(-30, 120), P(110, 190), P(230, 320), P(196, 440), P(84, 424), P(62, 300), P(184, 176), P(392, 140)],
    [P(170, -30), P(170, 190), P(72, 320), P(170, 450), P(270, 320), P(170, 200), P(120, 120), P(-30, 60)],
    [P(392, 520), P(250, 470), P(120, 384), P(120, 262), P(240, 196), P(300, 300), P(200, 404), P(-30, 560)],
    [P(-30, 300), P(96, 296), P(180, 196), P(262, 300), P(180, 404), P(96, 300), P(180, 190), P(392, 96)],
    [P(90, -30), P(90, 300), P(180, 380), P(270, 300), P(270, 120), P(180, 70), P(110, 160), P(392, 250)],
  ];

  // ---------- stage settings ----------
  function isBonusStage(stage) {
    return stage % 4 === 3;
  }

  function stageConfig(stage) {
    const s = Math.max(1, stage);
    return {
      diveInterval: Math.max(0.55, 2.3 - s * 0.13),
      maxDivers: Math.min(2 + Math.floor(s / 2), 7),
      diveSpeed: Math.min(150 + s * 9, 260),
      entrySpeed: Math.min(230 + s * 8, 320),
      shotsPerDive: s < 2 ? 1 : Math.min(1 + Math.floor(s / 3), 3),
      enemyShotSpeed: Math.min(175 + s * 7, 300),
      maxEnemyShots: Math.min(3 + Math.floor(s / 2), 9),
      formationFireRate: s >= 4 ? Math.min(0.004 * (s - 3), 0.03) : 0,
    };
  }

  // ---------- formation ----------
  function buildSlots() {
    const slots = [];
    ROWS.forEach((row, r) => row.forEach((type, c) => slots.push({ row: r, col: c, n: row.length, type })));
    return slots;
  }

  function slotPos(state, slot) {
    const f = state.formation;
    return {
      x: W / 2 + f.offsetX + (slot.col - (slot.n - 1) / 2) * COL_GAP * f.spread,
      y: FORMATION_TOP + slot.row * ROW_GAP * (1 + (f.spread - 1) * 0.6),
    };
  }

  function updateFormation(state, dt) {
    const f = state.formation;
    f.time += dt;
    const settled = state.spawns.length === 0 && !state.enemies.some((e) => e.state === 'entering');
    f.settle = Math.min(1, f.settle + (settled ? dt * 0.6 : 0));
    const sway = 20 * Math.sin(f.time * 0.9);
    const drift = 12 * Math.sin(f.time * 0.6);
    f.offsetX = sway * (1 - f.settle) + drift * f.settle;
    f.spread = 1 + 0.07 * Math.sin(f.time * 1.5) * f.settle;
  }

  // ---------- game creation ----------
  function newGame(opts) {
    const o = opts || {};
    const state = {
      seed: o.seed == null ? 1 : o.seed,
      rng: makeRng(o.seed == null ? 1 : o.seed),
      score: 0,
      lives: START_LIVES,
      nextExtra: FIRST_EXTRA_LIFE,
      stage: 0,
      phase: 'intro',
      phaseTime: 0,
      over: false,
      paused: false,
      time: 0,
      godMode: !!o.godMode,
      player: { x: W / 2, alive: true, wings: 0, cooldown: 0, invuln: 0, respawn: 0 },
      shots: [],
      enemyShots: [],
      enemies: [],
      pickups: [],
      spawns: [],
      formation: { time: 0, offsetX: 0, spread: 1, settle: 0 },
      diveTimer: 0,
      nextId: 1,
      bonus: null,
      bonusResult: null,
      events: [],
      stats: { shotsFired: 0, hits: 0 },
    };
    startStage(state, o.stage || 1);
    return state;
  }

  function startStage(state, stage) {
    state.stage = stage;
    state.phase = 'intro';
    state.phaseTime = 0;
    state.enemies = [];
    state.enemyShots = [];
    state.spawns = [];
    state.formation = { time: 0, offsetX: 0, spread: 1, settle: 0 };
    state.diveTimer = stageConfig(stage).diveInterval + 1;
    state.bonusResult = null;
    state.bonus = isBonusStage(stage) ? { hits: 0, total: 0 } : null;
    if (state.bonus) queueBonus(state);
    else queueEntry(state);
    state.events.push({ type: 'stage', stage, bonus: !!state.bonus });
  }

  function queueEntry(state) {
    const slots = buildSlots();
    const byRow = (r) => slots.filter((s) => s.row === r);
    const groups = [
      { slots: byRow(1), path: 'top', side: 0 },
      { slots: byRow(3), path: 'side', side: 1 },
      { slots: byRow(0), path: 'side', side: -1 },
      { slots: byRow(2), path: 'top', side: 1 },
      { slots: byRow(4), path: 'top', side: -1 },
    ];
    const gap = Math.max(1.9, 2.7 - state.stage * 0.05);
    groups.forEach((g, gi) => {
      g.slots.forEach((slot, i) => {
        const side = g.side === 0 ? (i % 2 === 0 ? 1 : -1) : g.side;
        const step = g.side === 0 ? Math.floor(i / 2) : i;
        state.spawns.push({ at: 0.4 + gi * gap + step * 0.14, slot, route: mirror(ENTRY[g.path], side), bonus: false });
      });
    });
    state.spawns.sort((a, b) => a.at - b.at);
  }

  function queueBonus(state) {
    const kinds = ['dustwing', 'lunaria', 'hawkmoth', 'lunaria', 'dustwing'];
    const offset = Math.floor(state.stage / 4);
    for (let g = 0; g < 5; g++) {
      const route = BONUS_ROUTES[(g + offset) % BONUS_ROUTES.length];
      for (let i = 0; i < 8; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        state.spawns.push({
          at: 0.4 + g * 3.1 + Math.floor(i / 2) * 0.16,
          slot: { row: 0, col: 0, n: 1, type: kinds[g] },
          route: mirror(route, side),
          bonus: true,
        });
      }
    }
    state.bonus.total = state.spawns.length;
    state.spawns.sort((a, b) => a.at - b.at);
  }

  function spawnEnemy(state, sp) {
    const type = sp.slot.type;
    const path = makePath(sp.route);
    const start = pathAt(path, 0);
    const e = {
      id: state.nextId++,
      type,
      hp: sp.bonus ? 1 : TYPES[type].hp,
      r: TYPES[type].r,
      slot: sp.slot,
      state: sp.bonus ? 'bonus' : 'entering',
      path,
      dist: 0,
      speed: stageConfig(state.stage).entrySpeed,
      x: start.x,
      y: start.y,
      angle: Math.PI / 2,
      flutter: 0,
      carrying: false,
      escorts: null,
      leader: null,
      shotsLeft: 0,
      fireCooldown: 0,
      hitFlash: 0,
      phase: state.rng() * Math.PI * 2,
      targetWings: false,
    };
    state.enemies.push(e);
    return e;
  }

  // ---------- scoring ----------
  function addScore(state, pts) {
    state.score += pts;
    while (state.score >= state.nextExtra) {
      if (state.lives < MAX_LIVES) {
        state.lives++;
        state.events.push({ type: 'extraLife' });
      }
      state.nextExtra = state.nextExtra === FIRST_EXTRA_LIFE ? FIRST_EXTRA_LIFE + EXTRA_LIFE_EVERY : state.nextExtra + EXTRA_LIFE_EVERY;
    }
  }

  function pointsFor(state, e) {
    const t = TYPES[e.type];
    if (e.state === 'bonus') return BONUS_HIT;
    if (e.carrying) return t.carryPts || t.divePts;
    if (e.type === 'hawkmoth' && e.state === 'diving' && e.escorts && e.escorts.length) {
      // A hawkmoth shot down with its escorts still flying is worth more.
      const flying = e.escorts.filter((id) => {
        const x = findEnemy(state, id);
        return x && x.state === 'diving';
      }).length;
      return t.divePts * (1 + flying);
    }
    const moving = e.state === 'diving' || e.state === 'homing' || e.state === 'entering';
    return moving ? t.divePts : t.pts;
  }

  function findEnemy(state, id) {
    for (const e of state.enemies) if (e.id === id) return e;
    return null;
  }

  // ---------- player ----------
  function wingPositions(state) {
    const p = state.player;
    const out = [];
    if (p.wings >= 1) out.push({ x: p.x - WING_DX, y: PLAYER_Y + 4, side: -1 });
    if (p.wings >= 2) out.push({ x: p.x + WING_DX, y: PLAYER_Y + 4, side: 1 });
    return out;
  }

  function playerLimits(state) {
    const m = 16 + (state.player.wings >= 1 ? WING_DX : 0);
    const n = 16 + (state.player.wings >= 2 ? WING_DX : 0);
    return { min: m, max: W - n };
  }

  function movePlayer(state, dt, input) {
    const p = state.player;
    if (!p.alive) return;
    let dx = 0;
    if (input.left) dx -= 1;
    if (input.right) dx += 1;
    if (dx !== 0) p.x += dx * PLAYER_SPEED * dt;
    else if (input.targetX != null) {
      const d = input.targetX - p.x;
      const step = PLAYER_SPEED * 1.35 * dt;
      p.x += Math.abs(d) <= step ? d : Math.sign(d) * step;
    }
    const lim = playerLimits(state);
    p.x = Math.max(lim.min, Math.min(lim.max, p.x));
  }

  function tryFire(state, input) {
    const p = state.player;
    if (!p.alive || !input.fire || p.cooldown > 0) return;
    const volleys = new Set(state.shots.map((s) => s.volley)).size;
    if (volleys >= MAX_VOLLEYS) return;
    const volley = state.nextId++;
    state.shots.push({ x: p.x, y: PLAYER_Y - 14, volley });
    for (const w of wingPositions(state)) state.shots.push({ x: w.x, y: w.y - 8, volley });
    p.cooldown = FIRE_COOLDOWN;
    state.stats.shotsFired++;
    state.events.push({ type: 'shoot' });
  }

  function killPlayer(state) {
    const p = state.player;
    if (!p.alive || p.invuln > 0 || state.godMode) return false;
    p.alive = false;
    p.wings = 0;
    p.respawn = 2.2;
    state.lives--;
    state.events.push({ type: 'playerDown', x: p.x, y: PLAYER_Y });
    return true;
  }

  function loseWing(state, side) {
    const p = state.player;
    if (state.godMode || p.invuln > 0) return false;
    // The left firefly is always the first one; losing it moves the other over.
    p.wings = Math.max(0, p.wings - 1);
    state.events.push({ type: 'wingLost', x: p.x + side * WING_DX, y: PLAYER_Y });
    return true;
  }

  // ---------- dives ----------
  function divePath(state, e, targetX, low) {
    const side = e.x < W / 2 ? -1 : 1;
    const cx = Math.max(30, Math.min(W - 30, targetX));
    const ctrl = [
      P(e.x, e.y),
      P(e.x + side * 26, e.y - 28),
      P(e.x + side * 46, e.y + 8),
      P((e.x + cx) / 2, e.y + (PLAYER_Y - e.y) * 0.45),
      P(cx - side * 30, low - 70),
      P(cx - side * 10, low),
      P(cx - side * 60, H + 40),
    ];
    return makePath(ctrl);
  }

  function offsetPath(path, dx, dy) {
    const pts = path.pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    return { pts, len: path.len.slice(), total: path.total };
  }

  function startDive(state, e) {
    const cfg = stageConfig(state.stage);
    const p = state.player;
    let targetX = p.x + (state.rng() - 0.5) * 120;
    let low = PLAYER_Y + 10;
    e.targetWings = false;
    if (e.type === 'magpie' && p.wings > 0 && !e.carrying) {
      const wings = wingPositions(state);
      const w = wings[Math.floor(state.rng() * wings.length)];
      targetX = w.x + w.side * 2;
      low = PLAYER_Y + 4;
      e.targetWings = true;
    }
    e.state = 'diving';
    e.path = divePath(state, e, targetX, low);
    e.dist = 0;
    e.speed = cfg.diveSpeed * (e.type === 'magpie' ? 1.1 : 1);
    e.shotsLeft = e.type === 'magpie' && e.targetWings ? 0 : cfg.shotsPerDive;
    e.fireCooldown = 0.3 + state.rng() * 0.4;
    e.flutter = e.type === 'magpie' ? 0 : 1;
    state.events.push({ type: 'dive', kind: e.type });

    if (e.type === 'hawkmoth') {
      const escorts = state.enemies
        .filter((o) => o.state === 'formation' && o.slot.row === 1)
        .map((o) => ({ o, d: Math.abs(slotPos(state, o.slot).x - e.x) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 2)
        .map((a) => a.o);
      e.escorts = escorts.map((o) => o.id);
      escorts.forEach((o, i) => {
        o.state = 'diving';
        o.leader = e.id;
        o.path = offsetPath(e.path, i === 0 ? -22 : 22, 20);
        o.dist = 0;
        o.speed = e.speed;
        o.shotsLeft = cfg.shotsPerDive;
        o.fireCooldown = 0.5 + state.rng() * 0.5;
        o.flutter = 0.5;
      });
    }
  }

  function chooseDiver(state) {
    const inFormation = state.enemies.filter((e) => e.state === 'formation');
    if (!inFormation.length) return null;
    // Bottom-row moths are picked more often, the top row less.
    const weights = inFormation.map((e) => (e.slot.row === 0 ? 1 : 2));
    let t = state.rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < inFormation.length; i++) {
      t -= weights[i];
      if (t <= 0) return inFormation[i];
    }
    return inFormation[inFormation.length - 1];
  }

  function updateDives(state, dt) {
    if (state.bonus || state.spawns.length || !state.player.alive) return;
    const cfg = stageConfig(state.stage);
    const diving = state.enemies.filter((e) => e.state === 'diving').length;
    const left = state.enemies.length;
    state.diveTimer -= dt * (left <= 5 ? 2.2 : 1);
    if (state.diveTimer > 0) return;
    state.diveTimer = cfg.diveInterval * (0.7 + state.rng() * 0.6);
    if (diving >= cfg.maxDivers && left > 5) return;
    const e = chooseDiver(state);
    if (e) startDive(state, e);
  }

  // ---------- enemy movement ----------
  function homeTo(state, e, dt) {
    const s = slotPos(state, e.slot);
    const dx = s.x - e.x, dy = s.y - e.y;
    const d = Math.hypot(dx, dy);
    const step = Math.max(e.speed, 180) * dt;
    if (d <= step) {
      e.x = s.x;
      e.y = s.y;
      e.state = 'formation';
      e.angle = -Math.PI / 2;
      e.leader = null;
      e.escorts = null;
    } else {
      e.x += (dx / d) * step;
      e.y += (dy / d) * step;
      e.angle = Math.atan2(dy, dx);
    }
  }

  function followPath(state, e, dt) {
    const before = { x: e.x, y: e.y };
    e.dist += e.speed * dt;
    const pos = pathAt(e.path, e.dist);
    const env = Math.min(1, e.dist / 120) * e.flutter;
    const wob = env * 13 * Math.sin(e.dist * 0.045 + e.phase);
    e.x = pos.x + wob;
    e.y = pos.y;
    const mx = e.x - before.x, my = e.y - before.y;
    if (mx || my) e.angle = Math.atan2(my, mx);
    return e.dist >= e.path.total;
  }

  function enemyFire(state, e, dt) {
    const cfg = stageConfig(state.stage);
    e.fireCooldown -= dt;
    if (e.shotsLeft <= 0 || e.fireCooldown > 0) return;
    if (e.y < 120 || e.y > PLAYER_Y - 150) return;
    if (state.enemyShots.length >= cfg.maxEnemyShots || !state.player.alive) return;
    const dx = state.player.x - e.x;
    const dy = PLAYER_Y - e.y;
    const vy = cfg.enemyShotSpeed;
    const vx = Math.max(-90, Math.min(90, (dx / dy) * vy));
    state.enemyShots.push({ x: e.x, y: e.y + 8, vx, vy });
    e.shotsLeft--;
    e.fireCooldown = 0.35 + state.rng() * 0.5;
    state.events.push({ type: 'enemyShoot' });
  }

  function updateEnemies(state, dt) {
    const cfg = stageConfig(state.stage);
    for (const e of state.enemies) {
      if (e.hitFlash > 0) e.hitFlash -= dt;
      switch (e.state) {
        case 'entering':
          if (followPath(state, e, dt)) e.state = 'homing';
          if (state.stage >= 5) enemyFire(state, e, dt);
          break;
        case 'homing':
          homeTo(state, e, dt);
          break;
        case 'formation': {
          const s = slotPos(state, e.slot);
          e.x = s.x;
          e.y = s.y;
          e.angle = -Math.PI / 2;
          if (cfg.formationFireRate && state.player.alive && state.rng() < cfg.formationFireRate * dt * 4 &&
              state.enemyShots.length < cfg.maxEnemyShots && Math.abs(e.x - state.player.x) < 90) {
            state.enemyShots.push({ x: e.x, y: e.y + 8, vx: 0, vy: cfg.enemyShotSpeed * 0.85 });
            state.events.push({ type: 'enemyShoot' });
          }
          break;
        }
        case 'diving':
          enemyFire(state, e, dt);
          if (followPath(state, e, dt)) {
            // Flew off the bottom: come back in from the top.
            const s = slotPos(state, e.slot);
            e.x = s.x;
            e.y = -30;
            e.state = 'homing';
            e.speed = Math.max(e.speed, 200);
          }
          break;
        case 'bonus':
          if (followPath(state, e, dt)) e.state = 'gone';
          break;
      }
    }
    state.enemies = state.enemies.filter((e) => e.state !== 'gone');
  }

  // ---------- collisions ----------
  function hitEnemy(state, e) {
    e.hp--;
    state.stats.hits++;
    if (e.hp > 0) {
      e.hitFlash = 0.15;
      state.events.push({ type: 'enemyHurt', x: e.x, y: e.y, kind: e.type });
      return false;
    }
    const wasBonus = e.state === 'bonus';
    const pts = pointsFor(state, e);
    addScore(state, pts);
    e.state = 'gone';
    state.events.push({ type: 'enemyDown', x: e.x, y: e.y, kind: e.type, pts, bonus: wasBonus });
    if (wasBonus && state.bonus) state.bonus.hits++;
    if (e.carrying) {
      state.pickups.push({ x: e.x, y: e.y, t: 0, freed: true });
      state.events.push({ type: 'freed', x: e.x, y: e.y });
    } else if (e.type === 'hawkmoth' && !state.bonus) {
      state.pickups.push({ x: e.x, y: e.y, t: 0, freed: false });
    }
    if (e.escorts) {
      for (const id of e.escorts) {
        const o = findEnemy(state, id);
        if (o && o.leader === e.id) o.leader = null;
      }
    }
    return true;
  }

  function updateShots(state, dt) {
    for (const s of state.shots) s.y -= SHOT_SPEED * dt;
    state.shots = state.shots.filter((s) => s.y > -20);
    for (const s of state.shots) {
      for (const e of state.enemies) {
        if (e.state === 'gone') continue;
        if (Math.abs(s.x - e.x) < e.r + 3 && Math.abs(s.y - e.y) < e.r + 6) {
          s.dead = true;
          hitEnemy(state, e);
          break;
        }
      }
    }
    state.shots = state.shots.filter((s) => !s.dead);
    state.enemies = state.enemies.filter((e) => e.state !== 'gone');

    for (const s of state.enemyShots) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    state.enemyShots = state.enemyShots.filter((s) => s.y < H + 20 && s.x > -20 && s.x < W + 20);
  }

  function playerCollisions(state) {
    const p = state.player;
    if (!p.alive) return;
    // Enemy sparks: a firefly takes the hit if the spark reaches it first.
    for (const s of state.enemyShots) {
      for (const w of wingPositions(state)) {
        if (Math.hypot(s.x - w.x, s.y - w.y) < WING_R + 4) {
          if (loseWing(state, w.side)) s.dead = true;
          break;
        }
      }
      if (s.dead) continue;
      if (Math.hypot(s.x - p.x, s.y - PLAYER_Y) < PLAYER_R + 3) {
        if (killPlayer(state)) s.dead = true;
      }
    }
    state.enemyShots = state.enemyShots.filter((s) => !s.dead);
    if (!p.alive) return;

    for (const e of state.enemies) {
      if (e.state !== 'diving' && e.state !== 'entering' && e.state !== 'homing') continue;
      // The magpie snatches a firefly it reaches.
      if (e.type === 'magpie' && e.state === 'diving' && !e.carrying) {
        for (const w of wingPositions(state)) {
          if (Math.hypot(e.x - w.x, e.y - w.y) < WING_R + 10 && !state.godMode && p.invuln <= 0) {
            p.wings--;
            e.carrying = true;
            e.state = 'homing';
            e.speed = 190;
            state.events.push({ type: 'steal', x: w.x, y: w.y });
            break;
          }
        }
        if (e.carrying) continue;
      }
      for (const w of wingPositions(state)) {
        if (Math.hypot(e.x - w.x, e.y - w.y) < WING_R + e.r - 4) {
          if (loseWing(state, w.side)) {
            hitEnemy(state, Object.assign(e, { hp: 1 }));
          }
          break;
        }
      }
      if (e.state === 'gone') continue;
      if (Math.hypot(e.x - p.x, e.y - PLAYER_Y) < PLAYER_R + e.r - 3) {
        if (killPlayer(state)) {
          e.hp = 1;
          hitEnemy(state, e);
        }
        break;
      }
    }
    state.enemies = state.enemies.filter((e) => e.state !== 'gone');
  }

  function updatePickups(state, dt) {
    const p = state.player;
    for (const k of state.pickups) {
      k.t += dt;
      k.y += 85 * dt;
      k.x += Math.sin(k.t * 3) * 18 * dt;
      if (p.alive && Math.abs(k.x - p.x) < 30 && Math.abs(k.y - PLAYER_Y) < 22) {
        k.caught = true;
        if (p.wings < MAX_WINGS) {
          p.wings++;
          state.events.push({ type: 'wingGained', x: k.x, y: k.y });
        } else {
          addScore(state, 500);
          state.events.push({ type: 'pickupPoints', x: k.x, y: k.y, pts: 500 });
        }
        const lim = playerLimits(state);
        p.x = Math.max(lim.min, Math.min(lim.max, p.x));
      }
    }
    state.pickups = state.pickups.filter((k) => !k.caught && k.y < H + 20);
  }

  // ---------- main update ----------
  function update(state, dt, input) {
    const inp = input || {};
    state.events = [];
    if (state.over || state.paused) return state;
    state.time += dt;
    state.phaseTime += dt;
    const p = state.player;
    if (p.cooldown > 0) p.cooldown -= dt;
    if (p.invuln > 0) p.invuln -= dt;

    movePlayer(state, dt, inp);
    tryFire(state, inp);
    updateFormation(state, dt);

    if (state.phase === 'intro') {
      if (state.phaseTime >= 2) {
        state.phase = 'play';
        state.phaseTime = 0;
      }
    } else if (state.phase === 'play') {
      while (state.spawns.length && state.spawns[0].at <= state.phaseTime) spawnEnemy(state, state.spawns.shift());
      updateDives(state, dt);
    }

    updateEnemies(state, dt);
    updateShots(state, dt);
    if (!state.bonus) playerCollisions(state);
    updatePickups(state, dt);

    if (!p.alive) {
      p.respawn -= dt;
      if (p.respawn <= 1 && p.respawn + dt > 1) {
        // Divers head home so the new lantern gets a clear start.
        for (const e of state.enemies) {
          if (e.state === 'diving') {
            const s = slotPos(state, e.slot);
            e.x = s.x;
            e.y = -30;
            e.state = 'homing';
            e.leader = null;
            e.escorts = null;
          }
        }
        state.enemyShots = [];
      }
      if (p.respawn <= 0) {
        if (state.lives <= 0) {
          state.over = true;
          state.phase = 'gameover';
          state.events.push({ type: 'gameOver' });
        } else {
          p.alive = true;
          p.x = W / 2;
          p.invuln = 2;
          state.events.push({ type: 'respawn' });
        }
      }
    }

    if (state.phase === 'play' && !state.spawns.length && !state.enemies.length && p.alive) {
      state.phase = 'clear';
      state.phaseTime = 0;
      if (state.bonus) {
        const perfect = state.bonus.hits === state.bonus.total;
        const pts = perfect ? BONUS_PERFECT : state.bonus.hits * BONUS_HIT;
        state.bonusResult = { hits: state.bonus.hits, total: state.bonus.total, pts, perfect };
        addScore(state, pts);
        state.events.push({ type: 'bonusResult', perfect, pts });
      } else {
        state.events.push({ type: 'stageClear' });
      }
    } else if (state.phase === 'clear' && state.phaseTime >= (state.bonusResult ? 3 : 1.6)) {
      const events = state.events;
      startStage(state, state.stage + 1);
      state.events = events.concat(state.events);
    }
    return state;
  }

  function togglePause(state) {
    if (state.over) return state.paused;
    state.paused = !state.paused;
    return state.paused;
  }

  // ---------- high scores ----------
  const HS_KEY = 'lanternfall.highscores.v1';

  function addHighScore(list, entry) {
    const next = (list || []).concat([entry]).filter((e) => e && typeof e.score === 'number');
    next.sort((a, b) => b.score - a.score);
    return next.slice(0, 5);
  }

  function qualifies(list, score) {
    if (score <= 0) return false;
    return (list || []).length < 5 || score > list[list.length - 1].score;
  }

  function loadHighScores(storage) {
    try {
      const raw = storage && storage.getItem(HS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? addHighScore(list.slice(0, 5), null).slice(0, 5) : [];
    } catch (e) {
      return [];
    }
  }

  function saveHighScores(storage, list) {
    try {
      if (storage) storage.setItem(HS_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------- a simple pilot, used by tests and the title-screen demo ----------
  function autopilot(state) {
    const p = state.player;
    const input = { fire: true, targetX: null, left: false, right: false };
    // Dodge the nearest spark coming down at us.
    let threat = null;
    for (const s of state.enemyShots) {
      const t = (PLAYER_Y - s.y) / s.vy;
      if (t < 0 || t > 0.9) continue;
      const xAt = s.x + s.vx * t;
      if (Math.abs(xAt - p.x) < 26 && (!threat || t < threat.t)) threat = { t, x: xAt };
    }
    if (threat) {
      input.targetX = threat.x > p.x ? p.x - 60 : p.x + 60;
      if (input.targetX < 30) input.targetX = p.x + 60;
      if (input.targetX > W - 30) input.targetX = p.x - 60;
      return input;
    }
    const pick = state.pickups[0];
    if (pick && pick.y > 300) {
      input.targetX = pick.x;
      return input;
    }
    let best = null;
    for (const e of state.enemies) {
      if (e.y > PLAYER_Y - 40) continue;
      const score = e.y + (e.state === 'diving' ? 200 : 0) - Math.abs(e.x - p.x) * 0.3;
      if (!best || score > best.score) best = { score, e };
    }
    if (best) input.targetX = best.e.x;
    return input;
  }

  return {
    W, H, PLAYER_Y, PLAYER_R, WING_DX, TYPES, ROWS,
    FIRST_EXTRA_LIFE, EXTRA_LIFE_EVERY, BONUS_PERFECT, BONUS_HIT, MAX_WINGS, START_LIVES,
    makeRng, makePath, pathAt, buildSlots, slotPos, stageConfig, isBonusStage,
    newGame, startStage, update, addScore, togglePause, startDive, hitEnemy, spawnEnemy,
    wingPositions, playerLimits, killPlayer,
    addHighScore, qualifies, loadHighScores, saveHighScores, HS_KEY,
    autopilot,
  };
});
