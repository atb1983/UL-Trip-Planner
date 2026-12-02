/**
 * GearOptimizerPanel.pack-spec-prefill.tests.js — a recommended PACK opens the
 * create dialog with its liters and comfort load filled in.
 *
 * WHY (user request 2026-12-02, on a recommended `Running Belt 1 L` chip):
 * "make sure that those suggestions got filled in the liters and capacity and
 * confort weight. this should be applicable to any PACK item recommended by the
 * engine". `isBackpack` / `capacityL` / `comfortWeightG` are the closet's own
 * pack columns, so a recommendation has to state them the way it states its
 * weight — the chip's "Add to Closet" opened the dialog on two empty boxes
 * while every other field was already populated.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const evt = (el) => ({ type: 'click', target: el, preventDefault() {}, stopPropagation() {} });

/** The prefill the panel hands the Add Gear dialog for one suggestion chip. */
function prefillFor(name) {
  const captured = [];
  const map = {
    td_gop_cat: 'Backpack',
    td_gop_view: 'table',
    td_gop_mode: 'recommended',
    // Simulator OFF: the complete catalogue answer, so every carry row is on
    // screen whichever activity the closed drawer left behind.
    td_gop_sim: '0',
    td_gop_temp: '5',
    td_gop_weather: 'clear',
    td_gop_style: 'overnight',
    td_gop_act: 'all',
  };
  const win = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => (k in map ? map[k] : null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem: (p) => { captured.push(p); }, API: null,
  });
  const slot = H.createMockElement('div');
  win.GearOptimizerPanel.mount(slot, {});
  let chip = null;
  for (const c of slot.querySelectorAll('[data-chip-sug]')) {
    if (c.getAttribute('data-chip-sug') === name) chip = c;
  }
  assert.ok(chip, name + ': the suggestion chip is drawn');
  chip.dispatchEvent(evt(chip));
  const pop = slot.querySelector('.gop-chip-pop');
  assert.ok(pop && pop.classList.contains('gop-open'), name + ': the item popover opens');
  const add = pop.querySelector('[data-pop-action="add"]');
  assert.ok(add, name + ': the popover ships Add to Closet');
  add.dispatchEvent(evt(add));
  assert.equal(captured.length, 1, name + ': Add to Closet opens the create dialog once');
  return captured[0];
}

/** The rendered HTML of one suggestion chip's item popover. */
function popoverFor(name) {
  const map = {
    td_gop_cat: 'Backpack',
    td_gop_view: 'table',
    td_gop_mode: 'recommended',
    td_gop_sim: '0',
    td_gop_temp: '5',
    td_gop_weather: 'clear',
    td_gop_style: 'overnight',
    td_gop_act: 'all',
  };
  const win = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => (k in map ? map[k] : null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  const slot = H.createMockElement('div');
  win.GearOptimizerPanel.mount(slot, {});
  let chip = null;
  for (const c of slot.querySelectorAll('[data-chip-sug]')) {
    if (c.getAttribute('data-chip-sug') === name) chip = c;
  }
  assert.ok(chip, name + ': the suggestion chip is drawn');
  chip.dispatchEvent(evt(chip));
  const pop = slot.querySelector('.gop-chip-pop');
  assert.ok(pop, name + ': the item popover renders');
  return String(pop.innerHTML || '');
}

test('the pack popover shows capacity and comfort weight (the same dialog the pack card opens)', () => {
  const html = popoverFor('Running Belt 1 L');
  const at = html.indexOf('class="gid-spec"');
  assert.ok(at !== -1, 'the popover carries the pack-facts block');
  // The two cells carry inline stroke icons, so the block is long — read it to
  // the end of the second cell rather than a fixed guess.
  const spec = html.slice(at, at + 2000);
  assert.ok(spec.indexOf('Capacity') !== -1 && spec.indexOf('1') !== -1,
    'capacity is stated (got ' + JSON.stringify(spec.slice(0, 200)) + ')');
  assert.ok(spec.indexOf('Comfort') !== -1 && spec.indexOf('1.5') !== -1,
    'and the comfort load (got ' + JSON.stringify(spec.slice(0, 200)) + ')');
});

test('a recommended pack prefills its capacity, comfort weight and pack flag', () => {
  const belt = prefillFor('Running Belt 1 L');
  assert.equal(belt.isBackpack, true, 'the dialog opens on the Backpack Specs drawer');
  assert.equal(belt.capacityL, 1, 'capacity comes from the catalogue row (got ' + belt.capacityL + ')');
  assert.equal(belt.comfortWeightG, 1500, 'comfort load comes with it (got ' + belt.comfortWeightG + ')');
  assert.equal(belt.subcategory, 'Pack', 'and it files under the Pack subcategory');
  assert.equal(belt.weight, 150, 'the weight is unchanged');

  const daypack = prefillFor('Daypack 20–25 L');
  assert.equal(daypack.isBackpack, true);
  assert.equal(daypack.capacityL, 22, 'every pack row carries its own figure (got ' + daypack.capacityL + ')');
  assert.equal(daypack.comfortWeightG, 7000, 'and its own comfort load (got ' + daypack.comfortWeightG + ')');
});
