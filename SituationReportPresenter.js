/**
 * SituationReportPresenter: Coordinates data between the Planner and the View.
 */
const SituationReportPresenter = {
  prepare(context) {
    const { weatherObj, duration, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput, totalList, packedItems, nutrition, result, weatherRefreshedOnUnlock, logicOverridden, deployedAt, briefingOrder, answers, isNewTrip } = context;
    const startIdx = parseInt(startDate) || 0; // Ensure startDate is parsed from context
    const d1 = weatherObj.days[startIdx]; // Define d1 here

    // 1. Astro & Sky Timeline
    const { primaryEvent, primaryAstroEventSummary, skyTimelineHtml } = this._prepareAstroData(weatherObj, startIdx, duration);

    // 2. Weather Scanning & Condition Analysis
    const check = this._getWeatherCheckSlot(weatherObj, duration, startIdx);
    const isHighIntensity = activity.toLowerCase().match(/run|cycling/);
    const { hazardsByDate, maxWeatherSeverity, maxWeatherColor, filteredSlots, maxRain, maxWind } = this._scanHazards(weatherObj, check, duration, startIdx, isHighIntensity);

    // 3. Evening Context, Lighting & Visibility
    const isLowVisibility = (check.condition || "").toLowerCase().match(/fog|mist|haze/);
    const { isCurrentlyNight, isNightMission, nightMinutes, visibilityDetail, missionStartTime } = this._getNightContext(weatherObj, check, startIdx, duration);

    // 4. Safety Scoring
    const score = WeatherProcessingService.calculateScore({
       isHighIntensity, weatherObj, duration, startDate, check, isNight: isNightMission, 
       nightMinutes: nightMinutes, hasHeadlamp, isLowVisibility, filteredSlots, sleepMode 
    });

    // 5. Planning Advice & Section Counters
    const adviceList = getHazardAdvice({ check, weatherObj, isHighIntensity, dogComing, duration, isNight: isNightMission, missionScore: score.missionScore, startIdx, targetTemp, hasHeadlamp, activity, sleepMode, cityInput });
    const warningCount = adviceList.filter(a => a.type !== 'tip').length;
    const tipCount = adviceList.filter(a => a.type === 'tip').length;
    const sectionsConfig = this._prepareSectionsConfig(warningCount, tipCount, logicOverridden);

    let d1Info = getMissionDayLabel(startIdx);
    if (duration === 'quick') {
      d1Info = { name: "TRIP WINDOW", icon: "🗓️", color: d1Info.color };
    }

    const dateLabels = this._prepareDateLabels(weatherObj, startIdx, duration, d1Info);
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
    let clothingWeatherIcon = "";
    let clothingWeatherTooltip = "";
    if (maxRain >= 40) { clothingWeatherIcon = "🌧️"; clothingWeatherTooltip = "Heavy Rain Predicted"; }
    else if (maxWind >= 30) { clothingWeatherIcon = "🚩"; clothingWeatherTooltip = "High Wind Impact"; }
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
             isWorn: ['clothing', 'dog'].includes(category) 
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
      intel: maxWeatherSeverity === 2 ? "⚠️ ACTION NEEDED" : (warningCount > 0 ? `⚠️${warningCount}` : "STABLE"),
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

    const hourlyDataForGraphs = this._getHourlyDataForGraphs(weatherObj, startIdx);
    const { temperatureGraphHtml, rainGraphHtml, windGraphHtml } = this._generateGraphs(hourlyDataForGraphs);

    const envTrendsContentHtml = SituationReportView.renderEnvironmentalTrendsContent(temperatureGraphHtml, rainGraphHtml, windGraphHtml);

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

    const totalPackWeight = totalList.reduce((acc, i) => acc + (i.weight || 0), 0).toFixed(2);
    const ulTarget = context.ulTarget || 5.0;
    const equipmentLoadoutHtml = SituationReportView.renderEquipmentLoadout(grouped, categories);
    const nutritionSummaryHtml = SituationReportView.renderNutritionSummary(nutrition, totalPackWeight, ulTarget);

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
    gridIcons.splice(4, 0, '🎒' + SituationReportView.renderPackAllIcon('briefing-essentials-list'));
    gridIcons.splice(5, 0, '✚' + SituationReportView.renderPackAllIcon('briefing-extras-list'));

    const sectionsHtml = TripDashboardComponent.renderGrid(sections, gridIcons);

    const severityClass = this._getSeverityClass(maxWeatherColor, maxWeatherSeverity);

    const actLower = activity.toLowerCase();
    const actEmoji = (actLower.includes('run') ? "🏃" : (actLower.includes('cycl') ? "🚴" : (actLower.includes('hike') ? "⛰️" : "🥾")));

    const report = {
      briefing: { 
        score: { ...score, generalAdvice: this._getGeneralTripAdvice(score.value) }, 
        modeLabel, 
        location, 
        updateInfo, 
        severityColor: severityClass,
        activityIcon: actEmoji,
        currentWeather: {
          temp: Math.round(parseFloat(check.temp || 0)),
          condition: check.condition || "Clear",
          icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight)
        },
        weatherCard: {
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
          't1-temp': Math.round(parseFloat(d1.peak.temp || 0)) + "°C",
          't1-icon': WeatherProcessingService.getWeatherEmoji(d1.peak.condition, false),
          't1-feel': "Feels " + d1.peak.feel,
          't1-wind': d1.peak.wind + " km/h",
          't1-rain': d1.peak.rain + "%",
          't1-hum': d1.peak.humidity + "%",
          't2-temp': Math.round(parseFloat(d1.cold.temp || 0)) + "°C",
          't2-icon': WeatherProcessingService.getWeatherEmoji(d1.cold.condition, true),
          't2-feel': "Feels " + d1.cold.feel,
          't2-wind': d1.cold.wind + " km/h",
          't2-rain': d1.cold.rain + "%",
          't2-hum': d1.cold.humidity + "%",

          // Tomorrow Overview (t3 Min, t4 Max)
          'd2-label': weatherObj.days[startIdx + 1] ? `🗓️ TOMORROW (${weatherObj.days[startIdx + 1].dateLabel})` : "🗓️ TOMORROW (--)",
          'w-cold-time-header': weatherObj.days[startIdx + 1] ? "@" + weatherObj.days[startIdx + 1].coldTime : "@--:--",
          'w-tom-peak-time-header': weatherObj.days[startIdx + 1] ? "@" + weatherObj.days[startIdx + 1].peakTime : "@--:--",
          't3-temp': weatherObj.days[startIdx + 1] ? Math.round(parseFloat(weatherObj.days[startIdx + 1].cold.temp || 0)) + "°C" : "--°C",
          't3-icon': weatherObj.days[startIdx + 1] ? WeatherProcessingService.getWeatherEmoji(weatherObj.days[startIdx + 1].cold.condition, true) : "",
          't3-feel': weatherObj.days[startIdx + 1] ? "Feels " + weatherObj.days[startIdx + 1].cold.feel : "Feels --°C",
          't4-temp': weatherObj.days[startIdx + 1] ? Math.round(weatherObj.days[startIdx + 1].peak.temp) + "°C" : "--°C",
          't4-icon': weatherObj.days[startIdx + 1] ? WeatherProcessingService.getWeatherEmoji(weatherObj.days[startIdx + 1].peak.condition, false) : "",
          't4-feel': weatherObj.days[startIdx + 1] ? "Feels " + weatherObj.days[startIdx + 1].peak.feel : "Feels --°C"
        },
        moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase),
        isOvernight: duration === 'overnight',
        sections,
        sectionIcons: gridIcons,
        activity, duration, intensityIndicator, sleepMode,
        startDay: getMissionDayLabel(startIdx),
        crew: { userWeight, dogComing, dogWeight },
        sectionsConfig,
        deployedAt,
        missionTitle: answers?.journal?.title || null // Pass journal title from client answers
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
          currentWeather: { temp: Math.round(check.temp), condition: check.condition || "Clear", icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight) },
          moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase), isOvernight: duration === 'overnight', startDay: getMissionDayLabel(startIdx), 
          intensityIndicator, sleepMode, crew: { userWeight, dogComing, dogWeight }, sectionsConfig,
          deployedAt,
          missionTitle: answers?.journal?.title || null,
          backgroundImage: environmentalTrendsBg
        }) +
        `<script>` +
          `if(typeof globalPrefillBriefingBackground === 'function') globalPrefillBriefingBackground('${activity}', ${level}, '${check.condition}');` +
          `${isNewTrip ? "if(typeof globalInitializeJournalDraft === 'function') globalInitializeJournalDraft();" : ""}` +
        `</script>`
      ),
      sectionsHtml: sectionsHtml,
      essentialsList: essentials,
      advice: adviceList,
      adviceHtml: `<div class="advice-container">${adviceList.map(a => SituationReportView.renderCard(a.text, a.type, a.title)).join("")}</div>`,
      weatherCard: report.briefing.weatherCard,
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

  _prepareAstroData(weatherObj, startIdx, duration) {
    let skyTimelineHtml = "";
    let primaryAstroEventSummary = 'No special events.';
    let primaryEvent = null;
    const astroEvents = weatherObj?.astroEvents || [];

    if (weatherObj && weatherObj.days && weatherObj.days[startIdx]) {
      const d1 = weatherObj.days[startIdx];
      const { activeToday, nextEvent } = SkyTimelineUI._filterAstroEvents(astroEvents, new Date(d1.dt * 1000));
      primaryEvent = activeToday || nextEvent;
      const filteredAstro = primaryEvent ? [primaryEvent] : [];

      if (primaryEvent) {
        primaryAstroEventSummary = `${primaryEvent.name} (${new Date(primaryEvent.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })})`;
      }

      try {
        if (d1.hourly && d1.hourly.length > 0) {
          const coords = weatherObj.coord || { lat: 40.41, lon: -3.70 };
          skyTimelineHtml = SkyTimelineUI.render(
            d1.hourly, d1.sunsetRaw, d1.sunriseRaw, weatherObj.moonPhase, coords, filteredAstro,
            WeatherProcessingService.getWeatherEmoji.bind(WeatherProcessingService), duration, location
          );
          skyTimelineHtml += `<div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">📍 Celestial event tracking and astronomical windows.</div>`;
        } else {
          skyTimelineHtml = `<div style="padding: 10px; opacity: 0.6; font-size: 11px; text-align: center; border: 1px dashed rgba(255,255,255,0.1); border-radius: 8px;">Sky Timeline unavailable.</div>`;
        }
      } catch (e) {
        skyTimelineHtml = `<div style="padding: 10px; background: rgba(255,0,0,0.1); border: 1px solid #ff7675; color: #ff7675;">⚠️ Sky Timeline Error.</div>`;
      }
    }
    return { primaryEvent, primaryAstroEventSummary, skyTimelineHtml };
  },

  _getNightContext(weatherObj, check, startIdx, duration) {
    const missionStartTime = (check && check.dt) || (weatherObj && weatherObj.dt) || (Date.now() / 1000);
    const sunsetTime = weatherObj?.days?.[startIdx]?.sunsetRaw || weatherObj?.sunsetRaw || 0;
    const sunriseTime = weatherObj?.days?.[startIdx]?.sunriseRaw || weatherObj?.sunriseRaw || 0;
    
    const isCurrentlyNight = weatherObj && !weatherObj.isManual && startIdx === 0 && (missionStartTime > sunsetTime || missionStartTime < sunriseTime);
    const missionDurationHrs = duration === 'quick' ? 3 : (duration === 'day' ? 8 : 14);
    const crossesIntoEvening = sunsetTime > 0 && startIdx === 0 && missionStartTime < sunsetTime && (missionStartTime + missionDurationHrs * 3600) > sunsetTime;
    const isNightMission = isCurrentlyNight || crossesIntoEvening || (duration === 'overnight' && startIdx === 0);

    let nightMinutes = 0;
    if (isCurrentlyNight) {
      nightMinutes = (missionStartTime < sunriseTime) ? Math.min(missionDurationHrs * 60, (sunriseTime - missionStartTime) / 60) : missionDurationHrs * 60;
    } else if (crossesIntoEvening) {
      nightMinutes = Math.max(0, ((missionStartTime + missionDurationHrs * 3600) - sunsetTime) / 60);
    } else if (duration === 'overnight') {
      nightMinutes = 480;
    }

    return { isCurrentlyNight, isNightMission, nightMinutes, visibilityDetail: crossesIntoEvening ? "Trip extends into evening." : "Ambient light is zero.", missionStartTime };
  },

  _prepareDateLabels(weatherObj, startIdx, duration, d1Info) {
    const d1 = weatherObj.days[startIdx];
    const dateLabels = [{ date: d1.dateLabel, label: d1Info.name, icon: d1Info.icon, weekday: d1.weekday, sunrise: d1.sunrise, sunset: d1.sunset }];
    if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
      const d2 = weatherObj.days[startIdx + 1];
      dateLabels.push({ date: d2.dateLabel, label: getMissionDayLabel(startIdx + 1).name, icon: "🌙", weekday: d2.weekday, sunrise: d2.sunrise, sunset: d2.sunset });
    }
    return dateLabels;
  },

  _prepareGearLogisticsData(maxRain, maxWind, targetTemp, isHighIntensity, sleepMode, filteredSlots, check, isMuddy, terrainMsg, isULloadout, gearRange, logicOverridden) {
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    const hThreshold = isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;
    const isHot = (check.temp >= hThreshold) || filteredSlots.some(s => parseInt(s.temp) >= hThreshold);
    const isChilly = targetTemp < T.THERMAL_ADVISORY_LOW;
    const isFreezing = targetTemp <= T.THERMAL_CRITICAL_LOW;

    let advice = (maxRain > 70) ? "Heavy rain predicted." : (maxRain >= 40 ? "Rain predicted." : "No planning adjustments.");
    if (maxWind >= 30) advice = advice.replace("No planning adjustments.", "") + `🚩 <b>High wind.</b>`;
    if (isHot) advice = advice.replace("No planning adjustments.", "") + `☀️ <b>UV & Heat.</b>`;
    if (isFreezing) advice = advice.replace("No planning adjustments.", "") + `🧊 <b>Freezing.</b>`;
    if (isMuddy) advice = advice.replace("No planning adjustments.", "") + `⚠️ <b>${terrainMsg}</b>`;

    return {
      clothing: (maxRain >= 40 || maxWind >= 30) ? '<b style="color: #e67e22;">Protective Shell</b>' : (isHot ? '<b style="color: #e67e22;">Sun Hoodie</b>' : "Standard layers"),
      advice, gearRange, minTemp: targetTemp,
      sleepTxt: ` using <b ${isULloadout ? 'style="color: #f1c40f;"' : ''}>${sleepMode}</b> system`,
      logicOverridden: logicOverridden
    };
  },

  _getMissionArrivalText(weatherObj, startIdx) {
    if (startIdx > 0 && weatherObj.days[startIdx]) {
      const diffSec = weatherObj.days[startIdx].dt - (Date.now() / 1000);
      if (diffSec > 0) return `${Math.floor(diffSec / 3600)}h ${Math.floor((diffSec % 3600) / 60)}m`;
    }
    return "";
  },

  _prepareSectionsConfig(warningCount, tipCount, logicOverridden) {
    return (APP_CONSTANTS.SECTIONS_CONFIG || []).map(cfg => {
      if (cfg.id === 'trip-logic') {
        let title = cfg.title;
        if (warningCount > 0) title += ` ⚠️${warningCount}`;
        if (logicOverridden) title += ` ⚙️`;
        return { ...cfg, title };
      }
      if (cfg.id === 'advice-tips' && tipCount > 0) return { ...cfg, title: `${cfg.title} 💡${tipCount}` };
      return cfg;
    });
  },

  _getSeverityClass(maxWeatherColor, maxWeatherSeverity) {
    if (maxWeatherColor === '#1c4595' || maxWeatherColor === '#3498db') return 'blue';
    if (maxWeatherSeverity === 2) return "red";
    if (maxWeatherSeverity === 1) return "yellow";
    return "green";
  },

  _getHourlyDataForGraphs(weatherObj, startIdx) {
    let hourly = weatherObj?.days?.[startIdx]?.hourly;
    if ((!hourly || hourly.length === 0) && weatherObj?.days) {
      const dayWithHourly = weatherObj.days.find(d => d.hourly && d.hourly.length > 0);
      if (dayWithHourly) hourly = dayWithHourly.hourly;
    }
    return hourly || [];
  },

  _generateGraphs(hourly) {
    if (hourly.length === 0) return { temperatureGraphHtml: "", rainGraphHtml: "", windGraphHtml: "" };
    return {
      temperatureGraphHtml: VisualizationService.generateTemperatureGraphSvg(hourly),
      rainGraphHtml: VisualizationService.generateRainGraphSvg(hourly),
      windGraphHtml: VisualizationService.generateWindGraphSvg(hourly)
    };
  },

  _getJournalConfig(duration) {
    return {
      isSimpleTrip: (duration === 'quick'),
      activePhases: [
        { id: 'setup', title: 'Intro', icon: '📸', sections: ['journal-entry-title-section', 'tags-section', 'visual-memories-section', 'reflections-section'] },
        { id: 'logistics', title: 'Stats', icon: '📊', sections: ['activity-logistics-section', 'pack-weight-analysis-section'] },
        { id: 'vibe', title: 'Vibe', icon: '✨', sections: ['vibe-conditions-section', 'location-feedback-section'] },
        { id: 'performance', title: 'Gear', icon: '⚙️', sections: ['technical-performance-section'] },
        { id: 'resources', title: 'Supply', icon: '💧', sections: ['resources-fuel-section'] },
        { id: 'extras', title: 'Extras', icon: '⛺', sections: ['overnight-experience-section', 'canine-companion-section'] },
        { id: 'review', title: 'Summary', icon: '🏁', sections: ['journal-review-section'] }
      ]
    };
  },

  _getPulseNextChangeText(weatherObj, isNight, startIdx, isHighIntensity) {
    if (!weatherObj || weatherObj.isManual || startIdx > 0) return "Conditions stable.";

    let nextChangeText = "Conditions stable.";
    const dayData = weatherObj.days[startIdx];

    if (dayData && dayData.hourly) {
      const firstHazard = dayData.hourly.find(h => WeatherProcessingService.getWeatherSeverity(h.slot, isHighIntensity).severity > 0);
      if (firstHazard) {
        const sev = WeatherProcessingService.getWeatherSeverity(firstHazard.slot, isHighIntensity);
        nextChangeText = `<span style="color: ${sev.color}; font-weight: bold;">${firstHazard.time}: ${sev.reason}</span>`;
      }
    }
    return nextChangeText;
  },

  _prepareSkyTimelineContent(html) {
    if (!html) return "";
    return html; // Return HTML directly, footer is now added where SkyTimelineUI.render is called
  }, // No change here

  _prepareEnvTactics(html) {
    if (!html) return "";
    const footer = `<div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
                   `📍 Environment and camping tips.</div>`;
    return html.replace('</details>', footer + '</details>');
  },

  _prepareEssentials(list) {
    if (!list || list.length === 0) return "";
    const items = list.slice(0, 8).map(i => `<div style="font-size:11px; padding:2px 0; border-bottom:1px solid rgba(255,255,255,0.03);">• ${i.name}</div>`).join('');
    return `<details class="sit-rep-details" data-id="gear-checklist">` +
      `<summary style="color: ${SituationReportView.getCategoryColor('base')}">SUMMARY_ICON GEAR CHECKLIST</summary>` +
      `<div style="margin-top:8px;">${items}</div>` +
      `<div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
        `📍 Essential equipment and gear for this trip.` +
      `</div>` +
      `</details>`;
  },

  // New internal helpers for STANDALONE sections (these return full HTML blocks with embedded icons)
  _prepareNutritionStandalone(nut) {
    if (!nut) return "";
    const nutColor = SituationReportView.getCategoryColor('nutrition');
    const content = `&nbsp;&nbsp;&nbsp;💧 <b>Human Water:</b> ${nut.humanWater.toFixed(1)}L<br>` +
                    `&nbsp;&nbsp;&nbsp;🍎 <b>Human Calories:</b> ${nut.humanCals.toLocaleString()} kcal` +
                    (nut.totalDogWater > 0 ? `<br>&nbsp;&nbsp;&nbsp;🐾 <b>Dog Water:</b> ${nut.totalDogWater.toFixed(1)}L` : "");
    return `<details class="sit-rep-details">` +
      `<summary style="color: ${nutColor}">SUMMARY_ICON NUTRITION</summary>` +
      `<div style="margin-top:8px;">${content}</div>` +
      `<div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
        `📍 Suggested needs for your trip duration and intensity.` +
      `</div>` +
      `</details>`;
  },

  _prepareTechnicalSummaryStandalone(notes) {
    if (!notes) return "";
    const intelColor = SituationReportView.getCategoryColor('intel');
    return `<details class="sit-rep-details">` +
      `<summary style="color: ${intelColor}">SUMMARY_ICON TRIP SUMMARY</summary>` +
      `<div style="margin-top:8px; font-size:10px; font-family:monospace; white-space:pre-wrap; background:rgba(0,0,0,0.2); padding:8px; border-radius:4px;">${notes.substring(0, 350)}...</div>` +
      `<div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
        `📍 A summary of your trip details for your journal.` +
      `</div>` +
      `</details>`;
  },

  _getWeatherCheckSlot(weatherObj, duration, startIdx) {
    const mDay1 = weatherObj.days[startIdx];
    if (duration === 'quick') return (startIdx === 0) ? weatherObj.current : mDay1.start;
    if (duration === 'overnight') return mDay1.cold;
    return mDay1.peak;
  },

  _scanHazards(weatherObj, check, duration, startIdx, isHighIntensity) {
    let hazardsByDate = {}, maxWeatherSeverity = WeatherProcessingService.getWeatherSeverity(check, isHighIntensity).severity, maxWeatherColor = WeatherProcessingService.getWeatherSeverity(check, isHighIntensity).color;
    let filteredSlots = [check];
    
    if (weatherObj?.days?.[startIdx]) {
      const d1 = weatherObj.days[startIdx];
      
      // Base slots: Always include the start of the mission
      const scanSlots = [
        { 
          slot: (startIdx === 0 ? weatherObj.current : d1.start), 
          label: (startIdx === 0 ? "Now" : "Start"), 
          time: (startIdx === 0 ? "Now" : d1.startTime),
          dateLabel: d1.dateLabel 
        }
      ];
      
      // Include thermal extremes for relevant durations
      if (duration === 'overnight') {
        scanSlots.push({ slot: d1.cold, label: "Night Low", time: d1.coldTime, dateLabel: d1.dateLabel });
        scanSlots.push({ slot: d1.peak, label: "Day 1 Peak", time: d1.peakTime, dateLabel: d1.dateLabel });
      } else if (duration === 'day') {
        scanSlots.push({ slot: d1.peak, label: "Peak Window", time: d1.peakTime, dateLabel: d1.dateLabel });
      }
      
      // Add hourly windows for detail
      if (d1.hourly) {
        d1.hourly
          .filter(h => duration !== 'quick' || h.delta <= 4)
          .forEach(h => scanSlots.push({ slot: h.slot, label: `+${h.delta}h`, time: h.time, dateLabel: d1.dateLabel }));
      }

      // Comprehensive scan for Day 2 if overnight
      if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
        const d2 = weatherObj.days[startIdx + 1];
        scanSlots.push({ slot: d2.cold, label: "Night Window", time: d2.coldTime, dateLabel: d2.dateLabel });
        scanSlots.push({ slot: d2.peak, label: "Day 2 Peak", time: d2.peakTime, dateLabel: d2.dateLabel });
        if (d2.hourly) d2.hourly.forEach(h => scanSlots.push({ slot: h.slot, label: `Day 2 Window`, time: h.time, dateLabel: d2.dateLabel }));
      }

      let maxR = 0, maxW = 0;
      scanSlots.forEach(item => {
        if (!item.slot) return;
        filteredSlots.push(item.slot);
        maxR = Math.max(maxR, parseInt(item.slot.rain || 0));
        maxW = Math.max(maxW, parseInt(item.slot.wind || 0));

        const sevObj = WeatherProcessingService.getWeatherSeverity(item.slot, isHighIntensity);

        // For Quick mode, force inclusion of hourly windows to show forecast progression
        let displaySev = sevObj;
        if (duration === 'quick' && sevObj.severity === 0 && (item.label.includes("+") || item.label === "Now")) {
          displaySev = { 
            severity: 0, 
            reason: `${item.slot.condition} (${item.slot.temp}º)`, 
            color: "rgba(255,255,255,0.7)" 
          };
        }

        if (displaySev.severity > 0 || (duration === 'quick' && displaySev.reason)) {
          if (!hazardsByDate[item.dateLabel]) hazardsByDate[item.dateLabel] = [];
          if (!hazardsByDate[item.dateLabel].some(e => e.time === item.time)) {
            hazardsByDate[item.dateLabel].push({ ...item, sev: displaySev });
          }
        }
        if (sevObj.severity > maxWeatherSeverity) {
          maxWeatherSeverity = sevObj.severity;
          maxWeatherColor = sevObj.color;
        }
      });
      
      // Sort hazards chronologically before returning
      Object.keys(hazardsByDate).forEach(date => {
        hazardsByDate[date].sort((a, b) => {
          if (a.time === "Now") return -1;
          if (b.time === "Now") return 1;
          return a.time.localeCompare(b.time);
        });
      });

      return { hazardSlot: check, hazardsByDate, maxWeatherSeverity, maxWeatherColor, filteredSlots, maxRain: maxR, maxWind: maxW };
    }
    return { hazardSlot: check, hazardsByDate, maxWeatherSeverity, maxWeatherColor, filteredSlots, maxRain: 0, maxWind: 0 };
  },

  /**
   * Determines the background image URL for the Environmental Trends card based on dominant weather hazard.
   * @param {Object} weatherObj - The full weather object.
   * @param {Object} check - The primary weather check slot.
   * @param {string} duration - Mission duration.
   * @param {number} startIdx - Start day index.
   * @param {boolean} isHighIntensity - Whether the activity is high intensity.
   * @returns {string} URL for the background image.
   */
  _getEnvironmentalTrendsBackgroundImage(weatherObj, check, duration, startIdx, isHighIntensity) {
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    let imageUrl = 'https://images.unsplash.com/photo-1534088568595-a066f410bcda?auto=format&fit=crop&w=1200&q=80'; // Default: generic tech/data

    let maxRain = 0, maxWind = 0, minTemp = 999, maxTemp = -999;
    const filteredSlots = weatherObj?.days?.[startIdx]?.hourly || [];

    if (filteredSlots.length > 0) {
        filteredSlots.forEach(slot => {
            if (!slot) return;
            maxRain = Math.max(maxRain, parseInt(slot.rain ?? 0));
            maxWind = Math.max(maxWind, parseInt(slot.wind ?? 0));
            minTemp = Math.min(minTemp, parseInt(slot.temp ?? 0));
            maxTemp = Math.max(maxTemp, parseInt(slot.temp ?? 0));
        });
    } else {
        maxRain = parseInt(check.rain ?? 0);
        maxWind = parseInt(check.wind ?? 0);
        minTemp = parseInt(check.temp ?? 0);
        maxTemp = parseInt(check.temp ?? 0);
    }

    if (maxRain >= T.RAIN_CRITICAL) imageUrl = 'https://images.unsplash.com/photo-1515694346937-94d85e41e6f0?auto=format&fit=crop&w=1200&q=80'; // Heavy Rain
    else if (maxWind >= T.WIND_CRITICAL) imageUrl = 'https://images.unsplash.com/photo-1508849789987-4e5333c12b78?auto=format&fit=crop&w=1200&q=80'; // High Wind
    else if (minTemp <= T.THERMAL_CRITICAL_LOW) imageUrl = 'https://images.unsplash.com/photo-1517299321609-52687b731673?auto=format&fit=crop&w=1200&q=80'; // Extreme Cold
    else if (maxTemp >= T.THERMAL_CRITICAL_HIGH) imageUrl = 'https://images.unsplash.com/photo-1532105956626-9569c0360201?auto=format&fit=crop&w=1200&q=80'; // Extreme Heat
    else if (maxRain >= T.RAIN_ADVISORY) imageUrl = 'https://images.unsplash.com/photo-1530569228994-71b562727b8b?auto=format&fit=crop&w=1200&q=80'; // Moderate Rain
    else if (maxWind >= T.WIND_ADVISORY) imageUrl = 'https://images.unsplash.com/photo-1508849789987-4e5333c12b78?auto=format&fit=crop&w=1200&q=80'; // Moderate Wind
    else if (minTemp < T.THERMAL_ADVISORY_LOW) imageUrl = 'https://images.unsplash.com/photo-1517299321609-52687b731673?auto=format&fit=crop&w=1200&q=80'; // Cold Advisory
    else if (maxTemp > T.THERMAL_ADVISORY_HIGH_NORMAL) imageUrl = 'https://images.unsplash.com/photo-1532105956626-9569c0360201?auto=format&fit=crop&w=1200&q=80'; // Warm Advisory

    return imageUrl;
  },

  _preparePulse(weatherObj, isNight, startIdx, isHighIntensity) {
    if (!weatherObj || weatherObj.isManual || startIdx > 0) return "";

    let nextChangeText = "Conditions stable.";
    const dayData = weatherObj.days[startIdx];

    if (dayData && dayData.hourly) {
      const firstHazard = dayData.hourly.find(h => SituationReportView.getWeatherSeverity(h.slot, isHighIntensity).severity > 0);
      if (firstHazard) {
        const sev = SituationReportView.getWeatherSeverity(firstHazard.slot, isHighIntensity);
        nextChangeText = `<span style="color: ${sev.color}; font-weight: bold;">${firstHazard.time}: ${sev.reason}</span>`;
      }
    }

    return SituationReportView.renderPulse(weatherObj.current, nextChangeText, isNight);
  },

  _prepareVisibility(weatherObj, startIdx, duration, isNightMission, isLowVisibility, visibilityDetail) {
    if (!isNightMission && !isLowVisibility) return "";
    return SituationReportView.renderVisibility({
      icon: isLowVisibility ? "🌫️" : "🌙",
      title: isLowVisibility ? "VISIBILITY HAZARD" : (isNightMission ? "NIGHT MISSION" : "VISIBILITY"),
      color: isNightMission ? "#9b59b6" : "#a29bfe",
      detail: visibilityDetail
    });
  },

  _getGeneralTripAdvice(score) {
    if (score >= 80) return "Favorable conditions. Enjoy your trip!";
    if (score >= 60) return "Moderate challenges expected. Stay alert.";
    if (score >= 40) return "Significant challenges predicted. Plan carefully.";
    if (score < 40) return "Tough conditions ahead. Take extra care.";
    return "Status unknown.";
  },

  _compileJournalNotes(location, dateLabels, activity, duration, score, targetTemp, gearRange, check, maxWind, maxRain, primaryAstro, totalList, nutrition, advice) {
    const dateStr = dateLabels.map(d => d.date).join(" / ");
    let notes = `TRIP LOG: ${activity.toUpperCase()}\n`;
    notes += `Location: ${location} | Window: ${dateStr} (${duration})\n`;
    notes += `Trip Score: ${score.value}/100\n`;
    notes += `------------------------------------------\n`;
    notes += `METRICS:\n`;
    notes += `- Target Feel: ${targetTemp}°C (${gearRange})\n`;
    notes += `- Current: ${check.temp}°C, ${check.condition}\n`;
    notes += `- Peaks: Wind ${maxWind}km/h | Rain ${maxRain}%\n`;
    notes += `- Celestial: ${primaryAstro}\n\n`;
    notes += `PLANNING:\n${advice.replace(/<[^>]*>?/gm, '')}\n\n`;
    notes += `TRIP DETAILS:\n`;
    notes += `- Pack Weight: ${totalList.reduce((acc, i) => acc + (i.weight || 0), 0).toFixed(2)}kg\n`;
    notes += `- Hydration: ${nutrition.humanWater.toFixed(1)}L\n`;
    notes += `- Nutrition: ${nutrition.humanCals.toLocaleString()} kcal\n`;
    return notes;
  },

  /**
   * Calculates remaining daylight until sunset.
   */
  _calculateDaylightRemaining(weatherObj, startIdx, isCurrentlyNight, sunsetTime, missionStartTime) {
    if (isCurrentlyNight || !sunsetTime || missionStartTime >= sunsetTime) return "";
    
    const diffMs = (sunsetTime - missionStartTime) * 1000;
    if (diffMs <= 0) return "";
    
    const hours = Math.floor(diffMs / 3600000);
    const mins = Math.round((diffMs % 3600000) / 60000);
    return `${hours}h ${mins}m`;
  }
};