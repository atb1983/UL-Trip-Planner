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
  function _wT(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
    } catch (_) {}
    return fallback || key;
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
     + '.sky-cursor{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,0.35);pointer-events:none;opacity:0;transition:opacity 0.12s ease;z-index:4;}'
     + '.sky-chart:hover .sky-cursor{opacity:1;}'
     + '.sky-tooltip{position:absolute;bottom:4px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.92);border:1px solid rgba(255,255,255,0.18);color:var(--text-primary,#f8fafc);font-size:9px;font-weight:700;padding:3px 7px;border-radius:6px;pointer-events:none;opacity:0;transition:opacity 0.12s ease;white-space:nowrap;z-index:6;}'
     + '.sky-chart:hover .sky-tooltip{opacity:1;}'
     + '.sky-now-line{position:absolute;top:0;bottom:0;width:1px;background:rgba(6,182,212,0.75);box-shadow:0 0 6px rgba(6,182,212,0.35);pointer-events:none;z-index:3;}'
     + '.sky-now-label{position:absolute;top:2px;transform:translateX(-50%);padding:1px 5px;border-radius:999px;background:rgba(6,182,212,0.18);border:1px solid rgba(6,182,212,0.45);color:#67e8f9;font-size:8px;font-weight:800;letter-spacing:.2px;line-height:1.4;pointer-events:none;z-index:5;white-space:nowrap;}'
     + '.sky-sun-curve,.sky-moon-curve{transition:stroke-width 0.15s ease,filter 0.15s ease;}'
     + '.sky-chart:hover .sky-sun-curve{stroke-width:2.6;filter:drop-shadow(0 0 3px rgba(251,191,36,0.5));}'
     + '.sky-chart:hover .sky-moon-curve{stroke-width:2.0;filter:drop-shadow(0 0 3px rgba(167,139,250,0.5));}';

  // ── Widget chrome: day paging, Curve/Cards toggle, card deck ─────
  var SKY_WCSS = ''
    + '.sky-golden-band{fill:rgba(251,191,36,0.16);}'
    + '.sky-daylight-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:rgba(251,191,36,0.10);border:1px solid rgba(251,191,36,0.22);color:#fcd34d;font-size:9px;font-weight:800;letter-spacing:.3px;white-space:nowrap}'
    + '.sky-mini{display:flex;align-items:center;gap:8px}'
    + '.sky-mini-ico{font-size:16px;line-height:1}'
    + '.sky-mini-time{font-family:var(--font-display,Sora,sans-serif);font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc)}'
    + '.sky-mini-arrow{color:var(--text-tertiary,#64748b)}'
    + '.sky-view-cards .sky-mini{display:none}'
    + '.sky-view-cards .sky-widget-bar{margin:2px 0 2px}'
    + '.sky-view-cards .sky-wcards{padding:1px 0 2px;gap:4px;max-height:78px;overflow-y:hidden;scrollbar-width:none;-ms-overflow-style:none}'
    + '.sky-view-cards .sky-wcards::-webkit-scrollbar{display:none}'
    + '.sky-view-cards .sky-wcard{flex:0 0 76px;width:76px;min-height:56px;padding:3px 2px 2px;border-radius:8px}'
    + '.sky-view-cards .sky-wcard-time{font-size:8px;line-height:1}'
    + '.sky-view-cards .sky-wcard-body{height:22px;margin:1px 0}'
    + '.sky-view-cards .sky-wcard-sun{width:7px;height:7px}'
    + '.sky-view-cards .sky-wcard-moon{width:6px;height:6px}'
    + '.sky-view-cards .sky-wsummary{margin-top:2px;padding:2px 5px;font-size:8px;gap:4px;line-height:1.3}'
    + '.sky-widget-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:7px 0 4px;flex-wrap:wrap}'
    + '.sky-widget-nav,.sky-widget-toggle{flex:0 0 auto}'
    + '.sky-widget-day{min-width:0;overflow:hidden;text-overflow:ellipsis}'
    + '.sky-widget-nav{display:inline-flex;align-items:center;gap:2px;padding:1px;border:1px solid rgba(255,255,255,.09);border-radius:8px;background:rgba(255,255,255,.03)}'
    + '.sky-widget-navbtn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--text-tertiary,#64748b);font:700 14px/1 Inter,sans-serif;cursor:pointer}'
    + '.sky-widget-navbtn:hover{background:rgba(255,255,255,.08);color:var(--text-primary,#f8fafc)}'
    + '.sky-widget-navbtn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
    + '.sky-widget-day{font-size:9.5px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;padding:0 5px;font-family:Sora,sans-serif}'
    + '.sky-widget-toggle{display:inline-flex;align-items:center;gap:2px;padding:1px;border:1px solid rgba(255,255,255,.09);border-radius:8px;background:rgba(255,255,255,.03)}'
    + '.sky-widget-viewbtn{padding:0 7px;height:26px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--text-tertiary,#64748b);font:700 9.5px/1 Inter,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}'
    + '.sky-widget-viewbtn .ul-ico-svg{width:14px;height:14px}'
    + '.sky-widget-viewbtn:hover{background:rgba(255,255,255,.08);color:var(--text-primary,#f8fafc)}'
    + '.sky-widget-viewbtn.active{background:rgba(6,182,212,.16);border-color:rgba(6,182,212,.4);color:var(--accent,#06b6d4)}'
    + '.sky-widget-viewbtn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
    + '.sky-wcards{display:flex;flex-wrap:nowrap;gap:5px;width:100%;max-width:100%;min-width:0;box-sizing:border-box;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;scrollbar-width:thin;padding:2px 2px 6px;scroll-snap-type:x proximity}'
    + '.sky-wcard{flex:0 0 84px;width:84px;min-height:114px;position:relative;overflow:hidden;scroll-snap-align:start;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:5px 3px 4px;text-align:center;background:linear-gradient(180deg,rgba(6,182,212,.05),rgba(15,23,42,.25))}'
    + '.sky-wcard.sky-wcard-night{background:linear-gradient(180deg,rgba(30,41,59,.55),rgba(7,12,22,.82))}'
    + '.sky-wcard.sky-wcard-golden{border-color:rgba(251,191,36,.45);box-shadow:0 0 0 1px rgba(251,191,36,.14)}'
    + '.sky-wcard-time{display:block;font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums}'
    + '.sky-wcard-body{position:relative;display:block;height:62px;margin:2px 0}'
    + '.sky-wcard-sun{position:absolute;left:28%;width:10px;height:10px;border-radius:50%;transform:translate(-50%,50%);background:radial-gradient(circle,#fde68a,#f59e0b);box-shadow:0 0 8px rgba(251,191,36,.75)}'
    + '.sky-wcard-moon{position:absolute;left:70%;width:8px;height:8px;border-radius:50%;transform:translate(-50%,50%);background:#e2e8f0;box-shadow:0 0 6px rgba(167,139,250,.6)}'
    + '.sky-wcard-pitch{position:absolute;bottom:0;left:18%;right:18%;border-radius:3px 3px 0 0;background:rgba(251,191,36,.32)}'
    + '.sky-wcard::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;background-image:radial-gradient(1.1px 1.1px at 18% 22%,rgba(255,255,255,.9),transparent 100%),radial-gradient(1px 1px at 74% 16%,rgba(255,255,255,.8),transparent 100%),radial-gradient(1.2px 1.2px at 38% 48%,rgba(255,255,255,.85),transparent 100%),radial-gradient(1px 1px at 82% 56%,rgba(255,255,255,.65),transparent 100%),radial-gradient(1px 1px at 12% 70%,rgba(255,255,255,.6),transparent 100%),radial-gradient(1.2px 1.2px at 58% 82%,rgba(255,255,255,.75),transparent 100%)}'
    + '.sky-wcard.sky-wcard-night::before{opacity:var(--sky-stars-alpha,.6)}'
    + '.sky-wsummary{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:5px;margin-top:6px;padding:5px 7px;border-radius:9px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);font-size:9px;color:var(--text-secondary,#94a3b8)}'
    + '.sky-wsummary b{color:var(--text-primary,#f8fafc);font-weight:800}'
    + '.sky-wsep{opacity:.4}'
    + '@media (prefers-reduced-motion:reduce){.sky-wcard{transition:none}}';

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
    var mins = Math.floor(Number(totalMins));
    if (!isFinite(mins)) return '—';
    mins = ((mins % 1440) + 1440) % 1440;
    try {
      var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
      if (tf && typeof tf.formatMinutes === 'function') return tf.formatMinutes(mins) || '—';
      if (tf && typeof tf.formatHM === 'function') return tf.formatHM(Math.floor(mins / 60), mins % 60) || '—';
    } catch (_) {}
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    var ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ampm;
  }

  function _fmtSkyDisplayTime(value) {
    if (value == null) return '—';
    var s = String(value).trim();
    if (!s || s === '—') return '—';
    try {
      var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
      if (tf && typeof tf.formatAny === 'function') {
        var out = tf.formatAny(s);
        if (out) return out;
      }
    } catch (_) {}
    var mins = _parseFmtTime(s);
    return mins == null ? s : _fmtMinutes(mins);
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
  function _buildChart(sky, opts) {
    opts = opts || {};
    var W = (typeof opts.width === 'number' && opts.width > 0) ? opts.width : 100;
    var H = (typeof opts.height === 'number' && opts.height > 0) ? opts.height : 36;
    var horizonY = (typeof opts.horizonY === 'number') ? opts.horizonY : Math.round(H * 0.8889);
    var sunAmp = (typeof opts.sunAmp === 'number') ? opts.sunAmp : Math.round(H * 0.6667);
    var moonAmp = (typeof opts.moonAmp === 'number') ? opts.moonAmp : Math.round(H * 0.5278);
    var step = (typeof opts.step === 'number' && opts.step > 0) ? opts.step : 20;
    var uid = opts.uid ? String(opts.uid) : '';
    var sunGradId = 'skySunArea' + uid;
    var moonGradId = 'skyMoonArea' + uid;
    var chartId = opts.chartId || 'sky-chart';
    var sunDotId = opts.sunDotId || (chartId === 'sky-chart' ? 'sky-sun-dot' : chartId + '-sun-dot');
    var moonDotId = opts.moonDotId || (chartId === 'sky-chart' ? 'sky-moon-dot' : chartId + '-moon-dot');
    var cursorId = opts.cursorId || (chartId === 'sky-chart' ? 'sky-cursor' : chartId + '-cursor');
    var tooltipId = opts.tooltipId || (chartId === 'sky-chart' ? 'sky-tooltip' : chartId + '-tooltip');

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

    // Curve paths sampled every step minutes
    var sunPts = '', moonPts = '', sunArea = '', moonArea = '';
    var firstSunX = null, lastSunX = null, firstMoonX = null, lastMoonX = null;
    for (var t = 0; t <= 1440; t += step) {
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
    // Golden hour: the warm window just inside each end of the day.
    bands += '<rect class="sky-golden-band" x="' + dayStart.toFixed(1) + '" y="0" width="' + Math.max(0, x(sunriseM + 45) - dayStart).toFixed(1) + '" height="' + H + '"/>';
    bands += '<rect class="sky-golden-band" x="' + x(Math.max(0, sunsetM - 45)).toFixed(1) + '" y="0" width="' + (dayEnd - x(Math.max(0, sunsetM - 45))).toFixed(1) + '" height="' + H + '"/>';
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
      '<svg class="sky-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + _esc(_wT('widget.skyline.sunMoonChartAria', 'Sun and moon elevation chart')) + '">' +
      '<defs>' +
        '<linearGradient id="' + sunGradId + '" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#fbbf24" stop-opacity="0.28"/>' +
          '<stop offset="100%" stop-color="#fbbf24" stop-opacity="0.02"/>' +
        '</linearGradient>' +
        '<linearGradient id="' + moonGradId + '" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#a78bfa" stop-opacity="0.22"/>' +
          '<stop offset="100%" stop-color="#a78bfa" stop-opacity="0.02"/>' +
        '</linearGradient>' +
      '</defs>' +
      bands +
      (sunArea ? '<path class="sky-sun-area" d="' + sunArea + '" fill="url(#' + sunGradId + ')"/>' : '') +
      (moonArea ? '<path class="sky-moon-area" d="' + moonArea + '" fill="url(#' + moonGradId + ')"/>' : '') +
      (moonPts ? '<path class="sky-moon-curve" d="' + moonPts + '"/>' : '') +
      (sunPts ? '<path class="sky-sun-curve" d="' + sunPts + '"/>' : '') +
      '<line class="sky-horizon" x1="0" y1="' + horizonY.toFixed(1) + '" x2="' + W + '" y2="' + horizonY.toFixed(1) + '"/>' +
      '</svg>';

    var nowPct = (x(nowM) / W * 100);
    var showNow = opts.showNow === true;
    var nowLabel = opts.nowLabel ? String(opts.nowLabel) : 'Now';
    var nowHtml = showNow
      ? '<div class="sky-now-line" aria-hidden="true" style="left:' + nowPct.toFixed(2) + '%;"></div>'
        + '<div class="sky-now-label" aria-hidden="true" style="left:' + nowPct.toFixed(2) + '%;">' + _esc(nowLabel) + '</div>'
      : '';
    return {
      html: '<style>' + SKY_CSS + '</style>' +
        '<div class="sky-chart" id="' + chartId + '">' +
          svg +
          nowHtml +
          '<div class="sky-sun-dot" id="' + sunDotId + '" style="left:' + (sunDot.left / W * 100).toFixed(2) + '%;top:' + (sunDot.top / H * 100).toFixed(2) + '%;" aria-hidden="true"></div>' +
          '<div class="sky-moon-dot" id="' + moonDotId + '" style="left:' + (moonDot.left / W * 100).toFixed(2) + '%;top:' + (moonDot.top / H * 100).toFixed(2) + '%;" aria-hidden="true"></div>' +
          '<div class="sky-cursor" id="' + cursorId + '" aria-hidden="true"></div>' +
          '<div class="sky-tooltip" id="' + tooltipId + '" aria-hidden="true"></div>' +
        '</div>',
      sunriseM: sunriseM, sunsetM: sunsetM, noonM: noonM,
      moonriseM: moonriseM, moonsetM: moonsetM,
      nowM: nowM,
      sunDot: sunDot, moonDot: moonDot,
      ySun: ySun, yMoon: yMoon,
      W: W, H: H
    };
  }

  // ── View + day state (persisted view; day resets to today) ──────
  var SKY_W_VIEW_KEY = 'td_skyline_widget_view';
  var _wView = null;
  var _wDay = 0;

  var _W_SUN = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>';
  var _W_MOON = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path></svg>';
  var _W_GOLDEN = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v2"></path><path d="M12 19v2"></path><path d="M4.9 4.9l1.4 1.4"></path><path d="M17.7 17.7l1.4 1.4"></path><path d="M3 12h2"></path><path d="M19 12h2"></path><circle cx="12" cy="12" r="4"></circle></svg>';

  function _wIco(name) {
    var I = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    return I['svg' + name] || (name === 'Moon' ? _W_MOON : name === 'Golden' ? _W_GOLDEN : _W_SUN);
  }

  function _readWidgetView() {
    try {
      var v = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage.getItem(SKY_W_VIEW_KEY) : null;
      if (v === 'cards' || v === 'curve') return v;
    } catch (_) {}
    return 'curve';
  }
  function _writeWidgetView(v) {
    _wView = v;
    try { window.localStorage && window.localStorage.setItem(SKY_W_VIEW_KEY, v); } catch (_) {}
  }
  function _widgetDate(offset) {
    var d = new Date();
    d.setDate(d.getDate() + (offset || 0));
    return d;
  }
  function _fmtMins(mins) {
    return _fmtMinutes(mins);
  }
  function _widgetDayLabel(offset) {
    var d = _widgetDate(offset);
    var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale') === 'es') ? 'es' : 'en';
    var days = locale === 'es' ? ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'] : ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var months = locale === 'es' ? ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'] : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var lead = offset === 0 ? (locale === 'es' ? 'Hoy' : 'Today') : offset === 1 ? (locale === 'es' ? 'Mañana' : 'Tomorrow') : days[d.getDay()];
    return lead + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
  }
  function _skyMoonForDate(date) {
    try {
      if (typeof window !== 'undefined' && window.LunarUtils) {
        var LU = window.LunarUtils;
        var frac = LU.lunarFrac(date.getTime());
        var rs = (typeof LU.lunarRiseSet === 'function') ? LU.lunarRiseSet(frac) : null;
        return {
          moonPhase: LU.lunarPhaseName(frac),
          moonIllum: LU.lunarIllum(frac),
          moonEmoji: (typeof LU.lunarGlyph === 'function') ? LU.lunarGlyph(frac) : '🌙',
          moonrise: rs && rs.moonrise ? rs.moonrise : null,
          moonset: rs && rs.moonset ? rs.moonset : null
        };
      }
    } catch (_) {}
    // Synodic fallback (approximate but realistic phase cycle)
    try {
      var synodic = 29.530588853;
      var knownNew = Date.UTC(2000, 0, 6, 18, 14, 0);
      var days = (date.getTime() - knownNew) / 86400000;
      var age = ((days % synodic) + synodic) % synodic;
      var frac2 = age / synodic;
      var illum = Math.round((1 - Math.cos(2 * Math.PI * frac2)) / 2 * 100);
      var phaseName = 'New Moon';
      var emoji = '🌑';
      if (age < 1.84566) { phaseName = 'New Moon'; emoji = '🌑'; }
      else if (age < 5.53699) { phaseName = 'Waxing Crescent'; emoji = '🌒'; }
      else if (age < 9.22831) { phaseName = 'First Quarter'; emoji = '🌓'; }
      else if (age < 12.91963) { phaseName = 'Waxing Gibbous'; emoji = '🌔'; }
      else if (age < 16.61096) { phaseName = 'Full Moon'; emoji = '🌕'; }
      else if (age < 20.30228) { phaseName = 'Waning Gibbous'; emoji = '🌖'; }
      else if (age < 23.99361) { phaseName = 'Last Quarter'; emoji = '🌗'; }
      else if (age < 27.68493) { phaseName = 'Waning Crescent'; emoji = '🌘'; }
      else { phaseName = 'New Moon'; emoji = '🌑'; }
      return { moonPhase: phaseName, moonIllum: illum, moonEmoji: emoji, moonrise: null, moonset: null };
    } catch (_) {}
    return null;
  }

  /** The sky for a selected day — the same canonical math the panel uses. */
  function _skyForOffset(offset) {
    var sky = _readSkyData();
    var date = _widgetDate(offset);
    try {
      var svc = SkyDataService || ((typeof window !== 'undefined') ? window.SkyDataService : null);
      var lat = (typeof sky.lat === 'number') ? sky.lat : 40;
      var lon = (typeof sky.lon === 'number') ? sky.lon : null;
      if (offset !== 0) {
        var st = (svc && typeof svc.computeSunTimesForDate === 'function')
          ? svc.computeSunTimesForDate(lat, date, lon) : null;
        if (st && st.sunrise != null && st.sunset != null) {
          sky.sunrise = _fmtMins(st.sunrise);
          sky.sunset = _fmtMins(st.sunset);
          sky.solarNoon = _fmtMins((st.sunrise + st.sunset) / 2);
          sky.goldenHour = _fmtMins(st.sunset - 60);
          var dm = st.sunset - st.sunrise;
          if (dm < 0) dm += 1440;
          sky.daylightHrs = Math.floor(dm / 60) + 'h ' + (dm % 60 < 10 ? '0' : '') + (dm % 60) + 'm';
        }
      }
      // Ensure realistic moon phase/illumination/emoji for the selected date.
      var moon = _skyMoonForDate(date);
      if (moon) {
        if (moon.moonPhase) sky.moonPhase = moon.moonPhase;
        if (typeof moon.moonIllum === 'number') sky.moonIllum = moon.moonIllum;
        if (moon.moonEmoji) sky.moonEmoji = moon.moonEmoji;
        // Prefer canonical rise/set from LunarUtils for the date when available;
        // keep existing values if fallback has none.
        if (moon.moonrise) sky.moonrise = moon.moonrise;
        if (moon.moonset) sky.moonset = moon.moonset;
      }
    } catch (_) {}
    return sky;
  }
  function _starAlpha(sky) {
    var illum = (typeof sky.moonIllum === 'number') ? sky.moonIllum : 40;
    var cloud = (typeof sky.cloudCoverPct === 'number') ? sky.cloudCoverPct : 0;
    return Math.max(0, Math.min(0.95, ((100 - illum) / 100) * (1 - cloud / 100) * 0.95));
  }
  var _SKY_PHASE_KEYS = {
    'New Moon': 'panel.sky.phase.newMoon',
    'Waxing Crescent': 'panel.sky.phase.waxingCrescent',
    'First Quarter': 'panel.sky.phase.firstQuarter',
    'Waxing Gibbous': 'panel.sky.phase.waxingGibbous',
    'Full Moon': 'panel.sky.phase.fullMoon',
    'Waning Gibbous': 'panel.sky.phase.waningGibbous',
    'Last Quarter': 'panel.sky.phase.lastQuarter',
    'Waning Crescent': 'panel.sky.phase.waningCrescent'
  };
  function _phaseLabel(name) {
    var k = _SKY_PHASE_KEYS[String(name || '')];
    return k ? _wT(k, name) : (name || '—');
  }
  function _starLabel(sky) {
    var a = _starAlpha(sky);
    return a >= 0.65 ? _wT('widget.skyline.starsExcellent', 'Excellent')
      : a >= 0.4 ? _wT('widget.skyline.starsGood', 'Good')
      : a >= 0.15 ? _wT('widget.skyline.starsFair', 'Fair')
      : _wT('widget.skyline.starsHidden', 'Hidden');
  }
  function _buildWidgetViewToggle(view) {
    var curveSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 19V5"></path><path d="M4 19h16"></path><path d="M7 15l3-3 3 2 5-6"></path></svg>';
    var cardsSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="8" height="8" rx="1.5"></rect><rect x="13" y="3" width="8" height="8" rx="1.5"></rect><rect x="3" y="13" width="8" height="8" rx="1.5"></rect><rect x="13" y="13" width="8" height="8" rx="1.5"></rect></svg>';
    var curveLbl = _wT('widget.skyline.curveView', 'Curve view');
    var cardsLbl = _wT('widget.skyline.cardsView', 'Cards view');
    return '<div class="sky-widget-toggle" role="group" aria-label="' + _esc(_wT('widget.skyline.viewToggleAria', 'Skyline view')) + '">'
      + '<button type="button" class="sky-widget-viewbtn' + (view === 'curve' ? ' active' : '') + '" data-sky-wview="curve" aria-pressed="' + (view === 'curve') + '" aria-label="' + _esc(curveLbl) + '" title="' + _esc(curveLbl) + '">' + curveSvg + '</button>'
      + '<button type="button" class="sky-widget-viewbtn' + (view === 'cards' ? ' active' : '') + '" data-sky-wview="cards" aria-pressed="' + (view === 'cards') + '" aria-label="' + _esc(cardsLbl) + '" title="' + _esc(cardsLbl) + '">' + cardsSvg + '</button>'
      + '</div>';
  }

  function _buildWidgetDaylightChip(sky) {
    return '<span class="sky-daylight-chip"><span aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSun)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>') + '</span> ' + _esc(sky.daylightHrs) + '</span>';
  }

  function _buildWidgetBar(sky, view) {
    return '<div class="sky-widget-bar">' + _buildWidgetDaylightChip(sky) + '</div>';
  }
  /** Compact hour deck: 12 two-hour snapshots with sun/moon height, golden
   *  hours flagged, and a real star field on night cards. */
  function _buildWidgetCards(sky) {
    var riseM = _parseFmtTime(sky.sunrise), setM = _parseFmtTime(sky.sunset);
    if (riseM == null || setM == null) {
      var st = _approxSunTimes(40, new Date());
      riseM = st.sunriseMinutes; setM = st.sunsetMinutes;
    }
    var moonriseM = _parseFmtTime(sky.moonrise), moonsetM = _parseFmtTime(sky.moonset);
    if (moonriseM == null) moonriseM = (riseM + 12 * 60) % 1440;
    if (moonsetM == null) moonsetM = (moonriseM + 12 * 60) % 1440;
    function moonFrac(t) {
      var rise = moonriseM, set = moonsetM;
      if (set <= rise) set += 1440;
      var tt = t;
      if (tt < rise && set > 1440) tt += 1440;
      return _elevFrac(tt, rise, set);
    }
    var alpha = _starAlpha(sky);
    var html = '<div class="sky-wcards" role="list" aria-label="' + _esc(_wT('widget.skyline.hourlyCardsAria', 'Hourly sky cards')) + '" style="--sky-stars-alpha:' + alpha.toFixed(2) + '">';
    for (var h = 0; h < 24; h += 2) {
      var t = h * 60;
      var sunF = _elevFrac(t, riseM, setM);
      var moonF = moonFrac(t);
      var golden = (t >= riseM && t <= riseM + 45) || (t >= setM - 45 && t <= setM);
      var sunDeg = sunF == null ? -6 : Math.round(sunF * 64);
      var moonDeg = moonF == null ? -6 : Math.round(moonF * 55);
      html += '<div class="sky-wcard' + (sunF == null ? ' sky-wcard-night' : '') + (golden ? ' sky-wcard-golden' : '') + '" role="listitem" data-sky-wcard-hour="' + h + '" title="' + _esc(_fmtMins(t)) + ' · ' + _esc(_wT('widget.skyline.sun', 'Sun')) + ' ' + _esc(sunDeg) + '° · ' + _esc(_wT('widget.skyline.moon', 'Moon')) + ' ' + _esc(moonDeg) + '°' + (golden ? ' · ' + _esc(_wT('widget.skyline.goldenHour', 'Golden hour')) : '') + '">'
        + '<span class="sky-wcard-time">' + _fmtMins(t) + '</span>'
        + '<span class="sky-wcard-body">'
        + (sunF != null ? '<span class="sky-wcard-sun" style="bottom:' + Math.round(sunF * 78) + '%"></span>' : '')
        + (moonF != null ? '<span class="sky-wcard-moon" style="bottom:' + Math.round(moonF * 78) + '%"></span>' : '')
        + '</span>'
        + '<span class="sky-wcard-pitch" style="height:' + Math.max(3, Math.round(((sunDeg + 6) / 90) * 100)) + '%"></span>'
        + '</div>';
    }
    return html + '</div>';
  }
  function _buildWidgetSummary(sky, opts) {
    opts = opts || {};
    var cloud = (typeof sky.cloudCoverPct === 'number') ? Math.round(sky.cloudCoverPct) + '%' : null;
    // opts can be legacy view string 'cards' or options object
    var isCards = (opts === 'cards') || !!opts.includeMoonrise;
    var goldenTxt = (opts && opts.goldenTxt) ? opts.goldenTxt : _fmtSkyDisplayTime(sky.goldenHour);
    var moonriseTxt = (opts && opts.moonriseTxt) ? opts.moonriseTxt : _fmtSkyDisplayTime(sky.moonrise);
    // Daylight chip is shown in both views; avoid repeating it here.
    // In curve view moonrise is shown in .sky-moon-info, so omit it from summary.
    var parts = [];
    parts.push('<span>' + _wIco('Golden') + ' ' + _esc(_wT('widget.skyline.golden', 'Golden')) + ' <b>' + _esc(goldenTxt) + '</b></span>');
    if (isCards) {
      parts.push('<span>' + _wIco('Moon') + ' ' + _esc(_wT('widget.skyline.moonrise', 'Moonrise')) + ' <b>' + _esc(moonriseTxt) + '</b></span>');
    }
    if (cloud) parts.push('<span>☁ ' + _esc(_wT('widget.skyline.cloud', 'Cloud')) + ' <b>' + cloud + '</b></span>');
    parts.push('<span>✦ ' + _esc(_wT('widget.skyline.stars', 'Stars')) + ' <b>' + _esc(_starLabel(sky)) + '</b></span>');
    var html = '<div class="sky-wsummary">';
    for (var i = 0; i < parts.length; i++) {
      if (i > 0) html += '<span class="sky-wsep">·</span>';
      html += parts[i];
    }
    return html + '</div>';
  }

  // ── Hourly-detail modal (tap a compact sky-wcard to inspect the day) ──
  var _skyDetailModalEl = null;
  var _skyDetailModalTrigger = null;
  var _skyDetailModalDay = 0;
  var _skyDetailModalFocusHour = null;
  var _skyDetailModalKeyHandler = null;

  // ── Chart modal (tap the curve chart to enlarge it) ──
  var _skyChartModalEl = null;
  var _skyChartModalTrigger = null;
  var _skyChartModalKeyHandler = null;
  var _skyChartModalDay = 0;
  var _skyChartModalListeners = [];

  function _closeSkyChartModal() {
    if (!_skyChartModalEl) return false;
    try {
      if (_skyChartModalKeyHandler && typeof document !== 'undefined') document.removeEventListener('keydown', _skyChartModalKeyHandler);
    } catch (_) {}
    _skyChartModalKeyHandler = null;
    try {
      if (_skyChartModalListeners && _skyChartModalListeners.length) {
        for (var i = 0; i < _skyChartModalListeners.length; i++) {
          var e = _skyChartModalListeners[i];
          if (e && e.el && e.el.removeEventListener) e.el.removeEventListener(e.type, e.fn);
        }
      }
    } catch (_) {}
    _skyChartModalListeners = [];
    try { if (_skyChartModalEl.parentNode) _skyChartModalEl.parentNode.removeChild(_skyChartModalEl); } catch (_) {}
    _skyChartModalEl = null;
    var trig = _skyChartModalTrigger;
    _skyChartModalTrigger = null;
    if (trig && typeof trig.focus === 'function') { try { trig.focus(); } catch (_) {} }
    return true;
  }

  function _buildSkyChartLegend() {
    return '<div class="sky-legend sky-chart-modal-legend">'
      + '<span><span class="sky-legend-line" style="background:var(--warning, #f59e0b)"></span> ' + _W_SUN + ' Sun</span>'
      + '<span><span class="sky-legend-line" style="background:var(--accent-purple, #a78bfa)"></span> ' + _W_MOON + ' Moon</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-night, #1e293b)"></span> Night</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--warning, #f59e0b)"></span> Golden</span>'
      + '<span><span class="sky-legend-swatch" style="background:var(--sky-day, #38bdf8)"></span> Daylight</span>'
      + '</div>';
  }

  function _renderSkyChartModalContent() {
    if (!_skyChartModalEl) return;
    var body = _skyChartModalEl.querySelector('[data-sky-chart-body]');
    if (!body) return;
    // remove previous listeners
    try {
      for (var li = 0; li < _skyChartModalListeners.length; li++) {
        var le = _skyChartModalListeners[li];
        if (le && le.el && le.el.removeEventListener) le.el.removeEventListener(le.type, le.fn);
      }
    } catch (_) {}
    _skyChartModalListeners = [];

    var sky = _skyForOffset(_skyChartModalDay || 0);
    var chart = _buildChart(sky, { width: 600, height: 180, step: 10, uid: '-modal', chartId: 'sky-chart-modal', showNow: (_skyChartModalDay || 0) === 0, nowLabel: (typeof _wT === 'function' ? _wT('panel.sky.now', 'Now') : 'Now') });
    var nav = _buildSkyDetailDayNav(_skyChartModalDay || 0);
    // adapt nav button IDs to avoid conflicts with detail modal (if both open unlikely, but safe)
    nav = nav.replace('id="sky-nav-prev"', 'id="sky-chart-nav-prev"').replace('id="sky-nav-next"', 'id="sky-chart-nav-next"');
    body.innerHTML = ''
      + '<div class="sky-chart-modal-top">' + nav + '</div>'
      + chart.html
      + _buildSkyChartLegend();

    var chartEl = body.querySelector('#sky-chart-modal');
    var cursorEl = body.querySelector('#sky-chart-modal-cursor');
    var tooltipEl = body.querySelector('#sky-chart-modal-tooltip');
    var sunDotEl = body.querySelector('#sky-chart-modal-sun-dot');
    var moonDotEl = body.querySelector('#sky-chart-modal-moon-dot');
    if (chartEl && cursorEl && tooltipEl && chart && chart.ySun) {
      chartEl.style.cursor = 'crosshair';
      var move = function (e) {
        var rect = chartEl.getBoundingClientRect();
        var x = e.clientX - rect.left;
        var pct = Math.max(0, Math.min(1, rect.width ? (x / rect.width) : 0));
        cursorEl.style.left = (pct * 100).toFixed(2) + '%';
        cursorEl.style.opacity = '1';
        var mins = Math.round(pct * 1440);
        var hh = Math.floor(mins / 60) % 24;
        var mm = mins % 60;
        var ampm = hh >= 12 ? 'PM' : 'AM';
        hh = hh % 12 || 12;
        var timeStr = hh + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ampm;
        var sunElev = chart.ySun(mins);
        var moonElev = chart.yMoon(mins);
        var parts = [timeStr];
        parts.push(_W_SUN + ' ' + (sunElev != null ? 'above horizon' : 'below horizon'));
        parts.push(_W_MOON + ' ' + (moonElev != null ? 'above horizon' : 'below horizon'));
        tooltipEl.innerHTML = parts.join(' · ');
        tooltipEl.style.left = (pct * 100).toFixed(2) + '%';
        tooltipEl.style.opacity = '1';
        if (sunDotEl) sunDotEl.style.transform = 'scale(1.4)';
        if (moonDotEl) moonDotEl.style.transform = 'scale(1.3)';
      };
      var leave = function () {
        cursorEl.style.opacity = '0';
        tooltipEl.style.opacity = '0';
        if (sunDotEl) sunDotEl.style.transform = '';
        if (moonDotEl) moonDotEl.style.transform = '';
      };
      chartEl.addEventListener('mousemove', move);
      chartEl.addEventListener('mouseleave', leave);
      chartEl.addEventListener('mouseenter', function () { cursorEl.style.opacity = '1'; });
      _skyChartModalListeners.push({ el: chartEl, type: 'mousemove', fn: move });
      _skyChartModalListeners.push({ el: chartEl, type: 'mouseleave', fn: leave });
      _skyChartModalListeners.push({ el: chartEl, type: 'mouseenter', fn: function () { cursorEl.style.opacity = '1'; } });
    } else if (chartEl) {
      chartEl.style.cursor = 'default';
    }

    var prevBtn = body.querySelector('#sky-chart-nav-prev');
    var nextBtn = body.querySelector('#sky-chart-nav-next');
    if (prevBtn) prevBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); _skyChartModalDay = (_skyChartModalDay || 0) - 1; _renderSkyChartModalContent(); });
    if (nextBtn) nextBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); _skyChartModalDay = (_skyChartModalDay || 0) + 1; _renderSkyChartModalContent(); });
  }

  function _openSkyChartModal(dayOffset, triggerEl) {
    if (typeof document === 'undefined' || !document.body) return false;
    _closeSkyChartModal();
    _skyChartModalDay = (typeof dayOffset === 'number' && isFinite(dayOffset)) ? Math.round(dayOffset) : (_wDay || 0);
    _skyChartModalTrigger = triggerEl || (document.activeElement || null);
    var ov = document.createElement('div');
    ov.className = 'td-sky-chart-modal';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', _wT('widget.skyline.chartAria', 'Skyline chart'));
    ov.innerHTML = ''
      + '<div class="td-sky-chart-modal-backdrop" data-sky-chart-close></div>'
      + '<div class="td-sky-chart-modal-panel">'
      + '  <div class="td-sky-chart-modal-head">'
      + '    <div class="td-sky-chart-modal-title">' + _esc(_wT('widget.skyline.chartTitle', 'Skyline & Sun Curve')) + '</div>'
      + '    <button type="button" class="td-sky-chart-modal-close" data-sky-chart-close aria-label="' + _esc(_wT('common.close', 'Close')) + '">✕</button>'
      + '  </div>'
      + '  <div class="td-sky-chart-modal-body" data-sky-chart-body></div>'
      + '</div>'
      + '<style>'
      + '.td-sky-chart-modal{position:fixed;inset:0;z-index:100050;display:flex;align-items:center;justify-content:center;padding:16px;}'
      + '.td-sky-chart-modal-backdrop{position:absolute;inset:0;background:rgba(2,6,23,.62);backdrop-filter:blur(2px);}'
      + '.td-sky-chart-modal-panel{position:relative;z-index:1;width:min(980px,96vw);max-height:92vh;display:flex;flex-direction:column;background:rgba(15,23,42,.98);border:1px solid rgba(255,255,255,.12);border-radius:14px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.45);}'
      + '.td-sky-chart-modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.08);}'
      + '.td-sky-chart-modal-title{font:700 13px/1.2 Inter,sans-serif;color:var(--text-primary,#f8fafc);}'
      + '.td-sky-chart-modal-close{width:30px;height:30px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:var(--text-secondary,#94a3b8);cursor:pointer;}'
      + '.td-sky-chart-modal-body{overflow:auto;padding:12px;}'
      + '.sky-chart-modal-top{margin-bottom:8px;}'
      + '.td-sky-chart-modal-body .sky-chart{height:260px;margin:0;}'
      + '.td-sky-chart-modal-body .sky-legend{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;justify-content:center;margin-top:10px;font-size:11px;color:var(--text-secondary,#94a3b8);}'
      + '.td-sky-chart-modal-body .sky-legend span{display:inline-flex;align-items:center;gap:6px;}'
      + '.td-sky-chart-modal-body .sky-legend-line{display:inline-block;width:18px;height:3px;border-radius:2px;}'
      + '.td-sky-chart-modal-body .sky-legend-swatch{display:inline-block;width:12px;height:12px;border-radius:3px;}'
      + '.td-sky-chart-modal-body .sky-ui-svg{width:14px;height:14px;}'
      + '</style>';
    document.body.appendChild(ov);
    _skyChartModalEl = ov;
    _skyChartModalKeyHandler = function (e) {
      if (e && e.key === 'Escape') { if (e.stopPropagation) e.stopPropagation(); _closeSkyChartModal(); }
    };
    try { document.addEventListener('keydown', _skyChartModalKeyHandler); } catch (_) {}
    var closers = ov.querySelectorAll('[data-sky-chart-close]');
    for (var i = 0; i < closers.length; i++) {
      closers[i].addEventListener('click', function (e) { if (e) e.stopPropagation(); _closeSkyChartModal(); });
    }
    _renderSkyChartModalContent();
    var closeBtn = ov.querySelector('.td-sky-chart-modal-close');
    if (closeBtn && typeof closeBtn.focus === 'function') { try { closeBtn.focus(); } catch (_) {} }
    return true;
  }

  function _skyUiSvgModal(name) {
    var paths = {
      chevronLeft: '<path d="m15 18-6-6 6-6"></path>',
      chevronRight: '<path d="m9 18 6-6-6-6"></path>',
      sun: '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path>',
      moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path>',
      sunrise: '<path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path>',
      sunset: '<path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path><path d="M16 21l-4-3-4 3"></path>',
      golden: '<path d="M12 3v2"></path><path d="M12 19v2"></path><path d="M4.9 4.9l1.4 1.4"></path><path d="M17.7 17.7l1.4 1.4"></path><path d="M3 12h2"></path><path d="M19 12h2"></path><circle cx="12" cy="12" r="4"></circle>'
    };
    var p = paths[name] || paths.sun;
    return '<svg class="sky-ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }

  function _skyParseTimeToHours(str) {
    var r = (typeof window !== 'undefined' && window.__SkytimeRender && typeof window.__SkytimeRender._parseTimeToHours === 'function')
      ? window.__SkytimeRender._parseTimeToHours : null;
    if (r) {
      try { var v = r(str); if (typeof v === 'number' && isFinite(v)) return v; } catch (_) {}
    }
    var m = _parseFmtTime(str);
    return (m == null) ? NaN : (m / 60);
  }

  function _skyElevationAt(hour, riseH, setH, maxAlt) {
    var r = (typeof window !== 'undefined' && window.__SkytimeRender && typeof window.__SkytimeRender._elevationAt === 'function')
      ? window.__SkytimeRender._elevationAt : null;
    if (r) {
      try { var v = r(hour, riseH, setH, maxAlt); if (typeof v === 'number' && isFinite(v)) return v; } catch (_) {}
    }
    var peak = (typeof maxAlt === 'number') ? maxAlt : 64;
    if (!(setH > riseH)) return -6;
    if (hour < riseH || hour > setH) return -6;
    var t = (hour - riseH) / (setH - riseH);
    return Math.round(Math.sin(Math.PI * t) * peak);
  }

  function _buildSkyDetailDayNav(dayOffset) {
    var d = _widgetDate(dayOffset);
    var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale') === 'es') ? 'es' : 'en';
    var days = locale === 'es' ? ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'] : ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var months = locale === 'es' ? ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'] : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var dayLabel = dayOffset === 0 ? (locale === 'es' ? 'Hoy' : 'Today') : dayOffset === 1 ? (locale === 'es' ? 'Mañana' : 'Tomorrow') : days[d.getDay()];
    var dateLabel = months[d.getMonth()] + ' ' + d.getDate();
    return '<span class="sky-hero-day-label"><span class="lunar-nav-inline sky-nav-inline">'
      + '<button class="lunar-nav-btn sky-nav-bar-btn" id="sky-nav-prev" type="button" aria-label="' + _esc(_wT('common.previous', 'Previous')) + '">' + _skyUiSvgModal('chevronLeft') + '</button>'
      + '<span class="lunar-hero-day-label sky-nav-bar-label">' + _esc(dayLabel + ' · ' + dateLabel) + '</span>'
      + '<button class="lunar-nav-btn sky-nav-bar-btn sky-nav-bar-btn--right" id="sky-nav-next" type="button" aria-label="' + _esc(_wT('common.next', 'Next')) + '">' + _skyUiSvgModal('chevronRight') + '</button>'
      + '</span></span>';
  }

  function _buildSkyDetailSummary(sky) {
    return '<div class="sky-cards-summary" aria-label="' + _esc(_wT('widget.skyline.daySummaryAria', 'Day summary')) + '">'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvgModal('sun') + '</span> ' + _esc(_wT('widget.skyline.daylight', 'Daylight')) + ' <b>' + _esc(sky.daylightHrs) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvgModal('golden') + '</span> Golden Hour <b>' + _esc(sky.goldenHour) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvgModal('moon') + '</span> Moonrise <b>' + _esc(sky.moonrise) + '</b></span>'
      + '<span class="sky-cs-sep" aria-hidden="true">·</span>'
      + '<span class="sky-cs-item"><span class="sky-cs-ico" aria-hidden="true">' + _skyUiSvgModal('moon') + '</span> Moonset <b>' + _esc(sky.moonset) + '</b></span>'
      + '</div>';
  }

  function _buildSkyDetailHourlyCards(dayOffset) {
    var sky = _skyForOffset(dayOffset || 0);
    var riseH = _skyParseTimeToHours(sky.sunrise);
    var setH = _skyParseTimeToHours(sky.sunset);
    if (!isFinite(riseH)) riseH = 6;
    if (!isFinite(setH)) setH = 18;
    var moonEmoji = sky.moonEmoji || '🌙';
    var starsAlpha = _starAlpha(sky);
    var nowHour = new Date().getHours();
    var isToday = (dayOffset || 0) === 0;
    var nowHourMark = isToday ? nowHour : -1;
    var moonriseH = _skyParseTimeToHours(sky.moonrise);
    var moonsetH = _skyParseTimeToHours(sky.moonset);
    if (!isFinite(moonriseH)) moonriseH = 20;
    if (!isFinite(moonsetH)) moonsetH = 8;
    if (moonsetH < moonriseH) moonsetH += 24;
    var html = '<div class="sky-hourly-scroll" id="sky-hourly-scroll" style="--sky-stars-alpha:' + starsAlpha.toFixed(2) + ';">';
    for (var h = 0; h < 24; h++) {
      var isDay = h >= riseH && h <= setH;
      var isTwilight = (h >= riseH - 0.75 && h < riseH) || (h > setH && h <= setH + 0.75);
      var isNight = !isDay && !isTwilight;
      var bgClass = isNight ? 'sky-hr-night' : (isTwilight ? 'sky-hr-twilight' : 'sky-hr-day');
      var sunElev = _skyElevationAt(h, riseH, setH, 64);
      var sunPct = Math.max(0, Math.min(100, ((sunElev + 6) / 90) * 100));
      var moonElev = _skyElevationAt(h, moonriseH, moonsetH, 50);
      var moonPct = Math.max(0, Math.min(100, ((moonElev + 6) / 90) * 100));
      var timeStr = _fmtMins(h * 60);
      var period = isNight ? 'night' : (isTwilight ? 'twilight' : 'day');
      var isGoldenHr = (h >= riseH && h < riseH + 0.75) || (h > setH - 0.75 && h <= setH);
      var nowCls = h === nowHourMark ? ' sky-hr-now' : '';
      html += '<div class="sky-hr-card ' + bgClass + (isGoldenHr ? ' sky-hr-golden' : '') + nowCls + '" data-hr-hour="' + h + '" data-hr-sun-elev="' + _esc(sunElev) + '" data-hr-moon-elev="' + _esc(moonElev) + '" data-hr-period="' + period + '" data-hr-golden="' + (isGoldenHr ? '1' : '0') + '" role="button" tabindex="0" title="' + _esc(timeStr) + ' · Sun ' + _esc(sunElev) + '° · Moon ' + _esc(moonElev) + '°' + (isGoldenHr ? ' · Golden Hour' : '') + '">';
      html += '<div class="sky-hr-time">' + _esc(timeStr) + '</div>';
      html += '<div class="sky-hr-body">';
      if (isDay || isTwilight) {
        var sunY = 100 - sunPct;
        html += '<div class="sky-hr-sun" style="bottom:' + sunY + '%;opacity:' + (isTwilight ? 0.4 : (sunElev > 0 ? 1 : 0.3)) + ';">' + _skyUiSvgModal('sun') + '</div>';
      }
      var moonY = 100 - moonPct;
      html += '<div class="sky-hr-moon" style="bottom:' + moonY + '%;opacity:' + (moonElev > -6 ? 0.9 : 0.15) + ';">' + _esc(moonEmoji) + '</div>';
      html += '<div class="sky-hr-elev-bar" style="height:' + Math.max(2, sunPct) + '%;background:' + (isDay ? 'rgba(251,191,36,0.5)' : 'rgba(148,163,184,0.3)') + ';"></div>';
      html += '</div>';
      html += '<div class="sky-hr-elev-label">' + (h === Math.round(riseH) ? _skyUiSvgModal('sunrise') : h === Math.round(setH) ? _skyUiSvgModal('sunset') : '') + '</div>';
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  function _renderSkyDetailModalContent() {
    if (!_skyDetailModalEl) return;
    var body = _skyDetailModalEl.querySelector('[data-sky-detail-body]');
    if (!body) return;
    var sky = _skyForOffset(_skyDetailModalDay || 0);
    body.innerHTML = ''
      + '<div class="sky-detail-modal-top">'
      + _buildSkyDetailDayNav(_skyDetailModalDay || 0)
      + _buildSkyDetailSummary(sky)
      + '</div>'
      + '<div id="sky-view-cards">' + _buildSkyDetailHourlyCards(_skyDetailModalDay || 0) + '</div>';
    var prevBtn = body.querySelector('#sky-nav-prev');
    var nextBtn = body.querySelector('#sky-nav-next');
    if (prevBtn) prevBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); _skyDetailModalDay = (_skyDetailModalDay || 0) - 1; _renderSkyDetailModalContent(); });
    if (nextBtn) nextBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); _skyDetailModalDay = (_skyDetailModalDay || 0) + 1; _renderSkyDetailModalContent(); });
    // Scroll/focus the tapped hour card if provided.
    if (_skyDetailModalFocusHour != null) {
      var target = body.querySelector('.sky-hr-card[data-hr-hour="' + String(_skyDetailModalFocusHour) + '"]');
      if (target && typeof target.scrollIntoView === 'function') {
        try { target.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (_) { try { target.scrollIntoView(); } catch (_2) {} }
      }
      _skyDetailModalFocusHour = null;
    }
  }

  function _closeSkyDetailModal() {
    if (!_skyDetailModalEl) return false;
    try {
      if (_skyDetailModalKeyHandler && typeof document !== 'undefined') document.removeEventListener('keydown', _skyDetailModalKeyHandler);
    } catch (_) {}
    _skyDetailModalKeyHandler = null;
    try { if (_skyDetailModalEl.parentNode) _skyDetailModalEl.parentNode.removeChild(_skyDetailModalEl); } catch (_) {}
    _skyDetailModalEl = null;
    var trig = _skyDetailModalTrigger;
    _skyDetailModalTrigger = null;
    if (trig && typeof trig.focus === 'function') { try { trig.focus(); } catch (_) {} }
    return true;
  }

  function _openSkyDetailModal(hour, triggerEl) {
    if (typeof document === 'undefined' || !document.body) return false;
    _closeSkyDetailModal();
    _skyDetailModalDay = _wDay || 0;
    _skyDetailModalFocusHour = (typeof hour === 'number' && isFinite(hour)) ? Math.max(0, Math.min(23, Math.round(hour))) : null;
    _skyDetailModalTrigger = triggerEl || (document.activeElement || null);
    var ov = document.createElement('div');
    ov.className = 'td-sky-detail-modal';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', _wT('widget.skyline.hourlyViewAria', 'Skyline hourly view'));
    ov.innerHTML = ''
      + '<div class="td-sky-detail-modal-backdrop" data-sky-detail-close></div>'
      + '<div class="td-sky-detail-modal-panel">'
      + '  <div class="td-sky-detail-modal-head">'
      + '    <div class="td-sky-detail-modal-title">' + _esc(_wT('widget.skyline.chartTitle', 'Skyline & Sun Curve')) + '</div>'
      + '    <button type="button" class="td-sky-detail-modal-close" data-sky-detail-close aria-label="' + _esc(_wT('common.close', 'Close')) + '">✕</button>'
      + '  </div>'
      + '  <div class="td-sky-detail-modal-body" data-sky-detail-body></div>'
      + '</div>'
      + '<style>'
      + '.td-sky-detail-modal{position:fixed;inset:0;z-index:100050;display:flex;align-items:center;justify-content:center;padding:16px;}'
      + '.td-sky-detail-modal-backdrop{position:absolute;inset:0;background:rgba(2,6,23,.62);backdrop-filter:blur(2px);}'
      + '.td-sky-detail-modal-panel{position:relative;z-index:1;width:min(980px,96vw);max-height:92vh;display:flex;flex-direction:column;background:rgba(15,23,42,.98);border:1px solid rgba(255,255,255,.12);border-radius:14px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.45);}'
      + '.td-sky-detail-modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.08);}'
      + '.td-sky-detail-modal-title{font:700 13px/1.2 Inter,sans-serif;color:var(--text-primary,#f8fafc);}'
      + '.td-sky-detail-modal-close{width:30px;height:30px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:var(--text-secondary,#94a3b8);cursor:pointer;}'
      + '.td-sky-detail-modal-body{overflow:auto;padding:10px 12px 12px;}'
      + '.sky-detail-modal-top{display:flex;flex-direction:column;gap:8px;margin-bottom:8px;}'
      + '</style>';
    document.body.appendChild(ov);
    _skyDetailModalEl = ov;
    _skyDetailModalKeyHandler = function (e) {
      if (e && e.key === 'Escape') { if (e.stopPropagation) e.stopPropagation(); _closeSkyDetailModal(); }
    };
    try { document.addEventListener('keydown', _skyDetailModalKeyHandler); } catch (_) {}
    var closers = ov.querySelectorAll('[data-sky-detail-close]');
    for (var i = 0; i < closers.length; i++) {
      closers[i].addEventListener('click', function (e) { if (e) e.stopPropagation(); _closeSkyDetailModal(); });
    }
    _renderSkyDetailModalContent();
    var closeBtn = ov.querySelector('.td-sky-detail-modal-close');
    if (closeBtn && typeof closeBtn.focus === 'function') { try { closeBtn.focus(); } catch (_) {} }
    return true;
  }

  function mountSkylineWidget(slotEl, props) {
    if (!slotEl) return;
    var sky = _skyForOffset(_wDay);
    var chart = _buildChart(sky, { showNow: (_wDay || 0) === 0, nowLabel: (typeof _wT === 'function' ? _wT('panel.sky.now', 'Now') : 'Now') });
    var view = (_wView = _wView || _readWidgetView());
    // Daylight is ONE fact, stated once: the header chip. It used to appear
    // three times (a stray amber pill above the chart, the mini row's trailing
    // span, and implicitly in the chart's bands), which made a single reading
    // read as three stacked cards (user request 2026-11: remove duplication,
    // make it more pro).
    var isCards = (view === 'cards');
    var h = window.BaseWidget.header(((window.UL_ICONS&&window.UL_ICONS.svgSunrise)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path></svg>'), 'Skyline & Sun Curve', null, {
      i18nKey: 'widget.title.skyline',
      metaHtml: _buildWidgetViewToggle(view)
    });
    var sunriseTxt = _fmtSkyDisplayTime(sky.sunrise);
    var sunsetTxt = _fmtSkyDisplayTime(sky.sunset);
    var solarNoonTxt = _fmtSkyDisplayTime(sky.solarNoon);
    var goldenTxt = _fmtSkyDisplayTime(sky.goldenHour);
    var moonriseTxt = _fmtSkyDisplayTime(sky.moonrise);
    var moonsetTxt = _fmtSkyDisplayTime(sky.moonset);

    var miniPreview = '<div class="widget-mini-preview sky-mini">' +
      '<span class="sky-mini-ico" aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSunrise)||"<svg class=\"ul-ico-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 3v3\"></path><path d=\"M5.6 6.6l2.1 2.1\"></path><path d=\"M3 13h3\"></path><path d=\"M18 13h3\"></path><path d=\"M16.3 8.7l2.1-2.1\"></path><path d=\"M3 18h18\"></path><path d=\"M7 13a5 5 0 0 1 10 0\"></path></svg>") + '</span>' +
      '<span class="sky-mini-time">' + _esc(sunriseTxt) + '</span>' +
      '<span class="sky-mini-arrow" aria-hidden="true">→</span>' +
      '<span class="sky-mini-time">' + _esc(sunsetTxt) + '</span>' +
    '</div>';

    var body = '<style>' + SKY_WCSS + '</style>' + h + miniPreview +
      _buildWidgetBar(sky, view) +
      // ── Integrated sun + moon chart ──
      (isCards ? _buildWidgetCards(sky) : chart.html) +
      (isCards ? '' :
        // One aligned row under the chart: which event each time is.
        '<div class="sky-time-row">' +
          '<span class="sky-time"><span class="sky-time-ico" aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSunrise)||"<svg class=\"ul-ico-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><path d=\"M12 3v3\"></path><path d=\"M5.6 6.6l2.1 2.1\"></path><path d=\"M3 13h3\"></path><path d=\"M18 13h3\"></path><path d=\"M16.3 8.7l2.1-2.1\"></path><path d=\"M3 18h18\"></path><path d=\"M7 13a5 5 0 0 1 10 0\"></path></svg>") + '</span><b>' + _esc(sunriseTxt) + '</b></span>' +
          '<span class="sky-time"><span class="sky-time-ico" aria-hidden="true">' + ((window.UL_ICONS&&window.UL_ICONS.svgSun)||"<svg class=\"ul-ico-svg\" viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" focusable=\"false\"><circle cx=\"12\" cy=\"12\" r=\"4\"></circle><path d=\"M12 2v2\"></path><path d=\"M12 20v2\"></path><path d=\"m4.93 4.93 1.41 1.41\"></path><path d=\"m17.66 17.66 1.41 1.41\"></path><path d=\"M2 12h2\"></path><path d=\"M20 12h2\"></path><path d=\"m6.34 17.66-1.41 1.41\"></path><path d=\"m19.07 4.93-1.41 1.41\"></path></svg>") + '</span><b>' + _esc(solarNoonTxt) + '</b></span>' +
          '<span class="sky-time"><span class="sky-time-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v3"></path><path d="M5.6 6.6l2.1 2.1"></path><path d="M3 13h3"></path><path d="M18 13h3"></path><path d="M16.3 8.7l2.1-2.1"></path><path d="M3 18h18"></path><path d="M7 13a5 5 0 0 1 10 0"></path><path d="M16 21l-4-3-4 3"></path></svg></span><b>' + _esc(sunsetTxt) + '</b></span>' +
        '</div>' +
        // Moon: phase + illumination + rise/set on ONE line.
        '<div class="sky-moon-info">' +
          '<span class="sky-moon-emoji" aria-hidden="true">' + _esc(sky.moonEmoji) + '</span>' +
          '<span class="sky-moon-phase">' + _esc(_phaseLabel(sky.moonPhase)) + '</span>' +
          '<span class="sky-moon-illum">' + _esc(String(sky.moonIllum)) + '% ' + _esc(_wT('panel.sky.illuminated', 'illuminated')) + '</span>' +
          '<span class="sky-moon-times"><span aria-hidden="true" style="display:inline-flex;align-items:center;vertical-align:-0.1em"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="0.9em" height="0.9em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"></path><path d="m5 12 7-7 7 7"></path></svg></span> <b>' + _esc(moonriseTxt) + '</b> · <span aria-hidden="true" style="display:inline-flex;align-items:center;vertical-align:-0.1em"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="0.9em" height="0.9em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"></path><path d="m19 12-7 7-7-7"></path></svg></span> <b>' + _esc(moonsetTxt) + '</b></span>' +
        '</div>') +
      _buildWidgetSummary(sky, { includeMoonrise: isCards, goldenTxt: goldenTxt, moonriseTxt: moonriseTxt });

    var viewClass = isCards ? ' sky-view-cards' : ' sky-view-curve';
    var html = window.BaseWidget.container(body, 'dw-card widget-skyline' + viewClass, { id: 'dw-skyline-card', style: 'cursor:pointer;' });

    slotEl.innerHTML = html;

    var card = slotEl.querySelector('#dw-skyline-card');
    if (card) {
      card.addEventListener('click', function (ev) {
        var target = ev && ev.target;
        var interactive = target && target.closest
          ? target.closest('button, input, a, select, textarea, .wam-trigger, [role="button"], .sky-wcard, .sky-chart')
          : null;
        if (interactive) return;
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
          window.globalOpenWidgetFullPanel('Skyline');
        }
      });
    }

    // Tap a compact hourly card to open detailed hourly view in a modal.
    var wcards = slotEl.querySelectorAll('.sky-wcard[data-sky-wcard-hour]');
    for (var wc = 0; wc < wcards.length; wc++) {
      (function (el) {
        el.style.cursor = 'pointer';
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'button');
        var open = function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          var hour = parseInt(el.getAttribute('data-sky-wcard-hour'), 10);
          _openSkyDetailModal(isNaN(hour) ? 0 : hour, el);
        };
        el.addEventListener('click', open);
        el.addEventListener('keydown', function (ev) {
          if (!ev) return;
          if (ev.key === 'Enter' || ev.key === ' ') {
            if (ev.preventDefault) ev.preventDefault();
            open(ev);
          }
        });
      })(wcards[wc]);
    }

    // Day paging + Curve/Cards toggle (persisted).
    var dayBtns = slotEl.querySelectorAll('[data-sky-day]');
    for (var db = 0; db < dayBtns.length; db++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var dir = parseInt(btn.getAttribute('data-sky-day'), 10);
          if (dir) _wDay += dir;
          mountSkylineWidget(slotEl, props);
        });
      })(dayBtns[db]);
    }
    var viewBtns = slotEl.querySelectorAll('[data-sky-wview]');
    for (var wb = 0; wb < viewBtns.length; wb++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var next = btn.getAttribute('data-sky-wview');
          if (next === _wView) return;
          _writeWidgetView(next);
          mountSkylineWidget(slotEl, props);
        });
      })(viewBtns[wb]);
    }

    // Hover interactivity: cursor line + tooltip on the chart.
    var chartEl = slotEl.querySelector('#sky-chart');
    var cursorEl = slotEl.querySelector('#sky-cursor');
    var tooltipEl = slotEl.querySelector('#sky-tooltip');
    var sunDotEl = slotEl.querySelector('#sky-sun-dot');
    var moonDotEl = slotEl.querySelector('#sky-moon-dot');
    var hoverHandler = null;
    if (chartEl) {
      chartEl.style.cursor = 'pointer';
      chartEl.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        _openSkyChartModal(_wDay || 0, chartEl);
      });
    }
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
        var parts = [timeStr];
        var _sunSvg = (window.UL_ICONS&&window.UL_ICONS.svgSun)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>';
        var _moonSvg = (window.UL_ICONS&&window.UL_ICONS.svgMoon)||'<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path></svg>';
        parts.push(_sunSvg + ' ' + (sunElev != null ? 'above horizon' : 'below horizon'));
        parts.push(_moonSvg + ' ' + (moonElev != null ? 'above horizon' : 'below horizon'));
        tooltipEl.innerHTML = parts.join(' · ');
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
    _closeSkyDetailModal();
    _closeSkyChartModal();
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
