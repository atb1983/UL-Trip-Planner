/**
 * TripHistoryWidget.tests.js — D.11 PR-N — tests for the dashboard
 * Trip History widget (unified history of trips, drafts, events).
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount populated state — items render as list rows.
 *   3. Mount empty state — no items → "Plan a trip" CTA wired.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/TripHistoryWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripHistoryWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-history',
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
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const fp = 'id="' + idMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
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
        set innerHTML(v) { self._textByFingerprint[fp + ':inner'] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp + ':inner'] || ''; },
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
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    globalShellMode: opts.overrides && opts.overrides.shellMode ? opts.overrides.shellMode : { set() {} },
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
    'dashboard.widget.tripHistory.title':   { en: 'Trip History',             es: 'Historial de Viajes' },
    'dashboard.widget.tripHistory.meta':    { en: 'Recent activity',           es: 'Actividad reciente' },
    'dashboard.widget.tripHistory.empty':   { en: 'Your timeline will appear here.', es: 'Tu línea de tiempo aparecerá aquí.' },
    'dashboard.widget.tripHistory.emptyCta': { en: '🚀 Plan a trip →',          es: '🚀 Planear un viaje →' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripHistoryWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripHistoryWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TripHistoryWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountTripHistoryWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripHistoryWidget');
    t.assert(/window\.unmountTripHistoryWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripHistoryWidget');
    t.assert(/window\.refreshTripHistoryWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshTripHistoryWidget');
  });

  await tester.group('mount populated state: items render as list rows', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripHistoryWidget(slot, {
      items: [
        { icon: '🥾', name: 'Hiking · Mt. Whitney', meta: '35 km', time: '2 days ago', kind: 'trip' },
        { icon: '📝', name: 'Draft: Yosemite', meta: '', time: 'Today', kind: 'draft' },
      ],
    });
    t.assert(slot._innerHTML.includes('trip-history-widget'),
      'populated template mounted');
    t.assert(slot._innerHTML.includes('Trip History'),
      'widget title rendered');
    var listNode = slot.querySelector('#trip-history-list');
    t.assert(listNode && listNode.innerHTML.includes('Hiking · Mt. Whitney'),
      'first item name rendered');
    t.assert(listNode && listNode.innerHTML.includes('Draft: Yosemite'),
      'second item name rendered');
    t.assert(listNode && listNode.innerHTML.includes('thw-item featured'),
      'first item has featured class for kind=trip at index 0');
  });

  await tester.group('mount empty state: no items → "Plan a trip" CTA wired', (t) => {
    const i18n = minimalI18nDict();
    const calls = [];
    const sb = buildSandbox({
      overrides: {
        i18nDict: i18n,
        shellMode: { set: function (m) { calls.push({ arg: m }); } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripHistoryWidget(slot, { items: [] });
    t.assert(slot._innerHTML.includes('trip-history-widget empty'),
      'empty-state template mounted');
    t.assert(slot._innerHTML.includes('Your timeline will appear here.'),
      'empty-state copy rendered');
    const ctaBtn = slot.querySelector('#trip-history-empty-cta');
    t.assert(ctaBtn, 'CTA button present in slot');
    const handlers = slot._clickHandlers.click || [];
    t.assert(handlers.length > 0, 'CTA has a click handler attached');
    if (handlers.length > 0) handlers[0]({ type: 'click' });
    t.assert(calls.some(function (c) { return c.arg === 'designing'; }),
      'click calls shellMode.set(designing)');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripHistoryWidget(slot, {
      locale: 'es',
      items: [{ icon: '🥾', name: 'Senderismo', meta: '', time: 'ayer', kind: 'trip' }],
    });
    t.assert(slot._innerHTML.includes('Historial de Viajes'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.indexOf('Trip History') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountTripHistoryWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripHistoryWidget(slot, {
      items: [{ icon: '🥾', name: 'Test', meta: '', time: '', kind: 'trip' }],
    });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTripHistoryWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
