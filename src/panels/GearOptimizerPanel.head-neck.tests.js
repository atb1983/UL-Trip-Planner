/**
 * GearOptimizerPanel.head-neck.tests.js — the matrix recommends a HEAD item and
 * a NECK item together through the cold bands.
 *
 * WHY (user direction 2026-12-02: "in recommendation mode (gear optimizer and
 * gear engine) should recommend neck and head gear items for under 5-8º
 * degrees (including that range too)"): the columns were split (Head, Neck) but
 * the beanie stopped rating at 2–5 °C, so a 5–8 °C row drew a buff in Neck and
 * left Head empty — a head column with nothing to say on the band that asks for
 * a light hat. The catalogue and the accessory projection now answer both.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();

function matrix(temp, mode) {
  const panel = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: mode,
        td_gop_sim: '1',
        td_gop_temp: String(temp),
        td_gop_weather: 'clear',
        td_gop_style: 'day',
        td_gop_act: 'all',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return panel.GearOptimizerPanel.getContent({});
}

/** The accessory chips each activity's row draws, for one temperature group. */
function accByAct(html, band) {
  const out = {};
  const rows = html.split('<tr class="gop-rule-row"').slice(1);
  for (const row of rows) {
    const bandM = /data-open-anatomy-temp="([^"]+)"/.exec(row);
    if (!bandM || bandM[1] !== band) continue;
    const actM = /data-open-anatomy-act="([^"]+)"/.exec(row);
    const names = [];
    const re = /data-chip-(?:sug|id)="([^"]+)" data-chip-layer="acc"/g;
    let m;
    while ((m = re.exec(row))) names.push(m[1]);
    out[actM ? actM[1] : '?'] = names;
  }
  return out;
}

/** Mount the full (simulator-off) matrix for one owned closet. */
function fullMatrix(closet, act = 'running') {
  const panel = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '0',
        td_gop_simcollapsed: '1',
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: act,
        td_gop_gaps: '1',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: closet,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return panel.GearOptimizerPanel.getContent({});
}

/** Each column's cell HTML for one band × activity row. */
function rowCells(html, band, act) {
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  const labels = [];
  head.replace(/<\/span>([^<]*)<span class="gop-col-count"/g, (m, label) => {
    labels.push(label.trim());
    return m;
  });
  const rows = html.split('<tr class="gop-rule-row"').slice(1);
  const row = rows.find((r) => r.includes('data-open-anatomy-temp="' + band + '"')
    && r.includes('data-open-anatomy-act="' + act + '"'));
  if (!row) return {};
  const tds = row.split('</td>');
  const out = {};
  for (let i = 0; i < labels.length; i++) out[labels[i]] = tds[i + 1] || '';
  return out;
}

const COLD_ACCESSORY_CLOSET = [
  { name: 'Blue Green Kiprun Running Warm+ v2 Hat', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Head', bestForTemp: 'lt0;range0_2;range2_5;range5_8', bestForActivity: 'any', weight: 18 },
  { name: 'Cap Red Adidas', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Head', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 52 },
  { name: 'Blue Neck Warmer Merino', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Neck', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 54 },
  { name: 'Running Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'any', bestForActivity: 'running', weight: 612 },
];

test('recommended full matrix: Neck answers the cold bands and stays empty on warm ones', () => {
  const html = fullMatrix(COLD_ACCESSORY_CLOSET);

  const headWarm = rowCells(html, 'gt18', 'running');
  assert.ok(headWarm.Head && headWarm.Head.indexOf('Cap Red Adidas') !== -1,
    'precondition: the owned Head hat answers the warm band');

  for (const band of ['lt0', 'range0_2']) {
    const cells = rowCells(html, band, 'running');
    assert.ok(cells.Neck && cells.Neck.indexOf('Blue Neck Warmer Merino') !== -1,
      band + ': the Neck cell names the owned off-band neck warmer (got ' + (cells.Neck || '').slice(0, 200) + ')');
    assert.ok(cells.Neck.indexOf('gop-chip-reuse') !== -1,
      band + ': Neck shows the risky reuse, not an empty cell');
    assert.equal(cells.Neck.indexOf('data-chip-sug="Buff / Neck Gaiter"'), -1,
      band + ': an owned reuse suppresses the Buff / Neck Gaiter placeholder suggestion');
    assert.ok(cells.Neck.indexOf('gop-cell-empty') === -1,
      band + ': the Neck cell is filled');
    assert.ok(cells.Head && cells.Head.indexOf('Blue Green Kiprun Running Warm+ v2 Hat') !== -1,
      band + ': the Head cell still answers from its own filing sub');
  }

  for (const band of ['range2_5', 'range5_8', 'range8_12']) {
    const cells = rowCells(html, band, 'running');
    assert.ok(cells.Neck && cells.Neck.indexOf('Blue Neck Warmer Merino') !== -1,
      band + ': the in-band neck warmer answers Neck');
    assert.ok(cells.Neck.indexOf('gop-chip-reuse') === -1,
      band + ': the in-band neck warmer is a direct hit, not a reuse');
  }

  for (const band of ['range12_15', 'range15_18', 'gt18']) {
    const cells = rowCells(html, band, 'running');
    assert.ok(cells.Neck && cells.Neck.indexOf('gop-cell-empty') !== -1,
      band + ': Neck stays empty where no neck answer is rated/asked (got ' + (cells.Neck || '').slice(0, 160) + ')');
    assert.ok(cells.Neck.indexOf('Blue Neck Warmer Merino') === -1
      && cells.Neck.indexOf('Buff / Neck Gaiter') === -1,
      band + ': no cold neck stretch or suggestion leaks into the warm band');
    assert.ok(cells.Neck.indexOf('cell-req-missing-slot') === -1,
      band + ': the empty Neck cell is not flagged as a missing required slot while Head covers the accessory role');
  }
});

test('recommended full matrix: Shoes shows the any-temp Running Shoes in every band without a rated shoe', () => {
  const html = fullMatrix(COLD_ACCESSORY_CLOSET);
  for (const band of ['lt0', 'range0_2', 'range2_5', 'range5_8']) {
    const cells = rowCells(html, band, 'running');
    assert.ok(cells.Shoes && cells.Shoes.indexOf('Running Shoes') !== -1,
      band + ': the required Shoes cell names the owned any-temp Running Shoes (got ' + (cells.Shoes || '').slice(0, 200) + ')');
    assert.ok(cells.Shoes.indexOf('cell-req-indicator req-filled') !== -1,
      band + ': Running Shoes carries the required/equipped state, not an empty plus');
    assert.ok(cells.Shoes.indexOf('gop-cell-empty') === -1,
      band + ': the Shoes cell is filled');
  }
});

for (const mode of ['recommended', 'ultralight']) {
  test(`${mode}: a 5–8 °C row draws a head item AND a neck item`, () => {
    const rows = accByAct(matrix(6, mode), 'range5_8');
    assert.deepEqual(Object.keys(rows).sort(), ['cycling', 'hiking', 'running', 'walk'],
      'the 5–8 °C group renders its four activity rows (got ' + JSON.stringify(rows) + ')');
    for (const act of ['walk', 'hiking', 'running']) {
      assert.ok(rows[act].indexOf('Warm Beanie') !== -1,
        act + ' draws the head item (got ' + JSON.stringify(rows[act]) + ')');
      assert.ok(rows[act].indexOf('Buff / Neck Gaiter') !== -1,
        act + ' draws the neck item beside it (got ' + JSON.stringify(rows[act]) + ')');
    }
    assert.ok(rows.cycling.indexOf('Cycling Beanie') !== -1,
      'cycling draws its beanie (got ' + JSON.stringify(rows.cycling) + ')');
    assert.ok(rows.cycling.indexOf('Cycling Buff') !== -1,
      'and its buff (got ' + JSON.stringify(rows.cycling) + ')');
  });

  test(`${mode}: 9–12 °C keeps the neck answer and drops the beanie`, () => {
    const rows = accByAct(matrix(10, mode), 'range8_12');
    for (const act of ['walk', 'hiking', 'running']) {
      assert.ok(rows[act].indexOf('Warm Beanie') === -1,
        act + ' is past the beanie’s rating (got ' + JSON.stringify(rows[act]) + ')');
      assert.ok(rows[act].indexOf('Buff / Neck Gaiter') !== -1,
        act + ' still draws the neck item (got ' + JSON.stringify(rows[act]) + ')');
    }
  });
}
