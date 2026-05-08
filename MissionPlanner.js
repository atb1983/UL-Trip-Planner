/**
 * MissionPlanner: Core Domain Logic and Score Calculation
 */
class MissionPlanner {
  constructor(repo, userSettings = {}) {
    this.repo = repo;
    this.userSettings = userSettings;
  }

  plan(params, forceRefresh) {
    console.log(`> [PLANNER] Starting mission plan for ${params.cityInput}...`);
    
    const { activity, manualTemp, cityInput, weatherMode, sleepMode, duration, dogComing, userWeight, dogWeight, startDate, mockScenario } = params;
    const startIdx = parseInt(startDate) || 0;
    
    const userOverrides = JSON.parse(PropertiesService.getUserProperties().getProperty('GEAR_WEIGHT_OVERRIDES') || '{}');
    const ulTarget = this.userSettings.ulTarget || APP_CONSTANTS.SCORE_THRESHOLDS.UL_TARGET_WEIGHT;

    // Get currently packed items via service (handles map structure internally)
    const packedItems = PackingService.getPackedItems();

    const weather = WeatherInteractor.getWeatherData(cityInput, forceRefresh, weatherMode, duration, startIdx, manualTemp, mockScenario);

    // Integrate Astronomical Context (Decoupled from Weather Service) // Uses APP_CONSTANTS
    // We use the resolved location name from the weather provider for better astro-matching
    const astroService = ServiceRegistry.getAstroEventsService();
    weather.astroEvents = astroService.fetchEvents(weather.location || cityInput, new Date(weather.dt * 1000), 180, weatherMode); // Fetch 180 days for dialog pre-population

    let targetTemp = 0, gearRange = (weatherMode === 'manual') ? WeatherInteractor.getLabelForRange(manualTemp) : ">18º";

    if (weather?.missionSlots?.length > 0) {
      targetTemp = Math.min(...weather.missionSlots.map(s => parseInt(s.feel)));
      if (weatherMode !== 'manual') { // Uses APP_CONSTANTS
        const match = APP_CONSTANTS.THRESHOLDS.find(t => targetTemp <= t.max);
        gearRange = match ? match.label : ">18º"; 
      }
    }

    const actLower = activity.toLowerCase();

    const result = {
      ...params, tempUsed: targetTemp, gearRange, weather, 
      clothing: { active: "-", static: "-", shell: "-", bottom: "-", shoes: "-", gloves: "-", accessories: "-", socks: "-" }, 
      dog: { active: "-", sleep: "-", extra: "-" }, 
      sleep: { pad: "-", tent: "-", bag: "-", base: "-", acc: "-" }, 
      ulTarget,
      recentRain: weather?.recentRain ?? false, autoDetectedRain: weather?.autoDetectedRain ?? false,
      timestamp: Date.now()
    };

    const searchTmp = gearRange.replace(/\s+/g, '').toLowerCase();
    const overrideKey = `${activity}_${gearRange}_${sleepMode}`.toLowerCase().replace(/\s+/g, '');

    const clothRes = this.repo.fetchClothingGear(actLower, searchTmp, sleepMode, overrideKey);
    Object.assign(result.clothing, clothRes.clothing); // Use assign to preserve default keys
    result.dog.active = clothRes.dogActive;

    if (duration === 'overnight') {
      const sleepRes = this.repo.fetchSleepGear(sleepMode, searchTmp, overrideKey);
      Object.assign(result.sleep, sleepRes.sleep);
      result.dog.sleep = sleepRes.dogSleep;
    }

    const extras = this._determineWeatherBasedExtras(result, weather);
    result.clothing.extra = extras.clothing;
    result.dog.extra = extras.dog;

    const gearStr = JSON.stringify(result).toLowerCase();
    const hasHeadlamp = gearStr.includes("headlamp") || APP_CONSTANTS.BASE_GEAR.some(g => g.name.toLowerCase().includes("headlamp")); // Uses APP_CONSTANTS
    
    const nutritionTemp = weather?.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.temp))) : (targetTemp || 0);
    const nutrition = NutritionService.calculate({ searchAct: actLower, duration, nutritionTemp, userWeight, dogWeight, dogComing });

    const uniqueList = this._compileFinalGearList(result, nutrition, weather, duration, APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES, userOverrides);

    // Consolidate all parameters into a single context object for cleaner function signature
    const missionContext = {
      weatherObj: weather,
      duration: duration,
      targetTemp: targetTemp,
      weatherMode: weatherMode,
      activity: activity,
      dogComing: dogComing,
      userWeight: userWeight,
      dogWeight: dogWeight,
      sleepMode: sleepMode,
      gearRange: gearRange,
      hasHeadlamp: hasHeadlamp,
      startDate: startDate,
      cityInput: cityInput,
      totalList: uniqueList, // Renamed from uniqueList to totalList to match SituationReportPresenter's parameter name
      nutrition: nutrition,
      result: result,
      deployedAt: params.deployedAt || null,
      answers: params.answers || {} // Pass current UI answers for completion status
    };

    console.log("> [JOURNAL-LOG] Calling Presenter.prepare for journal generation...");
    const reportData = SituationReportPresenter.prepare(missionContext);
    console.log("> [JOURNAL-LOG] Presenter returned journal length:", (reportData.journalTechNotes || "").length);
    
    // Final UI Preparation: Wrap all gear items in packable icons ONLY after all logic is complete and before rendering
    const wrapInIcons = (obj) => {
      for (const key in obj) {
        let val = obj[key];
        if (val && val !== "-" && val !== "None" && typeof val === 'string') {
          // Identify if this is a clothing rule that can be "Tuned"
          const isTuneable = ['active', 'static', 'shell', 'bottom', 'shoes', 'gloves', 'accessories', 'socks'].includes(key);
          const isTuneableSleep = ['pad', 'tent', 'bag', 'base', 'acc'].includes(key);
          const isTuneableDog = ['active', 'sleep', 'extra'].includes(key);

          let logicContext = null;
          if (isTuneable) { // Clothing
            logicContext = { key: overrideKey, type: key, section: 'clothing' };
          } else if (isTuneableSleep) { // Sleep System
            logicContext = { key: overrideKey, type: key, section: 'sleep' };
          } else if (isTuneableDog) { // Dog Gear
            logicContext = { key: overrideKey, type: key, section: 'dog' };
          }

          const renderedParts = val.split(" + ").filter(p => p.trim() !== "").map(part => {
            const isRecommended = part.includes('style="color: #e67e22;"'); 
            const rawName = part.replace(/<[^>]*>?/gm, '').trim();
            // Resolve official name from totalList for accurate packed status check
            const itemInTotalList = uniqueList.find(i => GearUtils.normalize(i.name) === GearUtils.normalize(rawName));
            const officialName = itemInTotalList ? itemInTotalList.name : rawName; // Use official name for packing status
            const est = this._getEstimatedWeight(rawName, APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES, userOverrides);
            // Check packed status using the official name
            const isPacked = packedItems.includes(officialName);
            
            let currentIsConsumable = est.isConsumable;
            let currentIsWorn = est.isWorn;

            // Apply new logic based on the section and key
            if (obj === result.clothing) { // Clothing section
              if (['active', 'static', 'bottom', 'shoes', 'gloves', 'accessories', 'socks'].includes(key)) {
                currentIsWorn = true;
              } else if (key === 'shell' || key === 'extra') {
                currentIsWorn = false; // Shell and extra clothing are packed
              }
            } else if (obj === result.dog) { // Dog clothing section
              currentIsWorn = true;
            } else if (obj === result.sleep) { // Sleep system section
              currentIsWorn = false; // Sleep system items are packed
            }
            // Nutrition & Hydration items are handled by their `est.isConsumable` property from `_getEstimatedWeight`
            // or when they are explicitly added to `uniqueList` in `_compileFinalGearList`.
            // We don't need to override `isConsumable` here unless it's a general rule for all items in a section.

            return SituationReportView.renderPackableItem(rawName, isPacked, est.weight, est.icon, est.category, currentIsConsumable, currentIsWorn, isRecommended, "", logicContext);
          });
          // For 'extra' recommended items, join without ' + ' to allow each item to occupy its own row.
          obj[key] = renderedParts.join(key === 'extra' ? '' : ' + ');
        }
      }
    };
    wrapInIcons(result.clothing);
    wrapInIcons(result.sleep);
    wrapInIcons(result.dog);

    result.briefing = reportData.briefing; // Contains score, modeLabel, location, updateInfo, severityColor, sections
    result.briefing.activityIcon = (actLower.includes('run') ? "🏃" : (actLower.includes('cycl') ? "🚴" : (actLower.includes('hike') ? "⛰️" : "🥾"))); // Ensure activityIcon is set
    
    // Generate the card and the grid separately
    result.briefingHtml = SituationReportView.renderBriefing(reportData.briefing);
    result.sectionsHtml = SituationReportView.renderBriefingGrid(reportData.briefing.sections, reportData.briefing.sectionIcons);
    result.gearSummaryHtml = SituationReportView.renderGearLogisticsSummary(reportData.gearLogistics);
    result.overallReflection = reportData.overallReflection; // Add overallReflection to result
    result.pulseContentHtml = reportData.pulseContentHtml;
    result.timelineContentHtml = reportData.timelineContentHtml;
    result.visibilityContentHtml = reportData.visibilityContentHtml;
    result.gearLogicContentHtml = reportData.gearLogicContentHtml;
    result.envTacticsContentHtml = reportData.envTacticsContentHtml;
    result.skyTimelineContentHtml = reportData.skyTimelineContentHtml;
    result.adviceContentHtml = reportData.adviceContentHtml;
    result.techSummaryHtml = reportData.techSummaryHtml;
    result.essentialsList = reportData.essentialsList;
    result.actionButtonLabel = reportData.actionButtonLabel;
    // Ensure technical notes are never undefined to prevent client-side falsy checks
    result.journalTechNotes = (reportData.journalTechNotes && reportData.journalTechNotes.length > 5) 
      ? reportData.journalTechNotes.trim()
      : "MISSION LOG: [DATA UNAVAILABLE]\nPlease refresh the mission to regenerate technical notes.";

    result.adviceHtml = `<div class="advice-container">${reportData.advice.map(a => SituationReportView.renderCard(a.text, a.type, a.title)).join("")}</div>`;
    result.nutritionMeta = { 
      activeHrs: nutrition.activeHrs, restHrs: nutrition.restHrs, totalHrs: nutrition.totalHrs,
      hWaterRate: nutrition.hWaterRate, hCalsRate: nutrition.hCalsRate, 
      dWaterRate: nutrition.dWaterRate, dCalsRate: nutrition.dCalsRate, tabsPerLiter: nutrition.tabsPerLiter,
      totalWater: nutrition.humanWater, totalCals: nutrition.humanCals, 
      totalDogWater: nutrition.totalDogWater, totalDogCals: nutrition.totalDogCals
    };

    result.totalList = uniqueList;
    result.weight = uniqueList.reduce((acc, item) => acc + item.weight, 0).toFixed(2);
    
    console.log(`> [PLANNER] Plan complete. Compiling payload for transmission...`);

    // CRITICAL: Aggressive pruning to fix "Empty server response" (serialization failure)
    // google.script.run has strict payload limits (~50KB). Pruning hourly data is essential.
    if (result.weather) {
      result.weather.coord = result.weather.rawOpenWeatherMapData?.current?.coord || result.weather.rawOpenWeatherMapData?.coord;
      delete result.weather.rawOpenWeatherMapData;
      
      if (result.weather.days) {
        result.weather.days.forEach((day, idx) => {
          // Keep hourly data only for the selected mission day block (required for Sky Timeline/Graphs).
          // Pruning non-mission days significantly reduces payload weight to stay under 50KB.
          if (idx !== startIdx) delete day.hourly;
        });
      }

      // Prune astroEvents: Dates must be strings to prevent serialization failure.
      if (result.weather.astroEvents) {
        result.weather.astroEvents = result.weather.astroEvents.slice(0, 10).map(ev => {
          const d = (ev.date instanceof Date) ? ev.date : new Date(ev.date);
          return { name: ev.name, date: isNaN(d.getTime()) ? "" : d.toISOString(), type: ev.type };
        });
      }
    }

    // CRITICAL: Remove redundant structures already rendered into HTML to stay under 50KB limit
    if (result.briefing) delete result.briefing.sections;
    if (result.weather) delete result.weather.missionSlots;
    delete result.missionSlots;

    const payloadSize = JSON.stringify(result).length;
    console.log(`> [PLANNER] Final Payload Size: ${(payloadSize / 1024).toFixed(2)} KB`);
    return result;
  }

  static calculateScore(params) {
    let score = 100;
    let explanation = "Base: 100\n";
    const { isHighIntensity, check, isNight, nightMinutes, isLowVisibility, weatherObj, filteredSlots, sleepMode, duration } = params;

    if (isHighIntensity) { score -= APP_CONSTANTS.SCORE_THRESHOLDS.INTENSITY_PENALTY; explanation += `• -${APP_CONSTANTS.SCORE_THRESHOLDS.INTENSITY_PENALTY}: High intensity\n`; }
    // Uses APP_CONSTANTS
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
    if (minFeel <= T.THERMAL_FEEL_LOW || minTemp <= T.THERMAL_CRITICAL_LOW || maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH) { // Uses APP_CONSTANTS
      const isHot = maxTemp >= T.THERMAL_CRITICAL_HIGH || maxFeel >= T.THERMAL_CRITICAL_HIGH; // Uses APP_CONSTANTS
      score -= 30; explanation += `• -30: Critical ${isHot ? 'Heat' : 'Cold'} Hazard\n`;
    } else {
      const isWarm = isHighIntensity ? maxFeel >= T.THERMAL_ADVISORY_HIGH_INTENSITY : maxFeel >= T.THERMAL_ADVISORY_HIGH_NORMAL;
      const isChilly = minFeel < T.THERMAL_ADVISORY_LOW || minTemp < T.THERMAL_ADVISORY_LOW;
      if (isWarm) { score -= 15; explanation += "• -15: Heat Caution\n"; }
      else if (isChilly) { score -= 8; explanation += "• -8: Thermal Caution (Chill)\n"; }
    }

    if (maxTemp >= T.RADIANT_HEAT_TEMP) { // Uses APP_CONSTANTS
      score -= T.RADIANT_HEAT_PENALTY; explanation += `• -${T.RADIANT_HEAT_PENALTY}: Radiant Heat impact\n`; // Uses APP_CONSTANTS
    }

    if (maxUvi >= 8) { score -= 10; explanation += "• -10: Dangerous UV levels\n"; } // Uses APP_CONSTANTS
    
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
    if (duration === 'overnight' && sleepMode === 'ultralight') { score -= 5; explanation += "• -5: Ultralight Sleep Risk\n"; } // Uses APP_CONSTANTS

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
  }

  _getEstimatedWeight(itemName, estimates, overrides = {}) {
    const lowerName = itemName.toLowerCase();
    const nameWords = lowerName.split(/[\s,._/-]+/);

    // 1. Check User Overrides First (Prioritize measured weight)
    for (const key in overrides) {
      const lowerKey = key.toLowerCase();
      if (lowerName === lowerKey || nameWords.includes(lowerKey)) {
        const entry = overrides[key];
        // Handle legacy numeric overrides or new object overrides
        if (typeof entry === 'object') {
          return { 
            weight: parseFloat(entry.weight), 
            icon: "⚖️", 
            isConsumable: entry.isConsumable || false,
            category: "Override",
            isWorn: entry.isWorn || false 
          };
        }
        return { weight: parseFloat(entry), icon: "⚖️", isConsumable: false, isWorn: false };
      }
    }

    // 2. Check Default Estimates (now nested by category)
    for (const category in estimates) {
      for (const keyword in estimates[category]) {
        if (lowerName === keyword || nameWords.includes(keyword)) {
          return { ...estimates[category][keyword], category: category.replace(/^\d+\s*\.\s*/, '') }; // Add category name, remove numbering
        }
      }
    }
    return { weight: APP_CONSTANTS.AVG_ITEM_WEIGHT, icon: "", category: "General" };
  }

  _determineWeatherBasedExtras(result, weather) {
    let extraC = [], extraD = [];
    let peakRain = 0, peakWind = 0, minFeel = 99, maxTemp = 0;

    const clothingValues = Object.values(result.clothing || {}).join(" ").toLowerCase(); // Uses APP_CONSTANTS
    const baseGearNames = APP_CONSTANTS.BASE_GEAR.map(g => g.name.toLowerCase()).join(" ");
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

    const T = APP_CONSTANTS.SCORE_THRESHOLDS; // Uses APP_CONSTANTS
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

    // Heat Extras
    if (maxTemp >= 30 && !gearContent.includes("hoodie") && !gearContent.includes("sun") && !gearContent.includes("uv")) {
      extraC.push("Sun Hoodie / UV Protection");
    }

    // Thermal Extras
    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("thermal") && !gearContent.includes("insulated") && !gearContent.includes("down") && !gearContent.includes("fleece") && !gearContent.includes("puffy")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Heavy Insulation (Down)" : "Thermal Layer / Fleece");
    }

    // Gloves Extras
    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("gloves") && !gearContent.includes("mittens") && !gearContent.includes("liners")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Gloves" : "Light Gloves / Liners");
    }

    // Socks Extras
    if (minFeel < T.THERMAL_ADVISORY_LOW && !gearContent.includes("socks") && !gearContent.includes("liners")) {
      extraC.push(minFeel <= T.THERMAL_CRITICAL_LOW ? "Insulated Socks" : "Thermal Socks / Liners");
    }

    extraC = [...new Set(extraC)];
    const format = (list) => list.length > 0 ? highlight(list.join(" + ")) : "-";
    return { clothing: format(extraC), dog: format(extraD) };
  }

  _compileFinalGearList(result, nutrition, weather, duration, GEAR_WEIGHT_ESTIMATES, userOverrides) {
    let filteredBase = [...APP_CONSTANTS.BASE_GEAR]; // Uses APP_CONSTANTS

    if (duration !== 'overnight') {
      // Remove items that are strictly for overnight/multi-day hygiene and shelter
      const overnightItems = ["Stakes", "Ground Sheet", "Microfiber Towel", "Toothbrush", "Backpack"];
      filteredBase = filteredBase.filter(item => !overnightItems.some(p => item.name.includes(p)));

      // Add a lighter Daypack for non-overnight missions
      filteredBase.push({ name: "Daypack 🎒", weight: 0.35 });
    }

    if (duration === 'quick') {
      // Powerbanks are unnecessary for short 3-hour windows
      filteredBase = filteredBase.filter(item => !item.name.includes("Powerbank"));

      // Remove Headlamp if the mission occurs entirely during daylight
      const startIdx = parseInt(result.startDate) || 0;
      const missionStart = weather?.dt || (Date.now() / 1000);
      const sunset = weather?.sunsetRaw || 0;
      const sunrise = weather?.sunriseRaw || 0;
      const isEntirelyDaylight = startIdx === 0 && missionStart >= sunrise && (missionStart + (3 * 3600)) <= sunset;

      if (isEntirelyDaylight) {
        filteredBase = filteredBase.filter(item => !item.name.includes("Headlamp"));
      }
    }

    // Dynamic First Aid Kit: Add Repellent or Tick Tweezers based on environment
    const maxTemp = weather?.missionSlots ? Math.max(...weather.missionSlots.map(s => parseInt(s.temp))) : (result.tempUsed || 0);
    const month = new Date().getMonth();
    const isBugs = (month >= 3 && month <= 8 && maxTemp > 10);
    const isTicks = (month >= 2 && month <= 9 && maxTemp > 4);

    if (isBugs || isTicks) {
      filteredBase = filteredBase.map(item => {
        if (item.name.includes("First Aid Kit")) {
          let additions = [];
          if (isBugs) additions.push("Repellent");
          if (isTicks) additions.push("Tick Tweezers");
          return { ...item, name: `${item.name} (+ ${additions.join(" & ")})` };
        }
        return item;
      });
    }

    const uniqueList = [...filteredBase, ...nutrition.checklist]; // Uses APP_CONSTANTS
    const currentUvi = weather?.current?.uvi || 0;
    if (currentUvi >= 6) uniqueList.push({ name: "🧴 Sunscreen", weight: 0.05 });

    const rawItems = [...Object.values(result.clothing || {}), ...Object.values(result.sleep || {}), ...Object.values(result.dog || {})];
    rawItems.forEach(val => {
      if (!val || ["-", "None"].includes(val)) return;
      val.toString().split("+").forEach(item => {
        const clean = item.replace(/<[^>]*>?/gm, '').trim(); // Remove HTML tags
        const normItem = GearUtils.normalize(clean);
        if (clean && !uniqueList.some(i => {
          const normExisting = GearUtils.normalize(i.name);
          return normExisting === normItem;
        })) {
          const est = this._getEstimatedWeight(clean, GEAR_WEIGHT_ESTIMATES, userOverrides);
          const nameWithIcon = (est.icon && !clean.includes(est.icon)) ? `${clean} ${est.icon}` : clean;

          let itemIsConsumable = est.isConsumable;
          let itemIsWorn = est.isWorn;

          // Apply specific rules based on item context
          // Dog clothing items should be worn
          // Check if the item name (clean) appears in any of the dog gear values (active, sleep, extra)
          if (Object.values(result.dog || {}).some(dogVal => typeof dogVal === 'string' && dogVal.includes(clean))) {
            itemIsWorn = true;
          }

          // Human clothing items should be worn (except Shell and Extra)
          const humanWornKeys = ['active', 'static', 'bottom', 'shoes', 'gloves', 'accessories', 'socks'];
          const isHumanWorn = humanWornKeys.some(k => result.clothing[k] && result.clothing[k].includes(clean));
          const isHumanPacked = ['shell', 'extra'].some(k => result.clothing[k] && result.clothing[k].includes(clean));
          if (isHumanWorn) itemIsWorn = true;
          if (isHumanPacked) itemIsWorn = false;

          // Sleep system items should be packed (not worn)
          // Check if the item name (clean) appears in any of the sleep gear values (pad, tent, bag, base, acc)
          if (Object.values(result.sleep || {}).some(sleepVal => typeof sleepVal === 'string' && sleepVal.includes(clean))) {
            itemIsWorn = false;
          }

          // Nutrition & Hydration items are consumable
          if (est.category && est.category.toLowerCase() === 'nutrition') {
              itemIsConsumable = true;
          }

          uniqueList.push({ name: nameWithIcon, weight: est.weight, isConsumable: itemIsConsumable, isWorn: itemIsWorn });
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
  const { isHighIntensity, check, isNight, nightMinutes, isLowVisibility, weatherObj, filteredSlots, sleepMode, duration } = params;

  if (isHighIntensity) { score -= APP_CONSTANTS.SCORE_THRESHOLDS.INTENSITY_PENALTY; explanation += `• -${APP_CONSTANTS.SCORE_THRESHOLDS.INTENSITY_PENALTY}: High intensity\n`; }
  // Uses APP_CONSTANTS
  // Advanced Environmental Scanning
  let maxRain = 0, maxWind = 0, minTemp = parseInt(check.temp), maxTemp = parseInt(check.temp), maxUvi = 0, maxSeverity = 0;
  let minFeel = parseInt(check.feel), maxFeel = parseInt(check.feel);

  filteredSlots.forEach(slot => {
    if (!slot) return;
    const sRain = parseInt(slot.rain ?? 0);
    const sWind = parseInt(slot.wind ?? 0);
    const sTemp = parseInt(slot.temp ?? 0);
    const sUvi = parseInt(slot.uvi ?? 0);
    const sFeel = parseInt(slot.feel ?? 0);

    maxRain = Math.max(maxRain, sRain);
    maxWind = Math.max(maxWind, sWind);
    minTemp = Math.min(minTemp, sTemp);
    maxTemp = Math.max(maxTemp, sTemp);
    minFeel = Math.min(minFeel, sFeel);
    maxFeel = Math.max(maxFeel, sFeel);
    maxUvi = Math.max(maxUvi, sUvi);

    const slotSev = SituationReportView.getWeatherSeverity(slot, isHighIntensity).severity;
    if (slotSev > maxSeverity) maxSeverity = slotSev;
  });

  // Unified Wind Penalty // Uses APP_CONSTANTS
  if (maxWind >= APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY) {
    const p = Math.round((maxWind - (APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY - 5)) * 1.2);
    score -= p; explanation += `• -${p}: Wind impact (${maxWind} km/h)\n`;
  }

  // Unified Rain Penalty // Uses APP_CONSTANTS
  if (maxRain >= APP_CONSTANTS.SCORE_THRESHOLDS.RAIN_ADVISORY) {
    const p = Math.round(maxRain / 5);
    score -= p; explanation += `• -${p}: Rain hazard (${maxRain}%)\n`;
  }

  // Unified Thermal Penalty (SRP: Fully synced with Feels Like logic) // Uses APP_CONSTANTS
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

  // Radiant Heat (Direct Sun impact) // Uses APP_CONSTANTS
  if (maxTemp >= T.RADIANT_HEAT_TEMP) { // Uses APP_CONSTANTS
    score -= T.RADIANT_HEAT_PENALTY; explanation += `• -${T.RADIANT_HEAT_PENALTY}: Radiant Heat impact\n`; // Uses APP_CONSTANTS
  }

  if (maxUvi >= 8) {
    score -= 10; explanation += "• -10: Dangerous UV levels\n";
  }
  if (isNight) {
    if (nightMinutes !== undefined && nightMinutes < 15) {
      explanation += `• 💡 Night Ops negligible (${Math.round(nightMinutes)}m)\n`;
    } else {
      const penalty = (nightMinutes !== undefined && nightMinutes < 45) ? 5 : 10;
      score -= penalty;
      explanation += `• -${penalty}: Night Ops${nightMinutes ? ' (' + Math.round(nightMinutes) + 'm)' : ''}\n`;
    }
  }
  if (isLowVisibility) { score -= 10; explanation += "• -10: Low Visibility\n"; }
  if (weatherObj?.recentRain) { score -= 10; explanation += "• -10: Muddy Trails\n"; }
  if (duration === 'overnight' && sleepMode === 'ultralight') { score -= 5; explanation += "• -5: Ultralight Sleep Risk\n"; }

  score = Math.max(0, Math.min(100, score));
  
  // Color Synchronization (SOLID: High-level policy depends on severity classifications)
  let color = "#2ecc71"; // Green (default for good score)
  if (maxSeverity === 2 || score <= 50) color = "#e74c3c"; // Red
  else if (maxSeverity === 1 || score <= 80) color = "#f1c40f"; // Yellow

  return { 
    missionScore: score, scoreExplanation: explanation, scoreColor: color,
    value: score, explanation: explanation, color: color,
    pulseClass: (maxSeverity === 2 || score < 40) ? "vis-alert-pulse" : "",
    alertIcon: (maxSeverity === 2 || score < 40) ? "⚠️ " : ""
  };
}