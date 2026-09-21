/**
 * Unit tests for `js/trip-route-reconcile.mjs` — the ONE-TIME data reconcile
 * that drops a stored trip's residue route association.
 *
 * User request: "add a one-time reconcile that drops a stored trip's route
 * association when it no longer describes the trip's own points, so existing
 * drafts stop carrying residue."
 *
 * What is pinned here:
 *   1. the RULE (stale = the route exists AND an end provably disagrees) — and
 *      every fail-soft direction, because absence of evidence is not residue;
 *   2. the SWEEP's writes: the local draft, the server copy (online → RPC,
 *      offline → the durable outbox), the scoped `getTripDraft` cache;
 *   3. the ONE-TIME marker, including the case that matters most — an empty
 *      library must NOT burn the marker, or the cleanup would be skipped
 *      forever on that device;
 *   4. the payoff: after the sweep the trip's own chain answers, not the
 *      library route it used to name.
 *
 * Run with:    node js/trip-route-reconcile.tests.js
 */

'use strict';

const path = require('path');
const fs = require('fs');
const vm = require('vm');

const moduleUrl = 'file://' + path.join(__dirname, 'trip-route-reconcile.mjs');

// The check-in store's own module, loaded the way its own suite loads it (it is
// a GAS-include IIFE that publishes window.WaypointCheckins), so the migration
// this suite proves is the real store's, not a stub's idea of it.
const WC_SRC = fs.readFileSync(path.join(__dirname, 'waypoint-checkins.mjs'), 'utf8');
function loadCheckinsApi(store) {
  const sandbox = { window: { localStorage: store }, console };
  sandbox.module = { exports: {} };
  vm.createContext(sandbox);
  vm.runInContext(WC_SRC, sandbox, { filename: 'waypoint-checkins.mjs' });
  return sandbox.module.exports;
}

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach((f) => console.log('  - ' + f));
    return this.failed === 0;
  }
}

// ── Fixtures ────────────────────────────────────────────────────────────
// MADRID is where the TRIP goes; VALENCIA is where the residue route goes
// (~300 km apart, far outside the ~5 km alignment tolerance).
const MADRID = { lat: 40.4168, lon: -3.7038 };
const TOLEDO = { lat: 39.8628, lon: -4.0273 };
const VALENCIA = { lat: 39.4699, lon: -0.3763 };
const ZARAGOZA = { lat: 41.6488, lon: -0.8891 };

/** The residue: a library route whose ends have nothing to do with the trip. */
function residueRoute(id) {
  return {
    id: id || 'sr-1789642833922',
    name: 'Waypoint 1 → Waypoint 2',
    waypoints: [
      { lat: VALENCIA.lat, lon: VALENCIA.lon, name: 'Waypoint 1' },
      { lat: ZARAGOZA.lat, lon: ZARAGOZA.lon, name: 'Waypoint 2' }
    ]
  };
}

/** A library route that DOES describe the trip's own points. */
function matchingRoute(id) {
  return {
    id: id || 'sr-match',
    name: 'Madrid → Toledo',
    waypoints: [
      { lat: MADRID.lat, lon: MADRID.lon, name: 'Madrid' },
      { lat: TOLEDO.lat, lon: TOLEDO.lon, name: 'Toledo' }
    ]
  };
}

/**
 * A residue INLINE record: the Calculate action's own shape (`inline: true`, a
 * real ORS routeFeature, a literal GPX, no library id) for a chain the trip is
 * no longer on.
 */
function residueInlineRoute() {
  return {
    id: null,
    inline: true,
    name: 'Old Calculated Ridge',
    activity: 'hiking',
    waypoints: [
      { lat: VALENCIA.lat, lon: VALENCIA.lon, name: 'Waypoint 1' },
      { lat: ZARAGOZA.lat, lon: ZARAGOZA.lon, name: 'Waypoint 2' }
    ],
    routeFeature: {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [
        [VALENCIA.lon, VALENCIA.lat], [ZARAGOZA.lon, ZARAGOZA.lat]] }
    },
    gpx: '<gpx/>'
  };
}

/** The same record, derived from the trip's OWN chain (Madrid → Toledo). */
function matchingInlineRoute() {
  return {
    id: null,
    inline: true,
    name: 'Sunday Walk',
    activity: 'hiking',
    waypoints: [
      { lat: MADRID.lat, lon: MADRID.lon, name: 'Madrid' },
      { lat: TOLEDO.lat, lon: TOLEDO.lon, name: 'Toledo' }
    ],
    routeFeature: {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [
        [MADRID.lon, MADRID.lat], [TOLEDO.lon, TOLEDO.lat]] }
    },
    gpx: '<gpx/>'
  };
}

/** A stored draft whose own chain is Madrid → Toledo. */
function tripDraft(extra) {
  return Object.assign({
    tripName: 'Sunday Walk',
    activity: 'hiking',
    startDate: '2026-09-21T08:00:00.000Z',
    origin: 'Madrid',
    originLat: MADRID.lat, originLon: MADRID.lon,
    destinationLat: TOLEDO.lat, destinationLon: TOLEDO.lon,
    destinationName: 'Toledo',
    originObj: { lat: MADRID.lat, lon: MADRID.lon }
  }, extra || {});
}

// ── A fake window whose storage/panel/RPC calls are all observable ───────
function makeWindow(opts) {
  const o = opts || {};
  const store = Object.assign({}, o.storage || {});
  const puts = [];
  const removes = [];
  const rpcCalls = [];
  const queued = [];
  const cachePuts = [];
  let setItemThrows = o.setItemThrows === true;
  // The library is a LIVE binding, not a snapshot: a test that fixes an empty
  // library between two runs is exercising the "the next boot asks again" rule.
  let routes = o.routes || [];
  const win = {
    localStorage: {
      getItem: (k) => {
        if (k === 'td_saved_routes') return JSON.stringify(routes);
        return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
      },
      setItem: (k, v) => {
        if (setItemThrows) throw new Error('QuotaExceededError');
        puts.push({ key: k, value: v });
        if (k === 'td_saved_routes') { routes = JSON.parse(String(v)); return; }
        store[k] = String(v);
      },
      removeItem: (k) => { removes.push(k); delete store[k]; }
    },
    navigator: { onLine: o.onLine === false ? false : true }
  };
  if (o.scoped !== false) {
    win.AppCache = { put: (m, p, d, ttl) => cachePuts.push({ m, p, d, ttl }), isUserScoped: () => true };
  } else {
    win.AppCache = { put: (m, p, d, ttl) => cachePuts.push({ m, p, d, ttl }), isUserScoped: () => false };
  }
  if (o.api !== false) {
    win.API = { rpc: (method, ...args) => { rpcCalls.push({ method, args }); return Promise.resolve({ ok: true }); } };
  }
  if (o.outbox !== false) {
    win.OfflineOutbox = { enqueue: (kind, payload, eopts) => { queued.push({ kind, payload, opts: eopts }); return Promise.resolve({ id: 'ob-1' }); } };
  }
  if (o.monitor) win.ConnectionMonitor = { getSnapshot: () => ({ status: o.monitor }) };
  if (o.checkins !== false) win.WaypointCheckins = loadCheckinsApi(win.localStorage);
  return {
    win, store, puts, removes, rpcCalls, queued, cachePuts,
    setRoutes: (r) => { routes = r; },
    setItemThrowsTo: (v) => { setItemThrows = v; },
    draft: () => { const raw = store['td_shell_designer_draft']; return raw ? JSON.parse(raw) : null; },
    marker: () => (Object.prototype.hasOwnProperty.call(store, o.markerKey || 'td_route_assoc_reconcile_v1') ? store[o.markerKey || 'td_route_assoc_reconcile_v1'] : null),
    inlineMarker: () => (Object.prototype.hasOwnProperty.call(store, 'td_route_inline_reconcile_v1') ? store['td_route_inline_reconcile_v1'] : null)
  };
}

/**
 * Run the sweep with the fake window installed as BOTH the injected `window`
 * and the global one: `staleRouteAssociation` lives in `route-ui-helpers.mjs`,
 * which reads `window` (the panel, then `td_saved_routes`) at CALL time, so the
 * two halves must be looking at the same storage or the test would prove
 * nothing about the rule the app actually applies.
 */
async function sweep(mod, fake, opts) {
  const saved = globalThis.window;
  globalThis.window = fake.win;
  try {
    return mod.reconcileTripRouteAssociation(Object.assign({ window: fake.win }, opts || {}));
  } finally {
    if (saved === undefined) delete globalThis.window; else globalThis.window = saved;
  }
}

async function resolvedRouteFor(mod, draft) {
  const saved = globalThis.window;
  globalThis.window = undefined;
  try {
    const helpersUrl = 'file://' + path.join(__dirname, 'route-ui-helpers.mjs');
    const R = await import(helpersUrl);
    return R.resolveActiveRoute(draft, { synthesize: true });
  } finally {
    if (saved !== undefined) globalThis.window = saved;
  }
}

async function runTests() {
  const tester = new SimpleTester();
  const mod = await import(moduleUrl);
  const helpersUrl = 'file://' + path.join(__dirname, 'route-ui-helpers.mjs');
  const R = await import(helpersUrl);

  const DRAFT_KEY = 'td_shell_designer_draft';

  // ─────────────────────────────────────────────────────────────────────
  await tester.group('the rule — stale needs a route that EXISTS and an end that DISAGREES', async (t) => {
    const fake = makeWindow({ routes: [residueRoute(), matchingRoute()] });
    const saved = globalThis.window;
    globalThis.window = fake.win;
    try {
      const stale = R.staleRouteAssociation(tripDraft({ routeId: 'sr-1789642833922' }));
      t.assert(stale.stale === true && stale.reason === 'ends-differ',
        'a route whose ends differ from the trip is STALE (got ' + JSON.stringify(stale) + ')');
      t.assert(stale.routeId === 'sr-1789642833922' && stale.routeName === 'Waypoint 1 → Waypoint 2',
        'the verdict names the route being dropped, so a caller can report what happened');

      const match = R.staleRouteAssociation(tripDraft({ routeId: 'sr-match' }));
      t.assert(match.stale === false && match.reason === 'describes-chain',
        'a route that still describes the trip is KEPT (got ' + match.reason + ')');

      t.assert(R.staleRouteAssociation(tripDraft({})).reason === 'no-association',
        'no routeId → nothing to judge');
      t.assert(R.staleRouteAssociation(tripDraft({ routeId: 'sr-gone' })).reason === 'route-not-found',
        'a routeId with no route in the library is NOT residue — absence is not evidence');
      t.assert(R.staleRouteAssociation(tripDraft({ routeId: 'sr-1789642833922', originLat: null, originLon: null, originObj: null })).stale === false,
        'an UNPLACED start keeps the association — the comparison would shift one point over, so it is not evidence');
      t.assert(R.staleRouteAssociation(null).stale === false, 'a missing draft is never stale');
    } finally {
      if (saved === undefined) delete globalThis.window; else globalThis.window = saved;
    }

    // The tolerance is the read path's own (~5 km): a geocode that landed a few
    // hundred metres off is the same spot, not a different trip's route.
    const near = makeWindow({
      routes: [{ id: 'sr-near', name: 'Near', waypoints: [
        { lat: MADRID.lat + 0.002, lon: MADRID.lon + 0.002 }, { lat: TOLEDO.lat, lon: TOLEDO.lon }] }]
    });
    const saved2 = globalThis.window;
    globalThis.window = near.win;
    try {
      t.assert(R.staleRouteAssociation(tripDraft({ routeId: 'sr-near' })).stale === false,
        'a route end within a few hundred metres of the trip point is the SAME spot (kept)');
    } finally {
      if (saved2 === undefined) delete globalThis.window; else globalThis.window = saved2;
    }
  });

  // ─────────────────────────────────────────────────────────────────────
  await tester.group('the sweep — drops the residue, its name, and corrects all three copies', async (t) => {
    const fake = makeWindow({
      routes: [residueRoute()],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922', routeName: 'Waypoint 1 → Waypoint 2' })) }
    });
    const res = await sweep(mod, fake);

    t.assert(res.ran === true && res.dropped === true && res.reason === 'ends-differ',
      'the sweep reports what it did: ' + JSON.stringify(res));
    t.assert(fake.draft() && !fake.draft().routeId,
      'the stored draft no longer names the route');
    t.assert(fake.draft() && !fake.draft().routeName,
      'and it no longer carries that route\'s name either (it equalled the dropped route\'s)');
    t.assert(fake.draft() && fake.draft().destinationName === 'Toledo' && fake.draft().tripName === 'Sunday Walk',
      'nothing else about the trip was touched');
    t.assert(fake.marker() === '1', 'the one-time marker is recorded');

    t.assert(fake.rpcCalls.length === 1 && fake.rpcCalls[0].method === 'saveTripDraft'
      && fake.rpcCalls[0].args[0] === 'active' && !fake.rpcCalls[0].args[1].routeId,
      'online, the server copy is corrected through the same seam the designer saves with: '
      + JSON.stringify(fake.rpcCalls.map((c) => c.method)));
    t.assert(fake.cachePuts.length === 1 && fake.cachePuts[0].m === 'getTripDraft' && !fake.cachePuts[0].d.routeId,
      'the scoped getTripDraft cache is refreshed with the cleaned draft (a fresh device hydrates the fix)');

    // The payoff: the trip's own chain answers now, not the route it named.
    const after = await resolvedRouteFor(mod, fake.draft());
    t.assert(after.source === 'itinerary' && after.waypoints.length === 2
      && Math.abs(after.waypoints[0].lat - MADRID.lat) < 0.001
      && Math.abs(after.waypoints[1].lat - TOLEDO.lat) < 0.001,
      'after the sweep the trip resolves its OWN chain (source ' + after.source + ', '
      + after.waypoints.length + ' points)');
  });

  await tester.group('the sweep — a name the user owns survives; a matching route is kept', async (t) => {
    const fake = makeWindow({
      routes: [residueRoute()],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922', routeName: 'Sunday Ridge Walk' })) }
    });
    const res = await sweep(mod, fake);
    t.assert(res.dropped === true && fake.draft().routeName === 'Sunday Ridge Walk',
      'a routeName that is NOT the dropped route\'s name is the user\'s, so it stays: '
      + JSON.stringify(fake.draft().routeName));

    const ok = makeWindow({
      routes: [matchingRoute()],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-match', routeName: 'Madrid → Toledo' })) }
    });
    const res2 = await sweep(mod, ok);
    t.assert(res2.ran === true && res2.dropped === false && res2.reason === 'describes-chain',
      'a trip still on its route is left completely alone: ' + JSON.stringify(res2));
    t.assert(ok.draft().routeId === 'sr-match' && ok.draft().routeName === 'Madrid → Toledo',
      'its association and name are untouched');
    t.assert(ok.rpcCalls.length === 0
      && ok.puts.length === 2
      && ok.puts.map((p) => p.key).sort().join(',') === 'td_route_assoc_reconcile_v1,td_route_inline_reconcile_v1'
      && ok.puts[0].value === '1',
      'and nothing was written except the two half markers (both halves agreed, so there is nothing to correct): '
      + JSON.stringify(ok.puts.map((p) => p.key)));
    t.assert(ok.marker() === '1' && ok.inlineMarker() === '1',
      'both markers are recorded — the sweep RAN and each half reached a verdict');

    const none = makeWindow({ routes: [residueRoute()], storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({})) } });
    const res3 = await sweep(mod, none);
    t.assert(res3.ran === true && res3.dropped === false && res3.reason === 'no-association',
      'a trip with no association is a decided pass, not a skipped one');
  });

  await tester.group('one-time — the marker is what makes it once, and what makes it SAFE to skip', async (t) => {
    const once = makeWindow({
      routes: [residueRoute()],
      storage: {
        [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922' })),
        td_route_assoc_reconcile_v1: '1', td_route_inline_reconcile_v1: '1'
      }
    });
    const res = await sweep(mod, once);
    t.assert(res.ran === false && res.reason === 'already-reconciled',
      'a device that already ran BOTH halves does nothing: ' + JSON.stringify(res));
    t.assert(once.puts.length === 0 && once.rpcCalls.length === 0 && once.queued.length === 0,
      'and it reads nothing, writes nothing, uploads nothing');

    const forced = await sweep(mod, once, { force: true });
    t.assert(forced.ran === true && forced.dropped === true,
      'force re-runs it (tools/tests only)');

    // THE reason the inline half owns a separate key: the association pass has
    // already shipped, so every device that ran it carries that marker — and a
    // shared key would have made the inline cleanup skip the drafts it exists
    // for. A marked half stays quiet while the other still works.
    const halfMarked = makeWindow({
      routes: [residueRoute()],
      storage: {
        [DRAFT_KEY]: JSON.stringify(tripDraft({
          routeId: 'sr-1789642833922',
          route: residueInlineRoute()
        })),
        td_route_assoc_reconcile_v1: '1'
      }
    });
    const halfRes = await sweep(mod, halfMarked);
    t.assert(halfRes.ran === true && halfRes.dropped === false,
      'with the association marker burned, the association half does NOT act (its decision was already applied)');
    t.assert(halfRes.inlineDropped === true && !halfMarked.draft().route,
      'and the inline half still cleans its own residue: ' + JSON.stringify({ inline: halfRes.inlineDropped }));
    t.assert(halfMarked.draft().routeId === 'sr-1789642833922',
      'leaving the association exactly where the earlier pass left it');

    // THE case that matters: an empty library must not burn the ASSOCIATION marker.
    const early = makeWindow({
      routes: [],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922' })) }
    });
    const res2 = await sweep(mod, early);
    t.assert(res2.dropped === false && res2.reason === 'route-not-found' && res2.repaired === false,
      'an empty library is not a judgement — the association half drops nothing: ' + JSON.stringify(res2));
    t.assert(early.marker() === null && early.draft().routeId === 'sr-1789642833922',
      'and it leaves BOTH the draft and the association marker alone (a valid reference is never deleted blind)');
    t.assert(early.inlineMarker() === '1',
      'the INLINE half still answers for itself — it needs no library, so a missing one is not its problem');

    // …so the next boot — library present — still performs the cleanup.
    early.setRoutes([residueRoute()]);
    const res3 = await sweep(mod, early);
    t.assert(res3.dropped === true && !early.draft().routeId && early.marker() === '1',
      'the later boot with the library present still cleans it (the skip was not permanent)');
  });

  await tester.group('the sweep — offline queues the correction durably instead of losing it', async (t) => {
    const fake = makeWindow({
      monitor: 'offline',
      routes: [residueRoute()],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922' })) }
    });
    const res = await sweep(mod, fake);
    t.assert(res.dropped === true && fake.rpcCalls.length === 0,
      'offline the local draft is still corrected (the part the user sees)');
    t.assert(fake.queued.length === 1 && fake.queued[0].kind === 'trip.save'
      && fake.queued[0].opts && fake.queued[0].opts.idempotencyKey === 'trip.save::active'
      && !fake.queued[0].payload[1].routeId,
      'and the upload is QUEUED with the designer\'s own idempotency key, so the two collapse: '
      + JSON.stringify(fake.queued.map((q) => q.kind)));
    t.assert(fake.cachePuts.length === 0, 'the online-only cache mirror is not touched while offline');

    // Signed out / no API at all: the local correction stands and the pass is
    // still recorded (there is no server copy to correct).
    const bare = makeWindow({
      api: false, outbox: false,
      routes: [residueRoute()],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922' })) }
    });
    const res2 = await sweep(mod, bare);
    t.assert(res2.dropped === true && res2.sync === 'none' && bare.marker() === '1',
      'with no API and no outbox the local repair still completes and is recorded');
  });

  // ─────────────────────────────────────────────────────────────────────
  // Dropping `routeId` MOVES THE CHECK-IN BUCKET: every reader derives it from
  // the route id (`RouteUiHelpers.activeRouteKey`), so a reconcile that dropped
  // the association without carrying the records would hide the user's own
  // check-ins — still on the device, under a key nothing asks for, with the trip
  // reading as if it had never moved.
  await tester.group('the sweep carries the trip\u2019s check-ins to the key it now reads', async (t) => {
    const OTHER = { wpId: 'other-1', routeKey: 'sr-somewhere-else', timestamp: 500, lat: 1, lon: 1 };
    const MINE = { wpId: 'wp1', routeKey: 'sr-1789642833922', timestamp: 1000, lat: MADRID.lat, lon: MADRID.lon };
    const fake = makeWindow({
      routes: [residueRoute()],
      storage: {
        [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922' })),
        td_wp_checkins: JSON.stringify([MINE, OTHER])
      }
    });
    const res = await sweep(mod, fake);
    t.assert(res.dropped === true && res.checkinsMoved === 1,
      'the sweep reports the record it carried: ' + JSON.stringify({ moved: res.checkinsMoved }));

    const stored = JSON.parse(fake.store.td_wp_checkins);
    t.assert(stored[0].routeKey === 'default' && stored[0].wpId === 'wp1',
      'the trip\u2019s own check-in moved to the key the cleaned draft answers: '
      + JSON.stringify(stored[0].routeKey));
    t.assert(stored[1].routeKey === 'sr-somewhere-else',
      'another trip\u2019s bucket is untouched (route-scoped storage still means what it meant)');
    const WC = loadCheckinsApi(fake.win.localStorage);
    t.assert(WC.loadCheckins(fake.win.localStorage, 'default').length === 1
      && WC.loadCheckins(fake.win.localStorage, 'sr-1789642833922').length === 0,
      'and the readers see the record again under the new bucket, with nothing left behind');

    // The other direction: agreeing with the association must not move anything.
    const kept = makeWindow({
      routes: [matchingRoute()],
      storage: {
        [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-match' })),
        td_wp_checkins: JSON.stringify([{ wpId: 'wp1', routeKey: 'sr-match', timestamp: 1000, lat: 1, lon: 1 }])
      }
    });
    const res2 = await sweep(mod, kept);
    t.assert(res2.dropped === false && res2.checkinsMoved === undefined,
      'a trip still on its route keeps its bucket exactly where it is');
    t.assert(JSON.parse(kept.store.td_wp_checkins)[0].routeKey === 'sr-match',
      'and its record was not touched');
  });

  // ─────────────────────────────────────────────────────────────────────
  // The INLINE half (user request 2026-09-21): a calculated route is DERIVED
  // from the trip's chain, so a stored draft edited past it still carries
  // geometry the trip is no longer on — and `resolveActiveRoute` reads that
  // record BEFORE the association and the itinerary, so it silently won the
  // chart.
  await tester.group('the sweep — drops an inline calculated route whose chain moved on', async (t) => {
    const fake = makeWindow({
      routes: [],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ route: residueInlineRoute() })) }
    });
    const res = await sweep(mod, fake);
    t.assert(res.repaired === true && res.inlineDropped === true && res.inlineReason === 'chain-differs',
      'the sweep reports the inline drop: ' + JSON.stringify({ inline: res.inlineDropped, why: res.inlineReason }));
    t.assert(res.inlineName === 'Old Calculated Ridge',
      'and names the record it dropped, so a caller can report what happened');
    t.assert(fake.draft() && !fake.draft().route,
      'the stored draft no longer carries the calculated record');
    t.assert(fake.draft() && fake.draft().destinationName === 'Toledo'
      && fake.draft().originLat === MADRID.lat,
      'nothing else about the trip was touched (its own chain is untouched — it is the truth)');
    t.assert(fake.inlineMarker() === '1' && fake.marker() === '1',
      'both halves recorded their verdict');

    // The payoff, read through the resolver every surface uses.
    const after = await resolvedRouteFor(mod, fake.draft());
    t.assert(after.source === 'itinerary'
      && Math.abs(after.waypoints[0].lat - MADRID.lat) < 0.001
      && Math.abs(after.waypoints[1].lat - TOLEDO.lat) < 0.001,
      'after the sweep the trip charts its OWN chain instead of the residue line (source '
      + after.source + ')');
    t.assert(after.routeFeature === null,
      'and the dropped record\'s geometry cannot come back through the resolver');

    // A residue inline record is NOT an association problem: the trip's
    // check-in bucket is keyed off `routeId`, which this half never touches.
    t.assert(res.dropped === false && res.checkinsMoved === undefined,
      'the association half stays quiet and no check-in bucket moves');
  });

  await tester.group('the sweep — a matching inline route is kept, and a library record is not this half\u2019s business', async (t) => {
    const ok = makeWindow({
      routes: [],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ route: matchingInlineRoute() })) }
    });
    const res = await sweep(mod, ok);
    t.assert(res.repaired === false && res.inlineDropped === false && res.inlineReason === 'matches-chain',
      'a calculated route that still describes the trip is left alone: ' + JSON.stringify(res.inlineReason));
    t.assert(ok.draft().route && ok.draft().route.routeFeature,
      'its geometry and its record survive intact (a routed track cannot be regenerated offline)');
    t.assert(ok.rpcCalls.length === 0 && ok.queued.length === 0,
      'and nothing was uploaded, because nothing changed');

    // A LIBRARY record on the draft is the association half's subject, never
    // this one — the two halves must not fight over the same field.
    const lib = makeWindow({
      routes: [residueRoute()],
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({
        routeId: 'sr-1789642833922',
        route: { id: 'sr-1789642833922', name: 'Waypoint 1 → Waypoint 2', waypoints: residueRoute().waypoints }
      })) }
    });
    const res2 = await sweep(mod, lib);
    t.assert(res2.inlineDropped === false,
      'a record carrying a library id is the association half\'s subject, not the inline half\'s');
  });

  await tester.group('fail-soft — every broken input leaves the app exactly as it was', async (t) => {
    const noDraft = makeWindow({ routes: [residueRoute()] });
    const a = await sweep(mod, noDraft);
    t.assert(a.ran === false && a.reason === 'no-draft' && noDraft.marker() === null,
      'no stored draft → nothing happens and no marker (a draft can still appear later)');

    const bad = makeWindow({ routes: [residueRoute()], storage: { [DRAFT_KEY]: '{not json' } });
    const b = await sweep(mod, bad);
    t.assert(b.ran === false && b.reason === 'malformed-draft' && bad.marker() === null,
      'a malformed draft is never guessed at, and never marked as done');

    const arr = makeWindow({ routes: [residueRoute()], storage: { [DRAFT_KEY]: '[1,2]' } });
    t.assert((await sweep(mod, arr)).reason === 'malformed-draft', 'an array is not a draft');

    const noStorage = { window: { localStorage: null } };
    const d = await sweep(mod, noStorage);
    t.assert(d.ran === false && d.reason === 'no-storage', 'a window without storage is a no-op, not a crash');

    const quota = makeWindow({
      routes: [residueRoute()], setItemThrows: true,
      storage: { [DRAFT_KEY]: JSON.stringify(tripDraft({ routeId: 'sr-1789642833922' })) }
    });
    const e = await sweep(mod, quota);
    t.assert(e.ran === false && e.reason === 'write-failed' && quota.marker() === null,
      'a failed write is reported and NOT marked as done (the next boot retries)');
  });

  // ─────────────────────────────────────────────────────────────────────
  // The shell wires it (the boot call is what makes this anything but a
  // module nobody runs) — pinned textually because it lives in the composed
  // shell, which no DOM test here can import.
  await tester.group('wiring — the shell bootstrap runs the pass BEFORE it mounts', (t) => {
    const shell = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'index-shell.html'), 'utf8');
    t.assert(/import\s*\{\s*reconcileTripRouteAssociation\s*\}\s*from\s*'\/js\/trip-route-reconcile\.mjs'/.test(shell),
      'index-shell.html imports the reconcile from its module block');
    const callIdx = shell.indexOf('reconcileTripRouteAssociation()');
    const mountIdx = shell.indexOf('return window.globalMountShell();');
    t.assert(callIdx > 0, 'and CALLS it (an unused import repairs nothing)');
    t.assert(callIdx > 0 && mountIdx > 0 && callIdx < mountIdx,
      'the call runs before globalMountShell(), so the first view to read the draft reads a cleaned one');
  });

  return tester.report();
}

runTests().then((ok) => process.exit(ok ? 0 : 1)).catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(2);
});
