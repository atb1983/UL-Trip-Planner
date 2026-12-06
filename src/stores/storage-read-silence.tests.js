/**
 * storage-read-silence.tests.js — a READ may not announce
 * =======================================================
 *
 * Boot regression for the 2026-12-06 Firefox freeze (`InternalError: too much
 * recursion`, page never finishing load). The stack was:
 *
 *   mountTripDialerWidget → buildDashboardSuggestions → readGearItemCount
 *     → getGearCount → getGearList → _persistGearCache → gearClosetStore.write
 *       → announce → onSync → mountTripDialerWidget → …
 *
 * A read healed the closet, persisted it through the shared writer, the writer
 * announced, and every listener answers an announcement by re-mounting and
 * re-reading. Each turn produced another announce, so the boot never settled.
 *
 * The contract this test locks in:
 *
 *   1. NO storage read dispatches a change event — the store's own reads and
 *      `appDataStore`'s (whose read heals and persists, silently).
 *   2. A read is therefore safe to perform from INSIDE a change listener: the
 *      cycle above cannot close. The listener below is the Trip Dialer's
 *      `onSync` reduced to its essence — read again on every announce.
 *   3. None of that silences a real change: a write that changes bytes still
 *      announces exactly once, and the listener still sees it.
 *   4. The heal still reaches storage, so the silence did not cost the
 *      canonicalization the read was doing.
 *
 * Deterministic and offline: the real GearTaxonomy, GearKit and gear detector
 * are loaded into a vm sandbox, with a localStorage mock, and nothing here
 * touches the network or the shared checkout's `public/`.
 *
 * Run with:    node src/stores/storage-read-silence.tests.js
 *              npm test (discovered as a *.tests.js)
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert');

const TAX_PATH = path.join(__dirname, '..', 'services', 'GearTaxonomy.mjs');
const KIT_PATH = path.join(__dirname, '..', 'services', 'GearKit.mjs');
const DET_PATH = path.join(__dirname, '..', 'components', 'gear-detection.mjs');
const CLOSET_PATH = path.join(__dirname, 'gearClosetStore.mjs');
const APP_PATH = path.join(__dirname, 'appDataStore.mjs');

// The repo's classic-script sandbox convention: the module sources are ESM, so
// the two syntax rules that would not parse in a classic context are stripped.
function stripModuleSyntax(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s*\{[^}]*\};\s*$/gm, '')
    .replace(/^\s*export\s+default[^\n]*\n/gm, '')
    .replace(/^\s*export\s+/gm, '')
    .replace(/\bexport\s+/g, '');
}

/**
 * A boot-shaped sandbox: the real taxonomy, kit and detector, the real closet
 * store and the real app store sharing one window, one localStorage and one
 * event log — exactly the arrangement the shell boots into.
 *
 * @param {Array<object>} closet  the persisted closet (a dirty one on purpose)
 */
function boot(closet) {
  const storage = { td_gear_closet: JSON.stringify(closet) };
  const events = [];
  const listeners = {};
  const sandbox = {
    // A real-enough event target: `dispatchEvent` reaches the listeners that
    // `addEventListener` registered, because the failure this test guards is
    // precisely a listener being woken from inside a read.
    addEventListener: function (type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener: function (type, fn) {
      const list = listeners[type] || [];
      const at = list.indexOf(fn);
      if (at !== -1) list.splice(at, 1);
    },
    console,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    Date,
    Error,
    isFinite,
    parseInt,
    parseFloat,
    setTimeout,
    clearTimeout,
    Promise,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; },
    },
    CustomEvent: function CustomEvent(type, opts) {
      this.type = type;
      this.detail = opts && opts.detail;
    },
    // The log this whole test is about: every announcement either store makes.
    dispatchEvent: function (ev) {
      events.push(ev && ev.type);
      (listeners[ev && ev.type] || []).slice().forEach(function (fn) { fn(ev); });
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripModuleSyntax(fs.readFileSync(TAX_PATH, 'utf8')), sandbox, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripModuleSyntax(fs.readFileSync(KIT_PATH, 'utf8')), sandbox, { filename: 'GearKit.mjs' });
  vm.runInContext('if (!window.GearKit && typeof GearKit !== "undefined") window.GearKit = GearKit;', sandbox);
  vm.runInContext(fs.readFileSync(DET_PATH, 'utf8'), sandbox, { filename: 'gear-detection.mjs' });
  vm.runInContext(stripModuleSyntax(fs.readFileSync(CLOSET_PATH, 'utf8')), sandbox, { filename: 'gearClosetStore.mjs' });
  vm.runInContext(stripModuleSyntax(fs.readFileSync(APP_PATH, 'utf8')), sandbox, { filename: 'appDataStore.mjs' });
  return { sandbox, storage, events };
}

// A closet that MAKES THE READ WORK: a mispaired category (healGearCategories),
// a moved subcategory (healGearSubcategories), a bare Other row the name can
// file (healUnfiledGearCategories) and a sample row whose sub is missing
// (healSampleGearSubcategories). A clean closet would let the test pass without
// exercising the persistence the freeze came from.
function dirtyCloset() {
  return [
    { name: 'Daily Sunscreen SPF50', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection', tags: ['sample'], weight: 60, quantity: 1 },
    { name: 'Toothbrush', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Hygiene', tags: ['sample'], weight: 20, quantity: 1 },
    { name: 'Daypack 20–25 L', category: 'Backpack 🎒', subcategory: [], tags: ['sample'], weight: 500, quantity: 1 },
    { name: 'Dark Blue Kiprun Wind 900 UL Windbreaker running jacket', category: 'Other', weight: 120, quantity: 1 },
  ];
}

// ── 1. No read API dispatches a change event ────────────────────────────────
// The list is explicit rather than name-matched: a name heuristic would one day
// call something like `refresh()` (which fetches) and blame it for a network
// read. Each entry is a zero-argument, pure-local read a booting surface makes.
{
  const { sandbox, events } = boot(dirtyCloset());
  const reads = [
    ['appDataStore.getGearList', () => sandbox.appDataStore.getGearList()],
    ['appDataStore.getGearCount', () => sandbox.appDataStore.getGearCount()],
    ['gearClosetStore.read', () => sandbox.gearClosetStore.read()],
    ['gearClosetStore.readVisible', () => sandbox.gearClosetStore.readVisible()],
    ['gearClosetStore.count', () => sandbox.gearClosetStore.count()],
  ];
  // Two boot passes over every read: the first heals (and persists), the second
  // is the clean pass every later mount makes.
  for (let pass = 0; pass < 2; pass++) {
    for (const [name, read] of reads) {
      const before = events.length;
      let result;
      try { result = read(); } catch (e) { assert.fail(name + ' threw: ' + e.message); }
      assert.strictEqual(events.length, before,
        name + ' did not dispatch a change event (pass ' + (pass + 1) + ')');
      assert.ok(result !== undefined, name + ' answers something');
    }
  }
  assert.deepStrictEqual(events, [],
    'a boot of reads and no writes announces nothing at all');
}

// ── 2. The heal still happened (the silence is not vacuous) ─────────────────
{
  const { sandbox, storage } = boot(dirtyCloset());
  const items = sandbox.appDataStore.getGearList();
  const byName = {};
  items.forEach((it) => { byName[it.name] = it; });
  assert.strictEqual(byName['Daily Sunscreen SPF50'].category, 'Essentials 🧭',
    'the read repaired the mispaired row — this is the work the persist exists for');
  assert.strictEqual(byName['Toothbrush'].category, 'Other 📦',
    'and re-parented the moved Hygiene sub');
  assert.strictEqual(byName['Dark Blue Kiprun Wind 900 UL Windbreaker running jacket'].category, 'Clothing 🧥',
    'and filed the bare Other row by its name');
  const persisted = JSON.parse(storage.td_gear_closet);
  assert.strictEqual(persisted[0].category, 'Essentials 🧭',
    'the healed pair reached storage (silently — canonicalized, not announced)');
}

// ── 3. A read from INSIDE the change listener cannot re-announce ────────────
// This is the exact boot cycle with the Trip Dialer's mount reduced to its
// re-read. On the buggy build this recursed until the stack died.
{
  const { sandbox, events } = boot(dirtyCloset());
  let listenerRuns = 0;
  sandbox.addEventListener('td:gear-closet-changed', function onClosetChanged() {
    listenerRuns += 1;
    // The guard that makes a regression a readable failure instead of a
    // RangeError: one re-entry means the read announced back into the listener,
    // which is the boot loop.
    if (listenerRuns > 1) {
      throw new Error('a read announced from inside the change listener (boot loop)');
    }
    // What `mountTripDialerWidget` does with the announcement: read the closet.
    sandbox.appDataStore.getGearList();
  });

  // A real change fires the listener exactly once; its read must not fire it
  // again, or the loop is back.
  const items = sandbox.appDataStore.getGearList();
  items.push({ name: 'Probe Item', category: 'Other 📦', weight: 1, quantity: 1 });
  sandbox.gearClosetStore.write(items);
  assert.strictEqual(events.length, 1, 'a real write announces once');
  assert.strictEqual(listenerRuns, 1,
    'the listener saw it once — and the read it performs announced nothing');
}

// ── 4. …and a listener attached through dispatchEvent is not woken by reads ──
{
  const { sandbox, events } = boot(dirtyCloset());
  let woken = 0;
  const originalDispatch = sandbox.dispatchEvent;
  sandbox.dispatchEvent = function (ev) {
    woken += 1;
    originalDispatch(ev);
  };
  sandbox.appDataStore.getGearList();
  sandbox.appDataStore.getGearList();
  sandbox.gearClosetStore.read();
  sandbox.gearClosetStore.count();
  assert.strictEqual(woken, 0, 'a read path never dispatches anything');
  assert.deepStrictEqual(events, [], '…so the event log stays empty');
}

console.log('storage-read-silence.tests.js: all assertions passed');
