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

function load() {
  const store = new Map();
  const sandbox = {
    window: {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    },
    Date,
    JSON,
    Math,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC.replace(/export\s*\{[^}]*\};?/, ''), sandbox, { filename: 'gps-trail.mjs' });
  return { GT: sandbox.window.GpsTrail, store };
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

// ── window bridge ─────────────────────────────────────────────────────
t('window.GpsTrail bridge exposes the full API', () => {
  assert.strictEqual(typeof GT.appendFix, 'function');
  assert.strictEqual(typeof GT.getFixes, 'function');
  assert.strictEqual(typeof GT.snapPointToRoute, 'function');
  assert.strictEqual(typeof GT.isOffTrail, 'function');
  assert.strictEqual(typeof GT.trailStats, 'function');
  assert.strictEqual(GT.STORAGE_KEY, 'td_gps_breadcrumbs');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
