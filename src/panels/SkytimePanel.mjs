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
      var raw = window.localStorage && window.localStorage.getItem('td_astro_events');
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

    // ── LAST-RESORT: compute sunrise/sunset from day-of-year ──
    // Runs BEFORE daylight/derived computation so derived fields are also populated.
    if (out.sunrise === '—' || out.sunset === '—') {
      var doyNow = new Date();
      var doyStart = new Date(doyNow.getFullYear(), 0, 0);
      var doy = Math.floor((doyNow - doyStart) / 86400000);
      var dlHrs = 12 + 3 * Math.sin(2 * Math.PI * (doy - 81) / 365);
      var riseDec = 12 - dlHrs / 2;
      var setDec = 12 + dlHrs / 2;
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
    if (out.stargazingQuality >= 85) out.stargazingLabel = 'Excellent';
    else if (out.stargazingQuality >= 65) out.stargazingLabel = 'Good';
    else if (out.stargazingQuality >= 40) out.stargazingLabel = 'Fair';
    else out.stargazingLabel = 'Poor';
    out.stargazingColor = out.stargazingLabel === 'Excellent' ? '#10b981'
      : out.stargazingLabel === 'Good' ? '#06b6d4'
      : out.stargazingLabel === 'Fair' ? '#f59e0b' : '#ef4444';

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
    if (base.stargazingQuality >= 85) base.stargazingLabel = 'Excellent';
    else if (base.stargazingQuality >= 65) base.stargazingLabel = 'Good';
    else if (base.stargazingQuality >= 40) base.stargazingLabel = 'Fair';
    else base.stargazingLabel = 'Poor';
    base.stargazingColor = base.stargazingLabel === 'Excellent' ? '#10b981'
      : base.stargazingLabel === 'Good' ? '#06b6d4'
      : base.stargazingLabel === 'Fair' ? '#f59e0b' : '#ef4444';
    return base;
  }

  function _buildDayLabel(offset, short) {
    var d = new Date();
    d.setDate(d.getDate() + offset);
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (short) {
      if (offset === 0) return 'Today';
      if (offset === 1) return 'Tomorrow';
      return days[d.getDay()] + ' ' + d.getDate();
    }
    if (offset === 0) return 'Today · ' + months[d.getMonth()] + ' ' + d.getDate();
    if (offset === 1) return 'Tomorrow · ' + months[d.getMonth()] + ' ' + d.getDate();
    return days[d.getDay()] + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
  }

  function _buildDayStrip(activeOffset) {
    // Unified 7-day strip that serves as both navigation AND info preview.
    // Replaces separate _buildDayNav + _buildMultiDayCards.
    var offsets = [-3, -2, -1, 0, 1, 2, 3];
    var days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var html = '<div class="sky-day-strip">';
    for (var i = 0; i < offsets.length; i++) {
      var off = offsets[i];
      var dayData = _computeDayData(off);
      var activeCls = off === activeOffset ? ' sky-ds-active' : '';
      var d = new Date(); d.setDate(d.getDate() + off);
      var dayLabel = off === 0 ? 'Today' : days[d.getDay()];
      // Compute daylight width as a percentage of 24h (capped at card width)
      var dlW = 0;
      var dlRise = _parseTimeToHours(dayData.sunrise);
      var dlSet = _parseTimeToHours(dayData.sunset);
      if (!isNaN(dlRise) && !isNaN(dlSet)) {
        var dlDiff = dlSet - dlRise;
        if (dlDiff < 0) dlDiff += 24;
        dlW = Math.round((dlDiff / 24) * 100);
        if (dlW > 80) dlW = 80;
        if (dlW < 20) dlW = 20;
      }
      html += '<div class="sky-ds-card' + activeCls + '" data-day="' + off + '" role="button" tabindex="0">'
        + '<div class="sky-ds-day">' + dayLabel + ' ' + d.getDate() + '</div>'
        + '<div class="sky-ds-emoji">' + (dayData.moonPhase ? _phaseToEmoji(dayData.moonPhase) : '🌙') + '</div>'
        + '<div class="sky-ds-daylight-bar"><span class="sky-ds-dl-fill" style="width:' + dlW + '%;background:linear-gradient(90deg,#fbbf24,#f59e0b)"></span></div>'
        + '<div class="sky-ds-strip-wrap"><span class="sky-ds-strip-dot" style="background:' + dayData.stargazingColor + '"></span></div>'
        + '</div>';
    }
    html += '</div>';
    return html;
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
    var sunColor = isDay ? '#fde68a' : '#64748b';
    var glowColor = isDay ? 'rgba(251,191,36,0.9)' : 'rgba(100,116,139,0.3)';

    return '<div class="sky-track" style="position:relative;height:' + (height || 50) + 'px;margin:6px 0 2px;">'
      + '<svg class="sky-arc" viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">'
      + '<defs><linearGradient id="skyArcGrad' + (dayOffset || 0) + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#fbbf24"/><stop offset="50%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient></defs>'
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
    var moonColor = isUp ? '#e2e8f0' : '#64748b';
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
      + '<stop offset="0%" stop-color="#f59e0b" stop-opacity="0.25"/>'
      + '<stop offset="40%" stop-color="#06b6d4" stop-opacity="0.08"/>'
      + '<stop offset="100%" stop-color="#1e293b" stop-opacity="0.0"/>'
      + '</linearGradient>'
      + '</defs>'
      + '<line x1="0" y1="80" x2="360" y2="80" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4,4" />'
      + '<path d="' + sunArea + '" fill="url(#skyElevGrad' + (dayOffset || 0) + ')" />'
      + '<path d="' + sunPath + '" fill="none" stroke="#f59e0b" stroke-width="2.5" />'
      + '<path d="' + moonPath + '" fill="none" stroke="#a78bfa" stroke-width="1.5" stroke-dasharray="4,3" />'
      // Noon dot marker
      + '<circle cx="' + (12 / 24 * 360) + '" cy="' + (100 - (_elevationAt(12, riseH, setH, 64) / 90) * 80) + '" r="4.5" fill="#fde68a" stroke="#f59e0b" stroke-width="1.5" />'
      // Sunrise label
      + '<text x="' + (riseH / 24 * 360) + '" y="134" fill="#fbbf24" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">' + _esc(sky.sunrise) + '</text>'
      // Noon label
      + '<text x="' + (12 / 24 * 360) + '" y="134" fill="#38bdf8" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">Noon</text>'
      // Sunset label
      + '<text x="' + (setH / 24 * 360) + '" y="134" fill="#f59e0b" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">' + _esc(sky.sunset) + '</text>'
      // Moonrise marker dot
      + '<circle cx="' + (lunarRiseH / 24 * 360) + '" cy="' + (100 - (_elevationAt(lunarRiseH, lunarRiseH, lunarSetH, lunarPeakElev) / 90) * 80) + '" r="3" fill="#e2e8f0" stroke="#a78bfa" stroke-width="1" />'
      // Moonrise label
      + '<text x="' + (lunarRiseH / 24 * 360) + '" y="148" fill="#a78bfa" font-size="7" text-anchor="middle" font-family="\'Outfit\',sans-serif" font-weight="700">Moonrise</text>'
      + '</svg>';
    return svg;
  }

  function _buildPhaseBar(sky) {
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
    return '<div class="sky-phase-bar" title="Night · twilight · golden · day · moonlit">'
      + seg(nightBefore, '#1e293b')
      + seg(twAM, '#6366f1')
      + seg(goldenAM, '#f59e0b')
      + seg(day, '#38bdf8')
      + seg(goldenPM, '#f59e0b')
      + seg(twPM, '#6366f1')
      + seg(nightAfter, '#1e293b')
      + '<span style="position:absolute;left:' + moonStart.toFixed(1) + '%;top:0;bottom:0;width:' + moonPct.toFixed(1) + '%;background:rgba(167,139,250,0.35);"></span>'
      + '</div>';
  }


    function _buildHourlyCards(dayOffset) {
    var sky = _computeDayData(dayOffset || 0);
    var riseH = _parseTimeToHours(sky.sunrise) || 6;
    var setH = _parseTimeToHours(sky.sunset) || 18;
    var moonEmoji = sky.moonPhase ? _phaseToEmoji(sky.moonPhase) : '🌙';
    var isFullMoon = sky.moonPhase && sky.moonPhase.indexOf('Full') !== -1;
    var showStars = !isFullMoon;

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

      html += '<div class="sky-hr-card ' + bgClass + '" title="' + timeStr + ' · Sun ' + sunElev + '° · Moon ' + moonElev + '°">';
      // Time label
      html += '<div class="sky-hr-time">' + (h % 2 === 0 ? h12 + ' ' + ampm : '') + '</div>';
      // Sun indicator
      html += '<div class="sky-hr-body">';
      if (isDay || isTwilight) {
        var sunY = 100 - sunPct;
        html += '<div class="sky-hr-sun" style="bottom:' + sunY + '%;opacity:' + (isTwilight ? 0.4 : (sunElev > 0 ? 1 : 0.3)) + ';">☀️</div>';
      }
      // Moon indicator
      var moonY = 100 - moonPct;
      html += '<div class="sky-hr-moon" style="bottom:' + moonY + '%;opacity:' + (moonElev > -6 ? 0.9 : 0.15) + ';">' + moonEmoji + '</div>';
      // Stars (night cards, not full moon)
      if (isNight && showStars) {
        html += '<div class="sky-hr-stars" style="opacity:' + (sky.moonIllum < 50 ? 0.8 : 0.3) + ';">✦ ✧ ✦</div>';
      }
      // Elevation bar
      html += '<div class="sky-hr-elev-bar" style="height:' + Math.max(2, sunPct) + '%;background:' + (isDay ? 'rgba(251,191,36,0.5)' : 'rgba(148,163,184,0.3)') + ';"></div>';
      html += '</div>';
      // Sun/moon elevation numbers
      html += '<div class="sky-hr-elev-label">' + (h === Math.round(riseH) ? '🌅' : h === Math.round(setH) ? '🌇' : '' ) + '</div>';
      html += '</div>';
    }
    html += '</div>';
    return html;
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
      dawn:     { icon: '🌄', desc: 'First light illuminates the sky — ideal for pre-dawn starts.' },
      sunrise:  { icon: '🌅', desc: 'Sun disk crests the horizon — golden light for photography.' },
      golden:   { icon: '✨', desc: 'Warm golden hour light — best for landscape photography.' },
      noon:     { icon: '☀️', desc: 'Sun at peak elevation — shortest shadows, harshest light.' },
      sunset:   { icon: '🌇', desc: 'Sun disk dips below horizon — spectacular evening colors.' },
      dusk:     { icon: '🌆', desc: 'Twilight fades to darkness — stars begin to appear.' },
      moonrise: { icon: '🌙', desc: 'Moon crests the horizon — plan night hikes around moon phase.' },
      moonset:  { icon: '🌙', desc: 'Moon dips below horizon — darkest skies for stargazing.' }
    };
    var ti = typeInfo[evtType] || { icon: '🌇', desc: 'Sky transition window for photography and trail navigation.' };
    var desc = evtDesc || ti.desc;
    var icon = ti.icon;

    // Compute type pill label
    var typePill = evtPhase || evtType ? (evtType === 'moonrise' || evtType === 'moonset' ? '🌙 ' + evtType.charAt(0).toUpperCase() + evtType.slice(1) : (ti.icon + ' ' + (evtTitle || '').replace(/[🌄🌅✨☀️🌇🌆🌙]/g, '').trim())) : '🌇 Sky Event';
    if (!typePill || typePill === ' ') typePill = '🌇 Sky Event';

    // Resource links
    var wikiQuery = encodeURIComponent((evtTitle || 'Sun') + ' ' + (evtType || 'sunrise') + ' astronomy');
    var resourceLinks = [
      { icon: '📖', label: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=' + wikiQuery + '&title=Special%3ASearch' },
      { icon: '🚀', label: 'NASA', url: 'https://science.nasa.gov/solar-system/skywatching/' },
      { icon: '📅', label: 'Time & Date', url: 'https://www.timeanddate.com/sun/' },
      { icon: '🔭', label: 'Heavens-Above', url: 'https://www.heavens-above.com/' }
    ];

    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      // ── Header: avatar + title + time + type pill ──
      + '<div class="sky-detail-header sky-detail-hdr-v2">'
      +   '<div class="sky-detail-ico">' + icon + '</div>'
      +   '<div style="flex:1;min-width:0;">'
      +     '<div class="sky-detail-title">' + _esc(evtTitle || 'Sky Event') + '</div>'
      +     '<div class="sky-detail-time">⏰ ' + _esc(evtTime || '—') + '</div>'
      +     '<span class="sky-detail-type-pill">' + typePill + '</span>'
      +   '</div>'
      + '</div>'
      // ── Unsplash image (async-filled) ──
      + '<div class="sky-detail-image-wrap"><div class="sky-detail-image-container" id="sky-detail-img-' + (evtTime ? evtTime.replace(/[^\w]/g, '') : 'now') + '"><div class="sky-detail-image-loading">🔄</div></div></div>'
      // ── Description body ──
      + '<div class="sky-detail-body sky-detail-body-v2">'
      +   '<p><strong>Description:</strong> ' + _esc(desc) + '</p>'
      +   '<p><strong>Best for:</strong> ' + (evtType === 'sunrise' || evtType === 'golden' ? 'Photography, morning hikes, trail running' : evtType === 'sunset' || evtType === 'dusk' ? 'Evening walks, photography, camp setup' : evtType === 'moonrise' ? 'Night hiking, lunar photography, nocturnal wildlife' : evtType === 'moonset' ? 'Stargazing, astrophotography, dark-sky observation' : evtType === 'dawn' ? 'Alpine starts, pre-dawn navigation, birdwatching' : 'Outdoor activities, navigation planning') + '</p>'
      + '</div>'
      // ── Resource links (collapsible) ──
      + '<div class="sky-detail-resources">'
      + '<button class="sky-detail-resources-toggle" onclick="var n=this.nextElementSibling;n.hidden=!n.hidden;this.setAttribute(\'aria-expanded\',!n.hidden)" type="button" aria-expanded="false">📚 Learn more about ' + _esc(evtTitle || 'this event') + '</button>'
      + '<div class="sky-detail-resources-list" hidden>';
    for (var ri = 0; ri < resourceLinks.length; ri++) {
      detailHtml += '<a href="' + resourceLinks[ri].url + '" target="_blank" rel="noopener" class="sky-detail-resource-link">' + resourceLinks[ri].icon + ' ' + resourceLinks[ri].label + '</a>';
    }
    detailHtml += '</div></div>'
      // ── Action buttons ──
      + '<button type="button" data-event-name="' + _esc(evtTitle || 'Sky Event') + '" data-event-date="' + eventIso + '" onclick="_openSkyGoogleCalendar(this)" class="sky-detail-cta">📅 Add to Google Calendar</button>'
      + '<button type="button" data-event-name="' + _esc(evtTitle || 'Sky Event') + '" data-event-date="' + eventIso + '" onclick="_planSkyTrip(this)" class="sky-detail-plan">🧭 Plan Trip</button>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('sky-event-detail', {
        title: evtTitle || 'Sky Event',
        icon: icon,
        props: { html: detailHtml }
      });
      // Async Unsplash image — fetch from server, fall back gracefully
      if (typeof window.cachedRpc === 'function' && evtTitle) {
        window.__skyUnsplashCache = window.__skyUnsplashCache || {};
        var cacheKey = 'skyimg_' + evtTitle.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase().slice(0, 60);
        var imgId = 'sky-detail-img-' + (evtTime ? evtTime.replace(/[^\w]/g, '') : 'now');
        // Timeout fallback: if no image loads in 5s, replace spinner with a subtle placeholder
        var fallbackTimer = setTimeout(function () {
          var container = document.getElementById(imgId);
          if (container && container.querySelector('.sky-detail-image-loading')) {
            container.innerHTML = '<div class="sky-detail-image-loading" style="opacity:0.3;font-size:14px;">🌄</div>';
          }
        }, 5000);
        setTimeout(function () {
          var cached = window.__skyUnsplashCache[cacheKey];
          if (cached) {
            clearTimeout(fallbackTimer);
            var container = document.getElementById(imgId);
            if (container) {
              container.innerHTML = '<img src="' + _esc(cached) + '" alt="' + _esc(evtTitle) + '" class="sky-detail-image" loading="lazy" onerror="this.style.display=\'none\'" />';
            }
            return;
          }
          window.cachedRpc('searchUnsplash', evtTitle + ' sky landscape')
            .then(function (imgUrl) {
              clearTimeout(fallbackTimer);
              if (!imgUrl || typeof imgUrl !== 'string') return;
              window.__skyUnsplashCache[cacheKey] = imgUrl;
              var container = document.getElementById(imgId);
              if (container) {
                container.innerHTML = '<img src="' + _esc(imgUrl) + '" alt="' + _esc(evtTitle) + '" class="sky-detail-image" loading="lazy" onerror="this.style.display=\'none\'" />';
              }
            })
            .catch(function () {
              clearTimeout(fallbackTimer);
              var container = document.getElementById(imgId);
              if (container && container.querySelector('.sky-detail-image-loading')) {
                container.innerHTML = '<div class="sky-detail-image-loading" style="opacity:0.3;font-size:14px;">🌄</div>';
              }
            });
        }, 200);
      }
    } else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast('🌅 ' + evtTitle + ' (' + evtTime + ')', 'info');
    }
  }

  function _buildHtml(props) {
    var dayOffset = (props && typeof props.dayOffset === 'number') ? props.dayOffset : 0;
    var sky = _readSkyData();

    // ── Condensed view ──
    var home = _readHomeLocation();
    var hasHome = home.lat != null && home.lon != null;
    var html = '<div class="sheet-condensed">'
      + '<div class="sky-condensed-section">'
      + '<div class="sky-condensed-badge">🌅 Skyline</div>'
      + '<div class="panel-condensed-emoji">🌅</div>'
      + '<div class="panel-condensed-title">Skyline</div>'
      + '<div class="panel-condensed-sub">Solar & lunar trajectories</div>'
      + '</div>'
      + (hasHome ? '' : '<div class="sky-loc-warning" role="status" aria-live="polite">⚠️ Using generic skyline calculation — set home location for accurate times</div>');

    // Day navigation + multi-day preview (combined strip)
    html += _buildDayStrip(dayOffset);

    // Compact stats
    html += '<div class="sky-pad-12-8"><div class="sky-stat-row">'
      + '<div class="sky-stat"><div class="v">' + _esc(sky.daylightHrs) + '</div><div class="l">Daylight</div></div>'
      + '<div class="sky-stat"><div class="v v--sunrise">' + _esc(sky.sunrise) + '</div><div class="l">Rise</div></div>'
      + '<div class="sky-stat"><div class="v v--sunset">' + _esc(sky.sunset) + '</div><div class="l">Set</div></div>'
      + '<div class="sky-stat"><div class="v v--moon">' + _esc(sky.moonrise) + '</div><div class="l">Moon</div></div>'
      + '</div></div>'
      + '<div class="sky-pad-12-8"><div class="sky-hero-home' + (hasHome ? '' : ' sky-hero-home-unset') + '" id="sky-hero-home-condensed" role="button" tabindex="0" aria-label="' + (hasHome ? 'Home base: ' + (home.name || '') : 'Set home base') + '">'
      + '<div class="sky-hero-home-label">Home Base</div>'
      + '<b class="sky-hero-home-val">' + (hasHome ? _esc(home.name || home.lat.toFixed(2) + ', ' + home.lon.toFixed(2)) : 'Set home →') + '</b>'
      + '</div></div>';

    // Sun + Moon arc
    html += '<div class="sky-pad-12-8"><div class="sky-section-label">Live Position</div>'
      + _buildSunArc(sky, 50, dayOffset)
      + _buildMoonArc(sky, 50, dayOffset)
      + '</div>';

    // Phase bar
    html += '<div class="sky-pad-12-8">' + _buildPhaseBar(sky) + '</div>';

    // Quick events
    html += '<div class="sky-pad-12"><div class="sky-section-label" style="margin-bottom:6px;">Transitions</div>'
      + '<div style="display:flex;flex-direction:column;gap:4px;">'
      + '<div class="sky-ev" data-evt-title="Dawn" data-evt-time="' + _esc(sky.dawn) + '" data-evt-desc="First light."><span>🌄 Dawn</span><span class="v--sunrise">' + _esc(sky.dawn) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Sunrise" data-evt-time="' + _esc(sky.sunrise) + '" data-evt-desc="Sun disk over horizon."><span>🌅 Sunrise</span><span class="v--sunrise">' + _esc(sky.sunrise) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Golden Hour" data-evt-time="' + _esc(sky.goldenHour) + '" data-evt-desc="Warm light window."><span>✨ Golden</span><span class="v--sunset">' + _esc(sky.goldenHour) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Moonrise" data-evt-time="' + _esc(sky.moonrise) + '" data-evt-desc="Moon above horizon."><span>🌙 Moonrise</span><span class="v--moon">' + _esc(sky.moonrise) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Sunset" data-evt-time="' + _esc(sky.sunset) + '" data-evt-desc="Sun disk below horizon."><span>🌇 Sunset</span><span class="v--sunset">' + _esc(sky.sunset) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Dusk" data-evt-time="' + _esc(sky.dusk) + '" data-evt-desc="Darkness falls."><span>🌆 Dusk</span><span class="v--sunset">' + _esc(sky.dusk) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Moonset" data-evt-time="' + _esc(sky.moonset) + '" data-evt-desc="Moon below horizon."><span>🌙 Moonset</span><span class="v--moon">' + _esc(sky.moonset) + '</span></div>'
      + '</div></div>';

    html += '<button type="button" class="panel-open-full-btn" id="skytime-panel-open-full">⛶ Open Full Skyline</button>'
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
      + '<div style="flex:1;min-width:0;">'
      + '<div class="sky-hero-title">Skyline <span class="sky-hero-day-label">' + _buildDayLabel(dayOffset) + '</span></div>'
      + (hasHome ? '' : '<div class="sky-loc-warning" style="margin-bottom:8px;" role="status" aria-live="polite">⚠️ Generic calculation — set home location for accurate sun/moon times</div>')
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
      + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">View</div>'
      + '<div class="panel-overflow-row">'
      + '<button class="panel-overflow-chk active" data-view="full" type="button" role="menuitem">📐 Full Width</button>'
      + '<button class="panel-overflow-chk" data-view="cards" type="button" role="menuitem">🃏 Cards</button>'
      + '<button class="panel-overflow-chk" data-view="table" type="button" role="menuitem">📋 Table</button>'
      + '</div></div>'
      + '<div class="panel-overflow-section"><div class="panel-overflow-section-label">Show</div>'
      + '<div class="panel-overflow-row">'
      + '<button class="panel-overflow-chk active" data-display="all" type="button" role="menuitem">☀️🌙 Both</button>'
      + '<button class="panel-overflow-chk" data-display="day" type="button" role="menuitem">☀️ Day</button>'
      + '<button class="panel-overflow-chk" data-display="night" type="button" role="menuitem">🌙 Night</button>'
      + '</div></div>'
      + '</div></div>'
      + '<div class="sky-hero-home' + (hasHome ? '' : ' sky-hero-home-unset') + '" id="sky-hero-home" role="button" tabindex="0" aria-label="' + (hasHome ? 'Home base: ' + (home.name || '') : 'Set home base') + '">'
      + '<div class="sky-hero-home-label">Home Base</div>'
      + '<b class="sky-hero-home-val">' + (hasHome ? _esc(home.name || home.lat.toFixed(2) + ', ' + home.lon.toFixed(2)) : 'Set home →') + '</b>'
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

    // Day navigation + multi-day preview (combined strip)
    html += _buildDayStrip(dayOffset);

    // ── View containers ──
    // Full width view (default)
    html += '<div id="sky-view-full">'
      + '<div class="sky-stat-row" style="margin-bottom:12px;">'
      + '<div class="sky-stat"><div class="v">' + _esc(sky.daylightHrs) + '</div><div class="l">Daylight</div></div>'
      + '<div class="sky-stat"><div class="v v--sunrise">' + _esc(sky.sunrise) + '</div><div class="l">Sunrise</div></div>'
      + '<div class="sky-stat"><div class="v v--sunset">' + _esc(sky.sunset) + '</div><div class="l">Sunset</div></div>'
      + '<div class="sky-stat"><div class="v v--moon">' + _esc(sky.moonrise) + '</div><div class="l">Moonrise</div></div>'
      + '<div class="sky-stat"><div class="v v--moon-phase">' + _esc(sky.moonPhase) + '</div><div class="l">Moon</div></div>'
      + '</div>'
      // Interactive elevation chart
      + '<div class="sky-elevation-wrap" id="sky-elevation-wrap">'
      + _buildElevationChart(sky, dayOffset)
      + '<div class="sky-cursor" id="sky-cursor"></div>'
      + '<div class="sky-cursor-tip" id="sky-cursor-tip">12:00 · +64°</div>'
      + '</div>'
      // Legend
      + '<div class="sky-legend">'
      + '<span><span class="sky-legend-line" style="background:#f59e0b"></span> Sun</span>'
      + '<span><span class="sky-legend-line" style="background:#a78bfa"></span> Moon</span>'
      + '<span><span class="sky-legend-swatch" style="background:#1e293b"></span> Night</span>'
      + '<span><span class="sky-legend-swatch" style="background:#6366f1"></span> Twilight</span>'
      + '<span><span class="sky-legend-swatch" style="background:#f59e0b"></span> Golden</span>'
      + '<span><span class="sky-legend-swatch" style="background:#38bdf8"></span> Daylight</span>'
      + '</div>'
      // Phase bar
      + _buildPhaseBar(sky)
      // Event cards - compact 2-col grid
      + '<div class="sky-event-grid">';
    var rows = [
      ['🌄 Dawn', sky.dawn, '#818cf8', 'First light', '18° below'],
      ['🌅 Sunrise', sky.sunrise, '#fbbf24', 'Sun up', '0° horizon'],
      ['✨ Golden Hour', sky.goldenHour, '#f59e0b', 'Warm light', 'Photography'],
      ['☀️ Solar Noon', sky.solarNoon, '#38bdf8', 'Peak elevation', '+' + _elevationAt(12, _parseTimeToHours(sky.sunrise), _parseTimeToHours(sky.sunset)) + '°'],
      ['🌙 Moonrise', sky.moonrise, '#a78bfa', 'Moon up', sky.moonPhase],
      ['🌇 Sunset', sky.sunset, '#f59e0b', 'Sun down', '0° horizon'],
      ['🌆 Dusk', sky.dusk, '#818cf8', 'Darkness', 'Night starts'],
      ['🌙 Moonset', sky.moonset, '#a78bfa', 'Moon down', 'Below horizon']
    ];
    var skyTypes = ['dawn','sunrise','golden','noon','moonrise','sunset','dusk','moonset'];
    for (var i = 0; i < rows.length; i++) {
      var c = rows[i][2];
      var evtType = skyTypes[i] || '';
      var evtPhase = (i >= 4 && i <= 7) ? (rows[i][4] || '') : '';
      html += '<div class="sky-ev sky-ev-clickable" data-evt-title="' + _esc(rows[i][0]) + '" data-evt-time="' + _esc(rows[i][1]) + '" data-evt-desc="' + _esc(rows[i][3]) + '" data-evt-type="' + evtType + '" data-evt-phase="' + _esc(evtPhase) + '" style="animation-delay:' + (i * 40) + 'ms;">'
        + '<div class="sky-event-card">'
        + '<div class="sky-event-icon-wrap" style="background:' + c + '20;border:1px solid ' + c + '40;">' + rows[i][0].split(' ')[0] + '</div>'
        + '<div class="sky-event-body">'
        + '<div class="sky-event-name">' + _esc(rows[i][0]) + '</div>'
        + '<div class="sky-event-sub">' + _esc(rows[i][4]) + '</div>'
        + '</div></div>'
        + '<div class="sky-event-time" style="color:' + c + '">' + _esc(rows[i][1]) + '</div>'
        + '</div>';
    }
    html += '</div></div>' // end #sky-view-full
    // Cards view (hourly cards, 1 per hour)
    + '<div id="sky-view-cards" style="display:none;">'
    + _buildHourlyCards(dayOffset)
    + '</div>'
    // Table view (placeholder)
    + '<div id="sky-view-table" style="display:none;">'
    + '<div style="padding:20px;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;">Table view coming soon</div>'
    + '</div>';

    html += '</div>';
    return html;
  }

  var _locationUnsub = function() {};
  var _currentDayOffset = 0;
  var _homePollTimer = null;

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
    slotEl.innerHTML = _buildHtml(props);

    var cta = slotEl.querySelector('#skytime-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Home base CTA → open set-location panel ────────────────────
    var homeCtas = slotEl.querySelectorAll('#sky-hero-home, #sky-hero-home-condensed');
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

    // Wire unified day-strip clicks (replaces separate nav + cards wiring)
    var dsCards = slotEl.querySelectorAll('.sky-ds-card');
    for (var ds = 0; ds < dsCards.length; ds++) {
      (function (card) {
        card.addEventListener('click', function () {
          var day = parseInt(card.getAttribute('data-day'), 10);
          if (isNaN(day)) return;
          _currentDayOffset = day;
          mount(slotEl, { dayOffset: day });
        });
        card.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            var day = parseInt(card.getAttribute('data-day'), 10);
            if (isNaN(day)) return;
            _currentDayOffset = day;
            mount(slotEl, { dayOffset: day });
          }
        });
      })(dsCards[ds]);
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
      // View chips
      var viewChips = overflowPopover.querySelectorAll('[data-view]');
      for (var vc = 0; vc < viewChips.length; vc++) {
        (function (chip) {
          chip.addEventListener('click', function (ev) {
            ev.stopPropagation();
            var view = chip.getAttribute('data-view');
            for (var vci = 0; vci < viewChips.length; vci++) {
              viewChips[vci].classList.remove('active');
            }
            chip.classList.add('active');
            var views = ['full', 'cards', 'table'];
            for (var vi = 0; vi < views.length; vi++) {
              var container = slotEl.querySelector('#sky-view-' + views[vi]);
              if (container) container.style.display = views[vi] === view ? '' : 'none';
            }
            _closeOverflow();
          });
        })(viewChips[vc]);
      }
      // Display filter chips
      var displayChips = overflowPopover.querySelectorAll('[data-display]');
      for (var dc = 0; dc < displayChips.length; dc++) {
        (function (chip) {
          chip.addEventListener('click', function (ev) {
            ev.stopPropagation();
            for (var dci = 0; dci < displayChips.length; dci++) {
              displayChips[dci].classList.remove('active');
            }
            chip.classList.add('active');
            var display = chip.getAttribute('data-display');
            var cards = slotEl.querySelectorAll('.sky-hr-card');
            for (var ci = 0; ci < cards.length; ci++) {
              var isNight = cards[ci].classList.contains('sky-hr-night');
              if (display === 'all' || (display === 'day' && !isNight) || (display === 'night' && isNight)) {
                cards[ci].style.display = '';
              } else {
                cards[ci].style.display = 'none';
              }
            }
            _closeOverflow();
          });
        })(displayChips[dc]);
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
    unmount: function () { _locationUnsub(); _clearHomePoll(); },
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
      // Close any open sub-panel first
      if (window.globalRightInspector) {
        if (typeof window.globalRightInspector.closeSubPanel === 'function') {
          try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
        }
        if (typeof window.globalRightInspector.close === 'function') {
          try { window.globalRightInspector.close(); } catch (_) {}
        }
      }
      // Navigate to Trip Designer with the event name as context
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        try { window.globalShellMode.set('designer'); } catch (_) {}
      }
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('🧭 Planning trip: "' + name + '" — set your dates and gear', 'info');
      }
    };
  }
})();
