// Scratch probe (NOT shipped): for one identical trip, print
//   · the Gear Pack's own recommendation rows (`_detectMissingMandatory`)
//   · the Gear Optimizer simulator's suggestion chips (panel, sim ON)
//   · the engine's plan suggestions for each side's own input
// so a claim like "the pack shows a Down Parka the simulator does not" becomes a
// measurement instead of an opinion.
import {
  loadPanelHarness, loadPackSurface, packRowsFor, panelChipsFor,
  draftForShape, TEMPS,
} from '../scripts/audit-gear-parity.mjs';

const H = loadPanelHarness();
const pack = loadPackSurface();
const { GearKit: GK } = await import('../src/services/GearKit.mjs');

const cases = [
  { cat: 'Clothing', shape: 'overnight', temp: -2, weather: { key: 'rain', rainPercent: 65, windKmh: 0 }, mode: 'recommended' },
  { cat: 'Clothing', shape: 'overnight', temp: -2, weather: { key: 'rain', rainPercent: 20, windKmh: 0 }, mode: 'recommended' },
  { cat: 'Clothing', shape: 'overnight', temp: 1, weather: { key: 'rain', rainPercent: 20, windKmh: 0 }, mode: 'recommended' },
  { cat: 'Clothing', shape: 'overnight', temp: 1, weather: { key: 'clear', rainPercent: 0, windKmh: 0 }, mode: 'recommended' },
  { cat: 'Cook & Hydration', shape: 'overnight', temp: 1, weather: { key: 'rain', rainPercent: 20, windKmh: 0 }, mode: 'recommended' },
  { cat: 'Cook & Hydration', shape: 'day', temp: 16, weather: { key: 'clear', rainPercent: 0, windKmh: 0 }, mode: 'recommended' },
  { cat: 'Shelter', shape: 'overnight', temp: 1, weather: { key: 'clear', rainPercent: 0, windKmh: 0 }, mode: 'recommended' },
  { cat: 'Essentials', shape: 'overnight', temp: 1, weather: { key: 'clear', rainPercent: 0, windKmh: 0 }, mode: 'recommended' },
];

for (const c of cases) {
  const band = GK.bandForTemp(c.temp);
  const packRows = packRowsFor(pack, c);
  const chips = panelChipsFor(H, c);
  const planPack = GK.strategyPlan('recommended', {
    tempKey: band, activity: 'hiking', shape: c.shape,
    weather: { rainPercent: c.weather.rainPercent, windKmh: c.weather.windKmh },
  });
  const planPanel = GK.strategyPlan('recommended', {
    tempKey: band, activity: 'hiking', shape: c.shape, weather: c.weather.key,
  });
  console.log('\n=== ' + c.cat + ' · ' + c.shape + ' · ' + c.temp + '°C (' + band + ') · ' + c.weather.key + ' ' + c.weather.rainPercent + '%');
  console.log('  pack rows   :', JSON.stringify(packRows));
  console.log('  panel chips :', JSON.stringify(chips));
  console.log('  plan (pack) :', JSON.stringify(((planPack.categories[c.cat] || {}).suggestions || []).map((s) => s.name + '[' + s.layer + ']')));
  console.log('  plan (panel):', JSON.stringify(((planPanel.categories[c.cat] || {}).suggestions || []).map((s) => s.name + '[' + s.layer + ']')));
  console.log('  req  (pack) :', JSON.stringify((planPack.categories[c.cat] || {}).required));
  console.log('  req  (panel):', JSON.stringify((planPanel.categories[c.cat] || {}).required));
  console.log('  inShape     :', JSON.stringify((planPack.categories[c.cat] || {}).inShape),
    '| severity pack/panel:', planPack.weatherSeverity + '/' + planPanel.weatherSeverity);
}
