/**
 * js/packing-math.mjs — food weight + fuel canister sizing
 * =========================================================================
 * "How heavy is the food, and which gas canister do I carry?"
 *
 * The planner already knows a kcal target (HydrationScenario.totalCalories);
 * what it never said is what that weighs PACKED, or how much fuel it implies.
 * This is that arithmetic, kept in one pure place so the Hydration & Nutrition
 * card, the Gear Pack's derived rows and the Active Trip side card cannot
 * answer the same question three ways.
 *
 * ── These are ESTIMATES, and the module says so ────────────────────────
 * Real figures depend on the meals chosen, the pot, the burner and the
 * weather, none of which the planner knows. Every output carries
 * `isEstimate: true`, and the UI is expected to label it. Two heuristics drive
 * the whole thing:
 *
 *   • Food: a kcal target ÷ the food's energy density AS PACKED. Packed trail
 *     food and freeze-dried meals run ~400 kcal/100 g (the old 125 was a wet/
 *     canned density and made every trip's food ~3× too heavy), which is the
 *     entire reason a 3,000 kcal day is a few hundred grams and not a few
 *     kilos. `consumables.kcalPerKg` (4000) is the checklist's mixed-food
 *     assumption and is now the same order of magnitude instead of 3.2× away.
 *   • Fuel: a boil costs gas by TIME (~4 g for a 0.5 L pot), so days × boils
 *     per day × grams per boil. Two boils a day is the usual plan.
 *
 * Constants come from `NUTRITION_CONFIG.packingMath` (fixtures/
 * nutrition-config.json5 + the schema), overridable per call — a user packing
 * real meals, or a user in a cold snap, has a different answer.
 *
 * GAS include-pipeline safe (no ESM statements): attaches `window.PackingMath`
 * and mirrors the API for Node tests via the `module.exports` guard.
 */

(function () {
  'use strict';

  /**
   * Used only when NUTRITION_CONFIG is absent (partial boot / a Node harness
   * that did not inline it). Identical to the fixture values, so a missing
   * config degrades to the shipped defaults rather than to zeroes.
   */
  var FALLBACK = {
    kcalPer100g: 400,
    gramsPerKcal: 0.25,
    fuelGramsPerBoil: 4,
    defaultBoilsPerDay: 2,
    canisterSizesGrams: [100, 230, 450],
    fuelHeadroomFraction: 0.1,
  };

  function _config() {
    try {
      var c = (typeof window !== 'undefined') ? window.NUTRITION_CONFIG : null;
      return (c && typeof c === 'object' && c.packingMath) ? c.packingMath : null;
    } catch (_) { return null; }
  }

  /**
   * Read a numeric setting, falling back when the value is absent OR unusable.
   *
   * The `null`/undefined guard is load-bearing: `Number(null)` is `0` and
   * `isFinite(0)` is true, so a config that sets a field to null (or an empty
   * string, which becomes 0 the same way) would otherwise pass the finite test
   * and quietly produce ZERO fuel / zero food — a silent under-estimate the
   * user would pack for. Only a real number is honoured; everything else takes
   * the default.
   */
  function _num(value, fallback) {
    if (value == null) return fallback;
    if (typeof value === 'string' && value.trim() === '') return fallback;
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  /** Merge config + per-call overrides over the shipped defaults. */
  function _settings(overrides) {
    var cfg = _config() || {};
    var o = overrides || {};
    return {
      kcalPer100g: _num(o.kcalPer100g != null ? o.kcalPer100g : cfg.kcalPer100g, FALLBACK.kcalPer100g),
      gramsPerKcal: _num(o.gramsPerKcal != null ? o.gramsPerKcal : cfg.gramsPerKcal, FALLBACK.gramsPerKcal),
      fuelGramsPerBoil: _num(o.fuelGramsPerBoil != null ? o.fuelGramsPerBoil : cfg.fuelGramsPerBoil, FALLBACK.fuelGramsPerBoil),
      defaultBoilsPerDay: _num(o.boilsPerDay != null ? o.boilsPerDay : cfg.defaultBoilsPerDay, FALLBACK.defaultBoilsPerDay),
      canisterSizesGrams: (Array.isArray(o.canisterSizesGrams) ? o.canisterSizesGrams
        : (Array.isArray(cfg.canisterSizesGrams) ? cfg.canisterSizesGrams : FALLBACK.canisterSizesGrams))
        .map(function (g) { return _num(g, 0); })
        .filter(function (g) { return g > 0; })
        .sort(function (a, b) { return a - b; }),
      fuelHeadroomFraction: _num(
        o.fuelHeadroomFraction != null ? o.fuelHeadroomFraction : cfg.fuelHeadroomFraction,
        FALLBACK.fuelHeadroomFraction),
    };
  }

  /**
   * Food weight in grams for a kcal target.
   *
   * Density wins over the explicit grams-per-kcal when both are present: the
   * density is the more meaningful of the two (and the one a user overrides),
   * so `gramsPerKcal` is the fallback for a config that sets only one.
   *
   * A zero or negative kcal target yields 0 g, not NaN — an unconfigured
   * scenario must read "0 g", never "NaN g".
   */
  function foodGrams(kcal, overrides) {
    var s = _settings(overrides);
    var target = _num(kcal, 0);
    if (target <= 0) return 0;
    var perKcal = (s.kcalPer100g > 0) ? (100 / s.kcalPer100g) : s.gramsPerKcal;
    if (!(perKcal > 0)) return 0;
    return Math.round(target * perKcal);
  }

  /**
   * Fuel weight in grams for `days` of boiling.
   *
   * `days` is the trip's DAY count (0.25 = a few hours), so a half-day trip
   * still gets one boil's worth rather than a fraction of a gram. Days below
   * one therefore count as ONE day of fuel — nobody boils a third of a time.
   */
  function fuelGrams(days, overrides) {
    var s = _settings(overrides);
    var d = _num(days, 0);
    if (d <= 0) return 0;
    var boilDays = Math.max(1, Math.ceil(d));
    return Math.round(boilDays * s.defaultBoilsPerDay * s.fuelGramsPerBoil);
  }

  /**
   * The smallest canister that holds the fuel, with a little headroom.
   *
   * Headroom rather than exact fit: a can sized to the gram is the can that
   * runs out on the last morning. When the need exceeds every listed size the
   * largest is returned and `fitsAllSizes: false` says so, instead of the card
   * quietly implying a can that does not exist.
   */
  function suggestCanister(grams, overrides) {
    var s = _settings(overrides);
    var need = _num(grams, 0);
    if (need <= 0 || !s.canisterSizesGrams.length) {
      return { sizeGrams: null, fitsAllSizes: false, reason: 'unknown' };
    }
    var withHeadroom = need * (1 + s.fuelHeadroomFraction);
    for (var i = 0; i < s.canisterSizesGrams.length; i++) {
      if (s.canisterSizesGrams[i] >= withHeadroom) {
        return { sizeGrams: s.canisterSizesGrams[i], fitsAllSizes: true, reason: 'fits' };
      }
    }
    return { sizeGrams: s.canisterSizesGrams[s.canisterSizesGrams.length - 1], fitsAllSizes: false, reason: 'over' };
  }

  /**
   * The whole answer for one trip: `{ food, fuel, canister, isEstimate }`.
   *
   * `kcal` is the scenario's target (HydrationScenario.totalCalories) and
   * `days` its real day count — both supplied by the caller, because this
   * module deliberately does not read the scenario itself: it is the
   * arithmetic, and the scenario is the caller's to resolve.
   */
  function packingMath(input, overrides) {
    var i = input || {};
    var opts = overrides || i.settings || {};
    var foodG = foodGrams(i.kcal, opts);
    var fuelG = fuelGrams(i.days, opts);
    var can = suggestCanister(fuelG, opts);
    return {
      food: { grams: foodG, kg: Math.round(foodG) / 1000 },
      fuel: { grams: fuelG, kg: Math.round(fuelG) / 1000 },
      canister: can,
      // The UI is expected to render this. Every number here is a heuristic.
      isEstimate: true,
    };
  }

  /** The settings this module would use, so a settings UI can show the defaults. */
  function defaults() {
    return _settings(null);
  }

  var API = {
    foodGrams: foodGrams,
    fuelGrams: fuelGrams,
    suggestCanister: suggestCanister,
    packingMath: packingMath,
    defaults: defaults,
    FALLBACK: FALLBACK,
  };

  if (typeof window !== 'undefined') {
    window.PackingMath = API;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  }
})();