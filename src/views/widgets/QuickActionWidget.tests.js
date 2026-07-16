/**
 * QuickActionWidget.tests.js — P2.1 PR-N — tests for the dashboard
 * Quick Action widget (CTA card + click gating on __tripDesignerReady).
 *
 * Mirrors src/views/DashboardView.tests.js conventions:
 *   - SimpleTester (in-house; no jest/mocha deps).
 *   - vm.runInContext to load QuickActionWidget.mjs as CJS.
 *   - Mock DOM slot + window + localStorage via sandbox objects.
 *
 * Coverage (5 groups):
 *   1. Source check — QuickActionWidget.mjs has no ESM imports/exports.
 *   2. Source check — window.mountQuickActionWidget + unmount + refresh attached.
 *   3. Mount fills slot with CTA markup + locale-resolved strings.
 *   4. CTA click gated on window.__tripDesignerReady (P3.1 followup).
 *   5. Unmount clears the slot (slot reclaimable by DashboardView).
 *
 * Run:    node src/views/widgets/QuickActionWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'QuickActionWidget.mjs'), 'utf8');

// ─── Mock DOM slot ──────────────────────────────────────────────────────
function buildMockSlot() {
  const slot = {
    id: 'slot-quick-action',
    _innerHTML: '',
    _clickHandlers: {},
    _attrs: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const fingerprint = 'id="' + idMatch[1] + '"';
        if (this._innerHTML.indexOf(fingerprint) === -1) return null;
        return makeMockNode(this, fingerprint);
      }
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fingerprint = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fingerprint) === -1) return null;
        return makeMockNode(this, fingerprint);
      }
      return null;
    },
  };
  return slot;
}

function makeMockNode(parent, fingerprint) {
  return {
    _text: '',
    _attrs: {},
    _fingerprint: fingerprint,
    _clickHandlers: parent._clickHandlers,
    set textContent(v) { this._text = String(v); },
    get textContent() { return this._text; },
    setAttribute(name, value) { this._attrs[name] = String(value); },
    getAttribute(name) { return this._attrs[name] || null; },
    addEventListener(type, fn) {
      if (!parent._clickHandlers[type]) parent._clickHandlers[type] = [];
      parent._clickHandlers[type].push(fn);
    },
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const shellMode = (opts.overrides && opts.overrides.shellMode) || { set() {} };
  const tripLogsRepo = (opts.overrides && opts.overrides.tripLogsRepo) || null;
  const draftsCount = (opts.overrides && typeof opts.overrides.draftsCount === 'number')
    ? opts.overrides.draftsCount : 0;

  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    globalShellMode: shellMode,
    TripLogsRepository: tripLogsRepo || { getDrafts() { return Array(draftsCount).fill({}); } },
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
    'dashboard.widget.quickAction.title':      { en: 'Plan New Trip',     es: 'Planear Nuevo Viaje' },
    'dashboard.widget.quickAction.heading':    { en: 'Where to next?',    es: '¿A dónde vamos?' },
    'dashboard.widget.quickAction.sub':        { en: '7 fields, 4 quick presets. We will dial in the kit, weather window, and advisory.', es: '7 campos, 4 preajustes. Configuraremos el equipo, ventana climática y avisos.' },
    'dashboard.widget.quickAction.cta':        { en: '🚀 START PLANNING →', es: '🚀 EMPEZAR A PLANEAR →' },
    'dashboard.widget.quickAction.stat.setupTime': { en: 'avg setup time', es: 'tiempo promedio' },
    'dashboard.widget.quickAction.stat.presets':   { en: 'ready to use',  es: 'listos para usar' },
    'dashboard.widget.quickAction.stat.inProgress':{ en: 'in progress',   es: 'en progreso' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('QuickActionWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'QuickActionWidget.mjs has NO `import ...;` statements (GAS include-pipeline gotcha)');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'QuickActionWidget.mjs has NO `export ...` statements (window-attached pattern)');
    t.assert(/window\.mountQuickActionWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountQuickActionWidget');
    t.assert(/window\.unmountQuickActionWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountQuickActionWidget');
    t.assert(/window\.refreshQuickActionWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshQuickActionWidget');
  });

  await tester.group('mountQuickActionWidget: fills slot with CTA markup + locale-resolved strings', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'en', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountQuickActionWidget(slot);
    t.assert(slot._innerHTML.includes('qa-widget'),
      'slot innerHTML contains qa-widget chrome');
    t.assert(slot._innerHTML.includes('Plan New Trip'),
      'locale=en: widget.title rendered');
    t.assert(slot._innerHTML.includes('Where to next?'),
      'locale=en: widget.heading rendered');
    t.assert(slot._innerHTML.includes('START PLANNING'),
      'locale=en: widget.cta rendered');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Pass locale as prop — detectLocale() falls back to global navigator,
    // which is undefined in vm.runInContext sandboxes (tests must inject).
    sb.sandbox.window.mountQuickActionWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Planear Nuevo Viaje'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('¿A dónde vamos?'),
      'locale=es: widget.heading renders Spanish');
    t.assert(slot._innerHTML.indexOf('Where to next?') === -1,
      'locale=es does NOT leak English heading');
  });

  await tester.group('CTA click gated on window.__tripDesignerReady (no orphan-canvas regression)', (t) => {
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
    sbA.sandbox.window.mountQuickActionWidget(slotA);
    const handlersA = slotA._clickHandlers.click || [];
    for (const fn of handlersA) { fn({ type: 'click' }); }
    t.assert(calls.length === 0,
      'case A (P3.1 not ready): shellMode.set was NOT called (got ' + calls.length + ' calls)');

    // Case B: P3.1 ready → click flips mode to designing.
    const sbB = buildSandbox({ overrides: overrides });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.__tripDesignerReady = true;
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountQuickActionWidget(slotB);
    const handlersB = slotB._clickHandlers.click || [];
    for (const fn of handlersB) { fn({ type: 'click' }); }
    t.assert(calls.some(function (c) { return c.kind === 'shellMode.set' && c.arg === 'designing'; }),
      'case B (P3.1 ready): shellMode.set(`designing`) was called');
  });

  await tester.group('unmountQuickActionWidget clears the slot (slot reclaimable)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountQuickActionWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountQuickActionWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });