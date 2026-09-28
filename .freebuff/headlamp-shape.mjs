#!/usr/bin/env node
/* Is the Headlamp recommended for a DAY trip? (user: "this is added (as a
 * recommendation) only if its an overnight trip")
 *
 * Reads the real panel through the parity gate's mock-DOM harness, twice: with
 * the headlamp OWNED (the closet path) and NOT owned (the catalog path), for
 * each trip style. Prints where the string appears so a closet listing (which
 * is not a recommendation) cannot be mistaken for one.
 *
 * Usage: node .freebuff/headlamp-shape.mjs [activity]
 */
import { loadPanelHarness } from '../scripts/audit-gear-parity.mjs';
import { GearKit } from '../src/services/GearKit.mjs';

const act = process.argv[2] || 'hiking';
const H = loadPanelHarness();
const ls = (vals) => ({ getItem: (k) => (vals[k] !== undefined ? vals[k] : null), setItem() {}, removeItem() {} });
const HEADLAMP = { id: '9', name: 'Headlamp', weight: 60, category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Headlamp', bestForTemp: 'any', bestForActivity: 'any' };

function render(style, owned) {
  const win = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: ls({ td_gop_view: "table", td_gop_cat: "Essentials", td_gop_sim: '1', td_gop_temp: '22', td_gop_mode: 'recommended', td_gop_gaps: '1', td_gop_style: style, td_gop_act: act }),
    cachedGearItems: owned ? [HEADLAMP] : [],
    globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  const slot = H.createMockElement('div');
  win.GearOptimizerPanel.mount(slot, {});
  return slot.innerHTML;
}
const count = (html, re) => (html.match(re) || []).length;
// Where does the word appear? A closet row is not a recommendation.
function contexts(html) {
  const out = [];
  let at = html.indexOf('Headlamp');
  while (at !== -1 && out.length < 4) {
    const before = html.lastIndexOf('<', at);
    out.push(html.slice(Math.max(0, at - 70), at + 30).replace(/\s+/g, ' '));
    at = html.indexOf('Headlamp', at + 8);
  }
  return out;
}

console.log(`\nactivity=${act}  —  layer "light", Essentials  —  required/recommendation path only`);
for (const style of ['day', 'overnight', 'multi']) {
  const req = GearKit.requiredLayersForMode('Essentials', 'gt18', 'clear', 'recommended', style, act);
  const owns = req.req.indexOf('light') !== -1;
  console.log(`\n── ${style}`);
  console.log(`   engine  : light required = ${owns}${owns ? '  (reason ' + req.reasons.light + ', tier ' + req.tiers.light + ')' : ''}`);
  const sug = (GearKit.suggestFor('Essentials', 'gt18', act, 'recommended', { shape: style }) || []).map((x) => x.layer);
  console.log(`   catalog : ${sug.join(', ')}${sug.indexOf('light') === -1 ? '   (no headlamp row)' : ''}`);
  const plan = (GearKit.strategyPlan('recommended', { tempKey: 'gt18', activity: act, shape: style }).categories.Essentials || {}).suggestions.map((s) => s.name);
  console.log(`   plan    : ${plan.join(', ')}`);
  for (const owned of [true, false]) {
    const html = render(style, owned);
    const chips = count(html, /class="gop-chip[^"]*" data-chip-id="[^"]*"[^>]*data-chip-layer="light"/g);
    const catalog = count(html, /data-chip-sug="Headlamp"/g);
    const label = (owned ? 'owned  ' : 'unowned');
    console.log(`   panel ${label}: closet chip layer=light ${chips} · catalog chip "Headlamp" ${catalog}`);
    if (chips || catalog) contexts(html).forEach((c) => console.log(`             …${c}`));
  }
}
