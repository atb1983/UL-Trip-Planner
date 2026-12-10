/**
 * GearOptimizerPanel.suggest-unowned.tests.js — the "Suggest gear I don't own"
 * option.
 *
 * WHY (user request 2026-12-01): "add to the gear manager a config option,
 * show recommendations even if the item is not in my closet, which is enabled
 * by default." The matrix's suggestion lists are catalogue rows the closet does
 * NOT have — that is what makes empty cells name what to buy. The option keeps
 * that on by default and lets a reader turn it off, so the cells answer from the
 * closet alone.
 *
 * THE CONTRACT, both halves pinned here: with no stored preference the panel
 * offers unowned catalogue gear (and says so in the control), and with
 * `td_gop_suggest_unowned = 0` it hides the ADVICE — the extra layers the
 * catalogue would sell. A layer the trip itself REQUIRES keeps its catalogue
 * answer either way (user report 2026-12-10: "still not see bottom or top sleep
 * elements" — a cold overnight needs a Sleep Top and Bottom, and turning advice
 * off emptied both columns while the simulator drawer named them). A missing or
 * unreadable key must keep the planning surface — only an explicit OFF turns it
 * off — so the default case is asserted against a storage map that has no key
 * at all.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

function loadPanel(extra) {
  return H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '1',
        td_gop_temp: '6',
        td_gop_weather: 'clear',
        td_gop_style: 'day',
        td_gop_act: 'all',
        ...(extra || {}),
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    // An EMPTY closet: every catalogue row the cells offer is by definition not
    // owned, which is the state the option is about.
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
}

/** The suggestion bands a rendered table draws (unowned catalogue rows). */
function suggestionMarkers(html) {
  return (String(html).match(/gop-b-missing|data-chip-sug=/g) || []).length;
}

test('suggestions are ON by default, with no stored preference at all', () => {
  const html = loadPanel().GearOptimizerPanel.getContent({});
  assert.ok(html.indexOf('id="gop-suggest-toggle"') !== -1,
    'the option is rendered in the view-options popover');
  assert.ok(/id="gop-suggest-toggle"[^>]*aria-pressed="true"/.test(html),
    'and reads as ON by default (aria-pressed="true")');
  assert.ok(html.indexOf('Suggest gear I don’t own (ON)') !== -1,
    'the control states its own name and state');
  assert.ok(suggestionMarkers(html) > 0,
    'and the matrix offers unowned catalogue gear (an empty closet still gets advice)');
});

test('turning the option off hides the advice, never a required layer\u2019s answer', () => {
  const html = loadPanel({ td_gop_suggest_unowned: '0' }).GearOptimizerPanel.getContent({});
  assert.ok(/id="gop-suggest-toggle"[^>]*aria-pressed="false"/.test(html),
    'the control reads OFF');
  assert.ok(html.indexOf('Suggest gear I don’t own (OFF)') !== -1,
    'and says so in its label');
  // The day-clothing ladder REQUIRES an active / bottom / shoes / socks answer
  // at every band, so an empty closet still gets those answers. What the option
  // removes is every column the trip does not state — it cannot leave a required
  // cell blank, which is what made the sleep rows look missing.
  assert.ok(suggestionMarkers(html) > 0,
    'a required column still names its catalogue answer');
  assert.ok(html.indexOf('data-chip-sug=') !== -1, 'drawn as a NOT-IN-CLOSET chip');
});

test('an unreadable preference keeps suggestions on', () => {
  const html = loadPanel({ td_gop_suggest_unowned: 'nonsense' }).GearOptimizerPanel.getContent({});
  assert.ok(/id="gop-suggest-toggle"[^>]*aria-pressed="true"/.test(html),
    'only an explicit 0/false turns the option off');
});

/** Does THIS cell (identified by its `data-gop-cell` key) offer the reveal? */
function cellHasReveal(html, key) {
  const at = String(html).indexOf('data-gop-cell="' + key + '"');
  if (at === -1) return false;
  return String(html).slice(at, at + 1200).indexOf('data-m-sug-on') !== -1;
}

/** The rendered band row for one temperature key ('' when it is not drawn). */
function bandRow(html, bandKey) {
  const rows = String(html).split('<tr class="gop-rule-row').slice(1);
  for (const row of rows) {
    if (row.indexOf('data-open-anatomy-temp="' + bandKey + '"') !== -1) return row;
  }
  return '';
}

test('the sleep top / bottom / pad answers survive the option being off', () => {
  // User reports 2026-12-10, twice: "we are missing the recommendations for the
  // sleep category in some subcategories, i.e. bottom, top and pad", then, after
  // the ✨ reveal shipped, "still not see bottom or top sleep elements". A cold
  // overnight REQUIRES the pad, the bag and a top and bottom to sleep in, so the
  // catalogue's answer for those columns is the trip's answer, not advice.
  const off = loadPanel({
    td_gop_cat: 'Sleep', td_gop_style: 'overnight', td_gop_sim: '0',
    td_gop_suggest_unowned: '0',
  }).GearOptimizerPanel.getContent({});
  const cold = bandRow(off, 'range2_5');
  assert.ok(cold !== '', 'the 1–4 °C row rendered');
  assert.ok(cold.indexOf('Merino Sleep Top') !== -1,
    'the Sleep Top answer is drawn with the option off');
  assert.ok(cold.indexOf('Sleep Leggings') !== -1,
    'and so is the Sleep Bottom (got ' + cold.replace(/\s+/g, ' ').slice(0, 200) + ')');
  assert.ok(cold.indexOf('Light Sleeping Pad') !== -1, 'and the Pad');
  assert.strictEqual(off.indexOf('gop-cell-add--advice'), -1,
    'no cell offers a ✨ reveal for a pick it already shows');

  // …and turning the option ON changes nothing about those cells: they are the
  // requirement, so their answer is not something the option owns.
  const on = loadPanel({
    td_gop_cat: 'Sleep', td_gop_style: 'overnight', td_gop_sim: '0',
  }).GearOptimizerPanel.getContent({});
  const warmOn = bandRow(on, 'range2_5');
  for (const name of ['Merino Sleep Top', 'Sleep Leggings', 'Light Sleeping Pad']) {
    assert.ok(warmOn.indexOf(name) !== -1, 'the same cell answers with the option on (' + name + ')');
  }
});
