/**
 * DashboardMapWidget.mjs — dashboard interactive map preview widget.
 * ==================================================================
 * Restored from the original MapWidget.mjs after the OverviewMap rename.
 * Shows current location coordinates, elevation telemetry,
 * layer selection chips, and a quick link to open the full Map inspector.
 *
 * Mount contract:
 *   window.mountDashboardMapWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountDashboardMapWidget(slotEl)     → clears slot
 *   window.refreshDashboardMapWidget(slotEl)      → re-mounts with new data
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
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

    return '<div class="widget map-widget" role="region" aria-labelledby="dashboard-map-widget-title">'

      // Header
      + '<div class="w-h">'
      +   '<span class="w-emoji" aria-hidden="true">\uD83D\uDDFA\uFE0F</span>'
      +   '<span class="w-title" id="dashboard-map-widget-title">Interactive Map Canvas</span>'
      +   '<span class="w-meta" data-bind="dashboard-map-coords">' + _esc(lat.toFixed(2) + '\u00B0, ' + lon.toFixed(2) + '\u00B0') + '</span>'
      + '</div>'

      // Location preview banner
      + '<div class="map-location-banner">'
      +   '<div class="map-location-body">'
      +     '<div class="map-location-label">Active Location</div>'
      +     '<div class="map-location-name">' + _esc(name) + '</div>'
      +   '</div>'
      +   '<button type="button" id="dashboard-map-open-btn" class="map-location-cta">Explore Map \u2A46</button>'
      + '</div>'

      // Layer Filter Chips
      + '<div class="map-chip-row">'
      +   '<span class="map-chip on">\uD83D\uDDFA\uFE0F Topo</span>'
      +   '<span class="map-chip">\uD83D\uDEF0\uFE0F Satellite</span>'
      +   '<span class="map-chip">\u26F0\uFE0F Terrain</span>'
      +   '<span class="map-chip">\uD83C\uDF0C Dark Sky</span>'
      + '</div>'

      // Mini Telemetry Stats
      + '<div class="map-telemetry-grid">'
      +   '<div class="map-telemetry-cell">'
      +     '<div class="map-tel-k">Lat</div>'
      +     '<div class="map-tel-v">' + lat.toFixed(2) + '\u00B0</div>'
      +   '</div>'
      +   '<div class="map-telemetry-cell">'
      +     '<div class="map-tel-k">Lon</div>'
      +     '<div class="map-tel-v" style="color:var(--accent,#06b6d4);">' + lon.toFixed(2) + '\u00B0</div>'
      +   '</div>'
      +   '<div class="map-telemetry-cell">'
      +     '<div class="map-tel-k">Elevation</div>'
      +     '<div class="map-tel-v" style="color:#10b981;">627m</div>'
      +   '</div>'
      + '</div>'

      + '</div>';
  }

  function mountDashboardMapWidget(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildWidgetHtml(props);

    var openBtn = slotEl.querySelector('#dashboard-map-open-btn');
    if (openBtn) {
      openBtn.addEventListener('click', function () {
        if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('map');
        }
      });
    }
  }

  function unmountDashboardMapWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshDashboardMapWidget(slotEl, props) {
    mountDashboardMapWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountDashboardMapWidget = mountDashboardMapWidget;
    window.unmountDashboardMapWidget = unmountDashboardMapWidget;
    window.refreshDashboardMapWidget = refreshDashboardMapWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('DashboardMap', {
        mount: mountDashboardMapWidget,
        unmount: unmountDashboardMapWidget,
        refresh: refreshDashboardMapWidget
      });
    }
  }
})();
