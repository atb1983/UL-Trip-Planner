// Scratch probe (NOT shipped): one closet, one trip — what does each surface
// name for the same layer? Reproduces the report "the pack shows a Down Parka /
// Water Filter / Freeze-Dried Meal row the simulator does not".
import vm from 'node:vm';
import { loadPanelHarness, loadPackSurface, draftForShape, decodeAttr } from '../scripts/audit-gear-parity.mjs';

const CLOSET = [
  { name: 'Sun Hoody', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range8_12;range12_15;range15_18;gt18', bestForActivity: 'any', weight: 180 },
  { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 220 },
  { name: 'Trail Running Shoes', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'lt0;range0_2;range2_5;range5_8;range8_12;range12_15', bestForActivity: 'any', weight: 520 },
  { name: 'Ankle Liner Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range8_12;range12_15;range15_18;gt18', bestForActivity: 'any', weight: 30 },
  { name: 'Sun Hat / Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 45 },
  { name: 'Light Gloves / Liners', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'range5_8;range8_12;range12_15', bestForActivity: 'any', weight: 35 },
  { name: 'Rain Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range2_5;range5_8;range8_12;range12_15', bestForActivity: 'any', weight: 320 },
  // ── the three the user reported ──────────────────────────────────────────
  { name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'lt0;range0_2', bestForActivity: 'any', weight: 450 },
  { name: 'Water Filter', category: 'Cook & Hydration 🍳', subcategory: 'Cook & Hydration 🍳>Filter', bestForTemp: 'any', bestForActivity: 'any', weight: 90 },
  { name: 'Freeze-Dried Meal', category: 'Cook & Hydration 🍳', subcategory: 'Cook & Hydration 🍳>Food', bestForTemp: 'any', bestForActivity: 'any', weight: 120 },
];

const H = loadPanelHarness();
const pack = loadPackSurface();

function packRows(scenario) {
  pack.__items = JSON.parse(JSON.stringify(CLOSET));
  pack.__wx = {
    tempLow: scenario.temp, tempHigh: scenario.temp + 8,
    rain: scenario.weather.rainPercent, windKmh: scenario.weather.windKmh,
    tripTempKnown: true, hasLive: true,
  };
  pack.__draft = Object.assign({ activity: 'hiking' }, draftForShape(scenario.shape));
  vm.runInContext(
    'window.draftTripData = __draft;'
    + '__out = JSON.stringify(_detectMissingMandatory(__items, __wx, __draft)'
    + '.map(function (r) { return { name: r._name, match: (r._closetMatch && (r._closetMatch.name || r._closetMatch.item)) || null,'
    + ' cat: String(r.category || \'\'), tier: r._badge || (r._must ? \'must\' : \'auto\'),'
    + ' reason: String(r._reason || \'\'), layer: r._layer ? String(r._layer.cls || r._layer) : \'\' }; }));',
    pack);
  return JSON.parse(pack.__out);
}

// The pack's own renderer picks the display name from the closet match; the
// simulation below is the same rule _buildItems applies.
function displayName(row) { return row.match || row.name; }

function panelChipsFor(scenario) {
  const win = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: scenario.cat,
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '1',
        td_gop_temp: String(scenario.temp),
        td_gop_weather: scenario.weather.key,
        td_gop_style: scenario.shape,
        td_gop_act: 'hiking',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: CLOSET,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  const html = win.GearOptimizerPanel.getContent({});
  const owned = [];
  for (const m of html.matchAll(/title="([^"]*)"[^>]*data-chip-id="([^"]*)" data-chip-layer="([^"]*)"/g)) {
    owned.push({ name: decodeAttr(String(m[1]).split(' · ')[0]), id: m[2], layer: decodeAttr(m[3]) });
  }
  const sug = [];
  for (const m of html.matchAll(/data-chip-sug="([^"]*)"\s+data-chip-layer="([^"]*)"/g)) {
    sug.push({ name: decodeAttr(m[1]), layer: decodeAttr(m[2]) });
  }
  return { owned, sug };
}

const scenario = { temp: 14, weather: { key: 'clear', rainPercent: 0, windKmh: 0 }, shape: 'overnight', cat: 'Clothing' };
const rows = packRows(scenario);
console.log('=== PACK gap rows · overnight 14°C clear hiking ===');
for (const r of rows) {
  console.log('  ' + r.cat + ' · ' + r.layer + ' · engine row "' + r.name + '" → displayed "' + displayName(r) + '"'
    + ' [' + r.tier + ']' + (r.match ? ' (closet match)' : '') + ' · ' + r.reason);
}
for (const cat of ['Cook & Hydration', 'Shelter', 'Sleep', 'Essentials']) {
  const other = { temp: 14, weather: { key: 'clear', rainPercent: 0, windKmh: 0 }, shape: 'overnight', cat };
  const r2 = packRows(other).filter((r) => r.cat === cat);
  if (!r2.length) continue;
  console.log('  -- ' + cat);
  for (const r of r2) console.log('     ' + r.layer + ' · engine row "' + r.name + '" → displayed "' + displayName(r) + '" [' + r.tier + ']' + (r.match ? ' (closet match)' : ''));
}
console.log('\n=== OPTIMIZER chips · Clothing · overnight 14°C clear ===');
const chips = panelChipsFor({ temp: 14, weather: { key: 'clear', rainPercent: 0, windKmh: 0 }, shape: 'overnight', cat: 'Clothing' });
console.log('  owned:', JSON.stringify(chips.owned));
console.log('  catalog:', JSON.stringify(chips.sug));
