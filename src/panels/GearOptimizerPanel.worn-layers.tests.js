/**
 * GearOptimizerPanel.worn-layers.tests.js — the simulated trip WEARS the body
 * columns, and the pack carries the spares.
 *
 * WHY (user report 2026-11-25): the Pack Load Map's "Worn — on body" group,
 * which reads the simulator's roles verbatim, listed only the base layer, socks
 * and shoes for a 5–7 °C walking kit. The beanie, buff, gloves, windbreaker and
 * trousers were drawn inside the bag. `_simRole` wore only active/socks/shoes,
 * required >10 °C for bottoms and rain/snow for a shell — so five layers the
 * matrix had picked for the conditions were reported as packed.
 *
 * The pin is on the SAME projection both surfaces read (`_simPackRows` →
 * `_simRole`), so it holds for the Pack Summary here and the Load Map's worn
 * group, which receives these roles unchanged. It is TWO-SIDED: the static
 * insulation layer and a general accessory must stay PACKED, so a change that
 * simply called every Clothing row worn fails.
 *
 * Head and Neck share the engine's one `acc` role, and the pack's cardinality
 * policy carries ONE item per role (`LAYER_SELECTION_POLICY`), so each is
 * pinned in its own kit rather than fighting that rule: whichever accessory is
 * picked must be worn.
 *
 * Run with: node --test src/panels/GearOptimizerPanel.worn-layers.tests.js
 *           npm test (auto-discovered by scripts/run-all-tests.mjs)
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

/** 5 °C is the 5–8 °C band: cold enough for hat, buff and gloves, and a
 *  windbreaker that is not a rain shell. Walking, overnight. */
const TEMP = 5;

function clothing(name, sub, weight) {
  return {
    name,
    category: 'Clothing 🧥',
    subcategory: 'Clothing 🧥>' + sub,
    bestForTemp: 'range5_8',
    bestForActivity: 'hiking',
    weight,
  };
}

/** The kit as the matrix draws it at 5 °C. */
const KIT = [
  clothing('Merino Bennie', 'Head', 38),
  clothing('Running Gloves', 'Gloves', 30),
  clothing('Merino T Shirt', 'Active Layer', 110),
  clothing('Blue Fleece R1 Air', 'Static', 430),
  clothing('Kiprun Windbreaker', 'Shell', 120),
  clothing('Beige Trekking Pants', 'Bottoms', 314),
  clothing('Merino Socks', 'Socks', 80),
  clothing('Walking Shoes', 'Shoes', 480),
  clothing('Packing Towel', 'Accessories', 60),
];

function render(kit) {
  const win = H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '1',
        td_gop_temp: String(TEMP),
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: 'hiking',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: kit,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  // The summary model is built from the mounted panel's closet/pack state
  // (`mount` runs `_mapCloset`), so mount into the harness's mock slot first.
  const slot = H.createMockElement('div');
  win.GearOptimizerPanel.mount(slot, {});
  return win.GearOptimizerPanel.getPackSummaryBodyHtml();
}

/** The role badge the summary prints for one row, or '' when the row is absent. */
function roleOf(body, name) {
  const at = body.indexOf('summary-item-name">' + name + '<');
  if (at === -1) return '';
  const m = body.slice(at).match(/sum-role-badge role-(worn|packed|consumable|carried)/);
  return m ? m[1] : '';
}

test('a 5 °C kit wears its body columns — head, gloves, shell, bottoms, socks, shoes', () => {
  const body = render(KIT);

  const worn = ['Merino Bennie', 'Running Gloves', 'Merino T Shirt',
    'Kiprun Windbreaker', 'Beige Trekking Pants', 'Merino Socks', 'Walking Shoes'];
  for (const name of worn) {
    assert.equal(roleOf(body, name), 'worn',
      name + ' is on the body for a 5 °C walking trip (summary role: '
        + (roleOf(body, name) || 'row not rendered') + ')');
  }

  // The other half: the pack still exists to carry something.
  assert.equal(roleOf(body, 'Blue Fleece R1 Air'), 'packed',
    'the static insulation layer stays in the bag');
});

test('a neck warmer is worn too, not carried', () => {
  const kit = KIT.filter((it) => it.name !== 'Merino Bennie')
    .concat([clothing('Merino Neck Warmer', 'Neck', 54)]);
  const body = render(kit);
  assert.equal(roleOf(body, 'Merino Neck Warmer'), 'worn',
    'the neck filing is the same `acc` role and is worn on the body (summary role: '
      + (roleOf(body, 'Merino Neck Warmer') || 'row not rendered') + ')');
});

test('a general accessory is carried, not worn', () => {
  // Head and Neck share the role with the general Accessories filing, so the
  // wear rule is scoped by the filing sub: a towel must not become clothing.
  const kit = KIT.filter((it) => it.name !== 'Merino Bennie');
  const body = render(kit);
  assert.equal(roleOf(body, 'Packing Towel'), 'packed',
    'a general accessory is not worn just because its role is `acc` (summary role: '
      + (roleOf(body, 'Packing Towel') || 'row not rendered') + ')');
});
