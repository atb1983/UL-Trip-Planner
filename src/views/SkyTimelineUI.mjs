/**
 * SKY TIMELINE PLUGIN
 * Decoupled UI logic for the 24H visual sky outlook.
 */
export const SkyTimelineUI = {
  render(hourly, sunsetRaw, sunriseRaw, moonPhase, coords, astroEvents, emojiProvider, durationHours = 24, location = "", isMock = false, missionWindow = null) {
    const now = Math.floor(Date.now() / 1000);

    // Anchor the timeline to the mission start (00:00 for future trips)
    const startDt = MissionWindowService.getAnchorTimestamp(missionWindow, hourly?.[0]?.dt || now);

    // Fallback: If hourly telemetry is missing, generate basic time slots based on the mission window
    let processedHourly = hourly || [];
    if (processedHourly.length === 0) {
      for (let i = 0; i <= durationHours; i++) {
        processedHourly.push({
          dt: startDt + (i * 3600),
          slot: { condition: "Clear", temp: 15, feel: 15, wind: 5, rain: 0, clouds: 0, humidity: 50, uvi: 0 }
        });
      }
    }

    const date = new Date(processedHourly[0].dt * 1000);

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
      const closest = processedHourly.reduce((prev, curr) =>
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
        else if (activeToday.type === 'eclipse') { icon = '🌗'; color = 'var(--critical, #ef4444)'; }
        else if (activeToday.type === 'neo') { icon = '☄️'; color = 'var(--accent-purple, #a78bfa)'; }
        else if (activeToday.type === 'planet') { icon = '🪐'; color = 'var(--accent, #06b6d4)'; }
        else if (activeToday.type === 'moon') { icon = '🌙'; color = 'var(--accent-purple, #a78bfa)'; }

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
        else if (nextEvent.type === 'eclipse') color = 'var(--critical, #ef4444)';
        else if (nextEvent.type === 'neo') color = 'var(--accent-purple, #a78bfa)';
        else if (nextEvent.type === 'planet') color = 'var(--accent, #06b6d4)';
        else if (nextEvent.type === 'moon') color = 'var(--accent-purple, #a78bfa)';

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

    const handlers = this._getGlobalHandlersScript();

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
    const isHot = (slot.temp || 0) >= 35;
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
      const moon = this._getMoonEmoji(moonPhase);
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

  _getMoonEmoji(p) {
    if (p <= 0.06 || p >= 0.94) return '🌑';
    if (p < 0.2) return '🌒';
    if (p < 0.35) return '🌓';
    if (p < 0.44) return '🌔';
    if (p <= 0.56) return '🌕';
    if (p < 0.7) return '🌖';
    if (p < 0.85) return '🌗';
    return '🌘';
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
    /* CSS is now in src/styles/styles/_skytimeline.css — only the
     * dynamic track gradient (computed from sun position) stays inline.
     * All static styles were extracted for AGENTS.md compliance. */
    return `
      <style>
        .sky-track {
          background: ${trackGradient}; background-attachment: local;
        }
      </style>
    `;
  },

  _getGlobalHandlersScript() { return ""; }, // Logic moved to src/views/EnvironmentView.html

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
