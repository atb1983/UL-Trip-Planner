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

      const groups = [];
      hazards.forEach(h => {
        // Strip the temperature in parentheses to identify the core hazard type
        const type = h.sev.reason.replace(/\(-?\d+º\)/g, '').trim();
        const tMatch = h.sev.reason.match(/\((-?\d+)º\)/);
        const temp = tMatch ? parseInt(tMatch[1]) : null;

        if (groups.length > 0) {
          const last = groups[groups.length - 1];
          // Group if the hazard type and severity level (color) match the previous window
          if (last.type === type && last.color === h.sev.color) {
            last.end = h.time;
            if (temp !== null) {
              last.min = Math.min(last.min, temp);
              last.max = Math.max(last.max, temp);
            }
            return;
          }
        }
        groups.push({ start: h.time, end: h.time, type, color: h.sev.color, min: temp, max: temp });
      });

      groups.forEach(g => {
        const time = g.start === g.end ? g.start : `${g.start} to ${g.end}`;
        const tStr = g.min !== null ? ` (${g.min === g.max ? g.min : g.min + 'º...' + g.max}º)` : "";
        timeline += `<br>&nbsp;&nbsp;&nbsp;<span style="color: ${g.color}"><b>${time}</b>: ${g.type}${tStr}</span>`;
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
      `&nbsp;&nbsp;&nbsp;⚡ <b>Tactics:</b> ${tactics}<br>` +
      `&nbsp;&nbsp;&nbsp;🚀 <b>Setup:</b> <b>${data.gearRange}</b> gear <i style="opacity: 0.75; font-size: 0.9em;">(optimized for <b>${data.minTemp}º</b> minimum temperature)</i>${data.sleepTxt}<br>` +
      `<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>` +
      `<div style="margin-top:6px; opacity:0.6; font-size:0.85em; font-style: italic;">Gear and hydration below are dynamically calculated for this mission.</div>`;
  },

  renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset) {

    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round(windDeg / 45) % 8;
    const compass = directions[idx];
    
    // Granular Moon Phase mapping
    const p = moonPhase;
    let mE = "🌑", mN = "New Moon";
    if (p > 0.05 && p <= 0.2) { mE = "🌒"; mN = "Waxing Crescent"; }
    else if (p > 0.2 && p <= 0.3) { mE = "🌓"; mN = "First Quarter"; }
    else if (p > 0.3 && p <= 0.45) { mE = "🌔"; mN = "Waxing Gibbous"; }
    else if (p > 0.45 && p <= 0.55) { mE = "🌕"; mN = "Full Moon"; }
    else if (p > 0.55 && p <= 0.7) { mE = "🌖"; mN = "Waning Gibbous"; }
    else if (p > 0.7 && p <= 0.8) { mE = "🌗"; mN = "Last Quarter"; }
    else if (p > 0.8 && p <= 0.95) { mE = "🌘"; mN = "Waning Crescent"; }

    const isFullMoon = moonPhase > 0.4 && moonPhase <= 0.6;
    const moonLine = isOvernight ? `<div style="margin-bottom: 10px;"><small style="opacity:0.8;"><span style="font-size: 14px;">${mE}</span> <b>Moon:</b> ${mN}<br><span style="margin-left: 18px; opacity: 0.6;">${Math.round(p * 100)}% cycle • ⬆️${moonrise} ⬇️${moonset}</span></small></div>` : "";

    const hazardColor = "#ff7675"; // Warning Red
    const advisoryColor = "#f1c40f"; // Advisory Yellow
    const pollutionLine = (isOvernight && isFullMoon) ? `<div style="margin-bottom: 10px;"><small style="color: ${advisoryColor};"><span style="font-size: 14px;">⚠️</span> <b>Light Pollution:</b> High ambient light.</small></div>` : "";

    // Tactical Shelter Logic
    let sType = "Standard Tent (3-Season)";
    if (windSpeed >= 30) sType = "Pyramid Tarp or Storm Tent (Stability)";
    else if (temp >= 28) sType = "Net Tent or Mesh Inner (Max Airflow)";
    else if (windSpeed >= 15 || temp < 10) sType = "Solid Inner Tent (Draft Protection)";
    else if (temp >= 20 && windSpeed < 10) sType = "Bivy or Flat Tarp (Minimalist)";

    const isDynamic = sType !== "Standard Tent (3-Season)";
    const shelterLine = isOvernight ? `<div style="margin-bottom: 10px;"><small style="opacity:0.8;"><span style="font-size: 14px;">⛺</span> <b>Shelter:</b><br><span style="margin-left: 18px; color: ${isDynamic ? '#e67e22' : 'inherit'}; font-weight: bold;">${sType}</span></small></div>` : "";

    // Ground Stakes Logic
    let stakes = windSpeed >= 30 ? "Heavy Duty / Groundhogs" : (windSpeed >= 15 ? "Y-Stakes / Aluminum" : "Ultralight Ti-Stakes");
    const stakeLine = isOvernight ? `<div style="margin-bottom: 10px;"><small style="opacity:0.8;"><span style="font-size: 14px;">📍</span> <b>Stakes:</b><br><span style="margin-left: 18px; color: ${windSpeed >= 15 ? '#e67e22' : 'inherit'};">${stakes}</span></small></div>` : "";

    // Environmental Advice (SRP: Specific Site selection)
    const isCondensationRisk = humidity >= 85 && temp < 10;
    const isBugsSeason = month >= 3 && month <= 8 && temp > 15;
    const isTickSeason = month >= 2 && month <= 9 && temp > 7;
    const isHeatStress = temp >= 30;
    const isColdExposure = temp <= 4;

    let envAdvice = "";
    if (isCondensationRisk) {
      const msg = sType.includes("Net") ? "High risk, but shelter helps. Avoid depressions." : "High risk. Avoid riverbeds/depressions with current shelter.";
      envAdvice += `&nbsp;&nbsp;&nbsp;<small style="color: ${advisoryColor};"><span style="font-size: 14px;">💧</span> <b>Condensation:</b> ${msg}</small><br>`;
      envAdvice += `&nbsp;&nbsp;&nbsp;<small style="opacity:0.8;"><span style="font-size: 14px;">⛰️</span> <b>Site Elevation:</b> Pitch on a rise to stay above the dew point and cold air sinks.</small><br>`;
      envAdvice += `&nbsp;&nbsp;&nbsp;<small style="opacity:0.8;"><span style="font-size: 14px;">⛺</span> <b>Ventilation:</b> High morning condensation risk. Leave the door or vestibule open to maximize airflow.</small><br>`;
    }
    if (isBugsSeason) envAdvice += `&nbsp;&nbsp;&nbsp;<small style="color: ${hazardColor};"><span style="font-size: 14px;">🦟</span> <b>Bugs:</b> Mosquito season. Avoid standing water/high grass.</small><br>`;
    if (isTickSeason) envAdvice += `&nbsp;&nbsp;&nbsp;<small style="color: ${hazardColor};"><span style="font-size: 14px;">🕷️</span> <b>Ticks:</b> Tick activity detected. Avoid brush and check gear carefully.</small><br>`;
    if (isHeatStress) envAdvice += `&nbsp;&nbsp;&nbsp;<small style="color: ${hazardColor};"><span style="font-size: 14px;">🥵</span> <b>Heat Stress:</b> Stay hydrated. Pitch in deep shade if possible.</small><br>`;
    if (isColdExposure) envAdvice += `&nbsp;&nbsp;&nbsp;<small style="color: ${advisoryColor};"><span style="font-size: 14px;">🧊</span> <b>Cold Exposure:</b> Eat fat before bed. Keep filters/powerbanks in quilt.</small><br>`;
    if (humidity >= 90) envAdvice += `&nbsp;&nbsp;&nbsp;<small style="opacity:0.8;"><span style="font-size: 14px;">🧶</span> <b>Tarp Tip:</b> Extreme humidity. Add "drip lines" to guylines to divert runoff.</small><br>`;

    const isStorm = windSpeed >= 40;
    const stormStyles = `
      <style>
        @keyframes info-pulse { 0%, 100% { transform: scale(1); opacity: 0.8; } 50% { transform: scale(1.1); opacity: 1; } }
        @keyframes storm-glow { 0%, 100% { border-color: #ff7675; box-shadow: 0 0 5px rgba(255,118,117,0.3); } 50% { border-color: #ff4757; box-shadow: 0 0 15px rgba(255,118,117,0.6); } }
        details.tactical-dive summary { outline: none; cursor: pointer; color: var(--accent); font-weight: bold; font-size: 11px; font-family: sans-serif; list-style: none; display: flex; align-items: center; gap: 5px; }
        details.tactical-dive summary::-webkit-details-marker { display: none; }
      </style>
    `;

    // 5x5 Wind Rose Grid Mapping: [0-24 indices]
    // Mapping cardinal directions and center (-1) to specific grid slots
    const gridOrder = [
      7, -2,  0, -2,  1, // Row 0: NW, _, N, _, NE
     -2, -2, -2, -2, -2, // Row 1: _, _, _, _, _ (Moon at index 3)
      6, -2, -1, -2,  2, // Row 2: W, _, Shelter, _, E
     -2, -2, -2, -2, -2, // Row 3: _, _, _, _, _
      5, -2,  4, -2,  3  // Row 4: SW, _, S, _, SE
    ];

    const roseItems = gridOrder.map((val, gridIdx) => {
      let content = "", tooltip = "", style = "", interactive = false;

      if (val === -1) {
        content = "⛺";
        style = `transform: rotate(${windDeg}deg); font-size: 20px;`;
        tooltip = `<b>Shelter Site</b><br>Oriented rear-towards-${compass} for stability.`;
        interactive = true;
      } else if (val === -2) {
        const isMoonPos = isOvernight && (gridIdx === 3);
        if (isMoonPos) {
          content = mE;
          style = (isFullMoon ? 'filter: drop-shadow(0 0 8px #fff) drop-shadow(0 0 12px #a29bfe);' : 'filter: drop-shadow(0 0 5px #a29bfe);') + ' font-size: 18px;';
          tooltip = `<b>${mN}</b><br>${Math.round(p * 100)}% cycle<br>⬆️ ${moonrise} ⬇️ ${moonset}`;
          interactive = true;
        } else if (gridIdx === 11 && isBugsSeason) {
          content = "🦟";
          style = "font-size: 16px; filter: drop-shadow(0 0 5px #f1c40f);";
          tooltip = "<b>Bugs Hazard</b><br>Active season. Avoid high grass and water.";
          interactive = true;
        } else if (gridIdx === 13 && isCondensationRisk) {
          content = "🚫💧";
          style = "font-size: 16px; filter: drop-shadow(0 0 5px #ff7675);";
          tooltip = "<b>Terrain Hazard</b><br>Avoid riverbeds (cold air drainage sinks).";
          interactive = true;
        } else if (gridIdx === 1 && isCondensationRisk) {
          content = "💧";
          style = "font-size: 16px; filter: drop-shadow(0 0 5px #3498db);";
          tooltip = "<b>Condensation Risk</b><br>High saturation risk for this mission.";
          interactive = true;
        } else if (gridIdx === 23 && isTickSeason) {
          content = "🕷️";
          style = "font-size: 16px; filter: drop-shadow(0 0 5px #f39c12);";
          tooltip = "<b>Tick Alert</b><br>Active season. Check gear and body.";
          interactive = true;
        }
      } else {
        const isWind = val === idx;
        const arrows = ['⬇️', '↙️', '⬅️', '↖️', '⬆️', '↗️', '➡️', '↘️'];
        content = isWind ? arrows[val] : directions[val];
        style = isWind 
          ? "color:var(--accent); font-weight:bold; font-size: 24px; filter: drop-shadow(0 0 8px var(--accent)); animation: wind-float 2s ease-in-out infinite; z-index: 2; background: rgba(255,255,255,0.12); border-radius: 50%; width: 30px; height: 30px;"
          : "opacity:0.3;";
        tooltip = isWind ? `<b>Primary Wind</b><br>${windSpeed}km/h from ${compass}` : `<b>Direction</b><br>${directions[val]}`;
        interactive = true;
      }

      if (!content) return `<div></div>`;

      return `<div class="${interactive ? 'has-tooltip' : ''}" ${interactive ? 'onclick="toggleCustomTooltip(event, this)"' : ''} ` +
             `style="display:flex; align-items:center; justify-content:center; position:relative; cursor:${interactive ? 'help' : 'default'}; ${style}">` +
               `${content}` +
               (interactive ? `<div class="custom-tooltip" style="width: 130px; font-size: 10px; line-height: 1.3; padding: 8px;">${tooltip}</div>` : "") +
             `</div>`;
    });

    // Tarp Orientation Tips based on compass direction
    const orientationTips = {
      'N': 'Orient ridgeline N-S; pitch the windward edge lower.',
      'NE': 'Orient ridgeline NE-SW; anchor windward corners first.',
      'E': 'Orient ridgeline E-W; keep the windward edge flush to ground.',
      'SE': 'Orient ridgeline SE-NW; use a low-profile storm pitch.',
      'S': 'Orient ridgeline S-N; angle stakes 45° against the pull.',
      'SW': 'Orient ridgeline SW-NE; use a lean-to if wind is stable.',
      'W': 'Orient ridgeline W-E; face the open side away from gusts.',
      'NW': 'Orient ridgeline NW-SE; double-stake primary guylines.'
    };
    const tarpTip = orientationTips[compass] || "Minimize surface area exposed to wind.";

    const gridBorderStyle = isStorm 
      ? "border: 2px solid #ff7675; animation: storm-glow 1.5s infinite;" 
      : "border: 1px solid rgba(255,255,255,0.05); box-shadow: inset 0 0 10px rgba(0,0,0,0.5);";

    if (isOvernight) {
      // Context-aware Shelter Logic
      let sExplanation = "";
      if (sType.includes("Standard")) sExplanation = `A standard 3-season <b>tent</b> is recommended. Conditions are moderate with low wind (${windSpeed}km/h), providing a safe balance of protection and comfort.`;
      else if (sType.includes("Pyramid")) sExplanation = `Refers to a <b>tarp</b> or <b>tent pitch geometry</b>. Enclosed, steep-walled shapes (like Pyramids or Tunnel tents) are highly aerodynamic and provide superior stability in high-wind gale conditions.`;
      else if (sType.includes("Net")) sExplanation = `A <b>net</b>-based strategy focusing on maximum airflow. Best for hot nights (${temp}ºC) to prevent condensation while keeping insects out.`;
      else if (sType.includes("Solid Inner")) sExplanation = `A <b>tent</b> with solid fabric walls is recommended to block drafts. This traps a pocket of warm air, protecting you from cold winds or low temperatures.`;
      else if (sType.includes("Bivy")) sExplanation = `A <b>bivy</b> or flat tarp is a minimalist strategy. Sufficient for these stable, warm conditions to minimize pack weight while maintaining protection.`;

      // Context-aware Moon Logic
      let mExplanation = `The moon rises at <b>${moonrise}</b> and sets at <b>${moonset}</b>. `;
      if (p <= 0.1 || p >= 0.9) mExplanation += `As a <b>${mN}</b>, it stays near the sun and will be effectively invisible tonight.`;
      else if (isFullMoon) mExplanation += `As a <b>Full Moon</b>, it will be bright and provide high ambient light throughout the entire night.`;
      else if (p < 0.5) mExplanation += `In this <b>Waxing</b> phase, it will be visible primarily in the evening sky before setting.`;
      else mExplanation += `In this <b>Waning</b> phase, it rises very late or in the early morning hours.`;

      let vExplanation = isCondensationRisk ? `<b>Condensation Management:</b> When humidity is high (${humidity}%) and air is cold, temperature differentials cause moisture to bead on the fly. Leaving the door open allows warm, moist air to escape before it hits the cold fabric.` : "<b>Ventilation:</b> Standard venting is sufficient as humidity levels are manageable.";

      return stormStyles + 
             `<b style="color: var(--accent);">🏕️ CAMPING & WIND TACTICS</b>` +
             `<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 8px 0 12px 0;"></div>` +
             `<div style="text-align: center; margin-top: 5px; font-size: 11px;">🧭 <b>Wind Rose (${compass} <span style="color: ${isStorm ? '#ff7675' : 'inherit'};">@ ${windSpeed}km/h</span>)</b></div>` +
             `<div style="display: grid; grid-template-columns: repeat(5, 30px); grid-template-rows: repeat(5, 30px); gap: 4px; text-align: center; font-family: monospace; font-size: 10px; margin: 10px auto; padding: 12px; background: rgba(0,0,0,0.2); width: fit-content; border-radius: 8px; ${gridBorderStyle}">` +
               roseItems.join('') + 
             `</div>` +
             `<div style="background: rgba(255,255,255,0.05); border: 1px dashed rgba(255,255,255,0.15); border-radius: 8px; padding: 12px; margin: 15px 0;">` +
               `<small style="display: block; color: var(--accent); margin-bottom: 4px; text-transform: uppercase; font-size: 9px; letter-spacing: 1px;">Tactical Directive</small>` +
               `<div style="font-size: 12px; line-height: 1.5;">` +
                 `💡 <b>Pitch:</b> Orient tent rear towards ${compass}. ${tarpTip} Anchor windward corners first to prevent kiting.</small>` +
               `</div>` +
             `</div>` +
             `<div style="margin-top: 10px;">` +
               moonLine + shelterLine + stakeLine + pollutionLine + 
             `</div>` +
             `<div style="margin-top: 10px; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 10px;">${envAdvice}</div>` +
             `<details class="tactical-dive" style="margin: 10px 0 10px 15px;">` +
               `<summary>🧠 TACTICAL DEEP DIVE (Expand)</summary>` +
               `<div style="margin-top: 8px; font-size: 16px; font-family: sans-serif; line-height: 1.6; border-left: 2px solid var(--accent); padding-left: 12px; opacity: 0.9;">` +
                 `🌙 <b>Moon visibility:</b> ${mExplanation}<br><br>` +
                 `⛺ <b>Shelter Strategy:</b> ${sExplanation}<br><br>` +
                 `🌬️ ${vExplanation}<br><br>` +
                 `📍 <b>Windward Anchors:</b> 🚨 <b>Critical!</b> Pin corners facing the wind first to prevent the shelter from "kiting" (flying away) during setup.<br><br>` +
                 `📐 <b>Ridgeline:</b> Align ridgeline parallel to the wind vector (e.g., NE-SW for a NE wind) to minimize structural pressure.` +
               `</div>` +
             `</details>`;
    } else {
      return ""; // Hide the section if not overnight
    }
  },
  getWeatherEmoji(c, isNight = false) {
    if (!c) return isNight ? '🌙' : '🌡️';
    const cond = c.toLowerCase();
    if (cond.includes('rain') || cond.includes('drizzle')) return '🌧️';
    if (cond.includes('cloud')) return '☁️';
    if (cond.includes('clear') || cond.includes('sun')) return isNight ? '🌙' : '☀️'; // Moon icon for clear night
    if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) return '🌫️';
    return isNight ? '🌙' : '🌡️';
  },

  getWeatherSeverity(slot, isHighIntensity) {
    if (!slot) return { severity: 0, reason: "", color: "" };
    const t = parseInt(slot.temp), f = parseInt(slot.feel), w = parseInt(slot.wind), r = parseInt(slot.rain);
    const T = CONFIG.SCORE_THRESHOLDS;
    let severity = 0, reasons = [], color = "";
    
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const compass = directions[Math.round((slot.windDeg || 0) / 45) % 8];
    const windLabel = `(${compass} @${w}km/h)`;

    if (w >= T.WIND_CRITICAL || r >= T.RAIN_CRITICAL || t >= T.THERMAL_CRITICAL_HIGH || t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) {
      severity = 2;
      color = (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) ? '#1c4595' : '#ff7675';

      if (r >= T.RAIN_CRITICAL) reasons.push(`⛈️ Heavy Rain (${f}º)`);
      if (w >= T.WIND_CRITICAL) reasons.push(`🚩 Wind ${windLabel}`);
      else if (w >= T.WIND_ADVISORY) reasons.push(`💨 Breezy ${windLabel}`);
      if (t >= T.THERMAL_CRITICAL_HIGH) reasons.push(`🥵 Heat (${f}º)`);
      if (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) reasons.push(`🧊 Freezing (${f}º)`);
    } else if (w >= T.WIND_ADVISORY || r >= T.RAIN_ADVISORY || t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW || (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL)) {
      severity = 1;
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) color = "#3498db";
      else if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) color = "#e67e22";
      else color = '#f1c40f';

      if (r >= T.RAIN_ADVISORY) reasons.push(`🌧️ Rain (${f}º)`);
      if (w >= T.WIND_ADVISORY) reasons.push(`💨 Breezy ${windLabel}`);
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) reasons.push(`❄️ Chill (${f}º)`);
      if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) reasons.push(`🌡️ Warm (${f}º)`);
    }

    if (severity === 0) return { severity: 0, reason: "", color: "" };
    return { severity, reason: reasons.join(" + "), color };
  }
};