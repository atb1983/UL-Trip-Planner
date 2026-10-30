/**
 * js/trip-record.tests.js — the canonical trip-record resolver (score + hazards).
 *
 * The defect this pins: every finished-trip surface decided "what did this trip
 * score" for itself, and they disagreed. Trip Details fell back to a weather-only
 * derivation and painted 100/100 "Well dialed" over a trip whose record said 64;
 * the summary read the draft for a live trip and `draft.score` for a complete one;
 * the PDF read a third order. The fix is that the DECISION lives in one module, so
 * these tests are about that decision — not about any one renderer.
 *
 * Loaded like js/print-export.tests.js: the module is a plain IIFE that attaches
 * window.TripRecord, so it runs through a vm sandbox.
 *
 * Run: node js/trip-record.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadTripRecord(win) {
  const src = fs.readFileSync(path.join(__dirname, 'trip-record.mjs'), 'utf8');
  const sb = { console };
  sb.window = win || {};
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return sb.window.TripRecord;
}

let passed = 0;
const failures = [];
function group(name, fn) {
  const t = {
    assert(cond, msg) {
      if (cond) passed++;
      else failures.push(name + ' — ' + msg);
    },
    assertEq(actual, expected, msg) {
      const ok = JSON.stringify(actual) === JSON.stringify(expected);
      if (ok) passed++;
      else failures.push(name + ' — ' + msg + ' (got ' + JSON.stringify(actual)
        + ', want ' + JSON.stringify(expected) + ')');
    },
  };
  try { fn(t); } catch (err) { failures.push(name + ' — threw: ' + err.message); }
}

// ── 1. The bridge ────────────────────────────────────────────────────────────
group('bridge: the module publishes window.TripRecord', (t) => {
  const TR = loadTripRecord({});
  t.assert(!!TR, 'window.TripRecord is attached');
  ['recordedScore', 'weatherScore', 'resolve', 'band', 'hazards'].forEach((k) => {
    t.assert(typeof TR[k] === 'function', 'exposes ' + k + '()');
  });
});

// ── 2. Where a recorded score may live ───────────────────────────────────────
group('recordedScore: every shape the archive has used', (t) => {
  const TR = loadTripRecord({});
  t.assertEq(TR.recordedScore({ score: 64 }), 64, 'top-level score');
  t.assertEq(TR.recordedScore({ recordedScore: 72 }), 72, 'recordedScore alias');
  t.assertEq(TR.recordedScore({ missionScore: 55 }), 55, 'missionScore alias');
  t.assertEq(TR.recordedScore({ missionParams: { score: 71 } }), 71, 'a prebuilt entry under missionParams');
  t.assertEq(TR.recordedScore({ missionParams: { tripScore: 49 } }), 49, 'missionParams.tripScore');
  t.assertEq(TR.recordedScore({ review: { score: 83 } }), 83, 'the finish review copy');
  t.assertEq(TR.recordedScore({ score: '68' }), 68, 'a numeric string is still a record');
  // Order: the most specific statement wins.
  t.assertEq(TR.recordedScore({ score: 64, missionParams: { score: 71 } }), 64,
    'the entry itself outranks the nested copy');
  // A zero is a VALUE, not an absence.
  t.assertEq(TR.recordedScore({ score: 0 }), 0, 'a recorded 0 survives (0 is an answer)');
  // Non-answers stay absent.
  t.assertEq(TR.recordedScore({ score: 'n/a' }), null, 'a non-numeric string is not a score');
  t.assertEq(TR.recordedScore({ score: NaN }), null, 'NaN is not a score');
  t.assertEq(TR.recordedScore({}), null, 'an entry with no score answers null');
  t.assertEq(TR.recordedScore(null), null, 'no trip answers null');
  // Out-of-range is clamped, not trusted.
  t.assertEq(TR.recordedScore({ score: 140 }), 100, 'clamped to 100');
});

// ── 3. The derivation needs a forecast ───────────────────────────────────────
group('weatherScore: null without a forecast, and no invented 100', (t) => {
  const TR = loadTripRecord({});
  t.assertEq(TR.weatherScore({ intensity: 'mod' }), null,
    'no weather block → null (this is the "always 100" defect)');
  t.assertEq(TR.weatherScore({ intensity: 'mod', weather: {} }), null,
    'a weather object with no current observation → null');
  // With a forecast and the engine, the engine answers.
  const engine = () => 100;
  t.assertEq(TR.weatherScore({ weather: { current: { temp: 20 } } }, { weatherScoreFn: engine }), 100,
    'the injected engine answers when a forecast exists');
  // …and without the engine, the local math applies the same penalties.
  const windy = TR.weatherScore({ intensity: 'mod', weather: { current: { temp: 20, wind: 60, rain: 0 } } });
  t.assert(windy != null && windy < 82, 'the local fallback still charges wind (got ' + windy + ')');
  const hot = TR.weatherScore({ intensity: 'mod', weather: { current: { temp: 39, wind: 0, rain: 0 } } });
  t.assert(hot != null && hot < 82, 'and extreme heat (got ' + hot + ')');
});

// ── 4. THE decision: record first ────────────────────────────────────────────
group('resolve: a recorded number outranks a weather-only derivation', (t) => {
  // Calm weather: the derivation would say 100. The record says 64. The record
  // wins — this is the reported bug, expressed as an assertion.
  const TR = loadTripRecord({});
  const trip = { score: 64, missionParams: { weather: { current: { temp: 21, wind: 3, rain: 0 } } } };
  const r = TR.resolve(trip, { weatherScoreFn: () => 100 });
  t.assertEq(r.score, 64, 'the record wins');
  t.assertEq(r.source, 'record', 'and the answer says where it came from');
  t.assertEq(r.band, 'ok', 'band follows the recorded number, not the weather');

  // No record, a forecast: the derivation answers, labelled as such.
  const d = TR.resolve({ missionParams: { weather: { current: { temp: 21, wind: 3, rain: 0 } } } },
    { weatherScoreFn: () => 92 });
  t.assertEq(d.score, 92, 'a derivation answers when nothing was recorded');
  t.assertEq(d.source, 'derived', 'and is labelled derived');

  // Neither: honestly unscored (the callers render their empty state).
  const none = TR.resolve({ missionParams: {} });
  t.assertEq(none.score, null, 'no record and no forecast → no number');
  t.assertEq(none.source, null, 'and no source');

  // `opts.missionParams` lets a caller name the plan explicitly, because the
  // weather snapshot often lives there rather than on the entry.
  const explicit = TR.resolve({ score: 70 }, {
    missionParams: { weather: { current: { temp: 30 } } }, weatherScoreFn: () => 40,
  });
  t.assertEq(explicit.score, 70, 'an explicit plan never displaces the record');
});

// ── 5. The band scale has one home ───────────────────────────────────────────
group('band: the one three-band scale', (t) => {
  const TR = loadTripRecord({});
  t.assertEq(TR.band(80), 'great', '80 is the great line');
  t.assertEq(TR.band(79), 'ok', '79 is not');
  t.assertEq(TR.band(60), 'ok', '60 is the caution line');
  t.assertEq(TR.band(59), 'tough', '59 is not');
  t.assertEq(TR.band(null), null, 'no number → no band');
});

// ── 6. Hazards: the trip's own snapshot first ────────────────────────────────
group('hazards: archived advisories win, and only HIGH is serious', (t) => {
  const TR = loadTripRecord({});
  const archived = [
    { label: 'Heatwave midday', severity: 'high' },
    { label: 'Morning breeze', severity: 'low' },
    { title: 'Summit wind', severity: 'high' },
    { severity: 'high' }, // no title/label: not listable
  ];
  const live = [{ label: 'Live storm', severity: 'high' }];
  const h = TR.hazards({ advisories: archived }, live);
  t.assertEq(h.serious.length, 2, 'only the labelled HIGH rows are serious');
  t.assertEq(h.serious[0].label, 'Heatwave midday', 'archived order is preserved');
  t.assertEq(h.all.length, 4, 'the full list is the archive, not the live one');

  // No archive → the live derivation stands in (older / in-flight trips).
  const fallback = TR.hazards({}, live);
  t.assertEq(fallback.serious.length, 1, 'the live list answers when nothing was archived');
  t.assertEq(fallback.serious[0].label, 'Live storm', 'and is the live row');
  // Neither: empty, never a fabricated "nothing flagged" advisory.
  t.assertEq(TR.hazards({}, null).serious.length, 0, 'no list → nothing serious');
  t.assertEq(TR.hazards(null, undefined).all.length, 0, 'no trip → an empty list');
});

// ── 7. A record cannot disagree with its own itemized rows ──────────────────
group('recordedScore: itemized deductions outrank a stale stored total', (t) => {
  const TR = loadTripRecord({});
  const rows = [
    { icon: 'X', label: 'Night safety', val: 8 },
    { icon: 'X', label: 'No headlamp', val: 10 },
    { icon: 'X', label: 'Tick season', val: 5 },
  ];
  // The measured shape: base 100 stored next to rows summing to 23, so the
  // summary said 100/100 while the score widget read 77.
  t.assertEq(TR.deductionTotal(rows), 23, 'the rows total 23');
  t.assertEq(TR.recordedScore({ score: 100, deductions: rows }), 77,
    'a stored 100 its own rows cannot reproduce is overruled by the rows');
  // A total BELOW the rows is legitimate (pitch blend / pack penalty move it
  // without adding a row), so that direction is never overruled.
  t.assertEq(TR.recordedScore({ score: 71, deductions: rows }), 71,
    'a stored number lower than the rows is kept');
  t.assertEq(TR.recordedScore({ deductions: rows }), 77,
    'rows alone answer when no total was stored');
  t.assertEq(TR.recordedScore({ score: 100, deductions: [] }), 100,
    'no rows to reproduce - the stored number stands');
  t.assertEq(TR.recordedScore({ score: 100, deductions: [{ label: 'x', val: 0 }] }), 100,
    'zero-valued rows are not evidence');
});

// ── 8. The FULL engine answers, not the weather half ────────────────────────
group('tripScore: the engine the widget renders is the one every surface asks', (t) => {
  const TR = loadTripRecord({});
  const engine = () => ({ score: 77, deductions: [{ val: 8 }, { val: 10 }, { val: 5 }] });
  t.assertEq(TR.tripScore({ weather: { current: { temp: 20 } } }, { tripScoreFn: engine }), 77,
    'the full engine number is used');
  t.assertEq(TR.tripScore({ weather: { current: { temp: 20 } } }, { tripScoreFn: () => ({ score: null }) }),
    null, 'a null engine answer is not replaced by a weather-only guess');
  const fell = TR.tripScore({ intensity: 'mod', weather: { current: { temp: 39, wind: 0, rain: 0 } } });
  t.assert(fell != null && fell < 82, 'the weather derivation stands in without an engine (got ' + fell + ')');
  const r = TR.resolve({ missionParams: { weather: { current: { temp: 20 } } } },
    { tripScoreFn: engine, weatherScoreFn: () => 100 });
  t.assertEq(r.score, 77, 'resolve() derives through the full engine');
  t.assertEq(r.source, 'derived', 'and still labels it a derivation');
  const rec = TR.resolve({ score: 64, missionParams: { weather: { current: { temp: 20 } } } },
    { tripScoreFn: engine });
  t.assertEq(rec.score, 64, 'the record still wins over the engine');
});

// ── Report ───────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error('\n' + failures.length + ' failure(s):');
  failures.forEach((f) => console.error('  - ' + f));
  console.error('\n' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(1);
}
console.log('js/trip-record.tests.js: ' + passed + ' passed, 0 failed');
