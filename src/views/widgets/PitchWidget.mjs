/**
 * PitchWidget.mjs — dashboard grid card for Pitch Guide.
 * ======================================================
 *
 * Compact pitch-widget card for the dashboard grid. Shows:
 *   - Mini preview: quality score + wind emoji
 *   - Expanded: score ring, wind direction with simplified compass,
 *     key conditions (temp/rain), top tent-orientation tip
 *   - CTA to open full Pitch Guide inspector panel
 *
 * Mount contract:
 *   window.mountPitchWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountPitchWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext.
 *   - Uses BaseWidget.header() + BaseWidget.container() for consistent chrome.
 */

  'use strict';

  // ─── Self-contained widget CSS ───────────────────────────────────
  var PITCH_CSS = ''
    + '.widget.pitch-widget .w-h .w-title{color:var(--accent,#06b6d4)}'
    + '.pw-hero{display:flex;align-items:center;gap:14px;margin:4px 0 10px}'
    + '.pw-score-ring{position:relative;width:64px;height:64px;flex-shrink:0;display:flex;align-items:center;justify-content:center}'
    + '.pw-score-ring svg{width:64px;height:64px;transform:rotate(-90deg)}'
    + '.pw-score-ring .pw-ring-bg{fill:none;stroke:rgba(255,255,255,0.06);stroke-width:5}'
    + '.pw-score-ring .pw-ring-fg{fill:none;stroke-width:5;stroke-linecap:round;transition:stroke-dashoffset 0.6s ease}'
    + '.pw-score-center{position:absolute;display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.pw-score-num{font-family:Outfit,sans-serif;font-weight:850;font-size:20px;line-height:1;letter-spacing:-0.3px}'
    + '.pw-score-label{font-size:7px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;opacity:0.7}'
    + '.pw-info{flex:1;min-width:0}'
    + '.pw-wind-row{display:flex;align-items:center;gap:8px;margin-bottom:4px}'
    + '.pw-wind-badge{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:700}'
    + '.pw-wind-val{font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc)}'
    + '.pw-wind-unit{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600}'
    + '.pw-wind-dir{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:600}'
    + '.pw-cond-row{display:flex;gap:6px;flex-wrap:wrap}'
    + '.pw-cond-chip{display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:6px;font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06)}'
    + '.pw-tip{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;margin:8px 0 10px;border-radius:8px;background:rgba(6,182,212,0.06);border:1px solid rgba(6,182,212,0.12)}'
    + '.pw-tip-ico{font-size:14px;line-height:1.2;flex-shrink:0}'
    + '.pw-tip-body{flex:1;min-width:0}'
    + '.pw-tip-title{font-size:10px;font-weight:700;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.pw-tip-desc{font-size:9px;color:var(--text-secondary,#94a3b8);line-height:1.3;margin-top:2px}'
    + '.pw-open-btn{width:100%;padding:8px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.10);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;transition:all 0.15s ease;display:flex;align-items:center;justify-content:center;gap:6px;margin-top:2px}'
    + '.pw-open-btn:hover{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.5)}'
    + '.pw-open-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.pw-empty{padding:14px;text-align:center}'
    + '.pw-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '@media (prefers-reduced-motion:reduce){.pw-ring-fg{transition:none!important}}';

  // ─── Wind direction helpers ─────────────────────────────────────
  var WIND_DIR_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  function _windDirName(deg) {
    if (deg == null) return '—';
    var index = Math.round(deg / 22.5) % 16;
    return WIND_DIR_NAMES[index];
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

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _fetchPitchData() {
    var draft = null;
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }

    var wx = null;
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        window.__tdWeatherService.getWeatherData) {
      try {
        var origin = (draft && draft.origin) || '';
        wx = window.__tdWeatherService.getWeatherData(origin, 'detail', 'live');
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
    if (windDeg == null) windDeg = 225;
    if (windSpeed == null) windSpeed = 18;

    var temp = (wx && typeof wx.current.temp === 'number') ? Math.round(wx.current.temp) : 15;
    var rain = (wx && typeof wx.current.rain === 'number') ? wx.current.rain : 20;
    var locName = (draft && draft.origin) || 'Current Location';

    // Moon data
    var moonIllum = null;
    if (typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try {
        var moon = window.atComputeLunarPhase(draft);
        if (moon) moonIllum = moon.illumination;
      } catch (_) {}
    }

    return {
      draft: draft,
      windDeg: windDeg,
      windSpeed: windSpeed,
      windDirName: _windDirName(windDeg),
      temp: temp,
      rain: rain,
      moonIllum: moonIllum,
      locName: locName
    };
  }

  function _computePitchScore(d) {
    var score = 100;
    if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
    else if (d.windSpeed > 15) score -= 8;
    if (d.rain > 50) score -= 20;
    else if (d.rain > 30) score -= 10;
    else if (d.rain > 15) score -= 4;
    if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
    else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
    if (d.temp < 0) score -= 15;
    else if (d.temp < 5) score -= 8;
    return Math.max(15, Math.min(100, Math.round(score)));
  }

  function _renderScoreRing(score) {
    var color = _scoreColor(score);
    var label = _scoreLabel(score);
    var circum = 2 * Math.PI * 24;
    var offset = circum * (1 - score / 100);

    return '' +
      '<div class="pw-score-ring">' +
        '<svg viewBox="0 0 72 72" role="img" aria-label="Pitch quality score ' + score + ' out of 100">' +
          '<circle class="pw-ring-bg" cx="36" cy="36" r="24"/>' +
          '<circle class="pw-ring-fg" cx="36" cy="36" r="24" stroke="' + color + '" ' +
            'stroke-dasharray="' + circum + '" stroke-dashoffset="' + offset + '" ' +
            'style="filter:drop-shadow(0 0 6px ' + color + '80);"/>' +
        '</svg>' +
        '<div class="pw-score-center">' +
          '<div class="pw-score-num" style="color:' + color + ';">' + score + '</div>' +
          '<div class="pw-score-label" style="color:' + color + ';">' + label + '</div>' +
        '</div>' +
      '</div>';
  }

  function _renderWindBadge(windSpeed, windDeg, windDirName) {
    var windColor = windSpeed > 25 ? '#ef4444' : windSpeed > 15 ? '#f59e0b' : '#10b981';
    var windIntensity = windSpeed > 25 ? 'High' : windSpeed > 15 ? 'Moderate' : 'Light';

    return '' +
      '<div class="pw-wind-row">' +
        '<span class="pw-wind-badge" style="background:' + windColor + '20;border:1px solid ' + windColor + '40;color:' + windColor + ';">' +
          _esc(windIntensity) +
        '</span>' +
        '<span class="pw-wind-val">' + (windSpeed != null ? Math.round(windSpeed) : '--') + '</span>' +
        '<span class="pw-wind-unit">km/h</span>' +
        '<span class="pw-wind-dir">' + _esc(windDirName) + ' ' + (windDeg != null ? Math.round(windDeg) + '°' : '') + '</span>' +
      '</div>';
  }

  function _renderCondChips(d) {
    var windColor = d.windSpeed > 25 ? '#ef4444' : d.windSpeed > 15 ? '#f59e0b' : '#10b981';
    var tempColor = d.temp < 0 ? '#7dd3fc' : d.temp < 10 ? '#60a5fa' : d.temp > 30 ? '#f87171' : '#2dd4bf';
    var rainColor = d.rain > 50 ? '#ef4444' : d.rain > 30 ? '#f59e0b' : '#10b981';

    return '' +
      '<div class="pw-cond-row">' +
        '<span class="pw-cond-chip"><span style="color:' + windColor + ';">💨</span> ' + (d.windSpeed != null ? Math.round(d.windSpeed) : '--') + ' km/h</span>' +
        '<span class="pw-cond-chip"><span style="color:' + tempColor + ';">🌡️</span> ' + d.temp + '°C</span>' +
        '<span class="pw-cond-chip"><span style="color:' + rainColor + ';">🌧️</span> ' + (d.rain != null ? Math.round(d.rain) : '--') + '%</span>' +
      '</div>';
  }

  function _renderTopTip(d) {
    var tip = {};
    if (d.windSpeed > 25) {
      tip = { icon: '🌬️', title: 'Secure camp', desc: 'High wind — use all guylines, stake at 45°, pitch low.' };
    } else if (d.windSpeed > 15) {
      tip = { icon: '⛺', title: 'Face opening away', desc: 'Orient tent opening ' + _esc(_windDirName((d.windDeg + 180) % 360)) + ' (downwind).' };
    } else if (d.rain > 30) {
      tip = { icon: '💧', title: 'Rain protection', desc: 'Avoid low ground. Keep rainfly deployed and sealed.' };
    } else if (d.moonIllum != null && d.moonIllum > 80) {
      tip = { icon: '🌕', title: 'Bright moon', desc: 'Pack eye mask for sleep. Great for night visibility.' };
    } else {
      tip = { icon: '✨', title: 'Clear skies', desc: 'Excellent stargazing — pitch with unobstructed sky view.' };
    }

    return '' +
      '<div class="pw-tip">' +
        '<span class="pw-tip-ico" aria-hidden="true">' + tip.icon + '</span>' +
        '<div class="pw-tip-body">' +
          '<div class="pw-tip-title">' + _esc(tip.title) + '</div>' +
          '<div class="pw-tip-desc">' + _esc(tip.desc) + '</div>' +
        '</div>' +
      '</div>';
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function mountPitchWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var data = props.pitchData || _fetchPitchData();
    var score = _computePitchScore(data);
    var scoreColor = _scoreColor(score);
    var scoreLabel = _scoreLabel(score);

    // Build header with live score badge
    var metaHtml = '<span class="w-meta" style="background:' + scoreColor + '20;border:1px solid ' + scoreColor + '40;color:' + scoreColor + ';font-weight:700;">' + scoreLabel + '</span>';
    var headerHtml = window.BaseWidget.header('🏕️', 'Pitch Guide', null, {
      titleId: 'pitch-widget-title',
      metaHtml: metaHtml,
      i18nKey: 'widget.title.pitchGuide'
    });

    // Mini preview (collapsed state)
    var miniPreviewHtml = '<div class="widget-mini-preview" style="gap:10px;">' +
      '<span style="font-size:20px;" aria-hidden="true">🏕️</span>' +
      '<span data-bind="pw-mini-score" style="font-family:Outfit,sans-serif;font-weight:850;font-size:18px;color:' + scoreColor + ';">' + score + '</span>' +
      '<span data-bind="pw-mini-badge" style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:6px;background:' + scoreColor + '20;color:' + scoreColor + ';">' + scoreLabel + '</span>' +
      '<span style="margin-left:auto;font-size:12px;color:var(--text-secondary,#94a3b8);">' + _esc(data.windDirName) + '</span>' +
    '</div>';

    // Main content
    var bodyHtml = '' +
      '<div class="pw-hero">' +
        _renderScoreRing(score) +
        '<div class="pw-info">' +
          _renderWindBadge(data.windSpeed, data.windDeg, data.windDirName) +
          _renderCondChips(data) +
        '</div>' +
      '</div>' +
      _renderTopTip(data);

    slotEl.innerHTML = '<style>' + PITCH_CSS + '</style>' +
      window.BaseWidget.container(
        headerHtml + miniPreviewHtml + bodyHtml,
        'pitch-widget',
        { labelledBy: 'pitch-widget-title' }
      );


  }

  function unmountPitchWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountPitchWidget = mountPitchWidget;
    window.unmountPitchWidget = unmountPitchWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Pitch', {
        mount: mountPitchWidget,
        unmount: unmountPitchWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountPitchWidget, unmountPitchWidget };
