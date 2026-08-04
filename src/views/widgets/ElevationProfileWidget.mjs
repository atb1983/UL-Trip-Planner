/**
 * ElevationProfileWidget.mjs — dashboard elevation preview.
 * ==========================================================
 *
 * Shows elevation gain/loss for the most recent saved route.
 * Reads from localStorage td_saved_routes. Uses a simple SVG
 * sparkline for the elevation profile if routeFeature geometry
 * is available, otherwise shows ascent/descent stats only.
 *
 * Mount: window.mountElevationProfileWidget(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  'use strict';

  var CSS = ''
    + '.ep-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.ep-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}'
    + '.ep-title{font-family:Outfit,sans-serif;font-weight:800;font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px}'
    + '.ep-emoji{font-size:14px}'
    + '.ep-route{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ep-stats{display:flex;gap:12px;margin-bottom:6px}'
    + '.ep-stat{font-size:10px;color:var(--text-secondary,#94a3b8)}'
    + '.ep-stat strong{color:var(--text-primary,#f8fafc);font-family:Outfit,sans-serif;font-weight:800;font-size:11px}'
    + '.ep-chart{width:100%;height:48px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:8px;overflow:hidden;position:relative}'
    + '.ep-chart svg{display:block;width:100%;height:100%}'
    + '.ep-empty{text-align:center;padding:8px 0;font-size:10px;color:var(--text-tertiary,#64748b)}'
    + '.ep-mini-preview{display:flex;align-items:center;gap:8px;padding:4px 2px 6px}'
    + '.ep-mini-ico{width:36px;height:36px;border-radius:8px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.25);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0}'
    + '.ep-mini-body{flex:1;min-width:0}'
    + '.ep-mini-name{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ep-mini-gain{font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:700;margin-top:1px}'
    + '.widget-mini-preview .ep-body{display:none}'
    + '[data-widget-state="mini"] .ep-body{display:none!important}'
    // Polish -- peak label readability + chart stroke-dash animation.
    + '.ep-spark-peak-label{font-family:Outfit,sans-serif;font-size:8px;font-weight:800;paint-order:stroke;stroke:rgba(7,10,19,0.85);stroke-width:2.5;stroke-linejoin:round}'
    + '.ep-spark-area{opacity:0;animation:epSparkFade 0.5s ease 0.25s forwards}'
    + '.ep-spark-line{stroke-dasharray:1200;stroke-dashoffset:1200;animation:epSparkDraw 0.9s cubic-bezier(0.16,1,0.3,1) 0.1s forwards}'
    + '@keyframes epSparkDraw{to{stroke-dashoffset:0}}'
    + '@keyframes epSparkFade{to{opacity:1}}'
    + '@media (prefers-reduced-motion:reduce){'
    + '.ep-spark-line,.ep-spark-area{animation:none !important}'
    + '.ep-spark-line{stroke-dasharray:none;stroke-dashoffset:0}'
    + '.ep-spark-area{opacity:1}'
    + '.ep-chart svg{transition:none!important}'
    + '}';

  /** Compute ascent (+Delta) + descent (-Delta) in metres from a series of {elev} points.
   *  Used as a fallback when the saved route doc doesn't persist ascent/descent. */
  function _computeAscentDescent(pts) {
    if (!pts || pts.length < 2) return { ascent: 0, descent: 0 };
    var a = 0, d = 0;
    for (var k = 1; k < pts.length; k++) {
      var delta = pts[k].elev - pts[k - 1].elev;
      if (!isFinite(delta)) continue;
      if (delta > 0) a += delta;
      else d -= delta;
    }
    return { ascent: a, descent: d };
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
    var minE = Infinity, maxE = -Infinity, peakIdx = 0, troughIdx = 0;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].elev < minE) { minE = pts[i].elev; troughIdx = i; }
      if (pts[i].elev > maxE) { maxE = pts[i].elev; peakIdx = i; }
    }
    var range = maxE - minE || 1;
    var pad = 4;
    var w = width - pad * 2;
    var h = height - pad * 2;
    var xOf = function (j) { return pad + (j / (pts.length - 1)) * w; };
    var yOf = function (j) { return pad + h - ((pts[j].elev - minE) / range) * h; };
    var path = '';
    for (var j = 0; j < pts.length; j++) {
      path += (j === 0 ? 'M' : 'L') + xOf(j).toFixed(1) + ',' + yOf(j).toFixed(1);
    }
    var area = path + ' L' + (width - pad).toFixed(1) + ',' + (height - pad).toFixed(1) + ' L' + pad.toFixed(1) + ',' + (height - pad).toFixed(1) + ' Z';
    var gradId = 'ep-grad-' + Math.random().toString(36).slice(2, 8);
    var pX = xOf(peakIdx).toFixed(1);
    var pY = yOf(peakIdx).toFixed(1);
    var tX = xOf(troughIdx).toFixed(1);
    var tY = yOf(troughIdx).toFixed(1);
    var pTxt = Math.round(pts[peakIdx].elev);
    var tTxt = Math.round(pts[troughIdx].elev);
    var pLabelY = Math.max(12, parseFloat(pY) - 4).toFixed(1);
    var tLabelY = Math.min(height - 3, parseFloat(tY) + 9).toFixed(1);
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" role="img" aria-label="Elevation profile: peak ' + (Number.isFinite(pTxt) ? pTxt : '?') + ' m, low ' + (Number.isFinite(tTxt) ? tTxt : '?') + ' m">'
      + '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">'
        + '<stop offset="0%" stop-color="rgba(6,182,212,0.35)"/>'
        + '<stop offset="100%" stop-color="rgba(6,182,212,0.02)"/>'
      + '</linearGradient></defs>'
      + '<path class="ep-spark-area" d="' + area + '" fill="url(#' + gradId + ')" stroke="none"/>'
      + '<path class="ep-spark-line" d="' + path + '" fill="none" stroke="rgba(6,182,212,0.9)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<circle cx="' + pX + '" cy="' + pY + '" r="2.5" fill="rgba(103,232,249,0.95)" stroke="#0f172a" stroke-width="1.5"/>'
      + "<text class=\"ep-spark-peak-label\" x=\"" + (parseFloat(pX) + 4).toFixed(1) + "\" y=\"" + pLabelY + "\">" + '▲' + " " + pTxt + 'm</text>'
      + '<circle cx="' + tX + '" cy="' + tY + '" r="2.5" fill="rgba(245,158,11,0.95)" stroke="#0f172a" stroke-width="1.5"/>'
      + "<text class=\"ep-spark-peak-label\" x=\"" + (parseFloat(tX) + 4).toFixed(1) + "\" y=\"" + tLabelY + "\">" + '▼' + " " + tTxt + 'm</text>'
    + '</svg>';
  }

  function mountElevationProfileWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var routes = _loadRoutes();
    var route = routes.length > 0 ? routes[0] : null;

    if (!route) {
      var emptyH = window.BaseWidget.header('⛰️', 'Elevation', null, { titleId: 'ep-widget-title', i18nKey: 'widget.title.elevation' });
      slotEl.innerHTML = '<style>' + CSS + '</style>'
        + window.BaseWidget.container(
          '<div class="ep-root">' + emptyH +
            '<div class="ep-mini-preview">' +
              '<div class="ep-mini-ico" aria-hidden="true">⛰️</div>' +
              '<div class="ep-mini-body">' +
                '<div class="ep-mini-name">No saved routes</div>' +
                '<div class="ep-mini-gain">Save a route to see elevation</div>' +
              '</div>' +
            '</div>' +
            '<div class="ep-empty">Save a route to see elevation profile.</div>' +
          '</div>',
          'elevation-profile-widget',
          { labelledBy: 'ep-widget-title' }
        );
      return;
    }

    // Prefer persisted ascent/descent; fall back to a point-derived estimate.
    var computedAD = _computeAscentDescent(elevPts);
    var ascent = Math.round((typeof route.ascent === 'number' && route.ascent > 0) ? route.ascent : computedAD.ascent);
    var descent = Math.round((typeof route.descent === 'number' && route.descent > 0) ? route.descent : computedAD.descent);
    var elevPts = _extractElevationPoints(route);
    var hasChart = elevPts.length >= 2;

    var miniPreview = '<div class="widget-mini-preview ep-mini-preview">'
      + '<div class="ep-mini-ico" aria-hidden="true">⛰️</div>'
      + '<div class="ep-mini-body">'
        + '<div class="ep-mini-name">' + _esc(route.name || 'Latest Route') + '</div>'
        + '<div class="ep-mini-gain">+' + ascent + ' m gain</div>'
      + '</div>'
    + '</div>';

    var chartHtml = hasChart
      ? '<div class="ep-chart">' + _buildSparkline(elevPts, 300, 48) + '</div>'
      : '<div class="ep-chart" style="display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--text-tertiary,#64748b);">No elevation data</div>';

    var bodyHtml = '<div class="ep-body">'
      + '<div class="ep-route">' + _esc(route.name || 'Latest Route') + '</div>'
      + '<div class="ep-stats">'
        + '<div class="ep-stat"><span>Gain</span> <strong>+' + ascent + ' m</strong></div>'
        + '<div class="ep-stat"><span>Descent</span> <strong>-' + descent + ' m</strong></div>'
      + '</div>'
      + chartHtml
    + '</div>';

    var h = window.BaseWidget.header('⛰️', 'Elevation', null, { titleId: 'ep-widget-title', i18nKey: 'widget.title.elevation' });

    slotEl.innerHTML = '<style>' + CSS + '</style>'
      + window.BaseWidget.container(
        '<div class="ep-root">' + h + miniPreview + bodyHtml + '</div>',
        'elevation-profile-widget',
        { labelledBy: 'ep-widget-title' }
      );
  }

  function unmountElevationProfileWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountElevationProfileWidget = mountElevationProfileWidget;
    window.unmountElevationProfileWidget = unmountElevationProfileWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ElevationProfile', {
        mount: mountElevationProfileWidget,
        unmount: unmountElevationProfileWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountElevationProfileWidget, unmountElevationProfileWidget };
