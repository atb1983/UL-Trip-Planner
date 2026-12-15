/**
 * GearOptimizerPanel.cross-category.tests.js — matrix cross-category checks.
 *
 * Pins three defects found while auditing every category:
 *   • Other rows / the Multi-tool suggestion never matched the lowercase
 *     'other' column because GearKit publishes 'Other' (and Hygiene rows were
 *     routed to the generic Other role).
 *   • With all activities shown, the hiking activity was used to compute the
 *     requirement for every row, so Essentials Poles read MISSING on walking,
 *     cycling and running rows.
 *   • Shelter's chosen any-of system (tent / tarp / bivy) was not marked as
 *     required, so an unowned tent suggestion had no missing indicator.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();

function mount(cat, opts) {
  opts = opts || {};
  const state = {
    td_gop_cat: cat,
    td_gop_view: 'table',
    td_gop_mode: opts.mode || 'recommended',
    td_gop_sim: opts.sim || '0',
    td_gop_temp: String(opts.temp == null ? 10 : opts.temp),
    td_gop_weather: 'clear',
    td_gop_style: opts.style || 'overnight',
    td_gop_act: opts.act || 'all',
    td_gop_gaps: '1',
    td_gop_companion: '1',
  };
  const win = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => (k in state ? state[k] : null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: opts.closet || [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return win.GearOptimizerPanel.getContent({});
}

function headers(html) {
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  return [...head.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)]
    .map((m) => m[1].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ').trim());
}

function rowFor(html, band, act) {
  const rows = html.split('<tr class="gop-rule-row').slice(1);
  return rows.find((r) => r.includes('data-open-anatomy-temp="' + band + '"')
    && r.includes('data-open-anatomy-act="' + act + '"'))
    // A kit category projects one activity ('any') even when the matrix
    // control names hiking; the single band row is still the row to inspect.
    || rows.find((r) => r.includes('data-open-anatomy-temp="' + band + '"'));
}

function cells(row) {
  return [...String(row || '').matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
}

function cell(html, band, act, headerText) {
  const idx = headers(html).findIndex((h) => h.indexOf(headerText) !== -1);
  assert.notEqual(idx, -1, 'header "' + headerText + '" exists');
  return cells(rowFor(html, band, act))[idx] || '';
}

test('Other table renders the Multi-tool suggestion and owned rows in their role columns', () => {
  const suggested = mount('Other', { sim: '1', temp: 10, act: 'hiking' });
  const hs = headers(suggested);
  assert.ok(hs.some((h) => h.indexOf('Electronics') !== -1), 'Electronics column present');
  assert.ok(hs.some((h) => h.indexOf('Hygiene') !== -1), 'Hygiene column present');
  assert.ok(hs.some((h) => h.indexOf('Other') !== -1), 'Other column present');
  assert.ok(!hs.some((h) => /(^|\s)(Any|Comfort|Waste)\s+\d/.test(h)),
    'filing-only Any / Comfort / Waste columns are hidden (got ' + hs.join(' | ') + ')');
  assert.ok(suggested.indexOf('data-chip-sug="Multi-tool" data-chip-layer="Other"') !== -1,
    'the Multi-tool catalog row is rendered');

  const owned = mount('Other', {
    sim: '1', temp: 10, act: 'hiking',
    closet: [
      { name: 'Towel', category: 'Other 📦', subcategory: 'Other 📦>Comfort', bestForTemp: 'any', bestForActivity: 'any', weight: 100 },
      { name: 'Toothbrush', category: 'Other 📦', subcategory: 'Other 📦>Hygiene', bestForTemp: 'any', bestForActivity: 'any', weight: 20 },
      { name: 'Speaker', category: 'Other 📦', subcategory: 'Other 📦>Electronics', bestForTemp: 'any', bestForActivity: 'any', weight: 200 },
    ],
  });
  assert.ok(cell(owned, 'range8_12', 'hiking', 'Other').indexOf('Towel') !== -1,
    'Comfort-filed Towel lands in the Other role column');
  assert.ok(cell(owned, 'range8_12', 'hiking', 'Hygiene').indexOf('Toothbrush') !== -1,
    'Hygiene-filed Toothbrush lands in Hygiene');
  assert.ok(cell(owned, 'range8_12', 'hiking', 'Electronics').indexOf('Speaker') !== -1,
    'Electronics-filed Speaker lands in Electronics');
});

test('Essentials Poles are required on the hiking row only when all activities are shown', () => {
  const html = mount('Essentials', { sim: '0', act: 'all' });

  const hike = cell(html, 'range8_12', 'hiking', 'Poles');
  assert.ok(hike.indexOf('data-chip-sug="Trekking Poles"') !== -1,
    'hiking row offers Trekking Poles (got ' + hike.slice(0, 220) + ')');
  assert.ok(hike.indexOf('cell-req-indicator req-missing') !== -1,
    'hiking row flags the required poles slot as not in the closet');

  for (const act of ['walk', 'cycling', 'running']) {
    const c = cell(html, 'range8_12', act, 'Poles');
    assert.ok(c.indexOf('gop-cell-empty') !== -1,
      act + ' row leaves the optional Poles column empty (got ' + c.slice(0, 220) + ')');
    assert.ok(c.indexOf('data-chip-sug') === -1 && c.indexOf('req-missing') === -1
      && c.indexOf('cell-req-missing-slot') === -1,
    act + ' row does not mark Poles required or suggested');
  }
});

test('Shelter chosen any-of system marks the selected Tent cell as required', () => {
  const html = mount('Shelter', { sim: '1', temp: 10, act: 'hiking' });
  const tent = cell(html, 'range8_12', 'hiking', 'Tent');
  assert.ok(tent.indexOf('data-chip-sug="UL Trekking Pole Tent"') !== -1,
    'the selected tent system is offered (got ' + tent.slice(0, 220) + ')');
  assert.ok(tent.indexOf('cell-req-indicator req-missing') !== -1,
    'an unowned selected shelter system carries the required/missing indicator');
});
