/**
 * PitchFullWidget.mjs — Pitch Guide inspector panel (mockup drawer parity, v2).
 * ===========================================================================
 *
 * Renders the v2 mockup's right-inspector drawer 1:1:
 *   - status row (camp location + pitch-score badge)
 *   - compact D1–D4 day scrubber with per-day scores
 *   - weather & wind bar with ⚡ Auto-Align
 *   - compact campsite blueprint canvas (top-down tent that rotates,
 *     door annotation that tracks the heading, compass with wind arrow)
 *   - manual heading slider (orientation dial)
 *   - generic shelter quick-selector (Bivy / Tarp / Normal / Big)
 *   - tactical advice + staking-kit collapsibles
 *
 * Mount contract:
 *   window.mountPitchFull(slotEl) -> fills slot.innerHTML with the drawer
 *                                    (template body if present, else slot)
 *   window.unmountPitchFull(slotEl) -> clears slot
 *   window.mountPitchSubPanel(bodyEl, props) -> fills a subpanel overlay body
 *
 * Reads from:
 *   - window.atReadTripDraft() for trip context (origin, intensity, startDate)
 *   - window.__tdWeatherService for live wind/direction/temp data
 *   - window.atComputeLunarPhase for moon illumination
 *
 * CSS lives in PitchGuidePanel.css (.pg-drawer-* + shared .pg-* primitives),
 * which is included globally in index-shell.html so the drawer renders on both
 * the Active Trip screen and the dashboard widget subpanel.
 */

  'use strict';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Celestial-plugin gate (user request): moon phase/illumination is
  // celestial-owned — it must not flow into the full pitch guide when the
  // celestial plugin is disabled.
  function _isCelestialEnabled() {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled('celestial');
        if (window.localStorage) {
          var val = window.localStorage.getItem('plugin_celestial');
          if (val === 'false') return false;
          if (val === 'true') return true;
        }
      }
    } catch (_) {}
    return true;
  }

  // ─── Wind direction helpers ─────────────────────────────────────
  var WIND_DIR_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  function _windDirName(deg) {
    if (deg == null) return '—';
    var index = Math.round(((deg % 360) + 360) % 360 / 22.5) % 16;
    return WIND_DIR_NAMES[index];
  }

  // ─── Multiday itinerary (mockup drawer parity: D1–D4 scrubber) ──
  var _activeFullDay = 0;

  function _fetchItineraryDays() {
    var draft = null;
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    var wx = null;
    var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
    if (ws && typeof ws.getWeatherData === 'function') {
      try { wx = ws.getWeatherData((draft && draft.origin) || 'Mock City', false, 'live'); } catch (_) {}
    }

    // Day metadata ported from the v2 mockup's TRIP_DATA (high-pass
    // scenario): camp, exposure, optimal door heading and tactical advice.
    var days = [
      { campName: 'Lake Serene Shore', elev: '1,820m', exposure: 'Tree Shelter', windSpeed: 16, windDeg: 225, gust: 24, temp: 7, rain: 20, moonPhase: 'Waxing Crescent', moonIllum: 35, optimalHeading: 45,
        advice: [
          { ico: '🌲', type: 'green', title: 'Dense Pine Windbreak', desc: 'Protected by mature spruce stand to the SW. Pitch 8m out from tree drip line.' },
          { ico: '💧', type: 'blue', title: 'Dew & Moisture Management', desc: 'High lakeside humidity. Keep vestibule flaps tied half-open for airflow.' },
          { ico: '⛺', type: 'blue', title: 'Standard 120cm Pole Height', desc: 'Calm night forecast. Standard pitch gives ample headspace and ventilation.' }
        ] },
      { campName: 'Granite Pass Ridge', elev: '2,420m', exposure: 'High Exposure', windSpeed: 34, windDeg: 340, gust: 48, temp: 2, rain: 10, moonPhase: 'Waxing Gibbous', moonIllum: 72, optimalHeading: 160,
        advice: [
          { ico: '🌬️', type: 'rose', title: 'Windward Taper into 34 km/h Gusts', desc: 'Orient the lowest aerodynamic taper into NNW wind. Lock windward vestibule shut.' },
          { ico: '🏕️', type: 'blue', title: 'Drop Poles 5cm for Storm Pitch', desc: 'Drop pole to 120cm so the fly perimeter sits flush to the granite, eliminating drafts.' },
          { ico: '🪨', type: 'amber', title: 'Use Natural Granite Lee & Deadman Rocks', desc: 'Pitch 6m southeast of the 2.8m boulder. Weight windward stakes with 10kg+ flat rocks.' },
          { ico: '🚪', type: 'green', title: 'Leeward Entrance & Apex Ventilation', desc: 'Use only the southeast door for entry. Keep the apex vent cracked for moisture release.' }
        ] },
      { campName: 'Pine Valley Basin', elev: '1,380m', exposure: 'Forest Protected', windSpeed: 9, windDeg: 180, gust: 14, temp: 11, rain: 5, moonPhase: 'Full Moon', moonIllum: 98, optimalHeading: 0,
        advice: [
          { ico: '✨', type: 'green', title: 'Near-Zero Wind Conditions', desc: 'Completely sheltered forest basin. Orient the shelter for the morning sunrise view.' },
          { ico: '🌕', type: 'blue', title: 'Bright Full Moon Overnight', desc: 'Pack a sleep eye mask. Easy night navigation without a headlamp.' },
          { ico: '🌲', type: 'blue', title: 'Easy Staking Ground', desc: 'Soft soil holds stakes easily. Pitch high for maximum interior volume.' }
        ] },
      { campName: 'Emerald Tarn Bench', elev: '1,950m', exposure: 'Meadow Slopes', windSpeed: 20, windDeg: 290, gust: 28, temp: 5, rain: 15, moonPhase: 'Waning Gibbous', moonIllum: 88, optimalHeading: 110,
        advice: [
          { ico: '🌬️', type: 'amber', title: 'Moderate WNW Breeze', desc: 'Face the opening 110° ESE. Deploy side guylines for stable cross-tension.' },
          { ico: '💧', type: 'blue', title: 'Avoid Natural Hollows', desc: 'Pitch on a slight crown 15cm higher than the surrounding bench to ensure runoff.' },
          { ico: '⛺', type: 'green', title: 'Standard 125cm Pole Setup', desc: 'Good balance of stability and condensation ventilation.' }
        ] }
    ];

    if (wx && wx.days && wx.days.length) {
      for (var i = 0; i < Math.min(days.length, wx.days.length); i++) {
        var wd = wx.days[i];
        if (wd && wd.current) {
          if (typeof wd.current.wind === 'number') days[i].windSpeed = Math.round(wd.current.wind);
          if (typeof wd.current.windDeg === 'number') days[i].windDeg = wd.current.windDeg;
          if (typeof wd.current.gust === 'number') days[i].gust = Math.round(wd.current.gust);
          if (typeof wd.current.temp === 'number') days[i].temp = Math.round(wd.current.temp);
          if (typeof wd.current.rain === 'number') days[i].rain = Math.round(wd.current.rain);
        }
      }
    }

    for (var di = 0; di < days.length; di++) {
      days[di].score = _computePitchScore(days[di]);
    }
    return days;
  }

  // ─── Fetch data ─────────────────────────────────────────────────
  function _fetchPitchData(dayIndex) {
    var draft = null;
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      try {
        var dRaw = window.localStorage.getItem('td_shell_designer_draft');
        if (dRaw) draft = JSON.parse(dRaw);
      } catch (_) {}
    }

    var wx = null;
    var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
    if (ws && typeof ws.getWeatherData === 'function') {
      try {
        var origin = (draft && draft.origin) || 'Mock City';
        wx = ws.getWeatherData(origin, false, 'live');
      } catch (_) {}
    }

    // Wind data
    var windDeg = null;
    var windSpeed = null;
    if (wx && wx.current) {
      if (typeof wx.current.windDeg === 'number') windDeg = wx.current.windDeg;
      else if (typeof wx.current.windDirection === 'number') windDeg = wx.current.windDirection;
      windSpeed = typeof wx.current.wind === 'number' ? wx.current.wind : null;
    }
    // Fallback synthetic wind
    if (windDeg == null) windDeg = 225; // SW default
    if (windSpeed == null) windSpeed = 18;

    // Gust (drawer parity — the wind bar shows gusts alongside speed)
    var gust = (wx && typeof wx.current.gust === 'number') ? Math.round(wx.current.gust) : Math.round(windSpeed * 1.4);

    // Temp
    var temp = (wx && typeof wx.current.temp === 'number') ? Math.round(wx.current.temp) : 15;

    // Rain
    var rain = (wx && typeof wx.current.rain === 'number') ? wx.current.rain : 20;

    // Moon — celestial-plugin gated (user request).
    var moonPhase = null;
    var moonIllum = null;
    if (_isCelestialEnabled() && typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try {
        var moon = window.atComputeLunarPhase(draft);
        if (moon) {
          moonPhase = moon.phaseName;
          moonIllum = moon.illumination;
        }
      } catch (_) {}
    }
    if (!moonPhase) { moonPhase = 'Waxing Crescent'; moonIllum = 35; }

    // Location
    var locName = '';
    if (draft && draft.origin) locName = draft.origin;
    else locName = 'Current Location';

    var intensity = (draft && draft.intensity) || 'mod';

    var result = {
      draft: draft,
      windDeg: windDeg,
      windSpeed: windSpeed,
      windDirName: _windDirName(windDeg),
      gust: gust,
      temp: temp,
      rain: rain,
      moonPhase: moonPhase,
      moonIllum: moonIllum,
      locName: locName,
      intensity: intensity,
      // Drawer itinerary fields (overlaid below when a day is selected)
      elev: null,
      exposure: null,
      optimalHeading: null,
      advice: null,
      // Demo/API-key strategy: expose whether live weather actually backed
      // this data so mount can label the panel honestly (mirrors Insights /
      // Score widgets). Pitch shares Weather's OpenWeather key.
      hasWeather: !!(wx && wx.current),
      weather: wx
    };

    // Drawer day-scrubber parity: when a day index is given, overlay that
    // itinerary day's conditions so D1–D4 tabs show coherent per-day data.
    if (dayIndex != null) {
      var itDays = _fetchItineraryDays();
      var day = itDays[dayIndex] || itDays[0];
      result.windSpeed = day.windSpeed;
      result.windDeg = day.windDeg;
      result.windDirName = _windDirName(day.windDeg);
      result.gust = day.gust;
      result.temp = day.temp;
      result.rain = day.rain;
      result.moonPhase = day.moonPhase;
      result.moonIllum = day.moonIllum;
      result.locName = day.campName;
      result.elev = day.elev;
      result.exposure = day.exposure;
      result.optimalHeading = day.optimalHeading;
      result.advice = day.advice;
    }

    return result;
  }

  // ─── Compute pitch quality score (0-100) ────────────────────────
  function _computePitchScore(d) {
    var score = 100;

    // Wind penalty: >25 km/h is problematic
    if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
    else if (d.windSpeed > 15) score -= 8;

    // Rain penalty
    if (d.rain > 50) score -= 20;
    else if (d.rain > 30) score -= 10;
    else if (d.rain > 15) score -= 4;

    // Full moon penalty (sleep quality)
    if (d.moonIllum > 85) score -= 12;
    else if (d.moonIllum > 65) score -= 5;

    // Cold penalty
    if (d.temp < 0) score -= 15;
    else if (d.temp < 5) score -= 8;

    return Math.max(15, Math.min(100, Math.round(score)));
  }

  function _scoreColor(score) {
    if (score >= 80) return '#10b981';
    if (score >= 55) return '#f59e0b';
    return '#ef4444';
  }

  function _scoreLabel(score) {
    if (score >= 80) return 'Excellent';
    if (score >= 65) return 'Good';
    if (score >= 45) return 'Fair';
    return 'Poor';
  }

  // ─── Demo / API-key strategy (mirrors InsightsFullWidget / ScoreFullWidget) ─
  // The pitch guide is only trustworthy with live weather. When the weather
  // provider key is missing (or no live data came back), label the panel
  // honestly and offer an Add API key CTA that jumps straight to the
  // API-key configuration (right panel). Pitch shares Weather's OpenWeather
  // key (GlobalCore PLUGIN_KEYS).
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  function _demoReason(wData) {
    // Delegate isDemo detection to WeatherDemoState (single source of truth).
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return 'api-key';
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return 'api-key';
      }
    } catch (_) {}
    if (!wData || !wData.current) return 'unavailable';
    return null;
  }

  function _openApiKeys() {
    // User request: "Add API key" lands the user directly on the relevant
    // API-key configuration right panel (Preferences → API Keys → provider
    // form). The shared DemoDataDialog module owns that deep-link; fall back
    // to the legacy modal path when the module isn't loaded.
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) {}
  }

  function _demoBannerHtml(reason) {
    if (!reason) return '';
    var msg = reason === 'api-key'
      ? _t('widget.pitch.demo.apiKey', 'Add an OpenWeather API key to unlock live pitch conditions.')
      : _t('widget.pitch.demo.unavailable', 'Live weather is unavailable right now. Sample conditions are shown.');
    var action = reason === 'api-key'
      ? _t('widget.pitch.demo.action.apiKey', 'Add API key')
      : '';
    // Shared .pg-demo-banner / .pg-demo-action classes (ActiveTripView.html
    // drawer CSS + the full panel's CSS both define the same amber
    // treatment, so the drawer, subpanel and full simulator read
    // identically). .pg-demo-action carries margin:0 to neutralize the
    // legacy _forms.css `button { margin-top: 25px }` leak (AGENTS.md §5.2).
    return '<div class="pg-demo-banner">' +
      '<span>🎭 ' + msg + '</span>' +
      (action ? '<button type="button" class="pg-demo-action" data-wf-demo-action="apikeys">' + action + '</button>' : '') +
    '</div>';
  }

  // ════════════════════════════════════════════════════════════════
  // Drawer render — 1:1 port of the mockup's right-inspector drawer.
  // ════════════════════════════════════════════════════════════════

  // Mockup score badge: >=80 excellent (green), >=60 caution (amber), else warning (red).
  function _drawerBadgeClass(score) {
    return score >= 80 ? 'pg-drawer-badge--good' : score >= 60 ? 'pg-drawer-badge--warn' : 'pg-drawer-badge--bad';
  }

  // ─── Status row: location + score badge ─────────────────────────
  function _renderDrawerStatus(d, score) {
    var badgeIcon = score >= 80 ? '✨' : '⚠️';
    return '' +
      '<div class="pg-drawer-status">' +
        '<div class="pg-drawer-status-txt">' +
          '<div class="pg-drawer-status-title">🏕️ Pitch Guide Inspector</div>' +
          '<div class="pg-drawer-status-sub">' + _esc(d.locName) +
            (d.elev ? ' · Elev ' + _esc(d.elev) : '') +
            (d.exposure ? ' · ' + _esc(d.exposure) : '') +
          '</div>' +
        '</div>' +
        '<span class="pg-drawer-badge ' + _drawerBadgeClass(score) + '">' + badgeIcon + ' ' + score + '/100</span>' +
      '</div>';
  }

  // ─── Day scrubber (mockup widget-day-scrubber) ──────────────────
  // Native buttons with aria-pressed (AGENTS.md §5.2): a single-select day
  // switcher, not a tabpanel, so aria-pressed is the honest semantic.
  function _renderDayScrubber(days, activeIdx) {
    var html = '<div class="pg-drawer-days" role="group" aria-label="Trip days">';
    for (var i = 0; i < days.length; i++) {
      var dd = days[i];
      html += '<button type="button" class="pg-drawer-day' + (i === activeIdx ? ' active' : '') + '" data-pg-full-day="' + i + '" aria-pressed="' + (i === activeIdx ? 'true' : 'false') + '">' +
        '<span class="pg-drawer-day-name">D' + (i + 1) + '</span>' +
        '<span class="pg-drawer-day-score" style="color:' + _scoreColor(dd.score) + ';">' + dd.score + '</span>' +
      '</button>';
    }
    return html + '</div>';
  }

  // ─── Weather & wind bar with Auto-Align ─────────────────────────
  function _renderWindBar(d) {
    var speedColor = d.windSpeed > 25 ? 'var(--critical, #ef4444)' : d.windSpeed > 15 ? 'var(--warning, #f59e0b)' : 'var(--success, #10b981)';
    return '' +
      '<div class="pg-drawer-windbar">' +
        '<div class="pg-drawer-windbar-left">' +
          '<span class="pg-drawer-windbar-ico">💨</span>' +
          '<div>' +
            '<div class="pg-drawer-windbar-main"><span style="color:' + speedColor + ';">' + d.windSpeed + '</span> km/h <span class="pg-drawer-windbar-dir">' + _esc(d.windDirName) + ' · ' + Math.round(d.windDeg) + '°</span></div>' +
            '<div class="pg-drawer-windbar-sub">Gusts ' + d.gust + ' km/h · 🌡️ ' + d.temp + '°C</div>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" data-pg-align>⚡ Auto-Align</button>' +
      '</div>';
  }

  // ─── Compact campsite blueprint canvas ──────────────────────────
  // Ported from the mockup's drawerCampsiteSvg (viewBox 0 0 400 260).
  // The tent unit rotates with the heading; the door annotation tracks it;
  // the compass wind arrow points at the live wind direction.
  var _pgdSvgSeq = 0;

  function _renderDrawerCanvas(d) {
    var seq = ++_pgdSvgSeq;
    var windMark = 'pgd-m-wind-' + seq;
    var doorMark = 'pgd-m-door-' + seq;
    var rot = ((Math.round(d.optimalHeading || 0) % 360) + 360) % 360;
    var radDoor = (rot - 90) * Math.PI / 180;
    var doorX = 200 + Math.cos(radDoor) * 55;
    var doorY = 155 + Math.sin(radDoor) * 55;

    return '' +
      '<div class="pg-canvas-wrap pg-drawer-canvas">' +
        '<svg class="pg-canvas-svg pg-drawer-svg" viewBox="0 0 400 260" role="img" aria-label="Campsite blueprint — tent orientation simulator">' +
          '<defs>' +
            '<marker id="' + windMark + '" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">' +
              '<path d="M0,1 L5,3 L0,5" fill="#f87171"/>' +
            '</marker>' +
            '<marker id="' + doorMark + '" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto">' +
              '<path d="M0,1 L4,2.5 L0,4" fill="#22d3ee"/>' +
            '</marker>' +
          '</defs>' +

          // Terrain bands
          '<rect width="100%" height="100%" fill="#14223d"/>' +
          '<path d="M 0 0 L 400 0 L 400 70 Q 200 50 0 60 Z" fill="#1b3252"/>' +
          '<path d="M 0 60 Q 200 50 400 70 L 400 160 Q 220 140 0 150 Z" fill="#182e4c"/>' +

          // Natural windbreak (granite shield)
          '<g transform="translate(180, 65)">' +
            '<ellipse cx="10" cy="20" rx="35" ry="14" fill="rgba(0,0,0,0.5)"/>' +
            '<path d="M -15 5 Q 15 25 50 12 Q 65 -5 45 -22 Q 10 -25 -15 -8 Z" fill="#475569" stroke="#94a3b8" stroke-width="1.5"/>' +
            '<text x="18" y="-3" fill="#ffffff" font-size="8" font-weight="900" text-anchor="middle">🪨 GRANITE SHIELD</text>' +
          '</g>' +

          // Tree cluster
          '<g transform="translate(70, 80)">' +
            '<circle cx="0" cy="0" r="16" fill="rgba(6, 78, 59, 0.85)" stroke="#10b981" stroke-width="1.5"/>' +
            '<circle cx="16" cy="12" r="12" fill="rgba(6, 78, 59, 0.85)" stroke="#10b981" stroke-width="1.5"/>' +
            '<text x="8" y="2" fill="#a7f3d0" font-size="10" text-anchor="middle">🌲</text>' +
          '</g>' +

          // Creek + LNT buffer line
          '<path d="M 0 200 Q 60 190 100 260" fill="none" stroke="rgba(245, 158, 11, 0.4)" stroke-width="1.5" stroke-dasharray="4 3"/>' +
          '<text x="10" y="245" fill="#38bdf8" font-size="9" font-weight="800">💧 Creek (Safe 85m)</text>' +

          // Dynamic shelter unit (rotates with the heading)
          '<g class="pg-drawer-tent" data-pg-tent transform="translate(200, 155) rotate(' + rot + ')">' +
            '<polygon points="-20,-28 8,-28 12,28 -20,28" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>' +
            '<rect x="-16" y="-24" width="16" height="48" rx="2" fill="rgba(6, 182, 212, 0.3)"/>' +
            '<polygon points="-26,-34 0,-46 26,-34 32,0 26,34 -26,34 -32,0" fill="rgba(6, 182, 212, 0.3)" stroke="#06b6d4" stroke-width="1.5"/>' +
            '<line x1="0" y1="-4" x2="-26" y2="-34" stroke="#22d3ee" stroke-width="1"/>' +
            '<line x1="0" y1="-4" x2="0" y2="-46" stroke="#22d3ee" stroke-width="1.5"/>' +
            '<line x1="0" y1="-4" x2="26" y2="-34" stroke="#22d3ee" stroke-width="1"/>' +
            '<line x1="0" y1="-4" x2="26" y2="34" stroke="#22d3ee" stroke-width="1.5"/>' +
            '<line x1="0" y1="-4" x2="-26" y2="34" stroke="#22d3ee" stroke-width="1.5"/>' +
            '<circle cx="0" cy="-4" r="3.5" fill="#0891b2" stroke="#ffffff" stroke-width="1"/>' +
            '<line x1="0" y1="-46" x2="0" y2="-60" stroke="#22d3ee" stroke-width="2" marker-end="url(#' + doorMark + ')"/>' +
          '</g>' +

          // Upright door annotation (tracks the rotated door)
          '<g class="pg-drawer-door" data-pg-door transform="translate(' + doorX.toFixed(1) + ', ' + doorY.toFixed(1) + ')">' +
            '<rect x="-35" y="-9" width="70" height="18" rx="3" fill="rgba(14, 116, 144, 0.95)" stroke="#22d3ee" stroke-width="1"/>' +
            '<text x="0" y="3" fill="#ffffff" font-size="8" font-weight="800" text-anchor="middle">🚪 DOOR (LEE)</text>' +
          '</g>' +

          // Compass + live wind arrow
          '<g transform="translate(360, 45)">' +
            '<circle cx="0" cy="0" r="20" fill="rgba(11, 18, 33, 0.9)" stroke="rgba(255,255,255,0.15)" stroke-width="1"/>' +
            '<text x="0" y="-10" fill="#f87171" font-size="8" font-weight="900" text-anchor="middle">N</text>' +
            '<text x="0" y="14" fill="rgba(255,255,255,0.5)" font-size="7" font-weight="700" text-anchor="middle">S</text>' +
            '<g transform="rotate(' + d.windDeg + ')">' +
              '<line x1="0" y1="16" x2="0" y2="-14" stroke="#f87171" stroke-width="2" marker-end="url(#' + windMark + ')"/>' +
            '</g>' +
          '</g>' +
        '</svg>' +
      '</div>';
  }

  // ─── Shelter quick-selector ─────────────────────────────────────
  var _SHELTERS = [
    { key: 'bivy', label: '🛏️ Bivy' },
    { key: 'tarp', label: '📐 Tarp' },
    { key: 'normal', label: '⛺ Normal (Lanshan)' },
    { key: 'big', label: '🏕️ Big Dome' }
  ];

  function _shelterSummary(key) {
    return key === 'bivy' ? '• 4× Corner Stakes · 1× Hooped Arch Wire · No trekking poles needed.'
      : key === 'tarp' ? '• 6× Guyline Stakes · 2× Trekking Poles (125cm front / 85cm rear).'
      : key === 'big' ? '• 10-12× Heavy-Duty Stakes · 3-4 Crossing Geodesic DAC Aluminum Poles.'
      : '• 6× Total Stakes: 4 Corners + 1 Windward Apex + 1 Vestibule Peak.';
  }

  function _renderShelterPicker() {
    var html = '<div class="pg-drawer-shelter">' +
      '<div class="pg-drawer-shelter-label">⛺ Active Shelter Model</div>' +
      '<div class="pg-drawer-shelter-grid" role="group" aria-label="Shelter model">';
    for (var i = 0; i < _SHELTERS.length; i++) {
      var s = _SHELTERS[i];
      var on = s.key === 'normal';
      html += '<button type="button" class="pg-drawer-shelter-btn' + (on ? ' active' : '') + '" data-pg-shelter="' + s.key + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + s.label + '</button>';
    }
    return html + '</div></div>';
  }

  // ─── Tactical advice (mockup drawer shows up to 2 items) ────────
  function _renderDrawerAdvice(d) {
    var list = (d.advice || []).slice(0, 2);
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      html += '<div class="pg-advice-item">' +
        '<div class="pg-advice-ico pg-adv-' + _esc(a.type || 'blue') + '">' + a.ico + '</div>' +
        '<div class="pg-advice-body">' +
          '<div class="pg-advice-title">' + _esc(a.title) + '</div>' +
          '<div class="pg-advice-desc">' + _esc(a.desc) + '</div>' +
        '</div>' +
      '</div>';
    }
    return html;
  }

  // ─── Assemble the drawer HTML ───────────────────────────────────
  function _buildPanelHtml(d, demoReason) {
    var score = _computePitchScore(d);
    var rot = ((Math.round(d.optimalHeading || 0) % 360) + 360) % 360;

    return '<div class="pg-drawer">' +
      // Status row (location + score badge)
      _renderDrawerStatus(d, score) +

      // Compact day scrubber (D1–D4 with per-day scores)
      _renderDayScrubber(_fetchItineraryDays(), _activeFullDay) +

      // Weather & wind bar with Auto-Align
      _renderWindBar(d) +

      // Compact campsite blueprint canvas
      _renderDrawerCanvas(d) +

      // Manual heading slider (orientation dial)
      '<div class="pg-slider-strip pg-drawer-orient">' +
        '<span class="pg-slider-label">🔄 Manual Heading:</span>' +
        '<input type="range" class="pg-drawer-range" data-pg-rotate min="0" max="359" step="1" value="' + rot + '" aria-label="Tent orientation heading">' +
        '<strong class="pg-slider-deg pg-drawer-angle" data-pg-angle>' + rot + '° (' + _windDirName(rot) + ')</strong>' +
      '</div>' +

      // Generic shelter quick-selector
      _renderShelterPicker() +

      // Tactical advice (open)
      '<div class="pg-accordion open">' +
        '<button type="button" class="pg-accordion-head" data-pg-collapse aria-expanded="true">' +
          '<span class="pg-accordion-title">🎯 Tactical Advice</span>' +
          '<span class="pg-caret">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body">' + _renderDrawerAdvice(d) + '</div>' +
      '</div>' +

      // Staking kit summary (closed)
      '<div class="pg-accordion">' +
        '<button type="button" class="pg-accordion-head" data-pg-collapse aria-expanded="false">' +
          '<span class="pg-accordion-title">📌 Staking Specifications</span>' +
          '<span class="pg-caret">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body"><div class="pg-drawer-staking" data-pg-staking>' + _shelterSummary('normal') + '</div></div>' +
      '</div>' +
    '</div>';
  }

  // ─── Rotation — rotate tent, track door annotation, sync readouts ─
  function _setDrawerRotation(body, deg) {
    if (!body || typeof body.querySelector !== 'function') return;
    var rot = ((Math.round(deg) % 360) + 360) % 360;
    var range = body.querySelector('[data-pg-rotate]');
    var angle = body.querySelector('[data-pg-angle]');
    var tent = body.querySelector('[data-pg-tent]');
    var door = body.querySelector('[data-pg-door]');
    if (range) range.value = rot;
    if (angle) angle.textContent = rot + '° (' + _windDirName(rot) + ')';
    if (tent) tent.setAttribute('transform', 'translate(200, 155) rotate(' + rot + ')');
    if (door) {
      var radDoor = (rot - 90) * Math.PI / 180;
      var doorX = 200 + Math.cos(radDoor) * 55;
      var doorY = 155 + Math.sin(radDoor) * 55;
      door.setAttribute('transform', 'translate(' + doorX.toFixed(1) + ', ' + doorY.toFixed(1) + ')');
    }
  }

  // ─── Wire the interactive controls ──────────────────────────────
  function _bindDayScrubber(body) {
    if (!body || typeof body.querySelectorAll !== 'function') return;
    var dayBtns = body.querySelectorAll('[data-pg-full-day]');
    for (var i = 0; i < dayBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _activeFullDay = parseInt(btn.getAttribute('data-pg-full-day'), 10) || 0;
          _renderInto(body);
        });
      })(dayBtns[i]);
    }
  }

  function _bindDrawer(body, data) {
    if (!body || typeof body.querySelectorAll !== 'function') return;
    _bindDayScrubber(body);

    var range = body.querySelector('[data-pg-rotate]');
    var aligns = body.querySelectorAll('[data-pg-align]');
    var shelters = body.querySelectorAll('[data-pg-shelter]');
    var colls = body.querySelectorAll('[data-pg-collapse]');
    var i;

    // Auto-Align (wind bar) → optimal door heading for the active day.
    for (i = 0; i < aligns.length; i++) {
      aligns[i].addEventListener('click', function () {
        _setDrawerRotation(body, data.optimalHeading || 0);
      });
    }

    // Manual heading slider → rotate tent + door annotation live.
    if (range) {
      range.addEventListener('input', function () {
        _setDrawerRotation(body, parseInt(range.value, 10) || 0);
      });
    }

    // Shelter quick-selector → single-select toggle + staking summary.
    for (i = 0; i < shelters.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var j = 0; j < shelters.length; j++) {
            var on = shelters[j] === btn;
            if (shelters[j].classList) shelters[j].classList.toggle('active', on);
            shelters[j].setAttribute('aria-pressed', on ? 'true' : 'false');
          }
          var staking = body.querySelector('[data-pg-staking]');
          if (staking) staking.innerHTML = _esc(_shelterSummary(btn.getAttribute('data-pg-shelter') || 'normal'));
        });
      })(shelters[i]);
    }

    // Collapsibles (advice / staking) → toggle open + aria-expanded.
    for (i = 0; i < colls.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var card = btn.parentNode;
          var open = card && typeof card.classList === 'object' ? card.classList.toggle('open') : false;
          btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
      })(colls[i]);
    }
  }

  // ─── Shared render entry ────────────────────────────────────────
  // Fills the body with the drawer HTML, wires the controls, and prepends
  // the honest demo banner when the panel can't use live weather.
  function _renderInto(body, data) {
    if (!body) return;
    var d = data || _fetchPitchData(_activeFullDay);
    var demoReason = d.hasWeather === false ? _demoReason(d.weather) : null;
    body.innerHTML = _buildPanelHtml(d, demoReason);
    _bindDrawer(body, d);

    if (demoReason) {
      if (typeof body.insertAdjacentHTML === 'function') {
        try { body.insertAdjacentHTML('afterbegin', _demoBannerHtml(demoReason)); } catch (_) {}
      }
      var demoBtn = typeof body.querySelector === 'function' ? body.querySelector('[data-wf-demo-action]') : null;
      if (demoBtn && typeof demoBtn.addEventListener === 'function') {
        demoBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          _openApiKeys();
        });
      }
    }
  }

  // ─── Mount ──────────────────────────────────────────────────────
  function mountPitchFull(slotEl) {
    if (!slotEl) return;
    var body = typeof slotEl.querySelector === 'function' ? slotEl.querySelector('#at-insp-pitch-body') : null;
    if (!body) body = slotEl;
    _renderInto(body);
  }

  function unmountPitchFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ─── Generic subpanel mount (right-side modal overlay) ──────────
  // Used by openWidgetSubPanel / globalRightInspector.openSubPanel so
  // the full Pitch Guide can appear as a stacked overlay without
  // replacing the inspector content beneath it.
  function mountPitchSubPanel(bodyEl, props) {
    if (!bodyEl) return;
    _renderInto(bodyEl);
  }

  function unmountPitchSubPanel(bodyEl) {
    if (bodyEl) bodyEl.innerHTML = '';
  }

  // ─── Template exposure ──────────────────────────────────────────
  // Build a static template string for AT_INSPECTOR_TEMPLATE (runtime-hydrated via mount)
  var HEADER_TEMPLATE = '' +
    '<div class="at-insp-panel" id="at-insp-pitch">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon">🏕️</span>' +
        '<span class="at-insp-panel-title">Pitch Guide</span>' +
        '<span class="at-insp-panel-badge">Conditions</span>' +
      '</div>' +
      '<div id="at-insp-pitch-body"></div>' +
    '</div>';

  if (typeof window !== 'undefined') {
    window._computePitchScore = _computePitchScore;
    window.PitchFullTemplate = HEADER_TEMPLATE;
    window.mountPitchFull = mountPitchFull;
    window.unmountPitchFull = unmountPitchFull;
    window.mountPitchSubPanel = mountPitchSubPanel;
    window.unmountPitchSubPanel = unmountPitchSubPanel;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('PitchFull', {
        mount: mountPitchFull,
        unmount: unmountPitchFull
      });
    }
    if (window.globalRightInspector && typeof window.globalRightInspector.registerIfReady === 'function') {
      window.globalRightInspector.registerIfReady('pitch', function () {
        return {
          mount: mountPitchSubPanel,
          unmount: unmountPitchSubPanel
        };
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { HEADER_TEMPLATE, mountPitchFull, unmountPitchFull };
