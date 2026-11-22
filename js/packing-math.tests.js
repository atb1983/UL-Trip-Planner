/**
 * js/packing-math.tests.js — food weight + fuel canister sizing tests.
 * =========================================================
 *
 * The load-bearing property is that every output is an ESTIMATE over a
 * documented heuristic: food weight comes from the kcal target divided by the
 * food's density AS PACKED (freeze-dried is far denser than the meal it
 * becomes), and fuel from days x boils/day x grams-per-boil.
 *
 * Covered:
 *   1. Food weight from a kcal target (density + gramsPerKcal fallback)
 *   2. Zero / negative / junk targets read 0 g, never NaN
 *   3. Overrides actually win over config and defaults
 *   4. Fuel from days, with a sub-day trip still getting a whole boil
 *   5. Canister suggestion picks the smallest that fits, with headroom
 *   6. A need beyond every size says so instead of implying a can that isn't sold
 *   7. The combined answer + the estimate flag
 *   8. Exposure / GAS-include safety, and the config it reads
 *
 * Run: node js/packing-math.tests.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'packing-math.mjs'), 'utf8');

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); }
}

/**
 * Load the module, optionally with a NUTRITION_CONFIG.
 *
 * The config is read at CALL time (like every other js/ module), so the window
 * has to stay installed for the duration of the assertions — not only while the
 * module evaluates. The returned handle therefore keeps the window alive:
 * call `.release()` when the group is done, exactly as a browser keeps it for
 * the whole session.
 */
function load(config) {
  // The config is read at CALL time, so the window stays installed for the
  // assertions that follow — `release()` puts back whatever was there before.
  // Either way a window OBJECT remains behind: `window.NUTRITION_CONFIG` is
  // read on every call, so a caller asserting the shipped defaults needs a
  // window to read, just not a configured one.
  const prevWin = globalThis.window;
  globalThis.window = config ? { NUTRITION_CONFIG: config } : {};
  try {
    vm.runInThisContext(SRC, { filename: 'packing-math.mjs' });
    const api = globalThis.window.PackingMath;
    api.release = function () {
      if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    };
    return api;
  } catch (e) {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    throw e;
  }
}

const M = load(null);

console.log('\npacking-math: food weight');

t('food weight comes from the kcal target and the PACKED density', () => {
  // 400 kcal/100 g packed → 0.25 g per kcal. A 3,000 kcal day is 750 g; the
  // old 125 kcal/100 g was a WET/canned density and made it 2.4 kg — every
  // trip's food ~3× too heavy (user report 2026-11-22).
  assert.strictEqual(M.foodGrams(3000), 750, '3,000 kcal → 750 g (got ' + M.foodGrams(3000) + ')');
  assert.strictEqual(M.foodGrams(1000), 250, '1,000 kcal → 250 g (got ' + M.foodGrams(1000) + ')');
  assert.strictEqual(M.foodGrams(400), 100, 'exactly one 100 g portion (got ' + M.foodGrams(400) + ')');
});

t('a zero / negative / junk kcal target reads 0 g, never NaN', () => {
  [0, -500, null, undefined, NaN, 'lots'].forEach(function (v) {
    assert.strictEqual(M.foodGrams(v), 0, 'kcal ' + JSON.stringify(v) + ' → 0 g (got ' + M.foodGrams(v) + ')');
  });
});

t('the DENSITY wins over gramsPerKcal when both are present', () => {
  // density → 0.8 g/kcal; the explicit override would say 1.0. The density is
  // the more meaningful of the two and the one a user adjusts.
  assert.strictEqual(M.foodGrams(1000, { kcalPer100g: 250, gramsPerKcal: 1 }), 400,
    '250 kcal/100 g → 0.4 g/kcal → 400 g (got ' + M.foodGrams(1000, { kcalPer100g: 250, gramsPerKcal: 1 }) + ')');
});

t('gramsPerKcal is the fallback when the config sets only that', () => {
  // gramsPerKcal = 1 → 1 g per kcal, so 1,000 kcal is 1,000 g.
  assert.strictEqual(M.foodGrams(1000, { kcalPer100g: 0, gramsPerKcal: 1 }), 1000,
    'a zero density falls back to gramsPerKcal (got ' + M.foodGrams(1000, { kcalPer100g: 0, gramsPerKcal: 1 }) + ')');
});

console.log('\npacking-math: fuel');

t('fuel = days x boils/day x grams/boil', () => {
  // Defaults: 2 boils/day x 4 g. 3 days = 6 boils = 24 g.
  assert.strictEqual(M.fuelGrams(3), 24, '3 days → 24 g (got ' + M.fuelGrams(3) + ')');
  assert.strictEqual(M.fuelGrams(1), 8, '1 day → 8 g (got ' + M.fuelGrams(1) + ')');
  assert.strictEqual(M.fuelGrams(7), 56, '7 days → 56 g (got ' + M.fuelGrams(7) + ')');
});

t('a sub-day trip still gets one boil\'s worth, not a fraction of a gram', () => {
  // Nobody boils a third of a time: a 6-hour walk needs hot water for lunch.
  assert.strictEqual(M.fuelGrams(0.25), 8, 'a quarter day → one boil day (got ' + M.fuelGrams(0.25) + ')');
  assert.strictEqual(M.fuelGrams(1.2), 16, 'a 1.2-day trip ceils to 2 boil days (got ' + M.fuelGrams(1.2) + ')');
});

t('a zero / negative / junk day count needs no fuel', () => {
  [0, -1, null, undefined, NaN, 'x'].forEach(function (v) {
    assert.strictEqual(M.fuelGrams(v), 0, 'days ' + JSON.stringify(v) + ' → 0 g (got ' + M.fuelGrams(v) + ')');
  });
});

t('boils/day is overridable (a cold snap means more)', () => {
  assert.strictEqual(M.fuelGrams(2, { boilsPerDay: 4 }), 32,
    '4 boils/day x 2 days x 4 g = 32 g (got ' + M.fuelGrams(2, { boilsPerDay: 4 }) + ')');
});

console.log('\npacking-math: canister');

t('the suggestion is the SMALLEST size that holds the fuel with headroom', () => {
  // Headroom 10%: 24 g of fuel needs 26.4 g of can.
  assert.strictEqual(M.suggestCanister(24).sizeGrams, 100, '24 g → the 100 g can (got ' + M.suggestCanister(24).sizeGrams + ')');
  assert.strictEqual(M.suggestCanister(90).sizeGrams, 100, '90 g (needs 99 with headroom) → 100 g can');
  assert.strictEqual(M.suggestCanister(100).sizeGrams, 230,
    '100 g (needs 110) → the 230 g can, not the 100 g one that runs out');
  assert.strictEqual(M.suggestCanister(230).sizeGrams, 450, '230 g (needs 253) → the 450 g can');
});

t('a need beyond every size SAYS SO instead of implying a can that is not sold', () => {
  const over = M.suggestCanister(5000);
  assert.strictEqual(over.sizeGrams, 450, 'the largest listed size is the best available answer');
  assert.strictEqual(over.fitsAllSizes, false, 'and fitsAllSizes:false tells the UI not to present it as enough');
  assert.strictEqual(over.reason, 'over', 'reason: "over"');
});

t('no fuel needs no canister', () => {
  const none = M.suggestCanister(0);
  assert.strictEqual(none.sizeGrams, null, '0 g → no canister (got ' + none.sizeGrams + ')');
  assert.strictEqual(none.fitsAllSizes, false, 'and it is not a fit');
});

t('the canister list is overridable and is sorted smallest-first', () => {
  const custom = M.suggestCanister(30, { canisterSizesGrams: [450, 100] });
  assert.strictEqual(custom.sizeGrams, 100, 'an unsorted list is normalised before matching (got ' + custom.sizeGrams + ')');
  assert.strictEqual(M.suggestCanister(30, { canisterSizesGrams: [] }).sizeGrams, null,
    'an empty list yields no canister rather than throwing');
});

console.log('\npacking-math: combined answer');

t('packingMath returns food + fuel + canister, and flags itself an estimate', () => {
  const r = M.packingMath({ kcal: 3000, days: 3 });
  assert.strictEqual(r.food.grams, 750, 'food 750 g (got ' + r.food.grams + ')');
  assert.strictEqual(r.food.kg, 0.75, 'and 0.75 kg');
  assert.strictEqual(r.fuel.grams, 24, 'fuel 24 g (got ' + r.fuel.grams + ')');
  assert.strictEqual(r.canister.sizeGrams, 100, 'a 100 g can covers it (got ' + r.canister.sizeGrams + ')');
  assert.strictEqual(r.isEstimate, true, 'isEstimate:true — the UI must label these');
});

t('an empty input degrades to zeroes, never NaN or a throw', () => {
  [{}, { kcal: 0, days: 0 }, null, undefined].forEach(function (input) {
    const r = M.packingMath(input);
    assert.strictEqual(r.food.grams, 0, 'no kcal → 0 g food (got ' + r.food.grams + ')');
    assert.strictEqual(r.fuel.grams, 0, 'no days → 0 g fuel (got ' + r.fuel.grams + ')');
    assert.strictEqual(r.canister.sizeGrams, null, 'and no canister');
  });
});

t('settings can be passed either as an argument or on the input', () => {
  const a = M.packingMath({ kcal: 1000, days: 1 }, { kcalPer100g: 250 });
  const b = M.packingMath({ kcal: 1000, days: 1, settings: { kcalPer100g: 250 } });
  assert.strictEqual(a.food.grams, 400, 'argument form (got ' + a.food.grams + ')');
  assert.strictEqual(b.food.grams, 400, 'input.settings form (got ' + b.food.grams + ')');
});

console.log('\npacking-math: config + exposure');

t('NUTRITION_CONFIG.packingMath overrides the built-in defaults', () => {
  const C = load({ packingMath: { kcalPer100g: 250, gramsPerKcal: 0.4, fuelGramsPerBoil: 3, defaultBoilsPerDay: 1 } });
  assert.strictEqual(C.foodGrams(1000), 400, 'config density is used (got ' + C.foodGrams(1000) + ')');
  assert.strictEqual(C.fuelGrams(2), 6, 'config fuel rate is used (got ' + C.fuelGrams(2) + ')');
  C.release();
});

t('a partial config falls back per-field, not wholesale', () => {
  // Only the density is configured: the fuel rate must still come from the
  // defaults, or a half-filled config would silently produce no fuel.
  const C = load({ packingMath: { kcalPer100g: 250 } });
  assert.strictEqual(C.foodGrams(1000), 400, 'configured density applies (got ' + C.foodGrams(1000) + ')');
  assert.strictEqual(C.fuelGrams(2), 16, 'the unset fuel rate falls back to the default (got ' + C.fuelGrams(2) + ')');
  C.release();
});

t('a garbage config value falls back instead of poisoning the maths', () => {
  const C = load({ packingMath: { kcalPer100g: 'lots', defaultBoilsPerDay: null } });
  assert.strictEqual(C.foodGrams(1000), 250, 'a non-numeric density falls back to the default (got ' + C.foodGrams(1000) + ')');
  assert.strictEqual(C.fuelGrams(1), 8, 'a null boil rate falls back too (got ' + C.fuelGrams(1) + ')');
  C.release();
});

t('defaults() exposes the shipped constants for a settings UI', () => {
  // NO config must be installed: these are the SHIPPED defaults, so a config
  // left over from an earlier group would surface here as a wrong number —
  // which is exactly what this assertion is for.
  const C = load(null);
  delete globalThis.window.NUTRITION_CONFIG;
  const d = C.defaults();
  assert.strictEqual(d.kcalPer100g, 400, 'kcalPer100g default (got ' + d.kcalPer100g + ')');
  assert.strictEqual(d.defaultBoilsPerDay, 2, 'boils/day default (got ' + d.defaultBoilsPerDay + ')');
  assert.deepStrictEqual(d.canisterSizesGrams, [100, 230, 450], 'canister sizes (got ' + JSON.stringify(d.canisterSizesGrams) + ')');
  C.release();
});

t('the fixture the module reads exists, validates, and agrees with the fallback', () => {
  const cfg = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'nutrition-config.json5'), 'utf-8');
  ['packingMath', 'kcalPer100g', 'fuelGramsPerBoil', 'defaultBoilsPerDay', 'canisterSizesGrams']
    .forEach(function (k) {
      assert.ok(cfg.indexOf(k) !== -1, 'fixtures/nutrition-config.json5 declares ' + k);
    });
  // The fallback exists for a boot with no config; if it drifts from the
  // fixture the two would answer differently, which is the bug this pins.
  const fixtureFood = /kcalPer100g:\s*(\d+)/.exec(cfg);
  assert.ok(fixtureFood && Number(fixtureFood[1]) === M.FALLBACK.kcalPer100g,
    'FALLBACK.kcalPer100g matches the fixture (' + fixtureFood + ' vs ' + M.FALLBACK.kcalPer100g + ')');
  const fixtureBoils = /defaultBoilsPerDay:\s*(\d+)/.exec(cfg);
  assert.ok(fixtureBoils && Number(fixtureBoils[1]) === M.FALLBACK.defaultBoilsPerDay,
    'FALLBACK.defaultBoilsPerDay matches the fixture');
});

t('window.PackingMath is attached, and the module is GAS-include safe', () => {
  assert.ok(/window\.PackingMath\s*=/.test(SRC), 'attaches window.PackingMath');
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports (GAS include pipeline)');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
  ['foodGrams', 'fuelGrams', 'suggestCanister', 'packingMath', 'defaults'].forEach(function (fn) {
    assert.strictEqual(typeof M[fn], 'function', 'exposes ' + fn + '()');
  });
});

console.log('\npacking-math: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);