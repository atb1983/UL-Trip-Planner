#!/usr/bin/env node
/**
 * scripts/audit-gear-role-collisions.tests.js
 *
 * The gate is only worth having if it FAILS on the defect it was written for.
 * These pins hand the pure audit a fixture catalogue and read the finding, then
 * run it against the live modules and require the shipped catalogue to carry
 * nothing beyond the documented exemptions.
 *
 * Run: node scripts/audit-gear-role-collisions.tests.js
 */
'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const path = require('path');

const SCRIPT = path.join(__dirname, 'audit-gear-role-collisions.mjs');

/** A projection stub: rows per (category, band, act, mode, shape, weather). */
function rowsFrom(table) {
  return (cat, band, act, mode) => {
    const rows = table[cat] || [];
    return rows.filter((r) => {
      if (r.strategies && r.strategies.indexOf(mode) === -1) return false;
      if (r.temp && r.temp.indexOf('any') === -1 && r.temp.indexOf(band) === -1) return false;
      if (r.act && r.act.indexOf(act) === -1) return false;
      return true;
    });
  };
}

(async () => {
  const mod = await import(path.join('file://', SCRIPT));
  let passed = 0;
  let failed = 0;
  const check = (cond, msg) => {
    if (cond) { passed++; return; }
    failed++;
    console.log('  \u2717 ' + msg);
  };

  // 1. THE HISTORICAL DEFECT: the same job filed from two categories.
  const liner = mod.findCrossCategoryRoleCollisions(['Other', 'Essentials'], rowsFrom({
    Other: [{ name: 'Pack Liner', layer: 'liner', wt: '60 g' }],
    Essentials: [{ name: 'Waterproof Pack Liner', layer: 'liner', wt: '45 g' }],
  }));
  check(liner.length === 1, 'the Pack Liner / Waterproof Pack Liner pair is reported');
  check(liner[0] && liner[0].role === 'liner', 'and it names the shared role');
  check(liner[0] && liner[0].categories.Other.join() === 'Pack Liner'
    && liner[0].categories.Essentials.join() === 'Waterproof Pack Liner',
    'with each name attributed to the category that files it');

  // 2. The same role in ONE category is the catalogue's stated design (the pick
  //    rule resolves it), so it is not reported.
  const sameCat = mod.findCrossCategoryRoleCollisions(['Clothing'], rowsFrom({
    Clothing: [
      { name: 'Down Jacket', layer: 'static' },
      { name: 'UL Down Jacket', layer: 'static', strategies: ['ultralight'] },
    ],
  }));
  check(sameCat.length === 0, 'two rows in ONE category are not a collision (pickLayerItem owns that)');

  // 3. A mode-gated twin in ANOTHER category IS a finding, and deliberately so.
  //    Within one category `pickLayerItem` chooses between the ordinary row and
  //    its UL twin; across categories nothing does — the pack sections them
  //    apart, so the mode filter cannot retire the ordinary row in favour of a
  //    row that lives somewhere else.
  const modeSplit = mod.findCrossCategoryRoleCollisions(['Clothing', 'Other'], rowsFrom({
    Clothing: [{ name: 'Shell', layer: 'shell' }],
    Other: [{ name: 'UL Shell', layer: 'shell', strategies: ['ultralight'] }],
  }));
  check(modeSplit.filter((f) => f.role === 'shell').length === 1,
    'a UL twin filed from another category is reported (nothing picks across sections)');

  // 4. A role two categories answer but no projection offers together is not a
  //    finding: the gate reads what is actually advised.
  const disjoint = mod.findCrossCategoryRoleCollisions(['Clothing', 'Sleep'], rowsFrom({
    Clothing: [{ name: 'Trail Pants', layer: 'bottom', temp: ['gt18'] }],
    Sleep: [{ name: 'Sleep Leggings', layer: 'bottom', temp: ['lt0'] }],
  }));
  check(disjoint.filter((f) => f.role === 'bottom').length === 0,
    'two names that no single band offers together are not a collision');

  // 5. LIVE: the shipped catalogue must not have grown past the exemptions.
  let out = '';
  let code = 0;
  try {
    out = execFileSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  } catch (err) {
    out = (err.stdout || '') + (err.stderr || '');
    code = err.status == null ? 1 : err.status;
  }
  check(code === 0, 'the shipped catalogue passes the gate (exit ' + code + ')');
  check(!/Pack Liner/.test(out), 'no liner duplicate is reported by the live run');
  check(out.indexOf('undefined') === -1, 'the live report has no undefined labels');

  // The exemptions must be printed, so "it passed" is never "nothing is exempt".
  check(/documented exemption/.test(out), 'the live run prints its exemptions');
  check(mod.ALLOWED.length === 2, 'the exemption list is exactly the two documented pairs');

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
