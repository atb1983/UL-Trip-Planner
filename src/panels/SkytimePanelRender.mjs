/**
 * SkytimePanelRender.mjs — pure render/math helpers for SkytimePanel.
 * ==================================================================
 * God-file extraction (docs/skyline-panel-ux-audit.md — C1 / P2, first slice):
 * the Skytime inspector panel owned chart rendering, day-nav labels, the
 * phase bar, the 7-day moon trend strip, and the shared sky helpers inline.
 * These are PURE functions (no DOM writes, no window.* bridges) that operate
 * on a passed-in sky payload, so they were extracted here verbatim.
 *
 * Loaded by:
 *   - index-shell.html (GAS include) BEFORE src/panels/SkytimePanel.mjs
 *   - panel-content tests as a preload, so the aliases in SkytimePanel.mjs
 *     resolve `window.__SkytimeRender` exactly as in the browser.
 *
 * Kept GAS-include compatible: classic script, no top-level import/export.
 * All helpers are pure — the only external reads are window.LunarUtils
 * and the SkyDataService module binding (same single source of truth).
 */

(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  // Single source of truth: SkyDataService (imported at the top of the shell
  // module block from /js/services/SkyDataService.mjs — shared module scope).
  function _skySvc() {
    return (typeof SkyDataService !== 'undefined' && SkyDataService) || null;
  }

  function _phaseToEmoji(phaseName) {
    var svc = _skySvc();
    return (svc && typeof svc.phaseToEmoji === 'function')
      ? svc.phaseToEmoji(phaseName) : '\ud83c\udf19';
  }

  function _parseTimeToHours(s) {
    var svc = _skySvc();
    return (svc && typeof svc.parseTimeToHours === 'function')
      ? svc.parseTimeToHours(s) : NaN;
  }

  function _formatTimeFromHours(decimalHr) {
    var svc = _skySvc();
    return (svc && typeof svc.formatTimeFromHours === 'function')
      ? svc.formatTimeFromHours(decimalHr) : '—';
  }

  /** Current time of day as a percentage across 24h (for the NOW marker). */
  function _nowPctOfDay() {
    var d = new Date();
    return ((d.getHours() + d.getMinutes() / 60) / 24) * 100;
  }

  function _elevationAt(hour, riseH, setH, peakElev) {
    if (hour < riseH || hour > setH) return -6;
    var t = (hour - riseH) / (setH - riseH);
    return Math.round(Math.sin(t * Math.PI) * (peakElev || 64));
  }

  function _buildDayLabel(offset, short) {
    var d = new Date();
    d.setDate(d.getDate() + offset);
    var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale') === 'es') ? 'es' : 'en';
    var days = locale === 'es' ? ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var months = locale === 'es' ? ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (short) {
      if (offset === 0) return S.t('panel.sky.today', 'Today');
      if (offset === 1) return S.t('panel.sky.tomorrow', 'Tomorrow');
      return days[d.getDay()] + ' ' + d.getDate();
    }
    if (offset === 0) return S.t('panel.sky.today', 'Today') + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
    if (offset === 1) return S.t('panel.sky.tomorrow', 'Tomorrow') + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
    return days[d.getDay()] + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
  }

  /** Animated sun arc (legacy; kept for the condensed/legacy surface). */
  function _buildSunArc(sky, height, dayOffset) {
    var riseH = _parseTimeToHours(sky.sunrise) || 7.23;
    var setH = _parseTimeToHours(sky.sunset) || 21.53;
    var now = new Date();
    now.setDate(now.getDate() + (dayOffset || 0));
    var nowH = now.getHours() + now.getMinutes() / 60;
    var frac = (nowH - riseH) / (setH - riseH);
    if (frac < 0) frac = 0;
    if (frac > 1) frac = 1;

    var t = frac;
    var x = (1 - t) * (1 - t) * 2 + 2 * (1 - t) * t * 50 + t * t * 98;
    var y = (1 - t) * (1 - t) * 38 + 2 * (1 - t) * t * (-8) + t * t * 38;
    var isDay = nowH >= riseH && nowH <= setH;
    var sunColor = isDay ? 'var(--sky-sunrise, #fde68a)' : 'var(--text-tertiary, #64748b)';
    var glowColor = isDay ? 'rgba(251,191,36,0.9)' : 'rgba(100,116,139,0.3)';

    return '<div class="sky-track" style="position:relative;height:' + (height || 50) + 'px;margin:6px 0 2px;">'
      + '<svg class="sky-arc" viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">'
      + '<defs><linearGradient id="skyArcGrad' + (dayOffset || 0) + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="var(--sky-noon, #fbbf24)"/><stop offset="50%" stop-color="var(--sky-day, #38bdf8)"/><stop offset="100%" stop-color="var(--warning, #f59e0b)"/></linearGradient></defs>'
      + '<path d="M2,38 Q50,-8 98,38" fill="none" stroke="url(#skyArcGrad' + (dayOffset || 0) + ')" stroke-width="1.5"/></svg>'
      + '<div class="horizon" style="position:absolute;left:0;right:0;bottom:5%;height:1px;background:rgba(255,255,255,0.12);"></div>'
      + '<div class="sky-sun" style="position:absolute;left:' + x.toFixed(1) + '%;top:' + y.toFixed(1) + '%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;'
      + 'background:' + sunColor + ';box-shadow:0 0 10px ' + glowColor + ';border:2px solid #fff;animation:skyPulse 3s ease-in-out infinite;"></div>'
      + '</div>';
  }

  /** Animated moon arc (legacy). */
  function _buildMoonArc(sky, height, dayOffset) {
    var moonriseH = _parseTimeToHours(sky.moonrise) || 20.37;
    var moonsetH = _parseTimeToHours(sky.moonset) || 8.75;
    var now = new Date();
    now.setDate(now.getDate() + (dayOffset || 0));
    var nowH = now.getHours() + now.getMinutes() / 60;
    var lunarAge = ((dayOffset || 0) + 3) % 29.53;
    var x, y, topPct;
    var lunarRise = moonriseH;
    var lunarSet = moonsetH;
    if (lunarSet < lunarRise) lunarSet += 24;
    var frac = (nowH - lunarRise) / (lunarSet - lunarRise);
    if (frac < 0) frac = 0;
    if (frac > 1) frac = 1;
    var t = frac;
    x = (1 - t) * (1 - t) * 2 + 2 * (1 - t) * t * 50 + t * t * 98;
    y = (1 - t) * (1 - t) * 38 + 2 * (1 - t) * t * (-8) + t * t * 38;
    topPct = y;
    var isUp = nowH >= lunarRise && nowH <= lunarSet;
    var moonColor = isUp ? 'var(--sky-moonUp, #e2e8f0)' : 'var(--text-tertiary, #64748b)';
    var glowColor = isUp ? 'rgba(167,139,250,0.5)' : 'rgba(100,116,139,0.2)';
    var glyph = sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙';

    return '<div class="sky-track" style="position:relative;height:' + (height || 50) + 'px;margin:4px 0 2px;">'
      + '<svg class="sky-arc" viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.5;">'
      + '<path d="M' + x.toFixed(1) + ',' + Math.max(2, topPct).toFixed(1) + ' Q50,-6 98,38" fill="none" stroke="rgba(167,139,250,0.3)" stroke-width="1" stroke-dasharray="3,3"/></svg>'
      + '<div class="sky-moon" style="position:absolute;left:' + x.toFixed(1) + '%;top:' + Math.max(2, topPct).toFixed(1) + '%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;'
      + 'background:' + moonColor + ';box-shadow:0 0 8px ' + glowColor + ';border:1px solid rgba(167,139,250,0.4);animation:moonPulse 4s ease-in-out infinite;font-size:7px;display:flex;align-items:center;justify-content:center;line-height:1;">' + glyph + '</div>'
      + '</div>';
  }

  function _buildElevationChart(sky, dayOffset) {
    var riseH = _parseTimeToHours(sky.sunrise) || 7.23;
    var setH = _parseTimeToHours(sky.sunset) || 21.53;
    var lunarRiseH = _parseTimeToHours(sky.moonrise) || 20.37;
    var lunarSetH = _parseTimeToHours(sky.moonset) || 8.75;
    if (lunarSetH < lunarRiseH) lunarSetH += 24;
    var lunarAge = ((dayOffset || 0) + 3) % 29.53;
    var lunarPeakElev = Math.round(50 + 30 * Math.sin(2 * Math.PI * lunarAge / 29.53));

    var sunPoints = [];
    var moonPoints = [];
    for (var h = 0; h <= 24; h += 0.5) {
      var sunElev = _elevationAt(h, riseH, setH, 64);
      var sx = (h / 24) * 360;
      var sy = 100 - (sunElev / 90) * 80;
      sunPoints.push({ x: sx, y: sy });

      var moonElev = _elevationAt(h, lunarRiseH, lunarSetH, lunarPeakElev);
      var mx = (h / 24) * 360;
      var my = 100 - (moonElev / 90) * 80;
      moonPoints.push({ x: mx, y: my });
    }

    var sunPath = 'M ' + sunPoints[0].x + ',' + sunPoints[0].y;
    for (var i = 1; i < sunPoints.length; i++) sunPath += ' L ' + sunPoints[i].x + ',' + sunPoints[i].y;
    var sunArea = sunPath + ' L 360,155 L 0,155 Z';

    var moonPath = 'M ' + moonPoints[0].x + ',' + moonPoints[0].y;
    for (var j = 1; j < moonPoints.length; j++) moonPath += ' L ' + moonPoints[j].x + ',' + moonPoints[j].y;

    var svg = '<svg viewBox="0 0 360 155" style="width:100%;height:auto;display:block;" data-day-offset="' + (dayOffset || 0) + '">'
      + '<defs>'
      + '<linearGradient id="skyElevGrad' + (dayOffset || 0) + '" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="var(--warning, #f59e0b)" stop-opacity="0.25"/>'
      + '<stop offset="40%" stop-color="var(--accent, #06b6d4)" stop-opacity="0.08"/>'
      + '<stop offset="100%" stop-color="var(--sky-night, #1e293b)" stop-opacity="0.0"/>'
      + '</linearGradient>'
      + '</defs>'
      + '<line x1="0" y1="80" x2="360" y2="80" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4,4" />'
      // Golden hour: the warm ~45 min after sunrise and before sunset. Shown
      // as tinted bands so the best light window is visible on the curve.
      + '<g class="sky-elev-golden">'
      + '<rect x="' + (riseH / 24 * 360).toFixed(1) + '" y="0" width="' + (0.75 / 24 * 360).toFixed(1) + '" height="155"><title>' + S.t('panel.sky.goldenHour', 'Golden hour') + '</title></rect>'
      + '<rect x="' + ((setH - 0.75) / 24 * 360).toFixed(1) + '" y="0" width="' + (0.75 / 24 * 360).toFixed(1) + '" height="155"><title>' + S.t('panel.sky.goldenHour', 'Golden hour') + '</title></rect>'
      + '</g>'
      // Sun group
      + '<g>'
      + '<path d="' + sunArea + '" fill="url(#skyElevGrad' + (dayOffset || 0) + ')" />'
      + '<path d="' + sunPath + '" fill="none" stroke="var(--warning, #f59e0b)" stroke-width="2.5" />'
      + '<circle cx="' + (12 / 24 * 360) + '" cy="' + (100 - (_elevationAt(12, riseH, setH, 64) / 90) * 80) + '" r="4.5" fill="var(--sky-sunrise, #fde68a)" stroke="var(--warning, #f59e0b)" stroke-width="1.5" />'
      + '<text x="' + (riseH / 24 * 360) + '" y="134" fill="var(--sky-noon, #fbbf24)" font-size="7" text-anchor="middle" font-family="\'Sora\',sans-serif" font-weight="700">' + _esc(sky.sunrise) + '</text>'
      + '<text x="' + (12 / 24 * 360) + '" y="134" fill="var(--sky-day, #38bdf8)" font-size="7" text-anchor="middle" font-family="\'Sora\',sans-serif" font-weight="700">' + S.t('panel.sky.noon', 'Noon') + '</text>'
      + '<text x="' + (setH / 24 * 360) + '" y="134" fill="var(--warning, #f59e0b)" font-size="7" text-anchor="middle" font-family="\'Sora\',sans-serif" font-weight="700">' + _esc(sky.sunset) + '</text>'
      + '</g>'
      // Moon group
      + '<g>'
      + '<path d="' + moonPath + '" fill="none" stroke="var(--accent-purple, #a78bfa)" stroke-width="1.5" stroke-dasharray="4,3" />'
      + '<circle cx="' + (lunarRiseH / 24 * 360) + '" cy="' + (100 - (_elevationAt(lunarRiseH, lunarRiseH, lunarSetH, lunarPeakElev) / 90) * 80) + '" r="3" fill="var(--sky-moonUp, #e2e8f0)" stroke="var(--accent-purple, #a78bfa)" stroke-width="1" />'
      + '<text x="' + (lunarRiseH / 24 * 360) + '" y="148" fill="var(--accent-purple, #a78bfa)" font-size="7" text-anchor="middle" font-family="\'Sora\',sans-serif" font-weight="700">' + S.t('panel.sky.moonrise', 'Moonrise') + '</text>'
      + '</g>'
      + '</svg>';
    return svg;
  }

  function _buildPhaseBar(sky, nowPct) {
    var riseH = _parseTimeToHours(sky.sunrise) || 7.23;
    var setH = _parseTimeToHours(sky.sunset) || 21.53;
    var moonriseH = _parseTimeToHours(sky.moonrise) || 20.37;
    var moonsetH = _parseTimeToHours(sky.moonset) || 8.75;
    if (moonsetH < moonriseH) moonsetH += 24;
    var tw = 0.75;
    var pct = function (h) { return (h / 24) * 100; };
    var nightBefore = pct(riseH - tw);
    var twAM = pct(tw);
    var goldenAM = pct(tw);
    var day = pct((setH - tw) - (riseH + tw));
    var goldenPM = pct(tw);
    var twPM = pct(tw);
    var nightAfter = 100 - (nightBefore + twAM + goldenAM + day + goldenPM + twPM);
    if (nightAfter < 0) nightAfter = 0;
    var moonStart = pct(moonriseH);
    var moonEnd = pct(moonsetH);
    if (moonStart < 0) moonStart = 0;
    if (moonEnd > 100) moonEnd = 100;
    var moonPct = moonEnd - moonStart;
    if (moonPct < 0) moonPct = 0;
    var seg = function (w, c) { return '<span style="height:100%;width:' + w.toFixed(1) + '%;background:' + c + ';"></span>'; };
    // A glowing hairline marks "right now" on today's bar so the day's
    // progress (daylight remaining, moon already up, etc.) is readable at
    // a glance. Only rendered by callers showing today (dayOffset 0).
    var nowMarker = (typeof nowPct === 'number' && !isNaN(nowPct))
      ? '<span class="sky-now-marker" data-sky-now title="' + S.t('panel.sky.now', 'Now') + '" style="left:' + Math.max(0, Math.min(100, nowPct)).toFixed(1) + '%;"></span>'
      : '';
    return '<div class="sky-phase-bar" title="' + S.t('panel.sky.periodTitle', 'Night · twilight · golden · day · moonlit') + '">'
      + seg(nightBefore, 'var(--sky-night, #1e293b)')
      + seg(twAM, 'var(--sky-twilight, #6366f1)')
      + seg(goldenAM, 'var(--warning, #f59e0b)')
      + seg(day, 'var(--sky-day, #38bdf8)')
      + seg(goldenPM, 'var(--warning, #f59e0b)')
      + seg(twPM, 'var(--sky-twilight, #6366f1)')
      + seg(nightAfter, 'var(--sky-night, #1e293b)')
      + '<span style="position:absolute;left:' + moonStart.toFixed(1) + '%;top:0;bottom:0;width:' + moonPct.toFixed(1) + '%;background:rgba(167,139,250,0.35);"></span>'
      + nowMarker
      + '</div>';
  }

  /* 7-day moon trend rendering was removed from the Skyline full panel. */
  function _buildWeekStrip() {
    var days = 7;
    var out = '<div class="sky-week-strip" data-sky-number aria-label="' + S.t('panel.sky.weekTrend', '7-day moon trend') + '">';
    for (var i = 0; i < days; i++) {
      var d = new Date();
      d.setDate(d.getDate() + i);
      var il = null;
      var glyph = '🌙';
      var pname = '';
      if (typeof window !== 'undefined' && window.LunarUtils) {
        var LU = window.LunarUtils;
        try {
          var frac = LU.lunarFrac(d.getTime());
          il = LU.lunarIllum(frac);
          glyph = LU.lunarGlyph(frac);
          pname = LU.lunarPhaseName(frac);
        } catch (_) {}
      }
      var isDark = (typeof il === 'number') && il <= 20;
      var cellCls = 'sky-ws-day' + (i === 0 ? ' sky-ws-day-today' : '') + (isDark ? ' sky-ws-dark' : '');
      var lineH = (typeof il === 'number') ? Math.max(3, ((100 - il) / 100) * 26) : 3;
      out += '<div class="' + cellCls + '" title="' + (pname || 'Moon') + (typeof il === 'number' ? ' · ' + il + '%' : '') + (isDark ? ' · ' + S.t('panel.sky.weekDark', 'dark-sky') : '') + '">'
        + '<div class="sky-ws-day-label">' + _buildDayLabel(i, true) + '</div>'
        + '<div class="sky-ws-glyph">' + glyph + '</div>'
        + '<div class="sky-ws-illum">' + (typeof il === 'number' ? il + '%' : '--') + '</div>'
        + '<div class="sky-ws-bar"><span style="height:' + lineH + 'px;opacity:' + (isDark ? '0.9' : '0.45') + ';background:' + (isDark ? 'var(--success, #10b981)' : 'var(--accent-purple, #a78bfa)') + ';"></span></div>'
        + (isDark ? '<div class="sky-ws-dark-tag" aria-hidden="true">🌌</div>' : '')
        + '</div>';
    }
    out += '</div>';
    return out;
  }

  var SkytimeRender = {
    _esc: _esc,
    _phaseToEmoji: _phaseToEmoji,
    _parseTimeToHours: _parseTimeToHours,
    _formatTimeFromHours: _formatTimeFromHours,
    _nowPctOfDay: _nowPctOfDay,
    _elevationAt: _elevationAt,
    _buildDayLabel: _buildDayLabel,
    _buildSunArc: _buildSunArc,
    _buildMoonArc: _buildMoonArc,
    _buildElevationChart: _buildElevationChart,
    _buildPhaseBar: _buildPhaseBar,
    _buildWeekStrip: _buildWeekStrip
  };

  if (typeof window !== 'undefined') {
    window.__SkytimeRender = SkytimeRender;
  }
})();