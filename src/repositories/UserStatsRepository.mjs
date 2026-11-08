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
 *   1. in-memory TripLogsRepository.getAll() (sync read, when it has docs)
 *   2. the device's own archived trip arrays, when they hold MORE trips than
 *      the cache — archiving writes those arrays immediately, while the cache
 *      only moves when something recomputes, so a cached "0 trips" next to a
 *      journal holding a trip is stale, not authoritative
 *   3. localStorage 'td_user_stats' cache (broader than this device, or fresher)
 *   4. ZERO defaults (never throws on missing data)
 *
 * Conventions (AGENTS.md + sibling repos):
 *   - NO import/export (GAS include-pipeline gotcha)
 *   - Attached to window at module init
 *   - computeFromLogs() is pure → testable without mock DOM
 *
 * Tests: src/repositories/UserStatsRepository.tests.js
 */


// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs),
// reached through its frozen bridge: this repository is an IIFE with no
// import/export (the GAS include-pipeline shape), so it cannot import.
// Was a byte-identical `||` chain, so it disagreed with itself the moment one
// repository read 0 and the other did not.
function _usrKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}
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
    trendDistance: 0,
    trendElevation: 0,
    trendLongest: 0,
    trendWeight: 0,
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
    return _safeNum(_usrKm(log, 0));
  }

  /** Pick the elevation gain from a log doc. */
  function _extractElevation(log) {
    if (!log) return 0;
    return _safeNum(log.elevationGain || log.elev || log.elevation || (log.missionParams && log.missionParams.elevationGain) || (log.missionParams && log.missionParams.elevation) || 0);
  }

  /** Pick the base pack weight from a log doc. */
  function _extractBaseWeight(log) {
    if (!log) return 0;
    // The packed figure the archive records (grams, carry only) outranks the
    // designer's typed kg goal — see AchievementRepository._extractBaseWeight;
    // the two readers must answer the same number for the same entry, or the
    // average on this panel disagrees with the badge earned beside it.
    var packedG = _safeNum(log.baseWeightG || (log.missionParams && log.missionParams.baseWeightG));
    if (packedG > 0) return packedG / 1000;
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
  function _rawAggregate(logs) {
    var totalKm = 0;
    var totalElevation = 0;
    var longestTripKm = 0;
    var totalBaseWeight = 0;
    var baseWeightCount = 0;

    for (var i = 0; i < logs.length; i++) {
      var log = logs[i];
      var km = _extractKm(log);
      var elev = _extractElevation(log);
      var bw = _extractBaseWeight(log);

      totalKm += km;
      totalElevation += elev;
      if (km > longestTripKm) longestTripKm = km;
      if (bw > 0) { totalBaseWeight += Math.round(bw * 10); baseWeightCount++; }
    }

    var avgBaseWeight = baseWeightCount > 0
      ? Math.round(totalBaseWeight / baseWeightCount) / 10
      : 0;

    var totalKmV = Math.round(totalKm);
    var longestTripKmV = Math.round(longestTripKm);

    return {
      totalDistance: totalKmV,
      totalElevation: Math.round(totalElevation),
      longestTrip: longestTripKmV,
      avgBaseWeight: avgBaseWeight,
    };
  }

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

    // Compute trends if we have at least 2 logs (PR-W.2)
    var trendDistance = 0;
    var trendElevation = 0;
    var trendLongest = 0;
    var trendWeight = 0;

    if (logs.length >= 2) {
      var sortedLogs = logs.slice().sort(function (a, b) {
        var ta = _extractTimestamp(a) || '';
        var tb = _extractTimestamp(b) || '';
        return ta < tb ? -1 : (ta > tb ? 1 : 0);
      });

      var mid = Math.floor(sortedLogs.length / 2);
      var prevLogs = sortedLogs.slice(0, mid);
      var currLogs = sortedLogs.slice(mid);

      var prevStats = _rawAggregate(prevLogs);
      var currStats = _rawAggregate(currLogs);

      if (prevStats.totalDistance > 0) {
        trendDistance = Math.round(((currStats.totalDistance - prevStats.totalDistance) / prevStats.totalDistance) * 100);
      }
      if (prevStats.totalElevation > 0) {
        trendElevation = Math.round(((currStats.totalElevation - prevStats.totalElevation) / prevStats.totalElevation) * 100);
      }
      if (prevStats.longestTrip > 0) {
        trendLongest = Math.round(((currStats.longestTrip - prevStats.longestTrip) / prevStats.longestTrip) * 100);
      }
      if (prevStats.avgBaseWeight > 0 && currStats.avgBaseWeight > 0) {
        trendWeight = Math.round((currStats.avgBaseWeight - prevStats.avgBaseWeight) * 10) / 10;
      }
    }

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
      trendDistance: trendDistance,
      trendElevation: trendElevation,
      trendLongest: trendLongest,
      trendWeight: trendWeight,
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

    // 1. Direct synchronous read from in-memory repo if available.
    // TripLogsRepository is the async Mongo provider, so its getAll() answers a
    // Promise — never treat that as "zero logs" (the old shape did, which made
    // the browser path look empty and let the cache below decide alone).
    try {
      var repo = window.TripLogsRepository || (typeof globalThis !== 'undefined' && globalThis.TripLogsRepository);
      if (repo && typeof repo.getAll === 'function') {
        var logs = repo.getAll();
        if (logs && typeof logs.then === 'function') {
          // Async provider (the Mongo class): the synchronous cache/array paths
          // below own this answer. Swallow the promise — an idle rejection here
          // is an unhandled rejection, not a data point.
          if (typeof logs.catch === 'function') logs.catch(function () {});
        } else if (Array.isArray(logs) && logs.length > 0) {
          var directStats = computeFromLogs(logs);
          _cache(directStats);
          return directStats;
        }
      }
    } catch (_) {}

    // 2. Cached aggregate.
    var cachedStats = null;
    try {
      var cached = window.localStorage && window.localStorage.getItem(CACHE_KEY);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object' && typeof parsed.tripsCount === 'number') {
          cachedStats = parsed;
        }
      }
    } catch (_) { /* fall through */ }

    // 3. This device's own archive. `atArchiveCompletedTrip` writes
    // `mission_history_logs` + `trip_dialed_pastLogs_cache` the moment a trip is
    // stored, but `td_user_stats` is only rewritten when something recomputes —
    // and the recompute can be skipped (achievements plugin off) or fail (no
    // Mongo session in the browser). The cache then kept answering "0 trips"
    // beside a journal holding one, which is the lifetime-telemetry stale-zero
    // bug. More trips in the arrays than in the cache means the cache is behind.
    var fromArrays = _aggregateFromArrays();
    if (fromArrays && fromArrays.tripsCount > 0 &&
        (!cachedStats || fromArrays.tripsCount > cachedStats.tripsCount)) {
      _cache(fromArrays);
      return fromArrays;
    }

    // 4. The cache remains broader than this device (trips archived on another
    // browser/device arrive here via refresh()).
    if (cachedStats) {
      // Merge with defaults so callers always see every field filled.
      return Object.assign({}, ZERO_STATS, cachedStats);
    }

    // 5. Offline fallback — compute from in-memory/localStorage arrays.
    if (fromArrays && fromArrays.tripsCount > 0) {
      _cache(fromArrays);
      return fromArrays;
    }

    // 6. Zeros.
    return Object.assign({}, ZERO_STATS);
  }

  /**
   * Attempt to aggregate from localStorage trip arrays.
   * Checks primary trip history keys (trip_dialed_pastLogs_cache, mission_history_logs, td_trips, td_trip_logs).
   */
  function _aggregateFromArrays() {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var keys = ['trip_dialed_pastLogs_cache', 'mission_history_logs', 'td_trips', 'td_trip_logs', 'td_past_trips'];
    try {
      for (var ki = 0; ki < keys.length; ki++) {
        var raw = window.localStorage.getItem(keys[ki]);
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
      // An empty repo read right after an archive is not "no trips" — the trip
      // is in the local array until it syncs. Caching zeros here is what made
      // the stale-zero stick across refreshes, so prefer the local archive and,
      // failing that, leave the existing cache alone via get().
      if (stats.tripsCount === 0) {
        var fromArrays = _aggregateFromArrays();
        if (fromArrays && fromArrays.tripsCount > 0) {
          _cache(fromArrays);
          return fromArrays;
        }
        return get();
      }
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
