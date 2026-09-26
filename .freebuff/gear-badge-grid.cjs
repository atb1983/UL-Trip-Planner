'use strict';
/**
 * .freebuff/gear-badge-grid.cjs — every auto-added Gear Pack row must carry the
 * engine's tier, over a band × shape × weather grid, and one scenario printed
 * row by row so the tier (and its trigger) is inspectable.
 *
 * Run: node .freebuff/gear-badge-grid.cjs   (exit 0 = no unbadged row anywhere)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stripEsm = (src) => src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');

// A tiny closet: only clothing, so every other category's rows are the
// engine's own recommendations (the rows the user says are auto-added).
const CLOSET = [
  { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 140 },
  { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 220 },
];

function sandbox() {
  const win = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    console: { log() {}, warn() {}, error() {} },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  };
  const sb = { console, window: win, localStorage: win.localStorage };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(stripEsm(read('src/services/GearTaxonomy.mjs')), sb, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripEsm(read('src/services/GearKit.mjs')), sb, { filename: 'GearKit.mjs' });
  vm.runInContext(stripEsm(read('src/views/widgets/GearPackCore.mjs')), sb, { filename: 'GearPackCore.mjs' });
  return sb;
}

const BANDS = [
  { id: 'gt18',  tempLow: 20, tempHigh: 28 },
  { id: '10',    tempLow: 10, tempHigh: 18 },
  { id: '5',     tempLow: 2,  tempHigh: 9 },
  { id: 'lt0',   tempLow: -4, tempHigh: 1 },
];
const WEATHERS = [
  { id: 'clear', rain: 0, wind: 0 },
  { id: 'rain60', rain: 60, wind: 0 },
  { id: 'wind45', rain: 0, wind: 45 },
];

let unbadged = 0;
let rowsTotal = 0;
let printed = false;
const perScenario = [];

for (const band of BANDS) {
  for (const wx of WEATHERS) {
    for (const overnight of [false, true]) {
      const sb = sandbox();
      const wxCtx = {
        tempLow: band.tempLow, tempHigh: band.tempHigh, rain: wx.rain, windKmh: wx.wind,
        tripTempKnown: true, hasLive: true,
      };
      const draft = { activity: 'hiking', isOvernight: overnight, durationDays: overnight ? 2 : 1, tripType: overnight ? 'overnight' : 'day' };
      sb.__items = JSON.parse(JSON.stringify(CLOSET));
      sb.__wx = wxCtx;
      sb.__draft = draft;
      vm.runInContext(`
        window.draftTripData = __draft;
        var rows = _detectMissingMandatory(__items, __wx, __draft);
        __out = JSON.stringify(rows.map(function (r) {
          return {
            name: r._name,
            cat: String(r.category || ''),
            badge: String(r._badge || ''),
            must: r._must === true,
            reason: String(r._reason || ''),
            layer: String((r._layer && (r._layer.cls || r._layer.label)) || '')
          };
        }));
      `, sb);
      const rows = JSON.parse(sb.__out);
      rowsTotal += rows.length;
      const bad = rows.filter((r) => r.badge !== 'must' && r.badge !== 'auto');
      unbadged += bad.length;
      perScenario.push({
        scenario: band.id + ' ' + wx.id + ' ' + (overnight ? 'overnight' : 'day'),
        rows: rows.length,
        must: rows.filter((r) => r.badge === 'must').length,
        auto: rows.filter((r) => r.badge === 'auto').length,
        unbadged: bad.map((r) => r.name),
      });
      if (overnight && band.id === '5' && wx.id === 'rain60' && !printed) {
        printed = true;
        console.log('=== one scenario, row by row: ' + band.id + ' ' + wx.id + ' overnight');
        rows.forEach((r) => {
          console.log('  [' + (r.badge === 'must' ? 'REQUIRED   ' : 'RECOMMENDED') + '] '
            + r.name.padEnd(26) + ' ' + r.cat.padEnd(18) + ' ← ' + r.reason.replace(/\s+/g, ' ').slice(0, 68));
        });
      }
    }
  }
}

console.log('\n=== summary (band × weather × shape)');
perScenario.forEach((s) => {
  console.log('  ' + s.scenario.padEnd(26) + ' rows=' + String(s.rows).padEnd(3)
    + ' required=' + String(s.must).padEnd(3) + ' recommended=' + String(s.auto).padEnd(3)
    + (s.unbadged.length ? 'UNBADGED: ' + s.unbadged.join(', ') : ''));
});
console.log('\n' + rowsTotal + ' rows measured; unbadged rows: ' + unbadged);
process.exit(unbadged ? 1 : 0);
