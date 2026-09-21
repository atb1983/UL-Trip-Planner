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

t('waypointId derives the canonical id (explicit first, else wp-<index>)', () => {
  assert.strictEqual(WC.waypointId({ id: 'a' }, 0), 'a');
  assert.strictEqual(WC.waypointId({ id: 7 }, 0), '7');
  assert.strictEqual(WC.waypointId({}, 2), 'wp-2');
  assert.strictEqual(WC.waypointId(null, 1), 'wp-1');
});

t('currentWaypoint is the first waypoint with no check-in', () => {
  const wps = [
    { id: 'a', name: 'Start' },
    { id: 'b', name: 'Ridge' },
    { id: 'c', name: 'Camp' },
  ];
  // No check-ins → the start is where the trip is.
  const first = WC.currentWaypoint(wps, []);
  assert.strictEqual(first.id, 'a');
  assert.strictEqual(first.name, 'Start');
  assert.strictEqual(first.index, 0);
  assert.strictEqual(first.nextIndex, 1);
  assert.strictEqual(first.total, 3);
  // Checked in at Start → pointer advances to Ridge.
  const atRidge = WC.currentWaypoint(wps, [{ wpId: 'a', routeKey: 'r1', timestamp: 1 }]);
  assert.strictEqual(atRidge.id, 'b');
  assert.strictEqual(atRidge.index, 1);
  // An explicit checkedIn flag counts as passed too.
  const flagged = WC.currentWaypoint(
    [{ id: 'a', checkedIn: true }, { id: 'b' }], []);
  assert.strictEqual(flagged.id, 'b');
  // Ids fall back to wp-<index> exactly like the widget derives them.
  const noIds = WC.currentWaypoint([{ name: 'One' }, { name: 'Two' }], [{ wpId: 'wp-0', timestamp: 1 }]);
  assert.strictEqual(noIds.name, 'Two');
  // All checked in → null (no current pointer).
  assert.strictEqual(WC.currentWaypoint(wps, [{ wpId: 'a' }, { wpId: 'b' }, { wpId: 'c' }]), null);
  // Empty / missing list → null (never throws).
  assert.strictEqual(WC.currentWaypoint([], []), null);
  assert.strictEqual(WC.currentWaypoint(null, []), null);
});

t('isComplete distinguishes finished from not-started', () => {
  const wps = [{ id: 'a' }, { id: 'b' }];
  assert.strictEqual(WC.isComplete(wps, []), false, 'no check-ins → not complete');
  assert.strictEqual(WC.isComplete(wps, [{ wpId: 'a' }]), false, 'mid-route → not complete');
  assert.strictEqual(WC.isComplete(wps, [{ wpId: 'a' }, { wpId: 'b' }]), true, 'all checked → complete');
  assert.strictEqual(WC.isComplete([], [{ wpId: 'a' }]), false, 'no waypoints → never complete');
});

t('rekeyCheckins moves ONE bucket and nothing else', () => {
  // The residue reconcile (js/trip-route-reconcile.mjs) drops a trip's routeId,
  // which CHANGES the bucket every check-in surface asks for (activeRouteKey).
  // A record left under the dropped route's key is invisible — the user's own
  // work reading as gone — so the store's owner has to be able to carry them.
  const store = fakeStore();
  store.setItem('td_wp_checkins', JSON.stringify([C1, C2, C3]));
  const moved = WC.rekeyCheckins('r1', 'default', store);
  assert.strictEqual(moved, 2, 'both records of the vacated bucket moved');
  const after = JSON.parse(store.getItem('td_wp_checkins'));
  assert.deepStrictEqual(after.map((e) => e.routeKey), ['default', 'default', 'r2'],
    'only the named bucket changed (another trip\u2019s records are untouched)');
  assert.strictEqual(after[0].wpId, 'wp1');
  assert.strictEqual(after[0].timestamp, 1000);
  assert.strictEqual(after[0].lat, 40.0);

  // The moved records are the ones the readers now see for the trip.
  assert.strictEqual(WC.loadCheckins(store, 'default').length, 2, 'the trip reads them again');
  assert.strictEqual(WC.loadCheckins(store, 'r1').length, 0, 'and nothing is left behind');
});

t('rekeyCheckins is a no-op when there is nothing to move', () => {
  const store = fakeStore();
  store.setItem('td_wp_checkins', JSON.stringify([C3]));
  const before = store.getItem('td_wp_checkins');
  assert.strictEqual(WC.rekeyCheckins('r1', 'default', store), 0, 'no match → 0 moved');
  assert.strictEqual(store.getItem('td_wp_checkins'), before, 'and the store is not rewritten');
  assert.strictEqual(WC.rekeyCheckins('r2', 'r2', store), 0, 'same key → nothing to do');
  assert.strictEqual(WC.rekeyCheckins(null, 'default', store), 0, 'a missing key is a no-op');
  assert.strictEqual(WC.rekeyCheckins('r2', null, store), 0, 'a missing target is a no-op');
  assert.strictEqual(WC.rekeyCheckins('r2', 'x', null), 0, 'no store → no-op, never a throw');
});

t('rekeyCheckins preserves records it would not itself accept', () => {
  // A migration may only touch `routeKey`: a malformed/legacy entry must not be
  // silently deleted by a pass whose whole job is to stop losing the user's work.
  const store = fakeStore();
  const junk = { wpId: 'old', routeKey: 'r1' }; // no timestamp → rejected by loadCheckins
  store.setItem('td_wp_checkins', JSON.stringify([C1, junk, 'not-an-object']));
  assert.strictEqual(WC.rekeyCheckins('r1', 'default', store), 2);
  const after = JSON.parse(store.getItem('td_wp_checkins'));
  assert.strictEqual(after.length, 3, 'nothing was dropped from the store');
  assert.strictEqual(after[1].routeKey, 'default', 'the partial record was carried, not deleted');

  const broken = fakeStore();
  broken.setItem('td_wp_checkins', '{not json');
  assert.strictEqual(WC.rekeyCheckins('r1', 'default', broken), 0, 'a malformed store is left alone');
});

t('exposure: window.WaypointCheckins bridge, GAS-include safe', () => {
  assert.ok(/window\.WaypointCheckins\s*=/.test(SRC));
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
  assert.strictEqual(WC.STORAGE_KEY, 'td_wp_checkins');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
