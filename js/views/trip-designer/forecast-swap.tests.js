/**
 * forecast-swap.tests.js — a cached location swap paints ITS place's forecast.
 * ===========================================================================
 *
 * User report 2026-11-17: switching the forecast-location chip ALWAYS showed
 * "No forecast for this location yet", even though the start point's forecast
 * covered the destination (≈12 km, one weather cell) and was already on the
 * device.
 *
 * Two facts let that happen together:
 *   1. `tdPrefillForecastForLocation` answers with the selected place's device
 *      copy, but the payload carried no statement of WHICH place it was for;
 *   2. the card re-checked it with `tdEnvPayloadCoversSelected` →
 *      `tdEnvHasForecastFor`, which compares the payload against
 *      `window.__tdForecastOrigin` — the place fetched BEFORE the swap. A
 *      different place meant "not covered", so the adopted copy was discarded
 *      and the guidance painted over data the reader had just returned.
 *
 * The reader now stamps `_locKey` on the device copy, and the coverage check
 * accepts a payload whose stamped key IS the selected place's key. The chip tap
 * also forces its fetch, so a swap can never sit on stale guidance with no
 * fetch in flight.
 *
 * Run: node js/views/trip-designer/forecast-swap.tests.js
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
    get(method, params) {
      const e = store[keyOf(method, params)];
      return e ? e.data : null;
    },
    peek(method, params) {
      const e = store[keyOf(method, params)];
      return e ? { data: e.data, ts: e.ts, ttl: e.ttl } : null;
    },
    put(method, params, data, ttl) {
      store[keyOf(method, params)] = { data: data, ts: Date.now(), ttl: ttl || 21600 };
    }
  };
  const win = {
    AppCache: AppCache,
    localStorage: {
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

const TRIP = {
  origin: HOME.name, originName: HOME.name, originLat: HOME.lat, originLon: HOME.lon,
  destination: NEAR.name, destinationName: NEAR.name,
  destinationLat: NEAR.lat, destinationLon: NEAR.lon,
  startDate: START, durationDays: 1, forecastSource: 'live',
  envForecastLoc: 'destination'
};

const FORECAST = { temp: 19, wind: 7, location: HOME.name };

function run() {
  const built = build();
  const sb = built.sb;
  const st = TRIP;

  // Seed the START's copy, and leave the session marker naming it — exactly the
  // state after the start point's forecast was fetched.
  const homeParams = sb.tdEnvLocCacheParams(st, 'origin');
  sb.window.AppCache.put('getWeatherForecast', homeParams, FORECAST);
  sb.window.AppCache.put('getCurrentWeather', homeParams, FORECAST);
  sb.window.__tdForecastOrigin = (HOME.lat + ',' + HOME.lon).toLowerCase();

  const swap = sb.tdPrefillForecastForLocation(st);
  assert(!!swap && swap.temp === 19,
    'swapping to the destination reads the nearby copy (got ' + JSON.stringify(swap && swap.temp) + ')');
  assert(swap && swap._locKey === (NEAR.lat + ',' + NEAR.lon).toLowerCase(),
    'the device copy states WHICH place it answers for (got ' + (swap && swap._locKey) + ')');

  // The card's own adoption gate: this is where the copy used to be rejected.
  assert(sb.tdEnvPayloadCoversSelected(st, swap) === true,
    'a cached copy for the SELECTED place covers it, even though the fetch marker still names the start');
  assert(sb.tdEnvHasForecastFor(st, swap) === true,
    'the coverage seam accepts the stamped place key');

  // And the guard still guards: a payload for another place is not accepted.
  const other = { temp: 21, location: 'Madrid, ES', _locKey: (40.4168 + ',' + -3.7038).toLowerCase() };
  sb.window.__tdForecastOrigin = (40.4168 + ',' + -3.7038).toLowerCase();
  assert(sb.tdEnvPayloadCoversSelected(st, other) === false,
    'a copy stamped for a DIFFERENT place is still not coverage');

  console.log('\nforecast-swap.tests.js: ' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) {
    console.log('FAIL');
    process.exit(1);
  }
  console.log('ALL PASS');
}

try {
  run();
} catch (err) {
  console.log('  \u2717 suite threw — ' + (err && err.message));
  failed++;
  console.log('\nforecast-swap.tests.js: ' + passed + ' passed, ' + failed + ' failed');
  console.log('FAIL');
  process.exit(1);
}
