/**
 * AchievementRepository.tests.js — P2.7 PR-N
 * ===========================================
 *
 * Tests the pure computeFromLogs() function against the 12 badge rules.
 * The async refresh() path is tested via the existing DashboardView
 * integration tests (which mock TripLogsRepository).
 *
 * Conventions: SimpleTester pattern (no external deps).
 * Run: node src/repositories/AchievementRepository.tests.js
 */

// The ONE distance resolver (js/trip-distance.mjs), loaded BEFORE the repository:
// it is an IIFE with no import/export (the GAS include-pipeline shape) so it
// cannot pull the seam in, and without it every badge threshold that sums
// kilometres reads 0. PR-SEP-15 / D26.
require('../../js/trip-distance.mjs');

require('./AchievementRepository.mjs');

var repo = globalThis.AchievementRepository;

if (!repo || typeof repo.computeFromLogs !== 'function') {
  console.error('FAIL: AchievementRepository not loaded');
  process.exit(1);
}

var t = (function () {
  var passed = 0;
  var failed = 0;
  function assert(cond, msg) {
    if (cond) { passed++; }
    else { failed++; console.error('  FAIL: ' + msg); }
  }
  function done() {
    console.log('AchievementRepository tests: ' + passed + ' passed / ' + failed + ' failed');
    if (failed > 0) process.exit(1);
  }
  return { assert: assert, done: done };
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 1 — Empty/null logs → all badges false
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var r = repo.computeFromLogs(null);
  t.assert(Array.isArray(r), 'null → array');
  t.assert(r.length === 18, 'null → 18 badges');
  t.assert(r.filter(function (b) { return b.earned; }).length === 0, 'null → 0 earned');

  r = repo.computeFromLogs([]);
  t.assert(r.length === 18, '[] → 18 badges');
  t.assert(r.filter(function (b) { return b.earned; }).length === 0, '[] → 0 earned');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 2 — Single trip earns first_trip + ul_pioneer (UL weight)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [{
    km: 18,
    elevationGain: 1460,
    baseWeight: 4.2,
    durationDays: 2,
    timestamp: '2025-04-15T08:00:00Z',
  }];

  var r = repo.computeFromLogs(logs);

  function byId(id) { return r.find(function (b) { return b.id === id; }); }

  t.assert(byId('first_trip').earned, 'first_trip earned');
  t.assert(byId('first_trip').earnedAt === '2025-04-15T08:00:00.000Z', 'first_trip earnedAt');

  t.assert(byId('ul_pioneer').earned, 'ul_pioneer earned (baseWeight 4.2 ≤ 4.5)');
  t.assert(byId('multi_day').earned, 'multi_day earned (2 days)');
  t.assert(byId('summit_master').earned, 'summit_master earned (1460m ≥ 1000)');

  t.assert(!byId('ten_trips').earned, 'ten_trips NOT earned (1 trip)');
  t.assert(!byId('pathfinder').earned, 'pathfinder NOT earned (1 trip)');
  t.assert(!byId('hundred_km').earned, 'hundred_km NOT earned (18 km)');
  t.assert(!byId('century_single').earned, 'century_single NOT earned (18 km < 100)');
  t.assert(!byId('elevation_beast').earned, 'elevation_beast NOT earned (1460m < 2000)');
  t.assert(!byId('gear_minimalist').earned, 'gear_minimalist NOT earned (4.2 kg > 3.0)');
  t.assert(!byId('night_owl').earned, 'night_owl NOT earned (not marked overnight)');
  t.assert(!byId('social_butterfly').earned, 'social_butterfly NOT earned (crew=1 < 4)');
  t.assert(!byId('weather_warrior').earned, 'weather_warrior NOT earned (0 alerts < 3)');
  t.assert(!byId('legend').earned, 'legend NOT earned (only 4/17)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 3 — pathfinder (5 trips) + hundred_km (100+ km total)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [];
  for (var i = 0; i < 5; i++) {
    logs.push({
      km: 25,
      timestamp: '2025-01-' + String(i + 1).padStart(2, '0') + 'T00:00:00Z',
    });
  }

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  t.assert(byId('pathfinder').earned, 'pathfinder earned (5 trips)');
  t.assert(byId('hundred_km').earned, 'hundred_km earned (125 km)');
  t.assert(!byId('ten_trips').earned, 'ten_trips NOT earned (5 trips)');
  t.assert(!byId('pioneer').earned, 'pioneer NOT earned (5 trips)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 4 — ten_trips (10 trips) + pioneer NOT yet
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [];
  for (var i = 0; i < 10; i++) {
    logs.push({
      km: 10,
      timestamp: '2025-' + String(Math.floor(i / 6) + 1).padStart(2, '0') + '-' + String((i % 28) + 1).padStart(2, '0') + 'T00:00:00Z',
    });
  }

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  t.assert(byId('ten_trips').earned, 'ten_trips earned (10 trips)');
  t.assert(byId('pathfinder').earned, 'pathfinder earned (≥5)');
  t.assert(!byId('pioneer').earned, 'pioneer NOT earned (10 trips)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 5 — pioneer (25 trips)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [];
  for (var i = 0; i < 25; i++) {
    logs.push({
      km: 10,
      timestamp: '2025-01-01T00:00:00Z',
    });
  }

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  t.assert(byId('pioneer').earned, 'pioneer earned (25 trips)');
  t.assert(byId('ten_trips').earned, 'ten_trips earned (≥10)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 6 — five_hundred_km (500+ km)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [];
  for (var i = 0; i < 20; i++) {
    logs.push({
      km: 30,
      timestamp: '2025-01-' + String(i + 1).padStart(2, '0') + 'T00:00:00Z',
    });
  }

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  t.assert(byId('five_hundred_km').earned, '500km earned (600 km)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 7 — storm_watcher (weatherAlertCount ≥ 1)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 5, weatherAlertCount: 3, timestamp: '2025-03-15T00:00:00Z' },
  ];

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  t.assert(byId('storm_watcher').earned, 'storm_watcher earned (3 alerts)');
  t.assert(byId('storm_watcher').earnedAt === '2025-03-15T00:00:00.000Z', 'storm_watcher earnedAt');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 8 — year_round (≥ 4 distinct calendar months)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 10, timestamp: '2025-01-10T00:00:00Z' },
    { km: 10, timestamp: '2025-03-15T00:00:00Z' },
    { km: 10, timestamp: '2025-06-20T00:00:00Z' },
    { km: 10, timestamp: '2025-09-05T00:00:00Z' },
  ];

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  t.assert(byId('year_round').earned, 'year_round earned (Jan/Mar/Jun/Sep = 4 months)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 9 — year_round NOT earned (< 4 distinct months)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 10, timestamp: '2025-01-10T00:00:00Z' },
    { km: 10, timestamp: '2025-01-20T00:00:00Z' },
    { km: 10, timestamp: '2025-03-15T00:00:00Z' },
  ];

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  t.assert(!byId('year_round').earned, 'year_round NOT earned (Jan+Mar = 2 months)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 10 — legend (all 17 others earned)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  // Craft logs that satisfy all 17 non-legend badges:
  // - 25 trips (pioneer + ten_trips + pathfinder + first_trip)
  // - each 22 km → 550 km total (hundred_km + five_hundred_km)
  // - at least one UL baseWeight ≤ 4.5 (ul_pioneer)
  // - at least one UL baseWeight ≤ 3.0 (gear_minimalist)
  // - at least one with elevation ≥ 1000 (summit_master)
  // - at least one with elevation ≥ 2000 (elevation_beast)
  // - at least one multi-day (multi_day)
  // - at least one overnight flag (night_owl)
  // - at least one storm (storm_watcher)
  // - at least one with 3+ alerts (weather_warrior)
  // - one trip with km ≥ 100 (century_single)
  // - one trip with crew ≥ 4 (social_butterfly)
  // - spread across 4+ months (year_round)
  var logs = [];
  var months = [0, 3, 6, 9]; // Jan, Apr, Jul, Oct
  for (var i = 0; i < 25; i++) {
    var monthIdx = months[i % 4];
    var day = String((i % 28) + 1).padStart(2, '0');
    var monthStr = String(monthIdx + 1).padStart(2, '0');
    logs.push({
      km: i === 0 ? 120 : 22,       // trip 0: 120 km → century_single
      elevationGain: i === 0 ? 2400 : (i === 1 ? 1200 : 0),  // trip 0: 2400 → elevation_beast, trip 1: 1200 → summit_master
      baseWeight: i === 0 ? 2.5 : (i === 1 ? 4.0 : 5.0),    // trip 0: 2.5 → gear_minimalist, trip 1: 4.0 → ul_pioneer
      durationDays: i === 1 ? 3 : 1,
      isOvernight: i === 1 ? true : false,   // trip 1: overnight → night_owl
      crewSize: i === 0 ? 4 : 1,             // trip 0: crew 4 → social_butterfly
      weatherAlertCount: i === 2 ? 3 : (i === 3 ? 1 : 0),   // trip 2: 3 → weather_warrior, trip 3: 1 → storm_watcher
      timestamp: '2025-' + monthStr + '-' + day + 'T00:00:00Z',
    });
  }

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  // Verify all 17 non-legend badges are earned.
  var nonLegend = r.filter(function (b) { return b.id !== 'legend'; });
  var earnedAll = nonLegend.every(function (b) { return b.earned; });
  t.assert(earnedAll, 'all 17 non-legend badges earned');
  if (!earnedAll) {
    nonLegend.forEach(function (b) {
      if (!b.earned) console.error('    missing: ' + b.id);
    });
  }

  t.assert(byId('legend').earned, 'legend earned (all 17 others)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 11 — Shape check: every badge has id/emoji/titleKey/earned/earnedAt
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var r = repo.computeFromLogs([{ km: 5, timestamp: '2025-01-01T00:00:00Z' }]);

  t.assert(r.length === 18, '18 badges');
  var expectedIds = [
    'century_single', 'elevation_beast', 'first_trip', 'five_hundred_km',
    'gear_minimalist', 'hundred_km', 'multi_day', 'night_owl',
    'pathfinder', 'pioneer', 'social_butterfly', 'storm_watcher',
    'summit_master', 'ten_trips', 'ul_pioneer', 'weather_warrior',
    'year_round', 'legend',
  ];

  for (var i = 0; i < r.length; i++) {
    var b = r[i];
    t.assert(typeof b.id === 'string', 'badge[' + i + '] has id string');
    t.assert(typeof b.emoji === 'string', 'badge[' + i + '] has emoji string');
    t.assert(typeof b.titleKey === 'string', 'badge[' + i + '] has titleKey string');
    t.assert(typeof b.earned === 'boolean', 'badge[' + i + '] has earned boolean');
    // earnedAt can be string or null
    t.assert(b.earned === false || typeof b.earnedAt === 'string', 'badge[' + i + '] earnedAt when earned');
    t.assert(b.id === expectedIds[i], 'badge[' + i + '] id is ' + expectedIds[i]);
  }
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 12 — new badge: century_single (single trip ≥ 100 km)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 120, timestamp: '2025-06-15T00:00:00Z' },
  ];
  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };
  t.assert(byId('century_single').earned, 'century_single earned (120 km in one trip)');
  t.assert(byId('century_single').earnedAt === '2025-06-15T00:00:00.000Z', 'century_single earnedAt');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 13 — new badge: elevation_beast (single trip ≥ 2,000m)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 5, elevationGain: 2400, timestamp: '2025-07-10T00:00:00Z' },
  ];
  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };
  t.assert(byId('elevation_beast').earned, 'elevation_beast earned (2400m ≥ 2000)');
  t.assert(byId('elevation_beast').earnedAt === '2025-07-10T00:00:00.000Z', 'elevation_beast earnedAt');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 14 — new badge: gear_minimalist (base weight ≤ 3.0 kg)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 5, baseWeight: 2.8, timestamp: '2025-08-20T00:00:00Z' },
  ];
  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };
  t.assert(byId('gear_minimalist').earned, 'gear_minimalist earned (2.8 kg ≤ 3.0)');
  t.assert(byId('gear_minimalist').earnedAt === '2025-08-20T00:00:00.000Z', 'gear_minimalist earnedAt');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 14b — the badges measure the PACKED base weight, not the typed goal
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  // The archive writes `baseWeightG` (grams, carry only) from the pack itself.
  // `missionParams.packWeight` is the kg figure the user typed in the Trip
  // Designer before the trip, so a 5.2 kg goal beside a 4.2 kg pack awarded
  // `ul_pioneer` only because the goal happened to be under the line — and a
  // 2.0 kg goal beside a 6 kg pack awarded `gear_minimalist` for a wish.
  var packed = [{ km: 5, baseWeightG: 4200, missionParams: { packWeight: 5.2 }, timestamp: '2025-08-20T00:00:00Z' }];
  var r = repo.computeFromLogs(packed);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };
  t.assert(byId('ul_pioneer').earned, 'ul_pioneer earned on the PACKED 4.2 kg (≤ 4.5)');
  t.assert(!byId('gear_minimalist').earned,
    'gear_minimalist NOT earned — the pack is 4.2 kg even though the typed goal said 5.2');

  var goal = [{ km: 5, baseWeightG: 6100, missionParams: { packWeight: 2.0 }, timestamp: '2025-08-21T00:00:00Z' }];
  var g = repo.computeFromLogs(goal);
  var byIdG = function (id) { return g.find(function (b) { return b.id === id; }); };
  t.assert(!byIdG('gear_minimalist').earned && !byIdG('ul_pioneer').earned,
    'a 2.0 kg TYPED GOAL does not win a badge for a 6.1 kg pack');

  // An entry archived before `baseWeightG` existed keeps the legacy chain — the
  // stored number is read as it always was, never reinterpreted.
  var legacy = [{ km: 5, missionParams: { packWeight: 2.9 }, timestamp: '2025-08-22T00:00:00Z' }];
  var l = repo.computeFromLogs(legacy);
  t.assert(l.find(function (b) { return b.id === 'gear_minimalist'; }).earned,
    'a legacy entry still earns gear_minimalist from its archived packWeight');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 15 — new badge: night_owl (explicit overnight flag)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 5, isOvernight: true, timestamp: '2025-09-10T00:00:00Z' },
  ];
  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };
  t.assert(byId('night_owl').earned, 'night_owl earned (isOvernight: true)');
  t.assert(byId('night_owl').earnedAt === '2025-09-10T00:00:00.000Z', 'night_owl earnedAt');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 16 — new badge: social_butterfly (crew size ≥ 4)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 5, crewSize: 4, timestamp: '2025-10-05T00:00:00Z' },
  ];
  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };
  t.assert(byId('social_butterfly').earned, 'social_butterfly earned (crew 4)');
  t.assert(byId('social_butterfly').earnedAt === '2025-10-05T00:00:00.000Z', 'social_butterfly earnedAt');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 17 — new badge: weather_warrior (weather alert count ≥ 3)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 5, weatherAlertCount: 3, timestamp: '2025-11-15T00:00:00Z' },
  ];
  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };
  t.assert(byId('weather_warrior').earned, 'weather_warrior earned (3 alerts)');
  t.assert(byId('weather_warrior').earnedAt === '2025-11-15T00:00:00.000Z', 'weather_warrior earnedAt');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 18 — canonical presentation contract
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  t.assert(repo.BADGE_METADATA && typeof repo.BADGE_METADATA === 'object', 'exports canonical badge metadata');
  t.assert(repo.BADGE_THRESHOLDS && typeof repo.BADGE_THRESHOLDS === 'object', 'exports derived badge thresholds');
  t.assert(repo.BADGE_METADATA.first_trip.threshold.type === 'trips', 'metadata owns first-trip threshold');
  t.assert(repo.BADGE_THRESHOLDS.five_hundred_km.target === 500, 'threshold projection matches metadata');

  var definitions = repo.getDefinitions();
  t.assert(definitions.length === 18, 'getDefinitions returns all canonical badges');
  t.assert(definitions.every(function (b) {
    return typeof b.id === 'string' && typeof b.name === 'string' &&
      typeof b.desc === 'string' && typeof b.emoji === 'string' &&
      typeof b.cat === 'string' && typeof b.earned === 'boolean' &&
      Object.prototype.hasOwnProperty.call(b, 'threshold');
  }), 'getDefinitions returns enriched presentation rows');
  t.assert(definitions.every(function (b) { return !b.earned && b.earnedAt === null; }), 'definitions are locked state without earned timestamps');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 19 — freeze immutability
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var r = repo.computeFromLogs([{ km: 5, timestamp: '2025-01-01T00:00:00Z' }]);
  try {
    r[0] = null;
    t.assert(r[0] !== null, 'frozen: r[0] still intact after attempted mutation');
  } catch (_) {
    t.assert(true, 'frozen: strict-mode throw on mutation (expected)');
  }
})();

t.done();
