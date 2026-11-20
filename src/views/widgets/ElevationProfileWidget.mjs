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
    // (SavedRoutes/Forecast/Map are a single row inside the collapsed card's
    // shared 28px band). This widget styles its preview CONTENTS only: the row
    // box is owned by _widgets.css (`flex: 1 1 auto; padding: 0`), and nothing
    // here may restate it. Hidden by default; the mini selector below shows it.
    // Self-contained on purpose: it matches on the SLOT attribute too, so a host
    // that sets data-widget-state="mini" before/without mirroring it onto the
    // .widget wrapper still renders the preview instead of a blank collapsed
    // card.
    // The 24px chip is the tallest the band carries (same size as Gear
    // Optimizer's orb and Celestial Outlook's medal): a 32px chip in a 28px
    // row was sliced 2px at the top AND the bottom, and the two text lines
    // overflowed it by another 0.63px each — the row's own `overflow: hidden`
    // turned that into a visible cut on the card, not a taller card.
    + '.ep-mini-preview{display:none;align-items:center;gap:8px}'
    + '.ep-mini-ico{width:24px;height:24px;border-radius:7px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:13px;background:linear-gradient(135deg,rgba(6,182,212,0.22),rgba(167,139,250,0.16));border:1px solid rgba(6,182,212,0.35);box-shadow:0 4px 14px rgba(6,182,212,0.18),inset 0 1px 1px rgba(255,255,255,0.12)}'
    + '.ep-mini-body{flex:1;min-width:0}'
    + '.ep-mini-name{font-family:Sora,sans-serif;font-weight:800;font-size:12.5px;color:var(--text-primary,#f8fafc);line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ep-mini-gain{font-size:9.5px;color:var(--accent,#06b6d4);font-weight:800;line-height:1.2;margin-top:1px;letter-spacing:0.2px}'
    + '.ep-body{display:block}'
    + '[data-widget-state="mini"] .ep-body{display:none!important}'
    + '[data-widget-state="mini"] .ep-mini-preview{display:flex!important}'
    + '.ep-route-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}'
    + '.ep-route{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ep-peak-chip{flex-shrink:0;font-size:8.5px;font-weight:900;letter-spacing:0.4px;color:#22d3ee;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.28);padding:2px 7px;border-radius:999px}'
    + '.ep-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:8px}'
    + '.ep-tile{background:linear-gradient(180deg,rgba(255,255,255,0.045),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:7px 6px;text-align:center;box-shadow:inset 0 1px 0 rgba(255,255,255,0.04)}'
    + '.ep-tile .l{display:block;font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:2px}'
    + '.ep-tile strong{display:block;font-family:Sora,sans-serif;font-size:12.5px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1}'
    + '.ep-tile--gain strong{color:var(--accent,#06b6d4)}'
    + '.ep-tile--loss strong{color:var(--warning,#f59e0b)}'
    + '.ep-tile--high strong{color:var(--accent-purple,#a78bfa)}'
    + '.ep-tile--low strong{color:#38bdf8}'
    + '.ep-chart{width:100%;height:52px;background:linear-gradient(180deg,rgba(6,182,212,0.05),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;overflow:hidden;position:relative}'
    // DIRECT-child only: this rule sized the chart, but a descendant selector
    // also stretched every icon INSIDE the chart box (the stats row's mountain
    // glyph became a 50px illustration and pushed the readout to 70px tall).
    + '.ep-chart-fallback{display:flex;align-items:center;justify-content:center;height:100%;font-size:9px;color:var(--text-tertiary,#64748b)}'
    // PR-TF.1 — interactive scrubber surface (taller chart + spike bands +
    // cursor + tooltip + live remaining stats). Keyboard-operable slider.
    // AUTO height, not a fixed 72px box: the scrubber's stats row (km / +m −m /
    // next steep pitch) is a CHILD of this element, and a fixed height with
    // overflow:hidden cut it off below the chart — the card had a readout in
    // its markup that the browser never painted. The SVG keeps its own 70px.
    + '.ep-chart--scrub{height:auto;min-height:72px;cursor:crosshair}'
    + '.ep-chart > svg{display:block;width:100%;height:100%}'
    + '.ep-chart--scrub > svg{display:block;width:100%;height:70px}'
    + '.ep-scrub-stats .s-ico svg{width:1em;height:1em;vertical-align:-2px}'
    + '.ep-chart--scrub:focus-visible{outline:2px solid rgba(6,182,212,0.6);outline-offset:1px}'
    + '.ep-spike-band{opacity:0.22}'
    + '.ep-scrub-line{stroke:#f8fafc;stroke-width:1.4;stroke-dasharray:4 3;opacity:0.85}'
    + '.ep-scrub-dot{fill:#f8fafc;filter:drop-shadow(0 0 5px rgba(255,255,255,0.4))}'
    + '.ep-chart--scrub.ep-scrubbing .ep-scrub-line{stroke:#22d3ee;opacity:1}'
    + '.ep-scrub-tooltip{position:absolute;pointer-events:none;transform:translate(-50%,-115%);background:rgba(7,10,19,0.94);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:5px 8px;font-size:9.5px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;opacity:0;transition:opacity 0.12s ease;z-index:5}'
    + '.ep-scrub-tooltip.show{opacity:1}'
    + '.ep-scrub-stats{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);flex-wrap:wrap}'
    + '.ep-scrub-stats .s-ico{opacity:0.7}'
    + '.ep-scrub-stats .ep-spike-warn{color:var(--warning,#f59e0b)}'
    + '.ep-scrub-stats .ep-spike-clear{color:var(--text-tertiary,#64748b)}'
    // The chart is also a way INTO the full profile: the hint says so instead
    // of leaving the tap-to-expand undiscoverable.
    + '.ep-scrub-hint{margin-left:auto;color:var(--text-tertiary,#64748b);font-weight:700;white-space:nowrap}'
    // Stops ON the profile (user request: identify the stop at a point). The
    // SVG carries only a tick + a dot; the names live in the legend below,
    // because the chart stretches SVG text/circles (preserveAspectRatio none)
    // and a 52px box cannot carry a name.
    + '.ep-stop-tick{stroke:rgba(167,139,250,0.85);stroke-width:1;stroke-dasharray:2 2}'
    + '.ep-stop-dot{fill:#a78bfa;stroke:#0f172a;stroke-width:1.2}'
    + '.ep-stop-list{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:4px 6px}'
    + '.ep-stop-item{display:inline-flex;align-items:center;gap:4px;min-height:18px;padding:1px 7px 1px 4px;border:1px solid rgba(167,139,250,0.32);border-radius:999px;background:rgba(167,139,250,0.1);max-width:100%}'
    + '.ep-stop-num{flex:0 0 auto;width:13px;height:13px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-family:Sora,sans-serif;font-size:8px;font-weight:900;color:#0b1220;background:#a78bfa}'
    + '.ep-stop-name{font-size:9.5px;font-weight:750;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:104px}'
    + '.ep-stop-meta{font-size:8.5px;font-weight:800;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;white-space:nowrap}'
    + '.ep-empty{text-align:center;padding:6px 0 2px;font-size:9.5px;color:var(--text-tertiary,#64748b)}'
    // Polish -- peak label readability + chart stroke-dash animation.
    // The fill is load-bearing: an SVG <text> with no fill inherits the SVG
    // default (black), so the peak/trough readouts were near-invisible on the
    // dark card — the dark `stroke` is the readability halo, the fill is the
    // ink. White (text-primary), matching the scrub cursor.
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

  /** Pre-boot fallback for the shared resolver (js/elevation-profile.mjs).
   *
   *  Only reached when the seam is not on the page — the built app always has
   *  it. Deliberately WITHOUT the old "first saved route" last resort on an
   *  Active Trip: that is what put a library route's profile on a trip that
   *  never loaded one.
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

  // PR-TF.1: km along the route for the latest GPS fix, so the scrubber
  // cursor starts at the live position instead of the trailhead. Returns
  // null when there's no route geometry or no fixes (→ trailhead default).
  function _gpsCursorKm(route) {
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
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none" role="img" aria-label="Elevation profile: peak ' + (Number.isFinite(pTxt) ? pTxt : '?') + ' m, low ' + (Number.isFinite(tTxt) ? tTxt : '?') + ' m">'
      + '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">'
        + '<stop offset="0%" stop-color="rgba(6,182,212,0.35)"/>'
        + '<stop offset="100%" stop-color="rgba(6,182,212,0.02)"/>'
      + '</linearGradient></defs>'
      + '<path class="ep-spark-area" d="' + area + '" fill="url(#' + gradId + ')" stroke="none"/>'
      + '<path class="ep-spark-line" d="' + path + '" fill="none" stroke="rgba(6,182,212,0.9)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<circle cx="' + pX + '" cy="' + pY + '" r="2.5" fill="rgba(103,232,249,0.95)" stroke="#0f172a" stroke-width="1.5"/>'
      + '<circle cx="' + tX + '" cy="' + tY + '" r="2.5" fill="rgba(245,158,11,0.95)" stroke="#0f172a" stroke-width="1.5"/>'
    + '</svg>';
  }

  /** The draft a mount reads its route from: the caller's, else the designer
   *  draft in storage (the pre-boot shape). */
  function _readDraft(props) {
    if (props && props.draft) return props.draft;
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem('td_shell_designer_draft') : null;
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  /** WHICH route this card describes — the shared rule (resolveRoute in
   *  js/elevation-profile.mjs), so the Active Trip card cannot draw a profile
   *  for a route the trip is not on: an AT mount resolves the TRIP's own route
   *  (its designer chain / calculated geometry / associated saved route) while
   *  a dashboard mount keeps its gallery contract (the most recent saved one).
   *
   *  ONE resolver call site for mount AND refresh (see
   *  refreshElevationProfileWidget) — a second copy is how a refreshed card
   *  and a mounted card end up answering different questions. */
  function _resolveRoute(props) {
    var draft = _readDraft(props);
    var routes = _loadRoutes();
    return (typeof window !== 'undefined' && window.ElevationProfile
        && typeof window.ElevationProfile.resolveRoute === 'function')
      ? window.ElevationProfile.resolveRoute(props, { draft: draft, routes: routes })
      : _fallbackRoute(props, draft, routes);
  }

  /** A stable fingerprint of the route a card is drawing.
   *
   *  Identity is NOT usable: the trip's own route is ASSEMBLED on every call
   *  (_activeTripRoute builds a fresh object from the draft), so `===` would
   *  report a change on every read. The fields below are what the card actually
   *  draws — its name, its chain ends, its geometry length and its stats — so a
   *  trip edit registers while an unrelated re-sync does not. */
  function _routeSignature(route) {
    if (!route) return '';
    var wps = Array.isArray(route.waypoints) ? route.waypoints : [];
    var first = wps.length ? wps[0] : null;
    var last = wps.length > 1 ? wps[wps.length - 1] : null;
    var coords = route.routeFeature && route.routeFeature.geometry
      && route.routeFeature.geometry.coordinates;
    var end = function (w) {
      return w ? [w.lat, w.lon, w.name || ''].join(',') : '';
    };
    return [
      route.id || 'inline', route.name || '', wps.length,
      end(first), end(last),
      Array.isArray(coords) ? coords.length : 0,
      (typeof route.distance === 'number') ? route.distance : '',
      (typeof route.ascent === 'number') ? route.ascent : ''
    ].join('|');
  }

  function mountElevationProfileWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    // What the registry handed us, kept on the slot: the card has no re-mount
    // of its own, so this is the ONLY way a refresh can re-resolve with the
    // same context (a dashboard card keeps its library contract, the AT card
    // keeps activeTripSummary) instead of guessing.
    slotEl.__epProps = props;
    var route = _resolveRoute(props);
    slotEl.__epRouteSig = _routeSignature(route);

    var h = window.BaseWidget.header('⛰️', 'Elevation', null, { titleId: 'ep-widget-title', i18nKey: 'widget.title.elevation' });

    if (!route) {
      // The copy names what is actually missing: on an Active Trip the saved
      // -route library is not what this card is about, so it says the trip has
      // no route yet instead of asking for a library the trip never uses.
      var isAt = props.activeTripSummary === true;
      var emptyName = isAt ? _t('widget.elevation.noTrip', 'No trip route yet')
        : 'No saved routes';
      var emptyHint = isAt ? _t('widget.elevation.noTripHint', 'Add a start point to see elevation')
        : 'Save a route to see elevation';
      var emptyBody = isAt ? _t('widget.elevation.noTripBody', '⛰️ Add a start point to this trip to see its elevation profile.')
        : '⛰️ Save a route to see elevation profile.';
      // miniPreview must be a DIRECT child of the .widget wrapper (registry
      // keeps header + preview in mini mode). It also needs the
      // widget-mini-preview class — the bare .ep-mini-preview class alone
      // wasn't matched by the mini CSS, so the empty card went blank.
      slotEl.innerHTML = '<style>' + CSS + '</style>'
        + window.BaseWidget.container(
          h +
          '<div class="widget-mini-preview ep-mini-preview">' +
            '<div class="ep-mini-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</div>' +
            '<div class="ep-mini-body">' +
              '<div class="ep-mini-name">' + _esc(emptyName) + '</div>' +
              '<div class="ep-mini-gain">' + _esc(emptyHint) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="ep-root">' +
            '<div class="ep-empty">' + _esc(emptyBody) + '</div>' +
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
    // PR-TF.23: elevation displayed per the user's unit preference.
    var _uElev = function (m) { return (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') ? window.Units.formatElevation(m) : Math.round(m) + ' m'; };
    // A trip whose route carries no per-point altitude (a manual chain) has
    // nothing to report — `+0 m / −0 m` beside "No elevation data" reads as a
    // measurement, so the tiles say '--' when there is no series to sum.
    var hasStats = hasChart
      || (typeof route.ascent === 'number' && route.ascent > 0)
      || (typeof route.descent === 'number' && route.descent > 0);

    var high = null, low = null;
    for (var ei = 0; ei < elevPts.length; ei++) {
      if (high == null || elevPts[ei].elev > high) high = elevPts[ei].elev;
      if (low == null || elevPts[ei].elev < low) low = elevPts[ei].elev;
    }

    var miniPreview = '<div class="widget-mini-preview ep-mini-preview">'
      + '<div class="ep-mini-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</div>'        + '<div class="ep-mini-body">'
        + '<div class="ep-mini-name">' + _esc(route.name || 'Latest Route') + '</div>'
        + '<div class="ep-mini-gain">' + (hasStats ? _uElev(ascent) + ' gain' : _esc(_t('widget.elevation.noData', 'No elevation data'))) + '</div>'
      + '</div>'
    + '</div>';

    // PR-TF.1: when the route carries distance (km) we can derive per-
    // segment grades + remaining +m/−m for the interactive scrubber.
    var totalKm = (typeof route.distance === 'number' && route.distance > 0) ? route.distance : 0;
    // The route's stops placed on the profile (shared rule — the same one the
    // map uses to say where a stop sits on the line), so the chart can name
    // which elevation point belongs to which stop.
    var stops = _stopsForRoute(route, elevPts, totalKm);
    var chartHtml = hasChart
      ? _buildScrubChart(elevPts, totalKm, stops, _uElev)
      : '<div class="ep-chart"><div class="ep-chart-fallback">No elevation data</div></div>';

    var bodyHtml = '<div class="ep-body">'
      + '<div class="ep-route-row">'
        + '<div class="ep-route">' + _esc(route.name || 'Latest Route') + '</div>'
        + (hasChart ? '<span class="ep-peak-chip">▲ ' + Math.round(high) + ' m</span>' : '')
      + '</div>'
      + '<div class="ep-tiles">'
        + '<div class="ep-tile ep-tile--gain"><span class="l">Gain</span><strong>' + (hasStats ? '+' + _uElev(ascent) : '--') + '</strong></div>'
        + '<div class="ep-tile ep-tile--loss"><span class="l">Descent</span><strong>' + (hasStats ? '-' + _uElev(descent) : '--') + '</strong></div>'
        + '<div class="ep-tile ep-tile--high"><span class="l">High</span><strong>' + (high != null ? _uElev(Math.round(high)) : '--') + '</strong></div>'
        + '<div class="ep-tile ep-tile--low"><span class="l">Low</span><strong>' + (low != null ? _uElev(Math.round(low)) : '--') + '</strong></div>'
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

    // PR-TF.1: attach the scrubber interaction (pointer + keyboard) to the
    // chart. Stored on the slot so unmount can detach the window listeners.
    if (hasChart && totalKm > 0 && typeof window !== 'undefined' &&
        window.ElevationProfile && typeof window.ElevationProfile.attachScrubber === 'function' &&
        typeof slotEl.querySelector === 'function') {
      try {
        var scrubChart = slotEl.querySelector('.ep-chart--scrub');
        if (scrubChart && typeof scrubChart.addEventListener === 'function') {
          // PR-TF.1: start the cursor at the live GPS position along the route.
          var cursorKm = _gpsCursorKm(route);
          slotEl._epScrubDetach = window.ElevationProfile.attachScrubber(scrubChart, elevPts, totalKm,
            {
              initialKm: (cursorKm != null && cursorKm > 0) ? cursorKm : 0, stops: stops,
              // A TAP (not a scrub) opens the profile at full size, with its
              // legend and numbers (user request 2026-11-20).
              onTap: function () {
                window.ElevationProfile.openProfileDialog({
                  pts: elevPts, totalKm: totalKm, stops: stops,
                  routeName: route.name || '', formatElev: _uElev,
                  title: _t('widget.elevation.detailTitle', 'Elevation profile')
                });
              }
            });
        }
      } catch (_) { /* scrubber is progressive enhancement */ }
    }
  }

  // PR-TF.1 — interactive chart markup. Delegates to the shared builder
  // (js/elevation-profile.mjs) so the dashboard + inspector widgets render
  // identical scrubber surfaces; attachScrubber wires pointer + keyboard.
  /** The route's stops placed on the profile (js/elevation-profile.mjs). Empty
   *  when the shared seam is unavailable or nothing can be placed honestly. */
  function _stopsForRoute(route, pts, totalKm) {
    if (typeof window === 'undefined' || !window.ElevationProfile
        || typeof window.ElevationProfile.stopsAlongRoute !== 'function') return [];
    try { return window.ElevationProfile.stopsAlongRoute(route, pts, totalKm) || []; }
    catch (_) { return []; }
  }

  function _buildScrubChart(pts, totalKm, stops, fmtElev) {
    if (typeof window !== 'undefined' && window.ElevationProfile &&
        typeof window.ElevationProfile.buildScrubChart === 'function') {
      return window.ElevationProfile.buildScrubChart(pts, totalKm, {
        width: 300, height: 64,
        stops: stops || [],
        stopsLabel: _t('widget.elevation.stops', 'Stops'),
        formatElev: fmtElev,
        hint: _t('widget.elevation.tapFull', 'Tap the chart for the full profile'),
        fallback: function () { return _buildSparkline(pts, 300, 48); }
      });
    }
    return _buildSparkline(pts, 300, 48);
  }

  /** The app-wide resolver (window.globalT) for this widget's own copy. */
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        return window.globalT(key) || fallback;
      }
    } catch (_) { /* dict unavailable */ }
    return fallback;
  }

  function unmountElevationProfileWidget(slotEl) {
    if (!slotEl) return;
    // PR-TF.1: detach the scrubber's window listeners before clearing.
    if (slotEl._epScrubDetach) {
      try { slotEl._epScrubDetach(); } catch (_) {}
      slotEl._epScrubDetach = null;
    }
    slotEl.__epRouteSig = '';
    slotEl.innerHTML = '';
  }

  /** The widget-action-menu refresh hook (window.refresh{Name}Widget, the
   *  convention WidgetActionMenu auto-detects) — and the seam the Active Trip's
   *  central UI sync calls. Re-resolves the route through the SAME rule the
   *  mount used and repaints, so a card can never outlive the route it drew.
   *
   *  That last part is the bug this exists for: a card resolved ONCE at mount
   *  kept drawing it after the trip's route changed (a library route the trip
   *  was associated with, kept on screen after the trip moved on — user report:
   *  "it is not showing the one related to the active trip"). The resolution
   *  rule was already right; nothing re-ran it.
   *
   *  `opts.ifRouteChanged` makes a call cheap and non-disruptive for a central
   *  sync that runs on every unrelated state change: the card repaints only
   *  when the resolved route actually differs (so a scrub position, a running
   *  animation or the ⋯ menu is never destroyed for nothing). A bare call —
   *  what the ⋯ menu's Refresh item makes — repaints unconditionally.
   *
   *  Returns true when the card was repainted. */
  function refreshElevationProfileWidget(slotEl, opts) {
    var el = slotEl || ((typeof document !== 'undefined'
      && typeof document.querySelector === 'function')
      ? document.querySelector('[data-widget="ElevationProfile"]') : null);
    if (!el) return false;
    var o = (opts && typeof opts === 'object') ? opts : {};
    var props = el.__epProps || {};
    if (o.ifRouteChanged && _routeSignature(_resolveRoute(props)) === el.__epRouteSig) {
      return false;
    }
    unmountElevationProfileWidget(el);
    mountElevationProfileWidget(el, props);
    return true;
  }

  if (typeof window !== 'undefined') {
    window.mountElevationProfileWidget = mountElevationProfileWidget;
    window.unmountElevationProfileWidget = unmountElevationProfileWidget;
    window.refreshElevationProfileWidget = refreshElevationProfileWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ElevationProfile', {
        mount: mountElevationProfileWidget,
        unmount: unmountElevationProfileWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountElevationProfileWidget, unmountElevationProfileWidget, refreshElevationProfileWidget };
