/**
 * GearOptimizerPanel.catalogue-advice.tests.js — catalogue advice is ALWAYS on.
 *
 * WHY (user request 2026-12-10): "hide this. and leave it always ON" — of the
 * panel's old "Suggest gear I don't own (OFF)" control. Turning it off emptied
 * columns the trip itself requires, so a reader with an empty closet saw no
 * Sleep Top or Bottom at all while the simulator drawer named them (the two
 * earlier reports on the same rows). The option is retired, its storage key is
 * ignored rather than reinterpreted, and the ✨ reveal it needed is gone: an
 * empty cell is now either a layer the catalogue has no answer for, or a layer
 * the trip does not ask for.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();

function loadPanel(extra) {
  return H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Sleep',
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '0',
        td_gop_temp: '6',
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: 'all',
        ...(extra || {}),
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    // An EMPTY closet: every catalogue row the cells draw is by definition not
    // owned, which is exactly the state the retired option used to silence.
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
}

/** The rendered band row for one temperature key ('' when it is not drawn). */
function bandRow(html, bandKey) {
  const rows = String(html).split('<tr class="gop-rule-row').slice(1);
  for (const row of rows) {
    if (row.indexOf('data-open-anatomy-temp="' + bandKey + '"') !== -1) return row;
  }
  return '';
}

test('the view options no longer offer a suggestion toggle', () => {
  const html = loadPanel().GearOptimizerPanel.getContent({});
  assert.strictEqual(html.indexOf('id="gop-suggest-toggle"'), -1,
    'the control is gone from the view-options popover');
  assert.strictEqual(html.indexOf('Suggest gear I don’t own'), -1,
    'and so is its label');
  assert.strictEqual(html.indexOf('gop-cell-add--advice'), -1,
    'no cell offers the ✨ reveal the retired option needed');
});

test('a stored OFF from the retired option is ignored', () => {
  const html = loadPanel({ td_gop_suggest_unowned: '0' }).GearOptimizerPanel.getContent({});
  const cold = bandRow(html, 'range2_5');
  assert.ok(cold !== '', 'the 1–4 °C row rendered');
  assert.ok(cold.indexOf('Merino Sleep Top') !== -1,
    'the Sleep Top answer is drawn anyway');
  assert.ok(cold.indexOf('Sleep Leggings') !== -1,
    'and so is the Sleep Bottom (got ' + cold.replace(/\s+/g, ' ').slice(0, 200) + ')');
  assert.ok(cold.indexOf('Light Sleeping Pad') !== -1, 'and the Pad');
});

test('catalogue advice is drawn with no stored preference at all', () => {
  const html = loadPanel({ td_gop_suggest_unowned: null }).GearOptimizerPanel.getContent({});
  assert.ok(bandRow(html, 'range5_8').indexOf('Light Sleep Tee') !== -1,
    'the 5–8 °C row names the Light Sleep Tee');
});
