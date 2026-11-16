/**
 * TrailSnapshot.tests.js — the shared on-trail read model.
 *
 * The point of the module is AGREEMENT: one snapshot answers check-ins, the
 * Return checkpoint, the running break and progression, so a hero band, the
 * Trip Dialer card and the route pane cannot each count their own list. These
 * tests pin that shape, especially the two rules that used to differ per
 * surface: a hand-built trip's Return is one checkpoint, and a route-backed
 * trip has no synthetic Return.
 */

import assert from 'node:assert/strict';
import { readTrailSnapshot } from './TrailSnapshot.mjs';

const store = new Map();
global.window = global;
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); }
};

let records = [];
let runningBreak = null;
global.WaypointCheckins = {
  RETURN_WP_ID: 'wp-return',
  tripStartMs: () => 0,
  sinceFilter: (arr, since) => (arr || []).filter((r) => !since || r.timestamp >= since),
  loadCheckins: () => records,
  waypointId: (wp, i) => (wp && wp.id != null ? String(wp.id) : 'wp-' + i),
  activeTripBreak: () => runningBreak
};
global.RouteUiHelpers = {
  readActiveRouteWaypoints: (d) => (d && d.waypoints) || [],
  activeRouteKey: (d) => (d && d.routeId ? String(d.routeId) : 'default')
};

const results = [];
function test(name, fn) {
  try { fn(); results.push(['ok', name]); }
  catch (e) { results.push(['FAIL', name, e.message]); }
}

const trip = {
  name: 'Loop',
  origin: 'Trailhead',
  waypoints: [
    { id: 'a', name: 'Trailhead', distKm: 0 },
    { id: 'b', name: 'Ridge', distKm: 4 }
  ]
};

test('hand-built trip: Return is one more checkpoint, not a waypoint', () => {
  records = [
    { wpId: 'a', timestamp: 1000, lat: 1, lon: 1 },
    { wpId: 'b', timestamp: 2000, lat: 2, lon: 2 }
  ];
  const snap = readTrailSnapshot(trip);
  assert.equal(snap.ok, true);
  assert.equal(snap.hasReturn, true);
  assert.equal(snap.chain.total, 3);
  assert.equal(snap.chain.done, 2);
  assert.equal(snap.chain.returnOnly, true);
  assert.equal(snap.chain.returnLogged, false);
  assert.equal(snap.complete, false);
});

test('Return check-in completes the same trip everywhere', () => {
  records = [
    { wpId: 'a', timestamp: 1000, lat: 1, lon: 1 },
    { wpId: 'b', timestamp: 2000, lat: 2, lon: 2 },
    { wpId: 'wp-return', timestamp: 3000, lat: 1, lon: 1 }
  ];
  const snap = readTrailSnapshot(trip);
  assert.equal(snap.chain.returnLogged, true);
  assert.equal(snap.chain.done, 3);
  assert.equal(snap.complete, true);
  assert.equal(snap.percent, 100);
  assert.equal(snap.chain.complete, snap.complete);
});

test('route-backed trip has no invented Return stop', () => {
  records = [
    { wpId: 'a', timestamp: 1000, lat: 1, lon: 1 },
    { wpId: 'b', timestamp: 2000, lat: 2, lon: 2 }
  ];
  const snap = readTrailSnapshot({ ...trip, routeId: 'r-1' });
  assert.equal(snap.hasReturn, false);
  assert.equal(snap.chain.total, 2);
  assert.equal(snap.complete, true);
});

test('one snapshot states the running break the stores holds', () => {
  runningBreak = { record: { startedAt: 5000, routeKey: 'default' }, startedAt: 5000, mins: 12 };
  const snap = readTrailSnapshot(trip);
  assert.deepEqual(snap.activeBreak, runningBreak);
  runningBreak = null;
});

test('next stop and chain counts come from the projection, not a second count', () => {
  records = [{ wpId: 'a', timestamp: 1000, lat: 1, lon: 1 }];
  const snap = readTrailSnapshot(trip);
  assert.equal(snap.next && snap.next.id, 'b');
  assert.equal(snap.chain.nextName, 'Ridge');
  assert.equal(snap.chain.done, 1);
  assert.equal(snap.progress.visitedIds.length >= 1, true);
});

test('no bridge → honest empty snapshot, never a throw', () => {
  const saved = global.WaypointCheckins;
  delete global.WaypointCheckins;
  const snap = readTrailSnapshot(trip);
  assert.equal(snap.checkins.length, 0);
  assert.equal(snap.ok, true);
  global.WaypointCheckins = saved;
});

const failed = results.filter((r) => r[0] === 'FAIL');
for (const r of results) {
  console.log((r[0] === 'ok' ? '  ok  ' : ' FAIL ') + r[1] + (r[2] ? ' — ' + r[2] : ''));
}
console.log('\n' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed');
process.exit(failed.length ? 1 : 0);
