/**
 * GearTaxonomy.tests.js — unit tests for the canonical gear category taxonomy
 * (src/services/GearTaxonomy.mjs).
 *
 * Covers: category normalization (legacy/emoji-suffixed/renamed labels),
 * the Sleep→Shelter reclassification of legacy tent data, and the
 * label/icon/color/storage-id resolvers (including the unknown-category
 * raw-label pass-through).
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadTaxonomy() {
  const source = fs.readFileSync(path.join(__dirname, 'GearTaxonomy.mjs'), 'utf8')
    .replace(/^\s*export\s+[^;]+;\s*$/gm, '');
  const window = {};
  window.window = window;
  const sandbox = { window, console };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'GearTaxonomy.mjs' });
  return window.GearTaxonomy;
}

function run() {
  const t = loadTaxonomy();
  assert.ok(t, 'window.GearTaxonomy bridge is set');

  const norm = (v) => JSON.parse(JSON.stringify(v));

  // ── normalizeCategory ───────────────────────────────────────────────
  assert.equal(t.normalizeCategory('Clothing 🧥'), 'Clothing', 'emoji-suffixed key → bare key');
  assert.equal(t.normalizeCategory('Clothing'), 'Clothing', 'bare key is canonical');
  assert.equal(t.normalizeCategory('Nutrition 🍳'), 'Cook & Hydration', 'renamed Nutrition → Cook & Hydration');
  assert.equal(t.normalizeCategory('Nutrition'), 'Cook & Hydration', 'bare legacy Nutrition → Cook & Hydration');
  assert.equal(t.normalizeCategory('Cook'), 'Cook & Hydration', 'legacy Cook → Cook & Hydration');
  assert.equal(t.normalizeCategory('Cook & Hydration'), 'Cook & Hydration', 'new label is canonical');
  assert.equal(t.normalizeCategory('Shelter'), 'Shelter', 'Shelter is canonical');
  assert.equal(t.normalizeCategory('Sleep 🛌'), 'Sleep', 'emoji-suffixed Sleep');
  assert.equal(t.normalizeCategory('Essentials 🧭'), 'Essentials', 'emoji-suffixed Essentials');
  assert.equal(t.normalizeCategory('Companion 🐕'), 'Companion', 'emoji-suffixed Companion');
  assert.equal(t.normalizeCategory('01. Clothing - Layer 1 (Thermal)'), 'Clothing', 'numbered fixture key strips prefix');
  assert.equal(t.normalizeCategory('Footwear'), 'Footwear', 'unknown label stays raw (no misleading merge)');
  assert.equal(t.normalizeCategory(''), 'Other', 'empty label → Other');

  // ── resolveCategory (Sleep→Shelter reclassification) ───────────────
  assert.equal(t.resolveCategory({ category: 'Sleep', name: 'Quilt' }), 'Sleep', 'sleep bag stays Sleep');
  assert.equal(t.resolveCategory({ category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Tent' }), 'Shelter', 'legacy Sleep>Tent → Shelter');
  assert.equal(t.resolveCategory({ category: 'Sleep', name: 'Zpacks Duplex Tent' }), 'Shelter', 'tent name → Shelter');
  assert.equal(t.resolveCategory({ category: 'Sleep', subcategory: 'Sleep 🛌>Pad' }), 'Sleep', 'sleep pad stays Sleep');
  assert.equal(t.resolveCategory({ category: 'Shelter', name: 'DCF Tarp' }), 'Shelter', 'shelter category stays Shelter');

  // ── resolvers ───────────────────────────────────────────────────────
  assert.equal(t.label('Nutrition'), 'Cook & Hydration', 'label resolves renamed key');
  assert.equal(t.label('Footwear'), 'Footwear', 'unknown label passes through raw');
  assert.equal(t.icon('Shelter'), '⛺', 'Shelter icon');
  assert.equal(t.icon('Essentials'), '🧭', 'Essentials icon canonical (🧭)');
  assert.equal(t.icon('Unknown Category'), '📦', 'unknown icon → box fallback');
  assert.equal(t.color('Cook & Hydration'), '#f472b6', 'Cook & Hydration color');
  assert.equal(t.color('Unknown Category'), '#94a3b8', 'unknown color → neutral fallback');
  assert.equal(t.storageId('Shelter'), 'Shelter ⛺', 'storage id is emoji-suffixed');
  assert.equal(t.storageId('Cook & Hydration'), 'Cook & Hydration 🍳', 'storage id carries the icon');

  // ── order ───────────────────────────────────────────────────────────
  // The pack LEADS. It is the primary carry, so its closet chip row, its pack
  // tab and the optimizer's rail entry come before every other category — and
  // it is in the planned set because the engine publishes a carry
  // recommendation for every trip, which a category outside `ORDER` cannot
  // render (the optimizer builds its columns from `subs`).
  assert.deepEqual(norm(t.ORDER.slice()), ['Backpack', 'Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'],
    'canonical display order, pack first');

  // Clothing subcategories follow the body-part progression (user request) —
  // this is the SINGLE source of truth that GearOptimizerPanel, the Gear
  // edit dialog and GearPackWidget mirror, so a drift here reorders every
  // surface.
  assert.deepEqual(norm(t.subs('Clothing')),
    ['Accessories', 'Gloves', 'Active Layer', 'Static', 'Shell', 'Bottoms', 'Socks', 'Shoes'],
    'Clothing subcategories ordered head → torso → legs → bottom/feet');
  // The renamed subcategory VALUE (user request: "rename it anywhere else we
  // still show Camp Layer"). The old token is DATA — it is on every item saved
  // before the rename — so it must keep normalizing, and the map that owns it
  // is this one (`SUBCATEGORY_ALIASES`), read by the display seams, the edit
  // dialog and the one-pass store migration alike.
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Camp Layer'), 'Clothing 🧥>Static',
    'a stored Camp Layer token normalizes to Static, parent preserved');
  assert.equal(t.normalizeSubcategory('Camp Layer'), 'Static', '...and so does a bare token');
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Static'), 'Clothing 🧥>Static', 'Static is idempotent');
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Shell'), 'Clothing 🧥>Shell',
    'a subcategory this taxonomy does not rename is untouched');
  assert.equal(t.normalizeSubcategory(''), '', 'empty stays empty');
  assert.equal(t.normalizeSubcategoryValue(['Clothing 🧥>Camp Layer', 'Clothing 🧥>Shell']).join('|'),
    'Clothing 🧥>Static|Clothing 🧥>Shell', 'the array shape is preserved');
  assert.equal(t.normalizeSubcategoryValue('Clothing 🧥>Camp Layer;Sleep 🫌>Bag'),
    'Clothing 🧥>Static;Sleep 🫌>Bag', "the ';'-joined string shape is preserved");
  // A backpack is its own CATEGORY, not an Essentials subcategory (user
  // request: "Backpack has its own category called Backpack … remove the
  // Essentials > Backpack subcategory"). The legacy stored value still has to
  // resolve to it, and the descriptor is the one owner of its four facts.
  assert.ok(t.subs('Essentials').indexOf('Pack') === -1,
    'Essentials no longer offers a Pack subcategory');
  assert.equal(t.BACKPACK.key, 'Backpack', 'the Backpack category exists as its own key');
  assert.equal(t.BACKPACK.storageId, 'Backpack 🎒', 'and carries the stored (emoji-suffixed) form');
  assert.equal(t.BACKPACK.icon, '🎒', 'one owner for its icon…');
  assert.equal(t.BACKPACK.color, '#2dd4bf', '…and its colour');
  assert.equal(t.ORDER.indexOf('Backpack'), 0,
    'and it LEADS the engine-planned ORDER — a category outside ORDER cannot be planned for, and the pack is planned for every trip');
  assert.equal(t.ORDER.indexOf('Backpack'), t.BACKPACK.key === 'Backpack' ? 0 : -1,
    'the descriptor key and the ORDER entry are the same name');
  // The category entry READS the descriptor rather than restating it, so the
  // four facts have one owner — and the stored (emoji-suffixed) id resolves
  // through the enum instead of falling back to its own raw label, which is
  // what makes `label/icon/color/subs` reachable for a real closet row.
  assert.deepEqual(norm(t.subs('Backpack')), ['Pack'],
    'the category declares the ONE subcategory a stored backpack carries (Pack), which is the optimizer\'s carry column');
  assert.equal(t.icon('Backpack'), t.BACKPACK.icon, 'the category icon is the descriptor icon');
  assert.equal(t.color('Backpack'), t.BACKPACK.color, '…the colour likewise');
  assert.equal(t.label('Backpack 🎒'), 'Backpack', 'the stored emoji-suffixed id resolves to the canonical label');
  assert.equal(t.icon('Backpack 🎒'), t.BACKPACK.icon, '…and its icon');
  assert.equal(t.color('Backpack 🎒'), t.BACKPACK.color, '…and its colour');
  assert.deepEqual(norm(t.subs('Backpack 🎒')), ['Pack'], '…and its subs');
  assert.equal(t.storageId('Backpack'), t.BACKPACK.storageId,
    'and the storage id the descriptor publishes is the one the enum computes');
  assert.equal(t.normalizeCategory('Backpack 🎒'), 'Backpack',
    'the stored category label normalizes onto the key (so the enum, not the raw string, answers)');
  // Still a category, not an Essentials sub — and the neighbours are untouched.
  assert.equal(t.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack Liner' }), 'Essentials',
    'a Pack Liner is not a backpack, so it stays Essentials');
  assert.equal(t.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' }), 'Backpack',
    'a legacy Essentials>Pack item resolves to the Backpack category');
  assert.equal(t.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Navigation' }), 'Essentials',
    '…while every other Essentials item stays Essentials');
  assert.equal(t.resolveCategory({ name: 'Osprey Aether 60', category: 'Essentials 🧭', isBackpack: true }), 'Backpack',
    'the explicit flag answers Backpack even with no sub');
  assert.equal(t.resolveCategory({ category: 'Backpack 🎒' }), 'Backpack',
    'a standalone Backpack category resolves to itself');
  // The anchored rule: a Companion 'Dog Pack' and an Essentials 'Pack Liner'
  // are NOT backpacks (the same exclusion the pack's own detector uses).
  assert.equal(t.isBackpackSubcategory('Companion 🐕>Dog Pack'), false,
    'a Dog Pack sub is not a backpack');
  assert.equal(t.isBackpackSubcategory('Essentials 🧭>Pack Liner'), false,
    'a Pack Liner sub is not a backpack');
  assert.equal(t.isBackpackSubcategory('Essentials 🧭>Pack'), true,
    'the Pack sub itself is');
  assert.deepEqual(norm(t.subs('Shelter')),
    ['Tent', 'Tarp', 'Bivy', 'Groundsheet', 'Footprint', 'Stakes'],
    'Shelter subs keep their canonical order');
}

run();
console.log('GearTaxonomy.tests.js: all assertions passed');
