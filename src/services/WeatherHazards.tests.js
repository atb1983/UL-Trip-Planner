/**
 * WeatherHazards.tests.js — canonical trip-window hazard downgrade rule.
 * ====================================================================
 * Pins the SINGLE SOURCE OF TRUTH contract (src/services/WeatherHazards.mjs):
 *
 *   RULE (user request): a hazard detected OUTSIDE the trip's range is a
 *   YELLOW warning ONLY — informational, with its time + \"outside your
 *   trip window\". In-window (or no-trip) hazards keep native severity.
 *   Window = REAL hours [startMs, startMs + durationDays·86400000).
 *   Downgrade applies everywhere a trip draft exists.
 *
 * The module is pure ESM (no imports), so this CJS test loads it with a
 * dynamic import() and also verifies the sanctioned window.WeatherHazards
 * bridge when a window global exists.
 *
 * Run: node src/services/WeatherHazards.tests.js
 */

'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const DAY_MS = 86400000;

// Helpers to build concrete local dates without TZ ambiguity.
function at(dayOffset, hh, mm) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  if (hh != null) d.setHours(hh, mm || 0, 0, 0);
  return d.getTime();
}
function iso(ms) {
  const d = new Date(ms);
  const p = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}

async function run() {
  const moduleUrl = 'file://' + path.join(__dirname, 'WeatherHazards.mjs');
  const H = await import(moduleUrl);
  const bridge = H;

  // ── Thresholds: the single home of the red/yellow values ─────────────
  assert.equal(bridge.HAZARD_THRESHOLDS.rainSevere, 80, 'rain severe 80');
  assert.equal(bridge.HAZARD_THRESHOLDS.windSevere, 45, 'wind severe 45');
  assert.equal(bridge.HAZARD_THRESHOLDS.freezeSevere, -3, 'freeze severe -3');
  assert.equal(bridge.HAZARD_THRESHOLDS.heatSevere, 36, 'heat severe 36');
  assert.equal(bridge.HAZARD_THRESHOLDS.heatHigh, 30, 'heat high 30');
  assert.equal(bridge.HAZARD_THRESHOLDS.windHigh, 40, 'wind high 40');
  assert.equal(bridge.HAZARD_THRESHOLDS.rainHeavy, 60, 'rain heavy 60');
  assert.equal(bridge.HAZARD_THRESHOLDS.freeze, 0, 'freeze 0');

  // ── Activity-aware severity (user decision 2026-09) ───────────────────
  // Intense effort drops the heat-SEVERE line (body heat) and raises the
  // cold-SEVERE line (sweat + wind chill). FOUR tiers since the veryHigh
  // promotion: 36° low / 34° mod / 32° high / 30° veryHigh; −3° / −1° / 0° /
  // +1°. MED lines move a half-step.
  const base = bridge.activityAdjustedThresholds(undefined);
  assert.equal(base.heatSevere, 36, 'no intensity → heat severe 36 baseline');
  assert.equal(base.coldSevere, -3, 'no intensity → cold severe −3 baseline');
  assert.equal(base.heatMed, 30, 'heat MED line stays 30 for everyone');
  assert.equal(base.coldMed, 0, 'cold MED line stays 0 at baseline');
  const low = bridge.activityAdjustedThresholds('low');
  assert.equal(low.heatSevere, 36, 'low effort → heat severe 36');
  assert.equal(low.coldSevere, -3, 'low effort → cold severe −3');
  const mod = bridge.activityAdjustedThresholds('mod');
  assert.equal(mod.heatSevere, 34, 'mod effort → heat severe 34 (a 34° hike is severe)');
  assert.equal(mod.coldSevere, -1, 'mod effort → cold severe −1');
  assert.equal(mod.coldMed, 1, 'mod effort → cold MED 1');
  const high = bridge.activityAdjustedThresholds('high');
  assert.equal(high.heatSevere, 32, 'high effort → heat severe 32 (a 32° cycle is severe)');
  assert.equal(high.coldSevere, 0, 'high effort → cold severe 0');
  assert.equal(high.coldMed, 2, 'high effort → cold MED 2');
  const veryHigh = bridge.activityAdjustedThresholds('veryHigh');
  assert.equal(veryHigh.heatSevere, 30, 'veryHigh effort → heat severe 30 (a 30° run is severe)');
  assert.equal(veryHigh.coldSevere, 1, 'veryHigh effort → cold severe +1');
  assert.equal(veryHigh.coldMed, 2, 'veryHigh effort → cold MED 2');
  assert.equal(bridge.effortHeatDrop('veryHigh'), 6, 'effortHeatDrop veryHigh = 6');
  assert.equal(bridge.effortHeatDrop('high'), 4, 'effortHeatDrop high = 4');
  assert.equal(bridge.effortHeatDrop('mod'), 2, 'effortHeatDrop mod = 2');
  assert.equal(bridge.effortHeatDrop('low'), 0, 'effortHeatDrop low = 0');
  assert.equal(bridge.effortHeatDrop('bogus'), 0, 'unknown intensity drops nothing');
  assert.equal(bridge.effortColdRise('veryHigh'), 4, 'effortColdRise veryHigh = 4');
  assert.equal(bridge.effortColdRise('high'), 3, 'effortColdRise high = 3');
  assert.equal(bridge.effortColdRise('mod'), 2, 'effortColdRise mod = 2');
  assert.equal(bridge.effortColdRise('low'), 0, 'effortColdRise low = 0');

  // ── Window math: real hours, incl. sub-day quick trips ────────────────
  const startMs = at(3, 6, 11); // day+3 at 06:11
  const draft = { startDate: iso(startMs), durationDays: 0.1 };
  const win = H.tripWindowFromDraft(draft);
  assert.ok(win, 'window resolves from a draft');
  assert.equal(win.startMs, startMs, 'startMs = the selected 06:11');
  // 0.1 day = 2h24m → ends 08:35 the SAME day (real-hours rule).
  assert.equal(win.endMs, startMs + 0.1 * DAY_MS, 'endMs = start + 0.1d exactly');
  assert.equal(new Date(win.endMs).getHours(), 8, 'sub-day trip ends 08:xx');
  assert.equal(new Date(win.endMs).getMinutes(), 35, 'sub-day trip ends :35 (06:11 + 2h24m)');
  assert.equal(win.startKey, win.endKey, 'sub-day trip starts + ends the same calendar day');

  // Whole-day trip (1d) ends 24h later on the next day.
  const win1 = H.tripWindowFromDraft({ startDate: iso(startMs), durationDays: 1 });
  assert.equal(win1.endMs, startMs + DAY_MS, '1-day trip = +24h');
  assert.notEqual(win1.startKey, win1.endKey, '1-day trip crosses into the next day');

  // A draft that still carries the whole-day placeholder beside its real
  // hours must NOT widen a sub-day trip: 9.05 hours replace the 1-day span,
  // so a 22:00 downpour is outside 08:32–17:35 (user report).
  const winH = H.tripWindowFromDraft({ startDate: iso(startMs), durationDays: 1, durationHours: 9.05 });
  assert.equal(winH.endMs, startMs + 9.05 * 3600000, 'durationHours replaces the whole-day placeholder');
  assert.equal(winH.subDay, true, 'a 9-hour trip is sub-day');
  // An explicit multi-day span still wins over a leftover hour value — the
  // same rule the designer score draft documents.
  const win2 = H.tripWindowFromDraft({ startDate: iso(startMs), durationDays: 2, durationHours: 2.4 });
  assert.equal(win2.endMs, startMs + 2 * DAY_MS, 'an explicit multi-day span still wins over hours');

  // No usable window → null (pure forecast browsing).
  assert.equal(H.tripWindowFromDraft({}), null, 'no startDate → no window');
  assert.equal(H.tripWindowFromDraft({ startDate: iso(startMs) }), null, 'no duration → no window');
  assert.equal(H.tripWindowFromDraft({ startDate: 'garbage', durationDays: 2 }), null, 'unparsable startDate → no window');
  assert.equal(H.tripWindowFromDraft(null), null, 'null draft → no window');

  // ── Time-level classification (the agreed precision) ──────────────────
  assert.equal(H.relationForTime(win.startMs - 1, win), 'before', '1ms before start → before');
  assert.equal(H.relationForTime(win.startMs, win), 'in', 'at start → in');
  assert.equal(H.relationForTime(win.endMs - 1, win), 'in', '1ms before end → in');
  assert.equal(H.relationForTime(win.endMs, win), 'after', 'at/after end → after');
  assert.equal(H.relationForTime(startMs + 0.5 * DAY_MS, win), 'after', '18:00 the same day (trip ended 08:35) → after');
  assert.equal(H.relationForTime(startMs - 2 * 3600000, win), 'before', '04:11 pre-dawn before the 06:11 start → before');
  assert.equal(H.relationForTime(startMs + 3 * DAY_MS, null), 'noWindow', 'no window → noWindow');
  assert.equal(H.relationForTime(startMs + 3 * DAY_MS, win1), 'after', 'day+3 vs a 1-day trip → after');
  assert.equal(H.relationForTime(startMs, win1), 'in', 'start of a 1-day trip → in');

  // ── THE RULE: out-of-window reds downgrade to yellow + flagged ────────
  const redIn = H.applyTripWindowRule({ severity: 'red', whenMs: startMs + 3600000 }, win1);
  assert.equal(redIn.displaySeverity, 'red', 'in-window red stays red');
  assert.equal(redIn.outsideTrip, false, 'in-window is not outsideTrip');

  // Sub-day trip: 18:00 heavy rain the same day is OUTSIDE (real hours).
  const lateRed = H.applyTripWindowRule({ severity: 'red', whenMs: startMs + 0.5 * DAY_MS }, win);
  assert.equal(lateRed.relation, 'after', '18:00 > 08:35 end → after');
  assert.equal(lateRed.displaySeverity, 'yellow', 'out-of-window red → yellow only');
  assert.equal(lateRed.outsideTrip, true, 'flagged outsideTrip');

  // Pre-start red downgrades too.
  const earlyRed = H.applyTripWindowRule({ severity: 'red', whenMs: startMs - 7200000 }, win);
  assert.equal(earlyRed.relation, 'before', '04:11 before the 06:11 start → before');
  assert.equal(earlyRed.displaySeverity, 'yellow', 'pre-start red → yellow only');
  assert.equal(earlyRed.outsideTrip, true, 'pre-start flagged outsideTrip');

  // No window → native severity preserved (browsing context).
  const noWin = H.applyTripWindowRule({ severity: 'red', whenMs: startMs }, null);
  assert.equal(noWin.displaySeverity, 'red', 'no draft → native red preserved');
  assert.equal(noWin.outsideTrip, false, 'no draft → not outsideTrip');

  // ── Date-key fallback (day summaries without hour times) ──────────────
  const keyBefore = H.dateKeyOfDate(new Date(startMs - 2 * DAY_MS));
  const keyAfter = H.dateKeyOfDate(new Date(startMs + 5 * DAY_MS));
  assert.equal(H.relationForDateKey(keyBefore, win1), 'before', 'day before the trip → before');
  assert.equal(H.relationForDateKey(keyAfter, win1), 'after', 'day after the trip → after');
  assert.equal(H.relationForDateKey(win1.startKey, win1), 'in', 'start day without a time → conservatively in');
  assert.equal(H.relationForDateKey(win1.endKey, win1), 'in', 'end day without a time → conservatively in');
  assert.equal(H.relationForDateKey(null, win1), 'noWindow', 'no key → noWindow');
  const dayBefore = H.applyTripWindowRule({ severity: 'red', dateISO: keyBefore + 'T00:00:00' }, win1);
  assert.equal(dayBefore.displaySeverity, 'yellow', 'fully-outside day (no hour) downgrades via dateKey');
  const dtRed = H.applyTripWindowRule({ severity: 'red', dt: (startMs + 2 * DAY_MS) / 1000 }, win1);
  assert.equal(dtRed.relation, 'after', '{dt} seconds shape resolves');
  assert.equal(dtRed.displaySeverity, 'yellow', '{dt} seconds shape downgrades');

  // ── Informative copy: hazard TIME + direction vs the trip ─────────────
  const lateNote = H.outsideTripNote({ severity: 'red', whenMs: startMs + 0.5 * DAY_MS }, win);
  assert.ok(lateNote.indexOf('after your trip ends') !== -1, 'note names the direction (after)');
  assert.ok(lateNote.indexOf('08:35') !== -1, 'note names the trip end time');
  const earlyNote = H.outsideTripNote({ severity: 'red', whenMs: startMs - 7200000 }, win);
  assert.ok(earlyNote.indexOf('before your trip starts') !== -1, 'note names the direction (before)');
  assert.ok(earlyNote.indexOf('06:11') !== -1, 'note names the trip start time');
  assert.ok(/[A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}/.test(H.hazardTimeLabel({ whenMs: startMs + 0.5 * DAY_MS })),
    'time label names the hazard time (e.g. "Wed Sep 7 18:00")');
  assert.equal(H.hazardTimeLabel({}), '', 'no time → empty label');
  assert.equal(H.outsideTripNote({ severity: 'red', whenMs: startMs }, win), '', 'in-window → no note');
  assert.equal(H.outsideTripNote({ severity: 'red', whenMs: startMs }, null), '', 'no window → no note');

  // ── classifyHazardList: pure map keeps natives, tags outside rows ─────
  const list = H.classifyHazardList([
    { severity: 'red', whenMs: startMs + 3600000 },        // in-window red (06:11+1h < 08:35 end)
    { severity: 'yellow', whenMs: startMs + 0.5 * DAY_MS }, // out-window yellow stays yellow (18:00)
    { severity: 'red', whenMs: startMs - 7200000 },        // pre-start red → yellow (04:11)
  ], win);
  assert.equal(list[0].displaySeverity, 'red', 'in-window red untouched');
  assert.equal(list[0].outsideTrip, false, 'in-window not flagged');
  assert.equal(list[1].outsideTrip, true, 'same-day late hazard flagged outside');
  assert.equal(list[1].displaySeverity, 'yellow', 'out-of-window stays yellow');
  assert.equal(list[2].displaySeverity, 'yellow', 'pre-start red downgraded');
  assert.ok(list[2].note && list[2].note.indexOf('before your trip') !== -1, 'downgraded row carries the note');
  // Browsing (no window): native severity preserved for every row.
  const browse = H.classifyHazardList([
    { severity: 'red', whenMs: startMs + 0.5 * DAY_MS },
    { severity: 'yellow', whenMs: startMs + 2 * DAY_MS },
  ], null);
  assert.equal(browse[0].displaySeverity, 'red', 'no window → native red preserved');
  assert.equal(browse[0].outsideTrip, false, 'no window → nothing flagged outside');
  assert.equal(browse[1].displaySeverity, 'yellow', 'no window → native yellow preserved');

  // ── Hourly slot filtering & Sub-Day Aggregation ──────────────────────
  const sampleSlots = [
    { time: '04:00', slot: { temp: 8, feel: 6, wind: 5, rain: 0 } },
    { time: '07:00', slot: { temp: 14, feel: 14, wind: 10, rain: 0 } },  // in-window (06:11–08:35)
    { time: '08:00', slot: { temp: 16, feel: 15, wind: 12, rain: 5, precipMm: 2.5 } },  // in-window
    { time: '12:00', slot: { temp: 22, feel: 22, wind: 20, rain: 10 } }, // out (after)
    { time: '16:00', slot: { temp: 20, feel: 19, wind: 50, rain: 90, precipMm: 30 } }, // out (severe storm after trip)
  ];
  const inSlots = H.filterHourlySlotsInWindow(sampleSlots, win, win.startKey);
  assert.equal(inSlots.length, 2, 'only 07:00 and 08:00 slots fall in 06:11–08:35 window');
  assert.equal(inSlots[0].time, '07:00');
  assert.equal(inSlots[1].time, '08:00');

  const subDayAgg = H.aggregateSubDayWeather(inSlots);
  assert.ok(subDayAgg, 'sub-day aggregation succeeds');
  assert.equal(subDayAgg.temp, 16, 'in-window max temp is 16');
  assert.equal(subDayAgg.tempMin, 14, 'in-window min temp is 14');
  assert.equal(subDayAgg.wind, 12, 'in-window peak wind is 12 (50 km/h storm excluded)');
  assert.equal(subDayAgg.rain, 5, 'in-window peak rain is 5% (90% storm excluded)');
  // Amount is the SECOND half of the rain reading (probability % vs mm per 3h),
  // and it follows the same window: the 30 mm storm after the trip is not this
  // window's amount.
  assert.equal(subDayAgg.precipMm, 2.5, 'in-window peak precipitation amount is 2.5 mm');
  assert.equal(subDayAgg.snowMm, null,
    'an unmeasured snow amount is null, never 0 mm (which would read as "no snow")');
  {
    const noAmounts = H.aggregateSubDayWeather([
      { time: '07:00', slot: { temp: 9, wind: 4, rain: 0 } },
      { time: '08:00', slot: { temp: 11, wind: 6, rain: 0 } },
    ]);
    assert.equal(noAmounts.precipMm, null,
      'a slot set with no measured amount reports null, not 0 mm');
  }
  {
    const effAgg = H.aggregateSubDayWeather([
      { slot: { temp: 6, effectiveC: 4, effectiveMeta: { band: 'cold' }, wind: 5, rain: 0 } },
      { slot: { temp: 8, effectiveC: 5, wind: 5, rain: 0 } },
    ]);
    assert.equal(effAgg.effective, 4,
      'sub-day aggregation carries the scope\'s coldest Trip Dialed Real Feel');
    assert.equal(effAgg.effectiveMeta && effAgg.effectiveMeta.band, 'cold',
      'the Real Feel explanation belongs to the same coldest slot');
    const noEff = H.aggregateSubDayWeather([{ slot: { temp: 6, wind: 5, rain: 0 } }]);
    assert.equal(noEff.effective, null,
      'a payload with no effectiveC states null, never a fabricated reading');
  }

  // ── Sanctioned window bridge ──────────────────────────────────────────
  delete global.window;
  global.window = {};
  const modUrl = 'file://' + path.join(__dirname, 'WeatherHazards.mjs') + '?bridge=1';
  await import(modUrl); // second evaluation (fresh URL) attaches the bridge
  assert.ok(global.window.WeatherHazards, 'window.WeatherHazards bridge set on load');
  assert.equal(typeof global.window.WeatherHazards.applyTripWindowRule, 'function', 'bridge exposes the rule');
  assert.equal(typeof global.window.WeatherHazards.tripWindowFromDraft, 'function', 'bridge exposes tripWindowFromDraft');
  assert.equal(typeof global.window.WeatherHazards.outsideTripNote, 'function', 'bridge exposes the note builder');
  assert.equal(typeof global.window.WeatherHazards.filterHourlySlotsInWindow, 'function', 'bridge exposes slot filtering');
  assert.equal(typeof global.window.WeatherHazards.aggregateSubDayWeather, 'function', 'bridge exposes sub-day aggregation');
  delete global.window;

  console.log('WeatherHazards: trip-window downgrade rule pinned');
}

run()
  .then(function () {
    console.log('WeatherHazards.tests: ALL PASS');
    process.exit(0);
  })
  .catch(function (err) {
    console.error('WeatherHazards.tests FAILED:', err && err.message);
    process.exit(1);
  });
