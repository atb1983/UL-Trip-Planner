/**
 * TripSummaryCardComponent: 
 */
const TripSummaryCardComponent = {
  /**
   * Renders the primary dashboard header (Briefing).
   */
  renderBriefing(data) {
    const commonStyles = this._getBriefingStyles();
    const animStyles = this._getAnimationStyles();
    const cur = data.currentWeather;
    const event = cur?.event; // Ensure event object includes date for countdown
    const eventHtmlContent = this._renderAstroOverlay(event); // This is the floating icon
    const eventBadge = this._renderAstroBadge(event);

    const pulseBadges = data.pulseBadges;
    let badgesHtml = '';
    if (pulseBadges) {
      if (pulseBadges.alerts > 0) {
        badgesHtml += `<div class="summary-badge-pill badge-alert">🚨 ${pulseBadges.alerts}</div>`;
      }
      if (pulseBadges.events > 0) {
        badgesHtml += `<div class="summary-badge-pill badge-event">✨ ${pulseBadges.events}</div>`;
      }
    }
    const badgesContainer = badgesHtml ? `<div style="display: flex; gap: 6px; margin-top: 6px; justify-content: flex-end;">${badgesHtml}</div>` : '';

    const eventThemeColor = event ? this._getAstroThemeColor(event.type) : null;
    const weatherGlowStyle = (event && eventThemeColor) ? `filter: drop-shadow(0 0 15px ${eventThemeColor}44);` : '';

    let tipsHtml = '';
    if (cur && cur.warningCount > 0) {
      const themeColor = THEME.SEMANTIC.CAUTION;
      tipsHtml = ` 
      <div class="has-tooltip tooltip-bottom tooltip-right" style="cursor: help; display: flex; align-items: center; background: ${THEME.SEMANTIC.BG_GLASS}; border: 1px solid ${themeColor}66; padding: 4px 12px; border-radius: 20px; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); transition: all 0.3s ease; margin-top: 6px; overflow: visible;">
        <span class="status-alert-blink" style="font-size: 20px; filter: drop-shadow(0 0 5px ${themeColor});">💡</span>
        <div class="custom-tooltip" style="width: 160px;"><b>Trip Tips:</b><br>${cur.warningCount} important recommendation${cur.warningCount > 1 ? 's' : ''} available.</div>
      </div>`;
    }

    const generalWarningIcon = this._renderWarningBadge(data.generalSummary, 'general'); // Keep this variable
    const forecastWarningIcon = this._renderWarningBadge(data.forecastSummary, 'forecast');

    const weatherOverlaysHtml = (eventHtmlContent || forecastWarningIcon) ? `
      <div class="weather-overlays-container" style="position: absolute; top: -12px; right: -12px; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; pointer-events: none; z-index: 20; overflow: visible;">
        ${eventHtmlContent}
        ${forecastWarningIcon}
      </div>` : '';

    const weatherHtml = cur ? `
      <div style="position: relative; display: flex; align-items: center; gap: 12px; color: #fff; text-align: right; overflow: visible; ${weatherGlowStyle}">
        ${weatherOverlaysHtml}
        <span style="font-size: 32px;">${cur.icon}</span>
        <div style="display: flex; flex-direction: column; line-height: 1.1; overflow: visible; align-items: flex-end;">
          <span style="font-size: 18px; font-weight: 800;">${cur.temp}° ${cur.condition}</span>
          ${badgesContainer}
          ${eventBadge ? `<div style="margin-top: 4px;">${eventBadge}</div>` : ''}
          ${data.isOvernight ? `<span style="font-size: 10px; opacity: 0.6;">${data.moonEmoji} MOON</span>` : ''}
        </div>
      </div>` : '';
    const missionScoreBadge = `<span class="mission-score-badge tooltip-bottom ${data.score.pulseClass}" onclick="globalToggleScoreTooltip(event, this)" style="border-color: ${data.score.color}; color: ${data.score.color};">
      ${data.score.alertIcon}🛡️ <b>Trip Score: ${data.score.value}/100</b>
      <div class="score-tooltip">
        <div style="color: ${data.score.color}; font-weight: 900; font-size: 11px; margin-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 4px;">${data.score.generalAdvice || 'SAFETY OUTLOOK'}</div>
        ${data.score.explanation}
      </div>
    </span>`;

    const actEmoji = data.activityIcon || "🥾";
    const isDeployed = !!data.deployedAt;
    const userDefinedTitle = data.missionTitle;
    const titleText = (userDefinedTitle && userDefinedTitle.trim()) ? userDefinedTitle : (isDeployed ? "ACTIVE TRIP" : "PREPARING TRIP");
    const statusLabel = isDeployed ? `Started: ${data.deployedAt}` : `Forecast: ${data.modeLabel}`;

    let briefingCardClasses = `briefing briefing-${data.severityColor}`;
    if (data.maxGeneralAlertSeverity === 2 || data.maxForecastAlertSeverity === 2) {
      briefingCardClasses += ' briefing-critical-alert';
    }
    const mockBadge = (data.modeLabel === "Simulation") ? `<span class="mock-badge" style="font-size: 10px; background: rgba(241, 196, 15, 0.1); color: #f1c40f; padding: 3px 8px; border-radius: 4px; margin-left: 8px;">MOCK DATA</span>` : '';

    // Data Staleness Logic (Threshold: 1 Hour)
    const dataAgeMs = data.lastUpdatedRaw ? (Date.now() - data.lastUpdatedRaw) : 0;
    const isDataOld = data.lastUpdatedRaw && dataAgeMs > 3600000; 

    const updateInfoHtml = data.updateInfo ? (isDataOld 
      ? ` &bull; <span class="has-tooltip briefing-stale-warning" onclick="globalToggleCustomTooltip(event, this)">⚠️ ${data.updateInfo}<div class="custom-tooltip" style="width: 180px;"><b>Data Stale</b><br>Forecast was fetched over 1 hour ago. Conditions may have changed significantly.</div></span>`
      : ` &bull; ${data.updateInfo}`) : '';

    const refreshBtn = isDataOld ? `
      <button class="briefing-refresh-btn briefing-tab-only" 
              onclick="event.stopPropagation(); this.classList.add('loading'); if(typeof window.globalPlanMission === 'function') window.globalPlanMission(true);" 
              title="Refresh Forecast & Analysis">🔄</button>` : '';

    const loadoutEmoji = data.sleepMode === SLEEP_MODE_ULTRALIGHT ? '🪶' : '🧳';

    const astroInsightSectionHtml = this.renderAstroInsightSection(event, data.coords); // Use the public helper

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
          <span style="font-size: 16px;"></span> <b>👤 ${data.group.userWeight}kg</b>${data.group.dogComing ? ` + 🐾 <b>${data.group.dogWeight}kg</b> dog` : ""}
        </div>
      </div>`;

    const briefingTitle = `
      <div class="briefing-header" style="position: relative; overflow: visible;">
        <div class="shuffle-bg-btn has-tooltip" onclick="globalShuffleBriefingBg(event)" title="New Background">
          🎲<div class="custom-tooltip" style="width: 110px; right: 0; left: auto; transform: none;">New Background</div>
        </div>
        <div class="briefing-bg-overlay" style="opacity: 0.08; font-size: 220px;">${actEmoji}</div>
        <div class="briefing-bg-overlay-secondary" style="opacity: 0.04; font-size: 160px; position: absolute; right: -20px; bottom: -40px; pointer-events: none; z-index: 1;">🧭</div>
        <div style="display: flex; justify-content: space-between; align-items: flex-start; position: relative; z-index: 10; margin-bottom: 12px; overflow: visible;">
          <div class="briefing-header-text" style="flex: 1; border: none; margin: 0; padding: 0; overflow: visible;">
            <span class="briefing-main-title" style="display: flex; align-items: center; gap: 8px;">${titleText}${mockBadge}</span>
            <div class="briefing-meta-info" style="display: flex; align-items: center; flex-wrap: wrap; position: relative;">
              🗓️ ${statusLabel} &bull; 📍 ${data.location}${updateInfoHtml}
              ${tipsHtml}

              ${refreshBtn}
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 24px; overflow: visible;">
            ${weatherHtml}
            ${missionScoreBadge}
          </div>
        </div>
        <div class="briefing-specs-container" style="background: ${THEME.SEMANTIC.BG_GLASS}; backdrop-filter: blur(8px); border: 1px solid ${THEME.SEMANTIC.BORDER_LIGHT}; border-radius: 12px; padding: 14px; margin-top: 15px; position: relative; z-index: 5; overflow: visible;">
          ${data.solarRibbonHtml || ''}
          ${astroInsightSectionHtml}
          ${planSummary}          
        </div>
        ${data.navigationStepsHtml}        
      </div>`;

    return animStyles + commonStyles + SituationReportView.renderCard(briefingTitle, briefingCardClasses, '', null, null, generalWarningIcon);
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
   * Shared badge renderer for centralized advice engine integration.
   * Reduces duplication while maintaining distinct layout context for general vs forecast alerts.
   */
  _renderWarningBadge(summary, type) {
    if (!summary || !summary.hasHazard) return '';
    
    const isForecast = type === 'forecast';
    const positionStyle = isForecast 
      ? 'position: relative; pointer-events: auto;'
      : 'position: absolute; bottom: -10px; right: -10px; z-index: 10;';
    const tooltipClass = isForecast ? 'tooltip-bottom' : '';
    const labelPrefix = summary.isCritical ? 'Critical' : 'Warning';
    const typeLabel = isForecast ? 'Forecast' : 'General';

    return `
      <span class="has-tooltip ${tooltipClass}" onclick="globalToggleCustomTooltip(event, this)"
            style="${positionStyle} display: inline-flex; align-items: center; gap: 6px; background: ${summary.color}26; border: 1px solid ${summary.color}66; padding: 2px 10px; border-radius: 12px; cursor: help; vertical-align: middle; height: 24px;">
        <span class="${summary.animationClass}" style="filter: drop-shadow(0 0 3px ${summary.color}); font-size: 1.1em;">${summary.icon}</span>
        <span style="font-size: 9px; font-weight: 900; color: ${summary.color}; letter-spacing: 0.5px;">${summary.isCritical ? 'CRITICAL' : 'WARNING'}</span>
        <div class="custom-tooltip" style="width: 180px; text-transform: none; font-weight: normal; letter-spacing: normal;">
          <b>${labelPrefix} ${typeLabel} Alert:</b> ${summary.hazardList}
        </div>
      </span>`;
  },

  /**
   * Renders the floating celestial event overlay used in weather summaries.
   */
  _renderAstroOverlay(event) {
    if (!event) return '';
    const themeColor = this._getAstroThemeColor(event.type);
    const icon = this._getEventIcon(event.type);
    const pulseClass = event.isHighIntensity ? 'event-pulse-glow' : '';

    return `
      <div class="has-tooltip tooltip-bottom tooltip-right" style="position: relative; pointer-events: auto; cursor: help; display: flex; align-items: center; background: ${THEME.SEMANTIC.BG_GLASS}; border: 1px solid ${themeColor}66; padding: 4px 12px; border-radius: 20px; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); transition: all 0.3s ease; --event-theme-color: ${themeColor}; overflow: visible; z-index: 10;">
        <span class="${pulseClass}" style="font-size: 24px; filter: drop-shadow(0 0 5px var(--event-theme-color));">${icon}</span>
        <div class="custom-tooltip" style="width: 160px;"><b>Sky Event:</b><br>${event.name}</div>
      </div>`;
  },

  /**
   * Renders the inline text-based celestial event badge.
   */
  _renderAstroBadge(event) {
    if (!event) return '';
    const themeColor = this._getAstroThemeColor(event.type);
    const icon = this._getEventIcon(event.type);
    const pulseClass = event.isHighIntensity ? 'event-pulse-glow' : '';

    return `
      <span class="has-tooltip tooltip-bottom" onclick="globalToggleCustomTooltip(event, this)" 
           style="display: inline-flex; align-items: center; gap: 6px; background: rgba(0,0,0,0.3); border: 1px solid ${themeColor}44; padding: 2px 10px; border-radius: 12px; margin-left: 8px; cursor: help; vertical-align: middle; height: 24px;">
        <span class="${pulseClass}" style="filter: drop-shadow(0 0 3px ${themeColor}); font-size: 1.1em;">${icon}</span>
        <span style="font-size: 9px; font-weight: 900; color: ${themeColor}; max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; letter-spacing: 0.5px;">${event.name.toUpperCase()}</span>
        <div class="custom-tooltip" style="width: 180px; text-transform: none; font-weight: normal; letter-spacing: normal;">
          <b style="color: ${themeColor};">Celestial Event</b><br>${event.name}
        </div>
      </span>`;
  },

  /**
   * Renders the Celestial Insight section HTML.
   * Made public for reuse in other components like Tactical Pulse.
   */
  renderAstroInsightSection(event, coords = null) {
    if (!event) return '';
    const eventThemeColor = this._getAstroThemeColor(event.type);
    const eventIcon = this._getEventIcon(event.type);

    const d = (event.date instanceof Date) ? event.date : new Date(event.date);
    const dateStr = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
    const isPrecise = d.getHours() !== 0 || d.getMinutes() !== 0;
    const timeStr = isPrecise ? ' @ ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    
    const iso = d.toISOString();
    const escaped = event.name.replace(/'/g, "\\'").replace(/"/g, '&quot;');
    const calendarBtn = `<span class="sky-calendar-link" onclick="globalAddAstroEventToCalendar(this, '${escaped}', '${iso}')" title="Add to Google Calendar" style="cursor: pointer; margin-left: 4px; opacity: 0.8;">📅</span>`;

    let skyMapBtn = '';
    if (coords) {
      const skyUrl = `https://theskylive.com/planetarium?lat=${coords.lat}&lon=${coords.lon}&date=${iso.slice(0, 10)}&time=${iso.slice(11, 16)}`;
      skyMapBtn = `<a href="${skyUrl}" target="_blank" class="sky-map-link" title="Open Sky Map for ${event.name}" style="text-decoration: none; margin-left: 6px; opacity: 0.8;">🌌</a>`;
    }

    const countdownHtml = this._getCountdownHtml(event.date);

    return `
      <div class="dashboard-card-animate" style="margin-top: 15px; padding: 12px; background: ${eventThemeColor}1A; border-radius: 12px; border-left: 4px solid ${eventThemeColor}; display: flex; align-items: center; gap: 12px; border-right: 1px solid rgba(255,255,255,0.05); border-top: 1px solid rgba(255,255,255,0.02); overflow: visible;">
        <span class="event-pulse-glow" style="font-size: 28px; filter: drop-shadow(0 0 8px ${eventThemeColor}); --event-theme-color: ${eventThemeColor};">${eventIcon}</span>
        <div style="display: flex; flex-direction: column; line-height: 1.3;">
          <div style="font-size: 10px; font-weight: 900; color: ${eventThemeColor}; text-transform: uppercase; letter-spacing: 1.2px;">Celestial Insight</div>
          <div style="font-size: 14px; font-weight: 800; color: #fff;">${event.name} <small style="opacity: 0.7; font-weight: 400;">(${dateStr}${timeStr} ${calendarBtn})</small> ${skyMapBtn}</div>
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
   * @param {Date|string} eventDate - The Date object or ISO string of the event.
   * @returns {string} HTML string for the countdown or empty string.
   */
  _getCountdownHtml(eventDate) {
    const now = Date.now();
    const d = (eventDate instanceof Date) ? eventDate : new Date(eventDate);
    const eventTime = d.getTime();
    const diff = eventTime - now; // Difference in milliseconds

    if (diff <= 0 || isNaN(eventTime)) return ''; // Event has already started or passed

    const fourHours = 4 * 3600 * 1000; // 4 hours in milliseconds
    if (diff < fourHours) {
      const hours = Math.floor(diff / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      return `<div style="font-size: 10px; color: ${THEME.PALETTE.GOLD}; margin-top: 4px; font-weight: 700; letter-spacing: 0.5px;">Starts in: ${hours > 0 ? `${hours}h ` : ''}${minutes}m ${seconds}s</div>`;
    }
    return '';
  },

  _getEventIcon(type) {
    switch(type) {
      case 'meteor': return '🌠';
      case 'neo': return '☄️';
      case 'eclipse': return '🌗';
      case 'planet': return '🪐';
      case 'moon': return '🌙';
      default: return '🌟';
    }
  },

  _getAnimationStyles() {
    return `
      <style>
        @keyframes dashboardFadeInUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes floatIcon {
          0% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-15px) rotate(5deg); }
          100% { transform: translateY(0px) rotate(0deg); }
        }
        @keyframes floatIconReverse {
          0% { transform: translateY(0px) rotate(-15deg); }
          50% { transform: translateY(-10px) rotate(-10deg); }
          100% { transform: translateY(0px) rotate(-15deg); }
        }
        @keyframes statusAlertPulse {
          0% { opacity: 1; transform: scale(1); filter: drop-shadow(0 0 0px currentColor); }
          50% { opacity: 0.7; transform: scale(1.05); filter: drop-shadow(0 0 8px currentColor); }
          100% { opacity: 1; transform: scale(1); filter: drop-shadow(0 0 0px currentColor); }
        }
        @keyframes eventPulseGlow {
          0%, 100% { filter: drop-shadow(0 0 5px var(--event-theme-color, var(--accent))); transform: scale(1); }
          50% { filter: drop-shadow(0 0 15px var(--event-theme-color, var(--accent))); transform: scale(1.1); }
        }
        .event-pulse-glow {
          animation: eventPulseGlow 2.5s infinite ease-in-out;
        }
        .status-alert-blink {
          animation: statusAlertPulse 1.2s ease-in-out infinite;
          display: inline-block;
        }
        @keyframes subtle-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes quick-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .shuffle-bg-btn {
          position: absolute;
          top: -12px;
          left: -12px;
          background: ${THEME.SEMANTIC.BG_GLASS};
          border: 1px solid ${THEME.SEMANTIC.BORDER_LIGHT};
          border-radius: 10px;
          width: 36px;
          height: 36px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 50;
          transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          font-size: 18px;
          transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); /* Keep existing transition for non-animated properties */
        }
        .shuffle-bg-btn:hover {
          animation: subtle-spin 2s linear infinite; /* Subtle continuous spin on hover */
          background: rgba(255, 255, 255, 0.15);
          border-color: ${THEME.SEMANTIC.HIGHLIGHT};
          box-shadow: 0 8px 25px rgba(0, 0, 0, 0.4);
        }
        .shuffle-bg-btn:active {
          animation: quick-spin 0.3s ease-out; /* Quick single spin on click */
          transition-duration: 0.1s; /* For other properties like background/border */
        }
        .briefing-sections-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 16px;
          margin-top: 20px;
          width: 100%;
          overflow: visible !important;
        }
        .advice-card {
          background: ${THEME.SEMANTIC.BG_GLASS};
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid ${THEME.SEMANTIC.BORDER_LIGHT};
          border-radius: 12px;
          padding: 18px;
          margin-bottom: 20px;
          position: relative;
          overflow: visible !important;
          transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
          box-shadow: 0 4px 15px rgba(0, 0, 0, 0.2);
        }
        /* Enhanced Reactive Pop-up State for all Dashboard Cards */
        .advice-card:not([open]):hover,
        #tactical-pulse-card-id:not([open]):hover,
        #pitch-assistant-card-id:not([open]):hover,
        #weather-card-id:not([open]):hover,
        #trends-card-id:not([open]):hover,
        #sky-timeline-card-id:not([open]):hover {
          transform: translateY(-8px) scale(1.03);
          background: rgba(255, 255, 255, 0.06);
          border-color: rgba(255, 255, 255, 0.2);
          box-shadow: 0 20px 45px rgba(0, 0, 0, 0.7);
          z-index: 1000 !important;
          filter: brightness(1.25);
          border-left-width: 8px !important;
        }
        .advice-card:not([open]):active,
        #tactical-pulse-card-id:not([open]):active,
        #pitch-assistant-card-id:not([open]):active,
        #weather-card-id:not([open]):active,
        #trends-card-id:not([open]):active,
        #sky-timeline-card-id:not([open]):active {
          transform: translateY(-4px) scale(0.98);
          filter: brightness(0.9);
          transition-duration: 0.1s;
        }
        .briefing-simulation {
          border-left: 4px solid #f1c40f !important;
          background: linear-gradient(135deg, rgba(241, 196, 15, 0.05), rgba(0,0,0,0.2)) !important;
        }
        .briefing-simulation::after {
          content: '🧪 SIMULATION MODE';
          position: absolute;
          top: 12px;
          right: 20px;
          font-size: 7px;
          font-weight: 900;
          color: rgba(241, 196, 15, 0.4);
          letter-spacing: 2px;
          pointer-events: none;
        }
        .briefing-sections-grid .advice-card {
          margin-bottom: 0 !important;
          height: 100%;
        }
        .advice-row {
          padding: 12px 0;
          border-bottom: 1px solid ${THEME.SEMANTIC.BORDER_LIGHT};
          font-size: 13px;
          line-height: 1.4;
          font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
          font-weight: 500;
          letter-spacing: -0.01em;
          -webkit-font-smoothing: antialiased;
          position: relative;
          transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
          cursor: default;
        }
        .advice-row:hover {
          transform: translateY(-8px) scale(1.03);
          background: rgba(255, 255, 255, 0.15) !important;
          box-shadow: 0 20px 45px rgba(0, 0, 0, 0.7), 0 0 20px rgba(255, 255, 255, 0.05);
          z-index: 101;
          border-left-width: 8px !important;
          border-color: rgba(255, 255, 255, 0.3) !important;
          filter: brightness(1.25);
        }
        .advice-row:active {
          transform: translateY(-2px) scale(1.01); /* Slightly less aggressive active state */
          filter: brightness(0.9);
          transition-duration: 0.1s;
        }
        /* Specialized styling for Rocket Tips to distinguish them from Safety Alerts */
        .rocket-tip-row {
          background: linear-gradient(135deg, rgba(241, 196, 15, 0.12) 0%, rgba(0, 0, 0, 0.35) 100%) !important;
          border-left-style: dashed !important;
          border-right: 1px solid rgba(241, 196, 15, 0.1) !important;
        }
        .rocket-tip-row:hover {
          background: linear-gradient(135deg, rgba(241, 196, 15, 0.2) 0%, rgba(255, 255, 255, 0.06) 100%) !important;
          border-left-style: solid !important; /* Transition to solid on hover for emphasis */
        }
        .advice-row:last-child { border-bottom: none; }
        .advice-group-header {
          font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
          letter-spacing: 1.5px;
          font-weight: 900;
          -webkit-font-smoothing: antialiased;
        }
        .insight-sub-group { 
          background: rgba(0, 0, 0, 0.45); 
          backdrop-filter: blur(30px);
          -webkit-backdrop-filter: blur(30px);
          border-radius: 12px; 
          padding: 4px 15px; 
          border: 1px solid rgba(255,255,255,0.05); 
          overflow: visible !important;
          transition: max-height 0.5s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.4s ease, padding 0.4s ease;
          max-height: 2000px;
          box-shadow: inset 0 0 20px rgba(0,0,0,0.2);
        }
        .advice-group.collapsed .advice-content { 
          max-height: 0; 
          opacity: 0; 
          padding-top: 0; 
          padding-bottom: 0; 
          border-color: transparent;
        }
        .advice-toggle-icon { 
          font-size: 10px; 
          transition: transform 0.3s ease; 
          opacity: 0.5;
        }
        .advice-group.collapsed .advice-toggle-icon { transform: rotate(-90deg); }
        @media (max-width: 1024px) {
          .briefing-sections-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 600px) {
          .briefing-sections-grid { grid-template-columns: 1fr; }
        }
        .dashboard-card-animate {
          animation: dashboardFadeInUp 0.6s cubic-bezier(0.23, 1, 0.32, 1) both;
        }
        .briefing-refresh-btn {
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 4px;
          color: #fff;
          cursor: pointer;
          font-size: 10px;
          padding: 2px 4px;
          margin-left: 6px;
          transition: all 0.2s, transform 0.1s;
          display: none;
          line-height: 1;
        }
        @keyframes briefing-spin { 100% { transform: rotate(360deg); } }
        .briefing-refresh-btn.loading {
          animation: briefing-spin 1s linear infinite !important;
          pointer-events: none;
          opacity: 0.7;
        }
        .briefing-refresh-btn:hover { background: rgba(255, 255, 255, 0.15); border-color: var(--accent); }
        .briefing-stale-warning {
          color: #ff7675;
          font-weight: 800;
          cursor: help;
        }
        [data-active-tab="briefing"] .briefing-tab-only { display: inline-flex; }

              /* Tooltip Safety - Prevents cutoffs on edges */
        .has-tooltip, .mission-score-badge, .advice-row {
          position: relative;
          overflow: visible !important;
        }
        /* Elevate the container when hovering triggers */
        .has-tooltip:hover, 
        .has-tooltip.active, 
        .mission-score-badge:hover, 
        .mission-score-badge.active,
        .advice-row:hover {
          z-index: 2000 !important;
        }
        .custom-tooltip, .score-tooltip {
          position: absolute;
          bottom: 115%;
          left: 50%;
          transform: translateX(-50%);
          background: #111;
          color: #eee;
          padding: 10px;
          border-radius: 8px;
          border: 1px solid rgba(255, 255, 255, 0.15);
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
          z-index: 5000;
          visibility: hidden;
          opacity: 0;
          transition: opacity 0.2s, transform 0.2s;
          pointer-events: none;
          text-transform: none;
          width: max-content;
          min-width: 140px;
          max-width: 250px;
        }
        .has-tooltip:hover .custom-tooltip, .has-tooltip.active .custom-tooltip, 
        .mission-score-badge:hover .score-tooltip, .mission-score-badge.active .score-tooltip {
          visibility: visible;
          opacity: 1;
          transform: translate(-50%, -10px);
        }
        /* Tooltip flip for top elements or vertical containment */
        .tooltip-bottom .custom-tooltip, 
        .tooltip-bottom .score-tooltip {
          bottom: auto;
          top: 120%;
        }
        .tooltip-bottom:hover .custom-tooltip, .tooltip-bottom.active .custom-tooltip,
        .tooltip-bottom:hover .score-tooltip, .tooltip-bottom.active .score-tooltip {
          transform: translate(-50%, 10px);
        }
        /* Edge specific adjustments */
        .tooltip-left .custom-tooltip { left: 0; transform: none; }
        .tooltip-left.active .custom-tooltip, .tooltip-left:hover .custom-tooltip { transform: translateY(-10px); }
        .tooltip-right .custom-tooltip, .mission-score-badge .score-tooltip { left: auto; right: 0; transform: none; }
        .tooltip-right.active .custom-tooltip, .tooltip-right:hover .custom-tooltip,
        .mission-score-badge.active .score-tooltip, .mission-score-badge:hover .score-tooltip { transform: translateY(-10px); }
        /* Combined adjustment for top-right edge */
        .tooltip-bottom.tooltip-right:hover .custom-tooltip, .tooltip-bottom.tooltip-right.active .custom-tooltip { transform: translateY(10px); }
        
        /* Use a loop or dynamic generation for staggered delays if using a CSS preprocessor, 
           otherwise standard nth-child is best for raw CSS. */
        .briefing-sections-grid > div {
           animation-delay: calc(var(--node-idx, 0) * 0.05s + 0.1s);
        }
        .briefing-bg-overlay { animation: floatIcon 12s ease-in-out infinite; }
        .briefing-bg-overlay-secondary { animation: floatIconReverse 18s ease-in-out infinite; }

        /* Trip Wizard Navigation Styles */
        .trip-wizard-nav {
          display: flex;
          justify-content: space-around;
          align-items: flex-start; /* Align items to the top to keep titles consistent */
          margin-top: 25px;
          padding: 10px 0;
          border-top: 1px solid rgba(255,255,255,0.1);
          border-bottom: 1px solid rgba(255,255,255,0.1);
          background: rgba(0,0,0,0.2);
          border-radius: 8px;
          box-shadow: inset 0 0 10px rgba(0,0,0,0.3);
        }
        .nav-step {
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          cursor: pointer;
          padding: 5px 8px;
          transition: all 0.2s ease;
          flex: 1; /* Distribute space evenly */
          max-width: 120px; /* Limit width to prevent titles from getting too long */
        }
        .nav-step:hover {
          background: rgba(255,255,255,0.05);
          border-radius: 6px;
        }
        .nav-step-number {
          width: 30px;
          height: 30px;
          border-radius: 50%;
          background: rgba(255,255,255,0.15);
          color: #fff;
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: bold;
          font-size: 14px;
          margin-bottom: 5px;
          border: 1px solid rgba(255,255,255,0.2);
          box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        }
        .nav-step-title {
          font-size: 10px;
          color: #fff;
          opacity: 0.8;
          font-weight: 600;
          text-transform: uppercase;
          line-height: 1.2;
        }

        /* Summary Badges Styling */
        .summary-badge-pill {
          background: rgba(0,0,0,0.4);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 6px;
          padding: 2px 6px;
          font-size: 10px;
          font-weight: 800;
          display: flex;
          align-items: center;
          gap: 4px;
        }
        .badge-alert { color: #ff7675; border-color: rgba(255, 118, 117, 0.3); }
        .badge-event { color: #f1c40f; border-color: rgba(241, 196, 15, 0.3); }
      </style>`;
  },

  _getBriefingStyles() { return include('StylesBriefing'); }
};