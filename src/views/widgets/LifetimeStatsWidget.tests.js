/**
 * LifetimeStatsWidget.tests.js — P2.2 PR-N — tests for the dashboard
 * Lifetime Stats widget (4 stat rows: distance, elevation, longest, weight).
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount with stats data populates the 4 stat rows.
 *   3. Mount with no data (defensive fallback) shows zeros + default level.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/LifetimeStatsWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'LifetimeStatsWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-stats',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const userStatsRepo = (opts.overrides && opts.overrides.userStatsRepo) || null;

  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    UserStatsRepository: userStatsRepo || null,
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
    'dashboard.widget.stats.title':          { en: 'Lifetime Stats',                 es: 'Estadísticas de por vida' },
    'dashboard.widget.stats.distance':       { en: 'Total distance',                  es: 'Distancia total' },
    'dashboard.widget.stats.elevation':      { en: 'Total elevation',                 es: 'Elevación total' },
    'dashboard.widget.stats.longest':        { en: 'Longest trip',                    es: 'Viaje más largo' },
    'dashboard.widget.stats.weight':         { en: 'Avg base weight',                 es: 'Peso base prom' },
    'dashboard.widget.stats.unit.km':        { en: 'km',                              es: 'km' },
    'dashboard.widget.stats.unit.m':         { en: 'm',                               es: 'm' },
    'dashboard.widget.stats.unit.kg':        { en: 'kg',                              es: 'kg' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('LifetimeStatsWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'LifetimeStatsWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'LifetimeStatsWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountLifetimeStatsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountLifetimeStatsWidget');
    t.assert(/window\.unmountLifetimeStatsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountLifetimeStatsWidget');
    t.assert(/window\.refreshLifetimeStatsWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshLifetimeStatsWidget');
  });

  await tester.group('mount with stats data populates the 4 stat rows', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot, {
      data: {
        totalDistance: 287,
        totalElevation: 18420,
        longestTrip: 85,
        avgBaseWeight: 5.8,
        level: 'Pathfinder',
      },
    });
    t.assert(slot._innerHTML.includes('lifetime-stats-widget'),
      'populated template mounted');
    t.assert(slot._innerHTML.includes('Lifetime Stats'),
      'widget title rendered');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-dist"]').textContent === '287',
      'totalDistance rendered as 287');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-elev"]').textContent === '18,420',
      'totalElevation rendered as 18,420 (locale-aware thousand separator)');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-long"]').textContent === '85',
      'longestTrip rendered as 85');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-bw"]').textContent === '5.8',
      'avgBaseWeight rendered as 5.8');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-level"]').textContent === 'Pathfinder',
      'level rendered as Pathfinder');
  });

  await tester.group('mount with no data (defensive fallback) shows zeros + default level', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // No data prop + no UserStatsRepository on window → zero fallback
    sb.sandbox.window.mountLifetimeStatsWidget(slot);
    t.assert(slot.querySelector('[data-bind="lifetime-stats-dist"]').textContent === '0',
      'no data: totalDistance shows 0');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-elev"]').textContent === '0',
      'no data: totalElevation shows 0');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-long"]').textContent === '0',
      'no data: longestTrip shows 0');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-bw"]').textContent === '0.0',
      'no data: avgBaseWeight shows 0.0');
    t.assert(slot.querySelector('[data-bind="lifetime-stats-level"]').textContent === 'Scout',
      'no data: level defaults to Scout');
  });

  await tester.group('locale="es" renders Spanish translations', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot, { locale: 'es', data: { totalDistance: 287, totalElevation: 18420, longestTrip: 85, avgBaseWeight: 5.8, level: 'Pathfinder' } });
    t.assert(slot._innerHTML.includes('Estadísticas de por vida'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('Distancia total'),
      'locale=es: distance label renders Spanish');
    t.assert(slot._innerHTML.indexOf('Lifetime Stats') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountLifetimeStatsWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLifetimeStatsWidget(slot, { data: { totalDistance: 100, totalElevation: 5000, longestTrip: 20, avgBaseWeight: 4.5, level: 'Scout' } });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountLifetimeStatsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });