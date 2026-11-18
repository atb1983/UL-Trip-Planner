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

console.log((failed ? '\n' : '\n') + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
