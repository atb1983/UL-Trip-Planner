/**
 * SituationReportPresenter: Coordinates data between the Planner and the View.
 */
const SituationReportPresenter = {
  prepare(context) { // Line 5
    const { weatherObj, durationHours, weatherMode, activity, dogComing, startDate, cityInput, totalList, result, logicOverridden, score } = context;
    const startIdx = parseInt(startDate) || 0;

    // 1. Data Orchestration
    const astro = this._prepareAstroHelper(weatherObj, startIdx, durationHours, (weatherMode === 'mock'), context.missionWindow);
    const weather = this._prepareWeatherHelper(weatherObj, startIdx, activity, context.missionWindow);
    const ui = this._prepareUIHelper(weatherObj, startIdx, context);

    // 2. Night and Visibility Analysis
    const nightContext = this._getNightContext(weatherObj, weather.check, startIdx, durationHours, cityInput, context.missionWindow);
    const isLowVisibility = (weather.check.condition || "").toLowerCase().match(/fog|mist|haze/);

    // 3. Advice and Section Logic
    const adviceList = getTripAdvice({ 
      check: weather.check, weatherObj, isHighIntensity: weather.isHighIntensity, dogComing, durationHours, 
      isNight: nightContext.isNightMission, missionScore: score.value, startIdx, targetTemp: context.targetTemp, 
      hasHeadlamp: context.hasHeadlamp, activity, sleepMode: context.sleepMode, cityInput 
    });
    
    // Tactical Window Analysis for Recommendations
    const tzOffset = weatherObj.tzOffset || 0;
    const rec = this._findRecommendedSlots(weatherObj, startIdx, context.missionWindow.type, weather.isHighIntensity, tzOffset);
    if (rec.start) {
      const isSignificantlyLater = (rec.start.dt - (weather.check.dt || 0)) > 2700; // > 45 mins
      if (isSignificantlyLater) {
        const startTime = new Date(rec.start.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
        const t = Math.round(rec.start.temp);
        const w = rec.start.wind;
        const r = rec.start.rain;
        let factors = [];
        if (r < 15) factors.push("dry conditions");
        if (w < 15) factors.push("low wind");
        if (t >= 12 && t <= 26) factors.push("optimal temperatures");
        const reason = factors.length > 0 ? `This slot was selected for its <b>${factors.join(', ')}</b>.` : "This window provides the best balance of atmospheric conditions.";
        adviceList.push({
          text: `Tactical suggestion: Consider starting at <b>${startTime}</b>. ${reason}`,
          type: 'tip', title: '🚀 RECOMMENDED START', color: THEME.PALETTE.BLUE_MAIN, severity: 0, isForecast: false
        });
      }
    }

    if (rec.return) {
      const retTime = new Date(rec.return.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
      const r = rec.return.rain;
      const w = rec.return.wind;
      const t = Math.round(rec.return.temp);

      let factors = [];
      if (r < 15) factors.push("dry conditions");
      if (w < 15) factors.push("stable winds");
      if (t >= 12 && t <= 26) factors.push("mild temperatures");

      const reason = factors.length > 0 ? `This window was selected for its <b>${factors.join(', ')}</b>.` : "This time provides the best balance of conditions for finishing your trip.";

      adviceList.push({
        text: `Mission conclusion: Aim to return by <b>${retTime}</b>. ${reason}`,
        type: 'tip', title: '🏁 RECOMMENDED RETURN', color: THEME.PALETTE.PURPLE_SOFT, severity: 0, isForecast: false
      });
    }

    const tips = this._prepareTips(adviceList);
    const sectionsConfig = this._prepareSectionsConfig(adviceList.filter(a => a.type !== 'tip').length, tips.length, logicOverridden);

    // 4. Logistics and Weight Integrity
    const gearLogistics = this._prepareGearLogistics(weather, context, nightContext);
    this._synchronizeExtraItems(totalList, result);

    // 5. Environmental Projections
    const daylightInfo = (startIdx === 0) 
      ? this._calculateDaylightRemaining(weatherObj, startIdx, nightContext.isCurrentlyNight, weatherObj?.days?.[startIdx]?.sunsetRaw || weatherObj?.sunsetRaw || 0, nightContext.missionStartTime) 
      : this._calculateArrivalCountdown(context.missionWindow.start);

    const nextChangeText = this._getPulseNextChangeText(weatherObj, nightContext.isCurrentlyNight, startIdx, weather.isHighIntensity, weather.filteredSlots, score.generalAdvice, context.missionWindow);

    // 5.5 Inspiration selection: Suggest trips based on favorites or discovery history
    const inspirationLoc = this._selectInspirationLocation(context);

    // 6. Report Assembly
    const report = this._assembleReport({
      context, astro, weather, ui, nightContext, adviceList, tips, sectionsConfig, gearLogistics, isLowVisibility, daylightInfo, nextChangeText, inspirationLoc
    });

    // Intermediate Data Cleanup: Prune raw weather data blocks before returning to save payload size.
    if (typeof PayloadOptimizationService !== 'undefined') {
      PayloadOptimizationService.optimize(report, startIdx);
    }
    
    return report;
  },

  /* --- High-Level Orchestrators --- */

  _prepareAstroHelper(weatherObj, startIdx, durationHours, isMock, missionWindow) {
    return this._prepareAstroData(weatherObj, startIdx, durationHours, isMock, missionWindow);
  },

  _prepareWeatherHelper(weatherObj, startIdx, activity, missionWindow) {
    const slots = weatherObj.missionSlots || [];
    // Align the primary weather check with the first filtered slot of the mission window
    const check = (slots.length > 0) ? slots[0] : this._getWeatherCheckSlot(weatherObj, startIdx);

    // For Pitch Assistant: resolve the meteorological state at the point of setup (sunset)
    let pitchingCheck = check;
    if (missionWindow.type === 'overnight') {
      const day = weatherObj.days[startIdx];
      const sunsetTs = day.sunsetRaw;
      if (slots.length > 0) {
        pitchingCheck = slots.reduce((prev, curr) => 
          Math.abs(curr.dt - sunsetTs) < Math.abs(prev.dt - sunsetTs) ? curr : prev
        );
      }
    }

    const isHighIntensity = !!activity.toLowerCase().match(/run|cycling/);

    // Enrich primary weather check with intensity if rain is detected
    const checkSev = WeatherProcessingService.getWeatherSeverity(check, isHighIntensity); // Enrich primary weather check with intensity if rain is detected
    if (check.condition && check.condition.toLowerCase().includes('rain') && checkSev.rainIntensityLabel && checkSev.rainIntensityLabel !== "None") {
      check.condition = `${checkSev.rainIntensityLabel} Rain`;
    }

    const hazards = this._scanHazards(weatherObj, check, startIdx, isHighIntensity);
    return { check, pitchingCheck, isHighIntensity, ...hazards };
  },

  _prepareUIHelper(weatherObj, startIdx, context) {
    const firstDay = this._getDayLabelInfo(startIdx);
    const dateLabels = this._prepareDateLabels(weatherObj, startIdx, context.missionWindow.type, firstDay);
    const tripArrivalText = this._getTripArrivalText(weatherObj, startIdx);
    const intensityIndicator = this._getIntensityIndicator(context.activity);
    return { dateLabels, tripArrivalText, intensityIndicator, firstDay };
  },

  _prepareGearLogistics(weather, context, night) {
    const { maxRain, maxWind, filteredSlots, check } = weather;
    const { targetTemp, sleepMode, gearRange, logicOverridden, activity, weatherObj } = context;

    const isMuddy = (weatherObj && weatherObj.recentRain) || maxRain >= 40;
    const terrainMsg = isMuddy ? (activity.toLowerCase().includes("cycl") ? "Slippery tarmac & Muddy trails." : "Muddy trails.") : "";
    const isULloadout = sleepMode === SLEEP_MODE_ULTRALIGHT;

    const logistics = this._prepareGearLogisticsData(maxRain, maxWind, targetTemp, weather.isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden);
    
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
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

  _assembleReport({ context, astro, weather, ui, nightContext, adviceList, tips, sectionsConfig, gearLogistics, isLowVisibility, daylightInfo, nextChangeText }) {
    const { totalList, result, nutrition, isNewTrip, deployedAt, answers, ulTarget, weatherObj, score, startDate, weatherRefreshedOnUnlock } = context;
    const { activeEvents, primaryAstroEventSummary, primaryEvent, skyTimelineHtml } = astro;
    const { maxWeatherSeverity, filteredSlots, maxRain, isHighIntensity, maxWeatherColor, hazardsByDate } = weather;
    const { dateLabels, tripArrivalText, intensityIndicator, firstDay } = ui;
    const { locationDetails, isCurrentlyNight, missionStartTime, visibilityDetail, isNightMission } = nightContext;
    const startIdx = parseInt(startDate) || 0;
    const missionResult = result;
    const isMuddy = (weatherObj && weatherObj.recentRain) || maxRain >= 40;
    const warningCount = adviceList.filter(a => a.type !== 'tip').length;
    const tipCount = tips.length;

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

    const weightBreakdown = this._calculateWeightBreakdown(totalList);
    const journalTechNotes = this._compileJournalNotes(nightContext.locationDetails.name, ui.dateLabels, context.activity, context.missionWindow.durationLabel, score, context.targetTemp, context.gearRange, weather.check, weather.maxWind, weather.maxRain, astro.primaryAstroEventSummary, totalList, nutrition, gearLogistics.advice.replace('tactical', 'gear'));

    const adviceHtml = this._renderAdviceGroups(adviceList, tips);
    const lastUpdateTs = weatherObj.dt || 0;
    const isStale = (Math.floor(Date.now() / 1000) - lastUpdateTs) > 1800; // Stale if older than 30 mins
    const updateInfo = (isStale || context.weatherRefreshedOnUnlock)
      ? (context.weatherRefreshedOnUnlock ? `🔄 Forecast Refreshed • ${weatherObj.lastUpdated || ""}` : (weatherObj.lastUpdated || ""))
      : "";

    // Centralized Pulse Badge Generation: Merges Forecast and General alerts into a single UI representation
    const alertTitles = [...(context.forecastSummary?.titles || [])];
    const forecastCount = alertTitles.length;

    const snapshots = {
      insights: maxWeatherSeverity === 2 ? `🚨 ${forecastCount}` : (maxWeatherSeverity === 1 ? `⚠️ ${forecastCount}` : "STABLE"),
      health: `SCORE: ${score.value}/100`,
      camping: isMuddy ? "⚠️ MUDDY" : "STABLE",
      sky: activeEvents.length > 0 ? `✨ ${activeEvents.length}` : "",
      tips: warningCount > 0 ? `⚠️ ${warningCount}` : (tipCount > 0 ? `💡 ${tipCount}` : "STABLE")
    };

    const warningTitles = adviceList.filter(a => a.type !== 'tip').map(a => a.title);
    
    // Prepare badges data for the tactical summary
    const eventCount = activeEvents.length;

    const isCritical = context.forecastSummary?.isCritical;

    const alertIcon = isCritical ? '🚨' : '⚠️';
    const alertClass = isCritical ? 'badge-alert' : 'badge-warning';

    // Group alerts by type (e.g. COLD ALERT) and aggregate dates to keep tooltip clean when multiple days are stacked
    const groupedAlerts = {};
    alertTitles.forEach(t => {
      const dateMatch = t.match(/^(.*?)\s*\((\d{2}\/\d{2})\)$/);
      if (dateMatch) {
        const baseTitle = dateMatch[1].trim();
        const date = dateMatch[2];
        if (!groupedAlerts[baseTitle]) groupedAlerts[baseTitle] = [];
        groupedAlerts[baseTitle].push(date);
      } else {
        if (!groupedAlerts[t]) groupedAlerts[t] = [];
      }
    });

    const tooltipRows = Object.entries(groupedAlerts).map(([title, dates]) => 
      `• ${title}${dates.length > 0 ? ': ' + dates.join(', ') : ''}`
    );

    const alertTooltip = tooltipRows.length > 0 ? 
      `<div class="custom-tooltip" style="width: 200px; text-transform: none; font-weight: normal; letter-spacing: normal;"><b>Mission Alerts (${forecastCount}):</b><br>${tooltipRows.join('<br>')}</div>` : '';

    const alertBadgeHtml = forecastCount > 0 ? `<div class="summary-badge-pill ${alertClass} ${alertTooltip ? 'has-tooltip' : ''}" onclick="if(this.classList.contains('has-tooltip')) globalToggleCustomTooltip(event, this)">${alertIcon} ${forecastCount}${alertTooltip}</div>` : "";

    const eventTitles = activeEvents.length > 0 ? activeEvents.map(ev => `• ${ev.name}`).join('<br>') : 'Celestial Event';
    const eventBadgeHtml = eventCount > 0 ? `
      <div class="summary-badge-pill badge-event has-tooltip" onclick="globalToggleCustomTooltip(event, this)">
        ✨ ${eventCount}
        <div class="custom-tooltip" style="width: 180px; text-transform: none; font-weight: normal; letter-spacing: normal;"><b>Active Events (${eventCount}):</b><br>${eventTitles}</div>
      </div>` : "";

      const win = context.missionWindow;
      const missionTimeRange = `${new Date(win.start * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })} – ${new Date(win.end * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  
      const pulseContentHtml = SituationReportView.renderInsightContent(
        weatherObj.current, 
        nextChangeText, 
        nightContext.isCurrentlyNight, 
        daylightInfo, 
        (parseInt(context.startDate) || 0) > 0, 
        forecastCount, 
        alertTitles, 
        score, 
        { ...context.forecastSummary, startTs: context.missionWindow.start }, 
        missionTimeRange
      );

    // Prepare Dynamic Weather Briefing (Horizontal Grid)
    const weatherBriefingHtml = this._prepareWeatherBriefingGrid(weatherObj, context.durationHours, weather.check, nightContext.isCurrentlyNight, ui.dateLabels, weather.isHighIntensity, (parseInt(context.startDate) || 0), context.missionWindow, context.forecastAlerts);
    const solarRibbonHtml = SituationReportView.renderSolarRibbon(weatherObj);

    const timelineContentHtml = SituationReportView.renderTimelineContent(weather.hazardsByDate, ui.dateLabels, weatherObj, context.missionWindow.type, score, context.generalAlerts, nextChangeText, daylightInfo, context.missionWindow);
    
    // Conditional rendering: Only generate visibility HTML if there is a fog hazard or night activity
    const visibilityContentHtml = (isLowVisibility || nightContext.isNightMission) 
      ? SituationReportView.renderVisibilityContent({ icon: isLowVisibility ? "🌫️" : "🌙", title: isLowVisibility ? "VISIBILITY NOTICE" : (nightContext.isNightMission ? "NIGHT TRIP" : "VISIBILITY"), color: nightContext.isNightMission ? "#9b59b6" : "#a29bfe", detail: nightContext.visibilityDetail })
      : "";

    const gearLogicContentHtml = SituationReportView.renderGearPlanningContent(gearLogistics);
    const pitchAssistantContentHtml = SituationReportView.renderPitchAssistantContent(
      weatherObj.moonPhase, 
      weather.pitchingCheck.windDeg, 
      context.missionWindow.type === 'overnight', 
      weather.pitchingCheck.wind, 
      weather.pitchingCheck.temp, 
      weather.pitchingCheck.humidity, 
      new Date(weatherObj.dt * 1000).getUTCMonth(), 
      weatherObj.moonrise, 
      weatherObj.moonset, 
      weather.pitchingCheck.rain, 
      weatherObj.recentRain
    );
    
    const coords = (weatherObj.rawOpenWeatherMapData && weatherObj.rawOpenWeatherMapData.current) ? weatherObj.rawOpenWeatherMapData.current.coord : { lat: 40.41, lon: -3.70 };
    const celestialOutlookContentHtml = SituationReportView.renderCelestialOutlookContent(astro.primaryEvent, astro.skyTimelineHtml, coords);

  
    const adviceContentHtml = SituationReportView.renderAdviceSectionContent(adviceHtml, isNewTrip);
    const essentialsContentHtml = SituationReportView.renderEssentialsContent(essentials);
    const extrasContentHtml = SituationReportView.renderExtrasContent(result.clothing.extra, result.dog.extra, context.packedItems, totalList);
    const forecastContentHtml = this._prepareForecastTable(weatherObj, ui.dateLabels, weather.isHighIntensity, (parseInt(context.startDate) || 0), context.forecastAlerts, context.generalAlerts, nightContext.isCurrentlyNight);

    const environmentalTrendsBg = this._getEnvironmentalTrendsBackgroundImage(weatherObj, weather.check, context.missionWindow.type, (parseInt(context.startDate) || 0), weather.isHighIntensity);

    // 6. Environmental Trends Widget
    const envTrendsContentHtml = this._prepareTrendsWidget(weatherObj, (parseInt(context.startDate) || 0), context.durationHours, weather.maxRain, context.missionWindow); 

    const packedMap = PackingService.getPackedMap();
    const equipmentLoadoutHtml = SituationReportView.renderEquipmentLoadout(this._groupLoadout(totalList, packedMap), this._getLoadoutCategories());

    const totalItemsCount = totalList.length;
    const packedItemsCount = totalList.filter(item => item.isWorn || packedMap[item.name]).length;
    const isMissionPacked = totalItemsCount > 0 && packedItemsCount === totalItemsCount;
    const packingProgressPercent = totalItemsCount > 0 ? Math.round((packedItemsCount / totalItemsCount) * 100) : 0;

    const basePackWeight = totalList.filter(i => !i.isWorn).reduce((acc, i) => acc + (i.weight || 0), 0).toFixed(2);
    const nutritionSummaryHtml = SituationReportView.renderNutritionSummary(nutrition, basePackWeight, context.ulTarget || 5.0, weightBreakdown);
    const nutritionOverviewHtml = SituationReportView.renderNutritionOverview(nutrition, context.dogComing);

    // 3. Prepare Interactive Grid
    const defaultOrder = ['weather', 'insights', 'trends', 'pitch-assistant', 'sky', 'tips'];
    const { sections, gridIcons } = this._prepareInteractiveGrid(defaultOrder);
    const sectionsHtml = SituationReportView.renderGrid(sections, gridIcons);

    const severityClass = this._getSeverityClass(maxWeatherColor, maxWeatherSeverity, context.weatherMode === 'mock');
    const actEmoji = (context.activity.toLowerCase().includes('run') ? "🏃" : (context.activity.toLowerCase().includes('cycl') ? "🚴" : (context.activity.toLowerCase().includes('hike') ? "⛰️" : "🥾")));

    return {
      briefing: { 
        score: score, 
        modeLabel: context.weatherMode === 'mock' ? "Simulation" : "Live Outlook", 
        location: context.weatherMode === 'mock' ? "🧪 Mock City" : (context.cityInput || weatherObj.location), 
        updateInfo, 
        lastUpdatedRaw: weatherObj.lastUpdatedRaw,
        coords: coords,
        severityColor: severityClass,
        activityIcon: actEmoji,
        currentWeather: {
          temp: weather.check.temp,
          feel: weather.check.feel,
          condition: weather.check.condition || "Clear", 
          icon: globalGetWeatherEmoji(weather.check.condition, false, weather.check.temp),
          isNight: nightContext.isCurrentlyNight,
          daylightRemaining: daylightInfo,
          event: astro.activeEvents.length > 0 ? { 
            name: astro.activeEvents[0].name, 
            type: astro.activeEvents[0].type,
            date: astro.activeEvents[0].date,
            isHighIntensity: (astro.activeEvents[0].type === 'meteor' && (astro.activeEvents[0].zhr || 0) >= 60) || (astro.activeEvents[0].type === 'neo' && (astro.activeEvents[0].zhr || 0) >= 30)
          } : null,
          warningCount: adviceList.filter(a => a.type !== 'tip').length
        },
        weatherBriefingHtml: weatherBriefingHtml,
        solarRibbonHtml: solarRibbonHtml,
        moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase),
        isOvernight: context.duration === 'overnight',
        locationDetails: {
          ...nightContext.locationDetails,
          destTime: nightContext.destTime
        },
        missionStatus: {
          isLive: startIdx === 0,
          label: startIdx === 0 ? "ACTIVE" : "UPCOMING",
          startTs: context.missionWindow.start
        },
        sections,
        sectionIcons: gridIcons,
        activity: context.activity, duration: context.missionWindow.durationLabel, intensityIndicator: ui.intensityIndicator, sleepMode: context.sleepMode,
        startDay: ui.firstDay,
        group: { userWeight: context.userWeight, dogComing: context.dogComing, dogWeight: context.dogWeight },
        sectionsConfig,
        deployedAt,
        missionTitle: answers?.journal?.title || null, // Pass journal title from client answers
          locationDetails: nightContext.locationDetails, // NEW: Add detailed location info
          maxGeneralAlertSeverity: context.maxGeneralAlertSeverity,
          maxForecastAlertSeverity: context.maxForecastAlertSeverity,
          generalAlerts: context.generalAlerts, // Corrected from intel to context
          forecastAlerts: context.forecastAlerts, // Corrected from intel to context
          forecastSummary: context.forecastSummary,
          daySummary: context.forecastSummary.hasHazard ? (context.forecastSummary.hazardList || "").replace(/\n/g, '<br>') : 'Stable atmospheric conditions predicted for the mission window.',
          generalSummary: context.generalSummary,
          pulseBadges: { alerts: forecastCount, events: eventCount, alertHtml: alertBadgeHtml, eventHtml: eventBadgeHtml, alertTooltipHtml: alertTooltip }
      },
      sectionsHtml: sectionsHtml,
      gearLogistics: gearLogistics,
      snapshots,
      weather: weatherObj,
      pulseContentHtml: pulseContentHtml,
      timelineContentHtml: timelineContentHtml,
      visibilityContentHtml: visibilityContentHtml,
      gearLogicContentHtml: gearLogicContentHtml,
      pitchAssistantContentHtml: pitchAssistantContentHtml,
      forecastContentHtml: forecastContentHtml,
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
      astroInsightHtml: astro.activeEvents.length > 0 ? astro.activeEvents.map(ev => SituationReportView.renderAstroInsightSection(ev, coords)).join('') : "",
      envTrendsContentHtml: envTrendsContentHtml,
      equipmentLoadoutHtml: equipmentLoadoutHtml,
      nutritionSummaryHtml: nutritionSummaryHtml,
      nutritionOverviewHtml: nutritionOverviewHtml,
      environmentalTrendsBg: environmentalTrendsBg,     
      essentialsList: essentials,
      advice: adviceList,
      adviceHtml: `<div class="advice-container">${adviceList.map(a => SituationReportView.renderCard(a.text, a.type, a.title, a.color)).join("")}</div>`,
      weatherBriefingHtml: weatherBriefingHtml,
      solarRibbonHtml: solarRibbonHtml,
      gearSummaryHtml: SituationReportView.renderGearPlanningSummary(gearLogistics),
      journalTechNotes: (journalTechNotes.length > 5) ? journalTechNotes.trim() : "ADVENTURE LOG: [DATA UNAVAILABLE]\nPlease refresh to regenerate trip notes.",
      primaryAstroEventSummary: astro.primaryAstroEventSummary,
      actionButtonLabel: "START ADVENTURE",
      journalConfig: this._getJournalConfig(context.durationHours)
    };
  },

  /* Internal Service Logic (Broken down for SRP) */

  _prepareTips(adviceList) {
    const tips = adviceList.filter(a => a.type === 'tip');
    tips.sort(() => Math.random() - 0.5);
    return tips.slice(0, 5);
  },

  _getDayLabelInfo(startIdx) {
    const label = (startIdx === 0) ? "TODAY" : getTripDayLabel(startIdx).name;
    const icon = (startIdx === 0) ? "🗓️" : getTripDayLabel(startIdx).icon;
    return { name: label, icon: icon, color: getTripDayLabel(startIdx).color };
  },

  _getIntensityIndicator(activity) {
    const intensityMap = { 'walk': 1, 'hike': 2, 'run': 3, 'cycling': 3 };
    const act = activity.toLowerCase();
    const baseAct = act.includes('run') ? 'run' : (act.includes('cycl') ? 'cycling' : (act.includes('hike') ? 'hike' : 'walk'));
    const level = intensityMap[baseAct] || 1;

    // Map levels to technical theme colors
    const colors = {
      1: THEME.PALETTE.GREEN,  // Low Intensity
      2: THEME.PALETTE.ORANGE, // Medium Intensity
      3: THEME.PALETTE.RED     // High Intensity
    };
    const tintColor = colors[level] || THEME.PALETTE.GREEN;

    const activityIcon = act.includes('run') ? "🏃" : (act.includes('cycl') ? "🚴" : "🥾");
    // Return a single bolt with a drop-shadow glow to provide the requested tint
    return activityIcon + ` <span style="margin-left: 8px; color: ${tintColor}; filter: drop-shadow(0 0 8px ${tintColor}) brightness(1.3); font-weight: 900; font-size: 1.2em; display: inline-block; vertical-align: middle; transition: all 0.3s ease;">⚡</span>`;
  },

  _calculateWeightBreakdown(totalList) {
    const breakdownTotal = totalList.reduce((s, i) => s + (i.weight || 0), 0);
    const breakdownWorn = totalList.filter(i => i.isWorn).reduce((s, i) => s + (i.weight || 0), 0);
    const breakdownCons = totalList.filter(i => !i.isWorn && (i.isConsumable || i.consumable)).reduce((s, i) => s + (i.weight || 0), 0);
    const breakdownBase = totalList.filter(i => !i.isWorn && !(i.isConsumable || i.consumable)).reduce((s, i) => s + (i.weight || 0), 0);
    return { base: breakdownBase, cons: breakdownCons, worn: breakdownWorn, total: breakdownTotal };
  },

  _synchronizeExtraItems(totalList, result) {
    const repo = ServiceRegistry.getGearRepository();
    const masterGear = repo.getMasterGearValues(); 

    const addExtras = (extraStr, category) => {
      if (!extraStr || extraStr === "-") return;
      extraStr.split(" + ").forEach(name => {
        const cleanName = name.replace(/<[^>]*>?/gm, '').trim();
        const norm = CommonUtils.normalizeGearName(cleanName);
        if (!totalList.some(it => CommonUtils.normalizeGearName(it.name) === norm)) {
           const found = (masterGear || []).slice(1).find(r => r[0] && CommonUtils.normalizeGearName(r[0]) === norm);
           totalList.push({ name: cleanName, weight: found ? (parseFloat(found[1]) || 0) : 0, isRecommended: true, categoryType: category, isWorn: false });
        }
      });
    };
    addExtras(result.clothing.extra, 'clothing');
    addExtras(result.dog.extra, 'dog');
  },

  _buildWeatherTooltip(baseText, check, maxRain, targetTemp) {
    const temp = Math.round(check.temp || targetTemp || 0);
    return `${baseText}\n\nTemp: ${temp}°C (feels ${Math.round(check.feelsLike || temp)}°C)\nWind: ${Math.round(check.wind || 0)}km/h\nRain: ${Math.round(maxRain || 0)}%\nCondition: ${check.condition || "N/A"}`;
  },

  _renderAdviceGroups(adviceList, tips) {
    const typeOrder = ['warning', 'weather', 'dog', 'rural', 'nutrition', 'clothing', 'tip'];
    const nonTip = adviceList.filter(a => a.type !== 'tip');
    return typeOrder.map(type => {
      let items = (type === 'tip') ? tips : nonTip.filter(a => a.type === type).sort((a, b) => b.severity - a.severity);

      // Randomize and limit Regional Info (rural) to 3 items to prevent UI clutter while maintaining variety
      if (type === 'rural' && items.length > 3) {
        items = items.sort(() => 0.5 - Math.random()).slice(0, 3);
        // Re-sort by severity to ensure any priority alerts remain at the top of the shuffled subset
        items.sort((a, b) => b.severity - a.severity);
      }

      if (items.length === 0) return "";
      const rows = items.map(a => SituationReportView.renderAdviceRow(a.text, a.type, a.title, a.color, a.severity)).join("");
      return SituationReportView.renderAdviceGroup(type, rows);
    }).join("");
  },

  _getLoadoutCategories() {
    return [
      { id: 'clothing', label: '🧥 Clothing', color: THEME.PALETTE.ORANGE },
      { id: 'dog', label: '🐶 Canine Gear', color: THEME.PALETTE.PURPLE_MAIN },
      { id: 'sleep', label: '🛌 Sleep System', color: THEME.PALETTE.VIOLET },
      { id: 'nutrition', label: '🍎 Nutrition', color: THEME.PALETTE.GREEN },
      { id: 'safety', label: '🩹 Care & Safety', color: THEME.PALETTE.RED },
      { id: 'base', label: '⚙️ Base Gear', color: THEME.PALETTE.BLUE_MAIN },
      { id: 'other', label: '📦 Other', color: THEME.PALETTE.GRAY_SOFT }
    ];
  },

  /* Internal Helpers */

  _groupLoadout(totalList, packedMap) {
    const grouped = {};
    totalList.forEach(item => {
      if (!(item.isWorn || packedMap[item.name])) return;
      const cat = item.categoryType || 'other';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(item);
    });
    return grouped;
  },

  _prepareInteractiveGrid(order) {
    const config = {
      'weather': { html: `<div id="weather-card-placeholder"></div>`, icon: '🌤️' },
      'insights': { html: `<div id="insight-card-placeholder"></div>`, icon: '🛡️' },
      'trends': { html: `<div id="environmental-trends-card-placeholder"></div>`, icon: '📈' },
      'pitch-assistant': { html: `<div id="pitch-assistant-card-placeholder"></div>`, icon: '🏕️' },
      'sky': { html: `<div id="sky-timeline-card-placeholder"></div>`, icon: '🌌' },
      'tips': { html: `<div id="advice-tips-card-placeholder"></div>`, icon: '💡' },
      'inspiration': { html: `<div id="inspiration-card-placeholder"></div>`, icon: '🚀' }
    };
    const sections = [], gridIcons = [];
    order.forEach(key => {
      if (!config[key]) return;
      sections.push(config[key].html);
      gridIcons.push(config[key].icon);
    });
    return { sections, gridIcons };
  },

  _prepareAstroData(weatherObj, startIdx, durationHours, isMock = false, missionWindow = null) {
    const day = weatherObj.days[startIdx];
    const events = (weatherObj.astroEvents || []).map(ev => ({
      ...ev,
      date: (ev.date instanceof Date) ? ev.date : new Date(ev.date)
    }));

    const startTime = (startIdx === 0) ? (weatherObj.dt * 1000) : (day.dt * 1000);
    const endTime = startTime + (durationHours * 3600000);

    // Find all events occurring within the mission's precise temporal window
    const activeEvents = events.filter(ev => {
      const et = ev.date.getTime();
      return et >= startTime && et <= endTime;
    });
    
    // The "Primary" event for the UI headers and Journal should be one that actually happens during the mission
    const primaryEvent = activeEvents.length > 0 ? activeEvents[0] : null;

    let primaryAstroEventSummary = 'No special events.';
    if (primaryEvent) {
      const d = primaryEvent.date;
      const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
      primaryAstroEventSummary = primaryEvent.name + (hasTime ? ` @ ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}` : '');
    } else if (events.length > 0) {
      primaryAstroEventSummary = "No active events in mission window.";
    }

    const missionHourlyData = (weatherObj.missionSlots || []).map(slot => ({
      slot: slot,
      time: new Date(slot.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
      dt: slot.dt
    }));

    const skyTimelineHtml = SkyTimelineUI.render(
      missionHourlyData, // Pass the correctly formatted mission hourly data
      day.sunsetRaw,
      day.sunriseRaw,
      weatherObj.moonPhase,
      weatherObj.coord || { lat: 40.41, lon: -3.70 },
      events,
      globalGetWeatherEmoji,
      durationHours,
      weatherObj.location,
      isMock,
      missionWindow
    );

    return { primaryEvent, activeEvents, primaryAstroEventSummary, skyTimelineHtml };
  },

  _getWeatherCheckSlot(weatherObj, startIdx) { // No change here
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

      // Enrich slot condition with intensity if it's rain
      if (slot.condition && slot.condition.toLowerCase().includes('rain') && sev.rainIntensityLabel && sev.rainIntensityLabel !== "None") {
        slot.condition = `${sev.rainIntensityLabel} Rain`;
      }

      const dateLabel = new Date(slot.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });
      const time = new Date(slot.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

      const dMatch = weatherObj.days.find(d => Math.abs(d.dt - slot.dt) < 43200);
      const dateKey = dMatch ? dMatch.dateLabel : dateLabel; // Uses APP_CONSTANTS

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

  _getNightContext(weatherObj, check, startIdx, duration, cityInput, missionWindow) {
    const arrivalDay = weatherObj.days[startIdx];
    const todayAtLoc = weatherObj.days[0];
    const now = Math.floor(Date.now() / 1000);
    
    // Correctly determine if it is night RIGHT NOW at the location for the Indicator
    const isCurrentlyNight = now < todayAtLoc.sunriseRaw || now > todayAtLoc.sunsetRaw;
    
    // SINGLE SOURCE OF TRUTH: Utilize MissionWindowService for night activity calculation
    const nightContext = MissionWindowService.getNightActivityBreakdown(weatherObj.missionSlots, weatherObj.days, missionWindow);

    // NEW: Detailed location info for display
    const locationDetails = {
      name: cityInput || weatherObj.location,
      lat: weatherObj?.coord?.lat,
      lon: weatherObj?.coord?.lon,
      currentTemp: weatherObj?.current?.temp,
      currentCondition: weatherObj?.current?.condition,
      currentWeatherIcon: globalGetWeatherEmoji(weatherObj?.current?.condition, isCurrentlyNight)
    };
    
     const enrichedMeta = globalEnrichLocationMetadata(locationDetails.name);
      Object.assign(locationDetails, enrichedMeta); // Merge enriched data

    // Calculate Destination Current Time for meaningful metadata
    const tzOffset = weatherObj.rawOpenWeatherMapData?.timezone_offset || weatherObj.rawOpenWeatherMapData?.timezone || 0;
    const localNow = new Date((Date.now() + (tzOffset * 1000)));
    const destTime = localNow.getUTCHours().toString().padStart(2,'0') + ":" + localNow.getUTCMinutes().toString().padStart(2,'0');

    // Reflect the actual time the mission starts (Now vs future arrival window)
    const startTs = (startIdx === 0) ? (weatherObj.current.dt || now) : arrivalDay.dt;
    const missionStartTime = new Date(startTs * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

    return { ...nightContext, isCurrentlyNight, missionStartTime, locationDetails, destTime };
  },

  _prepareSectionsConfig(warningCount, tipCount, logicOverridden) {
    return [
      { id: 'intel', title: 'Safety Alerts', count: warningCount },
      { id: 'tips', title: 'Pro Tips', count: tipCount },
      { id: 'logic', title: 'Gear Planning', active: logicOverridden }
    ];
  },

  _prepareDateLabels(weatherObj, startIdx, duration, d1Info) {
    const labels = [];

    // Determine the logical day limit based on mission duration.
    // Quick and Day trips focus on a single calendar day; Overnight covers two.
    let dayLimit = 1;
    if (duration === 'overnight') dayLimit = 2;
    else if (duration === 'manual' || !['quick', 'day'].includes(duration)) dayLimit = 3;

    const daysToLabel = weatherObj.days.slice(startIdx, startIdx + dayLimit);

    daysToLabel.forEach((dayData, i) => {
      if (!dayData) return;
      const dateKey = dayData.dateLabel;

      let labelName = `Day ${i + 1}`;
      let labelIcon = "🗓️";
      if (startIdx === 0) { // Only apply "NOW", "TOMORROW", "DAY AFTER" if the trip starts today
        if (i === 0) { labelName = "TODAY"; labelIcon = "🗓️"; }
        else if (i === 1) { labelName = "TOMORROW"; labelIcon = "⏭️"; }
        else if (i === 2) { labelName = "DAY AFTER"; labelIcon = "📅"; }
      }
      labels.push({
        date: dayData.dateLabel, weekday: dayData.weekday, label: labelName, icon: labelIcon
      });
    });

    return labels;
  },

  _prepareGearLogisticsData(maxRain, maxWind, targetTemp, isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden) {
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

  _getTripArrivalText(weatherObj, startIdx) {
    return startIdx === 0 ? "IN PROGRESS" : `Upcoming Adventure`;
  },

  _calculateArrivalCountdown(startTs) {
    const now = Math.floor(Date.now() / 1000);
    const diff = startTs - now;
    if (diff <= 0) return "Starting now";
    const days = Math.floor(diff / 86400);
    const hours = Math.floor((diff % 86400) / 3600);
    let parts = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0 || days === 0) parts.push(`${hours}h`);
    return `Starts in ${parts.join(' ')}`;
  },

  _calculateDaylightRemaining(weatherObj, startIdx, isCurrentlyNight, sunsetRaw, missionStartTime) {
    const now = Math.floor(Date.now() / 1000);
    const d0 = weatherObj.days[0];

    if (isCurrentlyNight) {
      let nextSunrise = d0.sunriseRaw;
      if (now > d0.sunsetRaw) nextSunrise += 86400; 
      const diff = Math.max(0, nextSunrise - now);
      return `NIGHTLIGHT REMAINING: ${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
    }

    if (now > sunsetRaw) return "DAYLIGHT: 0h 0m";
    const diff = Math.max(0, sunsetRaw - now);
    return `DAYLIGHT REMAINING: ${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
  },

  _getPulseNextChangeText(weatherObj, isCurrentlyNight, startIdx, isHighIntensity, filteredSlots = [], generalAdvice = "", missionWindow = null) {
    const slots = filteredSlots.length > 0 ? filteredSlots : (weatherObj.missionSlots || []);

    const baseStatus = generalAdvice ? `<span style="font-weight: 800; text-transform: uppercase;">${generalAdvice}</span> ` : "";
    if (slots.length < 2) return baseStatus + "Stable atmospheric conditions.";

    const now = slots[0];
    const next = slots[1];

    if (!now || !next) return "Stable atmospheric conditions.";

    const rDiff = (next.rain || 0) - (now.rain || 0);
    const wDiff = (next.wind || 0) - (now.wind || 0);
    const tDiff = parseInt(next.temp) - parseInt(now.temp);
    const nextTime = new Date(next.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

    const changes = [];
    if (next.rain >= 40 && (now.rain || 0) < 20) {
      changes.push(`<span style="color:#3498db; font-weight:bold;">Incoming rain window</span> detected.`);
    } else if (rDiff > 20) { // No change here
      changes.push(`Probability of precipitation rising.`);
    }

    if (wDiff >= 15) {
      changes.push(`Wind velocity increasing to <span style="color:#f1c40f; font-weight:bold;">${next.wind}km/h</span>.`);
    }

    if (tDiff <= -4) {
      changes.push(`Significant cooling trend imminent (<span style="color:#3498db; font-weight:bold;">${next.temp}°C</span>).`);
    } else if (tDiff >= 4) {
      changes.push(`Temperature front rising towards <span style="color:#e67e22; font-weight:bold;">${next.temp}°C</span>.`);
    }

    if (changes.length > 0) return baseStatus + changes.join(" ") + ` (@ ${nextTime})`;

    // Check for extreme peaks in the first day window
    const day = weatherObj.days[startIdx];
    if (day && missionWindow) {
      const isPeakInWindow = day.peak.dt >= missionWindow.start && day.peak.dt <= missionWindow.end;
      const isColdInWindow = day.cold.dt >= missionWindow.start && day.cold.dt <= missionWindow.end;

      if (isPeakInWindow && parseInt(day.peak.temp) >= 30) return baseStatus + `🥵 <span style="color:${THEME.SEMANTIC.WARNING}; font-weight:bold;">High thermal window detected</span> (Peak: ${day.peak.feel} @ ${day.peakTime}). Next hour stable.`;
      if (isColdInWindow && parseInt(day.cold.temp) <= 0) return baseStatus + `🥶 <span style="color:${THEME.SEMANTIC.INFO}; font-weight:bold;">Freezing window detected</span> (Low: ${day.cold.feel} @ ${day.coldTime}). Next hour stable.`;
    }

    return baseStatus + "Stable atmospheric conditions.";
  },

  _getHourlyDataForGraphs(weatherObj, startIdx, durationHours) {
    // SINGLE SOURCE OF TRUTH: Use missionSlots directly
    const slots = weatherObj.missionSlots || [];
    return slots.map(s => ({
        slot: s,
        dt: s.dt,
        time: new Date(s.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    }));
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

  _getSeverityClass(color, severity, isMock = false) {
    if (isMock) return "simulation";
    if (severity === 2) return "severe";
    if (severity === 1) return "caution";
    return "stable";
  },

  /**
   * Dynamically constructs the horizontal weather briefing columns.
   */
  _prepareWeatherBriefingGrid(weatherObj, durationHours, check, isCurrentlyNight, dateLabels, isHighIntensity, startIdx, missionWindow, forecastAlerts) {
    console.log(`> [PRESENTER] _prepareWeatherBriefingGrid Start. Duration: ${durationHours}h, isNight: ${isCurrentlyNight}, startIdx: ${startIdx}`);
    const weatherCols = [];
    
    // Prepare alerts context for tooltips
    const alertsWithSlots = [...(forecastAlerts || [])];
    alertsWithSlots.slots = weatherObj.missionSlots || [];
    
    // 1. Entry Column (NOW if starting today, START if starting in the future)
    const entryLabel = startIdx === 0 ? "NOW" : "START";
    // Resolve the specific local time for the entry point
    const entryTime = startIdx === 0 
      ? weatherObj.lastUpdated 
      : new Date(MissionWindowService.getAnchorTimestamp(missionWindow, weatherObj.days[startIdx]?.dt) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

    const dayForEntry = weatherObj.days.find(d => d.dateLabel === dateLabels[0]?.date) || weatherObj.days[startIdx];
    const fSumEntry = WarningService.summarizeDayHazards(dayForEntry, alertsWithSlots, isHighIntensity);

    weatherCols.push({
      label: entryLabel, date: dateLabels[0]?.date || "??",
      time: entryTime ? "@" + entryTime : "",
      dt: check.dt,
      tzOffset: weatherObj.tzOffset || 0,
      condition: check.condition,
      icon: globalGetWeatherEmoji(check.condition, false, check.temp),
      isNight: isCurrentlyNight,
      temp: Math.round(parseFloat(check.temp || 0)) + "°C",
      feel: "Feels " + (check.feel || (Math.round(check.temp) + "°C")),
      wind: (check.wind || 0) + " km/h", windDeg: check.windDeg || 0, rain: (check.rain || 0) + "%", hum: (check.humidity || 0) + "%",
      dayContext: dayForEntry,
      forecastSummary: fSumEntry
    });
    console.log(`> [PRESENTER] Added NOW column: ${weatherCols[0].temp} (${weatherCols[0].icon})`);

    // 2. Recommended Tactical Slots (Now enabled for Today as well)
    const rec = this._findRecommendedSlots(weatherObj, startIdx, missionWindow.type, isHighIntensity, weatherObj.tzOffset || 0);

    if (rec.start) {
      // Only add REC. START if it occurs after the current/selected start time
      const isSignificantlyLater = (rec.start.dt - (check.dt || 0)) > 2700; // > 45 mins

      if (isSignificantlyLater) {
        const startSev = WeatherProcessingService.getWeatherSeverity(rec.start, isHighIntensity);

        const dayAtStart = weatherObj.days.find(d => Math.abs(d.dt - rec.start.dt) < 43200) || dayForEntry;
        const fSumStart = WarningService.summarizeDayHazards(dayAtStart, alertsWithSlots, isHighIntensity);

        const startTime = new Date(rec.start.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
        const recStartDate = new Date(rec.start.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });

        weatherCols.push({
          label: "REC. START", date: recStartDate,
          time: "@" + startTime,
          dt: rec.start.dt,
          condition: rec.start.condition,
          icon: globalGetWeatherEmoji(rec.start.condition, false, rec.start.temp),
          isNight: false,
          temp: Math.round(parseFloat(rec.start.temp || 0)) + "°C",
          feel: "Feels " + (rec.start.feel || (Math.round(rec.start.temp) + "°C")),
          wind: (rec.start.wind || 0) + " km/h", windDeg: rec.start.windDeg || 0, rain: (rec.start.rain || 0) + "%", hum: (rec.start.humidity || 0) + "%",
          dayContext: dayAtStart,
          forecastSummary: fSumStart,
          severity: startSev.severity, hazard: ""
        });
      }
    }

    if (rec.return) {
      // Check if this rec return is already represented by a RETURN slot (for quick missions) or daily MAX/MIN
      const isDupe = weatherCols.some(col => Math.abs((col.dt || 0) - rec.return.dt) < 1800);

      if (!isDupe) {
        const retSev = WeatherProcessingService.getWeatherSeverity(rec.return, isHighIntensity);
        const retTime = new Date(rec.return.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
        
        // Calculate isNight for the return slot based on its specific timestamp
        const dayAtRet = weatherObj.days.find(d => Math.abs(d.dt - rec.return.dt) < 43200) || weatherObj.days[startIdx];
        const fSumRet = WarningService.summarizeDayHazards(dayAtRet, alertsWithSlots, isHighIntensity);

        const isRetNight = rec.return.dt < (dayAtRet?.sunriseRaw || 0) || rec.return.dt > (dayAtRet?.sunsetRaw || 0);
        const recRetDate = new Date(rec.return.dt * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' });

        weatherCols.push({
          label: "REC. RETURN", date: recRetDate,
          time: "@" + retTime,
          dt: rec.return.dt,
          condition: rec.return.condition,
          icon: globalGetWeatherEmoji(rec.return.condition, false, rec.return.temp),
          isNight: isRetNight,
          temp: Math.round(parseFloat(rec.return.temp || 0)) + "°C",
          feel: "Feels " + (rec.return.feel || (Math.round(rec.return.temp) + "°C")),
          wind: (rec.return.wind || 0) + " km/h", windDeg: rec.return.windDeg || 0, rain: (rec.return.rain || 0) + "%", hum: (rec.return.humidity || 0) + "%",
          dayContext: dayAtRet,
          forecastSummary: fSumRet,
          severity: retSev.severity, hazard: ""
        });
      }
    }

    // 3. Mission Context (Return conditions vs Daily Extremes)
    if (durationHours <= 6) {
      console.log(`> [PRESENTER] Quick mission detected (<= 6h). Checking for distinct RETURN slot...`);
      const lastSlot = weatherObj.missionSlots[weatherObj.missionSlots.length - 1];
      if (lastSlot && lastSlot.dt !== check.dt) {
        const retSev = WeatherProcessingService.getWeatherSeverity(lastSlot, isHighIntensity);

        if (lastSlot.condition && lastSlot.condition.toLowerCase().includes('rain') && retSev.rainIntensityLabel && retSev.rainIntensityLabel !== "None") {
          lastSlot.condition = `${retSev.rainIntensityLabel} Rain`;
        }

        const returnTime = new Date(lastSlot.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
        const sDay = weatherObj.days.find(d => Math.abs(d.dt - lastSlot.dt) < 43200) || weatherObj.days[startIdx];
        const fSumRet = WarningService.summarizeDayHazards(sDay, alertsWithSlots, isHighIntensity);
        const isReturnNight = lastSlot.dt < sDay.sunriseRaw || lastSlot.dt > sDay.sunsetRaw;

        const returnCol = {
          label: "RETURN", date: dateLabels[0]?.date || "??",
          time: "@" + returnTime,
          dt: lastSlot.dt,
          condition: lastSlot.condition,
          icon: globalGetWeatherEmoji(lastSlot.condition, false, lastSlot.temp),
          isNight: isReturnNight,
          temp: Math.round(parseFloat(lastSlot.temp || 0)) + "°C",
          feel: "Feels " + (lastSlot.feel || (Math.round(lastSlot.temp) + "°C")),
          wind: (lastSlot.wind || 0) + " km/h", windDeg: lastSlot.windDeg || 0, rain: (lastSlot.rain || 0) + "%", hum: (lastSlot.humidity || 0) + "%",
          dayContext: sDay,
          forecastSummary: fSumRet,
          severity: retSev.severity, hazard: "" // Removed hazard from briefing grid
        };
        weatherCols.push(returnCol);
      }
    } else {
      console.log(`> [PRESENTER] Standard/Long mission detected (> 6h). Processing ${dateLabels.length} date labels.`);
      dateLabels.forEach((dLabel, i) => {
        const day = weatherObj.days.find(d => d.dateLabel === dLabel.date);
        if (!day) return;

        // Use "TODAY" for the first day's MIN/MAX to avoid "NOW MIN/MAX" confusion
        const dayName = (dLabel.label === "NOW" ? "TODAY" : dLabel.label).toUpperCase();
        const pSev = WeatherProcessingService.getWeatherSeverity(day.peak, isHighIntensity);

        const fSum = WarningService.summarizeDayHazards(day, alertsWithSlots, isHighIntensity);

        if (day.peak.condition && day.peak.condition.toLowerCase().includes('rain') && pSev.rainIntensityLabel && pSev.rainIntensityLabel !== "None") {
          day.peak.condition = `${pSev.rainIntensityLabel} Rain`;
        }

        const maxCol = {
          label: `${dayName} MAX`, date: dLabel.date,
          time: "@" + day.peakTime,
          dt: day.peak.dt,
          condition: day.peak.condition,
          icon: globalGetWeatherEmoji(day.peak.condition, false, day.peak.temp),
          isNight: false,
          temp: Math.round(parseFloat(day.peak?.temp || 0)) + "°C",
          feel: "Feels " + day.peak.feel,
          wind: day.peak.wind + " km/h", windDeg: day.peak.windDeg || 0, rain: day.peak.rain + "%", hum: day.peak.humidity + "%",
          dayContext: day,
          forecastSummary: fSum,
          severity: pSev.severity, hazard: "" // Removed hazard from briefing grid
        };
        weatherCols.push(maxCol);

        const cSev = WeatherProcessingService.getWeatherSeverity(day.cold, isHighIntensity);

        if (day.cold.condition && day.cold.condition.toLowerCase().includes('rain') && cSev.rainIntensityLabel && cSev.rainIntensityLabel !== "None") {
          day.cold.condition = `${cSev.rainIntensityLabel} Rain`;
        }

        const minCol = {
          label: `${dayName} MIN`, date: dLabel.date,
          time: "@" + day.coldTime,
          dt: day.cold.dt,
          condition: day.cold.condition,
          icon: globalGetWeatherEmoji(day.cold.condition, false, day.cold.temp),
          isNight: true,
          temp: Math.round(parseFloat(day.cold?.temp || 0)) + "°C",
          feel: "Feels " + day.cold.feel,
          wind: day.cold.wind + " km/h", windDeg: day.cold.windDeg || 0, rain: day.cold.rain + "%", hum: day.cold.humidity + "%",
          dayContext: day,
          forecastSummary: fSum,
          severity: cSev.severity, hazard: "" // Removed hazard from briefing grid
        };
        weatherCols.push(minCol);
      });
    }
    console.log(`> [PRESENTER] Weather Briefing Mapping complete. Total columns: ${weatherCols.length}`);
    
    // Robust Sorting: Handle potential missing dt values by treating them as 'Now' 
    const sortBase = weatherObj.dt || Math.floor(Date.now() / 1000);
    weatherCols.sort((a, b) => {
      return (a.dt || sortBase) - (b.dt || sortBase);
    });
    return SituationReportView.renderWeatherBriefingGrid(weatherCols);
  },

  _prepareForecastTable(weatherObj, dateLabels, isHighIntensity, startIdx, forecastAlerts, generalAlerts, isCurrentlyNight = false) {
    const activeDates = dateLabels.map(l => l.date);

    // Pass the slots into the summarizer so it can scope alerts to the specific day's window
    const alertsWithSlots = [...forecastAlerts];
    alertsWithSlots.slots = weatherObj.missionSlots;

    const filteredDays = (weatherObj.days || []).filter(d => activeDates.includes(d.dateLabel)).map((day, dIdx) => {
      const dayHazards = WarningService.summarizeDayHazards(day, alertsWithSlots, isHighIntensity);
      return {
        ...day,
        badgeLabel: (dIdx === 0 && startIdx === 0) ? "TODAY" : null,
        forecastSummary: dayHazards,
        daySummary: dayHazards.hasHazard ? (dayHazards.hazardList || "").replace(/\n/g, '<br>') : 'Stable atmospheric conditions predicted for this window.',
        peak: { ...day.peak }
      };
    });
    console.log(`> [PRESENTER] Forecast Table: Rendering ${filteredDays.length} rows for dates: [${activeDates.join(', ')}]`);
    return SituationReportView.renderForecastContent(filteredDays, isCurrentlyNight);
  },

  _prepareTrendsWidget(weatherObj, startIdx, durationHours, maxRain, missionWindow) {
    const hourlyDataForGraphs = this._getHourlyDataForGraphs(weatherObj, startIdx, durationHours);
    const { temperatureGraphHtml, rainGraphHtml, windGraphHtml } = this._generateGraphs(hourlyDataForGraphs, missionWindow);
    
    const trendsSummaries = {
      temp: hourlyDataForGraphs.length ? {
        max: Math.max(...hourlyDataForGraphs.map(h => h.slot.temp)),
        min: Math.min(...hourlyDataForGraphs.map(h => h.slot.temp))
      } : null,
      rain: hourlyDataForGraphs.length ? Math.max(...hourlyDataForGraphs.map(h => h.slot.rain)) : 0,
      wind: hourlyDataForGraphs.length ? Math.max(...hourlyDataForGraphs.map(h => h.slot.wind)) : 0
    };
    return SituationReportView.renderEnvironmentalTrendsContent(temperatureGraphHtml, rainGraphHtml, windGraphHtml, trendsSummaries, maxRain >= 80);
  },

  _getJournalConfig(durationHours) {
    return { isOvernight: durationHours >= 18 };
  },

  _compileJournalNotes(location, dateLabels, activity, duration, score, targetTemp, gearRange, check, maxWind, maxRain, astro, totalList, nutrition, advice) {
    const date = dateLabels[0]?.date || "Unknown";
    const notes = [
      `TRIP LOG: ${(activity || "ADVENTURE").toUpperCase()}`,
      `LOCATION: ${location}`,
      `WINDOW: ${date} (${(duration || "N/A").toUpperCase()})`,
      `SAFETY SCORE: ${score.value}/100`,
      `---------------------------------`,
      `THERMAL: Target ${targetTemp}°C (Range: ${gearRange})`,
      `PEAK WIND: ${maxWind}km/h | PEAK RAIN: ${maxRain}%`,
      `CELESTIAL: ${astro}`,
      `---------------------------------`,
      `GEAR: ${totalList.length} items verified.`,
      `LOADOUT: ${nutrition.totalWater.toFixed(1)}L Water, ${nutrition.totalCals.toLocaleString()} kcal`,
      `ADVICE: ${advice || 'Standard planning.'}`
    ];
    return notes.join('\n');
  },

  /**
   * Logic to select a suggested location for the inspiration feature.
   */
  _selectInspirationLocation(context = {}) {
    const { cityInput, weatherObj } = context || {};
    try {
      const favorites = getFavoritePlaces();
      const currentLocName = (cityInput || weatherObj?.location || "").toLowerCase();
      const candidates = (favorites || []).filter(f => (f.name || "").toLowerCase() !== currentLocName);
      
      if (candidates.length > 0) {
        return candidates[Math.floor(Math.random() * candidates.length)];
      }

      const recents = SessionService.getRecentLocations();
      const recentCandidates = (recents || []).filter(r => (r.name || "").toLowerCase() !== currentLocName);
      if (recentCandidates.length > 0) {
        const pick = recentCandidates[Math.floor(Math.random() * recentCandidates.length)];
        return { ...pick, ...globalEnrichLocationMetadata(pick.name) };
      }

      // Fallback: Iconic hand-picked destinations for new users
      const fallbacks = [
        { name: "Chamonix, FR", details: "The heart of the French Alps. Iconic trails and high-alpine views.", img: "https://images.unsplash.com/photo-1535443274868-756b0f070b6e?w=600", lat: 45.9237, lon: 6.8694 },
        { name: "Yosemite, US", details: "Vast wilderness and granite monoliths. A must-do for any hiker.", img: "https://images.unsplash.com/photo-1533094689290-30a24b1e4524?w=600", lat: 37.8651, lon: -119.5383 },
        { name: "Dolomites, IT", details: "Sharp limestone peaks and perfect alpine meadows.", img: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=600", lat: 46.41, lon: 11.84 }
      ];
      return fallbacks[Math.floor(Math.random() * fallbacks.length)];
    } catch (e) {
      console.warn("> [PRESENTER] Inspiration selection failed:", e.message);
    }
    return null;
  },

  /**
   * Analyzes weather data to suggest optimal windows for mission start and return.
   * Prioritizes dry windows and moderate thermal comfort.
   */
  _findRecommendedSlots(weatherObj, startIdx, durationType, isHighIntensity, tzOffset = 0) {
    const day = weatherObj.days[startIdx];
    if (!day) return { start: null, return: null };

    // Use the full hourly forecast for that day to find the best window
    const daySlots = (day.hourly || []).map(h => ({ ...h.slot, dt: h.dt }));
    if (daySlots.length === 0) return { start: null, return: null };

    const scoreSlot = (s) => {
      let score = 100;
      score -= (s.rain || 0) * 1.5; // High priority for dry windows
      score -= (s.wind || 0) * 0.4;
      const t = parseInt(s.temp);
      // Comfort penalty: penalize temperatures outside the 12°C - 26°C range
      if (t < 12) score -= (12 - t) * 4;
      if (t > 26) score -= (t - 26) * 4;
      return score;
    };

    const getLocalHour = (dt) => {
      // Use UTC methods adjusted by offset to get accurate local destination hour
      const d = new Date((dt + tzOffset) * 1000);
      return d.getUTCHours();
    };

    // Find Recommended Start: Best window between sunrise (or now) and late afternoon
    const anchorNow = Math.floor(Date.now() / 1000);
    // Ensure the floor is the actual clock time to prevent recommending past slots from a cached weather object
    const earliestAllowed = (startIdx === 0) ? Math.max(weatherObj.dt || 0, anchorNow) : day.sunriseRaw;

    // Candidates for start: post-sunrise (or post-now) and generally before evening
    const startCandidates = daySlots.filter(s => s.dt >= earliestAllowed && getLocalHour(s.dt) <= 16);
    
    const bestStart = (startCandidates.length > 0) 
      ? startCandidates.reduce((prev, curr) => scoreSlot(curr) > scoreSlot(prev) ? curr : prev)
      : (startIdx > 0 ? daySlots.find(s => s.dt >= day.sunriseRaw) : null); // Fallback for future starts

    let bestReturn = null;
    if (bestStart) {
      if (durationType === 'quick') {
        // Quick trip: target a 3-5 hour duration window
        const targetEnd = bestStart.dt + (4 * 3600);
        const returnCandidates = daySlots.filter(s => s.dt >= targetEnd && s.dt <= targetEnd + (3 * 3600));
        if (returnCandidates.length > 0) {
          bestReturn = returnCandidates.reduce((prev, curr) => scoreSlot(curr) > scoreSlot(prev) ? curr : prev);
        }
      } else {
        // Full day: suggest returning in the afternoon window prior to sunset.
        // If Today, we relax the 6-hour minimum if sunset is approaching.
        const minGap = startIdx === 0 ? Math.min(6 * 3600, (day.sunsetRaw - bestStart.dt) * 0.7) : 6 * 3600;
        const returnCandidates = daySlots.filter(s => (s.dt - bestStart.dt) >= minGap && s.dt <= day.sunsetRaw);
        if (returnCandidates.length > 0) {
          bestReturn = returnCandidates.reduce((prev, curr) => scoreSlot(curr) > scoreSlot(prev) ? curr : prev);
        }
      }
    }

    return { start: bestStart, return: bestReturn };
  }
};