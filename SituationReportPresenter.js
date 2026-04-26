/**
 * SituationReportPresenter: Coordinates data between the Planner and the View.
 */
const SituationReportPresenter = {
  prepare(weatherObj, duration, targetTemp, weatherMode, activity, dogComing, userWeight, dogWeight, sleepMode, gearRange, hasHeadlamp, startDate, cityInput) {
    const startIdx = parseInt(startDate) || 0;
    const check = this._getWeatherCheckSlot(weatherObj, duration, startIdx);
    const act = activity.toLowerCase();
    const isHighIntensity = act.includes("running") || act.includes("cycling");

    const { hazardSlot, hazardEvents, maxWeatherSeverity, filteredSlots } = this._scanHazards(weatherObj, check, duration, startIdx, isHighIntensity);
    
    const isLowVisibility = (check.condition || "").toLowerCase().includes("fog");
    const currentTime = (weatherObj && weatherObj.dt) || (Date.now() / 1000);
    const sunsetTime = (weatherObj && weatherObj.sunsetRaw) || 0;
    const isNight = weatherObj && !weatherObj.isManual && startIdx === 0 && (currentTime > sunsetTime || currentTime < (weatherObj.sunriseRaw || 0));

    const score = calculateMissionScore({
       isHighIntensity, weatherObj, duration, startDate, check, isNight, hasHeadlamp, isLowVisibility, filteredSlots 
    });
    
    const dateLabels = [weatherObj.days[startIdx].dateLabel];
    if (duration === 'overnight' && weatherObj.days[startIdx + 1]) dateLabels.push(weatherObj.days[startIdx + 1].dateLabel);

    const gearLogistics = {
      clothing: (parseInt(hazardSlot.rain) > 40) ? "<b>Full Waterproof Shell</b>" : "Standard layers.",
      advice: (parseInt(hazardSlot.rain) > 70) ? "High intensity rain cells." : "No tactical adjustments.",
      gearRange, minTemp: targetTemp,
      sleepTxt: duration === 'overnight' ? ` with <b>${sleepMode}</b> sleep loadout` : ""
    };

    const sections = [
      SituationReportView.renderDashboardHeader(weatherObj, weatherMode, cityInput),
      SituationReportView.renderMissionPlan(activity, duration, userWeight, dogComing, dogWeight, getMissionDayLabel(startIdx), isHighIntensity ? "🏃" : "🥾"),
      this._preparePulse(weatherObj, isNight, weatherMode),
      SituationReportView.renderTimeline(hazardEvents, dateLabels, weatherObj),
      this._prepareVisibility(weatherObj, startIdx, duration, isNight, isLowVisibility, hasHeadlamp),
      SituationReportView.renderGearLogistics(gearLogistics)
    ].filter(s => !!s);

    return {
      briefing: { score, severityColor: maxWeatherSeverity === 2 ? "red" : (maxWeatherSeverity === 1 ? "yellow" : "green"), sections },
      advice: getHazardAdvice({ check, weatherObj, isHighIntensity, dogComing, duration, isNight, missionScore: score.missionScore, startIdx, targetTemp, hasHeadlamp, activity })
    };
  },

  _getWeatherCheckSlot(weatherObj, duration, startIdx) {
    const mDay1 = weatherObj.days[startIdx];
    if (duration === 'quick') return (startIdx === 0) ? weatherObj.current : mDay1.start;
    if (duration === 'overnight') return mDay1.cold;
    return mDay1.peak;
  },

  _scanHazards(weatherObj, check, duration, startIdx, isHighIntensity) {
    let hazardEvents = [], maxWeatherSeverity = SituationReportView.getWeatherSeverity(check, isHighIntensity).severity;
    let filteredSlots = [check];
    
    if (weatherObj?.days?.[startIdx]) {
      const d1 = weatherObj.days[startIdx];
      const scanSlots = [{ slot: d1.peak, label: "Day 1 Peak", time: d1.peakTime, dateLabel: d1.dateLabel }];
      
      // Add hourly windows for detail
      if (d1.hourly) d1.hourly.forEach(h => scanSlots.push({ slot: h.slot, label: `+${h.delta}h Window`, time: h.time, dateLabel: d1.dateLabel }));

      // Add tomorrow's data if overnight
      if (duration === 'overnight' && weatherObj.days[startIdx + 1]) {
        const d2 = weatherObj.days[startIdx + 1];
        scanSlots.push({ slot: d2.cold, label: "Night Window", time: d2.coldTime, dateLabel: d2.dateLabel });
        scanSlots.push({ slot: d2.peak, label: "Day 2 Peak", time: d2.peakTime, dateLabel: d2.dateLabel });
      }

      scanSlots.forEach(item => {
        if (!item.slot) return;
        filteredSlots.push(item.slot);
        const sevObj = SituationReportView.getWeatherSeverity(item.slot, isHighIntensity);
        if (sevObj.severity > 0 && !hazardEvents.some(e => e.time === item.time)) hazardEvents.push(item);
        if (sevObj.severity > maxWeatherSeverity) maxWeatherSeverity = sevObj.severity;
      });
    }
    return { hazardSlot: check, hazardEvents, maxWeatherSeverity, filteredSlots };
  },

  _preparePulse(weatherObj, isNight, weatherMode) {
    if (!weatherObj || weatherObj.isManual) return "";
    const modeLabel = weatherMode === 'mock' ? "🧪 Mock Forecast" : "📡 Live Forecast";
    return SituationReportView.renderPulse(weatherObj.current, "Conditions stable.", isNight, modeLabel);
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