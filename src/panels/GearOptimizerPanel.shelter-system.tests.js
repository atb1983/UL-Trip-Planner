/**
 * GearOptimizerPanel.shelter-system.tests.js — ONE shelter system per band row.
 *
 * WHY (user report 2026-12-10): "in recommendations or ultralight mode, we cannot
 * recommend a bivvy, a tarp and a tent at the same time ! depending on the weather
 * conditions we can recommend the best fit." Shelter's tent / tarp / bivy are ONE
 * role with three answers, so they form an `anyOf` group — and every member of a
 * group was admitted to the off-band fill, which is how the matrix drew a bivy
 * beside a tarp beside a tent in every single band row.
 *
 * The band is the condition that picks between them. `GearKit.shelterSystemForBand`
 * (band × mode) already answers that for the pack, the Active Trip list and the
 * kit cards; `_resolveCell` now reads the same seam per band row, so the losing
 * columns draw nothing. The pinned Any-temperature row and Manual mode are
 * deliberately exempt — see the gate's comment in GearOptimizerPanel.mjs.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();

const SHELTER_LAYERS = ['bivy', 'tarp', 'tent'];

function shelterItem(id, name, sub, bestForTemp) {
  return {
    id,
    name,
    category: 'Shelter',
    subcategory: 'Shelter>' + sub,
    // The panel reads `bestForTemp` / `bestForActivity` off the closet row;
    // `GearKit.splitMulti` separates on ';' (not ',').
    bestForTemp,
    bestForActivity: 'any',
    weight: 300,
    tags: [],
  };
}

const ITEMS = [
  shelterItem(129, 'TYVEK Bivy bag', 'Bivy', 'range5_8;range8_12;range12_15;gt18'),
  shelterItem(53, 'Tarp Camo - Poncho 3 in 1', 'Tarp', 'any'),
  shelterItem(106, 'Net Tent Ultralight', 'Tent', 'range0_2;range2_5;range5_8'),
  shelterItem(87, 'Lanshan Footprint', 'Ground', 'any'),
  shelterItem(117, 'Bag - Tent Stakes + Spade', 'Stakes', 'any'),
];

function shelterMatrix(mode) {
  return H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Shelter',
        td_gop_view: 'table',
        td_gop_mode: mode,
        td_gop_sim: '0',
        td_gop_temp: '6',
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: 'all',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: ITEMS,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  }).GearOptimizerPanel.getContent({});
}

/** Every band row's shelter chips: { bandKey: ['tent', …] }. */
function shelterByBand(html) {
  const out = {};
  for (const row of String(html).split('<tr class="gop-rule-row').slice(1)) {
    const bandKey = (/data-gop-cell="([^|"]*)/.exec(row) || [])[1];
    if (!bandKey) continue;
    out[bandKey] = [...row.matchAll(/data-chip-layer="([a-z-]+)"/g)]
      .map((m) => m[1])
      .filter((layer) => SHELTER_LAYERS.indexOf(layer) !== -1);
  }
  return out;
}

test('a no-activity category draws one row per temperature without redundant group headers', () => {
  // User request 2026-12-15: hide the temperature group header when there is
  // only one row under it (Shelter has no activity axis, so each band is one
  // row that already states its temperature).
  const html = shelterMatrix('recommended');
  const headers = (html.match(/class="gop-temp-group" style=/g) || []).length;
  const rows = (html.match(/class="gop-rule-row"/g) || []).length;
  assert.equal(headers, 0, 'no temperature group header when a band has one row');
  assert.ok(rows >= 8, 'the band rows still render (' + rows + ')');
});

test('Recommended draws one shelter system per band, the one the band asks for', () => {
  const byBand = shelterByBand(shelterMatrix('recommended'));
  const bands = Object.keys(byBand).filter((k) => k !== 'any');
  assert.ok(bands.length >= 8, 'the full band matrix rendered (' + bands.length + ' bands)');

  for (const band of bands) {
    // DISTINCT SYSTEMS, not chip count: one cell may still hold an owned reuse
    // BESIDE a catalogue suggestion for the same system. That is a separate
    // (pre-existing) question about gap-filling a covered layer; what must never
    // happen again is two DIFFERENT systems answering one band.
    const systems = [...new Set(byBand[band])];
    assert.ok(systems.length <= 1,
      band + ' draws ' + systems.length + ' shelter systems: ' + JSON.stringify(systems));
  }
  assert.deepEqual([...new Set(byBand.gt18)], ['bivy'], 'above 18 °C the bivy is the system');
  assert.deepEqual([...new Set(byBand.range5_8)], ['tent'], 'at 5–8 °C the tent is the system');
});

test('Ultralight picks the lighter system where the strategy differs (15–18 °C → tarp)', () => {
  const byBand = shelterByBand(shelterMatrix('ultralight'));
  assert.deepEqual([...new Set(byBand.range15_18)], ['tarp'], 'Ultralight swaps the tent for the tarp at 15–18 °C');
  assert.deepEqual([...new Set(byBand.gt18)], ['bivy'], 'and takes the bivy above 18 °C');
  for (const band of Object.keys(byBand)) {
    assert.ok(new Set(byBand[band]).size <= 1, band + ' still lists one system in Ultralight');
  }
});

test('Manual is the closet, not advice — nothing is hidden from it', () => {
  const byBand = shelterByBand(shelterMatrix('manual'));
  assert.deepEqual(byBand.range5_8.slice().sort(), ['bivy', 'tent'],
    'both owned systems still show in their own columns');
});
