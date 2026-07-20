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
  /**
   * Check whether a home location is configured (same keys as DiscoveryPanel,
   * FavouritesPanel, MapPanel, SetLocationPanel).
   */
  function _hasHomeLocation() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      var raw = window.localStorage.getItem('user_location_coords');
      if (raw) {
        var c = JSON.parse(raw);
        if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return true;
      }
    } catch (_) {}
    return false;
  }

  function _readSkyData() {
    var out = { sunrise: null, sunset: null, goldenHour: null, moonPhase: null, daylightHrs: null, hasHome: _hasHomeLocation() };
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
   * Build the sun-path arc SVG with a sun dot positioned by current time
   * relative to sunrise/sunset. Mirrors the mockup's .sky-track.
   */
  function _buildSunArc(sky, height) {
    var riseH = _parseTimeToHours(sky.sunrise);
    var setH = _parseTimeToHours(sky.sunset);
    if (isNaN(riseH) || isNaN(setH)) return '';
    var now = new Date();
    var nowH = now.getHours() + now.getMinutes() / 60;
    // Fraction of the way through the daylight window (clamped 0..1).
    var frac = (nowH - riseH) / (setH - riseH);
    if (frac < 0) frac = 0;
    if (frac > 1) frac = 1;
    // Position along the parabola M2,38 Q50,-8 98,38 (viewBox 0 0 100 40).
    var t = frac;
    var x = (1 - t) * (1 - t) * 2 + 2 * (1 - t) * t * 50 + t * t * 98;
    var y = (1 - t) * (1 - t) * 38 + 2 * (1 - t) * t * (-8) + t * t * 38;
    var leftPct = x;
    var topPct = (y / 40) * 100;
    var isDay = nowH >= riseH && nowH <= setH;
    return '<div class="sky-track" style="position:relative;height:' + (height || 56) + 'px;margin:4px 0 2px;">'
      + '<svg class="sky-arc" viewBox="0 0 100 40" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;">'
      + '<path d="M2,38 Q50,-8 98,38" fill="none" stroke="rgba(251,191,36,0.35)" stroke-width="1.2"/></svg>'
      + '<div class="horizon" style="position:absolute;left:0;right:0;bottom:5%;height:1px;background:rgba(255,255,255,0.12);"></div>'
      + '<div class="sky-sun" style="position:absolute;left:' + leftPct.toFixed(1) + '%;top:' + topPct.toFixed(1) + '%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;'
      + 'background:' + (isDay ? 'radial-gradient(circle,#fde68a,#f59e0b)' : '#64748b') + ';box-shadow:0 0 10px ' + (isDay ? 'rgba(251,191,36,0.7)' : 'transparent') + ';"></div>'
      + '</div>';
  }

  function _buildHtml(props) {
    var sky = _readSkyData();
    var hasData = !!(sky.sunrise && sky.sunset);
    var hasHomeLoc = sky.hasHome;

    // ── Condensed view ──
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">🌇</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Skytime Line</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Daylight and twilight transitions</div></div>';

    if (hasData) {
      // Mini-stats: Daylight / Sunrise / Sunset.
      html += '<div class="mini-section"><div class="mini-stats">'
        + '<div class="mini-stat"><div class="v">' + _esc(sky.daylightHrs || '—') + '</div><div class="l">Daylight</div></div>'
        + '<div class="mini-stat"><div class="v">' + _esc(sky.sunrise) + '</div><div class="l">Sunrise</div></div>'
        + '<div class="mini-stat"><div class="v">' + _esc(sky.sunset) + '</div><div class="l">Sunset</div></div>'
        + '</div></div>';

      // Sun path arc.
      html += '<div class="mini-section"><div class="mini-h"><span>Sun path · now</span></div>'
        + _buildSunArc(sky, 56)
        + '<div class="sky-labels" style="display:flex;justify-content:space-between;font-size:10px;color:#94a3b8;margin-top:2px;">'
        + '<span>' + _esc(sky.sunrise) + '</span><span>☀️ noon</span><span>' + _esc(sky.sunset) + '</span></div></div>';

      // Golden / blue hour + moon phase.
      html += '<div class="mini-section"><div class="mini-h"><span>Golden hour & moon</span></div>'
        + '<div class="sky-events" style="display:flex;flex-direction:column;gap:4px;">';
      if (sky.goldenHour) {
        html += '<div class="sky-ev" style="display:flex;justify-content:space-between;font-size:12px;color:#cbd5e1;"><span>🌇 Golden hour</span><span style="color:#f59e0b;font-weight:600;">' + _esc(sky.goldenHour) + '</span></div>';
      }
      if (sky.moonPhase) {
        html += '<div class="sky-ev" style="display:flex;justify-content:space-between;font-size:12px;color:#cbd5e1;"><span>🌙 Moon phase</span><span style="color:#a78bfa;font-weight:600;">' + _esc(sky.moonPhase) + '</span></div>';
      }
      html += '</div></div>';
    } else {
      // Different empty state depending on whether a home location exists.
      if (hasHomeLoc) {
        html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
          + '<div style="font-size:36px;margin-bottom:8px;opacity:.6">🌇</div>'
          + '<strong style="color:#f8fafc;display:block;margin-bottom:4px">Sun times unavailable</strong>'
          + 'Solar data hasn\'t been computed yet.<br>Open a trip or refresh to load sun times.</div>';
      } else {
        html += '<div style="padding:32px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
          + '<div style="font-size:36px;margin-bottom:8px;opacity:.6">🌇</div>'
          + '<strong style="color:#f8fafc;display:block;margin-bottom:4px">No location set</strong>'
          + 'Set your home location to see sunrise,<br>sunset, and daylight duration.</div>';
      }
    }

    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="skytime-panel-open-full">Open Full Timeline</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;padding:20px 20px 8px;gap:8px;flex-wrap:wrap;">'
      + '<h3 style="margin:0;color:#f8fafc;font-size:16px;">🌇 Skytime Line · <span style="color:#94a3b8;font-weight:600;">today</span></h3>'
      + '</div>';

    if (hasData) {
      // Larger sun-path arc.
      html += '<div style="padding:0 20px;">' + _buildSunArc(sky, 110)
        + '<div class="sky-labels" style="display:flex;justify-content:space-between;font-size:10px;color:#94a3b8;margin-top:2px;">'
        + '<span>' + _esc(sky.sunrise) + ' ↑</span><span>noon</span><span>' + _esc(sky.sunset) + ' ↓</span></div></div>';

      // Day-phase bar + legend.
      html += _buildPhaseBar(sky);
      html += '<div class="sky-legend" style="display:flex;gap:12px;flex-wrap:wrap;padding:6px 20px 4px;font-size:10px;color:#94a3b8;">'
        + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#1e293b;vertical-align:middle;"></span> Night</span>'
        + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#6366f1;vertical-align:middle;"></span> Twilight</span>'
        + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#f59e0b;vertical-align:middle;"></span> Golden hour</span>'
        + '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#38bdf8;vertical-align:middle;"></span> Daylight</span>'
        + '</div>';

      // All solar events table.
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
      html += '<div style="padding:12px 20px;color:#94a3b8;font-size:11px;line-height:1.6">';
      if (hasHomeLoc) {
        html += '<p>Solar data hasn\'t been computed for your location yet. '
          + 'Open a trip or refresh to load sun times, golden hour, and twilight data.</p>';
      } else {
        html += '<p>Set your home location to activate the live timeline with accurate dawn/dusk transitions, '
          + 'golden hour, and twilight phase data.</p>';
      }
      html += '</div>';
    }
    html += '</div>';

    return html;
  }

  /**
   * Build a proportional day-phase bar (night · twilight · golden · day)
   * from sunrise/sunset, mirroring the mockup's .sky-phase-bar.
   */
  function _buildPhaseBar(sky) {
    var riseH = _parseTimeToHours(sky.sunrise);
    var setH = _parseTimeToHours(sky.sunset);
    if (isNaN(riseH) || isNaN(setH)) return '';
    // Twilight/golden windows ~ 45 min either side of sunrise/sunset.
    var tw = 0.75; // hours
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
    return '<div class="sky-phase-bar" title="Night · twilight · golden · day" style="display:flex;height:14px;border-radius:7px;overflow:hidden;margin:12px 20px 2px;">'
      + seg(nightBefore, '#1e293b')
      + seg(twAM, '#6366f1')
      + seg(goldenAM, '#f59e0b')
      + seg(day, '#38bdf8')
      + seg(goldenPM, '#f59e0b')
      + seg(twPM, '#6366f1')
      + seg(nightAfter, '#1e293b')
      + '</div>';
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
    var cta = slotEl.querySelector('#skytime-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          // Reveal this panel's own .sheet-full-only content via the shell's
          // fullscreen toggle (same class InspectorSlot's
          // [data-sheet-fullscreen] button sets). No cross-navigation.
          var wrapper = slotEl.closest
            ? slotEl.closest('.rail-sheet-wrapper')
            : null;
          if (wrapper) { wrapper.classList.add('fullscreen'); }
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
