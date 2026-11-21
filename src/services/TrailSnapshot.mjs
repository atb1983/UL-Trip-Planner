/**
 * TrailSnapshot.mjs — ONE read of "where is this trip now".
 * ============================================================================
 *
 * THE BUG THIS EXISTS TO END
 *
 * The hero band, the Trip Dialer widget and the companion card each resolved
 * the same facts themselves: the route's waypoints, the route-scoped check-in
 * bucket, the trip's start filter, whether a Return checkpoint exists, and the
 * running break. Four derivations of one question is how a check-in recorded in
 * one place could leave another place stating a different count, and how a
 * route-backed trip grew a synthetic Return stop its route never had.
 *
 * This module is the ONE seam onto that state. It is a READER: it writes
 * nothing, owns no key, and delegates every rule to its owner —
 * `RouteUiHelpers` (waypoints + route key), `WaypointCheckins` (records,
 * start filter, canonical ids, the running break) and `TrailProgress` (shape,
 * progression, return role, completion). Callers format the snapshot; none of
 * them counts a list or re-derives a route key.
 *
 * Published as `window.TrailSnapshot` for the include-pipeline surfaces
 * (ActiveTripView) and imported by the module surfaces (Trip Dialer widget), so
 * both reach the same function. `read()` never throws: an absent bridge yields
 * `{ ok: false }` and the caller keeps its honest empty state.
 *
 * Events: nothing here caches, so every surface can re-read on the stores' own
 * announcements (`td:waypoint-checkin`, `td:trip-break`, resupply/camp) and a
 * write made anywhere is visible everywhere on the next read.
 */

import { buildTrailProgress, waypointId as progressWaypointId, isArrivalRecord } from './TrailProgress.mjs';

function _wc() {
  try {
    if (typeof window !== 'undefined' && window.WaypointCheckins) return window.WaypointCheckins;
  } catch (_) {}
  return null;
}

function _routeHelpers() {
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers) return window.RouteUiHelpers;
  } catch (_) {}
  return null;
}

function _storage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (_) {}
  return null;
}

/** The route's waypoints, through the one resolver every surface already uses. */
function _waypoints(draft) {
  var UH = _routeHelpers();
  try {
    if (UH && typeof UH.readActiveRouteWaypoints === 'function') {
      var resolved = UH.readActiveRouteWaypoints(draft) || [];
      // The route's CLOSING stop is part of the trip's chain: a round trip comes
      // home, and the pane lists that stop. Applying the shared rule here is
      // what makes "N of M waypoints logged" count the same M (user report
      // 2026-11-21: the dialer said 2 while the pane showed 3).
      if (typeof UH.routeRoundTripWaypoints === 'function') {
        return UH.routeRoundTripWaypoints(draft, resolved) || [];
      }
      return resolved;
    }
  } catch (_) {}
  try {
    if (draft && draft.route && Array.isArray(draft.route.waypoints)) return draft.route.waypoints;
    if (draft && Array.isArray(draft.waypoints)) return draft.waypoints;
  } catch (_) {}
  return [];
}

/** The route-scoped bucket this trip actually writes. */
function _routeKey(draft) {
  var UH = _routeHelpers();
  try {
    if (UH && typeof UH.activeRouteKey === 'function') return UH.activeRouteKey(draft || {});
  } catch (_) {}
  return (draft && draft.routeId) ? String(draft.routeId) : 'default';
}

/**
 * Whether this trip has a RETURN checkpoint.
 *
 * A hand-built out-and-back (no destination, no saved route) comes back to the
 * trailhead, and the store gives that stop its own canonical id. A
 * route-backed trip already ends at its last waypoint — adding a Return beside
 * it invented a stop the route never had (audit 2026-11).
 */
function _hasReturn(draft) {
  return !(draft && draft.destination) && !(draft && draft.routeId);
}

function _canonicalId(WC, wp, i) {
  try {
    if (WC && typeof WC.waypointId === 'function') {
      var id = WC.waypointId(wp, i);
      if (id) return String(id);
    }
  } catch (_) {}
  if (wp && wp.id != null && String(wp.id)) return String(wp.id);
  return 'wp-' + i;
}

/**
 * Read the trip's on-trail state.
 *
 * @param {object} [draft]
 * @returns {{ok:boolean, waypoints:Array, checkins:Array, routeKey:string,
 *   since:number|null, progress:object|null, percent:number,
 *   complete:boolean, next:object|null, lastArrival:object|null,
 *   returnChecked:boolean, activeBreak:object|null, chain:object|null}}
 */
export function readTrailSnapshot(draftIn) {
  var draft = draftIn || {};
  var WC = _wc();
  var waypoints = _waypoints(draft);
  var routeKey = _routeKey(draft);
  var store = _storage();
  var checkins = [];
  try {
    if (WC && typeof WC.loadCheckins === 'function' && store) {
      checkins = WC.loadCheckins(store, routeKey) || [];
    }
  } catch (_) { checkins = []; }
  var since = null;
  try {
    if (WC && typeof WC.tripStartMs === 'function') since = WC.tripStartMs(draft);
  } catch (_) { since = null; }
  // The store's own trip filter, applied once here so every consumer agrees on
  // which records belong to THIS trip (a start-only trip shares 'default').
  try {
    if (WC && typeof WC.sinceFilter === 'function') checkins = WC.sinceFilter(checkins, since) || [];
  } catch (_) { /* older store — the projection filters by `since` too */ }

  var hasReturn = _hasReturn(draft);
  var returnId = 'wp-return';
  try {
    if (WC && WC.RETURN_WP_ID) returnId = String(WC.RETURN_WP_ID);
  } catch (_) {}

  var progress = null;
  try {
    progress = buildTrailProgress({
      waypoints: waypoints,
      checkins: checkins,
      since: since,
      returnWpId: hasReturn ? returnId : null,
      returnName: hasReturn ? String(draft.originName || draft.origin || '') || undefined : undefined
    });
  } catch (_) { progress = null; }

  var logged = Object.create(null);
  for (var i = 0; i < checkins.length; i++) {
    var rec = checkins[i];
    if (!isArrivalRecord(rec) || rec.wpId == null) continue;
    logged[String(rec.wpId)] = true;
  }
  var loggedCount = 0;
  for (var w = 0; w < waypoints.length; w++) {
    if (logged[_canonicalId(WC, waypoints[w], w)]) loggedCount++;
  }
  var returnLogged = !!(hasReturn && logged[returnId]);
  var total = waypoints.length > 0
    ? (progress && progress.ok && typeof progress.total === 'number'
      ? progress.total : waypoints.length + (hasReturn ? 1 : 0))
    : 0;
  // Reached checkpoints, counted off the projection's own visited set so the
  // Return is one checkpoint rather than a second waypoint.
  var done = 0;
  if (progress && progress.ok && Array.isArray(progress.visitedIds)) {
    var seen = Object.create(null);
    for (var v = 0; v < progress.visitedIds.length; v++) seen[String(progress.visitedIds[v])] = true;
    for (var s = 0; s < waypoints.length; s++) {
      if (seen[_canonicalId(WC, waypoints[s], s)]) done++;
    }
  } else {
    done = loggedCount;
  }
  // The Return is a CHECKPOINT of the chain, not a route waypoint, so the
  // count that states "3 of 3" includes it. Counting waypoints alone is the
  // bug that let a card read complete while the loop was still open.
  if (returnLogged) done++;

  var activeBreak = null;
  try {
    if (WC && typeof WC.activeTripBreak === 'function') {
      // No storage argument requirement: the store resolves its own default
      // (window.localStorage) and a host without one still reads its state.
      activeBreak = WC.activeTripBreak(store, draft) || null;
    }
  } catch (_) { activeBreak = null; }

  var ok = !!(progress && progress.ok);
  return {
    ok: ok,
    waypoints: waypoints,
    checkins: checkins,
    routeKey: routeKey,
    since: (typeof since === 'number' && isFinite(since)) ? since : null,
    hasReturn: hasReturn,
    returnId: returnId,
    returnChecked: returnLogged,
    progress: progress,
    percent: ok ? Number(progress.percent) || 0 : 0,
    complete: ok ? !!progress.complete : false,
    next: ok ? (progress.next || null) : null,
    lastArrival: ok ? (progress.lastArrival || null) : null,
    activeBreak: activeBreak,
    // The shape the Trip Dialer's check-in chain already consumes, produced
    // from THIS read: its counts, ids and return rule can no longer drift from
    // the projection the route pane and the companion render.
    chain: {
      waypoints: waypoints,
      checkins: checkins,
      logged: logged,
      loggedCount: loggedCount,
      returnId: returnId,
      hasReturn: hasReturn,
      returnLogged: returnLogged,
      total: total,
      done: done,
      allLogged: waypoints.length > 0 && total > 0 && done >= total,
      returnOnly: hasReturn && !returnLogged && loggedCount >= waypoints.length,
      complete: ok ? !!progress.complete : false,
      percent: ok ? Number(progress.percent) || 0 : 0,
      nextName: ok && progress.next ? String(progress.next.name || '') : ''
    }
  };
}

/** Convenience for the include-pipeline surfaces (window.TrailSnapshot.read). */
export function read(draft) {
  return readTrailSnapshot(draft);
}

export default { readTrailSnapshot, read };
