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
  assert(bands.length === 9 && bands[0].min === null, 'shipped table has 9 bands, open-cold');
  assert(bands[8].key === 'gt18' && bands[8].max === null, 'hottest band is open-ended');
  assert(B.bandForTemp(-3) === 'lt0', 'below zero → lt0');
  assert(B.bandForTemp(-0.5) === 'lt0' && B.bandForTemp(0) === 'range0_2', 'the cold boundary is half-open');
  assert(B.bandForTemp(2) === 'range2_5', 'a shared boundary belongs to the warmer range');
  assert(B.bandForTemp(18) === 'range18_20' && B.bandForTemp(19) === 'range18_20', '18–19 is the warm window');
  assert(B.bandForTemp(20) === 'gt18', '20 starts the hot band');
  assert(B.bandForTemp(25) === 'gt18', 'hot day → gt18');
  assert(B.bandForTemp('') === 'range5_8' && B.bandForTemp(null) === 'range5_8', 'no reading is not zero degrees');
  assert(B.labelFor('range8_12') === '8–12°C', 'label comes from the table');

  assert(B.labelFor('gt18') === '>20°C', 'the hottest label follows its boundary');
  assert(B.validate(bands).ok === true, 'the shipped table validates');

  // A user table is honoured only when it is contiguous: a boundary moved by
  // hand must not leave a temperature with no range or with two.
  const coarse = bands.map((b) => Object.assign({}, b));
  assert(B.save(coarse).ok === true, 'a re-saved contiguous table is accepted');
  const overlap = bands.map((b) => Object.assign({}, b));
  overlap[7].max = 21;
  assert(B.validate(overlap).reason === 'overlap', 'an overlap is named');
  overlap[7].max = 19;
  assert(B.validate(overlap).reason === 'gap', 'a gap is named');
  assert(B.save(overlap).ok === false && B.bandForTemp(19) === 'range18_20', 'a rejected save changes nothing');

  // ONE TABLE, CHECKED ACROSS THE SEAM. `GearKit.TEMPS` is what the dialog, the
  // optimizer, the pack and the palette read; this module is what the table is
  // documented as. They are two files because one is the engine and one is the
  // browser seam, so the shapes are pinned equal here — adding a band to one and
  // not the other is exactly the drift that left 18–20 °C out of the picker.
  const GK = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'services', 'GearKit.mjs')).href);
  const kitBands = (GK.GearKit && GK.GearKit.TEMPS) || [];
  assert(kitBands.length === bands.length,
    'GearKit ships the same number of bands as this table (' + kitBands.length + ' vs ' + bands.length + ')');
  const mismatch = kitBands.filter((b, i) => !bands[i] || b.key !== bands[i].key || b.label !== bands[i].label);
  assert(mismatch.length === 0,
    'every band key and label matches GearKit.TEMPS ('
      + mismatch.map((b) => b.key).join(', ') + ')');
  assert(bands.some((b) => b.key === 'range18_20') && bands.some((b) => b.key === 'gt18'),
    'the 18–20 and >20 bands exist in the one table');

  mem[B.STORAGE_KEY] = '{not json';
  assert(B.bandForTemp(25) === 'gt18', 'corrupt storage falls back to the shipped table');
  assert(B.reset().length === 9 && mem[B.STORAGE_KEY] === undefined, 'reset clears the override');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
