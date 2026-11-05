/**
 * env-scope-window.tests.js — the trip window's range starts at NOW.
 * =================================================================
 *
 * The Conditions card's Trip chip states the window's own cold→warm. Hourly
 * forecast slots sit on the hour, so a window that opens at 10:44 has no slot
 * until 11:00 and its range used to start an hour late: the Now chip read 4°C
 * while the Trip chip beside it read 7–11°C for the very same window (user
 * report 2026-11: "the NOW time and date should be included in the trip
 * window … I expect in this case to see 4-11º").
 *
 * tdEnvScopeAggregate folds the live current reading into the window aggregate
 * whenever now is inside the window — and only then: a window still ahead keeps
 * the forecast's own numbers, because folding this instant into a future plan
 * is the same class of mistake in the other direction.
 *
 * Run: node js/views/trip-designer/env-scope-window.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = path.join(__dirname, 'environment.mjs');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function buildSandbox() {
  const sb = {
    console: console,
    Date: Date, Math: Math, JSON: JSON, isFinite: isFinite, isNaN: isNaN,
    parseInt: parseInt, parseFloat: parseFloat,
    String: String, Number: Number, Object: Object, Array: Array, Boolean: Boolean,
    RegExp: RegExp, setTimeout: setTimeout, clearTimeout: clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = { getElementById: function () { return null; }, querySelector: function () { return null; } };
  vm.createContext(sb);
  vm.runInContext(stripEsm(fs.readFileSync(SRC, 'utf8')), sb);

  // The seams tdEnvScopeAggregate delegates to, stubbed to a forecast whose
  // hourly slots are 7 / 9 / 11°C and whose live reading is 4°C.
  sb.tdEnvPreviewDayIndex = function () { return -1; };
  sb.tdEnvPreviewIsNow = function () { return false; };
  sb.tdEnvWindowAggregate = function () { return null; };
  sb.tdEnvDayAggregate = function () { return null; };
  sb.tdEnvCalendarDayCount = function () { return 1; };
  sb.tdEnvDateKey = function (d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  };
  sb.tdEnvPayloadDayFor = function () {
    return { hourly: [{ temp: 7 }, { temp: 9 }, { temp: 11 }] };
  };
  sb.tdTripEndDate = function (state) {
    return new Date(Date.parse(state.startDate) + 2 * 3600 * 1000);
  };
  sb.WeatherHazards = {
    filterHourlySlotsInWindow: function (slots) { return slots; },
    aggregateSubDayWeather: function () { return { tempMin: 7, tempMax: 11 }; },
  };
  return sb;
}

let passed = 0;
let failed = 0;
function check(label, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + label + ' \u2014 ' + (e && e.message)); }
}

check('a window already underway includes the live reading in its range', function () {
  const sb = buildSandbox();
  const state = { startDate: new Date(Date.now() - 10 * 60 * 1000).toISOString(), durationDays: 0.09 };
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 4 }, {});
  assert(out.subDayAgg, 'the window resolves a sub-day aggregate');
  assert.strictEqual(out.subDayAgg.tempMin, 4, 'cold end is the live 4°C, not the first hourly slot');
  assert.strictEqual(out.subDayAgg.tempMax, 11, 'warm end is still the window\'s warmest slot');
});

check('a window still ahead keeps the forecast\'s own range', function () {
  const sb = buildSandbox();
  const state = { startDate: new Date(Date.now() + 3600 * 1000).toISOString(), durationDays: 0.09 };
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 4 }, {});
  assert(out.subDayAgg, 'the future window still resolves');
  assert.strictEqual(out.subDayAgg.tempMin, 7, 'this instant is not part of a window that has not begun');
  assert.strictEqual(out.subDayAgg.tempMax, 11, 'the warm end is unchanged');
});

check('a live reading inside the existing range changes nothing', function () {
  const sb = buildSandbox();
  const state = { startDate: new Date(Date.now() - 10 * 60 * 1000).toISOString(), durationDays: 0.09 };
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 9 }, {});
  assert.strictEqual(out.subDayAgg.tempMin, 7, 'the cold end stays the forecast low');
  assert.strictEqual(out.subDayAgg.tempMax, 11, 'the warm end stays the forecast high');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
