// Side-by-side of the two surfaces, in the terms a user reads them: per
// CATEGORY and per LAYER, what each surface names. The pack's presentation
// classes are normalized to the engine's layer keys with GearPackCore's own
// documented mirror (GearPackCore.tests.js `MIRROR`: static→insulation,
// acc→accessory, pack→carry), so a RENAME is not reported as a disagreement.
//   usage: node .freebuff/surface-compare.mjs [--detail]
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { loadPanelHarness, loadPackSurface, mountPanelFor, readCatalogChips,
  readOwnedChipNames, packRowsFor, WEATHERS, ACTIVITY } from '../scripts/audit-gear-parity.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { GearTaxonomy } = await import(pathToFileURL(join(ROOT, 'src', 'services', 'GearTaxonomy.mjs')).href);
const detail = process.argv.includes('--detail');

// engine key → pack class (the pack's own MIRROR, reversed).
const PACK_TO_ENGINE = { insulation: 'static', accessory: 'acc', carry: 'pack' };
const norm = (l) => PACK_TO_ENGINE[l] || String(l).toLowerCase();

const CONDITIONS = [
  { temp: 14, weatherKey: 'clear', shape: 'overnight' },
  { temp: 14, weatherKey: 'rain', shape: 'overnight' },
  { temp: 22, weatherKey: 'clear', shape: 'day' },
  { temp: -2, weatherKey: 'clear', shape: 'multi' },
];

const H = loadPanelHarness();
const sb = loadPackSurface();
const cats = GearTaxonomy.ORDER.slice();

for (const cond of CONDITIONS) {
  const weather = WEATHERS.find((w) => w.key === cond.weatherKey);
  console.log(`\n════ CONDITION: ${ACTIVITY} · ${cond.shape} · ${cond.temp}°C · ${cond.weatherKey} · recommended`);
  let same = 0, diff = 0, packOnly = 0, panelOnly = 0;
  const notes = [];
  const onlyPackItems = [];
  const onlyPanelItems = [];
  for (const cat of cats) {
    const scenario = { cat, shape: cond.shape, temp: cond.temp, weather, mode: 'recommended' };
    const html = mountPanelFor(H, scenario);
    const chips = readCatalogChips(html, cat);
    const ownedNames = readOwnedChipNames(html);
    const rows = packRowsFor(sb, scenario);
    if (!chips.length && !ownedNames.length && !rows.length) continue;
    const panelByLayer = {};
    for (const c of chips) (panelByLayer[norm(c.layer)] = panelByLayer[norm(c.layer)] || []).push(c.name);
    // OWNED chips carry no layer attribute (the reader reads names only), so
    // they are compared by NAME against the pack's own owned rows below.
    const ownedSet = new Set(ownedNames);
    const packByLayer = {};
    for (const r of rows) (packByLayer[norm(r.layer)] = packByLayer[norm(r.layer)] || []).push(r);
    const panelLayers = Object.keys(panelByLayer).sort();
    const packLayers = Object.keys(packByLayer).sort();
    if (detail) {
      console.log(`── ${cat}`);
      for (const l of panelLayers) console.log(`   panel  ${l.padEnd(9)} ${panelByLayer[l].join(', ')}`);
      if (ownedNames.length) console.log(`   panel  ${'(own)'.padEnd(9)} ${ownedNames.join(', ')}`);
      for (const l of packLayers) {
        const names = packByLayer[l].map((r) => r.packs + (r.owned ? ' [yours]' : ''));
        const p = panelByLayer[l];
        const ok = p && packByLayer[l].every((r) => p.includes(r.packs) || ownedSet.has(r.packs));
        console.log(`   pack   ${l.padEnd(9)} ${names.join(', ')}${p ? (ok ? '' : '   ← DIFFERENT') : '   ← pack-only layer'}`);
      }
    }
    for (const l of packLayers) {
      const p = panelByLayer[l];
      const nameOk = packByLayer[l].every((r) => (p && p.includes(r.packs)) || ownedSet.has(r.packs));
      if (!p && !nameOk) { packOnly++; onlyPackItems.push(`${cat}/${l}: ${packByLayer[l].map((r) => r.packs).join(',')}`); }
      else if (nameOk) same++;
      else { diff++; notes.push(`${cat}/${l}: pack=${packByLayer[l].map((r) => r.packs).join(',')} panel=${(p || []).join(',')}`); }
    }
    for (const l of panelLayers) if (!packByLayer[l]) { panelOnly++; onlyPanelItems.push(`${cat}/${l}: ${panelByLayer[l].join(',')}`); }
  }
  console.log(`layer slots — both name the same item: ${same} | same layer, different item: ${diff} | pack-only: ${packOnly} | panel-only: ${panelOnly}`);
  if (notes.length) console.log('   different item: ' + notes.join(' ; '));
  if (onlyPackItems.length) console.log('   pack-only rows: ' + onlyPackItems.join(' ; '));
  if (onlyPanelItems.length) console.log('   panel-only slots: ' + onlyPanelItems.join(' ; '));
}
