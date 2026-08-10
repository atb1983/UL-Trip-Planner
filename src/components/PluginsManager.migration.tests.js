/**
 * PluginsManager.migration.tests.js — Discovery-plugin-split migration.
 * =====================================================================
 * The retired `inspiration` plugin's surfaces (Inspiration Card widget +
 * its config panel) moved under the new `discovery` plugin (2026-08).
 * globalApplyPlugins seeds `plugin_discovery` from the user's stored
 * `plugin_inspiration` toggle so an explicit "off" isn't silently lost
 * (AGENTS.md §4.3 — never silently rename a user data key).
 *
 * These tests extract `window._seedDiscoveryFromInspiration` from
 * PluginsManager.html and run it against a mock localStorage:
 *   1. existing plugin_inspiration='false' → seeds plugin_discovery='false'
 *   2. fresh install (both keys absent)     → stays absent (default on)
 *   3. explicit plugin_discovery set        → NEVER overwritten
 *
 * Run with: node src/components/PluginsManager.migration.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE_PATH = path.join(__dirname, 'PluginsManager.html');
const source = fs.readFileSync(SOURCE_PATH, 'utf8');

// Extract the migration helper body between its assignment and the next
// top-level statement. Marker-anchored so the test fails loudly if the
// function is renamed/removed rather than silently passing.
const FN_START = 'window._seedDiscoveryFromInspiration = function';
const fnStartIdx = source.indexOf(FN_START);
if (fnStartIdx < 0) {
  console.error('FAIL: window._seedDiscoveryFromInspiration not found in PluginsManager.html');
  process.exit(2);
}
// Find the closing '};' of the assignment (the function is short; anchor on
// the first "  };\n" after the try/catch close).
const fnBodyEnd = source.indexOf('  };', fnStartIdx);
if (fnBodyEnd < 0) {
  console.error('FAIL: could not isolate _seedDiscoveryFromInspiration body');
  process.exit(2);
}
const fnSource = source.slice(fnStartIdx, fnBodyEnd + 4);

function runMigration(values) {
  const store = Object.assign({}, values);
  const localStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
    setItem(key, value) { store[key] = String(value); },
    removeItem(key) { delete store[key]; },
  };
  const sandbox = {
    localStorage,
    window: { _seedDiscoveryFromInspiration: null },
    console: { log() {}, warn() {}, error() {} },
  };
  vm.createContext(sandbox);
  // The extracted source assigns window._seedDiscoveryFromInspiration.
  vm.runInContext(fnSource, sandbox);
  const fn = sandbox.window._seedDiscoveryFromInspiration;
  if (typeof fn !== 'function') {
    throw new Error('extracted migration is not a function');
  }
  fn.call(sandbox.window, localStorage); // window.scope so `localStorage` resolves
  return store;
}

class Tester {
  constructor() { this.passed = 0; this.failed = 0; }
  assert(condition, message) {
    if (condition) { this.passed++; }
    else { this.failed++; console.log('  ✗ ' + message); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    return this.failed === 0;
  }
}

const tester = new Tester();

(async () => {
  // (1) User disabled the old Inspiration Card → Discovery stays off.
  {
    const store = runMigration({ plugin_inspiration: 'false' });
    tester.assert(store.plugin_discovery === 'false',
      'plugin_inspiration=false seeds plugin_discovery=false');
  }
  // (1b) User had the old Inspiration Card on (pro onboarding default).
  {
    const store = runMigration({ plugin_inspiration: 'true' });
    tester.assert(store.plugin_discovery === 'true',
      'plugin_inspiration=true seeds plugin_discovery=true');
  }
  // (2) Fresh install — neither key present → no seed write (defaults on).
  {
    const store = runMigration({});
    tester.assert(store.plugin_discovery === undefined,
      'fresh install leaves plugin_discovery absent (default enabled)');
  }
  // (3) Explicit plugin_discovery is never overwritten by a stale legacy key.
  {
    const store = runMigration({ plugin_discovery: 'true', plugin_inspiration: 'false' });
    tester.assert(store.plugin_discovery === 'true',
      'explicit plugin_discovery=true survives a stale plugin_inspiration=false');
  }
  // (3b) Empty-string legacy value also seeds (treated as a stored value).
  {
    const store = runMigration({ plugin_inspiration: '' });
    tester.assert(store.plugin_discovery === '',
      'empty-string plugin_inspiration is copied (stored value preserved)');
  }

  if (tester.report()) {
    console.log('PluginsManager.migration.tests.js: passed');
  } else {
    process.exit(1);
  }
})().catch((err) => {
  console.error('FAIL:', err.message);
  process.exit(1);
});
