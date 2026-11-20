/**
 * js/trip-day-plan.mjs — the per-day departure plan for a trip (PURE).
 * =====================================================================
 *
 * The trip-level advice the app shipped answers one question for the whole trip:
 * "when should I leave?" — `TripTimeAdvisor.recommendedDepart` (sunrise at the
 * START date's place + a buffer) with `recommendedCamp` / `recommendedReturn`.
 * That is right for a day trip and wrong by day 3 of a 4-day trip: the sun times
 * belong to the trailhead's longitude, the heat buffer belongs to the trailhead's
 * weather, and nothing knows the user is behind.
 *
 * This module answers the question per DAY, and it is deliberately pure: no
 * window, no DOM, no ambient clock (the caller injects `now`), no sun math of
 * its own. Sun times are injected too (`sunTimesFor`) so the ONE place-aware
 * calculator stays `TripTimeAdvisor.sunTimesFor` — this module only decides what
 * to do with them.
 *
 * Input:
 *   {
 *     startDate, durationDays, activity, intensity,
 *     quickTrip,            // sub-day out-and-back: no camping, return same day
 *     overnight,            // back at sunrise tomorrow: today ends at camp
 *     now,                  // ms — injected clock (tests, offline replay)
 *     startedAt,            // ms — the trip's deployment marker, or null
 *     moving,               // true once a real check-in exists (see the header)
 *     checkins,             // [{ timestamp, wpId }] — the movement RECORD
 *     base: { lat, lon },   // fallback place for a day that has no own point
 *     sunTimesFor,          // (lat, lon, date) → { sunrise, sunset } minutes
 *     days: [{ index, date, lat, lon, latEnd, lonEnd, high, wind, rain, km,
 *              paceKmh, remainingKm, plannedKm }]
 *   }
 *
 * Output: { days: [{
 *   index, date, startMin, endMin, startIso, endIso, endKind, state,
 *   reasonKey, notes: [{ code, value }], hot, daylightShortMin,
 *   plannedStartIso, nowIso, delayMin, notLeftYet, projectedEndIso, lateMin,
 *   actual
 * }] } — `endKind` is 'camp' (a night on the trail), 'return' (the trip ends
 * today) or 'none' (no day to plan). `state` is 'planned' | 'today' | 'past'.
 * The trailing fields describe the DEPLOYED-BUT-NOT-DEPARTED case (see the
 * rules below) and are null/false on any other day.
 *
 * `actual` is the day's RECORD — what the check-ins say happened — and it is a
 * second answer, not a second plan: `{ count, startIso, startMin, endIso,
 * endMin, startDeltaMin, endDeltaMin, plannedStartIso, plannedEndIso,
 * endKind }`, or null on a day nobody checked in. The deltas are SIGNED
 * against the plan this module just built (positive = later than planned), so
 * a surface can say "departed 08:20 — planned 07:35, 45 min later" without
 * doing arithmetic of its own.
 *
 * Rules (each one is a decision this module owns, and only this module):
 *   - Sunrise comes from the day's OWN start point (`lat`/`lon`) and sunset
 *     from where the day ENDS (`latEnd`/`lonEnd`, the camp), so day 3 is
 *     advised for day 3's place — both ends of its own stretch.
 *   - A DEPLOYED trip that has not MOVED is a comparison, not a forecast: the
 *     plan reports the user's chosen start against the clock and where leaving
 *     NOW lands the day's end, instead of silently re-pinning the
 *     recommendation to "now" (the trip marker says the mission is live; it
 *     says nothing about whether anyone has walked).
 *   - The depart buffer matches the trip-level rule exactly: 0 min for
 *     high-effort activity, 15 min when the day is hot (≥ 28 °C), else 60.
 *   - "Hot" is the day's own high, not the start day's temperature.
 *   - A day whose stretch cannot fit in daylight starts EARLIER than sunrise
 *     (never silently advised at a start that cannot work), down to 04:00, and
 *     says so.
 *   - Mid-trip days end at sunset (camp); the last day, an overnight trip and a
 *     quick out-and-back end at sunset (return).
 *   - Weather never moves the clock here except through the heat buffer; rain
 *     and wind become NOTES. Inventing a delay from a daily aggregate would be
 *     guesswork — the hourly profile lives in the widget, not in this input.
 *   - A day already past is reported as `past` and is never re-advised.
 *   - A check-in belongs to the day its OWN timestamp falls on (local
 *     calendar day): a record is a clock reading, so no distance or
 *     waypoint-order heuristic decides where it goes. The day's earliest
 *     record is its actual start and its latest is its actual end — the
 *     journey between them is not reconstructed here.
 *   - ONE record is a sighting, not a departure plus an arrival: it reports
 *     the start (and the delta against the planned start) and leaves the day's
 *     end unreported, because where the day got to is exactly what one
 *     record cannot say.
 *   - Records outside the trip's own days are ignored, and so are malformed
 *     ones. `actual` is null wherever the record is silent — never a
 *     fabricated time.
 */

'use strict';

var HOT_C = 28;            // the trip-level heat threshold (recommendedDepart)
var HOT_BUFFER = 15;
var NORMAL_BUFFER = 60;
var EARLIEST_MIN = 4 * 60; // 04:00 — the floor for a headlamp start
var MIN_DAY_MIN = 20 * 60; // 20:00 fallback sunset when no sun times resolve
var FALLBACK_SUNRISE = 6 * 60;
var DAY_MS = 24 * 60 * 60 * 1000;
var HIGH_EFFORT = { run: true, cycle: true };

function _num(v) {
  return (typeof v === 'number' && isFinite(v)) ? v : null;
}

function _toDate(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (v == null) return null;
  var d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

function _dayStart(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Local calendar-day key ('Y-M-D') — the key a record is attributed by. */
function _dayKey(date) {
  return date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();
}

/** Timestamp of a check-in record (number or { timestamp }), or null. */
function _checkinMs(c) {
  if (typeof c === 'number') return isFinite(c) && c > 0 ? c : null;
  var t = c && Number(c.timestamp);
  return (isFinite(t) && t > 0) ? t : null;
}

/** Minutes from midnight (local) for a timestamp. */
function _minOfDay(ms) {
  var d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * Bucket the injected check-ins by the local calendar day their own timestamp
 * falls on: { first, last, count } per day. A record is a clock reading, so the
 * day it belongs to is a calendar question, never a distance/order heuristic.
 */
function _checkinsByDay(checkins) {
  var byDay = {};
  for (var i = 0; i < (checkins || []).length; i++) {
    var ms = _checkinMs(checkins[i]);
    if (ms == null) continue;
    var key = _dayKey(new Date(ms));
    var slot = byDay[key] || (byDay[key] = { first: ms, last: ms, count: 0 });
    if (ms < slot.first) slot.first = ms;
    if (ms > slot.last) slot.last = ms;
    slot.count++;
  }
  return byDay;
}

/** `HH:MM` (24h) from minutes-from-midnight, wrapped and clamped safely. */
export function minutesToIso(mins) {
  var m = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)));
  var h = Math.floor(m / 60), mm = m % 60;
  return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
}

/** Minutes-from-midnight for a `HH:MM` string, or null. */
export function isoToMinutes(iso) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return null;
  var h = Number(m[1]), mm = Number(m[2]);
  if (!isFinite(h) || !isFinite(mm) || h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

/** Is this trip's effort high enough to skip the dawn buffer? */
function _highEffort(activity, intensity) {
  if (activity && HIGH_EFFORT[activity]) return true;
  return activity === 'custom' && intensity === 'high';
}

/** True when a day ends the trip (return) rather than ending at camp. */
function _isLastDay(index, dayCount, quickTrip, overnight) {
  if (quickTrip) return true;
  // An overnight trip sleeps out and walks back at first light — the day it
  // starts is a camp day; the day it returns is the last one.
  if (overnight && dayCount <= 1) return false;
  return index === dayCount - 1;
}

/**
 * Build the per-day plan. Never throws; a missing input degrades to the
 * daylight-only answer rather than to a fabricated one.
 */
export function buildDayPlan(input) {
  input = input || {};
  var days = Array.isArray(input.days) ? input.days : [];
  var dayCount = days.length || Math.max(1, Math.round(_num(input.durationDays) || 1));
  var sunTimesFor = (typeof input.sunTimesFor === 'function') ? input.sunTimesFor : null;
  var now = _num(input.now);
  var startedAt = _num(input.startedAt);
  var moving = !!input.moving;
  var byDay = _checkinsByDay(input.checkins);
  var quickTrip = !!input.quickTrip;
  var overnight = !!input.overnight;
  var highEffort = _highEffort(input.activity, input.intensity);
  var baseLat = _num(input.base && input.base.lat);
  var baseLon = _num(input.base && input.base.lon);
  var startBase = _toDate(input.startDate);
  var out = [];

  for (var i = 0; i < dayCount; i++) {
    var src = days[i] || {};
    var date = _toDate(src.date)
      || (startBase ? new Date(startBase.getFullYear(), startBase.getMonth(), startBase.getDate() + i) : null);
    var lat = _num(src.lat), lon = _num(src.lon);
    if (lat == null) lat = baseLat;
    if (lon == null) lon = baseLon;

    // Sunrise belongs to where the day STARTS, sunset to where it ENDS (the
    // camp): one place per day puts the trailhead's evening on a camp 12 km
    // away. Both come from the ONE place-aware calculator — a partial boot (no
    // advisor) or a day with no point keeps the honest fallback window rather
    // than a fabricated place-aware one.
    var endLat = _num(src.latEnd), endLon = _num(src.lonEnd);
    if (endLat == null) endLat = lat;
    if (endLon == null) endLon = lon;
    var sunStart = null, sunEnd = null;
    if (sunTimesFor && date) {
      try { sunStart = sunTimesFor(lat, lon, date); } catch (_) { sunStart = null; }
      if (endLat === lat && endLon === lon) sunEnd = sunStart;
      else { try { sunEnd = sunTimesFor(endLat, endLon, date); } catch (_) { sunEnd = null; } }
    }
    var sunrise = (sunStart && _num(sunStart.sunrise) != null) ? sunStart.sunrise : FALLBACK_SUNRISE;
    var sunset = (sunEnd && _num(sunEnd.sunset) != null) ? sunEnd.sunset
      : ((sunStart && _num(sunStart.sunset) != null) ? sunStart.sunset : MIN_DAY_MIN);

    var high = _num(src.high);
    var hot = (high != null && high >= HOT_C);
    var buffer = highEffort ? 0 : (hot ? HOT_BUFFER : NORMAL_BUFFER);
    var startMin = sunrise + buffer;
    // TODAY'S FLOOR (user report 2026-11-20): once the dawn window is behind
    // the clock, today's advice is the trip's OWN planned start — the exact
    // instant TripTimeAdvisor returns and the on-trail log lists, so the
    // forecast timeline cannot advertise a dawn nobody can use while the log
    // advertises the plan. A day still ahead keeps its dawn advice, and the
    // floor never overrides the headlamp widening below (a stretch that cannot
    // fit daylight still starts earlier — that is the one exception).
    var plannedMin = null;
    if (i === 0 && startBase) {
      plannedMin = startBase.getHours() * 60 + startBase.getMinutes();
    }
    if (i === 0 && plannedMin != null && now != null && date) {
      // TODAY only: a future trip's first day still needs its dawn advice, so
      // the floor is a statement about the clock, not about day 1.
      var _nowRef = new Date(now);
      var nowMinFloor = _nowRef.getHours() * 60 + _nowRef.getMinutes();
      var floorIsToday = _dayStart(date).getTime() === _dayStart(_nowRef).getTime();
      if (floorIsToday && nowMinFloor > startMin) startMin = Math.max(startMin, plannedMin);
    }
    var notes = [];
    var reasonKey = highEffort ? 'sunrise'
      : (hot ? 'sunriseHeat' : 'sunriseBuffer');

    // Does the day's stretch fit between the start and sunset? Hours of work
    // come from the day's OWN km at the caller's pace (the app's base when the
    // real pace is unknown) — no invented number when either is missing.
    var km = _num(src.km);
    var pace = _num(src.paceKmh);
    var needMin = (km != null && pace != null && pace > 0 && km > 0)
      ? Math.round((km / pace) * 60) : null;
    var daylightShortMin = 0;
    if (needMin != null) {
      var haveMin = Math.max(0, sunset - startMin);
      if (needMin > haveMin) {
        daylightShortMin = needMin - haveMin;
        startMin = Math.max(EARLIEST_MIN, startMin - daylightShortMin);
        // Recompute against the new start: the earlier start closes the gap
        // unless the 04:00 floor stopped it.
        var closed = startMin + needMin <= sunset;
        notes.push({ code: closed ? 'headlamp' : 'dayTooLong', value: daylightShortMin });
        reasonKey = closed ? 'headlamp' : 'dayTooLong';
      }
    }

    var endKind = _isLastDay(i, dayCount, quickTrip, overnight) ? 'return' : 'camp';
    var endMin = sunset;

    // ── What actually happened (the check-ins are the record) ────────────
    // The plan above is an intention; this is the day's record, and it is
    // deliberately a COMPARISON against that plan rather than a replacement
    // for it. Days the record is silent about stay null.
    var actual = null;
    var rec = date ? byDay[_dayKey(date)] : null;
    if (rec) {
      var aStart = _minOfDay(rec.first);
      var hasEnd = rec.count >= 2;
      var aEnd = hasEnd ? _minOfDay(rec.last) : null;
      actual = {
        count: rec.count,
        startMin: aStart,
        startIso: minutesToIso(aStart),
        endMin: aEnd,
        endIso: hasEnd ? minutesToIso(aEnd) : null,
        // Signed on purpose: positive = later than planned, negative = early.
        // Rounded to whole minutes — a record and a sun time are clock
        // readings, and neither is meaningful below a minute.
        startDeltaMin: Math.round(aStart - startMin),
        endDeltaMin: hasEnd ? Math.round(aEnd - endMin) : null,
        plannedStartIso: minutesToIso(startMin),
        plannedEndIso: minutesToIso(endMin),
        endKind: endKind,
      };
    }

    // Weather notes — advisory only (see the header).
    var rain = _num(src.rain);
    var wind = _num(src.wind);
    if (high == null && rain == null && wind == null) notes.push({ code: 'weatherUnknown', value: null });
    if (high != null && high >= 32) notes.push({ code: 'heatExtreme', value: high });
    else if (hot) notes.push({ code: 'heat', value: high });
    if (rain != null && rain >= 60) notes.push({ code: 'rain', value: rain });
    if (wind != null && wind >= 45) notes.push({ code: 'wind', value: wind });

    // Progress: a day that has to cover more than it was planned for.
    var remainingKm = _num(src.remainingKm);
    var plannedKm = _num(src.plannedKm);
    if (remainingKm != null && plannedKm != null && plannedKm > 0 && remainingKm > plannedKm) {
      notes.push({ code: 'behind', value: Math.round((remainingKm - plannedKm) * 10) / 10 });
    }

    // ── Deployed ≠ departed ────────────────────────────────────────────────
    // The deployment marker says the trip is live; the check-ins say whether
    // anyone has moved. While a live trip has not moved, the day's numbers are
    // the user's own choice compared against the clock — plus where leaving
    // NOW puts the day's end, which is the only honest way to say "you are
    // late" without rewriting the plan the user set.
    var today = (now != null) ? new Date(now) : null;
    var isToday = !!(today && date && _dayStart(date).getTime() === _dayStart(today).getTime());
    var state = 'planned';
    if (now != null && date && _dayStart(date).getTime() + DAY_MS <= now) state = 'past';
    else if (isToday) state = 'today';
    var notLeftYet = false;
    var delayMin = 0;
    var nowMin = null;
    var projectedEndMin = null;
    var lateMin = 0;
    if (startedAt != null && isToday) {
      nowMin = today.getHours() * 60 + today.getMinutes();
      notLeftYet = !moving;
      // Signed on purpose: a negative delta means the plan's start is still
      // ahead, and the caller must not report "late" for a trip on time.
      delayMin = nowMin - startMin;
      var spanMin = (needMin != null) ? needMin : Math.max(0, sunset - startMin);
      projectedEndMin = nowMin + spanMin;
      lateMin = Math.max(0, projectedEndMin - sunset);
    }

    out.push({
      index: i,
      date: date,
      startMin: startMin,
      endMin: endMin,
      startIso: minutesToIso(startMin),
      endIso: minutesToIso(endMin),
      endKind: endKind,
      state: state,
      reasonKey: reasonKey,
      notes: notes,
      hot: hot,
      daylightShortMin: daylightShortMin,
      // The day's own stretch, echoed so a surface can show what the advice
      // was computed from (null when the caller had no km/pace to give).
      km: km,
      paceKmh: pace,
      needMin: needMin,
      plannedStartIso: minutesToIso(startMin),
      plannedMin: plannedMin,
      nowIso: (nowMin == null) ? null : minutesToIso(nowMin),
      delayMin: delayMin,
      notLeftYet: notLeftYet,
      projectedEndIso: (projectedEndMin == null) ? null : minutesToIso(projectedEndMin),
      lateMin: lateMin,
      actual: actual,
    });
  }

  return { days: out };
}
