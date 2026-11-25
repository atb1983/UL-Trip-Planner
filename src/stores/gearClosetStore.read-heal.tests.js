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

function stripModuleSyntax(src) {
  return src
    .replace(/^\s*export\s*\{[^}]*\};\s*$/gm, '')
    .replace(/^\s*export\s+default[^\n]*\n/gm, '')
    .replace(/^\s*export\s+const\s+/gm, 'const ');
}

function load(seed) {
  const store = Object.assign({}, seed);
  const sandbox = {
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
    dispatchEvent: () => {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripModuleSyntax(fs.readFileSync(TAX_PATH, 'utf8')), sandbox, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripModuleSyntax(fs.readFileSync(STORE_PATH, 'utf8')), sandbox, { filename: 'gearClosetStore.mjs' });
  return { sandbox, store };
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

console.log('gearClosetStore.read-heal.tests.js: all assertions passed');
