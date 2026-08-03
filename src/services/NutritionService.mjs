/**
 * src/services/NutritionService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * Dedicated math for hydration and calories. Every per-rate / per-
 * threshold magic number lives in /fixtures/nutrition-config.json5 (source of
 * truth) — DO NOT hardcode values inside this file. The build script
 * inlines that JSON5 spec as `window.NUTRITION_CONFIG` before any
 * other browser script runs; the server reads the same file via
 * `server/config-loader.mjs#getNutritionConfig()`.
 *
 * Both surfaces route through `config-accessor.mjs#getNutritionConfig()`,
 * which throws LOUDLY if the JSON5 is missing or empty — better than a
 * silent fallback that the pre-PR `globalThis.NUTRITION_CONFIG ||
 * FALLBACK_CONFIG` resolver used to encode.
 *
 * Phase 6a §2.3 follow-up: removed the in-file `FALLBACK_CONFIG` JS literal
 * mirror (it duplicated the JSON5 spec as a hand-maintained copy — every
 * edit had to be made twice, with no compile-time check that the two stayed
 * in lockstep). The JSON5 is now authoritative on both surfaces.
 *
 * Backwards compat: server.js mirrors `NutritionService` onto
 * `context.X` and `globalThis.X` so the un-migrated MissionPlanner.js
 * (still classic-script) keeps calling
 * `NutritionService.calculate({...})` without any code change.
 */

import { getNutritionConfig } from '../utils/config-accessor.mjs';

// =============================================================================
//  CONFIG RESOLUTION
// =============================================================================
//
// Single source of truth: the JSON5 canonical (via config-accessor.mjs dual-mode).
// No fallback mirror — if the JSON5 is broken/missing, getNutritionConfig()
// throws UPSTREAM before this line runs. This replaces the pre-PR
// `_hasRealConfig ? globalThis.NUTRITION_CONFIG : FALLBACK_CONFIG` ternary +
// console.warn block (the warn was the only signal that the upstream
// canonical was missing — better to throw loudly and fail fast).
const NUTRITION_CFG = getNutritionConfig();

// ----------------------------------------------------------------------------
// Helpers (use the JSON5 spec as data, not as code)
// ----------------------------------------------------------------------------

/**
 * Walk `environment.tiers` in order; first tier whose temperature predicate
 * succeeds against `tempC` wins. Default = 1.0 (no escalation).
 *   exclusive: true   ⇒ tempC >  tier.tempC
 *   exclusive: false  ⇒ tempC ≥ tier.tempC
 */
function pickEnvMult(tempC) {
  const tiers = (NUTRITION_CFG.environment && NUTRITION_CFG.environment.tiers) || [];
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (t.exclusive === true  && tempC >  t.tempC) return t.envMult;
    if (t.exclusive === false && tempC >= t.tempC) return t.envMult;
  }
  return 1.0;
}

/**
 * Map the chosen activity name to one of the intensity rate profiles.
 * The keyword detection mirrors the original service exactly:
 *   • "run" or "cycl" (cycle/cycling) → aerobic
 *   • "hike"                          → standard
 *   • anything else                   → low
 */
function pickIntensityType(searchAct) {
  const a = (searchAct || '').toLowerCase();
  if (a.includes('run') || a.includes('cycl')) return 'aerobic';
  if (a.includes('hike'))                     return 'standard';
  return 'low';
}

/**
 * Split a total mission duration into activeHrs + restHrs following the
 * three branches documented in /nutrition-config.json5:
 *   dur ≤  quickWindowMaxHrs        ⇒ active = max(1, dur − offset), rest = 0
 *   6h  < dur < dayWindowMaxHrs     ⇒ active = min(dur, dayWindowActiveMaxHrs), rest = dur − active
 *   dur ≥ dayWindowMaxHrs           ⇒ active/rest = overnight{Active,Rest}HrsPerDay · (dur/24)
 */
function splitHrsByDuration(durationHours) {
  const dur = NUTRITION_CFG.duration || {};
  if (durationHours <= dur.quickWindowMaxHrs) {
    return {
      activeHrs: Math.max(1, durationHours - dur.quickWindowActiveOffsetHrs),
      restHrs:   0,
    };
  }
  if (durationHours < dur.dayWindowMaxHrs) {
    return {
      activeHrs: Math.min(durationHours, dur.dayWindowActiveMaxHrs),
      restHrs:   Math.max(0, durationHours - Math.min(durationHours, dur.dayWindowActiveMaxHrs)),
    };
  }
  // Multi-day branch reads overnight distribution straight from `duration`.
  const dayScale = durationHours / 24;
  return {
    activeHrs: dur.overnightActiveHrsPerDay * dayScale,
    restHrs:   dur.overnightRestHrsPerDay   * dayScale,
  };
}

/**
 * Heat-stress calorie bonus: when envMult crosses the configured threshold,
 * multiply calorie totals by `bonus`.
 */
function stressCalMultiplier(envMult) {
  const sc = NUTRITION_CFG.stressCal || {};
  return envMult > sc.thresholdEnvMult ? sc.bonus : 1.0;
}

/**
 * Electrolyte tabs per litre of human water. Step function based on envMult.
 */
function tabsPerLiter(envMult) {
  const e = NUTRITION_CFG.electrolyte || {};
  return envMult >= e.intenseHeatEnvMult ? e.intenseHeatTabsPerL : e.normalTabsPerL;
}

// ----------------------------------------------------------------------------
// Main calculator
// ----------------------------------------------------------------------------

export const NutritionService = {
  calculate(p) {
    const { searchAct, missionWindow, nutritionTemp, userWeight, dogWeight, dogComing, userCount = 1, petCount = 0 } = p;
    const { type: missionType, durationHours } = missionWindow;

    const { activeHrs, restHrs } = splitHrsByDuration(durationHours);

    const intensityType = pickIntensityType(searchAct);
    const { hWR, dWR, hCR, dCR } = NUTRITION_CFG.intensity.rates[intensityType];

    const envMult = pickEnvMult(nutritionTemp);
    const stressMult = stressCalMultiplier(envMult);

    const human   = NUTRITION_CFG.human         || {};
    const dog     = NUTRITION_CFG.dog           || {};
    const cons    = NUTRITION_CFG.consumables   || {};

    // Human water + calories (per person)
    const humanWaterPerPerson =
      ((hWR * envMult * userWeight * activeHrs) + (human.restWater * envMult * userWeight * restHrs)) / 1000;
    const humanCalsPerPerson = Math.round(
      ((hCR * userWeight * activeHrs) + (human.restCal * userWeight * restHrs)) * stressMult
    );

    const humanWater = humanWaterPerPerson * userCount;
    const humanCals  = humanCalsPerPerson  * userCount;

    // Per-hour rates for UI display (kept identical to legacy shape)
    const hWaterRate = (hWR * envMult * userWeight) / 1000;
    const hCalsRate  = Math.round((hCR * userWeight) * stressMult);

    // Pet water + calories (only if dog is coming)
    const dWaterRate = (dogComing && petCount > 0) ? (dWR * envMult * dogWeight) / 1000 : 0;
    const dCalsRate  = (dogComing && petCount > 0) ? Math.round((dCR * dogWeight) * stressMult) : 0;

    // Electrolyte tabs (for the human water total)
    const electrolyteTabsPerLiter = tabsPerLiter(envMult);
    const electrolyteTabs = Math.ceil(humanWater * electrolyteTabsPerLiter);

    const memberLabel = userCount > 1 ? ` (${userCount} users)` : '';
    const checklist = [
      { name: `💧 Water (Human): ${humanWater.toFixed(1)}L${memberLabel}`, weight: humanWater, consumable: true, categoryType: 'nutrition' },
      { name: `🍎 Food (Human): ${humanCals.toLocaleString()} kcal${memberLabel}`, weight: parseFloat((humanCals / cons.kcalPerKg).toFixed(2)), consumable: true, categoryType: 'nutrition' },
    ];

    if (electrolyteTabs > 0) {
      checklist.push({
        name:   `⚡ Electrolytes: ${electrolyteTabs} tabs`,
        weight: electrolyteTabs * cons.electrolyteUnitKg,
        consumable: true,
        categoryType: 'nutrition',
      });
    }

    let totalDogWater = 0;
    let totalDogCals  = 0;
    if (dogComing && dogWeight > 0 && petCount > 0) {
      const dogWaterPerPet =
        ((dWR * envMult * dogWeight * activeHrs) + (dog.restWater * envMult * dogWeight * restHrs)) / 1000;
      const dogCalsPerPet = Math.round(
        ((dCR * dogWeight * activeHrs) + (dog.restCal * dogWeight * restHrs)) * stressMult
      );
      totalDogWater = dogWaterPerPet * petCount;
      totalDogCals  = dogCalsPerPet  * petCount;
      const petLabel = petCount > 1 ? ` (${petCount} pets)` : '';
      checklist.push({ name: `🐶 Water (Dog): ${totalDogWater.toFixed(1)}L${petLabel}`, weight: totalDogWater, consumable: true, categoryType: 'nutrition' });
      checklist.push({ name: `🦴 Food (Dog): ${totalDogCals.toLocaleString()} kcal${petLabel}`, weight: parseFloat((totalDogCals / cons.kcalPerKg).toFixed(2)), consumable: true, categoryType: 'nutrition' });
    }

    // Summary text — identical wording to legacy implementation
    const totalHrs = activeHrs + restHrs;
    const scopeText = (userCount > 1 || petCount > 1) ? 'Total group requirement' : 'Requirement';
    let summaryText = `${scopeText} for <b>${totalHrs}h mission</b>: <b>${humanWater.toFixed(1)}L</b> water`;
    if (dogComing && totalDogWater > 0) {
      summaryText += ` + <b>${totalDogWater.toFixed(1)}L</b> (pets)`;
    }
    summaryText += ` and <b>${humanCals.toLocaleString()} kcal</b>`;
    if (dogComing && totalDogCals > 0) {
      summaryText += ` + <b>${totalDogCals.toLocaleString()} kcal</b> (pets)`;
    }
    summaryText += ` in total.`;

    return {
      checklist,
      activeHrs, restHrs, totalHrs,
      hWaterRate, hCalsRate, dWaterRate, dCalsRate,
      // Alias `tabsPerLiter` (legacy) alongside the more descriptive
      // `electrolytesPerLiter` so external consumers don't break.
      tabsPerLiter: electrolyteTabsPerLiter,
      electrolytesPerLiter: electrolyteTabsPerLiter,
      electrolyteTabs,
      humanWater, humanCals, totalDogWater, totalDogCals,
      humanWaterPerPerson, humanCalsPerPerson,
      userCount, petCount,
      summaryText,
      // Aliases for legacy UI compatibility
      totalWater: humanWater,
      totalCals:  humanCals,
    };
  },
};
