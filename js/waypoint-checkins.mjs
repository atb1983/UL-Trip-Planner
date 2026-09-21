/**
 * js/waypoint-checkins.mjs — Waypoint check-in records + real pace (PR-TF.9)
 * =========================================================================
 * Versioned storage for waypoint check-ins (`td_wp_checkins`) and a thin
 * bridge to PaceEngine.checkInPace so the readers that show pace (the Trip
 * Route card's current-waypoint row — the one check-in surface since the
 * Waypoint Check-In widget was merged into it) report the REAL on-trail pace
 * instead of the old hardcoded demo "12 Min Ahead".
 *
 * Records are route-scoped (routeKey) so check-ins from one trip never
 * pollute another. A check-in only contributes pace once it carries a
 * timestamp AND coordinates — entries without lat/lon (e.g. demo/default
 * waypoints) are stored but never fabricate pace data.
 *
 * GAS include-pipeline safe (no ESM statements): attaches `window.WaypointCheckins`
 * and mirrors the public API for Node tests via the `module.exports` guard.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'td_wp_checkins';
  var MAX = 50;
  // Announced on every write so reader surfaces (the Trip Route widget's
  // "you are here" marks, the AT hero band) can re-read the store instead of
  // waiting for a remount.
  var EVENT = 'td:waypoint-checkin';

  function _valid(e) {
    return !!e && typeof e === 'object'
      && typeof e.timestamp === 'number' && isFinite(e.timestamp)
      && typeof e.wpId === 'string' && e.wpId.length > 0;
  }

  /** Read + validate stored check-ins (malformed/missing → []). */
  function loadCheckins(store, routeKey) {
    var raw = null;
    try { raw = store ? store.getItem(STORAGE_KEY) : null; } catch (_) { raw = null; }
    var arr = [];
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) arr = parsed;
      } catch (_) { arr = []; }
    }
    arr = arr.filter(_valid);
    if (routeKey != null) {
      arr = arr.filter(function (e) { return e.routeKey === routeKey; });
    }
    arr.sort(function (a, b) { return a.timestamp - b.timestamp; });
    return arr;
  }

  /**
   * Announce a write so every reader surface can re-read the store. Called
   * from saveCheckins — the ONE seam every writer already goes through — so
   * no writer can forget it. Carries NO detail on purpose: readers re-read
   * the store, so a partial or mis-derived payload can never mislead them.
   */
  function announce() {
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
          && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent(EVENT));
      }
    } catch (_) { /* no window events (Node tests) — non-fatal */ }
  }

  /** Persist a list (capped, malformed-safe) and announce the write. */
  function saveCheckins(list, store) {
    if (!store) return;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX)));
    } catch (_) { /* storage full/blocked — non-fatal */ }
    announce();
  }

  /**
   * Append a check-in to the list (returns a NEW array). Entry shape:
   * { wpId, routeKey, timestamp, lat?, lon? }. Non-numeric lat/lon are
   * dropped (pace needs real coordinates); timestamp normalized.
   */
  function recordCheckin(list, entry) {
    if (!Array.isArray(list)) list = [];
    if (!entry || typeof entry !== 'object') return list;
    var t = Number(entry.timestamp);
    if (!isFinite(t) || t <= 0) return list;
    var rec = {
      wpId: String(entry.wpId == null ? '' : entry.wpId),
      routeKey: String(entry.routeKey == null ? 'default' : entry.routeKey),
      timestamp: t,
    };
    if (typeof entry.lat === 'number' && isFinite(entry.lat)
        && typeof entry.lon === 'number' && isFinite(entry.lon)) {
      rec.lat = entry.lat;
      rec.lon = entry.lon;
    }
    if (!rec.wpId) return list;
    return list.concat([rec]).slice(-MAX);
  }

  /**
   * Canonical waypoint id. Route points carry an explicit `id`; fall back to
   * `wp-<index>` — the SAME derivation the check-in widget uses, so a route
   * read here and there can never disagree about which record belongs where.
   */
  function waypointId(wp, index) {
    if (wp && wp.id != null && String(wp.id)) return String(wp.id);
    return 'wp-' + index;
  }

  /**
   * Canonical "where am I" pointer for a route (docs/trip-weather-envelope.md
   * check-in progress pointer): the FIRST waypoint that has no check-in — the
   * one the user is heading to — or null when all of them are checked in.
   * A waypoint counts as passed when a check-in record names it OR it carries
   * an explicit `checkedIn` flag. Shared by the check-in widget, the Active
   * Trip hero and the envelope re-anchor so all three name the same place.
   *
   * Returns { index, id, name, lat, lon, nextIndex, total } or null.
   */
  function currentWaypoint(waypoints, checkins, opts) {
    if (!Array.isArray(waypoints) || !waypoints.length) return null;
    opts = opts || {};
    var passed = {};
    for (var c = 0; c < (checkins || []).length; c++) {
      var rec = checkins[c];
      if (rec && rec.wpId != null && String(rec.wpId)) passed[String(rec.wpId)] = true;
    }
    for (var i = 0; i < waypoints.length; i++) {
      var wp = waypoints[i] || {};
      var id = waypointId(wp, i);
      if (passed[id] || wp.checkedIn === true) continue;
      return {
        index: i,
        id: id,
        name: wp.name ? String(wp.name) : 'Waypoint ' + (i + 1),
        lat: (typeof wp.lat === 'number' && isFinite(wp.lat)) ? wp.lat : null,
        lon: (typeof wp.lon === 'number' && isFinite(wp.lon)) ? wp.lon : null,
        nextIndex: i + 1,
        total: waypoints.length
      };
    }
    // Every waypoint checked in → the trip is complete (no pointer).
    return null;
  }

  /**
   * True when the route has at least one check-in but the pointer ran out —
   * i.e. the user is at/through the last waypoint. Distinguishes "complete"
   * from "not started" (which also yields a null pointer for an empty list).
   */
  function isComplete(waypoints, checkins) {
    if (!Array.isArray(waypoints) || !waypoints.length) return false;
    if (!Array.isArray(checkins) || !checkins.length) return false;
    return currentWaypoint(waypoints, checkins) === null;
  }

  /**
   * Real pace from the first/last check-in of a route. Delegates to
   * PaceEngine.checkInPace (injected or read from window). Returns its
   * result or { ok: false } — never fabricates data.
   */
  function paceSummary(list, opts, checkInPaceImpl) {
    var impl = checkInPaceImpl
      || (typeof window !== 'undefined' && window.PaceEngine
          ? window.PaceEngine.checkInPace : null);
    if (typeof impl !== 'function' || !Array.isArray(list) || list.length < 2) {
      return { ok: false };
    }
    try {
      return impl(list, opts || {}) || { ok: false };
    } catch (_) {
      return { ok: false };
    }
  }

  /**
   * Move every record from ONE route key to another (returns how many moved).
   *
   * The bucket a reader asks for is derived from the trip's CURRENT `routeId`
   * (`RouteUiHelpers.activeRouteKey`), so anything that changes that id silently
   * moves which records the trip sees. The one automated case is the residue
   * reconcile (`js/trip-route-reconcile.mjs`), which drops an association a
   * trip is no longer on and must therefore carry the trip's check-ins with it
   * instead of orphaning them under the dropped route's key.
   *
   * The store is rewritten from its RAW array (not through loadCheckins, which
   * filters and sorts) so a record this API would reject is preserved rather
   * than deleted by a migration — only `routeKey` is touched, nothing else.
   * Writes through saveCheckins, so the write is announced like any other.
   *
   * @param {string} fromKey the bucket being vacated
   * @param {string} toKey the bucket the trip reads now
   * @param {Storage} [store] storage override (tests); defaults to localStorage
   * @returns {number} how many records moved (0 = nothing written)
   */
  function rekeyCheckins(fromKey, toKey, store) {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st || fromKey == null || toKey == null) return 0;
    if (String(fromKey) === String(toKey)) return 0;
    var arr = null;
    try {
      var raw = st.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(parsed)) return 0;
      arr = parsed;
    } catch (_) { return 0; }
    var moved = 0;
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i];
      if (e && typeof e === 'object' && String(e.routeKey) === String(fromKey)) {
        e.routeKey = String(toKey);
        moved++;
      }
    }
    if (!moved) return 0;
    saveCheckins(arr, st);
    return moved;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    MAX: MAX,
    EVENT: EVENT,
    announce: announce,
    loadCheckins: loadCheckins,
    saveCheckins: saveCheckins,
    recordCheckin: recordCheckin,
    paceSummary: paceSummary,
    waypointId: waypointId,
    currentWaypoint: currentWaypoint,
    isComplete: isComplete,
    rekeyCheckins: rekeyCheckins,
  };

  if (typeof window !== 'undefined') {
    // Sanctioned bridge (scripts/window-namespace-repo-baseline.json): the
    // The Trip Route card's check-in row, the AT hero band and the full panel
    // all read window.WaypointCheckins.
    window.WaypointCheckins = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
