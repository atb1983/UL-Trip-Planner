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

    return '<div class="widget map-widget" role="region" aria-labelledby="map-widget-title">'

      // Header (standardized .w-h / .w-emoji / .w-title / .w-meta pattern —
      // CSS lives in DashboardView.html so no inline styles needed here)
      + '<div class="w-h">'
      +   '<span class="w-emoji" aria-hidden="true">🗺️</span>'
      +   '<span class="w-title" id="map-widget-title">Interactive Map Canvas</span>'
      +   '<span class="w-meta" data-bind="map-coords">' + _esc(lat.toFixed(2) + '°, ' + lon.toFixed(2) + '°') + '</span>'
      + '</div>'

      // Location preview banner — uses .map-location-* classes from
      // DashboardView.html. The CTA button stays fixed-width so it
      // never wraps; the name truncates with ellipsis.
      + '<div class="map-location-banner">'
      +   '<div class="map-location-body">'
      +     '<div class="map-location-label">Active Location</div>'
      +     '<div class="map-location-name">' + _esc(name) + '</div>'
      +   '</div>'
      +   '<button type="button" id="map-widget-open-btn" class="map-location-cta">Explore Map ⛶</button>'
      + '</div>'

      // Layer Filter Chips — .map-chip-row + .map-chip classes.
      // Each chip is flex-shrink:0 so they scroll horizontally
      // on narrow cards rather than wrapping.
      + '<div class="map-chip-row">'
      +   '<span class="map-chip on">🗺️ Topo</span>'
      +   '<span class="map-chip">🛰️ Satellite</span>'
      +   '<span class="map-chip">⛰️ Terrain</span>'
      +   '<span class="map-chip">🌌 Dark Sky</span>'
      + '</div>'

      // Mini Telemetry Stats — .map-telemetry-grid + .map-telemetry-cell
      // for a clean 3-column stats card. The Elevation value uses
      // .map-tel-v with a custom green tint via inline style (unique to
      // elevation, not worth a dedicated class).
      + '<div class="map-telemetry-grid">'
      +   '<div class="map-telemetry-cell">'
      +     '<div class="map-tel-k">Lat</div>'
      +     '<div class="map-tel-v">' + lat.toFixed(2) + '°</div>'
      +   '</div>'
      +   '<div class="map-telemetry-cell">'
      +     '<div class="map-tel-k">Lon</div>'
      +     '<div class="map-tel-v" style="color:var(--accent,#06b6d4);">' + lon.toFixed(2) + '°</div>'
      +   '</div>'
      +   '<div class="map-telemetry-cell">'
      +     '<div class="map-tel-k">Elevation</div>'
      +     '<div class="map-tel-v" style="color:#10b981;">627m</div>'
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
