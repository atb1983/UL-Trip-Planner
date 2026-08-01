/**
 * ElevationProfileFullWidget.mjs — inspector Elevation panel.
 * ==========================================================
 *
 * Full inspector version of ElevationProfileWidget. Shows detailed
 * elevation stats for the most recent saved route with SVG sparkline
 * if geometry is available.
 *
 * Mount: window.mountElevationProfileFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="elevation" id="at-insp-elevation" role="region" aria-labelledby="at-insp-elevation-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">⛰️</span>' +
        '<span class="at-insp-panel-title" id="at-insp-elevation-title">Elevation</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-elevation-badge">Profile</span>' +
      '</div>' +
      '<div class="at-insp-elev-hero">' +
        '<div class="at-insp-elev-route" data-bind="at-insp-elev-route">--</div>' +
        '<div class="at-insp-elev-stats">' +
          '<div class="at-insp-elev-stat"><span>Gain</span> <strong data-bind="at-insp-elev-gain">--</strong></div>' +
          '<div class="at-insp-elev-stat"><span>Descent</span> <strong data-bind="at-insp-elev-loss">--</strong></div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-elev-chart" id="at-insp-elev-chart" data-bind="at-insp-elev-chart" style="width:100%;height:64px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:8px;overflow:hidden;margin-top:8px;"></div>' +
      '<div class="at-insp-elev-empty" data-bind="at-insp-elev-empty" style="text-align:center;padding:10px 0;font-size:10px;color:var(--text-tertiary,#64748b);display:none;">No elevation data available.</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _loadRoutes() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_saved_routes');
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) return arr;
        }
      }
    } catch (_) {}
    return [];
  }

  function _extractElevationPoints(route) {
    if (!route) return [];
    var pts = [];
    try {
      if (route.routeFeature && route.routeFeature.geometry && route.routeFeature.geometry.coordinates) {
        var coords = route.routeFeature.geometry.coordinates;
        for (var i = 0; i < coords.length; i++) {
          var c = coords[i];
          if (c && typeof c[2] === 'number') {
            pts.push({ dist: i, elev: c[2] });
          }
        }
      }
    } catch (_) {}
    return pts;
  }

  function _buildSparkline(pts, width, height) {
    if (!pts || pts.length < 2) return '';
    var minE = Infinity, maxE = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].elev < minE) minE = pts[i].elev;
      if (pts[i].elev > maxE) maxE = pts[i].elev;
    }
    var range = maxE - minE || 1;
    var pad = 4;
    var w = width - pad * 2;
    var h = height - pad * 2;
    var path = '';
    for (var j = 0; j < pts.length; j++) {
      var x = pad + (j / (pts.length - 1)) * w;
      var y = pad + h - ((pts[j].elev - minE) / range) * h;
      path += (j === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
    }
    var area = path + ' L' + (width - pad).toFixed(1) + ',' + (height - pad).toFixed(1) + ' L' + pad.toFixed(1) + ',' + (height - pad).toFixed(1) + ' Z';
    var gradId = 'ep-grad-' + Math.random().toString(36).slice(2, 8);
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none">'
      + '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">'
        + '<stop offset="0%" stop-color="rgba(6,182,212,0.35)"/>'
        + '<stop offset="100%" stop-color="rgba(6,182,212,0.02)"/>'
      + '</linearGradient></defs>'
      + '<path d="' + area + '" fill="url(#' + gradId + ')" stroke="none"/>'
      + '<path d="' + path + '" fill="none" stroke="rgba(6,182,212,0.9)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
    + '</svg>';
  }

  function mountElevationProfileFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var routes = _loadRoutes();
    var route = routes.length > 0 ? routes[0] : null;

    if (!route) {
      setBind(slotEl, 'at-insp-elev-route', 'No saved routes');
      setBind(slotEl, 'at-insp-elev-gain', '--');
      setBind(slotEl, 'at-insp-elev-loss', '--');
      var emptyEl = slotEl.querySelector('[data-bind="at-insp-elev-empty"]');
      if (emptyEl) emptyEl.style.display = 'block';
      var chartEl = slotEl.querySelector('[data-bind="at-insp-elev-chart"]');
      if (chartEl) chartEl.style.display = 'none';
      return;
    }

    var ascent = Math.round(route.ascent || 0);
    var descent = Math.round((route.ascent || 0) * 0.7);
    var elevPts = _extractElevationPoints(route);
    var hasChart = elevPts.length >= 2;

    setBind(slotEl, 'at-insp-elev-route', route.name || 'Latest Route');
    setBind(slotEl, 'at-insp-elev-gain', '+' + ascent + ' m');
    setBind(slotEl, 'at-insp-elev-loss', '-' + descent + ' m');

    var chartEl = slotEl.querySelector('[data-bind="at-insp-elev-chart"]');
    if (chartEl) {
      if (hasChart) {
        chartEl.innerHTML = _buildSparkline(elevPts, 300, 64);
      } else {
        chartEl.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:9px;color:var(--text-tertiary,#64748b);">No elevation data</div>';
      }
    }
  }

  function unmountElevationProfileFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.ElevationProfileFullTemplate = TEMPLATE;
    window.mountElevationProfileFull = mountElevationProfileFull;
    window.unmountElevationProfileFull = unmountElevationProfileFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ElevationProfileFull', {
        mount: mountElevationProfileFull,
        unmount: unmountElevationProfileFull
      });
    }
  }
})();
