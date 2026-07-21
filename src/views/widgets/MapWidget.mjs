/**
 * MapWidget.mjs — dashboard interactive map preview widget.
 * =========================================================================
 *
 * Single Responsibility: render an interactive map preview card on the
 * dashboard with current location coordinates, elevation telemetry,
 * layer selection chips, and a quick link to open the full Map inspector.
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountMapWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountMapWidget(slotEl)        → clears slot
 *   window.refreshMapWidget(slotEl, data)  → re-mounts with new data
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _readHomeCoords() {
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
    return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
  }

  function _buildWidgetHtml(props) {
    var home = _readHomeCoords();
    var lat = home.lat;
    var lon = home.lon;
    var name = home.name;

    return '<div class="widget map-widget" role="region" aria-labelledby="map-widget-title" '
      + 'style="background:var(--glass, rgba(15,23,42,0.65));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));'
      + 'border-radius:16px;padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);box-shadow:0 8px 32px rgba(0,0,0,0.3);">'
      
      // Header
      + '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;gap:8px;">'
      +   '<div style="display:flex;align-items:center;gap:8px;min-width:0;">'
      +     '<span class="w-emoji" aria-hidden="true" style="font-size:20px;flex-shrink:0;">🗺️</span>'
      +     '<span class="w-title" id="map-widget-title" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:15px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Interactive Map Canvas</span>'
      +   '</div>'
      +   '<span class="w-meta" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);padding:3px 9px;border-radius:999px;flex-shrink:0;">'
      +     _esc(lat.toFixed(2) + '°, ' + lon.toFixed(2) + '°') + '</span>'
      + '</div>'

      // Location preview banner
      + '<div style="background:linear-gradient(135deg, rgba(6,182,212,0.12) 0%, rgba(59,130,246,0.08) 100%);border:1px solid rgba(6,182,212,0.2);border-radius:12px;padding:12px 14px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;">'
      +   '<div style="min-width:0;flex:1;">'
      +     '<div style="font-size:11px;font-weight:700;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:2px;">Active Location</div>'
      +     '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(name) + '</div>'
      +   '</div>'
      +   '<button type="button" id="map-widget-open-btn" style="background:var(--accent,#06b6d4);color:#0b0f19;border:none;padding:7px 14px;border-radius:8px;font-weight:800;font-size:11px;cursor:pointer;transition:all 0.15s;font-family:\'Outfit\',sans-serif;white-space:nowrap;box-shadow:0 2px 8px rgba(6,182,212,0.3);">'
      +     'Explore Map ⛶</button>'
      + '</div>'

      // Layer Filter Chips
      + '<div style="display:flex;gap:6px;margin-bottom:12px;overflow-x:auto;padding-bottom:2px;">'
      +   '<span class="map-chip on" style="font-size:10.5px;font-weight:700;padding:4px 10px;border-radius:20px;background:rgba(6,182,212,0.2);color:var(--accent,#06b6d4);border:1px solid rgba(6,182,212,0.3);cursor:pointer;">🗺️ Topo</span>'
      +   '<span class="map-chip" style="font-size:10.5px;font-weight:600;padding:4px 10px;border-radius:20px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.06);cursor:pointer;">🛰️ Satellite</span>'
      +   '<span class="map-chip" style="font-size:10.5px;font-weight:600;padding:4px 10px;border-radius:20px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.06);cursor:pointer;">⛰️ Terrain</span>'
      +   '<span class="map-chip" style="font-size:10.5px;font-weight:600;padding:4px 10px;border-radius:20px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.06);cursor:pointer;">🌌 Dark Sky</span>'
      + '</div>'

      // Mini Telemetry Stats
      + '<div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;">'
      +   '<div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;padding:8px;text-align:center;">'
      +     '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Lat</div>'
      +     '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + lat.toFixed(2) + '°</div>'
      +   '</div>'
      +   '<div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;padding:8px;text-align:center;">'
      +     '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Lon</div>'
      +     '<div style="font-size:12px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + lon.toFixed(2) + '°</div>'
      +   '</div>'
      +   '<div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;padding:8px;text-align:center;">'
      +     '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Elevation</div>'
      +     '<div style="font-size:12px;font-weight:800;color:#10b981;font-family:\'Outfit\',sans-serif;">627m</div>'
      +   '</div>'
      + '</div>'

      + '</div>';
  }

  function mountMapWidget(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildWidgetHtml(props);

    var openBtn = slotEl.querySelector('#map-widget-open-btn');
    if (openBtn) {
      openBtn.addEventListener('click', function () {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('map');
        }
      });
    }
  }

  function unmountMapWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshMapWidget(slotEl, props) {
    mountMapWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountMapWidget = mountMapWidget;
    window.unmountMapWidget = unmountMapWidget;
    window.refreshMapWidget = refreshMapWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Map', {
        mount: mountMapWidget,
        unmount: unmountMapWidget,
        refresh: refreshMapWidget
      });
    }
  }
})();
