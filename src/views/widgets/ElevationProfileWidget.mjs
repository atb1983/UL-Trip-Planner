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
 * language — gradient mini-tile, Gain / Descent stat tiles, ambient
 * chart well. Also fixed the elevation-points
 * ordering bug that zeroed auto-derived gain/loss.
 *
 * Trimmed (2026-11-20): the compact card is the PLAIN reading — peak chip,
 * gain/descent tiles and ONE static sparkline. Scrubbing, stop marks and the
 * live km/+m/−m readout are the full profile's job; the card's expand button
 * is the way there, so the chart carries no hidden tap target of its own.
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
    + '.ep-route-row{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-bottom:8px}'
    + '.ep-peak-chip{flex-shrink:0;font-size:8.5px;font-weight:900;letter-spacing:0.4px;color:#22d3ee;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.28);padding:2px 7px;border-radius:999px}'
    + '.ep-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-bottom:8px}'
    + '.ep-tile{background:linear-gradient(180deg,rgba(255,255,255,0.045),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:7px 6px;text-align:center;box-shadow:inset 0 1px 0 rgba(255,255,255,0.04)}'
    + '.ep-tile .l{display:block;font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:2px}'
    + '.ep-tile strong{display:block;font-family:Sora,sans-serif;font-size:12.5px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1}'
    + '.ep-tile--gain strong{color:var(--accent,#06b6d4)}'
    + '.ep-tile--loss strong{color:var(--warning,#f59e0b)}'
    + '.ep-chart{width:100%;height:52px;background:linear-gradient(180deg,rgba(6,182,212,0.05),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;overflow:hidden;position:relative}'
    // DIRECT-child only: this rule sized the chart, but a descendant selector
    // also stretched every icon INSIDE the chart box (the stats row's mountain
    // glyph became a 50px illustration and pushed the readout to 70px tall).
    + '.ep-chart-fallback{display:flex;align-items:center;justify-content:center;min-height:48px;padding:8px;font-size:10px;color:var(--text-tertiary,#64748b);text-align:center}'
    // The compact card is a STATIC profile (user request 2026-11-20: the
    // Active Trip's card "needs to be simpler"): the scrubber, its spike
    // bands, tooltip and km/+m/−m readout stay in the full profile. Here the
    // SVG is the whole chart — no crosshair cursor, no slider to explain, no
    // stop legend under a 52px well.
    + '.ep-chart > svg{display:block;width:100%;height:100%}'
    // The chart is a DOOR (user request 2026-11-20: the full profile's chart is
    // tappable, the compact card's was not). It stays a plain static curve — no
    // second scrubber — and the tap opens the interactive profile the full
    // chart's own tap opens. Keyboard parity and the hint come with it, so the
    // affordance is visible rather than a hidden hotspot.
    + '.ep-chart--door{cursor:pointer;transition:border-color .15s ease,box-shadow .15s ease}'
    + '.ep-chart--door:hover{border-color:rgba(6,182,212,0.4);box-shadow:0 0 0 1px rgba(6,182,212,0.18)}'
    + '.ep-chart--door:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
    + '.ep-door-hint{display:block;margin-top:4px;font-size:8.5px;font-weight:700;letter-spacing:0.2px;color:var(--text-tertiary,#64748b);text-align:center}'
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

    var high = null;
    for (var ei = 0; ei < elevPts.length; ei++) {
      if (high == null || elevPts[ei].elev > high) high = elevPts[ei].elev;
    }

    var miniPreview = '<div class="widget-mini-preview ep-mini-preview">'
      + '<div class="ep-mini-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</div>'        + '<div class="ep-mini-body">'
        + '<div class="ep-mini-name">' + _esc(route.name || 'Latest Route') + '</div>'
        + '<div class="ep-mini-gain">' + (hasStats ? _uElev(ascent) + ' gain' : _esc(_t('widget.elevation.noData', 'No elevation data'))) + '</div>'
      + '</div>'
    + '</div>';

    // ONE static sparkline (user request 2026-11-20): the compact card states
    // the shape and the two totals. Scrubbing, stop marks and the live
    // km/+m/−m readout are the FULL profile's job — but the card's chart is a
    // DOOR to it, exactly like the full chart's own tap: press (or Enter/Space)
    // and the interactive profile opens (user request 2026-11-20: the card was
    // "missing the tappability" the full one has).
    var chartHtml;
    if (hasChart) {
      var doorAria = _t('widget.elevation.chartDoorAria', 'Elevation profile — open the full profile');
      var hint = _t('widget.elevation.tapHint', 'Tap the chart for the full profile');
      chartHtml = '<div class="ep-chart ep-chart--door" role="button" tabindex="0" data-ep-open="1"'
          + ' aria-label="' + _esc(doorAria) + '" title="' + _esc(doorAria) + '">'
          + _buildSparkline(elevPts, 300, 48)
        + '</div>'
        + '<span class="ep-door-hint" aria-hidden="true">' + _esc(hint) + '</span>';
    } else {
      chartHtml = '';
    }

    // The expanded card does NOT repeat the route name (user request
    // 2026-11-24: hide the .ep-route title). The card head already names the
    // route and the collapsed preview keeps the name for the one state where
    // the head is not visible. The row survives only as the peak chip's home,
    // so a chartless route renders no empty row at all.
    var bodyHtml = '<div class="ep-body">'
      + (hasChart
        ? '<div class="ep-route-row"><span class="ep-peak-chip">▲ ' + Math.round(high) + ' m</span></div>'
        : '');
    if (hasStats || hasChart) {
      bodyHtml += '<div class="ep-tiles">'
        + '<div class="ep-tile ep-tile--gain"><span class="l">Gain</span><strong>' + (hasStats ? '+' + _uElev(ascent) : '--') + '</strong></div>'
        + '<div class="ep-tile ep-tile--loss"><span class="l">Descent</span><strong>' + (hasStats ? '-' + _uElev(descent) : '--') + '</strong></div>'
      + '</div>'
      + chartHtml;
    } else {
      bodyHtml += '<div class="ep-chart-fallback">' + _esc(_t('widget.elevation.noData', 'No elevation data')) + '</div>';
    }
    bodyHtml += '</div>';

    // miniPreview must be a DIRECT child of the .widget wrapper — the
    // registry hides every other direct child in mini mode, so wrapping it
    // inside .ep-root made the collapsed card blank.
    slotEl.innerHTML = '<style>' + CSS + '</style>'
      + window.BaseWidget.container(
        h + miniPreview + '<div class="ep-root">' + bodyHtml + '</div>',
        'elevation-profile-widget',
        { labelledBy: 'ep-widget-title' }
      );

    if (hasChart) _wireChartDoor(slotEl, route, elevPts);
  }

  /** Open the INTERACTIVE profile — the destination the full chart's own tap
   *  uses (`ElevationProfile.openProfileDialog`), so the card and the panel
   *  cannot send the user to two different surfaces for the same chart.
   *
   *  Fallbacks are the shell seams every other card uses (`Insights`,
   *  `Forecast`): the widget's full panel, then the inspector panel. A press
   *  that cannot open anything announces nothing — it never claims to have
   *  opened a surface that did not mount. */
  function _openFullProfile(route, elevPts) {
    var EP = (typeof window !== 'undefined') ? window.ElevationProfile : null;
    var totalKm = (route && typeof route.distance === 'number' && route.distance > 0) ? route.distance : 0;
    try {
      if (EP && typeof EP.openProfileDialog === 'function' && Array.isArray(elevPts) && elevPts.length >= 2) {
        var stops = (totalKm > 0 && typeof EP.stopsAlongRoute === 'function')
          ? (EP.stopsAlongRoute(route, elevPts, totalKm) || []) : [];
        // Start the dialog's cursor where the walker actually is (user request
        // 2026-11-20) — the same live-GPS reading the full panel's scrubber
        // starts from, through the one shared reader. No fix → the trailhead.
        var cursorKm = (typeof EP.gpsCursorKm === 'function') ? EP.gpsCursorKm(route) : null;
        var opened = EP.openProfileDialog({
          pts: elevPts,
          totalKm: totalKm,
          stops: stops,
          routeName: (route && route.name) || '',
          initialKm: (cursorKm != null && cursorKm > 0) ? cursorKm : 0,
          title: _t('widget.elevation.detailTitle', 'Elevation profile')
        });
        if (opened) return true;
      }
    } catch (_) { /* fall through to the panel seams */ }
    try {
      if (typeof window.globalOpenWidgetFullPanel === 'function'
          && window.globalOpenWidgetFullPanel('ElevationProfile')) return true;
    } catch (_) { /* fall through */ }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('ElevationProfileFull');
        return true;
      }
    } catch (_) { /* no elevation surface on this shell */ }
    return false;
  }

  /** The chart door's press and key handlers. Attached to the element itself,
   *  so it dies with the markup on unmount/refresh — no slot-level listener to
   *  leak across re-mounts. */
  function _wireChartDoor(slotEl, route, elevPts) {
    var door = (slotEl && typeof slotEl.querySelector === 'function')
      ? slotEl.querySelector('.ep-chart--door') : null;
    if (!door || typeof door.addEventListener !== 'function') return;
    var open = function (ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _openFullProfile(route, elevPts);
    };
    door.addEventListener('click', open);
    door.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      open(ev);
    });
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
