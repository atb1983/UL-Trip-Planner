/**
 * SituationReportPresenter: Coordinates data between the Planner and the View.
 */
const SituationReportPresenter = {
  prepare(context) { // Line 5
    const { weatherObj, duration, durationHours, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput, totalList, packedItems, nutrition, result, weatherRefreshedOnUnlock, logicOverridden, deployedAt, briefingOrder, answers, isNewTrip, maxGeneralAlertSeverity, maxForecastAlertSeverity } = context;
    const startIdx = parseInt(startDate) || 0; // Ensure startDate is parsed from context
    const d1 = weatherObj.days[startIdx]; // Define d1 here
    const isMock = weatherMode === 'mock';
    
    // 1. Astro & Sky Timeline
    const { primaryEvent, activeEvents, primaryAstroEventSummary, skyTimelineHtml } = this._prepareAstroData(weatherObj, startIdx, durationHours, isMock);

    // 2. Weather Scanning & Condition Analysis
    const check = this._getWeatherCheckSlot(weatherObj, startIdx);
    const isHighIntensity = activity.toLowerCase().match(/run|cycling/);
    const { hazardsByDate, maxWeatherSeverity, maxWeatherColor, filteredSlots, maxRain, maxWind } = this._scanHazards(weatherObj, check, startIdx, isHighIntensity);

    // 3. Evening Context, Lighting & Visibility
    const isLowVisibility = (check.condition || "").toLowerCase().match(/fog|mist|haze/);
    const { isCurrentlyNight, isNightMission, nightMinutes, visibilityDetail, missionStartTime, locationDetails } = this._getNightContext(weatherObj, check, startIdx, durationHours, cityInput);

    // 4. Safety Scoring
    // Unified System: Use the centralized score calculated by WarningService in MissionPlanner.
    const score = context.score;

    // 5. Gear Advice & Section Counters
    const adviceList = getHazardAdvice({ check, weatherObj, isHighIntensity, dogComing, durationHours, isNight: isNightMission, missionScore: score.missionScore, startIdx, targetTemp, hasHeadlamp, activity, sleepMode, cityInput });
    
    const nonTipAdvice = adviceList.filter(a => a.type !== 'tip');
    let tips = adviceList.filter(a => a.type === 'tip');
    tips.sort(() => Math.random() - 0.5); // Randomize
    tips = tips.slice(0, 5); // Limit to max 5 tips

    const warningCount = nonTipAdvice.length;
    const tipCount = tips.length; // Use the count of limited tips
    const sectionsConfig = this._prepareSectionsConfig(warningCount, tipCount, logicOverridden);

    // NEW: Generate navigation HTML
    const navigationStepsHtml = this._renderNavigationSteps(sectionsConfig);

    // Determine the label for the first day based on startIdx
    const firstDayLabel = (startIdx === 0) ? "NOW" : getTripDayLabel(startIdx).name;
    const firstDayIcon = (startIdx === 0) ? "🗓️" : getTripDayLabel(startIdx).icon;
    const d1Info = { name: firstDayLabel, icon: firstDayIcon, color: getTripDayLabel(startIdx).color };

    const dateLabels = this._prepareDateLabels(weatherObj, startIdx, duration, d1Info);
    const act = activity.toLowerCase();

    const isMuddy = (weatherObj && weatherObj.recentRain) || maxRain >= 40;
    const terrainMsg = isMuddy ? (act.includes("cycl") ? "Slippery tarmac & Muddy trails." : "Muddy trails.") : "";
    const isULloadout = sleepMode === SLEEP_MODE_ULTRALIGHT;
    const T = APP_CONSTANTS.SCORE_THRESHOLDS; // Uses APP_CONSTANTS
    const hThreshold = isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;
    const isHot = (check.temp >= hThreshold) || filteredSlots.some(s => parseInt(s.temp) >= hThreshold);
    const isChilly = targetTemp < T.THERMAL_ADVISORY_LOW;

    const gearLogistics = this._prepareGearLogisticsData(maxRain, maxWind, targetTemp, isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden);

    // Determine a primary weather condition for clothing icon
    // This logic is now primarily for the icon/tooltip, the detailed advice is in gearLogistics.
    let clothingWeatherIcon = "";
    let clothingWeatherTooltip = "";
    if (maxRain >= 40) { clothingWeatherIcon = "🌧️"; clothingWeatherTooltip = "Heavy Rain Predicted"; }
    else if (maxWind >= 30) { clothingWeatherIcon = "🚩"; clothingWeatherTooltip = "High Wind Impact"; }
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
    const hazards = adviceList.filter(a => a.type !== 'tip' && a.isForecast === true);
    if (hazards.length > 0) {
      fullWeatherTooltip += `\n\n<b>⚠️ PLANNING ALERTS:</b>\n`;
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
    const modeLabel = weatherMode === 'mock' ? "Simulation" : "Live Outlook";
    const location = (weatherMode === 'mock') ? "🧪 Mock City" : (cityInput || (weatherObj && weatherObj.location) || "Manual Location");
    const updatedText = (weatherObj && !weatherObj.isManual && startIdx === 0 && weatherObj.lastUpdated) ? `Updated: ${weatherObj.lastUpdated}` : "";
    
    // Indicate if weather was refreshed
    const updateInfo = weatherRefreshedOnUnlock 
      ? `🔄 Forecast Refreshed • ${updatedText}` 
      : updatedText;
      
    const tripArrivalText = this._getTripArrivalText(weatherObj, startIdx);

    // Effort Indicator (Walk: 1, Hike: 2, Run/Cycle: 3)
    const intensityMap = { 'walk': 1, 'hike': 2, 'run': 3, 'cycling': 3 };
    const baseAct = act.includes('run') ? 'run' : (act.includes('cycl') ? 'cycling' : (act.includes('hike') ? 'hike' : 'walk')); // Changed cycling from 4 to 3
    const level = intensityMap[baseAct] || 1;
    const intensityIndicator = (isHighIntensity ? (act.includes('run') ? "🏃" : "🚴") : "🥾") + ` <span style="letter-spacing: -2px; margin-left: 5px; opacity: 0.7;">${"⚡".repeat(level)}</span>`;

    // UI/UX Logistics: Calculate Weight Breakdown for the Segmented Distribution Bar
    const breakdownTotal = totalList.reduce((s, i) => s + (i.weight || 0), 0);
    const breakdownWorn = totalList.filter(i => i.isWorn).reduce((s, i) => s + (i.weight || 0), 0);
    const breakdownCons = totalList.filter(i => !i.isWorn && (i.isConsumable || i.consumable)).reduce((s, i) => s + (i.weight || 0), 0);
    const breakdownBase = totalList.filter(i => !i.isWorn && !(i.isConsumable || i.consumable)).reduce((s, i) => s + (i.weight || 0), 0);
    const weightBreakdown = { base: breakdownBase, cons: breakdownCons, worn: breakdownWorn, total: breakdownTotal };

    const journalTechNotes = this._compileJournalNotes(location, dateLabels, activity, duration, score, targetTemp, gearRange, check, maxWind, maxRain, primaryAstroEventSummary, totalList, nutrition, gearLogistics.advice.replace('tactical', 'gear'));

    // Group advice by logical categories for improved readability
    const typeOrder = ['warning', 'weather', 'dog', 'rural', 'nutrition', 'clothing', 'tip'];
    const adviceHtml = typeOrder.map(type => {
      let itemsToRender = [];
      if (type === 'tip') {
        itemsToRender = tips; // Use the randomized and limited tips
      } else {
        itemsToRender = nonTipAdvice.filter(a => a.type === type).sort((a, b) => b.severity - a.severity); // Sort by severity descending
      }
      if (itemsToRender.length === 0) return "";
      const rows = itemsToRender.map(a => SituationReportView.renderAdviceRow(a.text, a.type, a.title, a.color, a.severity)).join("");
      return SituationReportView.renderAdviceGroup(type, rows); // No change here
    }).join("");

    // Centralized Pulse Badge Generation: Merges Forecast and General alerts into a single UI representation
    const alertTitles = [...(context.forecastSummary?.titles || [])];
    const forecastCount = alertTitles.length;

    const snapshots = {
      insights: maxWeatherSeverity === 2 ? `🚨 ${forecastCount}` : (maxWeatherSeverity === 1 ? `⚠️ ${forecastCount}` : "STABLE"),
      intel: `SCORE: ${score.value}/100`,
      camping: isMuddy ? "⚠️ MUDDY" : "STABLE",
      sky: activeEvents.length > 0 ? `✨ ${activeEvents.length}` : "STABLE",
      tips: warningCount > 0 ? `⚠️ ${warningCount}` : (tipCount > 0 ? `💡 ${tipCount}` : "STABLE")
    };

    const daylightInfo = (startIdx === 0) ? this._calculateDaylightRemaining(weatherObj, startIdx, isCurrentlyNight, weatherObj?.days?.[startIdx]?.sunsetRaw || weatherObj?.sunsetRaw || 0, missionStartTime) : tripArrivalText;
    const nextChangeText = this._getPulseNextChangeText(weatherObj, isCurrentlyNight, startIdx, isHighIntensity, filteredSlots, score.generalAdvice);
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

    const alertBadgeHtml = forecastCount > 0 ? `<div class="summary-badge-pill ${alertClass} ${alertTooltip ? 'has-tooltip tooltip-bottom' : ''}" onclick="if(this.classList.contains('has-tooltip')) globalToggleCustomTooltip(event, this)">${alertIcon} ${forecastCount}${alertTooltip}</div>` : "";

    const eventTitles = activeEvents.length > 0 ? activeEvents.map(ev => `• ${ev.name}`).join('<br>') : 'Celestial Event';
    const eventBadgeHtml = eventCount > 0 ? `
      <div class="summary-badge-pill badge-event has-tooltip tooltip-bottom" onclick="globalToggleCustomTooltip(event, this)">
        ✨ ${eventCount}
        <div class="custom-tooltip" style="width: 180px; text-transform: none; font-weight: normal; letter-spacing: normal;"><b>Active Events (${eventCount}):</b><br>${eventTitles}</div>
      </div>` : "";

    const pulseContentHtml = SituationReportView.renderPulseContent(weatherObj.current, nextChangeText, isCurrentlyNight, daylightInfo, startIdx > 0, forecastCount, alertTitles, score);

    // Prepare Dynamic Weather Briefing (Horizontal Grid)
    const weatherBriefingHtml = this._prepareWeatherBriefingGrid(weatherObj, durationHours, check, isCurrentlyNight, dateLabels, isHighIntensity, startIdx);
    const solarRibbonHtml = SituationReportView.renderSolarRibbon(weatherObj);

    const timelineContentHtml = SituationReportView.renderTimelineContent(hazardsByDate, dateLabels, weatherObj, duration, score, context.generalAlerts, nextChangeText, daylightInfo);
    
    // Conditional rendering: Only generate visibility HTML if there is a fog hazard or night activity
    const visibilityContentHtml = (isLowVisibility || isNightMission) 
      ? SituationReportView.renderVisibilityContent({ icon: isLowVisibility ? "🌫️" : "🌙", title: isLowVisibility ? "VISIBILITY NOTICE" : (isNightMission ? "NIGHT TRIP" : "VISIBILITY"), color: isNightMission ? "#9b59b6" : "#a29bfe", detail: visibilityDetail })
      : "";

    const gearLogicContentHtml = SituationReportView.renderGearLogisticsContent(gearLogistics);
    const pitchAssistantContentHtml = SituationReportView.renderPitchAssistantContent(weatherObj.moonPhase, check.windDeg, duration === 'overnight', check.wind, check.temp, check.humidity, new Date(weatherObj.dt * 1000).getUTCMonth(), weatherObj.moonrise, weatherObj.moonset, check.rain, weatherObj.recentRain);

    
    const coords = (weatherObj.rawOpenWeatherMapData && weatherObj.rawOpenWeatherMapData.current) ? weatherObj.rawOpenWeatherMapData.current.coord : { lat: 40.41, lon: -3.70 };
    const celestialOutlookContentHtml = SituationReportView.renderCelestialOutlookContent(primaryEvent, skyTimelineHtml, coords);

    const adviceContentHtml = SituationReportView.renderAdviceSectionContent(adviceHtml, isNewTrip);
    const essentialsContentHtml = SituationReportView.renderEssentialsContent(essentials);
    const extrasContentHtml = SituationReportView.renderExtrasContent(result.clothing.extra, result.dog.extra, packedItems, totalList);
    const forecastContentHtml = this._prepareForecastTable(weatherObj, dateLabels, isHighIntensity, startIdx, context.forecastAlerts, context.generalAlerts);

    const environmentalTrendsBg = this._getEnvironmentalTrendsBackgroundImage(weatherObj, check, duration, startIdx, isHighIntensity);

    // 6. Environmental Trends Widget
    const envTrendsContentHtml = this._prepareTrendsWidget(weatherObj, startIdx, durationHours, maxRain); // No change here

    // Prepare Grouped Loadout for PDF and persistent Gear view
    const categories = [
      { id: 'clothing', label: '🧥 Clothing', color: THEME.PALETTE.ORANGE },
      { id: 'dog', label: '🐾 Canine Gear', color: THEME.PALETTE.PURPLE_MAIN },
      { id: 'sleep', label: '🛌 Sleep System', color: THEME.PALETTE.VIOLET },
      { id: 'nutrition', label: '🍎 Nutrition', color: THEME.PALETTE.GREEN },
      { id: 'safety', label: '🩹 Care & Safety', color: THEME.PALETTE.RED },
      { id: 'base', label: '⚙️ Base Gear', color: THEME.PALETTE.BLUE_MAIN },
      { id: 'other', label: '📦 Other', color: THEME.PALETTE.GRAY_SOFT }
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
    const nutritionSummaryHtml = SituationReportView.renderNutritionSummary(nutrition, basePackWeight, ulTarget, weightBreakdown);

    // 3. Prepare Interactive Grid
    const defaultOrder = ['weather', 'insights', 'trends', 'pitch-assistant', 'sky', 'tips'];

    const sectionContentMap = {
      'weather': { html: `<div id="weather-card-placeholder"></div>`, icon: '🌤️' },
      'insights': { html: `<div id="tactical-pulse-card-placeholder"></div>`, icon: '🛡️' },
      'trends': { html: `<div id="environmental-trends-card-placeholder"></div>`, icon: '📈' },
      'pitch-assistant': { html: `<div id="pitch-assistant-card-placeholder"></div>`, icon: '🏕️' },
      'sky': { html: `<div id="sky-timeline-card-placeholder"></div>`, icon: '🌌' },
      'tips': { html: `<div id="advice-tips-card-placeholder"></div>`, icon: '💡' }
    };

    const sections = [];
    const gridIcons = [];

    defaultOrder.forEach(key => {
      const data = sectionContentMap[key];
      if (!data) return;
      sections.push(data.html);
      gridIcons.push(data.icon);
    });

    const sectionsHtml = TripSummaryCardComponent.renderGrid(sections, gridIcons);

    const severityClass = this._getSeverityClass(maxWeatherColor, maxWeatherSeverity, weatherMode === 'mock');

    const actLower = activity.toLowerCase();
    const actEmoji = (actLower.includes('run') ? "🏃" : (actLower.includes('cycl') ? "🚴" : (actLower.includes('hike') ? "⛰️" : "🥾")));

    const report = {
      briefing: { 
        score: score, 
        modeLabel, 
        location, 
        updateInfo, 
        lastUpdatedRaw: weatherObj.lastUpdatedRaw,
        severityColor: severityClass,
        activityIcon: actEmoji,
        currentWeather: {
          temp: check.temp,
          feel: check.feel,
          condition: check.condition || "Clear", // Pass check.temp to getWeatherEmoji
          icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight, check.temp),
          event: activeEvents.length > 0 ? { 
            name: activeEvents[0].name, 
            type: activeEvents[0].type,
            date: activeEvents[0].date,
            isHighIntensity: (activeEvents[0].type === 'meteor' && (activeEvents[0].zhr || 0) >= 60) || (activeEvents[0].type === 'neo' && (activeEvents[0].zhr || 0) >= 30) // No change here
          } : null,
          warningCount: warningCount
        }, // currentWeather is for the top-level briefing card, not the dynamic grid
        weatherBriefingHtml: weatherBriefingHtml,
        solarRibbonHtml: solarRibbonHtml,
        moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase),
        isOvernight: duration === 'overnight',
        sections,
        sectionIcons: gridIcons,
        activity, duration, intensityIndicator, sleepMode,
        startDay: getTripDayLabel(startIdx),
        group: { userWeight, dogComing, dogWeight },
        sectionsConfig,
        navigationStepsHtml, // Add this
        deployedAt,
        missionTitle: answers?.journal?.title || null, // Pass journal title from client answers
          locationDetails, // NEW: Add detailed location info
          maxGeneralAlertSeverity: context.maxGeneralAlertSeverity,
          maxForecastAlertSeverity: context.maxForecastAlertSeverity,
          generalAlerts: context.generalAlerts, // Corrected from intel to context
          forecastAlerts: context.forecastAlerts, // Corrected from intel to context
          forecastSummary: context.forecastSummary,
          generalSummary: context.generalSummary,
          pulseBadges: { alerts: forecastCount, events: eventCount, alertHtml: alertBadgeHtml, eventHtml: eventBadgeHtml }
      },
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
      astroInsightHtml: activeEvents.length > 0 ? activeEvents.map(ev => TripSummaryCardComponent.renderAstroInsightSection(ev, coords)).join('') : "",
      envTrendsContentHtml: envTrendsContentHtml,
      equipmentLoadoutHtml: equipmentLoadoutHtml,
      nutritionSummaryHtml: nutritionSummaryHtml,
      environmentalTrendsBg: environmentalTrendsBg,
      briefingHtml: (
        `<div class="shuffle-bg-btn has-tooltip" onclick="globalShuffleBriefingBg(event)" title="New Background">` +
          `🎲<div class="custom-tooltip" style="width: 110px; right: 0; left: auto; transform: none;">New Background</div>` +
        `</div>` +
        TripSummaryCardComponent.renderBriefing({ // Pass check.temp to getWeatherEmoji
          score: score, 
          modeLabel, location, updateInfo, severityColor: severityClass, activityIcon: actEmoji, 
          currentWeather: { 
            temp: check.temp, condition: check.condition || "Clear",
            icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight, check.temp),
            event: activeEvents.length > 0 ? { name: activeEvents[0].name, type: activeEvents[0].type, date: activeEvents[0].date, isHighIntensity: (activeEvents[0].type === 'meteor' && (activeEvents[0].zhr || 0) >= 60) || (activeEvents[0].type === 'neo' && (activeEvents[0].zhr || 0) >= 30) } : null,
            warningCount: warningCount
          },
          moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase), isOvernight: duration === 'overnight', startDay: getTripDayLabel(startIdx), 
          intensityIndicator, sleepMode, group: { userWeight, dogComing, dogWeight }, sectionsConfig,
          deployedAt,
          navigationStepsHtml, // Also pass it here for the briefingHtml
          solarRibbonHtml: solarRibbonHtml,
          missionTitle: answers?.journal?.title || null, // Pass journal title from client answers
          maxGeneralAlertSeverity: maxGeneralAlertSeverity,
          maxForecastAlertSeverity: maxForecastAlertSeverity,
          backgroundImage: environmentalTrendsBg,
          coords: coords,
          pulseBadges: { alerts: forecastCount, events: eventCount, alertHtml: alertBadgeHtml, eventHtml: eventBadgeHtml }
        }) +
        `<script>if(typeof globalPrefillBriefingBackground === 'function') globalPrefillBriefingBackground('${activity.replace(/'/g, "\\'")}', ${level}, '${(check.condition || "").replace(/'/g, "\\'")}');</script>`
      ),
      sectionsHtml: sectionsHtml,
      essentialsList: essentials,
      advice: adviceList,
      adviceHtml: `<div class="advice-container">${adviceList.map(a => SituationReportView.renderCard(a.text, a.type, a.title, a.color)).join("")}</div>`,
      weatherBriefingHtml: weatherBriefingHtml,
      solarRibbonHtml: solarRibbonHtml,
      gearSummaryHtml: SituationReportView.renderGearLogisticsSummary(gearLogistics),
      journalTechNotes: (journalTechNotes.length > 5) ? journalTechNotes.trim() : "ADVENTURE LOG: [DATA UNAVAILABLE]\nPlease refresh to regenerate trip notes.",
      primaryAstroEventSummary: primaryAstroEventSummary,
      actionButtonLabel: "START ADVENTURE",
      journalConfig: this._getJournalConfig(durationHours)
    };

    // Intermediate Data Cleanup: Prune raw weather data blocks before returning to save payload size.
    PayloadOptimizationService.optimize(report, startIdx);
    
    return report;
  },

  /* Internal Helpers */

  _prepareAstroData(weatherObj, startIdx, duration, isMock = false) {
    const day = weatherObj.days[startIdx];
    const events = (weatherObj.astroEvents || []).map(ev => ({
      ...ev,
      date: (ev.date instanceof Date) ? ev.date : new Date(ev.date)
    }));

    const startTime = (startIdx === 0) ? (weatherObj.dt * 1000) : (day.dt * 1000);
    const endTime = startTime + (duration * 3600000);

    // Find all events occurring within the mission's precise temporal window
    const activeEvents = events.filter(ev => {
      const et = ev.date.getTime();
      return et >= startTime && et <= endTime;
    });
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
      weatherObj.location,
      isMock
    );

    return { primaryEvent, activeEvents, primaryAstroEventSummary, skyTimelineHtml };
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

  _getNightContext(weatherObj, check, startIdx, duration, cityInput) {
    const arrivalDay = weatherObj.days[startIdx];
    const todayAtLoc = weatherObj.days[0];
    const now = Math.floor(Date.now() / 1000);
    
    // Correctly determine if it is night RIGHT NOW at the location for the Indicator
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
      ? `Evening activity expected (${nightDurationText}). Headlamp recommended.` 
      : "High daylight clarity for the trip duration.";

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
      { id: 'intel', title: 'Safety Alerts', count: warningCount },
      { id: 'tips', title: 'Pro Tips', count: tipCount },
      { id: 'logic', title: 'Gear Planning', active: logicOverridden }
    ];
  },

  _renderNavigationSteps(sectionsConfig) {
    return `<div class="trip-wizard-nav">` +
             `<button class="btn-primary next-step-btn" style="width: 100%; margin: 0; padding: 15px; font-weight: 900; letter-spacing: 1px;" onclick="globalSwitchMainTab('gear')">🎒 CHECK YOUR GEAR →</button>` +
             `<div class="trip-wizard-nav" style="margin-top: 0;">` +
               `<div class="nav-step" onclick="globalSwitchMainTab('briefing')"><div class="nav-step-number">4</div><div class="nav-step-title">Briefing</div></div>` +
               `<div class="nav-step" onclick="globalSwitchMainTab('gear')"><div class="nav-step-number">5</div><div class="nav-step-title">Gear</div></div>` +
             `</div>` +
           `</div>`;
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
        if (i === 0) { labelName = "NOW"; labelIcon = "🗓️"; }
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
    return startIdx === 0 ? "Starting Today" : `Starting in ${startIdx}d`;
  },

  _calculateDaylightRemaining(weatherObj, startIdx, isCurrentlyNight, sunsetRaw, missionStartTime) {
    const now = Math.floor(Date.now() / 1000);
    const d0 = weatherObj.days[0];

    if (isCurrentlyNight) {
      let nextSunrise = d0.sunriseRaw;
      if (now > d0.sunsetRaw) nextSunrise += 86400; 
      const diff = Math.max(0, nextSunrise - now);
      return `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
    }

    if (now > sunsetRaw) return "0h 0m";
    const diff = Math.max(0, sunsetRaw - now);
    return `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
  },

  _getPulseNextChangeText(weatherObj, isCurrentlyNight, startIdx, isHighIntensity, filteredSlots = [], generalAdvice = "") {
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
    } else if (rDiff > 20) {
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
    if (day) {
      if (parseInt(day.peak.temp) >= 30) return baseStatus + `High thermal window detected (Peak: ${day.peak.feel} @ ${day.peakTime}).`;
      if (parseInt(day.cold.temp) <= 0) return baseStatus + `Freezing window detected (Low: ${day.cold.feel} @ ${day.coldTime}).`;
    }

    return baseStatus + "Stable atmospheric conditions.";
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

  _getSeverityClass(color, severity, isMock = false) {
    if (isMock) return "simulation";
    if (severity === 2) return "severe";
    if (severity === 1) return "caution";
    return "stable";
  },

  /**
   * Dynamically constructs the horizontal weather briefing columns.
   */
  _prepareWeatherBriefingGrid(weatherObj, durationHours, check, isCurrentlyNight, dateLabels, isHighIntensity, startIdx) {
    console.log(`> [PRESENTER] _prepareWeatherBriefingGrid Start. Duration: ${durationHours}h, isNight: ${isCurrentlyNight}, startIdx: ${startIdx}`);
    const weatherCols = [];
    
    // 1. Entry Column (NOW if starting today, START if starting in the future)
    const entryLabel = startIdx === 0 ? "NOW" : "START";

    weatherCols.push({
      label: entryLabel, date: dateLabels[0]?.date || "??",
      icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight, check.temp),
      temp: Math.round(parseFloat(check.temp || 0)) + "°C",
      feel: "Feels " + (check.feel || (Math.round(check.temp) + "°C")),
      wind: (check.wind || 0) + " km/h", windDeg: check.windDeg || 0, rain: (check.rain || 0) + "%", hum: (check.humidity || 0) + "%"
    });
    console.log(`> [PRESENTER] Added NOW column: ${weatherCols[0].temp} (${weatherCols[0].icon})`);

    // 2. Mission Context (Return conditions vs Daily Extremes)
    if (durationHours <= 6) {
      console.log(`> [PRESENTER] Quick mission detected (<= 6h). Checking for distinct RETURN slot...`);
      const lastSlot = weatherObj.missionSlots[weatherObj.missionSlots.length - 1];
      if (lastSlot && lastSlot.dt !== check.dt) {
        const retSev = WeatherProcessingService.getWeatherSeverity(lastSlot, isHighIntensity);
        const returnTime = new Date(lastSlot.dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
        const returnCol = {
          label: "RETURN", date: dateLabels[0]?.date || "??",
          time: "@" + returnTime,
          icon: WeatherProcessingService.getWeatherEmoji(lastSlot.condition, isCurrentlyNight, lastSlot.temp),
          temp: Math.round(parseFloat(lastSlot.temp || 0)) + "°C",
          feel: "Feels " + (lastSlot.feel || (Math.round(lastSlot.temp) + "°C")),
          wind: (lastSlot.wind || 0) + " km/h", windDeg: lastSlot.windDeg || 0, rain: (lastSlot.rain || 0) + "%", hum: (lastSlot.humidity || 0) + "%",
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
        const maxCol = {
          label: `${dayName} MAX`, date: dLabel.date,
          time: "@" + day.peakTime,
          icon: WeatherProcessingService.getWeatherEmoji(day.peak.condition, false, day.peak.temp),
          temp: Math.round(parseFloat(day.peak?.temp || 0)) + "°C",
          feel: "Feels " + day.peak.feel,
          wind: day.peak.wind + " km/h", windDeg: day.peak.windDeg || 0, rain: day.peak.rain + "%", hum: day.peak.humidity + "%",
          severity: pSev.severity, hazard: "" // Removed hazard from briefing grid
        };
        weatherCols.push(maxCol);

        const cSev = WeatherProcessingService.getWeatherSeverity(day.cold, isHighIntensity);
        const minCol = {
          label: `${dayName} MIN`, date: dLabel.date,
          time: "@" + day.coldTime,
          icon: WeatherProcessingService.getWeatherEmoji(day.cold.condition, true, day.cold.temp),
          temp: Math.round(parseFloat(day.cold?.temp || 0)) + "°C",
          feel: "Feels " + day.cold.feel,
          wind: day.cold.wind + " km/h", windDeg: day.cold.windDeg || 0, rain: day.cold.rain + "%", hum: day.cold.humidity + "%",
          severity: cSev.severity, hazard: "" // Removed hazard from briefing grid
        };
        weatherCols.push(minCol);
      });
    }
    console.log(`> [PRESENTER] Weather Briefing Mapping complete. Total columns: ${weatherCols.length}`);
    return SituationReportView.renderWeatherBriefingGrid(weatherCols);
  },

  _prepareForecastTable(weatherObj, dateLabels, isHighIntensity, startIdx, forecastAlerts, generalAlerts) {
    const activeDates = dateLabels.map(l => l.date);

    const filteredDays = (weatherObj.days || []).filter(d => activeDates.includes(d.dateLabel)).map((day, dIdx) => {
      return {
        ...day,
        badgeLabel: (dIdx === 0 && startIdx === 0) ? "TODAY" : null,
        forecastSummary: WarningService.summarizeDayHazards(day, forecastAlerts, isHighIntensity),
        peak: { ...day.peak }
      };
    });
    console.log(`> [PRESENTER] Forecast Table: Rendering ${filteredDays.length} rows for dates: [${activeDates.join(', ')}]`);
    return SituationReportView.renderForecastContent(filteredDays);
  },

  _prepareTrendsWidget(weatherObj, startIdx, durationHours, maxRain) {
    const hourlyDataForGraphs = this._getHourlyDataForGraphs(weatherObj, startIdx, durationHours);
    const { temperatureGraphHtml, rainGraphHtml, windGraphHtml } = this._generateGraphs(hourlyDataForGraphs);
    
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
      `ADVICE: ${advice || 'Standard planning.'}`
    ];
    return notes.join('\n');
  }
};