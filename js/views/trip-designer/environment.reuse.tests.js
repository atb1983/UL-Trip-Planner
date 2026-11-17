/**
 * environment.reuse.tests.js — a nearby trip place's forecast is REUSED.
 * =====================================================================
 *
 * User report 2026-11-17: a designer trip Ciudad Real → Pozuelo de Calatrava
 * (≈12 km) showed "No forecast for this location yet" when the second
 * location chip was pressed, while Home's forecast was on screen — and
 * CREATE TRIP had not fetched the destination either.
 *
 * Two facts must now hold, from the REAL modules:
 *   1. `tdEnvReuseNearbyForecast` writes the 50 km reuse copy under the
 *      selected place's own key and answers it, and the card's own reader
 *      (`tdPrefillForecastForLocation`) returns it with no network call.
 *   2. `tdEnvRefreshTripForecast` (the CREATE TRIP path) performs that alias
 *      pass before measuring coverage, so every covered place is readable.
 * A place beyond the radius still gets nothing: reuse is a measurement, not a
 * fallback.
 *
 * Run: node js/views/trip-designer/environment.reuse.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DESIGNER_DIR = __dirname;

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) { passed++; return; }
  failed++;
  console.log('  \u2717 ' + label);
}

function stripImports(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function build() {
  // AppCache's REAL key contract: method + params (JSON, sorted keys).
  const store = {};
  function keyOf(method, params) {
    let paramStr = '';
    try { paramStr = JSON.stringify(params || {}, Object.keys(params || {}).sort()); }
    catch (_) { paramStr = String(params || ''); }
    return method + '::' + paramStr;
  }
  const AppCache = {
    get: function (method, params) {
      const e = store[keyOf(method, params)];
      return e ? e.data : null;
    },
    peek: function (method, params) {
      const e = store[keyOf(method, params)];
      return e ? { data: e.data, ts: e.ts, ttl: e.ttl } : null;
    },
    put: function (method, params, data, ttl) {
      store[keyOf(method, params)] = { data: data, ts: Date.now(), ttl: ttl || 21600 };
    }
  };
  const win = {
    AppCache: AppCache,
    localStorage: {
      // tdWeatherLive is satisfied by a served OpenWeather key (weather.mjs
      // reads this exact store), which is what the live designer has.
      getItem: function (k) { return k === 'td_api_keys' ? '{"openweather":"test-key"}' : null; },
      setItem: function () {}
    },
    __tdLastWeatherData: null
  };
  win.window = win;
  const sandbox = {
    console, window: win, navigator: { language: 'en-US' },
    Date, Math, JSON, isNaN, isFinite, parseInt, parseFloat, String, Number,
    Object, Array, Promise, setTimeout
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  // The bare seams these two modules call. `tdResolveForecastLocation` is the
  // real contract (selected place → its payload, else the origin chain); the
  // rest are the location of a place the test already knows.
  vm.runInContext([
    'globalThis.tdOriginLabel = function (st) { return st.originName || st.origin || ""; };',
    'globalThis.tdLooksLikeCoords = function () { return false; };',
    'globalThis.tdI18nText = function (k, fallback) { return fallback; };',
    'globalThis.tdResolveOriginCoords = function (st) {',
    '  return (typeof st.originLat === "number") ? { lat: st.originLat, lon: st.originLon } : null;',
    '};',
    'globalThis.tdIsPluginEnabled = function () { return true; };',
    'globalThis.tdHasOpenWeatherKey = function () { return true; };',
    'globalThis.tdWeatherLive = function () { return true; };',
    'globalThis.tdResolveForecastLocation = function (st) {',
    '  var key = (typeof tdEnvSelectedLocKey === "function") ? tdEnvSelectedLocKey(st) : "origin";',
    '  var payload = (typeof tdEnvLocPayload === "function") ? tdEnvLocPayload(st, key) : null;',
    '  if (payload) return payload;',
    '  return (typeof st.originLat === "number")',
    '    ? { lat: st.originLat, lon: st.originLon, name: st.originName || st.origin } : null;',
    '};'
  ].join('\n'), sandbox);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'environment.mjs'), 'utf8')),
    sandbox, { filename: 'environment.mjs' });
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'weather.mjs'), 'utf8')),
    sandbox, { filename: 'weather.mjs' });
  return { sb: sandbox, store: store, keyOf: keyOf };
}

const START = '2026-12-01T08:00';
const HOME = { lat: 38.9861, lon: -3.9291, name: 'Ciudad Real, ES' };
// ≈12 km from HOME — one weather cell for every provider this app calls.
const NEAR = { lat: 38.9098, lon: -3.8046, name: 'Pozuelo de Calatrava, ES' };
// Madrid, ~170 km away — a different cell.
const FAR = { lat: 40.4168, lon: -3.7038, name: 'Madrid, ES' };

function trip(dest) {
  return {
    origin: HOME.name, originName: HOME.name, originLat: HOME.lat, originLon: HOME.lon,
    destination: dest.name, destinationName: dest.name,
    destinationLat: dest.lat, destinationLon: dest.lon,
    startDate: START, durationDays: 1, forecastSource: 'live',
    envForecastLoc: 'destination'
  };
}

const FORECAST = { temp: 19, wind: 7, location: HOME.name };

function seedHome(built, st) {
  const params = built.sb.tdEnvLocCacheParams(st, 'origin');
  built.sb.window.AppCache.put('getWeatherForecast', params, FORECAST);
  built.sb.window.AppCache.put('getCurrentWeather', params, FORECAST);
}

function deleteDestEntries(built, st) {
  const params = built.sb.tdEnvLocCacheParams(st, 'destination');
  ['getWeatherForecast', 'getCurrentWeather'].forEach(function (m) {
    delete built.store[built.keyOf(m, params)];
    delete built.store[built.keyOf(m, { lat: params.lat, lon: params.lon })];
  });
}

function hasDestEntry(built, st) {
  const params = built.sb.tdEnvLocCacheParams(st, 'destination');
  return !!built.sb.window.AppCache.peek('getCurrentWeather', params);
}

function run() {
  // (a) CREATE TRIP's refresh writes the shared copy for a nearby place.
  {
    const built = build();
    const st = trip(NEAR);
    seedHome(built, st);
    assert(built.sb.tdEnvLocForecastMissing(st, 'destination') === false,
      'a place 12 km from a cached one is covered, not missing');
    built.sb.window.API = { rpc: function () { return Promise.resolve({}); } };
    built.sb.window.cachedRpc = function () { return Promise.resolve({ days: [] }); };
    const p = built.sb.tdEnvRefreshTripForecast(null, st);
    return Promise.resolve(p).then(function () {
      assert(hasDestEntry(built, st),
        'the CREATE TRIP refresh leaves the nearby place readable under its OWN key');
      assert(built.sb.tdEnvLocForecastMissing(st, 'destination') === false,
        '…and the chip stays covered after the pass');

      // (b) The card's own reader returns it — no network call, even when the
      //     exact entry is gone and only the START point's copy exists.
      deleteDestEntries(built, st);
      assert(!hasDestEntry(built, st), 'precondition: the destination has no copy of its own');
      const prefill = built.sb.tdPrefillForecastForLocation(st);
      assert(prefill && prefill.temp === 19,
        'the card prefill REUSES the nearby forecast (got ' + JSON.stringify(prefill && prefill.temp) + ')');
      assert(hasDestEntry(built, st),
        'and the reuse writes the destination copy for the chip/offline readers');

      // (c) Far away: reuse is a measurement, never a fallback.
      const farBuilt = build();
      const farSt = trip(FAR);
      seedHome(farBuilt, farSt);
      assert(farBuilt.sb.tdEnvLocForecastMissing(farSt, 'destination') === true,
        'a place outside the 50 km radius is still missing');
      assert(farBuilt.sb.tdEnvReuseNearbyForecast(farSt, 'destination') === null,
        'and nothing is reused across a real distance');
      assert(farBuilt.sb.tdPrefillForecastForLocation(farSt) === null,
        'the card prefill answers null — the fetch (and its loading state) owns that case');
      finish();
    });
  }
}

function finish() {
  console.log('\nenvironment.reuse.tests.js: ' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) {
    console.log('FAIL');
    process.exit(1);
  }
  console.log('ALL PASS');
}

run().catch(function (err) {
  console.log('  \u2717 suite threw — ' + (err && err.message));
  failed++;
  finish();
});
