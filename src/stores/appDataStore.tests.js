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

function loadStore(storage, returnSandbox) {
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
  // The real GearTaxonomy, not a stub: the subcategory heal reads its OWN alias
  // map (`SUBCATEGORY_ALIASES`), so a test with a hand-rolled copy would keep
  // passing after the map changed — the drift it is supposed to catch.
  const taxSrc = fs.readFileSync(
    path.join(__dirname, '..', 'services', 'GearTaxonomy.mjs'), 'utf8')
    // The vm is a classic script context, so the ESM syntax is stripped exactly
    // as the repo's other source-slicing harnesses do (same two rules: drop
    // import lines, drop the `export` keyword). The module's own
    // `window.GearTaxonomy` side effect is what this test needs.
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  vm.runInContext(taxSrc, sandbox, { filename: 'GearTaxonomy.mjs' });
  // The REAL GearKit too, for the same reason: `healSampleGearBands` reads the
  // catalog's own `temp`/`act` through `catalogRouteFor`/`catalogBandsFor`, so a
  // hand-rolled copy of the bands in a test would keep passing after the map
  // changed — the drift it exists to catch.
  const kitSrc = fs.readFileSync(
    path.join(__dirname, '..', 'services', 'GearKit.mjs'), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  vm.runInContext(kitSrc, sandbox, { filename: 'GearKit.mjs' });
  vm.runInContext('if (!window.GearKit && typeof GearKit !== "undefined") window.GearKit = GearKit;', sandbox);
  // The REAL gear detector too: `healTextRefiledGear` delegates its rule to
  // `globalGearDetection.repairTextRefiledRows`, so a stub here would keep
  // passing after the classifier changed (the drift this test exists to catch).
  const detSrc = fs.readFileSync(
    path.join(__dirname, '..', 'components', 'gear-detection.mjs'), 'utf8');
  vm.runInContext(detSrc, sandbox, { filename: 'gear-detection.mjs' });
  vm.runInContext(src, sandbox, { filename: 'appDataStore.mjs' });
  const api = sandbox.window.appDataStore;
  // Optional: return { store, sandbox } so tests can inspect persisted
  // localStorage writes (one-time heal migration assertions).
  return returnSandbox ? { store: api, sandbox: sandbox } : api;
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

  await tester.group('appDataStore: duplicate self entries are collapsed (CrewPanel __self__ + ModalsController real seed)', (t) => {
    // The exact reported bug: ModalsController seeds the logged-in user under a
    // real per-user id, CrewPanel unshifts the same person as '__self__', and
    // count consumers saw "2 members" for a solo user — including after the
    // adventure crew plugin is disabled (stale entry persists in storage).
    const dup = loadStore({
      crew_explorers_list: JSON.stringify([
        { memberId: '__self__', name: 'Alex', type: 'explorer', isActive: true, role: 'Trip Leader' },
        { id: 'alex', name: 'Alex', type: 'explorer', isActive: true, weight: 75 },
      ]),
    });
    const members = dup.getCrewMembers();
    t.assert(members.length === 1 && (members[0].id === 'alex' || members[0].memberId === 'alex'),
      'same-name placeholder + real self collapse to a single real entry (real wins)');
    t.assert(dup.getCrewCount() === 1,
      'getCrewCount reflects the collapsed list (solo user ⇒ 1, not 2)');
    // Placeholder in storage first — order must not matter.
    const dupOrder = loadStore({
      crew_explorers_list: JSON.stringify([
        { id: 'alex', name: 'Alex', type: 'explorer', isActive: true },
        { memberId: '__self__', name: 'Alex', type: 'explorer', isActive: true },
      ]),
    });
    t.assert(dupOrder.getCrewMembers().length === 1 &&
      dupOrder.getCrewMembers()[0].id === 'alex',
      'real entry wins regardless of storage order');
    // Different names = different people — both kept.
    const distinct = loadStore({
      crew_explorers_list: JSON.stringify([
        { memberId: '__self__', name: 'Alex', type: 'explorer', isActive: true },
        { id: 'sam', name: 'Sam', type: 'explorer', isActive: true },
      ]),
    });
    t.assert(distinct.getCrewMembers().length === 2 && distinct.getCrewCount() === 2,
      'a real friend entry with a different name is never collapsed');
    // Solo placeholder only (no real seed) — kept, not dropped.
    const selfOnly = loadStore({
      crew_explorers_list: JSON.stringify([
        { memberId: '__self__', name: 'You', type: 'explorer', isActive: true },
      ]),
    });
    t.assert(selfOnly.getCrewMembers().length === 1,
      'a lone __self__ entry (no real seed) is preserved');
    // setCrewMembers (CrewPanel push path) applies the same collapse.
    const pushStore = loadStore({});
    pushStore.setCrewMembers([
      { memberId: '__self__', name: 'Alex', type: 'explorer', isActive: true },
      { id: 'alex', name: 'Alex', type: 'explorer', isActive: true },
    ]);
    t.assert(pushStore.getCrewMembers().length === 1 && pushStore.getCrewCount() === 1,
      'setCrewMembers array-swap also collapses the duplicate self pair');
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

  // ── One-time tag heal (user request) ────────────────────────────────────
  // Legacy cached gear items carry duplicated / ';'-joined / category-label
  // tags (the old read path auto-pushed the category into tags). healGearTags
  // normalizes them at LOAD (mirrors the dialog's save-path normalization),
  // mutating in place and reporting whether anything changed.
  await tester.group('appDataStore: healGearTags normalizes legacy duplicated tags in place', (t) => {
    const store = loadStore();
    const items = [
      // Blob: ';'-joined array element + duplicates + the category label.
      { name: 'Base Layer', category: 'Clothing 🧥', tags: ['clothing 🧥;clothing', 'insulation', 'clothing'] },
      // String tags: duplicated, mixed-case, CSV placeholder '-'.
      { name: 'Puffy', category: 'Clothing', tags: 'insulation;Insulation;sleep;-' },
      // Clean item whose tags don't collide with its category → untouched.
      { name: 'Quilt', category: 'Shelter', tags: ['sleep', 'insulation'] },
    ];
    const changed = store.healGearTags(items);
    t.assert(changed === true, 'heal reports a change when any item is dirty');
    t.assert(JSON.stringify(items[0].tags) === JSON.stringify(['clothing', 'insulation']),
      'blob array element splits, dedupes, lowercases, drops the category label');
    t.assert(JSON.stringify(items[1].tags) === JSON.stringify(['insulation', 'sleep']),
      'string-form tags split + dedupe case-insensitively + drop the CSV placeholder');
    t.assert(JSON.stringify(items[2].tags) === JSON.stringify(['sleep', 'insulation']),
      'clean items keep their tags unchanged');
    t.assert(store.healGearTags([{ name: 'X', category: 'Other', tags: ['a', 'b'] }]) === false,
      'heal reports no change for already-clean items (no rewrite on clean loads)');
  });

  await tester.group('appDataStore: healGearTags edge cases (no tags, empty, non-string)', (t) => {
    const store = loadStore();
    const noTags = [{ name: 'A', tags: null }, { name: 'B', tags: '' }, { name: 'C', tags: [] }];
    t.assert(store.healGearTags(noTags) === false,
      'null / empty-string / empty-array tags are untouched (no change reported)');
    const garbage = [{ name: 'D', tags: 5 }, { name: 'E', tags: [42, 'trail'] }];
    t.assert(store.healGearTags(garbage) === true,
      'non-array/non-string tags normalize to a cleaned list');
    t.assert(JSON.stringify(garbage[0].tags) === JSON.stringify([]),
      'a bare number tag is dropped (only strings are tags)');
    t.assert(JSON.stringify(garbage[1].tags) === JSON.stringify(['42', 'trail']),
      'array elements that are non-strings coerce to strings individually');
    t.assert(store.healGearTags(null) === false && store.healGearTags('nope') === false,
      'non-array input returns false');
  });

  // getGearList() runs the heal on the persisted cache and writes the
  // normalized tags back to td_gear_closet — the one-time migration that
  // fixes existing data without the user opening the edit dialog.
  await tester.group('appDataStore: getGearList() heals + persists legacy tags once', (t) => {
    const { store, sandbox } = loadStore({
      td_gear_closet: JSON.stringify([
        { name: 'Base Layer', category: 'Clothing', tags: ['clothing;base', 'clothing', 'base'] },
      ]),
    }, true);
    const list = store.getGearList();
    t.assert(Array.isArray(list) && list[0].tags &&
      JSON.stringify(list[0].tags) === JSON.stringify(['base']),
      'getGearList returns the healed tag list (blob split + dup + category label dropped)');
    const persisted = JSON.parse(sandbox.localStorage.getItem('td_gear_closet'));
    t.assert(JSON.stringify(persisted[0].tags) === JSON.stringify(['base']),
      'healed tags are persisted back to td_gear_closet');
    // Second read: cache is healed → dirty-detection must NOT rewrite.
    const before = sandbox.localStorage.getItem('td_gear_closet');
    store.getGearList();
    t.assert(sandbox.localStorage.getItem('td_gear_closet') === before,
      'clean second read does not rewrite storage (one-time migration)');
  });

  // The in-memory cache branch heals too — a dirty array set by another
  // seam before the persisted cache was healed must not stay dirty.
  await tester.group('appDataStore: getGearList() heals a dirty in-memory cache', (t) => {
    const { store, sandbox } = loadStore({}, true);
    sandbox.cachedGearItems = [{ name: 'Pad', category: 'Sleep', tags: ['sleep;pad', 'sleep'] }];
    const list = store.getGearList();
    t.assert(JSON.stringify(list[0].tags) === JSON.stringify(['pad']),
      'in-memory cache items are healed on read (category label + dup dropped)');
    t.assert(sandbox.localStorage.getItem('td_gear_closet') &&
      JSON.parse(sandbox.localStorage.getItem('td_gear_closet'))[0].tags.length === 1,
      'a healed in-memory cache is persisted back');
  });

  // ── One-time SUBCATEGORY value heal (user request) ────────────────────
  // The Clothing 'Camp Layer' subcategory was renamed 'Static'. The value is
  // DATA — every item saved before the rename carries it — so the store
  // rewrites it in one pass on load, through the taxonomy's own alias map,
  // preserving the shape (array stays array, ';'-joined stays a string) and
  // leaving anything the taxonomy does not own byte-identical.
  await tester.group('appDataStore: healSampleGearSubcategories files unfiled starter gear', (t) => {
    const store = loadStore();
    const items = [
      { name: 'Daypack 20–25 L', category: 'Backpack 🎒', tags: ['sample'] },
      { name: 'Waterproof Pack Liner', category: 'Backpack 🎒', subcategory: [], tags: ['sample'] },
      { name: 'Mobile Phone', category: 'Essentials 🧭', subcategory: '', tags: ['sample'] },
      { name: 'Headlamp', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Headlamp', tags: ['sample'] },
      { name: 'Daypack 20–25 L', category: 'Backpack 🎒', tags: [] },
      { name: 'Not In The Catalog', category: 'Other', tags: ['sample'] },
      { name: 'Daypack 20–25 L', category: 'Clothing 🧥', tags: ['sample'] },
    ];
    t.assert(store.healSampleGearSubcategories(items) === true,
      'the heal reports a change when a sample row is unfiled');
    t.assert(/^Backpack .*>Pack$/.test(items[0].subcategory[0]),
      'an unfiled sample pack gains its Pack sub');
    t.assert(items[1].subcategory.length === 1 && /^Backpack .*>Pack Liner$/.test(items[1].subcategory[0]),
      'an empty-array sub keeps its array shape and gains Pack Liner');
    t.assert(/^Essentials .*>Mobile$/.test(items[2].subcategory),
      'the phone is filed under Mobile, not Navigation');
    t.assert(items[3].subcategory === 'Essentials 🧭>Headlamp',
      'a filed sample row is left byte-identical');
    t.assert(!('subcategory' in items[4]),
      'a user-owned row (no sample tag) never gains one');
    t.assert(!('subcategory' in items[5]),
      'a sample name the catalog does not own is left alone');
    t.assert(!('subcategory' in items[6]),
      'a sample row the user re-filed under another category is not re-filed by us');
    t.assert(store.healSampleGearSubcategories(items) === false,
      'a second pass reports no change (clean loads never rewrite storage)');
    t.assert(store.healSampleGearSubcategories(null) === false && store.healSampleGearSubcategories('nope') === false,
      'non-array input returns false');
  });

  await tester.group('appDataStore: healGearSubcategories rewrites the renamed value in place', (t) => {
    const store = loadStore();
    const items = [
      { name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer' },
      { name: 'Two Subs', category: 'Clothing 🧥', subcategory: ['Clothing 🧥>Camp Layer', 'Clothing 🧥>Shell'] },
      { name: 'Joined', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer;Sleep 🛌>Bag' },
      { name: 'Already Static', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Static' },
      { name: 'Other Sub', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent' },
      { name: 'No Sub', category: 'Other' },
      // The Head/Neck split: rows still in the general Clothing accessory
      // bucket move to the sibling their name names — and eyewear, the bucket's
      // only natural member, is Head now that the bucket is retired.
      { name: 'Blue Hat Bennie - Merino', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories' },
      { name: 'Merino Buff', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories' },
      { name: 'Red Sunglasses', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories' },
    ];
    t.assert(store.healGearSubcategories(items) === true, 'the heal reports a change when any item is dirty');
    t.assert(items[0].subcategory === 'Clothing 🧥>Static', 'a string token is rewritten, parent preserved');
    t.assert(JSON.stringify(items[1].subcategory) === JSON.stringify(['Clothing 🧥>Static', 'Clothing 🧥>Shell']),
      'an array keeps its shape and only the renamed member changes');
    t.assert(items[2].subcategory === 'Clothing 🧥>Static;Sleep 🛌>Bag',
      "a ';'-joined string keeps its shape");
    t.assert(items[3].subcategory === 'Clothing 🧥>Static', 'a value already renamed is untouched (idempotent)');
    t.assert(items[4].subcategory === 'Shelter ⛺>Tent', 'a subcategory the taxonomy does not own is left alone');
    t.assert(!('subcategory' in items[5]), 'an item with no subcategory gains none');
    t.assert(items[6].subcategory === 'Clothing 🧥>Head', 'a beanie leaves the general bucket for Head');
    t.assert(items[7].subcategory === 'Clothing 🧥>Neck', 'a buff leaves it for Neck');
    t.assert(items[8].subcategory === 'Clothing 🧥>Head',
      'eyewear moves to Head — the retired general bucket reads as Head');
    t.assert(store.healGearSubcategories(items) === false,
      'a second pass reports no change (clean loads never rewrite storage)');
    t.assert(store.healGearSubcategories(null) === false && store.healGearSubcategories('nope') === false,
      'non-array input returns false');
  });

  // A backpack is its own CATEGORY now (it was `Essentials 🧭>Pack`), so the
  // same one-pass heal relocates the legacy home and drops the redundant sub
  // token — while leaving a 'Dog Pack' and a 'Pack Liner' exactly where they
  // are (user request: "remove the Essentials > Backpack subcategory").
  await tester.group('appDataStore: the backpack heal relocates the legacy Essentials home', (t) => {
    const store = loadStore();
    const items = [
      { name: 'Osprey Aether 60', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' },
      { name: 'Flagged Pack', category: 'Essentials 🧭', isBackpack: true },
      { name: 'Already Backpack', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack' },
      { name: 'Pack Liner', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack Liner' },
      { name: 'Dog Pack', category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Pack' },
      { name: 'Headlamp', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Headlamp' },
    ];
    t.assert(store.healGearSubcategories(items) === true, 'the heal reports the relocation');
    t.assert(items[0].category === 'Backpack 🎒' && items[0].subcategory === '',
      'a legacy Essentials>Pack item moves to the Backpack category and loses the redundant sub');
    t.assert(items[1].category === 'Backpack 🎒', 'the explicit isBackpack flag relocates too');
    t.assert(items[2].category === 'Backpack 🎒' && items[2].subcategory === 'Backpack 🎒>Pack',
      'an already-Backpack item keeps its stored data (nothing to relocate)');
    // Since the pack was split into pack / liner / cover / other (2026-12),
    // 'Pack Liner' is a subcategory OF the Backpack category: a liner is pack
    // GEAR, so the row moves with the pack. It is NOT the pack itself, so the
    // redundant-'Pack' drop must not run — the liner keeps its own sub.
    t.assert(items[3].category === 'Backpack 🎒' && items[3].subcategory === 'Essentials 🧭>Pack Liner',
      'a Pack Liner is pack gear: it files under Backpack and keeps its liner sub');
    t.assert(items[4].category === 'Companion 🐕' && items[4].subcategory === 'Companion 🐕>Dog Pack',
      'a Dog Pack stays Companion gear');
    t.assert(items[5].category === 'Essentials 🧭' && items[5].subcategory === 'Essentials 🧭>Headlamp',
      'and every other Essentials item is untouched');
    t.assert(store.healGearSubcategories(items) === false, 'a second pass is a no-op');
  });

  // An item whose stored CATEGORY disagrees with its stored SUBCATEGORY is
  // filed by three different surfaces at once: the pack groups through
  // GearTaxonomy.resolveCategory (so the sunscreen renders under Essentials,
  // in its Sun Protection section), while the Gear Closet groups through
  // `_catLabel(item.category)` and the Gear Optimizer had its own copy of the
  // question — both still filing it under Clothing (user report: "in the gear
  // checklist some elements aren't shown in their right sections … after ankle
  // liner socks the rest are still showing under clothing … i.e. sunscreen").
  // A read-only fix leaves that disagreement in place, so the STORED pair is
  // rewritten on load instead, through the taxonomy's own
  // `correctedCategoryPair`.
  await tester.group('appDataStore: healGearCategories repairs a mispaired category/subcategory', (t) => {
    const store = loadStore();
    const items = [
      { name: 'Daily Sunscreen SPF50', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection' },
      { name: 'Spare Bottoms', category: 'Other', subcategory: 'Bottoms' },
      { name: 'Odd Shoes', category: 'Footwear', subcategory: 'Shoes' },
      { name: 'Base Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer' },
      { name: 'Osprey Aether 60', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' },
      { name: 'Bare token', category: 'Clothing', subcategory: 'Sun Protection' },
      { name: 'Arrayed', category: 'Clothing 🧥', subcategory: ['Clothing 🧥>Sun Protection', 'Clothing 🧥>Headlamp'] },
    ];
    t.assert(store.healGearCategories(items) === true, 'the heal reports a change when any pair is mispaired');
    t.assert(items[0].category === 'Essentials 🧭' && items[0].subcategory === 'Essentials 🧭>Sun Protection',
      'the mispaired sunscreen is stored under the category that owns Sun Protection, sub re-parented');
    t.assert(items[1].category === 'Other' && items[1].subcategory === 'Bottoms',
      'the ambiguous Bottoms row is NOT guessed at (Bottoms belongs to both Clothing and Sleep)');
    t.assert(items[2].category === 'Footwear', 'a non-canonical category is never merged into a canonical group');
    t.assert(items[3].category === 'Clothing 🧥' && items[3].subcategory === 'Clothing 🧥>Active Layer',
      'a correctly paired Clothing row is byte-identical');
    t.assert(items[4].category === 'Essentials 🧭', 'a pack row is left entirely to the backpack heal');
    t.assert(items[5].category === 'Essentials 🧭' && items[5].subcategory === 'Sun Protection',
      'a bare (unparented) token is carried over verbatim — no parent is invented');
    t.assert(JSON.stringify(items[6].subcategory) === JSON.stringify(['Essentials 🧭>Sun Protection', 'Essentials 🧭>Headlamp']),
      'an array subcategory keeps its shape and every token is re-parented');
    t.assert(store.healGearCategories(items) === false, 'a second pass is a no-op (clean loads never rewrite storage)');
    t.assert(store.healGearCategories(null) === false && store.healGearCategories('nope') === false,
      'non-array input returns false');
  });

  // The boot freeze (user report 2026-12-06: `InternalError: too much recursion`
  // while Firefox booted). `getGearList()` heals and persists on a read; the
  // persist went through the SHARED writer, which announces — so every gear
  // listener re-mounted from inside a read, the Trip Dialer's mount asked for
  // its gear count, and the cycle repeated until the stack died. The read may
  // still canonicalize storage, but it must not announce: it is about to hand
  // the caller the healed rows, so no surface is showing anything older.
  await tester.group('appDataStore: getGearList persists its heal WITHOUT announcing', (t) => {
    const mispaired = { name: 'Daily Sunscreen SPF50', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection' };
    const loaded = loadStore({ td_gear_closet: JSON.stringify([mispaired]) }, true);
    const calls = [];
    loaded.sandbox.window.gearClosetStore = {
      write: function (items, opts) { calls.push({ items: items, opts: opts }); return true; },
    };
    const items = loaded.store.getGearList();
    t.assert(items[0].category === 'Essentials 🧭', 'the read heals the mispaired row');
    t.assert(calls.length === 1, 'the heal is persisted once');
    t.assert(calls[0].opts && calls[0].opts.silent === true,
      'through a SILENT write — a read must never announce a change it did not make');
    const before = calls.length;
    loaded.store.getGearList();
    t.assert(calls.length === before, 'and a clean second read persists nothing at all');
  });

  // A row stored as the catch-all `Other` with no subcategory says "nothing
  // more specific" — the gear dialog's create fallback, an import whose file
  // named no group, the pack's missing-item rows. Nothing revisited that
  // answer, so a windbreaker whose own name names a group sat in Other forever
  // (user report 2026-11-24: "Category Other — this could be detected as
  // clothing→shell. It is a windbreaker, and it is for running"). The heal
  // re-files exactly those rows, through the taxonomy's own name table.
  await tester.group('appDataStore: healUnfiledGearCategories files a bare Other row by its name', (t) => {
    const store = loadStore();
    const items = [
      { name: 'Dark Blue Kiprun Wind 900 UL Windbreaker running jacket foldable Decathlon', category: 'Other', weight: 120 },
      { name: 'Merino Wool Socks', category: 'Other', subcategory: '' },
      { name: 'Kindle e-reader', category: 'Other', subcategory: 'Other 📦>Electronics' },
      { name: 'Silicone Waterproof Shoe Covers', category: 'Other' },
      { name: 'Something Totally Unknown', category: 'Other' },
      { name: 'Headlamp', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Headlamp' },
      { name: 'My Odd Thing', category: 'Other', subcategory: 'Other 📦>Kit' },
    ];
    t.assert(store.healUnfiledGearCategories(items) === true,
      'the heal reports a change when a bare Other row names a group');
    t.assert(items[0].category === 'Clothing 🧥' && items[0].subcategory === 'Clothing 🧥>Shell',
      'the windbreaker is stored under Clothing > Shell (got ' + items[0].category + ' / ' + items[0].subcategory + ')');
    t.assert(items[0].weight === 120, 'the item itself is untouched — only the pair moves');
    t.assert(items[1].category === 'Clothing 🧥' && items[1].subcategory === 'Clothing 🧥>Socks',
      'any garment the name table knows is filed, not just the reported one');
    t.assert(items[2].category === 'Other' && items[2].subcategory === 'Other 📦>Electronics',
      'a deliberate Other subcategory is left alone even when the name is known');
    t.assert(items[3].category === 'Other', 'a name whose answer is Other (a shoe cover) is not moved');
    t.assert(items[4].category === 'Other', 'a name the table does not know is not moved');
    t.assert(items[5].category === 'Essentials 🧭' && items[5].subcategory === 'Essentials 🧭>Headlamp',
      'a row already filed under a real group is never overruled');
    t.assert(items[6].category === 'Other' && items[6].subcategory === 'Other 📦>Kit',
      'a bare Other row with its own sub is a filing, not an absence');
    t.assert(store.healUnfiledGearCategories(items) === false,
      'a second pass is a no-op (clean loads never rewrite storage)');
    t.assert(store.healUnfiledGearCategories(null) === false && store.healUnfiledGearCategories('nope') === false,
      'non-array input returns false');
  });

  // ── One-time BACKPACK misfile heal (user reports 2026-12-06) ──────────────
  // The old importer detected a row from name + description + brand together,
  // so one "backpack" in a product blurb filed the item as Backpack › Pack with
  // a derived comfort weight — a Kiprun trail running T-SHIRT and a "Tick
  // card" both came in that way ("this was imported as a backpack, which is not
  // correct. it is a shirt"). That category is the pack's CARRY role, so the
  // shirt also stood in for the trip's backpack. The import path is fixed; this
  // is the one-pass repair of rows already stored.
  await tester.group('appDataStore: healTextRefiledGear refiles rows a description filed', (t) => {
    const { store, sandbox } = loadStore({
      td_gear_closet: JSON.stringify([
        { name: 'Green Kiprun trail running T-shirt, Kiprun Run 500 UL', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true, capacityL: 20, comfortWeightG: 12000, weight: 90 },
        { name: 'Tick card', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true },
        // …and the one whose NOTES said "backpacking" and "hanging from your
        // backpack": a titanium trowel (user report 2026-12-06: "this was
        // imported as a bakcpack->pack but is others->hygenine product").
        { name: 'Titanium Shovel Spade Toilet', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true, comfortWeightG: 12000, weight: 17 },
        { name: 'Osprey Exos 58 Backpack', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true, capacityL: 58 },
        { name: 'Nyloflume Pack Liner', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack Liner' },
        // …and one filed by a DIFFERENT leak, in another category: the notes said
        // "an elastic belt with a cord", and `\bcords?\b` was a tent-stake rule
        // (user report 2026-12-06: "this was imported as a shelter->stakes. but
        // is is a clothing->bottom item").
        {
          name: 'Black Green ASICS Stripe Knee Tight (3/4-length running tights) in black with neon/lime green tights',
          category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Stakes', weight: 100,
          notes: 'An elastic belt with a cord will help to perfectly fit the size of your figure.',
        },
      ]),
    }, true);
    const list = store.getGearList();
    t.assert(list[0].category === 'Clothing 🧥' && list[0].subcategory === 'Clothing 🧥>Active Layer',
      'the shirt is refiled to Clothing > Active Layer (got ' + list[0].category + ' / ' + list[0].subcategory + ')');
    t.assert(list[0].isBackpack === undefined && list[0].comfortWeightG === undefined
      && list[0].capacityL === undefined,
      'the backpack-only facts leave with the category that was wrong');
    t.assert(list[0].weight === 90, 'the row\'s own weight is untouched');
    t.assert(list[1].category === 'Other 📦' && list[1].subcategory === 'Other 📦>Hygiene',
      'and the tick card goes to Other > Hygiene');
    t.assert(list[2].category === 'Other 📦' && list[2].subcategory === 'Other 📦>Hygiene'
      && list[2].weight === 17,
      'a titanium trowel whose NOTES mention backpacking is Other > Hygiene at its own 17 g (got '
        + list[2].category + ' / ' + list[2].subcategory + ')');
    t.assert(list[3].category === 'Backpack 🎒' && list[3].capacityL === 58,
      'a genuine backpack keeps its category and its capacity');
    t.assert(list[4].subcategory === 'Backpack 🎒>Pack Liner',
      'a pack liner is gear IN the pack and is never refiled');
    t.assert(list[5].category === 'Clothing 🧥' && list[5].subcategory === 'Clothing 🧥>Bottoms'
      && list[5].weight === 100,
      'running tights filed as Shelter > Stakes come back as Clothing > Bottoms at their own 100 g '
        + '(got ' + list[5].category + ' / ' + list[5].subcategory + ')');
    const persisted = JSON.parse(sandbox.localStorage.getItem('td_gear_closet'));
    t.assert(persisted[0].category === 'Clothing 🧥',
      'the repair is PERSISTED — the pack reads the stored closet, not only this store');
    const before = sandbox.localStorage.getItem('td_gear_closet');
    store.getGearList();
    t.assert(sandbox.localStorage.getItem('td_gear_closet') === before,
      'a clean second read does not rewrite storage (one-time migration)');
  });

  // ── One-time BAND heal for the app's own seeded gear ──────────────────────
  // A seeded item's `bestForTemp` is a COPY of the catalog row, so retuning the
  // catalog leaves every already-seeded closet claiming the old bands (user
  // report: the ordinary down jacket and the UL one both rated `<0°C · 0–1°C`).
  // The heal refreshes the copy for `sample` items only — user-owned gear is
  // their own judgement and is never rewritten.
  await tester.group('appDataStore: healSampleGearBands refreshes seeded bands from the catalog', (t) => {
    const store = loadStore();
    const items = [
      { name: 'UL Down Jacket', tags: ['sample'], bestForTemp: 'range_lt0;range0_2', bestForActivity: 'any', weight: 310 },
      { name: 'Down Jacket', tags: ['sample'], bestForTemp: 'range_lt0;range0_2', bestForActivity: 'any' },
      { name: 'My Own Puffy', tags: ['mine'], bestForTemp: 'range_lt0;range0_2' },
      { name: 'Merino Sleep Top', tags: ['sample'], bestForTemp: 'range_lt0;range0_2', bestForActivity: 'any' },
      { name: 'Sunscreen', tags: ['sample'], bestForTemp: 'any', bestForActivity: 'any' },
      { name: 'Not In Catalog', tags: ['sample'], bestForTemp: 'range5_8' },
    ];
    t.assert(store.healSampleGearBands(items) === true,
      'the heal reports a change when a seeded band is stale');
    t.assert(items[0].bestForTemp === 'range0_2;range2_5',
      'the UL jacket gives up the below-zero band in the stored copy (got ' + items[0].bestForTemp + ')');
    t.assert(items[0].weight === 310, 'the item itself is untouched — only the bands move');
    t.assert(items[1].bestForTemp === 'range_lt0;range0_2',
      'a row whose bands still match the catalog is byte-identical');
    t.assert(items[2].bestForTemp === 'range_lt0;range0_2',
      'user-owned gear is never rewritten');
    t.assert(items[3].bestForTemp === 'range2_5',
      'seeded sleep clothing now carries the catalog rating (merino: 2–5 °C), so the same heal '
        + 'that retunes a jacket also separates the thermal pair from the summer pair '
        + '(got ' + items[3].bestForTemp + ')');
    t.assert(items[4].bestForTemp === 'any' && items[4].bestForActivity === 'any');
    t.assert(items[5].bestForTemp === 'range5_8', 'an item with no catalog twin is left alone');
    t.assert(store.healSampleGearBands(items) === false, 'a second pass is a no-op');
    t.assert(store.healSampleGearBands(null) === false && store.healSampleGearBands('nope') === false,
      'non-array input returns false');
  });

  // The heal has to RUN on a real load, or the stored pair is only ever
  // corrected for callers that remember to ask — and the closet does not.
  await tester.group('appDataStore: getGearList() heals a mispaired pair on load', (t) => {
    const items = [
      { name: 'Daily Sunscreen SPF50', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection' },
      { name: 'Base Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer' },
    ];
    const store = loadStore({ td_gear_closet: JSON.stringify(items) });
    const loaded = store.getGearList();
    t.assert(loaded.length === 2, 'the closet list still loads both rows');
    t.assert(loaded[0].category === 'Essentials 🧭',
      'getGearList heals the mispaired row on load, so the closet and the pack cannot disagree');
    t.assert(loaded[1].category === 'Clothing 🧥', '…and leaves a correctly paired row alone');
  });

  await tester.group('appDataStore: getGearList() migrates the renamed subcategory once', (t) => {
    const { store, sandbox } = loadStore({
      td_gear_closet: JSON.stringify([
        { name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer' },
      ]),
    }, true);
    const list = store.getGearList();
    t.assert(list[0].subcategory === 'Clothing 🧥>Static',
      'the stored value is migrated on load — the pass the user asked for');
    const persisted = JSON.parse(sandbox.localStorage.getItem('td_gear_closet'));
    t.assert(persisted[0].subcategory === 'Clothing 🧥>Static',
      'and is persisted back to td_gear_closet');
    t.assert(JSON.parse(sandbox.localStorage.getItem('trip_dialed_master_gear_cache'))[0].subcategory === 'Clothing 🧥>Static',
      'the legacy fallback key is kept in sync');
    const before = sandbox.localStorage.getItem('td_gear_closet');
    store.getGearList();
    t.assert(sandbox.localStorage.getItem('td_gear_closet') === before,
      'a clean second read does not rewrite storage (one-time migration)');
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) {
    process.exit(ok ? 0 : 1);
  }
})();
