/**
 * PitchFullWidget.mjs — Pitch Guide inspector panel (rebuild v2).
 * =================================================================
 *
 * Renders a rich, visual campsite pitch guide with:
 *   - SVG compass rose with wind direction overlay
 *   - Top-down tent view showing optimal orientation
 *   - Wind/rain/temp/moon condition summary
 *   - Pitch quality score gauge
 *   - Practical tent-placement tips
 *
 * Mount contract:
 *   window.mountPitchFull(slotEl) -> fills slot.innerHTML with PitchFullTemplate + hydrates data
 *   window.unmountPitchFull(slotEl) -> clears slot
 *
 * Reads from:
 *   - window.atReadTripDraft() for trip context (origin, intensity, startDate)
 *   - window.__tdWeatherService for live wind/direction/temp data
 *   - window.atComputeLunarPhase for moon illumination
 *
 * CSS lives in ActiveTripView.html under .at-insp-pitch-* + .pg-* namespaces.
 */

  'use strict';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ─── Wind direction helpers ─────────────────────────────────────
  var WIND_DIR_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  function _windDirName(deg) {
    if (deg == null) return '—';
    var index = Math.round(deg / 22.5) % 16;
    return WIND_DIR_NAMES[index];
  }

  // ─── Fetch data ─────────────────────────────────────────────────
  function _fetchPitchData() {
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

    // Temp
    var temp = (wx && typeof wx.current.temp === 'number') ? Math.round(wx.current.temp) : 15;

    // Rain
    var rain = (wx && typeof wx.current.rain === 'number') ? wx.current.rain : 20;

    // Moon
    var moonPhase = null;
    var moonIllum = null;
    if (typeof window !== 'undefined' && window.atComputeLunarPhase) {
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

    return {
      draft: draft,
      windDeg: windDeg,
      windSpeed: windSpeed,
      windDirName: _windDirName(windDeg),
      temp: temp,
      rain: rain,
      moonPhase: moonPhase,
      moonIllum: moonIllum,
      locName: locName,
      intensity: intensity,
      // Demo/API-key strategy: expose whether live weather actually backed
      // this data so mount can label the panel honestly (mirrors Insights /
      // Score widgets). Pitch shares Weather's OpenWeather key.
      hasWeather: !!(wx && wx.current),
      weather: wx
    };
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
    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;margin-bottom:12px;border-radius:10px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.25);font-size:10px;font-weight:600;color:#fcd34d;">' +
      '<span>🎭 ' + msg + '</span>' +
      // margin:0 neutralizes the legacy _forms.css `button { margin-top: 25px }`
      // leak (AGENTS.md §5.2) so the Add API key CTA stays centered in the
      // demo banner row — mirrors the shared .panel-view-chip fix.
      (action ? '<button type="button" data-wf-demo-action="apikeys" style="margin:0;padding:2px 8px;border-radius:6px;border:1px solid rgba(245,158,11,0.4);background:rgba(245,158,11,0.12);color:#fcd34d;font-size:9px;font-weight:800;cursor:pointer;font-family:inherit;transition:all 0.15s;">' + action + '</button>' : '') +
    '</div>';
  }

  // ─── SVG Compass Rose ───────────────────────────────────────────
  function _renderCompassRose(windDeg, windSpeed) {
    var cx = 120, cy = 120, r = 90, innerR = 38;

    // Determine wind intensity for coloring
    var windColor = windSpeed > 25 ? '#ef4444' : windSpeed > 15 ? '#f59e0b' : '#10b981';
    var windIntensity = windSpeed > 25 ? 'High' : windSpeed > 15 ? 'Moderate' : 'Light';

    // Wind arrow rotation — arrow originates at the wind direction (outer edge)
    // and points TOWARD center, showing "wind is coming FROM this direction".
    var arrowAngle = windDeg;

    // Build cardinal point labels
    var cardinals = [
      { label: 'N', angle: 0 }, { label: 'NE', angle: 45 },
      { label: 'E', angle: 90 }, { label: 'SE', angle: 135 },
      { label: 'S', angle: 180 }, { label: 'SW', angle: 225 },
      { label: 'W', angle: 270 }, { label: 'NW', angle: 315 }
    ];

    function _rad(deg) { return deg * Math.PI / 180; }

    var cardinalMarkers = '';
    cardinals.forEach(function (c) {
      var a = _rad(c.angle);
      var isMain = c.label.length === 1;
      var outerX = cx + r * Math.sin(a);
      var outerY = cy - r * Math.cos(a);
      var innerX = cx + (r - (isMain ? 18 : 12)) * Math.sin(a);
      var innerY = cy - (r - (isMain ? 18 : 12)) * Math.cos(a);
      var labelR = r + (isMain ? 14 : 18);
      var labelX = cx + labelR * Math.sin(a);
      var labelY = cy - labelR * Math.cos(a);
      cardinalMarkers += '<line x1="' + outerX.toFixed(1) + '" y1="' + outerY.toFixed(1) +
        '" x2="' + innerX.toFixed(1) + '" y2="' + innerY.toFixed(1) +
        '" stroke="' + (isMain ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.3)') +
        '" stroke-width="' + (isMain ? '2.5' : '1.5') + '" stroke-linecap="round" />';
      cardinalMarkers += '<text x="' + labelX.toFixed(1) + '" y="' + (labelY + (isMain ? 4 : 3)).toFixed(1) +
        '" text-anchor="middle" fill="' + (isMain ? '#f8fafc' : 'rgba(148,163,184,0.6)') +
        '" font-family="Sora,sans-serif" font-weight="' + (isMain ? '800' : '600') +
        '" font-size="' + (isMain ? '13' : '9') + '">' + c.label + '</text>';
    });

    // Wind direction arrow — originates at wind direction (outer edge)
    // and points toward the center (tent position).
    var arrowTailR = r - 8;   // tail near outer edge
    var arrowHeadR = innerR + 8; // head near center
    var arrowTailX = cx + arrowTailR * Math.sin(_rad(arrowAngle));
    var arrowTailY = cy - arrowTailR * Math.cos(_rad(arrowAngle));
    var arrowX = cx + arrowHeadR * Math.sin(_rad(arrowAngle + 180));
    var arrowY = cy - arrowHeadR * Math.cos(_rad(arrowAngle + 180));

    // Arrowhead points — tip at arrowX (center side), barbs opening toward wind
    var headLen = 10;
    var headSpread = 7;
    var headBaseX = arrowX + headLen * Math.sin(_rad(arrowAngle));
    var headBaseY = arrowY - headLen * Math.cos(_rad(arrowAngle));
    var headLeftX = headBaseX + headSpread * Math.sin(_rad(arrowAngle + 90));
    var headLeftY = headBaseY - headSpread * Math.cos(_rad(arrowAngle + 90));
    var headRightX = headBaseX + headSpread * Math.sin(_rad(arrowAngle - 90));
    var headRightY = headBaseY - headSpread * Math.cos(_rad(arrowAngle - 90));

    // Wind exposure zones (concentric arcs colored by wind speed)
    var zoneColor = windSpeed > 25 ? 'rgba(239,68,68,0.12)' :
      windSpeed > 15 ? 'rgba(245,158,11,0.10)' :
      'rgba(16,185,129,0.08)';

    return '' +
      '<div class="pg-compass-wrap">' +
        '<svg viewBox="0 0 240 240" class="pg-compass-svg" role="img" aria-label="Wind compass rose">' +
          // Background circle
          '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="rgba(0,0,0,0.25)" stroke="rgba(255,255,255,0.06)" stroke-width="1" />' +
          // Wind exposure zone
          '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r - 4) + '" fill="' + zoneColor + '" />' +

          // Concentric rings
          '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.7) + '" fill="none" stroke="rgba(255,255,255,0.04)" stroke-width="0.5" stroke-dasharray="3 3" />' +
          '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.45) + '" fill="none" stroke="rgba(255,255,255,0.04)" stroke-width="0.5" stroke-dasharray="2 2" />' +

          // Wind direction arrow (shaft) — tail at outer edge (wind source), head near center
          '<line x1="' + arrowX.toFixed(1) + '" y1="' + arrowY.toFixed(1) +
            '" x2="' + arrowTailX.toFixed(1) + '" y2="' + arrowTailY.toFixed(1) +
            '" stroke="' + windColor + '" stroke-width="3" stroke-linecap="round" ' +
            'style="filter:drop-shadow(0 0 6px ' + windColor + '80);" />' +
          // Arrow head (pointing inward from wind direction)
          '<polygon points="' + arrowX.toFixed(1) + ',' + arrowY.toFixed(1) + ' ' +
            headLeftX.toFixed(1) + ',' + headLeftY.toFixed(1) + ' ' +
            headRightX.toFixed(1) + ',' + headRightY.toFixed(1) +
            '" fill="' + windColor + '" style="filter:drop-shadow(0 0 8px ' + windColor + ');" />' +

          // Cardinal markers
          cardinalMarkers +

          // Inner tent icon (top-down view of tent)
          // Tent body — a stylized triangle/rectangle from above
          '<g transform="translate(' + cx + ',' + cy + ')">' +
            // Tent base (rectangle)
            '<rect x="-16" y="-10" width="32" height="20" rx="4" fill="rgba(6,182,212,0.35)" stroke="#06b6d4" stroke-width="1.5" />' +
            // Tent opening indicator (triangle pointing to optimal wind-sheltered direction)
            // Opening should face AWAY from wind direction
            '<polygon points="' +
              (0) + ',' + (-14) + ' ' +
              (-5) + ',' + (-10) + ' ' +
              (5) + ',' + (-10) +
              '" fill="#06b6d4" />' +
            // Center dot
            '<circle cx="0" cy="0" r="2" fill="rgba(6,182,212,0.6)" />' +
          '</g>' +
        '</svg>' +

        // Wind info overlay
        '<div class="pg-compass-info">' +
          '<div class="pg-wind-label">' +
            '<span class="pg-wind-badge" style="background:' + windColor + '20;border-color:' + windColor + '40;color:' + windColor + ';">' +
              _esc(windIntensity) +
            '</span>' +
          '</div>' +
          '<div class="pg-wind-speed">' +
            '<span class="pg-wind-val">' + (windSpeed != null ? Math.round(windSpeed) : '--') + '</span>' +
            '<span class="pg-wind-unit">km/h</span>' +
          '</div>' +
          '<div class="pg-wind-dir"><span class="pg-dir-name">' + _esc(_windDirName(windDeg)) + '</span> · ' + Math.round(windDeg) + '°</div>' +
        '</div>' +
      '</div>';
  }

  // ─── Tent Orientation Guide ─────────────────────────────────────
  function _renderOrientationGuide(windDeg, windSpeed) {
    // Determine best opening direction (face away from wind)
    var bestOpening = (windDeg + 180) % 360;
    var bestDirName = _windDirName(bestOpening);

    // Wings/blocking direction
    var blockDirName = _windDirName(windDeg);

    var caution = windSpeed > 25 ? 'High wind — seek natural shelter!' :
      windSpeed > 15 ? 'Moderate wind — orient opening away.' :
      'Light breeze — good conditions for any orientation.';

    return '' +
      '<div class="pg-orient-wrap">' +
        '<div class="pg-orient-head">⛺ Tent Orientation</div>' +
        '<div class="pg-orient-vis">' +
          '<svg viewBox="0 0 200 80" class="pg-orient-svg" role="img" aria-label="Tent orientation diagram">' +
            // Ground line
            '<line x1="10" y1="65" x2="190" y2="65" stroke="rgba(255,255,255,0.1)" stroke-width="1" stroke-dasharray="4 3" />' +
            // Wind arrow (coming from wind direction — shown as swoosh lines)
            '<defs>' +
              '<marker id="wind-arrow" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">' +
                '<path d="M0,0 L8,3 L0,6" fill="' + (windSpeed > 25 ? '#ef4444' : windSpeed > 15 ? '#f59e0b' : '#10b981') + '" />' +
              '</marker>' +
            '</defs>' +
            // Wind swoosh lines
            '<path d="M20,35 Q35,28 50,35 Q65,42 80,35" fill="none" stroke="' + (windSpeed > 25 ? 'rgba(239,68,68,0.3)' : 'rgba(245,158,11,0.2)') + '" stroke-width="2" />' +
            '<path d="M30,45 Q45,38 60,45 Q75,52 90,45" fill="none" stroke="' + (windSpeed > 25 ? 'rgba(239,68,68,0.2)' : 'rgba(245,158,11,0.15)') + '" stroke-width="1.5" />' +
            // Wind direction label
            '<text x="55" y="24" text-anchor="middle" fill="' + (windSpeed > 25 ? '#ef4444' : windSpeed > 15 ? '#f59e0b' : '#10b981') + '" font-size="9" font-weight="700" font-family="Sora,sans-serif">Wind: ' + _esc(blockDirName) + '</text>' +
            // Tent (center) — top down view
            // Tent body
            '<rect x="82" y="30" width="36" height="28" rx="3" fill="rgba(6,182,212,0.2)" stroke="#06b6d4" stroke-width="1.5" />' +
            // Tent opening (facing away from wind)
            '<polygon points="' +
              (118) + ',' + (44) + ' ' +
              (130) + ',' + (38) + ' ' +
              (130) + ',' + (50) +
              '" fill="#06b6d4" />' +
            // Opening label
            '<text x="140" y="47" fill="rgba(255,255,255,0.6)" font-size="8" font-family="Inter,sans-serif">Opening</text>' +
          '</svg>' +
        '</div>' +
        '<div class="pg-orient-tips">' +
          '<div class="pg-orient-tip">' +
            '<span class="pg-tip-ico">🌬️</span>' +
            '<span class="pg-tip-txt">Face opening <strong>' + _esc(bestDirName) + '</strong> (away from wind)</span>' +
          '</div>' +
          '<div class="pg-orient-tip">' +
            '<span class="pg-tip-ico">🪨</span>' +
            '<span class="pg-tip-txt">Position wind-block on <strong>' + _esc(blockDirName) + '</strong> side</span>' +
          '</div>' +
        '</div>' +
        '<div class="pg-caution" style="border-color:' + (windSpeed > 25 ? '#ef4444' : windSpeed > 15 ? '#f59e0b' : '#10b981') + '40;background:' + (windSpeed > 25 ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.04)') + ';">' +
          '<span>' + caution + '</span>' +
        '</div>' +
      '</div>';
  }

  // ─── Conditions Grid ────────────────────────────────────────────
  function _renderConditions(d) {
    return '' +
      '<div class="pg-conditions-grid">' +
        '<div class="pg-cond-cell">' +
          '<div class="pg-cond-ico">🌡️</div>' +
          '<div class="pg-cond-val">' + d.temp + '°C</div>' +
          '<div class="pg-cond-label">Temperature</div>' +
        '</div>' +
        '<div class="pg-cond-cell">' +
          '<div class="pg-cond-ico">💧</div>' +
          '<div class="pg-cond-val">' + d.rain + '%</div>' +
          '<div class="pg-cond-label">Rain</div>' +
        '</div>' +
        '<div class="pg-cond-cell">' +
          '<div class="pg-cond-ico">🌙</div>' +
          '<div class="pg-cond-val">' + d.moonIllum + '%</div>' +
          '<div class="pg-cond-label">' + _esc(d.moonPhase) + '</div>' +
        '</div>' +
      '</div>';
  }

  // ─── Score Ring ─────────────────────────────────────────────────
  function _renderScore(score, demoReason) {
    var color = _scoreColor(score);
    // In demo/Limited-data modes the synthetic grade would contradict the
    // honest banner — label the ring "Preview" instead (mirrors the Score
    // widget's advice override).
    var label = demoReason ? 'Preview' : _scoreLabel(score);
    // SVG score ring — conic gradient via stroke-dasharray
    var circumference = 2 * Math.PI * 36;
    var offset = circumference * (1 - score / 100);

    return '' +
      '<div class="pg-score-wrap">' +
        '<svg viewBox="0 0 100 100" class="pg-score-svg" role="img" aria-label="Pitch quality score ' + score + ' out of 100">' +
          '<circle cx="50" cy="50" r="36" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="6" />' +
          '<circle cx="50" cy="50" r="36" fill="none" stroke="' + color + '" stroke-width="6" stroke-linecap="round" ' +
            'stroke-dasharray="' + circumference + '" stroke-dashoffset="' + offset + '" ' +
            'transform="rotate(-90 50 50)" style="filter:drop-shadow(0 0 8px ' + color + '80);transition:stroke-dashoffset 0.6s ease;" />' +
        '</svg>' +
        '<div class="pg-score-center">' +
          '<div class="pg-score-num" style="color:' + color + ';">' + score + '</div>' +
          '<div class="pg-score-label">' + label + '</div>' +
        '</div>' +
      '</div>';
  }

  // ─── Enhanced Campsite Conditions ──────────────────────────────
  // Infers terrain type, ground condition, bug risk, shade cover, and
  // water proximity from weather data + trip context + season.
  function _assessTerrainType(d) {
    // Use temperature + wind + rain as heuristic for terrain type
    if (d.temp < 5) return { type: 'alpine', icon: '🏔️', ground: 'Rocky / compacted gravel', stakeEase: 'Hard — use strong stakes' };
    if (d.rain > 40) return { type: 'forest', icon: '🌲', ground: 'Soft / loamy soil', stakeEase: 'Easy — stakes go in well' };
    if (d.windSpeed > 25) return { type: 'exposed_ridge', icon: '⛰️', ground: 'Hard-packed / thin soil', stakeEase: 'Hard — use rock stakes if needed' };
    if (d.temp > 25) return { type: 'desert', icon: '🏜️', ground: 'Sandy / loose soil', stakeEase: 'Medium — sand stakes or deadman anchors' };
    if (d.rain > 15) return { type: 'meadow', icon: '🌿', ground: 'Grassy / firm soil', stakeEase: 'Easy — good stake hold' };
    return { type: 'mixed_terrain', icon: '⛰️', ground: 'Varied terrain', stakeEase: 'Varies — test before full setup' };
  }

  function _assessBugRisk(d) {
    var risk = 'low';
    var detail = '';
    // Mosquitoes: active 15-30°C with moisture
    if (d.temp >= 15 && d.temp <= 30 && d.rain > 25) {
      risk = 'high';
      detail = 'High mosquito activity — pack repellent, keep mesh zipped';
    } else if (d.temp >= 12 && d.temp <= 32 && d.rain > 15) {
      risk = 'moderate';
      detail = 'Some bugs expected — bring repellent for dusk';
    } else if (d.temp >= 10 && d.temp <= 35 && d.rain > 5) {
      risk = 'low';
      detail = 'Low bug activity — no special precautions';
    } else {
      detail = 'Minimal bug activity — ideal conditions';
    }
    // Ticks: active 7-25°C, damp vegetation
    if (d.temp >= 7 && d.temp <= 25 && d.rain > 10) {
      detail += '. Tick caution: check socks and legs after hiking';
    }
    return { risk: risk, detail: detail };
  }

  function _assessShade(d) {
    // Infer shade from temp (hot = likely exposed, cool = likely shaded/forest)
    if (d.temp > 28) return { cover: 'minimal', icon: '☀️', desc: 'Limited natural shade — bring sun shelter' };
    if (d.temp > 22) return { cover: 'partial', icon: '⛅', desc: 'Some shade available — check site midday' };
    if (d.rain > 30) return { cover: 'forest', icon: '🌲', desc: 'Likely forested — good natural canopy' };
    if (d.temp < 8) return { cover: 'open', icon: '🏔️', desc: 'Open exposure — plan for wind & sun' };
    return { cover: 'mixed', icon: '🌳', desc: 'Mixed cover — scout the specific spot' };
  }

  function _assessWaterProximity(d) {
    if (d.rain > 40) return { proximity: 'nearby', icon: '💧', desc: 'Likely water sources nearby (streams filled)' };
    if (d.rain > 20) return { proximity: 'moderate', icon: '💧', desc: 'Moderate water availability — check map for springs' };
    if (d.temp > 30) return { proximity: 'scarce', icon: '🏜️', desc: 'Water may be scarce — carry extra or plan resupply' };
    return { proximity: 'uncertain', icon: '💧', desc: 'Check map for water sources before pitching' };
  }

  function _assessFireRisk(d) {
    if (d.temp > 28 && d.rain < 10) return { risk: 'high', icon: '🔥', desc: 'High fire danger — camp stoves only, no open flames' };
    if (d.temp > 22 && d.rain < 15) return { risk: 'moderate', icon: '🔥', desc: 'Moderate fire risk — check local restrictions' };
    if (d.rain > 30) return { risk: 'low', icon: '🔥', desc: 'Low fire risk — campfires may be permitted (check local rules)' };
    return { risk: 'uncertain', icon: '🔥', desc: 'Check local fire regulations before lighting any fire' };
  }

  function _renderCampsiteConditions(d) {
    var terrain = _assessTerrainType(d);
    var bugs = _assessBugRisk(d);
    var shade = _assessShade(d);
    var water = _assessWaterProximity(d);
    var fire = _assessFireRisk(d);

    var bugColor = bugs.risk === 'high' ? '#ef4444' : bugs.risk === 'moderate' ? '#f59e0b' : '#10b981';
    var fireColor = fire.risk === 'high' ? '#ef4444' : fire.risk === 'moderate' ? '#f59e0b' : '#10b981';

    return '' +
      '<div class="pg-campsite-section">' +
        '<div class="pg-campsite-head">🏕️ Campsite Conditions</div>' +
        '<div class="pg-campsite-grid">' +
          // Terrain type
          '<div class="pg-campsite-cell">' +
            '<div class="pg-cs-icon">' + terrain.icon + '</div>' +
            '<div class="pg-cs-info">' +
              '<div class="pg-cs-label">Terrain</div>' +
              '<div class="pg-cs-value">' + terrain.ground + '</div>' +
              '<div class="pg-cs-note">' + terrain.stakeEase + '</div>' +
            '</div>' +
          '</div>' +
          // Bug risk
          '<div class="pg-campsite-cell">' +
            '<div class="pg-cs-icon">🦟</div>' +
            '<div class="pg-cs-info">' +
              '<div class="pg-cs-label">Bugs</div>' +
              '<div class="pg-cs-value">' +
                '<span class="pg-cs-badge" style="background:' + bugColor + '20;color:' + bugColor + ';border:1px solid ' + bugColor + '30;">' +
                  _esc(bugs.risk.toUpperCase()) +
                '</span>' +
              '</div>' +
              '<div class="pg-cs-note">' + _esc(bugs.detail) + '</div>' +
            '</div>' +
          '</div>' +
          // Shade cover
          '<div class="pg-campsite-cell">' +
            '<div class="pg-cs-icon">' + shade.icon + '</div>' +
            '<div class="pg-cs-info">' +
              '<div class="pg-cs-label">Shade</div>' +
              '<div class="pg-cs-value">' + _esc(shade.cover.charAt(0).toUpperCase() + shade.cover.slice(1)) + '</div>' +
              '<div class="pg-cs-note">' + _esc(shade.desc) + '</div>' +
            '</div>' +
          '</div>' +
          // Water access
          '<div class="pg-campsite-cell">' +
            '<div class="pg-cs-icon">' + water.icon + '</div>' +
            '<div class="pg-cs-info">' +
              '<div class="pg-cs-label">Water</div>' +
              '<div class="pg-cs-value">' + _esc(water.proximity.charAt(0).toUpperCase() + water.proximity.slice(1)) + '</div>' +
              '<div class="pg-cs-note">' + _esc(water.desc) + '</div>' +
            '</div>' +
          '</div>' +
          // Fire risk
          '<div class="pg-campsite-cell">' +
            '<div class="pg-cs-icon">' + fire.icon + '</div>' +
            '<div class="pg-cs-info">' +
              '<div class="pg-cs-label">Fire Risk</div>' +
              '<div class="pg-cs-value">' +
                '<span class="pg-cs-badge" style="background:' + fireColor + '20;color:' + fireColor + ';border:1px solid ' + fireColor + '30;">' +
                  _esc(fire.risk.toUpperCase()) +
                '</span>' +
              '</div>' +
              '<div class="pg-cs-note">' + _esc(fire.desc) + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="pg-cs-footer">Conditions estimated from weather &amp; seasonal data · Always verify on-site</div>' +
      '</div>';
  }

  // ─── Tips Section ───────────────────────────────────────────────
  function _renderTips(d) {
    var tips = [];

    // Wind-based tips
    if (d.windSpeed > 25) {
      tips.push({ icon: '🌬️', title: 'Seek wind shelter', desc: 'Look for natural windbreaks — boulders, treelines, or terrain folds. Stake guylines at 45°.' });
      tips.push({ icon: '⛺', title: 'Low profile pitch', desc: 'Pitch tent as low as possible. Use all guylines and stake loops for maximum stability.' });
    } else if (d.windSpeed > 15) {
      tips.push({ icon: '🌬️', title: 'Moderate wind', desc: 'Orient tent opening away from wind. Secure loose straps and close mesh panels.' });
    } else {
      tips.push({ icon: '🎯', title: 'Calm conditions', desc: 'No wind concerns. You can orient the tent for the best view or stargazing.' });
    }

    // Rain-based tips
    if (d.rain > 40) {
      tips.push({ icon: '💧', title: 'Rain protection', desc: 'Avoid depressions and dry creek beds. Dig a small drainage trench around the tent perimeter.' });
    } else if (d.rain > 20) {
      tips.push({ icon: '💧', title: 'Showers expected', desc: 'Keep rainfly deployed and seam-sealed. Store wet gear in the vestibule.' });
    }

    // Moon-based tips
    if (d.moonIllum > 80) {
      tips.push({ icon: '🌕', title: 'Bright moon', desc: 'Pack an eye mask for better sleep. The bright moon may make stargazing less ideal, but night navigation easier.' });
    } else if (d.moonIllum > 50) {
      tips.push({ icon: '🌙', title: 'Moderate moon', desc: 'Some natural light — good for late evening camp tasks without a headlamp.' });
    } else {
      tips.push({ icon: '✨', title: 'Dark skies', desc: 'Excellent stargazing conditions. Milky Way visible — pick a spot with unobstructed sky views.' });
    }

    // Cold-based tips
    if (d.temp < 5) {
      tips.push({ icon: '❄️', title: 'Cold camp', desc: 'Use a closed-cell foam pad beneath your sleeping pad. Keep water bottles inside the tent overnight.' });
    }

    var tipsHtml = '';
    tips.forEach(function (t) {
      tipsHtml += '' +
        '<div class="pg-tip-card">' +
          '<div class="pg-tip-ico">' + t.icon + '</div>' +
          '<div class="pg-tip-body">' +
            '<div class="pg-tip-title">' + _esc(t.title) + '</div>' +
            '<div class="pg-tip-desc">' + _esc(t.desc) + '</div>' +
          '</div>' +
        '</div>';
    });

    return '' +
      '<div class="pg-tips-section">' +
        '<div class="pg-tips-head">🎯 Pitch Tips</div>' +
        '<div class="pg-tips-list">' + tipsHtml + '</div>' +
      '</div>';
  }

  // ─── Assemble full panel HTML ───────────────────────────────────
  function _buildPanelHtml(d, demoReason) {
    var score = _computePitchScore(d);
    var scoreColor = _scoreColor(score);

    return '' +
      // Hero section
      '<div class="pg-hero">' +
        '<div class="pg-hero-icon">🏕️</div>' +
        '<div class="pg-hero-info">' +
          '<div class="pg-hero-title">Pitch Guide</div>' +
          '<div class="pg-hero-sub">' + _esc(d.locName) + '</div>' +
        '</div>' +
        '<span class="pg-hero-badge" style="background:' + scoreColor + '20;border-color:' + scoreColor + '40;color:' + scoreColor + ';">' + _scoreLabel(score) + '</span>' +
      '</div>' +

      // Compass rose + score side by side
      '<div class="pg-top-row">' +
        '<div class="pg-compass-col">' +
          _renderCompassRose(d.windDeg, d.windSpeed) +
        '</div>' +
        '<div class="pg-score-col">' +
          _renderScore(score, demoReason) +
        '</div>' +
      '</div>' +

      // Tent orientation guide
      _renderOrientationGuide(d.windDeg, d.windSpeed) +

      // Conditions grid
      _renderConditions(d) +

      // Enhanced campsite conditions
      _renderCampsiteConditions(d) +

      // Tips
      _renderTips(d) +

      // Powered by note
      '<div class="pg-footer">🏕️ Pitch Guide · Wind-optimized tent placement · Conditions estimated from weather & terrain data</div>';
  }

  // ─── Mount ──────────────────────────────────────────────────────
  function mountPitchFull(slotEl) {
    if (!slotEl) return;
    var body = slotEl.querySelector('#at-insp-pitch-body');
    var data = _fetchPitchData();
    // Explicit `=== false` so a host-injected data set that predates the
    // hasWeather flag is never mislabeled as demo data.
    var demoReason = data.hasWeather === false ? _demoReason(data.weather) : null;
    var html = _buildPanelHtml(data, demoReason);
    if (!body) {
      // Fallback: if the template hasn't been rendered (no wrapper), fill the slot directly
      slotEl.innerHTML = html;
      body = slotEl;
    } else {
      body.innerHTML = html;
    }

    // Demo / API-key strategy (mirrors InsightsFullWidget / ScoreFullWidget):
    // when the pitch guide can't use live weather, prepend the honest demo
    // banner (with an Add API key CTA when the provider key is missing).
    if (demoReason) {
      if (body && typeof body.insertAdjacentHTML === 'function') {
        try { body.insertAdjacentHTML('afterbegin', _demoBannerHtml(demoReason)); } catch (_) {}
      }
      var demoBtn = body && typeof body.querySelector === 'function'
        ? body.querySelector('[data-wf-demo-action]') : null;
      if (demoBtn && typeof demoBtn.addEventListener === 'function') {
        demoBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          _openApiKeys();
        });
      }
    }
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
    var data = _fetchPitchData();
    var demoReason = data.hasWeather === false ? _demoReason(data.weather) : null;
    var html = _buildPanelHtml(data, demoReason);
    bodyEl.innerHTML = html;
    if (demoReason) {
      if (bodyEl && typeof bodyEl.insertAdjacentHTML === 'function') {
        try { bodyEl.insertAdjacentHTML('afterbegin', _demoBannerHtml(demoReason)); } catch (_) {}
      }
      var demoBtn = bodyEl && typeof bodyEl.querySelector === 'function'
        ? bodyEl.querySelector('[data-wf-demo-action]') : null;
      if (demoBtn && typeof demoBtn.addEventListener === 'function') {
        demoBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          _openApiKeys();
        });
      }
    }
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
