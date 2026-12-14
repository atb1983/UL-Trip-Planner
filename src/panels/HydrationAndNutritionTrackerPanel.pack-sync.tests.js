/**
 * HydrationAndNutritionTrackerPanel.pack-sync.tests.js — an OPEN card keeps the
 * gear checklist honest.
 * ============================================================================
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * The card's water and food rows are also rows of `td_gear_checklist`, and the
 * amount has one owner per write: the card derived it, the pack carries it. The
 * `mount` path already knew that — a drifted plan is handed over on the way in
 * (`_planDriftedFromPack` → `_syncDerivedRowsToPack`).
 *
 * What it did NOT do was the same thing while the panel was ALREADY OPEN. A new
 * duration, activity or resupply stop moves the plan's water and food, the
 * announcement arrived, and the handler only repainted: the card stated the new
 * figure while the checklist kept the amount it was opened with (user report
 * 2026-12-09: "it is not updating when adding or removing food or water").
 *
 * Three things are pinned here:
 *
 *   1. A MOVED PLAN IS HANDED OVER. `_reconcilePlanToPack` writes only when the
 *      trip exists AND the plan has drifted — the mount's own two guards.
 *   2. NO TRIP, NO WRITE. The dashboard simulator's rows never leave the
 *      dashboard, whatever moved.
 *   3. BOTH SIGNALS RECONCILE. `td:hydration-changed` and the draft save are the
 *      two ways a plan input changes while the card is open.
 *
 * Run:    node src/panels/HydrationAndNutritionTrackerPanel.pack-sync.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC_PATH = path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs');
const src = fs.readFileSync(SRC_PATH, 'utf8');

let passed = 0;
const failures = [];
function ok(cond, message) {
  if (cond) { passed += 1; return; }
  failures.push(message);
  console.log('  ✗ ' + message);
}

/** One `function name(` / `var name = function` body, brace-linked, or ''. */
function fnSource(name) {
  let start = src.indexOf('function ' + name + '(');
  if (start === -1) start = src.indexOf('var ' + name + ' = function');
  if (start === -1) return '';
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return src.slice(start);
}

// ── 1. the helper exists and is the one the handlers call ────────────────────
const reconcileSrc = fnSource('_reconcilePlanToPack');
ok(!!reconcileSrc, '_reconcilePlanToPack exists');
ok(/_hasTrip\(\)/.test(reconcileSrc),
  'the reconcile asks whether this surface is a TRIP (the simulator never writes a checklist)');
ok(/_planDriftedFromPack\(\)/.test(reconcileSrc),
  'the reconcile asks whether the plan actually drifted (a matching plan writes nothing)');
ok(/_syncDerivedRowsToPack\(_derivedPackRows\(\)\)/.test(reconcileSrc),
  'the reconcile hands over the PLAN\u2019s rows, the same payload mount pushes');

const handlerOf = (name) => {
  const s = fnSource(name);
  if (s) return s;
  const at = src.indexOf(name + ' = function');
  return at === -1 ? '' : src.slice(at, at + 600);
};
const scenHandler = handlerOf('onScenarioChanged');
const draftHandler = handlerOf('onDraftChanged');
ok(scenHandler.indexOf('_reconcilePlanToPack') !== -1,
  'td:hydration-changed reconciles before the repaint (got: ' +
  scenHandler.replace(/\s+/g, ' ').slice(0, 120) + ')');
ok(draftHandler.indexOf('_reconcilePlanToPack') !== -1,
  'a draft save (a resupply stop on the route card) reconciles too');
ok(draftHandler.indexOf('_syncSim') < draftHandler.indexOf('_reconcilePlanToPack'),
  'the scenario is re-read BEFORE its rows are compared, or the drift test measures the old plan');

// ── 1b. the water row states the WHOLE BAG, not the drinking step ──────────
// User report 2026-12-14: the pack's plan section read "Water Carry 5.2L /
// 5.20 kg" while the planner card read 1.0 L for the same trip. The list the
// pack mirrors stated the step alone, so the bag the pack weighed and the bag
// the planner described were two different bottles.
const adjustedSrc = fnSource('_adjustedDerivedRows');
ok(!!adjustedSrc, '_adjustedDerivedRows exists (the list the pack mirrors)');
ok(/if \(key === 'water'\) \{[\s\S]{0,1400}?extraL/.test(adjustedSrc)
  && /'cookWater'/.test(adjustedSrc) && /'petWater'/.test(adjustedSrc),
  'the water row adds the meals\u2019 water and the animals\u2019 bottles to the drinking step');
ok(/copy\.weight = Math\.round\(value \* 1000\)/.test(adjustedSrc),
  'and its weight follows that figure \u2014 the pack and the planner mirror one number');

// ── 2. behaviour: the guards, run with the panel's own helper ────────────────
function runReconcile(opts) {
  const sandbox = {
    writes: [],
    _hasTrip: () => opts.trip,
    _planDriftedFromPack: () => opts.drifted,
    _derivedPackRows: () => [{ name: 'Water Carry 2.0L' }],
  };
  sandbox._syncDerivedRowsToPack = (rows) => { sandbox.writes.push(rows); };
  vm.createContext(sandbox);
  vm.runInContext(reconcileSrc, sandbox);
  sandbox._reconcilePlanToPack();
  return sandbox.writes;
}

let writes = runReconcile({ trip: true, drifted: true });
ok(writes.length === 1, 'a drifted trip plan is written ONCE (got ' + writes.length + ')');
ok(writes[0] && writes[0][0] && writes[0][0].name === 'Water Carry 2.0L',
  'the write carries the plan\u2019s own rows');

writes = runReconcile({ trip: true, drifted: false });
ok(writes.length === 0, 'a plan that still matches the checklist writes nothing');

writes = runReconcile({ trip: false, drifted: true });
ok(writes.length === 0, 'the dashboard simulator writes nothing, however far it drifts');

// A bridge that throws is the pack's problem, not the card's: the repaint after
// the reconcile must still happen.
const throwing = {
  _hasTrip: () => true,
  _planDriftedFromPack: () => true,
  _derivedPackRows: () => [],
  _syncDerivedRowsToPack: () => { throw new Error('no bridge'); },
};
throwing.globalThis = throwing;
vm.createContext(throwing);
vm.runInContext(reconcileSrc, throwing);
let threw = false;
try { throwing._reconcilePlanToPack(); } catch (_) { threw = true; }
ok(!threw, 'a pack that refuses the write does not break the card\u2019s repaint');

console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) {
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
