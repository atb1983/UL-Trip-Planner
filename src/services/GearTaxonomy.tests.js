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
  assert.deepEqual(norm(t.ORDER.slice()), ['Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'],
    'canonical display order');

  // Clothing subcategories follow the body-part progression (user request) —
  // this is the SINGLE source of truth that GearOptimizerPanel, the Gear
  // edit dialog and GearPackWidget mirror, so a drift here reorders every
  // surface.
  assert.deepEqual(norm(t.subs('Clothing')),
    ['Accessories', 'Gloves', 'Active Layer', 'Camp Layer', 'Shell', 'Bottoms', 'Socks', 'Shoes'],
    'Clothing subcategories ordered head → torso → legs → bottom/feet');
  assert.deepEqual(norm(t.subs('Shelter')),
    ['Tent', 'Tarp', 'Bivy', 'Groundsheet', 'Footprint', 'Stakes'],
    'Shelter subs keep their canonical order');
}

run();
console.log('GearTaxonomy.tests.js: all assertions passed');
