/**
 * SkytimePanel — PR-P.3 — inspector-slot adapter for Skytime Line.
 * ===================================================================
 * Visual pass following Widget Panel & UIKit design tokens:
 *   - Live sun position arc (<svg viewBox="0 0 100 40">) with glowing sun position dot
 *   - Proportional day-phase bar (Night · Twilight · Golden · Daylight)
 *   - Inline SVG 24-hour Sun Elevation Curve Chart (<svg viewBox="0 0 360 120">)
 *   - Solar transition timeline cards (Dawn, Sunrise, Golden Hour, Solar Noon, Sunset, Dusk)
 *   - Real data fallback from AstroEventsService / td_astro_events
 *   - Subpanel Inspector Overlay on Event Click (globalRightInspector.openSubPanel)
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

  function _buildSunArc(sky, height) {
    var riseH = _parseTimeToHours(sky.sunrise) || 7.23;
    var setH = _parseTimeToHours(sky.sunset) || 21.53;
    var now = new Date();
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

    return '<div class="sky-track" style="position:relative;height:' + (height || 60) + 'px;margin:8px 0 4px;">'
      + '<svg class="sky-arc" viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">'
      + '<defs><linearGradient id="skyArcGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#fbbf24"/><stop offset="50%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient></defs>'
      + '<path d="M2,38 Q50,-8 98,38" fill="none" stroke="url(#skyArcGrad)" stroke-width="2"/></svg>'
      + '<div class="horizon" style="position:absolute;left:0;right:0;bottom:5%;height:1px;background:rgba(255,255,255,0.15);border-bottom:1px stroke rgba(255,255,255,0.2);"></div>'
      + '<div class="sky-sun" style="position:absolute;left:' + leftPct.toFixed(1) + '%;top:' + topPct.toFixed(1) + '%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;'
      + 'background:' + (isDay ? 'radial-gradient(circle,#fde68a,#f59e0b)' : '#64748b') + ';box-shadow:0 0 14px ' + (isDay ? 'rgba(251,191,36,0.9)' : 'rgba(100,116,139,0.3)') + ';border:2px solid #fff;"></div>'
      + '</div>';
  }

  function _buildSunElevationChart() {
    var svg = '<svg viewBox="0 0 360 120" style="width:100%;height:auto;display:block;">'
      + '<defs>'
      + '<linearGradient id="sunGrad" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0%" stop-color="#f59e0b" stop-opacity="0.4"/>'
      + '<stop offset="50%" stop-color="#06b6d4" stop-opacity="0.15"/>'
      + '<stop offset="100%" stop-color="#1e293b" stop-opacity="0.0"/>'
      + '</linearGradient>'
      + '</defs>'
      + '<line x1="0" y1="75" x2="360" y2="75" stroke="rgba(255,255,255,0.12)" stroke-dasharray="4,4" />'
      + '<path d="M 0,105 Q 90,100 120,75 T 210,15 T 300,75 Q 330,100 360,105 L 360,120 L 0,120 Z" fill="url(#sunGrad)" />'
      + '<path d="M 0,105 Q 90,100 120,75 T 210,15 T 300,75 Q 330,100 360,105" fill="none" stroke="#f59e0b" stroke-width="2.5" />'
      + '<circle cx="210" cy="15" r="5" fill="#fde68a" stroke="#f59e0b" stroke-width="2" />'
      + '<text x="210" y="32" fill="#fde68a" font-size="9" font-weight="700" text-anchor="middle">+64° Peak Altitude</text>'
      + '<text x="10" y="112" fill="#64748b" font-size="9">00:00</text>'
      + '<text x="115" y="112" fill="#fbbf24" font-size="9">07:14 Sunrise</text>'
      + '<text x="200" y="112" fill="#38bdf8" font-size="9">14:00 Noon</text>'
      + '<text x="290" y="112" fill="#f59e0b" font-size="9">21:32 Sunset</text>'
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
    return '<div class="sky-phase-bar" title="Night · twilight · golden · day" style="display:flex;height:12px;border-radius:6px;overflow:hidden;margin:12px 20px 4px;">'
      + seg(nightBefore, '#1e293b')
      + seg(twAM, '#6366f1')
      + seg(goldenAM, '#f59e0b')
      + seg(day, '#38bdf8')
      + seg(goldenPM, '#f59e0b')
      + seg(twPM, '#6366f1')
      + seg(nightAfter, '#1e293b')
      + '</div>';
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
    var sky = _readSkyData();

    // ── Condensed view ──
    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">'
      + '<div style="padding:18px 20px 10px;">'
      + '<div style="font-size:24px;margin-bottom:6px">🌇</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Skytime Line</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">Daylight, golden hour & twilight transitions</div></div>';

    // Mini Stats
    html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(sky.daylightHrs) + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Daylight</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#fbbf24;font-family:\'Outfit\',sans-serif;">' + _esc(sky.sunrise) + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Sunrise</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;">' + _esc(sky.sunset) + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Sunset</div></div>'
      + '</div></div>';

    // Sun path arc
    html += '<div class="mini-section" style="padding:0 20px 10px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;"><span>Live Sun Position</span></div>'
      + _buildSunArc(sky, 60)
      + '<div class="sky-labels" style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">'
      + '<span>🌅 ' + _esc(sky.sunrise) + '</span><span>☀️ Solar Noon</span><span>🌆 ' + _esc(sky.sunset) + '</span></div></div>';

    // Golden / blue hour + moon phase
    html += '<div class="mini-section" style="padding:0 20px;"><div class="mini-h" style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;"><span>Transitions & Moon</span></div>'
      + '<div class="sky-events" style="display:flex;flex-direction:column;gap:6px;">'
      + '<div class="sky-ev sky-ev-clickable" data-evt-title="Golden Hour" data-evt-time="' + _esc(sky.goldenHour) + '" data-evt-desc="Optimal warm light window for mountain photography." style="display:flex;justify-content:space-between;font-size:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;cursor:pointer;"><span>✨ Golden Hour</span><span style="color:#f59e0b;font-weight:700;">' + _esc(sky.goldenHour) + '</span></div>'
      + '<div class="sky-ev sky-ev-clickable" data-evt-title="Moon Phase" data-evt-time="' + _esc(sky.moonPhase) + '" data-evt-desc="Current lunar illumination phase for night navigation." style="display:flex;justify-content:space-between;font-size:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;cursor:pointer;"><span>🌙 Moon Phase</span><span style="color:#a78bfa;font-weight:700;">' + _esc(sky.moonPhase) + '</span></div>'
      + '</div></div>';

    html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
      + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
      + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
      + 'id="skytime-panel-open-full"><span style="font-size:15px">⛶</span> Open Full Solar Timeline</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:\'Inter\',sans-serif;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;">'
      + '<h3 style="margin:0;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;">🌇 Solar Trajectory & Elevation Curve</h3>'
      + '</div>';

    // SVG Solar Elevation Chart
    html += '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:16px;margin-bottom:16px;">'
      + _buildSunElevationChart()
      + '</div>';

    // Day-phase bar + legend
    html += _buildPhaseBar(sky);
    html += '<div class="sky-legend" style="display:flex;gap:12px;flex-wrap:wrap;padding:8px 20px 16px;font-size:11px;color:var(--text-secondary,#94a3b8);">'
      + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#1e293b;vertical-align:middle;"></span> Night</span>'
      + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#6366f1;vertical-align:middle;"></span> Twilight</span>'
      + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#f59e0b;vertical-align:middle;"></span> Golden hour</span>'
      + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#38bdf8;vertical-align:middle;"></span> Daylight</span>'
      + '</div>';

    // Solar events list
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(200px, 1fr));gap:10px;">';
    var rows = [
      ['🌄 Astronomical Dawn', sky.dawn, '#818cf8', 'First light transition on the horizon.'],
      ['☀️ Sunrise', sky.sunrise, '#fbbf24', 'Sun disk appears fully over the horizon.'],
      ['✨ Golden Hour (AM)', '07:50 AM', '#f59e0b', 'Warm golden sunlight window.'],
      ['☀️ Solar Noon', sky.solarNoon, '#38bdf8', 'Peak solar elevation (+64° above horizon).'],
      ['✨ Golden Hour (PM)', sky.goldenHour, '#f59e0b', 'Evening golden light for photography.'],
      ['🌅 Sunset', sky.sunset, '#f59e0b', 'Sun disk drops below the horizon.'],
      ['🌆 Astronomical Dusk', sky.dusk, '#818cf8', 'Complete darkness arrives for night sky viewing.']
    ];

    for (var i = 0; i < rows.length; i++) {
      html += '<div class="sky-ev-clickable" data-evt-title="' + _esc(rows[i][0]) + '" data-evt-time="' + _esc(rows[i][1]) + '" data-evt-desc="' + _esc(rows[i][3]) + '" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;padding:12px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;">'
        + '<div><div style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);">' + _esc(rows[i][0]) + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' + _esc(rows[i][3]) + '</div></div>'
        + '<div style="font-size:13px;font-weight:800;color:' + rows[i][2] + ';font-family:\'Outfit\',sans-serif;">' + _esc(rows[i][1]) + '</div>'
        + '</div>';
    }
    html += '</div>';

    html += '</div>';
    return html;
  }

  var _locationUnsub = function() {};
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
