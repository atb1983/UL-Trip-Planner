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

    return '<div class="widget map-widget" role="region" aria-labelledby="dashboard-map-widget-title" style="box-sizing:border-box;font-family:\'Inter\',sans-serif;">'

      // Header
      + '<div class="w-h" style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;margin-bottom:12px;gap:8px;">'
      +   '<div style="display:flex;flex-direction:row;align-items:center;gap:8px;">'
      +     '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">🗺️</span>'
      +     '<span class="w-title" id="dashboard-map-widget-title" style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:800;color:var(--text-primary,#f8fafc);">Interactive Map Canvas</span>'
      +   '</div>'
      +   '<span class="w-meta" data-bind="dashboard-map-coords" style="font-size:11px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 8px;border-radius:12px;border:1px solid rgba(6,182,212,0.25);">' + _esc(lat.toFixed(2) + '°, ' + lon.toFixed(2) + '°') + '</span>'
      + '</div>'

      // Topographic Canvas Preview Area
      + '<div style="position:relative;width:100%;height:100px;border-radius:12px;margin-bottom:12px;overflow:hidden;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:linear-gradient(135deg,#090d16 0%,#0f172a 100%);display:flex;align-items:center;justify-content:center;">'
      +   '<svg width="100%" height="100%" viewBox="0 0 400 100" preserveAspectRatio="none" style="position:absolute;top:0;left:0;opacity:0.35;pointer-events:none;">'
      +     '<defs><pattern id="map-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(6,182,212,0.3)" stroke-width="0.5"/></pattern></defs>'
      +     '<rect width="100%" height="100%" fill="url(#map-grid)"/>'
      +     '<path d="M 0,70 Q 100,20 200,50 T 400,30" fill="none" stroke="rgba(6,182,212,0.6)" stroke-width="1.5" stroke-dasharray="4,2"/>'
      +     '<path d="M 0,85 Q 120,40 240,65 T 400,45" fill="none" stroke="rgba(167,139,250,0.5)" stroke-width="1"/>'
      +     '<circle cx="200" cy="50" r="16" fill="rgba(6,182,212,0.15)" stroke="rgba(6,182,212,0.6)" stroke-width="1"/>'
      +     '<circle cx="200" cy="50" r="4" fill="#06b6d4"/>'
      +   '</svg>'
      +   '<div style="position:absolute;top:8px;right:10px;font-size:10px;font-weight:700;color:var(--text-tertiary,#64748b);letter-spacing:1px;font-family:\'Outfit\',sans-serif;">CONTOUR 627M • N 38.98°</div>'
      + '</div>'

      // Location preview banner (Horizontal row — no wrap/offset)
      + '<div class="map-location-banner" style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;padding:10px 14px;background:linear-gradient(135deg,rgba(6,182,212,0.12) 0%,rgba(59,130,246,0.08) 100%);border:1px solid rgba(6,182,212,0.2);border-radius:12px;">'
      +   '<div class="map-location-body" style="flex:1;min-width:0;">'
      +     '<div class="map-location-label" style="font-size:9.5px;font-weight:700;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:2px;">Active Location</div>'
      +     '<div class="map-location-name" style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(name) + '</div>'
      +   '</div>'
      +   '<button type="button" id="dashboard-map-open-btn" class="map-location-cta" style="display:inline-flex;flex-direction:row;align-items:center;justify-content:center;gap:6px;flex-shrink:0;background:var(--accent,#06b6d4);color:#0b0f19;border:none;padding:7px 14px;border-radius:8px;font-family:\'Outfit\',sans-serif;font-weight:800;font-size:11px;white-space:nowrap;cursor:pointer;line-height:1;box-shadow:0 2px 8px rgba(6,182,212,0.3);">Explore Map ⩖</button>'
      + '</div>'

      // Layer Filter Chips (Horizontal scrollable flex row)
      + '<div class="map-chip-row" style="display:flex;flex-direction:row;gap:6px;margin-bottom:12px;overflow-x:auto;padding-bottom:2px;">'
      +   '<button type="button" class="map-chip on" style="display:inline-flex;flex-direction:row;align-items:center;gap:4px;flex-shrink:0;font-size:10.5px;font-weight:700;padding:5px 12px;border-radius:20px;background:rgba(6,182,212,0.2);color:var(--accent,#06b6d4);border:1px solid rgba(6,182,212,0.3);cursor:pointer;white-space:nowrap;">🗺️ Topo</button>'
      +   '<button type="button" class="map-chip" style="display:inline-flex;flex-direction:row;align-items:center;gap:4px;flex-shrink:0;font-size:10.5px;font-weight:600;padding:5px 12px;border-radius:20px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.08);cursor:pointer;white-space:nowrap;">🛰️ Satellite</button>'
      +   '<button type="button" class="map-chip" style="display:inline-flex;flex-direction:row;align-items:center;gap:4px;flex-shrink:0;font-size:10.5px;font-weight:600;padding:5px 12px;border-radius:20px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.08);cursor:pointer;white-space:nowrap;">⛰️ Terrain</button>'
      +   '<button type="button" class="map-chip" style="display:inline-flex;flex-direction:row;align-items:center;gap:4px;flex-shrink:0;font-size:10.5px;font-weight:600;padding:5px 12px;border-radius:20px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);border:1px solid rgba(255,255,255,0.08);cursor:pointer;white-space:nowrap;">🌌 Dark Sky</button>'
      + '</div>'

      // Mini Telemetry Stats Grid
      + '<div class="map-telemetry-grid" style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;">'
      +   '<div class="map-telemetry-cell" style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;padding:8px;text-align:center;">'
      +     '<div class="map-tel-k" style="font-size:9.5px;color:var(--text-secondary,#94a3b8);font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Latitude</div>'
      +     '<div class="map-tel-v" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12.5px;color:var(--text-primary,#f8fafc);">' + lat.toFixed(2) + '°</div>'
      +   '</div>'
      +   '<div class="map-telemetry-cell" style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;padding:8px;text-align:center;">'
      +     '<div class="map-tel-k" style="font-size:9.5px;color:var(--text-secondary,#94a3b8);font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Longitude</div>'
      +     '<div class="map-tel-v" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12.5px;color:var(--accent,#06b6d4);">' + lon.toFixed(2) + '°</div>'
      +   '</div>'
      +   '<div class="map-telemetry-cell" style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;padding:8px;text-align:center;">'
      +     '<div class="map-tel-k" style="font-size:9.5px;color:var(--text-secondary,#94a3b8);font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Elevation</div>'
      +     '<div class="map-tel-v" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:12.5px;color:#10b981;">627m</div>'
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

    var chips = slotEl.querySelectorAll('.map-chip');
    for (var c = 0; c < chips.length; c++) {
      (function(chip){
        chip.addEventListener('click', function() {
          for (var j = 0; j < chips.length; j++) {
            chips[j].classList.remove('on');
            chips[j].style.background = 'rgba(255,255,255,0.03)';
            chips[j].style.color = 'var(--text-secondary,#94a3b8)';
            chips[j].style.borderColor = 'rgba(255,255,255,0.08)';
            chips[j].style.fontWeight = '600';
          }
          chip.classList.add('on');
          chip.style.background = 'rgba(6,182,212,0.2)';
          chip.style.color = 'var(--accent,#06b6d4)';
          chip.style.borderColor = 'rgba(6,182,212,0.3)';
          chip.style.fontWeight = '700';
        });
      })(chips[c]);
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
