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
  // ISO/local datetime -> show local time (and date only if caller wants separately)
  var d = new Date(s);
  if (!isNaN(d.getTime())) {
    try {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_) { /* fall through */ }
  }
  // Accept plain HH:MM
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

var api = { readTripItinerarySchedule, scheduleStopForWaypoint, scheduleCampForWaypoint, formatScheduleTime, formatScheduleDateTime };
try { if (typeof window !== 'undefined') window.TripItinerarySchedule = api; } catch (_) {}
export default api;
