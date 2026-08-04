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
    _nodes: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._nodes = {}; },
    querySelector: function (selector) {
      if (selector === '#aw-styles') return null;
      if (selector === '.sp-view-all-btn' && this._innerHTML.indexOf('sp-view-all-btn') !== -1) {
        return this._nodes[selector] || (this._nodes[selector] = { addEventListener: function () {} });
      }
      return null;
    },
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
    i18nDict: {
      'stats.panel.next.achievement': { en: 'Next Achievement', es: 'Próximo logro' },
      'stats.panel.overall.progress': { en: 'Overall Progress', es: 'Progreso general' },
      'stats.panel.badges.earned': { en: 'badges earned', es: 'insignias obtenidas' },
      'stats.panel.view.all': { en: 'View all achievements', es: 'Ver todos los logros' },
      'stats.panel.log.first': { en: 'Log your first trip to start earning badges.', es: 'Registra tu primer viaje para empezar a ganar insignias.' },
      'stats.panel.complete': { en: 'complete', es: 'completado' },
      'stats.panel.progress.earnedAria': { en: '{percent}% achievements earned', es: '{percent}% de logros obtenidos' },
      'stats.panel.progress.nextAria': { en: '{percent}% progress', es: '{percent}% de progreso' },
      'stats.panel.all.achievements': { en: 'All achievements earned', es: 'Todos los logros obtenidos' }
    },
    BaseWidget: {
      header: function (emoji, title, meta, opts) {
        opts = opts || {};
        return '<div class="w-h" id="' + (opts.titleId || '') + '"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + title + '</span>' + (opts.metaHtml || '') + '</div>';
      },
      container: function (body, extraClass, opts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '" role="region"' +
          (opts && opts.labelledBy ? ' aria-labelledby="' + opts.labelledBy + '"' : '') + '>' + body + '</div>';
      }
    },
    WidgetRegistry: { register: function () {} }
  };

  // Canonical repository-shaped fixture: production always returns all 18
  // enriched rows, including metadata and progress thresholds.
  var canonicalIds = [
    'century_single', 'elevation_beast', 'first_trip', 'five_hundred_km',
    'gear_minimalist', 'hundred_km', 'multi_day', 'night_owl',
    'pathfinder', 'pioneer', 'social_butterfly', 'storm_watcher',
    'summit_master', 'ten_trips', 'ul_pioneer', 'weather_warrior',
    'year_round', 'legend'
  ];
  var canonicalThresholds = {
    first_trip: { type: 'trips', target: 1 }, pathfinder: { type: 'trips', target: 5 },
    ten_trips: { type: 'trips', target: 10 }, pioneer: { type: 'trips', target: 25 },
    hundred_km: { type: 'km', target: 100 }, five_hundred_km: { type: 'km', target: 500 }
  };
  var canonicalDefinitions = canonicalIds.map(function (id) {
    return { id: id, name: id, emoji: '🏆', desc: id + ' description', cat: 'milestone',
      threshold: canonicalThresholds[id] || null, earned: false, earnedAt: null };
  });
  win.AchievementRepository = {
    BADGE_RULES: canonicalDefinitions,
    BADGE_METADATA: {},
    BADGE_THRESHOLDS: canonicalThresholds,
    getDefinitions: function () { return canonicalDefinitions.map(function (b) { return Object.assign({}, b); }); },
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
    document: {
      head: { appendChild: function () {} },
      createElement: function () { return { textContent: '', id: '' }; },
    },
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
    { id: 'ten_trips',        name: 'Ten Trips',       emoji: '\uD83D\uDD1F', desc: '...', threshold: { type: 'trips', target: 10 }, earned: false, earnedAt: null },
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
    t.assert(slot._innerHTML.indexOf('5 / 12') !== -1,
      'shows earnedCount / totalCount (5 / 12)');
    t.assert(slot._innerHTML.indexOf('42%') !== -1,
      'shows visual progress percentage (5/12 = 42%)');
    t.assert(slot._innerHTML.indexOf('role="progressbar"') !== -1 && slot._innerHTML.indexOf('aria-label="42% achievements earned"') !== -1,
      'progress ring exposes a localized accessible progressbar');
    t.assert(slot._innerHTML.indexOf('aw-next') !== -1,
      'shows the compact next-unlock surface');
    t.assert(slot._innerHTML.indexOf('aw-next-fill') !== -1,
      'next unlock uses a visual progress fill');
    t.assert(slot._innerHTML.indexOf('role="group"') !== -1 && slot._innerHTML.indexOf('role="progressbar" aria-valuenow="70"') !== -1,
      'next unlock exposes semantic group and progress values');
    t.assert(slot._innerHTML.indexOf('@keyframes awRingIn') !== -1 && slot._innerHTML.indexOf('prefers-reduced-motion:reduce') !== -1,
      'visual animation includes a reduced-motion fallback');
    t.assert(slot._innerHTML.indexOf('aw-badge-slot') === -1,
      'compact widget omits the detailed badge grid');
    t.assert(slot._innerHTML.indexOf('sp-view-all-btn') !== -1,
      'provides a route to the full achievements view');
  });

  await tester.group('mount with no data (empty fallback) shows empty state', function (t) {
    var sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    var slot = buildMockSlot();
    sb.sandbox.window.mountAchievementsWidget(slot);
    t.assert(slot._innerHTML.indexOf('achievements-widget') !== -1,
      'template mounted even with no data');
    t.assert(slot._innerHTML.indexOf('Log your first trip') !== -1,
      'empty state shows a concise next-step prompt');
    t.assert(slot._innerHTML.indexOf('0 / 18') !== -1,
      'shows 0 / 18 for the default achievement catalogue');
    t.assert(slot._innerHTML.indexOf('0%') !== -1,
      'visual progress ring shows 0%');
  });

  await tester.group('mount tolerates malformed badges and negative stats', function (t) {
    var sb = buildSandbox({
      badgeOverrides: [null, { id: 'first_trip', earned: false }, 'invalid'],
      statsOverrides: { tripsCount: -4, totalDistance: 'not-a-number', level: 'Scout' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    var slot = buildMockSlot();
    sb.sandbox.window.mountAchievementsWidget(slot);
    t.assert(slot._innerHTML.indexOf('achievements-widget') !== -1,
      'malformed repository data still mounts the widget');
    t.assert(slot._innerHTML.indexOf('0 / 1') !== -1 && slot._innerHTML.indexOf('0%') !== -1,
      'invalid progress inputs are normalized to zero');
    t.assert(slot._innerHTML.indexOf('aria-valuenow="0"') !== -1,
      'normalized progress is exposed accessibly');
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
    t.assert(slot._innerHTML.indexOf('12 / 12') !== -1,
      'shows 12 / 12 for all earned');
    t.assert(slot._innerHTML.indexOf('100%') !== -1,
      'conic donut shows 100%');
    t.assert(slot._innerHTML.indexOf('aw-next--empty') !== -1 && slot._innerHTML.indexOf('role="status"') !== -1,
      'all-earned state uses an announced compact completion surface');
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
