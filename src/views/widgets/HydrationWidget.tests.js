/**
 * HydrationWidget.tests.js — Hydration overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks from draft.
 *   4. Unmount clears slot.
 *   5. Intensity-based computation.
 *
 * Run:    node src/views/widgets/HydrationWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'HydrationWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        setAttribute() {},
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: locale + '-XX' },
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

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('HydrationWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountHydrationWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountHydrationWidget\s*=/.test(mjsSrc), 'unmount attached');
    // User request (bug fix): the Open hydration plan button must open the
    // FULL hydration widget in the modal right panel via the canonical
    // globalOpenWidgetFullPanel('Hydration') route — the old
    // globalShowPanel('hydration') resolved NOWHERE (not a registered
    // panel / AT side-panel), so the tap was a silent no-op.
    t.assert(mjsSrc.indexOf("globalOpenWidgetFullPanel('Hydration')") !== -1,
      'expand button uses the canonical globalOpenWidgetFullPanel(\'Hydration\') route');
    t.assert(!/globalShowPanel\('hydration'\);/.test(mjsSrc),
      'the dead globalShowPanel(\'hydration\') route is gone from the code');
  });

  await tester.group('mount renders hydration card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationWidget(slot);
    t.assert(slot._innerHTML.indexOf('ov-hydration-card') !== -1, 'renders hydration card');
    t.assert(slot._innerHTML.indexOf('Hydration') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-hydro-meta') !== -1, 'renders meta grid');
  });

  await tester.group('card tap opens the FULL hydration widget in the modal right panel', (t) => {
    // User request (bug fix): tapping the hydration card must open the
    // FULL widget in the modal right panel — same card-tap contract as the
    // Score/Insights/Forecast widgets. The whole card is tappable
    // (non-interactive areas only), and the expand button stays wired.
    const opened = [];
    const win = {
      localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
      navigator: { language: 'en-US' },
      addEventListener() {},
      console: console,
      globalOpenWidgetFullPanel: function (name) { opened.push(name); return true; },
    };
    const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
    vm.createContext(sb);
    vm.runInContext(stripEsm(mjsSrc), sb);

    const listeners = {};
    const slot = {
      _innerHTML: '',
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = String(v); },
      addEventListener: function (type, fn) { listeners[type] = fn; },
      removeEventListener: function (type) { delete listeners[type]; },
      querySelector() { return null; },
    };
    win.mountHydrationWidget(slot);
    t.assert(typeof listeners.click === 'function', 'card tap handler wired on the slot');

    // Non-interactive target → opens the full panel.
    listeners.click({ target: { closest: function () { return null; } }, stopPropagation: function () {} });
    t.assert(opened.length === 1 && opened[0] === 'Hydration',
      'card-background tap opens globalOpenWidgetFullPanel(\'Hydration\')');

    // Interactive target (e.g. the expand button / ⋯ trigger) → ignored.
    listeners.click({ target: { closest: function (sel) { return sel === 'button, input, a, select, textarea, .wam-trigger, [role="button"]' ? {} : null; } } });
    t.assert(opened.length === 1, 'interactive-element tap does NOT open the full panel');

    // Unmount cleans up the handler.
    win.unmountHydrationWidget(slot);
    t.assert(typeof listeners.click === 'undefined', 'unmount removes the card-tap handler');
  });

  await tester.group('mount populates data from draft intensity', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"high","activity":"Hiking"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-hydro-amt"'] != null, 'water amount rendered');
    t.assert(slot._textByFingerprint['data-bind="ov-hydro-rate"'] && slot._textByFingerprint['data-bind="ov-hydro-rate"'].indexOf('L/hr') !== -1,
      'rate includes units');
    t.assert(slot._textByFingerprint['data-bind="ov-hydro-lytes"'] && slot._textByFingerprint['data-bind="ov-hydro-lytes"'].indexOf('tabs') !== -1,
      'electrolytes includes unit');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountHydrationWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
