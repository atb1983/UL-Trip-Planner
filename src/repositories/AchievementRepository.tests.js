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
  t.assert(r.length === 12, 'null → 12 badges');
  t.assert(r.filter(function (b) { return b.earned; }).length === 0, 'null → 0 earned');

  r = repo.computeFromLogs([]);
  t.assert(r.length === 12, '[] → 12 badges');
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
  t.assert(!byId('legend').earned, 'legend NOT earned (only 4/11)');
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
// Group 10 — legend (all 11 others earned)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  // Craft logs that satisfy all 11 non-legend badges:
  // - 25 trips (pioneer + ten_trips + pathfinder + first_trip)
  // - each 22 km → 550 km total (hundred_km + five_hundred_km)
  // - at least one UL baseWeight (ul_pioneer)
  // - at least one with elevationGain ≥ 1000 (summit_master)
  // - at least one multi-day (multi_day)
  // - at least one storm (storm_watcher)
  // - spread across 4+ months (year_round)
  var logs = [];
  var months = [0, 3, 6, 9]; // Jan, Apr, Jul, Oct
  for (var i = 0; i < 25; i++) {
    var monthIdx = months[i % 4];
    var day = String((i % 28) + 1).padStart(2, '0');
    var monthStr = String(monthIdx + 1).padStart(2, '0');
    logs.push({
      km: 22,
      elevationGain: i === 0 ? 1200 : 0,
      baseWeight: i === 0 ? 4.0 : 5.0,
      durationDays: i === 1 ? 3 : 1,
      weatherAlertCount: i === 2 ? 1 : 0,
      timestamp: '2025-' + monthStr + '-' + day + 'T00:00:00Z',
    });
  }

  var r = repo.computeFromLogs(logs);
  var byId = function (id) { return r.find(function (b) { return b.id === id; }); };

  // Verify all 11 non-legend badges are earned.
  var nonLegend = r.filter(function (b) { return b.id !== 'legend'; });
  var earnedAll = nonLegend.every(function (b) { return b.earned; });
  t.assert(earnedAll, 'all 11 non-legend badges earned');
  if (!earnedAll) {
    nonLegend.forEach(function (b) {
      if (!b.earned) console.error('    missing: ' + b.id);
    });
  }

  t.assert(byId('legend').earned, 'legend earned (all 11 others)');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 11 — Shape check: every badge has id/emoji/titleKey/earned/earnedAt
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var r = repo.computeFromLogs([{ km: 5, timestamp: '2025-01-01T00:00:00Z' }]);

  t.assert(r.length === 12, '12 badges');
  var expectedIds = [
    'first_trip', 'ten_trips', 'hundred_km', 'ul_pioneer', 'pathfinder',
    'multi_day', 'storm_watcher', 'pioneer', 'five_hundred_km',
    'summit_master', 'year_round', 'legend',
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
// Group 12 — freeze immutability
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
