/**
 * AchievementRepository.mjs — P2.7 PR-N — compute 18 badge earned-states from trip logs.
 * =====================================================================================
 *
 * Replaces the hardcoded ACHIEVEMENTS const in DashboardView.mjs. Reads
 * TripLogsRepository (MongoDB) + localStorage fallbacks to evaluate each
 * of the 18 badges against the user's trip history.
 *
 * Public API:
 *   AchievementRepository.getAll()         → sync (cached) array of badge objects
 *   AchievementRepository.refresh()        → async — re-aggregates from MongoDB + caches
 *   AchievementRepository.computeFromLogs(logs) → pure fn for testing
 *
 * Return shape:
 *   [   *     { id: 'first_trip', emoji: '🥾', titleKey: '...', name: 'First Steps', desc: '...', cat: 'milestone', threshold: { type: 'trips', target: 1 }, earned: true, earnedAt: '2025-01-05T...' },

 *     ...
 *   ]
 *
 * Badge rules (18 total, ordered by id):
 *   1.  century_single   — any single trip ≥ 100 km
 *   2.  first_trip        — any trip logged
 *   3.  elevation_beast   — any single trip elevation ≥ 2,000 m
 *   4.  five_hundred_km   — sum km ≥ 500
 *   5.  gear_minimalist   — any trip with baseWeight ≤ 3.0 kg
 *   6.  hundred_km        — sum km ≥ 100
 *   7.  multi_day         — any trip with durationDays ≥ 2 (or overnight flag)
 *   8.  night_owl         — any trip with explicit overnight flag
 *   9.  pathfinder        — ≥ 5 trips
 *   10. pioneer           — ≥ 25 trips
 *   11. social_butterfly  — any trip with crew size ≥ 4
 *   12. storm_watcher     — any trip with weatherAlertCount ≥ 1
 *   13. summit_master     — any trip with elevationGain ≥ 1,000 m
 *   14. ten_trips         — ≥ 10 trips
 *   15. ul_pioneer        — any trip with baseWeight ≤ 4.5 kg
 *   16. weather_warrior   — any trip with weatherAlertCount ≥ 3
 *   17. year_round        — trips in ≥ 4 distinct calendar months
 *   18. legend            — all other badges earned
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


// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs),
// reached through its frozen bridge: this repository is an IIFE with no
// import/export (the GAS include-pipeline shape), so it cannot import.
// Was a `||` chain, so a stored `km: 0` read as ABSENT and the answer came from
// `distanceKm` instead — the predicate half of D26, and the reason a logged 22 km
// trip could aggregate as 0.
function _achKm(rec, fallback) {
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
   *    stats.anyWeatherAlert, stats.anyOvernight,
   *    stats.anyBaseWeightULEq30, stats.anySingleTripGte100km,
   *    stats.anyWeatherAlertGte3, stats.anyElevationGainGte2000,
   *    stats.anyCrewSizeGte4
   */
  var BADGE_RULES = [
    {
      id: 'century_single',
      emoji: '\uD83C\uDFD4\uFE0F',
      titleKey: 'dashboard.inspector.achievements.badges.century_single',
      test: function (_logs, stats) {
        return stats.anySingleTripGte100km;
      },
    },
    {
      id: 'elevation_beast',
      emoji: '\u26F0\uFE0F',
      titleKey: 'dashboard.inspector.achievements.badges.elevation_beast',
      test: function (_logs, stats) {
        return stats.anyElevationGainGte2000;
      },
    },
    {
      id: 'first_trip',
      emoji: '\uD83E\uDD7E',
      titleKey: 'dashboard.inspector.achievements.badges.first_trip',
      test: function (_logs, stats) {
        return stats.tripsCount >= 1;
      },
    },
    {
      id: 'five_hundred_km',
      emoji: '\uD83D\uDC51',
      titleKey: 'dashboard.inspector.achievements.badges.five_hundred_km',
      test: function (_logs, stats) {
        return stats.totalKm >= 500;
      },
    },
    {
      id: 'gear_minimalist',
      emoji: '\uD83E\uDDF8',
      titleKey: 'dashboard.inspector.achievements.badges.gear_minimalist',
      test: function (_logs, stats) {
        return stats.anyBaseWeightULEq30;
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
      id: 'multi_day',
      emoji: '\uD83C\uDF19',
      titleKey: 'dashboard.inspector.achievements.badges.multi_day',
      test: function (_logs, stats) {
        return stats.anyDurationGte2;
      },
    },
    {
      id: 'night_owl',
      emoji: '\uD83E\uDD86',
      titleKey: 'dashboard.inspector.achievements.badges.night_owl',
      test: function (_logs, stats) {
        return stats.anyOvernight;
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
      id: 'pioneer',
      emoji: '\uD83C\uDFC6',
      titleKey: 'dashboard.inspector.achievements.badges.pioneer',
      test: function (_logs, stats) {
        return stats.tripsCount >= 25;
      },
    },
    {
      id: 'social_butterfly',
      emoji: '\uD83D\uDC65',
      titleKey: 'dashboard.inspector.achievements.badges.social_butterfly',
      test: function (_logs, stats) {
        return stats.anyCrewSizeGte4;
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
      id: 'summit_master',
      emoji: '\u26F0\uFE0F',
      titleKey: 'dashboard.inspector.achievements.badges.summit_master',
      test: function (_logs, stats) {
        return stats.anyElevationGainGte1000;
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
      id: 'ul_pioneer',
      emoji: '\u26A1',
      titleKey: 'dashboard.inspector.achievements.badges.ul_pioneer',
      test: function (_logs, stats) {
        return stats.anyBaseWeightULEq45;
      },
    },
    {
      id: 'weather_warrior',
      emoji: '\uD83C\uDF2A\uFE0F',
      titleKey: 'dashboard.inspector.achievements.badges.weather_warrior',
      test: function (_logs, stats) {
        return stats.anyWeatherAlertGte3;
      },
    },
    {
      id: 'year_round',
      emoji: '\uD83D\uDCC5',
      titleKey: 'dashboard.inspector.achievements.badges.year_round',
      test: function (_logs, stats) {
        return (typeof stats.months === 'number' && stats.months >= 4) || false;
      },
    },
    {
      id: 'legend',
      emoji: '\uD83D\uDC51',
      titleKey: 'dashboard.inspector.achievements.badges.legend',
      // Evaluated AFTER all other badges. See computeFromLogs() below.
      test: function () { return false; }, // placeholder — overridden in the pipeline
    },
  ];

  // Canonical display and progress metadata. Consumers must read this
  // enriched shape from getAll()/computeFromLogs(); they must not maintain
  // their own badge maps or threshold tables.
  var BADGE_METADATA = {
    century_single:   { name: 'Century Single', desc: 'Covered 100+ km in a single trip', cat: 'distance' },
    elevation_beast:  { name: 'Elevation Beast', desc: 'Gained over 2,000m elevation on a single trip', cat: 'elevation' },
    first_trip:       { name: 'First Steps', desc: 'Completed your first logged ultralight trip', cat: 'milestone', threshold: { type: 'trips', target: 1 } },
    five_hundred_km:  { name: '500km Thru-Hiker', desc: 'Covered 500+ km of total trail distance', cat: 'distance', threshold: { type: 'km', target: 500 } },
    gear_minimalist:  { name: 'Gear Minimalist', desc: 'Achieved a base weight under 3.0 kg', cat: 'gear' },
    hundred_km:       { name: 'Century Club', desc: 'Covered 100+ km of total trail distance', cat: 'distance', threshold: { type: 'km', target: 100 } },
    multi_day:        { name: 'Multi-Day', desc: 'Completed an overnight or multi-day trip', cat: 'time' },
    night_owl:        { name: 'Night Owl', desc: 'Completed an overnight trip under the stars', cat: 'time' },
    pathfinder:       { name: 'Pathfinder', desc: 'Completed 5 or more backpacking trips', cat: 'milestone', threshold: { type: 'trips', target: 5 } },
    pioneer:          { name: 'Pioneer', desc: 'Completed 25 or more backpacking trips', cat: 'milestone', threshold: { type: 'trips', target: 25 } },
    social_butterfly: { name: 'Social Butterfly', desc: 'Completed a trip with a crew of 4 or more', cat: 'social' },
    storm_watcher:    { name: 'Storm Watcher', desc: 'Hiked through adverse weather conditions', cat: 'weather' },
    summit_master:    { name: 'Summit Master', desc: 'Gained over 1,000m elevation on a single trip', cat: 'elevation' },
    ten_trips:        { name: 'Ten Trips', desc: 'Completed 10 or more backpacking trips', cat: 'milestone', threshold: { type: 'trips', target: 10 } },
    ul_pioneer:       { name: 'UL Pioneer', desc: 'Achieved a base weight under 4.5 kg', cat: 'gear' },
    weather_warrior:  { name: 'Weather Warrior', desc: 'Hiked through severe weather conditions', cat: 'weather' },
    year_round:       { name: 'Year-Round Hiker', desc: 'Hiked in 4 or more distinct months of the year', cat: 'time' },
    legend:           { name: 'Legend', desc: 'Earned all other achievements', cat: 'milestone' }
  };

  function _badgeFromRule(rule, state) {
    var meta = BADGE_METADATA[rule.id] || {};
    return {
      id: rule.id,
      emoji: rule.emoji,
      titleKey: rule.titleKey,
      name: meta.name || rule.id,
      desc: meta.desc || '',
      cat: meta.cat || 'milestone',
      threshold: meta.threshold || null,
      earned: !!(state && state.earned),
      earnedAt: state && state.earnedAt ? state.earnedAt : null
    };
  }

  function _enrichBadges(badges) {
    if (!Array.isArray(badges)) return _zeroBadges();
    var rulesById = {};
    for (var ri = 0; ri < BADGE_RULES.length; ri++) rulesById[BADGE_RULES[ri].id] = BADGE_RULES[ri];
    return badges.map(function (badge) {
      var rule = rulesById[badge && badge.id];
      return rule ? _badgeFromRule(rule, badge) : badge;
    });
  }

  // ─── Field extraction helpers (same pattern as UserStatsRepository) ──

  function _safeNum(val) {
    var n = Number(val);
    return (isFinite(n) && !isNaN(n)) ? n : 0;
  }

  function _extractKm(log) {
    if (!log) return 0;
    return _safeNum(_achKm(log, 0));
  }

  function _extractElevation(log) {
    if (!log) return 0;
    return _safeNum(log.elevationGain || log.elev || log.elevation || (log.missionParams && log.missionParams.elevationGain) || (log.missionParams && log.missionParams.elevation) || 0);
  }

  function _extractBaseWeight(log) {
    if (!log) return 0;
    // THE PACKED FIGURE FIRST, in kg. The archive records `baseWeightG` (grams,
    // carry only) straight from the pack; the older fields below are a kg GOAL
    // typed into the Trip Designer before the trip, which is why
    // `gear_minimalist` / `ul_pioneer` used to be awarded against a form field.
    // Entries archived before `baseWeightG` existed keep the documented legacy
    // chain — no backfill, no silent reinterpretation of a number already stored.
    var packedG = _safeNum(log.baseWeightG || (log.missionParams && log.missionParams.baseWeightG));
    if (packedG > 0) return packedG / 1000;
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

  function _extractCrewSize(log) {
    if (!log) return 0;
    return _safeNum(log.crewSize || log.companionCount || log.partySize || log.numPeople || (log.missionParams && log.missionParams.crewSize) || 0);
  }

  function _extractOvernight(log) {
    if (!log) return false;
    if (log.isOvernight || log.overnight) return true;
    if (log.missionParams && (log.missionParams.isOvernight || log.missionParams.overnight)) return true;
    return false;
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
    var anyBaseWeightULEq30 = false;
    var anyElevationGainGte1000 = false;
    var anyElevationGainGte2000 = false;
    var anyDurationGte2 = false;
    var anyWeatherAlert = false;
    var anyWeatherAlertGte3 = false;
    var anyOvernight = false;
    var anySingleTripGte100km = false;
    var anyCrewSizeGte4 = false;
    var months = {};

    for (var i = 0; i < logs.length; i++) {
      var log = logs[i];
      var km = _extractKm(log);
      var elev = _extractElevation(log);
      totalKm += km;
      totalElevation += elev;

      var bw = _extractBaseWeight(log);
      if (bw > 0 && bw <= 4.5) anyBaseWeightULEq45 = true;
      if (bw > 0 && bw <= 3.0) anyBaseWeightULEq30 = true;

      if (elev >= 1000) anyElevationGainGte1000 = true;
      if (elev >= 2000) anyElevationGainGte2000 = true;
      if (_extractDurationDays(log) >= 2) anyDurationGte2 = true;
      if (km >= 100) anySingleTripGte100km = true;

      var alerts = _extractWeatherAlerts(log);
      if (alerts >= 1) anyWeatherAlert = true;
      if (alerts >= 3) anyWeatherAlertGte3 = true;

      if (_extractOvernight(log)) anyOvernight = true;
      if (_extractCrewSize(log) >= 4) anyCrewSizeGte4 = true;

      var m = _extractMonth(log);
      if (m >= 0) months[m] = true;
    }

    return {
      tripsCount: tripsCount,
      totalKm: Math.round(totalKm),
      totalElevation: Math.round(totalElevation),
      anyBaseWeightULEq45: anyBaseWeightULEq45,
      anyBaseWeightULEq30: anyBaseWeightULEq30,
      anyElevationGainGte1000: anyElevationGainGte1000,
      anyElevationGainGte2000: anyElevationGainGte2000,
      anyDurationGte2: anyDurationGte2,
      anyWeatherAlert: anyWeatherAlert,
      anyWeatherAlertGte3: anyWeatherAlertGte3,
      anyOvernight: anyOvernight,
      anySingleTripGte100km: anySingleTripGte100km,
      anyCrewSizeGte4: anyCrewSizeGte4,
      months: Object.keys(months).length,
      monthsSet: months,
    };
  }

  // ─── Pure computation ──────────────────────────────────────────────────

  /**
   * computeFromLogs(logs) — pure function that evaluates all 18 badges
   * against the given trip logs. Returns a frozen array ordered by BADGE_RULES.
   *
   * @param {Array<object>} logs
   * @returns {Array<object>}
   */
  function computeFromLogs(logs) {
    if (!Array.isArray(logs) || logs.length === 0) {
      return BADGE_RULES.map(function (rule) {
        return _badgeFromRule(rule, { earned: false, earnedAt: null });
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
      results.push(_badgeFromRule(rule, { earned: earned, earnedAt: earnedAt }));
    }

    // legend: earned when all other 17 badges are earned.
    var legendRule = BADGE_RULES[BADGE_RULES.length - 1]; // last rule
    var legendEarned = earnedCount >= 17;
    results.push(_badgeFromRule(legendRule, {
      earned: legendEarned,
      earnedAt: legendEarned ? _resolveEarnedAt('legend', logs, stats) : null
    }));

    return Object.freeze(results);
  }

  /** Resolve the earnedAt timestamp for a badge from the logs. */
  function _resolveEarnedAt(badgeId, logs, stats) {
    switch (badgeId) {
      case 'century_single':
        return _findEarliest(logs, function (log) { return _extractKm(log) >= 100; });
      case 'elevation_beast':
        return _findEarliest(logs, function (log) { return _extractElevation(log) >= 2000; });
      case 'first_trip':
        return _findEarliest(logs, function () { return true; });
      case 'five_hundred_km':
        return _thresholdTimestamp(logs, function (acc) { return acc.km >= 500; });
      case 'gear_minimalist':
        return _findEarliest(logs, function (log) {
          var bw = _extractBaseWeight(log);
          return bw > 0 && bw <= 3.0;
        });
      case 'hundred_km':
        return _thresholdTimestamp(logs, function (acc) { return acc.km >= 100; });
      case 'multi_day':
        return _findEarliest(logs, function (log) { return _extractDurationDays(log) >= 2; });
      case 'night_owl':
        return _findEarliest(logs, function (log) { return _extractOvernight(log); });
      case 'pathfinder':
        return _nthTripTimestamp(logs, 5);
      case 'pioneer':
        return _nthTripTimestamp(logs, 25);
      case 'social_butterfly':
        return _findEarliest(logs, function (log) { return _extractCrewSize(log) >= 4; });
      case 'storm_watcher':
        return _findEarliest(logs, function (log) { return _extractWeatherAlerts(log) >= 1; });
      case 'summit_master':
        return _findEarliest(logs, function (log) { return _extractElevation(log) >= 1000; });
      case 'ten_trips':
        return _nthTripTimestamp(logs, 10);
      case 'ul_pioneer':
        return _findEarliest(logs, function (log) {
          var bw = _extractBaseWeight(log);
          return bw > 0 && bw <= 4.5;
        });
      case 'weather_warrior':
        return _findEarliest(logs, function (log) { return _extractWeatherAlerts(log) >= 3; });
      case 'year_round':
        return _monthThresholdTimestamp(logs, 4);
      case 'legend':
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
    var badgeIds = ['century_single','elevation_beast','first_trip','five_hundred_km',
                    'gear_minimalist','hundred_km','multi_day','night_owl',
                    'pathfinder','pioneer','social_butterfly','storm_watcher',
                    'summit_master','ten_trips','ul_pioneer','weather_warrior','year_round'];
    for (var i = 0; i < badgeIds.length; i++) {
      var at = _resolveEarnedAt(badgeIds[i], logs, stats);
      if (at && (!latest || at > latest)) latest = at;
    }
    return latest;
  }

  // ─── Sync get (from cache or localStorage fallback) ────────────────────

  function getAll() {
    if (typeof window === 'undefined') return _zeroBadges();

    // 1. Live logs aggregation (MongoDB sync cache or local trip caches).
    var fromArrays = _aggregateFromArrays();
    if (fromArrays && fromArrays.length > 0) {
      _cache(fromArrays);
      return fromArrays;
    }

    // 2. Cached aggregate.
    try {
      var cached = window.localStorage && window.localStorage.getItem(CACHE_KEY);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length === BADGE_RULES.length) return _enrichBadges(parsed);
      }
    } catch (_) { /* fall through */ }

    // 3. Zeros.
    return _zeroBadges();
  }

  function _zeroBadges() {
    return BADGE_RULES.map(function (rule) {
      return _badgeFromRule(rule, { earned: false, earnedAt: null });
    });
  }

  /** Return the canonical badge catalogue with every badge locked. */
  function getDefinitions() {
    return _zeroBadges();
  }

  function _aggregateFromArrays() {
    if (typeof window === 'undefined') return null;
    try {
      if (window.TripLogsRepository && typeof window.TripLogsRepository.getAll === 'function') {
        var repoLogs = window.TripLogsRepository.getAll();
        if (Array.isArray(repoLogs) && repoLogs.length > 0) {
          return computeFromLogs(repoLogs);
        }
      }
    } catch (_) {}
    if (!window.localStorage) return null;
    try {
      var keys = ['trip_dialed_pastLogs_cache', 'mission_history_logs', 'td_trips', 'td_trip_logs', 'td_past_trips'];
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

    // Notification copy is derived from the same enriched rows used by every
    // presentation surface; do not maintain a second badge-name map here.
    for (var ni = 0; ni < badges.length; ni++) {
      var badge = badges[ni];
      var old = oldMap[badge.id];
      // Newly earned: was not earned before, is now earned
      if (badge.earned && (!old || !old.earned)) {
        var meta = {
          name: badge.name || badge.id,
          emoji: badge.emoji || '🏅'
        };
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

  // Derived threshold view for presentation consumers. The rules remain the
  // authority for earned-state computation; this projection lets compact and
  // full surfaces calculate progress without copying threshold constants.
  var BADGE_THRESHOLDS = {};
  Object.keys(BADGE_METADATA).forEach(function (id) {
    if (BADGE_METADATA[id].threshold) BADGE_THRESHOLDS[id] = BADGE_METADATA[id].threshold;
  });

  // ─── Window attachment ──────────────────────────────────────────────────

  var API = {
    getAll: getAll,
    getDefinitions: getDefinitions,
    refresh: refresh,
    computeFromLogs: computeFromLogs,
    BADGE_RULES: BADGE_RULES,
    BADGE_METADATA: BADGE_METADATA,
    BADGE_THRESHOLDS: BADGE_THRESHOLDS,
  };

  if (typeof globalThis !== 'undefined') {
    globalThis.AchievementRepository = API;
  }
  if (typeof window !== 'undefined') {
    window.AchievementRepository = API;
  }
})();
