/**
 * SkytimePanel — PR-P.3 — inspector-slot adapter for Skytime Line.
 * ===================================================================
 *
 * Renders daylight timeline into the inspector slot.
 * Reads sunrise, sunset, golden hour, and moon phase from
 * window.AstroEventsService.getSunTimes() with localStorage
 * td_astro_events fallback — same pattern as CelestialOutlookPanel.
 * Computes daylight duration and formats times for the condensed
 * summary card + full timeline detail view.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /**
   * Parse "HH:MM AM/PM" style time string into hours (0-24 float).
   * Returns NaN on failure.
   */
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

  /**
   * Read solar event data from canonical sources.
   * Priority: AstroEventsService.getSunTimes() → localStorage.td_astro_events fallback.
   */
  function _readSkyData() {
    var out = { sunrise: null, sunset: null, goldenHour: null, moonPhase: null, daylightHrs: null };
    try {
      if (typeof window === 'undefined') return out;

      // Primary: AstroEventsService (same as CelestialOutlookPanel)
      var svc = window.AstroEventsService;
      if (svc && typeof svc.getSunTimes === 'function') {
        var times = svc.getSunTimes();
        if (times) {
          out.sunrise = times.sunrise || null;
          out.sunset = times.sunset || null;
          out.goldenHour = times.goldenHour || null;
          out.moonPhase = times.moonPhase || null;
        }
      }
    } catch (_) { /* fall through */ }

    // Fallback: localStorage mirror
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_astro_events');
      if (raw) {
        var data = JSON.parse(raw);
        if (data) {
          if (!out.sunrise && data.sunrise) out.sunrise = data.sunrise;
          if (!out.sunset && data.sunset) out.sunset = data.sunset;
          if (!out.goldenHour && data.goldenHour) out.goldenHour = data.goldenHour;
          if (!out.moonPhase && data.moonPhase) out.moonPhase = data.moonPhase;
        }
      }
    } catch (_) { /* fall through */ }

    // Compute daylight duration from sunrise/sunset
    if (out.sunrise && out.sunset) {
      var riseH = _parseTimeToHours(out.sunrise);
      var setH = _parseTimeToHours(out.sunset);
      if (!isNaN(riseH) && !isNaN(setH)) {
        var diff = setH - riseH;
        if (diff < 0) diff += 24; // sunset past midnight edge case
        var hrs = Math.floor(diff);
        var mins = Math.round((diff - hrs) * 60);
        out.daylightHrs = hrs + 'h ' + (mins < 10 ? '0' : '') + mins + 'm';
      }
    }

    return out;
  }

  /**
   * Generate the 24-hour timeline bar HTML showing sunrise → daylight → sunset → night.
   */
  function _buildTimelineBar(sky) {
    if (!sky.sunrise || !sky.sunset) return '';
    var riseH = _parseTimeToHours(sky.sunrise);
    var setH = _parseTimeToHours(sky.sunset);
    if (isNaN(riseH) || isNaN(setH)) return '';

    var risePct = (riseH / 24) * 100;
    var setPct = (setH / 24) * 100;
    var dayPct = setPct - risePct;
    var nightBeforePct = risePct;
    var nightAfterPct = 100 - setPct;

    return '<div style="margin:12px 20px;position:relative;height:28px;border-radius:14px;overflow:hidden;background:rgba(15,23,42,.8);border:1px solid rgba(255,255,255,.06)">'
      // Night before
      + '<div style="position:absolute;left:0;top:0;height:100%;width:' + nightBeforePct + '%;background:linear-gradient(180deg,rgba(30,41,59,1),rgba(15,23,42,1))"></div>'
      // Daylight
      + '<div style="position:absolute;left:' + risePct + '%;top:0;height:100%;width:' + dayPct + '%;background:linear-gradient(180deg,rgba(251,191,36,.25),rgba(245,158,11,.10))"></div>'
      // Night after
      + '<div style="position:absolute;left:' + setPct + '%;top:0;height:100%;width:' + nightAfterPct + '%;background:linear-gradient(180deg,rgba(30,41,59,1),rgba(15,23,42,1))"></div>'
      // Sunrise marker
      + '<div style="position:absolute;left:' + (risePct - 0.3) + '%;top:2px;font-size:14px;line-height:24px" title="Sunrise ' + _esc(sky.sunrise) + '">☀️</div>'
      // Sunset marker
      + '<div style="position:absolute;left:' + (setPct - 0.3) + '%;top:2px;font-size:14px;line-height:24px" title="Sunset ' + _esc(sky.sunset) + '">🌅</div>'
      // Sun icon center — transform:translateX(-50%) for precise centering regardless of emoji width
      + '<div style="position:absolute;left:' + (risePct + dayPct / 2) + '%;top:3px;font-size:20px;line-height:1;text-align:center;transform:translateX(-50%)">☀️</div>'
      + '</div>';
  }

  function _buildHtml(props) {
    var sky = _readSkyData();
    var hasData = !!(sky.sunrise && sky.sunset);

    // ── Condensed view ──
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">🌇</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Skytime Line</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Daylight and twilight transitions</div></div>';

    if (hasData) {
      // Key times row
      html += '<div style="padding:8px 20px;display:flex;gap:10px">'
        + '<div style="flex:1;background:rgba(251,191,36,.08);border:1px solid rgba(251,191,36,.15);border-radius:8px;padding:8px;text-align:center">'
        + '<div style="font-size:9px;color:#fbbf24;font-weight:700;text-transform:uppercase;letter-spacing:.4px;margin-bottom:2px">Sunrise</div>'
        + '<div style="font-size:14px;font-weight:800;color:#f8fafc">' + _esc(sky.sunrise) + '</div></div>'
        + '<div style="flex:1;background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.15);border-radius:8px;padding:8px;text-align:center">'
        + '<div style="font-size:9px;color:#f59e0b;font-weight:700;text-transform:uppercase;letter-spacing:.4px;margin-bottom:2px">Sunset</div>'
        + '<div style="font-size:14px;font-weight:800;color:#f8fafc">' + _esc(sky.sunset) + '</div></div>'
        + '</div>';

      // Daylight duration
      html += '<div style="padding:6px 20px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:11px;color:#64748b">☀️ Daylight</span>'
        + '<span style="font-size:14px;font-weight:800;color:#fbbf24">' + _esc(sky.daylightHrs || '—') + '</span></div>';

      // Golden hour if available
      if (sky.goldenHour) {
        html += '<div style="padding:6px 20px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,.04)">'
          + '<span style="font-size:11px;color:#64748b">✨ Golden Hour</span>'
          + '<span style="font-size:13px;font-weight:600;color:#f59e0b">' + _esc(sky.goldenHour) + '</span></div>';
      }

      // Moon phase if available
      if (sky.moonPhase) {
        html += '<div style="padding:6px 20px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,.04)">'
          + '<span style="font-size:11px;color:#64748b">🌙 Moon Phase</span>'
          + '<span style="font-size:13px;font-weight:600;color:#a78bfa">' + _esc(sky.moonPhase) + '</span></div>';
      }
    } else {
      html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
        + '<div style="font-size:36px;margin-bottom:8px;opacity:.6">🌇</div>'
        + '<strong style="color:#f8fafc;display:block;margin-bottom:4px">No location set</strong>'
        + 'Set your home location to see sunrise,<br>sunset, and daylight duration.</div>';
    }

    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="skytime-panel-open-full">Open Full Timeline</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🌇</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Skytime Line</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full daylight timeline — expanded mode</div></div>';

    if (hasData) {
      // 24-hour timeline bar
      html += _buildTimelineBar(sky);

      // All solar events table
      html += '<div style="padding:8px 20px">';
      var rows = [];
      if (sky.sunrise) rows.push(['☀️ Sunrise', sky.sunrise, '#fbbf24']);
      if (sky.sunset) rows.push(['🌅 Sunset', sky.sunset, '#f59e0b']);
      if (sky.goldenHour) rows.push(['✨ Golden Hour', sky.goldenHour, '#f59e0b']);
      if (sky.moonPhase) rows.push(['🌙 Moon Phase', sky.moonPhase, '#a78bfa']);
      if (sky.daylightHrs) rows.push(['☀️ Daylight', sky.daylightHrs, '#fbbf24']);

      for (var i = 0; i < rows.length; i++) {
        html += '<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
          + '<span style="font-size:12px;color:#94a3b8">' + _esc(rows[i][0]) + '</span>'
          + '<span style="font-size:13px;font-weight:700;color:' + rows[i][2] + '">' + _esc(rows[i][1]) + '</span></div>';
      }
      html += '</div>';

      html += '<div style="padding:12px 20px;color:#94a3b8;font-size:11px;line-height:1.6">'
        + '<p>The Skytime Line shows a 24-hour timeline of sun elevation, golden hour, '
        + 'civil twilight, nautical twilight, and astronomical twilight for your selected location and date.</p>'
        + '<p style="margin-top:6px">Open the Celestial Outlook for meteor showers, planet visibility, and moon calendar.</p>'
        + '</div>';
    } else {
      html += '<div style="padding:12px 20px;color:#94a3b8;font-size:11px;line-height:1.6">'
        + '<p>Set your home location to activate the live timeline with accurate dawn/dusk transitions, '
        + 'golden hour, and twilight phase data.</p>'
        + '</div>';
    }
    html += '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
    var cta = slotEl.querySelector('#skytime-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          // Open celestial outlook for the full sky timeline
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('celestial');
          }
        } catch (err) { console.warn('[SkytimePanel] open-full click threw:', err); }
      });
    }
  }

  var SkytimePanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SkytimePanel = SkytimePanel;
  }
})();
