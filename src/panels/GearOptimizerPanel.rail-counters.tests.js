/**
 * GearOptimizerPanel.rail-counters.tests.js — the category rail's count and
 * weight, and the activity pills' badges, describe THE ROWS THE TABLE DRAWS.
 *
 * WHY (user report 2026-12-13): "the pills badge counters and weight are wrong,
 * don't match the table info or data". Two projections answered a third
 * question: the rail projected a single 'any' row for a category whose engine
 * profile declares no activity axis (so every band-rated row the matrix drew
 * was missing from its count and weight), and the pills counted owned tags plus
 * every catalog answer for the activity, regardless of band, mode, layer or the
 * one-answer-per-layer rule.
 *
 * The one projection is `_railViewItems`: the same union of bands × activities
 * the matrix cells resolve. Each chip is asked for its own answer, and "All
 * Activities" for the category's whole axis (which is what its rail tab says).
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();

// Banded and activity-tagged rows: a wildcard on every activity, a warm-rated
// pack only the activity rows can reach, and a running-only pack. This is the
// shape that exposed the two projections disagreeing.
const closet = [
  { name: 'Holder', category: 'Backpack', subcategory: ['Pack'], weight: 33, bestForActivity: ['Hiking', 'Walking', 'Cycling'], bestForTemp: ['Any'], isBackpack: true },
  { name: 'Rain Cover', category: 'Backpack', subcategory: ['Cover'], weight: 30, bestForActivity: ['Hiking', 'Walking'], bestForTemp: ['Any'], isBackpack: true },
  { name: 'Liner', category: 'Backpack', subcategory: ['Other'], weight: 5, bestForActivity: ['Any'], bestForTemp: ['Any'], isBackpack: true },
  { name: 'Warm Pack 25L', category: 'Backpack', subcategory: ['Pack'], weight: 480, bestForActivity: ['Hiking', 'Walking'], bestForTemp: ['10C', '11C', '12C', '13C', '14C', '15C', '16C', '15C'], isBackpack: true },
  { name: 'Camera Clip', category: 'Backpack', subcategory: ['Carry'], weight: 70, bestForActivity: ['Hiking', 'Cycling'], bestForTemp: ['Any'] },
  { name: 'Running pack 8l', category: 'Backpack', subcategory: ['Pack'], weight: 160, bestForActivity: ['Running'], bestForTemp: ['Any'], isBackpack: true },
];

function render(state) {
  const map = Object.assign({
    td_gop_cat: 'Backpack', td_gop_view: 'table', td_gop_mode: 'recommended',
    td_gop_sim: '0', td_gop_temp: '2', td_gop_weather: 'clear',
    td_gop_style: 'overnight', td_gop_act: 'all',
  }, state || {});
  const panel = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} },
    cachedGearItems: closet, globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return panel.GearOptimizerPanel.getContent({});
}

/** The distinct chips the table draws, with their displayed weight in grams. */
function drawnChips(html) {
  const out = new Map();
  const re = /(?:data-chip-id="(\d+)"|data-chip-sug="([^"]+)")[^>]*>[\s\S]*?<span class="gop-c-name">([^<]+)<\/span><span class="gop-c-wt">([^<]*)</g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const key = m[1] || m[2];
    if (out.has(key)) continue;
    const w = /([\d.]+)\s*(kg|g)\s*$/.exec(m[4] || '');
    out.set(key, w ? (w[2] === 'kg' ? Number(w[1]) * 1000 : Number(w[1])) : 0);
  }
  return out;
}

function railFigure(html) {
  const rail = html.slice(html.indexOf('id="gop-cat-rail"'), html.indexOf('id="gop-matrix-view"'));
  const tab = /data-gop-cat="Backpack"[\s\S]*?<\/button>/.exec(rail);
  assert.ok(tab, 'the Pack tab exists in the rail');
  const count = /gop-cnt">(\d+)\s/.exec(tab[0]);
  const weight = /gop-cat-wt">([^<]+)</.exec(tab[0]);
  assert.ok(count && weight, 'the tab states a count and a weight');
  const wt = /([\d.]+)\s*(kg|g)\s*$/.exec(weight[1]);
  return {
    count: Number(count[1]),
    grams: Math.round(wt ? (wt[2] === 'kg' ? Number(wt[1]) * 1000 : Number(wt[1])) : 0),
  };
}

function pillCounts(html) {
  const out = {};
  const re = /data-gop-act="([^"]+)"[\s\S]*?<span class="gc-chip-cnt">(\d+)<\/span>/g;
  let m;
  while ((m = re.exec(html)) !== null) out[m[1]] = Number(m[2]);
  return out;
}

test('the rail count and weight are the rows the table draws', () => {
  for (const act of ['all', 'walk', 'hiking', 'cycling', 'running']) {
    const html = render({ td_gop_act: act });
    const drawn = drawnChips(html);
    const rail = railFigure(html);
    let grams = 0;
    for (const w of drawn.values()) grams += w;
    assert.equal(rail.count, drawn.size,
      'Pack rail counts the drawn chips with the ' + act + ' chip (drawn ' + drawn.size
        + ': ' + JSON.stringify([...drawn.keys()]) + ')');
    assert.equal(rail.grams, Math.round(grams),
      'and its weight is their sum with the ' + act + ' chip');
  }
});

test('each activity pill counts what choosing it draws, and All counts the rail', () => {
  const pills = pillCounts(render({ td_gop_act: 'all' }));
  assert.equal(pills.all, railFigure(render({ td_gop_act: 'all' })).count,
    '"All Activities" states the rail figure (got ' + JSON.stringify(pills) + ')');
  for (const act of ['walk', 'hiking', 'cycling', 'running']) {
    const html = render({ td_gop_act: act });
    const drawn = drawnChips(html);
    const counts = pillCounts(html);
    assert.ok(counts[act] > 0, act + ' draws rows (got ' + JSON.stringify(counts) + ')');
    assert.equal(counts[act], drawn.size,
      'the ' + act + ' pill states the rows its own press draws (got ' + counts[act]
        + ' above ' + drawn.size + ' chips)');
  }
});

test('a pill never states more than the table can show', () => {
  const html = render({ td_gop_act: 'all' });
  const counts = pillCounts(html);
  const drawn = drawnChips(html).size;
  const rail = railFigure(html).count;
  for (const key of Object.keys(counts)) {
    assert.ok(counts[key] <= Math.max(drawn, rail) || counts[key] === rail,
      key + ' does not over-count the rendered view (got ' + counts[key] + ')');
  }
});
