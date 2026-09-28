// Scratch probe (NOT shipped): cross-surface sweep for the SAME input.
// For every band × shape × weather × mode it prints the pack's own missing-row
// names against the optimizer's chips, so a "the pack shows a Down Parka the
// simulator doesn't" report becomes a measurement. The compact view is read as
// raw HTML too, because that is the panel's DEFAULT landing view.
import {
  loadPanelHarness, loadPackSurface, packRowsFor, panelChipsFor,
  draftForShape, TEMPS, ACTIVITY, WEATHERS, CLOSET,
} from '../scripts/audit-gear-parity.mjs';

const H = loadPanelHarness();
const pack = loadPackSurface();
const { GearKit: GK } = await import('../src/services/GearKit.mjs');

const CATS = ['Clothing', 'Cook & Hydration', 'Essentials', 'Shelter', 'Sleep', 'Companion', 'Other'];
const SHAPES = ['day', 'overnight'];
const MODES = ['recommended', 'ultralight'];
const INTEREST = ['Down Parka', 'Water Filter', 'Freeze-Dried Meal'];

function panelHtmlFor(scenario, view) {
  const win = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: scenario.cat,
        td_gop_view: view,
        td_gop_mode: scenario.mode,
        td_gop_sim: '1',
        td_gop_temp: String(scenario.temp),
        td_gop_weather: scenario.weather.key,
        td_gop_style: scenario.shape,
        td_gop_act: ACTIVITY,
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: CLOSET,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return win.GearOptimizerPanel.getContent({});
}

const rows = [];
for (const cat of CATS) {
  for (const shape of SHAPES) {
    for (const wx of WEATHERS) {
      for (const temp of TEMPS) {
        for (const mode of MODES) {
          const scenario = { cat, shape, temp, weather: wx, mode };
          const packNames = packRowsFor(pack, scenario).map((r) => r.name);
          const chips = panelChipsFor(H, scenario).map((c) => c.name);
          const compact = panelHtmlFor(scenario, 'compact');
          const table = panelHtmlFor(scenario, 'table');
          for (const name of INTEREST) {
            const inPack = packNames.includes(name);
            const inChips = chips.includes(name);
            const inCompact = compact.includes('>' + name + '<') || compact.includes('title="' + name);
            const inTable = table.includes('>' + name + '<') || table.includes('title="' + name);
            if (inPack || inChips || inCompact || inTable) {
              rows.push([cat, shape, temp, wx.key, mode, name,
                'pack=' + (inPack ? 'Y' : 'n'), 'chips=' + (inChips ? 'Y' : 'n'),
                'compact=' + (inCompact ? 'Y' : 'n'), 'table=' + (inTable ? 'Y' : 'n')].join(' | '));
            }
          }
        }
      }
    }
  }
}
console.log(rows.join('\n'));
console.log('\ntotal rows: ' + rows.length);
