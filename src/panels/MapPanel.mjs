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

    // ── Condensed view ──
    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">'
      + '<div style="padding:18px 20px 10px;">'
      + '<div style="font-size:24px;margin-bottom:6px">🗺️</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Interactive Map</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">Topographic terrain, waypoints & GPX routes</div>'
      + '</div>';

    // Mini Stats
    html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + lat.toFixed(2) + '°</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Latitude</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + lon.toFixed(2) + '°</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Longitude</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#10b981;font-family:\'Outfit\',sans-serif;">627m</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Elevation</div></div>'
      + '</div></div>';

    // Home Location card
    html += '<div style="padding:0 20px 10px;">'
      + '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:12px;display:flex;align-items:center;gap:12px;">'
      + '<div style="width:36px;height:36px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:18px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);">📍</div>'
      + '<div style="flex:1;min-width:0;">'
      + '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _escM(name) + '</div>'
      + '<div style="font-size:11px;color:var(--accent,#06b6d4);margin-top:2px;">' + lat.toFixed(4) + ', ' + lon.toFixed(4) + '</div>'
      + '</div>'
      + '</div></div>';

    html += '<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 40px);margin:14px 20px;'
      + 'padding:12px;border:1px solid rgba(6,182,212,0.3);border-radius:var(--radius-sm,8px);background:rgba(6,182,212,0.08);'
      + 'color:var(--accent,#06b6d4);font-size:13px;font-weight:700;cursor:pointer;transition:all 0.15s;" '
      + 'id="map-panel-open-full"><span style="font-size:15px">⛶</span> Open Fullscreen Map Canvas</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only" style="display:flex;flex-direction:column;height:100%;min-height:550px;font-family:\'Inter\',sans-serif;">'
      + '<div style="padding:16px 20px 10px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));flex-shrink:0;">'
      + '<div>'
      + '<div style="font-family:\'Outfit\',sans-serif;font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc)">🗺️ Interactive Map Canvas</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' + _escM(name) + ' (' + lat.toFixed(4) + ', ' + lon.toFixed(4) + ')</div>'
      + '</div>'
      + '<div style="display:flex;gap:6px;">'
      + '<button type="button" class="btn" id="map-panel-locate-btn" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:700;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;">📍 Locate Me</button>'
      + '</div>'
      + '</div>'
      + '<div id="map-inline-container" style="flex:1;width:100%;min-height:480px;position:relative;background:#090a0f;"></div>'
      + '</div>';

    return html;
  }

  function mapPanelMount(slotEl, props) {
    if (!slotEl) return;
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

    if (typeof window !== 'undefined' && typeof window.globalOpenMapView === 'function') {
      try {
        window.globalOpenMapView(lat, lon, name);
      } catch (_) {}
    }
  }

  function mapPanelUnmount() {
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
