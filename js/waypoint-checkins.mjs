/**
 * js/waypoint-checkins.mjs — Waypoint check-in records + real pace (PR-TF.9)
 * =========================================================================
 * Versioned storage for waypoint check-ins (`td_wp_checkins`) and a thin
 * bridge to PaceEngine.checkInPace so the WaypointCheckInWidget shows the
 * REAL on-trail pace instead of the old hardcoded demo "12 Min Ahead".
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

  /** Persist a list (capped, malformed-safe). */
  function saveCheckins(list, store) {
    if (!store) return;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX)));
    } catch (_) { /* storage full/blocked — non-fatal */ }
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

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    MAX: MAX,
    loadCheckins: loadCheckins,
    saveCheckins: saveCheckins,
    recordCheckin: recordCheckin,
    paceSummary: paceSummary,
  };

  if (typeof window !== 'undefined') {
    // Sanctioned bridge (scripts/window-namespace-repo-baseline.json): the
    // WaypointCheckInWidget seam reads window.WaypointCheckins.
    window.WaypointCheckins = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
