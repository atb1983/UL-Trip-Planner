/**
 * TrailTimeline.mjs — the read-model behind the Trail chronology.
 * ==========================================================================
 *
 * The chronology is a PROJECTION (docs/active-trip-on-trail-timeline-audit.md
 * §3.3, §4): it composes what already happened from the stores that own the
 * facts and never writes anything. This module is the pure half — it turns
 * check-in records and the break store into ordered rows, and hands the
 * caller the projection's `next`/`complete` so the renderer cannot invent a
 * second answer about where the trip is.
 *
 * What it deliberately does NOT do: persist, format times, localize, or
 * re-derive progress. `progress` is passed in (TrailProgress.buildTrailProgress)
 * and used as-is.
 */

'use strict';

import { waypointId } from './TrailProgress.mjs';

function _name(wp, i) {
  var n = wp && (wp.name || wp.label || wp.title);
  n = (n == null) ? '' : String(n).trim();
  return n || ('Waypoint ' + (i + 1));
}

function _num(v) {
  return (typeof v === 'number' && isFinite(v)) ? v : null;
}

/**
 * @param {Object} input
 * @param {Array}  input.waypoints  route stops (id/name), for row labels
 * @param {Array}  input.checkins   check-in records ({wpId,timestamp,kind?})
 * @param {Array}  [input.breaks]   break records ({startedAt,endedAt?})
 * @param {Object} [input.progress] a TrailProgress result (next / complete)
 * @returns {{past:Array, next:Object|null, complete:boolean}}
 */
export function buildTrailTimeline(input) {
  var src = input || {};
  var wps = Array.isArray(src.waypoints) ? src.waypoints : [];
  var progress = src.progress || null;

  // One id rule, shared with the check-in store and the projection.
  var names = {};
  for (var i = 0; i < wps.length; i++) names[waypointId(wps[i], i)] = _name(wps[i], i);

  var past = [];

  var checkins = Array.isArray(src.checkins) ? src.checkins : [];
  for (var c = 0; c < checkins.length; c++) {
    var rec = checkins[c];
    if (!rec || rec.wpId == null) continue;
    var at = _num(Number(rec.timestamp));
    if (at == null) continue;
    var id = String(rec.wpId);
    var kind = (rec.kind == null || rec.kind === '') ? 'arrive' : String(rec.kind);
    // A record whose stop is not in THIS route is not an arrival here (user
    // report 2026-11: an orphan record rendered as "Arrived " with no place —
    // an arrival the walker never made). The synthetic RETURN role is the one
    // exception: it is not a route stop, so the caller supplies its name and
    // the row says "returned", never "arrived".
    if (kind === 'arrive' && !names[id]) {
      var returnId = (src.returnId == null || src.returnId === '') ? '' : String(src.returnId);
      var returnName = (src.returnName == null) ? '' : String(src.returnName).trim();
      if (returnId && id === returnId && returnName) {
        names[id] = returnName;
        kind = 'return';
      } else {
        continue;
      }
    }
    past.push({
      at: at,
      kind: kind,
      // Only an arrival names a stop; a camp record names where it happened but
      // never ticks progress (the projection filters those kinds out).
      name: names[id] || null,
      role: (progress && progress.next && String(progress.next.id) === id) ? progress.next.role : 'stop',
      // The record's own selector, so a renderer can offer the correction the
      // store already owns (removeCheckin -> { wpId, timestamp }, §3.13).
      wpId: id,
      timestamp: at
    });
  }

  var breaks = Array.isArray(src.breaks) ? src.breaks : [];
  for (var b = 0; b < breaks.length; b++) {
    var br = breaks[b];
    if (!br) continue;
    var started = _num(Number(br.startedAt));
    if (started == null) continue;
    var ended = _num(Number(br.endedAt));
    past.push({
      at: started,
      kind: 'break',
      name: null,
      // removeBreak matches by startedAt (its record has no id).
      startedAt: started,
      endedAt: ended,
      // A running break has no length yet — the row says "on break" rather
      // than inventing a duration.
      minutes: (ended != null && ended >= started)
        ? Math.max(1, Math.round((ended - started) / 60000))
        : null
    });
  }

  past.sort(function (a, b2) { return a.at - b2.at; });

  var next = null;
  if (progress && progress.next) {
    next = {
      id: progress.next.id,
      name: progress.next.name,
      role: progress.next.role,
      index: progress.next.index
    };
  }

  return {
    past: past,
    next: next,
    complete: !!(progress && progress.complete),
    // Carried for the header ("now") line; never used to derive a row.
    nowMs: _num(Number(src.nowMs))
  };
}

export default { buildTrailTimeline };
