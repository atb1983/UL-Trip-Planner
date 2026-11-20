/**
 * src/utils/TripTimeAdvisor.tests.js — unit tests for the civil-twilight
 * helper additions (PR-TF.6).
 *
 * Covers:
 *   1. civilTwilightWindow — dawn/dusk endpoints relative to sunrise/sunset,
 *      offset scaling with the season, override support.
 *   2. civilTwilightCountdown — phase classification (dawn/day/dusk/night)
 *      for a fixed "now", plus mins-to-boundary and human label.
 *   3. Public API exposure (window + module export for the include pipeline).
 *
 * Run: node src/utils/TripTimeAdvisor.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// TripTimeAdvisor is a self-contained IIFE that attaches `window.TripTimeAdvisor`
// and `module.exports`. Node treats `.mjs` as ESM on require(), so load it
// through a vm sandbox (the same pattern as the js/*.tests.js modules) to
// exercise the include-pipeline contract and read the attached global.
// The advisor reads the trip's effort grade and its departure buffer from ONE
// shared module (js/services/EffortGrade.mjs, bridged as window.EffortGrade),
// so the sandbox gets the REAL service before the advisor runs — the same
// "load the real module, not a test double" arrangement the view suites use.
// The page loads it as `<script type="module" src="/js/services/
// EffortGrade.mjs">` before mount; a bridge-less sandbox would exercise only
// the advisor's degraded path and silently lose the high-effort cases.
const EFFORT_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'services', 'EffortGrade.mjs'), 'utf8')
  .replace(/^\s*export\s+/gm, '');

let ADVISOR_WIN = null;
function loadAdvisor() {
  const src = fs.readFileSync(path.join(__dirname, 'TripTimeAdvisor.mjs'), 'utf8');
  const win = { TripTimeAdvisor: undefined };
  ADVISOR_WIN = win;
  const sb = {
    console: console,
    window: win,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { dispatchEvent() {} },
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(EFFORT_SRC, sb, { filename: 'EffortGrade.mjs' });
  vm.runInContext(src, sb);
  return win.TripTimeAdvisor;
}

const TripTimeAdvisor = loadAdvisor();

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

// Fixed sun times for a deterministic day (minutes-from-midnight).
const SUN = { sunrise: 380, sunset: 1170 }; // 06:20 → 19:30

// Helper: build a Date for a given wall clock on a fixed day.
const DAY = new Date(2026, 6, 10); // 10 Jul 2026 (mid-summer → larger offset)
function at(hr, min) {
  const d = new Date(DAY);
  d.setHours(hr, min, 0, 0);
  return d;
}

// ── civilTwilightWindow ───────────────────────────────────────────
group('civilTwilightWindow: endpoints + overrides', (t) => {
  const win = TripTimeAdvisor.civilTwilightWindow(DAY, SUN);
  // With SUN override the offset is deterministic for the mid-summer date.
  assert(t, win.sunriseMinutes === 380 && win.sunsetMinutes === 1170, 'passes through sunrise/sunset');
  assert(t, win.dawnMinutes < 380, 'civil dawn precedes sunrise');
  assert(t, win.duskMinutes > 1170, 'civil dusk follows sunset');
  assert(t, win.duskMinutes - win.sunsetMinutes === win.sunriseMinutes - win.dawnMinutes,
    'dusk and dawn offsets are symmetric');
  // No override → falls back to the app's sine-model sun times.
  const win2 = TripTimeAdvisor.civilTwilightWindow(DAY);
  assert(t, typeof win2.sunriseMinutes === 'number' && typeof win2.duskMinutes === 'number',
    'works without an explicit sunTimes override');
  assert(t, win2.duskMinutes > win2.sunsetMinutes, 'dusk after sunset when auto-computed');
});

// ── sunTimesFor: a CLOCK reading, not a solar one ─────────────────
// User report: the Trip Designer's Environment card and the Skyline widget said
// 05:55 / 18:05 for a place whose topbar pill said 08:10 / 20:20. The shared
// helper returned the solar/UTC answer because nothing shifted it into the
// location's meridian and the user's zone.
group('sunTimesFor: local-clock sunrise/sunset for a place', (t) => {
  const d = new Date(2026, 8, 17);                       // 17 Sep 2026
  const cest = TripTimeAdvisor.sunTimesFor(38.98, -3.93, d, 2);
  assert(t, Math.abs(cest.sunrise - (8 * 60 + 10)) <= 15,
    'sunrise is the LOCAL clock reading (≈08:10, got ' + cest.sunrise + ')');
  assert(t, Math.abs(cest.sunset - (20 * 60 + 20)) <= 15,
    'sunset is the LOCAL clock reading (≈20:20, got ' + cest.sunset + ')');

  const utc = TripTimeAdvisor.sunTimesFor(38.98, -3.93, d, 0);
  assert(t, Math.abs((cest.sunset - utc.sunset) - 120) <= 2,
    'the zone offset shifts the pair by whole hours');
  assert(t, utc.sunset < 19 * 60, '...so the uncorrected answer is the ~2h-early value users reported');

  const noLon = TripTimeAdvisor.sunTimesFor(38.98, null, d, 2);
  assert(t, noLon.sunset > utc.sunset && noLon.sunset < cest.sunset,
    'without a longitude it lands between solar and meridian-corrected');
  const east = TripTimeAdvisor.sunTimesFor(38.98, 20, d, 2);
  assert(t, east.sunset < cest.sunset,
    'a place ~24° east reads an earlier clock sunset (the longitude term at work)');

  const polarDay = TripTimeAdvisor.sunTimesFor(70, 20, new Date(2026, 5, 21), 2);
  assert(t, polarDay.polarDay === true && polarDay.sunrise === null && polarDay.sunset === null,
    'midnight sun is FLAGGED rather than reported as a wrapped 00:xx');
  const polarNight = TripTimeAdvisor.sunTimesFor(-70, -70, new Date(2026, 5, 21), -3);
  assert(t, polarNight.polarNight === true && polarNight.sunrise === null, 'polar night is flagged too');

  const inferred = TripTimeAdvisor.sunTimesFor(40, undefined, d);
  assert(t, typeof inferred.sunset === 'number' && inferred.sunrise >= 0,
    'longitude and zone offset are both optional');
  const wrapped = TripTimeAdvisor.sunTimesFor(0, -170, d, 12);
  assert(t, wrapped.sunrise >= 0 && wrapped.sunrise < 1440 && wrapped.sunset < 1440,
    'a reading that runs past midnight wraps into one day instead of going negative');
  // A cross-realm Date (a vm sandbox here, an iframe in the app) must be
  // HONOURED: `instanceof Date` is false for it and silently used today.
  const crossRealm = TripTimeAdvisor.sunTimesFor(38.98, -3.93, new Date(2026, 11, 21), 1);
  assert(t, crossRealm.sunset < 18 * 60,
    'the requested DATE is used (winter solstice sets before 18:00), not today');
});

// ── civilTwilightCountdown phases ─────────────────────────────────
group('civilTwilightCountdown: phases at fixed times', (t) => {
  // 10:00 → full day, dusk 36-40 min after 19:30.
  const mid = TripTimeAdvisor.civilTwilightCountdown(at(10, 0), SUN);
  assert(t, mid.phase === 'day', '10:00 classifies as day');
  assert(t, typeof mid.minsToDusk === 'number' && mid.minsToDusk > 400, 'day reports mins to civil dusk');
  assert(t, /Civil twilight in/.test(mid.label), 'day label mentions upcoming twilight');

  // Just after sunset → civil dusk.
  const dusk = TripTimeAdvisor.civilTwilightCountdown(at(19, 50), SUN);
  assert(t, dusk.phase === 'dusk', '19:50 classifies as dusk');
  assert(t, dusk.minsToDusk > 0 && dusk.minsToDusk < 60, 'dusk reports remaining usable light');
  assert(t, /civil twilight/.test(dusk.label), 'dusk label mentions civil twilight');

  // Just before sunrise → civil dawn.
  const dawn = TripTimeAdvisor.civilTwilightCountdown(at(6, 5), SUN);
  assert(t, dawn.phase === 'dawn', '06:05 classifies as dawn');
  assert(t, /first light/.test(dawn.label), 'dawn label mentions first light');

  // Middle of the night → full dark, next light tomorrow morning.
  const night = TripTimeAdvisor.civilTwilightCountdown(at(23, 0), SUN);
  assert(t, night.phase === 'night', '23:00 classifies as night');
  assert(t, /next light/.test(night.label), 'night label mentions next light');
});

// ── Label pluralization + guards ──────────────────────────────────
group('civilTwilightCountdown: labels + guards', (t) => {
  const near = TripTimeAdvisor.civilTwilightCountdown(at(19, 31), SUN); // 1 min into dusk
  const d = near;
  // Boundary: at+slightly after sunset → dusk, platform-safe singleton.
  assert(t, d.phase === 'dusk', 'just after sunset is dusk');
  // A date far enough that the offset is smaller (mid-winter).
  const winter = new Date(2026, 0, 10);
  const wSun = TripTimeAdvisor.civilTwilightWindow(winter, SUN);
  assert(t, wSun.duskMinutes < TripTimeAdvisor.civilTwilightWindow(DAY, SUN).duskMinutes,
    'winter civil-dusk offset is smaller than summer');
});

// ── recommendedDepart: the effort grade decides the buffer ────────
// The departure buffer is the shared rule (0 min for a high-effort trip, 60 min
// after sunrise otherwise, 15 min when it is hot). This file used to derive
// `highEffort` from the raw `state.intensity` mirror and carry its own copy of
// the numbers, so a custom activity graded High through `customIntensity` got
// the full 60-minute buffer instead of starting at first light (audit
// 2026-09-20). The reason string states the buffer, so it pins the rule without
// depending on the day's computed sun times.
group('recommendedDepart: the ONE effort grade decides the buffer', (t) => {
  // A future start date keeps the "already past" clamp out of the way; the sun
  // times are the fixed override, so the clock reading is deterministic.
  const start = new Date(Date.now() + 90 * 86400000).toISOString();
  const dep = (state) => TripTimeAdvisor.recommendedDepart(Object.assign({ startDate: start }, state), SUN);

  const highText = 'high-effort activity generates body heat';
  const run = dep({ activity: 'run' });
  assert(t, run.iso === '06:20', 'a run starts AT sunrise (buffer 0) — got ' + run.iso);
  assert(t, run.reason.indexOf(highText) !== -1, '...and says why (the effort makes its own heat)');

  // `high` is the MIDDLE tier since the veryHigh promotion (cycle), so it keeps
  // the daylight buffer; only the top tier starts at first light.
  const cycle = dep({ activity: 'cycle' });
  assert(t, cycle.iso === '07:20', 'a cycle keeps the full daylight buffer — got ' + cycle.iso);

  // A custom activity's grade is the user's own choice — and `high` is still the
  // middle tier, whatever field it came from.
  const custom = dep({ activity: 'custom', customIntensity: 'high' });
  assert(t, custom.iso === '07:20',
    'a custom HIGH-effort trip keeps the daylight buffer (graded through customIntensity, not the mirror) — got ' + custom.iso);
  const customTop = dep({ activity: 'custom', customIntensity: 'veryHigh' });
  assert(t, customTop.iso === '06:20',
    'a custom veryHigh trip starts at sunrise — got ' + customTop.iso);
  const customLow = dep({ activity: 'custom', customIntensity: 'low' });
  assert(t, customLow.iso === '07:20', 'a custom low-effort trip keeps the full daylight buffer — got ' + customLow.iso);

  const hike = dep({ activity: 'hike' });
  assert(t, hike.iso === '07:20', 'a hike keeps the 60-minute daylight buffer — got ' + hike.iso);
  assert(t, hike.reason.indexOf('full daylight') !== -1, '...and states the default reason');

  // The mirror may not outvote the activity (the stale-value bug).
  const stale = dep({ activity: 'walk', intensity: 'high' });
  assert(t, stale.iso === '07:20', 'a stale high mirror cannot move a walk to sunrise — got ' + stale.iso);

  // Hot day: the buffer shortens to 15 minutes — but never for a high-effort trip.
  ADVISOR_WIN.__tdLastWeatherData = { temp: 30 };
  try {
    const hotHike = dep({ activity: 'hike' });
    assert(t, hotHike.iso === '06:35', 'a hike on a hot day starts 15 minutes after sunrise — got ' + hotHike.iso);
    assert(t, hotHike.reason.indexOf('15 min') !== -1, '...and says so');
    const hotRun = dep({ activity: 'run' });
    assert(t, hotRun.iso === '06:20', 'heat does not push a high-effort start later — got ' + hotRun.iso);
  } finally {
    delete ADVISOR_WIN.__tdLastWeatherData;
  }
});

// ── Clock parsing (user report 2026-11-18) ────────────────────────
// The 12-hour label lost its meridiem: `parseInt('13 PM')` is 13, so an
// evening camp read as 06:13 and the log folded its row into "Earlier".
group('parseTimeToMinutes reads both clocks the advisor hands out', (t) => {
  const p = TripTimeAdvisor.parseTimeToMinutes;
  assert(t, p('6:13 PM') === 18 * 60 + 13, 'a 12-hour evening label is 18:13 — got ' + p('6:13 PM'));
  assert(t, p('6:13 AM') === 6 * 60 + 13, 'a morning label stays 06:13 — got ' + p('6:13 AM'));
  assert(t, p('12:05 AM') === 5, 'the midnight hour reads 00:05 — got ' + p('12:05 AM'));
  assert(t, p('12:30 PM') === 12 * 60 + 30, 'the noon hour stays 12:30 — got ' + p('12:30 PM'));
  assert(t, p('18:13') === 18 * 60 + 13, 'the 24-hour iso string is unchanged — got ' + p('18:13'));
  assert(t, p('') === null && p(null) === null && p(undefined) === null, 'nothing to read is null');
  assert(t, p('pm') === null, 'a meridiem alone is not a clock');
});

// ── Public API exposure ───────────────────────────────────────────
group('public API exposure', (t) => {
  assert(t, typeof TripTimeAdvisor.civilTwilightWindow === 'function', 'civilTwilightWindow exported');
  assert(t, typeof TripTimeAdvisor.civilTwilightCountdown === 'function', 'civilTwilightCountdown exported');
  const src = fs.readFileSync(path.join(__dirname, 'TripTimeAdvisor.mjs'), 'utf8');
  assert(t, /window\.TripTimeAdvisor\s*=/.test(src), 'attaches window.TripTimeAdvisor');
});

// ── One clock, not two (user report 2026-11-20) ──────────────────
// The advisor clamped its recommended instant but then formatted the ISO from
// `sunrise + buffer`, so `iso` and `time` described different moments: the
// on-trail log dropped its Best start as "before the trip" while the forecast
// timeline re-pinned the same row to the wall clock. And `recommendedReturn`
// added a FRACTIONAL `(durationDays - 1)` day, so a 1.1-day plan advertised a
// return 2h24m after sunset.
group('one clock: iso and time agree, and the return is a calendar day', (t) => {
  const SUN_TODAY = { sunrise: 8 * 60 + 24, sunset: 18 * 60 + 6 };
  const today = new Date();
  today.setHours(14, 41, 0, 0);
  const dep = TripTimeAdvisor.recommendedDepart({ startDate: today.toISOString(), activity: 'hike' }, SUN_TODAY);
  t(TripTimeAdvisor.parseTimeToMinutes(dep.time) === TripTimeAdvisor.parseTimeToMinutes(dep.iso),
    'the 12-hour label and the ISO name the same instant (got ' + dep.time + ' / ' + dep.iso + ')');
  t(/^\d{2}:\d{2}$/.test(dep.iso), 'the ISO is a real 24-hour clock (got ' + dep.iso + ')');

  const start = new Date(2026, 10, 20, 14, 41);
  const ret = (dur) => TripTimeAdvisor.recommendedReturn({ durationDays: dur }, start, SUN_TODAY);
  t(ret(1.1) === '6:06 PM', 'a 1.1-day plan returns at SUNSET, not 2h24m after it (got ' + ret(1.1) + ')');
  t(ret(1.9) === '6:06 PM', 'a fractional duration rounds to its calendar day (got ' + ret(1.9) + ')');
  t(ret(2) === '6:06 PM', 'a whole two-day plan still ends on its second evening (got ' + ret(2) + ')');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);