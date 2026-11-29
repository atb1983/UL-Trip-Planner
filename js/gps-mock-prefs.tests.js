/**
 * js/gps-mock-prefs.tests.js — persisted GPS simulator settings.
 * Pure Node. Run: node js/gps-mock-prefs.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'gps-mock-prefs.mjs'), 'utf8');

function makeStore(seed) {
  const mem = new Map(Object.entries(seed || {}));
  return {
    mem,
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };
}

function load(seed) {
  const localStorage = makeStore(seed);
  const win = { localStorage };
  const sandbox = { window: win, JSON, Math, console, isFinite, Number, String, Object, Array };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'gps-mock-prefs.mjs' });
  return { P: win.GpsMockPrefs, win, localStorage };
}

let passed = 0;
let failed = 0;
// Objects built inside the vm realm carry that realm's prototype, which
// `deepStrictEqual` rejects against a literal — compare plain data instead.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function t(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed++;
    console.error('  ✗ ' + name + '\n    ' + (err && err.message));
  }
}

console.log('gps-mock-prefs');

t('no saved row reads back as the default source and no movement', () => {
  const { P } = load();
  assert.deepStrictEqual(plain(P.read()), { enabled: false, movement: 'none', lat: null, lon: null, accuracyM: 12 });
});

t('a saved mock round-trips through the store', () => {
  const { P, localStorage } = load();
  const written = P.write({ enabled: true, movement: 'walk', lat: 38.98385, lon: -3.93055, accuracyM: 8 });
  assert.deepStrictEqual(plain(written), { enabled: true, movement: 'walk', lat: 38.98385, lon: -3.93055, accuracyM: 8 });
  assert.ok(localStorage.mem.has(P.STORAGE_KEY), 'the row landed under the versioned key');
  assert.deepStrictEqual(plain(P.read()), plain(written), 'and it reads back identically');
});

t('malformed JSON is not fatal', () => {
  const { P } = load({ td_gps_mock_v1: '{not json' });
  assert.deepStrictEqual(plain(P.read()), { enabled: false, movement: 'none', lat: null, lon: null, accuracyM: 12 });
});

t('a mock with no usable position reads back DISABLED', () => {
  const { P } = load({ td_gps_mock_v1: JSON.stringify({ enabled: true, movement: 'run' }) });
  const row = P.read();
  assert.strictEqual(row.enabled, false, 'no simulated source without a fix to place');
  assert.strictEqual(row.movement, 'run', 'the chosen movement is still remembered');
});

t('an out-of-range coordinate drops the position', () => {
  const { P } = load({ td_gps_mock_v1: JSON.stringify({ enabled: true, lat: 999, lon: 0 }) });
  const row = P.read();
  assert.strictEqual(row.lat, null);
  assert.strictEqual(row.enabled, false);
});

t('an unknown movement falls back to none', () => {
  const { P } = load({ td_gps_mock_v1: JSON.stringify({ movement: 'teleport' }) });
  assert.strictEqual(P.read().movement, 'none');
});

t('a non-positive or non-numeric accuracy falls back to 12 m', () => {
  assert.strictEqual(load({ td_gps_mock_v1: JSON.stringify({ accuracyM: 0 }) }).P.read().accuracyM, 12);
  assert.strictEqual(load({ td_gps_mock_v1: JSON.stringify({ accuracyM: 'wide' }) }).P.read().accuracyM, 12);
});

t('an array or scalar row is treated as absent, not as fields', () => {
  assert.strictEqual(load({ td_gps_mock_v1: '[1,2,3]' }).P.read().enabled, false);
  assert.strictEqual(load({ td_gps_mock_v1: '42' }).P.read().enabled, false);
});

t('the developer-tools disclosure is remembered', () => {
  const { P, localStorage } = load();
  assert.strictEqual(P.readDevOpen(), false, 'closed unless a reader left it open');
  P.writeDevOpen(true);
  assert.strictEqual(localStorage.mem.get(P.DEV_OPEN_KEY), '1');
  assert.strictEqual(load({ td_gps_dev_open: '1' }).P.readDevOpen(), true);
  P.writeDevOpen(false);
  assert.strictEqual(P.readDevOpen(), false);
  assert.strictEqual(load({ td_gps_dev_open: 'yes' }).P.readDevOpen(), false);
});

t('no store at all never throws', () => {
  const sandbox = { window: {}, JSON, Math, console, isFinite, Number, String, Object, Array };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'gps-mock-prefs.mjs' });
  const P = sandbox.window.GpsMockPrefs;
  assert.deepStrictEqual(plain(P.read()), { enabled: false, movement: 'none', lat: null, lon: null, accuracyM: 12 });
  assert.strictEqual(P.write({ enabled: true, lat: 1, lon: 2 }).enabled, true, 'the session still normalizes');
  assert.strictEqual(P.readDevOpen(), false);
});

console.log('gps-mock-prefs: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
