/**
 * src/services/MissionWindowService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5 + 7: GAS-to-Node migration — ESM conversion + GAS-shim
 * removal.
 *
 * Centralized logic for calculating mission start times and durations
 * based on selected start dates and trip types. Uses these globals
 * (all available via globalThis, populated by server.js's ESM
 * imports of src/utils/Config.mjs and src/utils/Theme.mjs in startServer()):
 *   • APP_CONSTANTS.DURATION_SUB_DESCRIPTIONS
 *   • THEME.PALETTE.GOLD / .BLUE_LIGHT
 *   • SLEEP_MODE_ULTRALIGHT
 *
 * Phase 7 removed the last two GAS-shim dependencies:
 *   • Utilities.formatDate → Utils/Date.mjs#formatDateYMD (Intl).
 *   • Session.getScriptTimeZone → process.env.TZ || 'UTC'.
 *
 * All consumed as bare identifiers — no callsite changes needed.
 *
 * Backwards compat: server.js's MIGRATED_FILES loop mirrors this
 * export onto `context.X` and `globalThis.X` so un-migrated classic
 * scripts (AppGlobals.js, MissionPlanner.js, WeatherService.js) keep
 * reading the same name.
 */
export const MissionWindowService = {
  TYPES: {
    QUICK: 'quick',
    DAY: 'day',
    OVERNIGHT: 'overnight'
  },

  // Tactical boundaries for mission start recommendations
  RECOMMENDED_START_CUTOFF_HOUR: 16, // 4 PM local time

  START_DATE_OPTIONS: [
    { value: '0', label: 'Today', icon: '🗓️' },
    { value: '1', label: 'Tomorrow', icon: '⏭️' },
    { value: '2', label: 'Day After', icon: '📅' }
  ],

  // Phase 130 PR-N — use window.APP_CONSTANTS (not bare identifier) so the
  // build-pipeline-inlined script block doesn't throw ReferenceError when
  // evaluated before Config.mjs sets the module-scoped const.
  //
  // _resolveSub(key, fallback) is a standalone helper (not `this._sub`) so
  // it's callable during DURATION_OPTIONS initialisation. Fallback strings
  // MUST stay in sync with Config.mjs APP_CONSTANTS.DURATION_SUB_DESCRIPTIONS:
  //   QUICK → '2-4 hours' | DAY → 'Single day' | OVERNIGHT → '2 Days / 1 Night'

  DURATION_OPTIONS: (() => {
    function _resolveSub(key, fallback) {
      if (typeof window !== 'undefined' && window.APP_CONSTANTS && window.APP_CONSTANTS.DURATION_SUB_DESCRIPTIONS) {
        return window.APP_CONSTANTS.DURATION_SUB_DESCRIPTIONS[key] || fallback;
      }
      return fallback;
    }
    return [
      { value: 'quick', label: 'Quick', sub: _resolveSub('QUICK', '2-4 hours'), icon: '⚡' },
      { value: 'day', label: 'Full Day', sub: _resolveSub('DAY', 'Single day'),
        todayLabel: 'Rest of Day', todaySub: 'Until Midnight', icon: '☀️' },
      { value: 'overnight', label: 'Overnight', sub: _resolveSub('OVERNIGHT', '2 Days / 1 Night'), icon: '⛺' }
    ];
  })(),

  /**
   * Creates a centralized mission window object.
   * @param {number|string} startIdx - Index for START_DATE_OPTIONS.
   * @param {string} durationType - 'quick', 'day', 'overnight'.
   * @returns {Object} The mission window configuration.
   */
  create(startIdx, durationType, customStartTs = null, customDurationHours = null) {
    // Determine if this is a manual override window
    const isCustom = startIdx === 'custom' || customStartTs !== null || customDurationHours !== null;

    let idx = (startIdx === 'custom' || startIdx === null) ? 0 : (parseInt(startIdx) || 0);

    // 1. Resolve Start Timestamp
    const startTs = (customStartTs !== null) ? customStartTs : this.getStartTime(idx);

    // 1.5. For custom windows, resolve the correct logical index for day-mapping
    // based on the difference between the target time and current day.
    if (isCustom && customStartTs !== null) {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const target = new Date(startTs * 1000);
      target.setHours(0, 0, 0, 0);
      idx = Math.max(0, Math.min(Math.round((target.getTime() - now.getTime()) / 86400000), 4));
    }

    // 2. Resolve Duration Hours
    const durationHours = (customDurationHours !== null) ? customDurationHours : this.getDurationHours(startIdx, durationType);

    // 3. Resolve Display Labels
    let label;
    if (customStartTs !== null || startIdx === 'custom') {
      const d = new Date(startTs * 1000);
      let tStr = '';
      try {
        const tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
        if (tf && typeof tf.formatClock === 'function') tStr = tf.formatClock(d.getTime()) || '';
      } catch (_) { tStr = ''; }
      if (!tStr) {
        try { tStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); }
        catch (_) { tStr = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
      }
      label = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }).toUpperCase() + " @ " + tStr;
    } else {
      const startOpt = this.START_DATE_OPTIONS[idx] || { label: "FUTURE" };
      label = startOpt.label.toUpperCase();
    }

    let durationLabel;
    if (isCustom) { // Use the isCustom flag for consistency
      if (customDurationHours !== null && customDurationHours !== undefined) {
        durationLabel = `${customDurationHours}H MANUAL WINDOW PROFILE`.toUpperCase();
      } else {
        // Fallback for when 'custom' is selected but hours aren't explicitly set yet
        durationLabel = "MANUAL WINDOW PROFILE";
      }
    } else {
      const durOpt = this.DURATION_OPTIONS.find(o => o.value === durationType) || { label: durationType };
      // String-coerce so a nullish durOpt.label doesn't throw
      // `text.toUpperCase is not a function` (the Phase-21 getGearData crash).
      // Mirrors the Phase-20 GearLogicService defensive-coalesce pattern.
      const text = (idx === 0 && durOpt.todayLabel) ? durOpt.todayLabel : durOpt.label;
      durationLabel = String(text ?? '').toUpperCase();
      if (idx !== 0 && durationType === this.TYPES.QUICK) durationLabel = "QUICK TRIP";
    }

    return {
      type: isCustom ? 'custom' : durationType, // Set type to 'custom' if it's a custom window
      startIdx: idx, // Numerical index for meteorological data lookups
      rawStart: startIdx, // Original input identifier ('0', 'custom', etc.)
      label: label,
      durationLabel: durationLabel,
      start: startTs,
      durationHours: durationHours,
      end: startTs + (durationHours * 3600),
      isCustom: isCustom
    };
  },

  /**
   * Resolves the anchor timestamp for UI timelines and briefing grids.
   * Prioritizes the mission's logical start (e.g., 00:00 for future trips).
   */
  getAnchorTimestamp(missionWindow, fallbackDt) {
    return (missionWindow && missionWindow.start) ? missionWindow.start : fallbackDt;
  },

  /**
   * Calculates the specific start timestamp for a mission.
   * For future starts (Tomorrow/Day After), it ignores the current time
   * and anchors the mission to exactly 00:00.
   * @param {number|string} startIdx - 0 (Now), 1 (Tomorrow), 2 (Day After).
   * @returns {number} Unix timestamp.
   */
  getStartTime(startIdx) {
    const idx = (startIdx === 'custom' || startIdx === null) ? 0 : (parseInt(startIdx) || 0);
    const now = new Date();
    if (idx === 0) return Math.floor(now.getTime() / 1000);

    // Anchor future starts to exactly midnight
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + idx, 0, 0, 0, 0);
    return Math.floor(d.getTime() / 1000);
  },

  /**
   * Public method to calculate duration based on start context.
   * 'Now' rules: Quick (4h), Rest of day (until 23:59), Overnight (until end of next day).
   * 'Future' rules: Quick (4h), Full day (24h), Overnight (48h).
   */
  getDurationHours(startIdx, durationType) {
    const idx = parseInt(startIdx) || 0;
    if (durationType === this.TYPES.QUICK) {
      return 4; // Standard 4-hour window for quick trips
    }

    if (idx === 0) {
      // Logic for "Now" starts: calculations are relative to current time
      const now = new Date();
      const nowTs = Math.floor(now.getTime() / 1000);

      const endOfToday = new Date(now);
      endOfToday.setHours(23, 59, 59, 999);
      const endOfTodayTs = Math.floor(endOfToday.getTime() / 1000);

      if (durationType === this.TYPES.DAY) {
        // "Rest of day": From this moment until midnight
        return Math.max(1, Math.ceil((endOfTodayTs - nowTs) / 3600));
      }
      if (durationType === this.TYPES.OVERNIGHT) {
        // "Overnight" (Now + remainder of today + all of tomorrow)
        return Math.ceil(((endOfTodayTs + 86400) - nowTs) / 3600);
      }
    } else {
      // Logic for "Tomorrow" / "Day After": "Now" is ignored.
      // Durations are fixed blocks starting from 00:00.
      if (durationType === this.TYPES.DAY) return 24; // "Full day" (00:00 to 23:59)
      if (durationType === this.TYPES.OVERNIGHT) return 48; // "Overnight" (2 full days)
    }

    return 4; // Fallback
  },

  /**
   * Calculates the distribution of night activity across the mission window.
   * @param {Array} missionSlots - Array of weather slots for the mission.
   * @param {Array} weatherDays - Array of normalized day objects.
   * @param {Object} missionWindow - The centralized mission window object.
   * @returns {Object} Analysis including breakdown map and summary text.
   */
  getNightActivityBreakdown(missionSlots, weatherDays, missionWindow) {
    const nightMinsByDay = new Map();
    if (!missionSlots || !weatherDays || !missionWindow) {
      return { nightMinsByDay, visibilityDetail: "Data unavailable", isNightMission: false, nightMinutes: 0 };
    }

    // Determine the logical day span to analyze based on the actual duration
    const durationHours = missionWindow.durationHours;
    const dayLimit = Math.min(5, Math.ceil(durationHours / 24) + 1);

    // Filter to only include days that are actually part of the mission window
    const activeMissionDays = weatherDays.slice(missionWindow.startIdx, missionWindow.startIdx + dayLimit);

    missionSlots.forEach(s => {
      // Find matching day by proximity, but ONLY among active mission days to avoid overlapping Today/Tomorrow
      const sDay = activeMissionDays.find(d => Math.abs(d.dt - s.dt) < 43200);
      if (!sDay) return;

      if (s.dt < sDay.sunriseRaw || s.dt > sDay.sunsetRaw) {
        const current = nightMinsByDay.get(sDay.dateLabel) || 0;
        nightMinsByDay.set(sDay.dateLabel, current + 60);
      }
    });

    const nightMinutes = Array.from(nightMinsByDay.values()).reduce((a, b) => a + b, 0);
    const isNightMission = nightMinsByDay.size > 0;
    let visibilityDetail = "High daylight clarity for the trip duration.";

    if (isNightMission) {
      const breakdowns = [];
      let dayCounter = 1;
      nightMinsByDay.forEach((mins, date) => {
        const hVal = Math.floor(mins / 60);
        const mVal = Math.round(mins % 60);
        const durStr = hVal > 0 ? `${hVal}h${mVal > 0 ? ` ${mVal}m` : ""}` : `${mVal}m`;
        breakdowns.push(`Day ${dayCounter} (${date}): <b>${durStr}</b>`);
        dayCounter++;
      });

      const totalH = nightMinutes / 60;
      let recommendation = "Standard headlamp recommended for navigation.";
      if (totalH >= 8) recommendation = `🕯️ <b style="color: ${THEME.PALETTE.GOLD};">EXTENDED NIGHT OPS:</b> High-capacity lighting system + spare power source critical.`;
      else if (totalH >= 4) recommendation = `🔦 <b style="color: ${THEME.PALETTE.BLUE_LIGHT};">SIGNIFICANT NIGHT WINDOW:</b> Verify primary light is fully charged and beam distance.`;

      visibilityDetail = `Evening activity expected: ${breakdowns.join(" • ")}.<br><br>${recommendation}`;
    }

    return { nightMinsByDay, visibilityDetail, isNightMission, nightMinutes };
  },

  /**
   * Returns a filtered list of duration options based on the selected start date and current time.
   */
  getAvailableDurationOptions(startIdx) {
    const idx = parseInt(startIdx) || 0;
    const isToday = (idx === 0);

    // Resolve context-aware labels so the UI correctly displays "Full Day" for future trips
    // while maintaining "Rest of Day" for missions starting immediately.
    const options = this.DURATION_OPTIONS.map(opt => ({
      ...opt,
      label: (isToday && opt.todayLabel) ? opt.todayLabel : opt.label,
      sub: (isToday && opt.todaySub) ? opt.todaySub : opt.sub
    }));

    if (!isToday) return options;

    const now = new Date();
    const currentHour = now.getHours();
    return options.filter(option => {
      if (option.value === this.TYPES.DAY) return currentHour < 20;
      if (option.value === this.TYPES.OVERNIGHT) return currentHour < 22;
      return true;
    });
  },

  /**
   * Recalculates a saved relative index based on how much time has passed since the draft was saved.
   * @returns {string|null} The new index ('0', '1', '2') or null if the trip is now in the past.
   */
  reanchorStart(savedIdx, savedTodayStr) {
    if (!savedTodayStr || savedIdx === 'custom' || savedIdx === null) return savedIdx;

    const idx = parseInt(savedIdx) || 0;
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const [y, m, d] = savedTodayStr.split('-').map(Number);
    const savedToday = new Date(y, m - 1, d, 0, 0, 0, 0);

    const targetDate = new Date(savedToday);
    targetDate.setDate(targetDate.getDate() + idx);

    const diffDays = Math.round((targetDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return null; // Trip has passed
    return Math.min(diffDays, 2).toString();
  },

  /**
   * Resolves the absolute earliest a mission recommendation can start.
   * For Today, it respects the current clock; for future, it anchors to sunrise.
   */
  getEarliestRecommendationStart(startIdx, dayData, weatherDt) {
    const anchorNow = Math.floor(Date.now() / 1000);
    return (startIdx === 0) ? Math.max(weatherDt || 0, anchorNow) : dayData.sunriseRaw;
  },

  /**
   * Returns the timestamp bounds for a quick trip return suggestion.
   * Target duration: 1 to 3 hours.
   */
  getQuickTripReturnBounds(startDt) {
    return {
      min: startDt + (1 * 3600),
      max: startDt + (3 * 3600)
    };
  },

  /**
   * Returns the timestamp bounds for a day trip return suggestion.
   * Suggests returning a few hours (1) before sunset.
   */
  getDayReturnBounds(startDt, sunsetDt) {
    return {
      min: Math.max(startDt + 3600, sunsetDt - (3 * 3600)), // Suggest returning in the 3h to 1h window before sunset
      max: sunsetDt - (1 * 3600)
    };
  },

  getTodayString() {
    // Phase 7: native equivalent of
    //   Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd")
    // Uses Intl.DateTimeFormat to build the yyyy-MM-dd string in the
    // configured timezone (process.env.TZ || 'UTC' as the fallback).
    const timezone = process.env.TZ || 'UTC';
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const get = (type) => parts.find(p => p.type === type)?.value || '00';
    return `${get('year')}-${get('month')}-${get('day')}`;
    }
};

