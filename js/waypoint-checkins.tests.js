/**
 * js/waypoint-checkins.tests.js — WaypointCheckins helpers (PR-TF.9).
 * Pure Node. Run: node js/waypoint-checkins.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'waypoint-checkins.mjs'), 'utf8');

function load(store) {
  const sandbox = {
    window: { localStorage: store || { getItem: () => null, setItem() {}, removeItem() {} } },
    console,
  };
  sandbox.module = { exports: {} };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'waypoint-checkins.mjs' });
  return sandbox.module.exports;
}

let passed = 0;
let failed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}

function fakeStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _m: m,
  };
}

const WC = load();

const C1 = { wpId: 'wp1', routeKey: 'r1', timestamp: 1000, lat: 40.0, lon: -3.0 };
const C2 = { wpId: 'wp2', routeKey: 'r1', timestamp: 2000, lat: 40.1, lon: -3.1 };
const C3 = { wpId: 'wp3', routeKey: 'r2', timestamp: 1500, lat: 41.0, lon: -4.0 };

t('recordCheckin normalizes + appends, drops bad entries', () => {
  let list = [];
  list = WC.recordCheckin(list, C1);
  list = WC.recordCheckin(list, C2);
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[1].routeKey, 'r1');
  // No coords → stored without lat/lon.
  const noCoords = WC.recordCheckin(list, { wpId: 'wp9', timestamp: 3000 });
  assert.strictEqual(noCoords.length, 3);
  assert.strictEqual(noCoords[2].lat, undefined);
  // Bad entries rejected.
  assert.strictEqual(WC.recordCheckin(list, { wpId: 'x' }), list, 'no timestamp → unchanged');
  assert.strictEqual(WC.recordCheckin(list, { wpId: '', timestamp: 5 }), list, 'empty wpId → unchanged');
  assert.strictEqual(WC.recordCheckin(list, null), list, 'null → unchanged');
  assert.strictEqual(WC.recordCheckin(null, C1).length, 1, 'null list → starts fresh');
  // Cap.
  let big = [];
  for (let i = 0; i < WC.MAX + 10; i++) {
    big = WC.recordCheckin(big, { wpId: 'w' + i, timestamp: i + 1 });
  }
  assert.strictEqual(big.length, WC.MAX, 'capped at MAX');
});

t('loadCheckins reads, validates, filters by route, sorts', () => {
  const store = fakeStore();
  WC.saveCheckins([C2, C1, C3], store);
  const all = WC.loadCheckins(store);
  assert.strictEqual(all.length, 3);
  assert.strictEqual(all[0].timestamp, 1000, 'sorted oldest-first');
  const r1 = WC.loadCheckins(store, 'r1');
  assert.strictEqual(r1.length, 2);
  assert.ok(r1.every((e) => e.routeKey === 'r1'));
  // Malformed storage → [].
  store._m.set(WC.STORAGE_KEY, '{not json');
  assert.strictEqual(WC.loadCheckins(store).length, 0);
  store._m.set(WC.STORAGE_KEY, JSON.stringify([{ nope: true }, C1]));
  assert.strictEqual(WC.loadCheckins(store).length, 1, 'invalid records dropped');
  store._m.set(WC.STORAGE_KEY, null);
  assert.strictEqual(WC.loadCheckins(store).length, 0, 'missing → []');
  assert.strictEqual(WC.loadCheckins(null).length, 0, 'null store → []');
});

t('paceSummary delegates to PaceEngine.checkInPace', () => {
  const calls = [];
  const fakeImpl = (list, opts) => {
    calls.push({ n: list.length, opts });
    return { ok: true, minutesAhead: 5, label: '5 min ahead', realKph: 4.2, plannedKph: 4.0 };
  };
  const s = WC.paceSummary([C1, C2], { totalKm: 10 }, fakeImpl);
  assert.strictEqual(s.ok, true);
  assert.strictEqual(s.minutesAhead, 5);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].n, 2);
  // Fewer than 2 → ok:false without calling impl.
  assert.strictEqual(WC.paceSummary([C1], {}, fakeImpl).ok, false);
  assert.strictEqual(calls.length, 1, 'impl not called with <2 check-ins');
  // Throwing impl → ok:false, no crash.
  const boom = WC.paceSummary([C1, C2], {}, () => { throw new Error('x'); });
  assert.strictEqual(boom.ok, false);
  // No impl → ok:false.
  assert.strictEqual(WC.paceSummary([C1, C2], {}, null).ok, false);
});

t('exposure: window.WaypointCheckins bridge, GAS-include safe', () => {
  assert.ok(/window\.WaypointCheckins\s*=/.test(SRC));
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
  assert.strictEqual(WC.STORAGE_KEY, 'td_wp_checkins');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
