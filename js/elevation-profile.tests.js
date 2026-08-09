/**
 * js/elevation-profile.tests.js — unit tests for the shared elevation helper.
 *
 * Covers:
 *   1. extractPoints — real z-values → { dist, elev } list; empty route,
 *      missing geometry, malformed coords → [] (never fabricated).
 *   2. computeAscentDescent — sums deltas; flat profile; < 2 points.
 *   3. sampleBars — even sampling, normalized 0..1, flat profile guard.
 *   4. Window exposure contract (GAS include-pipeline safe).
 *
 * Loading: the module is a plain `.mjs` IIFE that attaches
 * `window.ElevationProfile` (no ESM import/export). Node treats `.mjs` as
 * ESM, so `require()` won't run it — the tests load it through a vm
 * sandbox with a window stub, exactly like the app's GAS include-pipeline.
 *
 * Run: node js/elevation-profile.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadElevationProfile() {
  const src = fs.readFileSync(path.join(__dirname, 'elevation-profile.mjs'), 'utf8');
  const win = {};
  const sb = {
    console: console,
    window: win,
    // Give the module a CommonJS-ish surface so its export branch runs
    // (harmless here; the window attach is what we assert on).
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.ElevationProfile;
}

const ElevationProfile = loadElevationProfile();
const { extractPoints, computeAscentDescent, sampleBars } = ElevationProfile;

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => {
    if (cond) { passed++; }
    else { failed++; console.log('  ✗ ' + msg); }
  });
}
function assert(t, cond, msg) { t(cond, msg); }

// ── extractPoints ────────────────────────────────────────────────
group('extractPoints: pulls { dist, elev } from GeoJSON z-values', (t) => {
  const route = {
    routeFeature: {
      geometry: {
        coordinates: [
          [-122.5, 47.6, 100],
          [-122.5, 47.61, 250],
          [-122.5, 47.62, 480]
        ]
      }
    }
  };
  const pts = extractPoints(route);
  assert(t, pts.length === 3, 'extracts all 3 elevation points');
  assert(t, pts[0].dist === 0 && pts[0].elev === 100, 'first point dist/elev correct');
  assert(t, pts[2].dist === 2 && pts[2].elev === 480, 'last point dist/elev correct');
});

group('extractPoints: skips coords without numeric z', (t) => {
  const route = {
    routeFeature: { geometry: { coordinates: [
      [-122.5, 47.6, 100],
      [-122.5, 47.61],            // no z — skipped
      [-122.5, 47.62, 'bad'],     // non-numeric z — skipped
      [-122.5, 47.63, 200]
    ] } }
  };
  const pts = extractPoints(route);
  assert(t, pts.length === 2, 'only numeric-z coords extracted');
  assert(t, pts[0].elev === 100 && pts[1].elev === 200, 'correct points kept');
});

group('extractPoints: never fabricates (empty/missing/malformed)', (t) => {
  assert(t, Array.isArray(extractPoints(null)) && extractPoints(null).length === 0,
    'null route → []');
  assert(t, extractPoints({}).length === 0, 'route without routeFeature → []');
  assert(t, extractPoints({ routeFeature: {} }).length === 0, 'feature without geometry → []');
  assert(t, extractPoints({ routeFeature: { geometry: {} } }).length === 0,
    'geometry without coordinates → []');
  assert(t, extractPoints({ routeFeature: { geometry: { coordinates: 'nope' } } }).length === 0,
    'malformed coordinates → [] (no throw)');
});

// ── computeAscentDescent ─────────────────────────────────────────
group('computeAscentDescent: sums deltas', (t) => {
  // 100 → 250 (+150) → 480 (+230) → 200 (−280) → 50 (−150)
  const pts = [100, 250, 480, 200, 50].map((elev, dist) => ({ dist, elev }));
  const ad = computeAscentDescent(pts);
  assert(t, ad.ascent === 380, 'ascent sums positive deltas (got ' + ad.ascent + ')');
  assert(t, ad.descent === 430, 'descent sums negative deltas (got ' + ad.descent + ')');
});

group('computeAscentDescent: edge cases', (t) => {
  const flat = [{ dist: 0, elev: 100 }, { dist: 1, elev: 100 }];
  const adFlat = computeAscentDescent(flat);
  assert(t, adFlat.ascent === 0 && adFlat.descent === 0, 'flat profile → 0/0');
  const adSingle = computeAscentDescent([{ dist: 0, elev: 100 }]);
  assert(t, adSingle.ascent === 0 && adSingle.descent === 0, '< 2 points → 0/0');
  const adEmpty = computeAscentDescent([]);
  assert(t, adEmpty.ascent === 0 && adEmpty.descent === 0, 'empty → 0/0');
  const adNull = computeAscentDescent(null);
  assert(t, adNull.ascent === 0 && adNull.descent === 0, 'null → 0/0');
});

// ── sampleBars ───────────────────────────────────────────────────
group('sampleBars: even sampling normalized 0..1', (t) => {
  const pts = [100, 250, 480, 200, 50].map((elev, dist) => ({ dist, elev }));
  const bars = sampleBars(pts, 10);
  assert(t, bars.length === 10, '10 bars requested → 10 returned');
  let inRange = true, finite = true;
  for (let i = 0; i < bars.length; i++) {
    if (!(bars[i].norm >= 0 && bars[i].norm <= 1)) inRange = false;
    if (!Number.isFinite(bars[i].norm)) finite = false;
  }
  assert(t, inRange, 'all normalized heights within 0..1');
  assert(t, finite, 'no NaN/Infinity bars');
  // 50 is the trough → 0; 480 is the peak → 1 (some sampled index must hit them)
  const norms = bars.map((b) => b.norm);
  assert(t, Math.min.apply(null, norms) === 0, 'lowest bar normalizes to 0');
  assert(t, Math.max.apply(null, norms) === 1, 'highest bar normalizes to 1');
});

group('sampleBars: edge cases', (t) => {
  assert(t, sampleBars(null, 10).length === 0, 'null pts → []');
  assert(t, sampleBars([{ dist: 0, elev: 100 }], 10).length === 0, '< 2 pts → []');
  const flat = [{ dist: 0, elev: 100 }, { dist: 1, elev: 100 }];
  const flatBars = sampleBars(flat, 10);
  assert(t, flatBars.length === 10 && flatBars.every((b) => b.norm === 0),
    'flat profile → all bars 0 (range guard)');
});

// ── Exposure contract ────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof ElevationProfile.extractPoints === 'function', 'extractPoints exported');
  assert(t, typeof ElevationProfile.computeAscentDescent === 'function', 'computeAscentDescent exported');
  assert(t, typeof ElevationProfile.sampleBars === 'function', 'sampleBars exported');
  const src = fs.readFileSync(path.join(__dirname, 'elevation-profile.mjs'), 'utf8');
  assert(t, /window\.ElevationProfile\s*=/.test(src), 'attaches window.ElevationProfile');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
