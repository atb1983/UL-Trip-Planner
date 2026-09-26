'use strict';
/* Scratch probe (not product code). Prints the Clothing rail's counter and the
   names behind it, per optimization mode, with the Live Simulator ON and OFF.
   The rail span is patched in memory to carry data-td-names so the projection
   can be read out of a mock DOM that cannot run expressions. */
const fs = require('fs');
const path = require('path');

const PANELS_DIR = path.join(__dirname, '..', 'src', 'panels');
const testSrc = fs.readFileSync(path.join(PANELS_DIR, 'panel-content.tests.js'), 'utf8');
const harness = testSrc.slice(testSrc.indexOf("const fs = require('fs')"), testSrc.indexOf('// ─── Test runner'));
const factory = new Function('__dirname', 'require', 'process', 'console',
  harness + '\n; return { loadPanel: loadPanel, createMockElement: createMockElement };');
const H = factory(PANELS_DIR, require, process, console);

const PANEL_SRC = path.join(PANELS_DIR, 'GearOptimizerPanel.mjs');
const realRead = fs.readFileSync;
const MARKER = '\'<span class="gop-cat-wt">\' + wtLabel + \'</span>\'';
const INJECT = '\'<span class="gop-cat-wt" data-td-names="\' + viewItems.map(function (x) { return x.name; }).join(" | ") + \'">\' + wtLabel + \'</span>\'';

const V3_ITEMS = [
  { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
  { name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
  { name: 'Long Sleeve', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18;range15_18', bestForActivity: 'hiking;running' },
  { name: 'Down Vest', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range2_5', bestForActivity: 'cycling' },
  { name: 'Trail Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottom', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 250 },
  { name: 'Merino Buff', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'any', bestForActivity: 'any' },
  { name: 'Thermal Gloves', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'lt0;range0_2;range2_5', bestForActivity: 'any' },
  { name: 'Quilt', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bag', bestForTemp: 'range0_2', bestForActivity: 'any' },
];

function readRail(mode, simOn, weather) {
  let src = realRead(PANEL_SRC, 'utf8');
  if (src.indexOf(MARKER) === -1) throw new Error('rail marker not found');
  src = src.replace(MARKER, INJECT);
  fs.readFileSync = function (p) {
    if (String(p) === PANEL_SRC) return src;
    return realRead.apply(fs, arguments);
  };
  try {
    const map = { td_gop_view: 'table', td_gop_cat: 'Clothing', td_gop_mode: mode };
    if (simOn) { map.td_gop_sim = '1'; map.td_gop_temp = '17'; map.td_gop_act = 'hiking'; }
    if (weather) map.td_gop_weather = weather;
    const win = H.loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} },
      cachedGearItems: V3_ITEMS,
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const slot = H.createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const tab = slot.querySelector('#gop-cat-rail').querySelector('[data-gop-cat="Clothing"]');
    const c = tab && tab.querySelector('.gop-cnt');
    const w = tab && tab.querySelector('.gop-cat-wt');
    return {
      cnt: c ? parseInt((c.textContent || '').trim(), 10) : -1,
      wt: w ? (w.textContent || '').trim() : '',
      names: w ? (w.getAttribute('data-td-names') || '') : '',
    };
  } finally {
    fs.readFileSync = realRead;
  }
}

const WX = process.argv[2] || 'clear';
for (const simOn of [false, true]) {
  for (const mode of ['manual', 'recommended', 'ultralight']) {
    const r = readRail(mode, simOn, WX);
    console.log('sim=' + (simOn ? 'ON ' : 'OFF') + ' ' + mode.padEnd(12) + ' ' +
      String(r.cnt).padStart(3) + ' / ' + r.wt);
    console.log('      ' + r.names);
  }
}
