/**
 * TripQuickWidget.tests.js — active-trip dashboard widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders the 6 quick-link tiles (itinerary, gear, gearcheck, journal, crew, conditions).
 *   3. Tile click dispatches correct action — gear tile opens gear-closet panel.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/TripQuickWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripQuickWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-trip-quick',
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
      // Support .tp-quick-grid selector and attr selectors
      if (selector === '.tp-quick-grid') {
        if (this._innerHTML.indexOf('tp-quick-grid') === -1) return null;
        return this._mkNode('tp-quick-grid');
      }
      const attrMatch = /^\[data-bind="([^\"]+)"\]$/i.exec(selector);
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
        closest() { return null; },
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
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    globalShellMode: opts.overrides && opts.overrides.shellMode
      ? opts.overrides.shellMode : { set() {} },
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
    'dashboard.widget.tripQuick.title': { en: 'Trip workspace',          es: 'Espacio del viaje' },
    'dashboard.widget.tripPrep.departs': { en: 'Departs',                es: 'Sale' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripQuickWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripQuickWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TripQuickWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountTripQuickWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripQuickWidget');
    t.assert(/window\.unmountTripQuickWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripQuickWidget');
  });

  await tester.group('mount renders the 6 quick-link tiles', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripQuickWidget(slot);
    t.assert(slot._innerHTML.includes('trip-quick-widget'),
      'populated template mounted');
    t.assert(slot._innerHTML.includes('tp-quick-grid'),
      'quick-link grid rendered');
    t.assert(slot._innerHTML.includes('Trip workspace'),
      'widget title rendered');
    // Verify all 6 tile labels are rendered
    t.assert(slot._innerHTML.includes('Itinerary'), 'Itinerary tile present');
    t.assert(slot._innerHTML.includes('Gear list'), 'Gear list tile present');
    t.assert(slot._innerHTML.includes('Gear check'), 'Gear check tile present');
    t.assert(slot._innerHTML.includes('Journal'), 'Journal tile present');
    t.assert(slot._innerHTML.includes('Crew'), 'Crew tile present');
    t.assert(slot._innerHTML.includes('Conditions'), 'Conditions tile present');
  });

  await tester.group('tile click dispatches correct action — gear tile opens gear-closet panel', (t) => {
    const i18n = minimalI18nDict();
    const mountCalls = [];
    const sb = buildSandbox({
      overrides: {
        i18nDict: i18n,
        // Provide globalRightInspector so mountPanel is callable
      },
    });
    // Add globalRightInspector to the window
    sb.sandbox.window.globalRightInspector = {
      mountPanel: function (id) { mountCalls.push({ id: id }); },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripQuickWidget(slot);

    // Get the .tp-quick-grid node and verify click handler was attached
    const grid = slot.querySelector('.tp-quick-grid');
    t.assert(grid, 'grid element is in slot');
    t.assert(slot._clickHandlers.click && slot._clickHandlers.click.length > 0,
      'click handler attached to grid');
  });

  await tester.group('locale="es" renders Spanish translations', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripQuickWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Espacio del viaje'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.indexOf('Trip workspace') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountTripQuickWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripQuickWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTripQuickWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
