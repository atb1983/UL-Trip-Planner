/**
 * SkylineWidget — Dashboard inner widget component for solar & lunar skyline.
 * ==============================================================================
 * Renders a single integrated sun + moon elevation chart (shared 24h time axis),
 * day/night bands, live position dots, elevation curves, and rise/set times.
 * Attaches window.mountSkylineWidget and window.unmountSkylineWidget.
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

import { SkyDataService } from '/js/services/SkyDataService.mjs';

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
     // One quiet line per fact (user request 2026-11: remove duplication, make
     // the card more professional). Daylight lives ONLY in the header chip; the
     // mini row states rise → set and nothing else; the times under the chart
     // are one aligned row, and the moon is a single line.
     + '.sky-daylight-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:rgba(251,191,36,0.10);border:1px solid rgba(251,191,36,0.22);color:#fcd34d;font-size:9px;font-weight:800;letter-spacing:.3px;white-space:nowrap}'
     + '.sky-mini{display:flex;align-items:center;gap:8px}'
     + '.sky-mini-ico{font-size:16px;line-height:1}'
     + '.sky-mini-time{font-family:var(--font-display,Sora,sans-serif);font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc)}'
     + '.sky-mini-arrow{color:var(--text-tertiary,#64748b)}'
     + '.sky-time{display:inline-flex;align-items:center;gap:4px}'
     + '.sky-time-ico{font-size:10px;opacity:.85;line-height:1}'
     + '.sky-moon-illum{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600}'
     + '.sky-moon-times b{color:var(--text-primary,#f8fafc);font-weight:800;}'
     + '@media (prefers-reduced-motion:reduce){.sky-sun-dot,.sky-moon-dot{transition:none!important}}'
     // Hover interactivity: cursor line + tooltip on the chart.
     + '.sky-chart{cursor:crosshair;}'
     + '.sky-cursor{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,0.35);pointer-events:none;opacity:0;transition:opacity 0.12s ease;}'
     + '.sky-chart:hover .sky-cursor{opacity:1;}'
     + '.sky-tooltip{position:absolute;bottom:4px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.92);border:1px solid rgba(255,255,255,0.18);color:var(--text-primary,#f8fafc);font-size:9px;font-weight:700;padding:3px 7px;border-radius:6px;pointer-events:none;opacity:0;transition:opacity 0.12s ease;white-space:nowrap;z-index:5;}'
     + '.sky-chart:hover .sky-tooltip{opacity:1;}'
     + '.sky-sun-curve,.sky-moon-curve{transition:stroke-width 0.15s ease,filter 0.15s ease;}'
     + '.sky-chart:hover .sky-sun-curve{stroke-width:2.6;filter:drop-shadow(0 0 3px rgba(251,191,36,0.5));}'
     + '.sky-chart:hover .sky-moon-curve{stroke-width:2.0;filter:drop-shadow(0 0 3px rgba(167,139,250,0.5));}';

  // ── Sun times for a PLACE — the canonical calculator, no local math ──
  // This used to be a noon-anchored approximation (sunrise = 12:00 − hour
  // angle) that ignored the longitude and the zone offset, so the chart drew
  // a solar-time day: the widget said 5:55 AM / 6:05 PM (with a 12:00 PM
  // solar noon) while the topbar pill said 8:10 / 20:20 for the same place and
  // day (user report). The row's times come from SkyDataService.readSkyData()
  // and this pair is the chart's fallback + band source, so the two could
  // disagree on ONE card. Both now read the same canonical place-aware math.
  // Only the degenerate polar answers stay local: they are the chart's
  // "no rise/set today" contract, not a clock reading.
  function _approxSunTimes(lat, date) {
    var placeLat = (typeof lat === 'number' && isFinite(lat)) ? lat : 40;
    var placeLon = null;
    var svc = SkyDataService || ((typeof window !== 'undefined') ? window.SkyDataService : null);
    try {
      if (svc && typeof svc.readHomeLocation === 'function') {
        var home = svc.readHomeLocation();
        if (home && typeof home.lat === 'number' && isFinite(home.lat)) {
          placeLat = home.lat;
          if (typeof home.lon === 'number' && isFinite(home.lon)) placeLon = home.lon;
        }
      }
    } catch (_) { /* no home location — the latitude hint stands */ }
    var sun = null;
    try {
      if (svc && typeof svc.computeSunTimesForDate === 'function') {
        sun = svc.computeSunTimesForDate(placeLat, date, placeLon);
      }
    } catch (_) { sun = null; }
    if ((!sun || sun.sunrise == null || sun.sunset == null)
        && typeof window !== 'undefined' && window.TripTimeAdvisor
        && typeof window.TripTimeAdvisor.sunTimesFor === 'function') {
      try { sun = window.TripTimeAdvisor.sunTimesFor(placeLat, placeLon, date); } catch (_) { sun = null; }
    }
    if (sun && sun.polarDay) return { sunriseMinutes: 0, sunsetMinutes: 24 * 60 - 1 };
    if (sun && sun.polarNight) return { sunriseMinutes: 12 * 60, sunsetMinutes: 12 * 60 + 1 };
    if (sun && sun.sunrise != null && sun.sunset != null) {
      return { sunriseMinutes: sun.sunrise, sunsetMinutes: sun.sunset };
    }
    return { sunriseMinutes: 12 * 60, sunsetMinutes: 12 * 60 + 1 };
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

  function _readSkyData() {
    // Single source of truth: SkyDataService (imported from
    // /js/services/SkyDataService.mjs — same module instance the shell uses).
    // The widget no longer owns any sky computation — it reads the same
    // canonical payload as SkytimePanel, so the collapsed and expanded views
    // always agree — even with no home location (the service falls back to
    // lat-40 astronomical math).
    var svc = SkyDataService || null;
    if (svc && typeof svc.readSkyData === 'function') {
      return svc.readSkyData();
    }
    // Defensive boot-contract guard (partial shell / widget sandbox).
    var st = _approxSunTimes(40, new Date());
    var diffMins = st.sunsetMinutes - st.sunriseMinutes;
    if (diffMins < 0) diffMins += 24 * 60;
    var hrs = Math.floor(diffMins / 60);
    var mins = Math.round(diffMins % 60);
    return {
      sunrise: _fmtMinutes(st.sunriseMinutes),
      sunset: _fmtMinutes(st.sunsetMinutes),
      solarNoon: _fmtMinutes(Math.round((st.sunriseMinutes + st.sunsetMinutes) / 2)),
      daylightHrs: hrs + 'h ' + (mins < 10 ? '0' : '') + mins + 'm',
      moonPhase: '—',
      moonEmoji: '🌙',
      moonIllum: 0,
      moonrise: '—',
      moonset: '—'
    };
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
          '<div class="sky-cursor" id="sky-cursor" aria-hidden="true"></div>' +
          '<div class="sky-tooltip" id="sky-tooltip" aria-hidden="true"></div>' +
        '</div>',
      sunriseM: sunriseM, sunsetM: sunsetM, noonM: noonM,
      moonriseM: moonriseM, moonsetM: moonsetM,
      sunDot: sunDot, moonDot: moonDot,
      ySun: ySun, yMoon: yMoon
    };
  }

  function mountSkylineWidget(slotEl, props) {
    if (!slotEl) return;
    var sky = _readSkyData();
    var chart = _buildChart(sky);
    // Daylight is ONE fact, stated once: the header chip. It used to appear
    // three times (a stray amber pill above the chart, the mini row's trailing
    // span, and implicitly in the chart's bands), which made a single reading
    // read as three stacked cards (user request 2026-11: remove duplication,
    // make it more pro).
    var h = window.BaseWidget.header(((window.UL_ICONS&&window.UL_ICONS.svgSunrise)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path></svg>'), 'Skyline & Sun Curve', null, {
      i18nKey: 'widget.title.skyline',
      metaHtml: '<span class="sky-daylight-chip"><span aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSun)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>') + '</span> ' + _esc(sky.daylightHrs) + '</span>'
    });
    var miniPreview = '<div class="widget-mini-preview sky-mini">' +
      '<span class="sky-mini-ico" aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSunrise)||"<svg class=\"ul-ico-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 3v3\"></path><path d=\"M5.6 6.6l2.1 2.1\"></path><path d=\"M3 13h3\"></path><path d=\"M18 13h3\"></path><path d=\"M16.3 8.7l2.1-2.1\"></path><path d=\"M3 18h18\"></path><path d=\"M7 13a5 5 0 0 1 10 0\"></path></svg>") + '</span>' +
      '<span class="sky-mini-time">' + _esc(sky.sunrise) + '</span>' +
      '<span class="sky-mini-arrow" aria-hidden="true">→</span>' +
      '<span class="sky-mini-time">' + _esc(sky.sunset) + '</span>' +
    '</div>';

    var body = h + miniPreview +
      // ── Integrated sun + moon chart ──
      chart.html +

      // One aligned row under the chart: which event each time is.
      '<div class="sky-time-row">' +
        '<span class="sky-time"><span class="sky-time-ico" aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSunrise)||"<svg class=\"ul-ico-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 3v3\"></path><path d=\"M5.6 6.6l2.1 2.1\"></path><path d=\"M3 13h3\"></path><path d=\"M18 13h3\"></path><path d=\"M16.3 8.7l2.1-2.1\"></path><path d=\"M3 18h18\"></path><path d=\"M7 13a5 5 0 0 1 10 0\"></path></svg>") + '</span><b>' + _esc(sky.sunrise) + '</b></span>' +
        '<span class="sky-time"><span class="sky-time-ico" aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSun)||"<svg class=\"ul-ico-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><circle cx=\"12\" cy=\"12\" r=\"4\"></circle><path d=\"M12 2v2\"></path><path d=\"M12 20v2\"></path><path d=\"m4.93 4.93 1.41 1.41\"></path><path d=\"m17.66 17.66 1.41 1.41\"></path><path d=\"M2 12h2\"></path><path d=\"M20 12h2\"></path><path d=\"m6.34 17.66-1.41 1.41\"></path><path d=\"m19.07 4.93-1.41 1.41\"></path></svg>") + '</span><b>' + _esc(sky.solarNoon) + '</b></span>' +
        '<span class="sky-time"><span class="sky-time-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path><path d="M16 21l-4-3-4 3"></path></svg></span><b>' + _esc(sky.sunset) + '</b></span>' +
      '</div>' +

      // Moon: phase + illumination + rise/set on ONE line.
      '<div class="sky-moon-info">' +
        '<span class="sky-moon-emoji" aria-hidden="true">' + _esc(sky.moonEmoji) + '</span>' +
        '<span class="sky-moon-phase">' + _esc(sky.moonPhase) + '</span>' +
        '<span class="sky-moon-illum">' + _esc(String(sky.moonIllum)) + '% illuminated</span>' +
        '<span class="sky-moon-times"><span aria-hidden="true" style="display:inline-flex;align-items:center;vertical-align:-0.1em"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="0.9em" height="0.9em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"></path><path d="m5 12 7-7 7 7"></path></svg></span> <b>' + _esc(sky.moonrise) + '</b> · <span aria-hidden="true" style="display:inline-flex;align-items:center;vertical-align:-0.1em"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="0.9em" height="0.9em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"></path><path d="m19 12-7 7-7-7"></path></svg></span> <b>' + _esc(sky.moonset) + '</b></span>' +
      '</div>';

    var html = window.BaseWidget.container(body, 'dw-card widget-skyline', { id: 'dw-skyline-card', style: 'cursor:pointer;' });

    slotEl.innerHTML = html;

    var card = slotEl.querySelector('#dw-skyline-card');
    if (card) {
      card.addEventListener('click', function (ev) {
        var target = ev && ev.target;
        var interactive = target && target.closest
          ? target.closest('button, input, a, select, textarea, .wam-trigger, [role="button"]')
          : null;
        if (interactive) return;
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
          window.globalOpenWidgetFullPanel('Skyline');
        }
      });
    }

    // Hover interactivity: cursor line + tooltip on the chart.
    var chartEl = slotEl.querySelector('#sky-chart');
    var cursorEl = slotEl.querySelector('#sky-cursor');
    var tooltipEl = slotEl.querySelector('#sky-tooltip');
    var sunDotEl = slotEl.querySelector('#sky-sun-dot');
    var moonDotEl = slotEl.querySelector('#sky-moon-dot');
    var hoverHandler = null;
    if (chartEl && cursorEl && tooltipEl && chart.ySun) {
      hoverHandler = function (e) {
        var rect = chartEl.getBoundingClientRect();
        var x = e.clientX - rect.left;
        var pct = Math.max(0, Math.min(1, x / rect.width));
        cursorEl.style.left = (pct * 100).toFixed(2) + '%';
        var mins = Math.round(pct * 1440);
        var h = Math.floor(mins / 60) % 24;
        var m = mins % 60;
        var ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        var timeStr = h + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
        var sunElev = chart.ySun(mins);
        var moonElev = chart.yMoon(mins);
        var sunPct = sunElev != null ? Math.round((1 - sunElev / 36) * 100) : null;
        var moonPct = moonElev != null ? Math.round((1 - moonElev / 36) * 100) : null;
        var parts = [timeStr];
        var _sunSvg = (window.UL_ICONS&&window.UL_ICONS.svgSun)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>';
        var _moonSvg = (window.UL_ICONS&&window.UL_ICONS.svgMoon)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path></svg>';
        if (sunPct != null) parts.push(_sunSvg + ' ' + sunPct + '%');
        if (moonPct != null) parts.push(_moonSvg + ' ' + moonPct + '%');
        tooltipEl.innerHTML = parts.join('  ');
        tooltipEl.style.left = (pct * 100).toFixed(2) + '%';
        if (sunDotEl) sunDotEl.style.transform = 'scale(1.4)';
        if (moonDotEl) moonDotEl.style.transform = 'scale(1.3)';
      };
      var leaveHandler = function () {
        cursorEl.style.opacity = '0';
        tooltipEl.style.opacity = '0';
        if (sunDotEl) sunDotEl.style.transform = '';
        if (moonDotEl) moonDotEl.style.transform = '';
      };
      chartEl.addEventListener('mouseenter', function () { cursorEl.style.opacity = '1'; });
      chartEl.addEventListener('mouseleave', leaveHandler);
      chartEl.addEventListener('mousemove', hoverHandler);
      slotEl.__skyListeners = slotEl.__skyListeners || [];
      slotEl.__skyListeners.push({ el: chartEl, type: 'mouseenter', fn: function () { cursorEl.style.opacity = '1'; } });
      slotEl.__skyListeners.push({ el: chartEl, type: 'mouseleave', fn: leaveHandler });
      slotEl.__skyListeners.push({ el: chartEl, type: 'mousemove', fn: hoverHandler });
    }
  }

  function unmountSkylineWidget(slotEl) {
    if (!slotEl) return;
    if (slotEl.__skyListeners && Array.isArray(slotEl.__skyListeners)) {
      for (var i = 0; i < slotEl.__skyListeners.length; i++) {
        var entry = slotEl.__skyListeners[i];
        if (entry && entry.el && typeof entry.el.removeEventListener === 'function') {
          entry.el.removeEventListener(entry.type, entry.fn);
        }
      }
      slotEl.__skyListeners = [];
    }
    slotEl.innerHTML = '';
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
