/**
 * GearOptimizerPanel.recommended-reuse.tests.js — the ONE item a REQUIRED
 * layer is answered with, told the same way by every surface inside the
 * simulator.
 *
 * WHY (user report: "when I use the live simulator, those items aren't added
 * with the same weather conditions, especially the down parka … we need 1
 * source of truth"): the matrix cell (`_cellHtml`) keeps a recommended-mode
 * reuse — the owned, same-activity, off-band item — as a dashed chip and lets
 * a SAFE one BLOCK the catalog suggestion (docs/gear-optimizer-engine.md §9).
 * `_tablePackItems` — the ONE projection the rail badge/weight, the Pack
 * Summary and the Ultralight ⇄ Recommended compare column all read — dropped
 * that reuse instead. So for an overnight trip at 14 °C the Camp layer the
 * user's own Down Parka covers was reported by the simulator as the
 * NOT-IN-CLOSET pick "Light Fleece / Grid Layer" (4.35 kg with AND without the
 * parka), while the Gear Pack listed the owned Down Parka — one weather, two
 * answers.
 *
 * The pin is cross-surface WITHIN the panel (the cell's chip against the
 * summary's list) and TWO-SIDED on purpose: a revert of the projection fails
 * the first half, and a projection that stopped offering the gap fill at all
 * fails the second, so neither half can pass by rendering nothing.
 *
 * A `.tests.js` file on purpose: `src/panels/*.mjs` is mirrored to
 * `public/js/panels` (vite's static-files plugin + the freshness map), and a
 * test is not app code — it must not be a served pair.
 *
 * Run with: node --test src/panels/GearOptimizerPanel.recommended-reuse.tests.js
 *           npm test (auto-discovered by scripts/run-all-tests.mjs)
 * Mutation:  node .freebuff/gop-recommended-reuse.mjs --mutant <out> then
 *            TD_GOP_PANEL=../../<out> node --test <this file>  (must FAIL)
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
// The shared mock-DOM harness the parity gate mounts the real panel with —
// required as ESM (engines >= 22.12 resolves it synchronously).
const { loadPanelHarness, loadPackSurface } = require('../../scripts/audit-gear-parity.mjs');

/** 14 °C — the 12–15 °C band; an overnight hiking trip, clear weather. */
const TEMP = 14;
const ACT = 'hiking';

const HOODY = {
  name: 'Sun Hoody', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer',
  bestForTemp: 'range8_12;range12_15;range15_18;gt18', bestForActivity: 'any', weight: 180,
};
/** The owned item the report was about: a Camp layer gear item rated <0–2 °C.
 *  The OVERNIGHT shape requires one warm layer at every band, so this layer is
 *  REQUIRED here — by the trip shape, not by the temperature — and the item is
 *  off-band, which is exactly the reuse case. */
const PARKA = {
  name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer',
  bestForTemp: 'lt0;range0_2', bestForActivity: 'any', weight: 450,
};
/** The catalog's own answer for that slot — the purchase chip a SAFE reuse
 *  blocks (measured: it is what the summary names when nothing is owned). */
const CATALOG_PICK = 'Light Fleece / Grid Layer';

const H = loadPanelHarness();

/** The panel under test. The override exists for ONE reason: the mutation
 *  proof (`TD_GOP_PANEL=… node --test` against a pre-fix copy of the panel),
 *  because a pin that cannot fail is not a pin. */
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

/** Mount the REAL panel for these conditions and return its rendered markup. */
function render(closet, mode = 'recommended') {
  const win = H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: mode,
        td_gop_sim: '1',
        td_gop_temp: String(TEMP),
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: ACT,
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: closet,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return win.GearOptimizerPanel.getContent({});
}

/** The Pack Summary's item names, as its dialog renders them. Null (not an
 *  empty list) when the list is missing — a missing list is a finding. */
function summaryNames(html) {
  const at = html.indexOf('summary-modal-items-list');
  if (at === -1) return null;
  const end = html.indexOf('summary-modal-footer', at);
  const seg = html.slice(at, end === -1 ? undefined : end);
  return [...seg.matchAll(/summary-item-name">([^<]*)</g)].map((m) => m[1]);
}

/** The Pack Summary's packed weight in GRAMS, from its own metric readout. */
function summaryWeightG(html) {
  const readout = html.match(/id="sim-pack-weight"[^>]*>([^<]*)</);
  const value = readout && readout[1].match(/([\d.]+)\s*(kg|g)/);
  if (!value) return null;
  return value[2] === 'kg' ? parseFloat(value[1]) * 1000 : parseFloat(value[1]);
}

/** The owned `reuse` chip a layer is drawn with, read from the chip's own
 *  attributes (`data-chip-id` + `data-chip-layer`, then its name). Reading the
 *  chip and not a cell slice on purpose: `data-gop-cell` is a GAP-cell anchor
 *  (a covered cell does not carry one), so anchoring on it would make this
 *  test measure the markup rather than the answer. */
function reuseChipFor(html, layer) {
  const re = new RegExp('<span class="gop-chip gop-chip-reuse" data-chip-id="(\\d+)" data-chip-layer="'
    + layer + '"[^>]*>[\\s\\S]*?<span class="gop-c-name">([^<]*)</span>');
  const m = html.match(re);
  return m ? { id: m[1], name: m[2] } : null;
}

/** The catalog's chip for ONE layer, as the chip markup writes the pair. */
function catalogChipFor(html, layer) {
  const at = html.indexOf('data-chip-sug="' + CATALOG_PICK + '" data-chip-layer="' + layer + '"');
  return at === -1 ? null : html.slice(at, at + 120);
}

test('recommended: a required layer with no in-band hit answers with the OWNED off-band item — in the cell and in the pack summary', () => {
  const html = render([HOODY, PARKA]);

  const reuse = reuseChipFor(html, 'static');
  assert.ok(reuse !== null,
    'the required Camp layer is drawn with the owned off-band item as a reuse chip');
  assert.equal(reuse.name, 'Down Parka',
    'that reuse chip names the owned item, not a catalog pick');
  // Every band either hits the owned item (bands 0–2 / <0) or reuses it, and a
  // SAFE reuse blocks the purchase chip in `_cellHtml` — so the catalog chip
  // for this layer must appear nowhere in the table.
  assert.equal(catalogChipFor(html, 'static'), null,
    'a SAFE reuse blocks the catalog chip for its layer everywhere in the table');

  const names = summaryNames(html);
  assert.ok(Array.isArray(names) && names.length > 0,
    'the Pack Summary rendered no item list — nothing was compared');
  assert.ok(names.indexOf('Down Parka') !== -1,
    'the Pack Summary carries the same owned item the cell shows (got ' + JSON.stringify(names) + ')');
  assert.ok(names.indexOf(CATALOG_PICK) === -1,
    'and not the NOT-IN-CLOSET catalog pick that reuse replaces (got ' + JSON.stringify(names) + ')');
});

test('recommended: without the owned item the SAME slot is the catalog pick and the pack weighs less — so the half above cannot pass by projection being empty', () => {
  const withParka = render([HOODY, PARKA]);
  const without = render([HOODY]);

  // The cell half of the same two-sided claim: with nothing owned the slot is
  // a genuine gap, so the catalog chip is drawn there.
  assert.ok(catalogChipFor(without, 'static') !== null,
    'with nothing owned for the layer the cell draws the catalog chip');
  assert.equal(catalogChipFor(withParka, 'static'), null,
    'owning the item is what removes that chip');

  const withoutNames = summaryNames(without);
  assert.ok(Array.isArray(withoutNames) && withoutNames.indexOf(CATALOG_PICK) !== -1,
    'with nothing owned for the layer the summary names the catalog pick (got '
      + JSON.stringify(withoutNames) + ')');

  const wWith = summaryWeightG(withParka);
  const wWithout = summaryWeightG(without);
  assert.ok(wWith !== null && wWithout !== null,
    'the summary weight readout did not render (got ' + wWith + ' / ' + wWithout + ')');
  assert.ok(wWith > wWithout,
    'the owned item is what the simulator packs, so the same weather weighs more with it (got '
      + wWith + ' g vs ' + wWithout + ' g)');
});

/** A warm-rated walking shoe — the reported pair: owned, same activity, and
 *  rated 15–18 / >18, reused for a 14 °C trip. */
const SANDALS = {
  name: 'Decathlon Walking Sandals Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes',
  bestForTemp: 'range15_18;gt18', bestForActivity: 'hiking', weight: 300,
};

test('recommended: an OFF-BAND shoe is not a reuse — the catalog shoe answers the layer (user report 2026-11-24)', () => {
  const html = render([HOODY, SANDALS]);
  // Footwear is not a band stretch: a warm-rated shoe reused on a cold trip is a
  // different piece of footwear, not the same shoe worn thin. The cell must not
  // draw it beside the catalog pick (the reported "still showing 2").
  assert.equal(reuseChipFor(html, 'shoes'), null,
    'the warm-rated sandals are not drawn as a reuse chip for shoes');
  const sug = html.match(/data-chip-sug="([^"]+)" data-chip-layer="shoes"/);
  assert.ok(sug !== null, 'the shoes cell draws the catalog pick instead');
  // …and not as a direct hit either: it is out of band, so the ONLY shoes
  // answer the cell may show is the recommendation.
  assert.ok(!/<span class="gop-c-name">Decathlon Walking Sandals Shoes<\/span>/.test(html),
    'and the off-band sandals are not drawn anywhere else in the single-band table');
});

test('ultralight is untouched: it keeps its own reuse + lightest-pick policy for the same conditions', () => {
  const ultra = render([HOODY, PARKA], 'ultralight');
  const names = summaryNames(ultra);
  assert.ok(Array.isArray(names) && names.length > 0,
    'the ultralight Pack Summary rendered no item list — nothing was compared');
  assert.ok(names.indexOf('Down Parka') === -1,
    'ultralight does not pack an off-band Camp layer for a 14 °C trip (got ' + JSON.stringify(names) + ')');
});

/** The reported pair: 1–4 °C running, overnight. The pack listed the any-temp
 *  Running Shoes as the shoes answer and the hiking/walk Polar Fleece as the
 *  Static reuse, while the matrix listed the hiking Trekking Breatheable Shoes
 *  as a shoes reuse and the cycling fleece gloves as the Static reuse. */
const RUNNING_CLOSET = [
  { name: 'Running Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'any', bestForActivity: 'running', weight: 612 },
  { name: 'Trekking Breatheable Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range2_5;range5_8;range0_2;lt0', bestForActivity: 'hiking;walk', weight: 680 },
  { name: 'Green Kiprun trail running T-shirt, Kiprun Run 500 UL', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range8_12;range12_15;range15_18;gt18', bestForActivity: 'running', weight: 90 },
  { name: 'Black Kalenji Run 100 Windbreaker Decathlon Running Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range2_5;range5_8;range8_12;range12_15', bestForActivity: 'running;hiking;walk', weight: 170 },
  { name: 'Warm Running Fleece', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Static', bestForTemp: 'range12_15;range15_18', bestForActivity: 'running', weight: 300 },
  { name: 'Polar Fleeze Orange DARE2B Freehand Fleece Freethink Lightweight', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Static', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'hiking;walk', weight: 222 },
  { name: 'Black and Blue Gloves Thick Winter Fleece Very Warm', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Static', bestForTemp: 'range2_5;range5_8', bestForActivity: 'cycling', weight: 79 },
];

function renderRunning(closet) {
  const win = H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '1',
        td_gop_temp: '3',
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: 'running',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: closet,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return win.GearOptimizerPanel.getContent({});
}

/** The owned item name the pack's strategy pick resolves for one layer. */
function packPickFor(layerCls, layerKey) {
  const pack = loadPackSurface();
  pack.__store['td_gear_closet'] = JSON.stringify(RUNNING_CLOSET);
  const plan = pack.GearKit.strategyPlan('recommended', {
    tempLow: 3, tempHigh: 4, tempKey: 'range2_5', activity: 'running', shape: 'overnight',
  });
  const row = pack._ownedRowForSlot('Clothing', layerCls, plan, 'recommended', layerKey, true, '', null);
  return row ? { name: row.item.name, reuse: !!row.reuse } : null;
}

test('one source of truth: the pack strategy pick and the matrix cell name the SAME owned item for 1–4 °C running', () => {
  const html = renderRunning(RUNNING_CLOSET);

  const shoes = packPickFor('shoes', 'shoes');
  assert.ok(shoes && shoes.name === 'Running Shoes' && shoes.reuse === false,
    'the pack answers the shoes slot with the any-temp owned Running Shoes as a direct hit (got ' + JSON.stringify(shoes) + ')');
  // The matrix must not draw a reuse chip (the hiking Trekking shoes) beside
  // that direct hit, and the any-temp hit is promoted into the single-band row
  // exactly as the pack names it.
  assert.equal(reuseChipFor(html, 'shoes'), null,
    'the shoes cell draws no reuse chip when an owned direct hit exists');
  assert.match(html, /<span class="gop-c-name">Running Shoes<\/span>/,
    'the shoes cell names the same owned Running Shoes the pack pick names');
  assert.ok(!/<span class="gop-c-name">Trekking Breatheable Shoes<\/span>/.test(html),
    'and the wrong-activity Trekking shoes are not drawn for this trip');

  const stat = packPickFor('insulation', 'static');
  assert.ok(stat && stat.name === 'Black and Blue Gloves Thick Winter Fleece Very Warm' && stat.reuse === true,
    'the pack answers the required Static slot with the same band-matched reuse the matrix does (got ' + JSON.stringify(stat) + ')');
  const staticReuse = reuseChipFor(html, 'static');
  assert.ok(staticReuse !== null, 'the matrix draws the Static cell as a reuse chip');
  assert.equal(staticReuse.name, stat.name,
    'the matrix Static reuse names the same item the pack pick names');
});

/** The cold-band pair from the report: an owned head hat covers `acc`, an
 *  owned neck warmer is rated warmer than the band, and an any-temp Running
 *  Shoes is the only shoe. The live simulator, the full matrix and the pack's
 *  real trip pick must name the SAME answer for each slot. */
const COLD_SPLIT_CLOSET = [
  { name: 'Blue Green Kiprun Running Warm+ v2 Hat', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Head', bestForTemp: 'lt0;range0_2;range2_5;range5_8', bestForActivity: 'any', weight: 18 },
  { name: 'Blue Neck Warmer Merino', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Neck', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 54 },
  { name: 'Running Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'any', bestForActivity: 'running', weight: 612 },
];

function renderCold(closet) {
  const win = H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '1',
        td_gop_temp: '-2',
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: 'running',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: closet,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return win.GearOptimizerPanel.getContent({});
}

function packPickForCold(layerCls, layerKey, accSub) {
  const pack = loadPackSurface();
  pack.__store['td_gear_closet'] = JSON.stringify(COLD_SPLIT_CLOSET);
  const plan = pack.GearKit.strategyPlan('recommended', {
    tempLow: -2, tempHigh: -2, tempKey: 'lt0', activity: 'running', shape: 'overnight',
  });
  const row = pack._ownedRowForSlot('Clothing', layerCls, plan, 'recommended', layerKey, true, accSub || '', null);
  return row ? { name: row.item.name, reuse: !!row.reuse } : null;
}

test('one source of truth: cold-band Neck and any-temp Shoes match between the matrix and the pack pick', () => {
  const html = renderCold(COLD_SPLIT_CLOSET);

  const shoes = packPickForCold('shoes', 'shoes', '');
  assert.ok(shoes && shoes.name === 'Running Shoes' && shoes.reuse === false,
    'the pack answers the shoes slot with the any-temp owned Running Shoes as a direct hit (got ' + JSON.stringify(shoes) + ')');
  assert.match(html, /<span class="gop-c-name">Running Shoes<\/span>/,
    'the matrix Shoes cell names the same owned Running Shoes');
  assert.equal(reuseChipFor(html, 'shoes'), null,
    'and does not draw it as a reuse chip');

  const neck = packPickForCold('accessory', 'acc', 'Neck');
  assert.ok(neck && neck.name === 'Blue Neck Warmer Merino' && neck.reuse === true,
    'the pack answers the Neck slot with the owned warm-rated neck warmer as reuse (got ' + JSON.stringify(neck) + ')');
  const neckReuse = reuseChipFor(html, 'acc');
  assert.ok(neckReuse !== null, 'the matrix Neck cell draws its reuse chip');
  assert.equal(neckReuse.name, neck.name,
    'the matrix Neck reuse names the same item the pack pick names');
  assert.equal(html.indexOf('data-chip-sug="Buff / Neck Gaiter"'), -1,
    'and the owned reuse suppresses the Buff / Neck Gaiter placeholder suggestion');
});

/** Render one trip band in Ultralight table view. */
function renderUltra(temp, closet) {
  const win = H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: 'ultralight',
        td_gop_sim: '1',
        td_gop_temp: String(temp),
        td_gop_weather: 'clear',
        td_gop_style: 'overnight',
        td_gop_act: 'running',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: closet,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return win.GearOptimizerPanel.getContent({});
}

const WARM_RUNNER_TEE = {
  name: 'Warm Warm Runner Tee', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer',
  bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'running', weight: 90,
};
const ONE_BAND_TEE = {
  name: 'One Band Light Tee', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer',
  bestForTemp: 'range8_12', bestForActivity: 'running', weight: 90,
};

test('ultralight: a warm-rated item four+ bands away is not picked for a ≤−5 °C trip — the band answer fills the cell', () => {
  const html = renderUltra(-6, [WARM_RUNNER_TEE]);
  assert.ok(!/<span class="gop-c-name">Warm Warm Runner Tee<\/span>/.test(html),
    'the 13–16 °C+ tee is not drawn in the ≤−5 °C table');
  assert.ok(html.indexOf('data-chip-sug="Windshirt" data-chip-layer="active"') !== -1,
    'the band-appropriate catalog answer fills the Active cell instead');
});

test('ultralight: a one-band stretch (9–12 °C item on a 5–8 °C trip) is still allowed and flagged risky', () => {
  const html = renderUltra(6, [ONE_BAND_TEE]);
  assert.match(html, /<span class="gop-c-name">One Band Light Tee<\/span>/,
    'the adjacent-band item is still the Ultralight pick');
  assert.ok(html.indexOf('gop-b-risk') !== -1 && html.indexOf('may underperform here') !== -1,
    'and it keeps the ⚠ risk badge and the explanatory tooltip');
});
