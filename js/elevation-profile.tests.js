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
const { extractPoints, computeAscentDescent, sampleBars, computeSegments, remainingGainLoss, nextSteepSegment, avgAbsGrade, scrubberGeometry, buildScrubChart } = ElevationProfile;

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

group('extractPoints: falls back to waypoint elev for imported routes', (t) => {
  // Imported GPX/KML routes carry real elevation on waypoints ({ lat, lon,
  // elev }) but no ORS geometry z-values — the profile must still render.
  const route = {
    waypoints: [
      { lat: 1, lon: 2, elev: 100 },
      { lat: 3, lon: 4, elev: 250 },
      { lat: 5, lon: 6 },
      { lat: 7, lon: 8, elev: 480 }
    ]
  };
  const pts = extractPoints(route);
  assert(t, pts.length === 3, 'extracts the waypoints that carry elev');
  assert(t, pts[0].dist === 0 && pts[0].elev === 100, 'first waypoint elev');
  assert(t, pts[2].dist === 3 && pts[2].elev === 480, 'last waypoint elev (dist = index)');
  // Geometry z-values still win when present (denser ORS profile).
  const geom = {
    routeFeature: { geometry: { coordinates: [[-122.5, 47.6, 100], [-122.5, 47.61, 250]] } },
    waypoints: [{ lat: 1, lon: 2, elev: 999 }]
  };
  const gpts = extractPoints(geom);
  assert(t, gpts.length === 2 && gpts[0].elev === 100, 'geometry z-values take precedence');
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

// ── PR-TF.1: computeSegments ─────────────────────────────────────
group('computeSegments: grade from elev delta over uniform distance', (t) => {
  // 4 points → 3 segments over 3 km → 1 km each. 100→200 = +100 m over
  // 1 km = +10%.
  const pts = [100, 200, 100, 200].map((elev, dist) => ({ dist, elev }));
  const segs = computeSegments(pts, 3);
  assert(t, segs.length === 3, 'n-1 segments for n points');
  assert(t, Math.abs(segs[0].gradePct - 10) < 1e-9, 'ascent 100m/1km → +10% (got ' + segs[0].gradePct + ')');
  assert(t, Math.abs(segs[1].gradePct + 10) < 1e-9, 'descent 100m/1km → −10% (got ' + segs[1].gradePct + ')');
  assert(t, Math.abs(segs[0].distKm - 1) < 1e-9, 'segment distance is totalKm/(n-1)');
  assert(t, segs[0].fromIdx === 0 && segs[0].toIdx === 1, 'segment index bounds correct');
});

group('computeSegments: guards', (t) => {
  const pts = [{ dist: 0, elev: 100 }, { dist: 1, elev: 200 }];
  assert(t, computeSegments(null, 4).length === 0, 'null pts → []');
  assert(t, computeSegments([{ dist: 0, elev: 100 }], 4).length === 0, '< 2 pts → []');
  assert(t, computeSegments(pts, 0).length === 0, 'zero totalKm → []');
  assert(t, computeSegments(pts, null).length === 0, 'missing totalKm → []');
  assert(t, computeSegments(pts, -3).length === 0, 'negative totalKm → []');
});

// ── PR-TF.1: remainingGainLoss ───────────────────────────────────
group('remainingGainLoss: sums deltas after the cursor', (t) => {
  // 100 → 250 → 480 → 200 → 50 ; from index 1 (250): +230, −280, −150
  const pts = [100, 250, 480, 200, 50].map((elev, dist) => ({ dist, elev }));
  const r = remainingGainLoss(pts, 1);
  assert(t, r.up === 230, 'remaining up from idx 1 is +230 (got ' + r.up + ')');
  assert(t, r.down === 430, 'remaining down from idx 1 is 430 (got ' + r.down + ')');
  const r0 = remainingGainLoss(pts, 0);
  assert(t, r0.up === 380 && r0.down === 430, 'from start matches full ascent/descent');
  const rEnd = remainingGainLoss(pts, pts.length - 1);
  assert(t, rEnd.up === 0 && rEnd.down === 0, 'from the end → 0/0');
});

group('remainingGainLoss: clamps + guards', (t) => {
  const pts = [100, 250, 480, 200, 50].map((elev, dist) => ({ dist, elev }));
  const rNeg = remainingGainLoss(pts, -5);
  assert(t, rNeg.up === 380 && rNeg.down === 430, 'negative index clamps to start');
  const rOver = remainingGainLoss(pts, 99);
  assert(t, rOver.up === 0 && rOver.down === 0, 'overflow index clamps to end');
  const rNull = remainingGainLoss(null, 0);
  assert(t, rNull.up === 0 && rNull.down === 0, 'null pts → 0/0');
});

// ── PR-TF.1: nextSteepSegment ────────────────────────────────────
group('nextSteepSegment: first steep segment at/after the cursor', (t) => {
  // grades: +10%, +18%, −14%, +5%  (minGrade default 12)
  const segs = [
    { fromIdx: 0, gradePct: 10, distKm: 1 },
    { fromIdx: 1, gradePct: 18, distKm: 1 },
    { fromIdx: 2, gradePct: -14, distKm: 1 },
    { fromIdx: 3, gradePct: 5, distKm: 1 }
  ];
  const s0 = nextSteepSegment(segs, 0);
  assert(t, s0 && s0.fromIdx === 1, 'skips the sub-threshold first segment');
  const s1 = nextSteepSegment(segs, 2);
  assert(t, s1 && s1.fromIdx === 2, 'negative grade also counts as steep (abs)');
  const s2 = nextSteepSegment(segs, 3);
  assert(t, s2 === null, 'no steep segment ahead → null');
  const s3 = nextSteepSegment(segs, 0, 20);
  assert(t, s3 === null, 'custom minGrade 20 → nothing qualifies');
  assert(t, nextSteepSegment(null, 0) === null, 'null segments → null');
});

// ── PR-TF.1: avgAbsGrade + scrubberGeometry ──────────────────────
group('avgAbsGrade: mean of |grade|', (t) => {
  const segs = [{ gradePct: 10 }, { gradePct: -10 }, { gradePct: 20 }];
  assert(t, Math.abs(avgAbsGrade(segs) - (40 / 3)) < 1e-9, 'mean of absolute grades (got ' + avgAbsGrade(segs) + ')');
  assert(t, avgAbsGrade([]) === 0, 'empty → 0');
  assert(t, avgAbsGrade(null) === 0, 'null → 0');
});

group('scrubberGeometry: coordinate mapping + steep filter', (t) => {
  // 5 points over 4 km with a steep middle climb (120 m over 1 km = 12%+).
  const pts = [100, 120, 240, 220, 250].map((elev, dist) => ({ dist, elev }));
  const geo = scrubberGeometry(pts, 4, 300, 64);
  assert(t, typeof geo.xOf === 'function' && typeof geo.yOf === 'function', 'exposes xOf/yOf');
  assert(t, geo.xOf(0) === 5 && geo.xOf(pts.length - 1) === 295, 'x maps start→end across the padded width');
  const yStart = geo.yOf(0), yPeak = geo.yOf(2);
  assert(t, yPeak < yStart, 'higher elevation maps to a smaller y (svg y-down)');
  assert(t, geo.segments.length === 4, 'segments derived for all gaps');
  assert(t, Array.isArray(geo.steepSegments) && geo.steepSegments.length >= 1,
    'steep segment (120 m/km) flagged in steepSegments');
  assert(t, Math.abs(geo.steepSegments[0].gradePct - 12) < 1e-9,
    'grade math matches the hand-computed 12%');
  const geoNull = scrubberGeometry(null, 4, 300, 64);
  assert(t, geoNull.xOf === null && geoNull.segments.length === 0, 'null pts → inert geometry');
});

// ── PR-TF.1: buildScrubChart markup ──────────────────────────────
group('buildScrubChart: interactive chart markup', (t) => {
  // +160 m over 1 km = 16% grade → steep segment → spike band rendered.
  const pts = [100, 260, 100].map((elev, dist) => ({ dist, elev }));
  const html = buildScrubChart(pts, 2);
  assert(t, typeof html === 'string' && html.length > 0, 'returns markup');
  assert(t, html.indexOf('role="slider"') !== -1, 'chart is an ARIA slider');
  assert(t, html.indexOf('ep-scrub-line') !== -1 && html.indexOf('ep-scrub-dot') !== -1,
    'scrubber cursor group present');
  assert(t, html.indexOf('ep-spike-band') !== -1, 'spike band layer present');
  assert(t, html.indexOf('data-ep-remaining') !== -1 && html.indexOf('data-ep-spike') !== -1,
    'remaining + spike readout anchors present');
  let calledFallback = false;
  const flat = buildScrubChart(pts, 0, { fallback: () => { calledFallback = true; return 'FB'; } });
  assert(t, calledFallback && flat === 'FB', 'no totalKm → calls caller fallback');
  const empty = buildScrubChart(null, 2);
  assert(t, empty === '', 'null pts → empty string');
});

// ── PR-TF.1: attachScrubber initialKm (GPS cursor start) ─────────
function mockScrubChart() {
  const line = { setAttribute() {} };
  const dot = { setAttribute() {} };
  const kmEl = { textContent: '' };
  return {
    _attrs: {},
    addEventListener() {},
    removeEventListener() {},
    classList: { add() {}, remove() {} },
    setAttribute(k, v) { this._attrs[k] = v; },
    getBoundingClientRect: () => ({ left: 0, width: 300 }),
    querySelector(sel) {
      if (sel === '.ep-scrub-line') return line;
      if (sel === '.ep-scrub-dot') return dot;
      if (sel === '[data-ep-km]') return kmEl;
      return null;
    },
    line, dot, kmEl,
  };
}

group('attachScrubber: initialKm places the cursor at the live position', (t) => {
  // 5 points → 4 segments over 4 km; cursor is quantized to points.
  // initialKm 0.5 rounds to idx 1 → 1.0 km → 25%.
  const pts = [{ elev: 100 }, { elev: 150 }, { elev: 200 }, { elev: 180 }, { elev: 120 }];
  const chart = mockScrubChart();
  const detach = ElevationProfile.attachScrubber(chart, pts, 4, { initialKm: 0.5 });
  assert(t, chart._attrs['aria-valuenow'] === 25, 'cursor at nearest point 25% (0.5 km rounds to 1.0 km), got ' + chart._attrs['aria-valuenow']);
  assert(t, chart.kmEl.textContent === '1.0 km', 'km readout shows the cursor position, got ' + chart.kmEl.textContent);
  assert(t, typeof detach === 'function', 'detach returned');
  detach();

  // No initialKm → trailhead (0).
  const chart2 = mockScrubChart();
  ElevationProfile.attachScrubber(chart2, pts, 4, {});
  assert(t, chart2._attrs['aria-valuenow'] === 0, 'default starts at the trailhead');

  // Out-of-range initialKm clamps to the route end.
  const chart3 = mockScrubChart();
  ElevationProfile.attachScrubber(chart3, pts, 4, { initialKm: 99 });
  assert(t, chart3._attrs['aria-valuenow'] === 100, 'initialKm clamps to the route end');
});

// ── Exposure contract ────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof ElevationProfile.extractPoints === 'function', 'extractPoints exported');
  assert(t, typeof ElevationProfile.computeAscentDescent === 'function', 'computeAscentDescent exported');
  assert(t, typeof ElevationProfile.sampleBars === 'function', 'sampleBars exported');
  assert(t, typeof ElevationProfile.computeSegments === 'function', 'computeSegments exported');
  assert(t, typeof ElevationProfile.remainingGainLoss === 'function', 'remainingGainLoss exported');
  assert(t, typeof ElevationProfile.nextSteepSegment === 'function', 'nextSteepSegment exported');
  assert(t, typeof ElevationProfile.avgAbsGrade === 'function', 'avgAbsGrade exported');
  assert(t, typeof ElevationProfile.scrubberGeometry === 'function', 'scrubberGeometry exported');
  assert(t, typeof ElevationProfile.buildScrubChart === 'function', 'buildScrubChart exported');
  assert(t, typeof ElevationProfile.attachScrubber === 'function', 'attachScrubber exported');
  const src = fs.readFileSync(path.join(__dirname, 'elevation-profile.mjs'), 'utf8');
  assert(t, /window\.ElevationProfile\s*=/.test(src), 'attaches window.ElevationProfile');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
