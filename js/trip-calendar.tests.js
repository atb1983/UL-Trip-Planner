/**
 * js/trip-calendar.tests.js — trip → calendar event tests.
 * =========================================================
 *
 * The load-bearing rule is DATE HONESTY, so that is where most of these
 * live: a trip's `startDate` is either a date alone or a date with a time,
 * and the two must produce DIFFERENT events. Fabricating `T00:00:00` for a
 * date-only trip asserts the user plans to set off at midnight — a claim the
 * trip never made, and the same bug class `atComputeSafetyPenalty` already
 * refuses to make when scoring a date-only start.
 *
 * Covered:
 *   1. Date-only start → ALL-DAY event (VALUE=DATE, exclusive end)
 *   2. Start WITH a time → TIMED event (UTC-stamped)
 *   3. Fractional durationDays → ceil to whole days for the span
 *   4. ICS TEXT escaping (comma / semicolon / backslash / newline)
 *   5. Google Calendar URL shape + encoding
 *   6. A trip with no readable start refuses (null, never a guess)
 *   7. Exposure / GAS-include safety
 *
 * Run: node js/trip-calendar.tests.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'trip-calendar.mjs'), 'utf8');

let passed = 0;
let failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); }
}

/**
 * Load the module with no `window` and no `module`, then hand back whatever it
 * attached — so each test can choose the shape it needs without the previous
 * test leaking a global in.
 */
function loadBare() {
  const prevWin = globalThis.window;
  const prevModule = globalThis.module;
  delete globalThis.window;
  delete globalThis.module;
  try { vm.runInThisContext(SRC, { filename: 'trip-calendar.mjs' }); }
  finally {
    if (prevWin !== undefined) globalThis.window = prevWin;
    if (prevModule !== undefined) globalThis.module = prevModule;
  }
  return {};
}

const TC = loadBare();
// The IIFE assigned onto `this` when there was no global to attach to; grab it
// by re-running with a window instead, which is how the app actually loads it.
function api() {
  let got = null;
  const prevWin = globalThis.window;
  globalThis.window = {};
  try { vm.runInThisContext(SRC, { filename: 'trip-calendar.mjs' }); got = globalThis.window.TripCalendar; }
  finally { if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin; }
  return got;
}
const TCX = api();

const DATE_ONLY = {
  tripName: 'Sierra Traverse',
  startDate: '2026-08-23',
  durationDays: 6.59,
  origin: 'Ronda',
  destination: 'Cañete',
};
const TIMED = {
  tripName: 'Day Loop',
  startDate: '2026-08-23T09:30',
  durationDays: 1,
  origin: 'Home',
};

console.log('\ntrip-calendar: date honesty');

t('a date-only start produces an ALL-DAY event, never a fabricated midnight time', () => {
  const ics = TCX.buildIcs(DATE_ONLY);
  assert.ok(/^DTSTART;VALUE=DATE:20260823$/m.test(ics), 'DTSTART is VALUE=DATE:\n' + ics);
  assert.ok(!/DTSTART:20260823T000000Z/.test(ics), 'no midnight time is fabricated for a date-only start');
  assert.ok(!/DTSTART:\d{8}T/.test(ics), 'the timed form is absent entirely');
});

t('a start WITH a time produces a TIMED event, UTC-stamped', () => {
  const ics = TCX.buildIcs(TIMED);
  assert.ok(/^DTSTART:\d{8}T\d{6}Z$/m.test(ics), 'DTSTART is a UTC date-time:\n' + ics);
  assert.ok(!/DTSTART;VALUE=DATE/.test(ics), 'a timed start is not downgraded to all-day');
  // 09:30 with no offset is LOCAL 09:30; the stamp must be that instant in UTC,
  // so it must carry whatever offset the test host is in — the invariant is
  // that it is well-formed and ends in Z, not that it equals a fixed literal.
  assert.ok(/^DTEND:\d{8}T\d{6}Z$/m.test(ics), 'DTEND is timed too');
});

t('the all-day/timed decision reads the RAW string, not a parsed Date', () => {
  // Both parse cleanly and both lose the distinction as Dates — this is WHY the
  // check is string-based. Pin the rule itself, not just the outcome.
  assert.equal(TCX.hasStartTime('2026-08-23'), false, 'date-only carries no start time');
  assert.equal(TCX.hasStartTime('2026-08-23T09:30'), true, 'an ISO time part does');
  assert.equal(TCX.hasStartTime('2026-08-23 09:30'), true, 'a space-separated time does too');
  assert.equal(TCX.hasStartTime(''), false);
  assert.equal(TCX.hasStartTime(null), false);
  assert.equal(TCX.hasStartTime(undefined), false);
  // A full ISO instant with a zone is still a time-bearing start.
  assert.equal(TCX.hasStartTime('2026-08-23T09:30:00Z'), true);
});

t('a date-only start reads as LOCAL midnight, not UTC midnight', () => {
  // `new Date('2026-08-23')` is UTC midnight, which in any negative-offset zone
  // is the 22nd locally. The event must land on the day the user picked.
  const plan = TCX.planEvent(DATE_ONLY);
  const d = new Date(plan.startMs);
  assert.equal(d.getDate(), 23, 'the local day-of-month is the day the user picked (got ' + d.getDate() + ')');
  assert.equal(d.getMonth(), 7, 'the local month is August (got ' + (d.getMonth() + 1) + ')');
  assert.equal(plan.allDay, true);
});

t('an all-day event names the day on the USER\'s calendar, not the UTC one', () => {
  // This is the exact opposite rule to icsStamp, and getting it backwards moves
  // the event a day EARLY for every user west of Greenwich: the span is built
  // from local midnight, so reading its date fields in UTC subtracts a day
  // wherever the offset is negative (Spain, the US, most of the Americas).
  // A user picking 23 Aug must get 23 Aug, whatever timezone they are in.
  const offset = new Date(2026, 7, 23).getTimezoneOffset();
  if (offset >= 0) {
    console.log('      (host is east of UTC — the UTC/local divergence does not apply here; rule still asserted structurally)');
  }
  const ics = TCX.buildIcs(DATE_ONLY);
  assert.ok(/^DTSTART;VALUE=DATE:20260823$/m.test(ics),
    'the all-day DTSTART is the local calendar day (got ' + (ics.match(/^DTSTART;VALUE=DATE:.*$/m) || ['?'])[0] + ')');
  // And the formatter itself must be local-field based, not UTC-field based.
  assert.equal(TCX.icsDate(new Date(2026, 7, 23)), '20260823', 'icsDate reads local fields');
  // A timed event is the inverse: an INSTANT, so it stays UTC.
  assert.equal(TCX.icsStamp(new Date(Date.UTC(2026, 7, 23, 0, 0, 0))), '20260823T000000Z',
    'icsStamp stays UTC for timed events');
});

t('DTEND is EXCLUSIVE — a one-day trip does not spill into a second day', () => {
  const ics = TCX.buildIcs({ tripName: 'Same day', startDate: '2026-08-23', durationDays: 1 });
  assert.ok(/^DTSTART;VALUE=DATE:20260823$/m.test(ics), 'starts the 23rd');
  assert.ok(/^DTEND;VALUE=DATE:20260824$/m.test(ics), 'ends on the 24th (exclusive), never the 23rd:\n' + ics);
});

console.log('\ntrip-calendar: duration');

t('a fractional durationDays ceils to whole days for the calendar span', () => {
  // Overnight plans store a fraction (the exact distance to sunrise), so the
  // raw value is not a day count.
  const plan = TCX.planEvent(DATE_ONLY);           // 6.59
  assert.equal(plan.spanDays, 7, '6.59 days spans 7 calendar days (got ' + plan.spanDays + ')');
  const ics = TCX.buildIcs(DATE_ONLY);
  assert.ok(/^DTEND;VALUE=DATE:20260830$/m.test(ics), '23rd + 7 days = the 30th (exclusive):\n' + ics);
});

t('a sub-day trip is a one-day block, never a zero-length event', () => {
  const plan = TCX.planEvent({ tripName: 'Quick', startDate: '2026-08-23', durationDays: 0.25 });
  assert.equal(plan.spanDays, 1, '0.25 days is one calendar day');
  assert.ok(plan.endMs > plan.startMs, 'the event has positive length');
});

t('a missing / non-positive / junk duration is a single day', () => {
  [undefined, null, 0, -3, NaN, 'lots'].forEach(function (d) {
    const plan = TCX.planEvent({ tripName: 'X', startDate: '2026-08-23', durationDays: d });
    assert.equal(plan.spanDays, 1, 'duration ' + JSON.stringify(d) + ' → 1 day');
  });
});

t('a timed trip keeps its real duration in milliseconds', () => {
  const plan = TCX.planEvent({ tripName: 'X', startDate: '2026-08-23T09:00', durationDays: 0.5 });
  assert.equal(plan.endMs - plan.startMs, 0.5 * 86400000, 'a timed event spans its actual hours');
});

console.log('\ntrip-calendar: ICS escaping');

t('commas, semicolons, backslashes and newlines are escaped in TEXT fields', () => {
  const ics = TCX.buildIcs({
    tripName: 'Ronda, Andalusia; "the big one"',
    startDate: '2026-08-23',
    durationDays: 1,
    origin: 'A\\B',
  });
  const summary = ics.match(/^SUMMARY:(.*)$/m)[1];
  assert.ok(summary.indexOf('\\,') !== -1, 'a comma is escaped: ' + summary);
  assert.ok(summary.indexOf('\\;') !== -1, 'a semicolon is escaped: ' + summary);
  const loc = ics.match(/^LOCATION:(.*)$/m)[1];
  assert.ok(loc.indexOf('\\\\') !== -1, 'a backslash is escaped: ' + loc);
  // Every property must remain on ONE line: a raw CRLF would split it.
  const body = ics.split('\r\n');
  assert.ok(body.every(function (l) { return l.indexOf('\n') === -1; }), 'no property is split across lines');
  assert.ok(ics.indexOf('\r\n\r\n') === -1, 'no blank line inside the event');
});

t('a trip with no destination does not render a dangling arrow', () => {
  const ics = TCX.buildIcs({ tripName: 'Out and back', startDate: '2026-08-23', durationDays: 1, origin: 'Home' });
  const desc = ics.match(/^DESCRIPTION:(.*)$/m)[1];
  assert.ok(desc.indexOf('Home') !== -1, 'the origin is stated');
  assert.ok(desc.indexOf('→') === -1, 'no arrow without a destination: ' + desc);
});

console.log('\ntrip-calendar: Google Calendar');

t('the Google URL mirrors the all-day / timed split', () => {
  const allDay = TCX.googleCalUrl(DATE_ONLY);
  assert.ok(/dates=20260823%2F20260830/.test(allDay), 'an all-day span is dates=YYYYMMDD/YYYYMMDD: ' + allDay);
  const timed = TCX.googleCalUrl(TIMED);
  assert.ok(/dates=\d{8}T\d{6}Z%2F\d{8}T\d{6}Z/.test(timed), 'a timed span is dates=<stamp>/<stamp>: ' + timed);
  assert.ok(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/.test(allDay),
    'it is the Google add-event template');
});

t('trip names with URL-significant characters cannot truncate the URL', () => {
  const url = TCX.googleCalUrl({ tripName: 'Ronda & Co / 50%', startDate: '2026-08-23', durationDays: 1, origin: 'A=B' });
  assert.ok(url.indexOf('text=Ronda%20%26%20Co%20%2F%2050%25') !== -1, 'the name is encoded: ' + url);
  // The FIRST parameter after the base is action=TEMPLATE — a raw '&' in the
  // name would have made the name look like a new parameter.
  assert.ok(url.indexOf('&text=') !== -1, 'the name did not introduce a stray parameter');
});

t('ICS and Google agree on the span (one event, two doors)', () => {
  const ics = TCX.buildIcs(DATE_ONLY);
  const url = TCX.googleCalUrl(DATE_ONLY);
  const icsStart = ics.match(/DTSTART;VALUE=DATE:(\d{8})/)[1];
  const icsEnd = ics.match(/DTEND;VALUE=DATE:(\d{8})/)[1];
  assert.ok(url.indexOf('dates=' + encodeURIComponent(icsStart + '/' + icsEnd)) !== -1,
    'both carry the same start/end: ' + icsStart + '/' + icsEnd);
});

console.log('\ntrip-calendar: refusing to guess');

t('a trip with no readable start returns null, never a fabricated date', () => {
  [{}, { tripName: 'X' }, { tripName: 'X', startDate: '' }, { tripName: 'X', startDate: 'not-a-date' },
    { tripName: 'X', startDate: null }].forEach(function (trip) {
    assert.equal(TCX.buildIcs(trip), null, 'buildIcs refuses ' + JSON.stringify(trip.startDate));
    assert.equal(TCX.googleCalUrl(trip), null, 'googleCalUrl refuses ' + JSON.stringify(trip.startDate));
    assert.equal(TCX.canExport(trip), false, 'canExport says no for ' + JSON.stringify(trip.startDate));
  });
});

t('canExport distinguishes "no start" from "export failed"', () => {
  assert.equal(TCX.canExport(DATE_ONLY), true, 'a complete trip can be exported');
  // downloadIcs has no DOM here, so it must return false rather than claim success.
  assert.equal(TCX.downloadIcs(DATE_ONLY), false, 'with no DOM the download reports failure, not success');
});

t('missionParams fields are read when the trip keeps them there', () => {
  const plan = TCX.planEvent({
    missionParams: { startDate: '2026-08-23', durationDays: 2, activity: 'hike', origin: 'A', destination: 'B' },
  });
  assert.ok(plan, 'the nested start is found');
  assert.equal(plan.spanDays, 2);
  const ics = TCX.buildIcs({ missionParams: { startDate: '2026-08-23', durationDays: 2, activity: 'hike', origin: 'A', destination: 'B' } });
  assert.ok(/DESCRIPTION:hike · A → B/.test(ics), 'the nested fields feed the description:\n' + ics);
});

console.log('\ntrip-calendar: exposure');

t('window.TripCalendar is attached, and the module is GAS-include safe', () => {
  assert.ok(/window\.TripCalendar\s*=/.test(SRC), 'attaches window.TripCalendar');
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports (GAS include pipeline)');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
  ['buildIcs', 'googleCalUrl', 'icsStamp', 'addToCalendar', 'downloadIcs', 'planEvent', 'canExport']
    .forEach(function (fn) {
      assert.equal(typeof TCX[fn], 'function', 'exposes ' + fn + '()');
    });
});

t('icsStamp is UTC, never local', () => {
  const d = new Date(Date.UTC(2026, 7, 23, 14, 5, 9));
  assert.equal(TCX.icsStamp(d), '20260823T140509Z', 'UTC fields in a Z-stamped string');
});

t('the download filename is filesystem-safe', () => {
  assert.equal(TCX.icsFilename({ tripName: 'Sierra Traverse' }), 'Sierra_Traverse.ics');
  assert.equal(TCX.icsFilename({ tripName: 'Ronda & Co!' }), 'Ronda_Co.ics');
  assert.equal(TCX.icsFilename({ tripName: '///' }), 'trip.ics', 'a name that sanitizes to nothing still names the file');
});

console.log('\ntrip-calendar: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);