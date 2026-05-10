/**
 * SituationReportView: Pure HTML generation logic.
 */
const SituationReportView = {
  renderCard(text, type = 'info', title = '') {
    const titleHtml = title ? `<div class="advice-card-title" style="border-left: 4px solid #e67e22;">${title}</div>` : '';
    return `<div class="advice-card advice-${type}" style="border-left: 4px solid #e67e22; margin-bottom: 24px;">${titleHtml}${text}</div>`;
  },

  /**
   * Renders a "Pack All" toggle icon for section headers.
   */
  renderPackAllIcon(sectionId) {
    return `<span class="pack-icon pack-all" onclick="event.stopPropagation(); togglePackAll('${sectionId}')" title="Pack/Unpack all items in this section">🎒</span>`;
  },
  
  CATEGORY_COLORS: {
    'strategy': '#f1c40f',
    'logistics': '#e67e22',
    'environment': '#1abc9c',
    'thermal': '#5dade2',
    'navigation': '#a29bfe',
    'safety': '#e74c3c',
    'medical': '#ff7675',
    'intel': '#34495e',
    'nutrition': '#2ecc71',
    'base': '#3498db',
    'other': '#9b59b6'
  },

  CATEGORY_BG_COLORS: {
    'strategy': 'rgba(241, 196, 15, 0.05)',
    'logistics': 'rgba(230, 126, 34, 0.05)',
    'environment': 'rgba(26, 188, 156, 0.1)',
    'navigation': 'rgba(142, 68, 173, 0.05)',
    'medical': 'rgba(192, 57, 43, 0.05)',
    'nutrition': 'rgba(46, 204, 113, 0.05)',
    'safety': 'rgba(231, 76, 60, 0.05)',
    'base': 'rgba(52, 152, 219, 0.05)',
    'other': 'rgba(155, 89, 182, 0.05)'
  },

  renderBriefing(data) {
    const commonStyles = this._getBriefingStyles();
    const cur = data.currentWeather;
    const weatherHtml = cur ? `
      <div style="display: flex; align-items: center; gap: 10px; color: #fff; margin-left: auto; text-align: right;">
        <span style="font-size: 32px;">${cur.icon}</span>
        <div style="display: flex; flex-direction: column; line-height: 1.1;">
          <span style="font-size: 18px; font-weight: 800;">${cur.temp}° ${cur.condition}</span>
          ${data.isOvernight ? `<span style="font-size: 10px; opacity: 0.6;">${data.moonEmoji} MOON</span>` : ''}
        </div>
      </div>` : '';

    const missionScoreBadge = `<span class="mission-score-badge ${data.score.pulseClass}" onclick="toggleScoreTooltip(event, this)" style="border-color: ${data.score.color}; color: ${data.score.color};">
      ${data.score.alertIcon}🛡️ <b>Safety Score: ${data.score.value}/100</b>
      <div class="score-tooltip"><b>${data.score.generalAdvice}</b><br><br>${data.score.explanation}</div>
    </span>`;

    const actEmoji = data.activityIcon || "🥾";
    const isDeployed = !!data.deployedAt;
    const titleText = isDeployed ? "ACTIVE MISSION" : "PREPARING ADVENTURE";
    const statusLabel = isDeployed ? `Deployed: ${data.deployedAt}` : `Forecast: ${data.modeLabel}`;
    const mockBadge = (data.modeLabel === "🧪 Mock Forecast") ? `<span class="mock-badge" style="font-size: 10px; background: rgba(241, 196, 15, 0.1); color: #f1c40f; padding: 3px 8px; border-radius: 4px; margin-left: 8px;">MOCK DATA</span>` : '';

    const loadoutEmoji = data.sleepMode === 'ultralight' ? '🪶' : '🧳';
    const planSummary = `
      <div style="display: flex; flex-wrap: wrap; gap: 15px; margin-top: 15px; font-size: 13px; color: #fff; opacity: 0.9; text-transform: none;">
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="font-size: 16px;">${loadoutEmoji}</span> <b>MODE ${data?.sleepMode?.toUpperCase() ?? ''}</b>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="font-size: 16px;">${data.activityIcon || '🥾'}</span> <b>${data.intensityIndicator}</b>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="font-size: 16px;">🗓️</span> <b>${data.startDay.name}</b>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="font-size: 16px;">👥</span> <b>👤 ${data.crew.userWeight}kg</b>${data.crew.dogComing ? ` + 🐾 <b>${data.crew.dogWeight}kg</b> dog` : ""}
        </div>
      </div>`;

    const briefingTitle = `
      <div class="briefing-header">
        <div class="briefing-bg-overlay" style="opacity: 0.08; font-size: 220px;">${actEmoji}</div>
        <div style="display: flex; justify-content: space-between; align-items: flex-start; position: relative; z-index: 5; margin-bottom: 12px;">
          <div class="briefing-header-text" style="flex: 1; border: none; margin: 0; padding: 0;">
            <span class="briefing-main-title" style="display: flex; align-items: center; gap: 8px;">${titleText}${mockBadge}</span>
            <div class="briefing-meta-info">🗓️ ${statusLabel} &bull; 📍 ${data.location}</div>
          </div>
          <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 8px;">
            ${missionScoreBadge}
            ${weatherHtml}
          </div>
        </div>
        <div class="briefing-specs-container" style="background: rgba(0,0,0,0.25); backdrop-filter: blur(8px); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 14px; margin-top: 15px; position: relative; z-index: 5;">
          ${planSummary}
        </div>
      </div>`;

    return commonStyles + this.renderCard(briefingTitle, `briefing briefing-${data.severityColor}`, '');
  },

  /**
   * Renders the interactive grid of mission sections as a standalone component.
   */
  renderBriefingGrid(sections, sectionIcons) {
    if (!sections || sections.length === 0) return "";
    const gridItems = sections.map((s, i) => s.replace('SUMMARY_ICON', sectionIcons[i] || '⭕')).join('');
    return `<div class="briefing-sections-grid">${gridItems}</div>`;
  },

  _getBriefingStyles() {
    return include('StylesBriefing');
  },

  /**
   * Wraps a gear item name with a packable icon for the UI tables.
   */
  renderPackableItem(name, isPacked = false, weight = 0, icon = "", category = "", isConsumable = false, isWorn = false, isRecommended = false, displayName = "", logicContext = null, img = "", desc = "", temp = "") {
    if (!name || name === "-") return name;
    const activeClass = isPacked ? 'active' : '';
    const packedClass = isPacked ? 'packed' : '';
    const canTune = !!logicContext;
    
    // Extract clean name for the click handler to avoid HTML breakage
    // Escape double quotes for data attributes
    const cleanNameForJs = name.replace(/<[^>]*>?/gm, '').replace(/"/g, '&quot;').trim();
    const escapedName = cleanNameForJs.replace(/'/g, "\\'");
    const displayIcon = (icon && !name.includes(icon)) ? `${icon} ` : "";
    const displayText = displayName || name;
    
    const isEssentialsCategory = ['nutrition', 'safety', 'base', 'other'].includes(category);
    const categoryColor = isEssentialsCategory ? (this.CATEGORY_COLORS[category] || this.CATEGORY_COLORS['other']) : 'var(--accent)'; // Default to accent for custom items
    const categoryBg = isEssentialsCategory ? (this.CATEGORY_BG_COLORS[category] || this.CATEGORY_BG_COLORS['other']) : 'transparent';
    
    const recommendedStyle = isRecommended ? 'color: #e67e22; font-weight: 800;' : '';
    const itemStyle = `border-left: none; background-color: ${categoryBg}; padding: 10px 0 10px 8px; border-radius: 0; display: flex; justify-content: space-between; align-items: center; box-sizing: border-box; border-bottom: 1px dashed rgba(255,255,255,0.1);`; // Removed border-left per user request
    const recommendedTag = isRecommended ? `<span style="color:#e67e22; margin-left:4px; font-size:12px;" title="Recommended for conditions">🛡️</span>` : "";
    
    // Popover Context attributes
    const tuneAttr = canTune ? `data-logic-key="${logicContext.key}" data-logic-type="${logicContext.type}" data-section="${logicContext.section}"` : "";
    const contextAttr = `data-name="${cleanNameForJs}" data-weight="${weight}" data-category="${category}" data-cons="${isConsumable}" data-worn="${isWorn}" data-rec="${isRecommended}" data-icon="${icon}" data-img="${img}" data-desc="${desc.replace(/"/g, '&quot;')}" data-temp="${temp}"`;
    const clickHandler = `onclick="openUnifiedGearDialog(event, this, 'edit')"`;

    const normName = CommonUtils.normalizeGearName(cleanNameForJs);
    const packEmoji = isPacked ? '✅' : (isWorn ? '👕' : (isConsumable ? '🍶' : '🎒'));

    return `<span class="gear-item-packable ${packedClass} ${canTune ? 'tuneable-gear' : ''}" ${clickHandler} ${contextAttr} ${tuneAttr} style="${itemStyle};">` +
             `<div class="packable-text-wrapper" style="display:flex; align-items:center; gap:4px; flex:1; justify-content: flex-end; padding-right: 8px; position: relative;">` +
               `<span class="strike-label" style="${recommendedStyle}">${displayIcon}${displayText}</span>${recommendedTag}` +
             `</div>` +
             `<span class="pack-icon ${activeClass}" onclick="event.stopPropagation(); togglePackItem(this, '${escapedName}')" data-name="${cleanNameForJs}" data-norm-name="${normName}" data-weight="${weight}" data-category="${category}" data-cons="${isConsumable}" data-worn="${isWorn}" title="${isWorn ? 'Wear this item' : (isConsumable ? 'Verify intake' : 'Pack this item')}">${packEmoji}</span>` +
           `</span>`;
  },

  /**
   * Renders the Gear Logic Manager table for the Settings UI.
   */
  renderGearLogicManager(rules) {
    const rows = rules.map(r => {
      const isModified = !!r.override;
      const gearDisplay = (r.override || r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      
      // Heuristic for type icons in the manager table
      const isWorn = !['shell', 'extra', 'tent', 'pad', 'bag', 'quilt'].some(k => r.key.toLowerCase().includes(k));
      const typeIcon = isWorn ? '<span title="Wearable Item">👕</span>' : '<span title="Packable Item">🎒</span>';

      return `
        <tr class="${isModified ? 'row-modified' : ''}">
          <td style="white-space:nowrap;"><b>${r.activity}</b></td>
          <td style="white-space:nowrap;"><span class="badge-temp">${r.temp}</span></td>
          <td style="white-space:nowrap; text-transform:capitalize;"><small>${r.loadout}</small></td>
          <td class="gear-cell">${typeIcon} ${gearDisplay}</td>
          <td style="text-align:right; white-space:nowrap;">
            <button class="btn-mini" onclick="editLogicRule('${r.key}')">⚙️</button>
            ${isModified ? `<button class="btn-mini btn-reset" onclick="resetLogicRule('${r.key}')">Reset</button>` : ''}
          </td>
        </tr>`;
    }).join('');

    return `
      <div class="logic-manager-container">
        <table class="logic-table">
          <thead>
            <tr>
              <th>Activity</th><th>Temp</th><th>Mode</th><th>Current Suggestion</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <style>
        .logic-manager-container { margin-top: 20px; border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; overflow: hidden; }
        .logic-table { width: 100%; border-collapse: collapse; font-size: 12px; background: rgba(0,0,0,0.2); }
        .logic-table th { text-align: left; padding: 10px; background: rgba(255,255,255,0.05); color: #3498db; text-transform: uppercase; }
        .logic-table td { padding: 8px 10px; border-bottom: 1px solid rgba(255,255,255,0.03); }
        .row-modified { background: rgba(230, 126, 34, 0.05); }
        .row-modified td:first-child::before { content: '●'; color: #e67e22; margin-right: 5px; }
        .badge-temp { background: #34495e; padding: 2px 6px; border-radius: 4px; font-weight: bold; }
        .gear-cell { font-style: italic; color: #bdc3c7; }
        .btn-mini { background: #3498db; border: none; color: white; padding: 2px 8px; border-radius: 4px; cursor: pointer; }
        .btn-reset { background: #e74c3c; margin-left: 4px; }
        .tuneable-gear { cursor: pointer !important; }
        .tune-indicator { position: absolute; right: -5px; top: -5px; font-size: 9px; opacity: 0; transition: opacity 0.2s; }
        .tuneable-gear:hover .tune-indicator { opacity: 0.6; }
        .tuneable-gear:hover .strike-label { color: #3498db !important; }
      </style>
    `;
  },

  renderPulseContent(current, nextChangeText, isNight, daylightRemaining = "", isCountdown = false) {
    const emoji = this.getWeatherEmoji(current.condition, isNight);
    const hasHazard = nextChangeText.includes('style="color:');
    const daylightLabel = isCountdown ? "⏱️ Countdown: " : "☀️ Daylight: ";
    const daylightHtml = daylightRemaining ? `<br>&nbsp;&nbsp;&nbsp;<small style="opacity: 0.8; color: #aaa;">${daylightLabel} <b>${daylightRemaining}</b>${!isCountdown ? ' remaining' : ''}</small>` : "";

    const content = `&nbsp;&nbsp;&nbsp;<b>${current.feel}</b> • ${emoji} ${current.condition}<br>` +
      `&nbsp;&nbsp;&nbsp;<small style="opacity: ${hasHazard ? '1' : '0.8'};">⏳ Next Change: ${nextChangeText}</small>${daylightHtml}`;

    return `
      <div style="margin-top:8px;">${content}</div>
      <div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
        📍 Current atmospheric telemetry and immediate outlook.
      </div>
    `;
  },

  renderTimelineContent(hazardsByDate, dateLabels, weatherObj, duration) {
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
        ? `${dInfo.icon} <span style="color:#ffffff;">TIMELINE</span> <small style="font-weight:600; color: #cbd5e0;">• ${dInfo.weekday} ${dInfo.date}</small>`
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

    return `
      <div style="margin-top:8px;">${timelineHtml}</div>
      <div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
        📍 Chronological risk assessment for the mission window.
      </div>
    `;
  },

  renderVisibilityContent(data) {
    const content = `&nbsp;&nbsp;&nbsp;<b class="vis-alert-pulse" style="color: ${data.color}">${data.icon} ${data.title}</b><br>` +
                    `&nbsp;&nbsp;&nbsp;<span style="color: ${data.color}; opacity: 0.9; font-style: italic;">${data.detail}</span>`;
    return `
      <div style="margin-top:8px;">${content}</div>
      <div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
        📍 Optical clarity and light cycles for navigation.
      </div>
    `;
  },


  renderGearLogisticsContent(data) {
    const isStandard = data.clothing.includes("Standard layers");
    const tactics = (data.advice === "No tactical adjustments.")
      ? `${data.clothing} recommended.`
      : (isStandard
          ? `${data.clothing} recommended. Note: ${data.advice}`
          : `We suggest ${data.clothing} due to ${data.advice}`);
    
    const content = `<div style="padding: 2px 0; font-size: 14px; line-height: 1.5;">` +
      `<div style="margin-bottom: 8px;">⚡ <b>Tactics:</b> ${tactics}</div>` +
      `<div style="margin-bottom: 12px;">🚀 <b>Setup:</b> <b>${data.gearRange}</b> profile <i style="opacity: 0.7; font-size: 0.9em;">(optimized for <b>${data.minTemp}º</b> feel)</i>${data.sleepTxt}</div>` +
      `</div>`;

    return `
      <div style="margin-top:8px;">${content}</div>
      <div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
        📍 Technical setup reasoning and environmental loadout tactics.
      </div>
    `;
  },

  renderGearLogisticsSummary(data) {
    const hasWarnings = data.advice && data.advice !== "No tactical adjustments.";
    const tacticsLine = !hasWarnings
      ? `Operational profile: Standard layers.`
      : `Prioritizing ${data.clothing} due to ${data.advice}`;

    const warningIndicator = hasWarnings ? '<span style="color:#f1c40f; margin-left: 6px; font-size: 14px;" title="Tactical Alerts Active">⚠️</span>' : '';
    const openAttr = hasWarnings ? 'open' : '';

    const minimizedLabel = `<span style="opacity: 0.6; font-weight: 400; font-size: 0.85em; margin-left: 8px;"> ${data.gearRange} SETUP</span>`;
    const bgImg = "https://images.unsplash.com/photo-1526772662000-3f88f10405ff?auto=format&fit=crop&w=1200&q=80"; // Topo/Mountain background

    return `
      <details class="gear-logic-collapsible" ${openAttr} style="background-image: linear-gradient(rgba(10,10,10,0.75), rgba(5,5,5,0.9)), url('${bgImg}'); background-size: cover; background-position: center; border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; overflow: hidden; margin-top: 15px; margin-bottom: 5px; box-shadow: 0 8px 32px rgba(0,0,0,0.4);">
        <summary style="list-style: none; cursor: pointer; padding: 12px; display: flex; align-items: center; justify-content: space-between; font-weight: 800; color: #e67e22; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; outline: none;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 18px; filter: drop-shadow(0 0 5px rgba(230, 126, 34, 0.4));">🛡️</span> GEAR LOGIC ${minimizedLabel}${warningIndicator}
          </div>          
        </summary>
        <div style="padding: 0 12px 12px 12px; display: flex; flex-direction: column; gap: 8px; font-size: 14px; line-height: 1.4; backdrop-filter: blur(4px);">
          <div style="background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);">
            <div style="color: #2ecc71; font-size: 10px; font-weight: 900; margin-bottom: 4px; text-transform: uppercase;">🚀 Loadout</div>
            Deployed <b>${data.gearRange}</b> technical package${data.sleepTxt}.
          </div>
          <div style="background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);">
            <div style="color: #3498db; font-size: 10px; font-weight: 900; margin-bottom: 4px; text-transform: uppercase;">⚡ Tactics</div>
            ${tacticsLine}
          </div>
          <div style="margin-top:4px; opacity:0.3; font-size:0.9em; text-align: center; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 8px;">
            Base weights, nutrition, and hydration volumes are dynamically computed for this trip.
          </div>
        </div>
      </details>
    `;
  },

  renderEnvTacticsContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {
    const compass = EnvironmentUtils.getCardinalDirection(windDeg);
    const lee = EnvironmentUtils.getLeeSideContext(windDeg);
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

    const terrainShieldHtml = windSpeed >= 15 ? `<div style="margin-top: 12px; padding-top: 12px; border-top: 1px dashed rgba(255,255,255,0.1); font-size: 14px; color: #a29bfe;">🛡️ <b>Terrain Shield:</b> Seeking the <b>${lee.fullName} (${lee.compass})</b> side of a hill or ridge will provide maximum protection from the ${windSpeed}km/h inflow.</div>` : "";

    // Granular Moon Phase mapping
    const isFullMoon = EnvironmentUtils.isHighAmbientLight(moonPhase);
    const mE = EnvironmentUtils.getMoonEmoji(moonPhase);
    const mN = EnvironmentUtils.getMoonPhaseName(moonPhase);
    // Context-aware Moon Logic for Tooltip
    let mExplanation = `The moon rises at <b>${moonrise}</b> and sets at <b>${moonset}</b>. `;
    if (moonPhase <= 0.1 || moonPhase >= 0.9) mExplanation += `As a <b>${mN}</b>, it stays near the sun and will be effectively invisible tonight.`;
    else if (isFullMoon) mExplanation += `As a <b>Full Moon</b>, it will be bright and provide high ambient light throughout the entire night.`;
    else if (moonPhase < 0.5) mExplanation += `In this <b>Waxing</b> phase, it will be visible primarily in the evening sky before setting.`;
    else mExplanation += ` In this <b>Waning</b> phase, it rises very late or in the early morning hours.`;

    const moonLine = isOvernight ? `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px;">${mE}</span> <b>Moon:</b> ${mN}<br><span style="margin-left: 18px; opacity: 0.7;">${Math.round(moonPhase * 100)}% cycle • ⬆️${moonrise} ⬇️${moonset}</span></small><div class="custom-tooltip" style="width:200px;">${mExplanation}</div></div>` : "";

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

    const isDynamic = sType !== "Standard Tent (3-Season)"; // Highlight if not standard
    const shelterLine = isOvernight ? `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px;">⛺</span> <b>Shelter:</b><br><span style="margin-left: 18px; color: ${isDynamic ? '#e67e22' : 'inherit'}; font-weight: bold;">${sType}</span></small><div class="custom-tooltip" style="width:200px;">Shelter recommendation based on predicted precipitation and wind force.</div></div>` : "";

    // Ground Stakes Logic (based on wind speed)
    let stakes = windSpeed >= 30 ? "Heavy Duty / Groundhogs" : (windSpeed >= 15 ? "Y-Stakes / Aluminum" : "Ultralight Ti-Stakes");
    let stakeExp = windSpeed >= 30 ? "Critical wind force requires maximum surface area (HD Y-Stakes) to prevent the shelter from pulling out." : "Standard Ti-Stakes are sufficient for these low-wind conditions.";
    const stakeLine = isOvernight ? `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px;">📍</span> <b>Stakes:</b><br><span style="margin-left: 18px; color: ${windSpeed >= 15 ? '#e67e22' : 'inherit'};">${stakes}</span></small><div class="custom-tooltip" style="width:200px;">${stakeExp}</div></div>` : "";

    // Environmental Advice (SRP: Specific Site selection)
    const isCondensationRisk = humidity >= 85 && temp < 10;
    const isBugsSeason = month >= 3 && month <= 8 && temp > 10;
    const isTickSeason = month >= 2 && month <= 9 && temp > 4;
    const isHeatStress = temp >= 30;
    const isColdExposure = temp <= 4;
    const isStorm = windSpeed >= 40;

    let envAdvice = "";
    if (isCondensationRisk) {
      envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: #a29bfe;"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #a29bfe);">🏔️</span> <b>Thermal Sink:</b><br><span style="margin-left: 18px;">Avoid valley bottoms.</span></small><div class="custom-tooltip" style="width:200px;">High humidity and cold air create sinks. Avoid riverbeds.</div></div>`;
    }
    if (isColdExposure && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #3498db);">🥶</span> <b>Extreme Cold:</b><br><span style="margin-left: 18px;">Invert water bottles.</span></small><div class="custom-tooltip" style="width:200px;">Invert bottles to prevent freezing at the cap.</div></div>`;
    if (windSpeed >= 30 && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f1c40f);">💨</span> <b>High Wind:</b><br><span style="margin-left: 18px;">Anchor with rocks.</span></small><div class="custom-tooltip" style="width:200px;">Supplement stakes with rocks.</div></div>`;
    if (rain >= 50 && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #3498db);">🌧️</span> <b>Heavy Rain:</b><br><span style="margin-left: 18px;">Dig a trench.</span></small><div class="custom-tooltip" style="width:200px;">Divert water from pooling.</div></div>`;
    if (isBugsSeason) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f1c40f);">🦟</span> <b>Bugs:</b><br><span style="margin-left: 18px;">Mosquito season active.</span></small><div class="custom-tooltip" style="width:200px;">Use mesh protection.</div></div>`;
    if (isTickSeason) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f39c12);">🕷️</span> <b>Ticks:</b><br><span style="margin-left: 18px;">Tick activity detected.</span></small><div class="custom-tooltip" style="width:200px;">Check gear and body.</div></div>`;
    if (isHeatStress) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${hazardColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #ff7675);">🥵</span> <b>Heat Stress:</b><br><span style="margin-left: 18px;">Pitch in deep shade.</span></small><div class="custom-tooltip" style="width:200px;">Seek deep shade for recovery.</div></div>`;
    if (humidity >= 90) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="opacity:0.8;"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #ffffff);">🧶</span> <b>Tarp Tip:</b><br><span style="margin-left: 18px;">Add drip lines.</span></small><div class="custom-tooltip" style="width:200px;">Divert water runoff.</div></div>`;
    if (recentRain && isOvernight) envAdvice += `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help;"><small style="color: ${advisoryColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #3498db);">💦</span> <b>Ground Saturation:</b><br><span style="margin-left: 18px;">Expect soft ground.</span></small><div class="custom-tooltip" style="width:200px;">Reduced stake power.</div></div>`;

    const stormStyles = include('StylesEnvTactics');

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
          tooltip = `<b>${mN}</b><br>${Math.round(moonPhase * 100)}% cycle<br>⬆️ ${moonrise} ⬇️ ${moonset}`;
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
        const isWindOrigin = val === (Math.round((windDeg || 0) / 45) % 8);
        const isCardinal = [0, 2, 4, 6].includes(val);
        
        content = EnvironmentUtils.getCardinalDirection(val * 45); 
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

    // Context-aware Shelter Logic
    let sExpLong = "";
    if (sType.includes("Double-Wall")) sExpLong = `Heavy rain (${rain}%) predicted. A <b>double-wall tent</b> with a bathtub floor prevents splash-back and flooding.`;
    else if (sType.includes("Standard")) sExpLong = `A standard 3-season <b>tent</b> is recommended. Conditions are moderate with low wind (${windSpeed}km/h), providing a safe balance of protection and comfort.`;
    else if (sType.includes("Pyramid")) sExpLong = `Refers to a <b>tarp</b> or <b>tent pitch geometry</b>. Enclosed, steep-walled shapes (like Pyramids or Tunnel tents) are highly aerodynamic and provide superior stability in high-wind gale conditions.`;
    else if (sType.includes("Net")) sExpLong = `A <b>net</b>-based strategy focusing on maximum airflow. Best for hot nights (${temp}ºC) to prevent condensation while keeping insects out.`;
    else if (sType.includes("Solid Inner")) sExpLong = `A <b>tent</b> with solid fabric walls is recommended to block drafts. This traps a pocket of warm air, protecting you from cold winds or low temperatures.`;
    else if (sType.includes("Bivy")) sExpLong = `A <b>bivy</b> or flat tarp is a minimalist strategy. Sufficient for these stable, warm conditions to minimize pack weight while maintaining protection.`;

    // Context-aware Moon Logic
    let mExplanationText = `The moon rises at <b>${moonrise}</b> and sets at <b>${moonset}</b>.`;
    if (moonPhase <= 0.1 || moonPhase >= 0.9) mExplanationText += ` As a <b>${mN}</b>, it stays near the sun and will be effectively invisible tonight.`;
    else if (isFullMoon) mExplanationText += ` As a <b>Full Moon</b>, it will be bright and provide high ambient light throughout the entire night.`;
    else if (moonPhase < 0.5) mExplanationText += ` In this <b>Waxing</b> phase, it will be visible primarily in the evening sky before setting.`;
    else mExplanationText += ` In this <b>Waning</b> phase, it rises very late or in the early morning hours.`;

    const content = `<div style="height: 1px; background: rgba(255,255,255,0.1); margin: 0 0 12px 0;"></div>` +
        `<div class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="text-align: center; margin-top: 10px; font-size: 13px; font-weight: bold; color: rgba(255,255,255,0.6); text-transform: uppercase; letter-spacing: 0.5px; position: relative; cursor: help;">` +
          `${isOvernight ? 'Sunset Alignment' : 'Primary Wind'}: ${compass}` +
          `<div class="custom-tooltip" style="width: 220px; text-transform: none; font-weight: normal; letter-spacing: normal;">` +
            `<b>Primary Wind Vector:</b> This indicates the predicted wind direction${isOvernight ? ' around sunset' : ''}. Your strategy should account for this to manage wind resistance and cooling.` +
          `</div>` +
        `</div>` +
        `<div class="wind-rose-instrument ${gridClass}" style="${gridBorderStyle}">` +
          roseItems.join('') + 
        `</div>` +
        `<div style="background: rgba(52, 152, 219, 0.05); border: 1px solid rgba(52, 152, 219, 0.2); border-radius: 10px; padding: 16px; margin: 15px 0;">` +
          `<small style="display: block; color: var(--accent); margin-bottom: 8px; text-transform: uppercase; font-size: 13px; letter-spacing: 0.5px; font-weight: bold;">Mission Strategy</small>` +
          `<div style="font-size: 17px; line-height: 1.6; color: #fff;">` +
            `💡 ${isOvernight ? `Around sunset, wind will be flowing from the <b>${compass}</b> at <b>${windSpeed}km/h</b>. Pitch the shelter ⛺ with the rear facing <b>${compass}</b> for maximum stability. <br><br>${tarpTip}` : `Wind is flowing from the <b>${compass}</b> at <b>${windSpeed}km/h</b>. Consider this when choosing exposed routes or managing your thermal layers.`}${terrainShieldHtml}` +
          `</div>` +
        `</div>` +
        `<div style="margin-top: 25px;">` +
          `<div style="font-size: 12px; color: rgba(255,255,255,0.4); text-transform: uppercase; font-weight: 800; margin-bottom: 12px; letter-spacing: 1px;">Environmental Details</div>` +
          `<div class="env-details-container" style="background: rgba(255, 255, 255, 0.02); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 12px; padding: 16px;">` +
            `${moonLine}${shelterLine}${stakeLine}${pollutionLine}${envAdvice}` +
          `</div>` +
        `</div>`;
      
    return stormStyles + 
           `<div class="env-tactics-bg" style="margin-top:10px;">${content}</div>` +
           `<div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
             `📍 Environmental strategy and technical alignment.` +
           `</div>`;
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

  renderEssentialsContent(essentialsList) {
    if (!essentialsList || essentialsList.length === 0) return "";
    // Optimized to use the standardized packable item renderer for consistent UI/UX including category-colored vertical lines
    const items = essentialsList.slice(0, 8).map(i => {
      const isPacked = false; // Initial state for briefing view, sync happens via client-side logic
      return this.renderPackableItem(i.name, isPacked, i.weight, "", i.categoryType || "base", !!i.isConsumable, !!i.isWorn);
    }).join('');
    return `
      <div style="margin-top:8px;">${items}</div>
      <div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 6px;">
        📍 Primary equipment and survival essentials for this mission.
      </div>
    `;
  },

  renderEnvironmentalTrendsContent(tempGraph, rainGraph, windGraph) {
    return `
      <div style="display: table; width: 100%; margin-top: 8px;">
        <div style="display: table-row;">
          <div style="display: table-cell; width: 33%; padding: 2px;">${tempGraph}<div style="text-align:center; font-size:7px; color:#777; margin-top:2px;">Temperature</div></div>
          <div style="display: table-cell; width: 33%; padding: 2px;">${rainGraph}<div style="text-align:center; font-size:7px; color:#777; margin-top:2px;">Rain Prob</div></div>
          <div style="display: table-cell; width: 33%; padding: 2px;">${windGraph}<div style="text-align:center; font-size:7px; color:#777; margin-top:2px;">Wind Speed</div></div>
        </div>
      </div>
      <div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
        📍 Meteorological trend analysis for the active mission window.
      </div>
    `;
  },

  renderCelestialOutlookContent(primaryEvent, skyTimelineHtml, coords) {
    let eventHtml = "";
    if (primaryEvent) {
      const eDate = (primaryEvent.date instanceof Date) ? primaryEvent.date : new Date(primaryEvent.date);
      const dateStr = eDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      const skyUrl = coords ? `https://stellarium-web.org/skymap?lat=${coords.lat}&lng=${coords.lon}&date=${eDate.toISOString()}` : null;
      eventHtml = `
        <div class="gear-grid" style="display: table; width: 100%; margin-bottom: 10px;">
          <div class="gear-row" style="display: table-row;">
            <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); width: 80px; font-size: 8px;">${dateStr}</div>
            <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05);">
              <b>Primary Event: ${primaryEvent.name}</b> 
              ${skyUrl ? `<a href="${skyUrl}" target="_blank" style="text-decoration: none; font-size: 14px; margin-left: 10px;" title="View Interactive Sky Map">🌌</a>` : ''}
            </div>
          </div>
        </div>`;
    }
    return `
      ${eventHtml}
      <div style="background: #000; border-radius: 8px; padding: 10px; overflow: hidden; position: relative;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;">
          <div style="font-size: 7px; color: #666; text-transform: uppercase; letter-spacing: 0.5px;">24H Sky Awareness Timeline</div>
          <div onclick="window.toggleSkyTimelineFullScreen()" style="cursor: pointer; font-size: 14px; opacity: 0.7;" title="Expand to Full Screen View">⛶</div>
        </div>
        ${skyTimelineHtml}
      </div>
    `;
  },

  renderForecastContent(days) {
    if (!days || days.length === 0) return "";
    const rows = days.map(day => `
      <div class="gear-row" style="display: table-row;">
        <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); width: 40px;"><b>${day.weekday}</b></div>
        <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); width: 60px; color: #777;">${day.dateLabel}</div>
        <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); width: 30px; text-align: center;">${this.getWeatherEmoji(day.peak.condition)}</div>
        <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); width: 100px;"><b>${day.peak.temp}° / ${day.cold.temp}°C</b></div>
        <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); opacity: 0.8;">${day.peak.condition} (Wind: ${day.peak.wind}km/h | Pop: ${day.peak.rain}%)</div>
      </div>
    `).join('');
    return `
      <div class="gear-grid" style="display: table; width: 100%; border-collapse: collapse;">${rows}</div>
    `;
  },

  renderEquipmentLoadout(grouped, categories) {
    return categories.map(cat => {
      const items = grouped[cat.id] || [];
      if (items.length === 0) return "";
      return `
        <div style="margin-bottom: 15px;">
          <div style="color: ${cat.color}; font-weight: bold; font-size: 9px; border-bottom: 1px solid ${cat.color}; margin-bottom: 5px; padding-bottom: 2px; text-transform: uppercase;">
            ${cat.label}
          </div>
          <div style="display: table; width: 100%;">
            ${items.map(item => `
              <div style="display: table-row;">
                <div style="display: table-cell; width: 20px; text-align: center; padding: 2px 0;">${item.isWorn ? '👕' : (item.isConsumable ? '🍶' : '🎒')}</div>
                <div style="display: table-cell; padding: 2px 5px; border-bottom: 1px solid rgba(0,0,0,0.03);">${item.name} ${item.isWorn ? '<span style="color:#aaa; font-size:8px;">(Worn)</span>' : ''}</div>
                <div style="display: table-cell; width: 60px; text-align: right; font-family: monospace; color: #777; padding: 2px 5px; border-bottom: 1px solid rgba(0,0,0,0.03);">${item.weight.toFixed(3)}kg</div>
              </div>
            `).join('')}
          </div>
        </div>`;
    }).join('');
  },

  renderNutritionSummary(nutrition, weight, ulTarget) {
    return `
      <div style="display: table; width: 100%; border-collapse: collapse;">
        <div style="display: table-row;">
          <div style="display: table-cell; width: 50%; padding: 5px; border-bottom: 1px solid #f0f0f0;">
            <div style="font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase;">Base Pack Weight</div>
            <div style="color: #333;"><b>${weight} kg</b> (Target: ${ulTarget}kg)</div>
          </div>
          <div style="display: table-cell; width: 50%; padding: 5px; border-bottom: 1px solid #f0f0f0;">
            <div style="font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase;">Consumables</div>
            <div style="color: #333;">${nutrition?.totalWater?.toFixed(1)}L Water &bull; ${nutrition?.totalCals?.toLocaleString()} kcal</div>
          </div>
        </div>
        <div style="display: table-row;">
          <div style="display: table-cell; width: 50%; padding: 5px;">
            <div style="font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase;">Sustainment Rates</div>
            <div style="color: #333;">${nutrition?.hWaterRate?.toFixed(2)}L/hr (Active)</div>
          </div>
          <div style="display: table-cell; width: 50%; padding: 5px;">
            <div style="font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase;">Metabolic Burn</div>
            <div style="color: #333;">${nutrition?.hCalsRate} kcal/hr (Active)</div>
          </div>
        </div>
      </div>`;
  },

  renderJournalReflections(j) {
    const fmt = (val) => val ? (val.charAt(0).toUpperCase() + val.slice(1)) : 'N/A';
    const rows = [
      { l: "Vibe", v: fmt(j.trip) }, { l: "Thermal", v: fmt(j.comfort) }, { l: "Forecast", v: fmt(j.fcst) },
      { l: "Gear", v: fmt(j.gearRating) }, { l: "Terrain", v: fmt(j.terrainRating) }, { l: "Nav", v: fmt(j.navigationRating) }
    ];
    return `
      <div style="display: table; width: 100%; border-collapse: collapse;">
        ${rows.map(r => `
          <div style="display: table-row;">
            <div style="display: table-cell; padding: 4px 0; border-bottom: 1px solid #f9f9f9; font-weight: bold; color: #777; font-size: 8px; text-transform: uppercase;">${r.l}</div>
            <div style="display: table-cell; padding: 4px 0; border-bottom: 1px solid #f9f9f9; text-align: right; color: #333; font-weight: 600;">${r.v}</div>
          </div>`).join('')}
      </div>`;
  },

  renderExtrasContent(clothingExtra, dogExtra, packedItems = []) {
    const hasC = clothingExtra && clothingExtra !== "-";
    const hasD = dogExtra && dogExtra !== "-";
    if (!hasC && !hasD) return `<div style="opacity: 0.5; font-style: italic; font-size: 12px; padding: 10px 0;">No additional gear required for these conditions.</div>`;

    const parseAndRender = (str, label, color) => {
      if (!str || str === "-") return "";
      const parts = str.split(" + ");
      const rendered = parts.map(p => {
        const cleanName = p.replace(/<[^>]*>?/gm, '').trim();
        const isPacked = (packedItems || []).includes(cleanName) || (packedItems || []).includes(CommonUtils.normalizeGearName(cleanName));
        return this.renderPackableItem(cleanName, isPacked, 0, "", "other", false, false, true);
      }).join('');
      return `<div><small style="color: ${color}; font-weight: 800; font-size: 10px; text-transform: uppercase;">${label}</small>${rendered}</div>`;
    };

    let html = `<div style="display: flex; flex-direction: column; gap: 10px; margin-top: 8px;">`;
    if (hasC) html += parseAndRender(clothingExtra, "👕 Human Extras", "var(--accent)");
    if (hasD) html += parseAndRender(dogExtra, "🐾 Canine Extras", "#9b59b6");
    html += `</div>`;

    return `
      ${html}
      <div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 6px;">
        📍 Context-aware recommendations triggered by weather peaks or duration.
      </div>
    `;
  },

  renderAdviceSectionContent(adviceHtml) {
    if (!adviceHtml) return "";
    return `
      <div style="margin-top:8px;">${adviceHtml}</div>
      <div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
        📍 Curated tactical recommendations and ultralight tips.
      </div>
    `;
  },

  getWeatherSeverity(slot, isHighIntensity) {
    if (!slot) return { severity: 0, reason: "", color: "" };
    const t = parseInt(slot.temp), f = parseInt(slot.feel), w = parseInt(slot.wind), r = parseInt(slot.rain);
    const T = APP_CONSTANTS.SCORE_THRESHOLDS; // Uses APP_CONSTANTS
    let severity = 0, reasons = [], color = "";
    const compass = EnvironmentUtils.getCardinalDirection(slot.windDeg);
    const windLabel = `(${compass} @ ${w}km/h)`;

    if (w >= T.WIND_CRITICAL || r >= T.RAIN_CRITICAL || t >= T.THERMAL_CRITICAL_HIGH || t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) {
      severity = 2;
      color = (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) ? '#1c4595' : '#ff7675';

      if (r >= T.RAIN_CRITICAL) reasons.push(`🌧️ High Rain Risk (${r}%)`);
      if (w >= T.WIND_CRITICAL) reasons.push(`🚩 Wind ${windLabel}`);
      else if (w >= T.WIND_ADVISORY) reasons.push(`🚩 Breezy ${windLabel}`);
      if (t >= T.THERMAL_CRITICAL_HIGH) reasons.push(`🥵 Heat (${f}º)`);
      if (t <= T.THERMAL_CRITICAL_LOW || f <= T.THERMAL_FEEL_LOW) reasons.push(`🧊 Freezing (${f}º)`);
    } else if (w >= T.WIND_ADVISORY || r >= T.RAIN_ADVISORY || t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW || (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL)) {
      severity = 1;
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) color = "#3498db";
      else if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) color = "#e67e22";
      else color = '#f1c40f';

      if (r >= T.RAIN_ADVISORY) reasons.push(`🌦️ Rain Risk (${r}%)`);
      if (w >= T.WIND_ADVISORY) reasons.push(`🚩 Breezy ${windLabel}`);
      if (t < T.THERMAL_ADVISORY_LOW || f < T.THERMAL_ADVISORY_LOW) reasons.push(`❄️ Chill (${f}º)`);
      if (isHighIntensity ? t >= T.THERMAL_ADVISORY_HIGH_INTENSITY : t >= T.THERMAL_ADVISORY_HIGH_NORMAL) reasons.push(`🌡️ Warm (${f}º)`);
    }

    if (severity === 0) return { severity: 0, reason: "", color: "" };
    return { severity, reason: reasons.join(" + "), color };
  }
};