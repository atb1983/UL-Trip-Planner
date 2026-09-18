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

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
