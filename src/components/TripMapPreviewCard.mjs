/**
 * TripMapPreviewCard.mjs — Shared Trip Map Preview card (Trip Designer + Active Trip).
 * =================================================================================
 * Extracted from TripDesignerView.mjs (P3.x canvas-side card) so the SAME
 * preview surface — placeholder / origin pin / loaded-route SVG + Leaflet
 * polyline + route details — can mount in both the Trip Designer's
 * .td-canvas-side column and the Active Trip's .at-canvas-side column
 * (user request: "extract the trip designer preview card for reuse").
 *
 * Include contract:
 *   - Loaded via `<?!= include('src/components/TripMapPreviewCard.mjs'); ?>`
 *     in index-shell.html's <script type="module"> block, BEFORE
 *     TripDesignerView.mjs + ActiveTripView.mjs (they reference
 *     window.TripMapPreviewCard.TEMPLATE at module-eval time).
 *   - No `import`/`export` statements (GAS include-pipeline convention).
 *   - Attaches ONE documented global: window.TripMapPreviewCard (registered
 *     in scripts/window-namespace-repo-baseline.json).
 *
 * API:
 *   - TEMPLATE             — the card markup string (exact ids as the
 *                            designer's MAP_PREVIEW_CANVAS_PLACEHOLDER).
 *   - refresh(rootEl, state, route)
 *       rootEl = any ancestor holding #td-canvas-map-card (pass the canvas).
 *       state  = { origin, ... } (trip form state).
 *       route  = applied saved route or null (waypoints carry lat/lon).
 *       Toggles empty-state guidance / origin pin / SVG polyline / live
 *       Leaflet map + the ⛶ expand affordance.
 *   - refreshRouteDetails(rootEl, route)
 *       Fills the card's saved-route details strip (name · activity ·
 *       start → end path · distance · duration · ascent · stops).
 *   - initRouteMap(rootEl, route)
 *       Best-effort Leaflet host init/teardown; returns true when a live
 *       tile map is showing, false otherwise (SVG fallback path). The host
 *       markup is the CANONICAL preview markup (mapLeaflet.mapPreviewHtml,
 *       id: null — see the template note) and the drawing is the shared
 *       mapLeaflet.renderMiniRouteMap private-preview renderer.
 *   - calculateRoute(state, opts)
 *       Routes the trip's own chain through the shared MapRouter seam and
 *       resolves a canonical (inline) route object, or null. Never rejects.
 *
 * Expand affordance: the preview is a READ-ONLY thumbnail (a private,
 * non-interactive Leaflet instance), so the card carries a visible ⛶ button
 * (`[data-bind="canvas-map-expand"]`) that opens the full read-only map. It is
 * shown only while the drill-in has a target AND the host supplied
 * `handlers.onExpand`; the whole map surface stays tappable and both routes
 * run the host's ONE drill-in (the button stops propagation so they cannot
 * fire twice). Hosts: `tdOpenCanvasMapReadOnly` (Trip Designer),
 * `atOpenCanvasMapReadOnly` (Active Trip).
 *
 * Route action bar (below the map, part of TEMPLATE): the route's summary
 * (distance · duration · stops — "Straight line" + the shared haversine for a
 * manual trip's own chain), then calculate / save. Both call the host's
 * handlers. Nothing is persisted by the card.
 *
 * The bar used to carry a third action — ⬇️ Download map / 💾 Cached — over the
 * REAL SW tile cache. It was RETIRED (user request): the Trip Designer's
 * Offline & freshness card is now the ONE place that reports and manages the
 * trip's map area (same #td-cache-readiness flow, same shared
 * window.OfflineMapAction controller), so the same button here said the same
 * thing twice and could disagree with it (this card priced the ROUTE's bbox,
 * the Offline card prices the TRIP's). Do not re-add a second download
 * surface to this card.
 *
 * Styling note: the card's CSS (.td-canvas-map-card, .td-insp-map,
 * .td-map-empty, .td-canvas-leaflet-host, .td-canvas-route-details …) lives
 * in src/views/TripDesignerView.html — BOTH views are unconditionally
 * included in index-shell.html, so the always-present <style> block styles
 * the card in either host. Keep the card's selectors unique (td-* ids) so
 * the shared markup never depends on its host's class scope.
 *
 * Host contract (i18n): the module block in src/views/index-shell.html
 * imports `resolveText` from js/i18n-bridge.mjs and inlines this file into
 * the same scope, so the dynamic strings below (pill / hint / empty + the two
 * map aria-labels) resolve through that ONE shared implementation — which
 * reads the app's persisted locale, localStorage.td_locale. A host that
 * inlines the card must provide the same import; do NOT re-add a local copy
 * (the copy this file used to carry picked its locale from
 * `window.__shellLocale` / `window.__tripDesignerLocale`, neither of which is
 * set outside the designer, so every other host rendered English).
 *
 * Duplication note: this module carries its own copies of the tiny
 * waypoint-label / duration / activity-meta / looks-like-coords helpers
 * (the Trip Designer keeps its tdRouteWaypointLabel /
 * tdRouteDurationText / tdRouteActivityMeta / tdLooksLikeCoords for
 * legacy call sites). The
 * module MUST stay self-contained (it loads before both views with no
 * cross-dependency), so keep the pairs in sync when one of them changes —
 * note both route-duration formatters are SECONDS-based and share the
 * RouteUiHelpers.fmtDuration output shape.
 *
 * The drawing projection is NOT a local copy: refresh() calls the shared
 * RouteUiHelpers.projectRouteSvg (loaded before this card), the same math the
 * AT Full widget's Route Map card, the Saved Routes row thumbnails and the
 * PDF export use — one route renders one shape everywhere.
 */

(function () {
  // ─── Activity metadata for the saved-route details strip ────────────────
  var ACTIVITY_META = {
    hiking:  { ico: '🥾', label: 'Hike' },
    hike:    { ico: '🥾', label: 'Hike' },
    walking: { ico: '🚶', label: 'Walk' },
    walk:    { ico: '🚶', label: 'Walk' },
    running: { ico: '🏃', label: 'Run' },
    run:     { ico: '🏃', label: 'Run' },
    cycling: { ico: '🚴', label: 'Cycle' },
    cycle:   { ico: '🚴', label: 'Cycle' },
    bike:    { ico: '🚴', label: 'Cycle' }
  };

  function looksLikeCoords(str) {
    if (!str) return false;
    return /^-?\d{1,2}\.?\d*\s*,\s*-?\d{1,3}\.?\d*$/.test(String(str).trim());
  }

  function waypointLabel(wp) {
    if (!wp) return '';
    if (wp.name && String(wp.name).trim() && !looksLikeCoords(String(wp.name))) return String(wp.name).trim();
    if (typeof wp.lat === 'number' && typeof wp.lon === 'number') {
      return wp.lat.toFixed(3) + ', ' + wp.lon.toFixed(3);
    }
    return '';
  }

  // Straight-line length (km, 1 dp) of a point chain — the trip's own
  // un-routed preview. Measured with the SAME shared haversine the designer's
  // distance strip uses (window.RouteUiHelpers is loaded before any refresh
  // runs, exactly like computeRouteStats below), so the two surfaces cannot
  // report different totals for the same points. No bridge → no distance
  // figure rather than a second, drifting formula.
  function straightLineKm(pts) {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    if (!RU || typeof RU.haversineKm !== 'function') return '';
    var total = 0;
    for (var i = 1; i < pts.length; i++) {
      total += RU.haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
    }
    return (Math.round(total * 10) / 10).toFixed(1);
  }

  /**
   * The trip's start point as a NAME — never a bare coordinate pair. The shared
   * `tdFormatLocation` rule says the home base's NAME (else "Home base") and shortens a
   * coordinate string to 2 dp; a named place stays its own name. Falls back to
   * the raw value when the designer isn't loaded (pre-boot / tests).
   */
  function originName(state) {
    var raw = String((state && state.origin) || '');
    if (!raw) return '';
    var fmt = (typeof globalThis !== 'undefined' && typeof globalThis.tdFormatLocation === 'function')
      ? globalThis.tdFormatLocation : null;
    if (fmt) {
      try { var out = fmt(raw); if (out) return String(out); } catch (_) { /* fall through */ }
    }
    return raw;
  }

  /**
   * The start point's POSITION as '38.98, -3.93', or '' when there is none to
   * state. This is the overlay's SECOND line and the NAME is its first: both
   * used to print `state.origin` verbatim, so a coordinate-shaped start point
   * read as the very same string twice (user report).
   *
   * Order matters: a coordinate-shaped origin is its own position (a manually
   * typed pair never writes originLat/Lon), otherwise the placed coordinates
   * are the position the pin is drawn at.
   */
  function originCoords(state) {
    var raw = String((state && state.origin) || '').trim();
    var m = /^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(raw);
    var lat = m ? parseFloat(m[1]) : NaN;
    var lon = m ? parseFloat(m[2]) : NaN;
    if (!isFinite(lat) || !isFinite(lon)) {
      lat = (state && typeof state.originLat === 'number') ? state.originLat : NaN;
      lon = (state && typeof state.originLon === 'number') ? state.originLon : NaN;
    }
    if (!isFinite(lat) || !isFinite(lon)) return '';
    return lat.toFixed(2) + ', ' + lon.toFixed(2);
  }

  /**
   * Does this trip HAVE a start point? ONE answer, and deliberately NOT
   * `!!state.origin`: that asks whether the start point carries a TEXT label,
   * while a start point picked by coordinates — the geolocation home base, a
   * placed `originObj`, the active trip's stored start — is a real start point
   * with no label at all. The card draws the map from the SHARED
   * `RouteUiHelpers.orderedTripPoints` (which reads every one of those
   * shapes), so asking the narrower question let the card contradict itself:
   * a map with the start pinned under "No trip map yet" / "Set your origin"
   * (user report: "why is it saying that we don't have an origin point? the
   * start point of an active trip is mandatory we always have 1").
   *
   * The answer is therefore: a named or coordinate start in the state, or at
   * least one located point the card itself resolved — the same points the
   * map is drawing, so the guidance can never contradict the map.
   */
  function hasStartPoint(state, locatedPts) {
    if (String((state && state.origin) || '').trim()) return true;
    var lat = (state && state.originObj && state.originObj.lat);
    var lon = (state && state.originObj && state.originObj.lon);
    if (lat == null || lon == null) { lat = state && state.originLat; lon = state && state.originLon; }
    if (typeof lat === 'number' && typeof lon === 'number' && isFinite(lat) && isFinite(lon)) return true;
    return Array.isArray(locatedPts) && locatedPts.length >= 1;
  }

  /** A located point's POSITION as '38.98, -3.93' — the fallback when the
   *  state carries coordinates but no label to name the place. */
  function pointCoords(p) {
    if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') return '';
    if (!isFinite(p.lat) || !isFinite(p.lon)) return '';
    return p.lat.toFixed(2) + ', ' + p.lon.toFixed(2);
  }

  /** Distance in the user's unit system (km/m or mi/ft), matching the panels. */

  function formatDistanceKm(km) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
      try { return window.Units.formatDistance(km, { inKm: true }); } catch (_) { /* fall through */ }
    }
    return (km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km');
  }

  /** Elevation in the user's unit system, matching the panels. */
  function formatElevationM(metres) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
      try { return window.Units.formatElevation(metres); } catch (_) { /* fall through */ }
    }
    return Math.round(metres) + ' m';
  }

  /** Route durations are stored in SECONDS (the td_saved_routes contract),
   *  NOT days — the Trip Designer's tdFormatDuration formats a trip length in
   *  days and is a different quantity. Delegates to the shared
   *  RouteUiHelpers.fmtDuration when present so the card reads exactly like
   *  the panels/exporter, with a local fallback for early boot / tests. */
  function formatRouteDuration(totalSec) {
    if (typeof totalSec !== 'number' || !isFinite(totalSec) || totalSec <= 0) return '';
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.fmtDuration === 'function') {
      return window.RouteUiHelpers.fmtDuration(totalSec);
    }
    var mins = Math.round(totalSec / 60);
    if (mins < 60) return mins + 'm';
    var hrs = Math.floor(mins / 60), rem = mins % 60;
    return rem ? hrs + 'h ' + rem + 'm' : hrs + 'h';
  }

  function activityMeta(act) {
    var key = String(act || '').trim().toLowerCase();
    return ACTIVITY_META[key] || ACTIVITY_META.hiking;
  }

  // ─── Route action bar (below the map) ───────────────────────────────────
  // ONE bar under the preview: what the route is (distance · duration ·
  // stops — straight-line for a manual trip's own chain), then the actions:
  // calculate (manual chain → real route), download / Cached (the route's map
  // area in the REAL SW tile cache) and save (the explicit library write).
  // The buttons live here and not on the map overlay so they never cover the
  // tiles and stay reachable on a narrow card.

  /** "1 stop" / "3 stops" — never "1 stops". */
  function stopsText(n) {
    if (!n || n < 1) return '';
    return n === 1
      ? resolveText('designer.canvas.map.stopsOne', '1 stop')
      : resolveText('designer.canvas.map.stopsMany', '{n} stops', { n: n });
  }

  /** The bar's summary line: distance · duration · stops for whatever the
   *  preview above is drawing (a loaded/calculated route, or the trip's own
   *  straight-line chain). Empty when there is nothing to describe. */
  function routeSummaryText(route, pts, chainFromTrip, state) {
    var parts = [];
    var km = null;
    var durSec = 0;
    // A ROUND TRIP INCLUDES THE WAY BACK (user report 2026-11-19: the preview
    // read "Straight line · 7,5 km" beside a strip reading "15 km round trip").
    // The distance and the time this card states are ONE-WAY figures — the
    // chain's haversine, a route's own line — so the shape doubles both, the
    // same rule the WHERE strip and tdTripDistanceKm apply.
    var round = !!(state && state.roundTrip);
    var shapeLabel = round
      ? resolveText('designer.where.shape.roundTrip', 'Round trip')
      : resolveText('designer.canvas.map.straightLine', 'Straight line');
    if (chainFromTrip) {
      parts.push(shapeLabel);
      var sl = straightLineKm(pts);
      if (sl) km = parseFloat(sl);
    } else if (route) {
      if (round) parts.push(shapeLabel);
      var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
      var st = null;
      if (RU && typeof RU.computeRouteStats === 'function') {
        try { st = RU.computeRouteStats(route); } catch (_) { st = null; }
      }
      var d = (st && typeof st.dist === 'number' && !isNaN(st.dist)) ? st.dist
        : ((typeof route.distance === 'number' && !isNaN(route.distance)) ? route.distance : null);
      if (d != null && d > 0) km = d;
      durSec = (st && typeof st.duration === 'number' && st.duration > 0) ? st.duration
        : ((typeof route.duration === 'number' && route.duration > 0) ? route.duration : 0);
    }
    if (round) {
      if (km != null) km = km * 2;
      if (durSec > 0) durSec = durSec * 2;
    }
    if (km != null) parts.push(formatDistanceKm(km));
    if (durSec > 0) parts.push(formatRouteDuration(durSec));
    var stops = stopsText(pts && pts.length >= 2 ? pts.length - 2 : 0);
    if (stops) parts.push(stops);
    return parts.join(' · ');
  }

  /**
   * The points the private preview map should DRAW: the route's real LINE
   * when it has one, else its stops.
   *
   * A saved route carries a calculated line in `routeFeature.geometry` (the
   * ORS polyline) — and, for a route the designer calculated by hand, in its
   * literal GPX. Drawing the preview from `waypoints` alone therefore turned
   * every calculated route back into a straight line between its stops, which
   * is what the user reported ("it shows a straight line"). Read the same
   * geometry the stats/export surfaces read (RouteUiHelpers.
   * hasRouteLineGeometry's shape), in the same order, so the preview can never
   * draw a shape the route's own distance doesn't describe.
   *
   * `maxPoints` decimates uniformly for the SVG fallback only: a router
   * polyline can carry thousands of vertices and the thumbnail is 100×100
   * units — the shape survives, the DOM attribute does not grow a megabyte.
   * Leaflet gets every point (a vector polyline handles it).
   */
  // Geometry first, stops second. The rule itself lives in the shared
  // RouteUiHelpers.routeLinePoints now (the Trip Route card and the full panel
  // resolve the same question there); this wrapper keeps the card's own call
  // sites and its local fallback for a boot that has not published the bridge.
  function routeLinePoints(route, pts, maxPoints) {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    if (RU && typeof RU.routeLinePoints === 'function') {
      try { return RU.routeLinePoints(route, pts, maxPoints); } catch (_) { /* fall through */ }
    }
    return Array.isArray(pts) ? pts : [];
  }

  // Where each stop sits ON the drawn line — the shared rule the Trip Route
  // panel and the Map panel read too (RouteUiHelpers.routeStopPositions), so
  // the same stop cannot be pinned in two different places. Degraded boot (no
  // bridge yet): pin each located stop at its own coordinates rather than
  // dropping the pins, since the line is drawn from these same points.
  function routeStopPositions(route, pts) {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    if (RU && typeof RU.routeStopPositions === 'function') {
      try {
        var pos = RU.routeStopPositions(route);
        if (pos && pos.length) return pos;
      } catch (_) { /* fall through */ }
    }
    return (Array.isArray(pts) ? pts : []).map(function (p, i) {
      return { lat: p.lat, lon: p.lon, name: p.name || '', index: i, snapped: false };
    });
  }

  // The card's real-map host markup — the CANONICAL preview host with a
  // caller-owned id and NO #map-inline-container id (see the template note).
  // Falls back to the plain host div when the shared map module has not
  // loaded (early boot / sandbox), which is exactly what this card shipped.
  // (typeof guard, not a direct call: this runs at module-eval time, and a
  // host that inlines the card without the i18n bridge would otherwise throw
  // before any of the card exists.)
  var PREVIEW_HOST_ARIA = (typeof resolveText === 'function')
    ? resolveText('designer.canvas.map.placeholder', 'Map preview placeholder')
    : 'Map preview placeholder';
  var PREVIEW_HOST_HTML = (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.mapPreviewHtml === 'function')
    ? window.mapLeaflet.mapPreviewHtml({
        id: 'td-canvas-leaflet-host',
        extraClass: 'td-canvas-leaflet-host',
        ariaLabel: PREVIEW_HOST_ARIA,
        hidden: true
      })
    : '<div class="td-canvas-leaflet-host" id="td-canvas-leaflet-host" hidden></div>';
  // A start-only trip has no polyline, but its placed point is still a real
  // map. Keep that private preview on its own host so the card's pin,
  // guidance and overlay remain independent DOM layers.
  var ORIGIN_PREVIEW_HOST_HTML = (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.mapPreviewHtml === 'function')
    ? window.mapLeaflet.mapPreviewHtml({
        id: 'td-canvas-origin-host',
        extraClass: 'td-canvas-origin-host',
        ariaLabel: PREVIEW_HOST_ARIA,
        hidden: true
      })
    : '<div class="td-canvas-origin-host" id="td-canvas-origin-host" hidden></div>';

  // ─── Card template — exact ids shared with the Trip Designer ─────────────
  var _ui = (typeof window !== 'undefined' && window.UL_ICONS) || {};
  var _svg = function (name, fallback) {
    return _ui[name] || fallback || '';
  };
  var _svgPin = _svg('svgPin', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21s-6-4.7-6-10a6 6 0 1 1 12 0c0 5.3-6 10-6 10z"></path><circle cx="12" cy="11" r="2.2"></circle></svg>');
  var _svgMap = _svg('svgMap', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 3 3 5.5v15L9 18l6 3 6-2.5v-15L15 6 9 3z"></path><path d="M9 3v15"></path><path d="M15 6v15"></path></svg>');
  var _svgExpand = _svg('svgExpand', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 3h6v6"></path><path d="M9 21H3v-6"></path><path d="M21 3l-7 7"></path><path d="M3 21l7-7"></path></svg>');
  var _svgCompass = _svg('svgCompass', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M16 8l-2.5 5.5L8 16l2.5-5.5L16 8z"></path></svg>');
  var _svgSave = _svg('svgSave', '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><path d="M17 21v-8H7v8"></path><path d="M7 3v5h8"></path></svg>');

  var TEMPLATE = `
<div class="td-insp-card td-canvas-map-card collapsed" id="td-canvas-map-card">
  <div class="td-insp-head td-canvas-map-toggle" role="button" tabindex="0" aria-expanded="false" aria-controls="td-canvas-map-body">
    <div class="h">
      <span class="emoji" aria-hidden="true">${_svgPin}</span>
      <span class="title" data-i18n="designer.canvas.map.title">Trip Map Preview</span>
    </div>
    <span class="td-map-collapsed-summary" data-bind="canvas-map-summary" hidden></span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-canvas-map-body" id="td-canvas-map-body">
  <div class="td-insp-map" role="img" aria-label="Map preview placeholder"
    data-tappable="false" data-i18n-aria-label="designer.canvas.map.previewPlaceholder">
    <!-- Real-map host (loaded-route mode): when the applied route's
         waypoints carry lat/lon and Leaflet is loaded, a live tile map
         with the full waypoint polyline + start/end markers is rendered
         HERE (initRouteMap → mapLeaflet.renderMiniRouteMap). The SVG layer
         below is the no-tiles / no-coords fallback — exactly one of them is
         visible at a time. Hidden by default. ${PREVIEW_HOST_HTML} is the
         CANONICAL preview markup (mapLeaflet.mapPreviewHtml) with id: null:
         this card owns a PRIVATE Leaflet instance, so the page must not
         grow a second #map-inline-container for the shared singleton modal
         to mount into. -->
    ${ORIGIN_PREVIEW_HOST_HTML}
    ${PREVIEW_HOST_HTML}
    <div class="map-pin" data-bind="canvas-map-pin" style="display: none;" aria-hidden="true">${_svgPin}</div>
    <!-- Loaded-route layer: a normalized SVG polyline + start/end dots
         drawn from the applied route's waypoints (viewBox 0 0 100 100,
         preserveAspectRatio="none" so it stretches to the card). Hidden
         until a route is applied; refresh builds the path from lat/lon
         bounds. -->
    <svg class="td-map-route" id="td-canvas-map-route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" hidden>
      <path class="td-map-route-line" id="td-canvas-map-route-line" d="" />
      <circle class="td-map-route-dot td-map-route-start" id="td-canvas-map-route-start" cx="0" cy="0" r="3" />
      <circle class="td-map-route-dot td-map-route-end" id="td-canvas-map-route-end" cx="0" cy="0" r="3" />
    </svg>
    <!-- Empty-state guidance: shown until an origin is set, then hidden. -->
    <div class="td-map-empty" id="td-canvas-map-empty" data-bind="canvas-map-empty" hidden>
      <span class="td-map-empty-ico" aria-hidden="true">${_svgMap}</span>
      <span class="td-map-empty-title" data-i18n="designer.canvas.map.empty.title">No trip map yet</span>
      <span class="td-map-empty-desc" data-i18n="designer.canvas.map.empty.desc">Set an origin to watch your route take shape.</span>
    </div>
    <div class="map-overlay">
      <span class="mo-l" data-bind="canvas-map-hint" data-i18n="designer.canvas.map.hint">Set your origin to see your trip on the map.</span>
      <span class="mo-actions">
        <span data-bind="canvas-map-coords">—</span>
      </span>
    </div>
    <button type="button" class="td-map-expand" data-bind="canvas-map-expand" hidden
      aria-label="Open map fullscreen" title="Open map fullscreen"
      data-i18n-aria-label="designer.canvas.map.expand"
      data-i18n-title="designer.canvas.map.expand"><span aria-hidden="true">${_svgExpand}</span></button>
  </div>
  <button type="button" class="td-env-lunar-open td-map-open-full" data-bind="canvas-map-open" hidden
    data-i18n="designer.canvas.map.openFull" data-i18n-aria-label="designer.canvas.map.expand"
    aria-label="Open map fullscreen" title="Open map fullscreen">Open map</button>
  </div><!-- /.td-canvas-map-body -->
  <!-- Route action bar -->
  <div class="td-canvas-map-actions" id="td-canvas-map-actions">
    <span class="td-cma-stats" data-bind="canvas-map-stats" role="status"
      aria-label="Route summary" data-i18n-aria-label="designer.canvas.map.summaryAria">—</span>
    <span class="td-cma-btns">
      <button type="button" class="td-cma-btn td-cma-btn--calc" data-bind="canvas-map-calc" hidden><span aria-hidden="true">${_svgCompass}</span> <span data-i18n="designer.canvas.map.calculate">Calculate route</span></button>
      <button type="button" class="td-cma-btn td-cma-btn--save" data-bind="canvas-map-save" hidden><span aria-hidden="true">${_svgSave}</span> <span data-i18n="designer.canvas.map.saveRoute">Save to My Routes</span></button>
    </span>
  </div>
  <!-- Saved-route details -->
  <div class="td-canvas-route-details" id="td-canvas-route-details" hidden>
    <div class="td-route-details-name" id="td-route-details-name"></div>
    <div class="td-route-details-act" id="td-route-details-act"></div>
    <div class="td-route-details-path" id="td-route-details-path"></div>
    <div class="td-route-details-grid">
      <div class="td-route-detail"><span class="rd-label" data-i18n="designer.route.details.ascent">Ascent</span><span class="rd-val" data-bind="rd-ascent"></span></div>
      <div class="td-route-detail"><span class="rd-label" data-i18n="designer.route.details.descent">Descent</span><span class="rd-val" data-bind="rd-descent"></span></div>
    </div>
  </div>
</div>
`;

  /** Refresh the whole card from trip state + applied route.
   *  handlers (optional): { onCalculated(route), onSave(route) } — the host's
   *  apply / save actions for the calculate + save buttons. Without them the
   *  buttons stay hidden (a dead button is worse than none). */
  function refresh(rootEl, state, route, handlers) {
    if (!rootEl || !state) return;
    // Always wired (not just when the host passes handlers): calculate + save
    // need the host's actions, but the download action runs through the shared
    // mapLeaflet cache seam alone, so a card whose host supplies nothing still
    // gets a live button instead of a dead one.
    _attachActions(rootEl, handlers);
    // Query by id (same pattern as the designer's env card) so any host
    // canvas / sandboxed DOM resolves it too.
    var mapCard = rootEl.querySelector('#td-canvas-map-card');
    if (!mapCard) return;
    // A FINISHED trip has no map to plan. The card is a planning surface — where
    // the trip goes, what it costs, what to download — and once the trip is done
    // it is a picture of a decision already taken, taking the space where the
    // wrap-up belongs (user: "don't show the id=td-canvas-map-card if the trip
    // has finished").
    //
    // It is the trip's own STEP, not the global lifecycle flag, and that
    // distinction is load-bearing: `TripLifecycle.state() === 'completed'` is
    // app-wide, so gating on it would also hide the map while the user plans
    // their NEXT trip after finishing the first — the card belongs to the trip
    // being planned, not to a fact about some earlier one. `atResolveActiveStep`
    // is the AT's published step resolver, and it answers 'summary' only for the
    // trip that finished.
    //
    // No bridge → the card shows, which is the behaviour that predates this gate:
    // an unreadable environment must not hide a surface the user is using.
    var tripFinished = false;
    try {
      tripFinished = (typeof window !== 'undefined'
        && typeof window.atResolveActiveStep === 'function'
        && window.atResolveActiveStep() === 'summary');
    } catch (_) {}
    mapCard.hidden = tripFinished;
    if (tripFinished) return;
    var pin = mapCard.querySelector('[data-bind="canvas-map-pin"]');
    var hint = mapCard.querySelector('[data-bind="canvas-map-hint"]');
    var coords = mapCard.querySelector('[data-bind="canvas-map-coords"]');
    // Loaded-route layer: a normalized SVG polyline + start/end dots drawn
    // from the applied route's waypoints (viewBox 0 0 100 100). Hidden until
    // a route is applied; the empty-state layer hides too (origin is set).
    var routeSvg = mapCard.querySelector('#td-canvas-map-route');
    var routeLine = mapCard.querySelector('#td-canvas-map-route-line');
    var routeStart = mapCard.querySelector('#td-canvas-map-route-start');
    var routeEnd = mapCard.querySelector('#td-canvas-map-route-end');
    var routePts = route && Array.isArray(route.waypoints) && route.waypoints.length >= 2
      ? route.waypoints.filter(function (w) { return w && typeof w.lat === 'number' && typeof w.lon === 'number'; })
      : [];
    // No saved route, but the trip has its own points (origin + stops +
    // destination picked in the designer): draw THAT chain (user request). The
    // chain comes from the shared resolver, so this preview can never plot a
    // route the distance strip didn't measure. It is a straight line between
    // the picked points — the designer knows no road geometry for a manual
    // trip — so the card labels it as such rather than implying a routed
    // track; `route` stays null so every route-only branch below still knows
    // no saved route was applied.
    var chainFromTrip = false;
    var singlePoint = null;
    if (routePts.length < 2) {
      var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
      var statePts = [];
      if (RU && typeof RU.orderedTripPoints === 'function') {
        try { statePts = RU.orderedTripPoints(state) || []; } catch (_) { statePts = []; }
      }
      statePts = statePts.filter(function (p) {
        return p && typeof p.lat === 'number' && typeof p.lon === 'number';
      });
      if (statePts.length >= 2) { routePts = statePts; chainFromTrip = true; }
      else if (statePts.length === 1) singlePoint = statePts[0];
    }
    // What initRouteMap draws from: the applied route, else the trip's own
    // chain (a straight line between the picked points, which is all the
    // designer knows for a manual trip).
    var chainRoute = route && routePts.length >= 2 ? route : (chainFromTrip ? { waypoints: routePts } : null);
    // What the surfaces PLOT: the route's real line when it carries one (see
    // routeLinePoints), else its stops. A trip's own chain has no geometry to
    // prefer, so it keeps its straight line — and the bar says so.
    var linePts = chainFromTrip ? routePts : routeLinePoints(route, routePts);
    if (linePts.length < 2) linePts = routePts;
    // Tap-to-open affordance (user request — no ⛶ button): the whole map
    // surface becomes keyboard-focusable + labelled only when a route with
    // real coordinates is applied (opens the read-only MapPanel drill-in).
    var mapArea = rootEl.querySelector('#td-canvas-map-card .td-insp-map');
    // Tappable when a coordinate route is applied OR when a live
    // origin/destination preview map (host-initiated, e.g. the designer's
    // tdTryInitLeafletMap) is showing — tapping opens the full read-only map
    // at the preview coordinates (user request). initRouteMap nulls
    // _leafletMap when a route replaces the origin map, so the flag can
    // never stay stale behind a real route.
    var expandReady = typeof (mapCard._tdActions || {}).onExpand === 'function';
    var tappable = routePts.length >= 2 || (!!singlePoint && expandReady)
      || !!(mapArea && mapArea._leafletMap);
    var expandLabel = resolveText('designer.canvas.map.expand', 'Open map fullscreen');
    if (mapArea) {
      mapArea.setAttribute('data-tappable', tappable ? 'true' : 'false');
      if (tappable) {
        mapArea.setAttribute('role', 'button');
        mapArea.setAttribute('tabindex', '0');
        mapArea.setAttribute('aria-label', expandLabel);
      } else {
        mapArea.setAttribute('role', 'img');
        mapArea.setAttribute('aria-label', resolveText('designer.canvas.map.placeholder', 'Map preview placeholder'));
        mapArea.removeAttribute('tabindex');
      }
    }
    // The visible ⛶ affordance mirrors that tappable state, and additionally
    // needs the host's drill-in: without onExpand the click could never open
    // anything, so the button stays hidden rather than looking live. The
    // label is set imperatively as well as through data-i18n-*, because the
    // card's markup is re-rendered inside a canvas and the attribute walker
    // may already have run for this node.
    var expandBtn = mapCard.querySelector('[data-bind="canvas-map-expand"]');
    if (expandBtn) {
      expandBtn.hidden = !(tappable && expandReady);
      if (expandReady) {
        expandBtn.setAttribute('aria-label', expandLabel);
        expandBtn.setAttribute('title', expandLabel);
      }
    }
    var openFullBtn = mapCard.querySelector('[data-bind="canvas-map-open"]');
    if (openFullBtn) {
      openFullBtn.hidden = !(tappable && expandReady);
      if (expandReady) {
        openFullBtn.setAttribute('aria-label', expandLabel);
        openFullBtn.setAttribute('title', expandLabel);
      }
    }
    // Loaded-route mode prefers a REAL tile map (full waypoint polyline +
    // start/end markers via initRouteMap); the SVG layer below is only the
    // no-tiles / no-coords fallback. Teardown for the no-route case happens
    // inside the same helper (route null → host hidden, map removed).
    // What the map should be drawing, kept for the expand handler: a collapsed
    // card draws nothing (see initRouteMap) and is built when it opens.
    mapCard._tdLastRoute = chainRoute || null;
    var liveMap = initRouteMap(rootEl, chainRoute);
    var originMap = false;
    if (!liveMap && routePts.length < 2) {
      originMap = initOriginMap(rootEl, singlePoint, originName(state));
    } else {
      initOriginMap(rootEl, null);
    }
    if (originMap && pin) pin.style.display = 'none';
    if (routePts.length >= 2) {
      if (liveMap) {
        // Real map showing — hide the SVG fallback layer (the map's own
        // 📍/🏁 markers carry the start/end role). The decorative pin is
        // hidden below for BOTH branches: the SVG dots replace it in the
        // fallback, and applying a route after a manual origin set must
        // never leave it overlapping the route line.
        if (routeSvg) routeSvg.hidden = true;
      } else {
        // Shared projection (RouteUiHelpers.projectRouteSvg): the SAME math
        // the AT Route Map card, the Saved Routes row thumbnails and the PDF
        // export draw with, so one route can never render a different shape
        // per surface. The bridge loads before this card in index-shell.html,
        // exactly like computeRouteStats / orderedTripPoints.
        var RUproj = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
        // Same projection (RouteUiHelpers.projectRouteSvg) over the route's
        // LINE, decimated to what a 100×100 thumbnail can actually show.
        var proj = (RUproj && typeof RUproj.projectRouteSvg === 'function')
          ? RUproj.projectRouteSvg(routeLinePoints(chainFromTrip ? null : route, routePts, 160),
              { width: 100, height: 100, pad: 10, aspect: 'stretch' })
          : null;
        if (proj && !proj.empty) {
          if (routeLine) routeLine.setAttribute('d', proj.pathD);
          if (routeStart && proj.start) { routeStart.setAttribute('cx', proj.start.x); routeStart.setAttribute('cy', proj.start.y); }
          if (routeEnd && proj.end) { routeEnd.setAttribute('cx', proj.end.x); routeEnd.setAttribute('cy', proj.end.y); }
          if (routeSvg) routeSvg.hidden = false;
        }
      }
      var stops = Math.max(0, routePts.length - 2);
      // The trip's OWN chain has no name and no routed distance — say what it
      // is (the straight line between the picked points, same figure the
      // distance strip reports) instead of borrowing route copy.
      var routeName = chainFromTrip
        ? resolveText('designer.canvas.map.tripChain', 'Your trip')
        : String(route.name || 'Route');
      // The position line quotes the same distance the bar does, so a round
      // trip's way-back is counted here too (one number, two readings).
      var chainKm = chainFromTrip
        ? straightLineKm(routePts)
        : ((typeof route.distance === 'number' && !isNaN(route.distance)) ? route.distance.toFixed(1) : '0');
      if (chainKm && state && state.roundTrip) chainKm = (parseFloat(chainKm) * 2).toFixed(1);
      if (pin) pin.style.display = 'none';
      // ONE count of the road (user question 2026-12-08: "why it says 4 stops,
      // but then we have 6 waypoints?"). The bar counted the STOPS and this line
      // counted every NODE, origin and destination included, so the same road
      // stated two numbers side by side and read as a contradiction. Both
      // surfaces now count stops — the number a traveller thinks in — and a bare
      // start→end route has none, so it states the distance alone rather than
      // "0 stops".
      var stopTxt = stopsText(stops);
      if (coords) {
        coords.textContent = stopTxt
          ? stopTxt + (chainKm ? ' · ' + chainKm + ' km' : '')
          : (chainKm ? chainKm + ' km' : '');
      }
      if (hint) hint.textContent = chainFromTrip
        ? resolveText('designer.canvas.map.tripChainHint', 'Straight line between your trip\u2019s points')
        : routeName;
    } else {
      if (routeSvg) routeSvg.hidden = true;
      // The ONE start-point answer (see hasStartPoint), taken from the same
      // located points the map is drawing — so this branch can never claim the
      // trip has no origin while the map below it shows one.
      var locatedPts = routePts.length ? routePts : (singlePoint ? [singlePoint] : []);
      var tripHasStart = hasStartPoint(state, locatedPts);
      if (tripHasStart) {
        if (pin) pin.style.display = originMap ? 'none' : 'flex';
        // TWO lines, one fact each (user report: "instead of showing 'my
        // location' or location name and then the coordinates, we show the
        // coordinates twice"): the hint names the PLACE, the right-hand span
        // states its POSITION. A point with no position — or one whose label
        // already IS the position ('38.98, -3.93' for a bare coordinate start
        // point) — states the name only, never the same string twice. A start
        // that is COORDINATES ONLY has no label to name, so the position falls
        // back to the located point the map drew it from — a start with no name
        // states its position, never nothing.
        var oName = originName(state) || (locatedPts[0] && locatedPts[0].name) || '';
        var oCoords = originCoords(state) || pointCoords(locatedPts[0]);
        if (hint && oName) hint.textContent = oName;
        if (coords) coords.textContent = (oCoords && oCoords !== oName) ? oCoords : '';
      } else {
        if (pin) pin.style.display = 'none';
        if (coords) coords.textContent = '—';
        if (hint) hint.textContent = resolveText('designer.canvas.map.hint', 'Set your origin to see your trip on the map.');
      }
    }
    // Empty-state guidance layer — visible only while the trip has no start
    // point AND nothing to draw, so the placeholder explains what the map will
    // show (route, pins) instead of looking broken. It asks the SAME question
    // as the branch above: `!!state.origin` used to mean a start point picked
    // by coordinates was "no origin", and the card printed "No trip map yet"
    // over its own drawn pin.
    var empty = mapCard.querySelector('#td-canvas-map-empty');
    if (empty) {
      empty.hidden = hasStartPoint(state,
        routePts.length ? routePts : (singlePoint ? [singlePoint] : []));
    }
    // ── Route action bar (below the map) ────────────────────────────────
    // Summary: what the preview above is drawing — distance · duration ·
    // stops (the trip's own chain is labelled as the straight line it is).
    // The bar exists only when there is something to describe, so the card
    // never renders an empty strip under the map.
    var actionsEl = mapCard.querySelector('#td-canvas-map-actions');
    var statsEl = mapCard.querySelector('[data-bind="canvas-map-stats"]');
    var summary = routePts.length >= 2 ? routeSummaryText(route, routePts, chainFromTrip, state) : '';
    if (statsEl) {
      statsEl.textContent = summary || '—';
      statsEl.setAttribute('aria-label', resolveText('designer.canvas.map.summaryAria', 'Route summary'));
    }
    if (actionsEl) actionsEl.hidden = routePts.length < 2;
    // COLLAPSED mode states the ONE line its body describes (user request):
    // the same summary the action bar reads, or the place the preview is
    // pinned to, so a collapsed card is never just a title. The span ships
    // hidden and only CSS reveals it under `.collapsed` — an empty render
    // (nothing to describe) leaves it hidden rather than blank.
    var summaryEl = mapCard.querySelector('[data-bind="canvas-map-summary"]');
    if (summaryEl) {
      var mapSummary = summary || originName(state) || '';
      if (!mapSummary && empty && !empty.hidden) {
        mapSummary = resolveText('designer.canvas.map.empty.title', 'No trip map yet');
      }
      summaryEl.textContent = mapSummary;
      summaryEl.hidden = !mapSummary;
    }
    // Action visibility. Calculate: the trip has a drawable chain and no
    // route applied yet (a loaded route needs no calculation). Save: an
    // inline route is applied that is not yet in the library AND describes
    // a path (≥2 located waypoints — a single-start trip's one-point route
    // is meaningless to save). Both require the HOST's handlers (a button
    // that cannot apply anything is worse than none); download needs only
    // the shared cache seam.
    var acts = mapCard._tdActions || {};
    var calcReady = typeof acts.onCalculated === 'function' && typeof acts.getState === 'function';
    // Save needs only the host's write action: the route to save is either the
    // host's current one (getRoute) or the route this card is showing.
    var saveReady = typeof acts.onSave === 'function';
    // What this card is showing — the fallback source for the save action (and
    // the identity of the route the bar's summary describes).
    mapCard._tdRoute = route || null;
    var calcBtn = mapCard.querySelector('[data-bind="canvas-map-calc"]');
    var saveBtn = mapCard.querySelector('[data-bind="canvas-map-save"]');
    // The visibility RULE lives in actionState() so a host that renders the
    // same two actions elsewhere (the Trip Designer's WHERE chain) mirrors
    // this card instead of re-deriving the conditions.
    var visible = actionState({
      calcReady: calcReady, saveReady: saveReady, points: routePts, route: route
    });
    if (calcBtn) calcBtn.hidden = !visible.canCalculate;
    if (saveBtn) saveBtn.hidden = !visible.canSave;
  }

  // ─── Calculate a real route for the trip's own chain ────────────────────
  // Reuses the SAME shared router MapView's fetchRoute and the Map panel call
  // (MapRouter.requestRoute → the authenticated ORS adapter), so a manual trip
  // is routed exactly like a loaded one. The result is a route object in the
  // canonical saved-route shape (waypoints + ORS routeFeature + a literal GPX
  // via mapLeaflet.buildGpx), which the host applies inline.

  // Designer activity ids (hike/walk/…) → the route vocabulary saved routes
  // use (hiking/walking/…), so every downstream consumer (activity meta, i18n)
  // reads the applied route like any loaded one.
  var _ACTIVITY_ROUTE_ID = {
    hike: 'hiking', walk: 'walking', run: 'running', cycle: 'cycling',
    hiking: 'hiking', walking: 'walking', running: 'running', cycling: 'cycling'
  };

  function _xmlTrackFromCoords(coords) {
    var track = [];
    if (!Array.isArray(coords)) return track;
    for (var i = 0; i < coords.length; i++) {
      var c = coords[i];
      if (!Array.isArray(c) || typeof c[1] !== 'number' || typeof c[0] !== 'number') continue;
      track.push({ lat: c[1], lon: c[0], elev: (typeof c[2] === 'number' ? c[2] : null) });
    }
    return track;
  }

  /** Turn an ORS feature + the trip chain into a canonical route object. */
  function buildCalculatedRoute(state, chain, feature) {
    var coords = (feature && feature.geometry && Array.isArray(feature.geometry.coordinates))
      ? feature.geometry.coordinates : [];
    var summary = (feature && feature.properties && feature.properties.summary) || {};
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    var distKm = (typeof summary.distance === 'number' && isFinite(summary.distance))
      ? Math.round((summary.distance / 1000) * 10) / 10 : null;
    var durSec = (typeof summary.duration === 'number' && isFinite(summary.duration))
      ? Math.round(summary.duration) : null;
    var ascent = (typeof summary.ascent === 'number' && isFinite(summary.ascent))
      ? Math.round(summary.ascent) : null;
    // RT-1: the ORS response carries the full 3D profile, so descent is real.
    var descent = (RU && typeof RU.descentFromCoords === 'function' && coords.length)
      ? RU.descentFromCoords(coords) : null;
    var activity = (state && state.activity) || 'hike';
    // The FULL chain (including a stop the user typed but never located) is
    // the route's waypoint list, so applying it can't drop an unlocated stop;
    // only the located points fed the routing request.
    var wps = [];
    for (var i = 0; i < chain.length; i++) {
      var wp = { name: chain[i].name || '' };
      if (typeof chain[i].lat === 'number' && typeof chain[i].lon === 'number') {
        wp.lat = chain[i].lat;
        wp.lon = chain[i].lon;
      }
      // The trip's own POI type rides with the point, so a calculated route
      // stores the SAME typed waypoints the user described (and the map
      // surfaces' waypoint badges/Types pill can read them like a loaded
      // route's) even though the trip's own chain is left untouched.
      if (chain[i].pointType) wp.pointType = chain[i].pointType;
      if (chain[i].customPointType) wp.customPointType = chain[i].customPointType;
      wps.push(wp);
    }
    var route = {
      name: (state && (state.tripName || state.destination || state.origin)) || 'Trip route',
      activity: _ACTIVITY_ROUTE_ID[activity] || 'hiking',
      distance: distKm,
      duration: durSec,
      ascent: ascent,
      descent: descent,
      waypoints: wps,
      transportMode: (RU && typeof RU.transportForActivity === 'function')
        ? RU.transportForActivity(activity) : 'walk',
      routeFeature: feature || null,
      inline: true,
      createdAt: Date.now()
    };
    // Literal GPX (user request): the same writer the exporter uses, so a
    // manual trip and an imported GPX are the same artefact downstream.
    try {
      if (typeof window !== 'undefined' && window.mapLeaflet
          && typeof window.mapLeaflet.buildGpx === 'function') {
        route.gpx = window.mapLeaflet.buildGpx({
          name: route.name, waypoints: wps, track: _xmlTrackFromCoords(coords)
        }) || null;
      }
    } catch (_) { route.gpx = null; }
    return route;
  }

  /**
   * Calculate a real route for the trip's chain. Resolves a canonical route
   * object (ready to apply inline) or null when there is no chain / routing
   * is unavailable; never fabricates geometry. Never rejects.
   */
  function calculateRoute(state, opts) {
    var o = opts || {};
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    var chain = [];
    if (RU && typeof RU.orderedTripPoints === 'function') {
      try { chain = RU.orderedTripPoints(state) || []; } catch (_) { chain = []; }
    }
    chain = chain.filter(function (p) {
      return p && typeof p.lat === 'number' && isFinite(p.lat)
        && typeof p.lon === 'number' && isFinite(p.lon);
    });
    // Route only the located points; the full chain rides as the waypoints.
    var routable = chain.filter(function (p) {
      return p && typeof p.lat === 'number' && isFinite(p.lat)
        && typeof p.lon === 'number' && isFinite(p.lon);
    });
    if (routable.length < 2) return Promise.resolve(null);
    var router = (typeof window !== 'undefined' && window.MapRouter) || null;
    if (!router || typeof router.requestRoute !== 'function') {
      _routeToast('designer.canvas.map.routingUnavailable', 'Routing is temporarily unavailable.', 'error');
      return Promise.resolve(null);
    }
    var coordinates = [];
    for (var i = 0; i < routable.length; i++) coordinates.push([routable[i].lon, routable[i].lat]);
    return Promise.resolve(router.requestRoute({
      coordinates: coordinates,
      mode: o.mode || null,
      activity: (state && state.activity) || 'hike',
      elevation: true
    })).then(function (feature) {
      if (!feature || !feature.geometry) return null;
      return buildCalculatedRoute(state, chain, feature);
    }).catch(function (err) {
      var info = (router && typeof router.classifyError === 'function')
        ? router.classifyError(err)
        : { key: 'panel.map.routeError', fallback: 'Could not calculate route.', level: 'warn' };
      _routeToast(info.key, info.fallback, info.level || 'warn');
      return null;
    });
  }

  function _routeToast(key, fallback, level) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(resolveText(key, fallback), level || 'info');
      }
    } catch (_) { /* toast is best-effort */ }
  }

  /**
   * Whether this route actually has DIRECTIONS (turn-by-turn steps).
   *
   * A route object is not the same thing as a calculated route: a manual chain,
   * a restored record and a library entry saved without routing all carry
   * `waypoints` and nothing to walk through. `RouteUiHelpers.routeSteps` is the
   * same reader the designer's step count uses, so the two cannot disagree;
   * the bare `steps`/`legs` fallback keeps a sandbox (or a route shaped by an
   * older writer) answerable.
   */
  function routeHasDirections(route) {
    if (!route) return false;
    // The route's own steps are the direct answer…
    if (Array.isArray(route.steps) && route.steps.length > 0) return true;
    if (Array.isArray(route.legs)) {
      for (var i = 0; i < route.legs.length; i++) {
        var leg = route.legs[i];
        if (leg && Array.isArray(leg.steps) && leg.steps.length > 0) return true;
      }
    }
    // …and the shared reader is the one the designer's step count uses, so a
    // route whose steps live anywhere else still answers.
    try {
      var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (helpers && typeof helpers.routeSteps === 'function') {
        return (helpers.routeSteps(route) || []).length > 0;
      }
    } catch (_) { /* no reader → the shape above already answered */ }
    return false;
  }

  /**
   * The ONE owner of the route-action visibility rule. Calculate needs a
   * drawable chain (two LOCATED points) and no route that ALREADY has
   * directions — a calculated route needs no calculation, but a route object
   * with nothing to view does (reported 2026-12-05: "we are missing the
   * calculate direction cta": a saved manual chain hid the only action that
   * could turn it into directions, because the rule read "a route exists"
   * instead of "the route was calculated"). Save needs a route worth saving: inline (not
   * in the library yet, `!route.id`) AND actually describing a PATH — two
   * located waypoints. A single-start trip's route is its one start point
   * alone, and offering to copy that into Routes (or to calculate it) is
   * meaningless (user request), so a one-point trip sees neither button.
   * Both actions also need a host that can actually act
   * (`calcReady`/`saveReady`), because a button that cannot do anything is
   * worse than none.
   *
   * Exported so a host that renders the actions somewhere else calls this with
   * the same inputs instead of re-deriving them: `points` is the trip's ordered
   * chain (unlocated entries ignored; this card passes its already-located
   * routePts, the Trip Designer the raw orderedTripPoints output — both resolve
   * to the same count), so the two surfaces can never disagree about when an
   * action is available.
   */
  function actionState(opts) {
    var o = opts || {};
    var pts = Array.isArray(o.points) ? o.points : [];
    var located = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (p && typeof p.lat === 'number' && isFinite(p.lat)
          && typeof p.lon === 'number' && isFinite(p.lon)) located++;
    }
    var route = o.route || null;
    // Located waypoints ON the route itself — the chain `points` above can
    // say something different (the designer passes the raw chain even while
    // an applied route owns the section), and "worth saving" is a property
    // of the ROUTE.
    var routeLocated = 0;
    if (route && Array.isArray(route.waypoints)) {
      for (var wi = 0; wi < route.waypoints.length; wi++) {
        var w = route.waypoints[wi];
        if (w && typeof w.lat === 'number' && isFinite(w.lat)
            && typeof w.lon === 'number' && isFinite(w.lon)) routeLocated++;
      }
    }
    return {
      canCalculate: !!o.calcReady && located >= 2 && !routeHasDirections(route),
      canSave: !!o.saveReady && !!route && !route.id && routeLocated >= 2
    };
  }

  // Wire the calculate + save buttons once per card. The handlers live on the
  // card node (host-supplied via refresh's 4th arg) so this module stays
  // host-agnostic — the designer applies to its state, the Active Trip to its
  // deployed draft.
  function _attachActions(rootEl, handlers) {
    var mapCard = rootEl.querySelector('#td-canvas-map-card');
    if (!mapCard) return;
    // Keep the handlers a host supplied earlier when a later refresh omits
    // them (the download action refreshes the card on its own).
    mapCard._tdActions = handlers || mapCard._tdActions || {};
    var calc = mapCard.querySelector('[data-bind="canvas-map-calc"]');
    var save = mapCard.querySelector('[data-bind="canvas-map-save"]');
    if (calc && !calc._tdWired) {
      calc._tdWired = true;
      calc.addEventListener('click', function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        // The map surface is tap-to-open; a button press must not drill in.
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        if (calc._tdBusy) return;
        calc._tdBusy = true;
        if (typeof calc.setAttribute === 'function') calc.setAttribute('aria-busy', 'true');
        var h = mapCard._tdActions || {};
        var st = (typeof h.getState === 'function') ? h.getState() : null;
        calculateRoute(st, {}).then(function (route) {
          calc._tdBusy = false;
          if (typeof calc.removeAttribute === 'function') calc.removeAttribute('aria-busy');
          if (route && typeof h.onCalculated === 'function') h.onCalculated(route);
        });
      });
    }
    if (save && !save._tdWired) {
      save._tdWired = true;
      save.addEventListener('click', function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        var h = mapCard._tdActions || {};
        var r = (typeof h.getRoute === 'function') ? h.getRoute() : (mapCard._tdRoute || null);
        if (r && typeof h.onSave === 'function') h.onSave(r);
      });
    }
    // Visible expand affordances: delegate to the host's onExpand — the SAME
    // read-only MapPanel drill-in the whole-surface tap runs.
    var expandBtns = [];
    if (typeof mapCard.querySelectorAll === 'function') {
      try { expandBtns = mapCard.querySelectorAll('[data-bind="canvas-map-expand"], [data-bind="canvas-map-open"]') || []; } catch (_) { expandBtns = []; }
    } else {
      var _eb1 = mapCard.querySelector('[data-bind="canvas-map-expand"]');
      var _eb2 = mapCard.querySelector('[data-bind="canvas-map-open"]');
      if (_eb1) expandBtns.push(_eb1);
      if (_eb2 && _eb2 !== _eb1) expandBtns.push(_eb2);
    }
    for (var ebi = 0; ebi < expandBtns.length; ebi++) {
      (function (expand) {
        if (!expand || expand._tdWired) return;
        expand._tdWired = true;
        expand.addEventListener('click', function (e) {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          var h = mapCard._tdActions || {};
          if (typeof h.onExpand === 'function') h.onExpand();
        });
      })(expandBtns[ebi]);
    }
    // Collapse/expand toggle — canonical chevron + .collapsed pattern
    var toggle = mapCard.querySelector('.td-canvas-map-toggle');
    if (toggle && !toggle._tdWired) {
      toggle._tdWired = true;
      toggle.addEventListener('click', function () {
        var collapsed = mapCard.classList.toggle('collapsed');
        toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        // Opening is the moment the preview gets a real viewport.
        if (!collapsed) _reviveMiniMap(rootEl, mapCard);
      });
      toggle.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle.click();
        }
      });
    }
  }

  /** Fill the card's saved-route details strip (identity + stats). */
  function refreshRouteDetails(rootEl, route) {
    if (!rootEl || !route) return;
    var meta = activityMeta(route.activity);
    var wps = route.waypoints || [];
    // Route stats from ONE shared source (user request): the canonical
    // RouteUiHelpers.computeRouteStats aggregator (same module the AT Trip
    // Route widget + map panel consume) so descent and the ascent pair can
    // never diverge between the two surfaces. Local fallbacks keep the card
    // self-contained when the bridge is absent (early boot / tests).
    var st = null;
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    if (RU && typeof RU.computeRouteStats === 'function') {
      try { st = RU.computeRouteStats(route); } catch (_) { st = null; }
    }
    // F16: honour the user's unit preference (the panels do) and fall back to
    // route.descent for descent, mirroring ascent.
    // Signed, like every other elevation readout in the app: a bare number
    // gave no clue whether it was climbed or dropped, and this strip is the
    // only place that pairs both. The '—' stays unsigned — it is absence,
    // not a value.
    var ascentM = (st && typeof st.ascent === 'number' && !isNaN(st.ascent)) ? st.ascent
      : ((typeof route.ascent === 'number' && !isNaN(route.ascent)) ? route.ascent : 0);
    var ascentTxt = ascentM > 0 ? ('+ ' + formatElevationM(ascentM)) : '—';
    var descentM = (st && typeof st.descent === 'number' && !isNaN(st.descent)) ? st.descent
      : ((typeof route.descent === 'number' && !isNaN(route.descent)) ? route.descent : 0);
    var descentTxt = descentM > 0 ? ('- ' + formatElevationM(descentM)) : '—';
    var startLabel = wps.length ? waypointLabel(wps[0]) : '';
    var endLabel = wps.length >= 2 ? waypointLabel(wps[wps.length - 1]) : '';
    var modeLabel = '';
    if (RU && (RU.TRANSPORT_EMOJI || RU.TRANSPORT_LABELS)) {
      var mKey = String(route.transportMode || 'walk').trim().toLowerCase();
      // A hiking route's walk transport is the same movement, not a second
      // mode. Keep the activity as the subject and only append transport when
      // it adds meaning (for example Hike · Bike). Compare against the
      // displayed metadata so legacy/malformed activities that fall back to
      // Hike cannot re-introduce the redundant Foot-hiking label.
      // Compare TRAVEL FAMILIES, not just labels (user report 2026-11-19: "we
      // are repeating cycle and bike"): the activity already names the way you
      // move, so appending the transport that routed the line only restates it
      // — Cycle · Bike, Hike · Foot-hiking. A transport the activity does NOT
      // own still earns its place (Hike · Bike, anything · Bus).
      var _family = (function (act) {
        var a = String(act || '').trim().toLowerCase();
        if (a === 'walk' || a === 'walking' || a === 'hike' || a === 'hiking'
            || a === 'run' || a === 'running' || a === 'trail') return 'walk';
        if (a === 'cycle' || a === 'cycling' || a === 'bike' || a === 'biking') return 'cycle';
        if (a === 'car' || a === 'drive' || a === 'driving') return 'car';
        return '';
      })(route.activity);
      var modeIsRedundant = (!!_family && _family === mKey)
        || (mKey === 'walk' && meta === ACTIVITY_META.hiking);
      if (!modeIsRedundant && RU.TRANSPORT_EMOJI && RU.TRANSPORT_EMOJI[mKey]
          && RU.TRANSPORT_LABELS && RU.TRANSPORT_LABELS[mKey]) {
        modeLabel = ' · ' + RU.TRANSPORT_EMOJI[mKey] + ' ' + RU.TRANSPORT_LABELS[mKey];
      }
    }
    var set = function (root, sel, txt) {
      var el = root.querySelector(sel);
      if (el) el.textContent = txt;
    };
    var details = rootEl.querySelector('#td-canvas-route-details');
    if (!details) return;
    details.hidden = false;
    set(details, '#td-route-details-name', route.name || 'Untitled Route');
    set(details, '#td-route-details-act', meta.ico + ' ' + meta.label + modeLabel);
    // A LOOP DOES NOT GO TO ITSELF (user report 2026-11-19: the round-trip shape
    // "doesn't seem to support or update"). `orderedTripPoints` appends the home
    // leg, so a round trip's last waypoint IS its first and the arrow form read
    // "Home → Home". Compare COORDINATES rather than labels: a geocoded origin
    // and the synthesized return point can carry different names for the same
    // spot. ~100 m of tolerance, so a route that merely ends nearby keeps its
    // arrow.
    var samePlace = false;
    if (wps.length >= 2) {
      var firstPt = wps[0], lastPt = wps[wps.length - 1];
      if (firstPt && lastPt && typeof firstPt.lat === 'number'
          && typeof firstPt.lon === 'number' && typeof lastPt.lat === 'number'
          && typeof lastPt.lon === 'number') {
        samePlace = Math.abs(firstPt.lat - lastPt.lat) < 0.001
          && Math.abs(firstPt.lon - lastPt.lon) < 0.001;
      }
    }
    set(details, '#td-route-details-path',
      (samePlace && startLabel)
        ? (startLabel + ' ↺')
        : ((startLabel && endLabel) ? (startLabel + ' → ' + endLabel) : (startLabel || endLabel)));
    set(details, '[data-bind="rd-ascent"]', ascentTxt);
    set(details, '[data-bind="rd-descent"]', descentTxt);
  }

  /**
   * Draw ONE placed trip point through the shared private location-preview
   * seam. A null point tears the instance down, so switching a start-only
   * draft to a two-point route cannot leave the old map underneath the route.
   */
  function initOriginMap(rootEl, point, label) {
    if (!rootEl) return false;
    var host = rootEl.querySelector('#td-canvas-origin-host');
    if (!host) return false;
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    if (!point || typeof point.lat !== 'number' || typeof point.lon !== 'number'
        || !ml || typeof ml.renderLocationPreview !== 'function') {
      if (typeof ml !== 'undefined' && ml && typeof ml.destroyLocationPreview === 'function') {
        try { ml.destroyLocationPreview(host); } catch (_) { /* best-effort */ }
      } else {
        host.hidden = true;
      }
      return false;
    }
    try {
      return !!ml.renderLocationPreview({
        host: host,
        lat: point.lat,
        lon: point.lon,
        label: label || point.name || originName({ origin: label || '' }),
        zoom: 13,
        interactive: false
      });
    } catch (_) {
      return false;
    }
  }

  /**
   * Draw the preview map for a card that was measurably HIDDEN when the route was
   * set (user report 2026-11-19: "map shows blank"). initRouteMap refuses to
   * build inside a collapsed card — Leaflet would fit the view to a 0×0
   * container and never recover — so expanding is where the real draw happens,
   * from the route refresh kept on the card. A map that is already live was
   * measured at a real size and is left alone.
   */
  function _reviveMiniMap(rootEl, mapCard) {
    if (!rootEl || !mapCard) return;
    var host = rootEl.querySelector('#td-canvas-leaflet-host');
    if (host && host._tdLeafletMap) return;
    var route = mapCard._tdLastRoute || null;
    if (!route) return;
    var drew = false;
    try { drew = initRouteMap(rootEl, route); } catch (_) { drew = false; }
    if (!drew) return;
    // The tile map carries its own 📍/🏁 markers, so the SVG fallback layer and
    // the decorative pin stand down exactly as they do in a normal refresh.
    var svg = rootEl.querySelector('#td-canvas-map-route');
    if (svg) svg.hidden = true;
    var pin = rootEl.querySelector('[data-bind="canvas-map-pin"]');
    if (pin) pin.style.display = 'none';
  }

  /** Best-effort Leaflet host init/teardown for the loaded-route polyline. */
  function initRouteMap(rootEl, route) {
    if (!rootEl || typeof window === 'undefined') return false;
    var cont = rootEl.querySelector('#td-canvas-map-card .td-insp-map');
    if (!cont) return false;
    // A COLLAPSED card measures 0×0 (user report 2026-11-19: "map shows
    // blank"). Leaflet fits its view to the container it is CREATED in, so a
    // preview built while the body is hidden ends up with a zero-size map: one
    // tile kilometres off-screen and an overlay pane of 0×0 — a blank panel even
    // after the card is opened. Nothing is built here while collapsed; the
    // expand handler draws it again at the real size from the route the card
    // kept, so the two states can never disagree about the viewport.
    var _cardNode = rootEl.querySelector('#td-canvas-map-card');
    if (_cardNode && _cardNode.classList && _cardNode.classList.contains('collapsed')) {
      return false;
    }
    // Teardown — nothing to preview (no route, <2 coordinate waypoints).
    // A container-level origin/destination map created by a host (e.g. the
    // designer's tdTryInitLeafletMap on a coord origin) must SURVIVE here:
    // killing it with no route to replace it blanks the preview, because
    // the origin map's innerHTML="" init already wiped the decorative
    // overlay and nothing renders in its place. Only a lingering host map
    // from a previously applied route is torn down.
    var routePts = route && Array.isArray(route.waypoints)
      ? route.waypoints.filter(function (w) { return w && typeof w.lat === 'number' && typeof w.lon === 'number'; })
      : [];
    if (routePts.length < 2) {
      var staleHost = rootEl.querySelector('#td-canvas-leaflet-host');
      if (staleHost) {
        if (staleHost._tdLeafletMap) {
          try { staleHost._tdLeafletMap.remove(); } catch (_) {}
          staleHost._tdLeafletMap = null;
          staleHost._tdLeafletPolyline = null;
          staleHost._tdLeafletMarkers = null;
          // The stop pins' layer group belongs to the instance being dropped
          // (the shared renderer recreates it for whatever map comes next).
          staleHost._tdLeafletStopLayer = null;
          staleHost._tdLeafletStopLayerMap = null;
        }
        staleHost.hidden = true;
      }
      return false;
    }
    // A route IS being drawn — the host map is the single live map, so any
    // container-level map must die to avoid two stacked tile layers.
    if (cont._leafletMap) {
      try { cont._leafletMap.remove(); } catch (_) {}
      cont._leafletMap = null;
      cont._leafletMarker = null;
    }
    var host = rootEl.querySelector('#td-canvas-leaflet-host');
    if (!host) {
      // Edge case: a prior coord-origin init wiped the container children.
      // Re-create the host as the first child, carrying the SAME canonical
      // marker classes the template's host has (mapPreviewHtml's class set),
      // minus the #map-inline-container id — this map is private.
      if (typeof document === 'undefined') return false;
      host = document.createElement('div');
      host.className = 'td-canvas-leaflet-host';
      host.id = 'td-canvas-leaflet-host';
      host.hidden = true;
      var mlHost = (typeof window !== 'undefined') && window.mapLeaflet;
      if (mlHost && typeof mlHost.MAP_PREVIEW_HOST_CLASS === 'string') {
        host.className += ' ' + mlHost.MAP_PREVIEW_HOST_CLASS;
      }
      cont.insertBefore(host, cont.firstChild);
    }
    // Leaflet load, base layer, canonical route polyline, start/end glyphs,
    // fit-to-bounds and in-place route swaps are owned by the SHARED private
    // preview renderer (mapLeaflet.renderMiniRouteMap) — this card only
    // supplies its host and points, so one route renders one shape on every
    // private-preview surface. It also lazy-loads Leaflet via the shared
    // loader, so a coordinate route tiles immediately even when no map
    // surface has booted yet.
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    if (!ml || typeof ml.renderMiniRouteMap !== 'function') return false;
    // Draw the route's real LINE when it has one: a calculated route's
    // geometry lives in routeFeature (or the literal GPX a designer
    // calculation wrote), and plotting only the stops turned every routed trip
    // back into a straight line between them (user report).
    var linePts = routeLinePoints(route, routePts);
    var stopPts = routeStopPositions(route, routePts);
    return ml.renderMiniRouteMap({
      host: host,
      points: linePts.length >= 2 ? linePts : routePts,
      // The stops BETWEEN the ends, pinned on the geometry the route passes
      // through (user request). The ends keep their numbered chips.
      stops: stopPts,
      // The end chip states the DESTINATION'S ORDINAL, not "the second thing
      // drawn" (user report 2026-11-27: this preview read 1·2 while the full
      // panel read 1·3 for the same route). `stopPts` is the WHOLE located
      // chain, ends included, so the destination's ordinal is the last stop's
      // own (`index + 1`) — never one past the count, which read 4 on a
      // three-stop out-and-back (user report 2026-11-28). Same formula the full
      // panel uses, so one route cannot carry two numbers on two surfaces.
      endLabel: (function () {
        var last = 0;
        for (var ei = 0; ei < stopPts.length; ei++) {
          if (stopPts[ei] && typeof stopPts[ei].index === 'number') {
            last = Math.max(last, stopPts[ei].index + 1);
          }
        }
        return last || (stopPts.length + 1);
      })(),
      fitPadding: [24, 24]
    });
  }

  window.TripMapPreviewCard = {
    TEMPLATE: TEMPLATE,
    refresh: refresh,
    refreshRouteDetails: refreshRouteDetails,
    initRouteMap: initRouteMap,
    initOriginMap: initOriginMap,
    calculateRoute: calculateRoute,
    // The shared decision behind both surfaces' Calculate/Save buttons.
    actionState: actionState
  };
})();
