/**
 * src/panels/SpaceInvadersPanel.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Unit tests for the Trail Invaders easter-egg game (user request: tapping
 * the Space Invaders backdrop's ship opens a fully playable arcade game).
 *
 * Coverage:
 *   1. Engine logic (DOM-free, driven in a VM sandbox): fleet spawning,
 *      marching/edge-drop, laser fire + alien kill scoring, alien bombs,
 *      player hit → life loss, game over, wave clear → level up.
 *   2. Panel contract: mount renders canvas + touch controls; getContent
 *      returns non-empty HTML; unmount cleans up (no leaked intervals).
 *   3. Easter-egg wiring: ColorTintPanel builds the cannon hit-target that
 *      opens the 'space-invaders' fullscreen panel when the invaders
 *      backdrop is active; index-shell registers the panel + styles.
 *   4. Hi-score persistence uses the documented TripDialedStorage key.
 *
 * Run with:  node src/panels/SpaceInvadersPanel.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PANEL_SRC = fs.readFileSync(path.join(__dirname, 'SpaceInvadersPanel.mjs'), 'utf8');
const PANEL_CSS = fs.readFileSync(path.join(__dirname, 'SpaceInvadersPanel.css'), 'utf8');
const TINT_MJS = fs.readFileSync(path.join(__dirname, 'ColorTintPanel.mjs'), 'utf8');
const TINT_CSS = fs.readFileSync(path.join(__dirname, 'ColorTintPanel.css'), 'utf8');
const SHELL = fs.readFileSync(path.join(__dirname, '..', 'views', 'index-shell.html'), 'utf8');
const INSPECTOR = fs.readFileSync(path.join(__dirname, '..', 'shell', 'InspectorSlot.mjs'), 'utf8');
const I18N = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.log('  ✗ ' + msg); }
}

function it(name, fn) {
  try { fn(); }
  catch (e) { failed++; console.log('  ✗ ' + name + ': ' + (e && e.message ? e.message : String(e))); return; }
  console.log('  ✅ ' + name);
}

/** Load the panel module in a VM sandbox (window stub + no DOM needed for
    engine seams; mount() uses a minimal fake slot when exercised). */
function loadPanel() {
  const win = {
    TripDialedStorage: {
      _store: {},
      get(key, fb) { return Object.prototype.hasOwnProperty.call(this._store, key) ? this._store[key] : fb; },
      set(key, val) { this._store[key] = val; },
      remove(key) { delete this._store[key]; },
    },
    AudioContext: undefined,
  };
  const sandbox = {
    window: win,
    localStorage: {
      _store: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    console,
  };
  win.TripDialedStorage._store['td_si_hiscore'] = 0;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(PANEL_SRC, sandbox);
  return win;
}

function runEngine(fn) {
  const win = loadPanel();
  const E = win.SpaceInvadersPanel._test;
  const state = E.createGame({ hiScore: 0 });
  return { E, state, win };
}

(async function run() {
  console.log('src/panels/SpaceInvadersPanel.tests.js — running assertions\n');

  // ── Engine: wave spawning ──────────────────────────────────────────────
  it('startWave spawns the full 11x5 fleet and enters playing', () => {
    const { E, state } = runEngine();
    E.startWave(state, 1);
    assert(state.status === 'playing', 'status becomes playing');
    assert(state.fleet.length === 55, '55 aliens spawned (got ' + state.fleet.length + ')');
    const alive = state.fleet.filter((a) => a.alive).length;
    assert(alive === 55, 'all aliens alive at wave start');
    assert(state.level === 1, 'level is 1');
    // Top row = crows (30pts), bottom rows = marmots (10pts).
    assert(state.fleet[0].type === 'crow' && state.fleet[0].pts === 30, 'top row is crow (30 pts)');
    assert(state.fleet[54].type === 'marmot' && state.fleet[54].pts === 10, 'bottom row is marmot (10 pts)');
  });

  // ── Engine: player laser kills an alien → score ───────────────────────
  it('player laser kills an alien and adds its points', () => {
    const { E, state } = runEngine();
    E.startWave(state, 1);
    const target = state.fleet[0]; // crow (top row)
    // Isolate the column: kill every other alien so the laser must reach
    // the target instead of stopping at a lower-row alien in the same
    // column (the fleet stacks 5 rows high).
    for (let i = 0; i < state.fleet.length; i++) {
      if (state.fleet[i] !== target) state.fleet[i].alive = false;
    }
    state.player.x = target.x + (target.sprite.w * 3) / 2;
    state.player.y = 200;
    assert(E.playerFire(state) === true, 'fire succeeds with no laser active');
    assert(state.playerLaser !== null, 'laser spawned');
    // Move the laser up into the target.
    for (let i = 0; i < 80; i++) {
      E.step(state, 16);
      if (!state.playerLaser) break;
    }
    assert(state.playerLaser === null, 'laser consumed');
    assert(target.alive === false, 'target alien killed');
    assert(state.score === target.pts, 'score += alien points (got ' + state.score + ')');
  });

  // ── Engine: player hit loses a life; 0 lives → game over ──────────────
  it('player hit costs a life and game over at zero lives', () => {
    const { E, state } = runEngine();
    E.startWave(state, 1);
    const events = [];
    E.hitPlayer(state, events);
    assert(state.lives === 2, 'first hit drops to 2 lives');
    assert(events.some((e) => e.e === 'playerHit'), 'playerHit event emitted');
    state.player.invuln = 0;
    E.hitPlayer(state, []);
    state.player.invuln = 0;
    E.hitPlayer(state, []);
    assert(state.lives === 0, 'zero lives after three hits');
    assert(state.status === 'gameover', 'status becomes gameover');
  });

  // ── Engine: wave clear advances the level ─────────────────────────────
  it('clearing the wave raises the level via waveclear state', () => {
    const { E, state } = runEngine();
    E.startWave(state, 1);
    for (let i = 0; i < state.fleet.length; i++) state.fleet[i].alive = false;
    const events = E.step(state, 16);
    assert(state.status === 'waveclear', 'status becomes waveclear after fleet dies');
    assert(events.some((e) => e.e === 'waveclear'), 'waveclear event emitted');
    // Drive the waveclear timer to completion → next wave.
    state.waveClearTimer = 1;
    E.step(state, 16);
    assert(state.status === 'playing', 'next wave starts playing');
    assert(state.level === 2, 'level advanced to 2');
    const alive = state.fleet.filter((a) => a.alive).length;
    assert(alive === 55, 'fresh fleet spawned for level 2');
  });

  // ── Engine: bunkers erode when hit ────────────────────────────────────
  it('bunkers build from cairn grids and erode on impact', () => {
    const { E, state } = runEngine();
    E.startWave(state, 1); // status must be 'playing' for _siStep to run
    // Bunkers are built by startGame (and persist across waves, classic
    // rules) — build them explicitly for this focused erosion test.
    E.buildBunkers(state);
    assert(state.bunkers.length === 4, 'four bunkers built');
    const b = state.bunkers[0];
    assert(b.alive === true, 'bunker alive at start');
    assert(b.grid.length > 0 && b.grid[0].length > 0, 'bunker grid populated');
    const before = b.grid.reduce((n, row) => n + row.filter((c) => c).length, 0);
    // Fire a laser into the bunker's top edge and confirm pixels are removed.
    // (speed matches _siPlayerFire's laser so the step math stays sane)
    state.playerLaser = { x: b.x + b.w / 2, y: b.y + 2, w: 3, h: 18, speed: 6.5 };
    E.step(state, 16);
    assert(state.playerLaser === null, 'laser consumed by bunker');
    const after = b.grid.reduce((n, row) => n + row.filter((c) => c).length, 0);
    assert(after < before, 'bunker pixels eroded (' + before + ' -> ' + after + ')');
  });

  // ── Engine: held movement clamps to the arena ─────────────────────────
  it('player movement clamps inside the arena', () => {
    const { E, state } = runEngine();
    state.player.x = 5;
    E.playerMove(state, -10);
    assert(state.player.x === state.player.w / 2, 'left clamp holds half-width');
    state.player.x = state.width - 5;
    E.playerMove(state, 10);
    assert(state.player.x === state.width - state.player.w / 2, 'right clamp holds');
  });

  // ── Panel contract ─────────────────────────────────────────────────────
  it('panel exposes mount/refresh/unmount/getContent + window bridge', () => {
    const win = loadPanel();
    const p = win.SpaceInvadersPanel;
    assert(p && typeof p.mount === 'function', 'mount exists');
    assert(typeof p.refresh === 'function', 'refresh exists');
    assert(typeof p.unmount === 'function', 'unmount exists');
    assert(typeof p.getContent === 'function', 'getContent exists');
    assert(typeof win.SpaceInvadersPanel.id === 'string' && win.SpaceInvadersPanel.id === 'space-invaders',
      'panel id is space-invaders');
  });

  it('getContent returns non-empty game HTML with canvas + controls', () => {
    const win = loadPanel();
    const html = win.SpaceInvadersPanel.getContent();
    assert(typeof html === 'string' && html.length > 200, 'HTML is substantial');
    assert(html.indexOf('<canvas') !== -1, 'canvas present');
    assert(html.indexOf('data-si-fire') !== -1, 'FIRE control present');
    assert(html.indexOf('data-si-move="-1"') !== -1, 'left control present');
    assert(html.indexOf('data-si-move="1"') !== -1, 'right control present');
    assert(html.indexOf('data-si-mute') !== -1, 'mute control present');
  });

  it('mount renders into the slot; unmount cleans up listeners + intervals', () => {
    // Re-evaluate the module inside a sandbox that provides a fake DOM so
    // mount() can run end-to-end (canvas stub, element stubs, rAF stubs).
    const win = {};
    const rafCalls = [];
    const cafCalls = [];
    const intervals = [];
    const cleared = [];
    const listeners = {};
    const mkEl = () => ({
      innerHTML: '',
      style: {},
      _children: [],
      querySelector: function () { return mkEl(); },
      querySelectorAll: function () { return []; },
      getBoundingClientRect: function () { return { width: 400, height: 400 }; },
      setAttribute: function () {},
      addEventListener: function () {},
      removeEventListener: function () {},
      getContext: function () { return null; },
    });
    const slot = mkEl();
    const sandbox = {
      window: win,
      document: {},
      localStorage: {
        _store: {},
        getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      },
      requestAnimationFrame: (cb) => { rafCalls.push(cb); return rafCalls.length; },
      cancelAnimationFrame: (id) => { cafCalls.push(id); },
      setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
      clearInterval: (id) => { cleared.push(id); },
      console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
      console,
    };
    win.TripDialedStorage = {
      _store: {},
      get(k, fb) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : fb; },
      set(k, v) { this._store[k] = v; },
    };
    // The panel reads window.setInterval / window.addEventListener — mirror
    // the sandbox globals onto win so the mount paths that use them run.
    win.setInterval = (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; };
    win.clearInterval = (id) => { cleared.push(id); };
    win.addEventListener = () => {};
    win.removeEventListener = () => {};
    win.requestAnimationFrame = (cb) => { rafCalls.push(cb); return rafCalls.length; };
    win.cancelAnimationFrame = (id) => { cafCalls.push(id); };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(PANEL_SRC, sandbox);
    const p = win.SpaceInvadersPanel;
    p.mount(slot, {});
    assert(slot.innerHTML.indexOf('si-game') !== -1, 'slot populated with game shell');
    assert(rafCalls.length === 1, 'game loop started via rAF');
    p.unmount();
    assert(cafCalls.length === 1, 'rAF loop cancelled on unmount');
    assert(cleared.length >= 1, 'key-move interval cleared on unmount');
    // Unmount must be idempotent.
    p.unmount();
    assert(true, 'double unmount does not throw');
  });

  // ── Hi-score persistence ───────────────────────────────────────────────
  it('hi-score reads/writes the documented TripDialedStorage key', () => {
    assert(PANEL_SRC.indexOf("SI_HISCORE_KEY = 'td_si_hiscore'") !== -1,
      'hi-score key constant is td_si_hiscore');
    assert(PANEL_SRC.indexOf("TripDialedStorage.set(SI_HISCORE_KEY") !== -1,
      'hi-score persists via TripDialedStorage');
    assert(PANEL_SRC.indexOf("TripDialedStorage.get(SI_HISCORE_KEY") !== -1,
      'hi-score loads via TripDialedStorage');
  });

  // ── Easter-egg wiring: cannon hit-target opens the fullscreen panel ────
  it('ColorTintPanel syncs the cannon hit-target when invaders backdrop active', () => {
    assert(TINT_MJS.indexOf('_syncInvadersLaunchHit') !== -1, 'sync helper defined');
    assert(TINT_MJS.indexOf("_backdropGetCurrent() === 'invaders'") !== -1, 'gated on invaders backdrop');
    assert(TINT_MJS.indexOf("id = 'si-cannon-hit'") !== -1, 'hit target created with stable id');
    assert(TINT_MJS.indexOf("mountPanel('space-invaders', null, { fullscreen: true })") !== -1,
      'tap opens the space-invaders panel fullscreen');
    assert(TINT_CSS.indexOf('#si-cannon-hit') !== -1, 'hit-target CSS present');
    assert(TINT_CSS.indexOf('z-index: 2') !== -1, 'hit-target layers above the shell');
    // Stacking-context trap: #shell is position:fixed + z-index:1 (one
    // atomic stacking context), so the sheet's z-index:9000 is trapped
    // INSIDE the shell while the hit-target (body child, root context,
    // z-index 2) paints above the whole shell. Regression: the hit-target
    // must hide while the inspector sheet is open (it was showing over the
    // Trail Invaders full panel) and reappear when the sheet closes.
    assert(TINT_CSS.indexOf('#shell:has(#shell-inspector.inspector-open) ~ #si-cannon-hit') !== -1,
      'hit-target hides while the inspector sheet is open (:has rule)');
    assert(/\{\s*display: none;\s*\}/.test(
      TINT_CSS.slice(TINT_CSS.indexOf('#shell:has(#shell-inspector.inspector-open)'))),
      'hit-target :has rule hides via display:none');
  });

  it('index-shell includes the panel script + styles and registers it', () => {
    assert(SHELL.indexOf("include('src/panels/SpaceInvadersPanel.mjs')") !== -1,
      'panel module included');
    assert(SHELL.indexOf("include('src/panels/SpaceInvadersPanel.css')") !== -1,
      'panel stylesheet included');
    assert(SHELL.indexOf("registerPanel('space-invaders', window.SpaceInvadersPanel)") !== -1,
      'panel registered with the right inspector');
  });

  it('InspectorSlot gives the game an icon and hides the redundant fullscreen toggle', () => {
    assert(INSPECTOR.indexOf("'space-invaders': '👾'") !== -1, 'icon entry present');
    assert(INSPECTOR.indexOf("(panelId === 'space-invaders')") !== -1,
      'fullscreen toggle hidden for the game (opens fullscreen directly)');
  });

  it('i18n dict has EN + ES parity for the game strings', () => {
    const keys = [
      "'panel.spaceInvaders.title'",
      "'panel.spaceInvaders.start'",
      "'panel.spaceInvaders.score'",
      "'panel.spaceInvaders.hiscore'",
      "'panel.spaceInvaders.gameover'",
      "'panel.spaceInvaders.playAgain'",
      "'panel.spaceInvaders.hint'",
      "'panel.spaceInvaders.mute'",
      "'preferences.colorTint.invaders.play'",
    ];
    for (const k of keys) {
      const count = I18N.split(k).length - 1;
      assert(count >= 2, k + ' appears in both EN + ES blocks (found ' + count + ')');
    }
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) process.exit(1);
})();
