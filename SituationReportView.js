/**
 * SituationReportView: Pure HTML generation logic.
 */
const SituationReportView = {
  renderCard(text, type = 'info', title = '') {
    const titleHtml = title ? `<div class="advice-card-title">${title}</div>` : '';
    return `<div class="advice-card advice-${type}">${titleHtml}${text}</div>`;
  },

  renderBriefing(data) {
    const hr = '<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>';
    const title = `<div class="briefing-header">
      <span>📋 SITUATION REPORT <small style="opacity:0.5; font-weight:normal;">(${data.modeLabel})</small></span>
      <span class="mission-score-badge ${data.score.pulseClass}" onclick="toggleScoreTooltip(event, this)" style="border-color: ${data.score.color}; color: ${data.score.color}; margin-left: auto;">
        ${data.score.alertIcon}🛡️ <b>Mission Score: ${data.score.value}/100</b>
        <div class="score-tooltip">${data.score.explanation}</div>
      </span>
    </div>`;
    return this.renderCard(data.sections.join(hr), `briefing briefing-${data.severityColor}`, title);
  },

  renderDashboardHeader(weatherObj, weatherMode, cityInput) {
    return ""; // Metadata moved to Briefing Header
  },

  renderMissionPlan(act, durationLabel, userWeight, dogComing, dogWeight, startDayInfo, intensityIcon, elevation) {
    const capitalizedDur = durationLabel.charAt(0).toUpperCase() + durationLabel.slice(1);
    return `<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>` +
      `<b>📋 MISSION PLAN</b><br>` +
      `&nbsp;&nbsp;&nbsp;${startDayInfo.icon} <b>Start:</b> ${startDayInfo.name}<br>` +
      `&nbsp;&nbsp;&nbsp;${intensityIcon} <b>${act.charAt(0).toUpperCase() + act.slice(1)}</b> (${capitalizedDur})<br>` +
      (elevation ? `&nbsp;&nbsp;&nbsp;⛰️ <b>Elevation:</b> ${elevation}m<br>` : '') +
      `&nbsp;&nbsp;&nbsp;👥 <b>Crew:</b> 👤 <b>${userWeight}kg</b>` + (dogComing ? ` + 🐾 <b>${dogWeight}kg</b> dog` : "");
  },

  renderPulse(current, nextChangeText, isNight, updateInfo) {
    const emoji = this.getWeatherEmoji(current.condition, isNight);
    const hasHazard = nextChangeText.includes('style="color:');
    return `<div style="display: flex; justify-content: space-between; align-items: center;">` +
      `<b>📡 NOWCASTING</b>` +
      `<small style="opacity: 0.6; cursor: pointer;" onclick="showDebugJson()" title="View Raw JSON Data">${updateInfo}</small>` +
      `</div>` +
      `&nbsp;&nbsp;&nbsp;<b>${current.feel}</b> • ${emoji} ${current.condition}<br>` +
      `&nbsp;&nbsp;&nbsp;<small style="opacity: ${hasHazard ? '1' : '0.8'};">⏳ Next Change: ${nextChangeText}</small>`;
  },

  renderTimeline(hazardsByDate, dateLabels, weatherObj) {
    let timeline = "<b>⚠️ HAZARD TIMELINE (Trip Windows)</b>";
    dateLabels.forEach((date, i) => {
      const hazards = hazardsByDate[date] || [];
      let maxSev = 0, headerColor = "";
      hazards.forEach(h => {
        if (h.sev.severity > maxSev) {
          maxSev = h.sev.severity;
          headerColor = h.sev.color;
        }
      });

      const dayData = weatherObj.days.find(d => d.dateLabel === date);
      const rangeTxt = dayData ? ` — <span style="font-weight:normal; opacity:0.8;">📈 ${dayData.peak.feel} / 📉 ${dayData.cold.feel}</span>` : "";
      
      const headerStyle = maxSev > 0 ? `color: ${headerColor};` : "opacity:0.7;";
      timeline += (i === 0 ? "<br>" : "<br><br>") + `<span style="font-size:0.85em; font-weight:bold; ${headerStyle}">${date.toUpperCase()}</span>${rangeTxt}`;
      hazards.forEach(ev => {
        timeline += `<br>&nbsp;&nbsp;&nbsp;<span style="color: ${ev.sev.color}"><b>${ev.time}</b>: ${ev.sev.reason}</span>`;
      });
      if (hazards.length === 0) {
        timeline += `<br>&nbsp;&nbsp;&nbsp;<small style="opacity:0.5;">🌬️ No significant weather hazards detected.</small>`;
      }
    });
    return timeline;
  },

  renderVisibility(data) {
    return `👁️ <b>VISIBILITY:</b> <b class="vis-alert-pulse" style="color: ${data.color}">${data.icon} ${data.title}</b><br>` +
           `&nbsp;&nbsp;&nbsp;┗ <span style="color: ${data.color}; opacity: 0.9; font-style: italic;">${data.detail}</span>`;
  },

  renderGearLogistics(data) {
    const isStandard = data.clothing.includes("Standard layers");
    const tactics = (data.advice === "No tactical adjustments.")
      ? `${data.clothing} recommended.`
      : (isStandard
          ? `${data.clothing} recommended. Note: ${data.advice}`
          : `We suggest ${data.clothing} due to ${data.advice}`);

    return `<b>🛡️ GEAR & TACTICS</b><br>` +
      `&nbsp;&nbsp;&nbsp;⚡ <b>Clothing:</b> ${tactics}<br>` +
      `&nbsp;&nbsp;&nbsp;🚀 <b>Setup:</b> <b>${data.gearRange}</b> gear <i style="opacity: 0.75; font-size: 0.9em;">(optimized for <b>${data.minTemp}º</b> minimum temperature)</i>${data.sleepTxt}<br>` +
      `<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>` +
      `<div style="margin-top:6px; opacity:0.6; font-size:0.85em; font-style: italic;">Gear and hydration below are dynamically calculated for this mission.</div>`;
  },

  getWeatherEmoji(c, isNight = false) {
    if (!c) return isNight ? '🌙' : '🌡️';
    const cond = c.toLowerCase();
    if (cond.includes('rain') || cond.includes('drizzle')) return '🌧️';
    if (cond.includes('cloud')) return '☁️';
    if (cond.includes('clear') || cond.includes('sun')) return isNight ? '🌙' : '☀️';
    if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) return '🌫️';
    return isNight ? '🌙' : '🌡️';
  },

  getWeatherSeverity(slot, isHighIntensity) {
    if (!slot) return { severity: 0, reason: "", color: "" };
    const t = parseInt(slot.temp), f = parseInt(slot.feel), w = parseInt(slot.wind), r = parseInt(slot.rain);
    const T = CONFIG.SCORE_THRESHOLDS;
    let severity = 0, reasons = [], color = "";

    if (w >= T.WIND_CRITICAL || r >= T.RAIN_CRITICAL || t >= T.THERMAL_CRITICAL_HIGH || t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) {
      severity = 2;
      color = (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) ? '#1c4595' : '#ff7675';

      if (r >= T.RAIN_CRITICAL) reasons.push(`⛈️ Heavy Rain (${f}º)`);
      if (w >= T.WIND_CRITICAL) reasons.push(`🚩 Wind (${w}km/h)`);
      else if (w >= T.WIND_ADVISORY) reasons.push(`💨 Breezy`);
      if (t >= T.THERMAL_CRITICAL_HIGH) reasons.push(`🥵 Heat (${f}º)`);
      if (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) reasons.push(`🧊 Freezing (${f}º)`);
    } else if (w >= T.WIND_ADVISORY || r >= T.RAIN_ADVISORY || t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW || (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL)) {
      severity = 1;
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) color = "#3498db";
      else if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) color = "#e67e22";
      else color = '#f1c40f';

      if (r >= T.RAIN_ADVISORY) reasons.push(`🌧️ Rain (${f}º)`);
      if (w >= T.WIND_ADVISORY) reasons.push(`💨 Breezy`);
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) reasons.push(`❄️ Chill (${f}º)`);
      if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) reasons.push(`🌡️ Warm (${f}º)`);
    }

    if (severity === 0) return { severity: 0, reason: "", color: "" };
    return { severity, reason: reasons.join(" + "), color };
  }
};