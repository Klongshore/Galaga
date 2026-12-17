// Runs the browser front end (game.js) against a stand-in page and canvas,
// to catch errors in the drawing, sound and control code without a real browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function fakeContext() {
  const calls = { fillText: [] };
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
      if (prop === 'fillText') return (t) => calls.fillText.push(String(t));
      return () => {};
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  return { ctx, calls };
}

function boot() {
  const { ctx, calls } = fakeContext();
  const listeners = {};
  const on = (target) => (type, fn) => { (listeners[target + ':' + type] ||= []).push(fn); };
  const canvas = {
    style: {}, width: 0, height: 0,
    getContext: () => ctx,
    addEventListener: on('canvas'),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 640 }),
    setPointerCapture() {},
  };
  const store = {};
  let frameFn = null;
  let now = 0;
  const window = {
    innerWidth: 360, innerHeight: 640, devicePixelRatio: 1,
    addEventListener: on('window'),
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
  };
  const sandbox = {
    window, self: window, console, Math, Date, JSON, Set, Array, Object, Number, String, Proxy,
    document: { getElementById: () => canvas, addEventListener: on('document'), hidden: false },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frameFn = fn; },
  };
  window.window = window;
  vm.createContext(sandbox);
  for (const f of ['core.js', 'game.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'), sandbox, { filename: f });
  }
  const api = {
    calls, store,
    frames(seconds) {
      for (let i = 0; i < Math.round(seconds * 60); i++) { now += 1000 / 60; frameFn(now); }
    },
    key(type, key) { for (const fn of listeners['window:' + type] || []) fn({ key, repeat: false, preventDefault() {} }); },
    press(key) { api.key('keydown', key); api.key('keyup', key); },
    tap(x, y) { for (const fn of listeners['canvas:pointerdown'] || []) fn({ clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', preventDefault() {} }); },
    lastText() { return calls.fillText.slice(-80).join(' | '); },
  };
  return api;
}

test('titleScreen_drawsTheGameNameAndRunsTheDemoWithoutErrors', () => {
  const g = boot();
  g.frames(5);
  assert.match(g.lastText(), /LANTERNFALL/);
  assert.match(g.lastText(), /Press Enter or tap to start/);
});

test('enterOnTheTitle_startsStageOne', () => {
  const g = boot();
  g.frames(0.5);
  g.press('Enter');
  g.frames(0.5);
  assert.match(g.lastText(), /STAGE 1/);
});

test('tapOnTheTitle_startsTheGameAndHoldingFirePlaysOn', () => {
  const g = boot();
  g.frames(0.5);
  g.tap(180, 500);
  g.key('keydown', ' ');
  g.key('keydown', 'ArrowLeft');
  g.frames(20);
  assert.match(g.lastText(), /SCORE/);
});

test('pKeyDuringPlay_showsThePauseScreen', () => {
  const g = boot();
  g.press('Enter');
  g.frames(3);
  g.press('p');
  g.frames(0.2);
  assert.match(g.lastText(), /PAUSED/);
});

test('mKey_remembersThatSoundIsOff', () => {
  const g = boot();
  g.press('m');
  assert.equal(g.store['lanternfall.muted'], '1');
  g.press('m');
  assert.equal(g.store['lanternfall.muted'], '0');
});

test('idleLantern_eventuallyLosesEveryLifeAndSavesTheScore', () => {
  const g = boot();
  g.press('Enter');
  g.key('keydown', ' ');
  g.frames(300);
  assert.match(g.lastText(), /THE LIGHT IS OUT/);
  const saved = JSON.parse(g.store['lanternfall.highscores.v1'] || '[]');
  assert.ok(saved.length >= 1, 'a high score was saved');
});
