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

  function _condensedHtml(props) {
    var home = _readHome();
    var hasLocation = home.lat !== null;
    var locLabel = _esc(home.name || 'Home Location');
    var latStr = home.lat !== null ? home.lat.toFixed(4) : '—';
    var lonStr = home.lon !== null ? home.lon.toFixed(4) : '—';

    return '<div style="font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="padding:18px 20px 6px;display:flex;align-items:center;gap:10px;">'
      + '<span style="width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;'
      + 'background:rgba(6,182,212,0.14);border:1px solid rgba(6,182,212,0.25);font-size:16px;">📍</span>'
      + '<div>'
      + '<div style="font-size:14px;font-weight:700;color:var(--text-primary,#f8fafc);line-height:1.2;">Set Location</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:1px;">Home base configuration</div>'
      + '</div></div>'

      + (hasLocation
        ? '<div style="padding:10px 20px;">'
          + '<div style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;'
          + 'background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.28);color:var(--success, #10b981);font-size:11px;font-weight:700;">'
          + '<span style="width:6px;height:6px;border-radius:50%;background:var(--success, #10b981);box-shadow:0 0 8px rgba(16,185,129,0.6);display:inline-block;"></span>'
          + 'Location active</div>'
          + '<div style="margin-top:10px;padding:12px;border-radius:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);">'
          + '<div style="font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);margin-bottom:4px;">' + locLabel + '</div>'
          + '<div style="font-size:12px;color:var(--text-secondary,#94a3b8);font-family:\'Outfit\',monospace;letter-spacing:0.02em;">'
          + latStr + ', ' + lonStr + '</div>'
          + '</div></div>'
        : '<div style="padding:20px;text-align:center;">'
          + '<div style="width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;'
          + 'background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);font-size:20px;margin:0 auto 10px;opacity:0.7;">📍</div>'
          + '<div style="font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);margin-bottom:4px;">No home location set</div>'
          + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;">Set your home base to unlock sunrise/sunset, weather forecasts, and nearby trailheads.</div>'
          + '</div>'
      )

      + '<div style="padding:14px 20px 18px;">'
      + '<button type="button" id="update-location-btn" style="'
      + 'width:100%;padding:11px;border-radius:10px;border:1px solid rgba(6,182,212,0.32);'
      + 'background:linear-gradient(135deg,rgba(6,182,212,0.14),rgba(6,182,212,0.06));'
      + 'color:var(--accent, #06b6d4);font-size:12px;font-weight:700;cursor:pointer;'
      + 'font-family:\'Inter\',sans-serif;transition:all 0.2s ease;'
      + 'box-shadow:0 0 0 0 rgba(6,182,212,0);" '
      + 'onmouseenter="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.22),rgba(6,182,212,0.1))\';this.style.transform=\'translateY(-1px)\'" '
      + 'onmouseleave="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.14),rgba(6,182,212,0.06))\';this.style.transform=\'translateY(0)\'"'
      + '>' + (hasLocation ? 'Change Location' : 'Set Location') + '</button>'
      + '</div>'

      + '</div>';
  }

  function _fullHtml(props) {
    var home = _readHome();
    var hasLocation = home.lat !== null;
    var locLabel = _esc(home.name || 'Home Location');
    var latStr = home.lat !== null ? home.lat.toFixed(6) : '—';
    var lonStr = home.lon !== null ? home.lon.toFixed(6) : '—';

    return '<div style="font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="padding:24px 24px 8px;display:flex;align-items:center;gap:12px;">'
      + '<span style="width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;'
      + 'background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(6,182,212,0.08));border:1px solid rgba(6,182,212,0.3);font-size:20px;">📍</span>'
      + '<div>'
      + '<div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.2;">Set Location</div>'
      + '<div style="font-size:12px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Full home base configuration</div>'
      + '</div></div>'

      + (hasLocation
        ? '<div style="padding:16px 24px;">'
          + '<div style="padding:18px;border-radius:14px;background:linear-gradient(135deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01));'
          + 'border:1px solid rgba(255,255,255,0.08);box-shadow:0 8px 24px rgba(0,0,0,0.2);">'
          + '<div style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);margin-bottom:14px;display:flex;align-items:center;gap:8px;">'
          + '<span style="font-size:22px;">📍</span>' + locLabel + '</div>'
          + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">'
          + '<div style="padding:12px;border-radius:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);">'
          + '<div style="font-size:10px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">Latitude</div>'
          + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',monospace;letter-spacing:0.02em;">' + latStr + '</div></div>'
          + '<div style="padding:12px;border-radius:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.05);">'
          + '<div style="font-size:10px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">Longitude</div>'
          + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',monospace;letter-spacing:0.02em;">' + lonStr + '</div></div>'
          + '</div></div></div>'
          + '<div style="padding:4px 24px 16px;">'
          + '<p style="font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.6;margin:0 0 8px;">Your home location powers sunrise/sunset calculations, weather widgets, lunar phase tracking, and celestial event forecasts.</p>'
          + '<p style="font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.6;margin:0;">Click <strong style="color:var(--text-primary,#f8fafc);">Change Location</strong> to update, or use the map to set precise coordinates via the location badge on the dashboard.</p>'
          + '</div>'
        : '<div style="padding:20px 24px;">'
          + '<div style="padding:18px;border-radius:14px;background:linear-gradient(135deg,rgba(255,255,255,0.03),rgba(255,255,255,0.01));'
          + 'border:1px dashed rgba(255,255,255,0.1);text-align:center;">'
          + '<div style="width:48px;height:48px;border-radius:14px;display:flex;align-items:center;justify-content:center;'
          + 'background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-size:24px;margin:0 auto 12px;">📍</div>'
          + '<div style="font-size:14px;font-weight:700;color:var(--text-primary,#f8fafc);margin-bottom:6px;">No home location set</div>'
          + '<div style="font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.6;max-width:280px;margin:0 auto;">Set your home base to activate sunrise/sunset calculations, local weather, lunar phase tracking, and nearby trailhead discovery.</div>'
          + '</div></div>'
          + '<div style="padding:4px 24px 16px;">'
          + '<p style="font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.6;margin:0 0 8px;">Use the location badge on the dashboard, the map rail tab, or the button below to configure your home base.</p>'
          + '</div>'
      )

      + '<div style="padding:0 24px 24px;">'
      + '<button type="button" id="update-location-btn" style="'
      + 'width:100%;padding:13px;border-radius:12px;border:1px solid rgba(6,182,212,0.35);'
      + 'background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(6,182,212,0.06));'
      + 'color:var(--accent, #06b6d4);font-size:13px;font-weight:700;cursor:pointer;'
      + 'font-family:\'Inter\',sans-serif;transition:all 0.25s ease;'
      + 'box-shadow:0 4px 12px rgba(6,182,212,0.1);" '
      + 'onmouseenter="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.28),rgba(6,182,212,0.12))\';this.style.transform=\'translateY(-2px)\';this.style.boxShadow=\'0 8px 20px rgba(6,182,212,0.18)\'" '
      + 'onmouseleave="this.style.background=\'linear-gradient(135deg,rgba(6,182,212,0.18),rgba(6,182,212,0.06))\';this.style.transform=\'translateY(0)\';this.style.boxShadow=\'0 4px 12px rgba(6,182,212,0.1)\'"'
      + '>' + (hasLocation ? 'Change Location' : 'Set Location') + '</button>'
      + '</div>'

      + '</div>';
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
    var isFull = slotEl.classList.contains('sheet-full-only') ||
                 (slotEl.parentNode && slotEl.parentNode.classList.contains('sheet-full-only'));
    slotEl.innerHTML = isFull ? _fullHtml(props) : _condensedHtml(props);

    var cta = slotEl.querySelector('#update-location-btn');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          if (typeof window.globalRequestHomeLocation === 'function') {
            window.globalRequestHomeLocation();
            return;
          }
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('map');
          }
        } catch (err) { console.warn('[SetLocationPanel] open-full click threw:', err); }
      });
    }
  }

  var SetLocationPanel = {
    mount: mount,
    unmount: function() { _locationUnsub(); },
    refresh: mount,
    getContent: function(props) { return _readHome().lat !== null ? _fullHtml(props) : _fullHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.SetLocationPanel = SetLocationPanel;
  }
})();
