/**
 * ElevationProfileFullWidget.mjs — inspector Elevation panel.
 * ==========================================================
 *
 * Full inspector version of ElevationProfileWidget. Shows detailed
 * elevation stats for the most recent saved route with SVG sparkline
 * if geometry is available.
 *
 * Reskinned (2026-08-09): self-contained glass/token styling for the
 * elevation content (the shared .at-insp-panel chrome comes from
 * ActiveTripView.html), a 4-stat tile row (Gain / Descent / High / Low),
 * and the previously-missing High/Low data-bind anchors that the mount
 * already wired.
 *
 * Mount: window.mountElevationProfileFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  'use strict';

  var FULL_CSS = ''
    + '.at-insp-elev-hero{margin-bottom:10px}'
    + '.at-insp-elev-route{font-family:Sora,sans-serif;font-weight:800;font-size:15px;color:var(--text-primary,#f8fafc);letter-spacing:-0.2px;margin-bottom:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.at-insp-elev-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}'
    + '.at-insp-elev-tile{background:linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:11px;padding:9px 6px;text-align:center;box-shadow:inset 0 1px 0 rgba(255,255,255,0.05)}'
    + '.at-insp-elev-tile span{display:block;font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:3px}'
    + '.at-insp-elev-tile strong{display:block;font-family:Sora,sans-serif;font-size:14px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1}'
    + '.at-insp-elev-tile--gain strong{color:var(--accent,#06b6d4)}'
    + '.at-insp-elev-tile--loss strong{color:var(--warning,#f59e0b)}'
    + '.at-insp-elev-tile--high strong{color:var(--accent-purple,#a78bfa)}'
    + '.at-insp-elev-tile--low strong{color:#38bdf8}'
    + '.at-insp-elev-chart{width:100%;height:auto;min-height:96px;background:linear-gradient(180deg,rgba(6,182,212,0.06),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;overflow:hidden}'
    + '.at-insp-elev-chart > svg{display:block;width:100%;height:100%}'
    + '.at-insp-elev-chart .ep-scrub-stats .s-ico svg{width:1em;height:1em;vertical-align:-2px}'
    // PR-TF.1 — interactive scrubber (same classes as the dashboard widget;
    // scoped height + focus ring for the inspector surface).
    // Same reason as the card: the stats row is inside this box, so the box
    // must grow to it instead of clipping it at a fixed height.
    + '.at-insp-elev-chart .ep-chart--scrub{height:auto;min-height:96px;cursor:crosshair}'
    + '.at-insp-elev-chart .ep-chart--scrub > svg{display:block;width:100%;height:94px}'
    + '.at-insp-elev-chart .ep-chart--scrub:focus-visible{outline:2px solid rgba(6,182,212,0.6);outline-offset:1px}'
    + '.at-insp-elev-chart .ep-spike-band{opacity:0.22}'
    + '.at-insp-elev-chart .ep-scrub-line{stroke:#f8fafc;stroke-width:1.4;stroke-dasharray:4 3;opacity:0.85}'
    + '.at-insp-elev-chart .ep-scrub-dot{fill:#f8fafc;filter:drop-shadow(0 0 5px rgba(255,255,255,0.4))}'
    + '.at-insp-elev-chart .ep-scrub-tooltip{position:absolute;pointer-events:none;transform:translate(-50%,-115%);background:rgba(7,10,19,0.94);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:5px 8px;font-size:9.5px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;opacity:0;transition:opacity 0.12s ease;z-index:5}'
    + '.at-insp-elev-chart .ep-scrub-tooltip.show{opacity:1}'
    + '.at-insp-elev-chart .ep-scrub-stats{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:9.5px;font-weight:800;color:var(--text-secondary,#94a3b8);flex-wrap:wrap}'
    + '.at-insp-elev-chart .ep-scrub-stats .ep-spike-warn{color:var(--warning,#f59e0b)}'
    + '.at-insp-elev-chart .ep-scrub-stats .ep-spike-clear{color:var(--text-tertiary,#64748b)}'
    + '.at-insp-elev-chart .ep-scrub-hint{margin-left:auto;color:var(--text-tertiary,#64748b);font-weight:700;white-space:nowrap}'
    // Stops ON the profile (user request). Same classes as the dashboard
    // widget's legend — each widget scopes them under its own chart, so the
    // shared markup can never pick up the wrong surface's sizing.
    + '.at-insp-elev-chart .ep-stop-tick{stroke:rgba(167,139,250,0.85);stroke-width:1;stroke-dasharray:2 2}'
    + '.at-insp-elev-chart .ep-stop-dot{fill:#a78bfa;stroke:#0f172a;stroke-width:1.2}'
    + '.at-insp-elev-chart .ep-stop-list{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:5px 7px}'
    + '.at-insp-elev-chart .ep-stop-item{display:inline-flex;align-items:center;gap:5px;min-height:20px;padding:2px 9px 2px 5px;border:1px solid rgba(167,139,250,0.32);border-radius:999px;background:rgba(167,139,250,0.1);max-width:100%}'
    + '.at-insp-elev-chart .ep-stop-num{flex:0 0 auto;width:15px;height:15px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-family:Sora,sans-serif;font-size:9px;font-weight:900;color:#0b1220;background:#a78bfa}'
    + '.at-insp-elev-chart .ep-stop-name{font-size:10.5px;font-weight:750;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:132px}'
    + '.at-insp-elev-chart .ep-stop-meta{font-size:9.5px;font-weight:800;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;white-space:nowrap}'
    + '.at-insp-elev-chart-fallback{display:flex;align-items:center;justify-content:center;height:100%;font-size:9px;color:var(--text-tertiary,#64748b)}'
    + '.at-insp-elev-empty{display:none;text-align:center;padding:12px 0;font-size:10px;color:var(--text-tertiary,#64748b)}'
    // Polish -- peak label readability + chart stroke-dash animation.
    // Sparkline rules are scoped under .at-insp-elev-chart so this injected
    // <style> can never bleed onto the dashboard mini widget's identical
    // class names (each widget ships its own style block).
    // Same load-bearing fill as the dashboard sparkline: without it the label
    // falls back to the SVG default (black) on a dark card.
    + '.at-insp-elev-chart .ep-spark-area{opacity:0;animation:epSparkFade 0.5s ease 0.25s forwards}'
    + '.at-insp-elev-chart .ep-spark-line{stroke-dasharray:1200;stroke-dashoffset:1200;animation:epSparkDraw 0.9s cubic-bezier(0.16,1,0.3,1) 0.1s forwards}'
    + '@keyframes epSparkDraw{to{stroke-dashoffset:0}}'
    + '@keyframes epSparkFade{to{opacity:1}}'
    + '@media (prefers-reduced-motion:reduce){.at-insp-elev-chart .ep-spark-line,.at-insp-elev-chart .ep-spark-area{animation:none !important}.at-insp-elev-chart .ep-spark-line{stroke-dasharray:none;stroke-dashoffset:0}.at-insp-elev-chart .ep-spark-area{opacity:1}}';

  var TEMPLATE =
    '<style>' + FULL_CSS + '</style>' +
    '<div class="at-insp-panel" data-panel-name="elevation" id="at-insp-elevation" role="region" aria-labelledby="at-insp-elevation-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span>' +
        '<span class="at-insp-panel-title" id="at-insp-elevation-title">Elevation</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-elevation-badge">Profile</span>' +
      '</div>' +
      '<div class="at-insp-elev-hero">' +
        '<div class="at-insp-elev-route" data-bind="at-insp-elev-route">--</div>' +
        '<div class="at-insp-elev-tiles">' +
          '<div class="at-insp-elev-tile at-insp-elev-tile--gain"><span>Gain</span><strong data-bind="at-insp-elev-gain">--</strong></div>' +
          '<div class="at-insp-elev-tile at-insp-elev-tile--loss"><span>Descent</span><strong data-bind="at-insp-elev-loss">--</strong></div>' +
          '<div class="at-insp-elev-tile at-insp-elev-tile--high"><span>High</span><strong data-bind="at-insp-elev-high">--</strong></div>' +
          '<div class="at-insp-elev-tile at-insp-elev-tile--low"><span>Low</span><strong data-bind="at-insp-elev-low">--</strong></div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-elev-chart" id="at-insp-elev-chart" data-bind="at-insp-elev-chart"></div>' +
      '<div class="at-insp-elev-empty" data-bind="at-insp-elev-empty">No elevation data available.</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  /** Compute ascent (+Delta) + descent (-Delta) in metres from a series of {elev} points. */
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

  /** Pre-boot fallback for the shared resolver (js/elevation-profile.mjs).
   *
   *  Only reached when the seam is not on the page — the built app always has
   *  it. Deliberately WITHOUT the old "first saved route" last resort on an
   *  Active Trip: that is what let this panel chart a library route the trip
   *  was never on (user report).
   */
  function _fallbackRoute(props, draft, routes) {
    if (props && props.activeTripSummary === true) return null;
    var id = (props && props.routeId) || (draft && draft.routeId) || null;
    var list = Array.isArray(routes) ? routes : [];
    if (id) {
      for (var r = 0; r < list.length; r++) {
        if (list[r] && (list[r].id === id || list[r]._id === id)) return list[r];
      }
      return null;
    }
    return list.length ? list[0] : null;
  }

  function _extractElevationPoints(route) {
    // Shared extraction (js/elevation-profile.mjs) — never fabricate.
    if (typeof window !== 'undefined' && window.ElevationProfile
        && typeof window.ElevationProfile.extractPoints === 'function') {
      return window.ElevationProfile.extractPoints(route);
    }
    return [];
  }

  // PR-TF.1: km along the route for the latest GPS fix (scrubber cursor
  // starts at the live position). Null → trailhead default. The shared reader
  // owns the measurement; the body below is only the pre-boot fallback for a
  // page that has not loaded js/elevation-profile.mjs yet.
  function _gpsCursorKm(route) {
    try {
      if (typeof window !== 'undefined' && window.ElevationProfile
          && typeof window.ElevationProfile.gpsCursorKm === 'function') {
        return window.ElevationProfile.gpsCursorKm(route);
      }
    } catch (_) { /* fall through to the local copy */ }
    if (typeof window === 'undefined' || !window.GpsTrail
        || typeof window.GpsTrail.positionAlongRouteKm !== 'function') return null;
    var coords = route && route.routeFeature && route.routeFeature.geometry
      && route.routeFeature.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    var pts = [];
    for (var i = 0; i < coords.length; i++) {
      var c = coords[i];
      if (c && typeof c[1] === 'number' && typeof c[0] === 'number') {
        pts.push({ lat: c[1], lon: c[0] });
      }
    }
    if (pts.length < 2) return null;
    try {
      return window.GpsTrail.positionAlongRouteKm(window.GpsTrail.getFixes(), pts);
    } catch (_) {
      return null;
    }
  }

  /** The route's stops placed on the profile (js/elevation-profile.mjs). Empty
   *  when the shared seam is unavailable or nothing can be placed honestly. */
  function _stopsForRoute(route, pts, totalKm) {
    if (typeof window === 'undefined' || !window.ElevationProfile
        || typeof window.ElevationProfile.stopsAlongRoute !== 'function') return [];
    try { return window.ElevationProfile.stopsAlongRoute(route, pts, totalKm) || []; }
    catch (_) { return []; }
  }

  /** The app-wide resolver (window.globalT) for this panel's own copy. */
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        return window.globalT(key) || fallback;
      }
    } catch (_) { /* dict unavailable */ }
    return fallback;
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
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" role="img" aria-label="' + _esc(_t('widget.elevation.profileAria', 'Elevation profile: peak {peak} m, low {low} m').replace('{peak}', String(Number.isFinite(pTxt) ? pTxt : '?')).replace('{low}', String(Number.isFinite(tTxt) ? tTxt : '?'))) + '">'
      + '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">'
        + '<stop offset="0%" stop-color="rgba(6,182,212,0.35)"/>'
        + '<stop offset="100%" stop-color="rgba(6,182,212,0.02)"/>'
      + '</linearGradient></defs>'
      + '<path class="ep-spark-area" d="' + area + '" fill="url(#' + gradId + ')" stroke="none"/>'
      + '<path class="ep-spark-line" d="' + path + '" fill="none" stroke="rgba(6,182,212,0.9)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'
      + '<circle cx="' + pX + '" cy="' + pY + '" r="3.5" fill="rgba(103,232,249,0.95)" stroke="#0f172a" stroke-width="1.6"/>'
      + '<circle cx="' + tX + '" cy="' + tY + '" r="3.5" fill="rgba(245,158,11,0.95)" stroke="#0f172a" stroke-width="1.6"/>'
    + '</svg>';
  }

  function mountElevationProfileFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var routes = _loadRoutes();
    var route = null;
    // WHICH route this panel describes is the shared rule (resolveRoute in
    // js/elevation-profile.mjs) — the same one the canvas card uses. On an
    // Active Trip that is the TRIP's own route (its designer chain / calculated
    // geometry / associated saved route), never a library route the trip is not
    // on; a library mount keeps the associated-or-most-recent contract.
    var draft = props.draft || (typeof window !== 'undefined' && window.localStorage && (function () {
      try {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        return raw ? JSON.parse(raw) : null;
      } catch (_) { return null; }
    })());
    route = (typeof window !== 'undefined' && window.ElevationProfile
        && typeof window.ElevationProfile.resolveRoute === 'function')
      ? window.ElevationProfile.resolveRoute(props, { draft: draft, routes: routes })
      : _fallbackRoute(props, draft, routes);

    if (!route) {
      var isAt = props.activeTripSummary === true;
      setBind(slotEl, 'at-insp-elev-route',
        isAt ? _t('widget.elevation.noTrip', 'No trip route yet') : 'No saved routes');
      setBind(slotEl, 'at-insp-elev-gain', '--');
      setBind(slotEl, 'at-insp-elev-loss', '--');
      var emptyEl = slotEl.querySelector('[data-bind="at-insp-elev-empty"]');
      if (emptyEl) emptyEl.style.display = 'block';
      var chartEl = slotEl.querySelector('[data-bind="at-insp-elev-chart"]');
      if (chartEl) chartEl.style.display = 'none';
      return;
    }

    // Elevation points FIRST — the auto-derived gain/loss fallback below
    // must read the extracted points, not the (still undefined) variable.
    var elevPts = _extractElevationPoints(route);
    var computedAD = _computeAscentDescent(elevPts);
    var ascent = Math.round((typeof route.ascent === 'number' && route.ascent > 0) ? route.ascent : computedAD.ascent);
    var descent = Math.round((typeof route.descent === 'number' && route.descent > 0) ? route.descent : computedAD.descent);
    var hasChart = elevPts.length >= 2;

    // PR-TF.23: elevation displayed per the user's unit preference.
    var _uElev = function (m) { return (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') ? window.Units.formatElevation(m) : Math.round(m) + ' m'; };
    var _uKm = function (km) { return (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') ? window.Units.formatDistance(km) : (Number(km) || 0).toFixed(1) + ' km'; };
    var totalKm = (typeof route.distance === 'number' && route.distance > 0) ? route.distance : 0;
    // THE PANEL NAMES ITS ROUTE (user report 2026-11-20: "the first header shows
    // empty"). The empty branch always wrote this bind; the populated one never
    // did, so the panel showed a dash above its own numbers. The badge is the
    // one place on this surface that can state how long the profile is.
    setBind(slotEl, 'at-insp-elev-route', route.name || _t('widget.elevation.untitledRoute', 'Route'));
    setBind(slotEl, 'at-insp-elevation-badge',
      totalKm > 0 ? _uKm(totalKm) : _t('widget.elevation.detailBadge', 'Profile'));
    // A route with no per-point altitude (a manual chain) has nothing to sum:
    // `+0 m / −0 m` beside "No elevation data" reads as a measurement, so the
    // tiles say '--' when there is no series behind them.
    var hasStats = hasChart
      || (typeof route.ascent === 'number' && route.ascent > 0)
      || (typeof route.descent === 'number' && route.descent > 0);
    setBind(slotEl, 'at-insp-elev-gain', hasStats ? '+' + _uElev(ascent) : '--');
    setBind(slotEl, 'at-insp-elev-loss', hasStats ? '-' + _uElev(descent) : '--');
    var _h = elevPts.length > 0 ? Math.round(elevPts[0].elev) : null;
    var _l = _h;
    for (var _i = 1; _i < elevPts.length; _i++) {
      if (elevPts[_i].elev > _h) _h = Math.round(elevPts[_i].elev);
      if (elevPts[_i].elev < _l) _l = Math.round(elevPts[_i].elev);
    }
    setBind(slotEl, 'at-insp-elev-high', _h != null ? _uElev(_h) : '--');
    setBind(slotEl, 'at-insp-elev-low',  _l != null ? _uElev(_l) : '--');

    var chartEl = slotEl.querySelector('[data-bind="at-insp-elev-chart"]');
    if (chartEl) {
      if (hasChart && totalKm > 0 && typeof window !== 'undefined' && window.ElevationProfile &&
          typeof window.ElevationProfile.buildScrubChart === 'function') {
        // PR-TF.1: interactive scrubber with spike bands + remaining +m/−m.
        var stops = _stopsForRoute(route, elevPts, totalKm);
        var scrubHtml = window.ElevationProfile.buildScrubChart(elevPts, totalKm, {
          width: 300, height: 96,
          stops: stops,
          stopsLabel: _t('widget.elevation.stops', 'Stops'),
          formatElev: _uElev,
          hint: _t('widget.elevation.tapFull', 'Tap the chart for the full profile'),
          fallback: function () { return _buildSparkline(elevPts, 300, 64); }
        });
        chartEl.innerHTML = scrubHtml || _buildSparkline(elevPts, 300, 64);
        var scrubEl = chartEl.querySelector('.ep-chart--scrub');
        if (scrubEl && typeof scrubEl.addEventListener === 'function' &&
            typeof window.ElevationProfile.attachScrubber === 'function') {
          try {
            // PR-TF.1: start the cursor at the live GPS position along the route.
            var cursorKm = _gpsCursorKm(route);
            slotEl._epScrubDetach = window.ElevationProfile.attachScrubber(scrubEl, elevPts, totalKm,
              {
                initialKm: (cursorKm != null && cursorKm > 0) ? cursorKm : 0, stops: stops,
                onTap: function () {
                  window.ElevationProfile.openProfileDialog({
                    pts: elevPts, totalKm: totalKm, stops: stops,
                    routeName: route.name || '', formatElev: _uElev,
                    title: _t('widget.elevation.detailTitle', 'Elevation profile')
                  });
                }
              });
          } catch (_) { /* scrubber is progressive enhancement */ }
        }
      } else if (hasChart) {
        chartEl.innerHTML = _buildSparkline(elevPts, 300, 64);
      } else {
        chartEl.innerHTML = '<div class="at-insp-elev-chart-fallback">' + _t('widget.elevation.noData', 'No elevation data') + '</div>';
      }
    }
  }

  function unmountElevationProfileFull(slotEl) {
    if (!slotEl) return;
    // PR-TF.1: detach the scrubber's window listeners before clearing.
    if (slotEl._epScrubDetach) {
      try { slotEl._epScrubDetach(); } catch (_) {}
      slotEl._epScrubDetach = null;
    }
    slotEl.innerHTML = '';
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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountElevationProfileFull, unmountElevationProfileFull };
