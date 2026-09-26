'use strict';
/* Scratch probe (not product code): same closet, same conditions → what does
   each surface tell the user to carry? */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripEsm = (src) => src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');

const CLOSET = [
  { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 140 },
  { name: 'Sun Hoody', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range8_12;range12_15;range15_18;gt18', bestForActivity: 'any', weight: 180 },
  { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 220 },
  { name: 'Trail Sandals', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shoes', bestForTemp: 'range15_18;gt18', bestForActivity: 'any', weight: 420 },
  { name: 'Ankle Liner Socks', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range8_12;range12_15;range15_18;gt18', bestForActivity: 'any', weight: 30 },
  { name: 'Sun Hat / Cap', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Accessories', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 45 },
  { name: 'Fleece / Grid Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 250 },
  { name: 'Light Gloves / Liners', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'range5_8;range8_12;range12_15', bestForActivity: 'any', weight: 35 },
  { name: 'Rain Shell', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 260 },
];

function packSandbox() {
  const win = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    console: { log() {}, warn() {}, error() {} },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  };
  const sandbox = { console, window: win, localStorage: win.localStorage };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(read('src/services/GearTaxonomy.mjs')), sandbox, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripEsm(read('src/services/GearKit.mjs')), sandbox, { filename: 'GearKit.mjs' });
  vm.runInContext(stripEsm(read('src/views/widgets/GearPackCore.mjs')), sandbox, { filename: 'GearPackCore.mjs' });
  return sandbox;
}

const SCENARIOS = [
  { id: '10C day hiking clear', tempLow: 10, tempHigh: 18, rain: 0, wind: 0, overnight: false },
  { id: '10C OVERNIGHT hiking clear', tempLow: 10, tempHigh: 18, rain: 0, wind: 0, overnight: true },
  { id: '10C day hiking RAIN 60%', tempLow: 10, tempHigh: 18, rain: 60, wind: 0, overnight: false },
  { id: '10C day hiking WIND 45km/h', tempLow: 10, tempHigh: 18, rain: 0, wind: 45, overnight: false },
  { id: '28C day hiking clear', tempLow: 20, tempHigh: 28, rain: 0, wind: 0, overnight: false },
];

const sandbox = packSandbox();
const out = [];
for (const sc of SCENARIOS) {
  const wxCtx = {
    tempLow: sc.tempLow, tempHigh: sc.tempHigh, rain: sc.rain, windKmh: sc.wind,
    tripTempKnown: true, hasLive: false,
  };
  const draft = { activity: 'hiking', isOvernight: sc.overnight, durationDays: sc.overnight ? 2 : 1 };
  sandbox.__items = JSON.parse(JSON.stringify(CLOSET));
  sandbox.__wx = wxCtx;
  sandbox.__draft = draft;
  vm.runInContext(`
    window.draftTripData = __draft;
    var rows = _detectMissingMandatory(__items, __wx, __draft);
    var tags = {};
    for (var i = 0; i < __items.length; i++) {
      var t = _tagItem(__items[i], __wx);
      if (t) tags[__items[i].name] = t;
    }
    __out = JSON.stringify({
      rows: rows.map(function (r) {
        var l = r._layer && (r._layer.cls || r._layer.label) || r._layer;
        return { layer: String(l), name: r._name, must: !!r._must, reason: String(r._reason || '').slice(0, 70) };
      }),
      tags: tags
    });
  `, sandbox);
  out.push({ scenario: sc.id, pack: JSON.parse(sandbox.__out) });
}
console.log(JSON.stringify(out, null, 1));
