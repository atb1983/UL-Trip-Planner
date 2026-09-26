'use strict';
/* Scratch probe (not product code). Records every `_resolveCell` answer the
   Clothing rail projection produces (mode + sim band) and reports, for each
   rail item, the cells that could have contributed it — so "which column put
   this name on the rail" is a measurement, not a guess. */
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

const ANCHOR = '    var covered = hits.length > 0 || reuse.length > 0 || xReuse.length > 0 || sugs.length > 0;';
const RECORD = '\n    try { (window.__tdCells || (window.__tdCells = [])).push({\n' +
  "      layer: layer, tempKey: anyOnly ? 'any' : tempKey, actKey: actKey,\n" +
  '      isReq: isReq, scope: scopeAdmits, mode: _mode, sim: _simEnabled,\n' +
  '      hits: hits.map(function (x) { return x.name; }),\n' +
  '      reuse: reuse.map(function (x) { return x.name; }),\n' +
  '      xReuse: xReuse.map(function (x) { return x.name; }),\n' +
  '      sugs: sugs.map(function (x) { return x.name; }),\n' +
  '      ultra: ultraCands.map(function (x) { return x.name; }),\n' +
  '      cands: cellCands.map(function (x) { return x.name; })\n' +
  '    }); } catch (e) {}';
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

const WATCH = ['Fleece / Grid Jacket', 'Rain Shell', 'Cycling Windbreaker', 'Light Gloves / Liners', 'Softshell', 'Down Parka'];

function run(mode) {
  let src = realRead(PANEL_SRC, 'utf8');
  if (src.indexOf(ANCHOR) === -1) throw new Error('resolver anchor not found');
  src = src.replace(ANCHOR, ANCHOR + RECORD);
  if (src.indexOf(MARKER) === -1) throw new Error('rail marker not found');
  src = src.replace(MARKER, INJECT);
  fs.readFileSync = function (p) {
    if (String(p) === PANEL_SRC) return src;
    return realRead.apply(fs, arguments);
  };
  try {
    const win = H.loadPanel('GearOptimizerPanel.mjs', {
      localStorage: { getItem: (k) => ({ td_gop_view: 'table', td_gop_cat: 'Clothing', td_gop_mode: mode }[k] || null), setItem() {}, removeItem() {} },
      cachedGearItems: V3_ITEMS,
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const slot = H.createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const tab = slot.querySelector('#gop-cat-rail').querySelector('[data-gop-cat="Clothing"]');
    const w = tab && tab.querySelector('.gop-cat-wt');
    const c = tab && tab.querySelector('.gop-cnt');
    const names = (w && w.getAttribute('data-td-names') || '').split(' | ');
    const cells = win.__tdCells || [];
    console.log('──── mode=' + mode + ' rail=' + (c && c.textContent) + ' items=' + names.length);
    for (const name of names) {
      if (WATCH.indexOf(name) === -1) continue;
      const hits = cells.filter((cell) =>
        cell.sugs.indexOf(name) !== -1 || cell.reuse.indexOf(name) !== -1 ||
        cell.hits.indexOf(name) !== -1 || cell.ultra.indexOf(name) !== -1 || cell.cands.indexOf(name) !== -1);
      console.log('  ' + name + ' ← ' + (hits.length ? hits.map((x) =>
        x.tempKey + '/' + x.actKey + '/' + x.layer +
        '[req=' + (x.isReq ? 'Y' : 'n') + ' scope=' + (x.scope ? 'Y' : 'n') +
        ' sugs=' + JSON.stringify(x.sugs) + ' ultra=' + JSON.stringify(x.ultra) + ' hits=' + JSON.stringify(x.hits) + ' reuse=' + JSON.stringify(x.reuse) + ']').join(' ; ') : 'NO CELL'));
    }
  } finally {
    fs.readFileSync = realRead;
  }
}

run('ultralight');
