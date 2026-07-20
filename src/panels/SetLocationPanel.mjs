/**
 * SetLocationPanel — PR-P.3 — inspector-slot adapter for Set Location.
 * ======================================================================
 *
 * Renders home base location configuration into the inspector slot.
 * Reads canonical Phase 104 PR-N localStorage keys
 * (`user_location_coords` + `user_location_name`) with legacy
 * `td_home_location` fallback — same pattern as MapPanel + ChromeMounts.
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
   * Read home location from canonical localStorage keys.
   * Mirrors ChromeMounts._resolveHomeCoords() + MapPanel._mapPanelReadHome().
   */
  function _readHome() {
    var out = { lat: null, lon: null, name: '' };
    if (typeof window === 'undefined' || !window.localStorage) return out;
    // Canonical keys first (Phase 104 PR-N contract).
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          out.lat = coord.lat; out.lon = coord.lon;
        }
      }
      var nameRaw = window.localStorage.getItem('user_location_name');
      if (nameRaw) out.name = String(nameRaw);
      if (out.lat !== null && out.name) return out;
    } catch (_) { /* fall through */ }
    // Legacy fallback
    if (out.lat === null) {
      try {
        var locRaw = window.localStorage.getItem('td_home_location');
        if (locRaw) {
          var loc = JSON.parse(locRaw);
          if (loc && typeof loc.lat === 'number') {
            out.lat = loc.lat; out.lon = loc.lon || null;
            if (!out.name) out.name = loc.city || loc.name || '';
          }
        }
      } catch (_) { /* swallow */ }
    }
    return out;
  }

  function _buildHtml(props) {
    var home = _readHome();
    var hasLocation = home.lat !== null;

    // ── Condensed view ──
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div class="text-22 mb-6">📍</div>'
      + '<div class="text-14 font-800 text-primary">Set Location</div>'
      + '<div class="text-11 text-secondary mt-2">Configure your home base location</div></div>';

    if (hasLocation) {
      // Status chip
      var statusColor = '#10b981';
      var statusLabel = 'Location set';
      html += '<div style="padding:8px 20px">'
        + '<span class="inline-flex-row-gap-xs radius-full" style="background:rgba(16,185,129,.10);border:1px solid rgba(16,185,129,.25);'
        + 'color:' + statusColor + ';padding:4px 10px;font-size:10px;font-weight:700">'
        + '<span style="width:5px;height:5px;border-radius:50%;background:' + statusColor + ';box-shadow:0 0 6px rgba(16,185,129,.5);display:inline-block"></span>'
        + _esc(statusLabel)
        + '</span></div>';

      // Location name + coords
      html += '<div style="padding:10px 20px;border-bottom:1px solid rgba(255,255,255,.06)">'
        + '<div class="text-13 font-700 text-primary">' + _esc(home.name || 'Home Location') + '</div>'
        + '<div class="text-11 text-secondary mt-3 font-mono">'
        + home.lat.toFixed(4) + ', ' + (home.lon != null ? home.lon.toFixed(4) : '—')
        + '</div></div>';

      // Elevation placeholder
      html += '<div style="padding:6px 20px;display:flex;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span class="text-11 text-tertiary">Elevation</span>'
        + '<span class="text-11 text-secondary">Set on map for precise altitude</span></div>';
    } else {
      html += '<div class="text-center text-secondary text-12 line-16" style="padding:28px 20px">'
        + '<div class="text-22 mb-8 op-6">📍</div>'
        + '<strong class="block text-primary mb-4">No home location set</strong>'
        + 'Set your home base to unlock sunrise/sunset,<br>weather forecasts, and nearby trailheads.</div>';
    }

    html += '<button type="button" class="block cursor-pointer text-center font-700 text-12" style="width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4" '
      + 'id="set-location-open-full">' + (hasLocation ? 'Change Location' : 'Set Location') + '</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div class="text-22 mb-6">📍</div>'
      + '<div class="text-14 font-800 text-primary">Set Location</div>'
      + '<div class="text-11 text-secondary mt-2">Full location configuration — expanded mode</div></div>';

    if (hasLocation) {
      html += '<div style="padding:12px 20px">'
        + '<div class="radius-10" style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);padding:14px">'
        + '<div class="text-16 font-800 text-primary mb-8">📍 ' + _esc(home.name || 'Home Location') + '</div>'
        + '<div class="grid-2 gap-md">'
        + '<div><span class="text-10 text-tertiary block">Latitude</span><span class="text-14 font-700 text-primary font-mono">' + home.lat.toFixed(6) + '</span></div>'
        + '<div><span class="text-10 text-tertiary block">Longitude</span><span class="text-14 font-700 text-primary font-mono">' + (home.lon != null ? home.lon.toFixed(6) : '—') + '</span></div>'
        + '</div></div></div>';

      html += '<div class="text-secondary text-11 line-16" style="padding:8px 20px">'
        + '<p>Your home location powers sunrise/sunset calculations, weather widgets, '
        + 'lunar phase tracking, and celestial event forecasts.</p>'
        + '<p class="mt-6">Click "Change Location" to update, or use the map to set precise coordinates via the location badge on the dashboard.</p>'
        + '</div>';
    } else {
      html += '<div class="text-secondary text-11 line-16" style="padding:12px 20px">'
        + '<p>Set your home location to activate sunrise/sunset calculations, local weather, '
        + 'lunar phase tracking, and nearby trailhead discovery.</p>'
        + '<p class="mt-6">Use the location badge on the dashboard, the map rail tab, or the "Set Location" button to configure your home base.</p>'
        + '</div>';
    }
    html += '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);
    // CTA wire-up — triggers the same location-setting flow as the
    // dashboard location badge click (Phase 104 PR-N geolocation prompt).
    var cta = slotEl.querySelector('#set-location-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          // Try the canonical geolocation handler first
          if (typeof window.globalRequestHomeLocation === 'function') {
            window.globalRequestHomeLocation();
            return;
          }
          // Fallback: open map panel to set location
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('map');
          }
        } catch (err) { console.warn('[SetLocationPanel] open-full click threw:', err); }
      });
    }
  }

  var SetLocationPanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SetLocationPanel = SetLocationPanel;
  }
})();
