/**
 * WeatherDemoState.tests.js — unit tests for the single source of truth.
 */
import { WeatherDemoState, DEMO_SCENARIOS } from './WeatherDemoState.mjs';

var passed = 0;
var failed = 0;

function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error('  ✗ ' + msg); }
}

// ── isWeatherDemo: delegates to PluginKeyAvailability ───────────────────

// Setup: mock window + PluginKeyAvailability
var _origWindow = typeof globalThis.window !== 'undefined' ? globalThis.window : undefined;

function mockWindow(pkaResult, localStorageState) {
  var store = {};
  if (localStorageState) {
    Object.keys(localStorageState).forEach(function (k) { store[k] = localStorageState[k]; });
  }
  globalThis.window = {
    localStorage: {
      getItem: function (k) { return store[k] || null; },
      setItem: function (k, v) { store[k] = v; },
      removeItem: function (k) { delete store[k]; },
    },
    PluginKeyAvailability: pkaResult ? {
      computeStatus: function () { return pkaResult; },
    } : undefined,
  };
  return store;
}

function restoreWindow() {
  if (_origWindow) globalThis.window = _origWindow;
  else delete globalThis.window;
}

// Test 1: isWeatherDemo returns true when PKA says available=false
mockWindow({ available: false, demo: true, keyName: 'openweather', reason: 'key-missing' });
assert(WeatherDemoState.isWeatherDemo() === true,
  'isWeatherDemo() true when PKA available=false');

// Test 2: isWeatherDemo returns false when PKA says available=true
mockWindow({ available: true, demo: false, keyName: 'openweather', reason: 'server-status' });
assert(WeatherDemoState.isWeatherDemo() === false,
  'isWeatherDemo() false when PKA available=true');

// Test 3: isWeatherDemo returns false when PKA is missing
mockWindow(null);
assert(WeatherDemoState.isWeatherDemo() === false,
  'isWeatherDemo() false when PKA is missing');

// Test 3b: the DEV Mock source is a demo by definition — the key status says
// live (a real key is configured), but every read is synthetic, so a surface
// that badges demo data must not call it Live (reported 2026-12-02 with the
// scenario picker: the forecast stayed "Live · Refreshed").
mockWindow({ available: true, demo: false, keyName: 'openweather', reason: 'server-status' });
globalThis.window.getWeatherSource = function () { return 'mock'; };
assert(WeatherDemoState.isWeatherDemo() === true,
  'isWeatherDemo() true when the picked source is mock');
globalThis.window.getWeatherSource = function () { return 'live'; };
assert(WeatherDemoState.isWeatherDemo() === false,
  'isWeatherDemo() false again for the live pick (the pick is read, not assumed)');

restoreWindow();

// ── getDemoScenario: resolution order ───────────────────────────────────

// Test 4: canonical key takes priority
var store = mockWindow(null, { 'td_demo_weather_scenario': 'cold' });
assert(WeatherDemoState.getDemoScenario('some,loc') === 'cold',
  'getDemoScenario reads canonical key first');
restoreWindow();

// Test 5: legacy key fallback (when canonical is absent + valid weather scenario)
store = mockWindow(null, { 'mock_scenario': 'heat' });
assert(WeatherDemoState.getDemoScenario('some,loc') === 'heat',
  'getDemoScenario falls back to legacy key when it is a valid weather scenario');
restoreWindow();

// Test 6: legacy key NOT used when it is a broader state (not a weather scenario)
store = mockWindow(null, { 'mock_scenario': 'no-location' });
var sc = WeatherDemoState.getDemoScenario('test,loc');
assert(DEMO_SCENARIOS.some(function (s) { return s.key === sc; }),
  'getDemoScenario ignores non-weather legacy values (no-location) → deterministic fallback');
restoreWindow();

// Test 7: deterministic fallback from location hash
store = mockWindow(null, {});
var sc1 = WeatherDemoState.getDemoScenario('40.41,-3.70');
var sc2 = WeatherDemoState.getDemoScenario('40.41,-3.70');
assert(sc1 === sc2,
  'getDemoScenario deterministic per-location (same loc → same scenario)');
assert(DEMO_SCENARIOS.some(function (s) { return s.key === sc1; }),
  'getDemoScenario deterministic fallback is a valid scenario');
restoreWindow();

// Test 7b: ONE demo scenario for the whole app.
//
// User report: the Forecast widget showed a 20° clear day while the Conditions
// card beside it listed a 37° heatwave for the same trip — each surface hashed
// its own location key, and different keys hash to different scenarios. The
// first derivation is now persisted, so whatever key a later surface asks
// with, it reads the same scenario the rest of the app is showing.
store = mockWindow(null, {});
var firstScenario = WeatherDemoState.getDemoScenario('40.41,-3.70');
var otherScenario = WeatherDemoState.getDemoScenario('51.5074,-0.1278');
var thirdScenario = WeatherDemoState.getDemoScenario('Home');
assert(otherScenario === firstScenario && thirdScenario === firstScenario,
  'every surface reads the SAME demo scenario (got ' +
  [firstScenario, otherScenario, thirdScenario].join(' / ') + ')');
assert(store['td_demo_weather_scenario'] === firstScenario,
  'the derived scenario is persisted so it outlives the first caller');
restoreWindow();

// Test 8: default fallback is 'clear' when no locKey
store = mockWindow(null, {});
assert(WeatherDemoState.getDemoScenario() === 'clear',
  'getDemoScenario defaults to clear when no key + no locKey');
restoreWindow();

// ── setDemoScenario ─────────────────────────────────────────────────────

// Test 9: setDemoScenario writes to canonical key
store = mockWindow(null, {});
assert(WeatherDemoState.setDemoScenario('extreme') === true,
  'setDemoScenario returns true for valid scenario');
assert(store['td_demo_weather_scenario'] === 'extreme',
  'setDemoScenario writes to td_demo_weather_scenario');
restoreWindow();

// Test 10: setDemoScenario rejects invalid scenarios
store = mockWindow(null, {});
assert(WeatherDemoState.setDemoScenario('invalid') === false,
  'setDemoScenario returns false for invalid scenario');
assert(store['td_demo_weather_scenario'] === undefined,
  'setDemoScenario does not write invalid scenario');
restoreWindow();

// Test 11: setDemoScenario does NOT write to legacy key
store = mockWindow(null, {});
WeatherDemoState.setDemoScenario('windy');
assert(store['mock_scenario'] === undefined,
  'setDemoScenario does NOT write to legacy mock_scenario key');
restoreWindow();

// ── hasPersistedScenario (bootstrap guard) ───────────────────────────────

// Test 11a: false when nothing is persisted — the bootstrap may randomize
store = mockWindow(null, {});
assert(WeatherDemoState.hasPersistedScenario() === false,
  'hasPersistedScenario false when no scenario persisted');
restoreWindow();

// Test 11b: true for any valid persisted scenario, INCLUDING 'clear' — an
// explicit clear pick must never be treated as "no choice" by the bootstrap
store = mockWindow(null, { 'td_demo_weather_scenario': 'clear' });
assert(WeatherDemoState.hasPersistedScenario() === true,
  'hasPersistedScenario true for persisted clear (explicit user pick)');
restoreWindow();

// Test 11c: true when only the legacy key holds a valid weather scenario
store = mockWindow(null, { 'mock_scenario': 'cold' });
assert(WeatherDemoState.hasPersistedScenario() === true,
  'hasPersistedScenario true for valid legacy weather scenario');
restoreWindow();

// Test 11d: false when the legacy key holds a non-weather state value
store = mockWindow(null, { 'mock_scenario': 'no-location' });
assert(WeatherDemoState.hasPersistedScenario() === false,
  'hasPersistedScenario false for non-weather legacy state');
restoreWindow();

// ── getDemoWeatherData ───────────────────────────────────────────────────

// Test 12: getDemoWeatherData returns non-null raw mock data
store = mockWindow(null, {});
var data = WeatherDemoState.getDemoWeatherData('test,loc', 'clear');
assert(data !== null && data !== undefined,
  'getDemoWeatherData returns non-null');
assert(data && typeof data.current === 'object' && typeof data.forecast === 'object',
  'getDemoWeatherData returns {current, forecast} shape');
assert(data && data.forecast && Array.isArray(data.forecast.list),
  'getDemoWeatherData forecast has list array');
restoreWindow();

// Test 13: getDemoWeatherData uses the scenario from getDemoScenario when not overridden
store = mockWindow(null, { 'td_demo_weather_scenario': 'cold' });
data = WeatherDemoState.getDemoWeatherData('test,loc');
assert(data.current.main.temp < 0,
  'getDemoWeatherData with cold scenario has freezing temp');
restoreWindow();

// ── getScenarioCatalog ──────────────────────────────────────────────────

// Test 14: catalog has all 7 scenarios
assert(DEMO_SCENARIOS.length === 8,
  'DEMO_SCENARIOS has 8 entries (verycold added for the dev mock source)');
assert(WeatherDemoState.getScenarioCatalog().length === 8,
  'getScenarioCatalog returns 7 scenarios');
assert(DEMO_SCENARIOS.some(function (s) { return s.key === 'clear'; }) &&
       DEMO_SCENARIOS.some(function (s) { return s.key === 'extreme'; }),
  'DEMO_SCENARIOS includes clear + extreme');

// ── reset ───────────────────────────────────────────────────────────────

// Test 15: reset clears the canonical key
store = mockWindow(null, { 'td_demo_weather_scenario': 'extreme' });
WeatherDemoState.reset();
assert(store['td_demo_weather_scenario'] === undefined,
  'reset() removes the canonical key');
restoreWindow();

// ── Constants ───────────────────────────────────────────────────────────

assert(WeatherDemoState.STORAGE_KEY === 'td_demo_weather_scenario',
  'STORAGE_KEY is td_demo_weather_scenario');
assert(WeatherDemoState.LEGACY_STORAGE_KEY === 'mock_scenario',
  'LEGACY_STORAGE_KEY is mock_scenario');

// ── Results ─────────────────────────────────────────────────────────────
console.log('\nWeatherDemoState: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
