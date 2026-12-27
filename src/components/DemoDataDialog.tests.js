/**
 * DemoDataDialog.tests.js — shared demo-data dialog + API-key deep-link suite.
 *
 * Coverage:
 *   1. Static source check (window bridge, no imports, stable modal id).
 *   2. open() renders a visual dialog via globalShowSharedModal with
 *      defaults (amber tint, OpenWeather focus, benefit chips).
 *   3. open() honours caller overrides (providerKey / icon / accent / copy).
 *   4. "Add API key" closes the dialog and deep-links to the provider config.
 *   5. "Got it" dismisses without opening the config.
 *   6. openApiKeyConfig() right-inspector path (Preferences → API Keys →
 *      focused provider form).
 *   7. openApiKeyConfig() modal fallback (no right inspector).
 *   8. No shared-modal runtime → open() jumps straight to the key config.
 *
 * Run:    node src/components/DemoDataDialog.tests.js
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

const MODULE_SRC = fs.readFileSync(__dirname + '/DemoDataDialog.mjs', 'utf8');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// Tiny clickable fake for the overlay returned by the shared-modal stub.
function fakeOverlay(actions) {
  const byAction = actions || {};
  return {
    querySelector(sel) {
      const m = /^\[data-dmd-action="([^"]+)"\]$/.exec(sel);
      if (!m) return null;
      const action = m[1];
      if (!(action in byAction)) return null;
      const btn = byAction[action];
      return {
        addEventListener(type, fn) { btn.listeners[type] = fn; },
      };
    },
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    addEventListener() {},
    console: console,
    globalT: opts.globalT || null,
    globalShowSharedModal: ('globalShowSharedModal' in opts) ? opts.globalShowSharedModal : function () {},
    globalCloseTopmostModal: opts.globalCloseTopmostModal || function () {},
    globalOpenPreferencesModal: opts.globalOpenPreferencesModal || function () {},
    globalRightInspector: opts.globalRightInspector || null,
    globalHighlightApiKeyCard: opts.globalHighlightApiKeyCard || function () {},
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

  await tester.group('static source contract', (t) => {
    t.assert(!/^\s*import\s+/m.test(MODULE_SRC), 'no import statements (include-pipeline safe)');
    t.assert(/window\.DemoDataDialog\s*=/.test(MODULE_SRC), 'window.DemoDataDialog bridge attached');
    t.assert(/open:\s*openDemoDataDialog/.test(MODULE_SRC), 'DemoDataDialog.open exposed');
    t.assert(/openApiKeyConfig:\s*openApiKeyConfig/.test(MODULE_SRC), 'DemoDataDialog.openApiKeyConfig exposed');
    t.assert(/id:\s*'smc-demo-data'/.test(MODULE_SRC), 'dialog uses the stable smc-demo-data id');
    t.assert(/data-dmd-action="' \+ actionKind/.test(MODULE_SRC),
      'primary action attribute is built from actionKind (apikeys default / custom)');
    t.assert(/actionKind = \(opts\.customAction[^)]*\) \? 'custom' : 'apikeys'/.test(MODULE_SRC),
      'actionKind defaults to apikeys and switches to custom only for a caller action');
    t.assert(/data-dmd-action="dismiss"/.test(MODULE_SRC), 'dismiss button carries the dismiss action');
    t.assert(/openSubPanel\('api-keys'/.test(MODULE_SRC), 'right-inspector path opens the api-keys sub-panel');
    t.assert(/focusKey/.test(MODULE_SRC), 'provider focus is passed to the api-keys panel');
  });

  await tester.group('open() renders the visual dialog with defaults', (t) => {
    let captured = null;
    const sb = buildSandbox({
      globalShowSharedModal: (opts) => { captured = opts; return fakeOverlay({}); },
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.open();
    t.assert(captured && captured.id === 'smc-demo-data', 'shared modal id is smc-demo-data');
    t.assert(captured && captured.title === 'Demo data', 'default title fallback used');
    t.assert(captured && captured.bodyHtml.indexOf('dmd-hero') !== -1, 'hero panel rendered');
    t.assert(captured && captured.bodyHtml.indexOf('dmd-benefits') !== -1, 'benefit chips row rendered');
    t.assert(captured && captured.bodyHtml.indexOf('dmd-cta-row') !== -1, 'CTA row rendered');
    t.assert(captured && captured.bodyHtml.indexOf('Add API key') !== -1, 'Add API key button labelled');
    t.assert(captured && captured.bodyHtml.indexOf('dmd-chip') !== -1, 'default benefit chips present');
    t.assert(captured && captured.bodyHtml.indexOf('data-dmd-action="dismiss"') !== -1
      && captured.bodyHtml.indexOf('data-dmd-action="dismiss"') < captured.bodyHtml.indexOf('data-dmd-action="apikeys"'),
      'CTA order: dismiss first, Add API key last (right)');
    t.assert(captured && captured.icon === undefined, 'modal header gets NO icon (hero icon only — no duplication)');
    t.assert(captured && captured.bodyHtml.indexOf('data-dmd-action="apikeys">Add API key') !== -1,
      'Add API key button carries no key emoji (icon dedupe)');
  });

  await tester.group('open() honours caller overrides', (t) => {
    let captured = null;
    const sb = buildSandbox({
      // Real globalT returns falsy for unknown keys, letting _t fall back.
      globalT: function () { return null; },
      globalShowSharedModal: (opts) => { captured = opts; return fakeOverlay({}); },
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.open({
      providerKey: 'nasa',
      icon: '🚀',
      accent: '#a855f7',
      titleFallback: 'Sky demo',
      bodyFallback: 'Custom body copy.',
      actionFallback: 'Configure key',
      dismissFallback: 'Later',
    });
    t.assert(captured && captured.icon === undefined, 'modal header gets no icon (hero carries it)');
    t.assert(captured && captured.bodyHtml.indexOf('🚀') !== -1, 'custom icon rendered inside the hero panel');
    t.assert(captured && captured.title === 'Sky demo', 'custom title used');
    t.assert(captured && captured.bodyHtml.indexOf('Custom body copy.') !== -1, 'custom body used');
    t.assert(captured && captured.bodyHtml.indexOf('Configure key') !== -1, 'custom action label used');
    t.assert(captured && captured.bodyHtml.indexOf('#a855f7') !== -1, 'custom accent applied');
  });

  await tester.group('Add API key closes the dialog then deep-links to the provider config', (t) => {
    let closed = 0;
    const calls = [];
    const apiBtn = { listeners: {} };
    const sb = buildSandbox({
      globalShowSharedModal: () => fakeOverlay({ apikeys: apiBtn }),
      globalCloseTopmostModal: () => { closed++; },
      globalRightInspector: {
        mountPanel: function (id, props) { calls.push({ type: 'mount', id: id, props: props }); },
        openSubPanel: function (id, opts) { calls.push({ type: 'sub', id: id, opts: opts }); },
      },
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.open({ providerKey: 'openweather' });
    apiBtn.listeners.click({ stopPropagation: function () {} });
    return new Promise((resolve) => {
      setTimeout(() => {
        t.assert(closed === 1, 'dialog closed before opening the config');
        t.assert(!calls.some((c) => c.type === 'mount' && c.id === 'preferences'),
          'Add API key does not mount the Preferences sheet behind the key panel');
        const sub = calls.find((c) => c.type === 'sub' && c.id === 'api-keys');
        t.assert(sub && sub.opts && sub.opts.props && sub.opts.props.focusKey === 'openweather',
          'Add API key focuses the OpenWeather key config');
        t.assert(sub && sub.opts && sub.opts.standalone === true,
          'Add API key opens the key panel standalone (no base sheet behind)');
        resolve();
      }, 100);
    });
  });

  await tester.group('custom action (e.g. Set location) replaces the API-key deep link', (t) => {
    let closed = 0;
    let actionRan = 0;
    let captured = null;
    const customBtn = { listeners: {} };
    const sb = buildSandbox({
      globalShowSharedModal: (opts) => { captured = opts; return fakeOverlay({ custom: customBtn }); },
      globalCloseTopmostModal: () => { closed++; },
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.open({
      icon: '📍',
      titleFallback: 'Demo forecast — set your home base',
      bodyFallback: 'Set a home base to unlock your local forecast.',
      actionFallback: 'Set location',
      dismissFallback: 'Got it',
      customAction: function () { actionRan++; },
    });
    t.assert(captured && captured.bodyHtml.indexOf('data-dmd-action="custom">Set location') !== -1,
      'custom action button renders with the caller label + custom action kind');
    t.assert(captured && captured.bodyHtml.indexOf('data-dmd-action="apikeys"') === -1,
      'custom action replaces the Add-API-key button (no apikeys action rendered)');
    customBtn.listeners.click({ stopPropagation: function () {} });
    return new Promise((resolve) => {
      setTimeout(() => {
        t.assert(closed === 1, 'custom action closes the dialog before running');
        t.assert(actionRan === 1, 'custom action callback invoked exactly once');
        resolve();
      }, 100);
    });
  });

  await tester.group('open() with customAction and no shared-modal runtime jumps straight to the action', (t) => {
    let actionRan = 0;
    const sb = buildSandbox({
      globalShowSharedModal: undefined,
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.open({
      actionFallback: 'Set location',
      customAction: function () { actionRan++; },
    });
    t.assert(actionRan === 1, 'no modal runtime → customAction runs directly (no dialog hop)');
  });

  await tester.group('Maybe later dismisses without opening the config', (t) => {
    let closed = 0;
    const calls = [];
    const gotItBtn = { listeners: {} };
    const sb = buildSandbox({
      globalShowSharedModal: () => fakeOverlay({ dismiss: gotItBtn }),
      globalCloseTopmostModal: () => { closed++; },
      globalRightInspector: {
        mountPanel: function (id, props) { calls.push({ type: 'mount', id: id, props: props }); },
        openSubPanel: function (id, opts) { calls.push({ type: 'sub', id: id, opts: opts }); },
      },
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.open();
    gotItBtn.listeners.click({ stopPropagation: function () {} });
    return new Promise((resolve) => {
      setTimeout(() => {
        t.assert(closed === 1, 'Maybe later closes the dialog');
        t.assert(calls.length === 0, 'Maybe later does NOT open the key config');
        resolve();
      }, 100);
    });
  });

  await tester.group('openApiKeyConfig: right-inspector path focuses the provider', (t) => {
    const calls = [];
    const inspector = {
      mountPanel: function (id, props) { calls.push({ type: 'mount', id: id, props: props }); },
      openSubPanel: function (id, opts) { calls.push({ type: 'sub', id: id, opts: opts }); },
    };
    const sb = buildSandbox({ globalRightInspector: inspector });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.openApiKeyConfig('openweather');
    t.assert(!calls.some((c) => c.type === 'mount' && c.id === 'preferences'),
      'Preferences panel is not mounted behind the API keys sub-panel');
    const sub = calls.find((c) => c.type === 'sub' && c.id === 'api-keys');
    t.assert(sub && sub.opts && sub.opts.props && sub.opts.props.focusKey === 'openweather',
      'api-keys sub-panel focused on the OpenWeather provider');
    t.assert(sub && sub.opts && sub.opts.standalone === true,
      'api-keys sub-panel opens standalone');
  });

  await tester.group('openApiKeyConfig: modal fallback when no right inspector', (t) => {
    let prefSection = null;
    const sb = buildSandbox({
      globalRightInspector: null,
      globalOpenPreferencesModal: (section) => { prefSection = section; },
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.openApiKeyConfig('openweather');
    t.assert(prefSection === 'apikeys', 'falls back to the Preferences modal at API Keys');
  });

  await tester.group('open() without a shared-modal runtime jumps to the key config', (t) => {
    let prefSection = null;
    const sb = buildSandbox({
      globalShowSharedModal: undefined,
      globalOpenPreferencesModal: (section) => { prefSection = section; },
    });
    vm.runInContext(stripEsm(MODULE_SRC), sb.sandbox);
    sb.sandbox.window.DemoDataDialog.open();
    t.assert(prefSection === 'apikeys',
      'no modal runtime → straight to the Preferences API Keys section');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
