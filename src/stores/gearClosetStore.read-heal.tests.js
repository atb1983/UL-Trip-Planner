/**
 * gearClosetStore.read-heal.tests.js
 *
 * A moved subcategory must display under the category that now owns it even
 * when the stored row still carries the old parent: `Essentials 🧭` +
 * `Essentials 🧭>Hygiene` after Hygiene moved to Other (user report
 * 2026-11-25: the item still listed under Essentials while the taxonomy and the
 * other surfaces said Other).
 *
 * The store is the ONE list every closet surface reads, so the correction is
 * applied there, through the taxonomy's own `correctedCategoryPair` — never a
 * second copy of the rule. These cases prove it is applied, that it is
 * dirty-detecting (a correct pair is left byte-identical), and that it reaches
 * the in-memory global too, not only the persisted copy.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert');

const TAX_PATH = path.join(__dirname, '..', 'services', 'GearTaxonomy.mjs');
const STORE_PATH = path.join(__dirname, 'gearClosetStore.mjs');
// The closet's ONE detector, loaded exactly as the shell loads it (a classic
// script publishing `window.globalGearDetection`) — the backpack-repair case
// below reads the REAL classifier, never a stub of it.
const DETECT_PATH = path.join(__dirname, '..', 'components', 'gear-detection.mjs');

function stripModuleSyntax(src) {
  return src
    .replace(/^\s*export\s*\{[^}]*\};\s*$/gm, '')
    .replace(/^\s*export\s+default[^\n]*\n/gm, '')
    .replace(/^\s*export\s+const\s+/gm, 'const ');
}

function load(seed) {
  const store = Object.assign({}, seed);
  const events = [];
  const sandbox = {
    __events: events,
    console,
    JSON,
    Array,
    Object,
    String,
    Number,
    Math,
    Date,
    Error,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    CustomEvent: function CustomEvent(type, opts) {
      this.type = type;
      this.detail = opts && opts.detail;
    },
    dispatchEvent: function (ev) { events.push(ev && ev.type); },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripModuleSyntax(fs.readFileSync(TAX_PATH, 'utf8')), sandbox, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(fs.readFileSync(DETECT_PATH, 'utf8'), sandbox, { filename: 'gear-detection.mjs' });
  vm.runInContext(stripModuleSyntax(fs.readFileSync(STORE_PATH, 'utf8')), sandbox, { filename: 'gearClosetStore.mjs' });
  return { sandbox, store, events };
}

const TOOTHBRUSH = {
  name: 'Toothbrush',
  category: 'Essentials 🧭',
  subcategory: 'Essentials 🧭>Hygiene',
};

// ── A stored pair whose category no longer owns the sub is corrected on read ──
{
  const { sandbox, store } = load({ td_gear_closet: JSON.stringify([TOOTHBRUSH]) });
  const items = sandbox.gearClosetStore.read();
  assert.strictEqual(items.length, 1, 'the stored closet is read');
  assert.strictEqual(items[0].category, 'Other 📦',
    'a Hygiene row stored under Essentials reads as Other (the category that owns the sub)');
  assert.strictEqual(items[0].subcategory, 'Other 📦>Hygiene',
    '…and its subcategory is re-parented with it');
  assert.strictEqual(sandbox.cachedGearItems[0].category, 'Other 📦',
    'the correction lands on the shared global too, so every reader agrees');
  const persisted = JSON.parse(store.td_gear_closet);
  assert.strictEqual(persisted[0].category, 'Essentials 🧭',
    'a read does not rewrite storage (the one-pass heal owns that)');
}

// ── A correct pair is left byte-identical (dirty-detecting) ──
{
  const clean = { name: 'Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell' };
  const before = JSON.stringify(clean);
  const { sandbox } = load({ td_gear_closet: JSON.stringify([clean]) });
  const items = sandbox.gearClosetStore.read();
  assert.strictEqual(JSON.stringify(items[0]), before,
    'a correctly paired row is returned untouched');
}

// ── The in-memory global is healed too (a server fetch writes it first) ──
{
  const { sandbox } = load({});
  sandbox.cachedGearItems = [Object.assign({}, TOOTHBRUSH)];
  const items = sandbox.gearClosetStore.read();
  assert.strictEqual(items[0].category, 'Other 📦',
    'a row already in the global is corrected on read as well');
}

// ── No taxonomy bridge: fail open, never rewrite ──
{
  const { sandbox } = load({ td_gear_closet: JSON.stringify([TOOTHBRUSH]) });
  delete sandbox.GearTaxonomy;
  const items = sandbox.gearClosetStore.read();
  assert.strictEqual(items[0].category, 'Essentials 🧭',
    'without the taxonomy owner the stored pair is left as-is (fail open)');
}

// ── A backpack that is not a backpack is repaired on read ──
// User reports 2026-12-06: a "Tick card" and a Kiprun trail running T-SHIRT both
// imported as Backpack › Pack (the importer used to detect a row from name +
// description + brand, so one "backpack" in a product blurb decided it), each
// with a derived comfort weight — and because this category IS the pack's carry
// role, the shirt also stood in for the trip's backpack. The import path is
// fixed; these rows were already stored wrong.
{
  const MISTYPED_SHIRT = {
    name: 'Green Kiprun trail running T-shirt, Kiprun Run 500 UL',
    category: 'Backpack 🎒',
    subcategory: 'Backpack 🎒>Pack',
    isBackpack: true,
    capacityL: 20,
    comfortWeightG: 12000,
    weight: 90,
    productUrl: 'https://example.test/shirt',
  };
  const { sandbox } = load({ td_gear_closet: JSON.stringify([MISTYPED_SHIRT]) });
  const items = sandbox.gearClosetStore.read();
  assert.strictEqual(items[0].category, 'Clothing 🧥',
    'a shirt stored as a pack is refiled to the category its OWN NAME detects');
  assert.strictEqual(items[0].subcategory, 'Clothing 🧥>Active Layer',
    '…with the detected subcategory');
  assert.strictEqual(items[0].isBackpack, undefined,
    'and the backpack flag goes with the category that left');
  assert.strictEqual(items[0].capacityL, undefined, 'capacity too');
  assert.strictEqual(items[0].comfortWeightG, undefined, 'and the derived comfort weight');
  assert.strictEqual(items[0].weight, 90, 'the row\'s own facts are kept');
  assert.strictEqual(items[0].productUrl, 'https://example.test/shirt', '…including its link');
  // Idempotent: the row no longer matches the repair.
  const again = sandbox.gearClosetStore.read();
  assert.strictEqual(again[0].category, 'Clothing 🧥', 'a second read is the same answer');
}

// ── …and a REAL pack, a liner and an unplaceable name are left alone ──
{
  const realPack = {
    name: 'Osprey Exos 58 Backpack', category: 'Backpack 🎒',
    subcategory: 'Backpack 🎒>Pack', isBackpack: true, capacityL: 58,
  };
  const liner = {
    name: 'Nyloflume Pack Liner', category: 'Backpack 🎒',
    subcategory: 'Backpack 🎒>Pack Liner',
  };
  const { sandbox } = load({ td_gear_closet: JSON.stringify([realPack, liner]) });
  const items = sandbox.gearClosetStore.read();
  assert.strictEqual(items[0].category, 'Backpack 🎒',
    'a genuine backpack keeps its category (its name answers the pack rule)');
  assert.strictEqual(items[0].isBackpack, true, '…and its backpack flag');
  assert.strictEqual(items[1].subcategory, 'Backpack 🎒>Pack Liner',
    'a pack LINER is gear IN the pack, not the pack, and is never refiled');
}

// ── A write that stores the bytes already stored is not a change ──
// The boot freeze (user report 2026-12-06: "too much recursion" in Firefox)
// was a read persisting a heal it had not actually altered, which announced,
// which re-mounted the Trip Dialer, which read the closet again. A write of
// identical bytes must therefore announce nothing.
{
  const row = { name: 'Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell' };
  const { sandbox, store, events } = load({ td_gear_closet: JSON.stringify([row]) });
  const items = sandbox.gearClosetStore.read();
  sandbox.gearClosetStore.write(items);
  assert.strictEqual(events.length, 0,
    'writing the bytes already stored announces nothing');
  sandbox.gearClosetStore.write(items.concat([{ name: 'Hat', category: 'Clothing 🧥' }]));
  assert.strictEqual(events.length, 1, 'a real change still announces exactly once');
  assert.strictEqual(JSON.parse(store.td_gear_closet).length, 2, 'and lands in storage');
}

// ── A SILENT write persists without announcing (the read path) ──
{
  const dirty = { name: 'Toothbrush', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Hygiene' };
  const { sandbox, store, events } = load({});
  sandbox.gearClosetStore.write([dirty], { silent: true });
  assert.strictEqual(events.length, 0,
    'silent: canonicalizing a read heals storage without waking listeners');
  assert.strictEqual(JSON.parse(store.td_gear_closet)[0].name, 'Toothbrush',
    '…while the heal still reaches storage');
}

console.log('gearClosetStore.read-heal.tests.js: all assertions passed');
