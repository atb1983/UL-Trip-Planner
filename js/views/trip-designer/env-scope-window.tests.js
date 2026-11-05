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
    aggregateSubDayWeather: function () {
      // The window's own slots: 7–11°C, 9–34 km/h, 58–70% rain.
      return { tempMin: 7, tempMax: 11, windMin: 9, wind: 34, rainMin: 58, rain: 70 };
    },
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
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 4, wind: 4, rain: 0 }, {});
  assert(out.subDayAgg, 'the window resolves a sub-day aggregate');
  assert.strictEqual(out.subDayAgg.tempMin, 4, 'cold end is the live 4°C, not the first hourly slot');
  assert.strictEqual(out.subDayAgg.tempMax, 11, 'warm end is still the window\'s warmest slot');
  // The same fold for the wind + rain tiles (user request).
  assert.strictEqual(out.subDayAgg.windMin, 4, 'wind low is the live 4 km/h, not the first slot\'s 9');
  assert.strictEqual(out.subDayAgg.wind, 34, 'wind peak is still the window\'s gustiest slot');
  assert.strictEqual(out.subDayAgg.rainMin, 0, 'rain low is the live 0%, matching the Now tile');
  assert.strictEqual(out.subDayAgg.rain, 70, 'rain peak is still the window\'s wettest slot');
});

check('a window still ahead keeps the forecast\'s own range', function () {
  const sb = buildSandbox();
  const state = { startDate: new Date(Date.now() + 3600 * 1000).toISOString(), durationDays: 0.09 };
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 4, wind: 4, rain: 0 }, {});
  assert(out.subDayAgg, 'the future window still resolves');
  assert.strictEqual(out.subDayAgg.tempMin, 7, 'this instant is not part of a window that has not begun');
  assert.strictEqual(out.subDayAgg.tempMax, 11, 'the warm end is unchanged');
  assert.strictEqual(out.subDayAgg.windMin, 9, 'wind keeps the forecast low');
  assert.strictEqual(out.subDayAgg.rainMin, 58, 'rain keeps the forecast low');
});

check('a live reading inside the existing range changes nothing', function () {
  const sb = buildSandbox();
  const state = { startDate: new Date(Date.now() - 10 * 60 * 1000).toISOString(), durationDays: 0.09 };
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 9, wind: 20, rain: 62 }, {});
  assert.strictEqual(out.subDayAgg.tempMin, 7, 'the cold end stays the forecast low');
  assert.strictEqual(out.subDayAgg.tempMax, 11, 'the warm end stays the forecast high');
  assert.strictEqual(out.subDayAgg.windMin, 9, 'the wind low stays the forecast low');
  assert.strictEqual(out.subDayAgg.wind, 34, 'the wind peak stays the forecast peak');
  assert.strictEqual(out.subDayAgg.rainMin, 58, 'the rain low stays the forecast low');
  assert.strictEqual(out.subDayAgg.rain, 70, 'the rain peak stays the forecast peak');
});

check('the current hour\'s own slot wins over the live observation', function () {
  const sb = buildSandbox();
  // The payload states a slot AT this hour: that slot is the reading for it, so
  // a current value fetched separately (a different endpoint) must not widen
  // the window the provider already described.
  const nowHourSec = Math.floor(Date.now() / 3600000) * 3600;
  sb.WeatherHazards.filterHourlySlotsInWindow = function () {
    return [{ dt: nowHourSec, slot: { temp: 8, wind: 12, rain: 40 } }];
  };
  const state = { startDate: new Date(Date.now() - 10 * 60 * 1000).toISOString(), durationDays: 0.09 };
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 4, wind: 4, rain: 0 }, {});
  assert.strictEqual(out.subDayAgg.tempMin, 7, 'the forecast low stands (the live 4°C is not folded in)');
  assert.strictEqual(out.subDayAgg.windMin, 9, 'the forecast wind low stands');
  assert.strictEqual(out.subDayAgg.rainMin, 58, 'the forecast rain low stands');
});

check('a range that fits inside one calendar day ends at sunset', function () {
  const sb = buildSandbox();
  const seen = [];
  sb.WeatherHazards.filterHourlySlotsInWindow = function (slots, win) { seen.push(win); return slots; };
  // A 16:00 → 22:00 plan (six hours, one calendar day). Sunset is 17:45.
  const start = new Date();
  start.setHours(16, 0, 0, 0);
  sb.tdTripEndDate = function (st) { return new Date(Date.parse(st.startDate) + 6 * 3600 * 1000); };
  sb.tdComputeSunTimes = function () { return { sunset: 17 * 60 + 45 }; };
  const state = { startDate: start.toISOString(), durationDays: 0.25 };
  sb.tdEnvScopeAggregate(state, {}, { temp: 12 }, {});
  assert.strictEqual(seen.length, 1, 'the window reaches the slot filter');
  const expectedEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 17, 45, 0, 0);
  assert.strictEqual(seen[0].endMs, expectedEnd.getTime(),
    'the range ends at sunset (17:45), not at the plan\'s 22:00 stored end');

  // Control: a plan that finishes before dark keeps its own end.
  const early = buildSandbox();
  const seenEarly = [];
  early.WeatherHazards.filterHourlySlotsInWindow = function (slots, win) { seenEarly.push(win); return slots; };
  early.tdTripEndDate = function (st) { return new Date(Date.parse(st.startDate) + 1.5 * 3600 * 1000); };
  early.tdComputeSunTimes = function () { return { sunset: 17 * 60 + 45 }; };
  early.tdEnvScopeAggregate({ startDate: start.toISOString(), durationDays: 0.06 }, {}, { temp: 12 }, {});
  assert.strictEqual(seenEarly[0].endMs, start.getTime() + 1.5 * 3600 * 1000,
    'a daylight plan is not shortened');
});

check('a plan crossing midnight is never clamped to sunset', function () {
  const sb = buildSandbox();
  const seen = [];
  sb.WeatherHazards.filterHourlySlotsInWindow = function (slots, win) { seen.push(win); return slots; };
  const start = new Date();
  start.setHours(22, 12, 0, 0);
  const end = new Date(start.getTime() + 2.4 * 3600 * 1000);
  sb.tdTripEndDate = function () { return end; };
  sb.tdComputeSunTimes = function () { return { sunset: 17 * 60 + 45 }; };
  sb.tdEnvScopeAggregate({ startDate: start.toISOString(), durationDays: 0.1 }, {}, { temp: 12 }, {});
  assert.strictEqual(seen[0].endMs, end.getTime(),
    'a midnight-crossing range keeps its own end (sunset is on neither side of it)');
});

check('a provider that states no wind or rain leaves those readings alone', function () {
  const sb = buildSandbox();
  const state = { startDate: new Date(Date.now() - 10 * 60 * 1000).toISOString(), durationDays: 0.09 };
  const out = sb.tdEnvScopeAggregate(state, {}, { temp: 4 }, {});
  assert.strictEqual(out.subDayAgg.windMin, 9, 'no wind reading → the window\'s own low, never 0');
  assert.strictEqual(out.subDayAgg.rainMin, 58, 'no rain reading → the window\'s own low, never 0');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
