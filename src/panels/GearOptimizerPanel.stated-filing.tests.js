/**
 * GearOptimizerPanel.stated-filing.tests.js — the assigned category + subcategory
 * is the ONLY source of truth.
 *
 * WHY (user rule 2026-12-10): "the assigned category and subcategory is the only
 * 1 source of truth! don't guess subcategories after an item is imported and
 * assigned a category and subcategory." A "Survival Emergency  Silver Mat/tarp"
 * filed Sleep › Accessories (its tarp tag removed) was still drawn in the Shelter
 * matrix under Tarp, with Shelter / Tarp badges on its chip: `resolveCategory`'s
 * legacy Sleep→Shelter heal read the word "tarp" in the NAME and outvoted the
 * filing. The filing wins now; the name only answers a row whose sub says
 * nothing, which is what the legacy 'Sleep 🛌 > Tent' rows need.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();

const MAT_TARP = {
  id: 401,
  name: 'Survival Emergency  Silver Mat/tarp',
  category: 'Sleep 🛌',
  subcategory: 'Sleep 🛌>Accessories',
  weight: 50,
  temp: ['any'],
  act: ['any'],
  tags: [],
};

function matrix(catKey) {
  return H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: catKey,
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '0',
        td_gop_temp: '6',
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: 'all',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: [MAT_TARP],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  }).GearOptimizerPanel.getContent({});
}

/** The layer column of THIS item's chip, when a matrix cell draws it. */
function chipLayerFor(html, name) {
  const re = /<span class="gop-chip[^"]*"[^>]*data-chip-layer="([a-z-]+)"[^>]*title="([^"]*)"/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[2].indexOf(name) === 0) return m[1];
  }
  return null;
}

test('a Sleep › Accessories item is not re-filed as Shelter › Tarp from its name', () => {
  const sleep = matrix('Sleep');
  assert.strictEqual(chipLayerFor(sleep, 'Survival Emergency'), 'acc',
    'the item draws in the Sleep ACCESSORIES column, as filed');

  const shelter = matrix('Shelter');
  assert.strictEqual(chipLayerFor(shelter, 'Survival Emergency'), null,
    'and the Shelter matrix draws no chip for it — not under Tarp, not anywhere');
});
