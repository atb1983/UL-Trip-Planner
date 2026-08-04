/**
 * HydrationTrackerWidget.tests.js — dashboard hydration & nutrition tracker tests.
 *
 * Coverage (6 groups):
 *   1. Source check (no imports, window attach, title updated).
 *   2. Mount renders hydration + nutrition markup.
 *   3. Mount populates hydration data-bind hooks from draft.
 *   4. Mount populates nutrition data-bind hooks from draft.
 *   5. Nutrition intensity scaling (low < mod < high).
 *   6. Unmount clears slot.
 *
 * Run:    node src/views/widgets/HydrationTrackerWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'HydrationTrackerWidget.mjs'), 'utf8');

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
    BaseWidget: {
      header: function (emoji, title) {
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + title + '</span></div>';
      },
      container: function (body, extraClass) {
        return '<div class="widget ' + (extraClass || '') + '">' + body + '</div>';
      },
    },
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
    // NOTE: deliberately NO sandbox `_esc` — the widget must define its
    // own module-scope escape helper (like every sibling widget). If it
    // ever calls `_esc` without defining it, mount throws ReferenceError
    // and the test fails, catching the bug the old fake-global masked.
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('HydrationTrackerWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountHydrationTrackerWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountHydrationTrackerWidget\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/Hydration & Nutrition/.test(mjsSrc), 'title updated to Hydration & Nutrition');
    t.assert(/function getNutritionData/.test(mjsSrc), 'getNutritionData heuristic present');
    t.assert(/function _esc/.test(mjsSrc), 'defines its own module-scope _esc escape helper');
    const escDefIdx = mjsSrc.indexOf('function _esc');
    const escUseIdx = mjsSrc.indexOf('_esc(hData.label)');
    t.assert(escDefIdx !== -1 && escUseIdx !== -1 && escDefIdx < escUseIdx, '_esc is defined before its first call site');
  });

  await tester.group('_esc escapes HTML at the output boundary', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const esc = sb.sandbox._esc;
    t.assert(typeof esc === 'function', '_esc is available in module scope');
    t.assert(esc('<b>"x" & y</b>') === '&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;', '_esc escapes <, >, &, and "');
    t.assert(esc(null) === '', '_esc null-safe');
    t.assert(esc(undefined) === '', '_esc undefined-safe');
  });

  await tester.group('mount renders hydration + nutrition markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    t.assert(slot._innerHTML.indexOf('hydration-tracker-widget') !== -1, 'renders tracker widget');
    t.assert(slot._innerHTML.indexOf('Hydration & Nutrition') !== -1, 'renders new title');
    t.assert(slot._innerHTML.indexOf('ht-nut-head') !== -1, 'renders nutrition section head');
    t.assert(slot._innerHTML.indexOf('ht-cals') !== -1, 'renders calories hook');
    t.assert(slot._innerHTML.indexOf('ht-food') !== -1, 'renders food-weight hook');
    t.assert(slot._innerHTML.indexOf('ht-protein') !== -1, 'renders protein hook');
  });

  await tester.group('mount renders hydration values from draft intensity', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"high","activity":"Hiking"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    // high + Hiking + crew defaults to 'Solo' → (5.5 + 0.5) × 0.85 = 5.1 L/day,
    // rate ≈ 0.42–0.43 L/hr (5.1/12 floats to 0.4249… → toFixed(2) is
    // locale-independent for the value but float-sensitive, so match the
    // pattern, not the exact digits), 10 tabs
    t.assert(/data-bind="ht-amt">5\.1</.test(slot._innerHTML), 'water amount rendered (5.1 L)');
    t.assert(/data-bind="ht-rate">0\.4\d L\/hr</.test(slot._innerHTML), 'rate includes units (~0.4x L/hr)');
    t.assert(/data-bind="ht-lytes">10 tabs</.test(slot._innerHTML), 'electrolytes includes unit (10 tabs)');
  });

  await tester.group('mount renders nutrition values from draft intensity', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"high","activity":"Hiking","crew":"Solo"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    // high + Hiking + Solo → (3600 + 400) × 0.9 = 3600 kcal, 0.9 kg, 135 g protein.
    // toLocaleString() is locale-sensitive (e.g. "3,600" en / "3.600" es) —
    // match the digit pattern agnostically and normalize separators.
    const cals = /data-bind="ht-cals">([\d.,]+) kcal</.exec(slot._innerHTML);
    const calsNum = cals ? parseInt(String(cals[1]).replace(/[,.]/g, ''), 10) : 0;
    t.assert(calsNum === 3600, 'calories rendered (3600 kcal)');
    t.assert(/data-bind="ht-food">0\.9 kg</.test(slot._innerHTML), 'food weight rendered (0.9 kg)');
    t.assert(/data-bind="ht-protein">135 g</.test(slot._innerHTML), 'protein rendered (135 g)');
  });

  await tester.group('nutrition intensity scaling (low < mod < high)', (t) => {
    const run = (draft) => {
      const sb = buildSandbox({});
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
      const m = /data-bind="ht-cals">([\d.,]+) kcal</.exec(slot._innerHTML);
      return m ? parseInt(String(m[1]).replace(/[,.]/g, ''), 10) || 0 : 0;
    };
    const low = run({ intensity: 'low' });
    const mod = run({ intensity: 'mod' });
    const high = run({ intensity: 'high' });
    t.assert(low > 0 && low < mod, `low (${low}) < mod (${mod})`);
    t.assert(mod < high, `mod (${mod}) < high (${high})`);
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountHydrationTrackerWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
