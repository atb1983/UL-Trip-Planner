/**
 * SkytimePanel — inspector-slot adapter for Skyline (Solar + Lunar).
 * ==============================================================
 * Unified sky trajectory panel:
 *   - Multi-day navigation (prev / today / next)
 *   - Combined 24h elevation chart with sun + moon curves
 *   - Interactive hover cursor with time + elevation tooltip
 *   - Moon phase, moonrise/moonset, lunar transit
 *   - Day-phase bar with night/twilight/golden/day segments
 *   - Clickable event cards (solar + lunar) with detail subpanel
 *   - Calendar export (ICS) for sky events
 *   - Animated sun arc + moon position dot
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

(function () {
  'use strict';

  var S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Map moon phase name (e.g. 'Waxing Gibbous') to unicode emoji glyph. */
  function _phaseToEmoji(phaseName) {
    var map = {
      'New Moon': '\ud83c\udf11',
      'Waxing Crescent': '\ud83c\udf12',
      'First Quarter': '\ud83c\udf13',
      'Waxing Gibbous': '\ud83c\udf14',
      'Full Moon': '\ud83c\udf15',
      'Waning Gibbous': '\ud83c\udf16',
      'Last Quarter': '\ud83c\udf17',
      'Waning Crescent': '\ud83c\udf18'
    };
    return map[phaseName] || '\ud83c\udf19';
  }

  function _parseTimeToHours(s) {
    if (!s || typeof s !== 'string') return NaN;
    var m = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!m) return NaN;
    var h = parseInt(m[1], 10);
    var min = parseInt(m[2], 10);
    var ampm = (m[3] || '').toUpperCase();
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return h + min / 60;
  }

  function _formatTimeFromHours(decimalHr) {
    if (decimalHr == null || isNaN(decimalHr)) return '—';
    var h = Math.floor(decimalHr);
    var m = Math.round((decimalHr - h) * 60);
    if (m >= 60) { h += 1; m -= 60; }
    var ampm = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
  }

  function _readHomeLocation() {
    try {
      var store = window.globalLocationStore;
      if (store && typeof store.getHomeLocationFlat === 'function') {
        var loc = store.getHomeLocationFlat();
        if (loc && loc.lat != null) return { name: loc.name || '', lat: loc.lat, lon: loc.lon };
      }
    } catch (_) {}
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_home_location');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.lat != null) return parsed;
      }
    } catch (_) {}
    return { name: '', lat: null, lon: null };
  }
  function _hasHomeLocation() {
    var h = _readHomeLocation();
    return h.lat != null && h.lon != null;
  }

  /** Current time of day as a percentage across 24h (for the NOW marker). */
  function _nowPctOfDay() {
    var d = new Date();
    return ((d.getHours() + d.getMinutes() / 60) / 24) * 100;
  }

  function _readSkyData() {
    var out = {
      sunrise: '—',
      sunset: '—',
      goldenHour: '—',
      moonPhase: '—',
      moonIllum: 0,
      daylightHrs: '—',
      dawn: '—',
      dusk: '—',
      solarNoon: '—',
      moonrise: '—',
      moonset: '—',
      hasHome: _hasHomeLocation(),
      stargazingQuality: 0,
      stargazingLabel: '—'
    };

    try {
      if (typeof window !== 'undefined') {
        var svc = window.AstroEventsService;
        if (svc && typeof svc.getSunTimes === 'function') {
          var times = svc.getSunTimes();
          if (times) {
            if (times.sunrise) out.sunrise = times.sunrise;
            if (times.sunset) out.sunset = times.sunset;
            if (times.goldenHour) out.goldenHour = times.goldenHour;
            if (times.moonPhase) out.moonPhase = times.moonPhase;
            if (times.moonIllum) out.moonIllum = times.moonIllum;
            if (times.moonrise) out.moonrise = times.moonrise;
            if (times.moonset) out.moonset = times.moonset;
          }
        }
      }
    } catch (_) {}

    try {
      var raw = window.localStorage && window.localStorage.getItem('td_astro_events_v3');
      if (raw) {
        var data = JSON.parse(raw);
        if (data) {
          if (data.sunrise) out.sunrise = data.sunrise;
          if (data.sunset) out.sunset = data.sunset;
          if (data.goldenHour) out.goldenHour = data.goldenHour;
          if (data.moonPhase) out.moonPhase = data.moonPhase;
          if (data.moonIllum) out.moonIllum = data.moonIllum;
          if (data.moonrise) out.moonrise = data.moonrise;
          if (data.moonset) out.moonset = data.moonset;
        }
      }
    } catch (_) {}

    // Fall back to lastApiResult.weather (populated by the trip API)
    try {
      var lar = window.lastApiResult;
      if (lar && lar.weather) {
        var day0 = lar.weather.days && lar.weather.days[0];
        if (day0) {
          if (out.sunrise === '—' && day0.sunrise) out.sunrise = day0.sunrise;
          if (out.sunset === '—' && day0.sunset) out.sunset = day0.sunset;
          if (out.moonrise === '—' && day0.moonrise) out.moonrise = day0.moonrise;
          if (out.moonset === '—' && day0.moonset) out.moonset = day0.moonset;
        }
        // Also check current weather for sunrise/sunset
        var cur = lar.weather.current;
        if (cur) {
          if (out.sunrise === '—' && cur.sunrise) out.sunrise = cur.sunrise;
          if (out.sunset === '—' && cur.sunset) out.sunset = cur.sunset;
        }
        // Golden hour: try to compute from sunset
        if (out.sunset !== '—' && out.goldenHour === '—') {
          var ghH = _parseTimeToHours(out.sunset);
          if (!isNaN(ghH)) {
            // Golden hour typically starts ~1 hour before sunset
            var ghStartH = ghH - 1;
            var ghHr = Math.floor(ghStartH);
            var ghMin = Math.round((ghStartH - ghHr) * 60);
            if (ghHr < 0) ghHr += 24;
            out.goldenHour = ghHr + ':' + (ghMin < 10 ? '0' : '') + ghMin;
          }
        }
      }
    } catch (_) {}

    // Ensure LunarUtils moon data (always available — bundled in index-shell.html)
    if (typeof window !== 'undefined' && window.LunarUtils) {
      var LU = window.LunarUtils;
      var nowLU = Date.now();
      var frac = LU.lunarFrac(nowLU);
      if (out.moonPhase === '—') out.moonPhase = LU.lunarPhaseName(frac);
      if (!out.moonIllum) out.moonIllum = LU.lunarIllum(frac);
      // Format moonrise/moonset from LunarUtils' 24h "HH:MM" to app's 12h format
      var rs = LU.lunarRiseSet(frac);
      if (out.moonrise === '—' && rs && rs.moonrise) {
        var mrH = _parseTimeToHours(rs.moonrise);
        out.moonrise = !isNaN(mrH) ? _formatTimeFromHours(mrH) : rs.moonrise;
      }
      if (out.moonset === '—' && rs && rs.moonset) {
        var msH = _parseTimeToHours(rs.moonset);
        out.moonset = !isNaN(msH) ? _formatTimeFromHours(msH) : rs.moonset;
      }
    }

    // ── LAST-RESORT: compute sunrise/sunset from astronomical declination math & latitude ──
    // Runs BEFORE daylight/derived computation so derived fields are also populated.
    if (out.sunrise === '—' || out.sunset === '—') {
      var doyNow = new Date();
      var doyStart = new Date(doyNow.getFullYear(), 0, 0);
      var doy = Math.floor((doyNow - doyStart) / 86400000);

      var homeLoc = _readHomeLocation();
      var userLat = (homeLoc && homeLoc.lat != null) ? homeLoc.lat : 40.0;
      var declination = 23.45 * Math.sin(2 * Math.PI * (284 + doy) / 365) * (Math.PI / 180);
      var latRad = userLat * (Math.PI / 180);

      var cosH = -Math.tan(latRad) * Math.tan(declination);
      cosH = Math.max(-1, Math.min(1, cosH));
      var hourAngle = Math.acos(cosH) * (180 / Math.PI);
      var dlHrs = (2 * hourAngle) / 15;

      var riseDec = 12 - (dlHrs / 2);
      var setDec = 12 + (dlHrs / 2);
      if (out.sunrise === '—') out.sunrise = _formatTimeFromHours(riseDec);
      if (out.sunset === '—') out.sunset = _formatTimeFromHours(setDec);
    }

    if (out.sunrise && out.sunset) {
      var riseH = _parseTimeToHours(out.sunrise);
      var setH = _parseTimeToHours(out.sunset);
      if (!isNaN(riseH) && !isNaN(setH)) {
        var diff = setH - riseH;
        if (diff < 0) diff += 24;
        var hrs = Math.floor(diff);
        var mins = Math.round((diff - hrs) * 60);
        out.daylightHrs = hrs + 'h ' + (mins < 10 ? '0' : '') + mins + 'm';

        // ── Compute derived values from sunrise/sunset ──
        if (out.dawn === '—') out.dawn = _formatTimeFromHours(riseH - 0.5);
        if (out.dusk === '—') out.dusk = _formatTimeFromHours(setH + 0.5);
        if (out.solarNoon === '—') out.solarNoon = _formatTimeFromHours((riseH + setH) / 2);
        if (out.goldenHour === '—') out.goldenHour = _formatTimeFromHours(setH - 1.0);
      }
    }

    // ── Stargazing quality ──
    // Compute a sky-quality score (0-100) based on moon illumination and time of day.
    // Lower moon illumination = better for stargazing.
    // Nighttime = better than daytime.
    var nowH = new Date().getHours() + new Date().getMinutes() / 60;
    var sunriseH = _parseTimeToHours(out.sunrise);
    var sunsetH = _parseTimeToHours(out.sunset);
    var isNight = true;
    if (!isNaN(sunriseH) && !isNaN(sunsetH)) {
      isNight = (nowH < sunriseH || nowH > sunsetH);
    }
    // Base quality: moon illumination (inverted, weighted 70%)
    var moonScore = 100 - (out.moonIllum || 0);
    // Day/night bonus: night adds up to 30 points
    var timeBonus = isNight ? 30 : 0;
    var rawScore = Math.round(moonScore * 0.7 + timeBonus);
    out.stargazingQuality = Math.max(0, Math.min(100, rawScore));
    if (out.stargazingQuality >= 85) out.stargazingLabel = S.t('panel.sky.stargazingExcellent', 'Excellent');
    else if (out.stargazingQuality >= 65) out.stargazingLabel = S.t('panel.sky.stargazingGood', 'Good');
    else if (out.stargazingQuality >= 40) out.stargazingLabel = S.t('panel.sky.stargazingFair', 'Fair');
    else out.stargazingLabel = S.t('panel.sky.stargazingPoor', 'Poor');
    out.stargazingColor = out.stargazingLabel === 'Excellent' ? 'var(--success, #10b981)'
      : out.stargazingLabel === 'Good' ? 'var(--accent, #06b6d4)'
      : out.stargazingLabel === 'Fair' ? 'var(--warning, #f59e0b)' : 'var(--critical, #ef4444)';

    return out;
  }

  function _elevationAt(hour, riseH, setH, peakElev) {
    if (hour < riseH || hour > setH) return -6;
    var t = (hour - riseH) / (setH - riseH);
    return Math.round(Math.sin(t * Math.PI) * (peakElev || 64));
  }

  function _computeDayData(dayOffset) {
    var base = _readSkyData();
    // Approximate moon phase/illumination for the offset day
    if (typeof window !== 'undefined' && window.LunarUtils) {
      var LU = window.LunarUtils;
      var targetDate = Date.now() + (dayOffset || 0) * 86400000;
      var frac = LU.lunarFrac(targetDate);
      base.moonPhase = LU.lunarPhaseName(frac);
      base.moonIllum = LU.lunarIllum(frac);
      var rs = LU.lunarRiseSet(frac);
      if (base.moonrise === '—' || dayOffset !== 0) base.moonrise = rs.moonrise;
      if (base.moonset === '—' || dayOffset !== 0) base.moonset = rs.moonset;
    }
    // Recompute stargazing quality with the offset moon data
    var nowH = new Date().getHours() + new Date().getMinutes() / 60;
    var sunriseH = _parseTimeToHours(base.sunrise);
    var sunsetH = _parseTimeToHours(base.sunset);
    var isNight = true;
    if (!isNaN(sunriseH) && !isNaN(sunsetH)) {
      isNight = (nowH < sunriseH || nowH > sunsetH);
    }
    var moonScore = 100 - (base.moonIllum || 0);
    var timeBonus = isNight ? 30 : 0;
    var rawScore = Math.round(moonScore * 0.7 + timeBonus);
    base.stargazingQuality = Math.max(0, Math.min(100, rawScore));
    if (base.stargazingQuality >= 85) base.stargazingLabel = S.t('panel.sky.stargazingExcellent', 'Excellent');
    else if (base.stargazingQuality >= 65) base.stargazingLabel = S.t('panel.sky.stargazingGood', 'Good');
    else if (base.stargazingQuality >= 40) base.stargazingLabel = S.t('panel.sky.stargazingFair', 'Fair');
    else base.stargazingLabel = S.t('panel.sky.stargazingPoor', 'Poor');
    base.stargazingColor = base.stargazingLabel === 'Excellent' ? 'var(--success, #10b981)'
      : base.stargazingLabel === 'Good' ? 'var(--accent, #06b6d4)'
      : base.stargazingLabel === 'Fair' ? 'var(--warning, #f59e0b)' : 'var(--critical, #ef4444)';
    return base;
  }

  function _buildDayLabel(offset, short) {
    var d = new Date();
    d.setDate(d.getDate() + offset);
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (short) {
      if (offset === 0) return S.t('panel.sky.today', 'Today');
      if (offset === 1) return S.t('panel.sky.tomorrow', 'Tomorrow');
      return days[d.getDay()] + ' ' + d.getDate();
    }
    if (offset === 0) return S.t('panel.sky.today', 'Today') + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
    if (offset === 1) return S.t('panel.sky.tomorrow', 'Tomorrow') + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
    return days[d.getDay()] + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
  }

  function _buildDayNav(activeOffset) {
    // Simple prev/current/next navigation (matching lunar forecast pattern).
    var d = new Date();
    d.setDate(d.getDate() + activeOffset);
    var days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var dayLabel = activeOffset === 0 ? S.t('panel.sky.today', 'Today') : activeOffset === 1 ? S.t('panel.sky.tomorrow', 'Tomorrow') : days[d.getDay()];
    var dateLabel = months[d.getMonth()] + ' ' + d.getDate();
    var leftDisabled = activeOffset <= -3;
    return '<div class="sky-nav-bar">'
      + '<button class="sky-nav-bar-btn' + (leftDisabled ? ' sky-nav-bar-btn--disabled' : '') + '" id="sky-nav-prev" type="button"' + (leftDisabled ? ' disabled' : '') + '><span aria-hidden="true">◀</span> ' + S.t('panel.sky.prev', 'Prev') + '</button>'
      + '<span class="sky-nav-bar-label"><span aria-hidden="true">📅</span> ' + dayLabel + ' · ' + dateLabel + '</span>'
      + '<button class="sky-nav-bar-btn sky-nav-bar-btn--right" id="sky-nav-next" type="button">' + S.t('panel.sky.next', 'Next') + ' <span aria-hidden="true">▶</span></button>'
      + '</div>';
  }

  function _buildSkyStyle() {
    return '';
  }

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

  function _buildMoonArc(sky, height, dayOffset) {
    var moonriseH = _parseTimeToHours(sky.moonrise) || 20.37;
    var moonsetH = _parseTimeToHours(sky.moonset) || 8.75;
    var now = new Date();
    now.setDate(now.getDate() + (dayOffset || 0));
    var nowH = now.getHours() + now.getMinutes() / 60;
    var lunarAge = ((dayOffset || 0) + 3) % 29.53;
    var lunarPeak = 50 + 30 * Math.sin(2 * Math.PI * lunarAge / 29.53);
    var lunarRise = moonriseH;
    var lunarSet = moonsetH;
    if (lunarSet < lunarRise) lunarSet += 24;
    var frac = (nowH - lunarRise) / (lunarSet - lunarRise);
    if (frac < 0) frac = 0;
    if (frac > 1) frac = 1;
    var t = frac;
    var x = (1 - t) * (1 - t) * 2 + 2 * (1 - t) * t * 50 + t * t * 98;
    var y = (1 - t) * (1 - t) * 38 + 2 * (1 - t) * t * (-8) + t * t * 38;
    var topPct = y;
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
      // Sun group — hidden in Night mode via data-sky-type filter
      + '<g data-sky-type="sun">'
      + '<path d="' + sunArea + '" fill="url(#skyElevGrad' + (dayOffset || 0) + ')" />'
      + '<path d="' + sunPath + '" fill="none" stroke="var(--warning, #f59e0b)" stroke-width="2.5" />'
      + '<circle cx="' + (12 / 24 * 360) + '" cy="' + (100 - (_elevationAt(12, riseH, setH, 64) / 90) * 80) + '" r="4.5" fill="var(--sky-sunrise, #fde68a)" stroke="var(--warning, #f59e0b)" stroke-width="1.5" />'
      + '<text x="' + (riseH / 24 * 360) + '" y="134" fill="var(--sky-noon, #fbbf24)" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">' + _esc(sky.sunrise) + '</text>'
      + '<text x="' + (12 / 24 * 360) + '" y="134" fill="var(--sky-day, #38bdf8)" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">' + S.t('panel.sky.noon', 'Noon') + '</text>'
      + '<text x="' + (setH / 24 * 360) + '" y="134" fill="var(--warning, #f59e0b)" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">' + _esc(sky.sunset) + '</text>'
      + '</g>'
      // Moon group — hidden in Day mode via data-sky-type filter
      + '<g data-sky-type="moon">'
      + '<path d="' + moonPath + '" fill="none" stroke="var(--accent-purple, #a78bfa)" stroke-width="1.5" stroke-dasharray="4,3" />'
      + '<circle cx="' + (lunarRiseH / 24 * 360) + '" cy="' + (100 - (_elevationAt(lunarRiseH, lunarRiseH, lunarSetH, lunarPeakElev) / 90) * 80) + '" r="3" fill="var(--sky-moonUp, #e2e8f0)" stroke="var(--accent-purple, #a78bfa)" stroke-width="1" />'
      + '<text x="' + (lunarRiseH / 24 * 360) + '" y="148" fill="var(--accent-purple, #a78bfa)" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">' + S.t('panel.sky.moonrise', 'Moonrise') + '</text>'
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
      + '<span data-sky-type="moon" style="position:absolute;left:' + moonStart.toFixed(1) + '%;top:0;bottom:0;width:' + moonPct.toFixed(1) + '%;background:rgba(167,139,250,0.35);"></span>'
      + nowMarker
      + '</div>';
  }


    function _buildHourlyCards(dayOffset) {
    var sky = _computeDayData(dayOffset || 0);
    var riseH = _parseTimeToHours(sky.sunrise) || 6;
    var setH = _parseTimeToHours(sky.sunset) || 18;
    var moonEmoji = sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙';
    var isFullMoon = sky.moonPhase && sky.moonPhase.indexOf('Full') !== -1;
    var showStars = !isFullMoon;
    // Determine the current hour for the "NOW" indicator
    var nowHour = new Date().getHours();
    var isToday = (dayOffset || 0) === 0;
    // If showing a different day, no hour is "now"
    var nowHourMark = isToday ? nowHour : -1;

    var html = '<div class="sky-hourly-scroll" id="sky-hourly-scroll">';
    for (var h = 0; h < 24; h++) {
      var isDay = h >= riseH && h <= setH;
      var isTwilight = (h >= riseH - 0.75 && h < riseH) || (h > setH && h <= setH + 0.75);
      var isNight = !isDay && !isTwilight;
      var bgClass = isNight ? 'sky-hr-night' : (isTwilight ? 'sky-hr-twilight' : 'sky-hr-day');

      // Sun elevation at this hour
      var sunElev = _elevationAt(h, riseH, setH, 64);
      var sunPct = Math.max(0, Math.min(100, ((sunElev + 6) / 90) * 100));
      // Moon elevation at this hour
      var moonriseH = _parseTimeToHours(sky.moonrise) || 20;
      var moonsetH = _parseTimeToHours(sky.moonset) || 8;
      if (moonsetH < moonriseH) moonsetH += 24;
      var moonElev = _elevationAt(h, moonriseH, moonsetH, 50);
      var moonPct = Math.max(0, Math.min(100, ((moonElev + 6) / 90) * 100));

      var h12 = h % 12 || 12;
      var ampm = h < 12 ? 'AM' : 'PM';
      var timeStr = h12 + (h % 2 === 0 ? ':00' : ':30') + ' ' + ampm;

      var period = isNight ? 'night' : (isTwilight ? 'twilight' : 'day');
      var nowCls = h === nowHourMark ? ' sky-hr-now' : '';
      html += '<div class="sky-hr-card ' + bgClass + nowCls + '" data-hr-hour="' + h + '" data-hr-sun-elev="' + sunElev + '" data-hr-moon-elev="' + moonElev + '" data-hr-period="' + period + '" role="button" tabindex="0" title="' + timeStr + ' · Sun ' + sunElev + '° · Moon ' + moonElev + '°">';
      // Time label (show on every card)
      html += '<div class="sky-hr-time">' + h12 + ':' + (h % 2 === 0 ? '00' : '30') + ' ' + ampm + '</div>';
      // Sun indicator
      html += '<div class="sky-hr-body">';
      if (isDay || isTwilight) {
        var sunY = 100 - sunPct;
        html += '<div class="sky-hr-sun" data-sky-type="sun" style="bottom:' + sunY + '%;opacity:' + (isTwilight ? 0.4 : (sunElev > 0 ? 1 : 0.3)) + ';">☀️</div>';
      }
      // Moon indicator
      var moonY = 100 - moonPct;
      html += '<div class="sky-hr-moon" data-sky-type="moon" style="bottom:' + moonY + '%;opacity:' + (moonElev > -6 ? 0.9 : 0.15) + ';">' + moonEmoji + '</div>';
      // Stars (night cards, not full moon)
      if (isNight && showStars) {
        html += '<div class="sky-hr-stars" data-sky-type="moon" style="opacity:' + (sky.moonIllum < 50 ? 0.8 : 0.3) + ';">✦ ✧ ✦</div>';
      }
      // Elevation bar
      html += '<div class="sky-hr-elev-bar" data-sky-type="sun" style="height:' + Math.max(2, sunPct) + '%;background:' + (isDay ? 'rgba(251,191,36,0.5)' : 'rgba(148,163,184,0.3)') + ';"></div>';
      html += '</div>';
      // Sun/moon elevation numbers
      html += '<div class="sky-hr-elev-label" data-sky-type="sun">' + (h === Math.round(riseH) ? '🌅' : h === Math.round(setH) ? '🌇' : '' ) + '</div>';
      html += '</div>';
    }
    html += '</div>'
      // Day summary strip under the cards — quick glance at the key times
      + '<div class="sky-cards-summary">'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">☀️</span> ' + S.t('panel.sky.daylight', 'Daylight') + ' <b>' + _esc(sky.daylightHrs) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">✨</span> ' + S.t('panel.sky.goldenHour', 'Golden Hour') + ' <b>' + _esc(sky.goldenHour) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">🌙</span> ' + S.t('panel.sky.moonrise', 'Moonrise') + ' <b>' + _esc(sky.moonrise) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">🌇</span> ' + S.t('panel.sky.moonset', 'Moonset') + ' <b>' + _esc(sky.moonset) + '</b></span>'
      + '</div>';
    return html;
  }

  function _buildTableView(dayOffset) {
    var sky = _computeDayData(dayOffset || 0);
    var riseH = _parseTimeToHours(sky.sunrise) || 6;
    var setH = _parseTimeToHours(sky.sunset) || 18;
    var moonEmoji = sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙';
    var nowHourMark = (dayOffset || 0) === 0 ? new Date().getHours() : -1;

    var html = '<div class="sky-table-wrap"><table class="sky-table">'
      + '<thead><tr>'
      + '<th class="sky-tbl-th-time">' + S.t('panel.sky.tableTime', 'Time') + '</th>'
      + '<th class="sky-tbl-th-period">' + S.t('panel.sky.tablePeriod', 'Period') + '</th>'
      // Headers carry data-sky-type so the SHOW filter collapses whole
      // columns (header + cells) instead of leaving orphaned headers.
      + '<th class="sky-tbl-th-elev" data-sky-type="sun">☀️</th>'
      + '<th class="sky-tbl-th-elev" data-sky-type="moon">🌙</th>'
      + '<th class="sky-tbl-th-elev-bar" data-sky-type="sun">' + S.t('panel.sky.tableSunArc', 'Sun Arc') + '</th>'
      + '<th class="sky-tbl-th-ev">' + S.t('panel.sky.tableEvent', 'Event') + '</th>'
      + '</tr></thead><tbody>';

    for (var h = 0; h < 24; h++) {
      var isDay = h >= riseH && h <= setH;
      var isTwilight = (h >= riseH - 0.75 && h < riseH) || (h > setH && h <= setH + 0.75);
      var isNight = !isDay && !isTwilight;

      var sunElev = _elevationAt(h, riseH, setH, 64);
      var moonriseH = _parseTimeToHours(sky.moonrise) || 20;
      var moonsetH = _parseTimeToHours(sky.moonset) || 8;
      if (moonsetH < moonriseH) moonsetH += 24;
      var moonElev = _elevationAt(h, moonriseH, moonsetH, 50);

      var h12 = h % 12 || 12;
      var ampm = h < 12 ? 'AM' : 'PM';
      var timeStr = h12 + ':00 ' + ampm;
      var period = isNight ? 'night' : (isTwilight ? 'twilight' : 'day');
      var periodLabel = isNight ? S.t('panel.sky.periodNight', '🌙 Night') : (isTwilight ? S.t('panel.sky.periodTwilight', '🌆 Twilight') : S.t('panel.sky.periodDay', '☀️ Day'));
      var periodColor = isNight ? 'var(--sky-twilight, #6366f1)' : (isTwilight ? 'var(--accent-purple, #a78bfa)' : 'var(--warning, #f59e0b)');

      // Event marker at matching hours
      var eventIcon = '';
      if (h === Math.round(riseH)) eventIcon = '🌅';
      else if (h === Math.round(setH)) eventIcon = '🌇';
      else if (h === 12) eventIcon = '☀️';
      else if (h === Math.round(moonriseH)) eventIcon = '🌙';
      else if (h === Math.round(moonsetH)) eventIcon = '🌘';

      // Elevation bar percentage (0-100 for visual fill)
      var sunPct = Math.max(0, Math.min(100, ((sunElev + 6) / 90) * 100));

      var rowCls = 'sky-tbl-row';
      if (isNight) rowCls += ' sky-tbl-row-night';
      else if (isTwilight) rowCls += ' sky-tbl-row-twilight';
      if (h === nowHourMark) rowCls += ' sky-tbl-row-now';

      html += '<tr class="' + rowCls + '" data-hr-hour="' + h + '" data-hr-sun-elev="' + sunElev + '" data-hr-moon-elev="' + moonElev + '" data-hr-period="' + period + '" role="button" tabindex="0">'
        + '<td class="sky-tbl-td-time"><span class="sky-tbl-time-text">' + timeStr + '</span></td>'
        + '<td class="sky-tbl-td-period"><span class="sky-tbl-period-dot" style="background:' + periodColor + ';"></span><span class="sky-tbl-period-label">' + periodLabel + '</span></td>'
        + '<td class="sky-tbl-td-elev" data-sky-type="sun"><span class="sky-tbl-elev-val ' + (sunElev > 0 ? 'sky-tbl-elev-up' : 'sky-tbl-evel-down') + '">' + sunElev + '°</span></td>'
        + '<td class="sky-tbl-td-elev" data-sky-type="moon"><span class="sky-tbl-elev-val ' + (moonElev > 0 ? 'sky-tbl-elev-up' : 'sky-tbl-evel-down') + '">' + moonElev + '°</span></td>'
        + '<td class="sky-tbl-td-bar" data-sky-type="sun"><div class="sky-tbl-bar-track"><span class="sky-tbl-bar-fill" style="height:' + Math.max(2, sunPct) + '%;background:' + (isDay ? 'rgba(251,191,36,0.6)' : 'rgba(148,163,184,0.3)') + ';"></span></div></td>'
        + '<td class="sky-tbl-td-ev" data-sky-type="' + (eventIcon === '🌙' || eventIcon === '🌘' ? 'moon' : 'sun') + '">' + (eventIcon ? '<span class="sky-tbl-ev-icon">' + eventIcon + '</span>' : '') + '</td>'
        + '</tr>';
    }

    html += '</tbody></table></div>';
    return html;
  }

  // ── Shared tooltip element (created once, positioned over card on hover) ──
  var _hourlyTooltipEl = null;
  var _tooltipDocHandler = null;

  function _showHourlyTooltip(cardEl) {
    if (!cardEl) return;
    var hour = parseInt(cardEl.getAttribute('data-hr-hour'), 10);
    if (isNaN(hour)) return;
    var sunElev = cardEl.getAttribute('data-hr-sun-elev') || '—';
    var moonElev = cardEl.getAttribute('data-hr-moon-elev') || '—';
    var period = cardEl.getAttribute('data-hr-period') || 'day';
    var h12 = hour % 12 || 12;
    var ampm = hour < 12 ? 'AM' : 'PM';
    var timeStr = h12 + ':00 ' + ampm;
    var periodLabel = period === 'night' ? '🌙 Night' : period === 'twilight' ? '🌆 Twilight' : '☀️ Day';
    var periodIcon = period === 'night' ? '🌙' : (period === 'twilight' ? '🌆' : '☀️');
    // Determine best-for text
    var bestFor = parseInt(sunElev) > 40 ? S.t('panel.sky.hikingNav', 'Great for hiking & navigation')
      : parseInt(sunElev) > 0 ? S.t('panel.sky.morningWalks', 'Good for morning/evening walks')
      : parseInt(moonElev) > 30 ? S.t('panel.sky.moonlitHikes', 'Bright night — fine for moonlit hikes')
      : parseInt(moonElev) > 0 ? S.t('panel.sky.nightHiking', 'Moon visible — fair for night hiking')
      : S.t('panel.sky.excellentStargazing', 'Excellent for stargazing');
    // Period dot color
    var dotColor = period === 'night' ? 'var(--sky-twilight, #6366f1)' : (period === 'twilight' ? 'var(--accent-purple, #a78bfa)' : 'var(--warning, #f59e0b)');

    _hideHourlyTooltip();
    var el = document.createElement('div');
    el.className = 'sky-hr-tooltip';
    el.innerHTML = '<div class="sky-ht-header">'
      + '<span class="sky-ht-icon">' + periodIcon + '</span>'
      + '<span class="sky-ht-time">' + timeStr + '</span>'
      + '<span class="sky-ht-period" style="background:color-mix(in srgb, ' + dotColor + ' 12%, transparent);color:' + dotColor + ';border:1px solid color-mix(in srgb, ' + dotColor + ' 25%, transparent);">' + periodLabel + '</span>'
      + '</div>'
      + '<div class="sky-ht-body">'
      + '<span class="sky-ht-stat sky-ht-sun"><span class="sky-ht-ico">☀️</span> <strong>' + sunElev + '°</strong> ' + S.t('panel.sky.elevation', 'elevation') + '</span>'
      + '<span class="sky-ht-stat sky-ht-moon"><span class="sky-ht-ico">🌙</span> <strong>' + moonElev + '°</strong> ' + S.t('panel.sky.elevation', 'elevation') + '</span>'
      + '</div>'
      + '<div class="sky-ht-footer">' + bestFor + '</div>';
    // Measure before positioning: temporarily render with visibility:hidden to get true height
    el.style.cssText = 'visibility:hidden;position:fixed;left:-9999px;top:0;';
    document.body.appendChild(el);
    var tipH = el.offsetHeight || 110;
    document.body.removeChild(el);
    // Now render for real at the correct position
    el.style.cssText = '';
    document.body.appendChild(el);
    _hourlyTooltipEl = el;
    // Position the tooltip above or below the card
    var rect = cardEl.getBoundingClientRect();
    var tipW = 220;
    var left = Math.max(8, Math.min(window.innerWidth - tipW - 8, rect.left + rect.width / 2 - tipW / 2));
    var top = rect.top - tipH - 10;
    if (top < 8) top = rect.bottom + 10;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.position = 'fixed';
  }

  function _hideHourlyTooltip() {
    if (_hourlyTooltipEl) {
      _hourlyTooltipEl.remove();
      _hourlyTooltipEl = null;
    }
    // Clean up orphaned doc listener
    if (_tooltipDocHandler) {
      document.removeEventListener('click', _tooltipDocHandler);
      _tooltipDocHandler = null;
    }
  }

  function _isNarrowViewport() {
    return typeof window !== 'undefined' && window.innerWidth < 768;
  }

  function _openHourlyDetail(cardEl) {
    if (!cardEl) return;
    var hour = parseInt(cardEl.getAttribute('data-hr-hour'), 10);
    if (isNaN(hour)) return;
    var sunElev = cardEl.getAttribute('data-hr-sun-elev') || '—';
    var moonElev = cardEl.getAttribute('data-hr-moon-elev') || '—';
    var period = cardEl.getAttribute('data-hr-period') || 'day';

    var h12 = hour % 12 || 12;
    var ampm = hour < 12 ? 'AM' : 'PM';
    var timeStr = h12 + ':00 ' + ampm;

    var periodLabel = period === 'night' ? '🌙 Night' : period === 'twilight' ? '🌆 Twilight' : '☀️ Day';
    var periodDesc = period === 'night' ? S.t('panel.sky.descNight', 'Darkness — ideal for stargazing and night hikes.')
      : period === 'twilight' ? S.t('panel.sky.descTwilight', 'Soft transitional light — great for golden hour photography.')
      : S.t('panel.sky.descDay', 'Full daylight — bright conditions for hiking and navigation.');
    var bestFor = parseInt(sunElev) > 40 ? S.t('panel.sky.peakSunlight', 'Peak sunlight — great for hiking, navigation, solar charging')
      : parseInt(sunElev) > 0 ? S.t('panel.sky.lowAngleSun', 'Low-angle sun — good for photography, morning/evening walks')
      : parseInt(moonElev) > 30 ? S.t('panel.sky.highMoon', 'High moon — bright night, good for moonlit hikes')
      : parseInt(moonElev) > 0 ? S.t('panel.sky.moonVisible', 'Moon visible — fair for night hiking')
      : S.t('panel.sky.darkSkies', 'Dark skies — excellent for stargazing and astrophotography');

    var icon = period === 'night' ? '🌙' : (period === 'twilight' ? '🌆' : '☀️');
    var detailHtml = '<div class="sky-detail-root sky-detail-hourly">'
      // Header
      + '<div class="sky-detail-header sky-detail-hdr-v2">'
      +   '<div class="pp-flex-1">'
      +     '<div class="sky-detail-title">' + timeStr + '</div>'
      +     '<span class="sky-detail-type-pill">' + periodLabel + '</span>'
      +   '</div>'
      + '</div>'
      // Quick stats grid
      + '<div class="sky-detail-section-label">' + S.t('panel.sky.snapshot', 'At a glance') + '</div>'
      + '<div class="sky-detail-metrics" aria-label="' + S.t('panel.sky.snapshot', 'At a glance') + '">'
      + '<div class="sky-detail-metric sky-detail-metric-sun">'
      +   '<span class="sky-detail-metric-icon" aria-hidden="true">☀️</span>'
      +   '<span class="sky-detail-metric-value">' + _esc(sunElev) + '°</span>'
      +   '<span class="sky-detail-metric-label">' + S.t('panel.sky.sunElevation', 'Sun Elevation') + '</span>'
      + '</div>'
      + '<div class="sky-detail-metric sky-detail-metric-moon">'
      +   '<span class="sky-detail-metric-icon" aria-hidden="true">🌙</span>'
      +   '<span class="sky-detail-metric-value">' + _esc(moonElev) + '°</span>'
      +   '<span class="sky-detail-metric-label">' + S.t('panel.sky.moonElevation', 'Moon Elevation') + '</span>'
      + '</div>'
      + '</div>'
      // Description
      + '<div class="sky-detail-facts">'
      +   '<div class="sky-detail-fact sky-detail-fact-condition"><span class="sky-detail-fact-icon" aria-hidden="true">◷</span><div><strong>' + S.t('panel.sky.conditions', 'Conditions:') + '</strong><span>' + _esc(periodDesc) + '</span></div></div>'
      +   '<div class="sky-detail-fact sky-detail-fact-best"><span class="sky-detail-fact-icon" aria-hidden="true">✦</span><div><strong>' + S.t('panel.sky.bestFor', 'Best for:') + '</strong><span>' + _esc(bestFor) + '</span></div></div>'
      + '</div>'
      // Action buttons — plan trip + calendar, matching the lunar full
      // panel → details pattern (🧭 Plan Trip + 📅 Calendar). The exact
      // hour travels on data-event-date, so the label stays consistent.
      + '<div class="sky-detail-actions">'
      + '<button type="button" data-event-name="Skyline ' + timeStr + '" data-event-date="' + new Date().toISOString().slice(0, 10) + 'T' + String(hour).padStart(2, '0') + ':00:00Z" class="panel-btn panel-btn-primary panel-btn-sm sky-detail-plan" onclick="_planSkyTrip(this)">' + S.t('panel.sky.planTrip', '🧭 Plan Trip') + '</button>'
      + '<button type="button" data-event-name="Skyline ' + timeStr + '" data-event-date="' + new Date().toISOString().slice(0, 10) + 'T' + String(hour).padStart(2, '0') + ':00:00Z" class="panel-btn panel-btn-ghost panel-btn-sm sky-detail-cta" onclick="_openSkyGoogleCalendar(this)">' + S.t('panel.sky.addCalendar', '📅 Calendar') + '</button>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('sky-hourly-detail', {
        title: timeStr,
        icon: icon,
        props: { html: detailHtml }
      });
    } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(icon + ' ' + timeStr + ' — Sun ' + sunElev + '° · Moon ' + moonElev + '°', 'info');
    }
  }

  function _showSkyDetailImageFallback(container) {
    if (!container) return;
    container.innerHTML = '<div class="sky-detail-image-fallback" role="img" aria-label="No image available"><span aria-hidden="true">🌄</span><span>No image available</span></div>';
  }

  function _skyDetailImageId(evtTime) {
    var safeTime = String(evtTime || 'now').replace(/[^A-Za-z0-9_]/g, '');
    return 'sky-detail-img-' + (safeTime || 'now');
  }

  /** Resolve and mount a Skytime detail image after InspectorSlot inserts the subpanel. */
  function _loadSkyDetailImage(evtTitle, evtTime, evtType) {
    if (!evtTitle || typeof document === 'undefined') return;
    var imgId = _skyDetailImageId(evtTime);
    var container = document.getElementById(imgId);
    if (!container) return;

    var setImage = function (url) {
      if (!url || typeof url !== 'string' || !url.trim() || url === 'null' || url === 'undefined') {
        _showSkyDetailImageFallback(container);
        return;
      }
      container.innerHTML = '';
      var image = document.createElement('img');
      image.src = url;
      image.alt = evtTitle;
      image.className = 'sky-detail-image';
      image.loading = 'lazy';
      image.onerror = function () { _showSkyDetailImageFallback(container); };
      container.appendChild(image);
    };

    var helper = typeof window !== 'undefined' && window.EventImageHelper;
    if (helper && typeof helper.resolveEventImage === 'function') {
      // Strip decorative emoji from the title so the Wikipedia lookup and
      // Unsplash search receive clean text (e.g. "Golden Hour", not
      // "✨ Golden Hour"), then fall back to a type-specific term so simple
      // events still resolve a photo. Astral-plane emoji are removed as
      // surrogate pairs; BMP symbol/dingbat ranges are removed separately.
      var cleanTitle = String(evtTitle || '')
        .replace(/[\ud800-\udbff][\udc00-\udfff]/g, '')
        .replace(/[\u2600-\u27bf\ufe0f\u2b50\u2190-\u21ff\u2300-\u23ff\u25a0-\u25ff]/g, '')
        .trim();
      var typeTerm = evtType === 'sunrise' ? 'sunrise'
        : evtType === 'sunset' ? 'sunset'
        : evtType === 'golden' ? 'golden hour sunset'
        : (evtType === 'moonrise' || evtType === 'moonset') ? 'moonrise'
        : evtType === 'dawn' ? 'dawn'
        : evtType === 'dusk' ? 'dusk'
        : (evtType || 'sky');
      var searchQuery = ((cleanTitle ? cleanTitle + ' ' : '') + typeTerm + ' landscape').trim();
      // Use real Wikipedia article titles for simple events so the Wikipedia
      // step of the chain resolves (e.g. "Golden hour (photography)" rather
      // than the bare "Golden Hour" label, which is not a page title — the
      // old lookup fell straight through to Unsplash and needed an API key
      // to fetch anything). Unsplash stays the query-based fallback.
      var wikiName = evtType === 'golden' ? 'Golden hour (photography)'
        : evtType === 'sunrise' ? 'Sunrise'
        : evtType === 'sunset' ? 'Sunset'
        : evtType === 'dawn' ? 'Dawn'
        : evtType === 'dusk' ? 'Twilight'
        : evtType === 'noon' ? 'Noon'
        : evtType === 'moonrise' ? 'Moonrise'
        : evtType === 'moonset' ? 'Moonset'
        : (cleanTitle || typeTerm);
      helper.resolveEventImage(wikiName, searchQuery)
        .then(setImage)
        .catch(function () { _showSkyDetailImageFallback(container); });
      return;
    }

    // The helper is loaded before Skytime in index-shell.html. If a partial
    // shell omits it, fail visibly instead of leaving the loading spinner up.
    _showSkyDetailImageFallback(container);
  }

  function _openSkyDetailSubpanel(evtTitle, evtTime, evtDesc, evtType, evtPhase) {
    if (!evtTitle) return;
    // Build an ISO date string for the calendar button using _parseTimeToHours
    var now = new Date();
    var todayStr = now.toISOString().slice(0, 10);
    var hrDecimal = evtTime ? _parseTimeToHours(evtTime) : null;
    var eventHh, eventMm;
    if (hrDecimal != null && !isNaN(hrDecimal)) {
      eventHh = String(Math.floor(hrDecimal)).padStart(2, '0');
      eventMm = String(Math.round((hrDecimal - Math.floor(hrDecimal)) * 60)).padStart(2, '0');
    } else {
      eventHh = '12'; eventMm = '00';
    }
    var eventIso = todayStr + 'T' + eventHh + ':' + eventMm + ':00Z';

    // Map event type → icon + description
    var typeInfo = {
      dawn:     { icon: '🌄', desc: S.t('panel.sky.descDawn', 'First light illuminates the sky — ideal for pre-dawn starts.') },
      sunrise:  { icon: '🌅', desc: S.t('panel.sky.descSunrise', 'Sun disk crests the horizon — golden light for photography.') },
      golden:   { icon: '✨', desc: S.t('panel.sky.descGolden', 'Warm golden hour light — best for landscape photography.') },
      noon:     { icon: '☀️', desc: S.t('panel.sky.descNoon', 'Sun at peak elevation — shortest shadows, harshest light.') },
      sunset:   { icon: '🌇', desc: S.t('panel.sky.descSunset', 'Sun disk dips below horizon — spectacular evening colors.') },
      dusk:     { icon: '🌆', desc: S.t('panel.sky.descDusk', 'Twilight fades to darkness — stars begin to appear.') },
      moonrise: { icon: '🌙', desc: S.t('panel.sky.descMoonrise', 'Moon crests the horizon — plan night hikes around moon phase.') },
      moonset:  { icon: '🌙', desc: S.t('panel.sky.descMoonset', 'Moon dips below horizon — darkest skies for stargazing.') }
    };
    var ti = typeInfo[evtType] || { icon: '🌇', desc: S.t('panel.sky.descDefault', 'Sky transition window for photography and trail navigation.') };
    var desc = evtDesc || ti.desc;
    var icon = ti.icon;

    // Compute type pill label — a clean icon-free tag. The title already
    // carries its emoji, so the pill must NOT repeat it (double-icon bug).
    var titleNoEmoji = String(evtTitle || '').replace(/[🌄🌅✨☀️🌇🌆🌙⏰📅]/g, '').trim();
    var typePill = evtPhase || evtType
      ? (evtType === 'moonrise' || evtType === 'moonset' ? 'Moon' : (titleNoEmoji || (evtType.charAt(0).toUpperCase() + evtType.slice(1))))
      : S.t('panel.sky.skyEvent', 'Sky Event');
    if (!typePill || typePill === ' ') typePill = S.t('panel.sky.skyEvent', 'Sky Event');

    // Resource links
    var wikiQuery = encodeURIComponent((evtTitle || 'Sun') + ' ' + (evtType || 'sunrise') + ' astronomy');
    var resourceLinks = [
      { icon: '📖', label: S.t('panel.sky.labelWikipedia', 'Wikipedia'), url: 'https://en.wikipedia.org/w/index.php?search=' + wikiQuery + '&title=Special%3ASearch' },
      { icon: '🚀', label: S.t('panel.sky.labelNASA', 'NASA'), url: 'https://science.nasa.gov/solar-system/skywatching/' },
      { icon: '📅', label: S.t('panel.sky.labelTimeDate', 'Time & Date'), url: 'https://www.timeanddate.com/sun/' },
      { icon: '🔭', label: S.t('panel.sky.labelHeavensAbove', 'Heavens-Above'), url: 'https://www.heavens-above.com/' }
    ];

    var detailHtml = '<div class="sky-detail-root sky-detail-event">'
      // ── Header: avatar + title + time + type pill ──
      + '<div class="sky-detail-header sky-detail-hdr-v2">'
      +   '<div class="pp-flex-1">'
      +     '<div class="sky-detail-title">' + _esc(evtTitle || 'Sky Event') + '</div>'
      +     '<div class="sky-detail-time">⏰ ' + _esc(evtTime || '—') + '</div>'
      +     '<span class="sky-detail-type-pill">' + typePill + '</span>'
      +   '</div>'
      + '</div>'
      // ── Unsplash image (async-filled) ──
      + '<div class="sky-detail-image-wrap"><div class="sky-detail-image-container" id="' + _skyDetailImageId(evtTime) + '"><div class="sky-detail-image-loading">🔄</div></div></div>'
      // ── Description body ──
      + '<div class="sky-detail-section-label">' + S.t('panel.sky.overview', 'Overview') + '</div>'
      + '<div class="sky-detail-facts sky-detail-body-v2">'
      +   '<div class="sky-detail-fact sky-detail-fact-condition"><span class="sky-detail-fact-icon" aria-hidden="true">◷</span><div><strong>' + S.t('panel.sky.description', 'Description:') + '</strong><span>' + _esc(desc) + '</span></div></div>'
      +   '<div class="sky-detail-fact sky-detail-fact-best"><span class="sky-detail-fact-icon" aria-hidden="true">✦</span><div><strong>' + S.t('panel.sky.bestFor', 'Best for:') + '</strong><span>' + (evtType === 'sunrise' || evtType === 'golden' ? S.t('panel.sky.photographyHikes', 'Photography, morning hikes, trail running') : evtType === 'sunset' || evtType === 'dusk' ? S.t('panel.sky.eveningWalks', 'Evening walks, photography, camp setup') : evtType === 'moonrise' ? S.t('panel.sky.nightHikingWildlife', 'Night hiking, lunar photography, nocturnal wildlife') : evtType === 'moonset' ? S.t('panel.sky.stargazingAstro', 'Stargazing, astrophotography, dark-sky observation') : evtType === 'dawn' ? S.t('panel.sky.alpineStarts', 'Alpine starts, pre-dawn navigation, birdwatching') : S.t('panel.sky.outdoorActivities', 'Outdoor activities, navigation planning')) + '</span></div></div>'
      + '</div>'
      // ── Resource links (collapsible) ──
      + '<div class="sky-detail-resources">'
      + '<button class="sky-detail-resources-toggle" onclick="var n=this.nextElementSibling;n.hidden=!n.hidden;this.setAttribute(\'aria-expanded\',!n.hidden)" type="button" aria-expanded="false">' + S.t('panel.sky.learnMore', '📚 Learn more about') + ' ' + _esc(evtTitle || 'this event') + '</button>'
      + '<div class="sky-detail-resources-list" hidden>';
    for (var ri = 0; ri < resourceLinks.length; ri++) {
      detailHtml += '<a href="' + resourceLinks[ri].url + '" target="_blank" rel="noopener" class="sky-detail-resource-link">' + resourceLinks[ri].icon + ' ' + resourceLinks[ri].label + '</a>';
    }
    detailHtml += '</div></div>'
      // ── Action buttons ──
      + '<div class="sky-detail-actions">'
      + '<button type="button" data-event-name="' + _esc(evtTitle || 'Sky Event') + '" data-event-date="' + eventIso + '" onclick="_planSkyTrip(this)" class="panel-btn panel-btn-primary panel-btn-sm sky-detail-plan">' + S.t('panel.sky.planTrip', '🧭 Plan Trip') + '</button>'
      + '<button type="button" data-event-name="' + _esc(evtTitle || 'Sky Event') + '" data-event-date="' + eventIso + '" onclick="_openSkyGoogleCalendar(this)" class="panel-btn panel-btn-ghost panel-btn-sm sky-detail-cta">' + S.t('panel.sky.addCalendar', '📅 Calendar') + '</button>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('sky-event-detail', {
        title: evtTitle || 'Sky Event',
        icon: icon,
        props: { html: detailHtml }
      });
      _loadSkyDetailImage(evtTitle, evtTime, evtType);
    } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast('🌅 ' + evtTitle + ' (' + evtTime + ')', 'info');
    }
  }

  function _buildHtml(props) {
    var dayOffset = (props && typeof props.dayOffset === 'number') ? props.dayOffset : 0;
    var showView = (props && props.currentView) || 'full';
    // Read saved view mode from localStorage (override props with saved preference)
    try { var svv = window.localStorage && window.localStorage.getItem(SKY_VIEW_KEY); if (svv === 'cards' || svv === 'table') showView = svv; } catch (_) {}
    // Read saved display filter from localStorage (default 'all')
    var savedDisplay = 'all';
    try { var v = window.localStorage && window.localStorage.getItem(SKY_DISPLAY_KEY); if (v === 'day' || v === 'night') savedDisplay = v; } catch (_) {}
    var displayFilter = savedDisplay;
    var sky = _readSkyData();

    // ── Condensed view ──
    var hasHome = _hasHomeLocation();
    var html = '<div class="sheet-condensed sky-condensed-simple">'
      + '<div class="sky-condensed-section">'
      + '<div class="sky-condensed-badge">🌅 ' + S.t('panel.sky.title', 'Skyline') + '</div>'
      + '<div class="panel-condensed-emoji" aria-hidden="true">🌅</div>'
      + '<div class="panel-condensed-title">' + S.t('panel.sky.title', 'Skyline') + '</div>'
      + '<div class="panel-condensed-sub">' + _buildDayLabel(dayOffset, true) + ' · ' + S.t('panel.sky.condensedSub', 'Solar & lunar outlook') + '</div>'
      + '</div>'
      + (hasHome ? '' : '<div class="sky-loc-warning" role="status" aria-live="polite">⚠️ Set home location for accurate times</div>')
      + '<div class="sky-condensed-simple-content">'
      + '<div class="sky-condensed-metrics" aria-label="Sky times">'
      + '<div class="sky-stat sky-stat--sunrise"><div class="sky-stat-ico" aria-hidden="true">🌅</div><div class="v v--sunrise">' + _esc(sky.sunrise) + '</div><div class="l">' + S.t('panel.sky.sunrise', 'Sunrise') + '</div></div>'
      + '<div class="sky-stat sky-stat--sunset"><div class="sky-stat-ico" aria-hidden="true">🌇</div><div class="v v--sunset">' + _esc(sky.sunset) + '</div><div class="l">' + S.t('panel.sky.sunset', 'Sunset') + '</div></div>'
      + '<div class="sky-stat sky-stat--moon"><div class="sky-stat-ico" aria-hidden="true">' + (sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙') + '</div><div class="v v--moon-phase">' + _esc(sky.moonPhase || '—') + '</div><div class="l">' + S.t('panel.sky.moon', 'Moon') + (sky.moonIllum ? ' · ' + sky.moonIllum + '% ' + S.t('panel.sky.illuminated', 'illuminated') : '') + '</div></div>'
      + '</div>'
      + '<div class="sky-condensed-phase">'
      + '<div class="sky-section-label">' + S.t('panel.sky.daylight', 'Daylight') + '</div>'
      + _buildPhaseBar(sky, (dayOffset === 0 ? _nowPctOfDay() : null))
      + '<div class="sky-condensed-daylight"><b>' + _esc(sky.daylightHrs) + '</b> ' + S.t('panel.sky.daylightInline', 'daylight') + ' · ✨ ' + S.t('panel.sky.goldenHour', 'Golden hour') + ' <b>' + _esc(sky.goldenHour) + '</b></div>'
      + '</div>'
      + '</div>'
      + '<button type="button" class="panel-open-full-btn" id="skytime-panel-open-full">' + S.t('panel.sky.openFull', '⛶ Open Full Skyline') + '</button>'
      + '</div>';

    // ── Full-only view ──
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    // Use day-specific data for the selected day's hero/stats
    var daySky = _computeDayData(dayOffset);
    if (daySky) sky = daySky;
    html += '<div class="sheet-full-only sky-full">'
      // Hero card
      + '<div class="sky-hero">'
      + '<div class="sky-hero-glyph" aria-hidden="true">☀️</div>'
      + '<div class="pp-flex-1">'
      + '<div class="sky-hero-title">Skyline <span class="sky-hero-day-label">' + _buildDayLabel(dayOffset) + '</span></div>'
      + (hasHome ? '' : '<div class="sky-loc-warning pp-mb8"  role="status" aria-live="polite">⚠️ Generic calculation — set home location for accurate sun/moon times</div>')
      + '<div class="sky-hero-stats">'
      + '<span>🌅 Rise <strong>' + _esc(sky.sunrise) + '</strong></span>'
      + '<span class="sky-hero-stat-sep">·</span>'
      + '<span>🌇 Set <strong>' + _esc(sky.sunset) + '</strong></span>'
      + '<span class="sky-hero-stat-sep">·</span>'
      + '<span>☀️ <strong>' + _esc(sky.daylightHrs) + '</strong></span>'
      + '</div>'
      + '<div class="sky-hero-moon">'
      + '<span class="sky-hm-emoji">' + (sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙') + '</span>'
      + '<span class="sky-hm-name">' + _esc(sky.moonPhase || '') + '</span>'
      + '<span class="sky-hm-sep">·</span>'
      + '<span class="sky-hm-icon">🌅</span><span class="sky-hm-time">' + _esc(sky.moonrise) + '</span>'
      + '<span class="sky-hm-sep">·</span>'
      + '<span class="sky-hm-icon">🌇</span><span class="sky-hm-time">' + _esc(sky.moonset) + '</span>'
      + '</div>'

      + '</div>'
      + '<div class="panel-overflow-wrap" id="sky-overflow-wrap">'
      + '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="sky-overflow-btn" type="button" aria-label="View options" aria-haspopup="true" aria-expanded="false">⋯</button>'
      + '<div class="panel-overflow-popover" id="sky-overflow-popover" hidden role="menu">'
      + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + S.t('panel.sky.view', 'View') + '</div>'
      + '<div class="panel-overflow-row">'
      + '<button class="panel-overflow-chk' + (showView === 'full' ? ' active' : '') + '" data-view="full" type="button" role="menuitem">' + S.t('panel.sky.fullWidth', '📐 Full Width') + '</button>'
      + '<button class="panel-overflow-chk' + (showView === 'cards' ? ' active' : '') + '" data-view="cards" type="button" role="menuitem">' + S.t('panel.sky.cards', '🃏 Cards') + '</button>'
      + '<button class="panel-overflow-chk' + (showView === 'table' ? ' active' : '') + '" data-view="table" type="button" role="menuitem">' + S.t('panel.sky.table', '📋 Table') + '</button>'
      + '</div></div>'
      + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">' + S.t('panel.sky.show', 'Show') + '</div>'
      + '<div class="panel-overflow-row">'
      + '<button class="panel-overflow-chk' + (displayFilter === 'all' ? ' active' : '') + '" data-display="all" type="button" role="menuitem">' + S.t('panel.sky.both', '☀️🌙 Both') + '</button>'
      + '<button class="panel-overflow-chk' + (displayFilter === 'night' ? ' active' : '') + '" data-display="night" type="button" role="menuitem">' + S.t('panel.sky.moon', '🌙 Moon') + '</button>'
      + '<button class="panel-overflow-chk' + (displayFilter === 'day' ? ' active' : '') + '" data-display="day" type="button" role="menuitem">' + S.t('panel.sky.day', '☀️ Day') + '</button>'
      + '</div></div>'
      + '</div></div>'
      + '<div class="sky-hero-home' + (hasHome ? '' : ' sky-hero-home-unset') + '" id="sky-hero-home" role="button" tabindex="0" aria-label="' + (hasHome ? S.t('panel.sky.homeBase', 'Home base') + ': ' + (home.name || '') : S.t('panel.sky.setHomeBase', 'Set home base')) + '">'
      + '<div class="sky-hero-home-label">' + S.t('panel.sky.homeBase', 'Home Base') + '</div>'
      + '<b class="sky-hero-home-val">' + (hasHome ? _esc(home.name || home.lat.toFixed(2) + ', ' + home.lon.toFixed(2))      : S.t('panel.sky.setHome', 'Set home →'))
      + '</b>'
      + '</div>'+      '<div class="sky-hero-ring" title="Moon illumination: ' + sky.moonIllum + '% — phase: ' + _esc(sky.moonPhase) + '. The ring arc shows how brightly the moon lights the night sky." aria-label="Moon phase: ' + _esc(sky.moonPhase) + '">'
      + '<svg viewBox="0 0 56 56">'
      + '<circle cx="28" cy="28" r="24" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4"/>'
      + '<circle cx="28" cy="28" r="24" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="4" stroke-linecap="round" stroke-dasharray="150.72" stroke-dashoffset="' + (150.72 - (sky.moonIllum / 100) * 150.72) + '" style="transition:stroke-dashoffset 1s ease-out"/>'
      + '</svg>'
      + '<div class="sky-hero-ring-val">'
      + '<div class="sky-rv-pct">' + sky.moonIllum + '%</div>'
      + '<div class="sky-rv-sq"><span class="sky-rv-dot" style="background:' + sky.stargazingColor + ';"></span><span class="sky-rv-label" style="color:' + sky.stargazingColor + ';">' + _esc(sky.stargazingLabel) + '</span></div>'
      + '</div>'
      + '</div>'
      + '</div>';

    // ── View containers ──
    // Full width view
    html += '<div id="sky-view-full"' + (showView !== 'full' ? ' style="display:none;"' : '') + '>'
      + '<div class="sky-stat-row pp-mb12" >'
      + '<span><div class="sky-stat"><div class="v">' + _esc(sky.daylightHrs) + '</div><div class="l">Daylight</div></div></span>'
      + '<span><div class="sky-stat"><div class="v v--sunrise">' + _esc(sky.sunrise) + '</div><div class="l">Sunrise</div></div></span>'
      + '<span><div class="sky-stat"><div class="v v--sunset">' + _esc(sky.sunset) + '</div><div class="l">Sunset</div></div></span>'
      + '<span><div class="sky-stat"><div class="v v--moon">' + _esc(sky.moonrise) + '</div><div class="l">Moonrise</div></div></span>'
      + '<span><div class="sky-stat"><div class="v v--moon-phase">' + _esc(sky.moonPhase) + '</div><div class="l">Moon</div></div></span>'
      + '</div>'
      // Interactive elevation chart
      + '<div class="sky-elevation-wrap" id="sky-elevation-wrap">'
      + _buildElevationChart(sky, dayOffset)
      + '<div class="sky-cursor" id="sky-cursor"></div>'
      + '<div class="sky-cursor-tip" id="sky-cursor-tip">12:00 · +64°</div>'
      + '</div>'
      // Legend
      + '<div class="sky-legend">'
      + '<span><span class="sky-legend-line" style="background:var(--warning, #f59e0b)"></span> Sun</span>'
      + '<span><span class="sky-legend-line" style="background:var(--accent-purple, #a78bfa)"></span> Moon</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-night, #1e293b)"></span> Night</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-twilight, #6366f1)"></span> Twilight</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--warning, #f59e0b)"></span> Golden</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-day, #38bdf8)"></span> Daylight</span>'
      + '</div>'
      // Phase bar
      + _buildPhaseBar(sky)
      // Event cards - compact 2-col grid
      + '<div class="sky-event-grid">';
    var rows = [
      [S.t('panel.sky.dawnLabel', '🌄 Dawn'), sky.dawn, 'var(--sky-firstLight, #818cf8)', S.t('panel.sky.firstLight', 'First light'), '18° below'],
      ['🌅 Sunrise', sky.sunrise, 'var(--sky-noon, #fbbf24)', 'Sun up', '0° horizon'],
      ['✨ Golden Hour', sky.goldenHour, 'var(--warning, #f59e0b)', 'Warm light', 'Photography'],
      ['☀️ Solar Noon', sky.solarNoon, 'var(--sky-day, #38bdf8)', 'Peak elevation', '+' + _elevationAt(12, _parseTimeToHours(sky.sunrise), _parseTimeToHours(sky.sunset)) + '°'],
      ['🌙 Moonrise', sky.moonrise, 'var(--accent-purple, #a78bfa)', 'Moon up', sky.moonPhase],
      ['🌇 Sunset', sky.sunset, 'var(--warning, #f59e0b)', 'Sun down', '0° horizon'],
      [S.t('panel.sky.duskLabel', '🌆 Dusk'), sky.dusk, 'var(--sky-firstLight, #818cf8)', S.t('panel.sky.dusk', 'Darkness'), S.t('panel.sky.periodNight', '🌙 Night') + ' starts'],
      ['🌙 Moonset', sky.moonset, 'var(--accent-purple, #a78bfa)', 'Moon down', 'Below horizon']
    ];
    var skyTypes = ['dawn','sunrise','golden','noon','moonrise','sunset','dusk','moonset'];
    for (var i = 0; i < rows.length; i++) {
      var c = rows[i][2];
      var evtType = skyTypes[i] || '';
      var evtPhase = (i >= 4 && i <= 7) ? (rows[i][4] || '') : '';
      var evtSkyType = (i === 4 || i === 7) ? 'moon' : 'sun';
      // The icon tile already shows the event glyph, so the name must NOT
      // repeat it (the old card read "✨✨ Golden Hour"). Keep the emoji on
      // data-evt-title — the detail subpanel title is allowed to carry it
      // while its type pill stays clean.
      var evtLabel = rows[i][0].replace(/^\S+\s+/, '') || rows[i][0];
      html += '<div class="sky-ev sky-ev-clickable" data-evt-title="' + _esc(rows[i][0]) + '" data-sky-type="' + evtSkyType + '" data-evt-time="' + _esc(rows[i][1]) + '" data-evt-desc="' + _esc(rows[i][3]) + '" data-evt-type="' + evtType + '" data-evt-phase="' + _esc(evtPhase) + '" style="animation-delay:' + (i * 40) + 'ms;">'
        + '<div class="sky-event-card">'
        + '<div class="sky-event-icon-wrap" style="background:' + c + '20;border:1px solid ' + c + '40;">' + rows[i][0].split(' ')[0] + '</div>'
        + '<div class="sky-event-body">'
        + '<div class="sky-event-name">' + _esc(evtLabel) + '</div>'
        + '<div class="sky-event-sub">' + _esc(rows[i][4]) + '</div>'
        + '</div></div>'
        + '<div class="sky-event-time" style="color:' + c + '">' + _esc(rows[i][1]) + '</div>'
        + '</div>';
    }
    html += '</div></div>' // end #sky-view-full
    // Cards view (hourly cards, 1 per hour)
    + '<div id="sky-view-cards"' + (showView !== 'cards' ? ' style="display:none;"' : '') + '>'
    + _buildHourlyCards(dayOffset)
    + '</div>'
    // Table view
    + '<div id="sky-view-table"' + (showView !== 'table' ? ' style="display:none;"' : '') + '>'
    + _buildTableView(dayOffset)
    + '</div>';

    html += '</div>';
    return html;
  }

  var SKY_DISPLAY_KEY = 'td_sky_display';
  var SKY_VIEW_KEY = 'td_sky_view';
  var _locationUnsub = function() {};
  var _currentDayOffset = 0;
  var _currentView = 'full';
  var _homePollTimer = null;

  function _applyDisplayFilter(slotEl, display) {
    if (!slotEl || !display) return;
    // Map display values ('day'/'night'/'all') to data-sky-type values ('sun'/'moon')
    // 'day' → show sun elements, hide moon elements
    // 'night' → show moon elements, hide sun elements
    // 'all' → show everything
    var showType = (display === 'day') ? 'sun' : (display === 'night') ? 'moon' : null;
    var skyTypeEls = slotEl.querySelectorAll('[data-sky-type]');
    for (var sti = 0; sti < skyTypeEls.length; sti++) {
      var st = skyTypeEls[sti].getAttribute('data-sky-type');
      if (!showType || showType === st) {
        skyTypeEls[sti].classList.remove('sky-type-hidden');
      } else {
        skyTypeEls[sti].classList.add('sky-type-hidden');
      }
    }
  }

  function _openSetLocationSubpanel(slotEl, props) {
    if (window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('set-location', { title: 'Set Home Location', icon: '📍' });
      _clearHomePoll();
      var prevHome = JSON.stringify(_readHomeLocation());
      _homePollTimer = setInterval(function () {
        var curHome = JSON.stringify(_readHomeLocation());
        if (curHome !== prevHome) {
          _clearHomePoll();
          if (slotEl && slotEl.isConnected) mount(slotEl, props);
          return;
        }
        if (!document.querySelector('[data-subpanel="set-location"]')) {
          _clearHomePoll();
        }
      }, 500);
    }
  }
  function _clearHomePoll() {
    if (_homePollTimer) { clearInterval(_homePollTimer); _homePollTimer = null; }
  }
  function mount(slotEl, props) {
    if (!slotEl) return;
    _locationUnsub();
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _locationUnsub = window.globalLocationStore.onChange(function() {
        if (slotEl && slotEl.parentNode) mount(slotEl, props);
      });
    }
    try {
      slotEl.innerHTML = _buildHtml(props);
    } catch (e) {
      console.warn('[Skytime] _buildHtml threw:', e);
      return;
    }

    var cta = slotEl.querySelector('#skytime-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Home base CTA → open set-location panel (full hero only) ────
    var homeCtas = slotEl.querySelectorAll('#sky-hero-home');
    for (var h = 0; h < homeCtas.length; h++) {
      (function (homeEl) {
        homeEl.addEventListener('click', function (ev) {
          ev.stopPropagation();
          _openSetLocationSubpanel(slotEl, props);
        });
        homeEl.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            ev.stopPropagation();
            _openSetLocationSubpanel(slotEl, props);
          }
        });
      })(homeCtas[h]);
    }

    var evClickables = slotEl.querySelectorAll('.sky-ev-clickable');
    for (var e = 0; e < evClickables.length; e++) {
      (function (item) {
        item.addEventListener('click', function () {
          var t = item.getAttribute('data-evt-title');
          var tm = item.getAttribute('data-evt-time');
          var d = item.getAttribute('data-evt-desc');
          var ty = item.getAttribute('data-evt-type') || '';
          var ph = item.getAttribute('data-evt-phase') || '';
          _openSkyDetailSubpanel(t, tm, d, ty, ph);
        });
      })(evClickables[e]);
    }

    // Wire nav bar prev/next buttons
    var prevBtn = slotEl.querySelector('#sky-nav-prev');
    var nextBtn = slotEl.querySelector('#sky-nav-next');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        try {
          var next = (typeof _currentDayOffset === 'number' ? _currentDayOffset : 0) - 1;
          if (next < -3) next = -3;
          _currentDayOffset = next;
          mount(slotEl, { dayOffset: next, currentView: _currentView || 'full' });
        } catch (e) { console.warn('[Skytime] prev click threw:', e); }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        try {
          var next = (typeof _currentDayOffset === 'number' ? _currentDayOffset : 0) + 1;
          _currentDayOffset = next;
          mount(slotEl, { dayOffset: next, currentView: _currentView || 'full' });
        } catch (e) { console.warn('[Skytime] next click threw:', e); }
      });
    }

    // ── Hourly card: hover tooltip + click → detail (subpanel on wide, tooltip on narrow) ──
    var hrCards = slotEl.querySelectorAll('.sky-hr-card');
    var _tooltipTimer = null;
    for (var hc = 0; hc < hrCards.length; hc++) {
      (function (card) {
        card.addEventListener('mouseenter', function () {
          if (_tooltipTimer) { clearTimeout(_tooltipTimer); _tooltipTimer = null; }
          _showHourlyTooltip(card);
        });
        card.addEventListener('mouseleave', function () {
          _tooltipTimer = setTimeout(function () { _hideHourlyTooltip(); }, 200);
        });
        card.addEventListener('click', function (ev) {
          ev.stopPropagation();
          _hideHourlyTooltip();
          if (_isNarrowViewport()) {
            // On narrow screens, show tooltip instead of subpanel
            _showHourlyTooltip(card);
          } else {
            _openHourlyDetail(card);
          }
        });
        card.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            ev.stopPropagation();
            _hideHourlyTooltip();
            if (_isNarrowViewport()) {
              _showHourlyTooltip(card);
            } else {
              _openHourlyDetail(card);
            }
          }
        });
      })(hrCards[hc]);
    }
    // Click outside tooltip to hide (single named handler, cleaned up in _hideHourlyTooltip)
    if (!_tooltipDocHandler) {
      _tooltipDocHandler = function (ev) {
        if (_hourlyTooltipEl && !_hourlyTooltipEl.contains(ev.target)) {
          var card = ev.target.closest('.sky-hr-card');
          if (!card) _hideHourlyTooltip();
        }
      };
      document.addEventListener('click', _tooltipDocHandler);
    }
    // Auto-scroll the hourly scroll to bring the "NOW" card into view
    var nowCard = slotEl.querySelector('.sky-hr-now');
    if (nowCard) {
      setTimeout(function () {
        nowCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }, 100);
    }

    // ── Table row click → detail subpanel ──
    var tblRows = slotEl.querySelectorAll('.sky-tbl-row');
    for (var tr = 0; tr < tblRows.length; tr++) {
      (function (row) {
        row.addEventListener('click', function (ev) {
          ev.stopPropagation();
          _openHourlyDetail(row);
        });
        row.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            ev.stopPropagation();
            _openHourlyDetail(row);
          }
        });
      })(tblRows[tr]);
    }

    // ── Overflow popover ──
    var overflowWrap = slotEl.querySelector('#sky-overflow-wrap');
    var overflowBtn = slotEl.querySelector('#sky-overflow-btn');
    var overflowPopover = slotEl.querySelector('#sky-overflow-popover');
    if (overflowWrap && overflowBtn && overflowPopover) {
      overflowBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var hidden = overflowPopover.hasAttribute('hidden');
        overflowPopover.toggleAttribute('hidden');
        overflowBtn.setAttribute('aria-expanded', String(!hidden));
      });
      // Close popover on outside click
      var _closeOverflow = function () {
        overflowPopover.setAttribute('hidden', '');
        overflowBtn.setAttribute('aria-expanded', 'false');
      };
      document.addEventListener('click', function (ev) {
        if (!overflowPopover.hasAttribute('hidden') && !overflowWrap.contains(ev.target)) {
          _closeOverflow();
        }
      });
      // View chips. Scoped to the SLOT rather than the popover: the only
      // [data-view] elements live inside this popover, so the scopes are
      // identical in the browser, while the flattened DOM of the
      // panel-content test harness still finds them (the popover element
      // has no nested children there).
      var viewChips = slotEl.querySelectorAll('[data-view]');
      for (var vc = 0; vc < viewChips.length; vc++) {
        (function (chip) {
          chip.addEventListener('click', function (ev) {
            ev.stopPropagation();
            var view = chip.getAttribute('data-view');
            for (var vci = 0; vci < viewChips.length; vci++) {
              viewChips[vci].classList.remove('active');
            }
            chip.classList.add('active');
            _currentView = view;
            // Persist view choice
            try { window.localStorage && window.localStorage.setItem(SKY_VIEW_KEY, view); } catch (_) {}
            var views = ['full', 'cards', 'table'];
            for (var vi = 0; vi < views.length; vi++) {
              var container = slotEl.querySelector('#sky-view-' + views[vi]);
              if (container) container.style.display = views[vi] === view ? '' : 'none';
            }
            // Auto-scroll to NOW indicator when switching to cards or table view
            if (view === 'cards') {
              var nowCard = slotEl.querySelector('.sky-hr-now');
              if (nowCard) setTimeout(function () { nowCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); }, 50);
            } else if (view === 'table') {
              var nowRow = slotEl.querySelector('.sky-tbl-row-now');
              if (nowRow) setTimeout(function () { nowRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 50);
            }
            _closeOverflow();
          });
        })(viewChips[vc]);
      }
      // Display filter chips. Same slot-scoped rationale as the view chips
      // above: identical browser semantics, but the flat mock DOM of the
      // panel-content harness can bind + click them (SHOW-filter test).
      var displayChips = slotEl.querySelectorAll('[data-display]');
      for (var dc = 0; dc < displayChips.length; dc++) {
        (function (chip) {
          chip.addEventListener('click', function (ev) {
            ev.stopPropagation();
            for (var dci = 0; dci < displayChips.length; dci++) {
              displayChips[dci].classList.remove('active');
            }
            chip.classList.add('active');
            var display = chip.getAttribute('data-display');
            // Persist choice
            try { window.localStorage && window.localStorage.setItem(SKY_DISPLAY_KEY, display); } catch (_) {}
            _applyDisplayFilter(slotEl, display);
            _closeOverflow();
          });
        })(displayChips[dc]);
      }
      // Restore saved display filter on mount
      var savedDisplay = 'all';
      try { var sv = window.localStorage && window.localStorage.getItem(SKY_DISPLAY_KEY); if (sv === 'day' || sv === 'night') savedDisplay = sv; } catch (_) {}
      if (savedDisplay !== 'all') {
        _applyDisplayFilter(slotEl, savedDisplay);
      }
    }

    var elevWrap = slotEl.querySelector('#sky-elevation-wrap');
    if (elevWrap) {
      var cursor = elevWrap.querySelector('#sky-cursor');
      var tip = elevWrap.querySelector('#sky-cursor-tip');
      elevWrap.addEventListener('mousemove', function (ev) {
        var rect = elevWrap.getBoundingClientRect();
        var x = ev.clientX - rect.left;
        var pct = x / rect.width;
        var hour = pct * 24;
        var sky2 = _readSkyData();
        var riseH = _parseTimeToHours(sky2.sunrise) || 7.23;
        var setH = _parseTimeToHours(sky2.sunset) || 21.53;
        var elev = _elevationAt(hour, riseH, setH, 64);
        var hh = Math.floor(hour);
        var mm = Math.round((hour - hh) * 60);
        var timeStr = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
        if (cursor) {
          cursor.style.left = x + 'px';
          cursor.style.opacity = '1';
        }
        if (tip) {
          tip.textContent = timeStr + ' · ' + elev + '°';
          tip.style.left = (x + 12) + 'px';
          tip.style.opacity = '1';
        }
      });
      elevWrap.addEventListener('mouseleave', function () {
        if (cursor) cursor.style.opacity = '0';
        if (tip) tip.style.opacity = '0';
      });
    }
  }

  var SkytimePanel = {
    mount: mount,
    unmount: function () { _locationUnsub(); _clearHomePoll(); _hideHourlyTooltip(); },
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SkytimePanel = SkytimePanel;

    window._openSkyGoogleCalendar = function (btn) {
      if (!btn) return;
      var name = btn.getAttribute('data-event-name') || 'Sky Event';
      var dateStr = btn.getAttribute('data-event-date');
      var dt = new Date(dateStr || Date.now());
      var yyyy = dt.getFullYear();
      var mm = String(dt.getMonth() + 1).padStart(2, '0');
      var dd = String(dt.getDate()).padStart(2, '0');
      var hh = String(dt.getHours()).padStart(2, '0');
      var mi = String(dt.getMinutes()).padStart(2, '0');
      var start = yyyy + mm + dd + 'T' + hh + mi + '00Z';
      var endH = String((dt.getHours() + 1) % 24).padStart(2, '0');
      var end = yyyy + mm + dd + 'T' + endH + mi + '00Z';
      var url = 'https://www.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(name) + '&dates=' + start + '/' + end + '&details=' + encodeURIComponent('Sky event from UL Trip Planner');
      window.open(url, '_blank', 'noopener');
    };

    window._planSkyTrip = function (btn) {
      if (!btn) return;
      var name = btn.getAttribute('data-event-name') || 'Sky Event';
      var eventDate = btn.getAttribute('data-event-date') || '';
      // Extract just the date portion (yyyy-mm-dd) from the ISO string
      var dateStr = eventDate ? eventDate.slice(0, 10) : '';
      // Close any open sub-panel first
      if (window.globalRightInspector) {
        if (typeof window.globalRightInspector.closeSubPanel === 'function') {
          try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
        }
        if (typeof window.globalRightInspector.close === 'function') {
          try { window.globalRightInspector.close(); } catch (_) {}
        }
      }
      // Navigate to Trip Designer with the event date as startDateOverride
      // (matching the Lunar Forecast's _planTripFromDate pattern)
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('🧭 Setting up trip for ' + name + ' — ' + (dateStr || 'today') + '…', 'info');
      }
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
        if (dateStr) {
          setTimeout(function () {
            var canvas = document.getElementById('shell-canvas');
            if (canvas && typeof window.globalMountTripDesignerView === 'function') {
              window.globalMountTripDesignerView(canvas, { startDateOverride: dateStr });
            }
          }, 50);
        }
      }
    };
  }
})();
