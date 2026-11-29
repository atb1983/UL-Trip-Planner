/**
 * GearEditDialog.temp-pills.tests.js — the temperature picker reads ONE table.
 * ============================================================================
 *
 * The picker used to be nine hardcoded buttons in the dialog's markup, so it
 * kept an 8-band vocabulary while the engine grew 18–20 °C and >20 °C: neither
 * band could be picked at all (user report 2026-11-20: "we are missing the 18–20º
 * and the >20º ones. this needs to come from 1 single source of truth so this
 * difference won't happen again").
 *
 * These assertions pin the two halves of that: the markup renders from the
 * table (`_tempPillOptions` over `window.GearKit.TEMPS`), and the renderer
 * states every band the table declares — including the two that were missing —
 * with the stored token spelling the closet already holds.
 *
 * Run:    node src/components/GearEditDialog.temp-pills.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else { failed++; console.log('  ✗ ' + msg); }
}

const SRC = fs.readFileSync(path.join(__dirname, 'GearEditDialog.html'), 'utf8');

// The picker helpers are contiguous in the dialog: `_tempBands` … `_tempLabel`.
// The slice starts at the dialog's ONE text resolver (`_gearEditT`): the pills
// resolve their copy through it, so the extracted region has to carry it.
const start = SRC.indexOf('const _gearEditT = ');
const end = SRC.indexOf('function _tempLabel(');
assert(start > 0 && end > start, 'the picker helpers live in the dialog');

const helpers = (start > 0 && end > start) ? SRC.slice(start, end) : '';

// The canonical table's shape (GearKit.TEMPS): key, label, icon.
const TEMPS = [
  { key: 'lt0', label: '<0°C', icon: '🏔️' },
  { key: 'range0_2', label: '0–1°C', icon: '🧊' },
  { key: 'range15_18', label: '15–17°C', icon: '☀️' },
  { key: 'range15_18', label: '18–20°C', icon: '🌞' },
  { key: 'gt18', label: '21°C+', icon: '🔥' },
];

const sandbox = {
  window: {
    GearKit: { TEMPS },
    globalSplitGearMultiValue(value) {
      return String(value || '').split(';').map((s) => s.trim()).filter(Boolean);
    },
  },
  console,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(helpers
  + '\nthis.__pills = _tempPillOptions("range15_18;range_gt18");'
  + '\nthis.__mixed = _tempPillOptions("gt18;range15_18");'
  + '\nthis.__mixedValue = _tempCanonicalValue("gt18;range15_18");'
  + '\nthis.__legacyHot = _tempCanonicalValue("hot");', sandbox, {
  filename: 'GearEditDialog.html#temp-pills',
});

const html = String(sandbox.__pills || '');
assert(html.indexOf('data-temp="range15_18"') !== -1 && html.indexOf('18–20°C') !== -1,
  'the 18–20 °C band renders from the table');
assert(html.indexOf('data-temp="range_gt18"') !== -1 && html.indexOf('21°C+') !== -1,
  'the >20 °C band renders, under the legacy token the closet stores');
assert(/data-temp="range15_18"[^>]*aria-pressed="true"/.test(html),
  'a picked band is pressed, not merely drawn');
assert(html.indexOf('data-temp="range_lt0"') !== -1 && html.indexOf('&lt;0°C') !== -1,
  'a label with a bracket is escaped into text, never markup');
assert(html.indexOf('data-temp="any"') !== -1, 'ANY still closes the row');
assert(html.indexOf('data-temp="range0_2"') !== -1, 'the colder bands are all there');
assert(html.indexOf('☀️ 15–17°C') !== -1 && html.indexOf('🌞 18–20°C') !== -1,
  'the two warm bands carry their own icon, not one shared ☀️');

// A stored value can arrive in the ENGINE spelling (`gt18`) while the pills are
// keyed by the closet token (`range_gt18`). The two disagreements used to be
// summarised apart from the pill row: the chip said "21°C+, 5–7°C" with
// 5–8 pressed and >20 not (user report 2026-11-23). Both spellings must
// resolve to the same pill so the row and the summary describe one selection.
const mixed = String(sandbox.__mixed || '');
assert(/data-temp="range_gt18"[^>]*aria-pressed="true"/.test(mixed),
  'the engine spelling lights the >20 pill instead of only naming it in the summary');
assert(/data-temp="range15_18"[^>]*aria-pressed="true"/.test(mixed),
  'and the other selected band stays pressed');
assert(String(sandbox.__mixedValue) === 'range_gt18;range15_18',
  'the stored value is rewritten in the picker spelling it is compared against');
assert(String(sandbox.__legacyHot) === 'range_gt18', 'a legacy `hot` token resolves to the hot pill');

// The markup asks the table; there is no second copy left to drift.
assert(SRC.indexOf('${_tempPillOptions(currentBestForTemp)}') !== -1,
  'the pill row is rendered from the one table');
assert(SRC.indexOf('class="temp-pill ${window.globalSplitGearMultiValue') === -1,
  'no hardcoded pill list remains in the markup');
assert(SRC.indexOf('TEMP_LABELS') === -1,
  'the second label map is gone — labels come from the same table');

// The picker is NOT Clothing-only: a tent, stove or pad can be rated for a
// temperature too, and opening such an item must not clear what it stored
// (user request 2026-11-23: "allow me always to set up the [temperature]
// regardless of the category and subcategory").
assert(SRC.indexOf('syncBestTempVisibility') === -1,
  'no category gate hides the temperature picker');
assert(SRC.indexOf('group.hidden = !hasClothing') === -1,
  'no code hides the picker for non-Clothing items');
assert(!/id="best-temp-group"[^>]*\shidden/.test(SRC),
  'the picker group is never rendered hidden');

// The range DISPLAY preference (Preferences → Extensions → Gear Manager, one
// table in src/services/GearTempBands.mjs) hides a range from the picker. It
// is a display filter, not a data migration: a range already stored on the
// item still renders pressed, so opening the form never silently drops it.
sandbox.window.GearKit.gearBands = { isEnabled: (key) => key !== 'range0_2' };
vm.runInContext(
  'this.__filtered = _tempPillOptions("any");'
  + '\nthis.__keptHidden = _tempPillOptions("range0_2");',
  sandbox, { filename: 'GearEditDialog.html#temp-pills-filtered' });
assert(String(sandbox.__filtered).indexOf('data-temp="range0_2"') === -1,
  'a hidden range is not offered by the picker');
assert(String(sandbox.__filtered).indexOf('data-temp="range15_18"') !== -1,
  'the ranges that are still shown render as before');
assert(/data-temp="range0_2"[^>]*aria-pressed="true"/.test(String(sandbox.__keptHidden)),
  'an item already rated for a hidden range still shows that range pressed');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
