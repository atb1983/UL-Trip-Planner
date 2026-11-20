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
const start = SRC.indexOf('function _tempBands()');
const end = SRC.indexOf('function _tempLabel(');
assert(start > 0 && end > start, 'the picker helpers live in the dialog');

const helpers = (start > 0 && end > start) ? SRC.slice(start, end) : '';

// The canonical table's shape (GearKit.TEMPS): key, label, icon.
const TEMPS = [
  { key: 'lt0', label: '<0°C', icon: '🏔️' },
  { key: 'range0_2', label: '0–2°C', icon: '🧊' },
  { key: 'range15_18', label: '15–18°C', icon: '☀️' },
  { key: 'range18_20', label: '18–20°C', icon: '☀️' },
  { key: 'gt18', label: '>20°C', icon: '🔥' },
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
vm.runInContext(helpers + '\nthis.__pills = _tempPillOptions("range18_20;range_gt18");', sandbox, {
  filename: 'GearEditDialog.html#temp-pills',
});

const html = String(sandbox.__pills || '');
assert(html.indexOf('data-temp="range18_20"') !== -1 && html.indexOf('18–20°C') !== -1,
  'the 18–20 °C band renders from the table');
assert(html.indexOf('data-temp="range_gt18"') !== -1 && html.indexOf('&gt;20°C') !== -1,
  'the >20 °C band renders, under the legacy token the closet stores');
assert(/data-temp="range18_20"[^>]*aria-pressed="true"/.test(html),
  'a picked band is pressed, not merely drawn');
assert(html.indexOf('data-temp="range_lt0"') !== -1 && html.indexOf('&lt;0°C') !== -1,
  'a label with a bracket is escaped into text, never markup');
assert(html.indexOf('data-temp="any"') !== -1, 'ANY still closes the row');
assert(html.indexOf('data-temp="range0_2"') !== -1, 'the colder bands are all there');

// The markup asks the table; there is no second copy left to drift.
assert(SRC.indexOf('${_tempPillOptions(currentBestForTemp)}') !== -1,
  'the pill row is rendered from the one table');
assert(SRC.indexOf('class="temp-pill ${window.globalSplitGearMultiValue') === -1,
  'no hardcoded pill list remains in the markup');
assert(SRC.indexOf('TEMP_LABELS') === -1,
  'the second label map is gone — labels come from the same table');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
