/**
 * src/services/LogisticsEvaluator.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * Pure logic — no GAS-only globals. Reads `getThresholds()` (returns
 * `SCORE_THRESHOLDS` from the JSON5 SOT via config-accessor.mjs, dual-mode)
 * and `SLEEP_MODE_ULTRALIGHT` from globalThis (set by server.js's import
 * of src/utils/Config.mjs in startServer()).
 *
 * Backwards compat: server.js mirrors the export onto `context.X` and
 * `globalThis.X` so unmigrated classic scripts (SituationReportPresenter,
 * etc.) keep finding `LogisticsEvaluator` as a bare identifier.
 */
function getThresholds() {
  if (typeof window !== 'undefined' && window.SCORE_THRESHOLDS) return window.SCORE_THRESHOLDS;
  if (typeof globalThis !== 'undefined' && globalThis.SCORE_THRESHOLDS) return globalThis.SCORE_THRESHOLDS;
  return {
    THERMAL_ADVISORY_HIGH_INTENSITY: 28,
    THERMAL_ADVISORY_HIGH_NORMAL: 30,
    THERMAL_ADVISORY_LOW: 5,
    THERMAL_CRITICAL_LOW: 0
  };
}

export const LogisticsEvaluator = {
  prepare(weather, context) {
    const { maxRain, maxWind, filteredSlots, check } = weather;
    const { targetTemp, sleepMode, gearRange, logicOverridden, activity, weatherObj } = context;

    const isMuddy = (weatherObj && weatherObj.recentRain) || maxRain >= 40;
    const terrainMsg = isMuddy ? (activity.toLowerCase().includes("cycl") ? "Slippery tarmac & Muddy trails." : "Muddy trails.") : "";
    const isULloadout = sleepMode === SLEEP_MODE_ULTRALIGHT;

    const logistics = this._prepareData(maxRain, maxWind, targetTemp, weather.isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden);

    const T = getThresholds();
    const hThreshold = weather.isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;
    const isHot = (check.temp >= hThreshold) || filteredSlots.some(s => parseInt(s.temp) >= hThreshold);
    const isChilly = targetTemp < T.THERMAL_ADVISORY_LOW;

    let icon = "👕", tooltip = "Standard Clothing Conditions";
    if (maxRain >= 40) { icon = "🌧️"; tooltip = "Heavy Rain Predicted"; }
    else if (maxWind >= 30) { icon = "🚩"; tooltip = "High Wind Impact"; }
    else if (isHot) { icon = "🥵"; tooltip = "High UV & Heat"; }
    else if (targetTemp <= T.THERMAL_CRITICAL_LOW) { icon = "🧊"; tooltip = "Freezing Conditions"; }
    else if (isChilly) { icon = "❄️"; tooltip = "Chilly Windows"; }

    logistics.weatherIcon = icon;
    logistics.weatherTooltip = this._buildWeatherTooltip(tooltip, check, maxRain, targetTemp);
    return logistics;
  },

  _prepareData(maxRain, maxWind, targetTemp, isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden) {
    const sleepTxt = isULloadout ? " (Ultralight)" : " (Comfort)";
    let clothing = "Standard layers";
    let clothingReason = "standard conditions";
    if (maxRain >= 40) {
      clothing = "Rain shells";
      clothingReason = "heavy rain";
    } else if (targetTemp < 5) {
      clothing = "Heavy insulation";
      clothingReason = "cold temperatures";
    }
    return { clothing, clothingReason, advice: terrainMsg || "No specific adjustments.", minTemp: targetTemp, sleepTxt, gearRange, logicOverridden };
  },

  _buildWeatherTooltip(baseText, check, maxRain, targetTemp) {
    const temp = Math.round(check.temp || targetTemp || 0);
    return `${baseText}\n\nTemp: ${temp}°C (feels ${Math.round(check.feelsLike || temp)}°C)\nWind: ${Math.round(check.wind || 0)}km/h\nRain: ${Math.round(maxRain || 0)}%\nCondition: ${check.condition || "N/A"}`;
  }
};
