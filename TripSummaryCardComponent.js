/**
 * TripSummaryCardComponent: 
 */
const TripSummaryCardComponent = {
  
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
   * Made public for reuse in other components like Tactical Pulse.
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


};