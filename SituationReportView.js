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
      <span>📋 SITUATION REPORT</span>
      <span class="mission-score-badge ${data.score.pulseClass}" onclick="toggleScoreTooltip(event, this)" style="border-color: ${data.score.color}; color: ${data.score.color}; margin-left: auto;">
        ${data.score.alertIcon}🛡️ <b>Mission Score: ${data.score.value}/100</b>
        <div class="score-tooltip">${data.score.explanation}</div>
      </span>
    </div>`;
    return this.renderCard(data.sections.join(hr), `briefing briefing-${data.severityColor}`, title);
  },

  renderDashboardHeader(weatherObj, weatherMode, cityInput) {
    const updatedText = (weatherObj && weatherObj.lastUpdated) ? `Updated: ${weatherObj.lastUpdated}` : "";
    const refreshIcon = (weatherObj && !weatherObj.isManual) ? 
      ` <span onclick="event.stopPropagation(); process(true)" style="cursor: pointer; color: var(--accent); font-weight: bold;" title="Refresh Forecast">🔄</span>` : "";
    return `<div><small style="opacity: 0.7; cursor: pointer;" onclick="showDebugJson()" title="View Raw JSON Data">${updatedText}${refreshIcon}</small></div>`;
  },

  renderMissionPlan(act, durationLabel, userWeight, dogComing, dogWeight, startDayInfo, intensityIcon) {
    const capitalizedDur = durationLabel.charAt(0).toUpperCase() + durationLabel.slice(1);
    return `<b>📋 MISSION PLAN</b><br>` +
      `&nbsp;&nbsp;&nbsp;${startDayInfo.icon} <b>Start:</b> ${startDayInfo.name}<br>` +
      `&nbsp;&nbsp;&nbsp;${intensityIcon} <b>${act.charAt(0).toUpperCase() + act.slice(1)}</b> (${capitalizedDur})<br>` +
      `&nbsp;&nbsp;&nbsp;👥 <b>Crew:</b> 👤 <b>${userWeight}kg</b>` + (dogComing ? ` + 🐾 <b>${dogWeight}kg</b> dog` : "");
  },

  renderPulse(current, nextChangeText, isNight, modeLabel) {
    const emoji = this.getWeatherEmoji(current.condition, isNight);
    return `<div style="display: flex; justify-content: space-between; align-items: center;">` +
      `<b>📡 NOWCASTING</b>` +
      `<small style="opacity: 0.6; cursor: pointer;" onclick="showDebugJson()">${modeLabel}</small>` +
      `</div>` +
      `&nbsp;&nbsp;&nbsp;<b>${current.temp}º</b> • ${emoji} ${current.condition}<br>` +
      `&nbsp;&nbsp;&nbsp;<small style="opacity:0.8;">⏳ Next Change: ${nextChangeText}</small>`;
  },

  renderTimeline(hazardsByDate, dateLabels, weatherObj) {
    let timeline = "<b>⚠️ HAZARD TIMELINE (Trip Windows)</b>";
    dateLabels.forEach((date, i) => {
      const hazards = hazardsByDate[date] || [];
      const dayData = weatherObj.days.find(d => d.dateLabel === date);
      const rangeTxt = dayData ? ` — <span style="font-weight:normal; opacity:0.8;">📈 ${dayData.peak.temp}º / 📉 ${dayData.cold.temp}º</span>` : "";
      
      timeline += (i === 0 ? "<br>" : "<br><br>") + `<span style="font-size:0.85em; opacity:0.7; font-weight:bold;">${date.toUpperCase()}</span>${rangeTxt}`;
      hazards.forEach(ev => {
        timeline += `<br>&nbsp;&nbsp;&nbsp;<b style="color: ${ev.sev.color}">${ev.time}</b>: ${ev.sev.reason}`;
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
    return `<b>🛡️ GEAR & TACTICS</b><br>` +
      `&nbsp;&nbsp;&nbsp;🧥 <b>Clothing:</b> ${data.clothing}<br>` +
      `&nbsp;&nbsp;&nbsp;⚡ <b>Advice:</b> ${data.advice}<br>` +
      `&nbsp;&nbsp;&nbsp;🚀 <b>Setup:</b> <b>${data.gearRange}</b> gear <i style="opacity: 0.75; font-size: 0.9em;">(optimized for <b>${data.minTemp}º</b> min. chill)</i>${data.sleepTxt}<br>` +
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
    if (w >= 30 || r >= 40 || t >= 35 || t < 0 || f < -2) {
      let reason = (r >= 40 ? `⛈️ Heavy Rain` : (w >= 30 ? `🚩 Wind (${w}km/h)` : (t >= 35 ? `🥵 Heat` : `🧊 Freezing`)));
      return { severity: 2, reason, color: '#ff7675' };
    }
    if (w >= 15 || r >= 20 || t < 10 || (isHighIntensity ? t >= 25 : t >= 30)) {
      let reason = (r >= 20 ? `🌧️ Rain` : (w >= 15 ? `💨 Breezy` : `❄️ Chill`));
      return { severity: 1, reason, color: '#f1c40f' };
    }
    return { severity: 0, reason: "", color: "" };
  }
};