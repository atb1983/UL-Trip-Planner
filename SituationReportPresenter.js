/**
 * SituationReportPresenter: Coordinates data between the Planner and the View.
 */
const SituationReportPresenter = {
  prepare(weatherObj, duration, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput) {
    const startIdx = parseInt(startDate) || 0;
    const check = this._getWeatherCheckSlot(weatherObj, duration, startIdx);
    const act = activity.toLowerCase();
    const isHighIntensity = act.includes("running") || act.includes("cycling");

    const modeLabel = weatherMode === 'mock' ? "🧪 Mock Forecast" : "📡 Live Forecast";
    const { hazardSlot, hazardsByDate, maxWeatherSeverity, filteredSlots, maxRain, maxWind } = this._scanHazards(weatherObj, check, duration, startIdx, isHighIntensity);
    
    const isLowVisibility = (check.condition || "").toLowerCase().includes("fog");
    const currentTime = (weatherObj && weatherObj.dt) || (Date.now() / 1000);
    const sunsetTime = (weatherObj && weatherObj.sunsetRaw) || 0;
    const isNight = weatherObj && !weatherObj.isManual && startIdx === 0 && (currentTime > sunsetTime || currentTime < (weatherObj.sunriseRaw || 0));

    const score = calculateMissionScore({
       isHighIntensity, weatherObj, duration, startDate, check, isNight, hasHeadlamp, isLowVisibility, filteredSlots, sleepMode 
    });
    
    const dateLabels = [weatherObj.days[startIdx].dateLabel];
    if (duration === 'overnight' && weatherObj.days[startIdx + 1]) dateLabels.push(weatherObj.days[startIdx + 1].dateLabel);

    const isMuddy = (weatherObj && weatherObj.recentRain) || maxRain >= 40;
    const terrainMsg = isMuddy ? (act.includes("cycl") ? "Slippery tarmac & Muddy trails." : "Muddy trails.") : "";
    const isULSleep = duration === 'overnight' && sleepMode === 'ultralight';
    const T = CONFIG.SCORE_THRESHOLDS;
    const isChilly = targetTemp < T.THERMAL_ADVISORY_LOW;
    const hThreshold = isHighIntensity ? T.THERMAL_ADVISORY_HIGH_INTENSITY : T.THERMAL_ADVISORY_HIGH_NORMAL;
    const isHot = (weatherObj?.current?.temp >= hThreshold) || filteredSlots.some(s => parseInt(s.temp) >= hThreshold);

    let tacticalAdvice = (maxRain > 70) ? "High intensity rain cells predicted." : (maxRain >= 40 ? "Heavy rain predicted." : "");
    if (maxWind >= 30) tacticalAdvice += (tacticalAdvice ? " " : "") + `🚩 <b>High wind impact.</b>`;
    else if (maxWind >= 15) tacticalAdvice += (tacticalAdvice ? " " : "") + `🚩 <b>Breezy conditions.</b>`;
    if (isHot) tacticalAdvice += (tacticalAdvice ? " " : "") + `☀️ <b>High UV & Heat.</b>`;

    if (targetTemp <= T.THERMAL_CRITICAL_LOW) tacticalAdvice += (tacticalAdvice ? " " : "") + `🧊 <b>Freezing conditions.</b>`;
    else if (isChilly) tacticalAdvice += (tacticalAdvice ? " " : "") + `❄️ <b>Chilly windows.</b>`;

    if (isMuddy) tacticalAdvice += (tacticalAdvice ? " " : "") + `⚠️ <b>${terrainMsg}</b>`;
    if (isULSleep) tacticalAdvice += (tacticalAdvice ? " " : "") + `⚠️ <b>Minimalist sleep system.</b>`;
    if (!tacticalAdvice) tacticalAdvice = "No tactical adjustments.";

    const gearLogistics = {
      clothing: (maxRain >= 40 || maxWind >= 30) ? '<b style="color: #e67e22;">Full Technical Shell</b>' : (maxWind >= 15 ? '<b style="color: #e67e22;">Windbreaker / Shell</b>' : (isHot ? '<b style="color: #e67e22;">Sun Hoodie & Suncream</b>' : "Standard layers")),
      advice: tacticalAdvice,
      gearRange, minTemp: targetTemp,
      sleepTxt: duration === 'overnight' ? ` with <b ${isULSleep ? 'style="color: #f1c40f;"' : ''}>${sleepMode}</b> sleep loadout` : ""
    };

    if (targetTemp <= T.THERMAL_CRITICAL_LOW) {
      gearLogistics.clothing += ' + <b style="color: #e67e22;">Heavy Insulation</b> + <b style="color: #e67e22;">Insulated Gloves</b> + <b style="color: #e67e22;">Insulated Socks</b>';
    } else if (isChilly) {
      gearLogistics.clothing += ' + <b style="color: #e67e22;">Thermal Layer</b> + <b style="color: #e67e22;">Light Gloves</b> + <b style="color: #e67e22;">Thermal Socks</b>';
    }

    const sections = [
      SituationReportView.renderDashboardHeader(weatherObj, weatherMode, cityInput),
      SituationReportView.renderMissionPlan(activity, duration, userWeight, dogComing, dogWeight, getMissionDayLabel(startIdx), isHighIntensity ? "🏃" : "🥾", weatherObj.elevation),
      this._preparePulse(weatherObj, isNight, startIdx, isHighIntensity),
      SituationReportView.renderTimeline(hazardsByDate, dateLabels, weatherObj),
      this._prepareVisibility(weatherObj, startIdx, duration, isNight, isLowVisibility, hasHeadlamp),
      SituationReportView.renderGearLogistics(gearLogistics)
    ].filter(s => !!s);

    return {
      briefing: { score, modeLabel, severityColor: maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green"), sections },
      advice: getHazardAdvice({ check, weatherObj, isHighIntensity, dogComing, duration, isNight, missionScore: score.missionScore, startIdx, targetTemp, hasHeadlamp, activity, sleepMode })
    };
  },

  _getWeatherCheckSlot(weatherObj, duration, startIdx) {
    const mDay1 = weatherObj.days[startIdx];
    if (duration === 'quick') return (startIdx === 0) ? weatherObj.current : mDay1.start;
    if (duration === 'overnight') return mDay1.cold;
    return mDay1.peak;
  },

  _scanHazards(weatherObj, check, duration, startIdx, isHighIntensity) {
    let hazardsByDate = {}, maxWeatherSeverity = SituationReportView.getWeatherSeverity(check, isHighIntensity).severity;
    let filteredSlots = [check];
    
    if (weatherObj?.days?.[startIdx]) {
      const d1 = weatherObj.days[startIdx];
      // Ensure we check the base mission slot, the peak, and all hourly windows
      const scanSlots = [
        { 
          slot: check, 
          label: (duration === 'overnight' ? "Night Low" : "Base Window"), 
          time: (duration === 'overnight' ? d1.coldTime : (duration === 'quick' ? (startIdx === 0 ? "Now" : d1.startTime) : d1.peakTime)), 
          dateLabel: d1.dateLabel 
        },
        { slot: d1.peak, label: "Day 1 Peak", time: d1.peakTime, dateLabel: d1.dateLabel }
      ];
      
      // Add hourly windows for detail
      if (d1.hourly) d1.hourly.forEach(h => scanSlots.push({ slot: h.slot, label: `+${h.delta}h Window`, time: h.time, dateLabel: d1.dateLabel }));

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

        const sevObj = SituationReportView.getWeatherSeverity(item.slot, isHighIntensity);
        
        if (sevObj.severity > 0) {
          if (!hazardsByDate[item.dateLabel]) hazardsByDate[item.dateLabel] = [];
          if (!hazardsByDate[item.dateLabel].some(e => e.time === item.time)) {
            hazardsByDate[item.dateLabel].push({ ...item, sev: sevObj });
          }
        }
        if (sevObj.severity > maxWeatherSeverity) maxWeatherSeverity = sevObj.severity;
      });
      
      // Sort hazards chronologically before returning
      Object.keys(hazardsByDate).forEach(date => {
        hazardsByDate[date].sort((a, b) => {
          if (a.time === "Now") return -1;
          if (b.time === "Now") return 1;
          return a.time.localeCompare(b.time);
        });
      });

      return { hazardSlot: check, hazardsByDate, maxWeatherSeverity, filteredSlots, maxRain: maxR, maxWind: maxW };
    }
    return { hazardSlot: check, hazardsByDate, maxWeatherSeverity, filteredSlots, maxRain: 0, maxWind: 0 };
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

    const updatedText = weatherObj.lastUpdated ? `Updated: ${weatherObj.lastUpdated}` : "";
    const refreshIcon = ` <span onclick="event.stopPropagation(); refreshApp()" style="cursor: pointer; color: var(--accent); font-weight: bold;" title="Recalculate & Reload App">🔄</span>`;
    
    return SituationReportView.renderPulse(weatherObj.current, nextChangeText, isNight, `${updatedText}${refreshIcon}`);
  },

  _prepareVisibility(weatherObj, startIdx, duration, isNight, isLowVisibility, hasHeadlamp) {
    if (!isNight && !isLowVisibility) return "";
    return SituationReportView.renderVisibility({
      icon: isLowVisibility ? "🌫️" : "🌙",
      title: isLowVisibility ? "VISIBILITY HAZARD" : "NIGHT MISSION",
      color: isNight ? "#9b59b6" : "#a29bfe",
      detail: isNight ? "Ambient light is zero." : "Fog reduces contrast."
    });
  }
};