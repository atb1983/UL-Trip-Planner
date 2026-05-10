/**
 * SituationReportPresenter: Coordinates data between the Planner and the View.
 */
const SituationReportPresenter = {
  prepare(context) {
    const { weatherObj, duration, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput, totalList, packedItems, nutrition, result, weatherRefreshedOnUnlock } = context;
    const startIdx = parseInt(startDate) || 0; // Ensure startDate is parsed from context
    let skyTimelineHtml = ""; // Initialize early to prevent ReferenceError
    let primaryAstroEventSummary = 'No special events.';
    let primaryEvent = null;
    const astroEvents = weatherObj?.astroEvents || [];

    // Populate Sky Awareness Timeline if forecast data is available
    if (weatherObj && weatherObj.days && weatherObj.days[startIdx]) {
      const d1 = weatherObj.days[startIdx];
      
      // Filter to only the single closest relevant astro event for the timeline summary
      const { activeToday, nextEvent } = SkyTimelineUI._filterAstroEvents(astroEvents, new Date(d1.dt * 1000));
      primaryEvent = activeToday || nextEvent;
      const filteredAstro = primaryEvent ? [primaryEvent] : [];

      if (primaryEvent) {
        const eventDate = new Date(primaryEvent.date);
        const formattedDate = eventDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        primaryAstroEventSummary = `${primaryEvent.name} (${formattedDate})`;
      }

      try {
        if (d1.hourly && d1.hourly.length > 0) {
          const coords = (weatherObj.rawOpenWeatherMapData && weatherObj.rawOpenWeatherMapData.current) 
            ? weatherObj.rawOpenWeatherMapData.current.coord 
            : { lat: 40.41, lon: -3.70 }; // Default fallback for manual/mock modes
          skyTimelineHtml = SkyTimelineUI.render(
            d1.hourly, 
            d1.sunsetRaw, 
            d1.sunriseRaw, 
            weatherObj.moonPhase, 
            coords,
            filteredAstro, // Only pass the nearest event
            // Ensure context for emoji provider is bound correctly
            // This is a common pattern for passing methods as callbacks
            SituationReportView.getWeatherEmoji.bind(SituationReportView), 
            duration
          );
          skyTimelineHtml += `<div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
                             `📍 Celestial event tracking and astronomical windows.</div>`;
        } else {
          skyTimelineHtml = `<div style="padding: 10px; opacity: 0.6; font-size: 11px; text-align: center; border: 1px dashed rgba(255,255,255,0.1); border-radius: 8px;">Sky Timeline unavailable: No hourly data for this window.</div>`;
        }
      } catch (e) {
        console.error("Sky Timeline Error:", e);
        skyTimelineHtml = `<div style="padding: 10px; background: rgba(255,0,0,0.1); border: 1px solid #ff7675; border-radius: 8px; color: #ff7675; font-size: 12px; margin-bottom: 15px;">⚠️ <b>Sky Timeline Error:</b> ${e.message}</div>`;
      }
    }

    const check = this._getWeatherCheckSlot(weatherObj, duration, startIdx);
    const act = activity.toLowerCase();
    const isHighIntensity = act.includes("running") || act.includes("cycling");

    const modeLabel = weatherMode === 'mock' ? "Simulation" : "Live Outlook"; // No change here
    const { hazardSlot, hazardsByDate, maxWeatherSeverity, maxWeatherColor, filteredSlots, maxRain, maxWind } = this._scanHazards(weatherObj, check, duration, startIdx, isHighIntensity);
    
    const isLowVisibility = (check.condition || "").toLowerCase().includes("fog") || (check.condition || "").toLowerCase().includes("mist");
    const missionStartTime = (check && check.dt) || (weatherObj && weatherObj.dt) || (Date.now() / 1000);

    // Use the specific day's sunset if available, fallback to today's
    const sunsetTime = (weatherObj && weatherObj.days && weatherObj.days[startIdx]) 
      ? weatherObj.days[startIdx].sunsetRaw 
      : (weatherObj ? weatherObj.sunsetRaw : 0);
    
    // Differentiate between "Currently Dark" (for UI) and "Mission Involves Darkness" (for safety/score)
    const isCurrentlyNight = weatherObj && !weatherObj.isManual && startIdx === 0 && (missionStartTime > sunsetTime || missionStartTime < (weatherObj.sunriseRaw || 0));
    const missionDurationHrs = duration === 'quick' ? 3 : (duration === 'day' ? 8 : 14);
    const crossesIntoNight = sunsetTime > 0 && startIdx === 0 && missionStartTime < sunsetTime && (missionStartTime + missionDurationHrs * 3600) > sunsetTime;
    const isNightMission = isCurrentlyNight || crossesIntoNight || (duration === 'overnight' && startIdx === 0);

    let nightMinutes = 0;
    if (isCurrentlyNight) {
      if (missionStartTime < (weatherObj.sunriseRaw || 0)) {
        // Mission starts before sunrise
        nightMinutes = Math.min(missionDurationHrs * 60, ((weatherObj.sunriseRaw || 0) - missionStartTime) / 60);
      } else {
        // Mission starts after sunset
        nightMinutes = missionDurationHrs * 60;
      }
    } else if (crossesIntoNight) {
      nightMinutes = Math.max(0, ((missionStartTime + missionDurationHrs * 3600) - sunsetTime) / 60);
    } else if (duration === 'overnight') {
      nightMinutes = 480; // Default substantial night block for overnight
    }

    const visibilityDetail = crossesIntoNight ? "Mission extends into darkness." : (isCurrentlyNight ? "Ambient light is zero." : "Fog reduces contrast.");
    const nightContext = { isCurrentlyNight, isNightMission, visibilityDetail };

    const score = MissionPlanner.calculateScore({
       isHighIntensity, weatherObj, duration, startDate, check, isNight: isNightMission, nightMinutes, hasHeadlamp, isLowVisibility, filteredSlots, sleepMode 
    });
    
    let d1Info = getMissionDayLabel(startIdx);
    if (duration === 'quick') {
      // For Quick missions, always label the primary day as "MISSION WINDOW"
      // and use a generic icon, regardless of startIdx.
      d1Info = { name: "MISSION WINDOW", icon: "🗓️", color: d1Info.color };
    }

    const dateLabels = [{ 
      date: weatherObj.days[startIdx].dateLabel, 
      label: d1Info.name, 
      icon: d1Info.icon,
      weekday: weatherObj.days[startIdx].weekday,
      sunrise: weatherObj.days[startIdx].sunrise,
      sunset: weatherObj.days[startIdx].sunset
    }];
    
    if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
      const d2Offset = startIdx + 1;
      dateLabels.push({ 
        date: weatherObj.days[d2Offset].dateLabel, 
        label: getMissionDayLabel(d2Offset).name, 
        icon: "🌙",
        weekday: weatherObj.days[d2Offset].weekday,
        sunrise: weatherObj.days[d2Offset].sunrise,
        sunset: weatherObj.days[d2Offset].sunset
      });
    }

    const isMuddy = (weatherObj && weatherObj.recentRain) || maxRain >= 40;
    const terrainMsg = isMuddy ? (act.includes("cycl") ? "Slippery tarmac & Muddy trails." : "Muddy trails.") : "";
    const isULloadout = sleepMode === 'ultralight';
    const T = APP_CONSTANTS.SCORE_THRESHOLDS; // Uses APP_CONSTANTS
    const isChilly = targetTemp < T.THERMAL_ADVISORY_LOW;
    const isFreezing = targetTemp <= T.THERMAL_CRITICAL_LOW;
    const hThreshold = isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;
    const isHot = (weatherObj?.current?.temp >= hThreshold) || filteredSlots.some(s => parseInt(s.temp) >= hThreshold);

    let tacticalAdvice = (maxRain > 70) ? "High intensity rain cells predicted." : (maxRain >= 40 ? "Heavy rain predicted." : "No tactical adjustments.");
    if (maxWind >= 30) tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `🚩 <b>High wind impact.</b>`;
    else if (maxWind >= 15) tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `🚩 <b>Breezy conditions.</b>`;
    if (isHot) tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `☀️ <b>High UV & Heat.</b>`;

    if (isFreezing) tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `🧊 <b>Freezing conditions.</b>`;
    else if (isChilly) tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `❄️ <b>Chilly windows.</b>`;

    if (isMuddy) tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `⚠️ <b>${terrainMsg}</b>`;
    if (isULloadout) tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `⚠️ <b>Minimalist loadout system.</b>`;

    // Suggest Ultralight if conditions are ideal
    const condition = (check.condition || "").toLowerCase();
    if (condition.includes("clear") && check.temp > 15 && !isULloadout) {
      tacticalAdvice = tacticalAdvice.replace("No tactical adjustments.", "") + `💡 <b>Ultralight loadout suggested.</b>`;
    }

    const gearLogistics = {
      clothing: (maxRain >= 40 || maxWind >= 30) ? '<b style="color: #e67e22;">Full Technical Shell</b>' : (maxWind >= 15 ? '<b style="color: #e67e22;">Windbreaker / Shell</b>' : (isHot ? '<b style="color: #e67e22;">Sun Hoodie & Suncream</b>' : "Standard layers")),
      advice: tacticalAdvice,
      gearRange, minTemp: targetTemp,
      sleepTxt: ` using <b ${isULloadout ? 'style="color: #f1c40f;"' : ''}>${sleepMode}</b> loadout system`
    };

    // Determine a primary weather condition for clothing icon
    let clothingWeatherIcon = "";
    let clothingWeatherTooltip = "";
    if (maxRain >= 40) { clothingWeatherIcon = "🌧️"; clothingWeatherTooltip = "Heavy Rain Predicted"; }
    else if (maxWind >= 30) { clothingWeatherIcon = "🚩"; clothingWeatherTooltip = "High Wind Impact"; }
    else if (isHot) { clothingWeatherIcon = "🥵"; clothingWeatherTooltip = "High UV & Heat"; }
    else if (targetTemp <= T.THERMAL_CRITICAL_LOW) { clothingWeatherIcon = "🧊"; clothingWeatherTooltip = "Freezing Conditions"; }
    else if (isChilly) { clothingWeatherIcon = "❄️"; clothingWeatherTooltip = "Chilly Windows"; }
    else { clothingWeatherIcon = "👕"; clothingWeatherTooltip = "Standard Clothing Conditions"; }

    // Build comprehensive weather tooltip with full persisted data
    const weatherTemp = Math.round(check.temp || targetTemp || 0);
    const weatherCondition = check.condition || "N/A";
    const weatherWind = Math.round(check.wind || 0);
    const weatherHumidity = check.humidity ? Math.round(check.humidity) : "N/A";
    const weatherRain = maxRain ? Math.round(maxRain) : "0";
    const weatherFeelsLike = check.feelsLike ? Math.round(check.feelsLike) : weatherTemp;
    
    const fullWeatherTooltip = `${clothingWeatherTooltip}\n\nTemperature: ${weatherTemp}°C (feels ${weatherFeelsLike}°C)\nWind: ${weatherWind} km/h\nHumidity: ${weatherHumidity}%\nPrecipitation: ${weatherRain}%\nCondition: ${weatherCondition}`;

    gearLogistics.weatherIcon = clothingWeatherIcon;
    gearLogistics.weatherTooltip = fullWeatherTooltip;

    // Collect names of items explicitly rendered in Clothing, Dog, and Sleep sections
    const renderedItemNames = new Set();

    // From Clothing
    for (const key in result.clothing) {
      const itemValue = result.clothing[key];
      if (itemValue && itemValue !== "-" && itemValue !== "Standard layers") {
        itemValue.split('+').forEach(part => {
          const cleanName = part.replace(/<[^>]*>?/gm, '').trim().toLowerCase();
          if (cleanName) renderedItemNames.add(cleanName);
        });
      }
    }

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

    // Ensure "Mock City" is used when in simulation mode
    const location = (weatherMode === 'mock') ? "🧪 Mock City" : (cityInput || (weatherObj && weatherObj.location) || "Manual Location");
    const updatedText = (weatherObj && !weatherObj.isManual && startIdx === 0 && weatherObj.lastUpdated) ? `Updated: ${weatherObj.lastUpdated}` : "";
    
    // Indicate if weather was refreshed due to an unlock
    const updateInfo = weatherRefreshedOnUnlock 
      ? `🔄 Forecast Refreshed • ${updatedText}` 
      : updatedText;
      
    let missionArrivalText = "";
    if (startIdx > 0 && weatherObj.days[startIdx]) {
      const diffSec = weatherObj.days[startIdx].dt - (Date.now() / 1000);
      if (diffSec > 0) missionArrivalText = `${Math.floor(diffSec / 3600)}h ${Math.floor((diffSec % 3600) / 60)}m`;
    }
    
    const isOvernightTrip = duration === 'overnight';
    const envTacticsHtml = SituationReportView.renderEnvTacticsContent(
      weatherObj.moonPhase,
      check.windDeg,
      isOvernightTrip,
      check.wind,
      check.temp,
      check.humidity,
      new Date(weatherObj.dt * 1000).getUTCMonth(),
      weatherObj.moonrise,
      weatherObj.moonset,
      check.rain,
      weatherObj.recentRain
    );

    // Granular Intensity Indicator (Walk: 1, Hike: 2, Run/Cycle: 4)
    const intensityMap = { 'walk': 1, 'hike': 2, 'run': 3, 'cycling': 3 };
    const baseAct = act.includes('run') ? 'run' : (act.includes('cycl') ? 'cycling' : (act.includes('hike') ? 'hike' : 'walk')); // Changed cycling from 4 to 3
    const level = intensityMap[baseAct] || 1;
    const intensityIndicator = (isHighIntensity ? (act.includes('run') ? "🏃" : "🚴") : "🥾") + ` <span style="letter-spacing: -2px; margin-left: 5px; opacity: 0.7;">${"⚡".repeat(level)}</span>`;

    const journalTechNotes = this._compileJournalNotes(location, dateLabels, activity, duration, score, targetTemp, gearRange, check, maxWind, maxRain, primaryAstroEventSummary, totalList, nutrition, gearLogistics.advice);
    const adviceList = getHazardAdvice({ check, weatherObj, isHighIntensity, dogComing, duration, isNight: nightContext.isNightMission, missionScore: score.missionScore, startIdx, targetTemp, hasHeadlamp, activity, sleepMode });
    const adviceHtml = adviceList.map(a => SituationReportView.renderCard(a.text, a.type, a.title)).join("");

    const warningCount = adviceList.filter(a => a.type !== 'tip').length;
    const tipCount = adviceList.filter(a => a.type === 'tip').length;

    const intelSummary = maxWeatherSeverity === 2 ? "⚠️ CRITICAL" : (warningCount > 0 ? `⚠️${warningCount}` : "STABLE");
    const tipsSummary = tipCount > 0 ? `${tipCount} TIP${tipCount !== 1 ? 'S' : ''}` : "STABLE";

    const daylightInfo = (startIdx === 0) ? this._calculateDaylightRemaining(weatherObj, startIdx, nightContext.isCurrentlyNight, sunsetTime, missionStartTime) : missionArrivalText;
    const pulseContentHtml = SituationReportView.renderPulseContent(weatherObj.current, this._getPulseNextChangeText(weatherObj, nightContext.isCurrentlyNight, startIdx, isHighIntensity), nightContext.isCurrentlyNight, daylightInfo, startIdx > 0);
    const timelineContentHtml = SituationReportView.renderTimelineContent(hazardsByDate, dateLabels, weatherObj, duration);
    const visibilityContentHtml = SituationReportView.renderVisibilityContent({ icon: isLowVisibility ? "🌫️" : "🌙", title: isLowVisibility ? "VISIBILITY HAZARD" : (nightContext.isNightMission ? "NIGHT MISSION" : "VISIBILITY"), color: nightContext.isNightMission ? "#9b59b6" : "#a29bfe", detail: nightContext.visibilityDetail });
    const gearLogicContentHtml = SituationReportView.renderGearLogisticsContent(gearLogistics);
    const envTacticsContentHtml = SituationReportView.renderEnvTacticsContent(weatherObj.moonPhase, check.windDeg, duration === 'overnight', check.wind, check.temp, check.humidity, new Date(weatherObj.dt * 1000).getUTCMonth(), weatherObj.moonrise, weatherObj.moonset, check.rain, weatherObj.recentRain);
    
    const coords = (weatherObj.rawOpenWeatherMapData && weatherObj.rawOpenWeatherMapData.current) ? weatherObj.rawOpenWeatherMapData.current.coord : { lat: 40.41, lon: -3.70 };
    const celestialOutlookContentHtml = SituationReportView.renderCelestialOutlookContent(primaryEvent, skyTimelineHtml, coords);
    
    const adviceContentHtml = SituationReportView.renderAdviceSectionContent(adviceHtml);
    const essentialsContentHtml = SituationReportView.renderEssentialsContent(essentials);
    const extrasContentHtml = SituationReportView.renderExtrasContent(result.clothing.extra, result.dog.extra);
    const forecastContentHtml = SituationReportView.renderForecastContent(weatherObj.days || []);

    const environmentalTrendsBg = this._getEnvironmentalTrendsBackgroundImage(weatherObj, check, duration, startIdx, isHighIntensity);

    // Generate graph HTML
    let temperatureGraphHtml = "";
    let rainGraphHtml = "";
    let windGraphHtml = "";
    
    // Robust hourly data lookup: try selected day first, fallback to first available block in forecast
    let hourlyDataForGraphs = weatherObj?.days?.[startIdx]?.hourly;
    if ((!hourlyDataForGraphs || hourlyDataForGraphs.length === 0) && weatherObj?.days) {
        const dayWithHourly = weatherObj.days.find(d => d.hourly && d.hourly.length > 0);
        if (dayWithHourly) hourlyDataForGraphs = dayWithHourly.hourly;
    }

    if (hourlyDataForGraphs && hourlyDataForGraphs.length > 0) {
      temperatureGraphHtml = VisualizationService.generateTemperatureGraphSvg(hourlyDataForGraphs);
      rainGraphHtml = VisualizationService.generateRainGraphSvg(hourlyDataForGraphs);
      windGraphHtml = VisualizationService.generateWindGraphSvg(hourlyDataForGraphs);
    }

    const envTrendsContentHtml = SituationReportView.renderEnvironmentalTrendsContent(temperatureGraphHtml, rainGraphHtml, windGraphHtml);

    // Prepare Grouped Loadout for PDF and persistent Gear view
    const categories = [
      { id: 'clothing', label: '🧥 Clothing', color: '#e67e22' },
      { id: 'dog', label: '🐾 Canine Gear', color: '#9b59b6' },
      { id: 'sleep', label: '🛌 Sleep System', color: '#8b5cf6' },
      { id: 'nutrition', label: '🍎 Nutrition', color: '#2ecc71' },
      { id: 'safety', label: '🩹 Safety', color: '#e74c3c' },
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

    const totalPackWeight = totalList.reduce((acc, i) => acc + (i.weight || 0), 0).toFixed(2);
    const ulTarget = context.ulTarget || 5.0;
    const equipmentLoadoutHtml = SituationReportView.renderEquipmentLoadout(grouped, categories);
    const nutritionSummaryHtml = SituationReportView.renderNutritionSummary(nutrition, totalPackWeight, ulTarget);

    // 3. Prepare the grid HTML for the interactive cards
    const sections = [
      `<div id="weather-card-placeholder"></div>`, // Weather Card
      `<div id="tactical-pulse-card-placeholder"></div>`, // Tactical Pulse Card      
      `<div id="environmental-trends-card-placeholder"></div>`, // Environmental Trends Card
      `<div id="pitch-assistant-card-placeholder"></div>`, // Pitch Assistant Card
      `<div id="essentials-card-placeholder"></div>`, // Essentials Card
      `<div id="extras-card-placeholder"></div>`, // Extras Card
      `<div id="sky-timeline-card-placeholder"></div>`, // Sky Timeline Card
      `<div id="advice-tips-card-placeholder"></div>` // Advice & Tips Card
    ].filter(s => !!s);

    const intelIcon = '🛡️';
    // Dynamically update the Trip Intel title to include the warning counter
    const sectionsConfig = APP_CONSTANTS.SECTIONS_CONFIG.map(cfg => 
      (cfg.id === 'trip-logic' && warningCount > 0) ? { ...cfg, title: `${cfg.title} ⚠️${warningCount}` } : cfg
    );

    const sectionsHtml = TripDashboardComponent.renderGrid(sections, ['📡', intelIcon, '📈', '🏕️', '🎒' + SituationReportView.renderPackAllIcon('essentials-card-placeholder'), '✚' + SituationReportView.renderPackAllIcon('extras-card-placeholder'), '🌌', '💡']);

    // Map severity to a thematic color name for CSS classes, 
    // but prefer the actual hazard color to distinguish Cold (Blue) from Danger (Red)
    const severityClass = maxWeatherColor === '#1c4595' || maxWeatherColor === '#3498db' ? 'blue' : (maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green"));

    return {
      briefing: { 
        score: { ...score, generalAdvice: this._getGeneralTripAdvice(score.value) }, 
        modeLabel, 
        location, 
        updateInfo, 
        severityColor: severityClass,
        currentWeather: {
          temp: Math.round(check.temp),
          condition: check.condition || "Clear",
          icon: WeatherProcessingService.getWeatherEmoji(check.condition, isCurrentlyNight)
        },
        moonEmoji: EnvironmentUtils.getMoonEmoji(weatherObj.moonPhase),
        isOvernight: duration === 'overnight',
        sections,
        sectionIcons: ['📡', intelIcon, '📈', '🏕️', '🎒', '✚', '🌌', '💡'],
        activity,
        duration,
        intensityIndicator,
        sleepMode,
        startDay: getMissionDayLabel(startIdx),
        crew: {
          userWeight,
          dogComing,
          dogWeight
        },
        sectionsConfig: sectionsConfig
      }, // Uses APP_CONSTANTS
      gearLogistics: gearLogistics,
      snapshots: {
        intel: intelSummary,
        pitch: isMuddy ? "⚠️ MUDDY" : "STABLE",
        sky: primaryAstroEventSummary !== 'No special events.' ? "✨ EVENT" : "STABLE",
        tips: tipsSummary
      },
      weather: weatherObj,
      pulseContentHtml: pulseContentHtml,
      timelineContentHtml: timelineContentHtml,
      visibilityContentHtml: visibilityContentHtml,
      gearLogicContentHtml: gearLogicContentHtml,
      envTacticsContentHtml: envTacticsContentHtml,
      celestialOutlookHtml: celestialOutlookContentHtml,
      adviceContentHtml: adviceContentHtml,
      essentialsContentHtml: essentialsContentHtml,
      extrasContentHtml: extrasContentHtml,
      envTrendsContentHtml: envTrendsContentHtml,
      equipmentLoadoutHtml: equipmentLoadoutHtml,
      nutritionSummaryHtml: nutritionSummaryHtml,
      forecastContentHtml: forecastContentHtml,
      environmentalTrendsBg: environmentalTrendsBg, // New: Pass dynamic background
      sectionsHtml: sectionsHtml,
      essentialsList: essentials,
      advice: adviceList,
      journalTechNotes: journalTechNotes.trim(),
      primaryAstroEventSummary: primaryAstroEventSummary, // Add to result for Client_Journal2.html
      actionButtonLabel: "COMMIT ADVENTURE" // Renamed from Finish/Deploy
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
                   `📍 Environmental strategy and technical pitch alignment.</div>`;
    return html.replace('</details>', footer + '</details>');
  },

  _prepareEssentials(list) {
    if (!list || list.length === 0) return "";
    const items = list.slice(0, 8).map(i => `<div style="font-size:11px; padding:2px 0; border-bottom:1px solid rgba(255,255,255,0.03);">• ${i.name}</div>`).join('');
    return `<details class="sit-rep-details" data-id="gear-checklist">` +
      `<summary style="color: ${SituationReportView.CATEGORY_COLORS.base}">SUMMARY_ICON GEAR CHECKLIST</summary>` +
      `<div style="margin-top:8px;">${items}</div>` +
      `<div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
        `📍 Critical equipment and essentials list for this mission.` +
      `</div>` +
      `</details>`;
  },

  // New internal helpers for STANDALONE sections (these return full HTML blocks with embedded icons)
  _prepareNutritionStandalone(nut) {
    if (!nut) return "";
    const content = `&nbsp;&nbsp;&nbsp;💧 <b>Human Water:</b> ${nut.humanWater.toFixed(1)}L<br>` +
                    `&nbsp;&nbsp;&nbsp;🍎 <b>Human Calories:</b> ${nut.humanCals.toLocaleString()} kcal` +
                    (nut.totalDogWater > 0 ? `<br>&nbsp;&nbsp;&nbsp;🐾 <b>Dog Water:</b> ${nut.totalDogWater.toFixed(1)}L` : "");
    return `<details class="sit-rep-details">` +
      `<summary style="color: ${SituationReportView.CATEGORY_COLORS.nutrition}">SUMMARY_ICON NUTRITION</summary>` +
      `<div style="margin-top:8px;">${content}</div>` +
      `<div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
        `📍 Calculated metabolic requirements for duration and intensity.` +
      `</div>` +
      `</details>`;
  },

  _prepareTechnicalSummaryStandalone(notes) {
    if (!notes) return "";
    return `<details class="sit-rep-details">` +
      `<summary style="color: ${SituationReportView.CATEGORY_COLORS.intel}">SUMMARY_ICON TECH SUMMARY</summary>` +
      `<div style="margin-top:8px; font-size:10px; font-family:monospace; white-space:pre-wrap; background:rgba(0,0,0,0.2); padding:8px; border-radius:4px;">${notes.substring(0, 350)}...</div>` +
      `<div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
        `📍 Exportable technical mission log for journal entry.` +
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
    if (score >= 40) return "Significant hazards predicted. Exercise caution.";
    if (score < 40) return "Critical risks detected. Reconsider your plans.";
    return "Status unknown.";
  },

  _compileJournalNotes(location, dateLabels, activity, duration, score, targetTemp, gearRange, check, maxWind, maxRain, primaryAstro, totalList, nutrition, advice) {
    const dateStr = dateLabels.map(d => d.date).join(" / ");
    let notes = `MISSION LOG: ${activity.toUpperCase()}\n`;
    notes += `Location: ${location} | Window: ${dateStr} (${duration})\n`;
    notes += `Safety Score: ${score.value}/100\n`;
    notes += `------------------------------------------\n`;
    notes += `METRICS:\n`;
    notes += `- Target Feel: ${targetTemp}°C (${gearRange})\n`;
    notes += `- Current: ${check.temp}°C, ${check.condition}\n`;
    notes += `- Peaks: Wind ${maxWind}km/h | Rain ${maxRain}%\n`;
    notes += `- Celestial: ${primaryAstro}\n\n`;
    notes += `TACTICS:\n${advice.replace(/<[^>]*>?/gm, '')}\n\n`;
    notes += `LOGISTICS:\n`;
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