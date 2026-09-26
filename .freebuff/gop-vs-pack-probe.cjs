'use strict';
/* Scratch probe (not product code): does the optimizer's kit view follow the
   trip SHAPE the way the Gear Pack's rows do? Same closet + conditions. */
const fs = require('fs');
const path = require('path');
const PANELS_DIR = path.join(__dirname, '..', 'src', 'panels');
const testSrc = fs.readFileSync(path.join(PANELS_DIR, 'panel-content.tests.js'), 'utf8');
const harness = testSrc.slice(testSrc.indexOf("const fs = require('fs')"), testSrc.indexOf('// ─── Test runner'));
const H = new Function('__dirname', 'require', 'process', 'console',
  harness + '\n; return { loadPanel: loadPanel, createMockElement: createMockElement };')(PANELS_DIR, require, process, console);

const CLOSET = [
  { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 140 },
  { name: 'Sun Hoody', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range8_12;range12_15;range15_18;gt18', bestForActivity: 'any', weight: 180 },
];

// The pack's overnight rows (measured in the previous probe) — the comparison target.
const PACK_OVERNIGHT = ['Light Sleeping Pad', 'Summer Quilt', 'Light Sleep Tee', 'Thermal Sleep Leggings',
  'Sleep Mask / Earplugs', 'UL Trekking Pole Tent', 'Groundsheet', 'Tent Footprint', 'Titanium Stakes', 'Backpack'];

function namesIn(html) {
  const out = [];
  const re = /gop-c-name[^>]*>([^<]+)</g;
  let m;
  while ((m = re.exec(html)) !== null) out.push(m[1]);
  return out;
}
function slim(html, cat) {
  // Only the kit card of the given category (its section is delimited by the cat tabs)
  const i = html.indexOf('data-gop-cat="' + cat + '"');
  return i === -1 ? html : html.slice(i, i + 20000);
}

for (const style of ['day', 'overnight']) {
  for (const mode of ['recommended']) {
    const win = H.loadPanel('GearOptimizerPanel.mjs', {
      localStorage: {
        getItem: (k) => ({
          td_gop_cat: 'Sleep', td_gop_view: 'table', td_gop_mode: mode,
          td_gop_sim: '1', td_gop_temp: '10', td_gop_weather: 'clear',
          td_gop_style: style, td_gop_act: 'hiking', td_gop_actfilter: 'all',
        }[k] || null),
        setItem() {}, removeItem() {},
      },
      cachedGearItems: CLOSET,
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const html = win.GearOptimizerPanel.getContent({});
    const names = namesIn(html);
    const hit = PACK_OVERNIGHT.filter((n) => html.indexOf(n) !== -1);
    console.log('=== optimizer style=' + style + ' cat=Sleep — ' + names.length + ' item names rendered');
    console.log('   pack-overnight names present here:', JSON.stringify(hit));
    console.log('   sample:', JSON.stringify(names.slice(0, 14)));
  }
}
