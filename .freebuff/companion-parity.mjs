// Is the optimizer's Companion (dog) gear missing from the pack, or merely
// pet-gated? `_hasCompanionPet` reads draft flags, so the sandbox draft needs a
// dog for the pack to answer at all.
//   usage: node .freebuff/companion-parity.mjs
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join } from 'node:path';
import vm from 'node:vm';
import { loadPanelHarness, loadPackSurface, mountPanelFor, readCatalogChips,
  readOwnedChipNames, WEATHERS, ACTIVITY, draftForShape } from '../scripts/audit-gear-parity.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const H = loadPanelHarness();
const sb = loadPackSurface();
const weather = WEATHERS.find((w) => w.key === 'clear');

function packRows(cat, shape, temp, draftExtra) {
  sb.__items = JSON.parse(JSON.stringify([
    { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 140 },
  ]));
  sb.__store.td_gear_closet = JSON.stringify([]);
  sb.__wx = { tempLow: temp, tempHigh: temp + 8, rain: 0, windKmh: 0, tripTempKnown: true, hasLive: true };
  sb.__draft = Object.assign({ activity: ACTIVITY }, draftForShape(shape), draftExtra);
  vm.runInContext('window.draftTripData = __draft;'
    + 'window.lastApiResult = __draft;'
    + '__out = JSON.stringify(_detectMissingMandatory(__items, __wx, __draft)'
    + '.map(function (r) { return { name: r._name, cat: String(r.category || \'\'),'
    + ' layer: r._layer ? String(r._layer.cls || r._layer) : \'\', packs: _recChecklistName(r) }; }));', sb);
  return JSON.parse(sb.__out).filter((r) => r.cat === cat);
}

for (const shape of ['overnight', 'multi']) {
  const scenario = { cat: 'Companion', shape, temp: 14, weather, mode: 'recommended' };
  const html = mountPanelFor(H, scenario);
  const panel = readCatalogChips(html, 'Companion').map((c) => `${c.layer}:${c.name}`);
  const noPet = packRows('Companion', shape, 14, {});
  const withPet = packRows('Companion', shape, 14, { dogComing: true });
  console.log(`\nCompanion · ${shape} · 14°C · clear`);
  console.log('  optimizer chips     : ' + (panel.join(' | ') || '(none)'));
  console.log('  pack, no pet        : ' + (noPet.map((r) => `${r.layer}:${r.packs}`).join(' | ') || '(no rows — pet-gated)'));
  console.log('  pack, dogComing=true: ' + (withPet.map((r) => `${r.layer}:${r.packs}`).join(' | ') || '(no rows)'));
}
console.log('\n(owned chips on the Clinic side are read separately; this probe is about the Companion category)');
