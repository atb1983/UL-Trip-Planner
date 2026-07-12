/**
 * src/services/TacticalWindowEvaluator.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 6: GAS-to-Node migration — ESM conversion.
 *
 * Analyzes weather to suggest optimal start/return slots for the
 * mission timeline. The original classic-script version reached
 * `MissionWindowService.*` as bare-identifier reads; in the new ESM
 * world we import it explicitly. src/services/MissionWindowService.mjs was migrated
 * in Phase 5 batch 1, so this is the cleanest possible case — no
 * inline helpers needed.
 *
 * Backwards compat: server.js's MIGRATED_FILES loop mirrors the
 * `TacticalWindowEvaluator` export onto both `context.X` and
 * `globalThis.X` so the remaining classic scripts keep reading the
 * same bare identifier.
 */

import { MissionWindowService } from './MissionWindowService.mjs';

export const TacticalWindowEvaluator = {
  /**
   * Analyzes weather to suggest optimal start/return slots.
   */
  find(weatherObj, startIdx, durationType, isHighIntensity, tzOffset = 0) {
    const day = weatherObj.days[startIdx];
    if (!day) return { start: null, return: null };

    const daySlots = (day.hourly || []).map(h => ({ ...h.slot, dt: h.dt }));
    if (daySlots.length === 0 && startIdx !== 0) return { start: null, return: null };

    const scoreSlot = (s) => {
      let score = 100;
      let factors = [];
      if ((s.rain || 0) < 15) factors.push("dry conditions");
      else score -= (s.rain || 0) * 1.5;
      if ((s.wind || 0) < 15) factors.push("stable winds");
      score -= (s.wind || 0) * 0.4;
      const t = parseInt(s.temp);
      if (t >= 12 && t <= 26) factors.push("mild temperatures");
      else {
        if (t < 12) score -= (12 - t) * 4;
        if (t > 26) score -= (t - 26) * 4;
      }
      return {
        score,
        explanation: factors.length > 0 ? `This window was selected for its <b>${factors.join(', ')}</b>.` : "Balanced atmospheric conditions."
      };
    };

    const getLocalHour = (dt) => new Date((dt + tzOffset) * 1000).getUTCHours();
    const earliestAllowed = MissionWindowService.getEarliestRecommendationStart(startIdx, day, weatherObj.dt);
    const startCandidates = daySlots.filter(s => s.dt >= earliestAllowed && getLocalHour(s.dt) <= MissionWindowService.RECOMMENDED_START_CUTOFF_HOUR);

    const startCandidatesWithScores = startCandidates.map(s => ({ slot: s, ...scoreSlot(s) }));
    const bestStartObj = startCandidatesWithScores.length > 0 ? startCandidatesWithScores.reduce((prev, curr) => curr.score > prev.score ? curr : prev) : null;
    const bestStart = bestStartObj?.slot || (startIdx === 0 ? weatherObj.current : (daySlots.find(s => s.dt >= day.sunriseRaw) || null));

    let bestReturn = null, returnExplanation = null;
    if (bestStart) {
      let bounds = (durationType === MissionWindowService.TYPES.QUICK)
        ? MissionWindowService.getQuickTripReturnBounds(bestStart.dt)
        : MissionWindowService.getDayReturnBounds(bestStart.dt, (weatherObj.days[startIdx + (durationType === 'overnight' ? 1 : 0)] || day).sunsetRaw);

      const returnSlots = ((weatherObj.days[startIdx + (durationType === 'overnight' ? 1 : 0)] || day).hourly || []).map(h => ({ ...h.slot, dt: h.dt }));
      const returnCandidates = returnSlots.filter(s => s.dt >= bounds.min && s.dt <= bounds.max);
      const returnCandidatesWithScores = returnCandidates.map(s => ({ slot: s, ...scoreSlot(s) }));
      if (returnCandidatesWithScores.length > 0) {
        const bestRetObj = returnCandidatesWithScores.reduce((prev, curr) => curr.score > prev.score ? curr : prev);
        bestReturn = bestRetObj.slot;
        returnExplanation = bestRetObj.explanation;
      }
    }

    return { start: bestStart, startExplanation: bestStartObj?.explanation || "Standard start.", return: bestReturn, returnExplanation };
  }
};
