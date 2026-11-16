/**
 * TrailProgress.mjs — ONE derivation of progress, shape and terminal state.
 * ============================================================================
 *
 * THE BUG THIS EXISTS TO END
 *
 * Every surface counted its own waypoint list, so one finished one-point round
 * trip could read "2/2 · Route complete" on the dashboard widget and "0% ·
 * 1 / 1 stops · Check in" on the companion card (docs/active-trip-on-trail-
 * timeline-audit.md §3.4). This module is the single answer: callers format
 * `buildTrailProgress()` and none of them counts a list of its own.
 *
 * PURE. No storage, no window, no Date.now: check-ins are passed in and nothing
 * is written. Callers ask three different questions and get three fields —
 * `lastArrival` ("where am I"), `next` ("what is next"), `complete` ("is it
 * done"). The return role is NOT a second waypoint (§3.5): it is one extra
 * checkpoint with `role: 'return'`, so it never inflates `total`.
 */

'use strict';

/** Canonical id rule — identical to WaypointCheckins.waypointId. */
export function waypointId(wp, i) {
  if (wp && wp.id != null && String(wp.id)) return String(wp.id);
  return 'wp-' + i;
}

/** A record is an arrival unless it says otherwise. camp-in/out never tick. */
export function isArrivalRecord(rec) {
  if (!rec || typeof rec !== 'object') return false;
  return rec.kind == null || rec.kind === 'arrive';
}

function _num(v) {
  return (typeof v === 'number' && isFinite(v)) ? v : null;
}

function _name(wp, i) {
  var n = wp && (wp.name || wp.label || wp.title);
  n = (n == null) ? '' : String(n).trim();
  return n || ('Waypoint ' + (i + 1));
}

function _byTimestamp(a, b) {
  return Number(a.timestamp) - Number(b.timestamp);
}

function _leg(legs, i) {
  if (!Array.isArray(legs)) return 1;
  var v = Number(legs[i]);
  return (isFinite(v) && v > 0) ? v : 1;
}

/**
 * Weights for one checkpoint list. The first stop contributes no leg (standing
 * at the trailhead is 0%), except for a single-stop round trip, where the
 * approach and the return are the two halves of the trip (§3.8).
 */
function _weights(stopCount, roundTrip, legs, returnKm) {
  var w = [];
  var single = stopCount === 1;
  for (var i = 0; i < stopCount; i++) {
    if (i === 0) w.push(single && roundTrip ? _leg(legs, 0) : 0);
    else w.push(_leg(legs, i - 1));
  }
  if (roundTrip) {
    var back = _num(returnKm);
    // A legs array may carry the return leg as its last entry (stops.length
    // entries, the caller's usual shape) or only the outbound legs plus a
    // separate returnKm. Both are valid; neither may silently reuse a leg.
    if (!(back > 0) && Array.isArray(legs) && legs.length >= stopCount) {
      back = _num(legs[stopCount - 1]);
    }
    if (!(back > 0)) back = single ? _leg(legs, 0) : _leg(legs, stopCount - 2);
    w.push(back > 0 ? back : 1);
  }
  return w;
}

/**
 * @param {Object} input
 * @param {Array}  input.waypoints   route stops ({id,name,lat,lon}) — no return
 * @param {Array}  input.checkins    [{wpId,timestamp,kind?}] oldest-first or not
 * @param {Array}  [input.visitedIds] checkpoint ids already reached, when the
 *                 caller holds the visited SET but not the records (the Active
 *                 Trip "where am I" seam returns exactly that). Ordering and
 *                 `lastArrival` are then unknown — never fabricated.
 * @param {string} [input.returnWpId] the return ROLE id; present = round trip
 * @param {string} [input.returnName]
 * @param {Array}  [input.legsKm]    leg lengths between consecutive stops
 * @param {number} [input.returnKm]
 * @param {boolean}[input.finishedEarly]
 */
export function buildTrailProgress(input) {
  var src = input || {};
  var rawWps = Array.isArray(src.waypoints) ? src.waypoints : [];
  if (!rawWps.length) return { ok: false, reason: 'no-waypoints' };

  var returnId = (src.returnWpId == null || src.returnWpId === '')
    ? null : String(src.returnWpId);
  var roundTrip = returnId != null;

  var stops = [];
  for (var i = 0; i < rawWps.length; i++) {
    var wp = rawWps[i] || {};
    stops.push({
      id: waypointId(wp, i),
      index: i,
      name: _name(wp, i),
      role: 'stop',
      lat: _num(wp.lat),
      lon: _num(wp.lon)
    });
  }

  var checkpoints = stops.slice();
  if (roundTrip) {
    checkpoints.push({
      id: returnId,
      index: stops.length,
      name: src.returnName ? String(src.returnName) : stops[0].name,
      role: 'return',
      lat: stops[0].lat,
      lon: stops[0].lon
    });
  }

  // A check-in bucket is route-scoped, and a start-only trip's bucket is
  // literally 'default' with stable ids ('wp-0', 'wp-return'). A new trip with
  // the same start would therefore inherit LAST trip's records and read as
  // complete before it began (user report: a just-started origin-only round trip
  // showed "Route complete · Every waypoint is checked in"). `since` is this
  // trip's start; records that predate it belong to the trip that ended, and the
  // return still has to be checked in before the loop is closed.
  var since = Number(src.since);
  if (!isFinite(since) || since <= 0) since = null;
  var arrivals = (Array.isArray(src.checkins) ? src.checkins : [])
    .filter(isArrivalRecord)
    .filter(function (rec) {
      if (since == null) return true;
      var ts = Number(rec && rec.timestamp);
      return !isFinite(ts) || ts >= since;
    })
    .slice()
    .sort(_byTimestamp);

  var visited = {};
  var lastArrival = null;
  for (var c = 0; c < arrivals.length; c++) {
    var rec = arrivals[c];
    if (!rec || rec.wpId == null) continue;
    var rid = String(rec.wpId);
    visited[rid] = true;
    lastArrival = rid;
  }
  // A caller that already holds the reached SET (no timestamps) still gets the
  // same percent, count and terminal state — the mode the Active Trip location
  // seam exposes. It never claims a last arrival it cannot place in time.
  if (Array.isArray(src.visitedIds)) {
    for (var vi = 0; vi < src.visitedIds.length; vi++) {
      if (src.visitedIds[vi] == null || !String(src.visitedIds[vi])) continue;
      visited[String(src.visitedIds[vi])] = true;
    }
  }

  var byId = {};
  for (var k = 0; k < checkpoints.length; k++) byId[checkpoints[k].id] = checkpoints[k];

  var arrivalInfo = null;
  if (lastArrival != null) {
    var cp = byId[lastArrival] || null;
    var rec2 = arrivals[arrivals.length - 1];
    arrivalInfo = {
      id: lastArrival,
      timestamp: Number(rec2 && rec2.timestamp),
      name: cp ? cp.name : null,
      index: cp ? cp.index : -1,
      role: cp ? cp.role : 'stop'
    };
  }

  var distanceKnown = Array.isArray(src.legsKm)
    && src.legsKm.length >= Math.max(0, stops.length - 1)
    && src.legsKm.slice(0, Math.max(0, stops.length - 1))
      .every(function (v) { return (typeof v === 'number' && isFinite(v) && v > 0); });

  var weights = _weights(stops.length, roundTrip, distanceKnown ? src.legsKm : null, src.returnKm);
  if (!distanceKnown) {
    // Count fallback: the first stop still contributes no leg (standing at the
    // trailhead is 0%), except for a single-stop round trip whose two halves
    // are the whole trip (§3.8).
    weights = checkpoints.map(function (_, i) {
      if (i === 0) return (stops.length === 1 && roundTrip) ? 1 : 0;
      return 1;
    });
  }

  var totalWeight = 0;
  var doneWeight = 0;
  var completedCount = 0;
  for (var w = 0; w < checkpoints.length; w++) {
    totalWeight += weights[w];
    if (visited[checkpoints[w].id]) {
      doneWeight += weights[w];
      completedCount++;
    }
  }

  var percent = totalWeight > 0
    ? Math.max(0, Math.min(100, Math.round((doneWeight / totalWeight) * 100)))
    : 0;

  var next = null;
  for (var n = 0; n < checkpoints.length; n++) {
    if (!visited[checkpoints[n].id]) {
      next = {
        id: checkpoints[n].id,
        index: checkpoints[n].index,
        name: checkpoints[n].name,
        role: checkpoints[n].role
      };
      break;
    }
  }

  var terminal = checkpoints[checkpoints.length - 1];
  var terminalReached = !!(terminal && visited[terminal.id]);
  var finishedEarly = !!src.finishedEarly;

  var distanceTotalKm = 0;
  var distanceDoneKm = null;
  if (distanceKnown) {
    for (var d = 0; d < weights.length; d++) distanceTotalKm += weights[d];
    distanceDoneKm = 0;
    for (var e = 0; e < checkpoints.length; e++) {
      if (visited[checkpoints[e].id]) distanceDoneKm += weights[e];
    }
  }

  return {
    ok: true,
    shape: roundTrip
      ? (stops.length <= 2 ? 'minimal-round-trip' : 'round-trip')
      : (stops.length <= 2 ? 'minimal' : 'one-way'),
    roundTrip: roundTrip,
    total: checkpoints.length,
    stopCount: stops.length,
    completedCount: completedCount,
    visitedIds: Object.keys(visited),
    lastArrival: arrivalInfo,
    next: next,
    terminal: terminal ? { id: terminal.id, index: terminal.index, name: terminal.name, role: terminal.role } : null,
    terminalReached: terminalReached,
    finishedEarly: finishedEarly,
    complete: terminalReached && !finishedEarly,
    percent: percent,
    distanceKnown: distanceKnown,
    totalKm: distanceKnown ? Math.round(distanceTotalKm * 10) / 10 : null,
    doneKm: distanceKnown ? Math.round(distanceDoneKm * 10) / 10 : null,
    remainingKm: distanceKnown
      ? Math.round((distanceTotalKm - distanceDoneKm) * 10) / 10 : null
  };
}

/**
 * Compose the projected return from the ONE pace engine (docs §3.9). Both the
 * companion card and the Trail chronology call this, so "back by 15:10 · proj.
 * 15:34" is one comparison of moving time against the plan's end — not a
 * second ETA formula inside a widget. `PaceEngine` owns the arithmetic; this is
 * only the seam that makes it reachable from an ESM service.
 *
 * Returns `{ ok: false }` when there is no clock, no remaining distance, or no
 * engine loaded. Never a guess.
 */
export function composeReturnProjection(input) {
  var src = input || {};
  try {
    var PE = (typeof window !== 'undefined') ? window.PaceEngine : null;
    if (!PE || typeof PE.projectReturn !== 'function') return { ok: false, reason: 'no-engine' };
    return PE.projectReturn({
      nowMs: src.nowMs,
      remainingKm: src.remainingKm,
      baseKph: src.baseKph,
      avgKph: src.avgKph,
      plannedAtMs: src.plannedAtMs,
      breakAllowanceMin: src.breakAllowanceMin,
      deadBandMin: src.deadBandMin
    });
  } catch (_) {
    return { ok: false, reason: 'error' };
  }
}

export default { waypointId, isArrivalRecord, buildTrailProgress, composeReturnProjection };
