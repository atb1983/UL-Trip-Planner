/**
 * js/trip-day-plan.tests.js — the per-day departure plan seam.
 *
 * The point of this module is that day 3 of a trip is advised for day 3: its own
 * place, its own weather, its own stretch, and what actually happened before it.
 * These tests pin each of those, plus the honesty rules (a day that cannot fit
 * in daylight says so, a past day is never re-advised, weather moves no clocks).
 *
 * Run: node js/trip-day-plan.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPlan() {
  const src = fs.readFileSync(path.join(__dirname, 'trip-day-plan.mjs'), 'utf8');
  const sb = { console, module: { exports: {} } };
  vm.createContext(sb);
  // .mjs is ESM in plain Node: strip the export keywords and capture the API
  // off globalThis (the module body is strict, so a bare assignment would throw).
  vm.runInContext(src.replace(/^export /gm, '')
    + '\nglobalThis.__api = { buildDayPlan, minutesToIso, isoToMinutes };', sb);
  return sb.__api;
}
const { buildDayPlan, minutesToIso, isoToMinutes } = loadPlan();

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => {
    if (cond) { passed++; } else { failed++; console.log('  ✗ ' + msg); }
  });
}

/** A sun-times stub whose "place" AND date change the answer, so a per-day
 *  point and a per-day date are both observable: west-longitude places see a
 *  later sunrise, and the stub swings with the month. The expectations below
 *  read through the same helper so the arithmetic cannot drift from the stub. */
const SUNRISE_BASE = 360, SUNSET_BASE = 1200;
const sunTimesFor = (lat, lon, date) => ({
  sunrise: sunriseFor(lon, date),
  sunset: sunsetFor(lon, date),
});
function _shift(lon, date) {
  const byLon = (typeof lon === 'number' ? (lon + 3) * 4 : 0);   // 4 min per degree
  // The module is loaded in a vm sandbox, so the Date it hands back is built in
  // THAT realm — `instanceof Date` would be false here and the month would read
  // as 0. Re-wrap it in this realm before asking for the month.
  const d = (date instanceof Date) ? date : new Date(date);
  const byMonth = isNaN(d.getTime()) ? 0 : (d.getMonth() % 3) * 10;
  return byLon + byMonth;
}
function sunriseFor(lon, date) { return SUNRISE_BASE + _shift(lon, date); }
function sunsetFor(lon, date) { return SUNSET_BASE + _shift(lon, date); }

// The dates used throughout: Sep 18/19/20 2026 (month 8 → +20 in the stub).
const D0 = new Date(2026, 8, 18);
const D1 = new Date(2026, 8, 19);
const D2 = new Date(2026, 8, 20);

group('per-day sun times come from each day’s own point', (t) => {
  const plan = buildDayPlan({
    durationDays: 3,
    activity: 'hike',
    now: 0,
    sunTimesFor,
    base: { lat: 40, lon: -3 },
    days: [
      { index: 0, date: D0, lat: 40, lon: -3, high: 20 },
      { index: 1, date: D1, lat: 40, lon: -3, high: 20 },
      { index: 2, date: D2, lat: 40.5, lon: -4.5, high: 20 },
    ],
  });
  t(plan.days.length === 3, 'one entry per trip day (got ' + plan.days.length + ')');
  t(plan.days[0].startMin === sunriseFor(-3, D0) + 60,
    'a normal day starts an hour after sunrise (got ' + plan.days[0].startIso + ')');
  t(plan.days[2].startMin === sunriseFor(-4.5, D2) + 60,
    'the last day is advised for ITS place and date, not the trailhead (got ' + plan.days[2].startIso + ')');
  t(plan.days[0].startMin !== plan.days[2].startMin,
    'so a multi-day trip does not repeat day 1’s clock every day');
  t(plan.days[0].endKind === 'camp' && plan.days[2].endKind === 'return',
    'mid-trip days end at camp, the last day ends at the trailhead');
  t(plan.days[0].endMin === sunsetFor(-3, D0), 'camp is sunset at that day’s place');
});

group('the heat buffer and high-effort rule follow the DAY', (t) => {
  const days = [
    { index: 0, date: D0, lat: 40, lon: -3, high: 22 },
    { index: 1, date: D1, lat: 40, lon: -3, high: 31 },
  ];
  const hiking = buildDayPlan({ durationDays: 2, activity: 'hike', now: 0, sunTimesFor, days });
  t(hiking.days[0].startMin === sunriseFor(-3, D0) + 60, 'a cool day keeps the 60 min buffer');
  t(hiking.days[1].startMin === sunriseFor(-3, D1) + 15,
    'a hot day starts 15 min after ITS OWN sunrise (got ' + hiking.days[1].startIso + ')');
  t(hiking.days[1].hot === true && hiking.days[0].hot === false, 'hot is read per day');

  const running = buildDayPlan({
    durationDays: 2, activity: 'run', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 30 }],
  });
  t(running.days[0].startMin === sunriseFor(-3, D0), 'high-effort activity starts at sunrise, heat or not');

  const customHigh = buildDayPlan({
    durationDays: 1, activity: 'custom', intensity: 'high', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 12 }],
  });
  t(customHigh.days[0].startMin === sunriseFor(-3, D0), 'a custom high-intensity trip counts as high effort');
});

group('a day that cannot fit in daylight says so — and starts earlier', (t) => {
  // 30 km at 3 km/h = 10 h of walking; sunrise 370, sunset 1270 → 15 h of
  // daylight, so it fits. 40 km at 3 km/h = 13.3 h still fits. 60 km does not.
  const fits = buildDayPlan({
    durationDays: 1, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 20, km: 30, paceKmh: 3 }],
  });
  t(fits.days[0].startMin === sunriseFor(-3, D0) + 60 && fits.days[0].notes.length === 0,
    'a day that fits is left at sunrise + buffer');

  const tight = buildDayPlan({
    durationDays: 1, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 20, km: 60, paceKmh: 3 }],
  });
  const note = tight.days[0].notes.find((n) => n.code === 'headlamp' || n.code === 'dayTooLong');
  t(!!note, 'an impossible day carries a warning note');
  t(tight.days[0].startMin < sunriseFor(-3, D0) + 60,
    'and its start moves earlier than sunrise + buffer (got ' + tight.days[0].startIso + ')');
  t(tight.days[0].daylightShortMin > 0, 'the warning carries how much daylight it is short by');

  const impossible = buildDayPlan({
    durationDays: 1, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 20, km: 400, paceKmh: 3 }],
  });
  t(impossible.days[0].startMin === 4 * 60,
    'the start never crosses the 04:00 floor (got ' + impossible.days[0].startIso + ')');
  t(impossible.days[0].notes.some((n) => n.code === 'dayTooLong'),
    'and a day that still cannot fit says exactly that instead of pretending');
});

group('weather is advisory — it never invents a clock', (t) => {
  const wet = buildDayPlan({
    durationDays: 1, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 20, rain: 80, wind: 55 }],
  });
  t(wet.days[0].startMin === sunriseFor(-3, D0) + 60,
    'rain and wind leave the daylight-based start alone');
  t(wet.days[0].notes.some((n) => n.code === 'rain') && wet.days[0].notes.some((n) => n.code === 'wind'),
    'but both are flagged as notes');

  const unknown = buildDayPlan({
    durationDays: 1, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3 }],
  });
  t(unknown.days[0].notes.some((n) => n.code === 'weatherUnknown'),
    'a day past the forecast horizon says the weather is unknown');
  t(unknown.days[0].startMin === sunriseFor(-3, D0) + 60, 'and still gets its sun-based times');
});

group('progress notes, past days, and the trip shapes', (t) => {
  const behind = buildDayPlan({
    durationDays: 2, activity: 'hike', now: 0, sunTimesFor,
    days: [
      { index: 0, date: D0, lat: 40, lon: -3, high: 20 },
      { index: 1, date: D1, lat: 40.2, lon: -3.2, high: 20, remainingKm: 18, plannedKm: 12 },
    ],
  });
  const note = behind.days[1].notes.find((n) => n.code === 'behind');
  t(!!note && note.value === 6, 'a day carrying more than it planned says how far behind it is (got ' + (note && note.value) + ')');

  const now = new Date(2026, 8, 19, 9, 0).getTime();
  const past = buildDayPlan({
    durationDays: 3, activity: 'hike', now, sunTimesFor,
    days: [
      { index: 0, date: D0, lat: 40, lon: -3, high: 20 },
      { index: 1, date: D1, lat: 40, lon: -3, high: 20 },
      { index: 2, date: D2, lat: 40, lon: -3, high: 20 },
    ],
  });
  t(past.days[0].state === 'past' && past.days[1].state === 'today' && past.days[2].state === 'planned',
    'days split into past / today / planned (got ' + past.days.map((d) => d.state).join(',') + ')');

  // ── Deployed ≠ departed (user request) ────────────────────────────────
  // The trip marker says the mission is live; only a check-in says anyone
  // moved. Until then the plan is a comparison against the clock.
  const live = {
    durationDays: 2, activity: 'hike', startedAt: new Date(2026, 8, 18, 6, 0).getTime(),
    now: new Date(2026, 8, 18, 7, 40).getTime(), sunTimesFor,
    days: [
      { index: 0, date: D0, lat: 40, lon: -3, high: 20, km: 12, paceKmh: 4 },
      { index: 1, date: D1, lat: 40, lon: -3, high: 20, km: 12, paceKmh: 4 },
    ],
  };
  const stood = buildDayPlan(live).days[0];
  t(stood.notLeftYet === true && stood.nowIso === '07:40',
    'a live trip with no check-ins reports the deployed-but-not-departed state (got ' + stood.nowIso + ')');
  t(stood.projectedEndIso != null && stood.delayMin > 0,
    'it says where leaving NOW lands the day (end ' + stood.projectedEndIso + ', ' + stood.delayMin + ' min after the planned start)');
  t(stood.state === 'today', 'and the day it is happening on is marked today');

  const moved = buildDayPlan(Object.assign({}, live, { moving: true })).days[0];
  t(moved.notLeftYet === false,
    'once a check-in exists the trip is moving, so no "not left yet" line is claimed');

  const never = buildDayPlan(Object.assign({}, live, { startedAt: null })).days[0];
  t(never.notLeftYet === false && never.projectedEndIso === null,
    'a trip that never started keeps the plain plan (no delta, no projection)');

  const laterDay = buildDayPlan(live).days[1];
  t(laterDay.notLeftYet === false && laterDay.nowIso === null,
    'a later day of a live trip is not claimed as "not left yet"');

  // ── Sunrise at the start, sunset at the camp ───────────────────────────
  const spans = buildDayPlan({
    durationDays: 1, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, latEnd: 41.5, lonEnd: -3, high: 20 }],
  }).days[0];
  t(spans.startMin === sunriseFor(-3, D0) + 60 && spans.endMin === sunsetFor(-3, D0),
    'the day starts on its own point and ends on the camp’s (got ' + spans.startIso + '/' + spans.endIso + ')');
  t(spans.endMin === sunsetFor(-3, D0),
    'the camp point, not the start point, sets the day’s end (got ' + spans.endIso + ')');

  const overnight = buildDayPlan({
    durationDays: 1, overnight: true, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 20 }],
  });
  t(overnight.days[0].endKind === 'camp',
    'an overnight trip sleeps out — its first day still ends at camp');

  const quick = buildDayPlan({
    durationDays: 1, quickTrip: true, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: D0, lat: 40, lon: -3, high: 20 }],
  });
  t(quick.days[0].endKind === 'return', 'a quick out-and-back returns the same day');
});

group('guards: nothing throws, nothing is fabricated', (t) => {
  const empty = buildDayPlan({});
  t(empty.days.length === 1 && empty.days[0].endKind === 'return',
    'no input at all still yields one honest fallback day');
  t(empty.days[0].startMin === 6 * 60 + 60 && empty.days[0].endMin === 20 * 60,
    'with the fallback window, not invented sun times (got ' + empty.days[0].startIso + ')');

  const noAdvisor = buildDayPlan({
    durationDays: 2, activity: 'hike', now: 0,
    days: [{ index: 0, date: D0 }, { index: 1, date: D1 }],
  });
  t(noAdvisor.days[1].startIso === '07:00',
    'without a sun source the same fallback window is used for every day');

  const throwing = buildDayPlan({
    durationDays: 1, sunTimesFor: () => { throw new Error('boom'); },
    days: [{ index: 0, date: D0, lat: 40, lon: -3 }],
  });
  t(throwing.days[0].startIso === '07:00', 'a throwing sun source degrades to the fallback window');

  const badDates = buildDayPlan({
    durationDays: 2, activity: 'hike', now: 0, sunTimesFor,
    days: [{ index: 0, date: new Date('nope') }, { index: 1 }],
  });
  t(badDates.days.length === 2 && /^\d{2}:\d{2}$/.test(badDates.days[1].startIso),
    'unparseable dates still produce a plan instead of a crash');

  t(minutesToIso(390) === '06:30' && minutesToIso(-5) === '00:00' && minutesToIso(1e9) === '23:59',
    'minutesToIso clamps instead of wrapping into the wrong day');
  t(isoToMinutes('06:30') === 390 && isoToMinutes('6:05') === 365
    && isoToMinutes('24:00') === null && isoToMinutes('nope') === null,
  'isoToMinutes is strict about a real clock time');
});

// ── The check-ins are the day's record ────────────────────────────────────
// The plan says what the day is FOR; the check-ins say what happened. These
// pin the attribution rule (a record belongs to the day its own timestamp falls
// on), the comparison (signed deltas against the plan that was just built) and
// the silences (one record is not a departure+arrival; a bad record and a day
// outside the trip produce nothing at all).
group('the check-ins are the day\u2019s record (actual vs planned)', (t) => {
  const days = [
    { index: 0, date: D0, lat: 40, lon: -3, high: 20 },
    { index: 1, date: D1, lat: 40, lon: -3, high: 20 },
  ];
  const base = { durationDays: 2, activity: 'hike', now: 0, sunTimesFor, days };
  // The stub's window for this place/month is sunrise 06:20 + the 60-min dawn
  // buffer = 07:20, sunset 20:20 — asserted below, not assumed.
  const plain = buildDayPlan(Object.assign({}, base));
  t(plain.days[1].startIso === '07:20' && plain.days[1].endIso === '20:20',
    'control: the plan for this place/month is 07:20 → 20:20 (got '
    + plain.days[1].startIso + ' → ' + plain.days[1].endIso + ')');
  t(plain.days[0].actual === null && plain.days[1].actual === null,
    'no check-ins → no record (never a fabricated time)');

  const late = new Date(2026, 8, 19, 8, 20).getTime();   // day 2, 60 min late
  const early = new Date(2026, 8, 19, 19, 40).getTime(); // day 2, 40 min early
  const withRec = buildDayPlan(Object.assign({}, base, {
    checkins: [{ timestamp: late, wpId: 'wp-1' }, { timestamp: early, wpId: 'wp-2' }],
  }));
  const d2 = withRec.days[1];
  t(d2.actual && d2.actual.count === 2, 'both records on day 2 are day 2\u2019s (got '
    + (d2.actual && d2.actual.count) + ')');
  t(withRec.days[0].actual === null,
    'day 1 stays silent: the records happened on day 2\u2019s own calendar day');
  t(d2.actual.startIso === '08:20' && d2.actual.endIso === '19:40',
    'the earliest record is the day\u2019s start, the latest is its end (got '
    + d2.actual.startIso + ' / ' + d2.actual.endIso + ')');
  t(d2.actual.startDeltaMin === 60 && d2.actual.endDeltaMin === -40,
    'deltas are SIGNED against the plan (later positive, earlier negative — got '
    + d2.actual.startDeltaMin + ' / ' + d2.actual.endDeltaMin + ')');
  t(d2.actual.plannedStartIso === '07:20' && d2.actual.plannedEndIso === '20:20'
    && d2.actual.endKind === 'return',
    'the record carries the plan it was compared against (and the day\u2019s own end kind)');
  t(d2.startIso === '07:20' && d2.endIso === '20:20',
    'the RECORD never rewrites the plan it is compared to');

  const outOfRange = buildDayPlan(Object.assign({}, base, {
    checkins: [{ timestamp: new Date(2026, 8, 25, 9, 0).getTime(), wpId: 'w' }],
  }));
  t(outOfRange.days[0].actual === null && outOfRange.days[1].actual === null,
    'records outside the trip\u2019s own days are ignored, not parked on the nearest day');

  const single = buildDayPlan(Object.assign({}, base, {
    checkins: [{ timestamp: new Date(2026, 8, 19, 9, 5).getTime(), wpId: 'w' }],
  }));
  t(single.days[1].actual.count === 1 && single.days[1].actual.startIso === '09:05'
    && single.days[1].actual.startDeltaMin === 105,
    'one record reports the day\u2019s start and its delta (got '
    + JSON.stringify(single.days[1].actual && single.days[1].actual.startIso) + ')');
  t(single.days[1].actual.endIso === null && single.days[1].actual.endDeltaMin === null,
    'ONE record is a sighting, not an arrival: the day\u2019s end stays unreported');

  const earlyStart = buildDayPlan(Object.assign({}, base, {
    checkins: [{ timestamp: new Date(2026, 8, 19, 6, 0).getTime(), wpId: 'w' }],
  }));
  t(earlyStart.days[1].actual.startDeltaMin === -80,
    'an early start reports a negative delta (got '
    + earlyStart.days[1].actual.startDeltaMin + ')');

  const numeric = buildDayPlan(Object.assign({}, base, {
    checkins: [new Date(2026, 8, 19, 9, 5).getTime()],
  }));
  t(numeric.days[1].actual && numeric.days[1].actual.count === 1,
    'a bare timestamp counts as a record (the store\u2019s own shape is { timestamp })');

  const junk = buildDayPlan(Object.assign({}, base, {
    checkins: [null, undefined, {}, { timestamp: 'nope' }, { timestamp: -5 }, 0, 'x'],
  }));
  t(junk.days[0].actual === null && junk.days[1].actual === null,
    'malformed records are ignored instead of producing a clock time');
});

// ── Today's advice is a clock the reader can use ─────────────────────────
// User report 2026-11-20: the trip planner's conditions card and the forecast
// timeline stated two different "best start" times four minutes apart, and the
// on-trail log showed no best start at all. The shared rule: a day still ahead
// is advised at dawn, and TODAY stops advising a dawn the clock has passed —
// the trip's own planned start is the one instant every surface can state.
group('today never advertises a dawn the clock is past', (t) => {
  const today = new Date(2026, 10, 20);
  const at = (h, m) => new Date(2026, 10, 20, h, m).getTime();
  const days = [{ index: 0, date: today, high: 20 }];
  const run = (startH, startM, nowMs) => buildDayPlan({
    startDate: new Date(2026, 10, 20, startH, startM),
    durationDays: 1, activity: 'hike', now: nowMs, sunTimesFor, days,
  }).days[0];
  // The control is the same day with the clock at midnight: no floor applies,
  // so it states the dawn advice this stub's sun times produce.
  const control = run(14, 41, 0).startIso;
  const ahead = run(14, 41, at(6, 0));
  t(ahead.startIso === control && control < '14:41',
    'a window still ahead keeps the dawn advice (got ' + ahead.startIso
    + ', dawn ' + control + ')');
  const passed = run(14, 41, at(15, 1));
  t(passed.startIso === '14:41',
    'a passed window states the plan\u2019s own clock (got ' + passed.startIso + ')');
  t(passed.plannedMin === 881, 'and echoes the plan clock it floored to (got ' + passed.plannedMin + ')');
  const future = buildDayPlan({
    startDate: new Date(2026, 10, 25, 14, 41), durationDays: 1,
    activity: 'hike', now: at(15, 1), sunTimesFor,
    days: [{ index: 0, date: new Date(2026, 10, 25), high: 20 }],
  }).days[0];
  t(future.startIso === control,
    'a FUTURE trip\u2019s first day keeps the dawn advice (got ' + future.startIso
    + ', dawn ' + control + ')');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
