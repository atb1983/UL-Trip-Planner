/**
 * appDataStore.tests.js — keyed subscribe/notify (reactive badge system)
 * =========================================================================
 *
 * Tests the reactive store API landed with Phase 1 + keyed store:
 *
 *   1. Legacy subscribe(fn) — fires on ANY notify (backwards compat)
 *   2. Keyed subscribe('favourites', fn) — fires only on notify('favourites')
 *   3. Keyed subscribers are isolated per key (notify('gear') does not fire
 *      a 'favourites' subscriber)
 *   4. notify() with no key fires legacy subscribers only (keyed stay quiet)
 *   5. Unsubscribe works for both signatures
 *   6. preloadAppData() completion announces notify('favourites') so a
 *      keyed consumer (rail badges) picks up the async boot load
 *
 * Strategy mirrors shell.tests.js: load the .mjs source into a vm context
 * with a minimal window sandbox (no localStorage — the store's fallback
 * paths are guarded with `typeof` checks). Uses the project's in-house
 * SimpleTester pattern (no jest/mocha deps).
 *
 * Run with:    node src/stores/appDataStore.tests.js
 *              npm test (chained in package.json)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester (in-house, matches project's minimal-deps test style) ────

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

// ─── Load appDataStore.mjs into a fresh vm sandbox (per group) ─────────────

function loadStore(storage) {
  const src = fs.readFileSync(path.join(__dirname, 'appDataStore.mjs'), 'utf8');
  const sandbox = {
    console: console,
    Promise: Promise,
    Date: Date,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    // No localStorage by default: the store's localStorage fallback paths
    // are `typeof`-guarded and must not be exercised by the API tests.
    // Pass a `storage` object to opt into a localStorage mock (count getters).
  };
  if (storage) {
    const backing = Object.assign({}, storage);
    sandbox.localStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(backing, k) ? backing[k] : null; },
      setItem(k, v) { backing[k] = String(v); },
      removeItem(k) { delete backing[k]; },
    };
  }
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'appDataStore.mjs' });
  return sandbox.window.appDataStore;
}

(async function main() {
  const tester = new SimpleTester();

  await tester.group('appDataStore: legacy subscribe(fn) fires on ANY notify', (t) => {
    const store = loadStore();
    let legacyCalls = 0;
    store.subscribe(function () { legacyCalls++; });
    store.notify('favourites');
    store.notify('gear');
    t.assert(legacyCalls === 2,
      'legacy unkeyed subscriber fires on every notify() (backwards compat)');
  });

  await tester.group('appDataStore: keyed subscribe fires only on its key', (t) => {
    const store = loadStore();
    let favCalls = 0;
    let gearCalls = 0;
    store.subscribe('favourites', function () { favCalls++; });
    store.subscribe('gear', function () { gearCalls++; });
    store.notify('favourites');
    t.assert(favCalls === 1 && gearCalls === 0,
      'notify(\'favourites\') fires the favourites subscriber only');
    store.notify('gear');
    t.assert(favCalls === 1 && gearCalls === 1,
      'notify(\'gear\') fires the gear subscriber only');
  });

  await tester.group('appDataStore: notify() with no key keeps keyed subscribers quiet', (t) => {
    const store = loadStore();
    let legacyCalls = 0;
    let keyedCalls = 0;
    store.subscribe(function () { legacyCalls++; });
    store.subscribe('favourites', function () { keyedCalls++; });
    store.notify();
    t.assert(legacyCalls === 1 && keyedCalls === 0,
      'unkeyed notify() fires legacy subscribers but not key-specific buckets');
  });

  await tester.group('appDataStore: unsubscribe works for both signatures', (t) => {
    const store = loadStore();
    let legacyCalls = 0;
    let keyedCalls = 0;
    const offLegacy = store.subscribe(function () { legacyCalls++; });
    const offKeyed = store.subscribe('favourites', function () { keyedCalls++; });
    offLegacy();
    offKeyed();
    store.notify('favourites');
    t.assert(legacyCalls === 0 && keyedCalls === 0,
      'both unsubscribe functions detach their subscriber');
  });

  await tester.group('appDataStore: preloadAppData() completion announces notify(\'favourites\')', async (t) => {
    const store = loadStore();
    let keyedCalls = 0;
    store.subscribe('favourites', function () { keyedCalls++; });
    await store.preloadAppData();
    t.assert(keyedCalls === 1,
      'async preload completion fires keyed \'favourites\' subscribers (boot race fix)');
    // Idempotent: a second preload is a no-op and does not re-notify.
    await store.preloadAppData();
    t.assert(keyedCalls === 1,
      'preloadAppData() is idempotent and does not re-notify when already loaded');
    // refresh() invalidates and reloads → notifies again.
    await store.refresh();
    t.assert(keyedCalls === 2,
      'refresh() invalidates the cache and re-notifies keyed subscribers on completion');
  });

  await tester.group('appDataStore: getCrewMembers() full-array bucket + setCrewMembers() array swap (Phase 3)', (t) => {
    const store = loadStore({
      crew_explorers_list: JSON.stringify([{ memberId: 'a', name: 'Alex' }]),
      crew_partners_list: JSON.stringify([{ memberId: 'b', name: 'Riley' }]),
    });
    const members = store.getCrewMembers();
    t.assert(Array.isArray(members) && members.length === 2 && members[1].name === 'Riley',
      'getCrewMembers lazy-loads the merged explorer + partner lists');
    t.assert(store.getCrewCount() === 2,
      'getCrewCount delegates to the full-array bucket');
    // Array-swap: producer pushes its fresh list before notify('crew').
    const fresh = [{ memberId: 'a', name: 'Alex' }, { memberId: 'c', name: 'Sam' }, { memberId: 'b', name: 'Riley' }];
    store.setCrewMembers(fresh);
    t.assert(store.getCrewMembers().length === 3 && store.getCrewCount() === 3,
      'setCrewMembers swaps the cache so subscribers re-reading see fresh data');
    // Defensive: non-array input empties the bucket.
    store.setCrewMembers('nope');
    t.assert(Array.isArray(store.getCrewMembers()) && store.getCrewMembers().length === 0,
      'setCrewMembers is defensive against non-array input');
  });

  await tester.group('appDataStore: getCrewCount() reads explorer + partner lists (Phase 3)', (t) => {
    const store = loadStore({
      crew_explorers_list: JSON.stringify([{ name: 'Alex' }, { name: 'Sam' }]),
      crew_partners_list: JSON.stringify([{ name: 'Riley' }]),
    });
    t.assert(store.getCrewCount() === 3,
      'getCrewCount sums explorers + partners from localStorage');
    const empty = loadStore({});
    t.assert(empty.getCrewCount() === 0,
      'getCrewCount returns 0 when both lists are absent');
    const malformed = loadStore({ crew_explorers_list: 'not-json', crew_partners_list: '{}' });
    t.assert(malformed.getCrewCount() === 0,
      'getCrewCount is defensive against malformed storage');
    const noLs = loadStore();
    t.assert(noLs.getCrewCount() === 0,
      'getCrewCount returns 0 without localStorage (typeof-guarded)');
  });

  await tester.group('appDataStore: getGearCount() reads the cached gear list (Phase 3)', (t) => {
    const store = loadStore({
      td_gear_closet: JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }, { name: 'Stove' }]),
    });
    t.assert(store.getGearCount() === 3,
      'getGearCount reads td_gear_closet via getGearList()');
    const empty = loadStore({});
    t.assert(empty.getGearCount() === 0,
      'getGearCount returns 0 with no gear source');
    const noLs = loadStore();
    t.assert(noLs.getGearCount() === 0,
      'getGearCount returns 0 without localStorage');
  });

  await tester.group('appDataStore: getters still work after refresh', async (t) => {
    const store = loadStore();
    t.assert(Array.isArray(store.getFavourites()), 'getFavourites() returns an array');
    t.assert(Array.isArray(store.getGearList()), 'getGearList() returns an array');
    await store.preloadAppData();
    t.assert(Array.isArray(store.getFavourites()) && store.getFavourites().length === 0,
      'with no repo + no localStorage the preloaded favourites resolve to an empty array');
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) {
    process.exit(ok ? 0 : 1);
  }
})();
