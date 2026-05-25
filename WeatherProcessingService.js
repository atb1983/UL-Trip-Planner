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

      const slotSev = this.getWeatherSeverity(slot, isHighIntensity).severity;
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
    // Aligning critical thermal thresholds with AdviceEngine: Critical Cold is now <= 0ºC Feel.
    if (minFeel <= 0 || maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH) {
      const isHot = maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH;
      score -= 25; explanation += `• -25: Critical ${isHot ? 'Heat' : 'Cold'} Hazard\n`;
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
    
    // Note: Intensity, Night, and Sleep penalties removed to align with forecast-only scoring policy.
    
    if (isLowVisibility) { score -= 10; explanation += "• -10: Low Visibility\n"; }
    if (weatherObj?.recentRain) { score -= 10; explanation += "• -10: Muddy Trails\n"; }

    score = Math.max(0, Math.min(100, score));
    let color = THEME.SEMANTIC.STABLE;
    let label = "OPTIMAL";
    if (maxSeverity === 2 || score <= 50) { color = THEME.SEMANTIC.CRITICAL; label = "CRITICAL"; }
    else if (maxSeverity === 1 || score <= 80) { color = THEME.SEMANTIC.CAUTION; label = "CAUTION"; }

    // Generate textual recommendation based on safety score and severity
    let recommendation = "OPTIMAL: Stable Conditions.";
    if (label === "CRITICAL") recommendation = "CRITICAL: Avoid if possible.";
    else if (score < 70) { recommendation = "ALERT: Challenging Conditions."; label = "ALERT"; }
    else if (label === "CAUTION" || score < 90) { recommendation = "CAUTION: Good Conditions."; label = "CAUTION"; }

    return { 
      missionScore: score, scoreExplanation: explanation, scoreColor: color, generalAdvice: recommendation,
      value: score, explanation: explanation, color: color, label: label,
      pulseClass: (maxSeverity === 2 || score < 40) ? "vis-alert-pulse" : "",
      alertIcon: (maxSeverity === 2 || score < 40) ? "⚠️ " : ""
    };
  },

  /**
   * Determines if additional gear (extras) is needed based on weather peaks/lows.
   * Also performs tactical highlighting of existing clothing.
   */
  determineWeatherBasedExtras(weather, result, baseGear) {
    let extraC = [], extraD = [], recommendedItemNames = new Set();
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

    // 1. Identify existing clothing if it matches tactical needs
    Object.keys(result.clothing || {}).forEach(k => {
      let val = result.clothing[k];
      if (!val || val === "-") return;
      const low = val.toLowerCase();
      const isRainy = peakRain >= T.RAIN_ADVISORY && (low.includes("rain") || low.includes("waterproof") || low.includes("shell"));
      const isWindy = peakWind >= T.WIND_ADVISORY && (low.includes("wind") || low.includes("shell") || low.includes("jacket"));
      const isHot = maxTemp >= T.THERMAL_ADVISORY_HIGH_NORMAL && (low.includes("hoodie") || low.includes("sun") || low.includes("uv") || low.includes("cap"));
      const isInsulated = (minFeel < T.THERMAL_ADVISORY_LOW) && (low.includes("thermal") || low.includes("insulated") || low.includes("down") || low.includes("fleece") || low.includes("puffy") || low.includes("socks"));
      const isGloves = (minFeel < T.THERMAL_ADVISORY_LOW) && (low.includes("gloves") || low.includes("mittens") || low.includes("liner"));

      if (isRainy || isWindy || isInsulated || isHot || isGloves) {
        recommendedItemNames.add(val.replace(/<[^>]*>?/gm, '').trim()); // Add clean name to the set
      }
    });

    // 2. Add Extras if missing from the entire gear profile
    if (peakRain >= 40 && !gearContent.includes("rain") && !gearContent.includes("waterproof") && !gearContent.includes("shell")) {
      extraC.push("Full Technical Shell");
      recommendedItemNames.add("Full Technical Shell");
    }
    if (peakRain >= 40) extraD.push("Rain cape");

    if (peakWind >= 15 && !gearContent.includes("wind") && !gearContent.includes("shell")) {
      extraC.push(peakWind >= 30 ? "Full Technical Shell" : "Windbreaker / Shell");
      recommendedItemNames.add(peakWind >= 30 ? "Full Technical Shell" : "Windbreaker / Shell");
    }
    if (peakWind >= 30) extraD.push("Wind blocker");

    if (maxTemp >= 30 && !gearContent.includes("hoodie") && !gearContent.includes("sun") && !gearContent.includes("uv")) {
      extraC.push("Sun Hoodie / UV Protection");
      recommendedItemNames.add("Sun Hoodie / UV Protection");
    }

    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("thermal") && !gearContent.includes("insulated") && !gearContent.includes("down") && !gearContent.includes("fleece") && !gearContent.includes("puffy")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Heavy Insulation (Down)" : "Thermal Layer / Fleece");
      recommendedItemNames.add(minFeel <= T.THERMAL_CRITICAL_LOW ? "Heavy Insulation (Down)" : "Thermal Layer / Fleece");
    }

    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("gloves") && !gearContent.includes("mittens") && !gearContent.includes("liners")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Gloves" : "Light Gloves / Liners");
      recommendedItemNames.add(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Gloves" : "Light Gloves / Liners");
    }

    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("socks") && !gearContent.includes("liners")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Socks" : "Thermal Socks / Liners");
      recommendedItemNames.add(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Socks" : "Thermal Socks / Liners");
    }

    extraC = [...new Set(extraC)];
    return {
      clothing: extraC.length > 0 ? extraC.join(" + ") : "-",
      dog: extraD.length > 0 ? extraD.join(" + ") : "-",
      recommendedItemNames: Array.from(recommendedItemNames)
    };
  },

  /**
   * Resolves the most representative weather slot for a given day index.
   * For Today (0), it uses the current weather.
   * For Future days, it uses the daily peak (typically the high temp).
   */
  getRepresentativeSlot(weatherObj, startIdx) {
    if (!weatherObj) return null;
    const idx = parseInt(startIdx) || 0;
    if (idx === 0) return weatherObj.current || (weatherObj.days?.[0]?.start);
    return weatherObj.days?.[idx]?.peak || null;
  },

  getWeatherSeverity(slot, isHighIntensity) {
    if (!slot) return { severity: 0, reason: "", color: "" };
    const t = parseInt(slot.temp), f = parseInt(slot.feel), w = parseInt(slot.wind), r = parseInt(slot.rain), hum = parseInt(slot.humidity || 0);
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    let severity = 0, reasons = [], color = "";
    const compass = EnvironmentUtils.getCardinalDirection(slot.windDeg);

    // Determine Rain Intensity
    let rainIntensity = 0; // 0: None, 1: Light, 2: Moderate, 3: Heavy, 4: Extreme
    let rainIntensityLabel = "None";
    if (r >= 90) { rainIntensity = 4; rainIntensityLabel = "Extreme"; }
    else if (r >= 70) { rainIntensity = 3; rainIntensityLabel = "Heavy"; }
    else if (r >= 40) { rainIntensity = 2; rainIntensityLabel = "Moderate"; }
    else if (r >= 20) { rainIntensity = 1; rainIntensityLabel = "Light"; }

    slot.rainIntensity = rainIntensity;
    slot.rainIntensityLabel = rainIntensityLabel;

    const windLabel = `(${compass} @ ${w}km/h)`;

    const isHeatStroke = (t >= (isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL)) && hum >= 70;

    // Aligned with AdviceEngine: Critical Cold is now 0ºC RealFeel and below.
    if (w >= T.WIND_CRITICAL || r >= T.RAIN_CRITICAL || t >= T.THERMAL_CRITICAL_HIGH || f <= 0 || isHeatStroke) {
      severity = 2;
      color = (f <= 0) ? THEME.PALETTE.BLUE_DEEP : (t >= T.THERMAL_CRITICAL_HIGH ? THEME.PALETTE.RED : THEME.PALETTE.PINK);

      if (r >= T.RAIN_CRITICAL) reasons.push(` High Rain Risk (${r}%)`);
      if (w >= T.WIND_CRITICAL) reasons.push(` Wind ${windLabel}`);
      else if (w >= T.WIND_ADVISORY) reasons.push(` Breezy ${windLabel}`);
      if (t >= T.THERMAL_CRITICAL_HIGH) reasons.push(` Heat (${f}º)`);
      if (isHeatStroke) reasons.push(` Heat Stroke Risk`);
      if (f <= 0) reasons.push(` Freezing (${f}º)`);
    } else if (w >= T.WIND_ADVISORY || r >= T.RAIN_ADVISORY || t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW || (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL)) {
      severity = 1;
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) color = THEME.PALETTE.BLUE_MAIN;
      else if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) color = THEME.PALETTE.ORANGE;
      else color = THEME.PALETTE.GOLD;

      if (r >= T.RAIN_ADVISORY) reasons.push(` Rain Risk (${r}%)`);
      if (w >= T.WIND_ADVISORY) reasons.push(` Breezy ${windLabel}`);
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) reasons.push(` Chill (${f}º)`);
      if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) reasons.push(` Warm (${f}º)`);
    }

    if (severity === 0) return { severity: 0, reason: "", color: "" };
    return { severity, reason: reasons.join(" + "), color, rainIntensity, rainIntensityLabel };
  },

  getWeatherEmoji(c, isNight = false, temp = null) {
    if (!c) return isNight ? '🌙' : '🌡️'; // Default if no condition
    const cond = c.toLowerCase();
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;

    // Prioritize specific weather conditions
    if (cond.includes('snow')) return '❄️';
    if (cond.includes('rain') || cond.includes('drizzle')) return '🌧️';
    if (cond.includes('thunderstorm')) return '⛈️';
    if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) return '🌫️';
    if (cond.includes('cloud')) return '☁️';

    // Then consider temperature for clear/sun conditions or if no specific condition matched
    if (temp !== null) {
      if (temp <= T.THERMAL_CRITICAL_LOW) return '🥶'; // Very cold
      if (temp < T.THERMAL_ADVISORY_LOW) return '🧊'; // Cold (between critical low and advisory low)
      if (temp >= T.THERMAL_CRITICAL_HIGH) return '🥵'; // Very hot
      if (temp >= T.THERMAL_ADVISORY_HIGH_NORMAL) return '🔥'; // Hot (between advisory high and critical high)
    }

    // Fallback for clear/sun or generic conditions in mild temperatures
    if (cond.includes('clear') || cond.includes('sun')) return isNight ? '🌙' : '☀️';
    
    return isNight ? '🌙' : '🌡️';
  }
};