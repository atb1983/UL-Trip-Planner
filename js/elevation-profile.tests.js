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

function loadElevationProfile(extraWindow) {
  const src = fs.readFileSync(path.join(__dirname, 'elevation-profile.mjs'), 'utf8');
  const win = Object.assign({}, extraWindow || {});
  const sb = {
    console: console,
    window: win,
    // Give the module a CommonJS-ish surface so its export branch runs
    // (harmless here; the window attach is what we assert on).
    module: { exports: {} },
  };
  vm.createContext(sb);
  // The stop marks consume the SHARED resolver (RouteUiHelpers.
  // routeStopPositions) — load the real module into the same sandbox, so these
  // tests assert the chart against the map's own answer instead of a stub of
  // it. `.mjs` in plain Node is ESM; the module has no imports, only the
  // `export` keyword, so strip it and run as a script (same loader as
  // js/route-ui-helpers.tests.js).
  const helpers = fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8');
  vm.runInContext(helpers.replace(/^export /gm, ''), sb);
  vm.runInContext(src, sb);
  return win.ElevationProfile;
}

/** The shared resolver the chart must agree with (the map pins' own rule). */
const sharedResolver = (() => {
  const win = {};
  const sb = { console: console, window: win, module: { exports: {} } };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8').replace(/^export /gm, ''), sb);
  return win.RouteUiHelpers;
})();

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

// ── Stops ON the profile (user request: identify the stop at a point) ────
// The route's stops are placed by the router's own `way_points` indices when
// they line up, by nearest-vertex projection of the stop onto the geometry
// otherwise, and by the stop's own profile sample when the route has no
// geometry at all (an imported track). A stop that cannot be placed is dropped.
group('stopsAlongRoute: geometry stops sit where the map says they do', (t) => {
  // 5 geometry vertices, distance 4 km → 1 km per segment.
  const geometry = { type: 'LineString', coordinates: [
    [-3.00, 40.00, 1000], [-3.01, 40.01, 1100], [-3.02, 40.02, 1200],
    [-3.03, 40.03, 1150], [-3.04, 40.04, 900],
  ] };
  const route = {
    distance: 4,
    routeFeature: { type: 'Feature', geometry: geometry, properties: { way_points: [0, 2, 4] } },
    waypoints: [
      { lat: 40.00, lon: -3.00, name: 'Trailhead' },
      { lat: 40.02, lon: -3.02, name: 'Camp' },
      { lat: 40.04, lon: -3.04, name: 'Summit' },
    ],
  };
  const pts = extractPoints(route);
  const stops = ElevationProfile.stopsAlongRoute(route, pts, route.distance);
  assert(t, stops.length === 3, 'every located stop is placed (got ' + stops.length + ')');
  assert(t, stops[0].frac === 0 && Math.abs(stops[1].frac - 0.5) < 1e-9 && stops[2].frac === 1,
    'the router\u2019s own way_points indices decide the position '
    + '(got ' + stops.map((s) => s.frac).join(',') + ')');
  assert(t, stops[1].km === 2 && stops[1].name === 'Camp',
    'each stop carries its km along the route and its own name');
  assert(t, stops[1].elev === 1200, 'and the elevation of the profile point under it');

  // Without way_points the stop is projected onto the nearest vertex — same
  // answer for a stop that sits on the line, and never a fabricated position.
  const projected = ElevationProfile.stopsAlongRoute(
    Object.assign({}, route, { routeFeature: { type: 'Feature', geometry: geometry, properties: {} } }),
    pts, route.distance);
  assert(t, projected.length === 3 && Math.abs(projected[2].frac - 1) < 1e-9,
    'projection resolves the same stop positions without the router indices');

  // A route whose profile comes from WAYPOINT elevations (an imported track):
  // a stop is located by its own sample, and one with no sample is dropped.
  const imported = {
    distance: 6,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', elev: 900 },
      { lat: 40.1, lon: -3.1, name: 'No elevation here' },
      { lat: 40.2, lon: -3.2, name: 'Camp', elev: 1400 },
    ],
  };
  const importedPts = extractPoints(imported);
  const importedStops = ElevationProfile.stopsAlongRoute(imported, importedPts, imported.distance);
  assert(t, importedPts.length === 2, 'precondition: the profile has the two elevated waypoints');
  assert(t, importedStops.length === 2
    && importedStops[0].frac === 0 && importedStops[1].frac === 1,
    'a geometry-less route places stops by their own profile sample '
    + '(got ' + importedStops.map((s) => s.name).join(',') + ')');
  assert(t, importedStops[1].km === 6 && importedStops[1].elev === 1400,
    'and reads its km + elevation from the same sample');

  // Guards: nothing to place, nothing to place it on, no distance.
  assert(t, ElevationProfile.stopsAlongRoute(null, pts, 4).length === 0, 'no route → []');
  assert(t, ElevationProfile.stopsAlongRoute(route, [], 4).length === 0, 'no profile → []');
  assert(t, ElevationProfile.stopsAlongRoute(
    { waypoints: [{ name: 'no coords' }] }, pts, 4).length === 0,
  'stops with no coordinates are not placed');
  const noKm = ElevationProfile.stopsAlongRoute(route, pts, 0);
  assert(t, noKm.length === 3 && noKm[0].km === null,
    'without a route distance the positions stay, the km readout does not fabricate');

  // ── Agreement with the MAP (the point of this contract) ────────────────
  // "Where does this stop sit" is RouteUiHelpers.routeStopPositions' answer —
  // the same call the Map panel's details page and the designer's mini-map
  // make. The chart may only convert that answer into a chart fraction, so for
  // every located stop the vertex its mark lands on IS the vertex the pins use.
  const placedByMap = sharedResolver.routeStopPositions(route, route.waypoints);
  assert(t, placedByMap.length === stops.length,
    'both surfaces place the same number of stops (got ' + placedByMap.length + ' vs ' + stops.length + ')');
  for (let i = 0; i < placedByMap.length; i++) {
    const vertex = geometry.coordinates[placedByMap[i].geoIndex];
    const chartIdx = Math.round(stops[i].frac * (pts.length - 1));
    assert(t, placedByMap[i].geoIndex >= 0 && chartIdx === placedByMap[i].geoIndex,
      'stop ' + i + ': the chart marks the vertex the map pins ('
        + placedByMap[i].geoIndex + ' vs ' + chartIdx + ')');
    assert(t, pts[chartIdx].dist === placedByMap[i].geoIndex,
      'stop ' + i + ': and the profile sample under the mark carries that ordinal');
    assert(t, vertex && vertex[1] === placedByMap[i].lat && vertex[0] === placedByMap[i].lon,
      'stop ' + i + ': the marked vertex is the coordinate the pin uses');
  }

  // A PARTIAL router list is refused by the shared resolver (never attributed
  // to the wrong vertex) and the chart must follow that refusal, not re-derive
  // its own answer: both project onto the same vertex.
  const mismatchedWp = [0, 4]; // three located stops → refuses the list
  const mismatchedRoute = Object.assign({}, route, {
    routeFeature: { type: 'Feature', geometry: geometry, properties: { way_points: mismatchedWp } },
  });
  const mismatchedPlaced = sharedResolver.routeStopPositions(mismatchedRoute, mismatchedRoute.waypoints);
  const mismatchedStops = ElevationProfile.stopsAlongRoute(mismatchedRoute, pts, route.distance);
  assert(t, mismatchedPlaced.length === 3 && mismatchedStops.length === 3,
    'a partial way_points list still places all three stops (via projection)');
  assert(t, mismatchedStops[1].frac === stops[1].frac
    && mismatchedPlaced[1].geoIndex === 2,
    'and the chart lands on the SAME projected vertex the map does (got '
      + mismatchedStops[1].frac + ' vs ' + stops[1].frac + ')');

  // No shared resolver loaded (a partial boot) → no marks. Never a private
  // second implementation of the projection rule.
  const bare = (() => {
    const src = fs.readFileSync(path.join(__dirname, 'elevation-profile.mjs'), 'utf8');
    const win = {};
    const sb = { console: console, window: win, module: { exports: {} } };
    vm.createContext(sb);
    vm.runInContext(src, sb); // no RouteUiHelpers in this window
    return win.ElevationProfile;
  })();
  assert(t, bare.stopsAlongRoute(route, pts, route.distance).length === 0,
    'without RouteUiHelpers the chart marks no stops (no private fallback)');
  assert(t, typeof ElevationProfile.nearestVertexIndex === 'undefined',
    'the private projection copy is gone (one rule, in route-ui-helpers.mjs)');
});

group('nearestStop: only the stop you are actually on', (t) => {
  const stops = [{ name: 'A', frac: 0 }, { name: 'B', frac: 0.5 }, { name: 'C', frac: 1 }];
  assert(t, (ElevationProfile.nearestStop(stops, 0.505) || {}).name === 'B',
    'a cursor on a stop resolves it');
  assert(t, ElevationProfile.nearestStop(stops, 0.25) === null,
    'a cursor between stops resolves nothing (never guesses)');
  assert(t, ElevationProfile.nearestStop(stops, 0.25, 0.3) !== null,
    'the tolerance is the caller\u2019s to widen');
  assert(t, ElevationProfile.nearestStop([], 0.5) === null
    && ElevationProfile.nearestStop(null, 0.5) === null,
  'no stops → null');
});

group('buildScrubChart: numbered stop marks + a readable legend', (t) => {
  const route = {
    distance: 4,
    routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [
      [-3.00, 40.00, 1000], [-3.01, 40.01, 1100], [-3.02, 40.02, 1200],
      [-3.03, 40.03, 1150], [-3.04, 40.04, 900],
    ] }, properties: { way_points: [0, 4] } },
    waypoints: [{ lat: 40.00, lon: -3.00, name: 'Trail< head' }, { lat: 40.04, lon: -3.04, name: 'Summit' }],
  };
  const pts = extractPoints(route);
  const stops = ElevationProfile.stopsAlongRoute(route, pts, route.distance);
  const html = buildScrubChart(pts, route.distance, { width: 300, height: 64, stops: stops });
  assert(t, (html.match(/class="ep-stop-mark"/g) || []).length === 2,
    'one SVG mark per stop (got ' + ((html.match(/class="ep-stop-mark"/g) || []).length) + ')');
  assert(t, /class="ep-stop-tick" x1="5.0"/.test(html)
    && (html.match(/class="ep-stop-dot"/g) || []).length === 2,
  'each mark drops a tick from the curve point and dots the curve');
  assert(t, html.indexOf('<title>1 · Trail&lt; head · 0.0 km · 1000 m</title>') !== -1,
    'the mark names itself on hover (escaped, numbered, with km + elevation)');
  assert(t, html.indexOf('<ol class="ep-stop-list" aria-label="Stops">') !== -1
    && html.indexOf('class="ep-stop-num"') !== -1
    && html.indexOf('>Trail&lt; head<') !== -1,
  'and the legend is a real list carrying the stop names');
  assert(t, html.indexOf('class="ep-stop-meta">0.0 km · 1000 m<') !== -1,
    'the legend item carries its position and elevation');

  // Caller-supplied formatters + label (the widgets pass the app's units).
  const custom = buildScrubChart(pts, route.distance, {
    stops: stops, stopsLabel: 'Paradas', formatElev: (m) => Math.round(m) + ' ft',
  });
  assert(t, custom.indexOf('aria-label="Paradas"') !== -1 && custom.indexOf('1000 ft') !== -1,
    'the label and the elevation formatter are the caller\u2019s');

  // No stops (or a plain sparkline fallback) → not a single marker.
  const bare = buildScrubChart(pts, route.distance, {});
  assert(t, bare.indexOf('ep-stop-mark') === -1 && bare.indexOf('ep-stop-list') === -1,
    'a route with no placeable stops renders no markers at all');
  assert(t, buildScrubChart(pts, 0, { stops: stops }).indexOf('ep-stop-mark') === -1,
    'the no-distance fallback path stays a fallback (no half-drawn markers)');
});

// ── The chart reads as a curve, and opens full size on a tap ──────
group('smoothPath: a monotone curve through every sample', (t) => {
  const smoothPath = ElevationProfile.smoothPath;
  const p = smoothPath([0, 10, 20], [50, 10, 50]);
  assert(t, p.indexOf('C') !== -1 && p.indexOf('M0.0,50.0') === 0,
    'bezier segments starting at the first sample (got ' + p.slice(0, 40) + ')');
  assert(t, p.indexOf('L') === -1, 'no straight segments are left in a three-point profile');
  assert(t, smoothPath([0], [10]) === 'M0.0,10.0', 'one sample is a move, not a crash');
  assert(t, smoothPath([0, 5], [1, 2]) === 'M0.0,1.0L5.0,2.0', 'two samples stay a line');
  assert(t, smoothPath(null, null) === '', 'no samples → empty path');
});

group('buildProfileDetail: the full profile carries a legend and its numbers', (t) => {
  const pts = [{ dist: 0, elev: 1000 }, { dist: 1, elev: 1300 }, { dist: 2, elev: 1100 }, { dist: 3, elev: 900 }];
  const html = ElevationProfile.buildProfileDetail(pts, 6);
  assert(t, html.indexOf('ep-dt-line') !== -1 && html.indexOf('ep-dt-area') !== -1, 'draws the series');
  assert(t, html.indexOf('ep-dt-grid') !== -1 && html.indexOf('ep-dt-axis') !== -1,
    'with a labelled grid');
  assert(t, html.indexOf('class="ep-dt-legend"') !== -1
    && html.indexOf('Elevation') !== -1 && html.indexOf('Steep pitch') !== -1
    && html.indexOf('High point') !== -1 && html.indexOf('Low point') !== -1,
  'and a legend entry for every mark it draws');
  assert(t, html.indexOf('ep-dt-band') !== -1, 'the 12%+ climb is banded like the card\u2019s');
  assert(t, html.indexOf('ep-dt-stat') !== -1 && html.indexOf('6.0 km') !== -1, 'states the distance');
  assert(t, html.indexOf('0.0 km') !== -1, 'with an x axis in km');
  assert(t, html.indexOf('1300 m') !== -1 && html.indexOf('900 m') !== -1, 'and the high and low points');
  assert(t, html.indexOf('15%') !== -1, 'the steepest pitch is a grade, not a guess');
  assert(t, ElevationProfile.buildProfileDetail([{ elev: 1 }], 3) === '',
    'one sample is not a profile → no dialog body');

  // A phone gets a NARROW drawing, not the desktop one scaled down: the axis
  // text is in viewBox units, so 720 units rendered into ~300px would draw
  // 9-unit labels at ~4px. Fewer x ticks keep the larger labels apart.
  const narrow = ElevationProfile.buildProfileDetail(pts, 6, { narrow: true });
  assert(t, narrow.indexOf('data-ep-w="380"') !== -1
    && narrow.indexOf('data-ep-plot="46 12 14 26"') !== -1,
  'the narrow dialog carries its own geometry for the scrubber');
  assert(t, narrow.indexOf('ep-dt--narrow') !== -1, 'and says it is the narrow build');
  const axisCount = (s) => (s.match(/<text class="ep-dt-axis"/g) || []).length;
  assert(t, axisCount(narrow) === 8 && axisCount(html) === 10,
    'the narrow build drops two x ticks instead of overlapping them (got '
      + axisCount(narrow) + ' vs ' + axisCount(html) + ')');
});

group('buildProfileDetail: the dialog chart is a scrubber with a km/elevation readout', (t) => {
  const pts = [{ dist: 0, elev: 1000 }, { dist: 1, elev: 1300 }, { dist: 2, elev: 900 }];
  const html = ElevationProfile.buildProfileDetail(pts, 6);
  assert(t, html.indexOf('role="slider"') !== -1 && html.indexOf('tabindex="0"') !== -1,
    'the dialog chart is a focusable slider, not a picture');
  assert(t, html.indexOf('data-ep-w="720"') !== -1 && html.indexOf('data-ep-plot="54 16 18 30"') !== -1,
    'the plot bounds the scrubber maps through travel with the markup');
  assert(t, html.indexOf('ep-dt-cursor-line') !== -1 && html.indexOf('ep-dt-cursor-dot') !== -1,
    'with a cursor line and dot on the curve');
  assert(t, html.indexOf('data-ep-dt-km') !== -1 && html.indexOf('data-ep-dt-elev') !== -1,
    'and the readout spans each drag updates');
  assert(t, html.indexOf('Drag across the profile') !== -1,
    'the hint says the chart can be scrubbed');
  assert(t, html.indexOf('aria-valuetext="0.0 km, 1000 m"') !== -1,
    'it opens at the trailhead with its distance and elevation already stated');
});

group('buildProfileDetail: the per-km gradient strip makes the climbs readable', (t) => {
  // 4 km evenly sampled: +10% over 0–1, flat 1–2, +20% over 2–3, −20% over 3–4.
  const pts = [
    { elev: 1000 }, { elev: 1100 }, { elev: 1100 }, { elev: 1300 }, { elev: 1100 }
  ];
  const html = ElevationProfile.buildProfileDetail(pts, 4);
  assert(t, html.indexOf('aria-label="Gradient per km"') !== -1, 'the strip is a labelled group');
  const cells = html.match(/class="ep-dt-grad-cell[^"]*"/g) || [];
  assert(t, cells.length === 4, 'one cell per kilometre (got ' + cells.length + ')');
  assert(t, /aria-label="0\u20131 km \u00b7 10% climb"/.test(html),
    'a climb names its range and grade');
  assert(t, /aria-label="1\u20132 km \u00b7 flat"/.test(html), 'a level kilometre says so');
  assert(t, /aria-label="2\u20133 km \u00b7 20% climb"/.test(html), 'the 20% kilometre is labelled');
  assert(t, /aria-label="3\u20134 km \u00b7 20% descent"/.test(html), 'and the downhill one is a descent');
  assert(t, html.indexOf('is-steep') !== -1, 'the 12%+ cells are marked steep, like the bands');
  assert(t, html.indexOf('is-climb') !== -1 && html.indexOf('is-descend') !== -1 && html.indexOf('is-flat') !== -1,
    'climb, descent and flat each carry their own class (colour is not the only channel)');
  assert(t, html.indexOf('--ep-grad-h:100%') !== -1, 'the steepest kilometre fills the strip');
  // The emitted <style> names every class, so assert on the MARKUP, not on the
  // stylesheet: a cell count that also counted CSS rules would pass a strip
  // that never rendered.
  const noDistance = ElevationProfile.buildProfileDetail(pts, 0);
  assert(t, (noDistance.match(/class="ep-dt-grad"/g) || []).length === 0,
    'no distance → no strip (nothing is invented)');

  // A long route groups kilometres so the cells stay readable.
  const longCells = (ElevationProfile.buildProfileDetail(pts, 40).match(/class="ep-dt-grad-cell/g) || []).length;
  assert(t, longCells > 0 && longCells <= 24, 'a 40 km route groups its kilometres (got ' + longCells + ' cells)');
});

group('attachProfileScrubber: the drag maps through the dialog\u2019s own plot area', (t) => {
  const handlers = {};
  const attrs = {};
  const kmEl = { textContent: '' };
  const elevEl = { textContent: '' };
  const tip = { style: {}, classList: { add() {}, remove() {} } };
  const line = { setAttribute(k, v) { attrs['line.' + k] = v; } };
  const dot = { setAttribute(k, v) { attrs['dot.' + k] = v; } };
  const chart = {
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    removeEventListener() {},
    classList: { add() {}, remove() {} },
    setAttribute(k, v) { attrs[k] = v; },
    getAttribute(k) {
      if (k === 'data-ep-w') return '720';
      if (k === 'data-ep-h') return '260';
      if (k === 'data-ep-plot') return '54 16 18 30';
      return null;
    },
    getBoundingClientRect: () => ({ left: 0, width: 720 }),
    querySelector(sel) {
      if (sel === '.ep-dt-cursor-line') return line;
      if (sel === '.ep-dt-cursor-dot') return dot;
      if (sel === '.ep-dt-tip') return tip;
      if (sel === '[data-ep-dt-km]') return kmEl;
      if (sel === '[data-ep-dt-elev]') return elevEl;
      return null;
    },
  };
  const pts = [{ elev: 1000 }, { elev: 1400 }, { elev: 1200 }];
  ElevationProfile.attachProfileScrubber(chart, pts, 6, {});
  const fire = (type, evt) => (handlers[type] || []).forEach((fn) => fn(evt));

  // The plot runs from x=54 to x=704, so its midpoint is 379 — mapping over the
  // chart's whole width would put the midpoint at 360 and read 2.8 km.
  fire('pointerdown', { clientX: 379, preventDefault() {} });
  assert(t, kmEl.textContent === '3.0 km',
    'the midpoint of the plot is half the distance (got ' + kmEl.textContent + ')');
  assert(t, elevEl.textContent === ' · 1400 m',
    'with the elevation under the cursor (got ' + elevEl.textContent + ')');
  assert(t, attrs['aria-valuetext'] === '3.0 km, 1400 m',
    'the slider states both for screen readers (got ' + attrs['aria-valuetext'] + ')');
  assert(t, attrs['line.x1'] === '379.0' && attrs['dot.cy'] !== undefined,
    'the cursor sits on the plot, not in the y-axis gutter');
  assert(t, /%$/.test(String(tip.style.left)) && tip.style.left !== '0.00%',
    'the readout floats over the cursor (got ' + tip.style.left + ')');

  fire('pointermove', { clientX: 0 });
  assert(t, kmEl.textContent === '0.0 km', 'dragging past the left gutter clamps to the trailhead');
  fire('pointerup', {});
  fire('pointermove', { clientX: 704 });
  assert(t, kmEl.textContent === '0.0 km', 'a move after release does not scrub');

  fire('pointerdown', { clientX: 704, preventDefault() {} });
  assert(t, kmEl.textContent === '6.0 km' && attrs['aria-valuenow'] === '100',
    'the right edge of the plot is the destination');
  fire('keydown', { key: 'Home', preventDefault() {} });
  assert(t, kmEl.textContent === '0.0 km', 'Home returns to the trailhead from the keyboard');
  fire('keydown', { key: 'ArrowRight', preventDefault() {} });
  assert(t, elevEl.textContent === ' · 1400 m', 'ArrowRight steps one sample along the series');
  fire('keydown', { key: 'End', preventDefault() {} });
  assert(t, kmEl.textContent === '6.0 km', 'End goes to the destination');
});

group('openProfileDialog: the dialog it opens is scrubbable, not a picture', (t) => {
  let shown = null;
  const wired = [];
  const chart = {
    addEventListener(type) { wired.push(type); },
    removeEventListener() {},
    classList: { add() {}, remove() {} },
    setAttribute() {},
    getAttribute(k) {
      if (k === 'data-ep-w') return '720';
      if (k === 'data-ep-h') return '260';
      if (k === 'data-ep-plot') return '54 16 18 30';
      return null;
    },
    getBoundingClientRect: () => ({ left: 0, width: 720 }),
    querySelector: () => null,
  };
  const EP = loadElevationProfile({
    globalShowSharedModal: function (o) {
      shown = o;
      return { querySelector: (sel) => (sel === '.ep-dt-chart' ? chart : null) };
    }
  });
  const ok = EP.openProfileDialog({ pts: [{ elev: 100 }, { elev: 200 }], totalKm: 2, routeName: 'Ridge' });
  assert(t, ok === true && shown && shown.id === 'ep-profile-detail',
    'opens the shared modal for the series');
  assert(t, shown && /data-ep-dt-km/.test(shown.bodyHtml), 'the body carries the dialog scrubber');
  assert(t, wired.indexOf('pointerdown') !== -1 && wired.indexOf('keydown') !== -1,
    'and its chart is wired for drag + keyboard (got ' + wired.join(',') + ')');
});

group('gpsCursorKm: the profile opens at the live fix, never at a guess', (t) => {
  const route = { routeFeature: { geometry: { coordinates: [
    [-3.81, 38.92], [-3.79, 38.94], [-3.77, 38.96]
  ] } } };
  const noTrail = loadElevationProfile({});
  assert(t, noTrail.gpsCursorKm(route) === null,
    'no trail recorder → no position, so the caller stays at the trailhead');
  const withFix = loadElevationProfile({
    GpsTrail: {
      getFixes: function () { return [{ lat: 38.93, lon: -3.8 }]; },
      positionAlongRouteKm: function (fixes, pts) {
        return (fixes.length === 1 && pts.length === 3) ? 2.4 : -1;
      }
    }
  });
  assert(t, withFix.gpsCursorKm(route) === 2.4,
    'the fix is measured along the route\'s own geometry (got ' + withFix.gpsCursorKm(route) + ')');
  assert(t, withFix.gpsCursorKm({}) === null, 'a route with no geometry reports nothing');
  const atStart = loadElevationProfile({
    GpsTrail: {
      getFixes: function () { return [{}]; },
      positionAlongRouteKm: function () { return 0; }
    }
  });
  assert(t, atStart.gpsCursorKm(route) === null,
    'a fix measured at 0 km is the trailhead, not a position to advertise');
});

group('a tap opens the full profile, a scrub drag does not', (t) => {
  const handlers = {};
  const chart = {
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    removeEventListener() {},
    classList: { add() {}, remove() {} },
    setAttribute() {},
    getBoundingClientRect: () => ({ left: 0, width: 300 }),
    querySelector(sel) {
      if (sel === '.ep-scrub-line' || sel === '.ep-scrub-dot') return { setAttribute() {} };
      return null;
    },
  };
  let taps = 0;
  const pts = [{ elev: 100 }, { elev: 150 }, { elev: 120 }];
  ElevationProfile.attachScrubber(chart, pts, 2, { onTap: () => { taps++; } });
  const fire = (type, evt) => (handlers[type] || []).forEach((fn) => fn(evt));
  fire('pointerdown', { clientX: 120, preventDefault() {} });
  fire('pointerup', { clientX: 121 });
  assert(t, taps === 1, 'a press that does not move opens the detail (got ' + taps + ')');
  fire('pointerdown', { clientX: 120, preventDefault() {} });
  fire('pointermove', { clientX: 200 });
  fire('pointerup', { clientX: 220 });
  assert(t, taps === 1, 'a scrub drag stays a scrub and does not also open the dialog');
  fire('keydown', { key: 'Enter', preventDefault() {} });
  assert(t, taps === 2, 'Enter opens it from the keyboard');
  assert(t, typeof ElevationProfile.openProfileDialog === 'function',
    'openProfileDialog is part of the exposed surface');
});

group('attachScrubber: the cursor follows the chart\u2019s own viewBox', (t) => {
  const seen = {};
  const dot = { setAttribute(k, v) { seen[k] = v; } };
  const svg = { getAttribute: () => '0 0 300 96' };
  const chart = {
    addEventListener() {}, removeEventListener() {},
    classList: { add() {}, remove() {} },
    setAttribute() {},
    getBoundingClientRect: () => ({ left: 0, width: 300 }),
    querySelector(sel) {
      if (sel === 'svg') return svg;
      if (sel === '.ep-scrub-line') return { setAttribute() {} };
      if (sel === '.ep-scrub-dot') return dot;
      return null;
    },
  };
  ElevationProfile.attachScrubber(chart, [{ elev: 100 }, { elev: 150 }], 2, {});
  // pad 5, inner h = 96 − 10 = 86, the first point is the low one → y = 91.
  assert(t, seen.cy === '91.0',
    'the dot lands on the curve of a 96px chart (got ' + seen.cy
      + '; assuming the 64px default would say 59.0)');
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
  assert(t, typeof ElevationProfile.attachProfileScrubber === 'function',
    'attachProfileScrubber exported (the full-size dialog is scrubbable too)');
  assert(t, typeof ElevationProfile.stopsAlongRoute === 'function', 'stopsAlongRoute exported');
  assert(t, typeof ElevationProfile.nearestStop === 'function', 'nearestStop exported');
  // Stop PLACEMENT is the shared resolver's, so this file exports no
  // projection helper of its own — a private copy is what let the chart and the
  // map pins mark different vertices.
  assert(t, typeof ElevationProfile.nearestVertexIndex === 'undefined',
    'no private nearest-vertex helper (RouteUiHelpers owns the rule)');
  const src = fs.readFileSync(path.join(__dirname, 'elevation-profile.mjs'), 'utf8');
  assert(t, /window\.ElevationProfile\s*=/.test(src), 'attaches window.ElevationProfile');
  assert(t, /RU\.routeStopPositions\(route, wps\)/.test(src),
    'stopsAlongRoute consumes the shared resolver (never a private projection)');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
