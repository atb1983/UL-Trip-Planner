/**
 * AchievementRepository.mjs — P2.7 PR-N — compute 12 badge earned-states from trip logs.
 * =====================================================================================
 *
 * Replaces the hardcoded ACHIEVEMENTS const in DashboardView.mjs. Reads
 * TripLogsRepository (MongoDB) + localStorage fallbacks to evaluate each
 * of the 12 badges against the user's trip history.
 *
 * Public API:
 *   AchievementRepository.getAll()         → sync (cached) array of badge objects
 *   AchievementRepository.refresh()        → async — re-aggregates from MongoDB + caches
 *   AchievementRepository.computeFromLogs(logs) → pure fn for testing
 *
 * Return shape:
 *   [
 *     { id: 'first_trip', emoji: '🥾', titleKey: '...', earned: true, earnedAt: '2025-01-05T...' },
 *     ...
 *   ]
 *
 * Badge rules (12 total, ordered by id per the i18n dict):
 *   1.  first_trip      — any trip logged
 *   2.  ten_trips       — ≥ 10 trips
 *   3.  hundred_km      — sum km ≥ 100
 *   4.  ul_pioneer      — any trip with baseWeight ≤ 4.5 kg
 *   5.  pathfinder      — ≥ 5 trips
 *   6.  multi_day       — any trip with durationDays ≥ 2 (or overnight flag)
 *   7.  storm_watcher   — any trip with weatherAlertCount ≥ 1
 *   8.  pioneer         — ≥ 25 trips
 *   9.  five_hundred_km — sum km ≥ 500
 *   10. summit_master   — any trip with elevationGain ≥ 1000 m
 *   11. year_round      — trips in ≥ 4 distinct calendar months
 *   12. legend          — all other badges earned
 *
 * Storage: caches result in localStorage key 'td_achievements'.
 *
 * Conventions (AGENTS.md + sibling UserStatsRepository):
 *   - NO import/export (GAS include-pipeline gotcha)
 *   - Attached to window at module init
 *   - computeFromLogs() is pure → testable without mock DOM
 *   - Uses same field-name fallback helpers as UserStatsRepository
 *
 * Tests: src/repositories/AchievementRepository.tests.js
 */

(function () {
  'use strict';

  var CACHE_KEY = 'td_achievements';

  // ─── Badge definitions ─────────────────────────────────────────────────

  /** Ordered list of badge rules. Each rule has:
   *  - id, emoji, titleKey: display metadata
   *  - test(logs, stats): evaluates earned/earnedAt from the logs array + pre-computed aggregates
   *
   *  The `stats` pre-aggregation avoids re-scanning logs for every badge:
   *    stats.tripsCount, stats.totalKm, stats.totalElevation,
   *    stats.months (Set of calendar months), stats.anyBaseWeightULEq45,
   *    stats.anyElevationGainGte1000, stats.anyDurationGte2,
   *    stats.anyWeatherAlert
   */
  var BADGE_RULES = [
    {
      id: 'first_trip',
      emoji: '\uD83E\uDD7E',
      titleKey: 'dashboard.inspector.achievements.badges.first_trip',
      test: function (_logs, stats) {
        return stats.tripsCount >= 1;
      },
    },
    {
      id: 'ten_trips',
      emoji: '\uD83D\uDD1F',
      titleKey: 'dashboard.inspector.achievements.badges.ten_trips',
      test: function (_logs, stats) {
        return stats.tripsCount >= 10;
      },
    },
    {
      id: 'hundred_km',
      emoji: '\uD83D\uDCAF',
      titleKey: 'dashboard.inspector.achievements.badges.hundred_km',
      test: function (_logs, stats) {
        return stats.totalKm >= 100;
      },
    },
    {
      id: 'ul_pioneer',
      emoji: '\u26A1',
      titleKey: 'dashboard.inspector.achievements.badges.ul_pioneer',
      test: function (_logs, stats) {
        return stats.anyBaseWeightULEq45;
      },
    },
    {
      id: 'pathfinder',
      emoji: '\uD83E\uDDED',
      titleKey: 'dashboard.inspector.achievements.badges.pathfinder',
      test: function (_logs, stats) {
        return stats.tripsCount >= 5;
      },
    },
    {
      id: 'multi_day',
      emoji: '\uD83C\uDF19',
      titleKey: 'dashboard.inspector.achievements.badges.multi_day',
      test: function (_logs, stats) {
        return stats.anyDurationGte2;
      },
    },
    {
      id: 'storm_watcher',
      emoji: '\u26C8\uFE0F',
      titleKey: 'dashboard.inspector.achievements.badges.storm_watcher',
      test: function (_logs, stats) {
        return stats.anyWeatherAlert;
      },
    },
    {
      id: 'pioneer',
      emoji: '\uD83D\uDD12',
      titleKey: 'dashboard.inspector.achievements.badges.pioneer',
      test: function (_logs, stats) {
        return stats.tripsCount >= 25;
      },
    },
    {
      id: 'five_hundred_km',
      emoji: '\uD83D\uDD12',
      titleKey: 'dashboard.inspector.achievements.badges.five_hundred_km',
      test: function (_logs, stats) {
        return stats.totalKm >= 500;
      },
    },
    {
      id: 'summit_master',
      emoji: '\uD83D\uDD12',
      titleKey: 'dashboard.inspector.achievements.badges.summit_master',
      test: function (_logs, stats) {
        return stats.anyElevationGainGte1000;
      },
    },
    {
      id: 'year_round',
      emoji: '\uD83D\uDD12',
      titleKey: 'dashboard.inspector.achievements.badges.year_round',
      test: function (_logs, stats) {
        return (typeof stats.months === 'number' && stats.months >= 4) || false;
      },
    },
    {
      id: 'legend',
      emoji: '\uD83D\uDD12',
      titleKey: 'dashboard.inspector.achievements.badges.legend',
      // Evaluated AFTER all other badges. See computeFromLogs() below.
      test: function () { return false; }, // placeholder — overridden in the pipeline
    },
  ];

  // ─── Field extraction helpers (same pattern as UserStatsRepository) ──

  function _safeNum(val) {
    var n = Number(val);
    return (isFinite(n) && !isNaN(n)) ? n : 0;
  }

  function _extractKm(log) {
    if (!log) return 0;
    return _safeNum(log.km || log.distanceKm || log.distance || (log.missionParams && log.missionParams.distanceKm) || (log.missionParams && log.missionParams.distance) || 0);
  }

  function _extractElevation(log) {
    if (!log) return 0;
    return _safeNum(log.elevationGain || log.elev || log.elevation || (log.missionParams && log.missionParams.elevationGain) || (log.missionParams && log.missionParams.elevation) || 0);
  }

  function _extractBaseWeight(log) {
    if (!log) return 0;
    return _safeNum(log.baseWeight || log.packWeight || (log.missionParams && log.missionParams.baseWeight) || (log.missionParams && log.missionParams.packWeight) || 0);
  }

  function _extractDurationDays(log) {
    if (!log) return 0;
    var d = _safeNum(log.durationDays || log.days || log.duration || (log.missionParams && log.missionParams.durationDays) || (log.missionParams && log.missionParams.days));
    if (d === 0) {
      var overnight = log.overnight || log.isOvernight || (log.missionParams && (log.missionParams.overnight || log.missionParams.isOvernight));
      if (overnight) d = 2;
    }
    return d;
  }

  function _extractTimestamp(log) {
    if (!log) return null;
    var ts = log.timestamp || log.date || log.createdAt || (log.missionParams && log.missionParams.timestamp);
    if (ts) {
      try { return new Date(ts).toISOString(); } catch (_) { return null; }
    }
    return null;
  }

  function _extractWeatherAlerts(log) {
    if (!log) return 0;
    return _safeNum(log.weatherAlertCount || log.weatherAlerts || (log.missionParams && log.missionParams.weatherAlertCount) || 0);
  }

  /** Find the earliest trip matching a predicate, return its timestamp (or null). */
  function _findEarliest(logs, predicate) {
    var earliest = null;
    for (var i = 0; i < logs.length; i++) {
      if (predicate(logs[i])) {
        var ts = _extractTimestamp(logs[i]);
        if (ts && (!earliest || ts < earliest)) earliest = ts;
      }
    }
    return earliest;
  }

  /** Extract the calendar month index (0–11) from a trip's timestamp. */
  function _extractMonth(log) {
    var ts = _extractTimestamp(log);
    if (!ts) return -1;
    try { return new Date(ts).getMonth(); } catch (_) { return -1; }
  }

  // ─── Pre-aggregation (computed once, shared across badge tests) ──────

  function _preAggregate(logs) {
    var tripsCount = logs.length;
    var totalKm = 0;
    var totalElevation = 0;
    var anyBaseWeightULEq45 = false;
    var anyElevationGainGte1000 = false;
    var anyDurationGte2 = false;
    var anyWeatherAlert = false;
    var months = {};

    for (var i = 0; i < logs.length; i++) {
      var log = logs[i];
      totalKm += _extractKm(log);
      totalElevation += _extractElevation(log);

      var bw = _extractBaseWeight(log);
      if (bw > 0 && bw <= 4.5) anyBaseWeightULEq45 = true;

      if (_extractElevation(log) >= 1000) anyElevationGainGte1000 = true;
      if (_extractDurationDays(log) >= 2) anyDurationGte2 = true;
      if (_extractWeatherAlerts(log) >= 1) anyWeatherAlert = true;

      var m = _extractMonth(log);
      if (m >= 0) months[m] = true;
    }

    return {
      tripsCount: tripsCount,
      totalKm: Math.round(totalKm),
      totalElevation: Math.round(totalElevation),
      anyBaseWeightULEq45: anyBaseWeightULEq45,
      anyElevationGainGte1000: anyElevationGainGte1000,
      anyDurationGte2: anyDurationGte2,
      anyWeatherAlert: anyWeatherAlert,
      months: Object.keys(months).length, // count of distinct months
      monthsSet: months,
    };
  }

  // ─── Pure computation ──────────────────────────────────────────────────

  /**
   * computeFromLogs(logs) — pure function that evaluates all 12 badges
   * against the given trip logs. Returns the same shape as the hardcoded
   * ACHIEVEMENTS const (frozen array ordered by BADGE_RULES).
   *
   * @param {Array<object>} logs
   * @returns {Array<object>}
   */
  function computeFromLogs(logs) {
    if (!Array.isArray(logs) || logs.length === 0) {
      return BADGE_RULES.map(function (rule) {
        return { id: rule.id, emoji: rule.emoji, titleKey: rule.titleKey, earned: false, earnedAt: null };
      });
    }

    var stats = _preAggregate(logs);
    var results = [];
    var earnedCount = 0;

    for (var i = 0; i < BADGE_RULES.length; i++) {
      var rule = BADGE_RULES[i];
      // legend is evaluated after all other badges.
      if (rule.id === 'legend') continue;

      var earned = rule.test(logs, stats);
      var earnedAt = null;
      if (earned) {
        earnedCount++;
        // For most badges, earnedAt = the trip that crossed the threshold.
        earnedAt = _resolveEarnedAt(rule.id, logs, stats);
      }
      results.push({ id: rule.id, emoji: rule.emoji, titleKey: rule.titleKey, earned: earned, earnedAt: earnedAt });
    }

    // legend: earned when all other 11 badges are earned.
    var legendRule = BADGE_RULES[BADGE_RULES.length - 1]; // last rule
    var legendEarned = earnedCount >= 11;
    results.push({
      id: 'legend',
      emoji: legendRule.emoji,
      titleKey: legendRule.titleKey,
      earned: legendEarned,
      earnedAt: legendEarned ? _resolveEarnedAt('legend', logs, stats) : null,
    });

    return Object.freeze(results);
  }

  /** Resolve the earnedAt timestamp for a badge from the logs. */
  function _resolveEarnedAt(badgeId, logs, stats) {
    switch (badgeId) {
      case 'first_trip':
        return _findEarliest(logs, function () { return true; });
      case 'ten_trips':
        return _nthTripTimestamp(logs, 10);
      case 'hundred_km':
        return _thresholdTimestamp(logs, function (acc) { return acc.km >= 100; });
      case 'ul_pioneer':
        return _findEarliest(logs, function (log) {
          var bw = _extractBaseWeight(log);
          return bw > 0 && bw <= 4.5;
        });
      case 'pathfinder':
        return _nthTripTimestamp(logs, 5);
      case 'multi_day':
        return _findEarliest(logs, function (log) { return _extractDurationDays(log) >= 2; });
      case 'storm_watcher':
        return _findEarliest(logs, function (log) { return _extractWeatherAlerts(log) >= 1; });
      case 'pioneer':
        return _nthTripTimestamp(logs, 25);
      case 'five_hundred_km':
        return _thresholdTimestamp(logs, function (acc) { return acc.km >= 500; });
      case 'summit_master':
        return _findEarliest(logs, function (log) { return _extractElevation(log) >= 1000; });
      case 'year_round':
        return _monthThresholdTimestamp(logs, 4);
      case 'legend':
        // earnedAt = the date the LAST other badge was earned (latest among them).
        return _latestBadgeEarnedAt(logs, stats);
      default:
        return null;
    }
  }

  function _nthTripTimestamp(logs, n) {
    if (logs.length < n) return null;
    var sorted = logs.slice().sort(function (a, b) {
      var ta = _extractTimestamp(a) || '';
      var tb = _extractTimestamp(b) || '';
      return ta.localeCompare(tb);
    });
    return _extractTimestamp(sorted[n - 1]);
  }

  function _thresholdTimestamp(logs, thresholdFn) {
    var sorted = logs.slice().sort(function (a, b) {
      var ta = _extractTimestamp(a) || '';
      var tb = _extractTimestamp(b) || '';
      return ta.localeCompare(tb);
    });
    var acc = { km: 0 };
    for (var i = 0; i < sorted.length; i++) {
      acc.km += _extractKm(sorted[i]);
      if (thresholdFn(acc)) return _extractTimestamp(sorted[i]);
    }
    return null;
  }

  function _monthThresholdTimestamp(logs, n) {
    var months = {};
    var sorted = logs.slice().sort(function (a, b) {
      var ta = _extractTimestamp(a) || '';
      var tb = _extractTimestamp(b) || '';
      return ta.localeCompare(tb);
    });
    for (var i = 0; i < sorted.length; i++) {
      var m = _extractMonth(sorted[i]);
      if (m >= 0) months[m] = true;
      if (Object.keys(months).length >= n) return _extractTimestamp(sorted[i]);
    }
    return null;
  }

  function _latestBadgeEarnedAt(logs, stats) {
    // Resolve earnedAt for each non-legend badge and return the latest.
    // Must NOT call computeFromLogs() here (would recurse via legend→resolveEarnedAt).
    var latest = null;
    var badgeIds = ['first_trip','ten_trips','hundred_km','ul_pioneer','pathfinder',
                    'multi_day','storm_watcher','pioneer','five_hundred_km',
                    'summit_master','year_round'];
    for (var i = 0; i < badgeIds.length; i++) {
      var at = _resolveEarnedAt(badgeIds[i], logs, stats);
      if (at && (!latest || at > latest)) latest = at;
    }
    return latest;
  }

  // ─── Sync get (from cache or localStorage fallback) ────────────────────

  function getAll() {
    if (typeof window === 'undefined') return _zeroBadges();

    // 1. Cached aggregate.
    try {
      var cached = window.localStorage && window.localStorage.getItem(CACHE_KEY);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length === BADGE_RULES.length) return parsed;
      }
    } catch (_) { /* fall through */ }

    // 2. Offline fallback — compute from localStorage arrays.
    var fromArrays = _aggregateFromArrays();
    if (fromArrays && fromArrays.length > 0) return fromArrays;

    // 3. Zeros.
    return _zeroBadges();
  }

  function _zeroBadges() {
    return BADGE_RULES.map(function (rule) {
      return { id: rule.id, emoji: rule.emoji, titleKey: rule.titleKey, earned: false, earnedAt: null };
    });
  }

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

  // ─── Detect newly earned badges for notification ────────────────────
  // Compares a fresh `badges` array against the previous cached state.
  // For each badge that transitioned from `earned: false` → `earned: true`,
  // fires a `NotificationCenter._send('achievementUnlock', ...)` so the
  // user sees a browser notification + in-app feed entry.
  function _fireNewUnlockNotifications(badges) {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
    // Read old cache
    var oldBadges = null;
    try {
      var raw = window.localStorage.getItem(CACHE_KEY);
      if (raw) oldBadges = JSON.parse(raw);
    } catch (_) { /* best-effort */ }
    if (!Array.isArray(oldBadges)) return; // no previous state to compare

    // Map old badges by id for quick lookup
    var oldMap = {};
    for (var oi = 0; oi < oldBadges.length; oi++) {
      oldMap[oldBadges[oi].id] = oldBadges[oi];
    }

    var nc = null;
    try {
      if (typeof window !== 'undefined' && window.NotificationCenter) {
        nc = window.NotificationCenter;
      }
    } catch (_) {}
    if (!nc || typeof nc._send !== 'function') return;

    // Badge name/emoji map for the notification payload
    var badgeNames = {
      'first_trip':       { name: 'First Steps',       emoji: '🥾' },
      'ten_trips':        { name: 'Ten Trips',          emoji: '🔟' },
      'hundred_km':       { name: 'Century Club',       emoji: '💯' },
      'ul_pioneer':       { name: 'UL Pioneer',         emoji: '⚡' },
      'pathfinder':       { name: 'Pathfinder',         emoji: '🧭' },
      'multi_day':        { name: 'Multi-Day',          emoji: '🌙' },
      'storm_watcher':    { name: 'Storm Watcher',      emoji: '⛈️' },
      'pioneer':          { name: 'Pioneer',            emoji: '🏆' },
      'five_hundred_km':  { name: '500km Thru-Hiker',   emoji: '👑' },
      'summit_master':    { name: 'Summit Master',      emoji: '⛰️' },
      'year_round':       { name: 'Year-Round Hiker',   emoji: '📅' },
      'legend':           { name: 'Legend',             emoji: '👑' }
    };

    for (var ni = 0; ni < badges.length; ni++) {
      var badge = badges[ni];
      var old = oldMap[badge.id];
      // Newly earned: was not earned before, is now earned
      if (badge.earned && (!old || !old.earned)) {
        var meta = badgeNames[badge.id] || { name: badge.id, emoji: '🏅' };
        var unlockId = badge.id + '_' + (badge.earnedAt || Date.now());
        try {
          nc._send('achievementUnlock', unlockId, '🏅 ' + meta.name + ' Unlocked!', meta.emoji + ' ' + (badge.desc || 'Achievement earned through trip activity.'));
        } catch (_) { /* per-notification errors are isolated */ }
      }
    }
  }

  // ─── Async refresh (from MongoDB) ────────────────────────────────────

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
        var fromArrays = _aggregateFromArrays();
        var result = fromArrays || _zeroBadges();
        // Diff BEFORE caching — _fireNewUnlockNotifications reads the old
        // cache to compare. Caching first would overwrite the old state
        // and the diff would silently detect zero changes.
        _fireNewUnlockNotifications(result);
        _cache(result);
        return result;
      }

      var logs = await repo.getAll();
      var badges = computeFromLogs(logs);
      // Diff BEFORE caching (see note above).
      _fireNewUnlockNotifications(badges);
      _cache(badges);
      return badges;
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[AchievementRepository] refresh failed:', e && e.message);
      }
      return getAll();
    }
  }

  function _cache(badges) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(badges));
      }
    } catch (_) { /* quota — swallow */ }
  }

  // ─── Window attachment ──────────────────────────────────────────────────

  var API = {
    getAll: getAll,
    refresh: refresh,
    computeFromLogs: computeFromLogs,
    BADGE_RULES: BADGE_RULES,
  };

  if (typeof globalThis !== 'undefined') {
    globalThis.AchievementRepository = API;
  }
  if (typeof window !== 'undefined') {
    window.AchievementRepository = API;
  }
})();
