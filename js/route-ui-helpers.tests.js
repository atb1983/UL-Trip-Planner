/**
 * Unit tests for `js/route-ui-helpers.mjs` — the shared single source of
 * truth for route-UI formatting/escaping/activity helpers (legacy-gas
 * findings F2/P1: kill the per-file redefinition pattern).
 *
 * Locks: exports exist + behave identically to the legacy copies they
 * replace, and the transitional `window.RouteUiHelpers` bridge exposes the
 * same set for classic inlined consumers.
 *
 * Run with:    node js/route-ui-helpers.tests.js
 */

'use strict';

const path = require('path');
const fs = require('fs');
const vm = require('vm');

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
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

/** Load the module in a vm sandbox; returns { module, win }. */
function loadHelpers(overrides) {
  overrides = overrides || {};
  const win = {
    globalT: overrides.globalT || null,
    globalShowToast: overrides.globalShowToast || null,
    Units: overrides.Units || null,
    localStorage: overrides.localStorage || null,
    SavedRoutesPanel: overrides.SavedRoutesPanel || null,
    // The gradient-adjusted pace engine (js/pace-engine.mjs) is an include
    // global; the duration estimate reads it when a route has a profile.
    PaceEngine: overrides.PaceEngine || null,
  };
  const sandbox = {
    window: win,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Date, Math, isNaN, JSON,
  };
  vm.createContext(sandbox);
  // The activity glyph map reads the ONE owner of the drawing
  // (`activity-icons.mjs`, published as `globalThis.ActivityIcons`); load it
  // into this sandbox first, exactly as the shell loads it before the designer.
  try {
    const iconsSrc = fs.readFileSync(path.join(__dirname, 'activity-icons.mjs'), 'utf8')
      .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
      .replace(/^export\s+/gm, '');
    vm.runInContext(iconsSrc, sandbox);
  } catch (e) { /* the glyph assertions below fail loudly if this cannot load */ }
  const src = fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8');
  // .mjs in plain Node runs as ESM; evaluate as a script (module has no
  // import statements — only the export keyword) by stripping `export`.
  // `export const` becomes a bare `const`, which lives in the context's
  // lexical scope (NOT a sandbox property), so ALSO append a capture line
  // that assigns the whole export surface to window.__routeUi for the test.
  const script = src.replace(/^export /gm, '') +
    '\n__routeUi = { esc, t, toast, fmtDuration, fmtDate, relativeTime, haversineKm, fmtRouteDist, fmtRouteElev, ascentFromCoords, descentFromCoords, computeRouteStats, routeElevationProfile, hasRouteLineGeometry, routeStatsSource, routeStatsAreEstimated, ROUTE_STATS_SOURCES, projectRouteSvg, resolveActiveRoute, findSavedRoute, staleRouteAssociation, staleInlineRoute, readActiveRouteWaypoints, readSavedRoutes, orderedTripPoints, buildTripRoute, estimateRouteDurationSec, routeDurationDisplay, pointType, pointTypeIcon, activeRouteKey, ACTIVITY_EMOJI, ACTIVITY_LABELS, ACTIVITY_LABEL_KEYS, activityLabel, TRANSPORT_EMOJI, TRANSPORT_LABELS, ACTIVITY_TRANSPORT, ACTIVITY_BASE_KPH, transportForActivity, baseKphForActivity, ROUTE_ROLE, isRoutingWaypoint, routingStopIndices, routeEndpoints, assignRouteRoles, routeLinePoints, routeLineLatLngs, routeClosedLoopLatLngs, routeClosedLoopPoints, routeRoundTripWaypoints, routeStopPositions, routeCoveredEndIndex, routeSteps, routeStepDistanceLabel, routeStepsHtml, tripPlaceLabel, tripEndsLabel, isCoordinateLabel, coordinatePair, previewPois, POI_NEARBY_MAX_KM, poisWithinKm, routePoisNearby };';
  // The bare `__routeUi =` write stays in the vm context (NOT a window.*
  // write — the repo-wide window-namespace gate blocks those even in test
  // files, F5 enforcement). Read it back from the context.
  vm.runInContext(script, sandbox);
  return { win, exports: sandbox.__routeUi };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('tripPlaceLabel: what a place is CALLED, not where it is (one owner)', (t) => {
    const { exports: h } = loadHelpers();
    // The reported bug, in the owner's own terms: `draft.origin` is the
    // picker's LABEL, so a start point chosen by coordinates reads as
    // "38.9840,-3.9298" while the name sits beside it in `originName`.
    t.assert(h.tripPlaceLabel({ origin: '38.9840,-3.9298', originName: 'Toledo', originLat: 38.984, originLon: -3.9298 }, 'origin') === 'Toledo',
      'a coordinate label with a name beside it resolves to the NAME');
    t.assert(h.tripPlaceLabel({ origin: 'Yosemite' }, 'origin') === 'Yosemite',
      'a plain name label is a name');
    t.assert(h.tripPlaceLabel({ origin: '38.98, -3.93', originObj: { name: 'Cuenca', lat: 38.98, lon: -3.93 } }, 'origin') === 'Cuenca',
      'the object form supplies the name');
    // No name anywhere → the coordinates, normalised from lat/lon. Written
    // loosely on purpose: the answer must be the rebuilt pair, not an echo of
    // the label, or "a coordinate is not a name" is untestable.
    t.assert(h.tripPlaceLabel({ origin: '38.98 , -3.93', originLat: 38.984, originLon: -3.9298 }, 'origin') === '38.9840,-3.9298',
      'a nameless coordinate label is rebuilt from lat/lon');
    // A coordinate label with no numeric pair is KEPT, not blanked: it is the
    // only text the draft has.
    t.assert(h.tripPlaceLabel({ origin: '38.9840,-3.9298' }, 'origin') === '38.9840,-3.9298',
      'a coordinate label with no lat/lon to rebuild from is kept verbatim');
    t.assert(h.tripPlaceLabel({ origin: '' }, 'origin') === '' && h.tripPlaceLabel(null, 'origin') === '',
      'no trip / no origin → empty, never "undefined"');
    t.assert(h.tripPlaceLabel({ origin: '1,2', originLat: 'x', originLon: 'y' }, 'origin') === '1,2',
      'a coordinate label whose lat/lon will not parse falls back to the label, not "NaN,NaN"');
    // The destination end is the same question, not a second rule.
    t.assert(h.tripPlaceLabel({ originName: 'Toledo', origin: '38.98,-3.93', destination: '-2.0,1.0', destinationName: 'Sabadell' }, 'destination') === 'Sabadell',
      'the destination end resolves through the same function');
    t.assert(h.tripPlaceLabel({ originName: 'Toledo', origin: '38.98,-3.93' }, 'destination') === '',
      'a missing destination is empty, not the origin');
    // "A → B" keeps its single-sided and empty readings.
    t.assert(h.tripEndsLabel({ origin: 'A', destination: 'B' }) === 'A → B', 'both ends → "A → B"');
    t.assert(h.tripEndsLabel({ origin: 'A' }) === 'A', 'one end → that end alone');
    t.assert(h.tripEndsLabel({}) === '', 'neither end → empty (callers keep their own placeholder)');
    // The shared coordinate test orderedTripPoints also uses, so the two
    // cannot drift.
    t.assert(h.isCoordinateLabel('38.9840,-3.9298') && h.isCoordinateLabel(' 38.98 , -3.93 ') && h.isCoordinateLabel('-1,2'),
      'isCoordinateLabel accepts a pair in , ; or space separated form');
    t.assert(!h.isCoordinateLabel('Toledo') && !h.isCoordinateLabel('') && !h.isCoordinateLabel(null),
      'isCoordinateLabel rejects names, empties and non-strings');
    // The two halves of this rule must not fork: orderedTripPoints has its own
    // copy of "a coordinate is not a name" test, and a re-inlined regex there
    // is behaviourally identical — so no assertion above can see it. This is the
    // only thing that can: the second question must be ASKED of the owner.
    const helpers = fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8');
    const body = helpers.slice(helpers.indexOf('export function orderedTripPoints'));
    // coordinatePair is the ONE parse of a "lat, lon" label, and
    // isCoordinateLabel is derived from it — four private copies of this
    // regex existed across the app before, each with its own separator and
    // range rule, which is how one surface called a label a coordinate and
    // another printed it as a name.
    const pair = h.coordinatePair('38.9840,-3.9298');
    t.assert(pair && pair.lat === 38.984 && pair.lon === -3.9298,
      'coordinatePair parses a pair to numbers');
    t.assert(h.coordinatePair(' 40.42 , -3.70 ') && h.coordinatePair('40.42 -3.70')
      && h.coordinatePair('40.42;-3.70'),
      'coordinatePair accepts , ; and space separated forms (one rule for all)');
    t.assert(h.coordinatePair('Toledo') === null && h.coordinatePair('') === null
      && h.coordinatePair(null) === null && h.coordinatePair('38.9840,') === null,
      'coordinatePair rejects names, empties, non-strings and half a pair');
    t.assert(/export function isCoordinateLabel\(label\) \{\s*return coordinatePair\(label\) !== null;\s*\}/.test(
      fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8')),
      'isCoordinateLabel delegates to coordinatePair (no second regex)');
    t.assert(typeof loadHelpers().win.RouteUiHelpers.coordinatePair === 'function',
      'coordinatePair rides the window bridge for the classic consumers');
    t.assert(/return isCoordinateLabel\(s\) \? '' : s;/.test(body),
      "orderedTripPoints' placeName delegates to isCoordinateLabel (no second copy of the test)");
    t.assert(!/\^\\\(-\?\\d\+\\\.\\?\\d\*\)\\s\*\[,;\\s\]/.test(body),
      'orderedTripPoints carries no inlined coordinate regex of its own');
  });

  await tester.group('the classic bridge exposes the place resolver to its consumers', (t) => {
    const { win } = loadHelpers();
    // TripDialerWidget / TripDialerFullWidget call these through
    // `window.RouteUiHelpers` (classic includes, no imports), so the bridge —
    // not just the ESM export — is part of the contract.
    t.assert(typeof win.RouteUiHelpers.tripPlaceLabel === 'function'
      && typeof win.RouteUiHelpers.tripEndsLabel === 'function'
      && typeof win.RouteUiHelpers.isCoordinateLabel === 'function',
      'window.RouteUiHelpers exposes the place resolver (classic-include consumers)');
    t.assert(win.RouteUiHelpers.tripPlaceLabel({ origin: '1,2', originName: 'Al ones' }, 'origin') === 'Al ones',
      'the bridge answers the same as the export');
  });

  await tester.group('formatting/escaping helpers behave like the legacy copies', (t) => {
    const { exports: h } = loadHelpers();
    t.assert(h.esc('<b>"x" & \'y\'</b>') === '&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;',
      'esc escapes & < > " \' (got ' + h.esc('<b>"x" & \'y\'</b>') + ')');
    t.assert(h.esc(null) === '' && h.esc(undefined) === '', 'esc null/undefined → empty string');
    t.assert(h.fmtDuration(3720) === '1h 2m', 'fmtDuration 3720 → 1h 2m');
    t.assert(h.fmtDuration(3600) === '1h', 'fmtDuration 3600 → 1h');
    t.assert(h.fmtDuration(45) === '1m', 'fmtDuration 45 → 1m (legacy rounds 0.75 up)');
    t.assert(h.fmtDuration(0) === '--', 'fmtDuration 0 → --');
    t.assert(h.fmtDate(0) === '1970-01-01', 'fmtDate epoch → 1970-01-01');
    t.assert(h.fmtDate('garbage') === '', 'fmtDate invalid → empty');
    t.assert(h.relativeTime(Date.now() - 30 * 1000) === 'just now', 'relativeTime < 1m → just now');
    t.assert(h.relativeTime(Date.now() - 5 * 3600 * 1000) === '5h ago', 'relativeTime 5h → 5h ago');
    t.assert(h.haversineKm(40, -3, 40, -2) > 0, 'haversineKm returns a positive km distance');
    // [lon, lat, elev] tuples
    const sample = [[0, 0, 100], [0, 1, 140], [0, 2, 120], [0, 3, 200]];
    t.assert(h.ascentFromCoords(sample) === 120, 'ascentFromCoords sums positive deltas (40+80=120)');
    t.assert(h.ascentFromCoords([]) === 0, 'ascentFromCoords on empty array → 0');
    t.assert(h.ascentFromCoords(null) === 0, 'ascentFromCoords on null → 0');
    t.assert(h.ascentFromCoords([[0, 0, 100]]) === 0, 'ascentFromCoords needs ≥2 points → 0');
    t.assert(h.ascentFromCoords([[0, 0, 100], [0, 1, 80]]) === 0, 'ascentFromCoords ignores descents');
    t.assert(h.ascentFromCoords([[0, 0], [0, 1]]) === 0, 'ascentFromCoords skips points without elevation');
  });

  // RT-2: BOTH activity vocabularies must map. Saved routes/imports carry the
  // route ids (hiking/walking/running/cycling); the Trip Designer draft carries
  // the designer ids (walk/hike/run/cycle). Before the alias entries, the AT's
  // route assembler turned a designer `cycle` into the 'walk' default — a
  // cycling trip was routed on foot. This is the one mapping every surface
  // consults, so it is pinned here.
  // ── One elevation-profile series: the chart, the PDF and the image ──────
  // A calculated route's polyline carries the elevation; its STOPS usually do
  // not. The profile used to be plotted from stop elevations only, so a routed
  // trip printed "no elevation data" while the app drew a full chart.
  await tester.group('routeElevationProfile — one series, geometry first, never invented', (t) => {
    const { win, exports: h } = loadHelpers();
    const calculated = {
      distance: 3.4,
      waypoints: [{ lat: 40.0, lon: -3.0 }, { lat: 40.03, lon: -3.0 }],
      routeFeature: { geometry: { coordinates: [
        [-3.0, 40.0, 300], [-3.0, 40.01, 340], [-3.0, 40.02, 310], [-3.0, 40.03, 330]
      ] } }
    };
    const p = h.routeElevationProfile(calculated);
    t.assert(p && p.source === 'geometry', 'a calculated route profiles its own polyline');
    t.assert(p.points.length === 4 && p.points[0].elev === 300 && p.points[3].elev === 330
      && p.points[0].dist === 0,
      'one profile point per vertex, cumulative distance starting at 0');
    t.assert(p.points[1].dist > 0 && p.points[1].dist < p.points[3].dist
      && Math.abs(p.points[3].dist - p.distance) < 0.001,
      '...x is distance along the route, not the point index');
    t.assert(p.min === 300 && p.max === 340, 'the range is the real min/max');
    t.assert(p.ascent === 60 && p.descent === 30,
      'ascent/descent are the deltas of the SAME series (chart and stats agree)');

    const stops = { waypoints: [
      { lat: 40.0, lon: -3.0, elev: 100 },
      { lat: 40.01, lon: -3.0, elev: 160 },
      { lat: 40.02, lon: -3.0, elev: 120 }
    ] };
    const wp = h.routeElevationProfile(stops);
    t.assert(wp && wp.source === 'waypoints' && wp.min === 100 && wp.max === 160
      && wp.ascent === 60 && wp.descent === 40,
      'with no geometry the stops are profiled, and labelled as their source');

    const partial = { waypoints: [{ lat: 40.0, lon: -3.0, elev: 100 }, { lat: 40.01, lon: -3.0 }] };
    t.assert(h.routeElevationProfile(partial) === null,
      'a partly-elevationed stop list is refused (the gap would have to be invented)');
    t.assert(h.routeElevationProfile({ waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] }) === null,
      'a hand-drawn route with no elevations has no profile to print');
    t.assert(h.routeElevationProfile({ routeFeature: { geometry: { coordinates: [[-3, 40, 100], [-3, 41]] } } }) === null,
      'geometry whose vertices lack elevation is not a profile either');
    t.assert(h.routeElevationProfile(null) === null && h.routeElevationProfile({}) === null,
      'and nothing at all never throws');
    t.assert(typeof win.RouteUiHelpers.routeElevationProfile === 'function',
      'the classic bridge exposes it too (the exporter reads the bridge, the PDF imports it)');
  });

  await tester.group('RT-2: activity → transport profile covers both vocabularies', (t) => {
    const { exports: h } = loadHelpers();
    // Route vocabulary (saved routes + imports).
    t.assert(h.transportForActivity('hiking') === 'walk', 'hiking → walk');
    t.assert(h.transportForActivity('walking') === 'walk', 'walking → walk');
    t.assert(h.transportForActivity('running') === 'walk', 'running → walk');
    t.assert(h.transportForActivity('cycling') === 'cycle', 'cycling → cycle');
    // Designer vocabulary (the td_shell_designer_draft activity pills).
    t.assert(h.transportForActivity('walk') === 'walk', 'designer walk → walk');
    t.assert(h.transportForActivity('hike') === 'walk', 'designer hike → walk');
    t.assert(h.transportForActivity('run') === 'walk', 'designer run → walk');
    t.assert(h.transportForActivity('cycle') === 'cycle',
      'RT-2: designer cycle → cycle (used to fall through to the walk default)');
    // Unknown / missing activity degrades to the walking profile, never throws.
    t.assert(h.transportForActivity('hoverboard') === 'walk', 'unknown activity → walk');
    t.assert(h.transportForActivity(undefined) === 'walk' && h.transportForActivity(null) === 'walk',
      'missing activity → walk');
    // Pace: aliases share their route-vocabulary twin's base speed, so an
    // imported route's duration reflects the activity the user picked.
    t.assert(h.baseKphForActivity('cycle') === h.baseKphForActivity('cycling'),
      'RT-2: designer cycle shares the cycling base pace');
    t.assert(h.baseKphForActivity('hike') === h.baseKphForActivity('hiking'),
      'RT-2: designer hike shares the hiking base pace');
    t.assert(h.baseKphForActivity('custom', 4.5) === 4.5, 'unknown activity falls back to the caller default');
  });

  await tester.group('descent helpers + the shared route-stats aggregator', (t) => {
    const { exports: h } = loadHelpers();
    // [lon, lat, elev]
    const sample = [[0, 0, 200], [0, 1, 140], [0, 2, 180], [0, 3, 130]];
    t.assert(h.descentFromCoords(sample) === 110, 'descentFromCoords sums negative deltas (60+50=110)');
    t.assert(h.descentFromCoords([]) === 0 && h.descentFromCoords(null) === 0,
      'descentFromCoords on empty/null → 0');
    t.assert(h.descentFromCoords([[0, 0, 100], [0, 1, 140]]) === 0,
      'descentFromCoords ignores ascents');
    t.assert(h.descentFromCoords([[0, 0, 100]]) === 0, 'descentFromCoords needs ≥2 points → 0');

    // Saved-route shape: explicit fields win + legs are scaled to the saved
    // distance share.
    const wps = [
      { lat: 40, lon: -3, name: 'Start' },
      { lat: 40, lon: -2, name: 'Mid' },
      { lat: 40, lon: -1, name: 'End' },
    ];
    const saved = h.computeRouteStats({
      distance: 200, ascent: 800, descent: 600, duration: 7200, waypoints: wps
    });
    t.assert(saved.dist === 200 && saved.ascent === 800 && saved.descent === 600 && saved.duration === 7200,
      'saved-route explicit distance/ascent/descent/duration are kept');
    t.assert(saved.count === 3, 'waypoint count reported');
    t.assert(saved.legs.length === 3 && saved.legs[0] === 0 && saved.legs[2] === 200,
      'cumulative legs span 0 → saved distance (midpoint scaled ~100)');
    t.assert(Math.abs(saved.legs[1] - 100) < 5, 'midpoint leg ≈ half the saved distance');

    // Waypoint-only shape: distance computed via haversine, elevation from
    // the geometry coordinates, legs cumulative.
    const computed = h.computeRouteStats({
      waypoints: [{ lat: 40, lon: -3 }, { lat: 40, lon: -2 }],
      routeFeature: { geometry: { coordinates: [[-3, 40, 200], [-2, 40, 260]] } }
    });
    t.assert(computed.dist > 0 && computed.dist < 200, 'waypoint-only distance derived from haversine');
    t.assert(computed.ascent === 60, 'geometry elevation fallback computes ascent (60m)');
    t.assert(computed.descent === 0, 'no descent in a monotone climb');
    t.assert(computed.duration === null, 'unknown duration stays null (never fabricated)');
    t.assert(computed.legs[0] === 0 && Math.abs(computed.legs[1] - computed.dist) < 0.05,
      'legs cumulative to the derived distance (1-decimal dist vs 2-decimal leg rounding)');

    // A LINE measures longer than the hops between its stops. An imported
    // track carries two stops (start/finish) and the line's own vertices, so
    // measuring the stops answered the straight-line distance — a 14,4 km route
    // read 3,9 km and its completion estimate was priced off that (user report
    // 2026-11-20). With no stored distance, the GEOMETRY is measured.
    const twoStops = [{ lat: 40, lon: -3 }, { lat: 40, lon: -2.6 }];
    const geometryOnly = h.computeRouteStats({
      waypoints: twoStops,
      routeFeature: { geometry: { coordinates: [[-3, 40], [-2.9, 40.3], [-2.8, 40.3], [-2.7, 40.3], [-2.6, 40]] } },
    });
    const hopKm = h.haversineKm(40, -3, 40, -2.6);
    t.assert(geometryOnly.dist > hopKm * 1.5,
      'no stored distance → the line is measured, not the two-stop hop (got '
        + geometryOnly.dist + ' km vs the ' + hopKm.toFixed(1) + ' km hop)');
    t.assert(Math.abs(geometryOnly.legs[1] - geometryOnly.dist) < 0.05,
      'and the waypoint legs still scale to that measured line');
    // A stored number wins over any measurement — the record states its length.
    const storedDist = h.computeRouteStats({
      distance: 14.4, waypoints: twoStops,
      routeFeature: { geometry: { coordinates: [[-3, 40], [-2.6, 40]] } },
    });
    t.assert(storedDist.dist === 14.4, 'a stored distance wins over the measured line');

    // Empty/unusable routes report nulls, never throw.
    const empty = h.computeRouteStats({});
    t.assert(empty.dist === null && empty.ascent === null && empty.descent === null && empty.duration === null && empty.count === 0,
      'empty route → null stats + zero waypoints');
    const noRoute = h.computeRouteStats();
    t.assert(noRoute.dist === null && noRoute.count === 0, 'undefined route handled');
    // Bridge parity: the new helpers ride the sanctioned bridge too.
    t.assert(typeof h.descentFromCoords === 'function' && typeof h.computeRouteStats === 'function',
      'exports carry descentFromCoords + computeRouteStats');
  });

  await tester.group('t/toast use the canonical globals; Units drives dist/elev', (t) => {
    const calls = [];
    const { exports: h } = loadHelpers({
      globalT: (k) => { calls.push(k); return 'T:' + k; },
      globalShowToast: (msg, type) => { calls.push({ msg, type }); },
      Units: {
        formatDistance: (v) => 'D:' + v,
        formatElevation: (v) => 'E:' + v,
      },
    });
    t.assert(h.t('some.key', 'fallback') === 'T:some.key', 't resolves via window.globalT');
    const { exports: h2 } = loadHelpers({ globalT: () => undefined });
    t.assert(h2.t('missing.key', 'fb') === 'fb', 't falls back when globalT returns nothing');
    h.toast('hello', 'success');
    t.assert(calls.some((c) => c && c.msg === 'hello' && c.type === 'success'), 'toast forwards to globalShowToast');
    t.assert(h.fmtRouteDist(12.34) === 'D:12.34', 'fmtRouteDist delegates to Units.formatDistance');
    t.assert(h.fmtRouteElev(480) === 'E:480', 'fmtRouteElev delegates to Units.formatElevation');
  });

  await tester.group('activity/transport vocabulary maps are the single source', (t) => {
    const { exports: h } = loadHelpers();
    // The value is the canonical STROKE SVG, not an emoji: the route surfaces
    // and the designer tile draw one activity one way (activity-icons.mjs).
    t.assert(String(h.ACTIVITY_EMOJI.hiking).indexOf('ul-ico-svg') !== -1
      && h.ACTIVITY_LABELS.hiking === 'Hiking',
      'activity glyphs come from the canonical icon module, with the label map');
    t.assert(String(h.ACTIVITY_EMOJI.hiking) !== String(h.ACTIVITY_EMOJI.walking)
      && String(h.ACTIVITY_EMOJI.hiking).indexOf('<svg') !== -1,
      'walk and hike draw their own distinct paths (not the same fallback)');
    t.assert(h.TRANSPORT_EMOJI.walk === '🚶' && h.TRANSPORT_LABELS.cycle === 'Bike',
      'transport emoji/label maps present');
  });

  // The stats row prints four confident numbers. For a route with no calculated
  // line they are placeholders, so every surface needs ONE rule for saying so —
  // and it has to be right about the two cases that are NOT placeholders: a
  // routed line (routeFeature) and an imported file (declared 'measured').
  await tester.group('stats provenance — measured line vs estimated placeholder', (t) => {
    const { exports: h } = loadHelpers();

    // No geometry at all → the manual start/destination chain: estimates.
    t.assert(h.routeStatsSource({ waypoints: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }] }) === 'estimated',
      'a waypoint chain with no line geometry resolves as estimated');
    t.assert(h.routeStatsAreEstimated({ distance: 22, duration: 17640, waypoints: [] }) === true,
      'a route carrying only numbers (no line) is an estimate');

    // Real router output → calculated/measured line (polyline with >2 points).
    const routed = { routeFeature: { geometry: { coordinates: [[-3, 40, 100], [-3.05, 40.05, 110], [-3.1, 40.1, 120]] } } };
    t.assert(h.hasRouteLineGeometry(routed) === true, 'routeFeature coordinates are a real line');
    t.assert(h.routeStatsSource(routed) === 'calculated', 'routed geometry resolves as calculated');
    t.assert(h.routeStatsAreEstimated(routed) === false, 'a calculated route is not an estimate');

    // A bare 2-point straight segment is geometry, but not a calculated/measured
    // route line when provenance is inferred (e.g. unsnapped draft/placeholder).
    const straight = { routeFeature: { geometry: { coordinates: [[-3, 40], [-3.1, 40.1]] } } };
    t.assert(h.hasRouteLineGeometry(straight) === true, 'a 2-point segment is still line geometry');
    t.assert(h.routeStatsSource(straight) === 'estimated', 'an inferred 2-point segment resolves as estimated');
    t.assert(h.routeStatsAreEstimated(straight) === true, 'an inferred 2-point segment is treated as estimate');
    t.assert(h.routeStatsSource({ statsSource: 'calculated', routeFeature: straight.routeFeature }) === 'calculated',
      'an explicit calculated declaration still wins for a 2-point segment');

    // A designer calculation stores literal GPX — also a real line.
    const withGpx = { gpx: '<?xml version="1.0"?><gpx><trk><trkseg/></trk></gpx>' };
    t.assert(h.hasRouteLineGeometry(withGpx) === true, 'literal GPX counts as a real line');
    t.assert(h.routeStatsAreEstimated(withGpx) === false, 'a GPX-carrying route is not an estimate');

    // An IMPORTED file has real distance + elevation but no geometry to infer
    // from, so it must declare its provenance — otherwise it would be labelled
    // as an estimate (the reason the field exists).
    const imported = { distance: 12.4, ascent: 300, descent: 280, waypoints: [{ lat: 1, lon: 1 }], statsSource: 'measured' };
    t.assert(h.routeStatsSource(imported) === 'measured', 'a declared import resolves as measured');
    t.assert(h.routeStatsAreEstimated(imported) === false, 'an imported route is never labelled an estimate');
    // A declared source always wins over the geometry inference, both ways.
    t.assert(h.routeStatsSource({ statsSource: 'estimated', routeFeature: routed.routeFeature }) === 'estimated',
      'a declared estimate wins over present geometry');
    t.assert(h.routeStatsSource({ statsSource: 'nonsense' }) === 'estimated',
      'an unrecognised statsSource falls back to the geometry rule');

    // Degenerate/partial shapes must not throw or fabricate.
    t.assert(h.hasRouteLineGeometry(null) === false && h.hasRouteLineGeometry({}) === false,
      'null / empty route carries no line');
    t.assert(h.hasRouteLineGeometry({ routeFeature: { geometry: { coordinates: [[-3, 40]] } } }) === false,
      'a single coordinate is not a line');
    t.assert(h.routeStatsSource() === 'estimated' && h.routeStatsAreEstimated() === true,
      'no argument resolves as an estimate (never throws)');
    t.assert(h.ROUTE_STATS_SOURCES.join(',') === 'calculated,measured,estimated',
      'the three sources are enumerated in one place');
  });

  await tester.group('window.RouteUiHelpers bridge exposes the same set', (t) => {
    const { win } = loadHelpers();
    const b = win.RouteUiHelpers;
    t.assert(typeof b.routeStatsSource === 'function' && typeof b.routeStatsAreEstimated === 'function'
      && b.routeStatsAreEstimated({ waypoints: [] }) === true
      && b.routeStatsAreEstimated({ gpx: '<gpx/>' }) === false,
      'bridge exposes routeStatsSource/routeStatsAreEstimated (classic consumers)');
    t.assert(b && typeof b.esc === 'function' && typeof b.fmtDate === 'function'
      && typeof b.fmtRouteDist === 'function' && typeof b.relativeTime === 'function',
      'bridge exposes esc/fmtDate/fmtRouteDist/relativeTime');
    t.assert(b && b.ACTIVITY_EMOJI && b.ACTIVITY_LABELS && b.TRANSPORT_EMOJI && b.TRANSPORT_LABELS,
      'bridge exposes the vocabulary maps');
    t.assert(b && b.ACTIVITY_LABEL_KEYS && typeof b.activityLabel === 'function',
      'bridge exposes ACTIVITY_LABEL_KEYS + activityLabel (classic consumers: SavedRoutesPanel)');
    t.assert(typeof b.ascentFromCoords === 'function' && b.ascentFromCoords([[0, 0, 0], [0, 0, 50]]) === 50,
      'bridge exposes ascentFromCoords');
    t.assert(typeof b.readActiveRouteWaypoints === 'function' && typeof b.activeRouteKey === 'function',
      'bridge exposes the active-route resolver + route key (classic consumers: ActiveTripView)');
    t.assert(typeof b.isRoutingWaypoint === 'function' && typeof b.routeEndpoints === 'function'
      && typeof b.assignRouteRoles === 'function' && typeof b.routingStopIndices === 'function'
      && b.ROUTE_ROLE && b.ROUTE_ROLE.ORIGIN === 'origin' && b.ROUTE_ROLE.DEST === 'dest',
      'bridge exposes the route-role rule (classic consumers: Saved Routes preview)');
  });

  // ── Route roles: endpoints are explicit, never positional ──────────────
  // The whole point of the rule: a POI parked FIRST or LAST in the list is a
  // side note, not the route's origin or destination. Before this, membership
  // was `idx === 0 || idx === total - 1`, so the array position of a POI decided
  // the route's ends and it was sent to the router as such.
  await tester.group('route roles — a POI first or last is not an endpoint', (t) => {
    const { exports: h } = loadHelpers();
    const stop = (name, extra) => Object.assign({ lat: 1, lon: 2, name }, extra || {});

    // Membership is a property of the waypoint.
    t.assert(h.isRoutingWaypoint(stop('A')) === true, 'a plain stop routes');
    t.assert(h.isRoutingWaypoint(stop('A', { pointType: 'landmark' })) === false,
      'a POI-category tag sidelines the stop');
    t.assert(h.isRoutingWaypoint(stop('A', { pointType: 'shelter' })) === false,
      'a shelter/camp tag sidelines the stop');
    t.assert(h.isRoutingWaypoint(stop('A', { customPointType: 'Old well' })) === false,
      'a custom label sidelines the stop');
    t.assert(h.isRoutingWaypoint(stop('A', { customPointType: '   ' })) === true,
      'a blank custom label is not a tag');
    t.assert(h.isRoutingWaypoint(stop('A', { routing: false })) === false &&
      h.isRoutingWaypoint(stop('A', { routing: true, pointType: 'shelter' })) === false,
      'a POI type sidesteps the legacy routing flag (pointType wins)');
    t.assert(h.isRoutingWaypoint(null) === false, 'a missing waypoint never routes');

    // A POI at the front: the origin is the first STOP, and the POI keeps its
    // own type instead of borrowing the origin role.
    const poiFirst = [
      stop('Water cache', { pointType: 'water' }),
      stop('Trailhead'),
      stop('Summit'),
    ];
    t.assert(JSON.stringify(h.routingStopIndices(poiFirst)) === '[1,2]',
      'index 0 (a POI) is not a routing stop (' + JSON.stringify(h.routingStopIndices(poiFirst)) + ')');
    const endsA = h.routeEndpoints(poiFirst);
    t.assert(endsA.originIdx === 1 && endsA.destination === poiFirst[2],
      'the route starts at the first STOP, not at the POI parked first');
    h.assignRouteRoles(poiFirst);
    t.assert(poiFirst[0].type === 'waypt', 'the leading POI keeps the waypt role');
    t.assert(poiFirst[1].type === 'origin' && poiFirst[2].type === 'dest',
      'the stops around it take origin/destination');

    // A POI at the back: the destination is the last STOP.
    const poiLast = [stop('Trailhead'), stop('Saddle'), stop('Camp', { pointType: 'shelter' })];
    const endsB = h.routeEndpoints(poiLast);
    t.assert(endsB.originIdx === 0 && endsB.destIdx === 1,
      'the last POI is not the destination (' + endsB.destIdx + ')');
    h.assignRouteRoles(poiLast);
    t.assert(poiLast[0].type === 'origin' && poiLast[1].type === 'dest' && poiLast[2].type === 'waypt',
      'the destination moves back to the last real stop');

    // A route made only of POIs has no endpoints at all (nothing to route).
    const allPois = [stop('A', { pointType: 'shelter' }), stop('B', { pointType: 'water' })];
    const endsC = h.routeEndpoints(allPois);
    t.assert(endsC.origin === null && endsC.destination === null && endsC.originIdx === -1,
      'no stops means no endpoints — never "whatever is first"');
    t.assert(h.routeEndpoints([]).origin === null && h.routeEndpoints(null).origin === null,
      'empty / missing lists are handled');

    // One stop is an origin, not a route: it has no destination.
    const single = [stop('Only stop')];
    h.assignRouteRoles(single);
    t.assert(h.routeEndpoints(single).destination === null && single[0].type === 'origin',
      'a single stop is an origin with no destination');

    // Idempotent, and it reports whether it changed anything (so a caller can
    // skip a re-render).
    t.assert(h.assignRouteRoles(single) === false, 'a second sync is a no-op');
    t.assert(h.assignRouteRoles([stop('A'), stop('B')]) === true, 'a first sync reports the change');

    // Re-tagging puts a stop back on the route — the picker is a toggle.
    const back = [stop('A'), stop('B', { pointType: 'shelter' })];
    h.assignRouteRoles(back);
    t.assert(back[1].type === 'waypt', 'a tagged stop holds no endpoint role');
    delete back[1].pointType;
    h.assignRouteRoles(back);
    t.assert(back[1].type === 'dest', 'clearing the tag restores the destination');
  });

  await tester.group('readActiveRouteWaypoints — one owner for the trip route rule', (t) => {
    const route = {
      id: 'r1', name: 'Ridge Loop',
      waypoints: [{ name: 'Trailhead' }, { name: 'Saddle' }],
    };
    const panel = { getRoutes: () => [route] };

    // (a) An explicit list (props.waypoints) wins over everything.
    const h = loadHelpers().exports;
    const explicit = [{ name: 'Props' }];
    t.assert(h.readActiveRouteWaypoints({ route: { waypoints: [{ name: 'Inline' }] } }, explicit) === explicit,
      'explicit props.waypoints list wins');

    // (b) A trip that persisted inline geometry reads it directly.
    t.assert(h.readActiveRouteWaypoints({ route: { waypoints: [{ name: 'Inline' }] } })[0].name === 'Inline',
      'draft.route.waypoints is used when present');
    t.assert(h.readActiveRouteWaypoints({ waypoints: [{ name: 'Flat' }] })[0].name === 'Flat',
      'the flat draft.waypoints shape is used when present');

    // (c) THE REGRESSION: a trip created from a saved route persists only the
    // id, so the waypoints must come from the saved-route store.
    const resolved = loadHelpers({ SavedRoutesPanel: panel }).exports
      .readActiveRouteWaypoints({ routeId: 'r1', routeName: 'Ridge Loop' });
    t.assert(resolved.length === 2 && resolved[0].name === 'Trailhead',
      'routeId-only draft resolves through the SavedRoutesPanel store (got ' + resolved.length + ')');

    const viaPanel = loadHelpers({ SavedRoutesPanel: panel }).exports
      .readActiveRouteWaypoints({ routeId: 'r1' });
    t.assert(viaPanel.length === 2, 'the panel bridge is read from window.SavedRoutesPanel');

    const viaStore = loadHelpers({
      localStorage: { getItem: (k) => (k === 'td_saved_routes' ? JSON.stringify([route]) : null) },
    }).exports.readActiveRouteWaypoints({ routeId: 'r1' });
    t.assert(viaStore.length === 2, 'the td_saved_routes key is the fallback when the panel is absent');

    // (d) Honest empty states — never fabricates a route.
    t.assert(h.readActiveRouteWaypoints(null).length === 0, 'no draft → []');
    t.assert(h.readActiveRouteWaypoints('garbage').length === 0, 'malformed draft → []');
    t.assert(h.readActiveRouteWaypoints({ routeId: 'nope' }).length === 0, 'unknown routeId → []');
    t.assert(h.readActiveRouteWaypoints({ routeId: 'r1', route: { waypoints: [] }, waypoints: [] }).length === 0,
      'explicitly empty geometry with no matching store → []');
    t.assert(loadHelpers({ localStorage: { getItem: () => '{not json' } }).exports
      .readActiveRouteWaypoints({ routeId: 'r1' }).length === 0, 'malformed saved-routes JSON → []');

    // (e) The route-scoped check-in bucket every writer/reader must agree on.
    t.assert(h.activeRouteKey({ routeId: 'r1' }) === 'r1', 'activeRouteKey → the routeId as a string');
    t.assert(h.activeRouteKey({ routeId: 42 }) === '42', 'activeRouteKey stringifies a numeric id');
    t.assert(h.activeRouteKey({}) === 'default', 'no route → the default bucket');
    t.assert(h.activeRouteKey(null) === 'default', 'null draft → the default bucket');
  });

  // The designer's distance strip and the Trip Map Preview card both plot the
  // trip's own points; this resolver is their ONE owner (user report 2026-09).
  // The field shapes below are the ones the designer/trip draft really carries.
  await tester.group('orderedTripPoints — the trip chain, in route order', (t) => {
    const { exports: h, win } = loadHelpers();

    // Designer shape: numeric slot keys + name-only `destinations` entries.
    const designer = {
      origin: 'Home', originLat: 40, originLon: -3,
      destinations: ['Mid'],
      'destination-1Lat': 40.5, 'destination-1Lon': -3.5,
      destination: 'End', destinationLat: 41, destinationLon: -4,
    };
    const d = h.orderedTripPoints(designer);
    t.assert(d.length === 3, 'origin + 1 stop + destination → 3 points (got ' + d.length + ')');
    t.assert(d[0].lat === 40 && d[0].lon === -3, 'the origin comes first');
    t.assert(d[1].lat === 40.5, 'the middle stop sits second (route order, not slot order)');
    t.assert(d[2].lat === 41 && d[2].lon === -4, 'the destination comes last');

    // Trip shape: `destinations` entries are objects that carry lat/lon.
    const trip = {
      origin: 'Home', originLat: 40, originLon: -3,
      destinations: [{ name: 'Mid', lat: 40.5, lon: -3.5 }, { name: 'Far', lat: 40.8, lon: -3.8 }],
      destination: 'End', destinationLat: 41, destinationLon: -4,
    };
    const p = h.orderedTripPoints(trip);
    t.assert(p.length === 4, 'object stops count too (got ' + p.length + ')');
    t.assert(p[1].lat === 40.5 && p[2].lat === 40.8, 'object stops keep the user order');

    // Numeric strings (older picker writes / imported drafts) are accepted, so
    // a point is never silently dropped from the measured chain.
    const strNums = h.orderedTripPoints({
      originLat: '40', originLon: '-3', destinationLat: '41', destinationLon: '-4',
    });
    t.assert(strNums.length === 2 && strNums[0].lat === 40, 'numeric-string coords resolve (no silent drop)');
    t.assert(h.orderedTripPoints({ originLat: '', originLon: '' }).length === 0,
      'empty strings are NOT coerced to 0');

    // An object origin (the trip draft's originObj shape).
    t.assert(h.orderedTripPoints({ originObj: { lat: 40, lon: -3 }, destinationLat: 41, destinationLon: -4 }).length === 2,
      'originObj supplies the origin when the flat keys are absent');

    // Coordinates stored as the label ("lat, lon") — the pre-numeric shape.
    const labelled = h.orderedTripPoints({ origin: '40.1, -3.1', destination: '41.0, -4.0' });
    t.assert(labelled.length === 2, 'a "lat, lon" label is parsed (got ' + labelled.length + ')');
    t.assert(Math.abs(labelled[0].lat - 40.1) < 1e-9, 'parsed label lat');

    // Coordinate-less points are skipped, never guessed or zero-filled.
    const partial = h.orderedTripPoints({
      origin: 'Home', originLat: 40, originLon: -3, destinations: ['Mystery'], destination: 'End',
    });
    t.assert(partial.length === 1, 'a stop/destination without coords is skipped (got ' + partial.length + ')');

    t.assert(h.orderedTripPoints(null).length === 0 && h.orderedTripPoints(undefined).length === 0
      && h.orderedTripPoints({}).length === 0 && h.orderedTripPoints('nope').length === 0,
      'null / undefined / empty / non-object state → []');

    // Each point carries the trip's own LABEL + POI type, so a route calculated
    // from this chain stores the named, typed waypoints the user described
    // instead of a bare coordinate list (user requirement).
    const typed = h.orderedTripPoints({
      origin: 'Trailhead', originName: 'Trailhead', originLat: 40, originLon: -3,
      originPointType: 'trailhead',
      destinations: [{ name: 'Spring', lat: 40.5, lon: -3.5, pointType: 'water' }],
      destination: 'Summit', destinationName: 'Summit', destinationLat: 41, destinationLon: -4,
    });
    t.assert(typed[0].name === 'Trailhead' && typed[0].pointType === 'trailhead',
      'the origin keeps its label + POI type (got ' + JSON.stringify(typed[0]) + ')');
    t.assert(typed[1].name === 'Spring' && typed[1].pointType === 'water',
      'an object stop keeps its name + POI type');
    t.assert(typed[2].name === 'Summit' && typed[2].pointType === undefined,
      'the destination keeps its label (and reports no type when it has none)');

    // A raw "lat, lon" label is a coordinate, never a place name.
    const coordLabelled = h.orderedTripPoints({ origin: '40.1, -3.1', destination: '41.0, -4.0' });
    t.assert(coordLabelled.length === 2 && coordLabelled[0].name === undefined,
      'a coordinate label is not stored as a waypoint name');

    // Exposed on the classic-consumer bridge (AGENTS §8) so the inlined
    // designer + card can share it without a second copy.
    t.assert(win.RouteUiHelpers && typeof win.RouteUiHelpers.orderedTripPoints === 'function',
      'window.RouteUiHelpers.orderedTripPoints bridge present');
  });

  // The ONE shared resolver that replaced the four per-surface route
  // resolvers (ActiveTripView globalGetActiveTripRoute / atResolveRouteWaypoints
  // + the local preview-card lookup + ActiveTripFullWidget._getRoute).
  await tester.group('resolveActiveRoute / findSavedRoute — one owner for the route rule', (t) => {
    const savedRoute = {
      id: 'r1', name: 'Ridge Loop', activity: 'cycling',
      routeFeature: { geometry: { coordinates: [[-3, 40, 100], [-2, 40, 140]] } },
      waypoints: [{ name: 'A', lat: 40, lon: -3 }, { name: 'B', lat: 40, lon: -2 }],
    };
    const panel = { getRoutes: () => [savedRoute] };

    // findSavedRoute — the single by-id lookup.
    const h = loadHelpers().exports;
    t.assert(h.findSavedRoute('nope') === null && h.findSavedRoute(null) === null,
      'findSavedRoute: unknown/null id → null');
    t.assert(loadHelpers({ SavedRoutesPanel: panel }).exports.findSavedRoute('r1') === savedRoute,
      'findSavedRoute: the panel bridge is the primary source');
    t.assert(loadHelpers({
      localStorage: { getItem: (k) => (k === 'td_saved_routes' ? JSON.stringify([savedRoute]) : null) },
    }).exports.findSavedRoute('r1').name === 'Ridge Loop',
      'findSavedRoute: td_saved_routes is the fallback when the panel is absent');

    // Honest empty + the explicit override.
    const none = h.resolveActiveRoute(null);
    t.assert(none.source === 'none' && none.waypoints.length === 0 && none.routeId === null,
      'no draft → source none + empty (never fabricates)');
    const explicit = [{ name: 'Props', lat: 1, lon: 2 }];
    const ex = h.resolveActiveRoute({ routeId: 'r1' }, { explicit });
    t.assert(ex.waypoints === explicit && ex.source === 'explicit',
      'an explicit list wins and is returned by reference');

    // Inline geometry (older trips) then the flat shape.
    const inline = loadHelpers().exports.resolveActiveRoute(
      { routeId: 'r1', route: { name: 'Inline', waypoints: [{ name: 'X' }] } });
    t.assert(inline.source === 'inline' && inline.routeName === 'Inline' && inline.waypoints.length === 1,
      'draft.route.waypoints wins over the saved store (source inline)');
    const flat = loadHelpers().exports.resolveActiveRoute({ waypoints: [{ name: 'Flat' }] });
    t.assert(flat.source === 'flat' && flat.waypoints[0].name === 'Flat',
      'the flat draft.waypoints shape resolves (source flat)');

    // Saved route: identity + transport profile + coordsOnly filtering.
    const savedResolve = loadHelpers({ SavedRoutesPanel: panel }).exports
      .resolveActiveRoute({ routeId: 'r1', activity: 'hike' });
    t.assert(savedResolve.source === 'saved' && savedResolve.routeId === 'r1'
      && savedResolve.routeName === 'Ridge Loop' && savedResolve.waypoints.length === 2,
      'routeId-only draft resolves the saved route (source saved)');
    t.assert(savedResolve.transportMode === 'cycle',
      'a saved route with no transportMode derives cycle from its cycling activity');
    t.assert(savedResolve.routeFeature && savedResolve.routeFeature.geometry,
      'the saved route geometry rides along for the map surfaces');
    // The record's own MEASUREMENTS ride along too, with its activity: a
    // consumer that has to re-derive them from two stops measures the straight
    // hop instead of the loaded line (user report 2026-11-20: the Trip Route
    // card stated 3,9 km for a 14,4 km route).
    const measured = loadHelpers({ SavedRoutesPanel: { getRoutes: () => [Object.assign({}, savedRoute, {
      distance: 14.4, ascent: 187, descent: 228, duration: 3300, statsSource: 'measured',
    })] } }).exports.resolveActiveRoute({ routeId: 'r1' });
    t.assert(measured.distance === 14.4 && measured.ascent === 187 && measured.descent === 228
      && measured.duration === 3300 && measured.statsSource === 'measured'
      && measured.activity === 'cycling',
      'a resolved route carries its own distance/climb/duration + activity: '
        + JSON.stringify({ d: measured.distance, a: measured.ascent, t: measured.duration, act: measured.activity }));
    const bare = loadHelpers().exports.resolveActiveRoute({ routeId: 'nope' });
    t.assert(bare.distance === null && bare.ascent === null && bare.duration === null,
      'an unresolved route states no measurements (never fabricates them)');
    const coordsOnly = loadHelpers({ SavedRoutesPanel: panel }).exports
      .resolveActiveRoute({ routeId: 'r1' }, { coordsOnly: true });
    t.assert(coordsOnly.waypoints.length === 2, 'coordsOnly keeps coordinate waypoints');
    const nameOnly = loadHelpers({ SavedRoutesPanel: {
      getRoutes: () => [{ id: 'r2', name: 'Names', waypoints: [{ name: 'A' }, { name: 'B' }] }],
    } }).exports;
    t.assert(nameOnly.resolveActiveRoute({ routeId: 'r2' }).waypoints.length === 2,
      'the default (non-coordsOnly) read keeps name-only waypoints for check-ins');
    t.assert(nameOnly.resolveActiveRoute({ routeId: 'r2' }, { coordsOnly: true }).waypoints.length === 0,
      'coordsOnly drops coordinate-less waypoints instead of guessing them');

    // An association is honoured while it still DESCRIBES the trip, and is
    // otherwise residue. The reported symptom this closes: a library route
    // (a drawn "Waypoint 1 → Waypoint 2", 209.3 km away) charted by the whole
    // Active Trip — hero, map, Trip Route card, elevation profile — over a
    // trip whose own WHERE pair read malagon → madrid, with no route visible
    // anywhere to explain it (the designer's peek reads the APPLIED handle,
    // never this association). Same reasoning as "a derived route never
    // outlives its chain", other half.
    const chainAt = (lat, lon) => ({ origin: 'A', originName: 'A', originLat: lat, originLon: lon,
      destination: 'B', destinationName: 'B', destinationLat: lat + 1, destinationLon: lon + 1 });
    const matchPanel = { getRoutes: () => [{
      id: 'rm', name: 'The real one',
      waypoints: [{ name: 'A', lat: 40, lon: -3 }, { name: 'B', lat: 41, lon: -2 }],
    }] };
    const matchDraft = Object.assign(chainAt(40, -3), { routeId: 'rm' });
    const matched = loadHelpers({ SavedRoutesPanel: matchPanel }).exports
      .resolveActiveRoute(matchDraft, { synthesize: true });
    t.assert(matched.source === 'saved' && matched.routeName === 'The real one',
      'a route that still connects the trip\u2019s own points still wins (source saved)');

    const farDraft = Object.assign(chainAt(38.9, -3.9), { routeId: 'rm' });
    const far = loadHelpers({ SavedRoutesPanel: matchPanel }).exports
      .resolveActiveRoute(farDraft, { synthesize: true });
    t.assert(far.source === 'itinerary' && far.routeId === null,
      'a route whose ends are kilometres from the trip\u2019s own points is residue, not the trip\u2019s route');
    t.assert(far.waypoints.length === 2 && far.waypoints[0].lat === 38.9,
      'and the trip\u2019s own chain answers instead (its placed points, in order)');

    // Fail-soft: nothing placed, an unplaced start, or a route with no
    // comparable ends keeps the association — it is still the best answer.
    t.assert(loadHelpers({ SavedRoutesPanel: matchPanel }).exports
      .resolveActiveRoute({ routeId: 'rm' }).source === 'saved',
      'no placed points \u2192 the association is kept');
    const unplacedStart = loadHelpers({ SavedRoutesPanel: matchPanel }).exports
      .resolveActiveRoute({ routeId: 'rm', destination: 'B', destinationLat: 41, destinationLon: -2,
        activity: 'hike' }, { synthesize: true });
    t.assert(unplacedStart.source === 'saved',
      'an UNPLACED start cannot align the ends \u2192 the association is kept');
    t.assert(loadHelpers({ SavedRoutesPanel: { getRoutes: () => [
      { id: 'rn', name: 'Nameless ends', waypoints: [{ name: 'A' }, { name: 'B' }] },
    ] } }).exports.resolveActiveRoute(Object.assign(chainAt(38.9, -3.9), { routeId: 'rn' })).source === 'saved',
      'a route with no comparable ends is never judged (fail-soft)');

    // The same verdict, EXPOSED — `staleRouteAssociation` is what the one-time
    // data reconcile consumes (js/trip-route-reconcile.mjs). It is pinned here
    // as well as there because a repair that deleted an association on a
    // missing route would be the worst possible outcome of this rule, and this
    // is the group that owns the judgement.
    const assess = (draft) => loadHelpers({ SavedRoutesPanel: matchPanel }).exports.staleRouteAssociation(draft);
    t.assert(assess(farDraft).stale === true && assess(farDraft).reason === 'ends-differ'
      && assess(farDraft).routeId === 'rm' && assess(farDraft).routeName === 'The real one',
      'the residue verdict names the route it would drop, and why');
    t.assert(assess(matchDraft).stale === false && assess(matchDraft).reason === 'describes-chain',
      'a matching association is not residue (a repair must be able to decline)');
    t.assert(assess({}).reason === 'no-association',
      'no association \u2192 nothing to judge');
    t.assert(assess(Object.assign(chainAt(38.9, -3.9), { routeId: 'nope' })).reason === 'route-not-found',
      'a routeId the library does not hold is NOT residue \u2014 absence is not evidence');

    // A route carrying only geometry is compared on its first/last vertex, so
    // an imported route without waypoints is still judged (note it can never
    // be TAKEN — rule 4 needs waypoints — so the drop direction is the one
    // that shows here).
    const geoPanel = { getRoutes: () => [{
      id: 'rg', name: 'Geometry only',
      routeFeature: { geometry: { coordinates: [[-3, 40], [-2, 41]] } },
    }] };
    t.assert(loadHelpers({ SavedRoutesPanel: geoPanel }).exports
      .resolveActiveRoute(Object.assign(chainAt(38.9, -3.9), { routeId: 'rg' }), { synthesize: true }).source === 'itinerary',
      'a geometry-only route whose ends are elsewhere is dropped on its vertices');

    // A single placed point (start only) still compares: a route that starts
    // somewhere else does not describe this trip.
    t.assert(loadHelpers({ SavedRoutesPanel: matchPanel }).exports
      .resolveActiveRoute({ routeId: 'rm', origin: 'A', originName: 'A', originLat: 38.9, originLon: -3.9,
        activity: 'hike' }, { synthesize: true }).source === 'itinerary',
      'a start-only trip whose start is kilometres from the route\u2019s start drops it');
    t.assert(loadHelpers({ SavedRoutesPanel: matchPanel }).exports
      .resolveActiveRoute({ routeId: 'rm', origin: 'A', originName: 'A', originLat: 40, originLon: -3,
        activity: 'hike' }, { synthesize: true }).source === 'saved',
      'a start-only trip ON the route\u2019s start keeps it');

    // The stored-home fallback is the app's guess and must never be what
    // drops the trip's route (it is turned off for this decision only).
    const homeDraft = { routeId: 'rm', origin: 'Home', originObj: null, activity: 'hike' };
    t.assert(loadHelpers({
      SavedRoutesPanel: matchPanel,
      localStorage: { getItem: (k) => (k === 'user_location_coords' ? JSON.stringify({ lat: 10, lon: 10 }) : null) },
    }).exports.resolveActiveRoute(homeDraft, { synthesize: true }).source === 'saved',
      'a coordinate-less start does not become the reason a route is dropped');

    // Synthesized itinerary: the trip's own start → stops → destination.
    const syn = loadHelpers().exports.resolveActiveRoute({
      origin: 'Start', originName: 'Start', originLat: 41, originLon: 2,
      destinations: [{ name: 'Lake', lat: 41.3, lon: 2.3 }, 'Mystery'],
      destinationName: 'End', destinationLat: 41.5, destinationLon: 2.5, activity: 'cycle',
    }, { synthesize: true, coordsOnly: true });
    t.assert(syn.source === 'itinerary' && syn.waypoints.length === 3,
      'synthesized itinerary places origin + located stop + destination (got ' + syn.waypoints.length + ')');
    t.assert(syn.waypoints[1].name === 'Lake' && syn.waypoints[2].name === 'End',
      'synthesized stops keep their order + names');
    t.assert(syn.pendingNames.length === 1 && syn.pendingNames[0] === 'Mystery',
      'a coordinate-less stop is queued for geocoding, not dropped');
    t.assert(syn.transportMode === 'cycle', 'the trip activity drives the synthesized profile');
    t.assert(loadHelpers().exports.resolveActiveRoute({ originLat: 41, originLon: 2 }).waypoints.length === 0,
      'synthesize is opt-in (default false) — no fabricated route without it');
    t.assert(loadHelpers().exports.resolveActiveRoute({ originLat: 41, originLon: 2 }, { synthesize: true }).waypoints.length === 1,
      'synthesize:true places the coordinate-bearing origin');

    // Stored home-coords fallback fills a coordinate-less origin.
    const home = loadHelpers({
      localStorage: { getItem: (k) => (k === 'user_location_coords' ? JSON.stringify({ lat: 40, lon: -3 }) : null) },
    }).exports.resolveActiveRoute({ origin: 'Home', destinationLat: 41, destinationLon: -4 }, { synthesize: true });
    t.assert(home.waypoints.length === 2 && home.waypoints[0].lat === 40,
      'a coordinate-less origin falls back to stored home coords');

    // Bridge exposure for the classic inlined consumers.
    t.assert(typeof h.resolveActiveRoute === 'function' && typeof h.findSavedRoute === 'function',
      'exports carry resolveActiveRoute + findSavedRoute');
  });

  await tester.group('resolveActiveRoute — an inline calculated route keeps its geometry + GPX', (t) => {
    const h = loadHelpers().exports;
    const feature = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3, 40], [-4, 41]] } };
    const r = h.resolveActiveRoute({
      routeId: '',
      route: {
        name: 'Manual Sierra',
        waypoints: [{ lat: 40, lon: -3, name: 'A' }, { lat: 41, lon: -4, name: 'B' }],
        routeFeature: feature,
        gpx: '<gpx/>',
        distance: 12.5,
      },
    }, { coordsOnly: true });
    t.assert(r.source === 'inline' && r.waypoints.length === 2,
      'the draft.route inline branch answers (user request: manual trips are routes too)');
    t.assert(r.routeFeature === feature,
      'the ORS geometry rides the inline route — same shape as a loaded one');
    t.assert(r.gpx === '<gpx/>', 'the literal GPX rides the inline route');
    t.assert(r.routeName === 'Manual Sierra', 'the calculated name is carried');

    // Absent inline route → nulls, never a fabricated geometry.
    const none = h.resolveActiveRoute({ routeId: '' });
    t.assert(none.routeFeature === null && none.gpx === null,
      'no inline route → null geometry + null GPX');
  });

  // ────────────────────────────────────────────────────────────────────
  // The inline record's OWN residue rule (user request 2026-09-21: "extend the
  // one-time reconcile to a stored trip's inline calculated route, so a draft
  // whose persisted route no longer matches its own points stops charting it").
  // Same reasoning as the association's: the record is DERIVED from the trip's
  // chain, and this branch is read before the association and the itinerary, so
  // an unguarded read makes the whole trip chart a line it is not on.
  await tester.group('staleInlineRoute — a derived record dies with its chain', (t) => {
    const h = loadHelpers().exports;
    const chain = (o) => Object.assign({
      activity: 'hike', origin: 'Madrid', originName: 'Madrid',
      originLat: 40.4168, originLon: -3.7038,
      destinationName: 'Toledo', destinationLat: 39.8628, destinationLon: -4.0273,
    }, o || {});
    const feat = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3.7, 40.4], [-4.03, 39.86]] } };
    const record = (wps, extra) => Object.assign({
      id: null, inline: true, name: 'Old Calculated Ridge',
      waypoints: wps, routeFeature: feat, gpx: '<gpx/>',
    }, extra || {});

    const residue = h.staleInlineRoute(chain({
      route: record([{ lat: 39.4699, lon: -0.3763, name: 'Waypoint 1' }, { lat: 41.6488, lon: -0.8891, name: 'Waypoint 2' }]),
    }));
    t.assert(residue.stale === true && residue.reason === 'chain-differs',
      'a calculated record for other places is residue: ' + JSON.stringify(residue));
    t.assert(residue.name === 'Old Calculated Ridge',
      'the verdict names the record it would drop, and report a caller can use');

    t.assert(h.staleInlineRoute(chain({
      route: record([{ lat: 40.4168, lon: -3.7038, name: 'Madrid' }, { lat: 39.8628, lon: -4.0273, name: 'Toledo' }]),
    })).reason === 'matches-chain',
      'a record that still describes the trip is kept (a repair must be able to decline)');

    // A snapshot, not a claim: LENGTH is part of the test, because a calculated
    // polyline still running through a stop the trip dropped is residue even
    // though both ends agree.
    t.assert(h.staleInlineRoute(chain({
      destinations: [{ name: 'Consuegra', lat: 39.46, lon: -3.6 }],
      route: record([{ lat: 40.4168, lon: -3.7038 }, { lat: 39.8628, lon: -4.0273 }]),
    })).stale === true,
      'a stop added to the trip after the calculation invalidates the record (the line misses it)');
    t.assert(h.staleInlineRoute(chain({
      route: record([{ lat: 40.4168, lon: -3.7038 }, { lat: 39.46, lon: -3.6 }, { lat: 39.8628, lon: -4.0273 }]),
    })).stale === true,
      'and a stop the trip no longer lists does too (the line still runs through it)');

    // Tolerance: the shared one (~5 km), so a geocode that landed a few hundred
    // metres off is the same spot, not a different trip's route.
    t.assert(h.staleInlineRoute(chain({
      route: record([{ lat: 40.4188, lon: -3.7018 }, { lat: 39.8648, lon: -4.0253 }]),
    })).stale === false,
      'a point within a few hundred metres is the SAME place (the record survives a re-geocode)');

    // Names are labels, not places: renaming a stop must not throw away a
    // routed track that cannot be regenerated offline.
    t.assert(h.staleInlineRoute(chain({
      route: record([{ lat: 40.4168, lon: -3.7038, name: 'Home' }, { lat: 39.8628, lon: -4.0273, name: 'Camp' }]),
    })).stale === false,
      'renaming a stop is not a different place (coordinates decide, never labels)');

    // Fail-soft in every unjudgeable direction.
    t.assert(h.staleInlineRoute(chain({})).reason === 'no-inline-route',
      'no inline record → nothing to judge');
    t.assert(h.staleInlineRoute(null).reason === 'no-draft', 'a missing draft is never stale');
    t.assert(h.staleInlineRoute(chain({
      route: { id: 'sr-1', name: 'Library route', waypoints: [{ lat: 39.4699, lon: -0.3763 }] },
    })).reason === 'library-route',
      'a record carrying a library id belongs to the association half, never to this one');
    t.assert(h.staleInlineRoute({
      destinationLat: 39.86, destinationLon: -4.02,
      route: record([{ lat: 39.4699, lon: -0.3763 }, { lat: 41.6488, lon: -0.8891 }]),
    }).reason === 'unplaced-start',
      'an UNPLACED start cannot align the chain → the record is kept (the same guard the association documents)');
    t.assert(h.staleInlineRoute(chain({
      route: { inline: true, waypoints: [{ lat: 40.4168, lon: -3.7038 }] },
    })).reason === 'not-comparable',
      'a record too short to be a chain is left alone');
    t.assert(h.staleInlineRoute(chain({ route: { inline: true, waypoints: [] } })).reason === 'no-inline-route',
      'an empty waypoint list is not a record to judge');

    // The read path is guarded by the SAME verdict — otherwise a device that
    // has not been swept yet still charts the residue line.
    const residueDraft = chain({
      route: record([{ lat: 39.4699, lon: -0.3763, name: 'Waypoint 1' }, { lat: 41.6488, lon: -0.8891, name: 'Waypoint 2' }]),
    });
    const read = h.resolveActiveRoute(residueDraft, { synthesize: true });
    t.assert(read.source === 'itinerary' && Math.abs(read.waypoints[0].lat - 40.4168) < 0.001,
      'the resolver refuses a residue record and answers with the trip\u2019s own chain (source ' + read.source + ')');
    t.assert(read.routeFeature === null,
      'and the refused record\u2019s ORS geometry cannot leak through — the trip is not drawn on that line');
    t.assert(h.resolveActiveRoute(chain({
      route: record([{ lat: 40.4168, lon: -3.7038, name: 'Madrid' }, { lat: 39.8628, lon: -4.0273, name: 'Toledo' }]),
    })).source === 'inline',
      'a matching record still wins the inline branch (a calculated route is never demoted to a straight chain)');

    // Order matters: a refused inline record must FALL THROUGH to the library
    // association, not shadow it. Getting this wrong would trade one wrong
    // route for another.
    const panel = { getRoutes: () => [{
      id: 'rm', name: 'The real one',
      waypoints: [{ lat: 40.4168, lon: -3.7038 }, { lat: 39.8628, lon: -4.0273 }],
    }] };
    const both = loadHelpers({ SavedRoutesPanel: panel }).exports.resolveActiveRoute(chain({
      routeId: 'rm',
      route: record([{ lat: 39.4699, lon: -0.3763 }, { lat: 41.6488, lon: -0.8891 }]),
    }), { synthesize: true });
    t.assert(both.source === 'saved' && both.routeName === 'The real one',
      'a refused inline record falls through to the association that DOES describe the trip (source ' + both.source + ')');
  });

  await tester.group('buildTripRoute — every trip owns a route (user requirement 2026-09)', (t) => {
    const h = loadHelpers().exports;

    // The minimum: a single placed start is already a route.
    const startOnly = h.buildTripRoute({
      originLat: 40.4, originLon: -3.7, originName: 'Home',
      activity: 'hike', tripName: 'Sierra',
    });
    t.assert(!!startOnly && startOnly.waypoints.length === 1,
      'a trip with only its start still gets a route record');
    t.assert(startOnly.id === null && startOnly.inline === true,
      'the record is trip-local (no library id) and inline');
    t.assert(startOnly.waypoints[0].name === 'Home' && startOnly.waypoints[0].lat === 40.4,
      'the start waypoint carries its name + coordinates');
    t.assert(startOnly.activity === 'hike' && startOnly.transportMode === 'walk',
      'the activity type rides the record and drives the routing profile');
    t.assert(startOnly.routeFeature === null && startOnly.gpx === null && startOnly.distance === null,
      'no calculation → no invented geometry or stats');

    // The full manual chain, including a middle stop whose coordinates live in
    // the flat keys the location picker writes (not in `destinations`).
    const chain = h.buildTripRoute({
      originLat: 40.4, originLon: -3.7, originName: 'Home',
      destinations: ['Lake'],
      'destination-1Lat': 41, 'destination-1Lon': -3.5, 'destination-1Name': 'Lake',
      'destination-1PointType': 'water',
      destinationLat: 41.5, destinationLon: -3.2, destinationName: 'Summit',
      activity: 'cycle',
    });
    t.assert(chain.waypoints.length === 3,
      'start + stop + destination are all in the record (got ' + chain.waypoints.length + ')');
    t.assert(chain.waypoints[1].name === 'Lake' && chain.waypoints[1].pointType === 'water',
      'the middle stop keeps its name + POI type');
    t.assert(chain.transportMode === 'cycle', 'the activity drives the transport profile');
    t.assert(chain.waypoints[2].name === 'Summit', 'the destination closes the chain');
    t.assert(chain.waypoints[0].name === 'Home' && chain.waypoints[1].lat === 41,
      'the record is in route order start → stops → destination');

    // A stop named but not placed stays in the chain by name, never dropped.
    const unplaced = h.buildTripRoute({
      originLat: 40.4, originLon: -3.7, destinations: ['Refugio'],
      destinationLat: 41, destinationLon: -3,
    });
    t.assert(unplaced.waypoints.length === 3 && unplaced.waypoints[1].name === 'Refugio'
      && typeof unplaced.waypoints[1].lat !== 'number',
      'a coordinate-less stop keeps its place in the chain');

    // Nothing to describe → null, never fabricated geometry.
    t.assert(h.buildTripRoute({}) === null && h.buildTripRoute(null) === null,
      'an empty trip gets no route record');

    // A calculated result is carried verbatim — a straight chain can never
    // replace a routed track.
    const feature = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-3, 40], [-4, 41]] } };
    const routed = h.buildTripRoute({
      originLat: 40, originLon: -3, destinationLat: 41, destinationLon: -4, activity: 'walk',
    }, {
      calculated: {
        name: 'Calculated', routeFeature: feature, gpx: '<gpx/>',
        distance: 12.5, duration: 3, ascent: 400, descent: 380, transportMode: 'cycle',
      },
    });
    t.assert(routed.routeFeature === feature && routed.gpx === '<gpx/>'
      && routed.distance === 12.5 && routed.ascent === 400,
      'a calculated result supplies the geometry + stats');
    t.assert(routed.transportMode === 'cycle' && routed.name === 'Calculated',
      'the calculated profile + name win over the trip defaults');

    // Round trip through the resolver: the record answers as the trip's route.
    const resolved = h.resolveActiveRoute({ route: chain, originLat: 40.4, originLon: -3.7 },
      { synthesize: true, coordsOnly: true });
    t.assert(resolved.source === 'inline' && resolved.waypoints.length === 3,
      'the record resolves as the trip route (source inline)');

    // A ROUND TRIP comes home (user report 2026-11-17): the chain closes at the
    // origin once, and the synthesized Active Trip route does too.
    const loop = h.buildTripRoute({
      originLat: 40.4, originLon: -3.7, originName: 'Home',
      destinationLat: 41.5, destinationLon: -3.2, destinationName: 'Summit',
      roundTrip: true, activity: 'walk',
    });
    t.assert(loop.waypoints.length === 3 && loop.waypoints[2].name === 'Home'
      && loop.waypoints[2].lat === 40.4,
      'a round trip closes its route record back at the origin (got '
        + loop.waypoints.length + ' waypoints)');
    const loopSynth = h.resolveActiveRoute({
      originLat: 40, originLon: -3, destinationLat: 41, destinationLon: -4, roundTrip: true,
    }, { synthesize: true, coordsOnly: true });
    t.assert(loopSynth.waypoints.length === 3 && loopSynth.waypoints[2].lat === 40,
      'and the synthesized active-trip route comes home too (got '
        + loopSynth.waypoints.length + ')');
    const oneWay = h.buildTripRoute({
      originLat: 40.4, originLon: -3.7, destinationLat: 41.5, destinationLon: -3.2,
    });
    t.assert(oneWay.waypoints.length === 2,
      'a one-way trip keeps a one-way route (no invented return)');

    t.assert(typeof loadHelpers().win.RouteUiHelpers.buildTripRoute === 'function',
      'the window bridge carries buildTripRoute for the classic designer');
  });

  await tester.group('a trip-owned record keeps the geocode queue for its named stops', (t) => {
    const h = loadHelpers().exports;
    const record = h.buildTripRoute({
      originLat: 40.4, originLon: -3.7, destinations: ['Refugio'],
      destinationLat: 41, destinationLon: -3,
    });
    const r = h.resolveActiveRoute({ route: record, originLat: 40.4, originLon: -3.7 },
      { synthesize: true, coordsOnly: true });
    t.assert(r.pendingNames.length === 1 && r.pendingNames[0] === 'Refugio',
      'a name-only waypoint is queued for forward-geocoding, not lost');
  });

  await tester.group('projectRouteSvg — the ONE route-shape projection', (t) => {
    const h = loadHelpers().exports;

    // Stretch (the in-app mini maps): bounds fill the padded box, north up.
    // P1 = south-west, P2 = north-east.
    const box = h.projectRouteSvg([
      { lat: 40, lon: -4 },
      { lat: 41, lon: -3 },
    ], { width: 100, height: 100, pad: 10, aspect: 'stretch' });
    t.assert(box.pathD === 'M10.00 90.00 L90.00 10.00',
      'stretch maps the bounds onto the padded box with north up (got ' + box.pathD + ')');
    t.assert(box.start && box.start.x === 10 && box.start.y === 90, 'start = first point');
    t.assert(box.end && box.end.x === 90 && box.end.y === 10, 'end = last point');
    t.assert(box.dots.length === 2 && box.dots[0].isFirst && box.dots[1].isLast,
      'dots carry order + first/last flags');
    t.assert(box.empty === false, 'a 2-point route is not empty');

    // Meet (the PDF export): uniform scale + centring — a due-east leg stays
    // flat and centred, and never stretches to the padded edges.
    const meet = h.projectRouteSvg([
      { lat: 40, lon: -3 },
      { lat: 40, lon: -1 },
    ], { width: 100, height: 100, pad: 10, aspect: 'meet' });
    t.assert(Math.abs((meet.end.x - meet.start.x) - 80) < 0.01,
      'meet scales by the tighter axis (uniform, 80 units wide)');
    t.assert(Math.abs(meet.start.y - 50) < 0.001 && Math.abs(meet.end.y - 50) < 0.001,
      'meet centres the flat leg on the box midline');

    // Guards: <2 valid points or bad input → empty, never a throw.
    t.assert(h.projectRouteSvg([{ lat: 40, lon: -3 }]).empty === true,
      'a single point projects nothing');
    t.assert(h.projectRouteSvg(null).empty === true && h.projectRouteSvg(undefined).pathD === '',
      'absent points are empty, not a throw');
    t.assert(h.projectRouteSvg([{ lat: 40, lon: -3 }, { lat: NaN, lon: 2 }]).empty === true,
      'non-finite coordinates are skipped before the bounds math');
    t.assert(h.projectRouteSvg([{ lat: 0, lon: 0 }, { lat: 0, lon: 0 }]).empty === false,
      'identical points project without dividing by zero');

    // Bridge exposure for the classic inlined consumers (the AFT card, the
    // preview card, SavedRoutesPanel all read it off window.RouteUiHelpers).
    t.assert(typeof loadHelpers().win.RouteUiHelpers.projectRouteSvg === 'function',
      'the window bridge carries projectRouteSvg');
  });

  // A route with no routing ETA used to print `--` for its Duration even when
  // its distance and shape were both known. The estimate is the pace engine's
  // gradient-adjusted walking time over the route's own profile, and
  // routeDurationDisplay is the ONE place that decides whether the printed
  // figure is measured or derived.
  await tester.group('duration: the measured ETA wins, otherwise the shared estimate', (t) => {
    const { exports: h } = loadHelpers();
    const flatRoute = {
      activity: 'hike', distance: 10,
      waypoints: [{ lat: 40.0, lon: -3.0 }, { lat: 40.1, lon: -3.1 }]
    };
    const flat = h.estimateRouteDurationSec(flatRoute, null);
    t.assert(!!flat && flat.source === 'pace', 'no profile → the flat activity pace prices the route');
    t.assert(flat && flat.sec === Math.round((10 / 4.5) * 3600),
      'hiking prices at 4.5 km/h (got ' + (flat && flat.sec) + 's)');
    t.assert(flat && flat.estimated === true, 'the result is flagged as an estimate');

    // With a profile AND the pace engine, the profile prices it.
    const profRoute = {
      activity: 'hike', distance: 10,
      routeFeature: { geometry: { coordinates: [[-3.0, 40.0, 1000], [-3.05, 40.05, 1200], [-3.1, 40.1, 1400]] } }
    };
    const calls = [];
    const eng = {
      etaForProfile: function (pts, km, kph) {
        calls.push({ pts: pts, km: km, kph: kph });
        return { hours: 3, avgKph: 3.33 };
      }
    };
    const withEng = loadHelpers({ PaceEngine: eng });
    const est = withEng.exports.estimateRouteDurationSec(profRoute, null);
    t.assert(est && est.sec === 10800 && est.source === 'profile',
      'the pace engine prices the route profile (3h → 10800s)');
    t.assert(calls.length === 1 && calls[0].km === 10 && calls[0].kph === 4.5
      && calls[0].pts.length === 3 && calls[0].pts[0].elev === 1000,
      'the engine receives the profile, the distance and the activity pace');

    // No distance → nothing to price (never a fabricated zero).
    t.assert(h.estimateRouteDurationSec({ activity: 'hike', waypoints: [] }, null) === null,
      'a route with no length yields no estimate');

    // Display provenance — the one rule every duration surface reads.
    const measured = h.routeDurationDisplay({ activity: 'hike', distance: 10, duration: 5400 }, null);
    t.assert(measured.text === '1h 30m' && measured.estimated === false,
      'a routed duration prints as measured (got ' + measured.text + ')');
    const derived = h.routeDurationDisplay(flatRoute, null);
    t.assert(/^~/.test(derived.text) && derived.estimated === true,
      'a derived duration carries the ~ marker (got ' + derived.text + ')');
    const empty = h.routeDurationDisplay({ activity: 'hike' }, null);
    t.assert(empty.text === '--' && empty.estimated === false,
      'a route with no length prints the placeholder, unmarked (got ' + empty.text + ')');

    // Bridge exposure for the classic inlined widgets (the Trip Route card and
    // its full panel both read these off window.RouteUiHelpers).
    t.assert(typeof loadHelpers().win.RouteUiHelpers.routeDurationDisplay === 'function'
      && typeof loadHelpers().win.RouteUiHelpers.estimateRouteDurationSec === 'function',
      'both duration helpers ride the window bridge');
  });

  // ── The route LINE and the step list: one owner for both ────────────────
  // Three surfaces used to resolve "the route's line" privately (the
  // trip-designer card, the Trip Route card and the Trip Route full panel) and
  // two rendered the step list privately. The full panel kept drawing the stop
  // hops while a calculated route existed (user report), which is exactly what
  // the shared rule prevents.
  await tester.group('route line + step list — geometry first, one renderer', (t) => {
    const { exports: h } = loadHelpers();
    const geo = [[-3.10, 40.10], [-3.55, 40.45], [-3.40, 40.60], [-3.30, 40.30]];
    const stops = [{ lat: 40.10, lon: -3.10 }, { lat: 40.30, lon: -3.30 }];
    const routed = {
      routeFeature: {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: geo },
        properties: { segments: [
          { steps: [{ instruction: 'Head <b>north</b>', distance: 640 }] },
          { steps: [{ instruction: 'Arrive', distance: 2500 }] }
        ] }
      },
      waypoints: stops
    };

    // Geometry wins over the stop chain, in GeoJSON order.
    const line = h.routeLinePoints(routed, stops);
    t.assert(line.length === geo.length && line[1].lat === geo[1][1] && line[1].lon === geo[1][0],
      'geometry resolves in [lon,lat] → { lat, lon } order, every vertex intact');
    t.assert(h.routeLineLatLngs(routed, [[0, 0]])[1][0] === geo[1][1],
      'the Leaflet pair form flips the same way');
    t.assert(h.routeLinePoints({ waypoints: stops }, stops) === stops,
      'with no geometry the stop chain is the fallback (a manual trip keeps its hops)');

    // Thinning keeps both ends and never invents a shape.
    const thinned = h.routeLinePoints(routed, stops, 3);
    t.assert(thinned.length === 3 && thinned[0].lat === line[0].lat
      && thinned[2].lat === line[line.length - 1].lat,
      'the cap thins the line evenly and keeps its first/last point');

    // A malformed geometry is skipped, not fabricated.
    const broken = { routeFeature: { geometry: { coordinates: [['x', 'y'], [1], null, [-3.2, 40.2], [-3.3, 40.3]] } } };
    t.assert(h.routeLinePoints(broken, stops).length === 2,
      'non-numeric coordinates are dropped (never a fabricated vertex)');
    t.assert(h.routeLinePoints({ routeFeature: { geometry: { coordinates: [[0, 0]] } } }, stops) === stops,
      'a single-point geometry is not a line, so the fallback stands');
    t.assert(h.routeLineLatLngs(null, [[1, 2]]).length === 1
      && h.routeLinePoints(null, null).length === 0,
      'a missing route never throws');

    // Steps: flattened across segments, in travel order.
    t.assert(h.routeSteps(routed).length === 2
      && h.routeSteps(routed)[0].instruction === 'Head <b>north</b>',
      'steps flatten across segments in order');
    t.assert(h.routeSteps({}).length === 0 && h.routeSteps(null).length === 0,
      'a route with no calculated steps reports none');
    t.assert(h.routeStepDistanceLabel(640) === '640 m' && h.routeStepDistanceLabel(1250) === '1.3 km',
      'step distances use the shared m/km unit rule');

    // The renderer: semantic <ol>, escaped instructions, caller-owned classes.
    const html = h.routeStepsHtml(routed, { prefix: 'x-step' });
    t.assert(/^<ol class="x-step-list">/.test(html) && (html.match(/class="x-step-row"/g) || []).length === 2,
      'the list is a semantic <ol> of rows under the caller\u2019s class prefix');
    t.assert(html.indexOf('Head north') !== -1 && html.indexOf('<b>') === -1,
      'a provider\u2019s markup is stripped and the text escaped at one boundary');
    t.assert(/class="x-step-dist">640 m</.test(html) && /class="x-step-dist">2.5 km</.test(html),
      'each row carries its own distance');
    t.assert(h.routeStepsHtml({ waypoints: stops }) === '',
      'no steps ⇒ an empty string, so a caller never inserts an empty list');
    t.assert(h.routeStepsHtml({ routeFeature: { properties: { segments: [{ steps: [{}] }] } } })
      .indexOf('Continue') !== -1,
      'a step with no instruction falls back to the shared Continue copy');

    // Bridge exposure (the classic consumers — the two route widgets and the
    // Saved Routes panel — all read these off window.RouteUiHelpers).
    const b = loadHelpers().win.RouteUiHelpers;
    t.assert(typeof b.routeLinePoints === 'function' && typeof b.routeLineLatLngs === 'function'
      && typeof b.routeSteps === 'function' && typeof b.routeStepsHtml === 'function',
      'the line + step seams ride the window bridge');
  });

  // Grouping (user request 2026-11-19: "group the step-by-step list by leg or
  // distance"). A long route is a wall of rows otherwise; the router already
  // states the legs, so the renderer heads each one and divides a long leg.
  await tester.group('routeStepsHtml — legs and distance markers', (t) => {
    const { exports: h } = loadHelpers();
    const twoLegs = {
      waypoints: [{ name: 'Start' }, { name: 'Middle' }, { name: 'End' }],
      routeFeature: { properties: { segments: [
        { distance: 12000, steps: [
          { instruction: 'Go', distance: 6000 },
          { instruction: 'Turn', distance: 6000 }
        ] },
        { distance: 3000, steps: [{ instruction: 'Arrive', distance: 3000 }] }
      ] } }
    };
    const html = h.routeStepsHtml(twoLegs, { prefix: 'g-step' });
    t.assert((html.match(/class="g-step-leg"/g) || []).length === 2,
      'each router segment becomes a leg header');
    t.assert(html.indexOf('Start \u2192 Middle') !== -1 && html.indexOf('Middle \u2192 End') !== -1,
      'a leg names the two waypoints it joins');
    t.assert(/g-step-num" aria-hidden="true">3</.test(html),
      'step numbers keep counting across legs');

    const oneLeg = {
      routeFeature: { properties: { segments: [
        { steps: [
          { instruction: 'A', distance: 6000 },
          { instruction: 'B', distance: 6000 },
          { instruction: 'C', distance: 1000 }
        ] }
      ] } }
    };
    const flat = h.routeStepsHtml(oneLeg, { prefix: 'g-step' });
    t.assert(flat.indexOf('g-step-leg') === -1, 'one leg needs no header');
    t.assert(flat.indexOf('g-step-mark') !== -1 && flat.indexOf('At 10 km') !== -1,
      'a long leg is divided at the 10 km mark');

    const ragged = {
      waypoints: [{ name: 'Start' }, { name: 'End' }],
      routeFeature: { properties: { segments: [
        { steps: [{ instruction: 'Only', distance: 10 }] },
        { steps: [] }
      ] } }
    };
    t.assert(h.routeStepsHtml(ragged, { prefix: 'g-step' }).indexOf('g-step-leg') === -1,
      'a grouping that would drop steps falls back to the flat list');
  });

  // Where a stop sits ON the line — ONE rule for every surface that pins stops
  // (user request: the Trip Route panel, the designer card and the Map panel
  // must mark the same points). The router's `properties.way_points` is the
  // authority — it is the vertex the route actually passes through — with
  // projection and the stop's own coordinate as the honest fallbacks.
  await tester.group('routeStopPositions — where each stop sits on the line', (t) => {
    const { exports: h } = loadHelpers();
    const geo = [[-3.10, 40.10], [-3.20, 40.20], [-3.30, 40.30], [-3.90, 40.90]];
    const stops = [
      { lat: 40.10, lon: -3.10, name: 'Trailhead' },
      { lat: 40.21, lon: -3.21, name: 'Spring' },
      { lat: 40.90, lon: -3.90, name: 'Summit' }
    ];
    const feature = (wayPoints) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: geo },
      // ORS: one geometry index per waypoint it was sent, in request order.
      properties: wayPoints ? { way_points: wayPoints } : {}
    });
    const routed = { routeFeature: feature([0, 1, 3]), waypoints: stops };

    const pos = h.routeStopPositions(routed);
    t.assert(pos.length === 3, 'every located stop is resolved');
    t.assert(pos[0].role === h.ROUTE_ROLE.ORIGIN && pos[2].role === h.ROUTE_ROLE.DEST
      && pos[1].role === h.ROUTE_ROLE.WAYPOINT,
      'the ends wear origin/dest and the stop between them is a waypoint');
    t.assert(pos[1].lat === 40.20 && pos[1].lon === -3.20 && pos[1].snapped === true,
      'the router\u2019s own index wins — the stop sits on the vertex the route passes '
        + 'through, not on the coordinate that was typed (' + pos[1].lat + ', ' + pos[1].lon + ')');
    t.assert(pos[1].name === 'Spring' && pos[1].index === 1,
      'a position keeps its name and its place in the caller\u2019s list (the ordinal a pin shows)');
    // geoIndex is the vertex the position was resolved to — the ordinal a
    // surface that places marks BY VERTEX needs (the elevation profile puts its
    // stop mark on the vertex the pin uses), so it is part of this contract.
    t.assert(pos[0].geoIndex === 0 && pos[1].geoIndex === 1 && pos[2].geoIndex === 3,
      'the router\u2019s own indices are reported as geoIndex (got '
        + pos.map((p) => p.geoIndex).join(',') + ')');

    // A length mismatch means those indices describe a DIFFERENT stop list:
    // refuse them and project the stop onto the nearest vertex instead.
    const mismatched = { routeFeature: feature([0, 1]), waypoints: stops };
    const projected = h.routeStopPositions(mismatched);
    t.assert(projected[1].lat === 40.20 && projected[1].snapped === true,
      'a partial way_points list is refused (never attributed to the wrong vertex), '
        + 'and the stop is projected onto the line');
    t.assert(projected[1].geoIndex === 1,
      'the projected vertex is reported too, so a by-ordinal surface lands on '
        + 'the same one (got ' + projected[1].geoIndex + ')');

    // No geometry at all (an imported track, a straight-line trip chain): the
    // stop\u2019s own coordinate is the honest answer, and it says so.
    const own = h.routeStopPositions({ waypoints: stops });
    t.assert(own.length === 3 && own[1].lat === 40.21 && own[1].snapped === false,
      'without geometry a stop keeps its own coordinate, marked unsnapped');
    t.assert(own[0].geoIndex === -1 && own[1].geoIndex === -1,
      'and reports NO vertex (-1) rather than a fabricated ordinal');

    // Unlocatable stops are dropped — and the survivors keep their ORIGINAL
    // index, so a pin reading \u201c3\u201d is still the third stop.
    const sparse = { waypoints: [stops[0], { name: 'No coords' }, stops[1], stops[2]] };
    const kept = h.routeStopPositions(sparse);
    t.assert(kept.length === 3 && kept[1].index === 2 && kept[2].index === 3,
      'a coordinate-less stop is dropped, never placed by guesswork, and the ordinals do not shift');

    // An out-of-range router index falls back to projection rather than a crash.
    const wild = { routeFeature: feature([0, 99, -1]), waypoints: stops };
    const safe = h.routeStopPositions(wild);
    t.assert(safe.length === 3 && safe[1].snapped === true && safe[1].lat === 40.20,
      'an index outside the geometry is repaired by projection (no crash, no wrong pin)');

    t.assert(h.routeStopPositions({ waypoints: [] }).length === 0
      && h.routeStopPositions(null).length === 0
      && h.routeStopPositions({}).length === 0,
      'an empty or missing route resolves to nothing');
    t.assert(typeof loadHelpers().win.RouteUiHelpers.routeStopPositions === 'function',
      'the rule rides the window bridge for the classic consumers');
  });

  await tester.group('routeCoveredEndIndex — the walked track ends at the last CHECK-IN', (t) => {
    const h = loadHelpers().exports;
    // A three-stop route whose geometry the stops sit on (indices 0 / 4 / 9).
    const stops = [
      { lat: 40.00, lon: -3.00 },
      { lat: 40.02, lon: -3.02 },
      { lat: 40.04, lon: -3.04 },
    ];
    const feature = (wp) => ({
      geometry: { coordinates: [
        [-3.00, 40.00], [-3.005, 40.005], [-3.01, 40.01], [-3.015, 40.015], [-3.02, 40.02],
        [-3.025, 40.025], [-3.03, 40.03], [-3.035, 40.035], [-3.04, 40.04], [-3.045, 40.045],
      ] },
      properties: { way_points: wp },
    });
    const route = { routeFeature: feature([0, 4, 9]), waypoints: stops };
    const pos = h.routeStopPositions(route);
    t.assert(pos.length === 3 && pos[0].geoIndex === 0 && pos[1].geoIndex === 4 && pos[2].geoIndex === 9,
      'the fixture places the stops on vertices 0 / 4 / 9 (got ' + pos.map((p) => p.geoIndex).join(',') + ')');

    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [], lineLength: 10 }) === -1,
      'no check-ins → nothing is behind the user (no split)');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [0], lineLength: 10 }) === 0,
      'one check-in at the START → the split sits on the origin vertex');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [0, 1], lineLength: 10 }) === 4,
      'the covered track ends at the LAST checked-in stop, not the one still ahead');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [1], lineLength: 10 }) === 4,
      'a single check-in mid-route covers the legs already behind that stop');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [0, 2], lineLength: 10 }) === 9,
      'the FURTHEST checked-in stop wins, whatever order the records arrive in');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [0, 1, 2], lineLength: 10, complete: true }) === 9,
      'a COMPLETE trip ends on the last vertex — nothing is left dashed');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [0, 1, 2], lineLength: 10 }) === 9,
      'without the complete flag the last stop still ends the covered track');

    // Degrades honestly instead of guessing.
    const noGeo = h.routeStopPositions({ waypoints: stops });
    t.assert(h.routeCoveredEndIndex({ stopPositions: noGeo, doneIndices: [1], lineLength: 10 }) === -1,
      'a stop the line cannot place yields no split rather than a guessed vertex');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [7], lineLength: 10 }) === -1,
      'a checked-in index with no matching stop yields no split');
    t.assert(h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: [0, 1], lineLength: 4 }) === -1,
      'a vertex beyond the drawn line is refused');
    t.assert(h.routeCoveredEndIndex({ stopPositions: null, doneIndices: [0], lineLength: 10 }) === -1
      && h.routeCoveredEndIndex({ stopPositions: pos, doneIndices: null, lineLength: 10 }) === -1,
      'missing inputs resolve to "no split"');

    // The list DROPS a stop with no coordinates, so the match must be by the
    // waypoint's own index — matching by array position would have slid every
    // later stop by one and put the split on the wrong vertex.
    // The router's `way_points` describe the LOCATED stops, so the fixture
    // lists the two vertices those two stops actually sit on.
    const gapped = { routeFeature: feature([0, 9]), waypoints: [stops[0], { name: 'no coords' }, stops[2]] };
    const gappedPos = h.routeStopPositions(gapped);
    t.assert(gappedPos.length === 2 && gappedPos[1].index === 2,
      'an unlocated stop is dropped but the survivors keep their waypoint index');
    t.assert(h.routeCoveredEndIndex({ stopPositions: gappedPos, doneIndices: [2], lineLength: 10 }) === 9,
      'the split follows the located stop at waypoint index 2 (never the array slot)');
    t.assert(h.routeCoveredEndIndex({ stopPositions: gappedPos, doneIndices: [1], lineLength: 10 }) === -1,
      'checking in the stop with NO coordinates cannot move the split');

    // A MANUAL chain (no calculated geometry) is drawn from the located stops
    // themselves, so its split is a position ON that chain — `geoIndex` is -1
    // for every stop there, and reading it would leave a hand-built route with
    // no track at all however many stops the user checked in.
    const chain = h.routeStopPositions({ waypoints: stops });
    t.assert(chain.every((p) => p.geoIndex === -1),
      'a geometry-less route carries no geometry index for its stops');
    t.assert(h.routeCoveredEndIndex({ stopPositions: chain, doneIndices: [0], lineLength: 3, stopChain: true }) === 0,
      'on the stop chain the split is the checked-in stop\u2019s position on the line');
    t.assert(h.routeCoveredEndIndex({ stopPositions: chain, doneIndices: [1], lineLength: 3, stopChain: true }) === 1,
      'and it follows the last check-in along the chain');
    t.assert(h.routeCoveredEndIndex({ stopPositions: chain, doneIndices: [2], lineLength: 1, stopChain: true }) === -1,
      'a chain position past the drawn line is refused (never an out-of-range slice)');
    t.assert(h.routeCoveredEndIndex({ stopPositions: chain, doneIndices: [0, 1, 2], lineLength: 3, stopChain: true, complete: true }) === 2,
      'a finished chain trip is covered to its last vertex');

    t.assert(typeof loadHelpers().win.RouteUiHelpers.routeCoveredEndIndex === 'function',
      'the rule rides the window bridge for the classic consumers');
  });

  // ── activityLabel: the activity label is localized COPY, not data ───────
  // ACTIVITY_LABELS is the English vocabulary an export / a route name / a PDF
  // read; a visible label used to index it directly, so a Spanish surface said
  // "Hiking". activityLabel() is the one resolver, and the two cases it must
  // NOT translate are the reason it exists at all: a custom activity's name is
  // the user's own, and an unknown id belongs to the caller's vocabulary.
  await tester.group('activityLabel — localized label, verbatim custom name', (t) => {
    const { exports: h } = loadHelpers();
    const esT = (key, fallback) => ({
      'route.activity.hiking': 'Senderismo',
      'route.activity.cycling': 'Ciclismo',
      'route.activity.running': 'Carrera',
      'route.activity.walking': 'Caminata',
      'route.activity.custom': 'Personalizada',
    }[key] || fallback);

    t.assert(h.activityLabel('hiking', { t: esT }) === 'Senderismo', 'hiking → Senderismo');
    t.assert(h.activityLabel('cycling', { t: esT }) === 'Ciclismo', 'cycling → Ciclismo');
    t.assert(h.activityLabel('running', { t: esT }) === 'Carrera', 'running → Carrera');
    t.assert(h.activityLabel('walking', { t: esT }) === 'Caminata', 'walking → Caminata');
    // Case-insensitive id (route rows carry whatever the importer wrote).
    t.assert(h.activityLabel('HIKING', { t: esT }) === 'Senderismo', 'the id is matched case-insensitively');
    // A custom activity's typed name is DATA: never translated, never replaced.
    t.assert(h.activityLabel('custom', { t: esT, customName: 'Surfeo de nieve' }) === 'Surfeo de nieve',
      'a custom activity keeps the name the user typed');
    t.assert(h.activityLabel('custom', { t: esT }) === 'Personalizada',
      'a custom activity with no name still gets the localized generic');
    t.assert(h.activityLabel('custom', { t: esT, customName: '   ' }) === 'Personalizada',
      'a whitespace-only custom name does not render as a blank label');
    // An unknown id passes through rather than being guessed at.
    t.assert(h.activityLabel('skateboarding', { t: esT }) === 'skateboarding',
      'an unknown activity id is passed through');
    // With no translator the English vocabulary is the fallback, so a build
    // without the dict still says "Hiking" rather than nothing.
    const noT = (k) => k;
    t.assert(h.activityLabel('hiking', { t: noT }) === 'Hiking', 'an unresolvable key falls back to the English label');
    t.assert(h.activityLabel('hiking', { t: () => '' }) === 'Hiking', 'an empty translation falls back too');
    t.assert(h.ACTIVITY_LABELS.hiking === 'Hiking',
      'ACTIVITY_LABELS stays the English vocabulary (exports + route names read it)');
    t.assert(h.ACTIVITY_LABEL_KEYS.hiking === 'route.activity.hiking'
      && Object.keys(h.ACTIVITY_LABEL_KEYS).length === 4,
      'ACTIVITY_LABEL_KEYS covers exactly the four canonical activities');
  });

  await tester.group('round trip closing stop \u2014 one rule for the pane and the chain', (t) => {
    const h = loadHelpers().exports;
    const two = [
      { lat: 40.0, lon: -3.0, name: 'Start' },
      { lat: 40.2, lon: -3.2, name: 'Finish' }
    ];
    const closed = h.routeRoundTripWaypoints({ roundTrip: true, originName: 'Trailhead' }, two);
    t.assert(closed.length === 3 && closed[2].name === 'Start' && closed[2].lat === 40.0,
      'a round trip gains its origin as the last stop');
    t.assert(two.length === 2, 'the caller\u2019s list is not mutated');
    const home = h.routeRoundTripWaypoints({ roundTrip: true }, [
      { lat: 40.0, lon: -3.0, name: 'Start' },
      { lat: 40.0001, lon: -3.0001, name: 'Home' }
    ]);
    t.assert(home.length === 2, 'a route that already ends at the origin is left alone');
    t.assert(h.routeRoundTripWaypoints({}, two).length === 2, 'a one-way trip is left alone');
  });

  await tester.group('previewPois \u2014 the saved places a preview map may draw', (t) => {
    const loaded = loadHelpers();
    const h = loaded.exports;
    const wps = [
      { lat: 40.0, lon: -3.0, name: 'Start' },
      { lat: 40.2, lon: -3.2, name: 'Finish' }
    ];
    const pois = [
      { id: 'spring', lat: 40.5, lon: -3.5, name: 'Spring' },
      { id: 'town', lat: 40.0, lon: -3.0, name: 'Town' },          // already a route stop
      { id: 'dupe', lat: 40.5, lon: -3.5, name: 'Spring again' },  // same coordinate
      { id: 'strings', lat: '40.7', lon: '-3.7', name: 'String coords' },
      { id: 'nowhere', name: 'No coordinates' },
      { id: 'nulls', lat: null, lon: null, name: 'Nulls' },
      null
    ];
    const got = h.previewPois(pois, wps);
    t.assert(got.length === 2 && got[0].id === 'spring' && got[1].id === 'strings',
      'only usable, unique, non-stop POIs survive (got ' + got.map((p) => p && p.id).join(',') + ')');
    t.assert(pois.length === 7, 'the caller\u2019s list is not mutated');
    t.assert(h.previewPois(pois, null).map((p) => p.id).join(',') === 'spring,town,strings',
      'without a route the (still valid) stop-like POI is drawn \u2014 nothing is dropped for not matching');
    t.assert(h.previewPois([], wps).length === 0 && h.previewPois(null, null).length === 0,
      'empty or missing lists yield no pins instead of throwing');
    const nearStop = h.previewPois([{ id: 'nudge', lat: 40.000001, lon: -3.000001 }], wps);
    t.assert(nearStop.length === 0,
      'a POI within 5 decimals of a stop counts as the same point (no double pin)');
    t.assert(typeof (loaded.win.RouteUiHelpers || {}).previewPois === 'function',
      'and the transitional window.RouteUiHelpers bridge exposes it too');
  });

  await tester.group('nearby saved places \u2014 one radius, one count', (t) => {
    const { exports: h } = loadHelpers();
    t.assert(h.POI_NEARBY_MAX_KM === 2, 'the radius is published once (2 km)');
    const near = { id: 'spring', lat: 40.0005, lon: -3.0, name: 'Spring' };  // ~55 m away
    const far = { id: 'peak', lat: 40.05, lon: -3.0, name: 'Peak' };         // ~5.5 km away
    const hits = h.poisWithinKm([far, near], 40.0, -3.0);
    t.assert(hits.length === 1 && hits[0].poi.id === 'spring' && hits[0].km > 0 && hits[0].km <= 2,
      'only a place inside the shared radius is nearby');
    const wider = h.poisWithinKm([far, near], 40.0, -3.0, 10);
    t.assert(wider.length === 2 && wider[0].poi.id === 'spring',
      'a wider radius includes it, and the nearest comes first');
    t.assert(h.poisWithinKm([{ id: 'x', lat: 'nope', lon: 0 }], 40, -3).length === 0
      && h.poisWithinKm(null, 40, -3).length === 0
      && h.poisWithinKm([near], NaN, -3).length === 0,
      'bad input yields no hits instead of throwing');
    const routed = h.routePoisNearby([{ lat: 40.0, lon: -3.0 }, { lat: 40.0004, lon: -3.0 }], [near, far]);
    t.assert(routed.length === 1 && routed[0].poi.id === 'spring',
      'a place near TWO stops of the route is counted once');
    t.assert(typeof routed[0].routeKm === 'number' && routed[0].routeKm > 0
      && routed[0].routeKm <= h.POI_NEARBY_MAX_KM,
      'the answer states the distance TO the route, not only that it is inside the radius');
    // Beside the middle of a leg counts, and the distance is to that leg (the
    // rule would have reported ~5 km if it measured only to the stops).
    const legMid = { id: 'mid', lat: 40.0002, lon: -3.0, name: 'Mid-leg spring' };
    const legHit = h.routePoisNearby([{ lat: 40.0, lon: -3.0 }, { lat: 40.01, lon: -3.0 }], [legMid]);
    t.assert(legHit.length === 1 && legHit[0].routeKm < 0.1,
      'a place beside a leg reports its distance to the LINE');
    const fromArrays = h.routePoisNearby([[40.0, -3.0], [40.01, -3.0]], [legMid]);
    t.assert(fromArrays.length === 1 && fromArrays[0].routeKm < 0.1,
      'route line [lat,lon] arrays count the same as {lat,lon} points');
    // No list given: read the owner's cache, so a surface without a store
    // handle (the Nearby Trails card) still gets the same answer.
    const store = {
      getItem: function (k) {
        return k.indexOf('td_poi_places') !== -1 ? JSON.stringify({ pois: [near] }) : null;
      }
    };
    const fromCache = loadHelpers({ localStorage: store }).exports
      .routePoisNearby([{ lat: 40.0, lon: -3.0 }]);
    t.assert(fromCache.length === 1 && fromCache[0].poi.id === 'spring',
      'with no list it reads the saved-place cache through the same rule');
  });

  await tester.group('file parses cleanly', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8');
    let ok = true, err = null;
    try { new Function(src.replace(/^export /gm, '')); } catch (e) { ok = false; err = e.message; }
    t.assert(ok, 'route-ui-helpers.mjs parses — ' + (err || 'none'));
  });

  return tester.report();
}

runTests().then(ok => process.exit(ok ? 0 : 1)).catch((e) => { console.error(e); process.exit(2); });
