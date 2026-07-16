/**
 * UserStatsRepository.mjs — P2.6 PR-N — aggregate lifetime stats from trip logs.
 * ============================================================================
 *
 * Reads TripLogsRepository (MongoDB) + localStorage fallbacks to produce a
 * single aggregate stats object. Closes the dashboard placeholder-data gap
 * (P2.1 shipped with localStorage-only hero stats; P2.6 adds real aggregation).
 *
 * Public API:
 *   UserStatsRepository.get()           → sync (cached) stats object
 *   UserStatsRepository.refresh()       → async — re-aggregates from MongoDB + caches
 *   UserStatsRepository.computeFromLogs(logs)  → pure fn for testing
 *
 * Return shape:
 *   {
 *     tripsCount:      number,    // total logged trips (non-draft)
 *     totalKm:         number,    // sum of all trip distances
 *     totalElevation:  number,    // sum of all elevation gains (m)
 *     longestTripKm:   number,    // single longest trip by distance
 *     longestTripDays: number,    // single longest trip by duration
 *     avgBaseWeight:   number,    // mean base pack weight (kg) across trips
 *     activeSince:     string|null, // ISO date of first logged trip
 *     level:           string,    // Scout|Pathfinder|Pioneer|Trailblazer|Legend
 *   }
 *
 * Level thresholds:
 *   Scout        0–4 trips
 *   Pathfinder   5–14 trips
 *   Pioneer      15–24 trips
 *   Trailblazer  25–49 trips
 *   Legend       50+ trips
 *
 * Storage: caches result in localStorage key 'td_user_stats' so
 * `globalGetDashboardHeroStats()` can read it synchronously on mount.
 *
 * Defensive layers (mirrors globalGetDashboardHeroStats):
 *   1. localStorage 'td_user_stats' cache (fastest path)
 *   2. localStorage 'td_trips' / 'td_trip_logs' arrays (offline fallback)
 *   3. ZERO defaults (never throws on missing data)
 *
 * Conventions (AGENTS.md + sibling repos):
 *   - NO import/export (GAS include-pipeline gotcha)
 *   - Attached to window at module init
 *   - computeFromLogs() is pure → testable without mock DOM
 *
 * Tests: src/repositories/UserStatsRepository.tests.js
 */

(function () {
  'use strict';

  // ─── Constants ──────────────────────────────────────────────────────────

  var CACHE_KEY = 'td_user_stats';

  var ZERO_STATS = Object.freeze({
    tripsCount: 0,
    totalKm: 0,
    totalElevation: 0,
    longestTripKm: 0,
    longestTripDays: 0,
    avgBaseWeight: 0,
    activeSince: null,
    level: 'Scout',
  });

  var LEVEL_TIERS = [
    { maxTrips: 4,   name: 'Scout' },
    { maxTrips: 14,   name: 'Pathfinder' },
    { maxTrips: 24,   name: 'Pioneer' },
    { maxTrips: 49,   name: 'Trailblazer' },
    { maxTrips: Infinity, name: 'Legend' },
  ];

  // ─── Helpers ─────────────────────────────────────────────────────────────

  /** Safe parse of a numeric value from a trip log field. */
  function _safeNum(val) {
    var n = Number(val);
    return (isFinite(n) && !isNaN(n)) ? n : 0;
  }

  /** Pick the distance from a log doc, trying multiple field names. */
  function _extractKm(log) {
    if (!log) return 0;
    return _safeNum(log.km || log.distanceKm || log.distance || (log.missionParams && log.missionParams.distanceKm) || (log.missionParams && log.missionParams.distance) || 0);
  }

  /** Pick the elevation gain from a log doc. */
  function _extractElevation(log) {
    if (!log) return 0;
    return _safeNum(log.elevationGain || log.elev || log.elevation || (log.missionParams && log.missionParams.elevationGain) || (log.missionParams && log.missionParams.elevation) || 0);
  }

  /** Pick the base pack weight from a log doc. */
  function _extractBaseWeight(log) {
    if (!log) return 0;
    return _safeNum(log.baseWeight || log.packWeight || (log.missionParams && log.missionParams.baseWeight) || (log.missionParams && log.missionParams.packWeight) || 0);
  }

  /** Pick the trip duration in days from a log doc. */
  function _extractDurationDays(log) {
    if (!log) return 0;
    var d = _safeNum(log.durationDays || log.days || log.duration || (log.missionParams && log.missionParams.durationDays) || (log.missionParams && log.missionParams.days));
    // Also try overnight flag: an overnight trip counts as 2 days.
    if (d === 0) {
      var overnight = log.overnight || log.isOvernight || (log.missionParams && (log.missionParams.overnight || log.missionParams.isOvernight));
      if (overnight) d = 2;
    }
    return d;
  }

  /** Pick the trip timestamp. */
  function _extractTimestamp(log) {
    if (!log) return null;
    var ts = log.timestamp || log.date || log.createdAt || (log.missionParams && log.missionParams.timestamp);
    if (ts) {
      try { return new Date(ts).toISOString(); } catch (_) { return null; }
    }
    return null;
  }

  /** Compute the level string from tripsCount. */
  function _computeLevel(tripsCount) {
    for (var i = 0; i < LEVEL_TIERS.length; i++) {
      if (tripsCount <= LEVEL_TIERS[i].maxTrips) return LEVEL_TIERS[i].name;
    }
    return 'Scout';
  }

  // ─── Pure aggregation ────────────────────────────────────────────────────

  /**
   * computeFromLogs(logs) — pure function that takes an array of trip log
   * documents and returns an aggregate stats object. Exposed for unit tests.
   *
   * @param {Array<object>} logs — trip log documents (any shape)
   * @returns {object} — the aggregate stats shape (never null)
   */
  function computeFromLogs(logs) {
    if (!Array.isArray(logs) || logs.length === 0) return Object.assign({}, ZERO_STATS);

    var tripsCount = logs.length;
    var totalKm = 0;
    var totalElevation = 0;
    var longestTripKm = 0;
    var longestTripDays = 0;
    var totalBaseWeight = 0;
    var baseWeightCount = 0;
    var earliest = null;

    for (var i = 0; i < logs.length; i++) {
      var log = logs[i];
      var km = _extractKm(log);
      var elev = _extractElevation(log);
      var bw = _extractBaseWeight(log);
      var days = _extractDurationDays(log);
      var ts = _extractTimestamp(log);

      totalKm += km;
      totalElevation += elev;
      if (km > longestTripKm) longestTripKm = km;
      if (days > longestTripDays) longestTripDays = days;
      // Accumulate weight in integer tenths to avoid IEEE 754 drift
      // (4.8+6.1+3.9+5.0 = 19.7999... in double, but 48+61+39+50 = 198 exactly).
      if (bw > 0) { totalBaseWeight += Math.round(bw * 10); baseWeightCount++; }

      if (ts) {
        if (!earliest || ts < earliest) earliest = ts;
      }
    }

    // Compute average from tenths-total (integer-safe division then back to decimal).
    var avgBaseWeight = baseWeightCount > 0
      ? Math.round(totalBaseWeight / baseWeightCount) / 10
      : 0;

    var totalKmV = Math.round(totalKm);
    var longestTripKmV = Math.round(longestTripKm);

    return Object.freeze({
      tripsCount: tripsCount,
      totalKm: totalKmV,
      totalDistance: totalKmV,   // alias for LifetimeStatsWidget compatibility
      totalElevation: Math.round(totalElevation),
      longestTripKm: longestTripKmV,
      longestTrip: longestTripKmV, // alias for LifetimeStatsWidget compatibility
      longestTripDays: longestTripDays,
      avgBaseWeight: avgBaseWeight,
      activeSince: earliest,
      level: _computeLevel(tripsCount),
    });
  }

  // ─── Sync get (from cache or localStorage fallback) ──────────────────────

  /**
   * get() — synchronous read of the cached aggregate stats. Tries in order:
   *   1. localStorage 'td_user_stats' (written by refresh())
   *   2. localStorage 'td_trips' / 'td_trip_logs' arrays (offline fallback)
   *   3. ZERO_STATS default
   *
   * Never throws — always returns a valid stats object.
   */
  function get() {
    if (typeof window === 'undefined') return Object.assign({}, ZERO_STATS);

    // 1. Cached aggregate.
    try {
      var cached = window.localStorage && window.localStorage.getItem(CACHE_KEY);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object' && typeof parsed.tripsCount === 'number') {
          // Merge with defaults so callers always see every field filled.
          return Object.assign({}, ZERO_STATS, parsed);
        }
      }
    } catch (_) { /* fall through */ }

    // 2. Offline fallback — compute from in-memory/localStorage arrays.
    var fromArrays = _aggregateFromArrays();
    if (fromArrays && fromArrays.tripsCount > 0) return fromArrays;

    // 3. Zeros.
    return Object.assign({}, ZERO_STATS);
  }

  /**
   * Attempt to aggregate from localStorage trip arrays (td_trips / td_trip_logs).
   * Mirrors the existing globalGetDashboardHeroStats fallback but returns the
   * full UserStatsRepository shape.
   */
  function _aggregateFromArrays() {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      for (var ki = 0; ki < 2; ki++) {
        var key = ki === 0 ? 'td_trips' : 'td_trip_logs';
        var raw = window.localStorage.getItem(key);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return computeFromLogs(parsed);
          }
        }
      }
    } catch (_) { /* fall through */ }
    return null;
  }

  // ─── Async refresh (from MongoDB) ────────────────────────────────────────

  /**
   * refresh() — async re-aggregation from the canonical data source
   * (TripLogsRepository → MongoDB). Caches the result in localStorage
   * so subsequent get() calls are instant.
   *
   * Defensive: when TripLogsRepository is unavailable (test sandbox,
   * server hasn't wired it onto globalThis yet), falls back to the
   * localStorage arrays path and caches that result.
   *
   * @returns {Promise<object>} — the fresh aggregate stats
   */
  async function refresh() {
    try {
      var repo = null;
      if (typeof globalThis !== 'undefined' && globalThis.TripLogsRepository) {
        repo = globalThis.TripLogsRepository;
      }
      if (typeof window !== 'undefined' && window.TripLogsRepository) {
        repo = window.TripLogsRepository;
      }
      if (!repo || typeof repo.getAll !== 'function') {
        // No MongoDB path available — fall back to localStorage arrays.
        var fromArrays = _aggregateFromArrays();
        var result = fromArrays || Object.assign({}, ZERO_STATS);
        _cache(result);
        return result;
      }

      var logs = await repo.getAll();
      var stats = computeFromLogs(logs);
      _cache(stats);
      return stats;
    } catch (e) {
      // Swallow — refresh failures are non-blocking. The cached value
      // (or ZERO_STATS) remains available via get().
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[UserStatsRepository] refresh failed:', e && e.message);
      }
      return get();
    }
  }

  function _cache(stats) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(stats));
      }
    } catch (_) { /* quota / private browsing — swallow */ }
  }

  // ─── Window attachment ───────────────────────────────────────────────────

  var API = {
    get: get,
    refresh: refresh,
    computeFromLogs: computeFromLogs,
    ZERO_STATS: ZERO_STATS,
  };

  if (typeof globalThis !== 'undefined') {
    globalThis.UserStatsRepository = API;
  }
  if (typeof window !== 'undefined') {
    window.UserStatsRepository = API;
  }
})();
