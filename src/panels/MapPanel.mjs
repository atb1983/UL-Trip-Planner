/**
 * MapPanel — P5.2 / P.1 PR-N — inspector-slot adapter for the Map panel.
 * =======================================================================
 * Visual pass following Widget Panel & UIKit design tokens:
 *   - Outfit headings (font-weight: 800) & Inter body text
 *   - Glassmorphic location summary cards with mini telemetry stats
 *   - Map Layer filter chips (Topo 🗺️, Satellite 🛰️, Terrain ⛰️, Dark Sky 🌌)
 *   - Embedded Leaflet map container (#map-inline-container)
 *   - Geolocation & marker drop tools
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 */

var MAP_PANEL_ID = 'map';

(function () {
  'use strict';

  function _escM(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _mapPanelReadHome(props) {
    if (props && typeof props.lat === 'number' && typeof props.lon === 'number') {
      return { lat: props.lat, lon: props.lon, name: props.name || '' };
    }
    if (typeof window === 'undefined' || !window.localStorage) return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          var name = '';
          try { name = String(window.localStorage.getItem('user_location_name') || ''); } catch (_) {}
          return { lat: coord.lat, lon: coord.lon, name: name || 'Ciudad Real, ES' };
        }
      }
    } catch (_) {}
    try {
      var locRaw = window.localStorage.getItem('td_home_location');
      if (locRaw) {
        var loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number') {
          return { lat: loc.lat, lon: loc.lon, name: loc.city || loc.name || 'Ciudad Real, ES' };
        }
      }
    } catch (_) {}
    return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
  }

  function _buildBodyHtml(props) {
    var home = _mapPanelReadHome(props);
    var lat = home.lat != null ? home.lat : 38.9839;
    var lon = home.lon != null ? home.lon : -3.9306;
    var name = home.name || 'Ciudad Real, ES';

    // ── Condensed view (Right Inspector Panel) ──
    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;padding:12px;">'
      + '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:12px;padding:12px 14px;margin-bottom:12px;display:flex;align-items:center;gap:10px;">'
      + '<div style="width:36px;height:36px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:18px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);flex-shrink:0;">📍</div>'
      + '<div style="flex:1;min-width:0;">'
      + '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escM(name) + '</div>'
      + '<div style="font-size:11px;color:var(--accent,#06b6d4);margin-top:2px;font-weight:600;">' + lat.toFixed(4) + '°, ' + lon.toFixed(4) + '° · 627m</div>'
      + '</div>'
      + '</div>'

      // Layer Filter Chips
      + '<div style="margin-bottom:12px;">'
      + '<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;">'
      + '<span class="map-chip on" style="font-size:10.5px;font-weight:700;padding:5px 10px;border-radius:20px;background:rgba(6,182,212,0.2);color:var(--accent,#06b6d4);border:1px solid rgba(6,182,212,0.35);cursor:pointer;white-space:nowrap;">🗺️ Topo</span>'
      + '<span class="map-chip" style="font-size:10.5px;font-weight:600;padding:5px 10px;border-radius:20px;background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.08);cursor:pointer;white-space:nowrap;">🛰️ Satellite</span>'
      + '<span class="map-chip" style="font-size:10.5px;font-weight:600;padding:5px 10px;border-radius:20px;background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.08);cursor:pointer;white-space:nowrap;">⛰️ Terrain</span>'
      + '</div>'
      + '</div>'

      + '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:100%;'
      + 'padding:11px;border:1px solid rgba(6,182,212,0.4);border-radius:10px;background:linear-gradient(135deg, rgba(6,182,212,0.15), rgba(59,130,246,0.1));'
      + 'color:var(--accent,#06b6d4);font-size:12px;font-weight:800;cursor:pointer;transition:all 0.15s;font-family:\'Outfit\',sans-serif;" '
      + 'id="map-panel-open-full">Open Full Canvas ⛶</button>'
      + '</div>'

      // ── Full-only view ──
      + '<div class="sheet-full-only" style="display:flex;flex-direction:column;height:100%;min-height:500px;font-family:\'Inter\',sans-serif;">'
      + '<div style="padding:12px 18px;display:flex;align-items:center;justify-content:space-between;background:rgba(15,23,42,0.85);border-bottom:1px solid rgba(255,255,255,0.08);flex-shrink:0;">'
      + '<div style="display:flex;align-items:center;gap:10px;min-width:0;">'
      + '<span style="font-size:16px;">📍</span>'
      + '<div style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _escM(name) + ' (' + lat.toFixed(4) + ', ' + lon.toFixed(4) + ')</div>'
      + '</div>'
      + '<button type="button" class="btn" id="map-panel-locate-btn" style="padding:6px 12px;border-radius:8px;font-size:11px;font-weight:700;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;font-family:\'Outfit\',sans-serif;">📍 Locate Me</button>'
      + '</div>'
      + '<div id="map-inline-container" style="flex:1;width:100%;min-height:450px;position:relative;background:#090a0f;"></div>'
      + '</div>';

    return html;
  }

  var _locationUnsub = function() {};
  function mapPanelMount(slotEl, props) {
    if (!slotEl) return;
    _locationUnsub();
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _locationUnsub = window.globalLocationStore.onChange(function() {
        if (slotEl && slotEl.parentNode) mapPanelMount(slotEl, props);
      });
    }
    var home = _mapPanelReadHome(props);
    var lat = home.lat != null ? home.lat : 38.9839;
    var lon = home.lon != null ? home.lon : -3.9306;
    var name = home.name || 'Ciudad Real, ES';

    slotEl.innerHTML = _buildBodyHtml(props);

    var cta = slotEl.querySelector('#map-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
        try {
          if (typeof window.globalOpenMapView === 'function') {
            window.globalOpenMapView(lat, lon, name);
          }
        } catch (_) {}
      });
    }

    var locateBtn = slotEl.querySelector('#map-panel-locate-btn');
    if (locateBtn) {
      locateBtn.addEventListener('click', function () {
        if (window.MapService && typeof window.MapService.locateUser === 'function') {
          window.MapService.locateUser();
        } else if (typeof window.globalOpenMapView === 'function') {
          window.globalOpenMapView(lat, lon, name);
        }
      });
    }

    // Only auto-initialize map if the inspector is already in fullscreen mode
    var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper && wrapper.classList.contains('fullscreen')) {
      if (typeof window !== 'undefined' && typeof window.globalOpenMapView === 'function') {
        try {
          window.globalOpenMapView(lat, lon, name);
        } catch (_) {}
      }
    }
  }

  function mapPanelUnmount() {
    _locationUnsub();
    if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
      try { window.MapService.close(); } catch (_) {}
    }
  }

  function mapPanelRefresh(slotEl, props) { mapPanelMount(slotEl, props); }

  var MapPanel = {
    mount: mapPanelMount,
    unmount: mapPanelUnmount,
    refresh: mapPanelRefresh,
    getContent: function (props) { return _buildBodyHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.MapPanel = MapPanel;
  }
})();
