/**
 * when-window.tests.js — the trip window never ends before the plan leaves camp.
 * ===========================================================================
 *
 * Reported 2026-11-18 from one overnight trip: the window stopped at Nov 19
 * 08:24 while the plan's own itinerary breaks camp at 09:50, so the Active Trip
 * log promised the homecoming above the camp-out it depends on. The window is
 * the stale half — it was sized before the night — and every camp departure is
 * derived FROM it (`deriveItinerarySchedule` leaves at end − travel), so a
 * stated departure later than the window can only mean the window is wrong.
 *
 * Two properties, both asserted here:
 *   1. a stated departure LATER than the shape's own end moves the end out;
 *   2. a stated departure EARLIER never pulls the trip in (the stale-schedule
 *      case the route/tracker cards already guard against), and no schedule
 *      leaves every shape exactly as it was.
 *
 * Run: node js/views/trip-designer/when-window.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = path.join(__dirname, 'when.mjs');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  \u2713 ' + name);
  } catch (err) {
    failed++;
    console.log('  \u2717 ' + name + '\n      ' + (err && err.message));
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function buildSandbox() {
  const sb = {
    console: console,
    Date: Date, Math: Math, JSON: JSON, isFinite: isFinite, isNaN: isNaN,
    parseInt: parseInt, parseFloat: parseFloat,
    String: String, Number: Number, Object: Object, Array: Array, Boolean: Boolean,
    RegExp: RegExp, setTimeout: setTimeout, clearTimeout: clearTimeout,
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = { getElementById: function () { return null; }, querySelector: function () { return null; } };
  // The one sun calculator the window rules read; a fixed 08:00 / 18:00 keeps
  // the assertions about the CLAMP rather than about the astronomy.
  sb.tdComputeSunTimes = function () { return { sunrise: 8 * 60, sunset: 18 * 60 }; };
  vm.createContext(sb);
  vm.runInContext(stripEsm(fs.readFileSync(SRC, 'utf8')), sb);
  return sb;
}

function clock(d) {
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2)
    + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
}

check('an overnight plan with no schedule ends at the next sunrise', function () {
  const sb = buildSandbox();
  const end = sb.tdTripEndDate({ startDate: '2026-11-18T15:37', durationDays: 0.7, durationSource: 'overnight' });
  assert.strictEqual(clock(end), '2026-11-19 08:00', 'got ' + clock(end));
});

// ONE overnight trip must not read as two windows (user report 2026-12-06:
// "but here the trip window is wrong" — the Conditions card ended the trip at
// Dec 7 17:26 while the Trip conditions dialog ended it at Dec 8 08:35, and the
// dialog itself called the trip "Overnight"). The shape travels under more than
// one name, so the predicate has to accept all of them, not only the When
// pill's `durationSource`.
check('the overnight SHAPE is read from any of its names', function () {
  const sb = buildSandbox();
  const shapes = [
    { durationSource: 'overnight' },
    { tripType: 'overnight' },
    { duration: 'overnight' },
    { isOvernight: true },
    { stayOvernight: true },
  ];
  for (const extra of shapes) {
    const state = Object.assign({ startDate: '2026-11-18T15:37', durationDays: 1.02 }, extra);
    assert.strictEqual(clock(sb.tdTripEndDate(state)), '2026-11-19 08:00',
      'an overnight stored as ' + JSON.stringify(extra) + ' ends at the next sunrise (got '
        + clock(sb.tdTripEndDate(state)) + ')');
  }
  // …and a plan that says nothing about a night is still a day trip: the
  // daylight end, never a sunrise.
  const day = sb.tdTripEndDate({ startDate: '2026-11-18T09:00', durationDays: 1 });
  assert.strictEqual(clock(day), '2026-11-18 17:30', 'a plain 1-day plan still ends at sunset (got ' + clock(day) + ')');
});

check('a stated camp departure later than the window moves the window out', function () {
  const sb = buildSandbox();
  const end = sb.tdTripEndDate({
    startDate: '2026-11-18T15:37',
    durationDays: 0.7,
    durationSource: 'overnight',
    itinerarySchedule: {
      stops: [],
      overnightCamps: [
        { nightIndex: 0, name: 'Ermita', plannedArriveBy: '2026-11-18T18:13:00', plannedDepartAt: '2026-11-19T09:50:00' }
      ]
    }
  });
  assert.strictEqual(clock(end), '2026-11-19 09:50',
    'the plan cannot end before it leaves camp (got ' + clock(end) + ')');
});

check('the LATEST stated departure is the one that counts', function () {
  const sb = buildSandbox();
  const end = sb.tdTripEndDate({
    startDate: '2026-11-18T15:37',
    durationDays: 2.7,
    itinerarySchedule: {
      overnightCamps: [
        { nightIndex: 0, plannedDepartAt: '2026-11-19T06:00:00' },
        { nightIndex: 1, plannedDepartAt: '2026-11-20T09:50:00' },
        { nightIndex: 2, plannedDepartAt: '2026-11-21T07:30:00' }
      ]
    }
  });
  // The shape's own end for a 2.7-day plan is the last day's daylight (Nov 20
  // 17:30); the night that leaves camp on Nov 21 is still part of the plan, so
  // the LATEST departure is what the window has to reach.
  assert.strictEqual(clock(end), '2026-11-21 07:30',
    'a later night does not get lost behind the first one (got ' + clock(end) + ')');
});

check('a stale schedule never pulls the trip in', function () {
  const sb = buildSandbox();
  const end = sb.tdTripEndDate({
    startDate: '2026-11-18T15:37',
    durationDays: 0.7,
    durationSource: 'overnight',
    itinerarySchedule: {
      overnightCamps: [{ nightIndex: 0, plannedDepartAt: '2026-11-19T05:00:00' }]
    }
  });
  assert.strictEqual(clock(end), '2026-11-19 08:00',
    'the clamp only moves an end out (got ' + clock(end) + ')');
});

check('a day trip keeps its daylight end whatever the schedule says', function () {
  const sb = buildSandbox();
  const end = sb.tdTripEndDate({
    startDate: '2026-11-18T09:00',
    durationDays: 1,
    itinerarySchedule: {
      overnightCamps: [{ nightIndex: 0, plannedDepartAt: '2026-11-18T12:00:00' }]
    }
  });
  assert.strictEqual(clock(end), '2026-11-18 17:30',
    'sunset − 30 min, unchanged (got ' + clock(end) + ')');
});

check('a malformed schedule is not a schedule', function () {
  const sb = buildSandbox();
  assert.strictEqual(sb.tdPlanStatedCampDeparture({}), 0, 'no schedule → 0');
  assert.strictEqual(sb.tdPlanStatedCampDeparture({ itinerarySchedule: { overnightCamps: 'x' } }), 0,
    'a non-array is ignored');
  assert.strictEqual(sb.tdPlanStatedCampDeparture({
    itinerarySchedule: { overnightCamps: [{ plannedDepartAt: 'not a date' }] }
  }), 0, 'an unparseable clock is not a departure');
  const end = sb.tdTripEndDate({ startDate: '2026-11-18T15:37', durationDays: 0.7, durationSource: 'overnight' });
  assert.strictEqual(clock(end), '2026-11-19 08:00', 'and the window is untouched');
});

check('a DERIVED schedule cannot stretch the window past the trip shape', function () {
  // User report 2026-12-05: the Active Trip's Trip conditions dialog printed
  // "Dec 5 · 19:55 → Dec 7 · 07:00" for a trip whose correct window is
  // "Dec 5 19:55 → Dec 6 17:26" — the generated itinerary had invented a second
  // camp night, and honouring its departure added a day to the trip.
  const sb = buildSandbox();
  const state = {
    startDate: '2026-12-05T19:55',
    durationDays: 2,
    itinerarySchedule: {
      _derived: true,
      overnightCamps: [
        { nightIndex: 0, plannedArriveBy: '2026-12-05T20:25:00', plannedDepartAt: '2026-12-06T07:00:00' },
        { nightIndex: 1, plannedArriveBy: '2026-12-06T18:00:00', plannedDepartAt: '2026-12-07T07:00:00' }
      ]
    }
  };
  assert.strictEqual(sb.tdPlanStatedCampDeparture(state) > 0, true,
    'the derived departure is still readable as a departure');
  const end = sb.tdTripEndDate(state);
  assert.strictEqual(clock(end), '2026-12-06 17:30',
    'the shape keeps its last walking day (got ' + clock(end) + ')');
});

check('an AUTHORED departure still moves the window out', function () {
  const sb = buildSandbox();
  const end = sb.tdTripEndDate({
    startDate: '2026-11-18T15:37', durationDays: 0.7, durationSource: 'overnight',
    itinerarySchedule: {
      overnightCamps: [{ nightIndex: 0, plannedArriveBy: '2026-11-18T18:13:00', plannedDepartAt: '2026-11-19T09:50:00' }]
    }
  });
  assert.strictEqual(clock(end), '2026-11-19 09:50', 'the plan is the trip (got ' + clock(end) + ')');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
