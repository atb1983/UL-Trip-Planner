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
