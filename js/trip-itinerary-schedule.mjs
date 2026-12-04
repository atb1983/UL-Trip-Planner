/**
 * js/trip-itinerary-schedule.mjs — read/normalize explicit itinerary schedule.
 * ---------------------------------------------------------------------------
 * Pure helper for the additive `draft.itinerarySchedule` contract (timed stops
 * + overnight/camp steps). Surfaces read through here so absence/malformed data
 * degrades to "no explicit schedule" and existing derived timing remains the
 * fallback. No DOM, no storage writes.
 */

'use strict';

function _isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function _str(v) { return (v == null) ? '' : String(v).trim(); }
function _num(v) { var n = Number(v); return Number.isFinite(n) ? n : null; }

function _wpTime(wp, keys) {
  if (!_isObj(wp)) return null;
  for (var i = 0; i < keys.length; i++) {
    var v = _str(wp[keys[i]]);
    if (v) return v;
  }
  return null;
}

function _normStop(s) {
  if (!_isObj(s)) return null;
  var out = {
    waypointId: _str(s.waypointId),
    index: _num(s.index),
    name: _str(s.name),
    kind: _str(s.kind),
    plannedDepartureAt: _str(s.plannedDepartureAt) || null,
    plannedArrivalAt: _str(s.plannedArrivalAt) || null,
    dayIndex: _num(s.dayIndex),
    notes: _str(s.notes)
  };
  if (!out.waypointId && out.index == null && !out.name && !out.plannedDepartureAt && !out.plannedArrivalAt && !out.kind) return null;
  return out;
}

function _normCamp(c) {
  if (!_isObj(c)) return null;
  var out = {
    nightIndex: _num(c.nightIndex),
    dayIndex: _num(c.dayIndex),
    waypointId: _str(c.waypointId),
    name: _str(c.name),
    plannedArriveBy: _str(c.plannedArriveBy) || null,
    plannedDepartAt: _str(c.plannedDepartAt) || null,
    notes: _str(c.notes)
  };
  if (out.nightIndex == null && out.dayIndex == null && !out.waypointId && !out.name && !out.plannedArriveBy && !out.plannedDepartAt) return null;
  return out;
}

export function readTripItinerarySchedule(draft) {
  var src = draft && _isObj(draft.itinerarySchedule) ? draft.itinerarySchedule : null;
  if (!src) return null;
  var stops = [];
  var camps = [];
  if (Array.isArray(src.stops)) {
    for (var i = 0; i < src.stops.length; i++) {
      var s = _normStop(src.stops[i]);
      if (s) stops.push(s);
    }
  }
  if (Array.isArray(src.overnightCamps)) {
    for (var j = 0; j < src.overnightCamps.length; j++) {
      var c = _normCamp(src.overnightCamps[j]);
      if (c) camps.push(c);
    }
  }
  if (!stops.length && !camps.length && !_str(src.version)) return null;
  return {
    version: _num(src.version) || 1,
    stops: stops,
    overnightCamps: camps
  };
}

export function scheduleStopForWaypoint(schedule, opts) {
  opts = opts || {};
  if (!schedule || !Array.isArray(schedule.stops)) return null;
  var wpId = _str(opts.waypointId);
  var idx = _num(opts.index);
  var name = _str(opts.name).toLowerCase();
  for (var i = 0; i < schedule.stops.length; i++) {
    var s = schedule.stops[i];
    if (wpId && s.waypointId && s.waypointId === wpId) return s;
  }
  for (var j = 0; j < schedule.stops.length; j++) {
    var s2 = schedule.stops[j];
    if (idx != null && s2.index != null && s2.index === idx) return s2;
  }
  if (name) {
    for (var k = 0; k < schedule.stops.length; k++) {
      var s3 = schedule.stops[k];
      if (s3.name && s3.name.toLowerCase() === name) return s3;
    }
  }
  return null;
}

export function scheduleCampForWaypoint(schedule, opts) {
  opts = opts || {};
  if (!schedule || !Array.isArray(schedule.overnightCamps)) return null;
  var wpId = _str(opts.waypointId);
  var name = _str(opts.name).toLowerCase();
  var nightIndex = _num(opts.nightIndex);
  for (var i = 0; i < schedule.overnightCamps.length; i++) {
    var c = schedule.overnightCamps[i];
    if (wpId && c.waypointId && c.waypointId === wpId) return c;
  }
  if (nightIndex != null) {
    for (var j = 0; j < schedule.overnightCamps.length; j++) {
      var c2 = schedule.overnightCamps[j];
      if (c2.nightIndex != null && c2.nightIndex === nightIndex) return c2;
    }
  }
  if (name) {
    for (var k = 0; k < schedule.overnightCamps.length; k++) {
      var c3 = schedule.overnightCamps[k];
      if (c3.name && c3.name.toLowerCase() === name) return c3;
    }
  }
  return null;
}

export function formatScheduleTime(value) {
  var s = _str(value);
  if (!s) return '';
  var tf = (typeof globalThis !== 'undefined' && globalThis.TimeFormat) ? globalThis.TimeFormat
    : ((typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null);
  // ISO/local datetime -> show local time (and date only if caller wants separately)
  var d = new Date(s);
  if (!isNaN(d.getTime())) {
    try {
      if (tf && typeof tf.formatClock === 'function') return tf.formatClock(d.getTime()) || '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_) { /* fall through */ }
  }
  // Accept plain HH:MM (or H:MM AM/PM) and render in preferred format
  if (tf && typeof tf.formatAny === 'function') {
    var any = tf.formatAny(s);
    if (any) return any;
  }
  var m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (m) return (m[1].length === 1 ? '0' : '') + m[1] + ':' + m[2];
  return '';
}

export function formatScheduleDateTime(value) {
  var s = _str(value);
  if (!s) return '';
  var d = new Date(s);
  if (!isNaN(d.getTime())) {
    try {
      return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (_) { /* fall through */ }
  }
  return formatScheduleTime(s);
}



function _toIsoLocal(ms) {
  try {
    if (!(ms > 0) || !isFinite(ms)) return null;
    var d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    var pad = function(n){ return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':00';
  } catch (_) { return null; }
}

function _dayStartMs(ms) {
  var d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// Sun times are the app's own suggestion seam (`TripTimeAdvisor`), not a
// second solar model. Without the bridge (unit context, SSR) the fallbacks are
// the civil hours the old heuristic used.
function _sunTimes(ms) {
  try {
    var A = (typeof globalThis !== 'undefined' && globalThis.TripTimeAdvisor)
      || (typeof window !== 'undefined' && window.TripTimeAdvisor) || null;
    if (A && typeof A.computeSunTimes === 'function') {
      var st = A.computeSunTimes(new Date(ms));
      if (st && typeof st === 'object') return st;
    }
  } catch (_) { /* no bridge — civil fallback */ }
  return null;
}

function _campMinutes(ms) {
  var st = _sunTimes(ms);
  var m = st && typeof st.sunset === 'number' ? st.sunset : null;
  return (typeof m === 'number' && isFinite(m)) ? m : 18 * 60;
}

function _sunriseMinutes(ms) {
  var st = _sunTimes(ms);
  var m = st && typeof st.sunrise === 'number' ? st.sunrise : null;
  return (typeof m === 'number' && isFinite(m)) ? m : 7 * 60;
}

function _parseStartMs(draft) {
  if (!draft || !draft.startDate) return 0;
  var s = String(draft.startDate).trim();
  var t = String(draft.startTime || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    var iso = s + 'T' + (/^\d{1,2}:\d{2}/.test(t) ? (t.length === 4 ? '0'+t : t) : '00:00') + ':00';
    var ms = Date.parse(iso);
    if (isFinite(ms)) return ms;
  }
  var ms2 = Date.parse(s);
  return isFinite(ms2) ? ms2 : 0;
}

function _isOvernightDraft(draft) {
  if (!draft || typeof draft !== 'object') return false;
  if (draft.durationSource === 'overnight' || draft.tripType === 'overnight' || draft.duration === 'overnight' || draft.isOvernight || draft.stayOvernight) return true;
  var days = Number(draft.durationDays);
  if (!(days > 0 && days < 1) || !draft.startDate) return false;
  var start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return false;
  var end = new Date(start.getTime() + Math.round(days * 1440) * 60000);
  var sameDay = end.getFullYear() === start.getFullYear() && end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
  return !sameDay && end.getHours() >= 4 && end.getHours() < 12;
}

function _tripEndMs(draft, startMs) {
  if (!(startMs > 0)) return 0;
  // The designer's tdTripEndDate owns the window's SHAPE (overnight ends at
  // the next sunrise, a day trip inside its own daylight). Deriving the
  // schedule's own end with `start + durationDays` made the return stop land
  // an hour or so AFTER the window the Conditions card and the timeline state,
  // and the timeline drops end stops past its window — so an overnight round
  // trip's log ended at sunrise with no returning row (user report 2026-11-17).
  // Duck-typed, because this seam also runs in a vm without the designer.
  try {
    var w = (typeof window !== 'undefined') ? window : null;
    if (w && typeof w.tdTripEndDate === 'function') {
      var canon = w.tdTripEndDate(draft);
      if (canon && typeof canon.getTime === 'function' && !isNaN(canon.getTime())) return canon.getTime();
    }
  } catch (_) { /* fall back to the duration arithmetic */ }
  var dur = Number(draft && draft.durationDays);
  if (!(dur > 0)) dur = 1;
  // A sub-day window keeps its FRACTIONAL length: a trip that leaves 11:23 and
  // is home by 08:15 is 0.87 day, and rounding it up to 1 stated the walk home
  // an hour late (user report 2026-11). Only whole-day plans are rounded.
  if (!_isOvernightDraft(draft)) dur = Math.max(1, Math.round(dur));
  var endMs = startMs + dur * 86400000;
  return isFinite(endMs) ? endMs : 0;
}

function _routeWaypoints(draft) {
  var wps = [];
  try {
    var route = draft && draft.route && typeof draft.route === 'object' ? draft.route : null;
    if (route && Array.isArray(route.waypoints) && route.waypoints.length) wps = route.waypoints.slice();
  } catch (_) {}
  return wps;
}

export function deriveItinerarySchedule(draft) {
  if (!_isObj(draft)) return null;
  var startMs = _parseStartMs(draft);
  if (!(startMs > 0)) return null;
  var endMs = _tripEndMs(draft, startMs);
  var wps = _routeWaypoints(draft);
  var route = draft.route || null;
  var totalKm = _num(route && route.distance != null ? route.distance : draft.distance);
  var totalSec = _num(route && route.duration);
  if (!(totalSec > 0) && totalKm > 0) totalSec = (totalKm / 4.5) * 3600;
  var stops = [];
  if (wps.length) {
    // crude proportional timing by index when legs unavailable; first-class
    // per-waypoint schedule fields in the route model take precedence.
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i] || {};
      var frac = (wps.length <= 1) ? 0 : (i / (wps.length - 1));
      // On a ROUND TRIP the window's end is the RETURN, not the arrival at the
      // far point — dating the last waypoint at `endMs` stated the turn-around
      // an entire return leg late (user report 2026-11: an ETA at the camp's
      // own place at the window end). With no travel time the arrival is
      // unknown, and the seam says nothing rather than something false.
      var atMs = (totalSec > 0) ? (startMs + frac * totalSec * 1000)
        : (i === 0 ? startMs
          : (i === wps.length - 1 && !draft.roundTrip && endMs > startMs ? endMs : 0));
      var kind = _str(wp.kind) || (i === 0 ? 'start' : (i === wps.length - 1 ? 'destination' : 'stop'));
      var wpId = _str(wp.id) || ('wp-' + i);
      var wpDep = _wpTime(wp, ['plannedDepartureAt', 'departureAt', 'scheduledDepartureAt', 'departAt']);
      var wpArr = _wpTime(wp, ['plannedArrivalAt', 'arrivalAt', 'scheduledArrivalAt', 'arriveAt']);
      var wpDay = _num(wp.dayIndex);
      var wpNotes = _str(wp.scheduleNotes || wp.notes);
      var entry = { waypointId: wpId, index: i, name: _str(wp.name) || (kind === 'start' ? 'Start' : (kind === 'destination' ? 'Destination' : ('Stop ' + (i+1)))), kind: kind, plannedDepartureAt: wpDep, plannedArrivalAt: wpArr, dayIndex: wpDay != null ? wpDay : 0, notes: wpNotes };
      if (i === 0) {
        if (!entry.plannedDepartureAt) entry.plannedDepartureAt = _toIsoLocal(startMs);
      } else if (i === wps.length - 1) {
        if (!entry.plannedArrivalAt && atMs > 0) entry.plannedArrivalAt = _toIsoLocal(atMs);
      } else {
        if (!entry.plannedArrivalAt && atMs > 0) entry.plannedArrivalAt = _toIsoLocal(atMs);
        if (!entry.plannedDepartureAt && atMs > 0) entry.plannedDepartureAt = _toIsoLocal(atMs);
      }
      stops.push(entry);
    }
  } else {
    // minimal start/return for simple trips
    var originName = _str(draft.originName || draft.origin || 'Start');
    stops.push({ waypointId: 'wp-0', index: 0, name: originName, kind: 'start', plannedDepartureAt: _toIsoLocal(startMs), plannedArrivalAt: null, dayIndex: 0, notes: '' });
    if (draft.destination || draft.destinationName) {
      // Same rule as the waypoint path: a round trip's far point is not dated
      // at the window end that belongs to the leg home.
      var destArrMs = totalSec > 0 ? (startMs + totalSec * 1000)
        : (draft.roundTrip ? 0 : (endMs || startMs));
      stops.push({ waypointId: 'wp-1', index: 1, name: _str(draft.destinationName || draft.destination || 'Destination'), kind: 'destination', plannedDepartureAt: null, plannedArrivalAt: destArrMs ? _toIsoLocal(destArrMs) : null, dayIndex: 0, notes: '' });
    } else {
      stops.push({ waypointId: 'wp-return', index: 1, name: originName, kind: 'return', plannedDepartureAt: null, plannedArrivalAt: _toIsoLocal(endMs || startMs), dayIndex: 0, notes: '' });
    }
  }

  // A ROUND TRIP ENDS WHERE IT STARTED (user report 2026-11: an A→B→A
  // overnight trip listed only the arrival at B and never the leg home). The
  // trip window's end IS the return, so its arrival is the window end; with no
  // window, mirror the outbound travel time. An authored `return` stop wins.
  var destName = '';
  var destWpId = '';
  if (wps.length) {
    var lastWp = wps[wps.length - 1] || {};
    destName = _str(lastWp.name);
    destWpId = _str(lastWp.id) || ('wp-' + (wps.length - 1));
  }
  if (!destName) destName = _str(draft.destinationName || draft.destination);
  var hasReturnStop = false;
  for (var rr = 0; rr < stops.length; rr++) {
    if (stops[rr] && stops[rr].kind === 'return') { hasReturnStop = true; break; }
  }
  if (draft.roundTrip && !hasReturnStop) {
    var backMs = endMs;
    if (!(backMs > startMs) && totalSec > 0) backMs = startMs + totalSec * 2000;
    if (backMs > startMs) {
      stops.push({
        waypointId: 'wp-return',
        index: stops.length,
        name: _str(draft.originName || draft.origin || 'Start') || 'Start',
        kind: 'return',
        plannedDepartureAt: null,
        plannedArrivalAt: _toIsoLocal(backMs),
        dayIndex: 0,
        notes: 'Derived from the trip shape'
      });
    }
  }

  var overnightCamps = [];
  var overnight = _isOvernightDraft(draft) || Number(draft.durationDays) > 1;
  if (overnight && startMs > 0 && endMs > startMs) {
    // Derive camp nights from duration/start: at least one camp for overnight/multi-day.
    var nights = Math.max(1, Math.round((endMs - startMs) / 86400000));
    if (_isOvernightDraft(draft)) nights = 1;
    var travelMs = totalSec > 0 ? totalSec * 1000 : 0;
    // ONE overnight on an out-and-back plan is spent at the far point: the
    // destination is the turn-around, so the camp says where it is instead of a
    // generic "Overnight camp". Multi-night plans stay generic — a night is not
    // necessarily at the destination (user question 2026-11).
    var campPlace = nights === 1 ? destName : '';
    var campPlaceId = nights === 1 ? destWpId : '';
    for (var n = 0; n < nights; n++) {
      var nightMs = startMs + n * 86400000;
      // A night is an INTERVAL, not an instant: pitch at the day's SUGGESTED
      // camp time (sunset), never 18 h after the clock the trip happened to
      // start (user report 2026-11: start 11:23 printed camp at 05:23 next day).
      var arriveBy = Math.max(
        _dayStartMs(nightMs) + _campMinutes(nightMs) * 60000,
        startMs + 30 * 60000);
      var departNext = _dayStartMs(nightMs + 86400000) + _sunriseMinutes(nightMs + 86400000) * 60000;
      // The LAST morning is backed off the trip's own end by the return leg:
      // the window ends when the user is home, so leaving at `end - travel` is
      // the only departure that makes the stated window true (user report:
      // leave camp 05:23, home 08:15).
      if (n === nights - 1 && draft.roundTrip && travelMs > 0 && (endMs - travelMs) > arriveBy) {
        departNext = endMs - travelMs;
      }
      if (departNext > endMs) departNext = endMs;
      if (departNext <= arriveBy) departNext = 0;
      overnightCamps.push({
        nightIndex: n,
        dayIndex: n,
        waypointId: campPlaceId,
        name: campPlace || (nights === 1 ? 'Overnight camp' : ('Camp night ' + (n + 1))),
        plannedArriveBy: _toIsoLocal(arriveBy),
        plannedDepartAt: departNext ? _toIsoLocal(departNext) : null,
        notes: 'Derived from duration and start date'
      });
    }
  }

  if (!stops.length && !overnightCamps.length) return null;
  return { version: 1, stops: stops, overnightCamps: overnightCamps, _derived: true };
}

/**
 * Which day indexes have a camp that night — `{ [dayIndex]: true }`, or null
 * when this trip camps nowhere.
 *
 * The EXPLICIT `itinerarySchedule` wins; with none saved, the schedule the
 * trip's own window derives answers instead. This is the ONE resolver for
 * "is this day an evening or a departure morning?": a draft with no saved
 * schedule used to answer "evening" to every tab, so day 2 of a two-day trip
offered the camp-SETUP routine on the morning it breaks camp (user report
 * 2026-12-04: "if day 2 is a camp break, show the camp break version of the
 * checklist"). The camp checklist, the Pitch card and the Pitch Guide panel all
 * read it, so they cannot disagree about which days are departure days.
 */
export function campDaySet(draft) {
  var sched = readTripItinerarySchedule(draft);
  if (!sched || !Array.isArray(sched.overnightCamps) || !sched.overnightCamps.length) {
    sched = deriveItinerarySchedule(draft);
  }
  var camps = (sched && Array.isArray(sched.overnightCamps)) ? sched.overnightCamps : null;
  if (!camps || !camps.length) return null;
  var set = {};
  for (var i = 0; i < camps.length; i++) {
    var c = camps[i]; if (!c) continue;
    // `Number(null)` is 0, so a camp that states only its night must not be
    // filed under day 1 by accident.
    var day = (c.dayIndex != null) ? Number(c.dayIndex) : Number(c.nightIndex);
    if (isFinite(day)) set[day] = true;
  }
  return set;
}

var api = { readTripItinerarySchedule, scheduleStopForWaypoint, scheduleCampForWaypoint, formatScheduleTime, formatScheduleDateTime, deriveItinerarySchedule, campDaySet };
try { if (typeof window !== 'undefined') window.TripItinerarySchedule = api; } catch (_) {}
export default api;
