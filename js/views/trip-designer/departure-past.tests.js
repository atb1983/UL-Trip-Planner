/**
 * departure-past.tests.js — a start that passes while the page is open is
 * noticed by the page, not by the next edit.
 * ==========================================================================
 *
 * The hero start pill answered "is this start in the past?" only when something
 * else repainted the designer. A user who picked a start an hour out and left
 * the page open kept reading "Today · 14:09" with the Fix button hidden, because
 * the only timer on the page was the departure countdown, and all it did when
 * the countdown ran out was hide itself (user request 2026-11: "we need to
 * detect that dynamically if the trip designer page was open … then the trip is
 * now in the past").
 *
 * Run: node js/views/trip-designer/departure-past.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function buildSandbox(opts) {
  const calls = { when: 0, hero: 0, completion: 0 };
  let intervalFn = null;
  let visibilityFn = null;
  const canvas = { isConnected: true };
  const badge = { hidden: false, isConnected: true };
  const node = {
    textContent: 'in 2m',
    hidden: false,
    __tdCountdownIso: opts.iso,
    isConnected: true,
    // The ticker skips a node whose hero pill is gone, so the pill has to
    // resolve to something connected for the crossing path to run at all.
    closest(sel) {
      if (sel === '#td-hero-start') return badge;
      if (sel === '#shell-canvas') return canvas;
      return null;
    },
  };
  const sb = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp,
    setTimeout, clearTimeout,
    setInterval(fn) { intervalFn = fn; return 1; },
    clearInterval() {},
    // tdEnsureDepartureTicker requires a frame scheduler before it arms.
    requestAnimationFrame(fn) { return setTimeout(fn, 0); },
    cancelAnimationFrame() {},
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = {
    visibilityState: 'visible',
    getElementById() { return null; },
    querySelector(sel) { return sel === '#shell-canvas' ? canvas : null; },
    querySelectorAll(sel) { return sel === '#td-hero-start-count' ? [node] : []; },
    addEventListener(type, fn) { if (type === 'visibilitychange') visibilityFn = fn; },
    createElement() { return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} }; },
  };
  sb.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  sb.tdDepartureTickerHandle = null;
  sb.tdGetState = function () { return { startDate: opts.iso }; };
  sb.tdRefreshWhenSummary = function () { calls.when++; };
  sb.tdRefreshHeroStart = function () { calls.hero++; };
  sb.tdRefreshCompletion = function () { calls.completion++; };
  vm.createContext(sb);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, 'misc-utils.mjs'), 'utf8')
      .replace(/^\s*import\s+[^;]+;\s*$/gm, ''),
    sb
  );
  return {
    sb, calls, node,
    flush() { if (intervalFn) intervalFn(); },
    fireVisibility() { if (visibilityFn) visibilityFn(); },
  };
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + name + ' — ' + (e && e.message)); }
}

check('a start that passes repaints the surfaces that state it', () => {
  const iso = new Date(Date.now() - 1000).toISOString();
  const h = buildSandbox({ iso });
  h.sb.tdEnsureDepartureTicker();
  h.flush();
  assert.strictEqual(h.calls.when, 1, 'the When summary is repainted (got ' + h.calls.when + ')');
  assert.strictEqual(h.calls.hero, 1, 'the hero start pill is repainted (got ' + h.calls.hero + ')');
  assert.strictEqual(h.calls.completion, 1, 'the required-field completion is re-derived (got ' + h.calls.completion + ')');
  assert.strictEqual(h.node.hidden, true, 'the countdown stands down');
  assert.strictEqual(h.node.__tdCountdownIso, undefined, 'and stops counting');
});

check('the repaint happens once, not every tick', () => {
  const iso = new Date(Date.now() - 1000).toISOString();
  const h = buildSandbox({ iso });
  h.sb.tdEnsureDepartureTicker();
  h.flush();
  h.flush();
  h.flush();
  assert.strictEqual(h.calls.hero, 1, 'a crossing is a crossing, not a loop (got ' + h.calls.hero + ')');
});

check('a future start still counts down and repaints nothing', () => {
  const iso = new Date(Date.now() + 120000).toISOString();
  const h = buildSandbox({ iso });
  h.sb.tdEnsureDepartureTicker();
  h.flush();
  assert.strictEqual(h.calls.hero, 0, 'nothing to state yet');
  assert.strictEqual(h.node.hidden, false, 'the countdown stays on screen');
  assert.ok(/m$/.test(h.node.textContent), 'and keeps reading as a countdown (got "' + h.node.textContent + '")');
});

check('returning to a throttled tab repaints without waiting for a tick', () => {
  const iso = new Date(Date.now() + 120000).toISOString();
  const h = buildSandbox({ iso });
  h.sb.tdEnsureDepartureTicker();
  h.fireVisibility();
  assert.strictEqual(h.calls.hero, 1, 'the hero pill is re-derived on return (got ' + h.calls.hero + ')');
  assert.strictEqual(h.calls.when, 1, 'so is the When summary (got ' + h.calls.when + ')');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
