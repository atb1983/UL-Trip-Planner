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

// Second migration in the same file, same contract: the planner's surfaces
// moved out of `weather` into their own `hydrationNutrition` plugin, and two
// legacy switches (`plugin_nutrition`, `plugin_hydration`) already said whether
// the user wanted the feature. Extracted with the same marker-anchored rule.
const HN_START = 'window._seedHydrationNutritionFromLegacy = function';
const hnStartIdx = source.indexOf(HN_START);
if (hnStartIdx < 0) {
  console.error('FAIL: window._seedHydrationNutritionFromLegacy not found in PluginsManager.html');
  process.exit(2);
}
const hnBodyEnd = source.indexOf('  };', hnStartIdx);
if (hnBodyEnd < 0) {
  console.error('FAIL: could not isolate _seedHydrationNutritionFromLegacy body');
  process.exit(2);
}
const hnSource = source.slice(hnStartIdx, hnBodyEnd + 4);

function runHydrationMigration(values) {
  const store = Object.assign({}, values);
  const localStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
    setItem(key, value) { store[key] = String(value); },
    removeItem(key) { delete store[key]; },
  };
  // No pre-declared `window` member: the extracted body ASSIGNS the helper,
  // which is all the harness needs — and a `window.X = …` in a test is itself
  // an undocumented-global write the namespace gate has to baseline.
  const sandbox = {
    localStorage,
    window: {},
    console: { log() {}, warn() {}, error() {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(hnSource, sandbox);
  const fn = sandbox.window._seedHydrationNutritionFromLegacy;
  if (typeof fn !== 'function') {
    throw new Error('extracted hydration migration is not a function');
  }
  fn.call(sandbox.window);
  return store;
}

// First-run default for the Trip Dialer (user request 2026-10): a BASIC account
// with no stored choice for `plugin_tripDialer` starts ON. The seed is driven
// with the account's own server preferences, exactly as globalSyncUserPreferences
// calls it after the restore loop.
// It is a LOCAL function (no window bridge — nothing outside PluginsManager
// needs it), so it is extracted by brace matching rather than a statement end.
const TD_START = 'function _seedBasicTripDialerDefault(';
const tdStartIdx = source.indexOf(TD_START);
if (tdStartIdx < 0) {
  console.error('FAIL: _seedBasicTripDialerDefault not found in PluginsManager.html');
  process.exit(2);
}
function braceMatchedSource(text, from) {
  const open = text.indexOf('{', from);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(from, i + 1);
    }
  }
  return null;
}
const tdSource = braceMatchedSource(source, tdStartIdx);
if (!tdSource) {
  console.error('FAIL: could not isolate _seedBasicTripDialerDefault body');
  process.exit(2);
}

function runTripDialerSeed(localValues, serverPreferences, tier) {
  const store = Object.assign({}, localValues);
  const localStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
    setItem(key, value) { store[key] = String(value); },
    removeItem(key) { delete store[key]; },
  };
  const sandbox = {
    localStorage,
    window: { globalGetUserTier() { return tier; } },
    console: { log() {}, warn() {}, error() {} },
  };
  vm.createContext(sandbox);
  // A function DECLARATION, so evaluating it in the context binds the name
  // there rather than on `window`.
  vm.runInContext(tdSource, sandbox);
  const fn = sandbox._seedBasicTripDialerDefault;
  if (typeof fn !== 'function') {
    throw new Error('extracted Trip Dialer seed is not a function');
  }
  const wrote = fn.call(sandbox.window, serverPreferences);
  return { store, wrote };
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

  // ── Hydration & Nutrition plugin split (2026-10) ──────────────────────────
  // Either legacy switch explicitly OFF means the user turned the feature off,
  // and the new plugin must start off too — the surfaces moved owner, so the
  // decision has to move with them.
  {
    const store = runHydrationMigration({ plugin_nutrition: 'false' });
    tester.assert(store.plugin_hydrationNutrition === 'false',
      'plugin_nutrition=false seeds plugin_hydrationNutrition=false');
  }
  {
    const store = runHydrationMigration({ plugin_hydration: 'false' });
    tester.assert(store.plugin_hydrationNutrition === 'false',
      'plugin_hydration=false seeds plugin_hydrationNutrition=false');
  }
  {
    const store = runHydrationMigration({ plugin_nutrition: 'true', plugin_hydration: 'true' });
    tester.assert(store.plugin_hydrationNutrition === undefined,
      'both legacy switches on leaves the new key absent (default enabled)');
  }
  {
    const store = runHydrationMigration({});
    tester.assert(store.plugin_hydrationNutrition === undefined,
      'fresh install writes nothing — the new plugin keeps its default');
  }
  {
    const store = runHydrationMigration({ plugin_hydrationNutrition: 'true', plugin_nutrition: 'false' });
    tester.assert(store.plugin_hydrationNutrition === 'true',
      'an explicit choice on the new key survives a stale legacy off');
  }
  // The migration is a SEED, not a rename: the legacy keys stay readable (the
  // Nutrition & Hydration dashboard card still gates on plugin_nutrition).
  {
    const store = runHydrationMigration({ plugin_nutrition: 'false' });
    tester.assert(store.plugin_nutrition === 'false',
      'the legacy key is left in place (no silent rename of user data)');
  }

  // ── Trip Dialer first-run default (2026-10) ────────────────────────────
  // A 'false' left on the device by a previous account is not this basic
  // account's decision — the server record has no value for the plugin — so it
  // must not cost a brand-new user the card that leads the Focus grid.
  {
    const r = runTripDialerSeed({ plugin_tripDialer: 'false' }, {}, 'basic');
    tester.assert(r.store.plugin_tripDialer === 'true',
      'inherited plugin_tripDialer=false is normalized ON for a basic account');
    tester.assert(r.wrote === true, 'the seed reports the write it made');
  }
  // A fresh browser: the key is absent (already default-on) but the basic
  // account now gets the explicit value the plugin docs describe.
  {
    const r = runTripDialerSeed({}, {}, 'basic');
    tester.assert(r.store.plugin_tripDialer === 'true',
      'a first-time basic account gets plugin_tripDialer=true');
  }
  // A REAL choice lives on the server and is honoured — the seed never
  // overrides a plugin the account switched off itself.
  {
    const r = runTripDialerSeed({ plugin_tripDialer: 'false' }, { plugin_tripDialer: 'false' }, 'basic');
    tester.assert(r.store.plugin_tripDialer === 'false',
      'an explicit off stored on the server survives the seed');
    tester.assert(r.wrote === false, 'nothing is written when the account chose');
  }
  {
    const r = runTripDialerSeed({ plugin_tripDialer: 'false' }, {}, 'pro');
    tester.assert(r.store.plugin_tripDialer === 'false',
      'Pro accounts are left alone (the default is scoped to basic)');
  }
  {
    const r = runTripDialerSeed({ plugin_tripDialer: 'true' }, {}, 'basic');
    tester.assert(r.store.plugin_tripDialer === 'true' && r.wrote === false,
      'the seed is idempotent');
  }

  // ── Network Control tier move (2026-11) ────────────────────────────────
  // Network became a Basic plugin (user request: enabled by default for new
  // users). The Pro-era tier switch pinned never-toggled Pro plugins to
  // 'false', so a false that predates the move is cleared ONCE; a later
  // explicit OFF is kept because the marker key stops the seed ever running
  // again.
  {
    const nsStart = 'function _seedNetworkBasicDefault(';
    const nsIdx = source.indexOf(nsStart);
    const nsSource = nsIdx > -1 ? braceMatchedSource(source, nsIdx) : null;
    if (!nsSource) throw new Error('could not isolate _seedNetworkBasicDefault');
    const runNetworkSeed = function (localValues) {
      const store = Object.assign({}, localValues);
      const localStorage = {
        getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
        setItem(key, value) { store[key] = String(value); },
        removeItem(key) { delete store[key]; },
      };
      // No `fetch`: the seed's server POST is best-effort and must survive a
      // context without one (the inner try catches the ReferenceError).
      const sandbox = { localStorage, window: {}, console: { log() {}, warn() {}, error() {} } };
      vm.createContext(sandbox);
      vm.runInContext(nsSource, sandbox);
      const wrote = sandbox._seedNetworkBasicDefault();
      return { store, wrote };
    };

    // The Pro-era pin: no marker yet, a stored false → cleared, server told.
    {
      const r = runNetworkSeed({ plugin_network: 'false' });
      tester.assert(r.store.plugin_network === undefined && r.wrote === true,
        'the Pro-era plugin_network=false pin is cleared once');
      tester.assert(r.store.plugin_network_tier_seed === '1',
        'the one-time marker records that the migration ran');
    }
    // A false written AFTER the migration is a real choice and must survive.
    {
      const r = runNetworkSeed({ plugin_network: 'false', plugin_network_tier_seed: '1' });
      tester.assert(r.store.plugin_network === 'false' && r.wrote === false,
        'a later explicit OFF survives (the marker stops the seed)');
    }
    // An explicit ON is already the answer; nothing to clear.
    {
      const r = runNetworkSeed({ plugin_network: 'true' });
      tester.assert(r.store.plugin_network === 'true', 'an explicit ON is left untouched');
    }
    // Fresh install: absent already means "on", so no flag is written.
    {
      const r = runNetworkSeed({});
      tester.assert(r.store.plugin_network === undefined && r.wrote === false,
        'fresh install writes no flag (the plugin default is on)');
    }
  }

  // ── Notifications tier move (2026-11) ──────────────────────────────────
  // Same one-time migration as Network: the Pro-era tier pin left
  // plugin_notifications='false' on basic accounts that never chose it.
  {
    const nsStart = 'function _seedNotificationsBasicDefault(';
    const nsIdx = source.indexOf(nsStart);
    const nsSource = nsIdx > -1 ? braceMatchedSource(source, nsIdx) : null;
    if (!nsSource) throw new Error('could not isolate _seedNotificationsBasicDefault');
    const runNotificationsSeed = function (localValues) {
      const store = Object.assign({}, localValues);
      const localStorage = {
        getItem(key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
        setItem(key, value) { store[key] = String(value); },
        removeItem(key) { delete store[key]; },
      };
      const sandbox = { localStorage, window: {}, console: { log() {}, warn() {}, error() {} } };
      vm.createContext(sandbox);
      vm.runInContext(nsSource, sandbox);
      const wrote = sandbox._seedNotificationsBasicDefault();
      return { store, wrote };
    };

    {
      const r = runNotificationsSeed({ plugin_notifications: 'false' });
      tester.assert(r.store.plugin_notifications === undefined && r.wrote === true,
        'the Pro-era plugin_notifications=false pin is cleared once');
      tester.assert(r.store.plugin_notifications_tier_seed === '1',
        'the notifications marker records that the migration ran');
    }
    {
      const r = runNotificationsSeed({ plugin_notifications: 'false', plugin_notifications_tier_seed: '1' });
      tester.assert(r.store.plugin_notifications === 'false' && r.wrote === false,
        'a later explicit notifications OFF survives (the marker stops the seed)');
    }
    {
      const r = runNotificationsSeed({ plugin_notifications: 'true' });
      tester.assert(r.store.plugin_notifications === 'true', 'an explicit notifications ON is left untouched');
    }
    {
      const r = runNotificationsSeed({});
      tester.assert(r.store.plugin_notifications === undefined && r.wrote === false,
        'fresh install writes no notifications flag (the plugin default is on)');
    }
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
