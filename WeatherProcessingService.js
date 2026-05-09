/**
 * WeatherProcessingService: Centralizes logic for analyzing weather data, 
 * calculating mission safety scores, and determining environment-specific gear needs.
 */
const WeatherProcessingService = {
  
  /**
   * Resolves the target temperature and gear range based on weather data or manual input.
   */
  resolveThermalContext(weather, weatherMode, manualTemp) {
    let targetTemp = 0;
    let gearRange = (weatherMode === 'manual') 
      ? WeatherInteractor.getLabelForRange(manualTemp) 
      : ">18º";

    if (weather?.missionSlots?.length > 0) {
      targetTemp = Math.min(...weather.missionSlots.map(s => parseInt(s.feel)));
      if (weatherMode !== 'manual') {
        const match = APP_CONSTANTS.THRESHOLDS.find(t => targetTemp <= t.max);
        gearRange = match ? match.label : ">18º";
      }
    }
    return { targetTemp, gearRange };
  },

  /**
   * Analyzes weather slots to identify extreme conditions and calculate a safety score.
   */
  calculateScore(params) {
    let score = 100;
    let explanation = "Base: 100\n";
    const { isHighIntensity, check, isNight, nightMinutes, isLowVisibility, weatherObj, filteredSlots, sleepMode, duration } = params;

    if (isHighIntensity) { 
      score -= APP_CONSTANTS.SCORE_THRESHOLDS.INTENSITY_PENALTY; 
      explanation += `• -${APP_CONSTANTS.SCORE_THRESHOLDS.INTENSITY_PENALTY}: High intensity\n`; 
    }

    let maxRain = 0, maxWind = 0, minTemp = parseInt(check.temp), maxTemp = parseInt(check.temp), maxUvi = 0, maxSeverity = 0;
    let minFeel = parseInt(check.feel), maxFeel = parseInt(check.feel);

    filteredSlots.forEach(slot => {
      if (!slot) return;
      maxRain = Math.max(maxRain, parseInt(slot.rain ?? 0));
      maxWind = Math.max(maxWind, parseInt(slot.wind ?? 0));
      minTemp = Math.min(minTemp, parseInt(slot.temp ?? 0));
      maxTemp = Math.max(maxTemp, parseInt(slot.temp ?? 0));
      minFeel = Math.min(minFeel, parseInt(slot.feel ?? 0));
      maxFeel = Math.max(maxFeel, parseInt(slot.feel ?? 0));
      maxUvi = Math.max(maxUvi, parseInt(slot.uvi ?? 0));

      const slotSev = SituationReportView.getWeatherSeverity(slot, isHighIntensity).severity;
      if (slotSev > maxSeverity) maxSeverity = slotSev;
    });

    if (maxWind >= APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY) {
      const p = Math.round((maxWind - (APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY - 5)) * 1.2);
      score -= p; explanation += `• -${p}: Wind impact (${maxWind} km/h)\n`;
    }

    if (maxRain >= APP_CONSTANTS.SCORE_THRESHOLDS.RAIN_ADVISORY) {
      const p = Math.round(maxRain / 5);
      score -= p; explanation += `• -${p}: Rain hazard (${maxRain}%)\n`;
    }

    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    if (minFeel <= T.THERMAL_FEEL_LOW || minTemp <= T.THERMAL_CRITICAL_LOW || maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH) {
      const isHot = maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH;
      score -= 30; explanation += `• -30: Critical ${isHot ? 'Heat' : 'Cold'} Hazard\n`;
    } else {
      const isWarm = isHighIntensity ? maxFeel >= T.THERMAL_ADVISORY_HIGH_INTENSITY : maxFeel >= T.THERMAL_ADVISORY_HIGH_NORMAL;
      const isChilly = minFeel < T.THERMAL_ADVISORY_LOW || minTemp < T.THERMAL_ADVISORY_LOW;
      if (isWarm) { score -= 15; explanation += "• -15: Heat Caution\n"; }
      else if (isChilly) { score -= 8; explanation += "• -8: Thermal Caution (Chill)\n"; }
    }

    if (maxTemp >= T.RADIANT_HEAT_TEMP) {
      score -= T.RADIANT_HEAT_PENALTY; explanation += `• -${T.RADIANT_HEAT_PENALTY}: Radiant Heat impact\n`;
    }

    if (maxUvi >= 8) { score -= 10; explanation += "• -10: Dangerous UV levels\n"; }
    
    if (isNight) {
      const penalty = (nightMinutes !== undefined && nightMinutes < 15) ? 0 : ((nightMinutes < 45) ? 5 : 10);
      if (penalty > 0) {
        score -= penalty;
        explanation += `• -${penalty}: Night Ops${nightMinutes ? ' (' + Math.round(nightMinutes) + 'm)' : ''}\n`;
      } else {
        explanation += `• 💡 Night Ops negligible (${Math.round(nightMinutes)}m)\n`;
      }
    }
    
    if (isLowVisibility) { score -= 10; explanation += "• -10: Low Visibility\n"; }
    if (weatherObj?.recentRain) { score -= 10; explanation += "• -10: Muddy Trails\n"; }
    if (duration === 'overnight' && sleepMode === 'ultralight') { score -= 5; explanation += "• -5: Ultralight Sleep Risk\n"; }

    score = Math.max(0, Math.min(100, score));
    let color = "#2ecc71";
    if (maxSeverity === 2 || score <= 50) color = "#e74c3c";
    else if (maxSeverity === 1 || score <= 80) color = "#f1c40f";

    return { 
      missionScore: score, scoreExplanation: explanation, scoreColor: color,
      value: score, explanation: explanation, color: color,
      pulseClass: (maxSeverity === 2 || score < 40) ? "vis-alert-pulse" : "",
      alertIcon: (maxSeverity === 2 || score < 40) ? "⚠️ " : ""
    };
  },

  /**
   * Determines if additional gear (extras) is needed based on weather peaks/lows.
   * Also performs tactical highlighting of existing clothing.
   */
  determineWeatherBasedExtras(weather, result, baseGear) {
    let extraC = [], extraD = [];
    let peakRain = 0, peakWind = 0, minFeel = 99, maxTemp = 0;

    const clothingValues = Object.values(result.clothing || {}).join(" ").toLowerCase();
    const baseGearNames = baseGear.map(g => g.name.toLowerCase()).join(" ");
    const gearContent = (clothingValues + " " + baseGearNames);

    if (weather?.missionSlots) {
      weather.missionSlots.forEach(s => {
        if (!s) return;
        peakRain = Math.max(peakRain, parseInt(s.rain) || 0);
        peakWind = Math.max(peakWind, parseInt(s.wind) || 0);
        maxTemp = Math.max(maxTemp, parseInt(s.temp) || 0);
        const feel = parseInt(s.feel.toString().replace('°C', ''));
        if (feel < minFeel) minFeel = feel;
      });
    }

    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    const highlight = (val) => `<b style="color: #e67e22;">${val}</b>`;

    // 1. Highlight existing clothing if it matches tactical needs
    Object.keys(result.clothing || {}).forEach(k => {
      let val = result.clothing[k];
      if (!val || val === "-") return;
      const low = val.toLowerCase();
      const isRainy = peakRain >= T.RAIN_ADVISORY && (low.includes("rain") || low.includes("waterproof") || low.includes("shell"));
      const isWindy = peakWind >= T.WIND_ADVISORY && (low.includes("wind") || low.includes("shell") || low.includes("jacket"));
      const isHot = maxTemp >= T.THERMAL_ADVISORY_HIGH_NORMAL && (low.includes("hoodie") || low.includes("sun") || low.includes("uv") || low.includes("cap"));
      const isInsulated = (minFeel < T.THERMAL_ADVISORY_LOW) && (low.includes("thermal") || low.includes("insulated") || low.includes("down") || low.includes("fleece") || low.includes("puffy") || low.includes("socks"));
      const isGloves = (minFeel < T.THERMAL_ADVISORY_LOW) && (low.includes("gloves") || low.includes("mittens") || low.includes("liner"));

      if ((isRainy || isWindy || isInsulated || isHot || isGloves) && !val.includes("color:")) result.clothing[k] = highlight(val);
    });

    // 2. Add Extras if missing from the entire gear profile
    if (peakRain >= 40 && !gearContent.includes("rain") && !gearContent.includes("waterproof") && !gearContent.includes("shell")) {
      extraC.push("Full Technical Shell");
    }
    if (peakRain >= 40) extraD.push("Rain cape");

    if (peakWind >= 15 && !gearContent.includes("wind") && !gearContent.includes("shell")) {
      extraC.push(peakWind >= 30 ? "Full Technical Shell" : "Windbreaker / Shell");
    }
    if (peakWind >= 30) extraD.push("Wind blocker");

    if (maxTemp >= 30 && !gearContent.includes("hoodie") && !gearContent.includes("sun") && !gearContent.includes("uv")) {
      extraC.push("Sun Hoodie / UV Protection");
    }

    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("thermal") && !gearContent.includes("insulated") && !gearContent.includes("down") && !gearContent.includes("fleece") && !gearContent.includes("puffy")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Heavy Insulation (Down)" : "Thermal Layer / Fleece");
    }

    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("gloves") && !gearContent.includes("mittens") && !gearContent.includes("liners")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Gloves" : "Light Gloves / Liners");
    }

    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("socks") && !gearContent.includes("liners")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Socks" : "Thermal Socks / Liners");
    }

    extraC = [...new Set(extraC)];
    const format = (list) => list.length > 0 ? highlight(list.join(" + ")) : "-";
    return { clothing: format(extraC), dog: format(extraD) };
  }
};