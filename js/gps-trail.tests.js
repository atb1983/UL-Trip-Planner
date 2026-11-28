/**
 * js/gps-trail.tests.js — GpsTrail engine tests (PR-TF.2 slices 2–3).
 * Pure Node (distance math + storage). Run: node js/gps-trail.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'gps-trail.mjs'), 'utf8');

function load(extraWindow) {
  const store = new Map();
  const sandbox = {
    window: Object.assign({
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
      tdTripConfirmState: { startedAt: 1700000000000, tripState: 'active' },
    }, extraWindow || {}),
    Date,
    JSON,
    Math,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'gps-trail.mjs' });
  return { GT: sandbox.window.GpsTrail, store, sandbox };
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

const { GT, store } = load();

// ── Distance math ─────────────────────────────────────────────────────
t('haversineM matches known distances', () => {
  // 1° of latitude ≈ 111.32 km.
  const d = GT.haversineM({ lat: 40, lon: 0 }, { lat: 41, lon: 0 });
  assert.ok(d > 111000 && d < 112000, `got ${d}`);
  // Zero distance.
  assert.strictEqual(GT.haversineM({ lat: 1, lon: 1 }, { lat: 1, lon: 1 }), 0);
  assert.ok(isNaN(GT.haversineM({ lat: 1 }, null)));
});
t('distanceToSegmentM: perpendicular + endpoint cases', () => {
  // Segment along the equator 40°N from lon 0→0.02 (≈1.7km). A point 100m
  // north of the midpoint should be ≈100 m away.
  const a = { lat: 40, lon: 0 };
  const b = { lat: 40, lon: 0.02 };
  const mid = { lat: 40.001, lon: 0.01 };
  const d = GT.distanceToSegmentM(mid, a, b);
  assert.ok(d > 95 && d < 115, `got ${d}`);
  // Point beyond the segment end snaps to the endpoint (0.03° lon at 40°N
  // ≈ 0.03 × 85,285 m ≈ 2558 m).
  const far = { lat: 40, lon: 0.05 };
  const de = GT.distanceToSegmentM(far, a, b);
  assert.ok(de > 2500 && de < 2650, `endpoint distance got ${de}`);
  // On-segment → 0.
  assert.ok(GT.distanceToSegmentM({ lat: 40, lon: 0.005 }, a, b) < 1);
});

// ── Snapping ──────────────────────────────────────────────────────────
const ROUTE = [
  { lat: 40.0, lon: 0.0 },
  { lat: 40.0, lon: 0.02 },
  { lat: 40.01, lon: 0.02 },
];
t('snapPointToRoute snaps a near-route point onto the polyline', () => {
  const near = { lat: 40.0005, lon: 0.008 }; // ~55m north of the first leg
  const s = GT.snapPointToRoute(near, ROUTE, 100);
  assert.strictEqual(s.snapped, true);
  assert.strictEqual(s.segmentIndex, 0);
  assert.ok(s.distanceM > 40 && s.distanceM < 70, `dist ${s.distanceM}`);
  assert.ok(Math.abs(s.lon - 0.008) < 0.0001, 'snapped lon tracks the route');
});
t('snapPointToRoute keeps the raw point + snapped:false when beyond maxDistance', () => {
  const off = { lat: 40.02, lon: 0.008 }; // ~2.2km north — off-trail
  const s = GT.snapPointToRoute(off, ROUTE, 100);
  assert.strictEqual(s.snapped, false);
  assert.strictEqual(s.lat, 40.02, 'raw lat preserved');
  assert.ok(s.distanceM > 1000, 'clearly off the route');
});
t('snapPointToRoute handles short/empty routes and bad input', () => {
  const single = GT.snapPointToRoute({ lat: 1, lon: 1 }, [{ lat: 0, lon: 0 }], 100);
  assert.strictEqual(single.snapped, false);
  const none = GT.snapPointToRoute({ lat: 1, lon: 1 }, [], 100);
  assert.strictEqual(none.snapped, false);
  assert.strictEqual(GT.snapPointToRoute(null, ROUTE, 100).snapped, false);
});

// ── Off-trail ─────────────────────────────────────────────────────────
t('isOffTrail thresholds correctly', () => {
  const onRoute = { lat: 40.0001, lon: 0.005 };
  const offRoute = { lat: 40.02, lon: 0.005 };
  assert.strictEqual(GT.isOffTrail(onRoute, ROUTE, 100), false);
  assert.strictEqual(GT.isOffTrail(offRoute, ROUTE, 100), true);
  assert.strictEqual(GT.isOffTrail(offRoute, ROUTE, 5000), false, 'generous threshold');
  assert.strictEqual(GT.isOffTrail({ lat: 1, lon: 1 }, [], 100), false, 'no route → never off-trail');
});

// ── trailStats ────────────────────────────────────────────────────────
t('trailStats sums distance + deviation + on-route fraction', () => {
  const fixes = [
    { lat: 40.0, lon: 0.0 },
    { lat: 40.0, lon: 0.005 }, // ~556m
    { lat: 40.02, lon: 0.005 }, // off-route spike
  ];
  const stats = GT.trailStats(fixes, ROUTE, 100);
  assert.ok(stats.distanceM > 2500 && stats.distanceM < 2850, `distance ${stats.distanceM}`);
  assert.strictEqual(stats.offTrailFixes, 1);
  assert.ok(stats.onRouteFraction >= 0.66 && stats.onRouteFraction <= 0.67);
  assert.ok(stats.maxDeviationM > 1500, 'max deviation captures the spike');
  const noRoute = GT.trailStats(fixes, null, 100);
  assert.strictEqual(noRoute.maxDeviationM, null);
  assert.strictEqual(noRoute.offTrailFixes, 0);
});

// ── Storage ───────────────────────────────────────────────────────────
t('appendFix throttles noise (distance + time)', () => {
  GT.clearFixes();
  const T0 = 1_700_000_000_000;
  assert.strictEqual(GT.appendFix({ t: T0, lat: 40, lon: 0 }), 1);
  // Same spot 5s later → rejected by distance.
  assert.strictEqual(GT.appendFix({ t: T0 + 5000, lat: 40.000001, lon: 0.000001 }), 1);
  // ~56m away 12s later → accepted.
  assert.strictEqual(GT.appendFix({ t: T0 + 12_000, lat: 40.0005, lon: 0 }), 2);
  // <10s since last → rejected by time (even though moved).
  assert.strictEqual(GT.appendFix({ t: T0 + 15_000, lat: 40.002, lon: 0 }), 2);
  assert.strictEqual(GT.getFixes().length, 2);
});
t('appendFix caps the history and validates input', () => {
  GT.clearFixes();
  // Steps of ~111 m (0.001° lat) — clear of the 15 m throttle — so every
  // fix lands and the cap is what truncates.
  for (let i = 0; i < GT.MAX_FIXES + 20; i++) {
    GT.appendFix({ t: 1_700_000_000_000 + i * 60_000, lat: 40 + i * 0.001, lon: 0 });
  }
  assert.strictEqual(GT.getFixes().length, GT.MAX_FIXES);
  assert.strictEqual(GT.appendFix({ lat: 'x', lon: 0 }), 0);
  assert.strictEqual(GT.appendFix(null), 0);
});
t('getFixes tolerates malformed storage', () => {
  store.set('td_gps_breadcrumbs', '{nope');
  assert.strictEqual(GT.getFixes().length, 0);
  store.set('td_gps_breadcrumbs', JSON.stringify([{ t: 1, lat: 'x', lon: 2 }]));
  assert.strictEqual(GT.getFixes().length, 0);
});
t('clearFixes wipes the trail', () => {
  GT.clearFixes();
  assert.strictEqual(GT.getFixes().length, 0);
});

// ── routeDistanceM (PR-TF.4) ──────────────────────────────────────────
t('routeDistanceM is the nearest-segment distance', () => {
  const d = GT.routeDistanceM({ lat: 40.001, lon: 0.01 }, ROUTE);
  assert.ok(d > 95 && d < 115, `got ${d}`);
  assert.ok(GT.routeDistanceM({ lat: 40.02, lon: 0.005 }, ROUTE) > 1000, 'off-route point far');
  assert.ok(GT.routeDistanceM({ lat: 1, lon: 1 }, []) === Infinity, 'no route → Infinity');
  assert.ok(GT.routeDistanceM({ lat: 1, lon: 1 }, null) === Infinity);
});

// ── positionAlongRouteKm (PR-TF.1) ────────────────────────────────────
t('positionAlongRouteKm projects the newest fix onto the route', () => {
  // Fixes end on the second leg (~0.011° from trailhead ≈ 1.22 km along).
  const fixes = [
    { lat: 40.0, lon: 0.0 },
    { lat: 40.0, lon: 0.02 },
    { lat: 40.005, lon: 0.02 },
  ];
  const km = GT.positionAlongRouteKm(fixes, ROUTE);
  assert.ok(km != null, 'km computed');
  assert.ok(km > 2.2 && km < 2.8, `got ${km}`); // 1st leg ~1.70km + ~0.55km up leg 2
  assert.strictEqual(GT.positionAlongRouteKm([], ROUTE), null);
  assert.strictEqual(GT.positionAlongRouteKm(fixes, []), null);
  assert.strictEqual(GT.positionAlongRouteKm([{ lat: 'x', lon: 0 }], ROUTE), null);
});

// ── nearestRouteKm (PR-TF.4) ──────────────────────────────────────────
t('nearestRouteKm projects any point onto the route', () => {
  // Trailhead point → 0 km.
  const start = GT.nearestRouteKm({ lat: 40.0, lon: 0.0 }, ROUTE);
  assert.ok(start != null && start < 0.01, `trailhead → ~0 (got ${start})`);
  // Mid first leg (0.011/0.02 = 55% of ~1.70 km) ≈ 0.94 km along.
  const mid = GT.nearestRouteKm({ lat: 40.0, lon: 0.011 }, ROUTE);
  assert.ok(mid > 0.8 && mid < 1.1, `mid-leg projection (got ${mid})`);
  // Same result path as positionAlongRouteKm for the same point.
  const viaFixes = GT.positionAlongRouteKm([{ lat: 40.0, lon: 0.011 }], ROUTE);
  assert.strictEqual(viaFixes, mid, 'positionAlongRouteKm delegates to nearestRouteKm');
  // Guards.
  assert.strictEqual(GT.nearestRouteKm(null, ROUTE), null);
  assert.strictEqual(GT.nearestRouteKm({ lat: 1, lon: 1 }, []), null);
  assert.strictEqual(GT.nearestRouteKm({ lat: 'x', lon: 1 }, ROUTE), null);
});

// ── window bridge ─────────────────────────────────────────────────────
t('window.GpsTrail bridge exposes the full API', () => {
  assert.strictEqual(typeof GT.appendFix, 'function');
  assert.strictEqual(typeof GT.getFixes, 'function');
  assert.strictEqual(typeof GT.snapPointToRoute, 'function');
  assert.strictEqual(typeof GT.isOffTrail, 'function');
  assert.strictEqual(typeof GT.trailStats, 'function');
  assert.strictEqual(typeof GT.routeDistanceM, 'function');
  assert.strictEqual(typeof GT.nearestRouteKm, 'function');
  assert.strictEqual(typeof GT.positionAlongRouteKm, 'function');
  assert.strictEqual(typeof GT.buildTrackGpx, 'function');
  assert.strictEqual(typeof GT.exportTrackGpx, 'function');
  assert.strictEqual(GT.STORAGE_KEY, 'td_gps_breadcrumbs');
});

// ── Recorded-track GPX export ─────────────────────────────────────────
// The recorder could draw a trail but never export one. The document is built
// by the shared mapLeaflet builder (here a recorder stub) so a recorded track
// leaves the app in the same format as a planned route.
function loadForExport() {
  const gpxCalls = [];
  const files = [];
  const toasts = [];
  const env = load({
    globalT: (k, fb) => {
      const dict = {
        'panel.map.gpsTrailExportName': '{name} — rastro grabado',
        'panel.map.gpsTrailExportDefaultName': 'Rastro grabado',
      };
      return dict[k] || fb || k;
    },
    globalShowToast: (m, type) => toasts.push({ m, type }),
    mapLeaflet: {
      buildGpx: (o) => { gpxCalls.push(o); return '<gpx/>'; },
      downloadTextFile: (o) => { files.push(o); },
    },
  });
  env.GT.appendFix({ t: 1, lat: 40.0, lon: -3.0, accuracy: 5 });
  env.GT.appendFix({ t: 60000, lat: 40.02, lon: -3.02, accuracy: 6 });
  env.GT.appendFix({ t: 120000, lat: 40.04, lon: -3.04, accuracy: 4 });
  return Object.assign({ gpxCalls, files, toasts }, env);
}

t('buildTrackGpx: the stored fixes become a GPX <trk> (as a track, not waypoints)', () => {
  const { GT: g, gpxCalls } = loadForExport();
  assert.strictEqual(g.getFixes().length, 3, 'three fixes were recorded');
  assert.strictEqual(g.buildTrackGpx({ name: 'Ridge Walk' }), '<gpx/>');
  const opts = gpxCalls[0];
  assert.ok(Array.isArray(opts.track) && opts.track.length === 3, 'fixes are passed as the track');
  assert.strictEqual(opts.waypoints, undefined, 'never as waypoints (that would drop the geometry)');
  assert.strictEqual(opts.track[2].lat, 40.04, 'every fix reaches the track in order');
  assert.strictEqual(opts.name, 'Ridge Walk — rastro grabado',
    'the document names the trip and says it is the recording (localized via the dict)');
  assert.strictEqual(g.buildTrackGpx({ fixes: [] }), null, 'an explicit empty fix list builds no document');
  assert.strictEqual(g.buildTrackGpx({}), '<gpx/>', 'no name → the generic recorded-trail name');
  assert.strictEqual(gpxCalls[1].name, 'Rastro grabado', '...whose text comes from the dict');
});

t('exportTrackGpx: downloads the tracked GPX once, with an honest subject name', () => {
  const { GT: g, files, toasts } = loadForExport();
  assert.strictEqual(g.exportTrackGpx({ name: 'Ridge Walk' }), true, 'the export reports success');
  assert.strictEqual(files.length, 1, 'exactly one download');
  assert.strictEqual(files[0].filename, 'ridge-walk-recorded.gpx', 'named after the trip, slugged');
  assert.strictEqual(files[0].text, '<gpx/>', '...carrying the built document');
  assert.strictEqual(toasts.length, 1, 'exactly one toast');
  assert.strictEqual(toasts[0].type, 'success', '...a success toast');
});

t('exportTrackGpx: nothing recorded is refused, never written as an empty file', () => {
  const { GT: g, files, toasts } = loadForExport();
  g.clearFixes();
  assert.strictEqual(g.buildTrackGpx({ name: 'X' }), null, 'no fixes → no document');
  assert.strictEqual(g.exportTrackGpx({ name: 'X' }), false, '...and the export refuses');
  assert.strictEqual(files.length, 0, '...with no download attempted');
  assert.strictEqual(toasts.length, 1, '...one honest toast');
  assert.strictEqual(toasts[0].type, 'warn', '...a warning, not a fake success');
});

t('exportTrackGpx: no map builder is a no-op, and a long trail is capped', () => {
  const bare = load();
  bare.GT.appendFix({ t: 1, lat: 40.0, lon: -3.0 });
  assert.strictEqual(bare.GT.buildTrackGpx({ name: 'X' }), null, 'no mapLeaflet → no document');
  assert.strictEqual(bare.GT.exportTrackGpx({ name: 'X' }), false, '...and the export refuses (no crash)');

  const many = loadForExport();
  const total = many.GT.MAX_EXPORT_FIXES + 25;
  many.store.set('td_gps_breadcrumbs', JSON.stringify(
    Array.from({ length: total }, (_, n) => ({ t: n, lat: 40 + n / 10000, lon: -3 }))
  ));
  many.GT.buildTrackGpx({ name: 'Long' });
  const capped = many.gpxCalls[many.gpxCalls.length - 1].track;
  assert.strictEqual(capped.length, many.GT.MAX_EXPORT_FIXES, 'a long trail is capped');
  assert.strictEqual(capped[capped.length - 1].lat, 40 + (total - 1) / 10000,
    '...keeping the NEWEST fixes (the end of the walk)');
});

// ── current pace (the GPS popover's headline number) ────────────────────
t('currentPaceKph: the walker own hop rate, in km/h', () => {
  const g = load();
  const now = 1700000600000;
  // ~5 km/h: 83 m every minute for four minutes (~333 m).
  const fixes = [];
  for (let i = 0; i < 5; i++) {
    fixes.push({ t: now - (4 - i) * 60000, lat: 40 + i * 0.00075, lon: -3 });
  }
  g.store.set('td_gps_breadcrumbs', JSON.stringify({ tripKey: '1700000000000', fixes }));
  const kph = g.GT.currentPaceKph({ nowMs: now });
  assert.ok(kph > 4.5 && kph < 5.6, 'a walking trail measures ~5 km/h (got ' + kph + ')');
});

t('currentPaceKph: standing still is zero, not a frozen number', () => {
  const g = load();
  const now = 1700000600000;
  const fixes = [];
  for (let i = 0; i < 5; i++) {
    fixes.push({ t: now - (4 - i) * 60000, lat: 40 + (i % 2) * 0.00004, lon: -3 });
  }
  g.store.set('td_gps_breadcrumbs', JSON.stringify({ tripKey: '1700000000000', fixes }));
  assert.strictEqual(g.GT.currentPaceKph({ nowMs: now }), 0, 'phone noise is not a pace');
});

t('currentPaceKph: unknown without a trail', () => {
  const g = load();
  g.store.set('td_gps_breadcrumbs', JSON.stringify({ tripKey: '1700000000000', fixes: [{ t: 1, lat: 40, lon: -3 }] }));
  assert.strictEqual(g.GT.currentPaceKph({ nowMs: 2 }), null);
});

t('currentPaceKph: a quiet window falls back to the last hops', () => {
  const g = load();
  const now = 1700000600000;
  // The last fixes are an hour old (a break in a tunnel): the window is empty,
  // so the pace is whatever those hops measured — never a fabricated zero.
  const fixes = [
    { t: now - 3600000 - 120000, lat: 40, lon: -3 },
    { t: now - 3600000, lat: 40.00075, lon: -3 },
  ];
  g.store.set('td_gps_breadcrumbs', JSON.stringify({ tripKey: '1700000000000', fixes }));
  const kph = g.GT.currentPaceKph({ nowMs: now });
  // 83 m in 2 minutes ≈ 2.5 km/h — the hop rate those fixes actually measured.
  assert.ok(kph > 2.4 && kph < 2.6, 'the last two fixes still state their own rate (got ' + kph + ')');
});

// ── Which trip is being recorded (user report 2026-11-28) ────────────────────
// The recorder, the map's walked line and the footer GPS popover all depend on
// this key. It used to come from `window.tdTripConfirmState` alone, which
// nothing in the app published, so no trip was ever "active": appendFix refused
// every fix and the popover sat on "—" for pace and recorded distance while the
// phone was walking.
t('readTripConfirmState: the live window view wins, the persisted copy is the fallback', () => {
  const g = load();
  g.store.set('td_active_trip_confirm_state', JSON.stringify({ startedAt: 999, tripState: 'active' }));
  assert.strictEqual(g.GT.readTripConfirmState().startedAt, 1700000000000,
    'the live window view is preferred when it exists');
  const bare = load({ tdTripConfirmState: undefined });
  bare.store.set('td_active_trip_confirm_state', JSON.stringify({ startedAt: 1700000123000, tripState: 'active' }));
  assert.strictEqual(bare.GT.readTripConfirmState().startedAt, 1700000123000,
    'without the window view, the trip comes from the persisted confirmation state');
  const none = load({ tdTripConfirmState: undefined });
  assert.strictEqual(none.GT.readTripConfirmState(), null, 'no trip anywhere is no trip');
  assert.strictEqual(none.GT.getActiveTripKey(), '', 'and no key to record against');
});

t('appendFix: a persisted trip alone is enough to record — and to measure pace', () => {
  const bare = load({ tdTripConfirmState: undefined });
  bare.store.set('td_active_trip_confirm_state', JSON.stringify({ startedAt: 1700000000000, tripState: 'active' }));
  const t0 = 1700000100000;
  assert.strictEqual(bare.GT.appendFix({ t: t0, lat: 40.0, lon: -3.0 }), 1, 'the first fix is stored');
  bare.GT.appendFix({ t: t0 + 120000, lat: 40.001, lon: -3.0 }); // ≈111 m in 2 min
  const fixes = bare.GT.getFixes();
  assert.strictEqual(fixes.length, 2, 'the walk is on record (got ' + fixes.length + ' fixes)');
  const kph = bare.GT.currentPaceKph({ nowMs: t0 + 120000 });
  assert.ok(kph > 3.2 && kph < 3.5, 'and it states the measured pace (got ' + kph + ' km/h)');
});

t('no trip: a live map still records the walk, under ONE session key', () => {
  const g = load({ tdTripConfirmState: undefined });
  assert.strictEqual(g.GT.getActiveTripKey(), '', 'no trip means no trip key');
  const t0 = 1700000000000;
  assert.strictEqual(g.GT.appendFix({ t: t0, lat: 40.0, lon: -3.0 }), 1,
    'a connected GPS outside a trip is recorded (the map has a walk to draw)');
  g.GT.appendFix({ t: t0 + 60000, lat: 40.0005, lon: -3.0 });
  assert.strictEqual(g.GT.getFixes().length, 2, 'the trail survives for the map to paint');
  assert.ok(/^session-/.test(String(g.store.get('td_gps_session_key'))),
    'scoped to a session, never to a phantom trip');
  // A trip taking over still starts a CLEAN trail (user request: discard or
  // create a new trip and the previous walk is gone).
  g.store.set('td_trip_x', '1');
  g.store.set('td_active_trip_confirm_state', JSON.stringify({ startedAt: 1700000500000, tripState: 'active' }));
  g.GT.syncTrip();
  assert.strictEqual(g.GT.getFixes().length, 0, 'the trip begins with an empty trail');
  assert.strictEqual(g.store.get('td_gps_session_key'), undefined,
    'and the next non-trip stretch opens a NEW session');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
