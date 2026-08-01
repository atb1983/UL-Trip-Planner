/**
 * SavedRoutesPanel.tests.js — SavedRoutesPanel data-layer tests.
 *
 * Coverage (3 groups):
 *   1. Source check — no ESM, window contract, saveRoute exported.
 *   2. saveRoute persists the route to localStorage (td_saved_routes).
 *   3. saveRoute emits PluginEventBus('saved-routes', 'data:updated')
 *      so the dashboard SavedRoutesWidget re-renders.
 *
 * Run:    node src/panels/SavedRoutesPanel.tests.js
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
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const PANEL_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(PANEL_DIR, 'SavedRoutesPanel.mjs'), 'utf8');

function buildSandbox(opts) {
  opts = opts || {};
  const storage = Object.assign({}, opts.storage || {});
  const emitted = [];
  const bus = {
    on: function () { return function () {}; },
    off: function () {},
    emit: function (pluginId, eventType, data) { emitted.push({ pluginId, eventType, data }); }
  };
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    console: console,
    PluginEventBus: bus,
    globalUpdateSidebarBadge: function () {},
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
    _emitted: emitted,
    _storage: storage,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SavedRoutesPanel.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.SavedRoutesPanel\s*=/.test(mjsSrc), 'window contract exported');
    t.assert(/saveRoute:\s*saveRoute/.test(mjsSrc), 'saveRoute exposed on API');
    t.assert(/PluginEventBus\.emit\('saved-routes', 'data:updated'/.test(mjsSrc), 'emits data:updated after save');
  });

  await tester.group('saveRoute persists the route to localStorage', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const route = sb.sandbox.window.SavedRoutesPanel.saveRoute({
      name: 'Test Ridge', waypoints: [{ lat: 40, lon: -3 }], distance: 12.4,
      duration: 7200, ascent: 500, activity: 'hiking'
    });
    t.assert(route && route.id, 'returns stored route with id');
    const raw = sb.sandbox._storage['td_saved_routes'];
    t.assert(raw, 'localStorage key written');
    const arr = JSON.parse(raw);
    t.assert(Array.isArray(arr) && arr.length === 1, 'one route stored');
    t.assert(arr[0].name === 'Test Ridge', 'route name persisted');
  });

  await tester.group('saveRoute emits PluginEventBus data:updated', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.SavedRoutesPanel.saveRoute({ name: 'Emitting Trail', waypoints: [{ lat: 41, lon: 1 }] });
    t.assert(sb.sandbox._emitted.length === 1, 'one event emitted');
    t.assert(sb.sandbox._emitted[0].pluginId === 'saved-routes', 'pluginId = saved-routes');
    t.assert(sb.sandbox._emitted[0].eventType === 'data:updated', 'eventType = data:updated');
    t.assert(Array.isArray(sb.sandbox._emitted[0].data.routes), 'payload carries routes array');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
