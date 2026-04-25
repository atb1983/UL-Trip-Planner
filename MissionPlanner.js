/**
 * MissionPlanner: Core Domain Logic and Score Calculation
 */
class MissionPlanner {
  constructor(repo) {
    this.repo = repo;
  }

  plan(params, forceRefresh) {
    const { activity, manualTemp, cityInput, weatherMode, sleepMode, duration, dogComing, userWeight, dogWeight, startDate } = params;
    const startIdx = parseInt(startDate) || 0;
    
    const weather = WeatherInteractor.getWeatherData(cityInput, forceRefresh, weatherMode, duration, startIdx, manualTemp);
    let targetTemp = 0, gearRange = (weatherMode === 'manual') ? manualTemp : ">18º";

    if (weather?.missionSlots?.length > 0) {
      targetTemp = Math.min(...weather.missionSlots.map(s => parseInt(s.feel)));
      if (weatherMode !== 'manual') {
        const match = CONFIG.THRESHOLDS.find(t => targetTemp <= t.max);
        gearRange = match ? match.label : ">18º";
      }
    }

    const actLower = activity.toLowerCase();
    const result = {
      ...params, tempUsed: targetTemp, weather, clothing: {}, dog: { active: "-", sleep: "-" }, sleep: {},
      recentRain: weather?.recentRain ?? false, autoDetectedRain: weather?.autoDetectedRain ?? false,
      timestamp: Date.now()
    };

    const searchTmp = gearRange.replace(/\s+/g, '').toLowerCase();
    const clothRes = this.repo.fetchClothingGear(actLower, searchTmp);
    result.clothing = clothRes.clothing;
    result.dog.active = clothRes.dogActive;

    if (sleepMode !== "none" && duration === 'overnight') {
      const sleepRes = this.repo.fetchSleepGear(sleepMode, searchTmp);
      result.sleep = sleepRes.sleep;
      result.dog.sleep = sleepRes.dogSleep;
    }

    const baseGearString = JSON.stringify(result).toLowerCase();
    const extras = this._determineWeatherBasedExtras(weather, targetTemp, baseGearString);
    result.clothing.extra = extras.clothing;
    result.dog.extra = extras.dog;

    const hasHeadlamp = baseGearString.includes("headlamp") || CONFIG.BASE_GEAR.some(g => g.name.toLowerCase().includes("headlamp"));
    const reportData = SituationReportPresenter.prepare(weather, duration, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput);

    result.briefingHtml = SituationReportView.renderBriefing(reportData.briefing);
    result.adviceHtml = `<div class="advice-container">${reportData.advice.map(a => SituationReportView.renderCard(a.text, a.type, a.title)).join("")}</div>`;

    const nutritionTemp = weather?.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.temp))) : (targetTemp || 0);
    const nutrition = NutritionService.calculate({ searchAct: actLower, duration, nutritionTemp, userWeight, dogWeight, dogComing });
    
    const uniqueList = this._compileFinalGearList(result, nutrition, weather, duration);
    result.totalList = uniqueList;
    result.weight = uniqueList.reduce((acc, item) => acc + item.weight, 0).toFixed(2);
    
    return result;
  }

  _determineWeatherBasedExtras(weather, targetTemp, baseGearString) {
    let extraC = [], extraD = [];
    let peakRain = 0, peakWind = 0;
    if (weather?.missionSlots) {
      weather.missionSlots.forEach(s => {
        if (!s) return;
        peakRain = Math.max(peakRain, parseInt(s.rain) || 0);
        peakWind = Math.max(peakWind, parseInt(s.wind) || 0);
      });
    }
    if (peakRain > 40) { extraC.push("Waterproof shell"); extraD.push("Rain cape"); }
    if (peakWind >= 15) {
      if (!baseGearString.includes("windbreaker")) extraC.push("Windbreaker");
      if (peakWind > 25) { extraC.push("Hard-shell layer"); extraD.push("Wind blocker"); }
    }
    const highlight = (list) => list.length > 0 ? `<b style="color: #e67e22;">${list.join(" + ")}</b>` : "-";
    return { clothing: highlight(extraC), dog: highlight(extraD) };
  }

  _compileFinalGearList(result, nutrition, weather, duration) {
    const uniqueList = [...CONFIG.BASE_GEAR, ...nutrition.checklist];
    const currentUvi = weather?.current?.uvi || 0;
    if (currentUvi >= 6) uniqueList.push({ name: "Sunscreen 🧴", weight: 0.05 });

    const rawItems = [...Object.values(result.clothing), ...Object.values(result.sleep), result.dog.active, result.dog.sleep];
    rawItems.forEach(val => {
      if (!val || ["-", "None"].includes(val)) return;
      val.toString().split("+").forEach(item => {
        const clean = item.replace(/<[^>]*>?/gm, '').trim();
        if (clean && !uniqueList.some(i => i.name === clean)) {
          uniqueList.push({ name: clean, weight: CONFIG.AVG_ITEM_WEIGHT });
        }
      });
    });
    return uniqueList;
  }
}

/**
 * Core Evaluation Logic
 */
function calculateMissionScore(params) {
  let score = 100;
  let explanation = "Base: 100\n";
  const { isHighIntensity, check, isNight, isLowVisibility, weatherObj, filteredSlots } = params;

  if (isHighIntensity) { score -= CONFIG.SCORE_THRESHOLDS.INTENSITY_PENALTY; explanation += `• -${CONFIG.SCORE_THRESHOLDS.INTENSITY_PENALTY}: High intensity\n`; }
  
  // Advanced Environmental Scanning
  let maxRain = 0, maxWind = 0, minTemp = parseInt(check.temp), maxUvi = 0;
  filteredSlots.forEach(slot => {
    if (!slot) return;
    maxRain = Math.max(maxRain, parseInt(slot.rain) || 0);
    maxWind = Math.max(maxWind, parseInt(slot.wind) || 0);
    minTemp = Math.min(minTemp, parseInt(slot.temp) || 0);
    maxUvi = Math.max(maxUvi, parseInt(slot.uvi) || 0);
  });

  if (maxWind >= 25) {
    const p = Math.round((maxWind - 25) * 1.2);
    score -= p; explanation += `• -${p}: High Wind impact\n`;
  }
  if (maxRain >= 40) {
    const p = Math.round(maxRain / 4);
    score -= p; explanation += `• -${p}: Precipitation hazard\n`;
  }
  if (maxUvi >= 8) {
    score -= 10; explanation += "• -10: Dangerous UV levels\n";
  }
  if (isNight) { score -= 10; explanation += "• -10: Night Ops\n"; }
  if (isLowVisibility) { score -= 10; explanation += "• -10: Low Visibility\n"; }
  if (weatherObj?.recentRain) { score -= 10; explanation += "• -10: Muddy Trails\n"; }

  score = Math.max(0, Math.min(100, score));
  const color = score > 80 ? "#2ecc71" : (score > 50 ? "#f1c40f" : "#e74c3c");
  
  return { 
    missionScore: score, scoreExplanation: explanation, scoreColor: color,
    value: score, explanation: explanation, color: color,
    pulseClass: score < 40 ? "vis-alert-pulse" : "",
    alertIcon: score < 40 ? "⚠️ " : ""
  };
}