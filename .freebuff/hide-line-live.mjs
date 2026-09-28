#!/usr/bin/env node
/* What the served panel ACTUALLY renders for the readiness card's new line,
 * read out of the real panel through the parity gate's own mock-DOM harness.
 *
 * Usage: node .freebuff/hide-line-live.mjs [day|overnight|multi] [activity] [sim 1|0]
 */
import { loadPanelHarness } from '../scripts/audit-gear-parity.mjs';

const style = process.argv[2] || 'day';
const act = process.argv[3] || 'running';
const sim = process.argv[4] === undefined ? '1' : process.argv[4];
const H = loadPanelHarness();

const ls = (vals) => ({
  getItem: (k) => (vals[k] !== undefined ? vals[k] : null),
  setItem() {}, removeItem() {},
});
const state = {
  td_gop_view: 'table', td_gop_sim: sim, td_gop_temp: '22', td_gop_mode: 'recommended',
  td_gop_gaps: '1', td_gop_style: style, td_gop_act: act,
};
const win = H.loadPanel('GearOptimizerPanel.mjs', {
  localStorage: ls(state),
  cachedGearItems: [
    { id: '1', name: 'Sun Hoody', weight: 180, category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'any', bestForActivity: 'any' },
  ],
  globalShowToast() {}, globalShowConfirmDialogV2() {}, globalShowAddGeaModalWithPrefilledItem() {}, API: null,
});
const slot = H.createMockElement('div');
win.GearOptimizerPanel.mount(slot, {});

const html = slot.innerHTML;
const at = html.indexOf('class="sim-readiness-hide"');
const block = at === -1 ? '' : html.slice(at, html.indexOf('</div>', at) + 6);
const strip = (h) => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

console.log(`\nstyle=${style}  activity=${act}  simulator=${sim}`);
console.log('  block :', block ? 'present' : 'ABSENT');
if (block) console.log('  reads :', strip(block));
if (block) console.log('  raw   :\n' + block.replace(/></g, '>\n          <'));
