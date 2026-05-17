/**
 * SituationReportPresenter: Coordinates data between the Planner and the View.
 */
const SituationReportPresenter = {
  prepare(context) {
    const { weatherObj, duration, durationHours, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput, totalList, packedItems, nutrition, result, weatherRefreshedOnUnlock, logicOverridden, deployedAt, briefingOrder, answers, isNewTrip } = context;
    const startIdx = parseInt(startDate) || 0; // Ensure startDate is parsed from context
    const d1 = weatherObj.days[startIdx]; // Define d1 here

    // 1. Astro & Sky Timeline
    const { primaryEvent, primaryAstroEventSummary, skyTimelineHtml } = this._prepareAstroData(weatherObj, startIdx, durationHours);

    // 2. Weather Scanning & Condition Analysis
    const check = this._getWeatherCheckSlot(weatherObj, startIdx);
    const isHighIntensity = activity.toLowerCase().match(/run|cycling/);
    const { hazardsByDate, maxWeatherSeverity, maxWeatherColor, filteredSlots, maxRain, maxWind } = this._scanHazards(weatherObj, check, startIdx, isHighIntensity);

    // 3. Evening Context, Lighting & Visibility
    const isLowVisibility = (check.condition || "").toLowerCase().match(/fog|mist|haze/);
    const { isCurrentlyNight, isNightMission, nightMinutes, visibilityDetail, missionStartTime, locationDetails } = this._getNightContext(weatherObj, check, startIdx, durationHours, cityInput);

    // 4. Safety Scoring
    const score = WeatherProcessingService.calculateScore({
       isHighIntensity, weatherObj, duration: durationHours, startDate, check, isNight: isNightMission, 
       nightMinutes: nightMinutes, hasHeadlamp, isLowVisibility, filteredSlots, sleepMode 
    });

    // 5. Planning Advice & Section Counters
    const adviceList = getHazardAdvice({ check, weatherObj, isHighIntensity, dogComing, duration, isNight: isNightMission, missionScore: score.missionScore, startIdx, targetTemp, hasHeadlamp, activity, sleepMode, cityInput });
    const warningCount = adviceList.filter(a => a.type !== 'tip').length;
    const tipCount = adviceList.filter(a => a.type === 'tip').length;
    const sectionsConfig = this._prepareSectionsConfig(warningCount, tipCount, logicOverridden);

    // NEW: Generate navigation HTML
    const navigationStepsHtml = this._renderNavigationSteps(sectionsConfig);

    let d1Info = getMissionDayLabel(startIdx);
    if (duration === 'quick') {
      d1Info = { name: "TRIP WINDOW", icon: "🗓️", color: d1Info.color };
    }

    const dateLabels = this._prepareDateLabels(weatherObj, startIdx, durationHours, d1Info);
    const act = activity.toLowerCase();

    const isMuddy = (weatherObj && weatherObj.recentRain) || maxRain >= 40;
    const terrainMsg = isMuddy ? (act.includes("cycl") ? "Slippery tarmac & Muddy trails." : "Muddy trails.") : "";
    const isULloadout = sleepMode === SLEEP_MODE_ULTRALIGHT;
    const T = APP_CONSTANTS.SCORE_THRESHOLDS; // Uses APP_CONSTANTS
    const hThreshold = isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;
    const isHot = (check.temp >= hThreshold) || filteredSlots.some(s => parseInt(s.temp) >= hThreshold);
    const isChilly = targetTemp < T.THERMAL_ADVISORY_LOW;
    const isFreezing = targetTemp <= T.THERMAL_CRITICAL_LOW;

    const gearLogistics = this._prepareGearLogisticsData(maxRain, maxWind, targetTemp, isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden);

    // Determine a primary weather condition for clothing icon
    // This logic is now primarily for the icon/tooltip, the detailed advice is in gearLogistics.
    let clothingWeatherIcon = "";
    let clothingWeatherTooltip = "";
    if (maxRain >= 40) { clothingWeatherIcon = "🌧️"; clothingWeatherTooltip = "Heavy Rain Predicted"; } //
    else if (maxWind >= 30) { clothingWeatherIcon = "🚩"; clothingWeatherTooltip = "High Wind Impact"; } //
    // The original logic here was simplified, but the detailed reasoning is now in gearLogistics.clothingReason.
    // This block primarily sets the icon and a general tooltip.
    // The detailed explanation for "Rain shells" or "Heavy insulation" is now handled by the new `clothingReason` field.
    // The "Muddy trails" part is handled by `terrainMsg` and integrated into `gearLogistics.advice`.
    else if (isHot) { clothingWeatherIcon = "🥵"; clothingWeatherTooltip = "High UV & Heat"; }
    else if (targetTemp <= T.THERMAL_CRITICAL_LOW) { clothingWeatherIcon = "🧊"; clothingWeatherTooltip = "Freezing Conditions"; }
    else if (isChilly) { clothingWeatherIcon = "❄️"; clothingWeatherTooltip = "Chilly Windows"; }
    else { clothingWeatherIcon = "👕"; clothingWeatherTooltip = "Standard Clothing Conditions"; }

    // Build comprehensive weather tooltip
    const weatherTemp = Math.round(check.temp || targetTemp || 0);
    const weatherCondition = check.condition || "N/A";
    const weatherWind = Math.round(check.wind || 0);
    const weatherHumidity = check.humidity ? Math.round(check.humidity) : "N/A";
    const weatherRain = maxRain ? Math.round(maxRain) : "0";
    const weatherFeelsLike = check.feelsLike ? Math.round(check.feelsLike) : weatherTemp;
    
    let fullWeatherTooltip = `${clothingWeatherTooltip}\n\nTemperature: ${weatherTemp}°C (feels ${weatherFeelsLike}°C)\nWind: ${weatherWind} km/h\nHumidity: ${weatherHumidity}%\nPrecipitation: ${weatherRain}%\nCondition: ${weatherCondition}`;

    // [FIX] Synchronize "Extra" recommended items with the technical gear library.
    // This ensures they carry weights and metadata into the footers and dashboard.
    const repo = ServiceRegistry.getGearRepository();
    const masterGear = repo.getMasterGearValues(); 

    const addExtrasToMissionList = (extraStr, category) => {
      if (!extraStr || extraStr === "-") return;
      extraStr.split(" + ").forEach(name => {
        const cleanName = name.replace(/<[^>]*>?/gm, '').trim();
        const norm = CommonUtils.normalizeGearName(cleanName);
        if (!totalList.some(it => CommonUtils.normalizeGearName(it.name) === norm)) {
           const found = (masterGear || []).slice(1).find(r => r[0] && CommonUtils.normalizeGearName(r[0]) === norm);
           totalList.push({ 
             name: cleanName, 
             weight: found ? (parseFloat(found[1]) || 0) : 0, 
             isRecommended: true, 
             categoryType: category,
             isWorn: false 
           });
        }
      });
    };
    addExtrasToMissionList(result.clothing.extra, 'clothing');
    addExtrasToMissionList(result.dog.extra, 'dog');
    
    // Append hazards to tooltip
    const hazards = adviceList.filter(a => a.type !== 'tip');
    if (hazards.length > 0) {
      fullWeatherTooltip += `\n\n<b>⚠️ TRIP ALERTS:</b>\n`;
      hazards.forEach(h => { fullWeatherTooltip += `• ${h.title}: ${h.text}\n`; });
    }

    Object.assign(gearLogistics, { weatherIcon: clothingWeatherIcon, weatherTooltip: fullWeatherTooltip });

    // Optimized Filter: Consolidates nutrition and removes redundant clothing/sleep rows.
    const essentials = totalList.filter(item => {
      const n = CommonUtils.normalizeGearName(item.name);
      if (!n) return false;

      const isBaseGear = APP_CONSTANTS.BASE_GEAR.some(bg => {
        const bn = CommonUtils.normalizeGearName(bg.name); // Uses APP_CONSTANTS
        return n.includes(bn) || bn.includes(n);
      });
      const isSafetyExtra = ["sunscreen", "repellent", "tweezers", "bivy", "satellite"].some(k => n.includes(k));

      const isConsumable = !!(item.isConsumable || item.consumable);
      const isNut = isConsumable && ["water", "food", "electrolytes"].some(k => n.includes(k));

      item.categoryType = isBaseGear ? 'base' : (isSafetyExtra ? 'safety' : (isNut ? 'nutrition' : 'other'));
      return isBaseGear || isSafetyExtra || isNut;
    });

    // 6. UI Details & Status
    const modeLabel = weatherMode === 'mock' ? "Trip Simulation" : "Live Outlook";
    const location = (weatherMode === 'mock') ? "🧪 Mock City" : (cityInput || (weatherObj && weatherObj.location) || "Manual Location");
    const updatedText = (weatherObj && !weatherObj.isManual && startIdx === 0 && weatherObj.lastUpdated) ? `Updated: ${weatherObj.lastUpdated}` : "";
    
    // Indicate if weather was refreshed
    const updateInfo = weatherRefreshedOnUnlock 
      ? `🔄 Forecast Refreshed • ${updatedText}` 
      : updatedText;
      
    const missionArrivalText = this._getMissionArrivalText(weatherObj, startIdx);

    // Effort Indicator (Walk: 1, Hike: 2, Run/Cycle: 3)
    const intensityMap = { 'walk': 1, 'hike': 2, 'run': 3, 'cycling': 3 };
    const baseAct = act.includes('run') ? 'run' : (act.includes('cycl') ? 'cycling' : (act.includes('hike') ? 'hike' : 'walk')); // Changed cycling from 4 to 3
    const level = intensityMap[baseAct] || 1;
    const intensityIndicator = (isHighIntensity ? (act.includes('run') ? "🏃" : "🚴") : "🥾") + ` <span style="letter-spacing: -2px; margin-left: 5px; opacity: 0.7;">${"⚡".repeat(level)}</span>`;

    const journalTechNotes = this._compileJournalNotes(location, dateLabels, activity, duration, score, targetTemp, gearRange, check, maxWind, maxRain, primaryAstroEventSummary, totalList, nutrition, gearLogistics.advice);
    const adviceHtml = adviceList.map(a => SituationReportView.renderCard(a.text, a.type, a.title)).join("");

    const snapshots = {
      intel: maxWeatherSeverity === 2 ? "⚠️ IMPORTANT" : (warningCount > 0 ? `⚠️${warningCount}` : "STABLE"),
      pitch: isMuddy ? "⚠️ MUDDY" : "STABLE",
      sky: primaryAstroEventSummary !== 'No special events.' ? "✨ EVENT" : "STABLE",
      tips: tipCount > 0 ? `${tipCount} IMPORTANT TIP${tipCount !== 1 ? 'S' : ''}` : "STABLE"
    };

    const daylightInfo = (startIdx === 0) ? this._calculateDaylightRemaining(weatherObj, startIdx, isCurrentlyNight, weatherObj?.days?.[startIdx]?.sunsetRaw || weatherObj?.sunsetRaw || 0, missionStartTime) : missionArrivalText;
    const pulseContentHtml = SituationReportView.renderPulseContent(weatherObj.current, this._getPulseNextChangeText(weatherObj, isCurrentlyNight, startIdx, isHighIntensity), isCurrentlyNight, daylightInfo, startIdx > 0);
    const timelineContentHtml = SituationReportView.renderTimelineContent(hazardsByDate, dateLabels, weatherObj, duration);
    const visibilityContentHtml = SituationReportView.renderVisibilityContent({ icon: isLowVisibility ? "🌫️" : "🌙", title: isLowVisibility ? "VISIBILITY NOTICE" : (isNightMission ? "NIGHT ADVENTURE" : "VISIBILITY"), color: isNightMission ? "#9b59b6" : "#a29bfe", detail: visibilityDetail });
    const gearLogicContentHtml = SituationReportView.renderGearLogisticsContent(gearLogistics);
    const envTacticsContentHtml = SituationReportView.renderEnvTacticsContent(weatherObj.moonPhase, check.windDeg, duration === 'overnight', check.wind, check.temp, check.humidity, new Date(weatherObj.dt * 1000).getUTCMonth(), weatherObj.moonrise, weatherObj.moonset, check.rain, weatherObj.recentRain);
    
    const coords = (weatherObj.rawOpenWeatherMapData && weatherObj.rawOpenWeatherMapData.current) ? weatherObj.rawOpenWeatherMapData.current.coord : { lat: 40.41, lon: -3.70 };
    const celestialOutlookContentHtml = SituationReportView.renderCelestialOutlookContent(primaryEvent, skyTimelineHtml, coords);

    const adviceContentHtml = SituationReportView.renderAdviceSectionContent(adviceHtml);
    const essentialsContentHtml = SituationReportView.renderEssentialsContent(essentials);
    const extrasContentHtml = SituationReportView.renderExtrasContent(result.clothing.extra, result.dog.extra, packedItems, totalList);
    const forecastContentHtml = SituationReportView.renderForecastContent(weatherObj.days || []);
    const environmentalTrendsBg = this._getEnvironmentalTrendsBackgroundImage(weatherObj, check, duration, startIdx, isHighIntensity);

    const hourlyDataForGraphs = this._getHourlyDataForGraphs(weatherObj, startIdx, durationHours);
    const { temperatureGraphHtml, rainGraphHtml, windGraphHtml } = this._generateGraphs(hourlyDataForGraphs);

    const trendsSummaries = {
      temp: hourlyDataForGraphs.length ? {
        max: Math.max(...hourlyDataForGraphs.map(h => h.temp)),
        min: Math.min(...hourlyDataForGraphs.map(h => h.temp))
      } : null,
      rain: hourlyDataForGraphs.length ? Math.max(...hourlyDataForGraphs.map(h => (h.pop || 0) * 100)) : 0,
      wind: hourlyDataForGraphs.length ? Math.max(...hourlyDataForGraphs.map(h => h.windSpeed || 0)) : 0
    };

    const isStormAlert = maxRain >= 80; // Define isStormAlert here

    const envTrendsContentHtml = SituationReportView.renderEnvironmentalTrendsContent(temperatureGraphHtml, rainGraphHtml, windGraphHtml, trendsSummaries, isStormAlert); // Pass isStormAlert

    // Prepare Grouped Loadout for PDF and persistent Gear view
    const categories = [
      { id: 'clothing', label: '🧥 Clothing', color: '#e67e22' },
      { id: 'dog', label: '🐾 Canine Gear', color: '#9b59b6' },
      { id: 'sleep', label: '🛌 Sleep System', color: '#8b5cf6' },
      { id: 'nutrition', label: '🍎 Nutrition', color: '#2ecc71' },
      { id: 'safety', label: '🩹 Care & Safety', color: '#e74c3c' },
      { id: 'base', label: '⚙️ Base Gear', color: '#3498db' },
      { id: 'other', label: '📦 Other', color: '#95a5a6' }
    ];
    const grouped = {};
    const packedMap = PackingService.getPackedMap();
    totalList.forEach(item => {
      const isVerified = item.isWorn || packedMap[item.name];
      if (!isVerified) return;
      const cat = item.categoryType || 'other';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(item);
    });

    const totalItemsCount = totalList.length;
    const packedItemsCount = totalList.filter(item => item.isWorn || packedMap[item.name]).length;
    const isMissionPacked = totalItemsCount > 0 && packedItemsCount === totalItemsCount;
    const packingProgressPercent = totalItemsCount > 0 ? Math.round((packedItemsCount / totalItemsCount) * 100) : 0;

    const basePackWeight = totalList.filter(i => !i.isWorn).reduce((acc, i) => acc + (i.weight || 0), 0).toFixed(2);
    const ulTarget = context.ulTarget || 5.0;
    const equipmentLoadoutHtml = SituationReportView.renderEquipmentLoadout(grouped, categories);
    const nutritionSummaryHtml = SituationReportView.renderNutritionSummary(nutrition, basePackWeight, ulTarget);

    // 3. Prepare Interactive Grid
    const defaultOrder = ['weather', 'pulse', 'trends', 'pitch', 'sky', 'advice'];
    const savedOrder = (briefingOrder && briefingOrder.length > 0) ? briefingOrder : defaultOrder;

    const sectionContentMap = {
      'weather': { html: `<div id="weather-card-placeholder"></div>`, icon: '🌤️' },
      'pulse': { html: `<div id="tactical-pulse-card-placeholder"></div>`, icon: '🧭' },
      'trends': { html: `<div id="environmental-trends-card-placeholder"></div>`, icon: '📈' },
      'pitch': { html: `<div id="pitch-assistant-card-placeholder"></div>`, icon: '🏕️' },
      'sky': { html: `<div id="sky-timeline-card-placeholder"></div>`, icon: '🌌' },
      'advice': { html: `<div id="advice-tips-card-placeholder"></div>`, icon: '💡' }
    };

    const sections = [];
    const gridIcons = [];

    savedOrder.forEach(key => {
      const data = sectionContentMap[key];
      if (!data) return;
      sections.push(data.html);
      gridIcons.push(data.icon);
    });

    // Inject static essentials/extras icons at their standard positions (usually 4 and 5 in the 8-grid)
    gridIcons.splice(4, 0, '<span class="pack-icon">🎒</span>' + SituationReportView.renderPackAllIcon('briefing-essentials-list'));
    gridIcons.splice(5, 0, '<span class="pack-icon">✚</span>' + SituationReportView.renderPackAllIcon('briefing-extras-list'));

    const sectionsHtml = TripDashboardComponent.renderGrid(sections, gridIcons);

    const severityClass = this._getSeverityClass(maxWeatherColor, maxWeatherSeverity);

    const actLower = activity.toLowerCase();
    const actEmoji = (actLower.includes('run') ? "🏃" : (actLower.includes('cycl') ? "🚴" : (actLower.includes('hike') ? "⛰️" : "🥾")));

    const weatherCardData = {
      // Current (Now Column)
      'w-now-temp': Math.round(parseFloat(check.temp || 0)) + "°C",
      'w-now-icon': WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight),
      'w-now-feel': "Feels " + (check.feel || (Math.round(check.temp) + "°C")),
      'w-now-wind': (check.wind || 0) + " km/h",
      'w-now-rain': (check.rain || 0) + "%",
      'w-now-hum': (check.humidity || 0) + "%",
      
      // Today Overview & Astro
      'd1-label-main': `🗓️ ${d1Info.name.toUpperCase()} (${d1.dateLabel})`,
      'sunrise-today': d1.sunrise,
      'sunset-today': d1.sunset,
      'w-peak-time-header': "@" + d1.peakTime,
      'w-today-min-time-header': "@" + d1.coldTime,

      // Today Max (t1) and Min (t2)
      't1-temp': Math.round(parseFloat(d1.peak?.temp || 0)) + "°C",
      't1-icon': WeatherProcessingService.getWeatherEmoji(d1.peak.condition, false),
      't1-feel': "Feels " + d1.peak.feel,
      't1-wind': d1.peak.wind + " km/h",
      't1-rain': d1.peak.rain + "%",
      't1-hum': d1.peak.humidity + "%",
      't2-temp': Math.round(parseFloat(d1.cold?.temp || 0)) + "°C",
      't2-icon': WeatherProcessingService.getWeatherEmoji(d1.cold.condition, true),
      't2-feel': "Feels " + d1.cold.feel,
      't2-wind': d1.cold.wind + " km/h",
      't2-rain': d1.cold.rain + "%",
      't2-hum': d1.cold.humidity + "%",

      // Tomorrow Overview (t3 Min, t4 Max)
      'd2-label': weatherObj.days[startIdx + 1] ? `🗓️ ${getMissionDayLabel(startIdx + 1).name.toUpperCase()} (${weatherObj.days[startIdx + 1].dateLabel})` : "🗓️ FUTURE (--)",
      'w-cold-time-header': weatherObj.days[startIdx + 1] ? "@" + weatherObj.days[startIdx + 1].coldTime : "@--:--",
      'w-tom-peak-time-header': weatherObj.days[startIdx + 1] ? "@" + weatherObj.days[startIdx + 1].peakTime : "@--:--",
      't3-temp': weatherObj.days[startIdx + 1] ? Math.round(parseFloat(weatherObj.days[startIdx + 1].cold?.temp || 0)) + "°C" : "--°C",
      't3-icon': weatherObj.days[startIdx + 1] ? WeatherProcessingService.getWeatherEmoji(weatherObj.days[startIdx + 1].cold.condition, true) : "",
      't3-feel': weatherObj.days[startIdx + 1] ? "Feels " + weatherObj.days[startIdx + 1].cold.feel : "Feels --°C",
      't3-wind': weatherObj.days[startIdx + 1] ? (weatherObj.days[startIdx + 1].cold?.wind || 0) + " km/h" : "--",
      't3-rain': weatherObj.days[startIdx + 1] ? (weatherObj.days[startIdx + 1].cold?.rain || 0) + "%" : "--",
      't3-hum': weatherObj.days[startIdx + 1] ? (weatherObj.days[startIdx + 1].cold?.humidity || 0) + "%" : "--",

      't4-temp': weatherObj.days[startIdx + 1] ? Math.round(parseFloat(weatherObj.days[startIdx + 1].peak?.temp || 0)) + "°C" : "--°C",
      't4-icon': weatherObj.days[startIdx + 1] ? WeatherProcessingService.getWeatherEmoji(weatherObj.days[startIdx + 1].peak.condition, false) : "",
      't4-feel': weatherObj.days[startIdx + 1] ? "Feels " + weatherObj.days[startIdx + 1].peak.feel : "Feels --°C",
      't4-wind': weatherObj.days[startIdx + 1] ? (weatherObj.days[startIdx + 1].peak?.wind || 0) + " km/h" : "--",
      't4-rain': weatherObj.days[startIdx + 1] ? (weatherObj.days[startIdx + 1].peak?.rain || 0) + "%" : "--",
      't4-hum': weatherObj.days[startIdx + 1] ? (weatherObj.days[startIdx + 1].peak?.humidity || 0) + "%" : "--"
    };

    const report = {
      briefing: { 
        score: { ...score, generalAdvice: this._getGeneralTripAdvice(score.value) }, 
        modeLabel, 
        location, 
        updateInfo, 
        lastUpdatedRaw: weatherObj.lastUpdatedRaw,
        severityColor: severityClass,
        activityIcon: actEmoji,
        currentWeather: {
          temp: check.temp,
          feel: check.feel,
          condition: check.condition || "Clear",
          icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight)
        },
        weatherCard: weatherCardData,
        moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase),
        isOvernight: duration === 'overnight',
        sections,
        sectionIcons: gridIcons,
        activity, duration, intensityIndicator, sleepMode,
        startDay: getMissionDayLabel(startIdx),
        crew: { userWeight, dogComing, dogWeight },
        sectionsConfig,
        navigationStepsHtml, // Add this
        deployedAt,
        missionTitle: answers?.journal?.title || null, // Pass journal title from client answers
        locationDetails // NEW: Add detailed location info
      }, // Uses APP_CONSTANTS
      gearLogistics: gearLogistics,
      snapshots,
      weather: weatherObj,
      pulseContentHtml: pulseContentHtml,
      timelineContentHtml: timelineContentHtml,
      visibilityContentHtml: visibilityContentHtml,
      gearLogicContentHtml: gearLogicContentHtml,
      envTacticsContentHtml: envTacticsContentHtml,
      packingStatus: {
        isComplete: isMissionPacked,
        percent: packingProgressPercent,
        packedCount: packedItemsCount,
        totalCount: totalItemsCount,
        readyIndicatorHtml: SituationReportView.renderTripReadyIndicator(isMissionPacked, environmentalTrendsBg)
      },
      celestialOutlookHtml: celestialOutlookContentHtml,
      adviceContentHtml: adviceContentHtml,
      essentialsContentHtml: essentialsContentHtml,
      extrasContentHtml: extrasContentHtml,
      envTrendsContentHtml: envTrendsContentHtml,
      equipmentLoadoutHtml: equipmentLoadoutHtml,
      nutritionSummaryHtml: nutritionSummaryHtml,
      forecastContentHtml: forecastContentHtml,
      environmentalTrendsBg: environmentalTrendsBg,
      briefingHtml: (
        `<div class="shuffle-bg-btn has-tooltip" onclick="globalShuffleBriefingBg(event)" title="New Background">` +
          `🎲<div class="custom-tooltip" style="width: 110px; right: 0; left: auto; transform: none;">New Background</div>` +
        `</div>` +
        TripDashboardComponent.renderBriefing({ 
          score: { ...score, generalAdvice: this._getGeneralTripAdvice(score.value) }, 
          modeLabel, location, updateInfo, severityColor: severityClass, activityIcon: actEmoji, 
          currentWeather: { temp: check.temp, condition: check.condition || "Clear", icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight) },
          moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase), isOvernight: duration === 'overnight', startDay: getMissionDayLabel(startIdx), 
          intensityIndicator, sleepMode, crew: { userWeight, dogComing, dogWeight }, sectionsConfig,
          deployedAt,
          navigationStepsHtml, // Also pass it here for the briefingHtml
          missionTitle: answers?.journal?.title || null,
          backgroundImage: environmentalTrendsBg
        }) +
        `<script>` +
          `if(typeof globalPrefillBriefingBackground === 'function') globalPrefillBriefingBackground('${activity.replace(/'/g, "\\'")}', ${level}, '${(check.condition || "").replace(/'/g, "\\'")}');` +
          `function globalSetMockScenario(s) { const el = document.getElementById('mock-scenario-select'); if(el) { el.value = s; if(typeof window.globalPlanMission === 'function') window.globalPlanMission(true); } }` +
          `window.globalSetMockScenario = globalSetMockScenario;` +
        `</script>`
      ),
      sectionsHtml: sectionsHtml,
      essentialsList: essentials,
      advice: adviceList,
      adviceHtml: `<div class="advice-container">${adviceList.map(a => SituationReportView.renderCard(a.text, a.type, a.title)).join("")}</div>`,
      weatherCard: weatherCardData,
      gearSummaryHtml: SituationReportView.renderGearLogisticsSummary(gearLogistics),
      journalTechNotes: (journalTechNotes.length > 5) ? journalTechNotes.trim() : "TRIP LOG: [DATA UNAVAILABLE]\nPlease refresh to regenerate trip notes.",
      primaryAstroEventSummary: primaryAstroEventSummary,
      actionButtonLabel: "START ADVENTURE",
      journalConfig: this._getJournalConfig(duration)
    };

    // Intermediate Data Cleanup: Prune raw weather data blocks before returning to save payload size.
    PayloadOptimizationService.optimize(report, startIdx);
    
    return report;
  },

  /* Internal Helpers */

  _prepareAstroData(weatherObj, startIdx, duration) {
    const day = weatherObj.days[startIdx];
    const events = (weatherObj.astroEvents || []).map(ev => ({
      ...ev,
      date: (ev.date instanceof Date) ? ev.date : new Date(ev.date)
    }));

    const primaryEvent = events.length > 0 ? events[0] : null;
    const primaryAstroEventSummary = primaryEvent ? primaryEvent.name : 'No special events.';

    const skyTimelineHtml = SkyTimelineUI.render(
      day.hourly || [],
      day.sunsetRaw,
      day.sunriseRaw,
      weatherObj.moonPhase,
      weatherObj.coord || { lat: 40.41, lon: -3.70 },
      events,
      WeatherProcessingService.getWeatherEmoji,
      duration,
      weatherObj.location
    );

    return { primaryEvent, primaryAstroEventSummary, skyTimelineHtml };
  },

  _getWeatherCheckSlot(weatherObj, startIdx) {
    const day = weatherObj.days[startIdx];
    return (startIdx === 0) ? weatherObj.current : day.start;
  },

  _scanHazards(weatherObj, check, startIdx, isHighIntensity) {
    const filteredSlots = weatherObj.missionSlots || [];
    const hazardsByDate = {};
    let maxWeatherSeverity = 0;
    let maxWeatherColor = "";
    let maxRain = 0;
    let maxWind = 0;

    filteredSlots.forEach(slot => {
      const sev = WeatherProcessingService.getWeatherSeverity(slot, isHighIntensity);
      const dateLabel = new Date(slot.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
      const time = new Date(slot.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

      const dMatch = weatherObj.days.find(d => Math.abs(d.dt - slot.dt) < 43200);
      const dateKey = dMatch ? dMatch.dateLabel : dateLabel;

      if (sev.severity > 0) {
        if (!hazardsByDate[dateKey]) hazardsByDate[dateKey] = [];
        hazardsByDate[dateKey].push({ time, sev });
        
        if (sev.severity > maxWeatherSeverity) {
          maxWeatherSeverity = sev.severity;
          maxWeatherColor = sev.color;
        }
      }

      maxRain = Math.max(maxRain, slot.rain || 0);
      maxWind = Math.max(maxWind, slot.wind || 0);
    });

    return { hazardsByDate, maxWeatherSeverity, maxWeatherColor, filteredSlots, maxRain, maxWind };
  },

  _getNightContext(weatherObj, check, startIdx, duration, cityInput) {
    const arrivalDay = weatherObj.days[startIdx];
    const todayAtLoc = weatherObj.days[0];
    const now = Math.floor(Date.now() / 1000);
    
    // Correctly determine if it is night RIGHT NOW at the location for the Pulse indicator
    const isCurrentlyNight = now < todayAtLoc.sunriseRaw || now > todayAtLoc.sunsetRaw;
    
    // nightMinutes should be calculated per-slot against the specific astronomical data of the slot's day.
    // This ensures multi-day or future trips don't incorrectly group daylight hours into "night".
    const nightSlots = (weatherObj.missionSlots || []).filter(s => {
      const sDay = weatherObj.days.find(d => Math.abs(d.dt - s.dt) < 43200) || arrivalDay;
      return s.dt < sDay.sunriseRaw || s.dt > sDay.sunsetRaw;
    });
    
    const isNightMission = nightSlots.length > 0;
    const nightMinutes = nightSlots.length * 60;
    
    const h = Math.floor(nightMinutes / 60);
    const m = Math.round(nightMinutes % 60);
    const nightDurationText = h > 0 ? `${h}h${m > 0 ? ` ${m}m` : ""}` : `${m} minutes`;

    const visibilityDetail = isNightMission 
      ? `Night activity detected (${nightDurationText}). Headlamp usage mandatory.` 
      : "High daylight clarity for the mission duration.";

    // NEW: Detailed location info for display
    const locationDetails = {
      name: cityInput || weatherObj.location,
      lat: weatherObj?.coord?.lat,
      lon: weatherObj?.coord?.lon,
      currentTemp: weatherObj?.current?.temp,
      currentCondition: weatherObj?.current?.condition,
      currentWeatherIcon: WeatherProcessingService.getWeatherEmoji(weatherObj?.current?.condition, isCurrentlyNight)
    };
    // Reflect the actual time the mission starts (Now vs future arrival window)
    const startTs = (startIdx === 0) ? (weatherObj.current.dt || now) : arrivalDay.dt;
    const missionStartTime = new Date(startTs * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

    return { isCurrentlyNight, isNightMission, nightMinutes, visibilityDetail, missionStartTime, locationDetails };
  },

  _prepareSectionsConfig(warningCount, tipCount, logicOverridden) {
    return [
      { id: 'intel', title: 'Tactical Intel', count: warningCount },
      { id: 'tips', title: 'Rocket Tips', count: tipCount },
      { id: 'logic', title: 'Smart Logic', active: logicOverridden }
    ];
  },

  _renderNavigationSteps(sectionsConfig) {
    return `<div class="trip-wizard-nav">` +
             `<div class="nav-step" onclick="globalSwitchMainTab('briefing')"><div class="nav-step-number">4</div><div class="nav-step-title">Briefing</div></div>` +
             `<div class="nav-step" onclick="globalSwitchMainTab('gear')"><div class="nav-step-number">5</div><div class="nav-step-title">Gear</div></div>` +
           `</div>`;
  },

  _prepareDateLabels(weatherObj, startIdx, durationHours, d1Info) {
    const labels = [];

    // Get unique dates from the mission slots
    const uniqueDates = [...new Set(weatherObj.missionSlots.map(s => 
      new Date(s.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' })
    ))];

    uniqueDates.forEach((dateKey, i) => {
      const dayData = weatherObj.days.find(d => d.dateLabel === dateKey);
      if (!dayData) return;

      labels.push({
        date: dayData.dateLabel,
        weekday: dayData.weekday,
        label: i === 0 ? d1Info.name : `Day ${i + 1}`,
        icon: i === 0 ? d1Info.icon : "⏭️"
      });
    });

    return labels;
  },

  _prepareGearLogisticsData(maxRain, maxWind, targetTemp, isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden) {
    const sleepTxt = isULloadout ? " (Ultralight)" : " (Comfort)";
    let clothing = "Standard layers"; //
    let clothingReason = "standard conditions"; //
    if (maxRain >= 40) { //
      clothing = "Rain shells"; //
      clothingReason = "heavy rain"; //
    } else if (targetTemp < 5) { //
      clothing = "Heavy insulation"; //
      clothingReason = "cold temperatures"; //
    }
    return { clothing, clothingReason, advice: terrainMsg || "No tactical adjustments.", minTemp: targetTemp, sleepTxt, gearRange, logicOverridden }; //
  },

  _getMissionArrivalText(weatherObj, startIdx) {
    return startIdx === 0 ? "Arriving Today" : `Arriving in ${startIdx}d`;
  },

  _calculateDaylightRemaining(weatherObj, startIdx, isCurrentlyNight, sunsetRaw, missionStartTime) {
    const now = Math.floor(Date.now() / 1000);
    if (isCurrentlyNight || now > sunsetRaw) return "0h 0m";
    const diff = sunsetRaw - now;
    return `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
  },

  _getPulseNextChangeText(weatherObj, isCurrentlyNight, startIdx, isHighIntensity) {
    return "Stable atmospheric conditions.";
  },

  _getHourlyDataForGraphs(weatherObj, startIdx, durationHours) {
    const startTime = (startIdx === 0) ? weatherObj.dt : (weatherObj.days[startIdx]?.dt || weatherObj.dt);
    const endTime = startTime + (durationHours * 3600);
    
    let combined = [];
    weatherObj.days.forEach(day => {
      if (day.hourly) {
        day.hourly.forEach(h => {
          if (h.dt >= startTime && h.dt <= endTime) {
            combined.push(h);
          }
        });
      }
    });
    return combined.length > 0 ? combined : (weatherObj.days[startIdx]?.hourly || []);
  },

  _generateGraphs(hourlyData) {
    return {
      temperatureGraphHtml: VisualizationService.generateTemperatureGraphSvg(hourlyData),
      rainGraphHtml: VisualizationService.generateRainGraphSvg(hourlyData),
      windGraphHtml: VisualizationService.generateWindGraphSvg(hourlyData)
    };
  },

  _getEnvironmentalTrendsBackgroundImage(weatherObj, check, duration, startIdx, isHighIntensity) {
    // Scan the entire mission window for significant weather to set a meaningful background
    const slots = weatherObj.missionSlots || [check];
    const conditions = slots.map(s => (s.condition || "").toLowerCase());
    
    if (conditions.some(c => c.includes("rain"))) return APP_URLS.ASSETS.WEATHER_RAIN;
    if (conditions.some(c => c.includes("cloud"))) return APP_URLS.ASSETS.WEATHER_CLOUDS;
    return APP_URLS.ASSETS.WEATHER_CLEAR;
  },

  _getSeverityClass(color, severity) {
    if (severity === 2) return "severe";
    if (severity === 1) return "caution";
    return "stable";
  },

  _getGeneralTripAdvice(score) {
    if (score >= 90) return "Excellent margin.";
    if (score >= 70) return "Good conditions.";
    return "Caution advised.";
  },

  _getJournalConfig(duration) {
    return { isOvernight: duration === 'overnight' };
  },

  _compileJournalNotes(location, dateLabels, activity, duration, score, targetTemp, gearRange, check, maxWind, maxRain, astro, totalList, nutrition, advice) {
    const date = dateLabels[0]?.date || "Unknown";
    const notes = [
      `TRIP LOG: ${activity.toUpperCase()}`,
      `LOCATION: ${location}`,
      `WINDOW: ${date} (${duration.toUpperCase()})`,
      `SAFETY SCORE: ${score.value}/100`,
      `---------------------------------`,
      `THERMAL: Target ${targetTemp}°C (Range: ${gearRange})`,
      `PEAK WIND: ${maxWind}km/h | PEAK RAIN: ${maxRain}%`,
      `CELESTIAL: ${astro}`,
      `---------------------------------`,
      `GEAR: ${totalList.length} items verified.`,
      `LOADOUT: ${nutrition.totalWater.toFixed(1)}L Water, ${nutrition.totalCals.toLocaleString()} kcal`,
      `ADVICE: ${advice || 'No tactical adjustments.'}`
    ];
    return notes.join('\n');
  }
};