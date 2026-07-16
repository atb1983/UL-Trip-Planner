/**
 * RecentActivityWidget.tests.js — P2.2 PR-N — tests for the dashboard
 * Recent Activity widget (activity feed with populated + empty states).
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount populated state — activity items render in the list.
 *   3. Mount empty state — empty array → "Plan Trip" CTA wired (gated on __tripDesignerReady).
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/RecentActivityWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'RecentActivityWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-activity',
    _innerHTML: '',
    _clickHandlers: {},
    _listInnerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._listInnerHTML = ''; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const fp = 'id="' + idMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        const self = this;
        return {
          _fp: fp,
          _clickHandlers: self._clickHandlers,
          set innerHTML(v) { self._listInnerHTML = String(v); },
          get innerHTML() { return self._listInnerHTML; },
          addEventListener(type, fn) {
            if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
            self._clickHandlers[type].push(fn);
          },
        };
      }
      return null;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const activitySvc = (opts.overrides && opts.overrides.activitySvc) || null;
  const shellMode = (opts.overrides && opts.overrides.shellMode) || { set() {} };

  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    ActivityFeedService: activitySvc || null,
    globalShellMode: shellMode,
    addEventListener() {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

function minimalI18nDict() {
  return {
    'dashboard.widget.activity.title':      { en: 'Recent Activity',          es: 'Actividad Reciente' },
    'dashboard.widget.activity.meta':       { en: 'Last 7 days',               es: 'Últimos 7 días' },
    'dashboard.widget.activity.empty':      { en: 'Your activity will appear here once you log your first trip.', es: 'Tu actividad aparecerá aquí cuando registres tu primer viaje.' },
    'dashboard.widget.activity.emptyCta':   { en: '🚀 Plan Trip →',            es: '🚀 Planear Viaje →' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('RecentActivityWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'RecentActivityWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'RecentActivityWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountRecentActivityWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountRecentActivityWidget');
    t.assert(/window\.unmountRecentActivityWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountRecentActivityWidget');
    t.assert(/window\.refreshRecentActivityWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshRecentActivityWidget');
  });

  await tester.group('mount populated state: activity items render in the list', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountRecentActivityWidget(slot, {
      data: [
        { icon: '✅', name: 'Completed: Half Dome Day Hike', time: '3 weeks ago · 5.2kg · 18km', kind: 'trip' },
        { icon: '📝', name: 'Draft started: Whitney Loop (4d)', time: '2 weeks ago · auto-saved', kind: 'draft' },
        { icon: '⭐', name: 'Favourited: Enchantments TH', time: '3 weeks ago', kind: 'fav' },
        { icon: '🎒', name: 'Gear updated: Aegismax quilt', time: '4 weeks ago · weight -120g', kind: 'gear' },
      ],
    });
    t.assert(slot._innerHTML.includes('recent-activity-widget'),
      'populated template mounted');
    t.assert(slot._innerHTML.includes('Recent Activity'),
      'widget title rendered');
    t.assert(slot._innerHTML.includes('Last 7 days'),
      'widget meta rendered');
    t.assert(slot._listInnerHTML.includes('activity-item'),
      'activity items rendered');
    t.assert(slot._listInnerHTML.includes('Half Dome Day Hike'),
      'first activity name rendered');
    t.assert(slot._listInnerHTML.includes('Aegismax quilt'),
      'fourth activity name rendered');
    t.assert(slot._listInnerHTML.includes('✅'),
      'first activity icon rendered');
    t.assert(slot._listInnerHTML.includes('🎒'),
      'fourth activity icon rendered');
  });

  await tester.group('mount empty state: empty array → "Plan Trip" CTA wired + gated on __tripDesignerReady', (t) => {
    const i18n = minimalI18nDict();
    const calls = [];
    const overrides = {
      i18nDict: i18n,
      shellMode: { set: function (m) { calls.push({ kind: 'shellMode.set', arg: m }); } },
    };

    // Case A: P3.1 NOT ready → click is a no-op.
    const sbA = buildSandbox({ overrides: overrides });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    sbA.sandbox.window.__tripDesignerReady = false;
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountRecentActivityWidget(slotA, { data: [] });
    const handlersA = slotA._clickHandlers.click || [];
    for (const fn of handlersA) { fn({ type: 'click' }); }
    t.assert(calls.length === 0,
      'case A (P3.1 not ready): shellMode.set was NOT called (got ' + calls.length + ' calls)');

    // Case B: P3.1 ready → click flips mode.
    const sbB = buildSandbox({ overrides: overrides });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.__tripDesignerReady = true;
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountRecentActivityWidget(slotB, { data: [] });
    const handlersB = slotB._clickHandlers.click || [];
    for (const fn of handlersB) { fn({ type: 'click' }); }
    t.assert(calls.some(function (c) { return c.kind === 'shellMode.set' && c.arg === 'designing'; }),
      'case B (P3.1 ready): shellMode.set(`designing`) was called');
  });

  await tester.group('locale="es" renders Spanish translations', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountRecentActivityWidget(slot, {
      locale: 'es',
      data: [{ icon: '✅', name: 'Completado: Half Dome', time: 'hace 3 semanas', kind: 'trip' }],
    });
    t.assert(slot._innerHTML.includes('Actividad Reciente'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('Últimos 7 días'),
      'locale=es: widget.meta renders Spanish');
    t.assert(slot._innerHTML.indexOf('Recent Activity') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountRecentActivityWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountRecentActivityWidget(slot, { data: [{ icon: '✅', name: 'Test', time: 'now' }] });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountRecentActivityWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });