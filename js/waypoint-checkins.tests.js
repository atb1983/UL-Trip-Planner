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

/**
 * Load the module against one `window`.
 *
 * Runs in THIS realm (`runInThisContext`) rather than a fresh vm context on
 * purpose: the API returns arrays (tag ids, derived leg boundaries) and a
 * value built in another realm fails `assert.deepStrictEqual` on the Array
 * prototype alone, which turns every list assertion into a realm test. The
 * globals the module reads are stubbed and restored around the run.
 */
function loadWith(win) {
  const prevWin = globalThis.window;
  const prevModule = globalThis.module;
  const mod = { exports: {} };
  globalThis.window = win;
  globalThis.module = mod;
  try {
    vm.runInThisContext(SRC, { filename: 'waypoint-checkins.mjs' });
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevModule === undefined) delete globalThis.module; else globalThis.module = prevModule;
  }
  return mod.exports;
}

function load(store) {
  return loadWith({
    localStorage: store || { getItem: () => null, setItem() {}, removeItem() {} },
    console,
  });
}

/** Run `fn` with `win` installed as the module's `window` (see loadWith). */
function withWindow(win, fn) {
  const prev = globalThis.window;
  globalThis.window = win;
  try { return fn(); } finally {
    if (prev === undefined) delete globalThis.window; else globalThis.window = prev;
  }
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

// ── Resupply stops: the user's own plan ─────────────────────────────────────
// Which waypoints a trip can restock at. Route-scoped and keyed by the SAME
// canonical waypoint id as the check-ins above, because a tagged stop and a
// check-in are the same waypoint by the same rule.

const RS1 = { routeKey: 'r1', wpId: 'wp-1' };
const RS2 = { routeKey: 'r1', wpId: 'wp-2' };
const RS3 = { routeKey: 'r2', wpId: 'wp-1' };

t('toggleResupplyStop tags/untags ONE waypoint, route-scoped', () => {
  let list = WC.toggleResupplyStop([], 'r1', 'wp-1');
  assert.deepStrictEqual(list, [{ routeKey: 'r1', wpId: 'wp-1' }]);
  // Same waypoint on ANOTHER trip is a different tag — it survives.
  list = WC.toggleResupplyStop(list, 'r2', 'wp-1');
  assert.strictEqual(list.length, 2);
  list = WC.toggleResupplyStop(list, 'r1', 'wp-1');
  assert.strictEqual(list.length, 1, 'toggling off removes only that trip\u2019s tag');
  assert.deepStrictEqual(list[0], { routeKey: 'r2', wpId: 'wp-1' });
  // Junk never enters the store, and a missing route key is the default bucket.
  assert.strictEqual(WC.toggleResupplyStop([], 'r1', '').length, 0, 'empty wpId → no tag');
  assert.strictEqual(WC.toggleResupplyStop([], 'r1', null).length, 0, 'null wpId → no tag');
  assert.strictEqual(WC.toggleResupplyStop(null, 'r1', 'wp-1').length, 1, 'null list → starts fresh');
  assert.deepStrictEqual(WC.toggleResupplyStop([], null, 'wp-1'), [{ routeKey: 'default', wpId: 'wp-1' }],
    'a missing route key is the default bucket');
});

t('resupply stops round-trip through the store, scoped by route', () => {
  const store = fakeStore();
  WC.saveResupplyStops([RS1, RS2, RS3], store);
  assert.strictEqual(WC.loadResupplyStops(store).length, 3);
  assert.deepStrictEqual(WC.resupplyStopIds(store, 'r1'), ['wp-1', 'wp-2']);
  assert.deepStrictEqual(WC.resupplyStopIds(store, 'r2'), ['wp-1']);
  assert.deepStrictEqual(WC.resupplyStopIds(store, 'nope'), []);
  assert.strictEqual(WC.isResupplyStop(WC.loadResupplyStops(store), 'r1', 'wp-2'), true);
  assert.strictEqual(WC.isResupplyStop(WC.loadResupplyStops(store), 'r2', 'wp-2'), false,
    'another trip\u2019s tag is not this trip\u2019s');
  // A routeId persisted as a number still matches the string readers derive.
  store.setItem(WC.RESUPPLY_KEY, JSON.stringify([{ routeKey: 7, wpId: 'wp-9' }]));
  assert.deepStrictEqual(WC.resupplyStopIds(store, '7'), ['wp-9']);
  assert.strictEqual(WC.isResupplyStop(WC.loadResupplyStops(store), 7, 'wp-9'), true);
  // Malformed / missing storage → no tags, never a throw.
  store.setItem(WC.RESUPPLY_KEY, '{not json');
  assert.strictEqual(WC.loadResupplyStops(store).length, 0);
  store.setItem(WC.RESUPPLY_KEY, JSON.stringify([{ nope: true }, RS1]));
  assert.strictEqual(WC.loadResupplyStops(store).length, 1, 'invalid records dropped');
  store.setItem(WC.RESUPPLY_KEY, null);
  assert.strictEqual(WC.loadResupplyStops(store).length, 0, 'missing → []');
  assert.strictEqual(WC.loadResupplyStops(null).length, 0, 'null store → []');
});

t('the per-route tag cap is enforced and does not disturb other trips', () => {
  const store = fakeStore();
  let list = [];
  for (let i = 0; i < WC.RESUPPLY_MAX + 5; i++) list = WC.toggleResupplyStop(list, 'r1', 'wp-' + i);
  assert.strictEqual(list.length, WC.RESUPPLY_MAX, 'capped at RESUPPLY_MAX per route');
  // Another trip can still tag its own first stop.
  const other = WC.toggleResupplyStop(list, 'r2', 'wp-x');
  assert.strictEqual(other.length, WC.RESUPPLY_MAX + 1);
  // …and at the cap an OFF-toggle still works (the tag the user already made).
  assert.strictEqual(WC.toggleResupplyStop(list, 'r1', 'wp-0').length, WC.RESUPPLY_MAX - 1);
  WC.saveResupplyStops(list, store);
  assert.strictEqual(WC.resupplyStopIds(store, 'r1').length, WC.RESUPPLY_MAX);
});

// ── Camp stops: the user's own sleep plan ──────────────────────────────────
// Same shape and seam as the resupply tags above, its OWN key: "I sleep here"
// and "I restock here" are different statements and a trip can make one
// without the other (user request: mark any stop as a camp or a resupply
// point, and persist it).

t('camp stops round-trip through their own store, scoped by route', () => {
  const store = fakeStore();
  let list = WC.toggleCampStop([], 'r1', 'wp-1');
  assert.deepStrictEqual(list, [{ routeKey: 'r1', wpId: 'wp-1' }]);
  WC.saveCampStops(list, store);
  assert.deepStrictEqual(WC.campStopIds(store, 'r1'), ['wp-1']);
  assert.deepStrictEqual(WC.campStopIds(store, 'r2'), [], 'scoped to the trip that made it');
  assert.strictEqual(WC.isCampStop(WC.loadCampStops(store), 'r1', 'wp-1'), true);
  assert.strictEqual(WC.CAMP_KEY, 'td_camp_stops', 'its own key — never the resupply store');

  // The two stores never read each other's tags.
  WC.saveResupplyStops([{ routeKey: 'r1', wpId: 'wp-2' }], store);
  assert.deepStrictEqual(WC.campStopIds(store, 'r1'), ['wp-1']);
  assert.deepStrictEqual(WC.resupplyStopIds(store, 'r1'), ['wp-2']);

  // Toggling off persists, and only for that trip.
  list = WC.toggleCampStop(WC.loadCampStops(store), 'r1', 'wp-1');
  WC.saveCampStops(list, store);
  assert.deepStrictEqual(WC.campStopIds(store, 'r1'), []);

  // Junk never enters the store, and a missing route key is the default bucket.
  assert.strictEqual(WC.toggleCampStop([], 'r1', '').length, 0, 'empty wpId → no tag');
  assert.deepStrictEqual(WC.toggleCampStop([], null, 'wp-1'), [{ routeKey: 'default', wpId: 'wp-1' }],
    'a missing route key is the default bucket');
  assert.strictEqual(WC.toggleCampStop(null, 'r1', 'wp-1').length, 1, 'null list → starts fresh');

  // Malformed / missing storage → no tags, never a throw.
  store.setItem(WC.CAMP_KEY, '{not json');
  assert.strictEqual(WC.loadCampStops(store).length, 0);
  assert.deepStrictEqual(WC.campStopIds(store, 'r1'), []);
  store.setItem(WC.CAMP_KEY, null);
  assert.strictEqual(WC.loadCampStops(store).length, 0, 'missing → []');
  assert.strictEqual(WC.loadCampStops(null).length, 0, 'null store → []');

  // The per-route cap holds here too, and an OFF-toggle still works at it.
  let capped = [];
  for (let i = 0; i < WC.CAMP_MAX + 3; i++) capped = WC.toggleCampStop(capped, 'r1', 'wp-' + i);
  assert.strictEqual(capped.length, WC.CAMP_MAX, 'capped at CAMP_MAX per route');
  WC.saveCampStops(capped, store);
  assert.strictEqual(WC.campStopIds(store, 'r1').length, WC.CAMP_MAX);
});

t('camp marks ride the route key when the association moves', () => {
  const store = fakeStore();
  WC.saveCampStops([{ routeKey: 'r1', wpId: 'wp-1' }, { routeKey: 'r2', wpId: 'wp-1' }], store);
  const moved = WC.rekeyCampStops('r1', 'default', store);
  assert.strictEqual(moved, 1, 'only the vacated bucket moved');
  assert.deepStrictEqual(WC.campStopIds(store, 'default'), ['wp-1']);
  assert.deepStrictEqual(WC.campStopIds(store, 'r2'), ['wp-1'], 'another trip is untouched');
  assert.strictEqual(WC.rekeyCampStops('r1', 'default', store), 0, 'no match → 0');
  assert.strictEqual(WC.rekeyCampStops('r1', 'r1', store), 0, 'same key → nothing to do');
  assert.strictEqual(WC.rekeyCampStops(null, 'x', store), 0, 'missing key → no-op');
  assert.strictEqual(WC.rekeyCampStops('r1', null, store), 0, 'missing target → no-op');
  assert.strictEqual(WC.rekeyCampStops('r1', 'x', null && undefined), 0, 'no store → no-op');
});

t('resupplyStopFractions maps tags onto leg boundaries (distance-weighted)', () => {
  const wps = [
    { id: 'start' }, { id: 'mid' }, { id: 'far' }, { id: 'dest' },
  ];
  // 30 km route, stops at 6 km and 20 km → fractions 0.2 and 0.667.
  const stats = { legs: [0, 6, 20, 30] };
  const fr = WC.resupplyStopFractions(wps, ['mid', 'far'], stats);
  assert.strictEqual(fr.length, 2);
  assert.strictEqual(fr[0].index, 1);
  assert.strictEqual(fr[0].wpId, 'mid');
  assert.strictEqual(fr[0].fraction, 0.2);
  assert.strictEqual(fr[1].fraction, 0.667, 'two thirds of the DISTANCE, not of the waypoint count');
  // Ascending by position, regardless of the order the tags arrive in.
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, ['far', 'mid'], stats).map((s) => s.index), [1, 2]);
  // Ids fall back to wp-<index> like every other waypoint read.
  const noIds = WC.resupplyStopFractions([{ name: 'A' }, { name: 'B' }, { name: 'C' }], ['wp-1'], null);
  assert.strictEqual(noIds.length, 1);
  assert.strictEqual(noIds[0].wpId, 'wp-1');
  assert.strictEqual(noIds[0].label, 'B', 'the stop carries its waypoint\'s own name');

  // The NAME travels with the stop (user request: the hydration surfaces say
  // WHERE to restock — a fraction of the route cannot name a place). The
  // fallback is the one `currentWaypoint` already uses, so the same stop can
  // never be named two different ways by two surfaces.
  const named = WC.resupplyStopFractions(
    [{ id: 'a', name: 'Trailhead' }, { id: 'b', name: 'Fuente de los Navarros' }, { id: 'c', name: 'Refugio' }],
    ['b'], null
  );
  assert.strictEqual(named.length, 1);
  assert.strictEqual(named[0].label, 'Fuente de los Navarros');
  // Id-less points resolve through the same wp-<index> fallback the id read uses.
  const unnamed = WC.resupplyStopFractions([{ id: 'a' }, { name: 'B' }, { id: 'c' }], ['wp-1'], null);
  assert.strictEqual(unnamed.length, 1);
  assert.strictEqual(unnamed[0].label, 'B', 'a stop with no id still resolves its waypoint name');
  // An entirely unnamed waypoint names its POSITION rather than nothing.
  const positional = WC.resupplyStopFractions([{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['b'], null);
  assert.strictEqual(positional[0].label, 'Waypoint 2', 'an unnamed waypoint falls back to its position');
});

t('resupplyStopFractions refuses boundaries it cannot honour', () => {
  const wps = [{ id: 'start' }, { id: 'mid' }, { id: 'dest' }];
  // A tag on the FIRST or LAST point is not a restock in the middle of the walk:
  // admitting one would create a zero-length leg the user cannot carry for.
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, ['start', 'dest'], { legs: [0, 5, 10] }), []);
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, ['start'], null), []);
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, ['dest'], null), []);
  // No route to place a stop on (fewer than 3 points) → no boundary.
  assert.deepStrictEqual(WC.resupplyStopFractions([{ id: 'a' }, { id: 'b' }], ['a'], null), []);
  assert.deepStrictEqual(WC.resupplyStopFractions([], ['a'], null), []);
  assert.deepStrictEqual(WC.resupplyStopFractions(null, ['a'], null), []);
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, null, null), []);
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, ['mid'], null).map((s) => s.fraction), [0.5],
    'no measurable legs → an even split by waypoint index, never an empty plan');
  // A route whose legs carry no distance (all zero) must not divide by zero.
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, ['mid'], { legs: [0, 0, 0] }).map((s) => s.fraction), [0.5]);
  assert.deepStrictEqual(WC.resupplyStopFractions(wps, ['mid'], { legs: 'nope' }).map((s) => s.fraction), [0.5]);
});

t('resupplyPlanFor resolves routeKey, tags and boundaries in ONE lookup', () => {
  const store = fakeStore();
  WC.saveResupplyStops([{ routeKey: 'trip-9', wpId: 'b' }], store);
  const win = {
    localStorage: store,
    RouteUiHelpers: {
      activeRouteKey: (draft) => String(draft.routeId),
      resolveActiveRoute: () => ({
        waypoints: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
        distance: 20,
      }),
      computeRouteStats: (route) => ({ legs: [0, 7, 14], dist: route.distance }),
    },
  };
  // The API resolves `window` at CALL time (browser truth), so the window has
  // to be in place while it is called — not only while the module is evaluated.
  const api = loadWith(win);
  const plan = withWindow(win, () => api.resupplyPlanFor({ routeId: 'trip-9' }));
  assert.strictEqual(plan.routeKey, 'trip-9');
  assert.deepStrictEqual(plan.ids, ['b']);
  assert.strictEqual(plan.waypoints.length, 3);
  assert.strictEqual(plan.stops.length, 1);
  assert.strictEqual(plan.stops[0].wpId, 'b');
  assert.strictEqual(plan.stops[0].fraction, 0.5);
  // A window with no route bridge at all: still the right bucket, no boundaries.
  const bare = loadWith({ localStorage: store });
  const bareplan = withWindow({ localStorage: store }, () => bare.resupplyPlanFor({ routeId: 'trip-9' }));
  assert.strictEqual(bareplan.routeKey, 'trip-9');
  assert.deepStrictEqual(bareplan.stops, []);
  assert.strictEqual(withWindow({}, () => bare.resupplyPlanFor(null)).routeKey, 'default',
    'no draft → default bucket');
});

t('rekeyResupplyStops moves ONE bucket and nothing else', () => {
  const store = fakeStore();
  WC.saveResupplyStops([RS1, RS2, RS3], store);
  const moved = WC.rekeyResupplyStops('r1', 'default', store);
  assert.strictEqual(moved, 2, 'both tags of the vacated bucket moved');
  const after = JSON.parse(store.getItem(WC.RESUPPLY_KEY));
  assert.deepStrictEqual(after.map((e) => e.routeKey), ['default', 'default', 'r2'],
    'only the named bucket changed (another trip\u2019s tags are untouched)');
  assert.deepStrictEqual(WC.resupplyStopIds(store, 'default'), ['wp-1', 'wp-2']);
  assert.deepStrictEqual(WC.resupplyStopIds(store, 'r1'), [], 'nothing left behind');
  // No-ops.
  assert.strictEqual(WC.rekeyResupplyStops('r1', 'default', store), 0, 'no match → 0');
  assert.strictEqual(WC.rekeyResupplyStops('r2', 'r2', store), 0, 'same key → nothing to do');
  assert.strictEqual(WC.rekeyResupplyStops(null, 'default', store), 0, 'missing key → no-op');
  assert.strictEqual(WC.rekeyResupplyStops('r2', null, store), 0, 'missing target → no-op');
  assert.strictEqual(WC.rekeyResupplyStops('r2', 'x', null), 0, 'no store → no-op, never a throw');
  const broken = fakeStore();
  broken.setItem(WC.RESUPPLY_KEY, '{not json');
  assert.strictEqual(WC.rekeyResupplyStops('r2', 'x', broken), 0, 'a malformed store is left alone');
  // A record the API would reject still moves — the pass may only touch routeKey.
  const junk = fakeStore();
  junk.setItem(WC.RESUPPLY_KEY, JSON.stringify([{ routeKey: 'r1' }, 'not-an-object']));
  assert.strictEqual(WC.rekeyResupplyStops('r1', 'default', junk), 1);
  assert.strictEqual(JSON.parse(junk.getItem(WC.RESUPPLY_KEY)).length, 2, 'nothing dropped');
});

// ── Breaks (a logged pause) ───────────────────────────────────────────
// The store exists because a break must NOT be recorded as a check-in: a
// check-in moves the trip's progress pointer and feeds the pace math.
t('breaks: start/end round-trip, one open at a time, route-scoped', () => {
  const store = {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
  };
  let list = WC.recordBreak([], { routeKey: 'r1', startedAt: 1000 });
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].endedAt, undefined, 'an open break carries no end');

  // A second start while one is open is refused — the open break IS the state,
  // and two records for one pause would double the day\u2019s rest time.
  assert.strictEqual(WC.recordBreak(list, { routeKey: 'r1', startedAt: 2000 }), list);

  WC.saveBreaks(list, store);
  assert.strictEqual(WC.activeBreak(WC.loadBreaks(store, 'r1'), 'r1').startedAt, 1000);
  assert.strictEqual(WC.activeBreak(WC.loadBreaks(store, 'r2'), 'r2'), null,
    'another trip\u2019s bucket sees nothing');

  list = WC.endBreak(WC.loadBreaks(store, 'r1'), 'r1', 4000);
  assert.strictEqual(list[0].endedAt, 4000);
  WC.saveBreaks(list, store);
  assert.strictEqual(WC.activeBreak(WC.loadBreaks(store, 'r1'), 'r1'), null,
    'ending clears the running pause');

  // Ending when nothing is open is a no-op; a backwards clock cannot produce a
  // negative pause (endedAt never precedes startedAt).
  assert.strictEqual(WC.endBreak(list, 'r1', 5000), list);
  const back = WC.endBreak(WC.recordBreak([], { routeKey: 'r1', startedAt: 9000 }), 'r1', 100);
  assert.strictEqual(back[0].endedAt, 9000);

  // Malformed records are dropped on READ (the write never prunes).
  const junk = {
    getItem() { return '[{"routeKey":"r1","startedAt":"nope"},{"routeKey":"r1","startedAt":1,"endedAt":2}]'; },
    setItem() {},
  };
  assert.strictEqual(WC.loadBreaks(junk, 'r1').length, 1);

  // Its OWN key: a break must never land in the check-in store.
  assert.strictEqual(WC.BREAK_KEY, 'td_trip_breaks');
  assert.notStrictEqual(WC.BREAK_KEY, WC.STORAGE_KEY);
  assert.ok(WC.BREAK_MAX >= 1);
});

t('check-in ends an active break on the same route', () => {
  const store = {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
  };
  WC.saveBreaks(WC.recordBreak([], { routeKey: 'r1', startedAt: 1000 }), store);
  assert.ok(WC.activeBreak(WC.loadBreaks(store, 'r1'), 'r1'), 'break is open before check-in');
  const res = WC.checkIn(store, { routeId: 'r1' }, { waypoints: [{ id: 'w1' }], index: 0, routeKey: 'r1', nowMs: 2000 });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(WC.activeBreak(WC.loadBreaks(store, 'r1'), 'r1'), null, 'check-in ends the running break');
});

// The ONE reader every surface that states a pause now asks: the mission clock,
// the Active Trip hero, the roadmap's live step and the full panel's stop
// timeline. Each used to resolve the trip's route key and word the label itself,
// which is four chances to describe one pause four different ways.
t('activeTripBreak: one route-scoped read, with the label already worded', () => {
  const store = {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
  };
  // The key comes from the SAME resolver the break WRITE uses.
  const win = {
    localStorage: store,
    RouteUiHelpers: { activeRouteKey: (draft) => String((draft && draft.routeId) || 'r1') },
    console,
  };
  const W = loadWith(win);
  assert.strictEqual(typeof W.activeTripBreak, 'function', 'the seam is on the public api');
  assert.strictEqual(withWindow(win, () => W.activeTripBreak(store, { routeId: 'r1' })), null,
    'no open break answers null (a surface falls back to its own copy)');

  const startedAt = Date.now() - 12 * 60000;
  W.saveBreaks(W.recordBreak([], { routeKey: 'r1', startedAt: startedAt }), store);
  const brk = withWindow(win, () => W.activeTripBreak(store, { routeId: 'r1' }));
  assert.ok(brk, 'an open break on THIS trip is reported');
  assert.strictEqual(brk.startedAt, startedAt);
  assert.strictEqual(brk.mins, 12, 'the minutes come from the record\u2019s own stamp');
  assert.ok(brk.clock.length > 0, 'a clock time is formatted once, here');
  assert.ok(brk.label.indexOf('On break since') !== -1 && brk.label.indexOf('12 min') !== -1,
    'the label is the sentence every surface prints (got ' + JSON.stringify(brk.label) + ')');
  assert.strictEqual(withWindow(win, () => W.activeTripBreak(store, { routeId: 'r2' })), null,
    'another trip\u2019s bucket sees no pause');

  // A closed break is history, not a running pause.
  W.saveBreaks(W.endBreak(W.loadBreaks(store, 'r1'), 'r1', Date.now()), store);
  assert.strictEqual(withWindow(win, () => W.activeTripBreak(store, { routeId: 'r1' })), null,
    'an ENDED break is not a running one');

  // No store at all is null, never a throw — the readers are on live screens.
  assert.strictEqual(withWindow({ console }, () => W.activeTripBreak(null, { routeId: 'r1' })), null,
    'a host without localStorage answers null');
});

// ONE way to start or stop a pause (audit 2026-11): the Trip Dialer and the
// Trip Route card both offer a break, and each used to repeat load → activeBreak
// → end/record → save with its own routeKey derivation. The write lives here so
// the two surfaces cannot drift, and `endTripBreak` is deliberately idempotent
// — a surface that STATES a pause must be able to offer closing it without
// inventing one when the state has already moved on.
t('breaks: toggleTripBreak starts then ends ONE pause, endTripBreak never opens one', () => {
  const store = fakeStore();
  const w = load(store);
  const draft = { routeId: 'r1' };

  assert.strictEqual(w.activeTripBreak(store, draft), null, 'no break before any press');

  const started = w.toggleTripBreak(store, draft, 1000);
  assert.strictEqual(started && started.open, true, 'the first press starts a break');
  const open = w.activeTripBreak(store, draft);
  assert.ok(open && open.record && open.record.startedAt === 1000,
    'the running break is exactly the one the reader returns');
  assert.ok(typeof open.mins === 'number' && open.mins >= 0,
    'the elapsed minutes are derived, never negative');

  const ended = w.toggleTripBreak(store, draft, 61000);
  assert.strictEqual(ended && ended.open, false, 'the next press ends it');
  assert.strictEqual(w.activeTripBreak(store, draft), null, 'and the reader agrees it is closed');

  const again = w.endTripBreak(store, draft, 120000);
  assert.deepStrictEqual(again, { open: false, record: null },
    'ending a closed break is a no-op');
  assert.strictEqual(w.activeTripBreak(store, draft), null,
    'and it never creates a break where none was running');

  // A store that refuses the WRITE (private mode, quota) is not a reason to
  // throw at the caller: the press still answers with the state it reached,
  // because `saveBreaks` treats persistence as best-effort by design.
  let threw = false;
  let blocked = null;
  try {
    blocked = w.toggleTripBreak({ getItem() { return null; }, setItem() { throw new Error('blocked'); } }, draft, 5);
  } catch (_) { threw = true; }
  assert.strictEqual(threw, false, 'a blocked store never throws out of the store');
  assert.ok(blocked && blocked.open === true,
    'and the caller still learns the break was started');
});

// ── ONE check-in writer ────────────────────────────────────────────────
// Every surface that offers a check-in calls `checkIn`; these pin the rules
// the store owns so a surface cannot reintroduce its own copy.
function memStore() {
  const bag = {};
  return {
    bag,
    getItem(k) { return bag[k] == null ? null : bag[k]; },
    setItem(k, v) { bag[k] = String(v); },
  };
}

t('checkIn writes the canonical id, route key and coordinates', () => {
  const store = memStore();
  const w = load(store);
  const wps = [{ id: 'creek', name: 'Creek', lat: 40.1, lon: -3.1 }, { name: 'Ridge' }];
  const res = w.checkIn(store, { routeId: 'r1' }, { waypoints: wps, index: 0 });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.skipped, false);
  assert.strictEqual(res.wpId, 'creek', "the waypoint's own id is the record id");
  assert.strictEqual(res.routeKey, 'r1', "the draft's route id scopes the record");
  const list = JSON.parse(store.bag.td_wp_checkins);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].wpId, 'creek');
  assert.strictEqual(list[0].routeKey, 'r1');
  assert.strictEqual(list[0].lat, 40.1);
  assert.strictEqual(list[0].lon, -3.1);
});

t('checkIn is idempotent for a stop already checked in', () => {
  const store = memStore();
  const w = load(store);
  const wps = [{ name: 'Start' }, { name: 'End' }];
  const first = w.checkIn(store, {}, { waypoints: wps, index: 0, nowMs: 1000 });
  const second = w.checkIn(store, {}, { waypoints: wps, index: 0, nowMs: 2000 });
  assert.strictEqual(first.ok, true);
  assert.strictEqual(second.ok, true);
  assert.strictEqual(second.skipped, true, 'a double tap logs nothing new');
  assert.strictEqual(JSON.parse(store.bag.td_wp_checkins).length, 1,
    'one press, one record');
});

t("checkIn: an older trip's record does not block this trip's press", () => {
  // User report 2026-11-21: the route card's action did nothing because a
  // previous trip's record for the same stop sat in the bucket, while every
  // reader (which filters by the trip start) showed the stop as undone.
  const store = memStore();
  const w = load(store);
  const wps = [{ name: 'Start' }, { name: 'End' }];
  w.saveCheckins([{ wpId: 'wp-0', routeKey: 'default', timestamp: 1000 }], store);
  const res = w.checkIn(store, {}, { waypoints: wps, index: 0, nowMs: 5000, since: 4000 });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.skipped, false, 'the stale record is not "already checked in"');
  const saved = JSON.parse(store.bag.td_wp_checkins);
  assert.strictEqual(saved.length, 2, 'the older trip keeps its record');
  assert.strictEqual(w.sinceFilter(saved, 4000).length, 1,
    'and only the record written after the start reads as an arrival');
});

t('checkIn closes a loop trip at the store Return id', () => {
  const store = memStore();
  const w = load(store);
  const wps = [{ id: 'loop', name: 'Trailhead' }];
  const opts = { waypoints: wps, index: 0, roundTrip: true, totalWps: 1 };
  const first = w.checkIn(store, {}, opts);
  assert.strictEqual(first.wpId, 'loop', 'the first press is the departure');
  assert.strictEqual(first.returned, false);
  const second = w.checkIn(store, {}, opts);
  assert.strictEqual(second.wpId, w.RETURN_WP_ID, 'the second closes the loop');
  assert.strictEqual(second.returned, true);
  const third = w.checkIn(store, {}, opts);
  assert.strictEqual(third.skipped, true, 'a third press adds nothing');
  assert.strictEqual(JSON.parse(store.bag.td_wp_checkins).length, 2);
});

t('checkIn records the Trip Dialer Return press without duplicating it', () => {
  const store = memStore();
  const w = load(store);
  const res = w.checkIn(store, { routeId: 'r1' }, { wpId: w.RETURN_WP_ID });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.routeKey, 'r1');
  assert.strictEqual(res.wpId, w.RETURN_WP_ID);
  const again = w.checkIn(store, { routeId: 'r1' }, { wpId: w.RETURN_WP_ID });
  assert.strictEqual(again.skipped, true, 'the same return stop is never logged twice');
});

t('checkIn reports a missing store instead of throwing', () => {
  const w = load(memStore());
  assert.strictEqual(w.checkIn(null, {}, { wpId: 'wp-0' }).ok, false);
  assert.strictEqual(w.checkIn(null, {}, { waypoints: [{ name: 'A' }], index: 0 }).ok, false);
});

t('exposure: window.WaypointCheckins bridge, GAS-include safe', () => {
  assert.ok(/window\.WaypointCheckins\s*=/.test(SRC));
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
  assert.strictEqual(WC.STORAGE_KEY, 'td_wp_checkins');
  assert.strictEqual(WC.RESUPPLY_KEY, 'td_resupply_stops');
  assert.strictEqual(WC.CAMP_KEY, 'td_camp_stops');
  assert.ok(WC.RESUPPLY_MAX >= 1, 'the stop cap is exposed for the plan math');
  assert.ok(WC.CAMP_MAX >= 1, 'and the camp cap is exposed too');
});

// ── A finished trip's check-ins must not tick the next trip ────────────
// Origin-only trips share the 'default' bucket and the stable ids, so the
// start bound is the only thing separating one trip's records from another's.
function tripCase(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.log('  ✗ ' + name + ' — ' + e.message); }
}

tripCase('tripStartMs reads the draft start date + time', () => {
  const WC2 = load({});
  const ms = WC2.tripStartMs({ startDate: '2026-11-15', startTime: '22:02' });
  assert.ok(isFinite(ms) && ms > 0);
  assert.strictEqual(new Date(ms).getDate(), 15);
});

tripCase('tripStartMs is null when nothing states a start', () => {
  const WC2 = load({});
  assert.strictEqual(WC2.tripStartMs({}), null);
  assert.strictEqual(WC2.tripStartMs(null), null);
});

tripCase('sinceFilter drops the previous trip and keeps this one', () => {
  const WC2 = load({});
  const t = WC2.tripStartMs({ startDate: '2026-11-15', startTime: '22:02' });
  const stale = [{ wpId: 'wp-0', timestamp: t - 60000 }, { wpId: 'wp-return', timestamp: t - 30000 }];
  const fresh = { wpId: 'wp-0', timestamp: t + 1000 };
  const kept = WC2.sinceFilter(stale.concat([fresh]), t);
  assert.strictEqual(kept.length, 1, 'only the record written after the start survives');
  assert.strictEqual(kept[0].wpId, 'wp-0');
});

tripCase('sinceFilter keeps untimed records and is a no-op without a start', () => {
  const WC2 = load({});
  const untimed = [{ wpId: 'wp-1' }];
  assert.strictEqual(WC2.sinceFilter(untimed, null).length, 1, 'unknown age is not staleness');
  assert.strictEqual(WC2.sinceFilter(untimed, Date.now()).length, 1, 'no timestamp still counts');
});

tripCase('a stale loop does not read as this trip being complete', () => {
  const WC2 = load({});
  const t = WC2.tripStartMs({ startDate: '2026-11-15', startTime: '22:02' });
  const wps = [{ id: 'wp-0', name: 'ciudad real' }, { id: 'wp-return', name: 'Return' }];
  const stale = [{ wpId: 'wp-0', timestamp: t - 60000 }, { wpId: 'wp-return', timestamp: t - 30000 }];
  assert.strictEqual(WC2.isComplete(wps, stale), true, 'the records alone would close the loop');
  assert.strictEqual(WC2.isComplete(wps, WC2.sinceFilter(stale, t)), false, 'but not for a trip that just started');
});

tripCase('a deployed trip whose plan is still ahead keeps the check-in just written', () => {
  const now = Date.now();
  const store = fakeStore();
  store.setItem('mission_deployed_at', String(now - 60000));
  const WC2 = load(store);
  const tomorrow = new Date(now + 86400000).toISOString();
  const since = WC2.tripStartMs({ startDate: tomorrow }, store);
  assert.ok(isFinite(since) && since <= now,
    'the live trip starts at its deploy, not at a departure still ahead (got ' + since + ')');
  const kept = WC2.sinceFilter([{ wpId: 'wp-0', timestamp: now }], since);
  assert.strictEqual(kept.length, 1,
    'so the record this press just wrote is not dropped by the readers');
  // A trip that was never deployed is still governed by its plan.
  const planned = load(fakeStore());
  assert.ok(planned.tripStartMs({ startDate: tomorrow }) > now,
    'without a deploy stamp the plan remains the start');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
