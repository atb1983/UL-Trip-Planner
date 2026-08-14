/**
 * ElevationProfileWidget.mjs — dashboard elevation preview.
 * ==========================================================
 *
 * Shows elevation gain/loss for the most recent saved route.
 * Reads from localStorage td_saved_routes. Uses a simple SVG
 * sparkline for the elevation profile if routeFeature geometry
 * is available, otherwise shows ascent/descent stats only.
 *
 * Reskinned (2026-08-09): matches the current glass/token design
 * language — gradient mini-tile, Gain / Descent / High / Low stat
 * tiles, ambient chart well. Also fixed the elevation-points
 * ordering bug that zeroed auto-derived gain/loss.
 *
 * Mount: window.mountElevationProfileWidget(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  'use strict';

  var CSS = ''
    + '.ep-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    // Compact mini row — matches the other widgets' collapsed previews
    // (SavedRoutes/Forecast are a single ~36-40px row). The icon drives the
    // height: 32px + tight 4px padding keeps the collapsed card uniform.
    + '.ep-mini-preview{display:flex;align-items:center;gap:8px;padding:4px 2px 4px}'
    + '.ep-mini-ico{width:32px;height:32px;border-radius:9px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:16px;background:linear-gradient(135deg,rgba(6,182,212,0.22),rgba(167,139,250,0.16));border:1px solid rgba(6,182,212,0.35);box-shadow:0 4px 14px rgba(6,182,212,0.18),inset 0 1px 1px rgba(255,255,255,0.12)}'
    + '.ep-mini-body{flex:1;min-width:0}'
    + '.ep-mini-name{font-family:Outfit,sans-serif;font-weight:800;font-size:12.5px;color:var(--text-primary,#f8fafc);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ep-mini-gain{font-size:9.5px;color:var(--accent,#06b6d4);font-weight:800;margin-top:2px;letter-spacing:0.2px}'
    + '.ep-body{display:block}'
    + '.widget-mini-preview .ep-body{display:none}'
    + '[data-widget-state="mini"] .ep-body{display:none!important}'
    + '.ep-route-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}'
    + '.ep-route{font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ep-peak-chip{flex-shrink:0;font-size:8.5px;font-weight:900;letter-spacing:0.4px;color:#22d3ee;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.28);padding:2px 7px;border-radius:999px}'
    + '.ep-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:8px}'
    + '.ep-tile{background:linear-gradient(180deg,rgba(255,255,255,0.045),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:7px 6px;text-align:center;box-shadow:inset 0 1px 0 rgba(255,255,255,0.04)}'
    + '.ep-tile .l{display:block;font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:2px}'
    + '.ep-tile strong{display:block;font-family:Outfit,sans-serif;font-size:12.5px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1}'
    + '.ep-tile--gain strong{color:var(--accent,#06b6d4)}'
    + '.ep-tile--loss strong{color:var(--warning,#f59e0b)}'
    + '.ep-tile--high strong{color:var(--accent-purple,#a78bfa)}'
    + '.ep-tile--low strong{color:#38bdf8}'
    + '.ep-chart{width:100%;height:52px;background:linear-gradient(180deg,rgba(6,182,212,0.05),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;overflow:hidden;position:relative}'
    + '.ep-chart svg{display:block;width:100%;height:100%}'
    + '.ep-chart-fallback{display:flex;align-items:center;justify-content:center;height:100%;font-size:9px;color:var(--text-tertiary,#64748b)}'
    + '.ep-empty{text-align:center;padding:6px 0 2px;font-size:9.5px;color:var(--text-tertiary,#64748b)}'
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
    // Shared helper (js/elevation-profile.mjs) — same delta-sum math.
    if (typeof window !== 'undefined' && window.ElevationProfile
        && typeof window.ElevationProfile.computeAscentDescent === 'function') {
      return window.ElevationProfile.computeAscentDescent(pts);
    }
    return { ascent: 0, descent: 0 };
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
    // Shared extraction (js/elevation-profile.mjs) — never fabricate.
    if (typeof window !== 'undefined' && window.ElevationProfile
        && typeof window.ElevationProfile.extractPoints === 'function') {
      return window.ElevationProfile.extractPoints(route);
    }
    return [];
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
      + '<text class="ep-spark-peak-label" x="' + (parseFloat(pX) + 4).toFixed(1) + '" y="' + pLabelY + '" aria-hidden="true">' + '▲' + " " + pTxt + 'm</text>'
      + '<circle cx="' + tX + '" cy="' + tY + '" r="2.5" fill="rgba(245,158,11,0.95)" stroke="#0f172a" stroke-width="1.5"/>'
      + '<text class="ep-spark-peak-label" x="' + (parseFloat(tX) + 4).toFixed(1) + '" y="' + tLabelY + '" aria-hidden="true">' + '▼' + " " + tTxt + 'm</text>'
    + '</svg>';
  }

  function mountElevationProfileWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var routes = _loadRoutes();
    var route = null;
    var draft = props.draft || (typeof window !== 'undefined' && window.localStorage && (function () {
      try {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        return raw ? JSON.parse(raw) : null;
      } catch (_) { return null; }
    })());
    var targetRouteId = props.routeId || (draft && draft.routeId);
    if (targetRouteId && routes.length > 0) {
      for (var r = 0; r < routes.length; r++) {
        if (routes[r].id === targetRouteId || routes[r]._id === targetRouteId) {
          route = routes[r];
          break;
        }
      }
    }
    if (!route && routes.length > 0) route = routes[0];

    var h = window.BaseWidget.header('⛰️', 'Elevation', null, { titleId: 'ep-widget-title', i18nKey: 'widget.title.elevation' });

    if (!route) {
      // miniPreview must be a DIRECT child of the .widget wrapper (registry
      // keeps header + preview in mini mode). It also needs the
      // widget-mini-preview class — the bare .ep-mini-preview class alone
      // wasn't matched by the mini CSS, so the empty card went blank.
      slotEl.innerHTML = '<style>' + CSS + '</style>'
        + window.BaseWidget.container(
          h +
          '<div class="widget-mini-preview ep-mini-preview">' +
            '<div class="ep-mini-ico" aria-hidden="true">⛰️</div>' +
            '<div class="ep-mini-body">' +
              '<div class="ep-mini-name">No saved routes</div>' +
              '<div class="ep-mini-gain">Save a route to see elevation</div>' +
            '</div>' +
          '</div>' +
          '<div class="ep-root">' +
            '<div class="ep-empty">⛰️ Save a route to see elevation profile.</div>' +
          '</div>',
          'elevation-profile-widget',
          { labelledBy: 'ep-widget-title' }
        );
      return;
    }

    // Elevation points FIRST — the auto-derived gain/loss fallback below
    // must read the extracted points, not the (still undefined) variable.
    var elevPts = _extractElevationPoints(route);
    var computedAD = _computeAscentDescent(elevPts);
    var ascent = Math.round((typeof route.ascent === 'number' && route.ascent > 0) ? route.ascent : computedAD.ascent);
    var descent = Math.round((typeof route.descent === 'number' && route.descent > 0) ? route.descent : computedAD.descent);
    var hasChart = elevPts.length >= 2;

    var high = null, low = null;
    for (var ei = 0; ei < elevPts.length; ei++) {
      if (high == null || elevPts[ei].elev > high) high = elevPts[ei].elev;
      if (low == null || elevPts[ei].elev < low) low = elevPts[ei].elev;
    }

    var miniPreview = '<div class="widget-mini-preview ep-mini-preview">'
      + '<div class="ep-mini-ico" aria-hidden="true">⛰️</div>'
      + '<div class="ep-mini-body">'
        + '<div class="ep-mini-name">' + _esc(route.name || 'Latest Route') + '</div>'
        + '<div class="ep-mini-gain">+' + ascent + ' m gain</div>'
      + '</div>'
    + '</div>';

    var chartHtml = hasChart
      ? '<div class="ep-chart">' + _buildSparkline(elevPts, 300, 48) + '</div>'
      : '<div class="ep-chart"><div class="ep-chart-fallback">No elevation data</div></div>';

    var bodyHtml = '<div class="ep-body">'
      + '<div class="ep-route-row">'
        + '<div class="ep-route">' + _esc(route.name || 'Latest Route') + '</div>'
        + (hasChart ? '<span class="ep-peak-chip">▲ ' + Math.round(high) + ' m</span>' : '')
      + '</div>'
      + '<div class="ep-tiles">'
        + '<div class="ep-tile ep-tile--gain"><span class="l">Gain</span><strong>+' + ascent + ' m</strong></div>'
        + '<div class="ep-tile ep-tile--loss"><span class="l">Descent</span><strong>-' + descent + ' m</strong></div>'
        + '<div class="ep-tile ep-tile--high"><span class="l">High</span><strong>' + (high != null ? Math.round(high) + ' m' : '--') + '</strong></div>'
        + '<div class="ep-tile ep-tile--low"><span class="l">Low</span><strong>' + (low != null ? Math.round(low) + ' m' : '--') + '</strong></div>'
      + '</div>'
      + chartHtml
    + '</div>';

    // miniPreview must be a DIRECT child of the .widget wrapper — the
    // registry hides every other direct child in mini mode, so wrapping it
    // inside .ep-root made the collapsed card blank.
    slotEl.innerHTML = '<style>' + CSS + '</style>'
      + window.BaseWidget.container(
        h + miniPreview + '<div class="ep-root">' + bodyHtml + '</div>',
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
