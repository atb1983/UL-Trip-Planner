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
      + '<div style="font-size:22px;margin-bottom:6px">📍</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Set Location</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Configure your home base location</div></div>';

    if (hasLocation) {
      // Status chip
      var statusColor = '#10b981';
      var statusLabel = 'Location set';
      html += '<div style="padding:8px 20px">'
        + '<span style="display:inline-flex;align-items:center;gap:5px;background:rgba(16,185,129,.10);border:1px solid rgba(16,185,129,.25);'
        + 'color:' + statusColor + ';padding:4px 10px;border-radius:999px;font-size:10px;font-weight:700">'
        + '<span style="width:5px;height:5px;border-radius:50%;background:' + statusColor + ';box-shadow:0 0 6px rgba(16,185,129,.5);display:inline-block"></span>'
        + _esc(statusLabel)
        + '</span></div>';

      // Location name + coords
      html += '<div style="padding:10px 20px;border-bottom:1px solid rgba(255,255,255,.06)">'
        + '<div style="font-size:13px;font-weight:700;color:#f8fafc">' + _esc(home.name || 'Home Location') + '</div>'
        + '<div style="font-size:11px;color:#94a3b8;margin-top:3px;font-family:monospace">'
        + home.lat.toFixed(4) + ', ' + (home.lon != null ? home.lon.toFixed(4) : '—')
        + '</div></div>';

      // Elevation placeholder
      html += '<div style="padding:6px 20px;display:flex;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:11px;color:#64748b">Elevation</span>'
        + '<span style="font-size:11px;color:#94a3b8">Set on map for precise altitude</span></div>';
    } else {
      html += '<div style="padding:28px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
        + '<div style="font-size:36px;margin-bottom:8px;opacity:.6">📍</div>'
        + '<strong style="color:#f8fafc;display:block;margin-bottom:4px">No home location set</strong>'
        + 'Set your home base to unlock sunrise/sunset,<br>weather forecasts, and nearby trailheads.</div>';
    }

    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="set-location-open-full">' + (hasLocation ? 'Change Location' : 'Set Location') + '</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">📍</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Set Location</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Full location configuration — expanded mode</div></div>';

    if (hasLocation) {
      html += '<div style="padding:12px 20px">'
        + '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:10px;padding:14px">'
        + '<div style="font-size:16px;font-weight:800;color:#f8fafc;margin-bottom:8px">📍 ' + _esc(home.name || 'Home Location') + '</div>'
        + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">'
        + '<div><span style="font-size:10px;color:#64748b;display:block">Latitude</span><span style="font-size:14px;font-weight:700;color:#f8fafc;font-family:monospace">' + home.lat.toFixed(6) + '</span></div>'
        + '<div><span style="font-size:10px;color:#64748b;display:block">Longitude</span><span style="font-size:14px;font-weight:700;color:#f8fafc;font-family:monospace">' + (home.lon != null ? home.lon.toFixed(6) : '—') + '</span></div>'
        + '</div></div></div>';

      html += '<div style="padding:8px 20px;color:#94a3b8;font-size:11px;line-height:1.6">'
        + '<p>Your home location powers sunrise/sunset calculations, weather widgets, '
        + 'lunar phase tracking, and celestial event forecasts.</p>'
        + '<p style="margin-top:6px">Click "Change Location" to update, or use the map to set precise coordinates via the location badge on the dashboard.</p>'
        + '</div>';
    } else {
      html += '<div style="padding:12px 20px;color:#94a3b8;font-size:11px;line-height:1.6">'
        + '<p>Set your home location to activate sunrise/sunset calculations, local weather, '
        + 'lunar phase tracking, and nearby trailhead discovery.</p>'
        + '<p style="margin-top:6px">Use the location badge on the dashboard, the map rail tab, or the "Set Location" button to configure your home base.</p>'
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
