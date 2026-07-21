/**
 * AchievementsWidget.tests.js — tests for the dashboard Achievements widget.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount with badges + stats shows conic donut, nearest unlock, badge strip.
 *   3. Mount with no data (empty fallback) shows empty state.
 *   4. Mount with all badges earned shows no nearest unlock.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/AchievementsWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(function () {
      this.passed += t.passed; this.failed += t.failed;
      this.failures = this.failures.concat(t.failures);
    }.bind(this));
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  \u2717 ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(function (f) { console.log('  - ' + f); });
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

var WIDGET_DIR = path.join(__dirname);
var mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'AchievementsWidget.mjs'), 'utf8');

function buildMockSlot() {
  var slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener: function () {},
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  var locale = opts.locale || 'en';

  var win = {
    localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
    navigator: { language: locale + '-XX' },
    addEventListener: function () {},
    console: console,
  };

  // Minimal AchievementRepository stub
  win.AchievementRepository = {
    BADGE_RULES: [
      { id: 'first_trip',       emoji: '\uD83E\uDD7E' },
      { id: 'ten_trips',        emoji: '\uD83D\uDD1F' },
      { id: 'hundred_km',       emoji: '\uD83D\uDCAF' },
      { id: 'ul_pioneer',        emoji: '\u26A1' },
      { id: 'pathfinder',       emoji: '\uD83E\uDDED' },
      { id: 'multi_day',        emoji: '\uD83C\uDF19' },
      { id: 'storm_watcher',    emoji: '\u26C8\uFE0F' },
      { id: 'pioneer',          emoji: '\uD83C\uDFC6' },
      { id: 'five_hundred_km',  emoji: '\uD83D\uDC51' },
      { id: 'summit_master',    emoji: '\u26F0\uFE0F' },
      { id: 'year_round',       emoji: '\uD83D\uDCC5' },
      { id: 'legend',           emoji: '\uD83D\uDC51' }
    ],
    getAll: function () { return []; }
  };

  // Minimal UserStatsRepository stub
  win.UserStatsRepository = {
    get: function () { return { tripsCount: 0, totalDistance: 0, totalElevation: 0, level: 'Scout' }; }
  };

  if (opts.badgeOverrides) {
    win.AchievementRepository.getAll = function () { return opts.badgeOverrides; };
  }
  if (opts.statsOverrides) {
    win.UserStatsRepository.get = function () { return opts.statsOverrides; };
  }

  var sb = {
    console: console,
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: setInterval, clearInterval: clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

// Build test badges — some earned, some not
function mixedBadges() {
  return [
    { id: 'first_trip',       name: 'First Steps',    emoji: '\uD83E\uDD7E', desc: '...', earned: true,  earnedAt: '2025-01-10T00:00:00Z' },
    { id: 'ten_trips',        name: 'Ten Trips',       emoji: '\uD83D\uDD1F', desc: '...', earned: false, earnedAt: null },
    { id: 'hundred_km',       name: 'Century Club',    emoji: '\uD83D\uDCAF', desc: '...', earned: true,  earnedAt: '2025-03-05T00:00:00Z' },
    { id: 'ul_pioneer',       name: 'UL Pioneer',      emoji: '\u26A1',        desc: '...', earned: false, earnedAt: null },
    { id: 'pathfinder',       name: 'Pathfinder',      emoji: '\uD83E\uDDED', desc: '...', earned: true,  earnedAt: '2025-02-15T00:00:00Z' },
    { id: 'multi_day',        name: 'Multi-Day',       emoji: '\uD83C\uDF19', desc: '...', earned: false, earnedAt: null },
    { id: 'storm_watcher',    name: 'Storm Watcher',   emoji: '\u26C8\uFE0F', desc: '...', earned: true,  earnedAt: '2025-04-20T00:00:00Z' },
    { id: 'pioneer',          name: 'Pioneer',         emoji: '\uD83C\uDFC6', desc: '...', earned: false, earnedAt: null },
    { id: 'five_hundred_km',  name: '500km Thru-Hiker',emoji: '\uD83D\uDC51', desc: '...', earned: false, earnedAt: null },
    { id: 'summit_master',    name: 'Summit Master',   emoji: '\u26F0\uFE0F', desc: '...', earned: true,  earnedAt: '2025-05-30T00:00:00Z' },
    { id: 'year_round',       name: 'Year-Round Hiker',emoji: '\uD83D\uDCC5', desc: '...', earned: false, earnedAt: null },
    { id: 'legend',           name: 'Legend',          emoji: '\uD83D\uDC51', desc: '...', earned: false, earnedAt: null }
  ];
}

function activeStats() {
  return { tripsCount: 7, totalDistance: 180, totalElevation: 3200, level: 'Pathfinder' };
}

async function runTests() {
  var tester = new SimpleTester();

  await tester.group('AchievementsWidget.mjs: static source check (no ESM, window-attached)', function (t) {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'AchievementsWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'AchievementsWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountAchievementsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountAchievementsWidget');
    t.assert(/window\.unmountAchievementsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountAchievementsWidget');
    t.assert(/window\.refreshAchievementsWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshAchievementsWidget');
  });

  await tester.group('mount with badges + stats shows conic donut, nearest unlock, badge strip', function (t) {
    var sb = buildSandbox({
      badgeOverrides: mixedBadges(),
      statsOverrides: activeStats()
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    var slot = buildMockSlot();
    sb.sandbox.window.mountAchievementsWidget(slot);
    t.assert(slot._innerHTML.indexOf('achievements-widget') !== -1,
      'populated template mounted');
    t.assert(slot._innerHTML.indexOf('5/12') !== -1,
      'shows earnedCount / totalCount (5/12)');
    t.assert(slot._innerHTML.indexOf('42%') !== -1,
      'shows conic donut percentage (5/12 = 42%)');
    t.assert(slot._innerHTML.indexOf('Next Achievement') !== -1,
      'shows nearest unlock section');
    t.assert(slot._innerHTML.indexOf('more trips') !== -1,
      'nearest unlock mentions remaining trips');
    t.assert(slot._innerHTML.indexOf('Pathfinder') !== -1,
      'nearest unlock mentions Pathfinder badge name');
    t.assert(slot._innerHTML.indexOf('🔒') !== -1,
      'locked badges show lock emoji');
  });

  await tester.group('mount with no data (empty fallback) shows empty state', function (t) {
    var sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    var slot = buildMockSlot();
    sb.sandbox.window.mountAchievementsWidget(slot);
    t.assert(slot._innerHTML.indexOf('achievements-widget') !== -1,
      'template mounted even with no data');
    t.assert(slot._innerHTML.indexOf('Log your first trip') !== -1,
      'empty state shows CTA text');
    t.assert(slot._innerHTML.indexOf('0/12') !== -1,
      'shows 0/12 for empty badges');
    t.assert(slot._innerHTML.indexOf('0%') !== -1,
      'conic donut shows 0%');
  });

  await tester.group('mount with all badges earned shows no nearest unlock', function (t) {
    var allEarned = mixedBadges().map(function (b) {
      var nb = { id: b.id, name: b.name, emoji: b.emoji, desc: b.desc, earned: true, earnedAt: b.earnedAt || '2025-06-01T00:00:00Z' };
      return nb;
    });
    var sb = buildSandbox({
      badgeOverrides: allEarned,
      statsOverrides: { tripsCount: 30, totalDistance: 600, totalElevation: 8000, level: 'Legend' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    var slot = buildMockSlot();
    sb.sandbox.window.mountAchievementsWidget(slot);
    t.assert(slot._innerHTML.indexOf('12/12') !== -1,
      'shows 12/12 for all earned');
    t.assert(slot._innerHTML.indexOf('100%') !== -1,
      'conic donut shows 100%');
    t.assert(slot._innerHTML.indexOf('Next Achievement') === -1,
      'no nearest unlock when all badges earned');
    t.assert(slot._innerHTML.indexOf('Log your first trip') === -1,
      'no empty state when all badges earned');
  });

  await tester.group('unmountAchievementsWidget clears the slot', function (t) {
    var sb = buildSandbox({
      badgeOverrides: mixedBadges(),
      statsOverrides: activeStats()
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    var slot = buildMockSlot();
    sb.sandbox.window.mountAchievementsWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountAchievementsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
