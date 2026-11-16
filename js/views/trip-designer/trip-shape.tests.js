/**
 * trip-shape.tests.js — a measured place distance decides the SHAPE
 * ================================================================
 *
 * The suggested row used to keep the archetype's quick duration and merely
 * print the place's measured km beside it, so a 100 km ride came back as a
 * "2-3h" quick trip — and a round trip never stated that the way back was
 * included in the number at all (user report 2026-11: "do not recommend me a
 * cycle 100km and head back as quick trip of 2-3h").
 *
 * `tdRealisticTripShape` is the one rule: pace per activity, the return leg
 * counted only when it still fits one honest day, and a duration that follows
 * from the ground actually covered.
 *
 * Run: node js/views/trip-designer/trip-shape.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function stripImports(src) {
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '');
}

function buildSandbox() {
  const sb = {
    console, Date, Math, JSON, isFinite, isNaN, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp, setTimeout, clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = {
    getElementById() { return null; },
    querySelector() { return null; },
    addEventListener() {},
    createElement() {
      return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} };
    },
  };
  sb.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  vm.createContext(sb);
  // `tdRoundDistanceKm` is the shared 5 km rounding the chips already use.
  vm.runInContext(
    'globalThis.tdRoundDistanceKm = function (km) { return (typeof km === "number" && isFinite(km) && km > 0) ? Math.max(5, Math.round(km / 5) * 5) : km; };',
    sb
  );
  // when.mjs owns the tuning rule; it is an independent module, and the
  // assertion below is about PRECEDENCE (a measurement outranks a
  // preference), so a faithful stub of its formula is enough here.
  vm.runInContext(
    'globalThis.tdTuneSuggestionDuration = function (base, avg) { if (typeof avg !== "number" || !isFinite(avg) || avg <= 0) return base; return Math.min(7, Math.max(1, Math.round(base + (avg - 2) * 0.5))); };',
    sb
  );
  vm.runInContext(stripImports(fs.readFileSync(path.join(__dirname, 'presets.mjs'), 'utf8')), sb);
  return sb;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  \u2717 ' + name + ' — ' + (e && e.message)); }
}

const sb = buildSandbox();

check('a 100 km ride is never a 2-3h quick trip', () => {
  const s = sb.tdRealisticTripShape('cycle', 100);
  assert.ok(s, 'a measured distance produces a shape');
  assert.strictEqual(s.roundTrip, false, 'returning would be a second day');
  assert.strictEqual(s.distance, 100, 'the one-way distance is the trip (got ' + s.distance + ')');
  assert.ok(s.durationDays >= 1, 'the duration follows the ground covered (got ' + s.durationDays + ')');
  assert.ok(s.hours > 3, 'the ride really is longer than the quick band (got ' + s.hours + 'h)');
});

check('a short out-and-back states the whole loop', () => {
  const s = sb.tdRealisticTripShape('cycle', 20);
  assert.strictEqual(s.roundTrip, true);
  assert.strictEqual(s.distance, 40, 'out and back is 2x the one-way distance (got ' + s.distance + ')');
  assert.strictEqual(s.durationDays, 0.1, '2.5h each way fits the quick band (got ' + s.durationDays + ')');
});

check('a short walk doubles too, and stays in the quick band', () => {
  const s = sb.tdRealisticTripShape('walk', 4);
  assert.strictEqual(s.roundTrip, true);
  // 8 km goes through the chips' own 5 km rounding (tdRoundDistanceKm), so the
  // canonical caption says 10 — the same number every other chip would state.
  assert.strictEqual(s.distance, 10);
  assert.strictEqual(s.durationDays, 0.1);
});

check('a hike too long to come back in a day is one way', () => {
  const s = sb.tdRealisticTripShape('hike', 15);
  assert.strictEqual(s.roundTrip, false, '30 km round trip exceeds a hike\'s day');
  assert.strictEqual(s.distance, 15);
  assert.strictEqual(s.durationDays, 1);
});

check('no measured distance answers nothing (no invented shape)', () => {
  assert.strictEqual(sb.tdRealisticTripShape('walk', 0), null);
  assert.strictEqual(sb.tdRealisticTripShape('walk', null), null);
  assert.strictEqual(sb.tdRealisticTripShape('walk', NaN), null);
});

check('an unknown activity still gets a walking-ish pace, not a crash', () => {
  const s = sb.tdRealisticTripShape('underwater-basket-weaving', 10);
  assert.ok(s && s.distance > 0 && s.durationDays >= 0.1);
});

check('duration follows the suggestion distance, not a hardcoded day count', () => {
  // The bug: a 5 km walk was offered as a 2-day trip.
  assert.strictEqual(sb.tdDurationDaysForTrip('Walk \u{1F6B6}', 5), 1, 'a 5 km walk is a day trip');
  assert.strictEqual(sb.tdDurationDaysForTrip('walk', 5), 1);
  // 40 km of hiking at 3.2 km/h is 12.5 h — a second day, not seven.
  assert.strictEqual(sb.tdDurationDaysForTrip('Hiking \u{1F3D4}\u{FE0F}', 40), 2,
    'a long hike earns its second day');
  // 100 km of riding at 16 km/h (6.25 h) still fits one honest day.
  assert.strictEqual(sb.tdDurationDaysForTrip('cycling', 100), 1);
  // 90 km of running at 9 km/h is 10 h — two days.
  assert.strictEqual(sb.tdDurationDaysForTrip('Running \u{1F3C3}', 90), 2);
  // An unknown activity keeps the custom walking-ish pace, never throws.
  assert.strictEqual(sb.tdDurationDaysForTrip('underwater-basket-weaving', 10), 1);
  // No distance → no invented duration.
  assert.strictEqual(sb.tdDurationDaysForTrip('walk', 0), 0);
  assert.strictEqual(sb.tdDurationDaysForTrip('walk', null), 0);
});

check('a measured place overrides the template duration AND states the shape', () => {
  const sug = { activity: 'cycle', durationDays: 0.1, distance: 15, destDistance: 100 };
  sb.tdTuneSuggestionShape(sug, null);
  assert.strictEqual(sug.distance, 100, 'the measured route is the distance (got ' + sug.distance + ')');
  assert.ok(sug.durationDays >= 1, 'the quick template cannot survive the measurement (got ' + sug.durationDays + ')');
  assert.strictEqual(sug.roundTrip, false);
});

check('history tuning cannot shrink a measured trip back into a quick one', () => {
  const sug = { activity: 'cycle', durationDays: 0.1, distance: 15, destDistance: 100 };
  sb.tdTuneSuggestionShape(sug, { avgDuration: 1, activityProfiles: { cycle: { avgDuration: 1 } } });
  assert.ok(sug.durationDays >= 1, 'the measurement outranks the preference (got ' + sug.durationDays + ')');
  assert.strictEqual(sug.roundTrip, false);
});

check('a chip with no measured place keeps its archetype figures untouched', () => {
  const sug = { activity: 'walk', durationDays: 2, distance: 8, destDistance: 0 };
  sb.tdTuneSuggestionShape(sug, null);
  assert.strictEqual(sug.distance, 8);
  assert.strictEqual(sug.durationDays, 2);
  assert.strictEqual(sug.roundTrip, undefined, 'no measured place states no shape');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
