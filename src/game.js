/*
 * Lanternfall: drawing, sound and controls for the browser.
 * The rules live in core.js (LanternCore).
 */
(function () {
  'use strict';
  const C = window.LanternCore;
  const { W, H, PLAYER_Y } = C;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const STEP = 1 / 60;

  // ---------- storage (may be missing in some frames) ----------
  let store = null;
  try { store = window.localStorage; store.getItem('x'); } catch (e) { store = null; }

  let muted = false;
  try { muted = store ? store.getItem('lanternfall.muted') === '1' : false; } catch (e) { muted = false; }

  // ---------- screen and scaling ----------
  let scale = 1;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const availW = window.innerWidth, availH = window.innerHeight;
    scale = Math.min(availW / W, availH / H);
    canvas.style.width = Math.floor(W * scale) + 'px';
    canvas.style.height = Math.floor(H * scale) + 'px';
    canvas.width = Math.floor(W * scale * dpr);
    canvas.height = Math.floor(H * scale * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------- sound (all made here with Web Audio) ----------
  let actx = null;
  function audio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
    return actx;
  }
  function tone(freq, dur, opts) {
    if (muted) return;
    const a = audio();
    if (!a) return;
    const o = opts || {};
    const t0 = a.currentTime + (o.delay || 0);
    const osc = a.createOscillator();
    const g = a.createGain();
    osc.type = o.type || 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.12, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(a.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
  function hiss(dur, vol, cutoff) {
    if (muted) return;
    const a = audio();
    if (!a) return;
    const len = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = a.createBufferSource();
    src.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff || 1800;
    const g = a.createGain();
    g.gain.value = vol || 0.15;
    src.connect(f).connect(g).connect(a.destination);
    src.start();
  }
  // A short, original tune: a rising night-time figure in D minor.
  const JINGLE = [[293.7, 0], [349.2, 0.14], [440, 0.28], [587.3, 0.42], [523.3, 0.62], [440, 0.76], [523.3, 0.9], [587.3, 1.1]];
  const BONUS_TUNE = [[392, 0], [493.9, 0.1], [587.3, 0.2], [784, 0.3], [740, 0.5], [784, 0.62]];
  const sounds = {
    shoot: () => tone(880, 0.07, { type: 'square', to: 1500, vol: 0.05 }),
    enemyShoot: () => tone(300, 0.09, { type: 'sine', to: 180, vol: 0.04 }),
    hurt: () => tone(520, 0.08, { type: 'square', to: 360, vol: 0.06 }),
    pop: () => { hiss(0.18, 0.12, 2400); tone(240, 0.12, { type: 'triangle', to: 90, vol: 0.08 }); },
    dive: () => tone(700, 0.35, { type: 'sine', to: 320, vol: 0.03 }),
    down: () => { hiss(0.9, 0.22, 900); tone(330, 0.9, { type: 'sawtooth', to: 50, vol: 0.08 }); },
    wing: () => [660, 880, 1175].forEach((f, i) => tone(f, 0.12, { delay: i * 0.07, vol: 0.07 })),
    wingLost: () => tone(600, 0.25, { type: 'triangle', to: 200, vol: 0.07 }),
    steal: () => [500, 420, 500, 420, 360].forEach((f, i) => tone(f, 0.08, { type: 'square', delay: i * 0.06, vol: 0.05 })),
    extra: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, { delay: i * 0.09, vol: 0.08 })),
    jingle: () => JINGLE.forEach(([f, d]) => tone(f, 0.22, { delay: d, vol: 0.07 })),
    bonusTune: () => BONUS_TUNE.forEach(([f, d]) => tone(f, 0.18, { delay: d, vol: 0.07 })),
    over: () => [440, 392, 349, 294].forEach((f, i) => tone(f, 0.35, { delay: i * 0.28, vol: 0.08 })),
  };

  // ---------- input ----------
  const keys = {};
  const pointer = { x: null, down: false, active: false };
  function toGame(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * W, y: ((clientY - r.top) / r.height) * H };
  }
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault();
    if (e.repeat) return;
    keys[k] = true;
    if (k === 'arrowleft' || k === 'arrowright' || k === 'a' || k === 'd') pointer.active = false;
    if (k === 'p' || k === 'escape') onPause();
    else if (k === 'm') toggleMute();
    else if (k === 'enter' || k === ' ' || k === 'z') onStartKey();
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio();
    const g = toGame(e.clientX, e.clientY);
    if (hitButton(g)) return;
    pointer.x = g.x;
    pointer.down = true;
    pointer.active = true;
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    onStartKey();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || pointer.down) {
      pointer.x = toGame(e.clientX, e.clientY).x;
      pointer.active = true;
    }
  });
  const release = () => { pointer.down = false; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game && !game.over && !game.paused && mode === 'play') C.togglePause(game);
  });

  function readInput() {
    return {
      left: !!(keys.arrowleft || keys.a),
      right: !!(keys.arrowright || keys.d),
      fire: !!(keys[' '] || keys.z || keys.arrowup || keys.w || pointer.down),
      targetX: pointer.active ? pointer.x : null,
    };
  }

  // On-screen buttons (top right) for pause and sound.
  const BUTTONS = [
    { id: 'pause', x: W - 30, y: 46, r: 13 },
    { id: 'mute', x: W - 62, y: 46, r: 13 },
  ];
  function hitButton(g) {
    for (const b of BUTTONS) {
      if (Math.hypot(g.x - b.x, g.y - b.y) <= b.r + 6) {
        if (b.id === 'pause') onPause();
        else toggleMute();
        return true;
      }
    }
    return false;
  }

  function toggleMute() {
    muted = !muted;
    try { if (store) store.setItem('lanternfall.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
  }

  // ---------- game flow ----------
  let mode = 'title'; // title | play | over
  let game = null;
  let demo = C.newGame({ seed: 7, godMode: true });
  let highScores = C.loadHighScores(store);
  let lastRank = -1;
  let overTime = 0;
  const particles = [];
  const floaters = [];
  let shake = 0;
  let banner = null;

  function startGame() {
    audio();
    game = C.newGame({ seed: (Date.now() & 0x7fffffff) || 1 });
    mode = 'play';
    particles.length = 0;
    floaters.length = 0;
    lastRank = -1;
  }
  function onStartKey() {
    if (mode === 'title') startGame();
    else if (mode === 'over' && overTime > 1.2) { mode = 'title'; demo = C.newGame({ seed: 7, godMode: true }); }
    else if (mode === 'play' && game.paused) C.togglePause(game);
  }
  function onPause() {
    if (mode === 'play' && game) C.togglePause(game);
  }

  function endGame() {
    mode = 'over';
    overTime = 0;
    lastRank = -1;
    if (C.qualifies(highScores, game.score)) {
      const entry = { score: game.score, stage: game.stage, date: new Date().toLocaleDateString(), id: Date.now() };
      highScores = C.addHighScore(highScores, entry);
      lastRank = highScores.findIndex((h) => h.id === entry.id);
      C.saveHighScores(store, highScores);
    }
  }

  // ---------- effects ----------
  const PALETTE = {
    dustwing: ['#c9a27a', '#8a6446'],
    lunaria: ['#b9f2cf', '#5fbf8e'],
    hawkmoth: ['#b48ad8', '#5e3a86'],
    magpie: ['#f2f4f8', '#20232c'],
  };
  function burst(x, y, colors, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random()) * (speed || 120);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.5, max: 1, c: colors[i % colors.length], s: 1.5 + Math.random() * 2 });
    }
  }
  function handleEvents(state, live) {
    for (const ev of state.events) {
      switch (ev.type) {
        case 'shoot': if (live) sounds.shoot(); break;
        case 'enemyShoot': if (live) sounds.enemyShoot(); break;
        case 'enemyHurt': if (live) sounds.hurt(); burst(ev.x, ev.y, ['#ffd38a', '#fff'], 6, 80); break;
        case 'enemyDown':
          if (live) sounds.pop();
          burst(ev.x, ev.y, PALETTE[ev.kind].concat(['#ffe7a8']), 18, 130);
          if (live && ev.pts >= 400) floaters.push({ x: ev.x, y: ev.y, t: 0, text: String(ev.pts) });
          break;
        case 'dive': if (live && ev.kind !== 'dustwing') sounds.dive(); break;
        case 'playerDown':
          if (live) { sounds.down(); shake = 0.5; }
          burst(ev.x, ev.y, ['#ffb347', '#ffe08a', '#ff7a3d', '#fff4d6'], 44, 200);
          break;
        case 'wingGained': if (live) sounds.wing(); burst(ev.x, ev.y, ['#e8ff8a', '#fff'], 10, 70); break;
        case 'wingLost': if (live) sounds.wingLost(); burst(ev.x, ev.y, ['#e8ff8a', '#b6ff5a'], 14, 110); break;
        case 'steal': if (live) { sounds.steal(); banner = { text: 'A magpie took a firefly!', t: 0, dur: 1.8 }; } break;
        case 'freed': if (live) banner = { text: 'Firefly freed. Catch it!', t: 0, dur: 1.6 }; break;
        case 'pickupPoints': if (live) floaters.push({ x: ev.x, y: ev.y, t: 0, text: '500' }); break;
        case 'extraLife': if (live) { sounds.extra(); banner = { text: 'Extra lantern!', t: 0, dur: 1.6 }; } break;
        case 'stage': if (live) (ev.bonus ? sounds.bonusTune : sounds.jingle)(); break;
        case 'gameOver': if (live) { sounds.over(); endGame(); } break;
      }
    }
  }

  // ---------- background ----------
  const stars = [];
  for (let i = 0; i < 90; i++) stars.push({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.4 + 0.3, v: 6 + Math.random() * 22, p: Math.random() * 6 });
  const hills = [];
  for (let x = -10; x <= W + 10; x += 12) hills.push({ x, h: 26 + Math.sin(x * 0.05) * 8 + Math.sin(x * 0.17) * 5 + Math.random() * 6 });

  function drawBackground(t, dt) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#070b24');
    g.addColorStop(0.55, '#141a46');
    g.addColorStop(1, '#2a2058');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // moon
    ctx.save();
    ctx.fillStyle = 'rgba(255,244,214,0.10)';
    ctx.beginPath(); ctx.arc(286, 150, 46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f6edd2';
    ctx.beginPath(); ctx.arc(286, 150, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#141a46';
    ctx.beginPath(); ctx.arc(298, 142, 23, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    for (const s of stars) {
      s.y += s.v * dt;
      if (s.y > H) { s.y = -2; s.x = Math.random() * W; }
      const tw = 0.55 + 0.45 * Math.sin(t * 2 + s.p);
      ctx.fillStyle = `rgba(230,232,255,${tw * 0.85})`;
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    // treeline
    ctx.fillStyle = '#0a0c1e';
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (const h of hills) ctx.lineTo(h.x, H - h.h);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  }

  // ---------- sprites (drawn with shapes) ----------
  function drawLantern(x, y, t, ghost) {
    ctx.save();
    ctx.translate(x, y);
    if (ghost) ctx.globalAlpha = 0.45 + 0.35 * Math.sin(t * 20);
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
    glow.addColorStop(0, 'rgba(255,200,90,0.55)');
    glow.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
    // fins
    ctx.fillStyle = '#7a3b1e';
    ctx.beginPath(); ctx.moveTo(-9, 2); ctx.lineTo(-17, 12); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(9, 2); ctx.lineTo(17, 12); ctx.lineTo(8, 10); ctx.closePath(); ctx.fill();
    // paper body
    const body = ctx.createLinearGradient(-10, 0, 10, 0);
    body.addColorStop(0, '#e2741f');
    body.addColorStop(0.5, '#ffd36b');
    body.addColorStop(1, '#e2741f');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(0, 0, 10, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(122,59,30,0.6)';
    ctx.lineWidth = 1;
    for (const ry of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(-9.5 + Math.abs(ry) * 0.2, ry); ctx.lineTo(9.5 - Math.abs(ry) * 0.2, ry); ctx.stroke(); }
    // caps and flame
    ctx.fillStyle = '#4a2412';
    ctx.fillRect(-6, -15, 12, 3);
    ctx.fillRect(-5, 12, 10, 3);
    ctx.fillStyle = '#fff6cf';
    ctx.beginPath(); ctx.ellipse(0, 1 + Math.sin(t * 18) * 0.6, 2.4, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4a2412';
    ctx.fillRect(-1, -21, 2, 6);
    ctx.restore();
  }

  function drawFirefly(x, y, t) {
    ctx.save();
    ctx.translate(x, y);
    const pulse = 0.6 + 0.4 * Math.sin(t * 7);
    ctx.fillStyle = `rgba(214,255,110,${0.25 * pulse + 0.1})`;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(220,230,255,0.75)';
    const f = Math.sin(t * 40) * 2;
    ctx.beginPath(); ctx.ellipse(-4, -3, 4, 2 + f * 0.3, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(4, -3, 4, 2 + f * 0.3, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2e2a1e';
    ctx.beginPath(); ctx.ellipse(0, -2, 2.2, 3.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e9ff7a';
    ctx.beginPath(); ctx.ellipse(0, 3, 3, 3.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawMoth(e, t) {
    const [light, dark] = PALETTE[e.type];
    const flap = e.state === 'formation' ? 0.75 + 0.25 * Math.sin(t * 6 + e.phase) : 0.55 + 0.45 * Math.sin(t * 16 + e.phase);
    const size = e.r / 12;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.angle + Math.PI / 2);
    ctx.scale(size, size);
    const flash = e.hitFlash > 0;
    const hurt = e.type === 'hawkmoth' && e.hp === 1;
    const wingA = flash ? '#ffffff' : hurt ? '#f0a35e' : light;
    const wingB = flash ? '#ffe8b0' : hurt ? '#a4522a' : dark;
    // fore wings
    ctx.fillStyle = wingB;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s * flap + s * 0.08, 1);
      ctx.beginPath();
      ctx.moveTo(1, -4);
      ctx.quadraticCurveTo(14, -16, 17, -4);
      ctx.quadraticCurveTo(15, 3, 2, 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = wingA;
      ctx.beginPath();
      ctx.moveTo(2, -3);
      ctx.quadraticCurveTo(12, -12, 14, -4);
      ctx.quadraticCurveTo(12, 1, 3, 1);
      ctx.closePath();
      ctx.fill();
      // hind wing
      ctx.fillStyle = wingB;
      ctx.beginPath();
      ctx.moveTo(1, 1);
      if (e.type === 'lunaria') {
        ctx.quadraticCurveTo(11, 4, 9, 10);
        ctx.quadraticCurveTo(6, 18, 4, 22);
        ctx.quadraticCurveTo(3, 12, 1, 6);
      } else {
        ctx.quadraticCurveTo(12, 4, 10, 10);
        ctx.quadraticCurveTo(5, 12, 1, 6);
      }
      ctx.closePath();
      ctx.fill();
      // eye spot
      ctx.fillStyle = e.type === 'hawkmoth' ? '#ffd86b' : e.type === 'lunaria' ? '#f7d36a' : '#3b2618';
      ctx.beginPath(); ctx.arc(10, -5, e.type === 'dustwing' ? 1.4 : 2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = wingB;
    }
    // body
    ctx.fillStyle = e.type === 'hawkmoth' ? '#3a2052' : '#4a3626';
    ctx.beginPath(); ctx.ellipse(0, 2, 2.6, 8, 0, 0, Math.PI * 2); ctx.fill();
    if (e.type === 'hawkmoth') {
      ctx.strokeStyle = '#d6b4ff';
      ctx.lineWidth = 0.9;
      for (const yy of [2, 5, 8]) { ctx.beginPath(); ctx.moveTo(-2.2, yy); ctx.lineTo(2.2, yy); ctx.stroke(); }
    }
    ctx.strokeStyle = wingB;
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-1, -5); ctx.quadraticCurveTo(-4, -10, -6, -11); ctx.moveTo(1, -5); ctx.quadraticCurveTo(4, -10, 6, -11); ctx.stroke();
    ctx.restore();
  }

  function drawMagpie(e, t) {
    const flap = 0.5 + 0.5 * Math.sin(t * (e.state === 'formation' ? 5 : 14) + e.phase);
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.angle + Math.PI / 2);
    const flash = e.hitFlash > 0;
    // wings
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s, 1);
      ctx.fillStyle = flash ? '#fff' : '#1b1e28';
      ctx.beginPath();
      ctx.moveTo(3, -2);
      ctx.quadraticCurveTo(12, -6 - flap * 6, 20, -2 - flap * 8);
      ctx.quadraticCurveTo(14, 4, 4, 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#eef1f8';
      ctx.beginPath(); ctx.ellipse(9, 0, 4, 2, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a63c9';
      ctx.beginPath(); ctx.moveTo(14, -3 - flap * 5); ctx.lineTo(19, -2 - flap * 8); ctx.lineTo(15, 0); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // tail
    ctx.fillStyle = '#26315a';
    ctx.beginPath(); ctx.moveTo(-3, 6); ctx.lineTo(0, 20); ctx.lineTo(3, 6); ctx.closePath(); ctx.fill();
    // body and head
    ctx.fillStyle = '#eef1f8';
    ctx.beginPath(); ctx.ellipse(0, 2, 4.5, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#14161e';
    ctx.beginPath(); ctx.arc(0, -6, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e0b84a';
    ctx.beginPath(); ctx.moveTo(-1.4, -9.6); ctx.lineTo(0, -13.5); ctx.lineTo(1.4, -9.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(-2.2, -7.5, 1.3, 1.3);
    ctx.fillRect(0.9, -7.5, 1.3, 1.3);
    ctx.restore();
    if (e.carrying) {
      // the stolen firefly, held in a little cage under the bird
      drawFirefly(e.x, e.y + 16, t);
      ctx.strokeStyle = 'rgba(210,214,230,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(e.x, e.y + 16, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(e.x - 6, e.y + 9); ctx.lineTo(e.x - 6, e.y + 23); ctx.moveTo(e.x, e.y + 7); ctx.lineTo(e.x, e.y + 25); ctx.moveTo(e.x + 6, e.y + 9); ctx.lineTo(e.x + 6, e.y + 23); ctx.stroke();
    }
  }

  function drawWorld(state, t, dt) {
    const p = state.player;
    for (const k of state.pickups) drawFirefly(k.x, k.y, t + k.t);
    for (const e of state.enemies) (e.type === 'magpie' ? drawMagpie : drawMoth)(e, t);
    // player sparks
    for (const s of state.shots) {
      ctx.fillStyle = 'rgba(255,190,80,0.35)';
      ctx.beginPath(); ctx.ellipse(s.x, s.y + 4, 4, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff1b8';
      ctx.beginPath(); ctx.ellipse(s.x, s.y, 1.8, 5, 0, 0, Math.PI * 2); ctx.fill();
    }
    // moth dust
    for (const s of state.enemyShots) {
      ctx.fillStyle = 'rgba(200,170,255,0.3)';
      ctx.beginPath(); ctx.arc(s.x, s.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#efe2ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    if (p.alive) {
      for (const w of C.wingPositions(state)) drawFirefly(w.x, w.y, t + w.side);
      drawLantern(p.x, PLAYER_Y, t, p.invuln > 0);
    }
    // particles
    for (const q of particles) {
      q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.97; q.vy *= 0.97; q.life -= dt;
      ctx.globalAlpha = Math.max(0, Math.min(1, q.life * 1.6));
      ctx.fillStyle = q.c;
      ctx.fillRect(q.x, q.y, q.s, q.s);
    }
    ctx.globalAlpha = 1;
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
    for (const f of floaters) {
      f.t += dt;
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.1);
      text(f.text, f.x, f.y - f.t * 24, 12, '#ffe39a', 'center');
    }
    ctx.globalAlpha = 1;
    for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].t > 1.1) floaters.splice(i, 1);
  }

  // ---------- text and HUD ----------
  const FONT = '"Fredoka", "Trebuchet MS", system-ui, sans-serif';
  function text(str, x, y, size, color, align, weight) {
    ctx.font = `${weight || 600} ${size}px ${FONT}`;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || '#fff';
    ctx.fillText(str, x, y);
  }
  function glowText(str, x, y, size, color) {
    ctx.save();
    ctx.shadowColor = 'rgba(255,170,60,0.9)';
    ctx.shadowBlur = 18;
    text(str, x, y, size, color, 'center', 700);
    ctx.restore();
  }

  function drawHud(state) {
    const best = Math.max(state.score, highScores[0] ? highScores[0].score : 0);
    text('SCORE', 12, 14, 10, '#f3a95a');
    text(String(state.score), 12, 28, 15, '#fff4dc');
    text('BEST', W / 2, 14, 10, '#f3a95a', 'center');
    text(String(best), W / 2, 28, 15, '#fff4dc', 'center');
    text('STAGE', W - 12, 14, 10, '#f3a95a', 'right');
    text(String(state.stage), W - 12, 28, 15, '#fff4dc', 'right');
    // lives as small lanterns
    for (let i = 0; i < Math.min(state.lives - (state.player.alive ? 1 : 0), 6); i++) {
      ctx.save();
      ctx.translate(14 + i * 16, H - 14);
      ctx.fillStyle = '#ffb347';
      ctx.beginPath(); ctx.ellipse(0, 0, 5, 6.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4a2412';
      ctx.fillRect(-3, -8, 6, 2);
      ctx.restore();
    }
    // buttons
    for (const b of BUTTONS) {
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe9c4';
      if (b.id === 'pause') {
        if (state.paused) { ctx.beginPath(); ctx.moveTo(b.x - 3, b.y - 6); ctx.lineTo(b.x + 6, b.y); ctx.lineTo(b.x - 3, b.y + 6); ctx.closePath(); ctx.fill(); }
        else { ctx.fillRect(b.x - 5, b.y - 6, 3.5, 12); ctx.fillRect(b.x + 1.5, b.y - 6, 3.5, 12); }
      } else {
        ctx.beginPath(); ctx.moveTo(b.x - 7, b.y - 3); ctx.lineTo(b.x - 3, b.y - 3); ctx.lineTo(b.x + 2, b.y - 7); ctx.lineTo(b.x + 2, b.y + 7); ctx.lineTo(b.x - 3, b.y + 3); ctx.lineTo(b.x - 7, b.y + 3); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#ffe9c4'; ctx.lineWidth = 1.5;
        if (muted) { ctx.beginPath(); ctx.moveTo(b.x + 4, b.y - 4); ctx.lineTo(b.x + 9, b.y + 4); ctx.moveTo(b.x + 9, b.y - 4); ctx.lineTo(b.x + 4, b.y + 4); ctx.stroke(); }
        else { ctx.beginPath(); ctx.arc(b.x + 3, b.y, 5, -0.8, 0.8); ctx.stroke(); }
      }
    }
  }

  function drawMessages(state, dt) {
    if (state.phase === 'intro') {
      const label = C.isBonusStage(state.stage) ? 'MOONLIT FLIGHT' : 'STAGE ' + state.stage;
      glowText(label, W / 2, H / 2 - 20, 28, '#ffe2a8');
      text(C.isBonusStage(state.stage) ? 'Bonus: the moths will not attack. Catch them all!' : 'Keep the light burning', W / 2, H / 2 + 14, 13, '#d9d3ff', 'center', 500);
    }
    if (state.phase === 'clear' && state.bonusResult) {
      const r = state.bonusResult;
      glowText(r.perfect ? 'PERFECT!' : 'MOONLIT FLIGHT OVER', W / 2, H / 2 - 30, 24, '#ffe2a8');
      text(`Moths caught: ${r.hits} of ${r.total}`, W / 2, H / 2 + 6, 15, '#fff', 'center');
      text(`Bonus ${r.pts}`, W / 2, H / 2 + 32, 17, '#ffcf6b', 'center', 700);
    }
    if (!state.player.alive && !state.over && state.lives > 0 && state.player.respawn < 1.4) {
      text('Get ready', W / 2, H / 2 + 60, 16, '#ffe2a8', 'center');
    }
    if (banner) {
      banner.t += dt;
      ctx.globalAlpha = Math.max(0, Math.min(1, (banner.dur - banner.t) * 3));
      text(banner.text, W / 2, 420, 15, '#eaff9a', 'center', 700);
      ctx.globalAlpha = 1;
      if (banner.t > banner.dur) banner = null;
    }
    if (state.paused) {
      ctx.fillStyle = 'rgba(6,8,24,0.65)';
      ctx.fillRect(0, 0, W, H);
      glowText('PAUSED', W / 2, H / 2 - 10, 30, '#ffe2a8');
      text('Press P or tap to carry on', W / 2, H / 2 + 24, 14, '#d9d3ff', 'center', 500);
    }
  }

  function drawTitle(t) {
    ctx.fillStyle = 'rgba(6,8,24,0.55)';
    ctx.fillRect(0, 0, W, H);
    glowText('LANTERNFALL', W / 2, 120, 40, '#ffd98a');
    text('A night shooter. Keep the light burning.', W / 2, 156, 13, '#d9d3ff', 'center', 500);
    drawLantern(W / 2, 214, t, false);
    const rows = [
      ['dustwing', 'Dustwing', '50 / 100'],
      ['lunaria', 'Lunaria', '80 / 160'],
      ['hawkmoth', 'Hawkmoth (2 hits)', '150 / 400+'],
      ['magpie', 'Magpie (thief)', '200 / 500'],
    ];
    rows.forEach(([type, name, pts], i) => {
      const y = 268 + i * 34;
      const fake = { type, x: 92, y, r: C.TYPES[type].r, angle: -Math.PI / 2, state: 'formation', phase: i, hp: 2, hitFlash: 0 };
      (type === 'magpie' ? drawMagpie : drawMoth)(fake, t);
      text(name, 120, y, 14, '#fff4dc');
      text(pts, W - 40, y, 13, '#f3a95a', 'right');
    });
    text('Shoot a hawkmoth for a firefly wingmate.', W / 2, 410, 12, '#eaff9a', 'center', 500);
    text('Magpies steal them. Shoot one to set it free.', W / 2, 428, 12, '#eaff9a', 'center', 500);
    text('BEST LANTERNS', W / 2, 462, 12, '#f3a95a', 'center');
    if (!highScores.length) text('No scores yet', W / 2, 482, 13, '#b8b2e0', 'center', 500);
    highScores.forEach((h, i) => {
      text(`${i + 1}.  ${h.score}`, W / 2 - 70, 482 + i * 17, 13, '#fff4dc');
      text(`stage ${h.stage}`, W / 2 + 70, 482 + i * 17, 13, '#b8b2e0', 'right', 500);
    });
    if (Math.sin(t * 4) > -0.3) text('Press Enter or tap to start', W / 2, 584, 16, '#ffe2a8', 'center', 700);
    text('Arrows or A/D move   Space fires   P pause   M sound', W / 2, 610, 10, '#9d97c9', 'center', 500);
  }

  function drawGameOver(t) {
    ctx.fillStyle = 'rgba(6,8,24,0.6)';
    ctx.fillRect(0, 0, W, H);
    glowText('THE LIGHT IS OUT', W / 2, 210, 28, '#ffd98a');
    text(`Score ${game.score}   Stage ${game.stage}`, W / 2, 250, 16, '#fff4dc', 'center');
    const acc = game.stats.shotsFired ? Math.round((game.stats.hits / game.stats.shotsFired) * 100) : 0;
    text(`Hits ${game.stats.hits}   Shots ${game.stats.shotsFired}`, W / 2, 274, 13, '#b8b2e0', 'center', 500);
    text('BEST LANTERNS', W / 2, 320, 12, '#f3a95a', 'center');
    highScores.forEach((h, i) => {
      const c = i === lastRank ? '#eaff9a' : '#fff4dc';
      text(`${i + 1}.  ${h.score}`, W / 2 - 70, 342 + i * 18, 14, c);
      text(`stage ${h.stage}`, W / 2 + 70, 342 + i * 18, 13, i === lastRank ? c : '#b8b2e0', 'right', 500);
    });
    if (lastRank >= 0) text('New best score!', W / 2, 450, 15, '#eaff9a', 'center', 700);
    if (overTime > 1.2 && Math.sin(t * 4) > -0.3) text('Press Enter or tap', W / 2, 520, 16, '#ffe2a8', 'center', 700);
    void acc;
  }

  // ---------- main loop ----------
  let last = performance.now();
  let acc = 0;
  let clock = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    clock += dt;
    if (mode === 'over') overTime += dt;
    while (acc >= STEP) {
      acc -= STEP;
      if (mode === 'title') {
        C.update(demo, STEP, C.autopilot(demo));
        handleEvents(demo, false);
        if (demo.stage > 6 || demo.time > 150) demo = C.newGame({ seed: 7 + Math.floor(clock), godMode: true });
      } else if (game) {
        C.update(game, STEP, mode === 'play' ? readInput() : {});
        handleEvents(game, mode === 'play');
      }
    }
    const state = mode === 'title' ? demo : game;
    const frozen = state.paused ? 0 : dt;
    ctx.save();
    if (shake > 0) {
      shake -= dt;
      ctx.translate((Math.random() - 0.5) * 6 * shake, (Math.random() - 0.5) * 6 * shake);
    }
    drawBackground(clock, frozen);
    drawWorld(state, clock, frozen);
    ctx.restore();
    if (mode === 'title') drawTitle(clock);
    else {
      drawHud(state);
      drawMessages(state, frozen);
      if (mode === 'over') drawGameOver(clock);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
