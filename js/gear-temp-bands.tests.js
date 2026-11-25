/** gear-temp-bands.tests.js — the one band table. Run: node js/gear-temp-bands.tests.js */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
let passed = 0, failed = 0;
function assert(c, m) { if (c) passed++; else { failed++; console.log('  ✗ ' + m); } }
(async function main() {
  const mem = {};
  globalThis.localStorage = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: (k) => { delete mem[k]; },
  };
  const B = await import(pathToFileURL(path.join(__dirname, 'gear-temp-bands.mjs')).href);
  const bands = B.bands();
  assert(bands.length === 8 && bands[0].min === null, 'the bridge ships 8 bands, open-cold');
  assert(bands[7].key === 'gt18' && bands[7].max === null, 'the hottest band is open-ended');

  // Windows are the table's: ≤−5, −4–0, 1–4, 5–8, 9–12, 13–16, 17–20, 21+.
  // `max` is exclusive, so the boundary degree belongs to the WARMER band.
  assert(B.bandForTemp(-6) === 'lt0' && B.bandForTemp(-4.5) === 'lt0', '−5 and below → lt0');
  assert(B.bandForTemp(-4) === 'range0_2' && B.bandForTemp(0) === 'range0_2', '−4…0 → range0_2');
  assert(B.bandForTemp(1) === 'range2_5' && B.bandForTemp(4) === 'range2_5', '1–4 → range2_5');
  assert(B.bandForTemp(5) === 'range5_8' && B.bandForTemp(8) === 'range5_8', '5–8 → range5_8');
  assert(B.bandForTemp(9) === 'range8_12' && B.bandForTemp(12) === 'range8_12', '9–12 → range8_12');
  assert(B.bandForTemp(13) === 'range12_15' && B.bandForTemp(16) === 'range12_15', '13–16 → range12_15');
  assert(B.bandForTemp(17) === 'range15_18' && B.bandForTemp(20) === 'range15_18', '17–20 → range15_18');
  assert(B.bandForTemp(21) === 'gt18' && B.bandForTemp(25) === 'gt18', '21+ → gt18');
  assert(B.bandForTemp('') === 'range5_8' && B.bandForTemp(null) === 'range5_8', 'no reading is not zero degrees');
  assert(B.labelFor('range8_12') === '9–12°C' && B.labelFor('gt18') === '21°C+', 'labels come from the table');

  // ONE TABLE ACROSS THE SEAM: GearKit's engine copy and this bridge copy are
  // both generated from src/services/GearTempBands.mjs and pinned equal.
  const GK = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'services', 'GearKit.mjs')).href);
  const kitBands = (GK.GearKit && GK.GearKit.TEMPS) || [];
  assert(kitBands.length === bands.length,
    'GearKit ships the same number of bands as this table (' + kitBands.length + ' vs ' + bands.length + ')');
  const mismatch = kitBands.filter((b, i) => !bands[i] || b.key !== bands[i].key || b.label !== bands[i].label);
  assert(mismatch.length === 0,
    'every band key and label matches GearKit.TEMPS ('
      + mismatch.map((b) => b.key).join(', ') + ')');
  // Probe INSIDE each window: a band's `min` can be a degree the colder band
  // also covers (18 is 15–18 as well), so the boundary degree is not the test.
  const probe = (b) => (b.min == null ? -5 : (b.max == null ? b.min : (b.maxExclusive ? (b.min + b.max - 1) / 2 : b.min + 0.5)));
  assert(kitBands.every((b) => GK.GearKit.bandForTemp(probe(b)) === b.key),
    'GearKit resolves each band from the same window this table states');

  // ── Enabled is a DISPLAY preference, never an engine gap ───────────────
  assert(B.isEnabled('range2_5') === true, 'every band is offered by default');
  B.setEnabled('range2_5', false);
  assert(B.isEnabled('range2_5') === false, 'a band can be hidden from pickers');    assert(B.enabledBands().length === 7 && B.bandList().length === 8,
    'hiding one band leaves the table intact and the picker one row shorter');
  assert(B.bandForTemp(3) === 'range2_5',
    'a hidden band still grades temperatures — hiding is not an engine gap');
  B.setEnabled('range2_5', true);
  assert(B.isEnabled('range2_5') === true && mem[B.STORAGE_KEY] === undefined,
    're-enabling the last hidden band clears the stored preference');

  mem[B.STORAGE_KEY] = '{not json';
  assert(B.bandForTemp(25) === 'gt18' && B.isEnabled('gt18') === true,
    'corrupt preference storage falls back to all-visible');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
