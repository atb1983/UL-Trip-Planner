/**
 * SituationReportView: Pure HTML generation logic.
 */
const SituationReportView = {
  renderCard(text, type = 'info', title = '') {
    const titleHtml = title ? `<div class="advice-card-title" style="border-left: 4px solid #e67e22;">${title}</div>` : '';
    return `<div class="advice-card advice-${type}" style="border-left: 4px solid #e67e22;">${titleHtml}${text}</div>`;
  },

  /**
   * Renders a "Pack All" toggle icon for section headers.
   */
  renderPackAllIcon(sectionId) {
    return `<span class="pack-icon pack-all" onclick="togglePackAll('${sectionId}')" title="Pack/Unpack all items in this section">🎒</span>`;
  },

  renderBriefing(data) {
    const commonStyles = `
      <style>
        .advice-card { position: relative; margin-bottom: 20px; } /* Ensure positioning context for absolute children */
        .mission-score-badge {
          position: absolute; top: 12px; right: 12px;
          font-size: 10px; padding: 3px 6px;
          white-space: nowrap;
          z-index: 5;
        }
        .briefing-header { display: flex; flex-direction: column; align-items: flex-start; padding-top: 45px; margin-bottom: 6px; }
        .briefing-header span { color: #3498db; font-size: 17px; font-family: inherit; font-weight: bold; text-transform: uppercase; text-align: left; }
        details.sit-rep-details summary { 
          outline: none; cursor: pointer; list-style: none; display: flex; align-items: center; 
          padding: 6px 0; font-size: 18px; font-family: inherit; font-weight: bold; color: #ffffff; text-transform: uppercase;
        }
        details.sit-rep-details summary::-webkit-details-marker { display: none; }
        details.sit-rep-details summary::marker { display: none; content: ""; }
        details.sit-rep-details summary::after {
          content: '▾'; font-size: 16px; margin-left: auto; opacity: 0.9; transition: transform 0.3s; color: inherit;
          background: rgba(255,255,255,0.15); width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; 
          border-radius: 50%; border: 1px solid rgba(255,255,255,0.2);
        }
        details.sit-rep-details[open] summary::after { transform: rotate(180deg); }
        details.sit-rep-details summary:hover { opacity: 0.9; }
        details.sit-rep-details summary small { font-weight: normal; margin-left: 10px; padding-right: 5px; color: #ffffff; opacity: 0.9; text-transform: none; }
        details.sit-rep-details { background: transparent; border: none; outline: none; }

        @keyframes row-entrance {
          from { opacity: 0; transform: translateX(-12px); }
          to { opacity: 1; transform: translateX(0); }
        }

        .essentials-row { 
          display: flex; align-items: center; padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,0.08); 
          font-size: 18px; animation: row-entrance 0.4s ease-out backwards;
        }
        .essentials-row:last-child { border-bottom: none; }
        .gear-item-packable { display: inline-flex; align-items: center; gap: 4px; transition: all 0.3s ease; }
        .pack-icon { 
          cursor: pointer; font-size: 24px; opacity: 0.6; transition: opacity 0.2s, transform 0.2s;
          user-select: none; filter: grayscale(1); margin-left: 8px; vertical-align: middle;
        }
        .pack-icon:hover { opacity: 1; transform: scale(1.2); filter: grayscale(0); }
        .pack-icon.active { opacity: 1; filter: grayscale(0); }
        
        /* Pack All Icon Styling */
        .pack-icon.pack-all { float: left; margin-right: 12px; font-size: 28px; opacity: 0.4; margin-top: -2px; }
        .pack-icon.pack-all.active { opacity: 1; filter: grayscale(0); }

        /* Larger icons for section headers */
        h3 .pack-icon { font-size: 32px; opacity: 0.8; vertical-align: middle; }
        h3 .pack-all { float: left; margin-right: 15px; margin-top: -2px; }
        
        /* Animated Strike-through */
        .strike-label { position: relative; display: inline-block; }
        .strike-label::after {
          content: "";
          position: absolute;
          left: 0;
          top: 55%;
          width: 0;
          height: 2px;
          background: currentColor;
          transition: width 0.3s ease-in-out;
          pointer-events: none;
        }
        /* Enable strike-through for both gear tables and checklist items */
        .gear-item-packable.packed .strike-label::after,
        .todo-item.checked .strike-label::after { width: 100%; }
        .gear-item-packable.packed, .todo-item.checked { opacity: 0.5; transition: opacity 0.3s; }

        .gear-item-packable .custom-tooltip { bottom: 125%; left: 50%; transform: translateX(-50%); }

        /* Glow Effects for Wind Rose */
        @keyframes grid-glow-night { 0%, 100% { box-shadow: 0 0 5px rgba(162, 155, 254, 0.2); } 50% { box-shadow: 0 0 15px rgba(162, 155, 254, 0.5); } }
        @keyframes grid-glow-storm { 0%, 100% { box-shadow: 0 0 5px rgba(255, 118, 117, 0.3); } 50% { box-shadow: 0 0 20px rgba(255, 118, 117, 0.6); } }
        .rose-glow-night { animation: grid-glow-night 3s infinite ease-in-out; border: 1px solid rgba(162, 155, 254, 0.3) !important; }
        .rose-glow-storm { animation: grid-glow-storm 1.5s infinite ease-in-out; border: 1px solid rgba(255, 118, 117, 0.5) !important; }

        .essentials-check { width: 18px; height: 18px; cursor: pointer; accent-color: #2ecc71; margin-right: 10px; }
        .essentials-check:checked + span { opacity: 0.5; text-decoration: line-through; }
      </style>
      <script>
        /**
         * Updates the mission status and weight gauge.
         */
        function checkGlobalPackingProgress() {
          const progressBar = document.getElementById('progress-bar');
          const statusMsg = document.querySelector('.status-msg');
          const statusBanner = document.querySelector('.status-banner');
          const weightTag = document.querySelector('.weight-tag');
          const ulTarget = parseFloat(document.getElementById('ul-target-val')?.value || 5.5);

          // Weight Gauge Logic
          let totalBase = 0, totalCons = 0, totalWorn = 0;
          const activeIcons = document.querySelectorAll('.pack-icon.active');
          
          activeIcons.forEach(icon => {
            const w = parseFloat(icon.getAttribute('data-weight') || 0);
            const isCons = icon.getAttribute('data-cons') === 'true';
            const isWorn = icon.getAttribute('data-worn') === 'true';
            
            if (isWorn) totalWorn += w;
            else if (isCons) totalCons += w;
            else totalBase += w;
          });

          const totalWeight = totalBase + totalCons;
          
          // Update Distribution Bar (Scaling relative to 10kg max for visual clarity)
          const scale = 10; 
          const baseFill = document.querySelector('.dist-fill-base');
          const consFill = document.querySelector('.dist-fill-cons');
          const wornFill = document.querySelector('.dist-fill-worn');
          
          if (baseFill) baseFill.style.width = (totalBase / scale * 100) + '%';
          if (consFill) consFill.style.width = (totalCons / scale * 100) + '%';
          if (wornFill) wornFill.style.width = (totalWorn / scale * 100) + '%';

          // Update Weight Text
          const weightDisplay = document.getElementById('current-weight-display');
          if (weightDisplay) weightDisplay.innerText = totalWeight.toFixed(2) + 'kg';

          // UL Target Achievement
          if (weightTag) {
            const isUL = totalBase <= ulTarget;
            weightTag.classList.toggle('ul-goal-success', isUL);
            if (isUL) {
               weightTag.innerHTML = '⚖️ ' + totalBase.toFixed(2) + 'kg <small>(UL ACHIEVED)</small>';
            } else {
               weightTag.innerHTML = '⚖️ ' + totalBase.toFixed(2) + 'kg';
            }
          }
          
          if (progressBar && progressBar.style.width === '100%') {
            if (statusMsg) statusMsg.innerHTML = "🏆 ALL GEAR PACKED";
            if (statusBanner) statusBanner.setAttribute('data-status', 'packed');
          } else if (statusMsg) {
            statusMsg.innerHTML = "📋 MISSION PREP";
            if (statusBanner) statusBanner.removeAttribute('data-status');
          }
        }

        /**
         * Toggles all packable items within a specific DOM container.
         */
        function togglePackAll(sectionId) {
          let container = document.getElementById(sectionId);
          
          // Fallback if the ID was assigned to a wrapper instead of the list
          if (!container) {
             container = document.querySelector('[data-section="' + sectionId + '"]');
          }
          
          if (!container) return;
          const packAllIcon = container.querySelector('.pack-all');
          const shouldPack = !packAllIcon.classList.contains('active');
          
          const icons = container.querySelectorAll('.pack-icon:not(.pack-all)');
          const names = [];
          icons.forEach(icon => {
            const name = icon.getAttribute('data-name');
            if (name) {
              names.push(name);
              icon.classList.toggle('active', shouldPack);
              const wrapper = icon.closest('.gear-item-packable');
              if (wrapper) wrapper.classList.toggle('packed', shouldPack);
            }
          });
          
          packAllIcon.classList.toggle('active', shouldPack);
          if (names.length > 0) {
            google.script.run.toggleMultipleItemsPacked(names, shouldPack);
          }

          // Trigger progress update
          if (typeof updateProgress === 'function') updateProgress();
          setTimeout(checkGlobalPackingProgress, 400);
        }

        /**
         * Toggles the packed status of a single gear item.
         */
        function togglePackItem(el, itemName) {
          const name = itemName || el.getAttribute('data-name');
          const isPacked = !el.classList.contains('active');
          el.classList.toggle('active', isPacked);
          const wrapper = el.closest('.gear-item-packable');
          if (wrapper) wrapper.classList.toggle('packed', isPacked);
          google.script.run.toggleItemPacked(name, isPacked);

          // Automatically update the "Pack All" icon in the section header based on current state
          const section = el.closest('div[id]');
          if (section) {
            const packAllIcon = section.querySelector('.pack-all');
            if (packAllIcon) {
              const otherIcons = section.querySelectorAll('.pack-icon:not(.pack-all)');
              const allPacked = Array.from(otherIcons).every(i => i.classList.contains('active'));
              packAllIcon.classList.toggle('active', allPacked);
            }
          }

          // Trigger progress update
          if (typeof updateProgress === 'function') updateProgress();
          setTimeout(checkGlobalPackingProgress, 400);
        }
      </script>
    `;
    const hr = '<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>';
    const missionScoreBadge = `<span class="mission-score-badge ${data.score.pulseClass}" onclick="toggleScoreTooltip(event, this)" style="border-color: ${data.score.color}; color: ${data.score.color};">
      ${data.score.alertIcon}🛡️ <b>Mission Score: ${data.score.value}/100</b>
      <div class="score-tooltip"><b>${data.score.generalAdvice}</b><br><br>${data.score.explanation}</div>
    </span>`;

    const briefingTitle = `
      <div class="briefing-header">
        ${missionScoreBadge}
        <span>SITUATION REPORT <small style="opacity:0.5; font-weight:normal;">(${data.modeLabel})</small></span>
      </div>`;

    return commonStyles + this.renderCard(briefingTitle + hr + data.sections.join(hr), `briefing briefing-${data.severityColor}`, '');
  },

  /**
   * Wraps a gear item name with a packable icon for the UI tables.
   */
  renderPackableItem(name, isPacked = false, weight = 0, icon = "", category = "", isConsumable = false, isWorn = false, isRecommended = false) {
    if (!name || name === "-") return name;
    const activeClass = isPacked ? 'active' : '';
    const packedClass = isPacked ? 'packed' : '';
    
    // Extract clean name for the click handler to avoid HTML breakage
    const cleanNameForJs = name.replace(/<[^>]*>?/gm, '').replace(/'/g, "\\'").trim();
    const displayIcon = (icon && !name.includes(icon)) ? `${icon} ` : "";
    
    let tooltipContent = `<b>Est: ${weight.toFixed(2)}kg</b>`;
    if (category) tooltipContent += `<br>Category: ${category}`;
    if (isConsumable) tooltipContent += `<br>⚡ Consumable`;
    if (isWorn) tooltipContent += `<br>👕 Worn Item`;
    if (isRecommended) tooltipContent += `<br>🛡️ Recommended for weather`;

    const recommendedStyle = isRecommended ? 'color: #e67e22; font-weight: 800;' : '';
    const weightTooltip = weight > 0 ? `<div class="custom-tooltip" style="width: 150px; text-align: center;">${tooltipContent}</div>` : "";
    const recommendedTag = isRecommended ? `<span style="color:#e67e22; margin-left:4px; font-size:12px;" title="Recommended for conditions">🛡️</span>` : "";
    const categoryAttr = `data-cons="${isConsumable}" data-worn="${isWorn}"`;

    return `<span class="gear-item-packable ${packedClass} has-tooltip" onclick="toggleCustomTooltip(event, this)">` +
             `<span class="strike-label" style="${recommendedStyle}">${displayIcon}${name}</span>${recommendedTag}` +
             `<span class="pack-icon ${activeClass}" onclick="togglePackItem(this, '${cleanNameForJs}')" data-name="${cleanNameForJs}" data-weight="${weight}" ${categoryAttr} title="Pack this item">🎒</span>` +
             `${weightTooltip}` +
           `</span>`;
  },

  renderMissionPlan(act, durationLabel, userWeight, dogComing, dogWeight, startDayInfo, intensityIcon) {
    const capitalizedDur = durationLabel.charAt(0).toUpperCase() + durationLabel.slice(1);
    const content = `&nbsp;&nbsp;&nbsp;${startDayInfo.icon} <b>Start:</b> ${startDayInfo.name}<br>` +
      `&nbsp;&nbsp;&nbsp;${intensityIcon} <b>${act.charAt(0).toUpperCase() + act.slice(1)}</b> (${capitalizedDur})<br>` +
      `&nbsp;&nbsp;&nbsp;👥 <b>Crew:</b> 👤 <b>${userWeight}kg</b>` + (dogComing ? ` + 🐾 <b>${dogWeight}kg</b> dog` : "");

    return `<details class="sit-rep-details">` +
      `<summary>📋 MISSION PLAN <small style="opacity:0.6;">(${act} • ${capitalizedDur})</small></summary>` +
      `<div style="margin-top:8px;">${content}</div>` +
      `</details>`;
  },

  renderPulse(current, nextChangeText, isNight) {
    const emoji = this.getWeatherEmoji(current.condition, isNight);
    const hasHazard = nextChangeText.includes('style="color:');
    const content = `&nbsp;&nbsp;&nbsp;<b>${current.feel}</b> • ${emoji} ${current.condition}<br>` +
      `&nbsp;&nbsp;&nbsp;<small style="opacity: ${hasHazard ? '1' : '0.8'};">⏳ Next Change: ${nextChangeText}</small>`;

    return `<details class="sit-rep-details" open>` +
      `<summary>📡 NOWCASTING <small style="opacity:0.6;">(${current.feel} • ${current.condition})</small></summary>` +
      `<div style="margin-top:8px;">${content}</div>` +
      `</details>`;
  },

  renderTimeline(hazardsByDate, dateLabels, weatherObj, duration) {
    let totalHazards = 0;
    Object.values(hazardsByDate).forEach(h => totalHazards += h.length);

    let timelineHtml = "";
    dateLabels.forEach((dInfo, i) => {
      const hazards = hazardsByDate[dInfo.date] || [];
      let maxSev = 0, headerColor = "";
      hazards.forEach(h => {
        if (h.sev.severity > maxSev) {
          maxSev = h.sev.severity;
          headerColor = h.sev.color;
        }
      });

      const dayData = weatherObj.days.find(d => d.dateLabel === dInfo.date);
      const rangeTxt = (dayData && duration !== 'quick') ? ` — ` +
        `<span class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="position:relative; cursor:help; font-weight:normal;">` +
          `📈 ${dayData.peak.feel}` +
          `<div class="custom-tooltip" style="width:140px;"><b>Peak Thermal Window</b><br>Expected high: ${dayData.peak.feel}</div>` +
        `</span>` +
        ` / ` +
        `<span class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="position:relative; cursor:help; font-weight:normal;">` +
          `📉 ${dayData.cold.feel}` +
          `<div class="custom-tooltip" style="width:140px;"><b>Cold Thermal Window</b><br>Expected low: ${dayData.cold.feel}</div>` +
        `</span>` : "";
      
      const headerStyle = maxSev > 0 ? `color: ${headerColor};` : "opacity:0.7;";
      const headerTitle = (duration === 'quick' && i === 0)
        ? `${dInfo.icon} <span style="color:#ffffff;">MISSION WINDOW</span> <small style="font-weight:600; color: #cbd5e0;">• ${dInfo.weekday} ${dInfo.date}</small>`
        : `${dInfo.icon} ${dInfo.label} • ${dInfo.weekday} <small style="font-weight:600; color: #cbd5e0;">${dInfo.date}</small>`;

      const dayMargin = i > 0 ? "margin-top: 14px;" : "";
      timelineHtml += `<div style="display:flex; align-items:center; font-weight:bold; ${headerStyle} ${dayMargin}"><span>${headerTitle}${rangeTxt}</span></div>`;

      const groups = [];
      hazards.forEach(h => {
        // Strip the temperature in parentheses to identify the core hazard type
        const type = h.sev.reason.replace(/\(-?\d+º\)/g, '').trim();
        const tMatch = h.sev.reason.match(/\((-?\d+)º\)/);
        const temp = tMatch ? parseInt(tMatch[1]) : null;

        if (groups.length > 0) {
          const last = groups[groups.length - 1];
          // Group if the hazard type and color match.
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

      groups.forEach((g, gIdx) => {
        const time = g.start === g.end ? g.start : `${g.start} to ${g.end}`;
        const tStr = g.min !== null ? ` (${g.min === g.max ? g.min : g.min + 'º...' + g.max}º)` : "";
        // Always show temperature (tStr) for neutral/stable slots, especially important for Quick mode
        timelineHtml += (gIdx === 0 ? "" : "<br>") + `&nbsp;&nbsp;&nbsp;<small style="color: ${g.color};"><b>${time}</b>: ${g.type || "Stable"}${tStr}</small>`;
      });

      if (hazards.length === 0) {
        timelineHtml += `&nbsp;&nbsp;&nbsp;<small style="opacity:0.5;">🌬️ No significant weather hazards detected.</small>`;
      }
    });

    return `<details class="sit-rep-details" ${totalHazards > 0 ? 'open' : ''}>` +
           `<summary>⚠️ HAZARD TIMELINE <small style="opacity:0.6;">(${totalHazards} alert${totalHazards !== 1 ? 's' : ''})</small></summary>` +
           `<div style="margin-top:8px;">${timelineHtml}</div>` +
           `</details>`;
  },

  renderVisibility(data) {
    const content = `&nbsp;&nbsp;&nbsp;<b class="vis-alert-pulse" style="color: ${data.color}">${data.icon} ${data.title}</b><br>` +
                    `&nbsp;&nbsp;&nbsp;<span style="color: ${data.color}; opacity: 0.9; font-style: italic;">${data.detail}</span>`;
    return `<details class="sit-rep-details" open>` +
           `<summary>👁️ VISIBILITY <small style="opacity:0.6;">(${data.title})</small></summary>` +
           `<div style="margin-top:8px;">${content}</div>` +
           `</details>`;
  },


  renderGearLogistics(data) {
    const isStandard = data.clothing.includes("Standard layers");
    const tactics = (data.advice === "No tactical adjustments.")
      ? `${data.clothing} recommended.`
      : (isStandard
          ? `${data.clothing} recommended. Note: ${data.advice}`
          : `We suggest ${data.clothing} due to ${data.advice}`);

    const content = `&nbsp;&nbsp;&nbsp;⚡ <b>Tactics:</b> ${tactics}<br>` +
      `&nbsp;&nbsp;&nbsp;🚀 <b>Setup:</b> <b>${data.gearRange}</b> gear <i style="opacity: 0.75; font-size: 0.9em;">(optimized for <b>${data.minTemp}º</b> minimum temperature)</i>${data.sleepTxt}<br>` +
      `<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 10px 0;"></div>` +
      `<div style="margin-top:6px; opacity:0.6; font-size:0.85em; font-style: italic;">Gear, mutirtion and hydration are dynamically calculated for this mission.</div>`;

    return `<details class="sit-rep-details">` +
           `<summary>🛡️ GEAR & TACTICS <small style="opacity:0.6;">(${data.gearRange} Setup)</small></summary>` +
           `<div style="margin-top:8px;">${content}</div>` +
           `</details>`;
  },

  renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {

    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round(windDeg / 45) % 8; // Wind direction index (0-7)
    const compass = directions[idx];
    
    // Granular Moon Phase mapping
    const isFullMoon = moonPhase > 0.4 && moonPhase <= 0.6;
    const p = moonPhase;
    let mE = "🌑", mN = "New Moon";
    if (p > 0.05 && p <= 0.2) { mE = "🌒"; mN = "Waxing Crescent"; }
    else if (p > 0.2 && p <= 0.3) { mE = "🌓"; mN = "First Quarter"; }
    else if (p > 0.3 && p <= 0.45) { mE = "🌔"; mN = "Waxing Gibbous"; }
    else if (p > 0.45 && p <= 0.55) { mE = "🌕"; mN = "Full Moon"; }
    else if (p > 0.55 && p <= 0.7) { mE = "🌖"; mN = "Waning Gibbous"; }
    else if (p > 0.7 && p <= 0.8) { mE = "🌗"; mN = "Last Quarter"; }
    else if (p > 0.8 && p <= 0.95) { mE = "🌘"; mN = "Waning Crescent"; }

    // Context-aware Moon Logic for Tooltip
    let mExplanation = `The moon rises at <b>${moonrise}</b> and sets at <b>${moonset}</b>. `;
    if (p <= 0.1 || p >= 0.9) mExplanation += `As a <b>${mN}</b>, it stays near the sun and will be effectively invisible tonight.`;
    else if (isFullMoon) mExplanation += `As a <b>Full Moon</b>, it will be bright and provide high ambient light throughout the entire night.`;
    else if (p < 0.5) mExplanation += `In this <b>Waxing</b> phase, it will be visible primarily in the evening sky before setting.`;
    else mExplanation += `In this <b>Waning</b> phase, it rises very late or in the early morning hours.`;

      const moonLine = isOvernight ? `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px;">${mE}</span> <b>Moon:</b> ${mN}<br><span style="margin-left: 18px; opacity: 0.7;">${Math.round(p * 100)}% cycle • ⬆️${moonrise} ⬇️${moonset}</span></small><div class="custom-tooltip" style="width:200px;">${mExplanation}</div></div>` : "";

    const hazardColor = "#ff7675"; // Warning Red
    const advisoryColor = "#f1c40f"; // Advisory Yellow
    const pollutionLine = (isOvernight && isFullMoon) ? `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${advisoryColor};"><span style="font-size: 14px;">⚠️</span> <b>Light Pollution:</b><br><span style="margin-left: 18px;">High ambient light risk.</span></small><div class="custom-tooltip" style="width:200px;">Full moon ambient light reduces sleep quality. Seek topographical shade or use an eye mask/buff to maintain deep sleep.</div></div>` : "";

    // Tactical Shelter Logic
    let sType = "Standard Tent (3-Season)";
    if (rain >= 40) sType = "Double-Wall Tent (Rain/Splash)"; // Heavy rain
    else if (windSpeed >= 30) sType = "Pyramid Tarp or Storm Tent (Stability)"; // High wind
    else if (temp >= 28) sType = "Net Tent or Mesh Inner (Max Airflow)"; // Hot
    else if (windSpeed >= 15 || temp < 10) sType = "Solid Inner Tent (Draft Protection)"; // Moderate wind or cold
    else if (temp >= 20 && windSpeed < 10) sType = "Bivy or Flat Tarp (Minimalist)";

    // Context-aware Shelter Logic for Tooltip
    let sExplanation = "";
    if (sType.includes("Double-Wall")) sExplanation = `Heavy rain (${rain}%) predicted. A <b>double-wall tent</b> with a bathtub floor prevents splash-back and flooding.`;
    else if (sType.includes("Standard")) sExplanation = `Standard 3-season <b>tent</b> recommended. Moderate wind (${windSpeed}km/h) and temps don't require specialized aerodynamic shapes.`;
    else if (sType.includes("Pyramid")) sExplanation = `Enclosed, steep-walled <b>Pyramid</b> or Tunnel shapes are highly aerodynamic. Best for stability in high-wind gale conditions.`;
    else if (sType.includes("Net")) sExplanation = `<b>Net</b> strategy for max airflow. Best for hot nights (${temp}ºC) to prevent condensation while stopping insects.`;
    else if (sType.includes("Solid Inner")) sExplanation = `<b>Solid wall tent</b> traps warm air and blocks drafts, protecting from wind chill or low temps.`;
    else if (sType.includes("Bivy")) sExplanation = `Minimalist <b>bivy/tarp</b> setup. Stable, warm conditions allow for significant weight savings here.`;

    const isDynamic = sType !== "Standard Tent (3-Season)"; // Highlight if not standard
    const shelterLine = isOvernight ? `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px;">⛺</span> <b>Shelter:</b><br><span style="margin-left: 18px; color: ${isDynamic ? '#e67e22' : 'inherit'}; font-weight: bold;">${sType}</span></small><div class="custom-tooltip" style="width:200px;">${sExplanation}</div></div>` : "";

    // Ground Stakes Logic (based on wind speed)
    let stakes = windSpeed >= 30 ? "Heavy Duty / Groundhogs" : (windSpeed >= 15 ? "Y-Stakes / Aluminum" : "Ultralight Ti-Stakes");
    let stakeExp = windSpeed >= 30 ? "Critical wind force requires maximum surface area (HD Y-Stakes) to prevent the shelter from pulling out." : "Standard Ti-Stakes are sufficient for these low-wind conditions.";
    const stakeLine = isOvernight ? `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px;">📍</span> <b>Stakes:</b><br><span style="margin-left: 18px; color: ${windSpeed >= 15 ? '#e67e22' : 'inherit'};">${stakes}</span></small><div class="custom-tooltip" style="width:200px;">${stakeExp}</div></div>` : "";

    // Environmental Advice (SRP: Specific Site selection)
    const isCondensationRisk = humidity >= 85 && temp < 10; // Use 'temp' from arguments
    const isBugsSeason = month >= 3 && month <= 8 && temp > 10;
    const isTickSeason = month >= 2 && month <= 9 && temp > 4;
    const isHeatStress = temp >= 30;
    const isColdExposure = temp <= 4;

    // Additional tactical advice based on conditions
    let envAdvice = "";
    if (isCondensationRisk) {
      const msg = sType.includes("Net") ? "High risk, but shelter helps. Avoid depressions." : "High risk. Avoid riverbeds/depressions.";
      envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${advisoryColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #3498db);">💦</span> <b>Condensation:</b><br><span style="margin-left: 18px;">${msg}</span></small><div class="custom-tooltip" style="width:200px;">High humidity and cold air create temperature differentials that bead moisture on the fly. Avoid low ground where air stagnates.</div></div>`;
      envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f1c40f);">⛰️</span><span style="margin-left: 18px;">Pitch on a rise.</span></small><div class="custom-tooltip" style="width:200px;">Cold air behaves like water, flowing downhill into "sinks." Pitching on a slight rise keeps you in warmer, drier air.</div></div>`;
      envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #ffffff);">⛺</span> <b>Ventilation:</b><br><span style="margin-left: 18px;">Leave doors open.</span></small><div class="custom-tooltip" style="width:200px;"><b>Active Airflow:</b> High humidity (${humidity}%) and cold air create condensation risks. Leaving the vestibule open allows moist breath to escape before it turns into "internal rain."</div></div>`;
    }
    if (isColdExposure && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #3498db);">🥶</span> <b>Extreme Cold:</b><br><span style="margin-left: 18px;">Invert water bottles.</span></small><div class="custom-tooltip" style="width:200px;">Store water bottles inverted to prevent freezing at the cap. Consider a pee bottle to avoid leaving the warmth of your sleeping bag.</div></div>`;
    if (windSpeed >= 30 && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f1c40f);">💨</span> <b>High Wind:</b><br><span style="margin-left: 18px;">Anchor with rocks.</span></small><div class="custom-tooltip" style="width:200px;">Supplement stakes with large rocks or logs, especially on guylines. Lower your tent pitch if possible to reduce wind profile.</div></div>`;
    if (rain >= 50 && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #3498db);">🌧️</span> <b>Heavy Rain:</b><br><span style="margin-left: 18px;">Dig a trench.</span></small><div class="custom-tooltip" style="width:200px;">In prolonged heavy rain, a small trench around your tent can divert water away from the footprint and prevent pooling.</div></div>`;
    if (isBugsSeason) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f1c40f);">🦟</span> <b>Bugs:</b><br><span style="margin-left: 18px;">Mosquito season active.</span></small><div class="custom-tooltip" style="width:200px;">Active biological hazard. Use mesh protection and avoid tall, unventilated grass where swarms gather.</div></div>`;
    if (isTickSeason) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f39c12);">🕷️</span> <b>Ticks:</b><br><span style="margin-left: 18px;">Tick activity detected.</span></small><div class="custom-tooltip" style="width:200px;">Ticks are active above 7ºC. Check gaiters and body for hitchhikers when moving through brush.</div></div>`;
    if (isHeatStress) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #ff7675);">🥵</span> <b>Heat Stress:</b><br><span style="margin-left: 18px;">Pitch in deep shade.</span></small><div class="custom-tooltip" style="width:200px;">Direct sun on a tent can increase interior temps by 10ºC+. Deep shade is critical for thermal recovery.</div></div>`;
    if (humidity >= 90) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #ffffff);">🧶</span> <b>Tarp Tip:</b><br><span style="margin-left: 18px;">Add drip lines.</span></small><div class="custom-tooltip" style="width:200px;">Tie small strings to your guylines to divert water runoff to the ground before it reaches the bivy or inner tent.</div></div>`;

    if (recentRain && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${advisoryColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #3498db);">💦</span> <b>Ground Saturation:</b><br><span style="margin-left: 18px;">Expect soft ground.</span></small><div class="custom-tooltip" style="width:200px;">Recent rain increases ground saturation. Expect soft ground, reduced stake holding power, and potential for pooling.</div></div>`;

    const isStorm = windSpeed >= 40;
    const stormStyles = `
      <style>
        @keyframes info-pulse { 0%, 100% { transform: scale(1); opacity: 0.8; } 50% { transform: scale(1.1); opacity: 1; } }
        @keyframes storm-glow { 0%, 100% { border-color: #ff7675; box-shadow: 0 0 5px rgba(255,118,117,0.3); } 50% { border-color: #ff4757; box-shadow: 0 0 15px rgba(255,118,117,0.6); } }
        details.tactical-dive summary { 
          outline: none; cursor: pointer; font-weight: bold; font-size: 11px;
          list-style: none; display: flex; align-items: center; gap: 5px; color: #ffffff; 
        }
        details.tactical-dive summary::-webkit-details-marker { display: none; }
        details.tactical-dive summary::marker { display: none; content: ""; } /* Hide default marker */
        .env-tactics-bg {
          background: linear-gradient(145deg, rgba(15, 15, 15, 0.9), rgba(5, 5, 5, 0.95));
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
          border-radius: 12px;
          padding: 20px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
        } /* Background for the expanded tactics section */
        
        .pitch-assistant-details {
          background: rgba(0, 0, 0, 0.4);
          backdrop-filter: blur(5px);
          -webkit-backdrop-filter: blur(5px);
          border-radius: 14px;
          border: 1px solid rgba(255, 255, 255, 0.1);
          padding: 5px 10px;
        }

        .wind-rose-instrument {
          display: grid; 
          grid-template-columns: repeat(5, 45px); 
          grid-template-rows: repeat(5, 45px); 
          gap: 6px; 
          justify-content: center;
          align-content: center;
          text-align: center; 
          margin: 15px auto; 
          padding: 30px; 
          position: relative;
          background: radial-gradient(circle, transparent 60%, rgba(52, 152, 219, 0.05) 61%, transparent 65%),
                      radial-gradient(circle, #151515 0%, #050505 100%);
          border-radius: 50%;
          width: 300px;
          max-width: 100%;
          aspect-ratio: 1 / 1;
        }
        .wind-rose-instrument > div { transition: transform 0.2s ease, color 0.2s ease; }
        .wind-rose-instrument > div:hover {
          color: var(--accent) !important; 
          transform: scale(1.2); 
          z-index: 10; 
        }
        @keyframes cardinal-reveal { 0% { transform: scale(0.8) rotate(-15deg); opacity: 0; } 100% { transform: scale(1) rotate(0deg); opacity: 1; } }
        .cardinal-label {
           font-family: inherit; font-weight: 800; font-size: 20px; 
           text-shadow: 0 0 10px rgba(52, 152, 219, 0.3);
           animation: cardinal-reveal 0.8s cubic-bezier(0.175, 0.885, 0.32, 1.275) both;
        }
        .env-details-container > div:last-child { 
          border-bottom: none !important; 
          margin-bottom: 0 !important; 
          padding-bottom: 0 !important; 
        }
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
        style = `transform: rotate(${windDeg}deg); font-size: 32px; filter: drop-shadow(0 0 10px rgba(255,255,255,0.2));`;
        tooltip = `<b>Shelter Site</b><br>Oriented rear-towards-${compass} for stability.`;
        interactive = true;
      } else if (val === -2) {
        const isMoonPos = isOvernight && (gridIdx === 3);
        if (isMoonPos) {
          content = mE;
          style = (isFullMoon ? 'filter: drop-shadow(0 0 8px #fff) drop-shadow(0 0 12px #a29bfe);' : 'filter: drop-shadow(0 0 5px #a29bfe);') + ' font-size: 24px;';
          tooltip = `<b>${mN}</b><br>${Math.round(p * 100)}% cycle<br>⬆️ ${moonrise} ⬇️ ${moonset}`;
          interactive = true;
        } else if (gridIdx === 11 && isBugsSeason) {
          content = "🦟";
          style = "font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px #f1c40f);";
          tooltip = "<b>Bugs Hazard</b><br>Active season. Avoid high grass and water.";
          interactive = true;
        } else if (gridIdx === 13 && isCondensationRisk) {
          content = "🚫💧";
          style = "font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px #ff7675);";
          tooltip = "<b>Terrain Hazard</b><br>Avoid riverbeds (cold air drainage sinks).";
          interactive = true;
        } else if (gridIdx === 1 && isCondensationRisk) {
          content = "💦";
          style = "font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px #3498db);";
          tooltip = "<b>Condensation Risk</b><br>High saturation risk for this mission.";
          interactive = true;
        } else if (gridIdx === 23 && isTickSeason) {
          content = "🕷️";
          style = "font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px #f39c12);";
          tooltip = "<b>Tick Alert</b><br>Active season. Check gear and body.";
          interactive = true;
        } else if (gridIdx === 17) {
          content = "🌲";
          style = "font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px #2ecc71);";
          let siteTips = [];
          if (windSpeed >= 30) siteTips.push("<b>Wind-Break:</b> Seek topographic lee side or dense tree cover.");
          if (rain >= 40) siteTips.push("<b>High Ground:</b> Avoid drainage basins and potential flash-flood zones.");
          if (humidity >= 85) siteTips.push("<b>Ridge Pitch:</b> Stay on elevated ground to avoid cold air drainage sinks.");
          if (siteTips.length === 0) siteTips.push("<b>LNT:</b> Pitch on durable, flat surfaces. Minimize impact.");
          tooltip = `<b>Site Selection</b><br>${siteTips.join('<br>')}`;
          interactive = true;
        }
      } else {
        const isWind = val === idx;
        const arrows = ['🚩⬇️', '🚩↙️', '🚩⬅️', '🚩↖️', '🚩⬆️', '🚩↗️', '🚩➡️', '🚩↘️'];
        const isCardinal = [0, 2, 4, 6].includes(val);
        content = isWind ? `<span style="display:inline-block; transform: scale(1.2) rotate(${windDeg}deg)">🚩</span>` : directions[val];
        style = isWind ? "color: #ff7675; font-size: 32px; z-index: 5; animation: info-pulse 2s infinite;" : 
                (isCardinal ? "color: rgba(255,255,255,0.8); font-weight: 900; font-size: 20px;" : "color: rgba(255,255,255,0.3); font-size: 14px;");
        
        tooltip = isWind ? `<b>Wind Inflow</b><br>${windSpeed}km/h from ${compass}` : `<b>${directions[val]}</b>`;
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
      'N': '📐 Orient ridgeline N-S; pitch the windward edge lower.',
      'NE': '📐 Orient ridgeline NE-SW; anchor windward corners first.',
      'E': '📐 Orient ridgeline E-W; keep the windward edge flush to ground.',
      'SE': '📐 Orient ridgeline SE-NW; use a low-profile storm pitch.',
      'S': '📐 Orient ridgeline S-N; angle stakes 45° against the pull.',
      'SW': '📐 Orient ridgeline SW-NE; use a lean-to if wind is stable.',
      'W': '📐 Orient ridgeline W-E; face the open side away from gusts.',
      'NW': '📐 Orient ridgeline NW-SE; double-stake primary guylines.'
    };
    const tarpTip = orientationTips[compass] || "Minimize surface area exposed to wind.";

    let gridClass = "";
    if (isStorm) gridClass = "rose-glow-storm";
    else if (isOvernight) gridClass = "rose-glow-night";

    const gridBorderStyle = isStorm 
      ? "border: 2px solid #ff7675;" 
      : "border: 1px solid rgba(255,255,255,0.05); box-shadow: inset 0 0 10px rgba(0,0,0,0.5);";

    if (isOvernight) {
      // Context-aware Shelter Logic
      let sExplanation = "";
      if (sType.includes("Double-Wall")) sExplanation = `Heavy rain (${rain}%) predicted. A <b>double-wall tent</b> with a bathtub floor prevents splash-back and flooding.`;
      else if (sType.includes("Standard")) sExplanation = `A standard 3-season <b>tent</b> is recommended. Conditions are moderate with low wind (${windSpeed}km/h), providing a safe balance of protection and comfort.`;
      else if (sType.includes("Pyramid")) sExplanation = `Refers to a <b>tarp</b> or <b>tent pitch geometry</b>. Enclosed, steep-walled shapes (like Pyramids or Tunnel tents) are highly aerodynamic and provide superior stability in high-wind gale conditions.`;
      else if (sType.includes("Net")) sExplanation = `A <b>net</b>-based strategy focusing on maximum airflow. Best for hot nights (${temp}ºC) to prevent condensation while keeping insects out.`;
      else if (sType.includes("Solid Inner")) sExplanation = `A <b>tent</b> with solid fabric walls is recommended to block drafts. This traps a pocket of warm air, protecting you from cold winds or low temperatures.`;
      else if (sType.includes("Bivy")) sExplanation = `A <b>bivy</b> or flat tarp is a minimalist strategy. Sufficient for these stable, warm conditions to minimize pack weight while maintaining protection.`;

      // Context-aware Moon Logic
      let mExplanation = `The moon rises at <b>${moonrise}</b> and sets at <b>${moonset}</b>. `;
      if (p <= 0.1 || p >= 0.9) mExplanation += `As a <b>${mN}</b>, it stays near the sun and will be effectively invisible tonight.`;
      else if (isFullMoon) mExplanation += `As a <b>Full Moon</b>, it will be bright and provide high ambient light throughout the entire night.`;
      else if (p < 0.5) mExplanation += `In this <b>Waxing</b> phase, it will be visible primarily in the evening sky before setting.`; // Waxing: visible evening
      else mExplanation += `In this <b>Waning</b> phase, it rises very late or in the early morning hours.`;

      const summaryHtml = `<div style="flex: 1;">` + // Flex container for title and wind rose
        `<span style="color: var(--accent); vertical-align: middle; letter-spacing: 1px; font-weight: 900;">🏕️ PITCH ASSISTANT</span>` +        
        `<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 12px 0;"></div>` +
        `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="text-align: center; margin-top: 10px; font-size: 13px; font-weight: bold; color: rgba(255,255,255,0.6); text-transform: uppercase; letter-spacing: 0.5px; position: relative; cursor: help;">` +
          `Compass Alignment: ${compass}` +
          `<div class="custom-tooltip" style="width: 220px; text-transform: none; font-weight: normal; letter-spacing: normal;">` +
            `<b>Primary Wind Vector:</b> This indicates the direction the wind is traveling FROM. Your shelter ridgeline should align with this vector to minimize drag.` +
          `</div>` +
        `</div>` +
        `<div class="wind-rose-instrument ${gridClass}" style="${gridBorderStyle}">` +
          roseItems.join('') + 
        `</div>` +
      `</div>`;

      const content = `<div style="background: rgba(52, 152, 219, 0.05); border: 1px solid rgba(52, 152, 219, 0.2); border-radius: 10px; padding: 16px; margin: 15px 0;">` +
          `<small style="display: block; color: var(--accent); margin-bottom: 8px; text-transform: uppercase; font-size: 13px; letter-spacing: 0.5px; font-weight: bold;">Mission Strategy</small>` +
          `<div style="font-size: 17px; line-height: 1.6; color: #fff;">` +
            `💡 Wind will be flowing from the <b>${compass}</b> at <b>${windSpeed}km/h</b>. Pitch the shelter ⛺ with the <b>rear facing ${compass}</b> for maximum stability. <br><br>${tarpTip}` +
          `</div>` +
        `</div>` +
        `<div style="margin-top: 25px;">` +
          `<div style="font-size: 12px; color: rgba(255,255,255,0.4); text-transform: uppercase; font-weight: 800; margin-bottom: 12px; letter-spacing: 1px;">Environmental Details</div>` +
          `<div class="env-details-container" style="background: rgba(255, 255, 255, 0.02); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 12px; padding: 16px;">` +
            `${moonLine}${shelterLine}${stakeLine}${pollutionLine}${envAdvice}` +
          `</div>` +
        `</div>`;
      
      return stormStyles + 
             `<details class="sit-rep-details pitch-assistant-details" ${isStorm ? 'open' : ''}>` +
             `<summary>${summaryHtml}</summary>` +
             `<div class="env-tactics-bg" style="margin-top:10px;">${content}</div>` +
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
    const windLabel = `(${compass} @ ${w}km/h)`;

    if (w >= T.WIND_CRITICAL || r >= T.RAIN_CRITICAL || t >= T.THERMAL_CRITICAL_HIGH || t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) {
      severity = 2;
      color = (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) ? '#1c4595' : '#ff7675';

      if (r >= T.RAIN_CRITICAL) reasons.push(`⛈️ Heavy Rain (${f}º)`);
      if (w >= T.WIND_CRITICAL) reasons.push(`🚩 Wind ${windLabel}`);
      else if (w >= T.WIND_ADVISORY) reasons.push(`🚩 Breezy ${windLabel}`);
      if (t >= T.THERMAL_CRITICAL_HIGH) reasons.push(`🥵 Heat (${f}º)`);
      if (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) reasons.push(`🧊 Freezing (${f}º)`);
    } else if (w >= T.WIND_ADVISORY || r >= T.RAIN_ADVISORY || t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW || (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL)) {
      severity = 1;
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) color = "#3498db";
      else if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) color = "#e67e22";
      else color = '#f1c40f';

      if (r >= T.RAIN_ADVISORY) reasons.push(`🌧️ Rain (${f}º)`);
      if (w >= T.WIND_ADVISORY) reasons.push(`🚩 Breezy ${windLabel}`);
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) reasons.push(`❄️ Chill (${f}º)`);
      if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) reasons.push(`🌡️ Warm (${f}º)`);
    }

    if (severity === 0) return { severity: 0, reason: "", color: "" };
    return { severity, reason: reasons.join(" + "), color };
  }
};