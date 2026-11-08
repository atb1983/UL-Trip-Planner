/**
 * UserStatsRepository.tests.js — P2.6 PR-N
 * =======================================
 *
 * Tests the pure computeFromLogs() function + the level tier system.
 * The async refresh() path is tested via the existing DashboardView
 * integration tests (which mock TripLogsRepository).
 *
 * Conventions: SimpleTester pattern (no external deps).
 * Run: node src/repositories/UserStatsRepository.tests.js
 */

// Load the ONE distance resolver FIRST (js/trip-distance.mjs). The repository is
// an IIFE with no import/export — the GAS include-pipeline shape — so it cannot
// pull the seam in itself; without it every aggregate here reads the caller's
// fallback and nine assertions report "every trip is 0 km" instead of "the
// module was never loaded". PR-SEP-15 / D26.
require('../../js/trip-distance.mjs');

// Load the module (IIFE attaches to globalThis).
require('./UserStatsRepository.mjs');

var repo = globalThis.UserStatsRepository;

if (!repo || typeof repo.computeFromLogs !== 'function') {
  console.error('FAIL: UserStatsRepository not loaded');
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
    console.log('UserStatsRepository tests: ' + passed + ' passed / ' + failed + ' failed');
    if (failed > 0) process.exit(1);
  }
  return { assert: assert, done: done };
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 1 — ZERO_STATS shape
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var z = repo.ZERO_STATS;
  t.assert(typeof z === 'object', 'ZERO_STATS is an object');
  t.assert(z.tripsCount === 0, 'ZERO: tripsCount = 0');
  t.assert(z.totalKm === 0, 'ZERO: totalKm = 0');
  t.assert(z.totalElevation === 0, 'ZERO: totalElevation = 0');
  t.assert(z.longestTripKm === 0, 'ZERO: longestTripKm = 0');
  t.assert(z.longestTripDays === 0, 'ZERO: longestTripDays = 0');
  t.assert(z.avgBaseWeight === 0, 'ZERO: avgBaseWeight = 0');
  t.assert(z.activeSince === null, 'ZERO: activeSince = null');
  t.assert(z.level === 'Scout', 'ZERO: level = Scout');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 2 — computeFromLogs with empty/null/undefined
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var r = repo.computeFromLogs(null);
  t.assert(r.tripsCount === 0, 'null → tripsCount=0');
  t.assert(r.level === 'Scout', 'null → level=Scout');

  r = repo.computeFromLogs(undefined);
  t.assert(r.tripsCount === 0, 'undefined → tripsCount=0');

  r = repo.computeFromLogs([]);
  t.assert(r.tripsCount === 0, '[] → tripsCount=0');
  t.assert(r.totalKm === 0, '[] → totalKm=0');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 3 — computeFromLogs with single trip
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [{
    km: 18,
    elevationGain: 1460,
    baseWeight: 5.2,
    durationDays: 2,
    timestamp: '2025-04-15T08:00:00Z',
  }];

  var r = repo.computeFromLogs(logs);
  t.assert(r.tripsCount === 1, 'single: tripsCount=1');
  t.assert(r.totalKm === 18, 'single: totalKm=18');
  t.assert(r.totalElevation === 1460, 'single: totalElevation=1460');
  t.assert(r.longestTripKm === 18, 'single: longestTripKm=18');
  t.assert(r.longestTripDays === 2, 'single: longestTripDays=2');
  t.assert(r.avgBaseWeight === 5.2, 'single: avgBaseWeight=5.2');
  t.assert(r.activeSince === '2025-04-15T08:00:00.000Z', 'single: activeSince=' + r.activeSince);
  t.assert(r.level === 'Scout', 'single: level=Scout');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 3b — the average reads the PACKED base weight, like the badges
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  // `baseWeightG` is what the archive now writes from the pack (grams, carry
  // only). The typed goal in `missionParams.packWeight` is the documented
  // fallback for entries archived before the field existed — never the first
  // answer, or this panel's average disagrees with the badge earned beside it.
  var logs = [
    { km: 10, baseWeightG: 4200, missionParams: { packWeight: 5.4 }, timestamp: '2025-04-01T00:00:00Z' },
    { km: 10, missionParams: { packWeight: 3.6 }, timestamp: '2025-04-02T00:00:00Z' },
  ];
  var r = repo.computeFromLogs(logs);
  // (4.2 + 3.6) / 2 = 3.9
  t.assert(r.avgBaseWeight === 3.9,
    'packed grams win over the typed goal, and a legacy entry still counts (got ' + r.avgBaseWeight + ')');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 4 — computeFromLogs with multiple trips (aggregation)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 12, elevationGain: 400,  baseWeight: 4.8, durationDays: 1, timestamp: '2025-03-01T10:00:00Z' },
    { km: 45, elevationGain: 3200, baseWeight: 6.1, durationDays: 5, timestamp: '2025-05-20T06:00:00Z' },
    { km: 8,  elevationGain: 200,  baseWeight: 3.9, durationDays: 1, timestamp: '2025-06-10T09:00:00Z' },
    { km: 22, elevationGain: 1100, baseWeight: 5.0, durationDays: 3, timestamp: '2025-01-05T07:00:00Z' },
    { km: 30, elevationGain: 2500, baseWeight: 0,   durationDays: 0, timestamp: '2025-07-01T08:00:00Z' },
  ];

  var r = repo.computeFromLogs(logs);
  t.assert(r.tripsCount === 5, 'multi: tripsCount=5');
  t.assert(r.totalKm === 117, 'multi: totalKm=117 (got ' + r.totalKm + ')');
  t.assert(r.totalElevation === 7400, 'multi: totalElevation=7400 (got ' + r.totalElevation + ')');
  t.assert(r.longestTripKm === 45, 'multi: longestTripKm=45');
  t.assert(r.longestTripDays === 5, 'multi: longestTripDays=5');
  // baseWeight=0 excluded from average → (4.8+6.1+3.9+5.0)/4 = 4.95 → 5.0 rounded
  t.assert(r.avgBaseWeight === 5.0, 'multi: avgBaseWeight=5.0 (got ' + r.avgBaseWeight + ')');
  t.assert(r.activeSince === '2025-01-05T07:00:00.000Z', 'multi: activeSince=2025-01-05');
  t.assert(r.level === 'Pathfinder', 'multi: level=Pathfinder (got ' + r.level + ')');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 5 — Level tier boundaries
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  function trip(n) { return { km: n * 10, timestamp: '2025-01-' + String(n).padStart(2, '0') + 'T00:00:00Z' }; }

  function levelFor(count) {
    var logs = [];
    for (var i = 0; i < count; i++) logs.push(trip(i + 1));
    return repo.computeFromLogs(logs).level;
  }

  t.assert(levelFor(0) === 'Scout',       '0 trips → Scout');
  t.assert(levelFor(1) === 'Scout',       '1 trip → Scout');
  t.assert(levelFor(4) === 'Scout',       '4 trips → Scout');
  t.assert(levelFor(5) === 'Pathfinder',  '5 trips → Pathfinder');
  t.assert(levelFor(14) === 'Pathfinder', '14 trips → Pathfinder');
  t.assert(levelFor(15) === 'Pioneer',    '15 trips → Pioneer');
  t.assert(levelFor(24) === 'Pioneer',    '24 trips → Pioneer');
  t.assert(levelFor(25) === 'Trailblazer','25 trips → Trailblazer');
  t.assert(levelFor(49) === 'Trailblazer','49 trips → Trailblazer');
  t.assert(levelFor(50) === 'Legend',     '50 trips → Legend');
  t.assert(levelFor(200) === 'Legend',    '200 trips → Legend');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 6 — Field-name fallback: missionParams sub-object
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [{
    missionParams: {
      distanceKm: 25,
      elevationGain: 1800,
      baseWeight: 4.5,
      durationDays: 3,
    },
    timestamp: '2025-08-01T12:00:00Z',
  }];

  var r = repo.computeFromLogs(logs);
  t.assert(r.tripsCount === 1, 'missionParams: tripsCount=1');
  t.assert(r.totalKm === 25, 'missionParams: totalKm=25 (got ' + r.totalKm + ')');
  t.assert(r.totalElevation === 1800, 'missionParams: totalElevation=1800');
  t.assert(r.longestTripDays === 3, 'missionParams: longestTripDays=3');
  t.assert(r.avgBaseWeight === 4.5, 'missionParams: avgBaseWeight=4.5');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 7 — Alternate field names (distance, elev, packWeight, days)
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [{
    distance: 33,
    elev: 2100,
    packWeight: 7.2,
    days: 4,
    date: '2025-02-14T00:00:00Z',
  }];

  var r = repo.computeFromLogs(logs);
  t.assert(r.totalKm === 33, 'alt fields: totalKm=33');
  t.assert(r.totalElevation === 2100, 'alt fields: totalElevation=2100');
  t.assert(r.longestTripKm === 33, 'alt fields: longestTripKm=33');
  t.assert(r.longestTripDays === 4, 'alt fields: longestTripDays=4');
  t.assert(r.avgBaseWeight === 7.2, 'alt fields: avgBaseWeight=7.2');
  t.assert(r.activeSince === '2025-02-14T00:00:00.000Z', 'alt fields: activeSince via date');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 8 — Overnight duration via boolean flag
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 15, overnight: true, timestamp: '2025-06-01T00:00:00Z' },
    { km: 10, isOvernight: true, timestamp: '2025-06-15T00:00:00Z' },
  ];

  var r = repo.computeFromLogs(logs);
  t.assert(r.longestTripDays === 2, 'overnight flag → longestTripDays=2 (got ' + r.longestTripDays + ')');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 9 — Object.freeze immutability guard
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var r = repo.computeFromLogs([{ km: 10, timestamp: '2025-01-01T00:00:00Z' }]);
  try {
    r.tripsCount = 999;
    t.assert(r.tripsCount === 1, 'frozen: tripsCount still 1 after attempted mutation');
  } catch (_) {
    t.assert(true, 'frozen: strict-mode throw on mutation (expected)');
  }
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 10 — Trend computations
// ═══════════════════════════════════════════════════════════════════════════

(function () {
  var logs = [
    { km: 10, elevationGain: 100, baseWeight: 6.0, timestamp: '2025-01-01T00:00:00Z' },
    { km: 20, elevationGain: 200, baseWeight: 5.0, timestamp: '2025-01-02T00:00:00Z' },
    { km: 15, elevationGain: 150, baseWeight: 5.2, timestamp: '2025-01-03T00:00:00Z' },
    { km: 35, elevationGain: 350, baseWeight: 4.8, timestamp: '2025-01-04T00:00:00Z' },
  ];

  var r = repo.computeFromLogs(logs);
  t.assert(r.trendDistance === 67, 'trend distance = 67% (got ' + r.trendDistance + ')');
  t.assert(r.trendElevation === 67, 'trend elevation = 67% (got ' + r.trendElevation + ')');
  t.assert(r.trendLongest === 75, 'trend longest = 75% (got ' + r.trendLongest + ')');
  t.assert(r.trendWeight === -0.5, 'trend weight = -0.5kg (got ' + r.trendWeight + ')');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 11 — a stored trip outranks a stale cached aggregate (sync get())
// ═══════════════════════════════════════════════════════════════════════════

function fakeStorage(seed) {
  var m = Object.assign({}, seed || {});
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem: function (k, v) { m[k] = String(v); },
    removeItem: function (k) { delete m[k]; },
    dump: function () { return m; },
  };
}

var storedTrip = { km: 12, elevationGain: 400, timestamp: '2026-11-07T09:00:00Z' };

(function () {
  // Boot wrote zeros into td_user_stats; a trip was then archived into the
  // local arrays. Nothing recomputed the cache (achievements plugin off), so
  // get() used to keep answering 0 trips beside a journal holding one.
  var ls = fakeStorage({
    td_user_stats: JSON.stringify(repo.ZERO_STATS),
    mission_history_logs: JSON.stringify([storedTrip]),
  });
  globalThis.window = { localStorage: ls };

  var r = repo.get();
  t.assert(r.tripsCount === 1, 'stale cache: get() counts the stored trip (got ' + r.tripsCount + ')');
  t.assert(r.totalKm === 12, 'stale cache: get() reports its distance (got ' + r.totalKm + ')');
  t.assert(r.totalDistance === 12, 'stale cache: totalDistance alias agrees (got ' + r.totalDistance + ')');
  var cached = JSON.parse(ls.getItem('td_user_stats'));
  t.assert(cached.tripsCount === 1, 'stale cache: the cache is repaired on read');
})();

(function () {
  // A cache that knows MORE trips than this device (history synced from
  // another browser) must still win — the arrays are local truth, not the
  // only truth.
  var ls = fakeStorage({
    td_user_stats: JSON.stringify({ tripsCount: 9, totalKm: 130, level: 'Pathfinder' }),
    mission_history_logs: JSON.stringify([storedTrip]),
  });
  globalThis.window = { localStorage: ls };

  var r = repo.get();
  t.assert(r.tripsCount === 9, 'broader cache still wins (got ' + r.tripsCount + ')');
  t.assert(r.totalKm === 130, 'broader cache keeps its distance (got ' + r.totalKm + ')');
  t.assert(r.level === 'Pathfinder', 'broader cache keeps its level (got ' + r.level + ')');
})();

// ═══════════════════════════════════════════════════════════════════════════
// Group 12 — refresh() does not cache zeros over a local trip
// ═══════════════════════════════════════════════════════════════════════════

(async function () {
  var ls = fakeStorage({
    td_user_stats: JSON.stringify(repo.ZERO_STATS),
    trip_dialed_pastLogs_cache: JSON.stringify([storedTrip]),
  });
  globalThis.window = { localStorage: ls };
  globalThis.TripLogsRepository = { getAll: async function () { return []; } };

  var r = await repo.refresh();
  t.assert(r.tripsCount === 1, 'refresh: empty repo read → local trip survives (got ' + r.tripsCount + ')');
  t.assert(JSON.parse(ls.getItem('td_user_stats')).tripsCount === 1,
    'refresh: the cache holds the trip, not zeros');

  // A repo that throws (no Mongo session in the browser) is the other half of
  // the same failure — the telemetry must still read the local archive.
  ls = fakeStorage({ mission_history_logs: JSON.stringify([storedTrip]) });
  globalThis.window = { localStorage: ls };
  globalThis.TripLogsRepository = { getAll: async function () { throw new Error('no session'); } };

  var r2 = await repo.refresh();
  t.assert(r2.tripsCount === 1, 'refresh: throwing repo → local trip still reported (got ' + r2.tripsCount + ')');

  delete globalThis.TripLogsRepository;
  delete globalThis.window;

  t.done();
})();
