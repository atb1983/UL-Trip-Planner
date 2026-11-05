/**
 * trip-dialer-facts.tests.js — "Plan in the Window" carries the window's LENGTH.
 * ==========================================================================
 *
 * The dashboard card reads "Clear weather window in ~4h — ideal for planning
 * your trip start", so its CTA opens the Trip Designer. It used to open a
 * blank form: the window it promised to start in said nothing about how long
 * that window runs, and the designer's default duration took over (user report
 * 2026-11: "double check that the duration of the trip (i.e. here 5hs) is set
 * in the trip designer").
 *
 * The compact widget OWNS the scan (it is the only surface that reads the
 * forecast for the card), so it leaves the measured span in this module and the
 * rule's click consumes it — no window global, no second scan, and the span is
 * used ONCE so a later trip cannot inherit it.
 *
 * Run: node src/views/widgets/trip-dialer-facts.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = path.join(__dirname, 'trip-dialer-facts.mjs');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function buildSandbox() {
  const calls = { duration: [], custom: [], mode: [] };
  const canvas = { id: 'shell-canvas' };
  const win = {
    localStorage: {
      _store: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    },
    globalShellMode: { set: function (m) { calls.mode.push(m); } },
    tdSetDuration: function (el, days, source) { calls.duration.push({ el: el, days: days, source: source }); },
    tdSelectCustomPreset: function (el) { calls.custom.push(el); },
  };
  win.window = win;
  const sandbox = {
    console: console,
    window: win,
    globalThis: null,
    document: { getElementById: function (id) { return id === 'shell-canvas' ? canvas : null; } },
    Date: Date, Math: Math, JSON: JSON, isNaN: isNaN, isFinite: isFinite,
    parseInt: parseInt, parseFloat: parseFloat,
    String: String, Number: Number, Object: Object, Array: Array, Boolean: Boolean,
    RegExp: RegExp, setTimeout: setTimeout, clearTimeout: clearTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(fs.readFileSync(SRC, 'utf8')), sandbox);
  return { sandbox: sandbox, win: win, calls: calls, canvas: canvas };
}

let passed = 0;
let failed = 0;
function check(label, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + label + ' \u2014 ' + (e && e.message)); }
}

check('the rule table and the span seam load', function () {
  const sb = buildSandbox();
  assert.strictEqual(typeof sb.sandbox.runDashboardAdvisorAction, 'function', 'runDashboardAdvisorAction is exported');
  assert.strictEqual(typeof sb.sandbox.setPendingWeatherWindow, 'function', 'setPendingWeatherWindow is exported');
});

check('Plan in the Window seeds the measured length as the trip duration', function () {
  const sb = buildSandbox();
  sb.sandbox.setPendingWeatherWindow({ startOffset: 4, hours: 5 });
  const routed = sb.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(routed, true, 'the rule routes the click');
  assert.deepStrictEqual(sb.calls.mode, ['designing'], 'it still opens the Trip Designer');
  assert.strictEqual(sb.calls.duration.length, 1, 'it writes ONE duration, through the designer seam');
  assert.strictEqual(sb.calls.duration[0].el, sb.canvas, 'written on the designer canvas');
  assert.strictEqual(sb.calls.duration[0].days, Math.round((5 / 24) * 10000) / 10000,
    'a 5 h window is 5/24 in the designer canonical fractional days');
  assert.strictEqual(sb.calls.custom.length, 1, 'and the Custom preset is selected (a new trip has no preset)');
});

check('a very short or long window keeps the same conversion', function () {
  const short = buildSandbox();
  short.sandbox.setPendingWeatherWindow({ startOffset: 2, hours: 3 });
  short.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(short.calls.duration[0].days, Math.round((3 / 24) * 10000) / 10000, '3 h → 0.125 days');

  const long = buildSandbox();
  long.sandbox.setPendingWeatherWindow({ startOffset: 2, hours: 9 });
  long.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(long.calls.duration[0].days, Math.round((9 / 24) * 10000) / 10000, '9 h → 0.375 days');
});

check('the span is consumed once — a later trip cannot inherit it', function () {
  const sb = buildSandbox();
  sb.sandbox.setPendingWeatherWindow({ startOffset: 2, hours: 3 });
  sb.sandbox.runDashboardAdvisorAction('weather_planning_window');
  sb.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(sb.calls.duration.length, 1, 'the second click seeds nothing');
  assert.strictEqual(sb.calls.mode.length, 2, '…while the designer still opens both times');
});

check('a malformed or zero-length span seeds nothing but still opens the designer', function () {
  const zero = buildSandbox();
  zero.sandbox.setPendingWeatherWindow({ startOffset: 1, hours: 0 });
  zero.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(zero.calls.duration.length, 0, 'zero hours is not a duration to write');
  assert.deepStrictEqual(zero.calls.mode, ['designing'], 'the destination is unchanged');

  const junk = buildSandbox();
  junk.sandbox.setPendingWeatherWindow({ hours: 5 });
  junk.sandbox.runDashboardAdvisorAction('weather_planning_window');
  assert.strictEqual(junk.calls.duration.length, 0, 'a span without a start offset is not a window');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
