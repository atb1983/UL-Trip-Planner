/**
 * js/units.tests.js — unit tests for the canonical distance/elevation units
 * module (PR-TF.23).
 *
 * Covers:
 *   1. formatDistance — metre default, miles, decimals, noUnit, inKm.
 *   2. formatElevation — metres vs feet, rounding.
 *   3. formatPace — km/h vs mph.
 *   4. system()/isMetric/isImperial + stored-pref read.
 *   5. setSystem + units:changed event dispatch.
 *   6. Window exposure contract (GAS include-pipeline safe).
 *
 * Loading mirrors the other js/*.mjs tests: the module is a plain IIFE
 * that attaches window.Units, so it loads through a vm sandbox.
 *
 * Run: node js/units.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadUnits(localStorageStub) {
  const src = fs.readFileSync(path.join(__dirname, 'units.mjs'), 'utf8');
  const win = { Units: undefined };
  const sb = {
    console: console,
    window: win,
    localStorage: localStorageStub || { getItem: () => null, setItem() {}, removeItem() {} },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    document: { dispatchEvent() {} },
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.Units;
}

// Stored pref = imperial.
const imperialStore = {
  _v: 'imperial',
  getItem(k) { return this._v; },
  setItem(k, v) { this._v = v; },
  removeItem() {},
};

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

const UnitsMetric = loadUnits();
// Re-load with imperial storage for imperial-path assertions.
const UnitsImperial = loadUnits(imperialStore);

// ── formatDistance ────────────────────────────────────────────────
group('formatDistance: metre default (no stored pref)', (t) => {
  assert(t, UnitsMetric.formatDistance(14200) === '14.2 km', '14200 m → "14.2 km"');
  assert(t, UnitsMetric.formatDistance(14200, { unit: 'metric' }) === '14.2 km', 'explicit metric matches');
  assert(t, UnitsMetric.formatDistance(800, { decimals: 0 }) === '1 km', 'decimals:0 rounds');
  assert(t, UnitsMetric.formatDistance(2500, { noUnit: true, decimals: 1 }) === '2.5', 'noUnit metric → number only');
  assert(t, UnitsMetric.formatDistance(2.5, { inKm: true }) === '2.5 km', 'inKm treats value as km');
  assert(t, UnitsMetric.formatDistance(null) === '0.0 km', 'null → 0 km');
});

group('formatDistance: imperial', (t) => {
  // 1609.344 m = 1 mile.
  assert(t, UnitsImperial.formatDistance(1609.344) === '1.0 mi', '1609.344 m → "1.0 mi"');
  assert(t, UnitsImperial.formatDistance(16093.44) === '10.0 mi', '16093.44 m → "10.0 mi" (1 decimal below 100)');
  assert(t, UnitsImperial.formatDistance(14200) === '8.8 mi', '14.2 km ≈ 8.8 mi');
  assert(t, UnitsImperial.formatDistance(2.5, { inKm: true }) === '1.6 mi', 'inKm imperial');
  assert(t, UnitsImperial.formatDistance(8046.72, { decimals: 2 }) === '5.00 mi', 'decimals:2 imperial');
  assert(t, UnitsMetric.formatDistance(1609.344, { unit: 'imperial' }) === '1.0 mi', 'force imperial via unit opt');
});

// ── formatElevation ───────────────────────────────────────────────
group('formatElevation: metres vs feet', (t) => {
  assert(t, UnitsMetric.formatElevation(480) === '480 m', '480 m → "480 m"');
  assert(t, UnitsImperial.formatElevation(480) === '1,575 ft', '480 m ≈ 1,575 ft');
  assert(t, UnitsImperial.formatElevation(100) === '328 ft', '100 m ≈ 328 ft');
  assert(t, UnitsImperial.formatElevation(0) === '0 ft', '0 → 0 ft');
  assert(t, UnitsMetric.formatElevation(480, { decimals: 0 }) === '480 m', 'explicit decimals preserved');
});

// ── formatPace ────────────────────────────────────────────────────
group('formatPace: km/h vs mph', (t) => {
  assert(t, UnitsMetric.formatPace(4.5) === '4.5 km/h', 'metric 4.5 km/h');
  // 4.5 km/h / 1.609 = 2.8 mph
  assert(t, UnitsImperial.formatPace(4.5) === '2.8 mph', '4.5 km/h ≈ 2.8 mph');
  assert(t, UnitsImperial.formatPace(0) === '0.0 mph', '0 pace');
});

// ── system() accessors + stored read ──────────────────────────────
group('system/isMetric/isImperial read prefs', (t) => {
  assert(t, UnitsMetric.system() === 'metric', 'metric store → system metric');
  assert(t, UnitsImperial.system() === 'imperial', 'imperial store → system imperial');
  assert(t, UnitsMetric.isMetric() === true, 'isMetric true for metric');
  assert(t, UnitsImperial.isImperial() === true, 'isImperial true for imperial');
  assert(t, UnitsMetric.isImperial(null) === false, 'isImperial metric store false');
  assert(t, UnitsMetric.isImperial('imperial') === true, 'unit opt overrides stored');
});

// ── setSystem + change event ──────────────────────────────────────
group('setSystem writes pref + dispatches units:changed', (t) => {
  let dispatched = null;
  const store = { _v: 'metric', getItem() { return this._v; }, setItem(k, v) { this._v = v; }, removeItem() {} };
  let dispatch = null;
  const sbWindow = { Units: undefined };
  const sb = {
    console: console, window: sbWindow, localStorage: store,
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    document: { dispatchEvent(e) { dispatched = e; } },
    module: { exports: {} },
    setItem() {}, removeItem() {},
  };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'units.mjs'), 'utf8'), sb);
  sbWindow.Units.setSystem('imperial');
  assert(t, store._v === 'imperial', 'setSystem persists pref_dist_unit="imperial"');
  assert(t, dispatched && dispatched.detail && dispatched.detail.system === 'imperial',
    'setSystem dispatches units:changed with system=imperial');
});

// ── Exposure contract ─────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof UnitsMetric.formatDistance === 'function', 'formatDistance exported');
  assert(t, typeof UnitsMetric.formatElevation === 'function', 'formatElevation exported');
  assert(t, typeof UnitsMetric.formatPace === 'function', 'formatPace exported');
  assert(t, typeof UnitsMetric.system === 'function', 'system exported');
  assert(t, typeof UnitsMetric.setSystem === 'function', 'setSystem exported');
  const src = fs.readFileSync(path.join(__dirname, 'units.mjs'), 'utf8');
  assert(t, /window\.Units\s*=/.test(src), 'attaches window.Units');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

// ── formatVolume ───────────────────────────────────────────────────
// Volume rides the SAME pref as distance/elevation/pace: a hydration target of
// "1.5 L" means nothing to a US hiker, and a second toggle that would have to
// agree with the first is one toggle plus a bug.
group('formatVolume: litres vs US fl oz', (t) => {
  const VMetric = loadUnits({ getItem: () => null, setItem() {}, removeItem() {} });
  const VImperial = loadUnits({ getItem: () => 'imperial', setItem() {}, removeItem() {} });

  assert(t, VMetric.formatVolume(1500) === '1.5 L',
    'metric 1500 ml reads "1.5 L" (got ' + VMetric.formatVolume(1500) + ')');
  assert(t, VImperial.formatVolume(1500) === '50.7 fl oz',
    'imperial 1500 ml reads "50.7 fl oz" (got ' + VImperial.formatVolume(1500) + ')');

  assert(t, VMetric.formatVolume(500) === '0.50 L',
    'under a litre keeps two decimals (got ' + VMetric.formatVolume(500) + ')');
  assert(t, VMetric.formatVolume(2000) === '2.0 L',
    'a litre and up uses one decimal (got ' + VMetric.formatVolume(2000) + ')');
  assert(t, VImperial.formatVolume(500) === '16.9 fl oz',
    'imperial gets one decimal throughout, since fl oz is a much smaller unit (got '
      + VImperial.formatVolume(500) + ')');

  assert(t, VMetric.formatVolume(1.5, { inLitres: true }) === '1.5 L',
    'inLitres converts a litre input (got ' + VMetric.formatVolume(1.5, { inLitres: true }) + ')');
  assert(t, VImperial.formatVolume(1.5, { inLitres: true }) === '50.7 fl oz',
    'inLitres + imperial agrees with the ml input (got '
      + VImperial.formatVolume(1.5, { inLitres: true }) + ')');

  // US fluid ounces, NOT the imperial ones (28.4131) - the bottles a US hiker
  // measures against are US fl oz, and the two differ by ~4%.
  const perFloz = 1500 / parseFloat(VImperial.formatVolume(1500, { noUnit: true }).replace(/,/g, ''));
  assert(t, Math.abs(perFloz - 29.5735) < 0.05,
    'the constant is the US fluid ounce (29.5735 ml), not the imperial one (got '
      + perFloz.toFixed(3) + ' ml)');

  assert(t, VMetric.formatVolume(1500, { noUnit: true }) === '1.5',
    'noUnit drops the suffix for a bare number (got ' + VMetric.formatVolume(1500, { noUnit: true }) + ')');
  assert(t, VMetric.formatVolume(1500, { decimals: 0 }) === '2 L',
    'an explicit decimals opt wins (got ' + VMetric.formatVolume(1500, { decimals: 0 }) + ')');
  assert(t, VMetric.formatVolume(1500, { unit: 'imperial' }) === '50.7 fl oz',
    'the unit opt forces imperial over a metric store');
  assert(t, VImperial.formatVolume(1500, { unit: 'metric' }) === '1.5 L',
    'and metric over an imperial store');

  // Absent / junk input states 0 rather than "NaN L" - the same contract the
  // distance/elevation formatters beside it keep.
  [null, undefined, NaN, 'x'].forEach(function (v) {
    assert(t, VMetric.formatVolume(v) === '0.00 L',
      'volume ' + JSON.stringify(v) + ' reads "0.00 L" (got ' + VMetric.formatVolume(v) + ')');
  });

  // A NEGATIVE volume is passed through, not clamped - deliberately the same as
  // formatDistance/formatElevation/formatPace beside it. Clamping here would
  // make volume the one formatter that hides a bad number, and a caller with a
  // signed delta would silently read "0 L" instead of its own arithmetic.
  assert(t, VMetric.formatVolume(-100) === '-0.10 L',
    'a negative volume is shown, not clamped (got ' + VMetric.formatVolume(-100) + ')');
  assert(t, VMetric.formatDistance(-1000) === '-1.0 km',
    'and that matches formatDistance\'s existing behaviour');
  assert(t, VMetric.formatElevation(-100) === '-100 m',
    'and formatElevation\'s');

  // Volume follows the STORED pref when no override is given - that is the
  // whole point of riding the distance preference.
  assert(t, VImperial.formatVolume(1500) === VImperial.formatVolume(1500, { unit: 'imperial' }),
    'an imperial store defaults to imperial');
  assert(t, VMetric.formatVolume(1500) === VMetric.formatVolume(1500, { unit: 'metric' }),
    'a metric store defaults to metric');

  // It must not disturb the formatters it sits beside.
  assert(t, VImperial.formatDistance(14140) === '8.8 mi', 'formatDistance is unchanged');
  assert(t, VMetric.formatElevation(480) === '480 m', 'formatElevation is unchanged');
  assert(t, VMetric.formatPace(4.5) === '4.5 km/h', 'formatPace is unchanged');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);