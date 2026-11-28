/**
 * distance.tests.js — one distance for the strip, the row and the field.
 * ======================================================================
 *
 * User report 2026-11: with a start and a destination picked, the WHERE strip
 * said "≈ 13 km round trip", the Trip Summary row said 6.6 km and the Details
 * distance field was EMPTY. Three surfaces, two answers and one blank.
 *
 * `tdTripDistanceLabel` (form.mjs) is the one rule the row and the pill read;
 * it now includes the return leg for a round trip, and the Details field is
 * prefilled from the same number through `tdTripDistanceLabel.km` instead of
 * only from a typed distance.
 *
 * Run: node js/views/trip-designer/distance.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function stripImports(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '');
}

function makeSandbox(state) {
  const sb = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp, setTimeout, clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = {
    activeElement: null,
    getElementById() { return null; },
    querySelector() { return null; },
    addEventListener() {},
    createElement() {
      return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} };
    },
  };
  sb.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  // Every point pair measures the same 5 km leg, so the expected numbers are
  // arithmetic and not a second copy of the haversine formula.
  sb.RouteUiHelpers = {
    orderedTripPoints(st) { return (st && st.__points) || []; },
    haversineKm() { return 5; },
  };
  sb.tdFormatRouteDist = (km) => Number(km).toFixed(1) + ' km';
  sb._tdDistFmt = (km) => (km < 10 ? String(Math.round(km * 10) / 10) : String(Math.round(km)));
  sb.tdResolveBadgeText = (key, fallback) => fallback;
  sb.tdTripAscentLabel = () => '';
  sb.tdGetState = () => state;
  vm.createContext(sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(__dirname, 'form.mjs'), 'utf8')), sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(__dirname, 'flash.mjs'), 'utf8')), sb);
  return sb;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + name + ' — ' + (e && e.message)); }
}

const chain = {
  originLat: 1, originLon: 1, destinationLat: 2, destinationLon: 2,
  distance: 0, distanceSource: '',
  __points: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }],
};

check('a one-way chain measures start → end once', () => {
  const sb = makeSandbox(Object.assign({}, chain));
  assert.strictEqual(sb.tdTripDistanceLabel.km(sb.tdGetState()), 5);
  assert.strictEqual(sb.tdTripDistanceLabel(sb.tdGetState()), '5.0 km');
});

check('a round trip measures the return leg too', () => {
  const st = Object.assign({}, chain, { roundTrip: true });
  const sb = makeSandbox(st);
  assert.strictEqual(sb.tdTripDistanceLabel.km(sb.tdGetState()), 10);
  assert.strictEqual(sb.tdTripDistanceLabel(sb.tdGetState()), '10.0 km');
});

check('a typed distance still outranks the measurement', () => {
  const st = Object.assign({}, chain, { roundTrip: true, distance: 42, distanceSource: 'manual' });
  const sb = makeSandbox(st);
  assert.strictEqual(sb.tdTripDistanceLabel.km(sb.tdGetState()), 42);
  assert.strictEqual(sb.tdTripDistanceLabel(sb.tdGetState()), '42.0 km');
});

check('a single point has no distance at all', () => {
  const st = Object.assign({}, chain, { __points: [{ lat: 1, lon: 1 }] });
  const sb = makeSandbox(st);
  assert.strictEqual(sb.tdTripDistanceLabel.km(sb.tdGetState()), 0);
  assert.strictEqual(sb.tdTripDistanceLabel(sb.tdGetState()), '');
});

// The Details field is a text input; the pass that paints the row must also
// paint this value, or the field stays blank beside a stated distance.
function roots() {
  const input = { value: '', placeholder: '', _id: 'td-distance-km-input' };
  const pill = { textContent: '', _id: 'td-distance-pill-val' };
  const elevInput = { value: '', placeholder: '' };
  const elevPill = { textContent: '' };
  return {
    input, pill, elevInput, elevPill,
    root: {
      querySelector(sel) {
        if (sel === '#td-distance-pill-val') return pill;
        if (sel === '#td-distance-km-input') return input;
        if (sel === '#td-elevation-pill-val') return elevPill;
        if (sel === '#td-elevation-m-input') return elevInput;
        return null;
      },
    },
  };
}

check('the Details field is prefilled with the route distance', () => {
  const st = Object.assign({}, chain, { roundTrip: true });
  const sb = makeSandbox(st);
  const r = roots();
  sb.tdRefreshDetailPillLabels(r.root);
  assert.strictEqual(r.input.value, '10',
    'round-trip km prefilled (got ' + JSON.stringify(r.input.value) + ')');
  assert.strictEqual(r.pill.textContent, '10.0 km',
    'and the pill states the same distance (got ' + JSON.stringify(r.pill.textContent) + ')');
});

check('a typed distance keeps the field showing the typed number', () => {
  const st = Object.assign({}, chain, { roundTrip: true, distance: 42, distanceSource: 'manual' });
  const sb = makeSandbox(st);
  const r = roots();
  sb.tdRefreshDetailPillLabels(r.root);
  assert.strictEqual(r.input.value, '42');
});

check('an empty chain leaves the field empty, not "0"', () => {
  const st = Object.assign({}, chain, { __points: [] });
  const sb = makeSandbox(st);
  const r = roots();
  sb.tdRefreshDetailPillLabels(r.root);
  assert.strictEqual(r.input.value, '');
  assert.strictEqual(r.pill.textContent, 'No distance set');
});

check('a planned distance is one-way, so Round trip states twice it', function () {
  // No coordinates to measure yet (a picked idea names a place before it can be
  // placed), so the planned figure is what the strip and the row state.
  const st = {
    origin: 'Ciudad Real, ES', destination: 'Ermita de la Estrella',
    distance: 26, __points: []
  };
  const one = makeSandbox(st);
  assert.strictEqual(one.tdTripDistanceLabel.km(one.tdGetState()), 26,
    'one way: the planned 26 km');
  assert.strictEqual(one.tdTripDistanceLabel(one.tdGetState()), '26.0 km');

  const round = makeSandbox(Object.assign({}, st, { roundTrip: true }));
  assert.strictEqual(round.tdTripDistanceLabel.km(round.tdGetState()), 52,
    'round trip: 26 km each way is 52 km');
  assert.strictEqual(round.tdTripDistanceLabel(round.tdGetState()), '52.0 km');
});

// ── The strip measures ALONG an applied route's line ─────────────────────
// A loaded/imported route carries its own geometry; the chain's pins of a
// 14 km loop sit 3.9 km apart. The strip measured chords for BOTH, so a loaded
// route read shorter than the library record (user report: "14.4 km but here:
// when I loaded the route it says less").
function makeDistanceCanvas() {
  const mk = () => ({
    textContent: '', hidden: true, title: '', attrs: {}, _listeners: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return this.attrs[k] || null; },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    trigger(type, ev) { (this._listeners[type] || []).forEach((fn) => fn(ev || { target: this })); },
  });
  const strip = mk();
  const conn = mk();
  const total = mk();
  const legs = mk();
  const est = mk();
  const facts = mk();
  const ascent = mk();
  const pois = mk();
  const timeVal = mk();
  const timeLbl = mk();
  const time = mk();
  time.querySelector = (sel) => (sel === '.td-route-time-val' ? timeVal
    : (sel === '.td-route-time-lbl' ? timeLbl : null));
  const canvas = {
    querySelector(sel) {
      if (sel === '#td-route-dist') return strip;
      if (sel === '.td-route-conn') return conn;
      if (sel === '[data-bind="td-route-dist-total"]') return total;
      if (sel === '[data-bind="td-route-dist-legs"]') return legs;
      if (sel === '#td-route-dist-est') return est;
      if (sel === '#td-route-facts') return facts;
      if (sel === '#td-route-fact-ascent') return ascent;
      if (sel === '#td-route-fact-pois') return pois;
      if (sel === '#td-route-time') return time;
      return null;
    },
  };
  return { canvas, strip, conn, total, legs, est, facts, ascent, pois, time };
}

function makeLocationSandbox(route) {
  const sb = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp, setTimeout, clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = {
    activeElement: null,
    getElementById() { return null; },
    querySelector() { return null; },
    addEventListener() {},
    removeEventListener() {},
    createElement() {
      return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, addEventListener() {} };
    },
  };
  sb.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  sb.tdResolveBadgeText = (key, fallback) => fallback;
  sb.tdRenderRouteRoadmap = function () {};
  sb.tdRenderStopDistances = function () {};
  vm.createContext(sb);
  // The real shared helpers the module imports — so the arithmetic under test
  // is the app's own, not a re-implementation.
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '..', '..', 'route-ui-helpers.mjs'), 'utf8')
      .replace(/^\s*export\s+/gm, ''),
    sb);
  sb.__uh = { routeLinePoints: sb.routeLinePoints, haversineKm: sb.haversineKm };
  sb.tdComputeHaversineDistance = (a, b, c, d) => sb.__uh.haversineKm(a, b, c, d);
  const shim = 'var orderedTripPoints = function () { return __points; }, '
    + 'routeLinePoints = function (r) { return __uh.routeLinePoints(r); }, '
    + 'haversineKm = function (a, b, c, d) { return __uh.haversineKm(a, b, c, d); };\n';
  vm.runInContext(shim + stripImports(fs.readFileSync(path.join(__dirname, 'location.mjs'), 'utf8')), sb);
  sb.__points = [{ lat: 40.0, lon: -3.0 }, { lat: 40.1, lon: -3.1 }];
  const els = makeDistanceCanvas();
  els.canvas._tdRoute = route || null;
  sb.__canvas = els;
  return sb;
}

const LINE = {
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: [[-3.0, 40.0], [-3.1, 40.0], [-3.1, 40.1]] },
  properties: { source: 'gpx-import' },
};

check('a loaded route states its OWN length, measured along the line', () => {
  const sb = makeLocationSandbox({ id: 'r1', distance: 19.6, routeFeature: LINE, statsSource: 'measured' });
  sb.tdRefreshRouteDistance(sb.__canvas.canvas, { origin: 'Start', destination: 'Finish' });
  const lineKm = sb.__uh.haversineKm(40.0, -3.0, 40.0, -3.1)
    + sb.__uh.haversineKm(40.0, -3.1, 40.1, -3.1);
  const chordKm = sb.__uh.haversineKm(40.0, -3.0, 40.1, -3.1);
  const text = String(sb.__canvas.total.textContent);
  assert.strictEqual(text, sb._tdDistFmt(lineKm) + ' km total',
    'total is the line length (got ' + text + ')');
  assert.ok(text.indexOf(sb._tdDistFmt(chordKm)) === -1,
    'the straight hop between the pins is not offered as the total (' + text + ')');
  assert.strictEqual(text.indexOf('\u2248'), -1, 'a measured distance carries no "≈"');
  assert.strictEqual(sb.__canvas.est.hidden, true,
    'the "Estimated (straight line)" caption is off a measured route');
  assert.strictEqual(sb.__canvas.strip.title, 'Distance along the loaded route',
    'the tooltip names what was measured');
});

check('a manual chain keeps the straight-line reading and its caption', () => {
  const sb = makeLocationSandbox(null);
  sb.tdRefreshRouteDistance(sb.__canvas.canvas, { origin: 'Start', destination: 'Finish' });
  const chordKm = sb.__uh.haversineKm(40.0, -3.0, 40.1, -3.1);
  const text = String(sb.__canvas.total.textContent);
  assert.strictEqual(text, '\u2248 ' + sb._tdDistFmt(chordKm) + ' km total',
    'no route line → the chord measurement stands (got ' + text + ')');
  assert.strictEqual(sb.__canvas.est.hidden, false, 'and the estimate caption stays');
  assert.strictEqual(sb.__canvas.strip.title, 'Straight-line distance between your selected points');
});

// User request 2026-11-28: the figure is HIGHLIGHTED inside the sentence
// ("4 km en total"). The words stay the dictionary's — only the `{km}`
// placeholder becomes its own element — so the split must change what carries
// the emphasis, never what the readout SAYS (the span is aria-atomic).
check('the total highlights its number in its own element, without changing the words', () => {
  const sb = makeLocationSandbox(null);
  const total = sb.__canvas.total;
  // The shared fake keeps textContent only; the highlight needs real children
  // to prove the split, so this check upgrades JUST the readout to
  // node-capable (a text node is { nodeType: 3, text }).
  total._kids = [];
  total.appendChild = function (n) { this._kids.push(n); return n; };
  Object.defineProperty(total, 'textContent', {
    get() {
      return this._kids.map((k) => (k && k.nodeType === 3 ? k.text : String(k.textContent || ''))).join('');
    },
    set(v) { this._kids = (v == null || v === '') ? [] : [{ nodeType: 3, text: String(v) }]; },
  });
  sb.document.createTextNode = (t) => ({ nodeType: 3, text: String(t) });
  sb.document.createElement = () => ({ nodeType: 1, className: '', textContent: '' });
  sb.tdRefreshRouteDistance(sb.__canvas.canvas, { origin: 'Start', destination: 'Finish' });
  const chordKm = sb.__uh.haversineKm(40.0, -3.0, 40.1, -3.1);
  const km = sb._tdDistFmt(chordKm);
  const num = total._kids.filter((k) => k && k.className === 'td-route-dist-num')[0];
  assert.ok(num, 'the reading has its own element');
  assert.strictEqual(num.textContent, km, 'holding exactly the number (got ' + (num && num.textContent) + ')');
  assert.strictEqual(total.textContent, '\u2248 ' + km + ' km total',
    'the sentence reads the same as before (got ' + total.textContent + ')');
  assert.strictEqual(total._kids.length, 3, 'text \u00b7 number \u00b7 text, in the dictionary\u2019s word order');
});

check('a round trip doubles a loaded route\u2019s distance and time, not the line', () => {
  const sb = makeLocationSandbox({ id: 'r1', distance: 19.6, duration: 11520, routeFeature: LINE, statsSource: 'measured' });
  sb.tdRouteDurationText = (r) => (typeof r.duration === 'number' ? String(r.duration) : '\u2014');
  sb.tdRefreshRouteDistance(sb.__canvas.canvas, { origin: 'Start', destination: 'Finish', roundTrip: true });
  const lineKm = sb.__uh.haversineKm(40.0, -3.0, 40.0, -3.1)
    + sb.__uh.haversineKm(40.0, -3.1, 40.1, -3.1);
  const text = String(sb.__canvas.total.textContent);
  assert.strictEqual(text, sb._tdDistFmt(lineKm * 2) + ' km round trip',
    'the way home is the route\u2019s own length (got ' + text + ')');
  const timeVal = sb.__canvas.time.querySelector('.td-route-time-val').textContent;
  assert.strictEqual(String(timeVal), '23040',
    'the recorded duration doubles too (got ' + timeVal + ')');
  assert.strictEqual(sb.__canvas.est.hidden, true, 'still a measured figure');
});

check('a round trip doubles the climb on the route facts', () => {
  const route = { id: 'r1', distance: 19.6, ascent: 187, routeFeature: LINE, statsSource: 'measured' };
  const sb = makeLocationSandbox(route);
  sb.tdRefreshRouteFacts(sb.__canvas.canvas,
    { origin: 'Start', destination: 'Finish', roundTrip: true }, route);
  assert.strictEqual(String(sb.__canvas.ascent.textContent), '\u26F0\uFE0F 374 m',
    'the same profile climbed twice');
  assert.strictEqual(sb.__canvas.ascent.attrs.title, '374 m ascent');
});

// ── Nearby POIs on a MANUAL route (user report 2026-11-26: "if I create a
// manual route … it is not able to include the POI near by if detected"). The
// typed-waypoint count alone left the chip hidden, because a manual chain tags
// nothing; the shared 300 m rule finds the saved places beside the LINE. The
// chip is also the DOOR to the full map on those points.
check('a manual route states the POIs beside its line and opens them on the map', () => {
  const route = {
    id: 'manual',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Base', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Miguelturra', type: 'dest' },
    ],
  };
  const sb = makeLocationSandbox(route);
  sb.RouteUiHelpers = {
    POINT_TYPES: [],
    // The real helper answers an icon only for a TAGGED point — an untagged
    // start/end is not a POI.
    pointTypeIcon: (p) => (p && p.pointType ? '\uD83D\uDCA7' : null),
    routePoisNearby: () => [
      { poi: { id: 'p1', name: 'Fuente', pointType: 'water', lat: 40.05, lon: -3.05 }, routeKm: 0.12 },
    ],
  };
  const opened = [];
  const optsSeen = [];
  sb.tdOpenRouteInMap = (canvasEl, r, opts) => { opened.push(r); optsSeen.push(opts); };
  sb.tdRefreshRouteFacts(sb.__canvas.canvas, {}, route);
  const chip = sb.__canvas.pois;
  assert.strictEqual(chip.hidden, false, 'the POI fact is shown for a manual route');
  assert.ok(String(chip.textContent).indexOf('1') !== -1,
    'and counts the place beside the line (got ' + chip.textContent + ')');
  assert.ok(/near by/i.test(String(chip.textContent)),
    'and says WHERE they are, not just that they exist (got ' + chip.textContent + ')');
  assert.strictEqual(chip.getAttribute('role'), 'button', 'the chip is a control');
  assert.ok(/fuera|near|point of interest/i.test(String(chip.getAttribute('aria-label'))),
    'named for the screen reader (got ' + chip.getAttribute('aria-label') + ')');
  chip.trigger('click');
  assert.strictEqual(opened.length, 1, 'tapping it opens the full map');
  assert.ok(optsSeen[0] && optsSeen[0].readOnly === true,
    'as the READ-ONLY viewer, never an editor (got ' + JSON.stringify(optsSeen[0]) + ')');
  const wps = (opened[0] && opened[0].waypoints) || [];
  assert.strictEqual(wps.length, 1, 'the user location is the only STOP it seeds (got ' + wps.length + ')');
  assert.strictEqual(wps[0].lat, 40.0, 'the base, so the frame has the user in it');
  const focus = (opened[0] && opened[0].focusPois) || [];
  assert.strictEqual(focus.length, 1, 'and the counted place is framed, not seeded (got ' + focus.length + ')');
  assert.strictEqual(focus[0].name, 'Fuente', 'with the place it counted');
  assert.strictEqual(focus[0].lat, 40.05, 'at its own coordinates');
});

// THE CHAIN IS THE ROUTE when no handle exists (user report 2026-11-26: "it is
// not detecting the POIs near by the waypoints"): a manual trip publishes no
// `route`, so the facts row must measure the points the road draws.
check('a manual chain with no route handle still counts the POIs beside it', () => {
  const sb = makeLocationSandbox(null);
  sb.RouteUiHelpers = {
    POINT_TYPES: [],
    orderedTripPoints: () => [
      { lat: 40.0, lon: -3.0, name: 'Base' },
      { lat: 40.03, lon: -3.03, name: 'End' },
    ],
    pointTypeIcon: (p) => (p && p.pointType ? '\uD83D\uDCA7' : null),
    routePoisNearby: (wps) => ((wps && wps.length >= 2)
      ? [{ poi: { id: 'p1', name: 'Fuente', lat: 40.015, lon: -3.015 } }]
      : []),
  };
  const opened = [];
  sb.tdOpenRouteInMap = (canvasEl, r) => { opened.push(r); };
  sb.tdRefreshRouteFacts(sb.__canvas.canvas, { origin: 'Base', destination: 'End' });
  const chip = sb.__canvas.pois;
  assert.strictEqual(chip.hidden, false, 'the chain itself is measured');
  assert.ok(String(chip.textContent).indexOf('1') !== -1,
    'and the place beside it is counted (got ' + chip.textContent + ')');
  chip.trigger('click');
  const focus = (opened[0] && opened[0].focusPois) || [];
  assert.strictEqual(focus.length, 1, 'the map frames the counted place (got ' + focus.length + ')');
  const wps = (opened[0] && opened[0].waypoints) || [];
  assert.strictEqual(wps.length, 1, 'the user location stays the only stop (got ' + wps.length + ')');
  assert.strictEqual(wps[0].lat, 40.0, 'taken from the chain it measured');
  assert.strictEqual(focus[0].lat, 40.015, 'framed at the place\'s own coordinates');
});

check('no POIs beside the line leaves the fact hidden and inert', () => {
  const sb = makeLocationSandbox({
    id: 'manual',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Base', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
    ],
  });
  sb.RouteUiHelpers = { POINT_TYPES: [], pointTypeIcon: () => null, routePoisNearby: () => [] };
  sb.tdRefreshRouteFacts(sb.__canvas.canvas, {}, sb.__canvas.canvas._tdRoute);
  const chip = sb.__canvas.pois;
  assert.strictEqual(chip.hidden, true, 'nothing to count → no chip');
  assert.strictEqual(chip.getAttribute('role'), null, 'and no button semantics');
});

// ── captions state a measured length ONCE, not as a float ───────────────
// User report 2026-11-27: a suggested chip read "Caminar · 2-3h ·
// 3.404870598488586km ↺ · Miguelturra".
check('tdFormatDistanceKm writes one reading, and drops a trailing .0', () => {
  const sb = { console, Math, Number, String, isFinite, JSON, Object, Array };
  sb.globalThis = sb;
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(__dirname, 'geo.mjs'), 'utf8')), sb);
  assert.strictEqual(sb.tdFormatDistanceKm(3.404870598488586), '3.4');
  assert.strictEqual(sb.tdFormatDistanceKm(12), '12', 'a whole number stays whole');
  assert.strictEqual(sb.tdFormatDistanceKm(0.96), '1', 'so 0.96 km does not read as 0.96');
  assert.strictEqual(sb.tdFormatDistanceKm(0), '0');
  assert.strictEqual(sb.tdFormatDistanceKm(''), '', 'nothing to state → nothing stated');
  assert.strictEqual(sb.tdFormatDistanceKm(null), '');
  assert.strictEqual(sb.tdFormatDistanceKm(NaN), '');
});

check('the suggested chip caption uses that formatter for its distance', () => {
  const sb = { console, Math, Number, String, isFinite, JSON, Object, Array };
  sb.globalThis = sb;
  sb.window = sb;
  sb.tdResolveBadgeText = (key, fallback) => fallback;
  sb.tdActivityLabelI18n = (a) => (a === 'walk' ? 'Walk' : String(a));
  vm.createContext(sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(__dirname, 'geo.mjs'), 'utf8')), sb);
  vm.runInContext(stripImports(fs.readFileSync(path.join(__dirname, 'activity.mjs'), 'utf8')), sb);
  const desc = sb.tdSuggestedChipDesc('walk', 0.2, 3.404870598488586, true);
  assert.strictEqual(desc, 'Walk · 2-3h · 3.4km ↺', 'the caption states 3.4km (got "' + desc + '")');
  assert.ok(desc.indexOf('3.40487') === -1, 'and never the raw float');
});

console.log((failed ? '\n' : '\n') + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
