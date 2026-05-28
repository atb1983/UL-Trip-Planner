/**
 * SituationReportView: Pure HTML generation logic.
 */
const SituationReportView = {
  renderCard(text, type = 'info', title = '', color = null, id = null) {
    // Map internal advice types to defined gear categories for thematic coloring
    const typeToCategory = {
      'warning': 'medical',    // Reddish
      'weather': 'thermal',    // Blueish
      'dog': 'other',          // Purplish
      'rural': 'environment',  // Teal/Green
      'tip': 'strategy',       // Yellowish
      'nutrition': 'nutrition',// Green
      'clothing': 'logistics'  // Orange
    };

    const category = typeToCategory[type] || 'logistics';
    const cardColor = color || this.getCategoryColor(category); // Use explicit color if provided, else category color
    const titleHtml = title ? `<div class="advice-card-title" style="color: ${cardColor}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; font-size: ${TYPOGRAPHY.FONT_SIZES.XS}; text-transform: uppercase; letter-spacing: 1.2px; margin-bottom: 12px; display: flex; align-items: center; gap: 8px;">${title}</div>` : '';
    const idAttr = id ? `id="${id}"` : '';
    // Added 'dashboard-card-animate' class for the entrance animation, using THEME.SEMANTIC.BG_GLASS
    return `<div ${idAttr} class="advice-card advice-${type} dashboard-card-animate" style="border-left: 4px solid ${cardColor}; position: relative; overflow: visible; background: ${THEME.SEMANTIC.BG_GLASS};">${titleHtml}${text}</div>`;
  },

  /**
   * Renders a Striking Featured Inspiration Card.
   */
  renderInspirationCard(choice) {
    if (!choice) return "";
    const navColor = THEME.GEAR_CATEGORIES['navigation'].color;
    const escapedName = choice.place.name.replace(/'/g, "\\'");
    const escapedAct = choice.activity.replace(/'/g, "\\'");
    const travelHtml = choice.travelLabel || "";
    
    // If location coords are missing, pass null so the click handler triggers geocoding
    const lat = choice.place.lat || 'null';
    const lon = choice.place.lon || 'null';

    const sourceIndicator = choice.isCached 
      ? `<div class="has-tooltip" style="position: absolute; bottom: 15px; right: 85px; z-index: 10; font-size: 10px; opacity: 0.4; cursor: help;">🕒<div class="custom-tooltip">Loaded from local cache</div></div>`
      : `<div class="has-tooltip" style="position: absolute; bottom: 15px; right: 85px; z-index: 10; font-size: 10px; color: #2ecc71; cursor: help; filter: drop-shadow(0 0 5px #2ecc71);">●<div class="custom-tooltip">Live Intelligence Sync</div></div>`;

    return `
      <div class="featured-inspiration-card" 
           style="background-image: url('${choice.img}');" 
           onclick="window.globalSelectLocation('${escapedName}', ${lat}, ${lon}, '${escapedAct}', '${choice.time}')">
        <div class="insp-badge">${choice.badge}</div>
        <div class="insp-text-container">
          <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
            <div style="font-size: 8px; color: rgba(255,255,255,0.5); font-weight: 800; letter-spacing: 1px; text-transform: uppercase;">
              ${choice.fromTo || 'ADVENTURE OPPORTUNITY'}
            </div>
            <div style="font-size: 18px; font-weight: 900; color: #fff; text-shadow: 0 2px 10px rgba(0,0,0,0.8); line-height: 1.2;">
              ${choice.icon} ${choice.text}
            </div>
            <div style="display: flex; gap: 8px; align-items: center; margin-top: 2px;">
              ${travelHtml}
            </div>
          </div>
          <div class="insp-cta-btn">PLAN ⮕</div>
        </div>
        <div onclick="window.globalOpenInspirationSettings(event)" class="refresh-btn-small" style="position: absolute; top: 15px; right: 50px; z-index: 10; width:28px; height:28px; background:rgba(0,0,0,0.4); border-radius:50%; display:flex; align-items:center; justify-content:center; border:1px solid rgba(255,255,255,0.15);" title="Settings">⚙️</div>
        <div onclick="window.globalRefreshInspiration(event)" class="refresh-btn-small" style="position: absolute; top: 15px; right: 15px; z-index: 10; width:28px; height:28px; background:rgba(0,0,0,0.4); border-radius:50%; display:flex; align-items:center; justify-content:center; border:1px solid rgba(255,255,255,0.15);" title="Refresh">🔄</div>
      </div>
    `;
  },

  /**
   * Renders a single advice entry as a light row.
   */
  renderAdviceRow(text, type, title, explicitColor = null, severity = 0) {
    const category = { 'warning':'medical', 'weather':'thermal', 'dog':'other', 'rural':'environment', 'tip':'strategy', 'nutrition':'nutrition', 'clothing':'logistics' }[type] || 'logistics';
    const color = explicitColor || this.getCategoryColor(category); // Use explicit color if provided, else category color
    // Synchronize importance: Everything that is trip insight (not a general Rocket Tip) is important
    const isImportant = type !== 'tip';
    let importantBadgeText = '';
    if (isImportant) {
      importantBadgeText = severity === 2 ? 'CRITICAL' : 'WARNING';
    }
    const importantBadge = isImportant ? `<span title="${importantBadgeText} ALERT" style="background: ${color}; color: #fff; font-size: 8px; padding: 1px 5px; border-radius: 3px; margin-left: 8px; vertical-align: middle; font-weight: 900; letter-spacing: 0.5px;">${importantBadgeText}</span>` : '';    
    const criticalClass = severity === 2 ? 'critical-advice-row' : '';
    const textColor = severity === 2 ? THEME.SEMANTIC.CRITICAL : '#eee';
    const titleHtml = title ? `<div style="color: ${textColor}; font-size: ${TYPOGRAPHY.FONT_SIZES.SM}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; text-transform: uppercase; margin-bottom: 6px; letter-spacing: 1px; display: flex; align-items: center; flex-wrap: wrap;">${title}${importantBadge}</div>` : '';
    return `
      <div class="advice-row pulse-row dashboard-card-animate ${type === 'tip' ? 'rocket-tip-row' : ''} ${criticalClass}" style="background: ${THEME.SEMANTIC.BG_GLASS}; border-radius: 12px; padding: 14px; margin-bottom: 12px; border-left: 4px solid ${color}; border-bottom: none !important; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); cursor: pointer; border-right: 1px solid ${THEME.SEMANTIC.BORDER_LIGHT}; border-top: 1px solid rgba(255,255,255,0.02);">
        ${titleHtml}<div style="opacity: 0.85; font-size: 13px; line-height: 1.5; color: ${textColor};">${text}</div>
      </div>`;
  },

  /**
   * Wraps multiple advice rows into a themed category group.
   */
  renderAdviceGroup(type, rowsHtml) {
    // No change here
    const typeToLabel = {
      'warning': '🚨 Safety Alerts',
      'weather': '🌦️ Weather Info',
      'dog': '🐶 Dog Tips',
      'rural': '🚜 Regional Info',
      'tip': '🚀 Pro Tips',
      'nutrition': '🍎 Nutrition',
      'clothing': '🧥 Gear Prep'
    };
    const typeToCategory = {
      'warning': 'medical',
      'weather': 'thermal',
      'dog': 'other',
      'rural': 'environment',
      'tip': 'strategy',
      'nutrition': 'nutrition',
      'clothing': 'logistics'
    };
    const label = typeToLabel[type] || '💡 General Advice';
    const category = typeToCategory[type] || 'logistics';
    const color = this.getCategoryColor(category);

    return `
      <div class="advice-group dashboard-card-animate" style="margin-bottom: 25px;">
        <div class="advice-group-header" style="display: flex; align-items: center; font-size: 10px; font-weight: 900; color: ${color}; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 12px; margin-left: 5px;">
          <span>${label}</span>
        </div>
        <div class="insight-sub-group">
          ${rowsHtml}
        </div>
      </div>`;
  },

  /**
   * Renders a "Pack All" toggle icon for section headers.
   */
  renderPackAllIcon(sectionId) {
    return `<span class="pack-icon pack-all" data-section-id="${sectionId}" onclick="event.stopPropagation(); globalPackAllCategoryItems('${sectionId}', this)" title="Pack/Unpack all items in this section">🎒</span>`;
  },
  
  getCategoryColor(category) {
    const cfg = APP_CONSTANTS.GEAR_CATEGORIES[category] || APP_CONSTANTS.GEAR_CATEGORIES['other'];
    return cfg.color;
  },
  /**
   * Specialized helper to resolve the emoji and render it with a status overlay (Moon/Timer).
   * Optionally appends the "Time Window" status banner if daylightRemaining is provided.
   * Optionally wraps the icon in a tooltip container if tooltipHtml is provided.
   */
  renderWeatherIcon(condition, isNight, size = '36px', temp = null, extraStyles = "", isCountdown = false, daylightRemaining = "", extraClasses = "", tooltipHtml = "") {
    const emoji = globalGetWeatherEmoji(condition, false, temp);
    let iconHtml = this.renderWeatherIconWithOverlay(emoji, isNight, size, extraStyles, isCountdown, extraClasses);
    
    if (tooltipHtml) {
      // Wrap in tooltip container with specific positioning for the briefing grid
      iconHtml = `<div class="has-tooltip" style="position: relative; display: inline-flex;">${iconHtml}<div class="custom-tooltip" style="width: 230px; text-transform: none; font-weight: normal; letter-spacing: normal; bottom: 125%; left: 50%; transform: translateX(-50%); background: #0b1021; border: 1px solid rgba(255,255,255,0.2); padding: 12px; border-radius: 12px; z-index: 2000; box-shadow: 0 10px 40px rgba(0,0,0,0.8); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); pointer-events: none;">${tooltipHtml}</div></div>`;
    }

    if (daylightRemaining) {
      return iconHtml + this.renderTimeWindowStatus(daylightRemaining, isNight, isCountdown);
    }
    return iconHtml;
  },

  /**
   * Shared component to render a weather icon with an optional night moon or countdown overlay.
   * **/
  renderWeatherIconWithOverlay(icon, isNight, size, extraStyles = "", isCountdown = false, extraClasses = "") {
    const moonGlow = 'filter: drop-shadow(0 0 3px rgba(162, 155, 254, 0.9));';
    const timerGlow = 'filter: drop-shadow(0 0 3px rgba(241, 196, 15, 0.9));';
    
    let overlay = '';
    if (isCountdown) {
      overlay = `<span style="position: absolute; top: -15%; right: -20%; font-size: 0.45em; ${timerGlow} pointer-events: none; z-index: 1;">📅</span>`;
    } else if (isNight) {
      overlay = `<span style="position: absolute; top: -15%; right: -20%; font-size: 0.45em; ${moonGlow} pointer-events: none; z-index: 1;">🌙</span>`;
    }

    return `
      <div class="${extraClasses}" style="font-size: ${size}; position: relative; display: inline-flex; justify-content: center; align-items: center; line-height: 1; ${extraStyles}">
        ${icon}
        ${overlay}
      </div>`;
  },

  /**
   * Shared component to render a weather metric with appropriate styling and warning icons.
   * **/
  renderWeatherMetric(val, type, options = {}) {
    // No change here
    const { label = "", suffix = "", extraStyle = "", iconStyle = "" } = options;
    const style = this._getWeatherMetricStyle(val, type);
    const icon = this._getWeatherMetricIcon(val, type);
    // Use font-style: normal to ensure icons aren't italicized if parent is
    const iconHtml = icon ? `<span style="margin-left: 4px; font-style: normal; display: inline-block; ${iconStyle}">${icon}</span>` : "";
    
    return `<span style="${style} ${extraStyle}">${label}${val}${suffix}${iconHtml}</span>`;
  },

  _getCategoryStyles(category, useDefault = false) {
    // No change here
    
    const cfg = APP_CONSTANTS.GEAR_CATEGORIES[category] || APP_CONSTANTS.GEAR_CATEGORIES['other'];
    
    // Dynamic hex-to-rgba conversion for data-driven transparency
    const r = parseInt(cfg.color.slice(1, 3), 16);
    const g = parseInt(cfg.color.slice(3, 5), 16);
    const b = parseInt(cfg.color.slice(5, 7), 16);
    
    return {
      color: cfg.color,
      background: `rgba(${r}, ${g}, ${b}, ${cfg.alpha})`
    };
  },

  /**
   * Renders a "Trip Ready" indicator card for the Gear tab.
   * **/
  renderTripReadyIndicator(isComplete, bgImg = "", statusText = "") {
    // No change here
    const hiddenClass = isComplete ? '' : 'hidden';
    
    // Celebration Logic: Uses a dummy image onload trigger to bypass innerHTML script execution restrictions.
    const confettiScript = isComplete ? `
      <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" 
           style="display:none;" 
           onload="(function() {
          const fire = () => {
            if (window.confetti) { confetti({ particleCount: 180, spread: 80, origin: { y: 0.7 }, zIndex: 10000, colors: ['#2ecc71', '#3498db', '#f1c40f', '#e67e22', '#ffffff'] }); }
            else {
              const s = document.createElement('script');
              s.src = 'https://cdn.jsdelivr.net/npm/canvas-confetti@1.6.0/dist/confetti.browser.min.js';
              s.onload = () => confetti({ particleCount: 180, spread: 80, origin: { y: 0.7 }, zIndex: 10000 });
              document.head.appendChild(s);
            }
          };
          setTimeout(fire, 400);
        })()">` : '';

    const nutritionColor = APP_CONSTANTS.GEAR_CATEGORIES['nutrition'].color;
    const bgStyle = bgImg ? `background-image: linear-gradient(${THEME.PALETTE.BLACK_DEEP}99, ${THEME.PALETTE.BLACK_DEEP}CC), url('${bgImg}'); background-size: cover; background-position: center;` : `background: linear-gradient(135deg, ${THEME.PALETTE.GREEN}26, ${THEME.SEMANTIC.BG_GLASS.replace('0.25', '0.4')});`;
    return `
      <div id="ready-trip-summary-card" class="card ${hiddenClass} dashboard-card-animate" 
           style="position: relative; text-align: left; padding: 30px 25px; border-top: 4px solid ${nutritionColor}; 
                  margin-bottom: 20px; box-shadow: 0 10px 40px rgba(0,0,0,0.5); border-radius: 12px; ${bgStyle}">
        <div style="font-size: 32px; margin-bottom: 12px; position: relative; z-index: 1;">✨</div>
        <h3 style="color: ${nutritionColor}; margin-bottom: 15px; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; letter-spacing: 1px; text-transform: uppercase; position: relative; z-index: 1;">CONGRATULATIONS!</h3>
        
        <ul style="list-style: none; padding: 0; margin: 0; color: #eee; font-size: 14px; display: flex; flex-direction: column; gap: 10px; position: relative; z-index: 1; opacity: 0.95;">
          <li style="display: flex; align-items: flex-start; gap: 10px;">
            <span style="opacity: 0.5;">•</span>
            <span>${statusText || 'Your mission is prepared and ready for deployment.'} 📅</span>
          </li>
          <li style="display: flex; align-items: flex-start; gap: 10px;">
            <span style="opacity: 0.5;">•</span>
            <span>Review and <b>EXPORT</b> your technical plan 📝 <b>HERE</b>.</span>
          </li>
          <li style="display: flex; align-items: flex-start; gap: 10px;">
            <span style="opacity: 0.5;">•</span>
            <span>Or see a <b>PACKED OVERVIEW</b> in the loadout below.</span>
          </li>
        </ul>
        ${confettiScript}
      </div>
    `;
  },

  /**
   * Wraps a gear item name with a packable icon for the UI tables.
   * **/
  renderPackableItem(name, isPacked = false, weight = 0, icon = "", category = "", isConsumable = false, isWorn = false, isRecommended = false, displayName = "", logicContext = null, img = "", desc = "", temp = "", containerId ) {
    // No change here
    if (!name || name === "-") return name;

    const activeClass = isPacked ? 'active' : '';
    const packedClass = isPacked ? 'packed' : '';
    const canTune = !!logicContext;
    
    // Extract clean name for the click handler to avoid HTML breakage
    // Escape double quotes for data attributes
    const cleanNameForJs = name.replace(/<[^>]*>?/gm, '').replace(/"/g, '&quot;').replace(/&amp;/g, '&').trim();
    const escapedName = cleanNameForJs.replace(/'/g, "\\'");
    const displayIcon = (icon && !name.includes(icon)) ? `${icon} ` : "";
    const displayText = displayName || name;
    
    const isEssentials = ['nutrition', 'safety', 'base', 'other'].includes(category);
    const styles = this._getCategoryStyles(category, !isEssentials);
    const categoryBg = styles.background;
    const logisticsColor = APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color;
    const recommendedStyle = isRecommended ? `color: ${logisticsColor}; font-weight: 800;` : '';
    const itemStyle = `display: inline-flex; width: auto; min-width: 0; border-left: none; background-color: ${categoryBg}; padding: 10px 0 10px 8px; border-radius: 0; align-items: center; box-sizing: border-box; border-bottom: 1px dashed rgba(255,255,255,0.1); justify-content: space-between; cursor: pointer; transition: all 0.2s ease;`; // Removed border-left per user request
    const recommendedTag = isRecommended ? `<span style="color:${logisticsColor}; margin-left:4px; font-size:12px;" title="Recommended for conditions">🛡️</span>` : "";
    
    // Popover Context attributes
    const tuneAttr = canTune ? `data-logic-key=${JSON.stringify(logicContext.key)} data-logic-type=${JSON.stringify(logicContext.type)} data-section=${JSON.stringify(logicContext.section)}` : "";
    const contextAttr = `data-name=${JSON.stringify(cleanNameForJs)} data-display-name=${JSON.stringify(displayName || '')} data-weight="${weight}" data-category=${JSON.stringify(category)} data-cons="${isConsumable}" data-worn="${isWorn}" data-rec="${isRecommended}" data-icon=${JSON.stringify(icon)} data-img=${JSON.stringify(img)} data-desc=${JSON.stringify(desc)} data-temp=${JSON.stringify(temp)}`;
    const clickHandler = `onclick="window.globalOpenUnifiedGearDialog(event, this, 'edit')"`;

    const normName = CommonUtils.normalizeGearName(cleanNameForJs);
    const packEmoji = isPacked ? '✅' : (isWorn ? '👕' : (isConsumable ? '🍶' : '🎒'));

    return `<span class="gear-item-packable ${packedClass} ${canTune ? 'tuneable-gear' : ''}" ${clickHandler} ${contextAttr} ${tuneAttr} style="${itemStyle};" data-container-id="${containerId}">` +
             `<div class="packable-text-wrapper" style="display:flex; align-items:center; gap:4px; flex:1; justify-content: flex-end; padding-right: 8px; position: relative;">` +
               `<span class="edit-cue" style="font-size: 8px; opacity: 0; transition: opacity 0.2s; position: absolute; left: -12px;">⚙️</span>` +
               `<span class="strike-label" style="${recommendedStyle}">${displayIcon}${displayText}</span>${recommendedTag}` +
             `</div>` +
             `<span class="pack-icon ${activeClass}" onclick="event.stopPropagation(); globalTogglePackItem(this, ${JSON.stringify(cleanNameForJs)})" data-name=${JSON.stringify(cleanNameForJs)} data-norm-name=${JSON.stringify(normName)} data-weight="${weight}" data-category=${JSON.stringify(category)} data-cons="${isConsumable}" data-worn="${isWorn}" title="${isWorn ? 'Wear this item' : (isConsumable ? 'Verify intake' : 'Pack this item')}">${packEmoji}</span>` +
           `</span>`;
  },

  /**
   * Renders the Gear Logic Manager table for the Settings UI.
   * **/
  renderGearLogicManager(rules) {
    const baseColor = APP_CONSTANTS.GEAR_CATEGORIES['base'].color;
    const logisticsColor = APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color;
    const safetyColor = APP_CONSTANTS.GEAR_CATEGORIES['safety'].color;

    const rows = rules.map(r => {
      const isModified = !!r.override;
      const defaultGear = (r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const activeGear = (r.override || r.gear || "-").replace(/<[^>]*>?/gm, '').trim();
      const gearNickname = r.override?.displayName || '';
      
      // Semantic Temperature Color coding
      const tempNum = parseInt(r.temp.match(/-?\d+/)?.[0] || 0);
      const tempStyle = this._getWeatherMetricStyle(tempNum, 'temp');

      // Heuristic for type icons in the manager table
      const isWorn = !['shell', 'extra', 'tent', 'pad', 'bag', 'quilt'].some(k => r.key.toLowerCase().includes(k));
      const typeIcon = isWorn ? '👕' : '🎒';

      const suggestionHtml = isModified 
        ? `<div style="display:flex; flex-direction:column; gap:2px;">` +
             `<small style="text-decoration:line-through; opacity:0.3; font-size:10px;">${defaultGear}</small>` +
             `<span style="color:${logisticsColor}; font-weight:bold;">${typeIcon} ${gearNickname ? `<b>${gearNickname}</b> <small style="opacity:0.7;">(${activeGear})</small>` : activeGear}</span>` +
           `</div>`
        : `<span style="opacity:0.8;">${typeIcon} ${activeGear}</span>`;

      return `
        <tr class="logic-row ${isModified ? 'row-modified' : ''}" data-search="${(r.activity + ' ' + r.temp + ' ' + activeGear).toLowerCase()}">
          <td class="col-activity"><b>${r.activity}</b></td>
          <td class="col-temp"><span class="badge-temp" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); ${tempStyle}">${r.temp}</span></td>
          <td class="col-mode"><small style="text-transform:capitalize; opacity:0.6;">${r.loadout}</small></td>
          <td class="gear-cell">${suggestionHtml}</td>
          <td class="col-actions">
            <div style="display:flex; gap:6px; justify-content:flex-end;">
              <button class="btn-mini" onclick="globalEditLogicRule('${r.key}')" title="Edit Logic">⚙️</button>
              <button class="btn-mini btn-secondary" onclick="globalCopyLogicRule('${r.key}')" title="Copy to Another Activity">📋</button>
              ${isModified ? `<button class="btn-mini btn-reset" onclick="globalResetLogicRule('${r.key}')" title="Reset to Default">Reset</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    return `
      <div class="logic-manager-header" style="display:flex; gap:12px; margin-bottom:15px; align-items:center;">
        <div style="position:relative; flex:1;">
          <span style="position:absolute; left:12px; top:50%; transform:translateY(-50%); opacity:0.5;">🔍</span>
          <input type="text" id="logic-search" placeholder="Filter activity, temp, or gear name..." 
                 style="width:100%; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); color:#fff; padding:10px 15px 10px 35px; border-radius:10px; font-size:13px; outline:none; transition:border-color 0.2s;"
                 onkeyup="window.globalFilterLogicTable(this.value)">
        </div>
        <div style="font-size:10px; opacity:0.4; text-transform:uppercase; letter-spacing:1px; font-weight:900;">${rules.length} Rules Active</div>
      </div>
      <div class="logic-manager-container">
        <table class="logic-table">
          <thead>
            <tr>
              <th class="col-activity">Activity</th>
              <th class="col-temp">Temp</th>
              <th class="col-mode">Mode</th>
              <th>Current Suggestion</th>
              <th class="col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <style>
        .logic-manager-container { border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; overflow: hidden; background: rgba(0,0,0,0.2); }
        .logic-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .logic-table th { text-align: left; padding: 12px 15px; background: rgba(255,255,255,0.05); color: ${baseColor}; text-transform: uppercase; font-size: 10px; letter-spacing: 1px; }
        .logic-table td { padding: 10px 15px; border-bottom: 1px solid rgba(255,255,255,0.03); vertical-align: middle; }
        
        .row-modified { background: rgba(230, 126, 34, 0.03); position: relative; }
        .row-modified::after { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: ${logisticsColor}; }
        
        .badge-temp { padding: 3px 8px; border-radius: 6px; font-weight: 800; font-family: monospace; font-size: 11px; }
        .btn-mini { background: ${baseColor}; border: none; color: white; padding: 7px 12px; border-radius: 8px; cursor: pointer; transition: all 0.2s; font-size: 11px; font-weight: 900; box-shadow: 0 2px 5px rgba(0,0,0,0.2); }
        .btn-mini:hover { filter: brightness(1.2); transform: translateY(-1px); }
        .btn-secondary { background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.1); }
        .btn-reset { background: ${safetyColor}; }

        .tuneable-gear { cursor: pointer !important; }
        .tune-indicator { position: absolute; right: -5px; top: -5px; font-size: 9px; opacity: 0; transition: opacity 0.2s; }
        .tuneable-gear:hover .tune-indicator { opacity: 0.6; }
        .tuneable-gear:hover .strike-label { color: ${baseColor} !important; }

        /* Mobile Responsive Card Layout */
        @media (max-width: 800px) {
          .logic-table thead { display: none; }
          .logic-table, .logic-table tbody, .logic-table tr, .logic-table td { display: block; width: 100%; }
          .logic-table tr { padding: 15px; border-bottom: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.02); margin-bottom: 12px; border-radius: 12px; }
          .logic-table td { padding: 4px 0; border: none; }
          .col-activity { font-size: 16px; margin-bottom: 8px; color: #fff; }
          .col-temp { display: inline-block; width: auto; margin-right: 10px; }
          .col-mode { display: inline-block; width: auto; }
          .gear-cell { margin: 12px 0; padding: 12px !important; background: rgba(0,0,0,0.2); border-radius: 10px; border: 1px solid rgba(255,255,255,0.03) !important; }
          .col-actions { text-align: left !important; margin-top: 10px; border-top: 1px dashed rgba(255,255,255,0.1) !important; padding-top: 15px !important; }
          .col-actions div { justify-content: flex-start !important; }
        }
      </style>
      <script>
        window.globalFilterLogicTable = function(val) {
          const query = val.toLowerCase();
          const rows = document.querySelectorAll('.logic-row');
          rows.forEach(row => {
            const text = row.getAttribute('data-search');
            row.style.display = text.includes(query) ? '' : 'none';
          });
        };
      </script>
    `;
  },

  /**
   * Renders the astronomical solar ribbon for the weather card.
   * **/
  renderSolarRibbon(w, startIdx) {
    const missionDay = w.days[startIdx];
    if (!missionDay || missionDay.sunriseRaw === undefined) return "";

    const now = Math.floor(Date.now() / 1000);
    const isDay = now >= missionDay.sunriseRaw && now < missionDay.sunsetRaw;
    const total = missionDay.sunsetRaw - missionDay.sunriseRaw;
    const elapsed = Math.max(0, now - missionDay.sunriseRaw);
    const pct = Math.min(100, Math.round((elapsed / total) * 100));
    
    let remainingText = "0h 0m";
    if (now < missionDay.sunriseRaw) {
      const diff = missionDay.sunsetRaw - missionDay.sunriseRaw;
      remainingText = `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
    } else if (isDay) {
      const diff = missionDay.sunsetRaw - now;
      remainingText = `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
    } else if (now > missionDay.sunsetRaw) {
      const nextSunrise = missionDay.sunriseRaw + 86400;
      const diff = nextSunrise - now;
      remainingText = `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
    }

    const sunColor = APP_CONSTANTS.COLORS.HIGHLIGHT_GOLD;

    return `
      <div id="briefing-solar-ribbon" class="solar-ribbon dashboard-card-animate" style="padding: 0 4px; position: relative; z-index: 1;">
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: ${TYPOGRAPHY.FONT_SIZES.XS}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BOLD}; color: #aaa; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.8px;">
          <span class="solar-label">${now < missionDay.sunriseRaw ? '☀️ Total Daylight' : (isDay ? '☀️ Daylight' : '🌙 Evening')} Remaining: <b style="color: ${isDay || now < missionDay.sunriseRaw ? sunColor : '#a29bfe'}; margin-left: 4px;">${remainingText}</b></span>
          <span class="solar-times" style="color: ${sunColor}; font-weight: 800; font-size: 11px; margin-left: auto;">
             🌄 ${missionDay.sunrise} &nbsp;&nbsp; 🌇 ${missionDay.sunset}
          </span>
        </div>
        <div style="height: 6px; background: ${THEME.SEMANTIC.BORDER_LIGHT}; border-radius: 3px; overflow: hidden; border: 1px solid rgba(255,255,255,0.03);">
          <div class="solar-bar-inner" style="width: ${isDay ? pct : (now < w.sunriseRaw ? 0 : 100)}%; height: 100%; background: ${isDay || now < w.sunriseRaw ? sunColor : '#333'}; transition: all 1s cubic-bezier(0.4, 0, 0.2, 1); box-shadow: 0 0 10px ${isDay ? sunColor + '44' : 'transparent'};"></div>
        </div>
      </div>
    `;
  },

  /**
   * Returns specific CSS styles for weather metrics based on safety thresholds.
   * **/
  _getWeatherMetricStyle(val, type) {
    // No change here
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    if (type === 'temp' || type === 'feel') {
      if (val <= T.THERMAL_CRITICAL_LOW) return `color: ${THEME.PALETTE.BLUE_MAIN}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; opacity: 1;`;
      if (val < T.THERMAL_ADVISORY_LOW) return `color: ${THEME.PALETTE.BLUE_LIGHT}; opacity: 1;`;
      if (val >= T.THERMAL_CRITICAL_HIGH) return `color: ${THEME.PALETTE.RED}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; opacity: 1;`;
      if (val >= 28) return `color: ${THEME.PALETTE.GOLD}; opacity: 1;`;
    }
    if (type === 'wind') {
      if (val >= T.WIND_CRITICAL) return `color: ${THEME.PALETTE.PINK}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; opacity: 1;`;
      if (val >= T.WIND_ADVISORY) return `color: ${THEME.PALETTE.GOLD}; opacity: 1;`;
    }
    if (type === 'rain') {
      if (val >= T.RAIN_CRITICAL) return `color: ${THEME.PALETTE.PINK}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; opacity: 1;`;
      if (val >= T.RAIN_ADVISORY) return `color: ${THEME.PALETTE.BLUE_MAIN}; opacity: 1;`;
    }
    if (type === 'hum') {
      if (val >= 85) return `color: ${THEME.PALETTE.PURPLE_MAIN}; opacity: 1;`; // No specific bold for humidity
    }
    return '';
  },

  /**
   * Returns a warning icon if a weather metric exceeds safety thresholds.
   */
  _getWeatherMetricIcon(val, type) {
    // No change here
    const T = APP_CONSTANTS.SCORE_THRESHOLDS;
    if (type === 'temp' || type === 'feel') {
      if (val <= T.THERMAL_CRITICAL_LOW || val >= T.THERMAL_CRITICAL_HIGH) return '🚨';
      if (val < T.THERMAL_ADVISORY_LOW || val >= 28) return '⚠️';
    }
    if (type === 'wind') {
      if (val >= T.WIND_CRITICAL) return '🚨';
      if (val >= T.WIND_ADVISORY) return '⚠️';
    }
    if (type === 'rain') {
      if (val >= T.RAIN_CRITICAL) return '🚨';
      if (val >= T.RAIN_ADVISORY) return '⚠️';
    }
    return '';
  },

  /**
   * Renders a dynamic weather grid for the briefing card.
   */
  renderWeatherBriefingGrid(cols) {
    if (!cols || cols.length === 0) return "";

    const isAdaptive = cols.length <= 3;
    const containerStyle = isAdaptive
      ? `display: flex; justify-content: center; gap: 12px; margin: 10px 0;`
      : `display: flex; justify-content: center; gap: 12px; min-width: max-content;`;

    const wrapperStyle = isAdaptive
      ? `margin: 10px 0;`
      : `overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 10px -10px 5px -10px; padding: 10px 20px; position: relative; z-index: 5;`;

    let html = `<div class="weather-briefing-scroll-container" style="${wrapperStyle}">`;
    html += `<div style="${containerStyle}">`;

    let lastDate = null;
    cols.forEach((c, i) => {
      const isNewDay = lastDate && c.date !== lastDate;
      lastDate = c.date;
      html += this._renderBriefingColumn(c, i, cols.length, isAdaptive, isNewDay);
    });

    html += `</div></div>`;
    html += this._getBriefingGridStyles();
    html += this._getWeatherBriefingDragScript();
    return html;
  },

  /**
   * Helper to determine the theme (colors/accents) for a briefing column based on context.
   */
  _getBriefingColumnTheme(c, isNow) {
    let colBg = 'rgba(0,0,0,0.2)';
    const label = c.label || "";

    if (isNow) colBg = `${THEME.PALETTE.GREEN}33`;
    else if (label.includes("MAX")) colBg = `${THEME.PALETTE.GOLD}22`;
    else if (label.includes("START")) colBg = `${THEME.PALETTE.BLUE_MAIN}22`;
    else if (label.includes("MIN") || label.includes("RETURN")) colBg = `${THEME.PALETTE.PURPLE_SOFT}22`;

    const accent = isNow ? THEME.PALETTE.GREEN 
      : (label.includes("MAX") ? APP_CONSTANTS.COLORS.HIGHLIGHT_GOLD 
      : (label.includes("START") ? THEME.PALETTE.BLUE_MAIN 
      : (label.includes("MIN") || label.includes("RETURN") ? THEME.PALETTE.PURPLE_SOFT 
      : APP_CONSTANTS.GEAR_CATEGORIES['thermal'].color)));

    return { colBg, accent };
  },

  /**
   * Renders an individual column for the weather briefing grid.
   */
  _renderBriefingColumn(c, i, total, isAdaptive, isNewDay) {
    const isNow = c.label === "NOW" || c.label === "START";
    const { colBg, accent } = this._getBriefingColumnTheme(c, isNow);
    
    const tVal = parseInt(c.temp.match(/-?\d+/)?.[0] || 0);
    const fVal = parseInt(c.feel.match(/-?\d+/)?.[0] || 0);
    const wVal = parseInt(c.wind.match(/-?\d+/)?.[0] || 0);
    const rVal = parseInt(c.rain.match(/-?\d+/)?.[0] || 0);
    const hVal = parseInt(c.hum.match(/-?\d+/)?.[0] || 0);

    const borderStyle = isNewDay ? 'border-left: 2px solid rgba(52, 152, 219, 0.3); padding-left: 12px; margin-left: 12px;' : (i < total - 1 ? 'border-right: 1px solid rgba(255,255,255,0.08);' : '');
    const nowBorder = isNow ? 'border: 1px solid rgba(46, 204, 113, 0.5); box-shadow: 0 0 15px rgba(46, 204, 113, 0.2);' : '';
    const sevIcon = c.severity === 2 ? '🚨' : '⚠️';
    const hazardBadge = c.severity > 0 ? `<div class="vis-alert-pulse" style="position: absolute; top: 4px; right: 4px; font-size: 10px; z-index: 10;">${sevIcon}</div>` : "";
    const tacticalBadge = c.badge ? `<div style="position: absolute; top: -8px; left: 50%; transform: translateX(-50%); background: ${accent}; color: #fff; font-size: 8px; font-weight: 900; padding: 2px 8px; border-radius: 5px; white-space: nowrap; z-index: 20; letter-spacing: 0.5px; box-shadow: 0 4px 12px rgba(0,0,0,0.5); border: 1px solid rgba(255,255,255,0.2);">${c.badge}</div>` : "";

    let tooltipContentHtml = globalWeatherTooltip(c.dayContext, c.forecastSummary);
    if (c.recExplanation) {
      tooltipContentHtml = `<div style="margin-bottom: 10px; padding: 8px; background: rgba(52, 152, 219, 0.15); border-radius: 8px; border-left: 3px solid ${accent}; font-size: 11px; line-height: 1.4;">` +
                           `<div style="font-weight: 900; color: ${accent}; font-size: 9px; text-transform: uppercase; margin-bottom: 4px;">🎯 Tactical Insight</div>` +
                           `${c.recExplanation}</div>` + tooltipContentHtml;
    }

    return `
      <div class="weather-briefing-col dashboard-card-animate ${isNow ? 'is-now' : ''}"
           onmouseenter="this.classList.add('hover-active')"
           onmouseleave="this.classList.remove('hover-active')"
           style="flex: 0 0 105px; display: flex; flex-direction: column; align-items: center; position: relative; text-align: center; padding: ${isAdaptive ? '18px 10px' : '12px 8px'}; ${borderStyle} ${nowBorder} background: ${colBg}; border-radius: 12px; opacity: ${isNow ? '1' : '0.95'}; transition: all 0.3s ease; cursor: pointer; border: 1px solid rgba(255,255,255,0.1); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);">
        ${hazardBadge}
        ${tacticalBadge}
        <div style="height: 15px; font-size: 11px; font-weight: 900; color: ${accent}; letter-spacing: 0.5px; text-transform: uppercase; display: flex; align-items: center; justify-content: center; margin-bottom: 2px;">${c.label}</div>
        <div style="height: 16px; font-size: 10px; opacity: 0.4; display: flex; align-items: center; justify-content: center; margin-bottom: 6px;">${c.time || ''}</div>
        <div style="height: ${isAdaptive ? '44px' : '36px'}; display: flex; align-items: center; justify-content: center; margin-bottom: 4px; position: relative;">
          ${globalRenderWeatherIconForPlan(c.condition, c.isNight, isAdaptive ? '34px' : '26px', tVal, '', false, '', tooltipContentHtml)}
        </div>
        <div style="height: ${isAdaptive ? '32px' : '26px'}; display: flex; align-items: center; justify-content: center; margin-bottom: 2px;">
          ${this.renderWeatherMetric(tVal, 'temp', { suffix: '°C', extraStyle: `font-size: ${isAdaptive ? '23px' : '19px'}; font-weight: 800;`, iconStyle: 'font-size: 10px;' })}
        </div>
        <div style="height: 18px; display: flex; align-items: center; justify-content: center; margin-bottom: 8px;">
          ${this.renderWeatherMetric(fVal, 'feel', { label: 'Feels ', suffix: '°C', extraStyle: 'font-size: 11px; opacity: 0.6; font-style: italic;', iconStyle: 'font-size: 8px;' })}
        </div>
        <div style="display: grid; grid-template-columns: 1fr; gap: 2px; font-size: 11px; opacity: 0.4; font-family: monospace; line-height: 1.2;">
          <div>${this.renderWeatherMetric(wVal, 'wind', { label: '💨 ', suffix: 'km/h' })}</div>
          <div>${this.renderWeatherMetric(rVal, 'rain', { label: '🌧️ ', suffix: '%' })}</div>
          <div>${this.renderWeatherMetric(hVal, 'hum', { label: '💧 ', suffix: '%' })}</div>
        </div>          
      </div>`;
  },

  /**
   * Returns the CSS styles specifically for the briefing grid.
   */
  _getBriefingGridStyles() {
    return `<style>
      .weather-briefing-col {
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      }
      .weather-briefing-col.active, .weather-briefing-col:hover {
        z-index: 9000 !important;
        backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
        opacity: 1 !important;
      }      
      .weather-briefing-col:hover { 
        transform: scale(1.05);
        background: rgba(255,255,255,0.1) !important;
        border-color: rgba(255,255,255,0.2) !important;
        box-shadow: 0 8px 25px rgba(0,0,0,0.4);
      }
      .weather-briefing-col.is-now:hover { 
        background: rgba(46, 204, 113, 0.12) !important; 
        border-color: rgba(46, 204, 113, 0.6) !important; 
        box-shadow: 0 0 20px rgba(46, 204, 113, 0.3);
      }
      .weather-briefing-scroll-container::-webkit-scrollbar { height: 4px; }
      .weather-briefing-scroll-container::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 4px; }
      .weather-briefing-scroll-container.dragging { cursor: grabbing; scroll-snap-type: none !important; scroll-behavior: auto !important; touch-action: none; }
      .weather-briefing-scroll-container.dragging .weather-briefing-col {
        box-shadow: 0 0 15px rgba(255, 255, 255, 0.15);
        border-color: rgba(255, 255, 255, 0.3) !important;
      }
    </style>`;
  },

  /**
   * Injects a script to enable drag-to-scroll functionality for the weather briefing container.  
   * **/
  _getWeatherBriefingDragScript() {
    return `
    <script>
      (function() {
        const initWeatherBriefingDrag = () => {
          const tracks = document.querySelectorAll('.weather-briefing-scroll-container');
          tracks.forEach(track => {
            // Prevent re-initializing if already active
            if (!track || track.dataset.dragActive === "true") return;
            track.dataset.dragActive = "true";

            let isDown = false, startX, scrollLeft, rafId;

            track.addEventListener('pointerdown', (e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return; // Only left mouse button
              if (e.pointerType !== 'mouse') return; // Only for mouse, let touch handle native scrolling
              isDown = true;
              track.classList.add('dragging');
              track.setPointerCapture(e.pointerId); // Capture pointer to ensure events are received even if pointer leaves element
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
            track.addEventListener('pointerleave', stop); // Stop dragging if mouse leaves the element

            track.addEventListener('pointermove', (e) => {
              if (!isDown || e.pointerType !== 'mouse') return;
              e.preventDefault(); // Prevent text selection etc.
              const x = e.clientX;
              const walk = (x - startX) * 1.6; // Adjust sensitivity
              if (rafId) cancelAnimationFrame(rafId);
              rafId = requestAnimationFrame(() => {
                track.scrollLeft = scrollLeft - walk;
              });
            });
          });
        };
        initWeatherBriefingDrag();
        // Use a MutationObserver to re-initialize if the DOM changes, ensuring new elements get drag listeners
        new MutationObserver(initWeatherBriefingDrag).observe(document.body, { childList: true, subtree: true });
      })();
    </script>`;
  },

  /**
   * Renders a "Time Window" status banner (Daylight/Night/Starting Remaining).
   * **/
  renderTimeWindowStatus(remaining, isNight, isCountdown = false, extraAttr = "") {
    if (!remaining) return "";
    const label = isCountdown ? "STARTING SOON" : "MISSION WINDOW";
    const icon = isCountdown ? "📅" : "⏱️";
    const color = isNight ? "#a29bfe" : "#3498db";
    
    return `
      <div class="pulse-row mission-time-status" ${extraAttr} style="margin-top: 12px; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 8px; border-left: 3px solid ${color}; display: flex; justify-content: space-between; align-items: center; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); cursor: default;">
        <div style="display: flex; flex-direction: column;">
          <span style="font-size: 9px; font-weight: 900; color: ${color}; text-transform: uppercase; letter-spacing: 1px;">${label}</span>
          <span class="time-status-value" style="font-size: 15px; font-weight: 800; color: #fff; font-family: monospace;">${remaining}</span>
        </div>
        <span style="font-size: 20px; opacity: 0.6;">${icon}</span>
      </div>`;
  },

  renderInsightContent(current, nextChangeText, isNight, daylightRemaining = "", isCountdown = false, warningCount = 0, warningTitles = [], score = {}, forecastSummary = {}, missionTimeRange = "") {
    const pulseClass = forecastSummary?.animationClass || "";
    const hasHazard = nextChangeText.includes('style="color:');

    const feelVal = parseInt(current.feel.toString().replace('°C', ''));
    const startTsAttr = isCountdown ? `data-start-ts="${forecastSummary?.startTs || 0}"` : "";
    const daylightHtml = this.renderTimeWindowStatus(daylightRemaining, isNight, isCountdown, startTsAttr);

    const statusLabel = isCountdown ? '' : 'ACTIVE'; // If it's a countdown, don't show "UPCOMING" here, the countdown banner handles it
    const statusColor = isCountdown ? '#3498db' : '#2ecc71';
    const statusIcon = isCountdown ? '⏳' : '🛰️';

    const content = `
      <div class="pulse-insights-body" style="display: flex; flex-direction: column; gap: 14px;">
        <!-- Trip Health Bar -->
        <div class="trip-health-wrapper">
           <div class="health-label">
              <span style="display: flex; align-items: center; gap: 8px;">` +
                (statusLabel ? `<span style="background: ${statusColor}; color: #fff; padding: 1px 8px; border-radius: 4px; font-size: 9px; font-weight: 900; display: flex; align-items: center; gap: 4px; letter-spacing: 0.5px;">${statusIcon} ${statusLabel}</span>` : '') + `
                Trip Health
              </span>
              <span>${score.value}%</span>
           </div>
           <div class="health-bar-container">
              <div class="health-bar-fill" style="width: ${score.value}%; background-color: ${score.color}; color: ${score.color};"></div>
           </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: flex-start;">
          <div style="display: flex; align-items: center; gap: 12px;">
            ${globalRenderWeatherIconForPlan(current.condition, isNight, '42px', current.temp, 'filter: drop-shadow(0 0 10px rgba(255,255,255,0.2));', isCountdown, pulseClass)}
            <div>
              <div style="font-size: 22px; font-weight: 900; line-height: 1;">${this.renderWeatherMetric(feelVal, 'feel', { suffix: '°C', iconStyle: 'font-size:12px; margin-left:4px; vertical-align:middle;' })}</div>
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.5; ${this._getWeatherMetricStyle(current.temp, 'temp')}">${current.condition}</div>
            </div>
          </div> 
          <div style="text-align: right; position: relative;">
            <span class="mission-score-badge ${score.pulseClass || ''}" onclick="globalToggleScoreTooltip(event, this)" style="border-color: ${score.color}; color: ${score.color}; font-size: 9px; padding: 3px 8px; cursor: help; background: rgba(0,0,0,0.3);">
              ${score.alertIcon || ''}🛡️ <b>Score: ${score.value}/100</b>
              <div class="score-tooltip" style="right: 0; left: auto; transform: none; bottom: 120%; top: auto;">
                <div style="color: ${score.color}; font-weight: 900; font-size: 11px; margin-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 4px;">${score.generalAdvice || 'SAFETY OUTLOOK'}</div>
                ${score.explanation || ''}
                <div style="margin-top: 8px; font-size: 9px; opacity: 0.6; border-top: 1px dashed rgba(255,255,255,0.2); padding-top: 4px;">Analyzed: ${missionTimeRange}</div>
              </div>
            </span>
          </div>
        </div>
        ${daylightHtml}
      </div>`;

    return `
      <div style="margin-top:2px;">${content}</div>
    `;
  },

  renderTimelineContent(hazardsByDate, dateLabels, weatherObj, duration, score, generalAlerts = [], nextChangeText = "", daylightRemaining = "", missionWindow = null) {
    let totalHazards = 0;
    Object.values(hazardsByDate).forEach(h => totalHazards += h.length);

    const startIdx = missionWindow?.startIdx || 0;
    const rep = WeatherProcessingService.getRepresentativeSlot(weatherObj, startIdx) || weatherObj.current;

    const now = Math.floor(Date.now() / 1000);
    const isNightNow = now < (weatherObj.days[0]?.sunriseRaw || 0) || now > (weatherObj.days[0]?.sunsetRaw || 0);
    
    // Determine if we are in countdown mode or standard ops
    const isCountdown = daylightRemaining.includes('Starting');
    const showWindow = !isNightNow || isCountdown;

    const isOptimal = score.color === '#2ecc71';

    // 1. Unified Status Header (Current weather, Score, and Window info)
    // No change here
    const scoreBadge = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; padding: 12px; background: rgba(0,0,0,0.2); border-radius: 12px; border: 1px solid ${score.color}33;">
        <div style="display: flex; flex-direction: column;">
          <div style="font-size: 9px; font-weight: 900; color: ${score.color}; text-transform: uppercase; letter-spacing: 1px;">Safety Rating</div>
          <div style="font-size: 13px; color: #fff; font-weight: 800; margin-top: 2px;">${score.label}</div>
        </div>
        <span class="mission-score-badge ${score.pulseClass || ''}" onclick="globalToggleScoreTooltip(event, this)" style="position: relative; top: 0; right: 0; border-color: ${score.color}; color: ${score.color}; font-size: 14px; padding: 4px 12px; background: rgba(0,0,0,0.3); cursor: help; display: flex; align-items: center; gap: 6px;">
          ${score.alertIcon || ''}🛡️ <b>${score.value}/100</b>
          <div class="score-tooltip" style="right: 0; left: auto; transform: none; bottom: 120%; top: auto;">
            <div style="color: ${score.color}; font-weight: 900; font-size: 11px; margin-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 4px;">${score.generalAdvice || 'SAFETY OUTLOOK'}</div>
            ${score.explanation || ''}
          </div>
        </span>
      </div>`;

    const currentContext = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px; padding: 0 5px;">
        <div style="display: flex; align-items: center; gap: 12px;">
          ${globalRenderWeatherIconForPlan(rep.condition, (startIdx === 0 ? isNightNow : false), '36px', rep.temp, '', isCountdown)}
          <div style="line-height: 1.1;">
            <div style="font-size: 20px; font-weight: 900;">${this.renderWeatherMetric(Math.round(rep.temp), 'temp', { suffix: '°C', iconStyle: 'font-size:12px; margin-left:4px; vertical-align:middle;' })}</div>
            <div style="font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.5; ${this._getWeatherMetricStyle(rep.temp, 'temp')}">${rep.condition}</div>
          </div>
        </div>
        <div style="text-align: right;">
          <div style="font-size: 9px; opacity: 0.5; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">${isCountdown ? 'START' : ''}</div>
          <div style="font-size: 15px; font-weight: 800; color: #fff; font-family: monospace; letter-spacing: -0.5px;">${showWindow ? daylightRemaining.replace('Starting in ', '') : ''}</div>
        </div>
      </div>`;

    let timelineHtml = `
      <div style="margin-bottom: 25px; padding-bottom: 15px; border-bottom: 1px dashed rgba(255,255,255,0.1);">
        ${currentContext}
        ${scoreBadge}
      </div>`;

    if (nextChangeText) {
        timelineHtml += `
            <div class="pulse-row" style="margin-bottom: 20px; padding: 12px; background: rgba(52, 152, 219, 0.05); border: 1px solid rgba(52, 152, 219, 0.1); border-radius: 12px; font-size: 13px; line-height: 1.5; color: #eee; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); cursor: default;">
                <div style="font-size: 9px; font-weight: 900; color: #3498db; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px;">📡 ATMOSPHERIC TREND</div>
                ${nextChangeText}
            </div>`;
    }

    // This is the main loop that needs modification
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
      const headerStyle = maxSev > 0 ? `color: ${headerColor};` : (isOptimal ? `color: ${score.color}; opacity: 0.9;` : "opacity:0.7;");
      const dayLabel = (duration === 'quick' && i === 0) ? "TRIP WINDOW" : `${dInfo.label} • ${dInfo.weekday}`;

      const dayMargin = i > 0 ? "margin-top: 25px; padding-top: 20px; border-top: 1px dashed rgba(255,255,255,0.15);" : "";

      const highTemp = dayData ? Math.round(dayData.peak.temp) : null;
      const lowTemp = dayData ? Math.round(dayData.cold.temp) : null;

      const astroInfoHtml = dayData ? `<div style="display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 12px; padding: 0 4px;">` +
                          `<div style="display: flex; flex-direction: column; gap: 2px; font-size: 9px; opacity: 0.5; font-weight: 800; letter-spacing: 0.5px;">` +
                          `</div>` +
                          `<div style="text-align: right; line-height: 1.1;">` +
                            `<div style="font-size: 13px; font-weight: 800; line-height: 1;">${this.renderWeatherMetric(highTemp, 'temp', { suffix: '°' })} <span style="opacity: 0.2; font-weight: 400; color: #eee;">/</span> ${this.renderWeatherMetric(lowTemp, 'temp', { suffix: '°C' })}</div>` +
                            `<div style="font-size: 8px; opacity: 0.4; font-weight: 900; letter-spacing: 1px;">THERMAL RANGE</div>` +
                          `</div>` +
                        `</div>` : "";

      timelineHtml += `
        <div style="${dayMargin} margin-bottom: 8px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: ${TYPOGRAPHY.FONT_SIZES.XS}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; letter-spacing: 1px; ${headerStyle}">${dInfo.icon} ${dayLabel.toUpperCase()}</span>
            <span style="font-size: 9px; opacity: 0.4; font-family: monospace;">${dInfo.date}</span>
          </div>
          ${astroInfoHtml}
        </div>`;

      const groups = [];
      // Combine all events for the day, including new time-based ones
      let allEventsForDay = [];
      hazards.forEach(hazard => {
        allEventsForDay.push({ ...hazard, isDistinctEvent: false });
      });

      if (dayData) {
        const win = missionWindow;
        // Add Sunrise event
        if (!win || (dayData.sunriseRaw >= win.start && dayData.sunriseRaw <= win.end)) {
          allEventsForDay.push({
            time: dayData.sunrise,
            sev: {
              reason: "Daylight Arrives",
              color: THEME.PALETTE.GOLD,
              severity: 0
            },
            isDistinctEvent: true
          });
        }
        // Add Sunset event
        if (!win || (dayData.sunsetRaw >= win.start && dayData.sunsetRaw <= win.end)) {
          allEventsForDay.push({
            time: dayData.sunset,
            sev: {
              reason: "Night Arrives",
              color: THEME.PALETTE.PURPLE_SOFT,
              severity: 0
            },
            isDistinctEvent: true
          });
        }
        // Add Peak Temp event
        if (!win || (dayData.peak.dt >= win.start && dayData.peak.dt <= win.end)) {
          allEventsForDay.push({
            time: dayData.peakTime,
            sev: {
              reason: `Peak Temp (${Math.round(dayData.peak.temp)}º)`,
              color: THEME.PALETTE.RED,
              severity: 0
            },
            temp: dayData.peak.temp,
            isDistinctEvent: true
          });
        }
        // Add Min Temp event
        if (!win || (dayData.cold.dt >= win.start && dayData.cold.dt <= win.end)) {
          allEventsForDay.push({
            time: dayData.coldTime,
            sev: {
              reason: `Min Temp (${Math.round(dayData.cold.temp)}º)`,
              color: THEME.PALETTE.BLUE_MAIN,
              severity: 0
            },
            temp: dayData.cold.temp,
            isDistinctEvent: true
          });
        }
      }

      // Sort all events for the day chronologically
      allEventsForDay.sort((a, b) => {
        const timeA = this._parseTimeAsMinutes(a.time);
        const timeB = this._parseTimeAsMinutes(b.time);
        return timeA - timeB;
      });

      // Now, process all sorted events into renderable groups, respecting distinct events
      allEventsForDay.forEach(event => {
        const type = event.sev.reason.replace(/\(-?\d+º\)/g, '').trim();
        const tMatch = event.sev.reason.match(/\((-?\d+)º\)/);
        const temp = tMatch ? parseInt(tMatch[1]) : null;

        if (event.isDistinctEvent) {
          groups.push({
            start: event.time,
            end: event.time,
            type: type,
            color: event.sev.color,
            temp: event.temp, // For peak/min temp
            min: temp,
            max: temp,
            maxSev: event.sev.severity,
            isDistinctEvent: true
          });
        } else {
          const last = groups.length > 0 ? groups[groups.length - 1] : null;
          // Only group if the last event is not distinct and matches type/color
          if (last && !last.isDistinctEvent && last.type === type && last.color === event.sev.color) {
            last.end = event.time;
            last.maxSev = Math.max(last.maxSev || 0, event.sev.severity);
            if (temp !== null) {
              last.min = Math.min(last.min, temp);
              last.max = Math.max(last.max, temp);
            }
          } else {
            groups.push({
              start: event.time,
              end: event.time,
              type: type,
              color: event.sev.color,
              temp: temp,
              min: temp,
              max: temp,
              maxSev: event.sev.severity,
              isDistinctEvent: false
            });
          }
        }
      });

      timelineHtml += `<div style="display: flex; flex-direction: column; gap: 4px;">`;
      groups.forEach((g) => {
        const time = g.start === g.end ? g.start : `${g.start} to ${g.end}`;
        let tStr = "";
        if (g.isDistinctEvent && g.type.includes("Temp")) {
          // Temperature is already part of the type string for distinct temp events
          tStr = "";
        } else if (g.min !== null && g.max !== null && g.min !== undefined && g.max !== undefined) {
          tStr = ` (${g.min === g.max ? g.min : g.min + 'º...' + g.max}º)`;
        }

        const sevIcon = g.maxSev === 2 ? '🚨' : (g.maxSev === 1 ? '⚠️' : '');
        let displayIcon = '';
        if (g.type === "Daylight Arrives") displayIcon = '☀️';
        else if (g.type === "Night Arrives") displayIcon = '🌙';
        else if (g.type.includes("Peak Temp")) displayIcon = '🌡️';
        else if (g.type.includes("Min Temp")) displayIcon = '🥶';
        else displayIcon = this._getHazardIcon(g.type);

        timelineHtml += `
          <div class="pulse-row" style="font-size: 12px; padding: 6px 10px; background: rgba(255,255,255,0.05); border-radius: 6px; border: 1px solid rgba(255,255,255,0.03); display: flex; align-items: center; gap: 10px; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); cursor: default;">
            <span style="font-size: 12px; flex: 0 0 16px; text-align: center;">${sevIcon}</span>
            <b class="time-jump-btn" onclick="globalJumpToForecastTime('${dInfo.date}')" style="font-family: monospace; opacity: 0.7; min-width: 130px; display: inline-block;" title="View in Detailed Forecast">${time}</b>
            <span style="font-size: ${TYPOGRAPHY.FONT_SIZES.LG}; flex: 0 0 24px; text-align: center;">${displayIcon}</span>
            <span style="color: ${g.color}; font-weight: 700;">${g.type || "Stable"}${tStr}</span>
          </div>`;
      });

      if (hazards.length === 0) {
        const msgColor = isOptimal ? score.color : 'inherit';
        const msgOpacity = isOptimal ? '0.8' : '0.4';
        const bg = isOptimal ? 'transparent' : 'rgba(255, 255, 255, 0.02)';
        const border = isOptimal ? 'none' : '1px solid rgba(255, 255, 255, 0.03)';
        const icon = isOptimal ? '✅' : '🌬️';

        timelineHtml += `<div class="pulse-row" style="font-size: 11px; color: ${msgColor}; opacity: ${msgOpacity}; padding: 10px; background: ${bg}; border: ${border}; border-radius: 8px; font-style: italic; display: flex; align-items: center; gap: 8px; transition: all 0.3s ease;">${icon} No significant hazards detected.</div>`;
      }
      timelineHtml += `</div>`;
    });

    // Add a new section for general (non-forecast) alerts
    const meaningfulGeneral = (generalAlerts || []).filter(a => a.severity === 2);
    if (meaningfulGeneral.length > 0) {
        timelineHtml += `
            <div style="margin-top: 20px; margin-bottom: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                    <span style="font-size: ${TYPOGRAPHY.FONT_SIZES.XS}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; letter-spacing: 1px; color: ${THEME.PALETTE.PURPLE_MAIN};">💡 GENERAL ALERTS</span>
                    <span style="font-size: 9px; opacity: 0.4; font-family: monospace;">SEVERE STATUS</span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 4px;">`;
        meaningfulGeneral.forEach(alert => {
            timelineHtml += `
                    <div class="pulse-row" style="font-size: 11px; padding: 6px 10px; background: rgba(255,255,255,0.03); border-radius: 6px; border: 1px solid rgba(255,255,255,0.03); display: flex; align-items: center; gap: 10px; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); cursor: default;">
                        <span style="font-size: 12px;">🚨</span>
                        <span style="color: ${alert.color}; font-weight: 700;">${alert.title}</span>
                    </div>`;
        });
        timelineHtml += `
                </div>
            </div>`;
    }

    return `
      <div style="margin-top:2px;">${timelineHtml}</div>
    `;
  },

  /**
   * Helper to convert "HH:MM" time string to minutes from midnight for sorting.
   * @param {string} timeStr - Time string in "HH:MM" format.
   * @returns {number} Minutes from midnight.
   */
  _parseTimeAsMinutes(timeStr) {
    if (!timeStr) return 0;
    const [hours, minutes] = timeStr.split(':').map(Number);
    return (hours * 60) + minutes;
  },

  _getHazardIcon(type) {
    const t = (type || "").toLowerCase();
    if (t.includes('rain')) return '🌧️';
    if (t.includes('wind') || t.includes('breezy')) return '💨';
    if (t.includes('heat') || t.includes('warm') || t.includes('hot')) return '🥵'; // Changed to hot emoji
    if (t.includes('freezing') || t.includes('chill') || t.includes('cold')) return '❄️';
    if (t.includes('storm') || t.includes('thunder')) return '⛈️';
    if (t.includes('fog') || t.includes('mist')) return '🌫️';
    if (t.includes('daylight')) return '☀️';
    if (t.includes('night')) return '🌙';
    if (t.includes('temp')) return '🌡️';
    return '⚠️';
  },

  renderVisibilityContent(data) {
    const isNightNotice = data.title === "NIGHT ADVENTURE" || data.title === "VISIBILITY NOTICE";
    const isVisibilityHazard = data.title === "VISIBILITY NOTICE" || data.detail.toLowerCase().includes('fog') || data.detail.toLowerCase().includes('mist'); 
    const isNightAdventure = data.title === "NIGHT ADVENTURE"; // This is a condition, not a hazard
    
    const titleColor = isVisibilityHazard ? '#f1c40f' : (isNightAdventure ? '#a29bfe' : '#a29bfe'); // Yellow for hazard, purple for night, blue for normal visibility
    const pulseClass = isVisibilityHazard ? 'vis-alert-pulse' : ''; // Only pulse for actual hazards

    const content = `
      <div class="visibility-insights-body" style="display: flex; flex-direction: column; gap: 10px;">
        <div style="display: flex; align-items: center; gap: 12px; padding-bottom: 4px;">
          <span style="font-size: 32px; filter: drop-shadow(0 0 8px ${titleColor}66);">${data.icon}</span>
          <div style="line-height: 1.2;">
            <b class="${pulseClass}" style="font-size: ${TYPOGRAPHY.FONT_SIZES.MD}; color: ${titleColor}; text-transform: uppercase;">${data.title}</b><br>
            <span style="font-size: 10px; opacity: 0.5; font-weight: 800; letter-spacing: 0.5px;"><span style="margin-right:4px;">🕯️</span>LIGHTING SPECS</span>
          </div>
        </div>
        <div class="pulse-row" style="font-size: 12px; line-height: 1.5; background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05); color: #fff; opacity: 0.9; transition: all 0.3s ease; cursor: default;">
          ${data.detail}
        </div>
      </div>`;
    return `
      <div class="insight-group visibility-group ${isVisibilityHazard ? 'has-mist' : ''}" style="margin-top: 15px; border-top: 1px solid rgba(255,255,255,0.05);">
        <h5 class="insight-section-header" style="font-size: ${TYPOGRAPHY.FONT_SIZES.XS}; font-weight: ${TYPOGRAPHY.FONT_WEIGHTS.BLACK}; color: ${THEME.PALETTE.PURPLE_SOFT}; text-transform: uppercase; letter-spacing: 1.2px; margin-bottom: 12px;">👁️ Visibility</h5>
        <div id="tactical-visibility-injection">${content}</div>
      </div>`;
  },


  renderGearPlanningContent(data) {
    const isStandardClothing = data.clothing === "Standard layers"; //
    let tacticsLine = ""; //

    if (isStandardClothing) {
      tacticsLine = `Standard gear recommended for ${data.clothingReason}.`; //
    } else {
      tacticsLine = `${data.clothing} layers recommended due to ${data.clothingReason}.`; //
    }

    if (data.advice && data.advice !== "No strategic adjustments.") {
      tacticsLine += ` Note: ${data.advice}`; //
    }

    let setupWarning = "";
    if (data.minTemp <= APP_CONSTANTS.SCORE_THRESHOLDS.THERMAL_CRITICAL_LOW) { //
      setupWarning = `<span style="color: #e74c3c; font-weight: bold;">⚠️ CRITICAL COLD: Risk of frostbite/hypothermia.</span> Ensure adequate insulation and monitor exposure.`; //
    } else if (data.minTemp < APP_CONSTANTS.SCORE_THRESHOLDS.THERMAL_ADVISORY_LOW) { //
      setupWarning = `<span style="color: #f1c40f; font-weight: bold;">❄️ COLD ADVISORY:</span> Prepare for chilly conditions.`; //
    }
    
    const content = `
      <div style="display: flex; flex-direction: column; gap: 10px; padding: 4px 0;">
        <div class="pulse-row" style="background: rgba(255,255,255,0.03); padding: 12px 15px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05); transition: all 0.3s ease; cursor: default;">
          <div style="color: var(--accent); font-size: 9px; font-weight: 900; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px;">⚡ ADVENTURE PROFILE</div>
          <div style="font-size: 13px; line-height: 1.4;">${tacticsLine}</div>
        </div>
        <div class="pulse-row" style="background: rgba(255,255,255,0.03); padding: 12px 15px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05); transition: all 0.3s ease; cursor: default;">
          <div style="color: ${THEME.PALETTE.BLUE_MAIN}; font-size: 9px; font-weight: 900; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px;">🎒 RECOMMENDED SETUP</div>
          <div style="font-size: 13px; line-height: 1.4;"><b>${data.gearRange}</b> gear setup <small style="opacity: 0.6;">(prepared for <b>${data.minTemp}º</b>)</small>${data.sleepTxt}</div>
          
          <div style="margin-top: 12px; display: flex; justify-content: flex-end;">
             <button onclick="globalSwitchMainTab('gear')" style="width: auto; margin: 0; padding: 6px 14px; font-size: 10px; background: rgba(52, 152, 219, 0.1); border: 1px solid rgba(52, 152, 219, 0.3); color: #3498db; border-radius: 6px; font-weight: 900; letter-spacing: 1px;">🎒 GO TO GEAR</button>
          </div>
        </div>
        ${setupWarning ? `<div class="pulse-row" style="margin-top: 4px; padding: 12px 15px; background: rgba(231, 76, 60, 0.1); border-left: 4px solid #e74c3c; border-radius: 6px; font-size: 12px; line-height: 1.4; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); cursor: default;">${setupWarning}</div>` : ''}
      </div>`;

    return `
      <div style="margin-top:5px;">${content}</div>
  
    `;
  },

  renderGearPlanningSummary(data) {
    const hasWarnings = data.advice && data.advice !== "No strategic adjustments.";
    const strategyColor = APP_CONSTANTS.GEAR_CATEGORIES['strategy'].color;
    const logisticsColor = APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color;
    const baseColor = APP_CONSTANTS.GEAR_CATEGORIES['base'].color;
    const nutritionColor = APP_CONSTANTS.GEAR_CATEGORIES['nutrition'].color;

    const tacticsLine = !hasWarnings
      ? `Trip profile: Standard layers.`
      : `Focusing on ${data.clothing} based on ${data.advice.replace('strategic', 'gear')}`;

    const warningIndicator = hasWarnings ? `<span style="color:${strategyColor}; margin-left: 6px; font-size: 14px;" title="Planning Alerts Active">⚠️</span>` : '';
    const overrideIndicator = data.logicOverridden ? `<span style="color:${baseColor}; margin-left: 6px; font-size: 14px;" title="Custom Settings Applied">⚙️</span>` : '';
    const openAttr = hasWarnings ? 'open' : '';

    const minimizedLabel = `<span style="opacity: 0.6; font-weight: 400; font-size: 0.85em; margin-left: 8px;"> ${data.gearRange} SETUP</span>`;
    const bgImg = "https://images.unsplash.com/photo-1526772662000-3f88f10405ff?auto=format&fit=crop&w=1200&q=80"; // Topo/Mountain background

    return `
      <details class="gear-logic-collapsible" ${openAttr} style="background-image: linear-gradient(${THEME.PALETTE.BLACK_DEEP}BF, ${THEME.PALETTE.BLACK_DEEP}E6), url('${bgImg}'); background-size: cover; background-position: center; border: 1px solid rgba(255,255,255,0.12); border-radius: 12px; overflow: hidden; margin-top: 15px; margin-bottom: 5px; box-shadow: 0 8px 32px rgba(0,0,0,0.4);">
        <summary style="list-style: none; cursor: pointer; padding: 12px; display: flex; align-items: center; justify-content: space-between; font-weight: 800; color: ${logisticsColor}; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; outline: none;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 18px; filter: drop-shadow(0 0 5px rgba(230, 126, 34, 0.4));">🛡️</span> PLANNING GUIDE ${minimizedLabel}${warningIndicator}${overrideIndicator}
          </div>          
        </summary>
        <div style="padding: 0 12px 12px 12px; display: flex; flex-direction: column; gap: 8px; font-size: 14px; line-height: 1.4; backdrop-filter: blur(4px);">
          <div style="background: rgba(255,255,255,0.03); padding: 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.05);">
            <div style="color: ${baseColor}; font-size: 10px; font-weight: 900; margin-bottom: 4px; text-transform: uppercase;">⚡ Planning</div>
            ${tacticsLine}
          </div>
          <div style="margin-top:4px; opacity:0.3; font-size:0.9em; text-align: center; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 8px;">
            Weights, nutrition, and hydration volumes are custom-calculated for this trip.
          </div>
        </div>
      </details>
    `;
  },

  renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {
    const compass = EnvironmentUtils.getCardinalDirection(windDeg);
    const lee = EnvironmentUtils.getLeeSideContext(windDeg);
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

    const navColor = APP_CONSTANTS.GEAR_CATEGORIES['navigation'].color;
    const medicalColor = APP_CONSTANTS.GEAR_CATEGORIES['medical'].color;
    const strategyColor = APP_CONSTANTS.GEAR_CATEGORIES['strategy'].color;
    const logisticsColor = APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color;
    const baseColor = APP_CONSTANTS.GEAR_CATEGORIES['base'].color;
    const nutritionColor = APP_CONSTANTS.GEAR_CATEGORIES['nutrition'].color;

    const terrainShieldHtml = windSpeed >= 15 ? `<div style="margin-top: 12px; padding-top: 12px; border-top: 1px dashed rgba(255,255,255,0.1); font-size: 14px; color: ${navColor};">🛡️ <b>Terrain Shield:</b> The <b>${lee.fullName} (${lee.compass})</b> side of a hill will provide the best protection from the ${windSpeed}km/h wind.</div>` : "";

    // Granular Moon Phase mapping
    const isFullMoon = EnvironmentUtils.isHighAmbientLight(moonPhase);
    const mE = EnvironmentUtils.getMoonEmoji(moonPhase);
    const mN = EnvironmentUtils.getMoonPhaseName(moonPhase);
    // Context-aware Moon Advice for Tooltip
    let mExplanation = `The moon rises at <b>${moonrise}</b> and sets at <b>${moonset}</b>. `;
    if (moonPhase <= 0.1 || moonPhase >= 0.9) mExplanation += `As a <b>${mN}</b>, it stays near the sun and will be effectively invisible tonight.`;
    else if (isFullMoon) mExplanation += `As a <b>Full Moon</b>, it will be bright and provide high ambient light throughout the entire night.`;
    else if (moonPhase < 0.5) mExplanation += `In this <b>Waxing</b> phase, it will be visible primarily in the evening sky before setting.`;
    else mExplanation += ` In this <b>Waning</b> phase, it rises very late or in the early morning hours.`;

    const moonLine = isOvernight ? `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="opacity:0.8;"><span style="font-size: 14px;">${mE}</span> <b>Moon:</b> ${mN}<br><span style="margin-left: 18px; opacity: 0.7;">${Math.round(moonPhase * 100)}% cycle • ⬆️${moonrise} ⬇️${moonset}</span></small><div class="custom-tooltip" style="width:200px;">${mExplanation}</div></div>` : "";

    const pollutionLine = (isOvernight && isFullMoon) ? `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${strategyColor};"><span style="font-size: 14px;">⚠️</span> <b>Light Pollution:</b><br><span style="margin-left: 18px;">High ambient light risk.</span></small><div class="custom-tooltip" style="width:200px;">Full moon ambient light reduces sleep quality. Seek topographical shade or use an eye mask/buff to maintain deep sleep.</div></div>` : "";
    
    // Shelter Advice Logic
    let sType = "Standard Tent (3-Season)";
    if (rain >= 40) sType = "Double-Wall Tent (Rain/Splash)"; // Heavy rain
    else if (windSpeed >= 30) sType = "Pyramid Tarp or Storm Tent (Stability)"; // High wind
    else if (temp >= 28) sType = "Net Tent or Mesh Inner (Max Airflow)"; // Hot
    else if (windSpeed >= 15 || temp < 10) sType = "Solid Inner Tent (Draft Protection)"; // Moderate wind or cold
    else if (temp >= 20 && windSpeed < 10) sType = "Bivy or Flat Tarp (Minimalist)";

    const isDynamic = sType !== "Standard Tent (3-Season)"; // Highlight if not standard
    const shelterLine = isOvernight ? `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="opacity:0.8;"><span style="font-size: 14px;">⛺</span> <b>Shelter:</b><br><span style="margin-left: 18px; color: ${isDynamic ? logisticsColor : 'inherit'}; font-weight: bold;">${sType}</span></small><div class="custom-tooltip" style="width:200px;">Shelter recommendation based on predicted precipitation and wind force.</div></div>` : "";

    // Ground Stakes Logic (based on wind speed)
    let stakes = windSpeed >= 30 ? "Heavy Duty / Groundhogs" : (windSpeed >= 15 ? "Y-Stakes / Aluminum" : "Ultralight Ti-Stakes");
    let stakeExp = windSpeed >= 30 ? "Critical wind force requires maximum surface area (HD Y-Stakes) to prevent the shelter from pulling out." : "Standard Ti-Stakes are sufficient for these low-wind conditions.";
    const stakeLine = isOvernight ? `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="opacity:0.8;"><span style="font-size: 14px;">📍</span> <b>Stakes:</b><br><span style="margin-left: 18px; color: ${windSpeed >= 15 ? logisticsColor : 'inherit'};">${stakes}</span></small><div class="custom-tooltip" style="width:200px;">${stakeExp}</div></div>` : "";

    // Environmental Advice (Specific Site selection)
    const isCondensationRisk = humidity >= 85 && temp < 10; // No change
    const isBugsSeason = month >= 3 && month <= 8 && temp > 10; // No change
    const isTickSeason = month >= 2 && month <= 9 && temp > 4; // No change
    const isHeatStress = temp >= 30; // No change
    const isColdExposure = temp <= 4; // No change
    const isStorm = windSpeed >= 40; // No change

    let envAdvice = "";
    if (isCondensationRisk) {
      envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${navColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px ${navColor});">🏔️</span> <b>Thermal Sink:</b><br><span style="margin-left: 18px;">Avoid valley bottoms.</span></small><div class="custom-tooltip" style="width:200px;">High humidity and cold air create sinks. Avoid riverbeds.</div></div>`;
    }
    if (isColdExposure && isOvernight) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${medicalColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px ${baseColor});"></span> <b>Extreme Cold:</b><br><span style="margin-left: 18px;">Invert water bottles.</span></small><div class="custom-tooltip" style="width:200px;">Invert bottles to prevent freezing at the cap.</div></div>`;
    if (windSpeed >= 30 && isOvernight) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${medicalColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px ${strategyColor});">💨</span> <b>High Wind:</b><br><span style="margin-left: 18px;">Secure with extra rocks.</span></small><div class="custom-tooltip" style="width:200px;">Use rocks to help your stakes in the wind.</div></div>`;
    if (rain >= 50 && isOvernight) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${medicalColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px ${baseColor});">🌧️</span> <b>Heavy Rain:</b><br><span style="margin-left: 18px;">Dig a trench.</span></small><div class="custom-tooltip" style="width:200px;">Divert water from pooling.</div></div>`;
    if (isBugsSeason) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${medicalColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px ${strategyColor});">🦟</span> <b>Bugs:</b><br><span style="margin-left: 18px;">Mosquito season active.</span></small><div class="custom-tooltip" style="width:200px;">Use mesh protection.</div></div>`;
    if (isTickSeason) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${medicalColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #f39c12);">🕷️</span> <b>Ticks:</b><br><span style="margin-left: 18px;">Tick activity detected.</span></small><div class="custom-tooltip" style="width:200px;">Check gear and body.</div></div>`;
    if (isHeatStress) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${medicalColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px ${medicalColor});">🥵</span> <b>Heat Stress:</b><br><span style="margin-left: 18px;">Pitch in deep shade.</span></small><div class="custom-tooltip" style="width:200px;">Seek deep shade for recovery.</div></div>`;
    if (humidity >= 90) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="opacity:0.8;"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px #ffffff);">🧶</span> <b>Tarp Tip:</b><br><span style="margin-left: 18px;">Add drip lines.</span></small><div class="custom-tooltip" style="width:200px;">Divert water runoff.</div></div>`;
    if (recentRain && isOvernight) envAdvice += `<div class="pulse-row has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="margin-bottom: 10px; padding: 10px; border-radius: 8px; border-bottom: 1px solid rgba(255,255,255,0.05); position:relative; cursor:help; transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);"><small style="color: ${strategyColor};"><span style="font-size: 14px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 8px ${baseColor});">💦</span> <b>Ground Saturation:</b><br><span style="margin-left: 18px;">Expect soft ground.</span></small><div class="custom-tooltip" style="width:200px;">Reduced stake power.</div></div>`;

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
        content = "⛺"; 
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
          style = `font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px ${strategyColor});`;
          tooltip = "<b>Bugs Hazard</b><br>Active season. Avoid high grass and water.";
          interactive = true;
        } else if (gridIdx === 13 && isCondensationRisk) {
          content = "🚫💧";
          style = `font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px ${medicalColor});`;
          tooltip = "<b>Terrain Hazard</b><br>Avoid riverbeds (cold air drainage sinks).";
          interactive = true;
        } else if (gridIdx === 1 && isCondensationRisk) {
          content = "💦";
          style = `font-size: 22px; filter: drop-shadow(0 0 5px #000) drop-shadow(0 0 10px ${baseColor});`;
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
          style = `color: ${windSpeed >= 15 ? navColor : medicalColor}; font-size: 20px; font-weight: 900; z-index: 5; animation: info-pulse 2s infinite;`;
          tooltip = `<b>Wind Inflow${windSpeed >= 15 ? ' & Shield Zone' : ''}</b><br>${windSpeed}km/h from ${compass}. ${windSpeed >= 15 ? 'Seek topographical protection in this direction to shield the shelter.' : ''}`;
        } else {
          style = isCardinal ? "color: rgba(255,255,255,0.8); font-weight: 900; font-size: 18px;" : "color: rgba(255,255,255,0.3); font-size: 14px;";
        }
        interactive = true;
      }

      if (!content) return `<div></div>`;

      // Determine horizontal alignment based on grid column to prevent cutoffs
      const column = gridIdx % 5;
      let alignClass = "";
      if (column === 0) alignClass = "tooltip-left";
      if (column === 4) alignClass = "tooltip-right";

      return `<div class="${interactive ? 'has-tooltip' : ''} ${alignClass}" ${interactive ? 'onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove(\'active\')"' : ''} ` +
             `style="display:flex; align-items:center; justify-content:center; position:relative; cursor:${interactive ? 'help' : 'default'}; ${style}">` +
               `${content}` +
               (interactive ? `<div class="custom-tooltip" style="min-width: 130px; font-size: 10px; line-height: 1.3; padding: 8px;">${tooltip}</div>` : "") +
             `</div>`;
    });

    // Tarp Orientation Tips based on compass direction
    const orientationTips = {
      'N': '📐 Set ridgeline N-S; keep the windward edge lower.',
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
    if (isStorm) gridClass = "rose-glow-storm"; // No change
    else if (isOvernight) gridClass = "rose-glow-night";

    const shieldArc = windSpeed >= 15 
      ? `, conic-gradient(from ${(windDeg - 22.5)}deg, transparent, rgba(162, 155, 254, 0.15) 22.5deg, rgba(162, 155, 254, 0.15) 45deg, transparent 67.5deg)`
      : "";
    // Use THEME.PALETTE.BLACK_DEEP for the radial gradient
    const gridBorderStyle = (isStorm ? "border: 2px solid #ff7675;" : "border: 1px solid rgba(255,255,255,0.05); box-shadow: inset 0 0 10px rgba(0,0,0,0.5);") +
                           ` background: radial-gradient(circle, transparent 60%, ${THEME.PALETTE.BLUE_MAIN}0D 61%, transparent 65%), ${shieldArc} radial-gradient(circle, ${THEME.PALETTE.BLACK_DEEP.replace('#050505', '#151515')} 0%, ${THEME.PALETTE.BLACK_DEEP} 100%);`;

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
        `<div class="has-tooltip" onclick="globalToggleCustomTooltip(event, this)" onmouseleave="this.classList.remove('active')" style="text-align: center; margin-top: 10px; font-size: 13px; font-weight: bold; color: rgba(255,255,255,0.6); text-transform: uppercase; letter-spacing: 0.5px; position: relative; cursor: help;">` +
          `${isOvernight ? 'Sunset Alignment' : 'Primary Wind'}: ${compass}` +
          `<div class="custom-tooltip" style="width: 220px; text-transform: none; font-weight: normal; letter-spacing: normal; z-index: 1000;">` +
            `<b>Primary Wind Vector:</b> This indicates the predicted wind direction${isOvernight ? ' around sunset' : ''}. Your strategy should account for this to manage wind resistance and cooling.` +
          `</div>` +
        `</div>` +
        `<div class="wind-rose-instrument ${gridClass}" style="${gridBorderStyle}">` +
          roseItems.join('') + 
        `</div>` +
        `<div style="background: rgba(52, 152, 219, 0.05); border: 1px solid rgba(52, 152, 219, 0.2); border-radius: 10px; padding: 16px; margin: 15px 0;">` +
          `<small style="display: block; color: var(--accent); margin-bottom: 8px; text-transform: uppercase; font-size: 13px; letter-spacing: 0.5px; font-weight: bold;">Adventure Advice</small>` +
          `<div style="font-size: ${TYPOGRAPHY.FONT_SIZES.LG}; line-height: 1.6; color: ${THEME.PALETTE.WHITE};">` +
            `💡 ${isOvernight ? `Around sunset, wind will be from the <b>${compass}</b> at <b>${windSpeed}km/h</b>. Set your shelter ⛺ with the back to the <b>${compass}</b> for the best stability. <br><br>${tarpTip}` : `Wind is from the <b>${compass}</b> at <b>${windSpeed}km/h</b>. Consider this when picking your path.`}${terrainShieldHtml}` +
          `</div>` +
        `</div>` +
        `<div style="margin-top: 25px;">` +
            `<div style="font-size: 12px; color: rgba(255,255,255,0.4); text-transform: uppercase; font-weight: 800; margin-bottom: 12px; letter-spacing: 1px;">Planning Details</div>` +
          `<div class="env-details-container" style="background: rgba(255, 255, 255, 0.02); border: 1px solid rgba(255, 255, 255, 0.05); border-radius: 12px; padding: 16px; overflow: visible;">` +
            `${moonLine}${shelterLine}${stakeLine}${pollutionLine}${envAdvice}` +
          `</div>` +
        `</div>`;
      
    return stormStyles + 
           `<div class="env-tactics-bg" style="margin-top:10px;">${content}</div>` +
           `<div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">` +
             `📍 Environmental tips and gear alignment.` +
           `</div>`;
  },

  renderEssentialsContent(essentialsList) {
    if (!essentialsList || essentialsList.length === 0) return "";
    // Optimized to use the standardized packable item renderer for consistent UI/UX including category-colored vertical lines
    const items = essentialsList.slice(0, 8).map(i => {
      const isPacked = false; // Initial state for briefing view, sync happens via client-side logic.
      return this.renderPackableItem(i.name, isPacked, i.weight, "", i.categoryType || "base", !!i.isConsumable, !!i.isWorn, !!i.isRecommended, "", null, "", "", "", "trip-essentials-list");
    }).join('');
    return `
      <div id="trip-essentials-list" style="margin-top:8px;">${items}</div>
      <div style="margin-top:12px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 6px;">
        📍 Primary equipment and essentials for this trip.
      </div>
    `;
  },

  renderEnvironmentalTrendsContent(tempGraph, rainGraph, windGraph, summaries = {}, isStormAlert = false) { // Add isStormAlert
    const tSum = summaries.temp ? `<small style="display:block; opacity:0.6; font-size:8px; margin-top:2px;">${Math.round(summaries.temp.max)}° / ${Math.round(summaries.temp.min)}°</small>` : "";
    const rSum = summaries.rain !== undefined ? `<small style="display:block; opacity:0.6; font-size:8px; margin-top:2px;">${Math.round(summaries.rain)}% PEAK</small>` : "";
    const wSum = summaries.wind !== undefined ? `<small style="display:block; opacity:0.6; font-size:8px; margin-top:2px;">${Math.round(summaries.wind)} km/h</small>` : "";
    // Use THEME.SEMANTIC.BORDER_LIGHT for button backgrounds
    const stormClass = isStormAlert ? 'storm-alert' : ''; // New: Add storm-alert class
    // Use THEME.SEMANTIC.BORDER_LIGHT for button backgrounds
    return `
      <div class="trends-widget ${stormClass}" style="margin-top: 8px;">
        <div class="trends-nav" style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; margin-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.05); padding-bottom: 10px;">
          <button class="trend-btn active" onclick="globalSwitchTrendTab(this, 'temp')" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #fff; padding: 8px 4px; border-radius: 12px; font-size: 10px; cursor: pointer; transition: all 0.2s; font-weight: 800;">🌡️ TEMP ${tSum}</button>
          <button class="trend-btn" onclick="globalSwitchTrendTab(this, 'rain')" style="background: transparent; border: 1px solid rgba(255,255,255,0.1); color: #888; padding: 8px 4px; border-radius: 12px; font-size: 10px; cursor: pointer; transition: all 0.2s; font-weight: 800;">🌧️ RAIN ${rSum}</button>
          <button class="trend-btn" onclick="globalSwitchTrendTab(this, 'wind')" style="background: transparent; border: 1px solid rgba(255,255,255,0.1); color: #888; padding: 8px 4px; border-radius: 12px; font-size: 10px; cursor: pointer; transition: all 0.2s; font-weight: 800;">💨 WIND ${wSum}</button>
        </div>
        <div class="trends-display">
          <div id="trend-tab-temp" class="trend-pane active">
            ${tempGraph ? `<div class="graph-clickable-wrapper" data-graph-type="temperature" onclick="globalToggleIndividualGraphFullScreen(event, 'temperature')">${tempGraph}</div>` : '<div style="opacity:0.3; text-align:center; padding: 20px;">Data Unavailable</div>'}
          </div>
          <div id="trend-tab-rain" class="trend-pane" style="display: none;">
            ${rainGraph ? `<div class="graph-clickable-wrapper" data-graph-type="rain" onclick="globalToggleIndividualGraphFullScreen(event, 'rain')">${rainGraph}</div>` : '<div style="opacity:0.3; text-align:center; padding: 20px;">Data Unavailable</div>'}
          </div>
          <div id="trend-tab-wind" class="trend-pane" style="display: none;">
            ${windGraph ? `<div class="graph-clickable-wrapper" data-graph-type="wind" onclick="globalToggleIndividualGraphFullScreen(event, 'wind')">${windGraph}</div>` : '<div style="opacity:0.3; text-align:center; padding: 20px;">Data Unavailable</div>'}
          </div>
        </div>
      </div>
      <div style="margin-top: 5px; text-align: center;">
        <small style="font-size: 9px; opacity: 0.4; letter-spacing: 1.5px; font-weight: 800;">🔍 TAP GRAPH TO INSPECT DATA</small>
      </div>
      <div style="margin-top:10px; font-size: 10px; opacity: 0.4; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
        📍 Meteorological trends for your adventure window.
      </div>
    `;
  },

  renderCelestialOutlookContent(primaryEvent, skyTimelineHtml, coords) {
    let eventHtml = "";
    if (primaryEvent) {
      const eventIcon = EnvironmentUtils.getEventIcon(primaryEvent.type);
      const eDate = (primaryEvent.date instanceof Date) ? primaryEvent.date : new Date(primaryEvent.date);
      const dateStr = eDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

      const hasTime = eDate.getHours() !== 0 || eDate.getMinutes() !== 0;
      const timeStr = hasTime ? ' @ ' + eDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '';

      const iso = eDate.toISOString();
      const skyUrl = coords ? `https://theskylive.com/planetarium?lat=${coords.lat}&lon=${coords.lon}&date=${iso.slice(0, 10)}&time=${iso.slice(11, 16)}` : null;
      const escapedName = primaryEvent.name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
      const calBtn = `<span class="sky-calendar-link" style="cursor:pointer; margin-left:4px; opacity:0.6; transition:all 0.2s; font-size:12px;" onclick="globalExecuteCalendarAdd(this, '${escapedName}', '${iso}')" title="Add to Google Calendar">📅</span>`;

      // Determine event colors to match SkyTimeline style
      const colorMap = {
        'meteor': { color: '#f1c40f', glow: 'rgba(241, 196, 15, 0.4)' },
        'eclipse': { color: '#ff7675', glow: 'rgba(255, 118, 117, 0.4)' },
        'neo': { color: '#a29bfe', glow: 'rgba(162, 155, 254, 0.4)' },
        'planet': { color: '#3498db', glow: 'rgba(52, 152, 219, 0.4)' },
        'moon': { color: '#a29bfe', glow: 'rgba(162, 155, 254, 0.4)' }
      };
      const typeCfg = colorMap[primaryEvent.type] || { color: 'inherit', glow: 'transparent' };
      const colorStyle = typeCfg.color !== 'inherit' ? ` style="color: ${typeCfg.color}; font-weight: 800; text-shadow: 0 0 8px ${typeCfg.glow};"` : "";

      eventHtml = `
        <div class="gear-grid" style="display: table; width: 100%; margin-bottom: 10px;">
          <div class="gear-row" style="display: table-row;">
            <div class="gear-cell" style="display: table-cell; padding: 3px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); width: 120px; font-size: 10px;">${dateStr}${timeStr}${calBtn}</div>
            <div class="gear-cell" style="display: table-cell; padding: 2px 5px; border-bottom: 1px solid rgba(255,255,255,0.05); display: flex; align-items: center; font-size: 12px;">
              <span${colorStyle}><b>Event:</b> ${eventIcon} ${primaryEvent.name}</span>
              ${skyUrl ? `<a href="${skyUrl}" target="_blank" style="text-decoration: none; font-size: 14px; margin-left: 10px;" title="View Interactive Sky Map">🔭</a>` : ''}
            </div>
          </div>
        </div>`;
    }
    const interactionScript = (typeof SkyTimelineUI !== 'undefined' && SkyTimelineUI._getGlobalHandlersScript) ? SkyTimelineUI._getGlobalHandlersScript() : "";
    return `
      ${eventHtml}
      <div style="background: #000; border-radius: 8px; padding: 10px; overflow: hidden; position: relative;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;">
          <div style="font-size: 7px; color: #666; text-transform: uppercase; letter-spacing: 0.5px;">Mission Sky Awareness Timeline</div>
          <div onclick="window.toggleSkyTimelineFullScreen()" style="cursor: pointer; font-size: 14px; opacity: 0.7;" title="Expand to Full Screen View">⛶</div>
        </div>
        ${skyTimelineHtml}
      </div>
      ${interactionScript}
    `;
  },

  renderForecastContent(days, isNight = false) {
    if (!days || days.length === 0) return "";
    
    const rows = days.map((day, idx) => {
      if (!day || !day.peak) return "";
      
      const isNow = idx === 0;
      const highVal = Math.round(parseFloat(day.peak?.temp || 0));
      const lowVal = Math.round(parseFloat(day.cold?.temp || highVal));
      const condition = day.peak?.condition || "Clear";

      const fSum = day.forecastSummary || {};

      // Generate icon content server-side
      const iconHtml = globalRenderWeatherIconForPlan(condition, isNow && isNight, '24px', day.peak.temp, '', false, fSum.animationClass || "");
      const tooltipContentHtml = globalWeatherTooltip(day, fSum);

      let conditionStyle = this._getWeatherMetricStyle(highVal, 'temp');

      let fontWeight = TYPOGRAPHY.FONT_WEIGHTS.BOLD;
      let alertLabel = '';

      if (fSum.hasHazard) {
        fontWeight = 800;
        alertLabel = fSum.isCritical ? 'CRITICAL' : (fSum.isAdvisory ? 'WARNING' : '');
        // Centralization: Prioritize the hazard color over the temperature color
        conditionStyle = `color: ${fSum.color}; font-weight: 900;`;
      }
      const alertBadgeHtml = fSum.hasHazard ? `<span title="${alertLabel} ALERT" class="alert-label-badge ${fSum.alertClass} ${fSum.animationClass}" style="background: ${fSum.color}; color: #fff; font-size: 8px; padding: 1px 5px; border-radius: 3px; margin-left: 8px; vertical-align: middle; font-weight: 900; letter-spacing: 0.5px;">${alertLabel}</span>` : '';

      const rowStyle = isNow 
        ? `border: 1px solid ${THEME.PALETTE.GREEN}66; background: ${THEME.PALETTE.GREEN}14; border-radius: 12px; margin-bottom: 8px; box-shadow: 0 4px 15px rgba(0,0,0,0.2);` 
        : 'border-bottom: 1px solid rgba(255,255,255,0.08);';

      return ` 
      <div class="forecast-row has-tooltip ${isNow ? 'is-now' : ''}" 
           data-date="${day.dateLabel}" 
           onpointerdown="this.style.transform='scale(0.98) translateX(4px)'" onpointerup="this.style.transform=''"
           onmouseenter="this.classList.add('active'); this.closest('.forecast-list').classList.add('active');"
           onmouseleave="this.classList.remove('active'); this.closest('.forecast-list').classList.remove('active');"
           data-sr="${day.sunrise}" data-ss="${day.sunset}" data-srr="${day.sunriseRaw}" data-ssr="${day.sunsetRaw}" class="${fSum.alertClass} ${fSum.animationClass}"
           style="display: flex; align-items: center; padding: 12px 10px; font-size: 16px; position: relative; transition: all 0.2s ease; cursor: pointer; ${rowStyle}">
        ${day.badgeLabel ? `<div style="position: absolute; top: -10px; left: 12px; background: #2ecc71; color: #fff; font-size: 8px; font-weight: 900; padding: 2px 6px; border-radius: 4px; z-index: 5; letter-spacing: 1px; box-shadow: 0 2px 5px rgba(0,0,0,0.3);">${day.badgeLabel}</div>` : ''}
        <div class="custom-tooltip" style="width: 230px; text-transform: none; font-weight: normal; letter-spacing: normal; bottom: 115%; background: #0b1021; border: 1px solid rgba(255,255,255,0.2); padding: 12px; border-radius: 12px; z-index: 2000; box-shadow: 0 10px 40px rgba(0,0,0,0.8); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); pointer-events: none;">${tooltipContentHtml}</div>
        <div style="flex: 0 0 50px;"><b>${day.weekday}</b></div>
        <div style="flex: 0 0 70px; color: #bbb; font-size: 14px;">${day.dateLabel}</div>
        <div style="flex: 0 0 45px; text-align: right; position: relative;">
          ${iconHtml}
        </div>
        <div style="flex: 0 0 110px; margin-left: 10px;">
          <b style="font-weight: 800;">${this.renderWeatherMetric(highVal, 'temp', { suffix: '°' })}</b> <span style="opacity: 0.3;">/</span> <b style="font-weight: 800;">${this.renderWeatherMetric(lowVal, 'temp', { suffix: '°C' })}</b>
        </div>
        <div style="flex: 1; opacity: 0.9; line-height: 1.3;">
          <div style="font-weight: 700; font-size: 15px; ${conditionStyle}">${fSum.hasHazard ? fSum.icon + ' ' : ''}${condition}${alertBadgeHtml}</div>
          <div style="font-size: 12px; opacity: 0.5; margin-top: 2px; font-family: monospace;">
            ${this.renderWeatherMetric(parseInt(day.peak?.wind || 0), 'wind', { label: '💨 ', suffix: 'km/h' })} <span style="margin: 0 2px; opacity: 0.2;">|</span> 
            ${this.renderWeatherMetric(parseInt(day.peak?.rain || 0), 'rain', { label: '🌧️ ', suffix: '%' })}
          </div>
        </div>
      </div>`
    }).join('');

    const updateScript = `
    <script>
      window.globalUpdateBriefingAstronomy = function(el) {
        const sr = el.dataset.sr;
        const ss = el.dataset.ss;
        const srr = parseInt(el.dataset.srr);
        const ssr = parseInt(el.dataset.ssr);
        const ribbon = document.getElementById('briefing-solar-ribbon');
        if (!ribbon) return;

        const now = Math.floor(Date.now() / 1000);
        const sunColor = '#f1c40f';
        const nightColor = '#a29bfe';
        
        let isDay = now >= srr && now < ssr;
        let label = isDay ? '☀️ Daylight' : '🌙 Night Ops';
        let accentColor = isDay ? sunColor : nightColor;
        let pct = 100;
        let remainingText = "0h 0m";

        if (now < srr) {
          label = '☀️ Total Daylight';
          accentColor = sunColor;
          pct = 0;
          const diff = ssr - srr;
          remainingText = Math.floor(diff / 3600) + 'h ' + Math.floor((diff % 3600) / 60) + 'm';
        } else if (isDay) {
          const total = ssr - srr;
          const elapsed = now - srr;
          pct = Math.round((elapsed / total) * 100);
          const diff = ssr - now;
          remainingText = Math.floor(diff / 3600) + 'h ' + Math.floor((diff % 3600) / 60) + 'm';
        }

        const labelEl = ribbon.querySelector('.solar-label');
        const timesEl = ribbon.querySelector('.solar-times');
        const barEl = ribbon.querySelector('.solar-bar-inner');
        
        if (labelEl) labelEl.innerHTML = label + ' Remaining: <b style="color: ' + accentColor + '; margin-left: 4px;">' + remainingText + '</b>';
        if (timesEl) timesEl.innerHTML = '🌄 ' + sr + ' &nbsp;&nbsp; 🌇 ' + ss;
        if (barEl) {
          barEl.style.width = pct + '%';
          barEl.style.background = (isDay || now < srr) ? sunColor : '#333';
        }
      };
    </script>`;

    return updateScript + `
      <div class="forecast-list" style="display: flex; flex-direction: column; gap: 2px;">
        ${rows}
      </div>
      <style>
        .forecast-row:hover, .forecast-row.active { 
          background: rgba(255,255,255,0.08) !important; 
          transform: translateX(4px);
          z-index: 1000 !important;
          box-shadow: 0 4px 15px rgba(0,0,0,0.3);
        }
        .forecast-row.is-now:hover, .forecast-row.is-now.active { 
          background: rgba(46, 204, 113, 0.12) !important; 
        }
        .forecast-list.active {
          z-index: 1000 !important; /* Elevate the entire forecast list when a tooltip inside is active */
        }
        /* Special effect for critical advice rows */
        .critical-advice-row {
          border-left: 4px solid ${THEME.SEMANTIC.CRITICAL} !important;
          background: rgba(170, 79, 79, 0.25) !important;
          box-shadow: 0 0 15px rgba(255, 118, 117, 0.3) !important;          
        }
        .critical-advice-row div:last-child { /* Targets the text content div */
          font-weight: bold !important;
          font-size: 14px !important;
        }
        @keyframes critical-pulse {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.01); opacity: 0.9; }
        }
        /* New styles for critical/advisory alerts */
        .alert-critical {
          border-color: ${THEME.SEMANTIC.CRITICAL} !important;
          background: ${THEME.SEMANTIC.CRITICAL}1A !important;
        }
        .alert-advisory {
          border-color: ${THEME.SEMANTIC.CAUTION} !important;
          background: ${THEME.SEMANTIC.CAUTION}1A !important;
        }
        .alert-pulse-animation {
          animation: alert-pulse-animation 2s infinite ease-in-out;
        }
        .alert-blink-animation {
          animation: alert-blink-animation 1s infinite step-end;
        }
        @keyframes alert-pulse-animation {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.02); opacity: 0.8; }
        }
        @keyframes alert-blink-animation {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        .alert-label-badge.alert-critical { background: ${THEME.SEMANTIC.CRITICAL} !important; }
        .alert-label-badge.alert-advisory { background: ${THEME.SEMANTIC.CAUTION} !important; }
        @keyframes jump-highlight-pulse {
          0% { background: rgba(52, 152, 219, 0); }
          50% { background: rgba(52, 152, 219, 0.3); border-color: #3498db; }
          100% { background: rgba(52, 152, 219, 0); }
        }
        .active-jump-highlight {
          animation: jump-highlight-pulse 2s infinite ease-in-out;
          border-top: 1px solid #3498db !important;
          border-bottom: 1px solid #3498db !important;
          z-index: 101;
        }
      </style>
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
                <div style="display: table-cell; padding: 2px 5px; border-bottom: 1px solid rgba(0,0,0,0.03);">${item.name} ${item.isWorn ? `<span style="color:${APP_CONSTANTS.COLORS.TEXT_MUTE}; font-size:8px;">(Worn)</span>` : ''}</div>
                <div style="display: table-cell; width: 60px; text-align: right; font-family: monospace; color: ${APP_CONSTANTS.COLORS.TEXT_MUTE}; padding: 2px 5px; border-bottom: 1px solid rgba(0,0,0,0.03);">${item.weight.toFixed(3)}kg</div>
              </div>
            `).join('')}
          </div>
        </div>`;
    }).join('');
  },

  renderNutritionSummary(nutrition, weight, ulTarget, breakdown = null) {
    const mute = APP_CONSTANTS.COLORS.TEXT_MUTE;
    const userCount = nutrition?.userCount || 1;
    const petCount = nutrition?.petCount || 0;

    const perLabel = userCount > 1 ? " <small style='opacity:0.6;'>(per person)</small>" : "";
    const groupLabel = userCount > 1 ? " <small style='opacity:0.6;'>(group total)</small>" : "";

    let distributionBar = "";
    if (breakdown && breakdown.total > 0) {
      const basePct = (breakdown.base / breakdown.total) * 100;
      const consPct = (breakdown.cons / breakdown.total) * 100;
      const wornPct = (breakdown.worn / breakdown.total) * 100;
      distributionBar = `
        <div style="margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.05);">
           <div style="display: flex; height: 6px; border-radius: 3px; overflow: hidden; background: rgba(255,255,255,0.05); margin-bottom: 6px;">
              <div style="width: ${basePct}%; background: ${THEME.PALETTE.BLUE_MAIN};" title="Base Gear: ${breakdown.base.toFixed(2)}kg"></div>
              <div style="width: ${consPct}%; background: ${THEME.PALETTE.ORANGE};" title="Consumables: ${breakdown.cons.toFixed(2)}kg"></div>
              <div style="width: ${wornPct}%; background: ${THEME.PALETTE.GRAY_SOFT};" title="Worn Weight: ${breakdown.worn.toFixed(2)}kg"></div>
           </div>
           <div style="display: flex; justify-content: space-between; font-size: 8px; font-weight: 800; color: #777; text-transform: uppercase;">
              <span>Base Gear</span><span>Food/Water</span><span>Worn</span>
           </div>
        </div>`;
    }

    return `
      <div style="display: table; width: 100%; border-collapse: collapse;">
        <div style="display: table-row;">
          <div style="display: table-cell; width: 50%; padding: 5px; border-bottom: 1px solid #f0f0f0;">
            <div style="font-weight: bold; color: ${mute}; font-size: 8px; text-transform: uppercase;">Pack Weight</div>
            <div style="color: #333;"><b>${weight} kg</b> (Target: ${ulTarget}kg)</div>
          </div>
          <div style="display: table-cell; width: 50%; padding: 5px; border-bottom: 1px solid #f0f0f0;">
            <div style="font-weight: bold; color: ${mute}; font-size: 8px; text-transform: uppercase;">Planning Essentials</div>
            <div style="color: #333;">${nutrition?.totalWater?.toFixed(1)}L Water &bull; ${nutrition?.totalCals?.toLocaleString()} kcal${groupLabel}</div>
          </div>
        </div>
        <div style="display: table-row;">
          <div style="display: table-cell; width: 50%; padding: 5px;">
            <div style="font-weight: bold; color: ${mute}; font-size: 8px; text-transform: uppercase;">Usage Rates</div>
            <div style="color: #333;">${nutrition?.hWaterRate?.toFixed(2)}L/hr${perLabel}</div>
            ${petCount > 0 ? `<div style="color: #333; font-size: 9px; opacity: 0.7;">${nutrition?.dWaterRate?.toFixed(2)}L/hr (per pet)</div>` : ''}
          </div>
          <div style="display: table-cell; width: 50%; padding: 5px;">
            <div style="font-weight: bold; color: ${mute}; font-size: 8px; text-transform: uppercase;">Energy Burn</div>
            <div style="color: #333;">${nutrition?.hCalsRate} kcal/hr${perLabel}</div>
            ${petCount > 0 ? `<div style="color: #333; font-size: 9px; opacity: 0.7;">${nutrition?.dCalsRate} kcal/hr (per pet)</div>` : ''}
          </div>
        </div>
      </div>
      ${distributionBar}`;
  },

  /**
   * Renders a quick overview of nutrition and hydration for the Insight Card.
   * @param {Object} nutritionMeta - The calculated nutrition metadata.
   * @param {boolean} dogComing - Whether a dog is accompanying the trip.
   * @param {Array} adviceList - Relevant tactical advice items from the Advice Engine.
   * @returns {string} HTML string for the nutrition overview.
   */
  renderNutritionOverview(nutritionMeta, dogComing, adviceList = []) {
    if (!nutritionMeta) return "";

    const m = nutritionMeta;
    const nutColor = this.getCategoryColor('nutrition');
    const energyColor = THEME.PALETTE.GOLD;

    let html = `<div style="display: flex; flex-direction: column; gap: 10px;">`;


    if (adviceList.length > 0) {
      html += `<div style="margin-top: 4px;">`;
      adviceList.forEach(a => {
        html += `<div class="pulse-row" style="background: rgba(46, 204, 113, 0.05); padding: 10px; border-radius: 8px; border: 1px solid rgba(46, 204, 113, 0.1); margin-bottom: 8px; font-size: 12px; line-height: 1.4; color: #eee; cursor: default;">
                   <b style="color: ${nutColor}; font-size: 8px; display: block; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.5px;">💡 Tactical Intel</b>
                   ${a.text}
                 </div>`;
      });
      html += `</div>`;
    }

    // Use centralized summary text from NutritionService
    if (m.summaryText) {
      html += `<div style="font-size: 13px; line-height: 1.5; color: #eee; margin-top: 4px; padding: 0 4px;">${m.summaryText}</div>`;
    }

    html += `</div>`;
    return html;
  },

  renderJournalReflections(j) {
    const fmt = (val) => val ? (val.charAt(0).toUpperCase() + val.slice(1)) : 'N/A';
    const mute = APP_CONSTANTS.COLORS.TEXT_MUTE;
    const rows = [
      { l: "Vibe", v: fmt(j.trip) }, { l: "Thermal", v: fmt(j.comfort) }, { l: "Forecast", v: fmt(j.fcst) },
      { l: "Gear", v: fmt(j.gearRating) }, { l: "Terrain", v: fmt(j.terrainRating) }, { l: "Nav", v: fmt(j.navigationRating) }
    ];
    return `
      <div style="display: table; width: 100%; border-collapse: collapse;">
        ${rows.map(r => `
          <div style="display: table-row;">
            <div style="display: table-cell; padding: 4px 0; border-bottom: 1px solid #f9f9f9; font-weight: bold; color: ${mute}; font-size: 8px; text-transform: uppercase;">${r.l}</div>
            <div style="display: table-cell; padding: 4px 0; border-bottom: 1px solid #f9f9f9; text-align: right; color: #333; font-weight: 600;">${r.v}</div>
          </div>`).join('')}
      </div>`;
  },

  renderExtrasContent(clothingExtra, dogExtra, packedItems = [], totalList = []) {
    const hasC = clothingExtra && clothingExtra !== "-";
    const hasD = dogExtra && dogExtra !== "-";
    if (!hasC && !hasD) return `<div style="opacity: 0.5; font-style: italic; font-size: 12px; padding: 10px 0;">No additional gear required for these conditions.</div>`;

    const parseAndRender = (str, label, color) => {
      if (!str || str === "-") return "";
      const parts = str.split(" + ");
      const rendered = parts.map(p => {
        const cleanName = p.replace(/<[^>]*>?/gm, '').trim();
        const norm = CommonUtils.normalizeGearName(cleanName);
        const itemInList = (totalList || []).find(it => CommonUtils.normalizeGearName(it.name) === norm);
        const weight = itemInList ? (itemInList.weight || 0) : 0;
        const isPacked = (packedItems || []).includes(cleanName) || (packedItems || []).includes(norm); // No change here
        
        return this.renderPackableItem(cleanName, isPacked, weight, "", "other", false, false, true, "", null, "", "", "", "briefing-extras-list");
      }).join('<span style="margin: 0 4px; opacity: 0.4;">,</span>');
      return `<div><small style="color: ${color}; font-weight: 800; font-size: 10px; text-transform: uppercase;">${label}</small>${rendered}</div>`;
    };

    let html = `<div id="briefing-extras-list" style="display: flex; flex-direction: column; gap: 10px; margin-top: 8px;">`;
    if (hasC) html += parseAndRender(clothingExtra, "👕 Human Extras", "var(--accent)");
    if (hasD) html += parseAndRender(dogExtra, "🐶 Canine Extras", "#9b59b6");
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


  /**
   * Renders a quick-overview chip for Recently Used Locations.
   */
  renderRecentLocationChip(loc) {
    const deleteOnclick = `globalDeleteRecentLocation(event, ${JSON.stringify(loc.name).replace(/"/g, '&quot;')})`;
    return ` 
      <div class="recent-loc-chip has-tooltip" onclick="globalSelectLocation(${JSON.stringify(loc.name)}, ${loc.lat}, ${loc.lon})" onmouseleave="this.classList.remove('active')"
           style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 20px; padding: 6px 14px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; transition: all 0.2s; margin-right: 8px; margin-bottom: 8px;">
        <span style="font-size: 12px;">🕒</span>
        <span style="font-size: 11px; font-weight: bold; color: #eee;">${loc.name}</span>
        <span class="delete-recent-btn" onclick="${deleteOnclick}" title="Remove from history" 
              style="margin-left: 2px; font-size: 14px; opacity: 0.3; transition: all 0.2s; padding: 0 4px;">&times;</span>
        <div class="custom-tooltip" style="width: 200px; bottom: 130%; top: auto; z-index: 1000; text-transform: none; font-weight: normal; letter-spacing: normal;">
          <div style="font-weight: 800; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 4px; margin-bottom: 6px; color: var(--accent);">${loc.name}</div>
          <div style="font-family: monospace; font-size: 10px; opacity: 0.6; margin-bottom: 6px;">
            LAT: ${(typeof loc.lat === 'number') ? loc.lat.toFixed(4) : "N/A"} • LON: ${(typeof loc.lon === 'number') ? loc.lon.toFixed(4) : "N/A"}
          </div>
          <div style="font-size: 10px; line-height: 1.4;">
            Last used: ${new Date(loc.lastUsed).toLocaleDateString()}<br>
            ${loc.distanceLabel || "Coordinates cached"}
          </div>
          <div style="margin-top: 6px; padding-top: 4px; border-top: 1px solid rgba(255,255,255,0.1); font-size: 9px; opacity: 0.7;">
            Click to auto-populate destination.
          </div>
        </div>
      </div>
      <style>
        .recent-loc-chip:hover { background: rgba(52, 152, 219, 0.15); border-color: var(--accent); transform: translateY(-1px); }
        .delete-recent-btn:hover { opacity: 1 !important; color: #ff7675 !important; transform: scale(1.2); }
      </style>
    `;
  },

  /**
   * Renders a high-end location card for the bucket list and discovery.
   */
  renderLocationCard(loc, isDiscovery = false, isSelectionDisabled = false) {
    const navColor = APP_CONSTANTS.GEAR_CATEGORIES['navigation'].color;
    const isFav = loc.isFavorite;
    const escapedName = loc.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
    const distBadge = loc.distance ? `<div class="loc-card-badge">📍 ${loc.distance.toFixed(1)} km</div>` : '';
    const selectAction = !isSelectionDisabled ? `<button class="loc-card-btn-primary" onclick="globalSelectLocation('${escapedName}', ${loc.lat}, ${loc.lon})">Start Adventure 🏔️</button>` : '';
    const favIcon = isFav ? '⭐' : '☆';
    const favColor = isFav ? APP_CONSTANTS.COLORS.HIGHLIGHT_GOLD : 'rgba(255,255,255,0.4)';
    const wikiBtn = loc.wiki ? `<a href="${loc.wiki}" target="_blank" class="loc-card-action-icon" title="Open Wiki">🌐</a>` : '';
    const bgImg = loc.img || "https://images.unsplash.com/photo-1573339607881-208e75e4b267?auto=format&fit=crop&w=1200&q=80";

    return `
      <div class="loc-modern-card dashboard-card-animate" data-name="${loc.name}">
        <div class="loc-card-visual" style="background-image: url('${bgImg}'); cursor: pointer; transition: filter 0.2s;" onclick="window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent('${escapedName}'), '_blank')" title="View photos on Google Images">
          <div class="loc-card-scrim"></div>
          ${distBadge}
          <div class="loc-card-fav" onclick="event.stopPropagation(); globalToggleFavoriteMarker('${escapedName}', ${!isFav})" style="color: ${favColor}">${favIcon}</div>
        </div>
        <div class="loc-card-body">
          <div class="loc-card-info"><h4 class="loc-card-name">${loc.name}</h4><p class="loc-card-desc">${loc.details || 'Regional destination data synchronized.'}</p></div>
          <div class="loc-card-footer"><div class="loc-card-meta-actions">${wikiBtn}</div>${selectAction}</div>
        </div>
      </div>`;
  },

  renderLocationTabs() {
    return `
      <div class="loc-tabs">
        <button class="loc-tab active" onclick="globalSwitchLocTab(this, 'saved')">⭐ My Favorites</button>
        <button class="loc-tab" onclick="globalSwitchLocTab(this, 'discovery')">🛰️ Explore Nearby</button>
      </div>`;
  },

  getLocationDialogStyles() {
    const navColor = APP_CONSTANTS.GEAR_CATEGORIES['navigation'].color;
    return `
      <style>
        .loc-tabs { display: flex; gap: 8px; margin-bottom: 20px; background: ${THEME.SEMANTIC.BORDER_LIGHT.replace('0.05', '0.03')}; padding: 4px; border-radius: 12px; border: 1px solid ${THEME.SEMANTIC.BORDER_LIGHT}; font-size: ${TYPOGRAPHY.FONT_SIZES.SM}; }
        .loc-tab { flex: 1; padding: 12px; border: none; background: transparent; color: #777; font-weight: 800; cursor: pointer; border-radius: 8px; transition: 0.3s; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }
        .loc-tab.active { background: ${navColor}; color: #fff; box-shadow: 0 4px 15px rgba(52, 152, 219, 0.3); }
        .loc-modern-card { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; overflow: hidden; display: flex; transition: 0.3s; height: 130px; margin-bottom: 12px; }
        .loc-modern-card:hover { transform: translateY(-2px); border-color: ${navColor}; background: rgba(255,255,255,0.06); }
        .loc-card-visual { width: 130px; background-size: cover; background-position: center; position: relative; }
        .loc-card-visual:hover { filter: brightness(1.1); }
        .loc-card-scrim { position: absolute; inset: 0; background: linear-gradient(90deg, transparent 40%, rgba(10,10,10,0.85) 100%); }
        .loc-card-badge { position: absolute; top: 8px; left: 8px; background: rgba(0,0,0,0.7); padding: 2px 8px; border-radius: 6px; font-size: 9px; font-weight: 900; border: 1px solid rgba(255,255,255,0.1); color: #fff; }
        .loc-card-fav { position: absolute; bottom: 8px; left: 8px; font-size: 20px; cursor: pointer; transition: 0.2s; z-index: 5; }
        .loc-card-body { flex: 1; padding: 12px 16px; display: flex; flex-direction: column; justify-content: space-between; }
        .loc-card-name { margin: 0; font-size: 16px; font-weight: 900; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; }
        .loc-card-desc { font-size: 11px; color: #aaa; margin: 4px 0; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .loc-card-footer { display: flex; justify-content: space-between; align-items: center; }
        .loc-card-btn-primary { background: ${navColor}; color: #fff; padding: 6px 12px; border-radius: 8px; border: none; font-size: 10px; font-weight: 900; cursor: pointer; transition: 0.2s; text-transform: uppercase; }
        .loc-card-btn-primary:hover { filter: brightness(1.2); transform: scale(1.03); }
        .loc-card-action-icon { opacity: 0.5; text-decoration: none; font-size: 16px; transition: 0.2s; }
        .loc-card-action-icon:hover { opacity: 1; transform: scale(1.1); }
      </style>`;
  },

  /**
   * Renders the main interactive grid of dashboard sections.
   */
  renderGrid(sections, sectionIcons) {
    if (!sections || sections.length === 0) return "";
    const gridItems = sections.map((s, i) => {
      const item = s.replace('SUMMARY_ICON', sectionIcons[i] || '⭕');
      return `<div style="--node-idx: ${i}">${item}</div>`;
    }).join('');
    return `<div class="briefing-sections-grid">${gridItems}</div>`;
  },

  /**
   * Renders the Celestial Insight section HTML.
   */
  renderAstroInsightSection(event, coords = null) {
    if (!event) return '';
    const eventThemeColor = this._getAstroThemeColor(event.type);
    const eventIcon = EnvironmentUtils.getEventIcon(event.type);

    const d = (event.date instanceof Date) ? event.date : new Date(event.date);
    const dateStr = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    const isPrecise = d.getHours() !== 0 || d.getMinutes() !== 0;
    const timeStr = isPrecise ? ' @ ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    
    const iso = d.toISOString();
    const escaped = event.name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
    const calendarBtn = `<span class="sky-calendar-link" onclick="globalExecuteCalendarAdd(this, '${escaped}', '${iso}')" title="Add to Google Calendar" style="cursor: pointer; margin-left: 4px; opacity: 0.8;">📅</span>`;

    let skyMapBtn = '';
    if (coords) {
      const skyUrl = `https://theskylive.com/planetarium?lat=${coords.lat}&lon=${coords.lon}&date=${iso.slice(0, 10)}&time=${iso.slice(11, 16)}`;
      skyMapBtn = `<a href="${skyUrl}" target="_blank" class="sky-map-link" title="Open Sky Map for ${event.name}" style="text-decoration: none; margin-left: 6px; opacity: 0.8;">🔭</a>`;
    }

    const countdownHtml = this._getCountdownHtml(event.date);

    return `
      <div class="dashboard-card-animate" style="margin-top: 15px; padding: 12px; background: ${eventThemeColor}1A; border-radius: 12px; border-left: 4px solid ${eventThemeColor}; display: flex; align-items: center; gap: 12px; border-right: 1px solid rgba(255,255,255,0.05); border-top: 1px solid rgba(255,255,255,0.02); overflow: visible;">
        <span class="event-pulse-glow" style="font-size: 28px; filter: drop-shadow(0 0 8px ${eventThemeColor}); --event-theme-color: ${eventThemeColor};">${eventIcon}</span>
        <div style="display: flex; flex-direction: column; line-height: 1.3;">
          <div style="font-size: 10px; font-weight: 900; color: ${eventThemeColor}; text-transform: uppercase; letter-spacing: 1.2px;">Celestial Insight</div>
          <div style="font-size: 14px; font-weight: 800; color: #fff;">${eventIcon} ${event.name} <small style="opacity: 0.7; font-weight: 400;">(${dateStr}${timeStr} ${calendarBtn})</small> ${skyMapBtn}</div>
          ${countdownHtml}
        </div>
      </div>`;
  },

  _getAstroThemeColor(type) {
    return {
      'meteor': THEME.PALETTE.GOLD,
      'neo': THEME.PALETTE.PURPLE_SOFT,
      'eclipse': THEME.PALETTE.PINK,
      'planet': THEME.PALETTE.BLUE_MAIN,
      'moon': THEME.PALETTE.PURPLE_SOFT
    }[type] || THEME.PALETTE.WHITE;
  },

  /**
   * Generates a countdown HTML string if the event is within 4 hours.
   */
  _getCountdownHtml(eventDate) {
    const now = Date.now();
    const d = (eventDate instanceof Date) ? eventDate : new Date(eventDate);
    const eventTime = d.getTime();
    const diff = eventTime - now;

    if (diff <= 0 || isNaN(eventTime)) return '';

    const fourHours = 4 * 3600 * 1000;
    if (diff < fourHours) {
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      return `<div style="font-size: 10px; color: ${THEME.PALETTE.GOLD}; margin-top: 4px; font-weight: 700; letter-spacing: 0.5px;">Starts in: ${hours > 0 ? `${hours}h ` : ''}${minutes}m ${seconds}s</div>`;
    }
    return '';
  },

  renderBriefingSkeleton(id) {
    return `
      <div id="${id}" class="sit-rep-details skeleton-card dashboard-card-animate" style="min-height: 110px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; opacity: 0.6; cursor: wait; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;">
        <div class="shimmer" style="font-size: 32px; opacity: 0.2; transform: scale(0.9); transition: all 0.3s ease;">SUMMARY_ICON</div>
        <div class="shimmer" style="width: 50%; height: 10px; border-radius: 5px; background: rgba(255,255,255,0.05);"></div>
        <div class="shimmer" style="width: 30%; height: 6px; border-radius: 3px; background: rgba(255,255,255,0.03);"></div>
      </div>`;
  }
};