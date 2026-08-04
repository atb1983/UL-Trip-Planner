/**
 * SkylineWidget — Dashboard inner widget component for solar & lunar skyline.
 * ==============================================================================
 * Renders a single integrated sun + moon elevation chart (shared 24h time axis),
 * day/night bands, live position dots, elevation curves, and rise/set times.
 * Attaches window.mountSkylineWidget and window.unmountSkylineWidget.
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Chart CSS (design tokens, namespaced sky-*) ─────────────────
  var SKY_CSS = ''
    + '.sky-chart{position:relative;height:62px;margin:6px 0 2px;border-radius:var(--radius-sm,8px);overflow:hidden;background:linear-gradient(180deg,rgba(6,182,212,0.06),rgba(15,23,42,0.2));}'
    + '.sky-svg{position:absolute;inset:0;width:100%;height:100%;}'
    + '.sky-night-band{fill:rgba(7,12,22,0.55);}'
    + '.sky-day-band{fill:rgba(6,182,212,0.05);}'
    + '.sky-horizon{stroke:rgba(255,255,255,0.18);stroke-width:1;}'
    + '.sky-sun-area{fill:url(#skySunArea);}'
    + '.sky-sun-curve{fill:none;stroke:#fbbf24;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;}'
    + '.sky-moon-area{fill:url(#skyMoonArea);}'
    + '.sky-moon-curve{fill:none;stroke:#a78bfa;stroke-width:1.4;stroke-dasharray:4,3;stroke-linecap:round;stroke-linejoin:round;}'
    + '.sky-sun-dot{position:absolute;width:11px;height:11px;margin:-5.5px 0 0 -5.5px;border-radius:50%;background:radial-gradient(circle,#fde68a,#f59e0b);box-shadow:0 0 10px rgba(251,191,36,0.85),0 0 0 2px rgba(251,191,36,0.25);border:none;transition:left 0.6s ease,top 0.6s ease;pointer-events:none;}'
    + '.sky-moon-dot{position:absolute;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:radial-gradient(circle,#e2e8f0,#a78bfa);box-shadow:0 0 8px rgba(167,139,250,0.7),0 0 0 2px rgba(167,139,250,0.2);border:none;transition:left 0.6s ease,top 0.6s ease;pointer-events:none;}'
    + '.sky-time-row{display:flex;justify-content:space-between;font-size:9.5px;color:var(--text-secondary,#94a3b8);font-weight:600;margin-top:3px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.sky-time-row b{color:var(--text-primary,#f8fafc);font-weight:800;}'
    + '.sky-moon-info{display:flex;align-items:center;gap:7px;margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06);}'
    + '.sky-moon-emoji{font-size:20px;line-height:1;flex-shrink:0;}'
    + '.sky-moon-phase{font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);}'
    + '.sky-moon-illum{font-size:9px;color:var(--text-tertiary,#64748b);}'
    + '.sky-moon-times{margin-left:auto;text-align:right;font-size:9.5px;color:var(--text-secondary,#94a3b8);font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.sky-moon-times b{color:var(--text-primary,#f8fafc);font-weight:800;}'
    + '@media (prefers-reduced-motion:reduce){.sky-sun-dot,.sky-moon-dot{transition:none!important}}';

  // ── Client-side sun-times approximation (matches inspirationWidget.js) ──
  function _approxSunTimes(lat, date) {
    var safeLat = (typeof lat === 'number' && !isNaN(lat)) ? lat : 40;
    var start = Date.UTC(date.getFullYear(), 0, 0);
    var diff = date.getTime() - start;
    var d = Math.floor(diff / 86400000);
    var deltaDeg = 23.45 * Math.sin((2 * Math.PI / 365) * (284 + d));
    var phi = safeLat * Math.PI / 180;
    var delta = deltaDeg * Math.PI / 180;
    var cosH = -Math.tan(phi) * Math.tan(delta);
    if (cosH > 1) return { sunriseMinutes: 12 * 60, sunsetMinutes: 12 * 60 + 1 };
    if (cosH < -1) return { sunriseMinutes: 0, sunsetMinutes: 24 * 60 - 1 };
    var H = (Math.acos(cosH) * 180 / Math.PI) / 15;
    var noonMinutes = 12 * 60;
    return {
      sunriseMinutes: Math.max(0, Math.min(24 * 60, Math.round(noonMinutes - H * 60))),
      sunsetMinutes: Math.max(0, Math.min(24 * 60, Math.round(noonMinutes + H * 60)))
    };
  }

  function _fmtMinutes(totalMins) {
    var h = Math.floor(totalMins / 60);
    var m = Math.floor(totalMins % 60);
    var ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
  }

  // Parse "7:05 AM" / "7:05 PM" / "19:05" back to minutes-of-day.
  function _parseFmtTime(str) {
    if (!str || str === '—') return null;
    var m = String(str).match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!m) return null;
    var h = parseInt(m[1], 10);
    var min = parseInt(m[2], 10);
    var ap = (m[3] || '').toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  }

  // Elevation (0→1) of a body between rise and set, peaking at mid-transit.
  function _elevFrac(t, riseM, setM) {
    if (riseM == null || setM == null || setM <= riseM) return null;
    if (t < riseM || t > setM) return null;
    return Math.sin(Math.PI * (t - riseM) / (setM - riseM));
  }

  // ── Simple moon-phase approximation (0=new, 0.5=full) ──
  function _approxMoonPhase(date) {
    // Known new moon: Jan 6, 2000 (JD 2451549.5)
    var knownNewMoon = new Date(Date.UTC(2000, 0, 6, 18, 14)).getTime();
    var synMonth = 29.53058867 * 86400000;
    var diff = date.getTime() - knownNewMoon;
    var age = ((diff % synMonth) + synMonth) % synMonth;
    var frac = age / synMonth;
    var illum = Math.round((1 - Math.cos(2 * Math.PI * frac)) / 2 * 100);
    var name = 'New Moon';
    if (frac < 0.125) name = 'New Moon';
    else if (frac < 0.25) name = 'Waxing Crescent';
    else if (frac < 0.375) name = 'First Quarter';
    else if (frac < 0.5) name = 'Waxing Gibbous';
    else if (frac < 0.625) name = 'Full Moon';
    else if (frac < 0.75) name = 'Waning Gibbous';
    else if (frac < 0.875) name = 'Last Quarter';
    else name = 'Waning Crescent';
    return { name: name, illum: illum, frac: frac };
  }

  function _readSkyData() {
    var out = {
      sunrise: '—',
      sunset: '—',
      solarNoon: '—',
      daylightHrs: '—',
      moonPhase: '—',
      moonEmoji: '🌙',
      moonIllum: 0,
      moonrise: '—',
      moonset: '—'
    };

    try {
      if (typeof window !== 'undefined') {
        var svc = window.AstroEventsService;
        if (svc && typeof svc.getSunTimes === 'function') {
          var times = svc.getSunTimes();
          if (times) {
            if (times.sunrise) out.sunrise = times.sunrise;
            if (times.sunset) out.sunset = times.sunset;
            if (times.solarNoon) out.solarNoon = times.solarNoon;
            if (times.moonPhase) out.moonPhase = times.moonPhase;
            if (typeof times.moonIllum === 'number') out.moonIllum = times.moonIllum;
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
          if (data.moonPhase) out.moonPhase = data.moonPhase;
          if (typeof data.moonIllum === 'number') out.moonIllum = data.moonIllum;
          if (data.moonrise) out.moonrise = data.moonrise;
          if (data.moonset) out.moonset = data.moonset;
        }
      }
    } catch (_) {}

    // ── Fallback: compute sun times from home location (no API needed) ──
    if (out.sunrise === '—' && typeof window !== 'undefined' && window.globalLocationStore) {
      try {
        var home = window.globalLocationStore.getHomeLocationFlat();
        if (home && typeof home.lat === 'number') {
          var st = _approxSunTimes(home.lat, new Date());
          if (st.sunriseMinutes != null && st.sunsetMinutes != null) {
            out.sunrise = _fmtMinutes(st.sunriseMinutes);
            out.sunset = _fmtMinutes(st.sunsetMinutes);
            var noonMins = Math.round((st.sunriseMinutes + st.sunsetMinutes) / 2);
            out.solarNoon = _fmtMinutes(noonMins);
            var diffMins = st.sunsetMinutes - st.sunriseMinutes;
            if (diffMins < 0) diffMins += 24 * 60;
            var hrs = Math.floor(diffMins / 60);
            var mins = Math.round(diffMins % 60);
            out.daylightHrs = hrs + 'h ' + (mins < 10 ? '0' : '') + mins + 'm';
          }
          // Moon phase from simple sine approximation
          var phase = _approxMoonPhase(new Date());
          out.moonPhase = phase.name;
          out.moonIllum = phase.illum;
          // Rough moonrise/moonset: new moon rises ~sunrise, full moon rises ~sunset
          var moonLag = (phase.frac * 24 * 60); // minutes after sunrise the moon rises (0 at new, 720 at full)
          var riseMins = st.sunriseMinutes + moonLag;
          var setMins = riseMins + 12 * 60; // moon is up ~12 hours
          if (riseMins >= 24 * 60) riseMins -= 24 * 60;
          if (setMins >= 24 * 60) setMins -= 24 * 60;
          out.moonrise = _fmtMinutes(riseMins);
          out.moonset = _fmtMinutes(setMins);
        }
      } catch (_) {}
    }

    // Moon emoji from phase name
    var phaseLower = (out.moonPhase || '').toLowerCase();
    if (phaseLower.indexOf('new') !== -1) out.moonEmoji = '🌑';
    else if (phaseLower.indexOf('waxing crescent') !== -1) out.moonEmoji = '🌒';
    else if (phaseLower.indexOf('first quarter') !== -1) out.moonEmoji = '🌓';
    else if (phaseLower.indexOf('waxing gibbous') !== -1) out.moonEmoji = '🌔';
    else if (phaseLower.indexOf('full') !== -1) out.moonEmoji = '🌕';
    else if (phaseLower.indexOf('waning gibbous') !== -1) out.moonEmoji = '🌖';
    else if (phaseLower.indexOf('last quarter') !== -1 || phaseLower.indexOf('third quarter') !== -1) out.moonEmoji = '🌗';
    else if (phaseLower.indexOf('waning crescent') !== -1) out.moonEmoji = '🌘';
    else out.moonEmoji = '🌙';

    return out;
  }

  // ── Integrated sun + moon elevation chart ──────────────────────
  // Single 24h-time-axis chart. Sun rises at sunrise → peaks at solar
  // noon → sets at sunset (amber). Moon follows its own arc (purple,
  // dashed). Day band (cyan tint) spans sunrise→sunset; night bands
  // shade the rest. Live dots mark each body's current position.
  function _buildChart(sky) {
    var W = 100, H = 36;
    var horizonY = 32;
    var sunAmp = 24, moonAmp = 19;

    var sunriseM = _parseFmtTime(sky.sunrise);
    var sunsetM = _parseFmtTime(sky.sunset);
    var noonM = _parseFmtTime(sky.solarNoon);
    var moonriseM = _parseFmtTime(sky.moonrise);
    var moonsetM = _parseFmtTime(sky.moonset);
    if (sunriseM == null || sunsetM == null) {
      var st = _approxSunTimes(40, new Date());
      sunriseM = st.sunriseMinutes; sunsetM = st.sunsetMinutes;
    }
    if (noonM == null) noonM = Math.round((sunriseM + sunsetM) / 2);
    if (moonriseM == null) moonriseM = (sunriseM + 12 * 60) % 1440;
    if (moonsetM == null) moonsetM = (moonriseM + 12 * 60) % 1440;

    function x(t) { return Math.max(0, Math.min(W, (t / 1440) * W)); }
    function ySun(t) {
      var f = _elevFrac(t, sunriseM, sunsetM);
      if (f == null) return null;
      return horizonY - f * sunAmp;
    }
    function yMoon(t) {
      // Handle moonset wrapping past midnight
      var rise = moonriseM, set = moonsetM;
      if (set <= rise) set += 1440;
      var tt = t;
      if (tt < rise && set > 1440) tt += 1440;
      var f = _elevFrac(tt, rise, set);
      if (f == null) return null;
      return horizonY - f * moonAmp;
    }

    // Curve paths sampled every 20 minutes
    var sunPts = '', moonPts = '', sunArea = '', moonArea = '';
    var firstSunX = null, lastSunX = null, firstMoonX = null, lastMoonX = null;
    for (var t = 0; t <= 1440; t += 20) {
      var sx = x(t), sy = ySun(t);
      if (sy != null) {
        sunPts += (sunPts ? ' L ' : 'M ') + sx.toFixed(2) + ',' + sy.toFixed(2);
        if (firstSunX == null) firstSunX = sx;
        lastSunX = sx;
      }
      var mx = x(t), my = yMoon(t);
      if (my != null) {
        moonPts += (moonPts ? ' L ' : 'M ') + mx.toFixed(2) + ',' + my.toFixed(2);
        if (firstMoonX == null) firstMoonX = mx;
        lastMoonX = mx;
      }
    }
    if (sunPts && firstSunX != null && lastSunX != null) {
      sunArea = sunPts + ' L ' + lastSunX.toFixed(2) + ',' + horizonY.toFixed(1) +
        ' L ' + firstSunX.toFixed(2) + ',' + horizonY.toFixed(1) + ' Z';
    }
    if (moonPts && firstMoonX != null && lastMoonX != null) {
      moonArea = moonPts + ' L ' + lastMoonX.toFixed(2) + ',' + horizonY.toFixed(1) +
        ' L ' + firstMoonX.toFixed(2) + ',' + horizonY.toFixed(1) + ' Z';
    }

    // Day / night bands
    var dayStart = x(sunriseM), dayEnd = x(sunsetM);
    var bands = '';
    if (dayStart > 0.5) {
      bands += '<rect class="sky-night-band" x="0" y="0" width="' + dayStart.toFixed(1) + '" height="' + H + '"/>';
    }
    bands += '<rect class="sky-day-band" x="' + dayStart.toFixed(1) + '" y="0" width="' + (dayEnd - dayStart).toFixed(1) + '" height="' + H + '"/>';
    if (dayEnd < W - 0.5) {
      bands += '<rect class="sky-night-band" x="' + dayEnd.toFixed(1) + '" y="0" width="' + (W - dayEnd).toFixed(1) + '" height="' + H + '"/>';
    }

    // Live positions
    var now = new Date();
    var nowM = now.getHours() * 60 + now.getMinutes();
    var sunDot = { left: 50, top: 30 };
    var moonDot = { left: 50, top: 30 };
    var sunYnow = ySun(nowM);
    if (sunYnow != null) {
      sunDot.left = x(nowM); sunDot.top = sunYnow;
    } else {
      sunDot.left = nowM < sunriseM ? x(sunriseM) : x(sunsetM);
      sunDot.top = horizonY;
    }
    var moonYnow = yMoon(nowM);
    if (moonYnow != null) {
      moonDot.left = x(nowM); moonDot.top = moonYnow;
    } else {
      var riseNow = moonriseM, setNow = moonsetM;
      if (setNow <= riseNow) setNow += 1440;
      var nowAdj = nowM;
      if (nowAdj < riseNow && setNow > 1440) nowAdj += 1440;
      moonDot.left = x(nowAdj < riseNow ? riseNow % 1440 : (nowAdj > setNow ? setNow % 1440 : nowM));
      moonDot.top = horizonY;
    }

    var svg =
      '<svg class="sky-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Sun and moon elevation chart">' +
      '<defs>' +
        '<linearGradient id="skySunArea" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#fbbf24" stop-opacity="0.28"/>' +
          '<stop offset="100%" stop-color="#fbbf24" stop-opacity="0.02"/>' +
        '</linearGradient>' +
        '<linearGradient id="skyMoonArea" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#a78bfa" stop-opacity="0.22"/>' +
          '<stop offset="100%" stop-color="#a78bfa" stop-opacity="0.02"/>' +
        '</linearGradient>' +
      '</defs>' +
      bands +
      (sunArea ? '<path class="sky-sun-area" d="' + sunArea + '"/>' : '') +
      (moonArea ? '<path class="sky-moon-area" d="' + moonArea + '"/>' : '') +
      (moonPts ? '<path class="sky-moon-curve" d="' + moonPts + '"/>' : '') +
      (sunPts ? '<path class="sky-sun-curve" d="' + sunPts + '"/>' : '') +
      '<line class="sky-horizon" x1="0" y1="' + horizonY.toFixed(1) + '" x2="' + W + '" y2="' + horizonY.toFixed(1) + '"/>' +
      '</svg>';

    return {
      html: '<style>' + SKY_CSS + '</style>' +
        '<div class="sky-chart" id="sky-chart">' +
          svg +
          '<div class="sky-sun-dot" id="sky-sun-dot" style="left:' + (sunDot.left / W * 100).toFixed(2) + '%;top:' + (sunDot.top / H * 100).toFixed(2) + '%;" aria-hidden="true"></div>' +
          '<div class="sky-moon-dot" id="sky-moon-dot" style="left:' + (moonDot.left / W * 100).toFixed(2) + '%;top:' + (moonDot.top / H * 100).toFixed(2) + '%;" aria-hidden="true"></div>' +
        '</div>',
      sunriseM: sunriseM, sunsetM: sunsetM, noonM: noonM,
      moonriseM: moonriseM, moonsetM: moonsetM
    };
  }

  function mountSkylineWidget(slotEl, props) {
    if (!slotEl) return;
    var sky = _readSkyData();
    var chart = _buildChart(sky);
    var h = window.BaseWidget.header('🌇', 'Skyline & Sun Curve', null, { i18nKey: 'widget.title.skyline' });
    var miniPreview = '<div class="widget-mini-preview" style="gap:10px;">' +
      '<span style="font-size:18px;" aria-hidden="true">🌅</span>' +
      '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);">' + _esc(sky.sunrise) + '</span>' +
      '<span style="color:var(--text-tertiary,#64748b);">→</span>' +
      '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);">' + _esc(sky.sunset) + '</span>' +
      '<span style="margin-left:auto;font-size:10px;color:var(--text-secondary,#94a3b8);">' + _esc(sky.daylightHrs) + '</span>' +
    '</div>';

    var body = h + miniPreview +
      '<span style="font-size:10px;font-weight:700;color:#f59e0b;background:rgba(245,158,11,0.12);padding:2px 7px;border-radius:999px;">☀️ ' + _esc(sky.daylightHrs) + ' Daylight</span>' +

      // ── Integrated sun + moon chart ──
      chart.html +

      // Sun times row
      '<div class="sky-time-row">' +
        '<span>🌅 <b>' + _esc(sky.sunrise) + '</b></span>' +
        '<span>☀️ <b>' + _esc(sky.solarNoon) + '</b></span>' +
        '<span>🌆 <b>' + _esc(sky.sunset) + '</b></span>' +
      '</div>' +

      // ── Moon info + rise/set times ──
      '<div class="sky-moon-info">' +
        '<span class="sky-moon-emoji" aria-hidden="true">' + _esc(sky.moonEmoji) + '</span>' +
        '<div>' +
          '<div class="sky-moon-phase">' + _esc(sky.moonPhase) + '</div>' +
          '<div class="sky-moon-illum">' + _esc(String(sky.moonIllum)) + '% illuminated</div>' +
        '</div>' +
        '<div class="sky-moon-times">' +
          '🌙 <b>' + _esc(sky.moonrise) + '</b> · 🌙 <b>' + _esc(sky.moonset) + '</b>' +
        '</div>' +
      '</div>';

    var html = window.BaseWidget.container(body, 'dw-card widget-skyline', { id: 'dw-skyline-card', style: 'cursor:pointer;' });

    slotEl.innerHTML = html;

    var card = slotEl.querySelector('#dw-skyline-card');
    if (card) {
      card.addEventListener('click', function () {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('skytime');
        }
      });
    }
  }

  function unmountSkylineWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshSkylineWidget(slotEl, props) {
    mountSkylineWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountSkylineWidget = mountSkylineWidget;
    window.unmountSkylineWidget = unmountSkylineWidget;
    window.refreshSkylineWidget = refreshSkylineWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Skyline', {
        mount: mountSkylineWidget,
        unmount: unmountSkylineWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountSkylineWidget, refreshSkylineWidget, unmountSkylineWidget };
