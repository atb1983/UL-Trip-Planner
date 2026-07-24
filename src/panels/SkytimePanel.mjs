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

  function _hasHomeLocation() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      var raw = window.localStorage.getItem('user_location_coords');
      if (raw) {
        var c = JSON.parse(raw);
        if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return true;
      }
    } catch (_) {}
    return true;
  }

  function _readSkyData() {
    var out = {
      sunrise: '07:14 AM',
      sunset: '09:32 PM',
      goldenHour: '08:45 PM',
      moonPhase: 'Waxing Crescent 🌒',
      moonIllum: 35,
      daylightHrs: '14h 18m',
      dawn: '06:40 AM',
      dusk: '10:05 PM',
      solarNoon: '02:23 PM',
      moonrise: '08:22 PM',
      moonset: '08:45 AM',
      hasHome: _hasHomeLocation()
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

    if (out.sunrise && out.sunset) {
      var riseH = _parseTimeToHours(out.sunrise);
      var setH = _parseTimeToHours(out.sunset);
      if (!isNaN(riseH) && !isNaN(setH)) {
        var diff = setH - riseH;
        if (diff < 0) diff += 24;
        var hrs = Math.floor(diff);
        var mins = Math.round((diff - hrs) * 60);
        out.daylightHrs = hrs + 'h ' + (mins < 10 ? '0' : '') + mins + 'm';
      }
    }
    return out;
  }

  function _elevationAt(hour, riseH, setH, peakElev) {
    if (hour < riseH || hour > setH) return -6;
    var t = (hour - riseH) / (setH - riseH);
    return Math.round(Math.sin(t * Math.PI) * (peakElev || 64));
  }

  function _buildDayLabel(offset) {
    var d = new Date();
    d.setDate(d.getDate() + offset);
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (offset === 0) return 'Today · ' + months[d.getMonth()] + ' ' + d.getDate();
    if (offset === 1) return 'Tomorrow · ' + months[d.getMonth()] + ' ' + d.getDate();
    return days[d.getDay()] + ' · ' + months[d.getMonth()] + ' ' + d.getDate();
  }

  function _buildSkyStyle() {
    return '<style>'
      + '@keyframes skyPulse{0%,100%{filter:drop-shadow(0 0 4px rgba(245,158,11,0.6))}50%{filter:drop-shadow(0 0 10px rgba(245,158,11,0.9))}}'
      + '@keyframes moonPulse{0%,100%{filter:drop-shadow(0 0 3px rgba(167,139,250,0.5))}50%{filter:drop-shadow(0 0 8px rgba(167,139,250,0.8))}}'
      + '@keyframes fadeInUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}'
      + '.sky-nav{display:flex;align-items:center;gap:6px;margin-bottom:10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;padding:4px}'
      + '.sky-nav-btn{padding:5px 10px;border-radius:var(--radius-sm,8px);font-size:10px;font-weight:600;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.2s;white-space:nowrap;display:flex;align-items:center;gap:3px}'
      + '.sky-nav-btn:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc)}'
      + '.sky-nav-btn.active{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.4);color:var(--accent,#06b6d4);box-shadow:0 0 10px rgba(6,182,212,0.15)}'
      + '.sky-elevation-wrap{position:relative;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:10px;margin-bottom:12px;overflow:hidden;max-height:200px}'
      + '.sky-elevation-wrap svg{display:block;width:100%;height:auto;max-height:160px}'
      + '.sky-cursor{position:absolute;top:0;bottom:0;width:1px;background:var(--accent,#06b6d4);pointer-events:none;opacity:0;transition:opacity 0.12s;box-shadow:0 0 6px rgba(6,182,212,0.5)}'
      + '.sky-cursor-tip{position:absolute;top:6px;background:rgba(6,182,212,0.18);border:1px solid rgba(6,182,212,0.35);border-radius:6px;padding:4px 8px;font-size:9px;font-weight:700;color:var(--accent,#06b6d4);white-space:nowrap;pointer-events:none;opacity:0;transition:opacity 0.12s;z-index:2}'
      + '.sky-elevation-wrap:hover .sky-cursor,.sky-elevation-wrap:hover .sky-cursor-tip{opacity:1}'
      + '.sky-phase-bar{display:flex;height:10px;border-radius:5px;overflow:hidden;margin:8px 0 4px;position:relative}'
      + '.sky-phase-bar span{height:100%;transition:width 0.4s}'
      + '.sky-ev{background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;padding:8px 10px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;transition:all 0.2s;animation:fadeInUp 0.35s ease-out backwards}'
      + '.sky-ev:hover{background:rgba(255,255,255,0.06);border-color:rgba(6,182,212,0.3);transform:translateY(-1px)}'
      + '.sky-cal-btn{padding:3px 8px;border-radius:var(--radius-sm,8px);font-size:9px;font-weight:600;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.12);color:var(--success,#10b981);cursor:pointer;transition:all 0.2s;white-space:nowrap;flex-shrink:0}'
      + '.sky-cal-btn:hover{background:rgba(16,185,129,0.2)}'
      + '.sky-stat{flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:6px;text-align:center;min-width:0}'
      + '.sky-stat .v{font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '.sky-stat .l{font-size:8px;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.5px;margin-top:1px}'
      + '.sky-open-full-btn{display:flex;align-items:center;justify-content:center;gap:6px;width:calc(100% - 32px);margin:10px 16px 14px;padding:10px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;transition:all 0.15s}'
      + '.sky-open-full-btn:hover{background:rgba(6,182,212,0.12)}'
      + '</style>';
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
    var glyph = sky.moonPhase ? sky.moonPhase.split(' ')[0] : '🌙';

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
    var sunArea = sunPath + ' L 360,140 L 0,140 Z';

    var moonPath = 'M ' + moonPoints[0].x + ',' + moonPoints[0].y;
    for (var j = 1; j < moonPoints.length; j++) moonPath += ' L ' + moonPoints[j].x + ',' + moonPoints[j].y;

    var svg = '<svg viewBox="0 0 360 140" style="width:100%;height:auto;display:block;" data-day-offset="' + (dayOffset || 0) + '">'
      + '<defs>'
      + '<linearGradient id="skyElevGrad' + (dayOffset || 0) + '" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="#f59e0b" stop-opacity="0.25"/>'
      + '<stop offset="50%" stop-color="#06b6d4" stop-opacity="0.08"/>'
      + '<stop offset="100%" stop-color="#1e293b" stop-opacity="0.0"/>'
      + '</linearGradient>'
      + '</defs>'
      + '<line x1="0" y1="80" x2="360" y2="80" stroke="rgba(255,255,255,0.08)" stroke-dasharray="4,4" />'
      + '<path d="' + sunArea + '" fill="url(#skyElevGrad' + (dayOffset || 0) + ')" />'
      + '<path d="' + sunPath + '" fill="none" stroke="#f59e0b" stroke-width="2" />'
      + '<path d="' + moonPath + '" fill="none" stroke="#a78bfa" stroke-width="1.5" stroke-dasharray="4,3" />'
      + '<circle cx="' + (12 / 24 * 360) + '" cy="' + (100 - (_elevationAt(12, riseH, setH, 64) / 90) * 80) + '" r="4" fill="#fde68a" stroke="#f59e0b" stroke-width="1.5" />'
      + '<text x="' + (riseH / 24 * 360) + '" y="132" fill="#fbbf24" font-size="7">' + _esc(sky.sunrise) + '</text>'
      + '<text x="' + (12 / 24 * 360) + '" y="132" fill="#38bdf8" font-size="7">Noon</text>'
      + '<text x="' + (setH / 24 * 360) + '" y="132" fill="#f59e0b" font-size="7">' + _esc(sky.sunset) + '</text>'
      + '<circle cx="' + (lunarRiseH / 24 * 360) + '" cy="' + (100 - (_elevationAt(lunarRiseH, lunarRiseH, lunarSetH, lunarPeakElev) / 90) * 80) + '" r="3" fill="#e2e8f0" stroke="#a78bfa" stroke-width="1" />'
      + '<text x="' + (lunarRiseH / 24 * 360) + '" y="142" fill="#a78bfa" font-size="7">Moonrise</text>'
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

  function _exportSkyICS(sky) {
    var events = [
      { title: '🌅 Sunrise', time: sky.sunrise, desc: 'Sun disk appears over the horizon' },
      { title: '☀️ Solar Noon', time: sky.solarNoon, desc: 'Peak solar elevation' },
      { title: '🌇 Sunset', time: sky.sunset, desc: 'Sun disk drops below horizon' },
      { title: '✨ Golden Hour', time: sky.goldenHour, desc: 'Optimal warm light for photography' },
      { title: '🌙 Moonrise', time: sky.moonrise, desc: 'Moon above horizon · ' + sky.moonPhase },
      { title: '🌙 Moonset', time: sky.moonset, desc: 'Moon drops below horizon' }
    ];
    var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UL Trip Planner//Skyline//EN'];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var h = _parseTimeToHours(ev.time);
      if (isNaN(h)) continue;
      var dt = new Date();
      dt.setHours(Math.floor(h), Math.round((h - Math.floor(h)) * 60), 0, 0);
      var dtStr = dt.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
      ics.push('BEGIN:VEVENT');
      ics.push('SUMMARY:' + ev.title);
      ics.push('DESCRIPTION:' + ev.desc);
      ics.push('DTSTART:' + dtStr);
      ics.push('DTEND:' + dtStr);
      ics.push('END:VEVENT');
    }
    ics.push('END:VCALENDAR');
    var blob = new Blob([ics.join('\r\n')], { type: 'text/calendar;charset=utf-8;' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', 'skyline_events.ics');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function _openSkyDetailSubpanel(evtTitle, evtTime, evtDesc) {
    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);">🌇</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(evtTitle) + '</div>'
      +     '<div style="font-size:12px;color:#f59e0b;font-weight:700;margin-top:2px;">⏰ ' + _esc(evtTime) + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);">'
      +   '<p>' + _esc(evtDesc || 'Sky transition window for photography and trail navigation.') + '</p>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('sky-event-detail', {
        title: evtTitle,
        icon: '🌇',
        props: { html: detailHtml }
      });
    } else {
      alert(evtTitle + ' (' + evtTime + ')\n' + evtDesc);
    }
  }

  function _buildHtml(props) {
    var dayOffset = (props && typeof props.dayOffset === 'number') ? props.dayOffset : 0;
    var sky = _readSkyData();

    // ── Condensed view ──
    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">'
      + _buildSkyStyle()
      + '<div style="padding:14px 16px 8px;position:relative;">'
      + '<div style="position:absolute;top:10px;right:14px;font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;">🌅 Skyline</div>'
      + '<div style="font-size:20px;margin-bottom:2px">🌅</div>'
      + '<div style="font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Skyline</div>'
      + '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);margin-top:1px">Solar & lunar trajectories</div>'
      + '</div>';

    // Day nav
    html += '<div class="sky-nav" style="padding:0 12px;">'
      + '<button class="sky-nav-btn" data-day="-1">🌙 Prev</button>'
      + '<button class="sky-nav-btn active" data-day="0">☀️ ' + _buildDayLabel(dayOffset) + '</button>'
      + '<button class="sky-nav-btn" data-day="1">Next 🌙</button>'
      + '</div>';

    // Compact stats
    html += '<div style="padding:0 12px 8px;"><div style="display:flex;gap:5px;">'
      + '<div class="sky-stat"><div class="v">' + _esc(sky.daylightHrs) + '</div><div class="l">Daylight</div></div>'
      + '<div class="sky-stat"><div class="v" style="color:#fbbf24">' + _esc(sky.sunrise) + '</div><div class="l">Rise</div></div>'
      + '<div class="sky-stat"><div class="v" style="color:#f59e0b">' + _esc(sky.sunset) + '</div><div class="l">Set</div></div>'
      + '<div class="sky-stat"><div class="v" style="color:#a78bfa">' + _esc(sky.moonrise) + '</div><div class="l">Moon</div></div>'
      + '</div></div>';

    // Sun + Moon arc
    html += '<div style="padding:0 12px 8px;"><div style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;"><span>Live Position</span></div>'
      + _buildSunArc(sky, 50, dayOffset)
      + _buildMoonArc(sky, 50, dayOffset)
      + '</div>';

    // Phase bar
    html += '<div style="padding:0 12px 8px;">' + _buildPhaseBar(sky) + '</div>';

    // Quick events
    html += '<div style="padding:0 12px;"><div style="font-size:9px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:6px;"><span>Transitions</span></div>'
      + '<div style="display:flex;flex-direction:column;gap:4px;">'
      + '<div class="sky-ev" data-evt-title="Sunrise" data-evt-time="' + _esc(sky.sunrise) + '" data-evt-desc="Sun disk over horizon." style="display:flex;justify-content:space-between;"><span>🌅 Sunrise</span><span style="color:#fbbf24;font-weight:700;">' + _esc(sky.sunrise) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Golden Hour" data-evt-time="' + _esc(sky.goldenHour) + '" data-evt-desc="Warm light window." style="display:flex;justify-content:space-between;"><span>✨ Golden</span><span style="color:#f59e0b;font-weight:700;">' + _esc(sky.goldenHour) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Moonrise" data-evt-time="' + _esc(sky.moonrise) + '" data-evt-desc="Moon above horizon." style="display:flex;justify-content:space-between;"><span>🌙 Moonrise</span><span style="color:#a78bfa;font-weight:700;">' + _esc(sky.moonrise) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Sunset" data-evt-time="' + _esc(sky.sunset) + '" data-evt-desc="Sun disk below horizon." style="display:flex;justify-content:space-between;"><span>🌇 Sunset</span><span style="color:#f59e0b;font-weight:700;">' + _esc(sky.sunset) + '</span></div>'
      + '</div></div>';

    html += '<button type="button" class="sky-open-full-btn" id="skytime-panel-open-full"><span style="font-size:13px">⛶</span> Open Full Skyline</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:12px 16px 20px;font-family:\'Inter\',sans-serif;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:10px;">'
      + '<h3 style="margin:0;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-size:16px;font-weight:800;">🌅 Skyline</h3>'
      + '<button class="sky-cal-btn" id="sky-export-cal">📅 Export</button>'
      + '</div>';

    // Day nav full
    html += '<div class="sky-nav" style="margin-bottom:12px;">'
      + '<button class="sky-nav-btn" data-day="-1">🌙 Prev</button>'
      + '<button class="sky-nav-btn active" data-day="0">☀️ ' + _buildDayLabel(dayOffset) + '</button>'
      + '<button class="sky-nav-btn" data-day="1">Next 🌙</button>'
      + '</div>';

    // Compact stats full
    html += '<div style="display:flex;gap:5px;margin-bottom:12px;">'
      + '<div class="sky-stat"><div class="v">' + _esc(sky.daylightHrs) + '</div><div class="l">Daylight</div></div>'
      + '<div class="sky-stat"><div class="v" style="color:#fbbf24">' + _esc(sky.sunrise) + '</div><div class="l">Sunrise</div></div>'
      + '<div class="sky-stat"><div class="v" style="color:#f59e0b">' + _esc(sky.sunset) + '</div><div class="l">Sunset</div></div>'
      + '<div class="sky-stat"><div class="v" style="color:#a78bfa">' + _esc(sky.moonrise) + '</div><div class="l">Moonrise</div></div>'
      + '<div class="sky-stat"><div class="v" style="color:#e2e8f0;font-size:11px;">' + _esc(sky.moonPhase) + '</div><div class="l">Moon</div></div>'
      + '</div>';

    // Interactive elevation chart
    html += '<div class="sky-elevation-wrap" id="sky-elevation-wrap">'
      + _buildElevationChart(sky, dayOffset)
      + '<div class="sky-cursor" id="sky-cursor"></div>'
      + '<div class="sky-cursor-tip" id="sky-cursor-tip">12:00 · +64°</div>'
      + '</div>';

    // Legend
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;padding:2px 0 4px;font-size:9px;color:var(--text-secondary,#94a3b8);">'
      + '<span><span style="display:inline-block;width:8px;height:3px;background:#f59e0b;vertical-align:middle;"></span> Sun</span>'
      + '<span><span style="display:inline-block;width:8px;height:3px;background:#a78bfa;vertical-align:middle;"></span> Moon</span>'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#1e293b;vertical-align:middle;"></span> Night</span>'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#6366f1;vertical-align:middle;"></span> Twilight</span>'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#f59e0b;vertical-align:middle;"></span> Golden</span>'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#38bdf8;vertical-align:middle;"></span> Daylight</span>'
      + '</div>';

    // Phase bar
    html += _buildPhaseBar(sky);

    // Event cards - compact 2-col grid
    html += '<div style="display:grid;grid-template-columns:repeat(2, 1fr);gap:6px;">';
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
    for (var i = 0; i < rows.length; i++) {
      html += '<div class="sky-ev sky-ev-clickable" data-evt-title="' + _esc(rows[i][0]) + '" data-evt-time="' + _esc(rows[i][1]) + '" data-evt-desc="' + _esc(rows[i][3]) + '" style="animation-delay:' + (i * 40) + 'ms;">'
        + '<div style="display:flex;align-items:center;gap:8px;">'
        + '<div style="width:26px;height:26px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:13px;background:' + rows[i][2] + '20;border:1px solid ' + rows[i][2] + '40;flex-shrink:0;">' + rows[i][0].split(' ')[0] + '</div>'
        + '<div style="min-width:0;">'
        + '<div style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(rows[i][0]) + '</div>'
        + '<div style="font-size:9px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + _esc(rows[i][4]) + '</div>'
        + '</div></div>'
        + '<div style="font-size:11px;font-weight:800;color:' + rows[i][2] + ';font-family:\'Outfit\',sans-serif;flex-shrink:0;">' + _esc(rows[i][1]) + '</div>'
        + '</div>';
    }
    html += '</div>';

    html += '</div>';
    return html;
  }

  var _locationUnsub = function() {};
  var _currentDayOffset = 0;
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

    var calBtn = slotEl.querySelector('#sky-export-cal');
    if (calBtn) {
      calBtn.addEventListener('click', function () {
        _exportSkyICS(_readSkyData());
      });
    }

    var evClickables = slotEl.querySelectorAll('.sky-ev-clickable');
    for (var e = 0; e < evClickables.length; e++) {
      (function (item) {
        item.addEventListener('click', function () {
          var t = item.getAttribute('data-evt-title');
          var tm = item.getAttribute('data-evt-time');
          var d = item.getAttribute('data-evt-desc');
          _openSkyDetailSubpanel(t, tm, d);
        });
      })(evClickables[e]);
    }

    var dayNavBtns = slotEl.querySelectorAll('.sky-nav-btn');
    for (var n = 0; n < dayNavBtns.length; n++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var day = parseInt(btn.getAttribute('data-day'), 10);
          if (isNaN(day)) return;
          _currentDayOffset = day;
          mount(slotEl, { dayOffset: day });
        });
      })(dayNavBtns[n]);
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
    unmount: function () { _locationUnsub(); },
    refresh: mount,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SkytimePanel = SkytimePanel;
  }
})();
