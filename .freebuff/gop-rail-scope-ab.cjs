'use strict';
/* Scratch probe (not product code). Same panel file, two variants:
   (A) the current source, (B) the current source with ONLY the requirement-scope
   hunks reversed in memory. Isolates what the scope change does to the rail. */
const fs = require('fs');
const path = require('path');

const PANELS_DIR = path.join(__dirname, '..', 'src', 'panels');
const testSrc = fs.readFileSync(path.join(PANELS_DIR, 'panel-content.tests.js'), 'utf8');
const harness = testSrc.slice(testSrc.indexOf("const fs = require('fs')"), testSrc.indexOf('// ─── Test runner'));
const factory = new Function('__dirname', 'require', 'process', 'console',
  harness + '\n; return { loadPanel: loadPanel, createMockElement: createMockElement };');
const H = factory(PANELS_DIR, require, process, console);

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
// (kept identical to the suite's own V3_ITEMS; the Bottom spelling above is
// only a safety net if the suite's subcategory label differs)
const SUITE_V3 = (() => {
  const m = testSrc.match(/const V3_ITEMS = \[([\s\S]*?)\n    \];/);
  return m ? m[0] : '';
})();

const ls = (extra) => {
  const map = Object.assign({ 'td_gop_view': 'table', 'td_gop_cat': 'Clothing' }, extra || {});
  return { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} };
};

const PANEL_SRC = path.join(PANELS_DIR, 'GearOptimizerPanel.mjs');
const realRead = fs.readFileSync;
let injectedSrc = null;

const REVERSE = [
  ['var info = reuseAllowed ? _reuseInfo(it, tempKey, actKey, false) : null;',
   'var info = _reuseInfo(it, tempKey, actKey, false);'],
  ["if (catKey === 'Sleep' && _mode === 'ultralight' && !hits.length && reuseAllowed) {",
   "if (catKey === 'Sleep' && _mode === 'ultralight' && !hits.length) {"],
  ['if (reuseAllowed ? (uTemp || uAct) : (uTemp && uAct)) ultraCands.push(uci);',
   'if (uci.temp.indexOf("any") !== -1 || uci.act.indexOf("any") !== -1 || uci.act.indexOf(actKey) !== -1) ultraCands.push(uci);'],
  ['if (ccAct && (reuseAllowed || _matches(cci, tempKey, actKey))) cellCands.push(cci);',
   'if (ccAct) cellCands.push(cci);'],
];

function railNames(reverse, mode) {
  let src = realRead(PANEL_SRC, 'utf8');
  if (src.indexOf(MARKER) === -1) throw new Error('rail marker not found');
  src = src.replace(MARKER, INJECT);
  if (reverse) {
    REVERSE.forEach((pair) => {
      if (src.indexOf(pair[0]) === -1) throw new Error('hunk not found: ' + pair[0].slice(0, 60));
      src = src.replace(pair[0], pair[1]);
    });
  }
  injectedSrc = src;
  fs.readFileSync = function (p) {
    if (String(p) === PANEL_SRC) return injectedSrc;
    return realRead.apply(fs, arguments);
  };
  try {
    const win = H.loadPanel('GearOptimizerPanel.mjs', {
      localStorage: ls({ 'td_gop_mode': mode }),
      cachedGearItems: V3_ITEMS,
      globalShowToast() {}, globalShowConfirmDialogV2() {},
      globalShowAddGearModalWithPrefilledItem() {}, API: null,
    });
    const slot = H.createMockElement('div');
    win.GearOptimizerPanel.mount(slot, {});
    const tab = slot.querySelector('#gop-cat-rail').querySelector('[data-gop-cat="Clothing"]');
    return {
      cnt: (tab.querySelector('.gop-cnt').textContent || '').trim(),
      wt: (tab.querySelector('.gop-cat-wt').textContent || '').trim(),
      names: String(tab.querySelector('.gop-cat-wt').getAttribute('data-td-names') || '').split(' | '),
    };
  } finally {
    fs.readFileSync = realRead;
  }
}

const a = railNames(false, 'ultralight');
const b = railNames(true, 'ultralight');
console.log('SUITE V3_ITEMS found in test file:', SUITE_V3 ? 'yes' : 'no');
console.log('SCOPED   (current):', a.cnt, a.wt);
console.log(JSON.stringify(a.names));
console.log('UNSCOPED (reverted):', b.cnt, b.wt);
console.log(JSON.stringify(b.names));
console.log('ADDED BY SCOPE  :', JSON.stringify(a.names.filter((n) => b.names.indexOf(n) === -1)));
console.log('REMOVED BY SCOPE:', JSON.stringify(b.names.filter((n) => a.names.indexOf(n) === -1)));
