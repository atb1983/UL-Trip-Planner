/**
 * SkytimePanel — inspector-slot adapter for Skytime Line.
 * =======================================================
 * Interactive solar trajectory panel:
 *   - Multi-day navigation (prev / today / next)
 *   - Interactive 24h elevation chart with hover cursor
 *   - Real elevation curve computed from sunrise/sunset
 *   - Calendar export (ICS) for solar events
 *   - Animated sun arc with phase color coding
 *   - Clickable event cards with detail subpanel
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
      daylightHrs: '14h 18m',
      dawn: '06:40 AM',
      dusk: '10:05 PM',
      solarNoon: '02:23 PM',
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

  function _elevationAt(hour, riseH, setH) {
    if (hour < riseH || hour > setH) return -6;
    var t = (hour - riseH) / (setH - riseH);
    var elev = Math.sin(t * Math.PI) * 64;
    return Math.round(elev);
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
      + '@keyframes fadeInUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}'
      + '@keyframes skyTrackGlow{0%,100%{opacity:0.6}50%{opacity:1}}'
      + '.sky-nav{display:flex;align-items:center;gap:6px;margin-bottom:12px}'
      + '.sky-nav-btn{padding:4px 10px;border-radius:var(--radius-sm,8px);font-size:10px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.2s;white-space:nowrap}'
      + '.sky-nav-btn:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc)}'
      + '.sky-nav-btn.active{background:rgba(6,182,212,0.18);border-color:rgba(6,182,212,0.4);color:var(--accent,#06b6d4)}'
      + '.sky-elevation-wrap{position:relative;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:16px;margin-bottom:16px;overflow:hidden}'
      + '.sky-elevation-wrap svg{display:block;width:100%;height:auto}'
      + '.sky-cursor{position:absolute;top:0;bottom:0;width:2px;background:var(--accent,#06b6d4);pointer-events:none;opacity:0;transition:opacity 0.15s;box-shadow:0 0 8px rgba(6,182,212,0.6)}'
      + '.sky-cursor-tip{position:absolute;top:8px;left:8px;background:rgba(6,182,212,0.2);border:1px solid rgba(6,182,212,0.4);border-radius:8px;padding:6px 10px;font-size:10px;font-weight:700;color:var(--accent,#06b6d4);white-space:nowrap;pointer-events:none;opacity:0;transition:opacity 0.15s}'
      + '.sky-elevation-wrap:hover .sky-cursor,.sky-elevation-wrap:hover .sky-cursor-tip{opacity:1}'
      + '.sky-phase-bar{display:flex;height:12px;border-radius:6px;overflow:hidden;margin:12px 20px 4px}'
      + '.sky-phase-bar span{height:100%;transition:width 0.4s}'
      + '.sky-ev{background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;transition:all 0.2s;animation:fadeInUp 0.4s ease-out backwards}'
      + '.sky-ev:hover{background:rgba(255,255,255,0.06);border-color:rgba(6,182,212,0.3);transform:translateY(-1px)}'
      + '.sky-cal-btn{padding:4px 10px;border-radius:var(--radius-sm,8px);font-size:10px;font-weight:600;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.12);color:var(--success,#10b981);cursor:pointer;transition:all 0.2s;white-space:nowrap}'
      + '.sky-cal-btn:hover{background:rgba(16,185,129,0.2)}'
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
    var leftPct = x;
    var topPct = (y / 40) * 100;
    var isDay = nowH >= riseH && nowH <= setH;
    var sunColor = isDay ? '#fde68a' : '#64748b';
    var glowColor = isDay ? 'rgba(251,191,36,0.9)' : 'rgba(100,116,139,0.3)';

    return '<div class="sky-track" style="position:relative;height:' + (height || 60) + 'px;margin:8px 0 4px;">'
      + '<svg class="sky-arc" viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">'
      + '<defs><linearGradient id="skyArcGrad' + (dayOffset || 0) + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#fbbf24"/><stop offset="50%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient></defs>'
      + '<path d="M2,38 Q50,-8 98,38" fill="none" stroke="url(#skyArcGrad' + (dayOffset || 0) + ')" stroke-width="2"/></svg>'
      + '<div class="horizon" style="position:absolute;left:0;right:0;bottom:5%;height:1px;background:rgba(255,255,255,0.15);"></div>'
      + '<div class="sky-sun" style="position:absolute;left:' + leftPct.toFixed(1) + '%;top:' + topPct.toFixed(1) + '%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;'
      + 'background:' + sunColor + ';box-shadow:0 0 14px ' + glowColor + ';border:2px solid #fff;animation:skyPulse 3s ease-in-out infinite;"></div>'
      + '</div>';
  }

  function _buildElevationChart(sky, dayOffset) {
    var riseH = _parseTimeToHours(sky.sunrise) || 7.23;
    var setH = _parseTimeToHours(sky.sunset) || 21.53;
    var peakElev = _elevationAt(12, riseH, setH);
    var points = [];
    for (var h = 0; h <= 24; h += 0.5) {
      var elev = _elevationAt(h, riseH, setH);
      var x = (h / 24) * 360;
      var y = 105 - (elev / 90) * 90;
      points.push({ x: x, y: y, elev: elev, h: h });
    }
    var pathD = 'M ' + points[0].x + ',' + points[0].y;
    for (var i = 1; i < points.length; i++) {
      pathD += ' L ' + points[i].x + ',' + points[i].y;
    }
    var areaD = pathD + ' L 360,120 L 0,120 Z';

    var svg = '<svg viewBox="0 0 360 120" style="width:100%;height:auto;display:block;" data-day-offset="' + (dayOffset || 0) + '">'
      + '<defs>'
      + '<linearGradient id="skyElevGrad' + (dayOffset || 0) + '" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="#f59e0b" stop-opacity="0.3"/>'
      + '<stop offset="50%" stop-color="#06b6d4" stop-opacity="0.1"/>'
      + '<stop offset="100%" stop-color="#1e293b" stop-opacity="0.0"/>'
      + '</linearGradient>'
      + '</defs>'
      + '<line x1="0" y1="75" x2="360" y2="75" stroke="rgba(255,255,255,0.1)" stroke-dasharray="4,4" />'
      + '<path d="' + areaD + '" fill="url(#skyElevGrad' + (dayOffset || 0) + ')" />'
      + '<path d="' + pathD + '" fill="none" stroke="#f59e0b" stroke-width="2.5" />'
      + '<circle cx="' + (12 / 24 * 360) + '" cy="' + (105 - (peakElev / 90) * 90) + '" r="5" fill="#fde68a" stroke="#f59e0b" stroke-width="2" />'
      + '<text x="' + (12 / 24 * 360) + '" y="' + Math.max(20, (105 - (peakElev / 90) * 90) - 12) + '" fill="#fde68a" font-size="9" font-weight="700" text-anchor="middle">+' + peakElev + '° Peak</text>'
      + '<text x="10" y="112" fill="#64748b" font-size="9">00:00</text>'
      + '<text x="' + (riseH / 24 * 360) + '" y="112" fill="#fbbf24" font-size="9">' + _esc(sky.sunrise) + ' Rise</text>'
      + '<text x="' + (12 / 24 * 360) + '" y="112" fill="#38bdf8" font-size="9">12:00 Noon</text>'
      + '<text x="' + (setH / 24 * 360) + '" y="112" fill="#f59e0b" font-size="9">' + _esc(sky.sunset) + ' Set</text>'
      + '</svg>';
    return svg;
  }

  function _buildPhaseBar(sky) {
    var riseH = _parseTimeToHours(sky.sunrise) || 7.23;
    var setH = _parseTimeToHours(sky.sunset) || 21.53;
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
    var seg = function (w, c) { return '<span style="height:100%;width:' + w.toFixed(1) + '%;background:' + c + ';"></span>'; };
    return '<div class="sky-phase-bar" title="Night · twilight · golden · day">'
      + seg(nightBefore, '#1e293b')
      + seg(twAM, '#6366f1')
      + seg(goldenAM, '#f59e0b')
      + seg(day, '#38bdf8')
      + seg(goldenPM, '#f59e0b')
      + seg(twPM, '#6366f1')
      + seg(nightAfter, '#1e293b')
      + '</div>';
  }

  function _exportSolarICS(sky) {
    var events = [
      { title: '🌅 Sunrise', time: sky.sunrise, desc: 'Sun disk appears over the horizon' },
      { title: '☀️ Solar Noon', time: sky.solarNoon, desc: 'Peak solar elevation' },
      { title: '🌇 Sunset', time: sky.sunset, desc: 'Sun disk drops below horizon' },
      { title: '✨ Golden Hour', time: sky.goldenHour, desc: 'Optimal warm light for photography' }
    ];
    var ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UL Trip Planner//Skytime//EN'];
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
    link.setAttribute('download', 'solar_events.ics');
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
      +   '<p>' + _esc(evtDesc || 'Solar transition window for photography and trail navigation.') + '</p>'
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
      + '<div style="padding:18px 20px 10px;position:relative;">'
      + '<div style="position:absolute;top:12px;right:16px;font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;">🌇 Skytime</div>'
      + '<div style="font-size:24px;margin-bottom:4px">🌇</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Solar Trajectory</div>'
      + '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px">Sun path, elevation & twilight transitions</div>'
      + '</div>';

    // Day nav
    html += '<div class="sky-nav" style="padding:0 16px;">'
      + '<button class="sky-nav-btn" data-day="-1">◂ Prev</button>'
      + '<button class="sky-nav-btn active" data-day="0">' + _buildDayLabel(dayOffset) + '</button>'
      + '<button class="sky-nav-btn" data-day="1">Next ▸</button>'
      + '</div>';

    // Mini Stats
    html += '<div style="padding:0 16px 10px;"><div class="mini-stats" style="display:flex;gap:6px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:8px;text-align:center;"><div class="v" style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(sky.daylightHrs) + '</div><div class="l" style="font-size:9px;color:var(--text-secondary,#94a3b8);">Daylight</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:8px;text-align:center;"><div class="v" style="font-size:16px;font-weight:800;color:#fbbf24;font-family:\'Outfit\',sans-serif;">' + _esc(sky.sunrise) + '</div><div class="l" style="font-size:9px;color:var(--text-secondary,#94a3b8);">Sunrise</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:8px;text-align:center;"><div class="v" style="font-size:16px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;">' + _esc(sky.sunset) + '</div><div class="l" style="font-size:9px;color:var(--text-secondary,#94a3b8);">Sunset</div></div>'
      + '</div></div>';

    // Sun path arc
    html += '<div style="padding:0 16px 10px;"><div style="font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;"><span>Live Sun Position</span></div>'
      + _buildSunArc(sky, 60, dayOffset)
      + '<div style="display:flex;justify-content:space-between;font-size:9px;color:var(--text-secondary,#94a3b8);margin-top:2px;">'
      + '<span>🌅 ' + _esc(sky.sunrise) + '</span><span>☀️ Solar Noon</span><span>🌆 ' + _esc(sky.sunset) + '</span></div></div>';

    // Phase bar
    html += '<div style="padding:0 16px 10px;">' + _buildPhaseBar(sky) + '</div>';

    // Transitions
    html += '<div style="padding:0 16px;"><div style="font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Solar Transitions</span></div>'
      + '<div style="display:flex;flex-direction:column;gap:5px;">'
      + '<div class="sky-ev" data-evt-title="Astronomical Dawn" data-evt-time="' + _esc(sky.dawn) + '" data-evt-desc="First light on the horizon. Sun 18° below." style="display:flex;justify-content:space-between;"><span>🌄 Dawn</span><span style="color:#818cf8;font-weight:700;">' + _esc(sky.dawn) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Sunrise" data-evt-time="' + _esc(sky.sunrise) + '" data-evt-desc="Sun disk appears over horizon." style="display:flex;justify-content:space-between;"><span>🌅 Sunrise</span><span style="color:#fbbf24;font-weight:700;">' + _esc(sky.sunrise) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Golden Hour" data-evt-time="' + _esc(sky.goldenHour) + '" data-evt-desc="Warm golden light for photography." style="display:flex;justify-content:space-between;"><span>✨ Golden Hour</span><span style="color:#f59e0b;font-weight:700;">' + _esc(sky.goldenHour) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Solar Noon" data-evt-time="' + _esc(sky.solarNoon) + '" data-evt-desc="Peak solar elevation." style="display:flex;justify-content:space-between;"><span>☀️ Solar Noon</span><span style="color:#38bdf8;font-weight:700;">' + _esc(sky.solarNoon) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Sunset" data-evt-time="' + _esc(sky.sunset) + '" data-evt-desc="Sun disk drops below horizon." style="display:flex;justify-content:space-between;"><span>🌅 Sunset</span><span style="color:#f59e0b;font-weight:700;">' + _esc(sky.sunset) + '</span></div>'
      + '<div class="sky-ev" data-evt-title="Dusk" data-evt-time="' + _esc(sky.dusk) + '" data-evt-desc="Complete darkness arrives." style="display:flex;justify-content:space-between;"><span>🌆 Dusk</span><span style="color:#818cf8;font-weight:700;">' + _esc(sky.dusk) + '</span></div>'
      + '</div></div>';

    html += '<button type="button" class="sky-open-full-btn" id="skytime-panel-open-full" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 32px);margin:12px 16px 16px;padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;"><span style="font-size:15px">⛶</span> Open Full Solar Timeline</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
      + '<h3 style="margin:0;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;">🌇 Solar Trajectory & Elevation</h3>'
      + '<button class="sky-cal-btn" id="sky-export-cal">📅 Export</button>'
      + '</div>';

    // Day nav full
    html += '<div class="sky-nav" style="margin-bottom:16px;">'
      + '<button class="sky-nav-btn" data-day="-1">◂ Prev</button>'
      + '<button class="sky-nav-btn active" data-day="0">' + _buildDayLabel(dayOffset) + '</button>'
      + '<button class="sky-nav-btn" data-day="1">Next ▸</button>'
      + '</div>';

    // Interactive elevation chart
    html += '<div class="sky-elevation-wrap" id="sky-elevation-wrap">'
      + _buildElevationChart(sky, dayOffset)
      + '<div class="sky-cursor" id="sky-cursor"></div>'
      + '<div class="sky-cursor-tip" id="sky-cursor-tip">12:00 · +64°</div>'
      + '</div>';

    // Phase bar + legend
    html += _buildPhaseBar(sky);
    html += '<div style="display:flex;gap:10px;flex-wrap:wrap;padding:6px 20px 14px;font-size:10px;color:var(--text-secondary,#94a3b8);">'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#1e293b;vertical-align:middle;"></span> Night</span>'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#6366f1;vertical-align:middle;"></span> Twilight</span>'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#f59e0b;vertical-align:middle;"></span> Golden</span>'
      + '<span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#38bdf8;vertical-align:middle;"></span> Daylight</span>'
      + '</div>';

    // Event cards
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(180px, 1fr));gap:8px;">';
    var rows = [
      ['🌄 Dawn', sky.dawn, '#818cf8', 'First light · Sun 18° below horizon'],
      ['🌅 Sunrise', sky.sunrise, '#fbbf24', 'Sun disk over horizon'],
      ['✨ Golden Hour', sky.goldenHour, '#f59e0b', 'Warm light window'],
      ['☀️ Solar Noon', sky.solarNoon, '#38bdf8', 'Peak elevation +' + _elevationAt(12, _parseTimeToHours(sky.sunrise), _parseTimeToHours(sky.sunset)) + '°'],
      ['🌇 Sunset', sky.sunset, '#f59e0b', 'Sun disk below horizon'],
      ['🌆 Dusk', sky.dusk, '#818cf8', 'Complete darkness']
    ];
    for (var i = 0; i < rows.length; i++) {
      html += '<div class="sky-ev sky-ev-clickable" data-evt-title="' + _esc(rows[i][0]) + '" data-evt-time="' + _esc(rows[i][1]) + '" data-evt-desc="' + _esc(rows[i][3]) + '" style="animation-delay:' + (i * 50) + 'ms;">'
        + '<div><div style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);">' + _esc(rows[i][0]) + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + _esc(rows[i][3]) + '</div></div>'
        + '<div style="font-size:13px;font-weight:800;color:' + rows[i][2] + ';font-family:\'Outfit\',sans-serif;">' + _esc(rows[i][1]) + '</div>'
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
        _exportSolarICS(_readSkyData());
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
        var elev = _elevationAt(hour, riseH, setH);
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
