/**
 * SkylineFullWidget.tests.js — Extended Skyline inspector panel tests.
 *
 * Audit fix (docs/skyline-panel-ux-audit.md — C3 / P0): the surface was a
 * decorative stub with fake data. These tests pin the bound rendering:
 *   1. Source contract — mount/unmount attached, registry registered, no new
 *      window globals beyond the baselined bridges.
 *   2. A provided sky payload binds real sunrise/sunset/golden/moon times.
 *   3. Viewing condition reflects moon illumination (new moon → Excellent).
 *   4. No service / no payload collapses to a CTA (no fake event cards).
 *   5. `es` locale routes through the shared _sharedPanel t() resolver.
 *
 * Run:    node src/views/widgets/SkylineFullWidget.tests.js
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

// Strip the ESM import — the widget resolves SkyDataService in the shell;
// tests inject a payload directly via props.sky (or exercise the CTA collapse).
function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+.*$/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'SkylineFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _rawByKey: {},
    set innerHTML(v) { this._innerHTML = String(v); this._rawByKey = {}; },
    get innerHTML() { return this._innerHTML; },
    querySelector(sel) {
      const bindMatch = /^\[data-bind="([^"]+)"\]$/.exec(sel);
      if (bindMatch) {
        if (this._innerHTML.indexOf('data-bind="' + bindMatch[1] + '"') === -1) return null;
        const self = this;
        return {
          set textContent(v) { self._rawByKey[bindMatch[1]] = String(v); },
          get textContent() { return self._rawByKey[bindMatch[1]] || ''; },
        };
      }
      if (sel === '#at-insp-skyline-events-list') {
        const self = this;
        return {
          set innerHTML(v) { self._rawByKey['events'] = String(v); },
          get innerHTML() { return self._rawByKey['events'] || ''; },
        };
      }
      return null;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    console: console,
    WidgetRegistry: { register: function () {} },
    // _sharedPanel t() resolver — used by the widget's _t() for i18n.
    _sharedPanel: {
      t: function (k, fb) {
        const dict = opts.i18nDict || {};
        const locale = opts.locale || 'en';
        const entry = dict[k];
        return (entry && entry[locale]) || (entry && entry.en) || (fb != null ? fb : k);
      },
    },
    localStorage: {
      getItem: function (k) { return k === 'td_locale' ? (opts.locale || 'en') : null; },
      setItem: function () {}, removeItem: function () {},
    },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

function fakeSky(overrides) {
  return Object.assign({
    sunrise: '6:12 AM', sunset: '8:34 PM', goldenHour: '7:30 PM',
    moonPhase: 'Full Moon', moonIllum: 96, daylightHrs: '14h 22m',
    dawn: '5:30 AM', dusk: '9:10 PM', solarNoon: '1:23 PM',
    moonrise: '9:45 PM', moonset: '7:10 AM', moonEmoji: '🌕',
    stargazingQuality: 18, stargazingLabel: 'Poor', stargazingColor: '#ef4444',
    hasHome: true, homeName: 'Boulder', lat: 40.0, lon: -105.0
  }, overrides || {});
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SkylineFullWidget.mjs: static source contract', (t) => {
    t.assert(/window\.mountSkylineFull\s*=/.test(mjsSrc), 'mount attached to window.mountSkylineFull');
    t.assert(/window\.unmountSkylineFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('SkylineFull'/.test(mjsSrc), 'WidgetRegistry.register called');
    t.assert(/SkyDataService/.test(mjsSrc), 'consumes SkyDataService (single source of truth)');
    // No inline onclick handlers (audit boundary — all actions delegated).
    t.assert(!/onclick=/.test(mjsSrc), 'no inline onclick handlers');
  });

  await tester.group('mount binds real sky payload (no fake data)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const sky = fakeSky();
    sb.sandbox.window.mountSkylineFull(slot, { sky: sky });
    t.assert(slot._rawByKey['at-insp-skyline-rise'] === '6:12 AM', 'sunrise bound');
    t.assert(slot._rawByKey['at-insp-skyline-set'] === '8:34 PM', 'sunset bound');
    t.assert(slot._rawByKey['at-insp-skyline-golden'] === '7:30 PM', 'golden hour bound');
    t.assert(slot._rawByKey['at-insp-skyline-moonrise'] === '9:45 PM', 'moonrise bound');
    t.assert(slot._rawByKey['at-insp-skyline-moonset'] === '7:10 AM', 'moonset bound');
    const events = slot._rawByKey['events'] || '';
    t.assert(events.indexOf('Sunrise') !== -1 && events.indexOf('Sunset') !== -1, 'events built from real payload');
    t.assert(events.indexOf('Crescent Moon') === -1, 'no fake event cards');
  });

  await tester.group('viewing condition reflects moon illumination', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // New moon (dark) → Excellent.
    let slot = buildMockSlot();
    sb.sandbox.window.mountSkylineFull(slot, { sky: fakeSky({ moonPhase: 'New Moon', moonIllum: 4 }) });
    t.assert(/Excellent/.test(slot._rawByKey['at-insp-skyline-cond'] || ''),
      'new moon → Excellent stargazing condition (got: ' + slot._rawByKey['at-insp-skyline-cond'] + ')');
    // Full moon → Reduced.
    slot = buildMockSlot();
    sb.sandbox.window.mountSkylineFull(slot, { sky: fakeSky({ moonPhase: 'Full Moon', moonIllum: 96 }) });
    t.assert(/Reduced/.test(slot._rawByKey['at-insp-skyline-cond'] || ''),
      'full moon → Reduced viewing condition (got: ' + slot._rawByKey['at-insp-skyline-cond'] + ')');
    // No stargazing window on a bright moon.
    t.assert((slot._rawByKey['events'] || '').indexOf('Stargazing Window') === -1,
      'bright moon → no stargazing window event');
  });

  await tester.group('no service / no payload collapses to CTA (no fake data)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // No props.sky, no SkyDataService on window → collapse path.
    sb.sandbox.window.mountSkylineFull(slot, {});
    t.assert(slot._innerHTML.indexOf('Open the Skytime panel') !== -1,
      'collapsed CTA rendered instead of fake data');
    t.assert(slot._innerHTML.indexOf('at-insp-skyline-events-list') === -1,
      'no fake events container rendered in collapse path');
  });

  await tester.group('es locale routes through _sharedPanel t()', (t) => {
    const dict = {
      'widget.skyfull.title': { en: 'Sky Timeline', es: 'Línea de Tiempo Celeste' },
      'panel.sky.sunrise': { en: 'Sunrise', es: 'Amanecer' },
    };
    const sb = buildSandbox({ locale: 'es', i18nDict: dict });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSkylineFull(slot, { sky: fakeSky() });
    t.assert(slot._innerHTML.indexOf('Línea de Tiempo Celeste') !== -1,
      'es: title resolves via _sharedPanel');
    t.assert(slot._innerHTML.indexOf('Sky Timeline') === -1,
      'es: no English title leak');
    t.assert(/Amanecer/.test(slot._innerHTML), 'es: Sunrise label localized');
  });

  const ok = tester.report();
  process.exitCode = ok ? 0 : 1;
}

runTests();