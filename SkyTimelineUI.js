/**
 * SKY TIMELINE PLUGIN
 * Decoupled UI logic for the 24H visual sky outlook.
 */ 
const SkyTimelineUI = {
  render(hourly, sunsetRaw, sunriseRaw, moonPhase, coords, astroEvents, emojiProvider, durationHours = 24, location = "", isMock = false, missionWindow = null) {
    const handlers = this._getGlobalHandlersScript();
    if (!hourly || hourly.length === 0) return handlers;

    const now = Math.floor(Date.now() / 1000);
    const date = new Date(hourly[0].dt * 1000);
    
    // Calculate Day of Year for Seasonal Solar Declination
    const startOfYear = new Date(date.getFullYear(), 0, 0);
    const diff = date - startOfYear;
    const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));
    
    // Approx solar declination in radians
    const declination = 23.44 * Math.cos((360 / 365.25) * (dayOfYear + 10) * Math.PI / 180) * Math.PI / 180;
    const latRad = coords.lat * Math.PI / 180;

    // Golden hour duration scales based on the sun's angle of approach.
    // Near the poles or during solstices, the sun's path is shallower, lengthening twilight.
    const solarFactor = Math.cos(latRad) * Math.cos(declination);
    const goldenWindow = Math.min(10800, 3600 / Math.max(0.1, solarFactor));

    const daySeconds = 86400;
    const declDeg = (declination * 180 / Math.PI).toFixed(1);
    const twilightMins = Math.round(goldenWindow / 60);

    const nightC = THEME.ATMOSPHERE.NIGHT;
    const sunriseC = THEME.ATMOSPHERE.SUNRISE;
    const dayC = THEME.ATMOSPHERE.DAY;
    const sunsetC = THEME.ATMOSPHERE.SUNSET;

    // Anchor the timeline to the mission's logical start (00:00 for future trips) instead of the first data point
    const startDt = (missionWindow && missionWindow.start) ? missionWindow.start : hourly[0].dt;

    // Generate 24-hour Track Gradient
    const stops = [];
    const twilightDuration = goldenWindow + (2 * 3600); // Gradual 3-hour transition window
    for (let i = 0; i <= durationHours; i++) {
      const targetDt = startDt + (i * 3600);
      let effSunrise = sunriseRaw;
      let effSunset = sunsetRaw;
      while (targetDt > effSunset + 43200) { effSunrise += daySeconds; effSunset += daySeconds; }
      while (targetDt < effSunrise - 43200) { effSunrise -= daySeconds; effSunset -= daySeconds; }

      let color = nightC;
      const distSR = targetDt - effSunrise;
      const distSS = targetDt - effSunset;

      if (Math.abs(distSR) < twilightDuration) {
        color = (distSR < 0) 
          ? this._lerpColor(nightC, sunriseC, (distSR + twilightDuration) / twilightDuration)
          : this._lerpColor(sunriseC, dayC, distSR / twilightDuration);
      } else if (Math.abs(distSS) < twilightDuration) {
        color = (distSS < 0)
          ? this._lerpColor(dayC, sunsetC, (distSS + twilightDuration) / twilightDuration)
          : this._lerpColor(sunsetC, nightC, distSS / twilightDuration);
      } else if (targetDt >= (effSunrise + twilightDuration) && targetDt < (effSunset - twilightDuration)) {
        color = dayC;
      }
      stops.push(`${color} ${(i / durationHours * 100).toFixed(1)}%`);
    }
    const trackGradient = `linear-gradient(to right, ${stops.join(', ')})`;

    const missionHours = [];
    for (let i = 0; i < durationHours; i++) {
      const targetDt = startDt + (i * 3600);
      const closest = hourly.reduce((prev, curr) => 
        Math.abs(curr.dt - targetDt) < Math.abs(prev.dt - targetDt) ? curr : prev
      );
      
      // Sliding Solar Window: Adjust sunrise/sunset for the specific hour being rendered
      let effSunrise = sunriseRaw;
      let effSunset = sunsetRaw;
      while (targetDt > effSunset + 43200) { effSunrise += daySeconds; effSunset += daySeconds; }
      while (targetDt < effSunrise - 43200) { effSunrise -= daySeconds; effSunset -= daySeconds; }

      const isNight = targetDt < effSunrise || targetDt > (effSunset + 3600);
      const isGolden = !isNight && (Math.abs(targetDt - effSunrise) < goldenWindow || Math.abs(targetDt - effSunset) < goldenWindow);
      const isSunrise = isGolden && Math.abs(targetDt - effSunrise) < Math.abs(targetDt - effSunset);
      const isSunset = isGolden && !isSunrise;
      
      missionHours.push({ 
        dt: targetDt, slot: closest.slot, time: this._formatTime(targetDt),
        isNight, isGolden, isSunrise, isSunset, effSunrise, effSunset 
      }); 
    }

    // 5. Generate Dynamic Insights Summary
    let clearNightHours = 0;
    let maxUvi = 0;
    let extremeHeat = false;
    let fogWindow = false, fogLater = false;
    let minTemp = 99, maxTemp = -99;
    let maxWind = 0, maxPop = 0;
    const hasNight = missionHours.some(h => h.isNight);

    let hourlyVisibility = []; // Visibility score calculation (0-100)
    const windowHrs = Math.ceil(durationHours / 3);

    missionHours.forEach((h, i) => {
      const s = h.slot;
      const cond = (h.slot.condition || "").toLowerCase();
      const isFog = cond.includes("fog") || cond.includes("mist") || cond.includes("haze");

      // Visibility score calculation (0-100)
      let vScore = 100;
      if (isFog) vScore -= 70;
      else if (cond.includes("thunderstorm") || cond.includes("storm")) vScore -= 50;
      else if (cond.includes("rain") || cond.includes("drizzle")) vScore -= 30;

      if (h.isNight) {
        vScore -= 40; // Base darkness penalty
        const moonBrightness = 1 - (2 * Math.abs(0.5 - moonPhase));
        const cloudFactor = 1 - ((s.clouds || 0) / 100);
        vScore += Math.round(15 * moonBrightness * cloudFactor); // Moonlight mitigates darkness
      }
      hourlyVisibility.push(Math.max(0, vScore));

      if (h.isNight && (s.clouds || 0) < 25 && !isFog) clearNightHours++;
      if ((s.uvi || 0) > maxUvi) maxUvi = s.uvi;
      if (s.temp >= 35) extremeHeat = true;
      
      if (i < windowHrs) { if (isFog) fogWindow = true; }
      else { if (isFog) fogLater = true; }

      if (s.temp > maxTemp) maxTemp = s.temp;
      if (s.temp < minTemp) minTemp = s.temp;
      if (s.wind > maxWind) maxWind = s.wind;
      if (s.rain > maxPop) maxPop = s.rain;
    });

    // Visibility Score Insights (Averaged for the specific mission window)
    const windowVisScores = hourlyVisibility;
    const avgWindowVis = Math.round(windowVisScores.reduce((a, b) => a + b, 0) / windowVisScores.length);
    let visLabel = "Poor";
    if (avgWindowVis >= 85) visLabel = "Excellent";
    else if (avgWindowVis >= 65) visLabel = "Good";
    else if (avgWindowVis >= 40) visLabel = "Moderate";

    let { activeToday, nextEvent } = this._filterAstroEvents(astroEvents, date);

    // CRITICAL: Ensure activeToday actually falls within the temporal mission window.
    // This prevents showing icons/insights for events that happen before or after the mission hours on the same day.
    if (activeToday && missionWindow) {
      const et = Math.floor(activeToday.date.getTime() / 1000);
      const isDayEvent = activeToday.date.getHours() === 0 && activeToday.date.getMinutes() === 0;
      
      // If it's a precise time event, it must be within the window.
      // If it's a day-long event (00:00), we accept it if the mission overlaps with that day.
      const fallsInWindow = isDayEvent || (et >= missionWindow.start && et <= missionWindow.end);
      
      if (!fallsInWindow) {
        if (et > missionWindow.end && (!nextEvent || activeToday.date < nextEvent.date)) nextEvent = activeToday;
        activeToday = null;
      }
    }

    const isImminent = activeToday || (nextEvent && (nextEvent.date - date) / 86400000 <= 3);
    let isExcellent = false;

    let skyInsights = [];
    let envInsights = [];
    let lunarInsights = [];
    skyInsights.push(`<span class="has-tooltip" onclick="globalToggleCustomTooltip(event, this)">` +
                  `👁️ <b>Visibility Score:</b> ${avgWindowVis}/100 (${visLabel} conditions).` +
                  `<div class="custom-tooltip" style="width:200px;"><b>Navigation Visibility:</b> Measures atmospheric clarity and ambient light. Unlike stargazing, <b>moonlight increases this score</b> as it aids trail navigation.</div>` +
                  `</span>`);
    
    if (hasNight) {
      const nightSlots = missionHours.filter(h => h.isNight);
      const avgNightClouds = nightSlots.reduce((sum, h) => sum + (h.slot.clouds || 0), 0) / nightSlots.length;
      const maxNightClouds = nightSlots.length > 0 ? Math.max(...nightSlots.map(h => h.slot.clouds || 0)) : 0;

      let skySummary = "Overcast";
      if (avgNightClouds <= 15) skySummary = "Clear sky";
      else if (avgNightClouds <= 50) skySummary = "Partially clouded";
      
      skyInsights.push(`<span class="has-tooltip" onclick="globalToggleCustomTooltip(event, this)">` + 
                    `🌌 <b>Night Sky:</b> ${skySummary} during dark hours.` +
                    `<div class="custom-tooltip" style="width:180px;"><b>Averaged Cloud Cover:</b> The predicted overhead obscuration specifically during the sun-down hours of your mission.</div>` +
                    `</span>`);
      if (maxNightClouds >= 100) skyInsights.push(`☁️ <b>Total Obscuration:</b> 100% cloud cover forecast during night hours.`);

      const moonName = EnvironmentUtils.getMoonPhaseName(moonPhase);
      const isNewMoon = moonPhase < 0.05 || moonPhase > 0.95;

      // Calculate Lunar Visibility Score (factors moon phase illumination and cloud cover)
      const moonIllumination = 1 - (2 * Math.abs(0.5 - moonPhase));
      const avgLunarVis = Math.round(moonIllumination * (1 - (avgNightClouds / 100)) * 100);

      let lunarLabel = "Dark";
      if (avgLunarVis >= 85) lunarLabel = "Optimal";
      else if (avgLunarVis >= 60) lunarLabel = "High";
      else if (avgLunarVis >= 30) lunarLabel = "Moderate";
      else if (avgLunarVis >= 10) lunarLabel = "Low";

      lunarInsights.push(`🌙 <b>Lunar Context:</b> ${moonName} (${Math.round(moonPhase * 100)}% cycle).`);
      lunarInsights.push(`🌕 <b>Lunar Visibility:</b> ${avgLunarVis}/100 (${lunarLabel} illumination reaching ground).`);

      // Calculate Stargazing Quality Score
      // Logic: Stars are most visible when the sky is clear and the moon is dark.
      const skyClarity = (1 - (avgNightClouds / 100));
      // Moonlight creates atmospheric glow that washes out faint stars and meteors.
      const moonInterference = (avgLunarVis / 100) * 0.45; 
      let starScore = Math.round((skyClarity - moonInterference) * 100);
      
      // Add a significant bonus for active celestial events if the sky is clear enough to observe them.
      if (activeToday && skyClarity > 0.3) {
        starScore += (['meteor', 'neo'].includes(activeToday.type) ? 25 : 15);
      }
      starScore = Math.max(0, Math.min(100, starScore));

      let starQuality = "Poor";
      if (starScore >= 80) { starQuality = "Excellent"; isExcellent = true; }
      else if (starScore >= 60) starQuality = "Good";
      else if (starScore >= 35) starQuality = "Fair";

      skyInsights.push(`<span class="has-tooltip" onclick="globalToggleCustomTooltip(event, this)">` +
                    `✨ <b>Stargazing Quality:</b> ${starScore}/100 (${starQuality}).` +
                    `<div class="custom-tooltip" style="width:200px;"><b>Celestial Quality:</b> Measures the depth of darkness. High scores require clear skies and <b>minimal moonlight</b> to prevent star wash-out.</div>` +
                    `</span>`);

      const getSkyMapBtn = (name, dateObj) => {
        const iso = dateObj.toISOString();
        const skyUrl = `https://theskylive.com/planetarium?lat=${coords.lat}&lon=${coords.lon}&date=${iso.slice(0, 10)}&time=${iso.slice(11, 16)}`;
        return `<a href="${skyUrl}" target="_blank" class="sky-map-link" title="Open Sky Map for ${name}">🔭</a>`;
      };

      const getCalendarBtn = (name, dateObj) => {
        const iso = dateObj.toISOString();
        const escapedName = name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
        // Pass event type and other relevant metadata for description generation
        const metadata = { type: activeToday?.type || 'astro', zhr: activeToday?.zhr, dist: activeToday?.dist, link: activeToday?.link };
        const metaStr = JSON.stringify(metadata).replace(/"/g, '&quot;');
        return `<span class="sky-calendar-link" onclick="globalExecuteCalendarAdd(this, '${escapedName}', '${iso}', ${metaStr})" title="Add to Google Calendar">📅</span>`;
      };

      if (activeToday) {
        let icon = '✨', color = 'inherit';
        if (activeToday.type === 'meteor') { icon = '🌠'; color = 'var(--sun)'; }
        else if (activeToday.type === 'eclipse') { icon = '🌗'; color = '#ff7675'; }
        else if (activeToday.type === 'neo') { icon = '☄️'; color = '#a29bfe'; }
        else if (activeToday.type === 'planet') { icon = '🪐'; color = '#3498db'; }
        else if (activeToday.type === 'moon') { icon = '🌙'; color = '#a29bfe'; }

        const glow = color === 'var(--sun)' ? 'rgba(241, 196, 15, 0.4)' : color + '66';
        const colorStyle = color !== 'inherit' ? ` style="color: ${color}; font-weight: 800; text-shadow: 0 0 8px ${glow};"` : "";
        const dateStr = activeToday.date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
        
        // Add time if it's not exactly midnight (implies precise data)
        const isPrecise = activeToday.date.getHours() !== 0 || activeToday.date.getMinutes() !== 0;
        const timeStr = isPrecise ? ' @ ' + activeToday.date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
        
        // Focus on a single primary event per day for clarity in the summary
        skyInsights.push(`<span${colorStyle}><b>Primary Sky Event:</b> ${icon} ${activeToday.name}</span> <small style="opacity:0.6;">(${dateStr}${timeStr} ${getCalendarBtn(activeToday.name, activeToday.date)})</small> ${getSkyMapBtn(activeToday.name, activeToday.date, activeToday.type)}`);
        
        // Add Intensity rating for Meteor Showers and NEOs
        if (activeToday.type === 'meteor' || activeToday.type === 'neo') {
          const baseVal = activeToday.zhr || 20;
          const cloudFactor = (1 - (avgNightClouds / 100));
          // Moonlight is the primary enemy of meteor visibility.
          const moonPenalty = activeToday.type === 'neo' ? 0 : (avgLunarVis / 100) * 0.75; 
          const effectiveVal = Math.max(0, Math.round(baseVal * cloudFactor * (1 - moonPenalty)));
          
          let intensityLabel = "Low";
          let intensityColor = "#888";
          if (effectiveVal >= 60) { intensityLabel = "Extreme"; intensityColor = "#f1c40f"; }
          else if (effectiveVal >= 30) { intensityLabel = "High"; intensityColor = "#e67e22"; }
          else if (effectiveVal >= 10) { intensityLabel = "Moderate"; intensityColor = "#3498db"; }
          
          const rowLabel = activeToday.type === 'neo' ? 'Object Size' : 'Shower Intensity';
          const detail = activeToday.type === 'neo' ? `max dia ~${effectiveVal}m` : `~${effectiveVal} meteors/hr`;
          skyInsights.push(`☄️ <b>${rowLabel}:</b> <span style="color: ${intensityColor}; font-weight: 800;">${intensityLabel}</span> (${detail}).`);

          if (activeToday.type === 'neo' && activeToday.dist) {
            const km = Math.round(activeToday.dist);
            const ld = (activeToday.dist / 384400).toFixed(1);
            skyInsights.push(`🛰️ <b>Proximity:</b> ~${km.toLocaleString()} km (${ld} Lunar Distances).`);
          }
        }
      } else if (nextEvent && !activeToday) {
        let color = 'inherit', icon = EnvironmentUtils.getEventIcon(nextEvent.type);
        if (nextEvent.type === 'meteor') color = 'var(--sun)';
        else if (nextEvent.type === 'eclipse') color = '#ff7675';
        else if (nextEvent.type === 'neo') color = '#a29bfe';
        else if (nextEvent.type === 'planet') color = '#3498db';
        else if (nextEvent.type === 'moon') color = '#a29bfe';

        const glow = color === 'var(--sun)' ? 'rgba(241, 196, 15, 0.4)' : color + '66';
        const colorStyle = color !== 'inherit' ? ` style="color: ${color}; font-weight: 800; text-shadow: 0 0 8px ${glow};"` : "";
        const dateStr = nextEvent.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

        const isPrecise = nextEvent.date.getHours() !== 0 || nextEvent.date.getMinutes() !== 0;
        const timeStr = isPrecise ? ' @ ' + nextEvent.date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '';

        skyInsights.push(`<span${colorStyle}>${icon} <b>Nearest Event:</b> ${nextEvent.name}</span> <small style="opacity:0.7;">(${dateStr}${timeStr} ${getCalendarBtn(nextEvent.name, nextEvent.date)})</small> ${getSkyMapBtn(nextEvent.name, nextEvent.date, nextEvent.type)}`);
      }

      // Specialized Niche Tips
      if (isNewMoon && avgNightClouds <= 15) {
        skyInsights.push("📷 <b>Astro Photography:</b> Optimal dark sky conditions (New Moon + Clear Sky).");
      }
    }
    
    if (fogWindow) envInsights.push("🌫️ <b>Visibility Hazard:</b> Fog or mist predicted during your mission.");
    else if (fogLater) envInsights.push("🌫️ <b>Visibility Alert:</b> Potential fog or mist later in the 24h window.");

    if (maxPop >= 40) envInsights.push(`🌧️ <b>Precipitation Risk:</b> Windows of ${maxPop}% probability detected.`);
    if (maxWind >= 25) envInsights.push(`🚩 <b>Wind Force:</b> Sustained peaks up to ${maxWind}km/h expected.`);
    
    if (maxUvi >= 6) {
      const uvLabel = maxUvi >= 8 ? "⚠️ Extreme" : "🕶️ High";
      envInsights.push(`${uvLabel} <b>UV Exposure:</b> UVI peaking at ${maxUvi}. Technical layers critical.`);
    }
    if (extremeHeat) envInsights.push("🥵 <b>Thermal Peak:</b> Heatwave levels detected (35°C+).");

    // Add Solar Declination as the final technical insight
    envInsights.push(`☀️ <b>Solar Context:</b> Declination of ${declDeg}° and latitude scale twilight path to <b>${twilightMins}m</b>.`); // No change here

    const formatRow = text => `<div class="insight-row">${text}</div>`;
    
    const skyHtml = skyInsights.map(formatRow).join("");
    const envHtml = envInsights.map(formatRow).join("");
    const lunarHtml = lunarInsights.map(formatRow).join("");
    const escapedLoc = (location || "").replace(/'/g, "\\'");
    
    const skyStyles = this._getStyles(trackGradient);

    let nodesHtml = "";
    missionHours.forEach(hourData => {
      nodesHtml += this._renderNode(hourData, now, moonPhase, emojiProvider, solarFactor, daySeconds, twilightDuration, activeToday, astroEvents, missionWindow);
    });
    
    // Return only the content to be injected into the component's details-content div
    return skyStyles + `
        <div class="sky-info-content-wrapper">
          <div class="sky-track ${isMock ? 'simulation-watermark' : ''}" style="margin-top: 15px;">
            ${nodesHtml}
          </div>
          <div class="sky-info-content">
            <div class="env-details-container" style="background: rgba(255, 255, 255, 0.02); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 12px; padding: 16px; margin-top: 15px;">
              <div class="astro-insights-header ${isImminent ? 'pulse-alert' : ''} ${isExcellent ? 'quality-excellent' : ''}" onclick="globalHandleAstroModal(this, 'astro')" title="View Detailed Celestial Outlook">🔭 Astro Insights</div>
              <div class="insight-sub-group">
                ${skyHtml || '<div class="insight-row" style="opacity: 0.6;">No special celestial activities detected.</div>'}
              </div>

              <div class="env-outlook-header">📡 Atmospheric Outlook</div>
              <div class="insight-sub-group">
                ${envHtml || '<div class="insight-row" style="opacity: 0.6;">Stable atmospheric conditions.</div>'}
              </div>

              ${lunarInsights.length > 0 ? `
                <div class="lunar-insights-header" onclick="globalHandleAstroModal(this, 'lunar', '${escapedLoc}')" title="View 60-Day Lunar Forecast">🌙 Lunar Insights</div>
                <div class="insight-sub-group">
                  ${lunarHtml}
                </div>
              ` : ""}
            </div>
          </div>
        </div>` + handlers + this._getDragScript();
  },

  _renderNode(h, now, moonPhase, emojiProvider, solarFactor, daySeconds, twilightDuration, activeToday, allEvents, missionWindow = null) {
    const dt = h.dt;
    const isNow = Math.abs(dt - now) < 1800;
    const slot = h.slot;
    const { isNight, isGolden, isSunrise, isSunset, effSunrise, effSunset } = h;

    const hDate = new Date(h.dt * 1000);
    
    // Specific Event Identification
    const hourStart = h.dt;
    const hourEnd = h.dt + 3600;
    
    // Find events occurring precisely in this hour window
    const hourlyEvents = (allEvents || []).filter(ev => {
      const eDate = (ev.date instanceof Date) ? ev.date : new Date(ev.date);
      const et = Math.floor(eDate.getTime() / 1000);
      // Only count as "precise" if it's not exactly midnight (implies day-only record)
      const isPrecise = eDate.getHours() !== 0 || eDate.getMinutes() !== 0;
      return isPrecise && et >= hourStart && et < hourEnd;
    });

    const isEventDay = activeToday && hDate.getDate() === activeToday.date.getDate() && hDate.getMonth() === activeToday.date.getMonth();
    
    let displayedIcon = "";
    let eventTitle = "Celestial Activity";
    
    const hasHourlyEvent = hourlyEvents.length > 0;
    if (hasHourlyEvent) {
      displayedIcon = EnvironmentUtils.getEventIcon(hourlyEvents[0].type);
      eventTitle = hourlyEvents[0].name;
    } else if (isEventDay && (isNight || activeToday.type === 'eclipse')) {
      // Eclipses (especially solar) should show regardless of night status
      displayedIcon = EnvironmentUtils.getEventIcon(activeToday.type);
      eventTitle = activeToday.name;
    }
    const showEventStar = displayedIcon !== "";

    const cond = (slot.condition || "").toLowerCase();
    const isStormy = cond.includes("thunderstorm") || cond.includes("storm");
    const isRainy = cond.includes("rain") || cond.includes("drizzle");
    const isFoggy = cond.includes("fog") || cond.includes("mist") || cond.includes("haze");
    const isPartlyCloudy = (slot.clouds || 0) > 15 && (slot.clouds || 0) <= 50;
    const isCloudy = (slot.clouds || 0) > 50;
    const isCloudyOrPartly = isCloudy || isPartlyCloudy;
    const isHumid = parseFloat(slot.humidity || 0) >= 85;
    const isHot = (slot.temp || 0) >= 35; // Align with T.THERMAL_CRITICAL_HIGH (35)
    const isCold = (slot.temp || 0) <= 5;

    // 1. Calculate Star Opacity
    let starOpacity = 0;
    if (isNight) {
      const absoluteObscure = isRainy || isStormy || isFoggy;
      const cloudFactor = absoluteObscure ? 0 : (1 - (slot.clouds / 100));
      const lunarBrightness = 1 - (2 * Math.abs(0.5 - moonPhase));
      let nightIntensityFactor = 0;
      const nextDaySunrise = h.effSunrise + daySeconds;
      const astroTwilightEndAfterSunset = h.effSunset + twilightDuration;
      const astroTwilightStartBeforeSunrise = nextDaySunrise - twilightDuration;

      if (dt >= astroTwilightEndAfterSunset && dt <= astroTwilightStartBeforeSunrise) nightIntensityFactor = 1;
      else if (dt > h.effSunset && dt < astroTwilightEndAfterSunset) nightIntensityFactor = (dt - h.effSunset) / twilightDuration;
      else if (dt > astroTwilightStartBeforeSunrise && dt < nextDaySunrise) nightIntensityFactor = (nextDaySunrise - dt) / twilightDuration;
      
      starOpacity = (0.5 * cloudFactor * (1 - (lunarBrightness * 0.4)) * Math.max(0, Math.min(1, nightIntensityFactor))).toFixed(2);
    }

    // 2. Determine State Classes
    let stateClass = isNight ? 'night' : (isGolden ? 'golden' : 'day');
    if (isSunrise) stateClass += ' sunrise';
    if (isSunset) stateClass += ' sunset';
    if (isStormy) stateClass += ' stormy';
    if (isNow) {
      stateClass += ' is-now';
      const isUvWarning = (slot.uvi || 0) >= 6;
      if (isHot || isUvWarning) stateClass += ' now-warning';
    }
    if (isRainy || isStormy) stateClass += ' rainy';

    // Apply mission active class if within the mission window
    if (missionWindow && dt >= missionWindow.start && dt <= missionWindow.end) {
      stateClass += ' is-mission-active';
    }

    else if (isFoggy) stateClass += ' foggy';
    if (isPartlyCloudy) stateClass += ' partly-cloudy';
    if (isCloudy) stateClass += ' cloudy';
    if (isHumid) stateClass += ' humid';
    if (isHot) stateClass += ' hot';
    if (isCold) stateClass += ' cold';

    // 3. Determine Icon
    let icon = emojiProvider(slot.condition, isNight);
    if (isPartlyCloudy && !isNight) icon = "⛅";

    // Priority: Show celestial event icon as primary if active or if it's an eclipse
    if (hasHourlyEvent || (isEventDay && activeToday.type === 'eclipse')) {
      icon = displayedIcon;
    } else {
      if (isHot && !isNight) icon = "☀️";
      if (isCold) icon = "❄️";
    }

    if (isHot && !isNight) icon = "☀️";
    if (isCold) icon = "❄️";
    
    if (isNight && !isRainy && !isStormy && !isFoggy) {
      const moon = EnvironmentUtils.getMoonEmoji(moonPhase);
      if (isCloudy || isPartlyCloudy) {
        const moonOpacity = isPartlyCloudy ? 0.6 : 0.25;
        icon = `<span style="position:relative; display:inline-flex; align-items:center; justify-content:center;">` +
                 `<span style="position:absolute; top:-3px; left:-3px; opacity:${moonOpacity}; font-size:0.85em; z-index:0;">${moon}</span>` +
                 `<span style="position:relative; z-index:1;">☁️</span>` +
               `</span>`;
      } else if (icon === "🌙" || icon === "🌡️") {
        icon = moon;
      }
    }
    if (isStormy) icon = "⛈️";

    // 4. Calculate Solar/Lunar Arc Height
    // We use the solarFactor to scale the amplitude. Low solarFactor (Winter/Poles) = Low Arc.
    const amplitude = 120 * Math.max(0.4, solarFactor);
    let yOffset = 0;
    if (!isNight) {
      const progress = (dt - effSunrise) / (effSunset - effSunrise);
      if (progress >= 0 && progress <= 1) yOffset = Math.sin(progress * Math.PI) * amplitude;
    } else {
      const nightDur = (effSunrise + daySeconds) - effSunset;
      const progress = dt >= effSunset ? (dt - effSunset) / nightDur : (dt - (effSunset - daySeconds)) / nightDur;
      if (progress >= 0 && progress <= 1) yOffset = Math.sin(progress * Math.PI) * (amplitude * 0.9);
    }

    return `
      <div class="sky-node ${stateClass}" style="--star-opacity: ${starOpacity};"> 
        ${showEventStar ? `<div class="event-star" title="${eventTitle}">${displayedIcon}</div>` : ''}
        <div class="node-animation-wrap">
          ${isNight && parseFloat(starOpacity) > 0 ? '<div class="stars-layer"></div>' : ''}
          ${isNight && parseFloat(starOpacity) > 0 ? '<div class="shooting-star"></div>' : ''}
          ${isCloudyOrPartly ? '<div class="clouds-layer"></div>' : ''}
          ${isStormy ? '<div class="lightning-layer"></div>' : ''}
          <div class="icon" style="--y-offset: -${yOffset.toFixed(1)}px;">${icon}</div>
        </div>
        ${isNow ? '<div class="current-marker">NOW</div>' : ''}
        ${isHumid ? '<div class="humidity-drop">💧</div>' : ''}
        <div class="time">${h.time}</div>
      </div>`;
  },

  _formatTime(dt) {
    return new Date(dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  },

  /**
   * Filters astronomical events to find active and next upcoming events.
   * @param {Array<Object>} allEvents - List of all fetched astronomical events.
   * @param {Date} currentDate - The current date for comparison.
   * @returns {{activeToday: Object|null, nextEvent: Object|null}}
   */
  _filterAstroEvents(allEvents, currentDate) {
    if (!allEvents || !Array.isArray(allEvents)) return { activeToday: null, nextEvent: null };

    const today = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());

    let activeToday = null;
    let nextEvent = null;

    for (const event of allEvents) {
      // Ensure we have a Date object (handles strings from cache)
      const eDate = new Date(event.date);
      if (isNaN(eDate.getTime())) continue;

      const eventDateOnly = new Date(eDate.getFullYear(), eDate.getMonth(), eDate.getDate());
      const diffDays = Math.round((eventDateOnly - today) / (1000 * 60 * 60 * 24));

      if (diffDays === 0) {
        activeToday = { ...event, date: eDate };
      } else if (diffDays > 0) {
        if (!nextEvent || eDate < nextEvent.date) {
          nextEvent = { ...event, date: eDate };
        }
      }
    }
    return { activeToday, nextEvent };
  },

  _lerpColor(c1, c2, f) {
    const f1 = Math.max(0, Math.min(1, f));
    const r1 = parseInt(c1.substring(1, 3), 16), g1 = parseInt(c1.substring(3, 5), 16), b1 = parseInt(c1.substring(5, 7), 16);
    const r2 = parseInt(c2.substring(1, 3), 16), g2 = parseInt(c2.substring(3, 5), 16), b2 = parseInt(c2.substring(5, 7), 16);
    const r = Math.round(r1 + (r2 - r1) * f1), g = Math.round(g1 + (g2 - g1) * f1), b = Math.round(b1 + (b2 - b1) * f1);
    return `rgb(${r}, ${g}, ${b})`;
  },

  _getStyles(trackGradient) {
    return `
      <style>
        .sky-track { position: relative;
          display: flex; overflow-x: auto; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);
          padding: 10px 6px;
          scroll-snap-type: x mandatory; scroll-behavior: smooth;
          scroll-padding: 0 20px;
          scrollbar-width: thin; scrollbar-color: rgba(255,255,255,0.2) transparent; padding-bottom: 4px; cursor: grab; user-select: none;
          overscroll-behavior-x: contain; touch-action: pan-x pan-y;
          background: ${trackGradient}; background-attachment: local;
        }
        .sky-track.simulation-watermark::after {
          content: 'SIMULATION';
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%) rotate(-5deg);
          font-size: 32px;
          font-weight: 900;
          color: rgba(241, 196, 15, 0.1);
          pointer-events: none;
          z-index: 0;
          letter-spacing: 8px;
          white-space: nowrap;
        }
        .sky-track:active { cursor: grabbing; }
        .sky-node .stars-layer, .sky-node .icon, .sky-node .shooting-star {
          will-change: transform, opacity;
        }
        .sky-track.dragging { cursor: grabbing; scroll-snap-type: none !important; scroll-behavior: auto !important; touch-action: none; }
        .sky-track::-webkit-scrollbar { height: 4px; }
        .sky-track::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 10px; }
        .sky-info-content {
          padding: 0; border-radius: 12px; font-size: 13px; color: #cbd5e0;
          background: linear-gradient(145deg, rgba(15, 15, 15, 0.7), rgba(5, 5, 5, 0.85));
          backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
          border: 1px solid rgba(255, 255, 255, 0.08);
          box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
          line-height: 1.6;
        }
        .env-details-container > div:last-child { border-bottom: none !important; margin-bottom: 0 !important; padding-bottom: 0 !important; }
        .astro-insights-header { font-size: 11px; font-weight: 900; color: var(--accent); margin-bottom: 12px; text-transform: uppercase; letter-spacing: 1px; cursor: pointer; transition: all 0.2s; display: inline-block; }
        .astro-insights-header:hover { opacity: 0.8; transform: translateX(3px); }
        .sky-map-link { text-decoration: none; font-size: 14px; margin-left: 6px; opacity: 0.6; transition: all 0.2s; display: inline-block; vertical-align: middle; }
        .sky-map-link:hover { opacity: 1; transform: scale(1.2); }
        .sky-calendar-link { cursor: pointer; font-size: 12px; margin-left: 4px; opacity: 0.6; transition: all 0.2s; display: inline-block; vertical-align: middle; }
        .sky-calendar-link:hover { opacity: 1; transform: scale(1.2); }
        .lunar-insights-header { font-size: 11px; font-weight: 900; color: #a29bfe; margin: 5px 0 12px 0; text-transform: uppercase; letter-spacing: 1px; cursor: pointer; transition: all 0.2s; display: inline-block; }
        .lunar-insights-header:hover { opacity: 0.8; transform: translateX(3px); color: #fff; }
        .astro-insights-header.quality-excellent { color: #f1c40f !important; text-shadow: 0 0 10px rgba(241, 196, 15, 0.4); }
        .astro-insights-header.pulse-alert { animation: astro-text-pulse 2s infinite ease-in-out; }
        @keyframes astro-text-pulse { 0%, 100% { text-shadow: 0 0 0px var(--accent); } 50% { text-shadow: 0 0 8px var(--accent); } }
        @keyframes astro-icon-pulse { 0%, 100% { transform: scale(1); filter: drop-shadow(0 0 2px var(--accent)); } 50% { transform: scale(1.3); filter: drop-shadow(0 0 8px var(--accent)); } }
        @keyframes modal-loading-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .modal-loading-icon { display: inline-block; animation: modal-loading-spin 1s linear infinite; margin-right: 6px; }
        .header-loading { opacity: 0.7; pointer-events: none; }
        .event-star { position: absolute; top: 10px; right: 5px; font-size: 12px; z-index: 10; animation: star-flicker 2s infinite ease-in-out; filter: drop-shadow(0 0 3px #fff); }
        @keyframes star-flicker { 0%, 100% { opacity: 0.5; transform: scale(0.9); } 50% { opacity: 1; transform: scale(1.1); } }
        .env-outlook-header { font-size: 11px; font-weight: 900; color: #1abc9c; margin: 5px 0 12px 0; text-transform: uppercase; letter-spacing: 1px; cursor: pointer; transition: all 0.2s; display: inline-block; }
        .env-outlook-header:hover { opacity: 0.8; transform: translateX(3px); color: #fff; }
        .insight-sub-group { 
          background: rgba(255, 255, 255, 0.06); 
          backdrop-filter: blur(30px);
          -webkit-backdrop-filter: blur(30px);
          border-radius: 12px; 
          padding: 4px 15px; 
          margin-bottom: 18px; 
          border: 1px solid rgba(255,255,255,0.03); 
        }
        .insight-row { 
          padding: 10px 0 10px 8px; 
          border-bottom: 1px solid rgba(255,255,255,0.05); 
          font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
          font-weight: 500;
          letter-spacing: -0.01em;
          -webkit-font-smoothing: antialiased;
          transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
          cursor: default;
          position: relative;
        }
        .insight-row:hover {
          background: rgba(255, 255, 255, 0.08);
          transform: translateY(-3px) scale(1.01);
          box-shadow: 0 8px 20px rgba(0, 0, 0, 0.4);
          color: #fff;
          z-index: 10;
        }
        .insight-row:active {
          transform: translateY(-1px) scale(0.99);
          filter: brightness(0.9);
          transition-duration: 0.1s;
        }
        .insight-row:last-child { border-bottom: none; }
        .sky-node.is-now { border: 2px solid #3498db !important; background: rgba(52, 152, 219, 0.15) !important; z-index: 5; animation: current-pulse 4s infinite; }
        @keyframes current-pulse { 0%, 100% { border-color: #3498db; } 50% { border-color: #5dade2; } }
        .sky-node.is-now.now-warning { border-color: #ff7675 !important; background: rgba(255, 118, 117, 0.2) !important; animation: warning-pulse 2s infinite; }
        @keyframes warning-pulse { 0%, 100% { border-color: #ff7675; } 50% { border-color: #ff4757; } }
        .current-marker { position: absolute; top: 0; left: 50%; transform: translateX(-50%); background: #3498db; color: #fff; font-size: 8px; font-weight: 900; padding: 2px 4px; border-radius: 0 0 4px 4px; z-index: 10; pointer-events: none; }
        .sky-node.is-mission-active { background: rgba(52, 152, 219, 0.08); border-color: rgba(52, 152, 219, 0.2); }
        .node-animation-wrap { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; z-index: 1; pointer-events: none; }
        .sky-node { 
          flex: 0 0 65px; height: 150px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; 
          padding: 10px 0; position: relative; 
          border-radius: 12px; margin: 0 4px;
          background: rgba(255, 255, 255, 0.05);
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); cursor: default; scroll-snap-align: start; overflow: visible; 
        }
        /* Contrast Scrim to ensure text accessibility on bright day/golden backgrounds */ 
        .sky-node::after {
          content: ''; position: absolute; bottom: 0; left: 0; right: 0; height: 50%;
          background: linear-gradient(to top, rgba(0,0,0,0.4) 0%, transparent 100%);
          pointer-events: none; z-index: 3;
        }
        .sky-node:hover { z-index: 50; }
        .sky-node .time { font-size: 10px; font-weight: 700; color: rgba(255,255,255,0.9); z-index: 5; text-shadow: 0 1px 4px rgba(0,0,0,0.8); margin-top: 5px; }
        .sky-node.is-now .time { font-weight: 900; font-size: 11px; color: #fff; }
        .sky-node .icon { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)); font-size: 20px; z-index: 4; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.6)); transition: transform 0.6s cubic-bezier(0.4, 0, 0.2, 1); }
        .sky-node.humid { filter: saturate(2) contrast(1.1); }
        .sky-node.cloudy { background: rgba(60, 60, 60, 0.8) !important; }
        .sky-node.night.cloudy { background: rgba(20, 20, 25, 0.95) !important; }
        .sky-node.partly-cloudy { background: rgba(80, 80, 80, 0.3) !important; }
        .sky-node.rainy::before { content: ''; position: absolute; inset: 0; background: rgba(45, 65, 100, 0.45); pointer-events: none; z-index: 1; }
        .sky-node.foggy::before { content: ''; position: absolute; inset: 0; background: rgba(255, 255, 255, 0.25); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); pointer-events: none; z-index: 1; }
        .sky-node.night.foggy::before { background: rgba(255, 255, 255, 0.12); }
        .sky-node .clouds-layer {
          position: absolute; inset: 0;
          background: radial-gradient(circle at 20% 30%, rgba(255,255,255,0.06) 0%, transparent 60%),
                      radial-gradient(circle at 80% 70%, rgba(255,255,255,0.06) 0%, transparent 60%);
          background-size: 250% 250%;
          z-index: 2; pointer-events: none;
          animation: cloud-drift 60s linear infinite;
        }
        @keyframes cloud-drift { from { background-position: 0 0; } to { background-position: 100% 50%; } }
        .sky-node .stars-layer { 
          position: absolute; top: 0; left: 0; width: 200%; height: 100%; 
          background-image: 
            radial-gradient(1px 1px at 15% 25%, #fff, transparent),
            radial-gradient(1.5px 1.5px at 40% 70%, #fff, transparent),
            radial-gradient(2px 2px at 70% 10%, #fff, transparent);
          background-size: 18px 18px, 32px 32px, 45px 45px;
          background-position: 0 0, 8px 12px, 20px 5px;
          opacity: var(--star-opacity, 0); z-index: 2; 
          animation: twinkling 4s infinite ease-in-out, star-drift 150s linear infinite; 
          pointer-events: none; 
        }
        .sky-node.stormy .lightning-layer { position: absolute; inset: 0; background: #fff; opacity: 0; z-index: 3; pointer-events: none; animation: lightning-flash 7s infinite; }
        .sky-node .humidity-drop { position: absolute; top: 5px; right: 5px; font-size: 8px; opacity: 0.8; z-index: 4; }
        .sky-node .shooting-star { position: absolute; top: 20%; right: -10px; width: 2px; height: 2px; background: #fff; border-radius: 50%; box-shadow: 0 0 4px #fff; opacity: 0; z-index: 3; pointer-events: none; }
        .sky-node.night:nth-child(6n) .shooting-star { animation: shooting-star-anim 15s infinite 5s; }
        .sky-node.golden .icon { animation: golden-sun-glow 4s infinite ease-in-out; }
        .sky-node.night .icon { animation: celestial-moon-glow 4.5s infinite ease-in-out; }
        .sky-node.hot .icon { animation: hot-sun-glow 3s infinite ease-in-out; }
        .sky-node.cold .icon { animation: cold-frost-glow 3s infinite ease-in-out; }
        @keyframes golden-sun-glow { 0%, 100% { filter: drop-shadow(0 0 4px #f39c12) drop-shadow(0 0 8px rgba(250, 112, 154, 0.4)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1); } 50% { filter: drop-shadow(0 0 6px #f39c12) drop-shadow(0 0 10px rgba(250, 112, 154, 0.5)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1.03); } }
        @keyframes celestial-moon-glow { 0%, 100% { filter: drop-shadow(0 0 4px #a29bfe) drop-shadow(0 0 8px rgba(255, 255, 255, 0.2)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1); } 50% { filter: drop-shadow(0 0 6px #a29bfe) drop-shadow(0 0 10px rgba(255, 255, 255, 0.3)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1.03); } }
        @keyframes hot-sun-glow { 0%, 100% { filter: drop-shadow(0 0 6px #ff4757) drop-shadow(0 0 12px rgba(255, 71, 87, 0.4)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1); } 50% { filter: drop-shadow(0 0 10px #ff4757) drop-shadow(0 0 18px rgba(255, 71, 87, 0.6)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1.15); } }
        @keyframes cold-frost-glow { 0%, 100% { filter: drop-shadow(0 0 6px #3498db) drop-shadow(0 0 12px rgba(52, 152, 219, 0.4)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1); } 50% { filter: drop-shadow(0 0 10px #3498db) drop-shadow(0 0 18px rgba(52, 152, 219, 0.6)); transform: translateX(-50%) translateY(calc(var(--y-offset, 0px) + 20px)) scale(1.1); } }
        @keyframes twinkling { 0%, 100% { opacity: 0.3; } 50% { opacity: 0.7; } }
        @keyframes star-drift { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes lightning-flash { 0%, 90%, 100% { opacity: 0; } 91% { opacity: 0.8; } 92% { opacity: 0; } 93% { opacity: 0.5; } 94% { opacity: 0; } }
        @keyframes shooting-star-anim { 0% { transform: translate(0,0) scale(0); opacity: 0; } 2% { transform: translate(-40px, 40px) scale(1); opacity: 1; } 4% { transform: translate(-80px, 80px) scale(0); opacity: 0; } 100% { transform: translate(-80px, 80px) scale(0); opacity: 0; } }
      </style>
    `;
  },

  _getGlobalHandlersScript() {
    return `
    <script>
      (function() {
        function globalExecuteCalendarAdd(el, name, date, metadata) {
          if (el.classList.contains('loading')) return;
          el.classList.add('loading');
          el.style.opacity = '0.5';

          let description = "";
          if (metadata) {
            if (metadata.type === 'neo') {
              description = "Near Earth Object Discovery\\n";
              if (metadata.zhr) description += "Estimated Diameter: " + metadata.zhr + "m\\n";
              if (metadata.dist) description += "Miss Distance: " + metadata.dist.toLocaleString() + " km\\n";
            } else if (metadata.type === 'meteor') {
              description = "Meteor Shower Peak\\nIntensity (ZHR): ~" + (metadata.zhr || 20) + " per hour\\n";
            }
            if (metadata.link) description += "Details: " + metadata.link;
          }

          google.script.run
            .withSuccessHandler(function(res) {
              el.classList.remove('loading');
              el.style.opacity = '1';
              if (res && res.success) {
                el.innerHTML = '✅';
                el.title = "Added to " + (res.calendarName || "Calendar");
                el.onclick = null;
              } else if (res && res.authorizationRequired) {
                window.open(res.authorizationUrl, '_blank');
              }
            })
            .withFailureHandler(function(err) {
              el.classList.remove('loading');
              el.style.opacity = '1';
              console.error("Calendar Sync Error:", err);
            })
            .addAstroEventToCalendar(name, date, description);
        }
        window.globalExecuteCalendarAdd = globalExecuteCalendarAdd;
        
        if (!window.globalToggleCustomTooltip) {
          window.globalToggleCustomTooltip = (e, el) => el.classList.toggle('active');
        }

        /**
         * Handles modal launching with a loading state and proper global function calls.
         */
        function globalHandleAstroModal(el, type, loc) {
          if (el.classList.contains('header-loading')) return;
          
          const originalHtml = el.innerHTML;
          el.classList.add('header-loading');
          el.innerHTML = '<span class="modal-loading-icon">⏳</span> Loading...';
          
          const runner = (type === 'astro') 
            ? google.script.run.showAstroEventsDialog() 
            : google.script.run.showLunarPhaseDialog(loc);

          runner.withSuccessHandler(html => {
            el.classList.remove('header-loading');
            el.innerHTML = originalHtml;
            if (html && typeof window.globalShowWebAppModal === 'function') {
              window.globalShowWebAppModal(html, type === 'astro' ? '🔭 CELESTIAL OUTLOOK' : '🌙 LUNAR PHASE FORECAST');
            }
          }).withFailureHandler(err => {
            el.classList.remove('header-loading');
            el.innerHTML = originalHtml;
            console.error("Failed to load sky modal:", err);
          });
        }
        window.globalHandleAstroModal = globalHandleAstroModal;
      })();
    </script>`;
  },

  _getDragScript() {
    return `
    <script>
      (function() {
        const initDrag = () => {
          const tracks = document.querySelectorAll('.sky-track');
          tracks.forEach(track => {
            // Auto-scroll to current hour marker
            const nowNode = track.querySelector('.is-now');
            if (nowNode && track.dataset.scrolled !== "true") {
              track.dataset.scrolled = "true";
              setTimeout(() => {
                const center = track.offsetWidth / 2;
                const nodeLeft = nowNode.offsetLeft;
                const nodeWidth = nowNode.offsetWidth;
                track.scrollTo({
                  left: nodeLeft - center + (nodeWidth / 2),
                  behavior: 'smooth'
                });
              }, 100);
            }

            if (!track || track.dataset.dragActive === "true") return;
            track.dataset.dragActive = "true";
            let isDown = false, startX, scrollLeft, rafId;

            track.addEventListener('pointerdown', (e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              // Bypass manual drag for touch to allow native momentum scrolling
              if (e.pointerType !== 'mouse') return;
              isDown = true;
              track.classList.add('dragging');
              track.setPointerCapture(e.pointerId);
              startX = e.clientX;
              scrollLeft = track.scrollLeft;
            });

            const stop = (e) => { 
              if (!isDown) return; 
              isDown = false; 
              track.classList.remove('dragging'); 
              if (e.pointerId) track.releasePointerCapture(e.pointerId);
              if (rafId) cancelAnimationFrame(rafId);
            };
            track.addEventListener('pointerup', stop);
            track.addEventListener('pointercancel', stop);

            track.addEventListener('pointermove', (e) => {
              if (!isDown || e.pointerType !== 'mouse') return;
              e.preventDefault();
              const x = e.clientX;
              const walk = (x - startX) * 1.6;
              if (rafId) cancelAnimationFrame(rafId);
              rafId = requestAnimationFrame(() => {
                track.scrollLeft = scrollLeft - walk;
              });
            });
          });
        };

        // Execution and DOM Monitoring
        initDrag();
        if (!window._skyTimelineObserverAttached) {
          window._skyTimelineObserverAttached = true;
          new MutationObserver(initDrag).observe(document.body, { childList: true, subtree: true });
        }
      })();
    </script>`;
  }
};