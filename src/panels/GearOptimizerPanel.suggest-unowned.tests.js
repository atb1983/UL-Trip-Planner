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
 * `td_gop_suggest_unowned = 0` the same view offers none of it. A missing or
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

test('turning the option off leaves only the gear the closet has', () => {
  const html = loadPanel({ td_gop_suggest_unowned: '0' }).GearOptimizerPanel.getContent({});
  assert.ok(/id="gop-suggest-toggle"[^>]*aria-pressed="false"/.test(html),
    'the control reads OFF');
  assert.ok(html.indexOf('Suggest gear I don’t own (OFF)') !== -1,
    'and says so in its label');
  assert.strictEqual(suggestionMarkers(html), 0,
    'with no catalogue recommendation drawn anywhere in the view');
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

test('a column whose picks the option hides says so instead of looking empty', () => {
  // User report 2026-12-10: "we are missing the recommendations for the sleep
  // category in some subcategories, i.e. bottom, top and pad". The catalogue has
  // an answer for all three at every band; the option was hiding it, and an
  // empty cell looked identical to a column with no answer at all.
  const off = loadPanel({
    td_gop_cat: 'Sleep', td_gop_style: 'overnight', td_gop_sim: '0',
    td_gop_suggest_unowned: '0',
  }).GearOptimizerPanel.getContent({});
  assert.strictEqual(suggestionMarkers(off), 0,
    'with the option off no catalogue chip is drawn');
  assert.ok(off.indexOf('gop-cell-add--advice') !== -1,
    'but the empty cells carry the reveal treatment, not the plain create ✚');
  for (const layer of ['bottom', 'top', 'pad']) {
    assert.ok(cellHasReveal(off, 'range2_5|any|' + layer),
      'the ' + layer + ' cell offers to show the picks it is withholding');
  }

  // …and that offer is true: turning the option on fills the same cells.
  const on = loadPanel({
    td_gop_cat: 'Sleep', td_gop_style: 'overnight', td_gop_sim: '0',
  }).GearOptimizerPanel.getContent({});
  assert.ok(suggestionMarkers(on) > 0, 'the catalogue picks are drawn once it is on');
  for (const layer of ['bottom', 'top', 'pad']) {
    assert.ok(!cellHasReveal(on, 'range2_5|any|' + layer),
      'and no cell offers a reveal for a pick it already shows (' + layer + ')');
  }
});
