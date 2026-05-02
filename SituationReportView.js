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
  
  CATEGORY_COLORS: {
    'nutrition': '#2ecc71', // Green
    'safety': '#e74c3c',    // Red
    'base': '#3498db',      // Blue
    'other': '#9b59b6'      // Purple
  },

  CATEGORY_BG_COLORS: {
    'nutrition': 'rgba(46, 204, 113, 0.05)',
    'safety': 'rgba(231, 76, 60, 0.05)',
    'base': 'rgba(52, 152, 219, 0.05)',
    'other': 'rgba(155, 89, 182, 0.05)'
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

        .todo-item.essentials-item {
          display: flex; align-items: stretch; padding: 0; border-bottom: 1px solid rgba(255,255,255,0.05); 
          font-size: inherit; animation: row-entrance 0.4s ease-out backwards;
          background: transparent; margin-bottom: 0;
        }
        .todo-item.essentials-item .gear-item-packable { flex: 1; }
        .todo-item.essentials-item:last-child { border-bottom: 1px solid rgba(255,255,255,0.05); }
        .gear-item-packable { display: inline-flex; align-items: center; gap: 4px; transition: all 0.3s ease; }
        .pack-icon { 
          cursor: pointer; font-size: 24px; opacity: 0.6; transition: opacity 0.2s, transform 0.2s;
          user-select: none; filter: grayscale(1); margin-left: 8px;
        }
        .pack-icon:hover { opacity: 1; transform: scale(1.2); filter: grayscale(0); }
        .pack-icon.active { opacity: 1; filter: grayscale(0); }
        
        /* Pack All Icon Styling */
        .pack-icon.pack-all { float: left; margin-right: 12px; font-size: 28px; opacity: 0.4; margin-top: -2px; }
        .pack-icon.pack-all.active { opacity: 1; filter: grayscale(0); }

        /* Larger icons for section headers */
        h3 .pack-icon { font-size: 32px; opacity: 0.8; vertical-align: middle; }
        h3 .pack-all { float: left; margin-right: 15px; margin-top: -2px; }
        
        .gear-item-packable .custom-tooltip { bottom: 125%; left: 50%; transform: translateX(-50%); }

        /* Glow Effects for Wind Rose */
        @keyframes grid-glow-night { 0%, 100% { box-shadow: 0 0 5px rgba(162, 155, 254, 0.2); } 50% { box-shadow: 0 0 15px rgba(162, 155, 254, 0.5); } }
        @keyframes grid-glow-storm { 0%, 100% { box-shadow: 0 0 5px rgba(255, 118, 117, 0.3); } 50% { box-shadow: 0 0 20px rgba(255, 118, 117, 0.6); } }
        .rose-glow-night { animation: grid-glow-night 3s infinite ease-in-out; border: 1px solid rgba(162, 155, 254, 0.3) !important; }
        .rose-glow-storm { animation: grid-glow-storm 1.5s infinite ease-in-out; border: 1px solid rgba(255, 118, 117, 0.5) !important; }

        .essentials-check { width: 18px; height: 18px; cursor: pointer; accent-color: #2ecc71; margin-right: 10px; }
        .essentials-check:checked + span { opacity: 0.5; text-decoration: line-through; }

        .category-footer {
          margin-top: 12px;
          padding-top: 10px;
          border-top: 1px solid rgba(255,255,255,0.1);
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          opacity: 0.6;
        }

        /* Sky Awareness Timeline */
        .sky-track { display: flex; gap: 4px; overflow-x: auto; padding: 10px 0; scrollbar-width: none; -ms-overflow-style: none; }
        .sky-track::-webkit-scrollbar { display: none; }
        .sky-node { flex: 0 0 42px; display: flex; flex-direction: column; align-items: center; background: rgba(255,255,255,0.03); border-radius: 8px; padding: 6px 2px; border: 1px solid rgba(255,255,255,0.05); }
        .sky-node.day { background: linear-gradient(to bottom, #1e3a8a22, transparent); }
        .sky-node.night { background: linear-gradient(to bottom, #00000044, transparent); }
        .sky-node .time { font-size: 9px; font-weight: 800; margin-bottom: 4px; opacity: 0.5; }
        .sky-node .icon { font-size: 18px; margin-bottom: 2px; }
        .sky-node .exposure { font-size: 8px; font-weight: 900; text-transform: uppercase; }
        .sky-insight { font-size: 13px; line-height: 1.4; color: #cbd5e0; margin-top: 8px; font-style: italic; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 8px; }
      </style>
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
  renderPackableItem(name, isPacked = false, weight = 0, icon = "", category = "", isConsumable = false, isWorn = false, isRecommended = false, displayName = "") {
    if (!name || name === "-") return name;
    const activeClass = (isPacked || isWorn) ? 'active' : '';
    const packedClass = (isPacked || isWorn) ? 'packed' : '';
    
    // Extract clean name for the click handler to avoid HTML breakage
    const cleanNameForJs = name.replace(/<[^>]*>?/gm, '').trim();
    const escapedName = cleanNameForJs.replace(/'/g, "\\'");
    const displayIcon = (icon && !name.includes(icon)) ? `${icon} ` : "";
    const displayText = displayName || name;
    
    let tooltipContent = `<b>Est: ${weight.toFixed(2)}kg</b>`;
    if (category) tooltipContent += `<br>Category: ${category}`;
    if (isConsumable) tooltipContent += `<br>⚡ Consumable`;
    if (isWorn) tooltipContent += `<br>👕 Worn Item`;
    if (isRecommended) tooltipContent += `<br>🛡️ Recommended for weather`;

    const isEssentialsCategory = ['nutrition', 'safety', 'base', 'other'].includes(category);
    const categoryColor = isEssentialsCategory ? (this.CATEGORY_COLORS[category] || this.CATEGORY_COLORS['other']) : 'transparent';
    const categoryBg = isEssentialsCategory ? (this.CATEGORY_BG_COLORS[category] || this.CATEGORY_BG_COLORS['other']) : 'transparent';
    
    const recommendedStyle = isRecommended ? 'color: #e67e22; font-weight: 800;' : '';
    const itemStyle = `border-left: 3px solid ${categoryColor}; background-color: ${categoryBg}; padding: 10px 0 10px ${isEssentialsCategory ? '12px' : '4px'}; border-radius: 0; display: flex; justify-content: space-between; align-items: center; box-sizing: border-box;`; // Apply both border and background
    const recommendedTag = isRecommended ? `<span style="color:#e67e22; margin-left:4px; font-size:12px;" title="Recommended for conditions">🛡️</span>` : "";
    const categoryAttr = `data-cons="${isConsumable}" data-worn="${isWorn}"`;

    const normName = GearUtils.normalize(cleanNameForJs);
    return `<span class="gear-item-packable ${packedClass} has-tooltip" onclick="toggleCustomTooltip(event, this)" style="${itemStyle}">` +
             `<div style="display:flex; align-items:center; gap:4px; flex:1; justify-content: flex-end; padding-right: 8px;">` +
               `<span class="strike-label" style="${recommendedStyle}">${displayIcon}${displayText}</span>${recommendedTag}` +
             `</div>` +
             `<span class="pack-icon ${activeClass}" onclick="event.stopPropagation(); togglePackItem(this, '${escapedName}')" data-name="${cleanNameForJs}" data-norm-name="${normName}" data-weight="${weight}" ${categoryAttr} title="Pack this item">🎒</span>` +
           `</span>`;
  },

  renderSkyAwareness(hourly, sunsetRaw, sunriseRaw, moonPhase) {
    if (!hourly || hourly.length === 0) return "";

    const skyStyles = `
      <style>
        .sky-timeline-card { 
          background: #000; 
          border: 1px solid rgba(255,255,255,0.15); 
          border-radius: 12px; 
          padding: 15px; 
          margin-bottom: 15px; 
          box-shadow: 0 0 20px rgba(52, 152, 219, 0.1); /* Subtle celestial glow */
        }
        .sky-track { 
          display: flex; gap: 6px; overflow-x: auto; padding: 15px 10px; scrollbar-width: none; -ms-overflow-style: none; 
          mask-image: linear-gradient(to right, transparent, black 5%, black 95%, transparent); -webkit-mask-image: linear-gradient(to right, transparent, black 5%, black 95%, transparent);
          border-radius: 10px;
          position: relative;
          transition: filter 0.4s cubic-bezier(0.4, 0, 0.2, 1);
          will-change: filter;
        }
        .sky-track::-webkit-scrollbar { display: none; }
        .sky-node { flex: 0 0 52px; display: flex; flex-direction: column; align-items: center; border-radius: 10px; padding: 10px 2px; border: 1px solid rgba(255,255,255,0.15); box-shadow: 0 4px 10px rgba(0,0,0,0.3); transition: transform 0.2s; }
        .sky-node:hover { transform: translateY(-3px); border-color: rgba(255,255,255,0.3); }
        
        /* Night Vision Mode Highlights */
        .sky-track.night-vision-active .sky-node[data-stargazing="true"] { 
          border-color: #a29bfe; 
          box-shadow: 0 0 15px rgba(162, 155, 254, 0.6); 
          background: rgba(162, 155, 254, 0.2);
          transform: scale(1.05);
          z-index: 2;
        }
        .sky-track.night-vision-active .sky-node[data-stargazing="false"] { opacity: 0.25; filter: grayscale(1); }

        /* Milky Way Mode Highlights */
        .sky-track.mw-active .sky-node[data-celestial="true"] {
          border-color: #55efc4;
          box-shadow: 0 0 15px rgba(85, 239, 196, 0.4);
          background: rgba(85, 239, 196, 0.15);
          transform: scale(1.05);
          z-index: 2;
        }
        .sky-track.mw-active .sky-node[data-celestial="false"] { opacity: 0.25; filter: grayscale(1); }

        .mw-toggle {
          background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #888;
          border-radius: 6px; padding: 2px 8px; font-size: 12px; cursor: pointer; font-weight: 800; transition: all 0.2s;
        }
        .mw-toggle.active { background: #55efc4; color: #000; border-color: #fff; box-shadow: 0 0 10px #55efc4; }

        /* Cloud Diffusion Mode Highlights (Photography) */
        .sky-track.photo-mode-active .sky-node[data-cloud-diffusion="true"] {
          border-color: #fa709a;
          box-shadow: 0 0 15px rgba(250, 112, 154, 0.6);
          background: rgba(250, 112, 154, 0.2);
          transform: scale(1.05);
          z-index: 2;
        }
        .sky-track.photo-mode-active .sky-node[data-cloud-diffusion="false"] { opacity: 0.25; filter: grayscale(1); }

        .photo-mode-toggle {
          background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #888;
          border-radius: 6px; padding: 2px 8px; font-size: 12px; cursor: pointer; font-weight: 800; transition: all 0.2s;
        }
        .photo-mode-toggle.active { background: #fa709a; color: #fff; border-color: #fff; box-shadow: 0 0 10px #fa709a; }

        /* Sun Exposure Mode Highlights */
        .sky-track.sun-exposure-active .sky-node[data-sun-hazard="true"] { 
          border-color: #f1c40f; 
          box-shadow: 0 0 15px rgba(241, 196, 15, 0.6); 
          background: rgba(241, 196, 15, 0.2);
          transform: scale(1.05);
          z-index: 2;
        }
        .sky-track.sun-exposure-active .sky-node[data-sun-hazard="false"] { opacity: 0.25; filter: grayscale(1); }

        .sun-exposure-toggle {
          background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #888;
          border-radius: 6px; padding: 2px 8px; font-size: 12px; cursor: pointer; font-weight: 800; transition: all 0.2s;
        }
        .sun-exposure-toggle.active { background: #f1c40f; color: #000; border-color: #fff; box-shadow: 0 0 10px #f1c40f; }

        .night-vision-toggle {
          background: rgba(255,255,255,0.05);
          border: 1px solid rgba(255,255,255,0.1);
          color: #888;
          border-radius: 6px;
          padding: 2px 8px;
          font-size: 12px;
          cursor: pointer;
          font-weight: 800;
          transition: all 0.2s;
        }
        .night-vision-toggle.active { background: #a29bfe; color: #000; border-color: #fff; box-shadow: 0 0 10px #a29bfe; }

        /* Button Row Mobile Handling */
        .sky-header-actions {
          display: flex; 
          align-items: center; 
          gap: 6px; 
          overflow-x: auto; 
          scrollbar-width: none;
        }
        .sky-header-actions::-webkit-scrollbar { display: none; }

        .sky-node.day { background: rgba(255, 255, 255, 0.08); }
        .sky-node.night { background: rgba(0, 0, 0, 0.25); }
        .sky-node.golden { background: rgba(255, 255, 255, 0.12); }

        .sky-node .time { font-size: 10px; font-weight: 900; margin-bottom: 6px; opacity: 0.7; color: #fff; }
        .sky-node .icon { font-size: 22px; margin-bottom: 4px; filter: drop-shadow(0 0 5px rgba(0,0,0,0.5)); }
        .sky-node .exposure { font-size: 7px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; }
        .sky-insight { font-size: 13px; line-height: 1.5; color: #cbd5e0; margin-top: 12px; padding: 10px; background: rgba(255,255,255,0.03); border-radius: 8px; border-left: 3px solid var(--accent); }
      </style>
    `;

    const getMoonEmoji = (p) => {
      if (p > 0.05 && p <= 0.2) return "🌒";
      if (p > 0.2 && p <= 0.3) return "🌓";
      if (p > 0.3 && p <= 0.45) return "🌔";
      if (p > 0.45 && p <= 0.55) return "🌕";
      if (p > 0.55 && p <= 0.7) return "🌖";
      if (p > 0.7 && p <= 0.8) return "🌗";
      if (p > 0.8 && p <= 0.95) return "🌘";
      return "🌑";
    };

    // Generate Dynamic Background Gradient
    const stops = hourly.map((h, i) => {
      const pct = (i / (hourly.length - 1)) * 100;
      const isN = h.dt < sunriseRaw || h.dt > (sunsetRaw + 3600);
      const isG = !isN && (Math.abs(h.dt - sunsetRaw) < 5400 || Math.abs(h.dt - sunriseRaw) < 5400);
      const u = h.slot.uvi || 0;
      
      let r, g, b;
      if (isN) { r = 30; g = 60; b = 114; } // Night Base
      else if (isG) { r = 250; g = 112; b = 154; } // Golden Base
      else { r = 79; g = 172; b = 254; } // Day Base
      
      if (!isN && u > 2) {
        const factor = Math.min(1, (u - 2) / 10);
        r = Math.round(r * (1 - factor) + 241 * factor);
        g = Math.round(g * (1 - factor) + 196 * factor);
        b = Math.round(b * (1 - factor) + 15 * factor);
      }
      return `rgb(${r},${g},${b}) ${pct.toFixed(1)}%`;
    }).join(', ');

    let nodesHtml = "";
    let hasBadSun = false, hasSkyGazing = false, hasMoonSleepIssue = (moonPhase > 0.45 && moonPhase <= 0.55), hasCloudDiffusion = false, hasMilkyWay = false;

    hourly.forEach(h => {
      const u = h.slot.uvi || 0;
      const isNight = h.dt < sunriseRaw || h.dt > (sunsetRaw + 3600);
      const dayLabel = new Date(h.dt * 1000).toLocaleDateString([], {weekday:'short'});
      const isGolden = !isNight && (Math.abs(h.dt - sunsetRaw) < 5400 || Math.abs(h.dt - sunriseRaw) < 5400);
      const cond = (h.slot.condition || "").toLowerCase();
      const isClear = cond.includes("clear") || cond.includes("sun");
      const temp = parseInt(h.slot.temp);
      
      const moonTooBright = moonPhase > 0.25 && moonPhase < 0.75;
      const moonBrightness = 1 - (2 * Math.abs(0.5 - moonPhase)); // 0 = New, 1 = Full
      const isAstroNight = h.dt < (sunriseRaw - 5400) || h.dt > (sunsetRaw + 5400);
      const isStargazing = isClear && isAstroNight && !moonTooBright;

      // Milky Way Visibility Score Logic (Cloud Cover & Moon Interference)
      const cloudCover = h.slot.clouds || 0;
      const mwScore = isAstroNight ? Math.max(0, Math.round(100 - cloudCover - (moonBrightness * 70))) : 0;
      const isCelestial = mwScore >= 65;
      if (isCelestial) hasMilkyWay = true;

      // Sun Hazard Logic: Day + Clear + High Temp
      const isSunHazard = !isNight && isClear && temp >= 25;

      // Fix: define isCloudDiffused for the photography mode logic
      const isCloudDiffused = !isNight && cloudCover > 20 && cloudCover < 70;
      if (isCloudDiffused && isGolden) hasCloudDiffusion = true;

      let icon = this.getWeatherEmoji(h.slot.condition, isNight);
      if (isNight && isClear) icon = getMoonEmoji(moonPhase);
      if (isGolden && isClear) icon = "🌅";

      let exposure = "Clear", expColor = "#fff";

      if (isNight) {
        exposure = isClear ? "Stellar" : "Cloudy";
        expColor = isClear ? "#a29bfe" : "#666";
        if (isClear) hasSkyGazing = true;
      } else {
        exposure = isClear ? (temp > 24 ? "High UV" : "Bright") : "Diffused";
        expColor = isClear ? (temp > 24 ? "#e67e22" : "#f1c40f") : "#888";
        if (isClear && temp > 22) hasBadSun = true;
      }

      const nodeClass = isNight ? 'night' : (isGolden ? 'golden' : 'day');

      let mwTooltip = isAstroNight ? `<br>🌌 Milky Way: ${mwScore}%` : "";

      // Lunar Illumination (approximate, full moon ~0.27 lux)
      const lunarLux = isNight ? (0.27 * Math.pow(moonBrightness, 2)).toFixed(2) : "0.00";
      const lunarTooltip = isNight ? `<br>🌕 Lunar Illum: ${lunarLux} lux` : "";

      nodesHtml += `
        <div class="sky-node ${nodeClass}" 
             data-stargazing="${isStargazing}" data-sun-hazard="${isSunHazard}" data-cloud-diffusion="${isCloudDiffused || false}" data-celestial="${isCelestial}"
             data-uvi="${u}"
             onmouseenter="selectSkyHour(this)"
             onmouseleave="resetSkyHour(this)">
          <div class="time">${h.time}</div>
          <div class="icon">${icon}</div>
          <div class="exposure" style="color: ${expColor}">${exposure}</div>
          <div class="custom-tooltip" style="width: 140px;"><b>${dayLabel} Outlook</b>${mwTooltip}${lunarTooltip}<br>☁️ Clouds: ${cloudCover}%</div>
        </div>`;
    });

    let insights = [];
    if (hasBadSun) insights.push("☀️ <b>Sun Intensity:</b> High direct radiation predicted. Protective layers advised.");
    if (hasSkyGazing) insights.push("✨ <b>Stargazing:</b> Clear windows detected. Ideal for sky gazing.");
    if (hasMilkyWay) insights.push("🌌 <b>Milky Way:</b> Optimal celestial visibility windows detected.");
    if (hasCloudDiffusion) insights.push("📸 <b>Cloud Diffusion:</b> Golden hour with partial clouds detected. Ideal for landscape photography.");
    else if (hourly.some(h => (h.dt < sunriseRaw || h.dt > sunsetRaw) && !(h.slot.condition || "").toLowerCase().includes("clear"))) {
      insights.push("🌫️ <b>Night Sky:</b> Cloud cover will likely obscure stellar observation.");
    }
    if (hasMoonSleepIssue) insights.push("🌕 <b>Luminosity:</b> Full moon light risk. Consider an eye-mask/buff for sleep quality.");

    const insightHtml = insights.length > 0 ? `<div class="sky-insight">${insights.join("<br>")}</div>` : "";

    return skyStyles + `
      <div class="sky-timeline-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;">
          <span style="font-weight: 800; color: #fff; font-size: 13px; text-transform: uppercase; letter-spacing: 1px;">🌌 SKY EXPOSURE</span>
          <div class="sky-header-actions">
            <button class="mw-toggle" onclick="toggleMilkyWay(this)" title="Highlight Milky Way windows">🌌 MILKY WAY</button>
            <button class="photo-mode-toggle" onclick="togglePhotoMode(this)" title="Highlight Photography windows">📷 PHOTO MODE</button>
            <button class="sun-exposure-toggle" onclick="toggleSunExposure(this)" title="Toggle Sun Warning (High Heat/UV Mode)">☀️ SUN EXPOSURE</button>
            <button class="night-vision-toggle" onclick="toggleNightVision(this)" title="Toggle Night Vision (Stargazing Mode)">🔭 NIGHT VISION</button>
            <small style="opacity:0.4; font-size: 10px;">24H OUTLOOK</small>
          </div>
        </div>
        <div class="sky-track" style="background: linear-gradient(to right, ${stops});">
          ${nodesHtml}
        </div>
        ${insightHtml}
      </div>`;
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

    const content = `<div style="padding: 2px 0; font-size: 14px; line-height: 1.5;">` +
      `<div style="margin-bottom: 8px;">⚡ <b>Tactics:</b> ${tactics}</div>` +
      `<div style="margin-bottom: 12px;">🚀 <b>Setup:</b> <b>${data.gearRange}</b> profile <i style="opacity: 0.7; font-size: 0.9em;">(optimized for <b>${data.minTemp}º</b> feel)</i>${data.sleepTxt}</div>` +
      `<div style="border-top: 1px solid rgba(255,255,255,0.1); padding-top: 8px; opacity: 0.5; font-size: 12px; font-style: italic;">` +
        `Weights, nutrition, and hydration volumes are dynamically computed for this mission window.` +
      `</div></div>`;

    return `<details class="sit-rep-details">` +
           `<summary>🛡️ MISSION LOGIC <small style="opacity:0.6;">(${data.gearRange} Profile)</small></summary>` +
           `<div style="margin-top:8px;">${content}</div>` +
           `</details>`;
  },

  renderGearLogisticsSummary(data) {
    const isStandard = data.clothing.includes("Standard layers");
    const tacticsLine = (data.advice === "No tactical adjustments.")
      ? `Operational profile: Standard layers.`
      : `Prioritizing ${data.clothing} due to ${data.advice}`;

    return `
      <div style="display: flex; flex-direction: column; gap: 4px;">
        <div style="font-weight: 800; color: #e67e22; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px; display: flex; align-items: center; gap: 8px;">
          <span style="font-size: 18px;">🛡️</span> MISSION LOGIC <span style="opacity: 0.4; font-weight: 400;">— ${data.gearRange} SETUP</span>
        </div>
        
        <div style="display: grid; grid-template-columns: 1fr; gap: 8px; font-size: 14px; line-height: 1.4;">
          <div style="background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);">
            <div style="color: #e67e22; font-size: 10px; font-weight: 900; margin-bottom: 4px; text-transform: uppercase;">📡 Context</div>
            System optimized for <b>${data.minTemp}º</b> minimum feel temperature.
          </div>

          <div style="background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);">
            <div style="color: #3498db; font-size: 10px; font-weight: 900; margin-bottom: 4px; text-transform: uppercase;">⚡ Tactics</div>
            ${tacticsLine}
          </div>

          <div style="background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);">
            <div style="color: #2ecc71; font-size: 10px; font-weight: 900; margin-bottom: 4px; text-transform: uppercase;">🚀 Loadout</div>
            Deployed <b>${data.gearRange}</b> technical package${data.sleepTxt}.
          </div>
        </div>

        <div style="margin-top:10px; opacity:0.3; font-size:0.75em; font-style: italic; text-align: center; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 8px;">
          Base weights, nutrition, and hydration volumes are dynamically computed for this mission.
        </div>
      </div>
    `;
  },

  renderEnvTactics(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {

    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round(windDeg / 45) % 8; // Wind direction index (0-7)
    const compass = directions[idx];

    // Terrain Shield: Calculation for the protected (lee) side of topographic features
    const leeIdx = (idx + 4) % 8;
    const leeCompass = directions[leeIdx];
    const leeSideName = {
      'N': 'North', 'NE': 'North-East', 'E': 'East', 'SE': 'South-East',
      'S': 'South', 'SW': 'South-West', 'W': 'West', 'NW': 'North-West'
    }[leeCompass];

    const terrainShieldHtml = windSpeed >= 15 ? 
      `<div style="margin-top: 12px; padding-top: 12px; border-top: 1px dashed rgba(255,255,255,0.1); font-size: 14px; color: #a29bfe;">` +
        `🛡️ <b>Terrain Shield:</b> Seeking the <b>${leeSideName} (${leeCompass})</b> side of a hill or ridge will provide maximum protection from the ${windSpeed}km/h inflow.` +
      `</div>` : "";
    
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
      envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: #a29bfe;"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #a29bfe);">🏔️</span> <b>Thermal Sink:</b><br><span style="margin-left: 18px;">Avoid valley bottoms.</span></small><div class="custom-tooltip" style="width:200px;"><b>Topographical Hazard:</b> High humidity (${humidity}%) and cold air settling in low points create "thermal sinks." Avoid riverbeds and depressions to prevent severe condensation and thermal loss.</div></div>`;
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
        @keyframes shield-pulse { 0%, 100% { opacity: 0.6; } 50% { opacity: 1; } }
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
        content = "⛺"; // Center: Shelter Site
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
        const isWindOrigin = val === idx; // Corrected variable reference to resolve ReferenceError
        const isCardinal = [0, 2, 4, 6].includes(val);
        
        content = directions[val]; // Default content is the cardinal direction
        tooltip = `<b>${directions[val]}</b>`; // Default tooltip

        if (isWindOrigin) {
          const shieldPrefix = windSpeed >= 15 ? "🛡️" : "";
          content = `${shieldPrefix}🚩 ${directions[val]}`; // Combined Shield and Flag at origin
          style = `color: ${windSpeed >= 15 ? '#a29bfe' : '#ff7675'}; font-size: 20px; font-weight: 900; z-index: 5; animation: info-pulse 2s infinite;`;
          tooltip = `<b>Wind Inflow${windSpeed >= 15 ? ' & Shield Zone' : ''}</b><br>${windSpeed}km/h from ${compass}. ${windSpeed >= 15 ? 'Seek topographical protection in this direction to shield the shelter.' : ''}`;
        } else {
          style = isCardinal ? "color: rgba(255,255,255,0.8); font-weight: 900; font-size: 18px;" : "color: rgba(255,255,255,0.3); font-size: 14px;";
        }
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

    const shieldArc = windSpeed >= 15 
      ? `, conic-gradient(from ${(windDeg - 22.5)}deg, transparent, rgba(162, 155, 254, 0.15) 22.5deg, rgba(162, 155, 254, 0.15) 45deg, transparent 67.5deg)`
      : "";

    const gridBorderStyle = (isStorm ? "border: 2px solid #ff7675;" : "border: 1px solid rgba(255,255,255,0.05); box-shadow: inset 0 0 10px rgba(0,0,0,0.5);") +
                           ` background: radial-gradient(circle, transparent 60%, rgba(52, 152, 219, 0.05) 61%, transparent 65%), ${shieldArc} radial-gradient(circle, #151515 0%, #050505 100%);`;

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
          `Sunset Alignment: ${compass}` +
          `<div class="custom-tooltip" style="width: 220px; text-transform: none; font-weight: normal; letter-spacing: normal;">` +
            `<b>Primary Wind Vector:</b> This indicates the predicted wind direction around sunset. Your shelter ridgeline should align with this vector to minimize drag.` +
          `</div>` +
        `</div>` +
        `<div class="wind-rose-instrument ${gridClass}" style="${gridBorderStyle}">` +
          roseItems.join('') + 
        `</div>` +
      `</div>`;

      const content = `<div style="background: rgba(52, 152, 219, 0.05); border: 1px solid rgba(52, 152, 219, 0.2); border-radius: 10px; padding: 16px; margin: 15px 0;">` +
          `<small style="display: block; color: var(--accent); margin-bottom: 8px; text-transform: uppercase; font-size: 13px; letter-spacing: 0.5px; font-weight: bold;">Mission Strategy</small>` +
          `<div style="font-size: 17px; line-height: 1.6; color: #fff;">` +
            `💡 Around sunset, wind will be flowing from the <b>${compass}</b> at <b>${windSpeed}km/h</b>. Pitch the shelter ⛺ with the rear facing <b>${compass}</b> for maximum stability. <br><br>${tarpTip}${terrainShieldHtml}` +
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
      return ""; // Return empty string if not overnight, so it doesn't render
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