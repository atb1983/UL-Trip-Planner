/* map.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
import { estimateArea, formatBytes, fitZoomWindow, readMapArea, windowForBbox } from '../../offline-readiness.mjs';
globalThis.tdReadSavedSuggestionRoutes = function tdReadSavedSuggestionRoutes() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    var raw = window.localStorage.getItem('td_saved_routes');
    if (!raw) return [];
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(function (r) { return r && r.name && !tdIsJunkWaypointName(r.name); })
      .map(function (r) {
        return {
          name: r.name,
          distance: (typeof r.distance === 'number' && r.distance > 0) ? r.distance : 0
        };
      });
  } catch (_) { return []; }
};

globalThis.tdReadSavedRoutes = function tdReadSavedRoutes() {
  if (typeof window !== 'undefined' && window.SavedRoutesPanel
      && typeof window.SavedRoutesPanel.getRoutes === 'function') {
    try { return window.SavedRoutesPanel.getRoutes() || []; } catch (_) { return []; }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      var raw = localStorage.getItem('td_saved_routes');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    }
  } catch (_) {}
  return [];
};

// The picker's list must never be older than the store (user report
// 2026-11-18: "I added a new route but this wasn't updated"). The panel keeps
// its own route list in memory, and a route created in the fullscreen map — or
// in another tab — lands in `td_saved_routes` without that list necessarily
// seeing it. Storage is the source of truth; the panel is only the fallback for
// a host that has no flat key at all.
globalThis.tdReadSavedRoutesFresh = function tdReadSavedRoutesFresh() {
  var stored = null;
  try {
    if (typeof localStorage !== 'undefined') {
      var raw = localStorage.getItem('td_saved_routes');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) stored = arr;
      }
    }
  } catch (_) { stored = null; }
  if (stored && stored.length) return stored;
  var fromPanel = [];
  try {
    if (typeof window !== 'undefined' && window.SavedRoutesPanel
        && typeof window.SavedRoutesPanel.getRoutes === 'function') {
      fromPanel = window.SavedRoutesPanel.getRoutes() || [];
    }
  } catch (_) { fromPanel = []; }
  return (fromPanel && fromPanel.length) ? fromPanel : (stored || fromPanel || []);
};

globalThis.tdRouteWaypointLabel = function tdRouteWaypointLabel(wp) {
  if (!wp) return '';
  if (wp.name && String(wp.name).trim() && !tdLooksLikeCoords(String(wp.name))) return String(wp.name).trim();
  if (typeof wp.lat === 'number' && typeof wp.lon === 'number') {
    return wp.lat.toFixed(3) + ', ' + wp.lon.toFixed(3);
  }
  return '';
};

// Saved routes store activities in -ing form (hiking/walking/running/cycling,
// plus the legacy 'bike'); the Trip Designer's form and i18n keys use the base
// forms (hike/walk/run/cycle). THE one mapping — every consumer that translates
// a route activity into designer vocabulary (labels, i18n keys, the activity
// radio group, the trip-name autofill) resolves it here so they cannot drift.
// Unknown/absent activities fall back to 'hike', matching the default meta.
globalThis.TD_ROUTE_ACTIVITY_DESIGNER_ID = {
  hiking: 'hike', walking: 'walk', running: 'run', cycling: 'cycle', bike: 'cycle'
};

globalThis.tdRouteActivityDesignerId = function tdRouteActivityDesignerId(act) {
  return TD_ROUTE_ACTIVITY_DESIGNER_ID[act] || TD_ROUTE_ACTIVITY_DESIGNER_ID.hiking;
};

/**
 * Render a saved route's duration for display. A route's `duration` is SECONDS
 * — the unit the Saved Routes panel and the PDF read through
 * RouteUiHelpers.fmtDuration. The designer's own tdFormatDuration() takes DAYS,
 * so passing a route duration there printed a 3h30m walk as "12600d". Route
 * surfaces must format through this helper (or the same shared formatter), and
 * the seconds-based fallback keeps a missing RouteUiHelpers from changing the
 * unit.
 */
globalThis.tdRouteDurationText = function tdRouteDurationText(route) {
  var secs = route && route.duration;
  if (typeof secs !== 'number' || !isFinite(secs) || secs <= 0) return '—';
  var uh = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (uh && typeof uh.fmtDuration === 'function') {
    try { return uh.fmtDuration(secs); } catch (_) { /* fall through */ }
  }
  // Local fallback mirrors the shared formatter's shape (hours + minutes) —
  // a minutes-only fallback rendered a 90-minute route as "90m" beside a
  // "1h 30m" elsewhere. The designer stays self-contained before the
  // RouteUiHelpers bridge boots.
  var mins = Math.round(secs / 60);
  if (mins < 60) return mins + 'm';
  var hrs = Math.floor(mins / 60), rem = mins % 60;
  return rem ? hrs + 'h ' + rem + 'm' : hrs + 'h';
};

/**
 * How long this route takes to COMPLETE when the route carries no duration of
 * its own (a manual chain, or an imported line with no time data).
 *
 * A READER of the app's one pace derivation — `atRouteFeasibility`, the seam the
 * Trip Score's Route row and the WHEN pace note both charge — so the card, that
 * note and the score can never quote three different walking times. The draft is
 * the score's own (`tdEnvScoreDraft`), which resolves distance through
 * `tdTripDistanceLabel.km` rather than trusting `state.distance`; the ROUTE then
 * wins on distance and ascent, because the card is about THIS line and a chain
 * the state has not absorbed yet would be graded at the old length.
 *
 * Returns '' when nothing can be graded, so callers keep their own fallback
 * instead of printing "0h 00m".
 */
globalThis.tdEstimatedRouteTimeText = function tdEstimatedRouteTimeText(route) {
  var st = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (!st) return '';
  var draft = null;
  var buildDraft = (typeof tdEnvScoreDraft === 'function') ? tdEnvScoreDraft
    : ((typeof window !== 'undefined' && typeof window.tdEnvScoreDraft === 'function')
      ? window.tdEnvScoreDraft : null);
  if (buildDraft) {
    try { draft = buildDraft(st); } catch (_) { draft = null; }
  }
  if (!draft) {
    draft = {
      distance: st.distance,
      activity: st.activity,
      durationDays: st.durationDays,
      ascent: st.ascent,
      intensity: st.intensity
    };
  }
  draft = Object.assign({}, draft);
  var km = Number(route && route.distance);
  if (isFinite(km) && km > 0) draft.distance = km;
  var ascentM = Number(route && route.ascent);
  if (isFinite(ascentM)) draft.ascent = ascentM;
  var check = null;
  try {
    if (typeof window !== 'undefined' && typeof window.atRouteFeasibility === 'function') {
      check = window.atRouteFeasibility(draft);
    }
  } catch (_) { check = null; }
  if (!check || !check.canScore) return '';
  // neededMin is the number the WHEN note quotes ("needs 37 h 41 m of walking");
  // movingMin keeps a worked case from going blank.
  var mins = Math.round(Number(check.neededMin) || Number(check.movingMin) || 0);
  if (!(mins > 0)) return '';
  // Formatted through the SAME route formatter as every other duration on this
  // card, so a derived time and a routed one cannot disagree about shape.
  var txt = tdRouteDurationText({ duration: mins * 60 });
  return (txt && txt !== '\u2014') ? txt : '';
};

globalThis.tdRouteActivityMeta = function tdRouteActivityMeta(act) {
  var meta = TD_ROUTE_ACTIVITY_META[act] || TD_ROUTE_ACTIVITY_META.hiking;
  var dictKey = 'designer.what.activity.' + tdRouteActivityDesignerId(act);
  return {
    ico: meta.ico,
    label: tdResolveBadgeText(dictKey, meta.label)
  };
};

globalThis.tdExtractElevationPoints = function tdExtractElevationPoints(route) {
  if (typeof window !== 'undefined' && window.ElevationProfile
      && typeof window.ElevationProfile.extractPoints === 'function') {
    return window.ElevationProfile.extractPoints(route);
  }
  return [];
};

globalThis.tdBuildRouteSparkline = function tdBuildRouteSparkline(route) {
  var pts = tdExtractElevationPoints(route);
  if (!pts || pts.length < 2) return '';
  // Shared sampling (js/elevation-profile.mjs) — same bar math the
  // SavedRoutesPanel uses; only the CSS classes are local.
  var sampled;
  if (typeof window !== 'undefined' && window.ElevationProfile
      && typeof window.ElevationProfile.sampleBars === 'function') {
    sampled = window.ElevationProfile.sampleBars(pts, 10);
  } else {
    sampled = [];
  }
  if (!sampled.length) return '';
  var bars = '';
  for (var b = 0; b < sampled.length; b++) {
    bars += '<span class="td-route-spark-bar" style="height:' + (3 + Math.round(sampled[b].norm * 11)) + 'px"></span>';
  }
  return '<span class="td-route-spark" aria-hidden="true">' + bars + '</span>';
};

globalThis.tdBuildRouteRow = function tdBuildRouteRow(route) {
  if (!route) return '';
  var meta = tdRouteActivityMeta(route.activity);
  var wps = route.waypoints || [];
  var name = String(route.name || tdResolveBadgeText('designer.route.untitled', 'Untitled Route'));
  // RT-3: unit-aware (the Units preference drives km/mi), never a hardcoded
  // ' km' literal — the row sits beside a feet/m elevation badge for users on
  // the imperial preference. tdFormatRouteDist delegates to RouteUiHelpers.
  var dist = (typeof tdFormatRouteDist === 'function')
    ? tdFormatRouteDist(route.distance)
    : (((typeof route.distance === 'number' && !isNaN(route.distance)) ? route.distance : 0).toFixed(1) + ' km');
  // Shared seconds-aware formatter (see tdRouteDurationText): routes carry a
  // duration in SECONDS, never days.
  var dur = tdRouteDurationText(route);
  var escId = tdEscapeHtml(String(route.id || ''));
  var escName = tdEscapeHtml(name);
  var _rowRU = (typeof window !== 'undefined' && window.RouteUiHelpers)
    || (typeof globalThis !== 'undefined' && globalThis.RouteUiHelpers)
    || null;
  var hasCalc = false;
  try {
    if (_rowRU && typeof _rowRU.routeStatsSource === 'function') {
      hasCalc = _rowRU.routeStatsSource(route) === 'calculated';
    } else if (_rowRU && typeof _rowRU.hasRouteLineGeometry === 'function') {
      hasCalc = !!_rowRU.hasRouteLineGeometry(route);
    } else {
      var _rfCoords = route && route.routeFeature && route.routeFeature.geometry && route.routeFeature.geometry.coordinates;
      hasCalc = (Array.isArray(_rfCoords) && _rfCoords.length >= 2) || (typeof (route && route.gpx) === 'string' && route.gpx.length > 0);
    }
  } catch (_) { hasCalc = false; }
  // What the row must ANSWER at a glance (user request 2026-11-19): whether the
  // route carries a calculated step-by-step list, how many waypoints and POIs it
  // has, and whether an offline copy exists. Each number comes from the same
  // seam the other route surfaces read — `routeSteps` for the steps, the
  // waypoints' own `pointType` for the POIs (a typed point IS a POI;
  // envelope.mjs counts them the same way) — so no surface invents its own
  // definition. The offline state is the one fact that needs a real read, so it
  // starts from the download marker and is refined by tdRefreshRouteCacheBadges.
  var stepsN = 0;
  try {
    if (_rowRU && typeof _rowRU.routeSteps === 'function') stepsN = (_rowRU.routeSteps(route) || []).length;
  } catch (_) { stepsN = 0; }
  var poiN = 0;
  for (var _wi = 0; _wi < wps.length; _wi++) {
    if (wps[_wi] && wps[_wi].pointType) poiN++;
  }
  // …PLUS THE PLACES DETECTED BESIDE THE LINE (user request 2026-11-26:
  // "mention here how many POIS are detected in the route"). The typed loop
  // answers only what someone TAGGED on the chain, so a manual start→finish
  // route always read zero beside a map full of pins. `routePoisNearby` is the
  // same shared 2 km rule the route facts chip, the map pill and the report
  // read; a place already tagged on the chain is not counted twice.
  if (_rowRU && typeof _rowRU.routePoisNearby === 'function' && wps.length >= 2) {
    try {
      var _nearHits = _rowRU.routePoisNearby(wps) || [];
      for (var _hi = 0; _hi < _nearHits.length; _hi++) {
        var _hp = _nearHits[_hi] && _nearHits[_hi].poi;
        if (!_hp || typeof _hp.lat !== 'number' || typeof _hp.lon !== 'number') continue;
        var _dup = false;
        for (var _ti = 0; _ti < wps.length; _ti++) {
          var _tw = wps[_ti] || {};
          if (typeof _tw.lat !== 'number' || typeof _tw.lon !== 'number') continue;
          // ~55 m: the same place tagged on the chain and kept in the library.
          if (Math.abs(_tw.lat - _hp.lat) < 0.0005 && Math.abs(_tw.lon - _hp.lon) < 0.0005) { _dup = true; break; }
        }
        if (!_dup) poiN++;
      }
    } catch (_) { /* no saved places — the tagged count stands */ }
  }
  var offKey = (route && route.mapCachedAt) ? 'designer.route.cached' : 'designer.route.notCached';
  var offLabel = tdResolveBadgeText(offKey, (route && route.mapCachedAt) ? 'Cached' : 'Not offline');
  return '<div class="td-route-row" role="option" data-route-id="' + escId + '" tabindex="0" aria-selected="false">' +
    '<div class="td-route-row-top">' +
      '<span class="td-route-row-ico" aria-hidden="true">' + meta.ico + '</span>' +
      '<span class="td-route-row-name">' + escName + '</span>' +
      '<span class="td-route-status" data-route-status="' + escId + '"' +
        ' data-calculated="' + (hasCalc ? 'true' : 'false') + '"' +
        ' data-cached="false">' +
        // The calculated marker is the 📋 clipboard, the SAME glyph the Saved
        // Routes row uses for the same fact (docs/saved-routes-and-map-view-
        // architecture.md §"The calculated marker moved to the offline badge"):
        // the two surfaces answer one question about the route's data, so the
        // inline checkmark SVG (which read as "done") is retired here too. The
        // 💾 offline badge that follows it is the other half of that pair.
        // The badge STATES the directions, it no longer disappears when they
        // are absent or when the CTA takes their place: a tick means the route
        // has step-by-step directions, grey means it does not (user request
        // 2026-11-22: "should say directions and a checkmark or grey if we
        // don't have them"). It used to vanish for two different reasons, so
        // "no badge" meant either "no directions" or "directions over there".
        '' +
        '<span class="td-route-status-item is-cache" title="' + tdEscapeHtml(tdResolveBadgeText('designer.route.cachedTitle', 'Cached offline')) + '" data-i18n-title="designer.route.cachedTitle" hidden><span aria-hidden="true">\uD83D\uDCBE</span> <span class="td-route-status-label" data-i18n="designer.route.cached">' + tdEscapeHtml(tdResolveBadgeText('designer.route.cached', 'Cached')) + '</span></span>' +
        '<span class="td-route-status-item is-partial" title="' + tdEscapeHtml(tdResolveBadgeText('designer.route.partialTitle', 'Partial offline coverage')) + '" data-i18n-title="designer.route.partialTitle" hidden><span aria-hidden="true">\u26A0\uFE0F</span> <span class="td-route-status-label" data-i18n="designer.route.partial">' + tdEscapeHtml(tdResolveBadgeText('designer.route.partial', 'Partial')) + '</span></span>' +
      '</span>' +
      '<button type="button" class="td-route-row-edit" data-route-id="' + escId + '" aria-label="' + tdEscapeHtml(tdResolveBadgeText('designer.routePicker.editAria', 'Open route in map')) + '" title="' + tdEscapeHtml(tdResolveBadgeText('designer.routePicker.editTitle', 'Edit route on map')) + '"><span aria-hidden="true">' + ((typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgPencil) || '✎') + '</span></button>' +
    '</div>' +
    '<div class="td-route-row-meta">' +
      '<span class="td-route-row-badge">' + meta.label + '</span>' +
      '<span class="td-route-row-stat">' + dist + '</span>' +
      '<span class="td-route-row-sep" aria-hidden="true">·</span>' +
      '<span class="td-route-row-stat">' + dur + '</span>' +
      '<span class="td-route-row-sep" aria-hidden="true">·</span>' +
      '<span class="td-route-row-stat">' + ((wps.length === 1)
        ? tdI18nFmt('designer.route.waypointsOne', '{n} waypoint', { n: 1 })
        : tdI18nFmt('designer.route.waypointsMany', '{n} waypoints', { n: wps.length })) + '</span>' +
      (poiN > 0
        ? '<span class="td-route-row-sep" aria-hidden="true">·</span>' +
          '<span class="td-route-row-stat td-route-row-stat--poi">' + (poiN === 1
            ? tdI18nFmt('designer.route.poisCountOne', '{n} POI', { n: 1 })
            : tdI18nFmt('designer.route.poisCount', '{n} POIs', { n: poiN })) + '</span>'
        : '') +
      (stepsN > 0
        ? '<span class="td-route-row-sep" aria-hidden="true">·</span>' +
          '<span class="td-route-row-stat td-route-row-stat--steps">' + ((stepsN === 1)
            ? tdI18nFmt('designer.route.stepsCountOne', '1 step', { n: 1 })
            : tdI18nFmt('designer.route.stepsCountMany', '{n} steps', { n: stepsN })) + '</span>'
        : '') +
      // Offline copy, stated in words (user request 2026-11-19: "if the route is
      // or not cached"). The marker answers immediately; the real tile-cache read
      // in tdRefreshRouteCacheBadges refines it to Cached / Partial (or back to
      // "Not offline" when the read rejects), so the row never claims coverage
      // it has not measured.
      '<span class="td-route-row-offline" data-td-offline-route="' + escId + '"' +
        ' data-state="' + ((route && route.mapCachedAt) ? 'cached' : 'none') + '">' +
        tdEscapeHtml(offLabel) + '</span>' +
      // Cache badge (offline-map §10.1): hydrated from the REAL SW tile
      // cache (never metadata) by tdRefreshRouteCacheBadges, which delegates to
      // the shared reader window.OfflineMapAction.hydrateBadges.
      '<span class="td-route-row-cache-badge" data-td-cache-route="' + escId + '" hidden title="' + tdEscapeHtml(tdResolveBadgeText('designer.routePicker.cacheAvailable', 'Available offline')) + '"></span>' +
    '</div>' +
    tdBuildRouteSparkline(route) +
  '</div>';
};

globalThis.tdRenderRouteList = function tdRenderRouteList(canvasEl, query) {
  if (!canvasEl) return;
  var list = canvasEl.querySelector('#td-route-list');
  var empty = canvasEl.querySelector('#td-route-picker-empty');
  if (!list) return;
  var routes = (typeof tdReadSavedRoutesFresh === 'function')
    ? tdReadSavedRoutesFresh() : tdReadSavedRoutes();
  query = (query || '').trim().toLowerCase();
  var filtered = [];
  for (var i = 0; i < routes.length; i++) {
    var r = routes[i];
    if (!query || String(r.name || '').toLowerCase().indexOf(query) !== -1) filtered.push(r);
  }
  if (filtered.length === 0) {
    list.innerHTML = '';
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  var html = '';
  for (var j = 0; j < filtered.length; j++) html += tdBuildRouteRow(filtered[j]);
  list.innerHTML = html;
  tdMarkRouteSelected(canvasEl);
  tdRefreshRouteCacheBadges(canvasEl);
};

// ── Trip-area offline cache (offline-map §12) ────────────────────────
// "Cache map for offline" for a trip that has NO saved route (manual
// waypoints / origin+destination only). Warms the trip's bbox through the
// same warmTilesForBbox path and persists a small manifest
// (td_trip_area_cache) so the UI can say "this trip's map is cached"
// without re-warming identical tiles. The tiles themselves are global (SW
// cache keyed by coordinate), so multiple trips share them for free.
var TD_AREA_CACHE_KEY = 'td_trip_area_cache';

globalThis.tdAreaCacheRead = function tdAreaCacheRead() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem(TD_AREA_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
};

globalThis.tdAreaCacheWrite = function tdAreaCacheWrite(rec) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TD_AREA_CACHE_KEY, JSON.stringify(rec || {}));
    }
  } catch (_) { /* best-effort */ }
};

// Resolve the trip's cache bbox: applied route → its waypoints; otherwise the
// trip's own chain (origin → intermediate stops → destination) through the SAME
// resolver the route calculation uses; otherwise origin alone with a modest pad
// (the §12.5 start-point+distance expansion). Returns [south, west, north,
// east] or null when there is nothing to cache yet.
//
// The chain comes from RouteUiHelpers.orderedTripPoints (user report: "when I
// change the Where section with manual start and destination it doesn't seem to
// be updated"). The hand-rolled resolution that used to live here read the
// destination through `_resolveDestCoords`, which returns a [lat, lon] ARRAY,
// while the caller tested `dest.lat`/`dest.lon` — so the destination was ALWAYS
// dropped, every named place was dropped with it (only `destinationLat/Lon`
// existed), and the bbox stayed origin-only however the user edited Where. One
// resolver means the area we cache is the chain we route — stop types, numeric
// strings, `destinationObj`/`originObj` and `destination-N*` keys included.
globalThis.tdTripCacheBbox = function tdTripCacheBbox(canvasEl) {
  if (!canvasEl) return null;
  var pts = [];
  var applied = canvasEl._tdRoute;
  if (applied && Array.isArray(applied.waypoints) && applied.waypoints.length) {
    pts = applied.waypoints;
  } else {
    // The trip the card measures: the host's published one when a non-Designer
    // surface mounted this card (the Active Trip never hydrates the Designer's
    // global store — see _canvasTripState in offline.mjs), else the Designer's.
    var state = (canvasEl.__tdTripState) || tdGetState();
    if (state) {
      var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
      if (RU && typeof RU.orderedTripPoints === 'function') {
        try { pts = RU.orderedTripPoints(state) || []; } catch (_) { pts = []; }
      }
      // Partial bootstrap (no RouteUiHelpers yet): the origin chain still
      // resolves through the designer's own helper, so a manual trip is not
      // silently uncacheable.
      if (!pts.length && typeof tdResolveOriginCoords === 'function') {
        var origin = tdResolveOriginCoords(state);
        if (origin && isFinite(origin.lat) && isFinite(origin.lon)) {
          pts.push({ lat: origin.lat, lon: origin.lon });
        }
      }
      // A trip built from a ROUTE can name both ends and still carry no
      // `originLat`/`destinationLat`: the coordinates live on the route
      // (inline or in the saved-route library). Without this fallback the
      // card said "Add a location to size the area" over a route the map was
      // already drawing (user report 2026-11: a round trip from a route).
      // `resolveActiveRoute` is the shared resolver, so the area is the chain
      // the preview plots — including a round trip's way back.
      if (!pts.length && RU && typeof RU.resolveActiveRoute === 'function') {
        try {
          var active = RU.resolveActiveRoute(state, { coordsOnly: true });
          if (active && Array.isArray(active.waypoints)) pts = active.waypoints;
        } catch (_) { pts = []; }
      }
      // A single point (e.g. origin/start only) is the START AREA, not the
      // route: a fixed 1.5 km box. It used to scale with the trip's distance,
      // so the same start point in a new trip produced a different bbox (and a
      // different zoom window) and the same place had to be downloaded again —
      // a route's area takes over the moment a second point exists.
      if (pts.length === 1) {
        var radiusKm = 1.5;
        var deg = Math.max(0.02, radiusKm * 0.009); // ~1km per 0.009° lat
        var o = pts[0];
        pts = [
          { lat: o.lat - deg, lon: o.lon - deg },
          { lat: o.lat + deg, lon: o.lon + deg }
        ];
      }
    }
  }
  if (!pts.length) return null;
  if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.bboxForPoints === 'function') {
    return window.mapLeaflet.bboxForPoints(pts);
  }
  return null;
};

// Estimate the tile + storage cost for a bbox (offline-map §12.5 step 2).
// avg ~15 KB per 256px tile at zoom 12–16.
// Pricing delegates to the shared seam (js/offline-readiness.mjs), which uses
// the SAME average tile size the download CTA paints (OfflineMapAction.
// AVG_TILE_BYTES). This used to be a second formula at 15 KB/tile, so the
// readiness card and the notice beside it could quote different sizes for the
// same area (user request: one offline section that agrees with itself).
// countTilesForBbox is documented as equal to tilesForBbox().length, so only
// the price changed.
// The window is part of the answer, not an implementation detail: the warm, the
// coverage probe and the manifest must all use the one the price was measured
// at, or the card can promise what the download never stores.
globalThis.tdCacheEstimate = function tdCacheEstimate(bbox) {
  var est = estimateArea(bbox);
  // The SAME area window the price was measured at, remembered per area.
  var win = (typeof windowForBbox === 'function') ? windowForBbox(bbox) : fitZoomWindow(bbox);
  return {
    count: est.tiles, kb: Math.round(est.bytes / 1024), tooLarge: est.tooLarge,
    minZoom: win.minZoom, maxZoom: win.maxZoom, fitZoom: win.fitZoom
  };
};

// Warm the trip area + persist the manifest. Reports progress on the
// button/banner via onProgress. Resolves { replayed-like } shape for the
// caller: { attempted, skipped, failed, cached, total } from warmTilesForBbox.
globalThis.tdCacheTripArea = function tdCacheTripArea(canvasEl, opts) {
  opts = opts || {};
  // Gate: offline support disabled — don't cache tiles.
  if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
    return Promise.reject(new Error('Offline support disabled'));
  }
  var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
  if (!canvasEl || typeof window === 'undefined' || !window.mapLeaflet
      || typeof window.mapLeaflet.warmTilesForBbox !== 'function') {
    return Promise.reject(new Error('Offline maps unavailable'));
  }
  var bbox = tdTripCacheBbox(canvasEl);
  if (!bbox) return Promise.reject(new Error('Nothing to cache yet'));
  // The SAME window the card priced and probed this area at (fit), unless the
  // caller knows better.
  var win = (typeof windowForBbox === 'function') ? windowForBbox(bbox, opts) : fitZoomWindow(bbox, opts);
  var est = estimateArea(bbox, win);
  if (est.tooLarge) return Promise.reject(new Error('Area too large'));
  // The coverage the card already read IS the work list: warming the gaps
  // instead of the whole bbox is what makes a second download of a mostly
  // stored area finish in seconds rather than re-fetch thousands of tiles.
  var knownMissing = Array.isArray(opts.urls) ? opts.urls
    : (Array.isArray(opts.missingUrls) ? opts.missingUrls : null);
  return window.mapLeaflet.warmTilesForBbox(bbox, {
    tileId: opts.tileId || 'osm',
    urls: knownMissing || undefined,
    minZoom: win.minZoom,
    maxZoom: win.maxZoom,
    onProgress: onProgress,
    onError: function (err) {
      if (typeof opts.onError === 'function') opts.onError(err);
    },
  }).then(function (result) {
    // Persist the manifest on ANY completion (partial counts as cached).
    tdAreaCacheWrite({
      bbox: bbox,
      cachedAt: Date.now(),
      zoomMin: win.minZoom,
      zoomMax: win.maxZoom,
      tileId: opts.tileId || 'osm',
    });
    return result;
  });
};

// ── Cache readiness banner (offline-map §12.5) ───────────────────────
// Proactively checks whether the trip's needed map area is cached and
// surfaces a dismissible warning BEFORE the user goes offline. Runs when a
// waypoint/route/distance/base-layer change happens (call sites: the
// location apply paths + tdWireWhere). Dismiss latch resets on the next
// trip change; the banner never blocks trip planning.
var _tdCacheReadinessDismissed = false;
var _tdCacheReadinessTimer = null;

/**
 * Paint the tile-cache notice. `cov` is a coverage read ({ state }) — either
 * this function's own probe or the Offline & freshness card's, which passes
 * its result in so ONE read serves both the row chip and this notice.
 */
function _tdPaintCacheNotice(canvasEl, cov) {
  var banner = canvasEl.querySelector('#td-cache-readiness');
  if (!banner) return;
  var ico = canvasEl.querySelector('[data-bind="td-cache-readiness-ico"]');
  var text = canvasEl.querySelector('[data-bind="td-cache-readiness-text"]');
  var est = canvasEl.querySelector('[data-bind="td-cache-readiness-est"]');
  var action = canvasEl.querySelector('#td-cache-readiness-action');
  if (!ico || !text || !est) return;
  // The control's RESTING state is painted here, on every notice render.
  // The click handler owns the progress label while it runs, so a paint only
  // restores the label when no warm is in flight (`data-td-warming`) — but it
  // always restores it afterwards, because the handler used to leave the button
  // disabled on "🔎 Verifying… N/N" forever once the banner had been re-shown
  // by a later re-render (user report: an un-clickable "Verifying…" button).
  _tdRestoreCacheAction(action);
  // …and the WHERE row's own Download control from the SAME reading, BEFORE any
  // of the early returns below: a dismissed notice, a stored area and an empty
  // trip all leave from here, and every one of them changes what the row owes
  // (a dismissal hands the download to the row; a stored area takes it away).
  _tdSyncAreaDownload(canvasEl, cov);
  if (_tdCacheReadinessDismissed) { banner.hidden = true; return; }
  var suffix = canvasEl.querySelector('[data-bind="td-cache-readiness-suffix"]');
  // No area → nothing to warn about. The card's row carries the "Add a location
  // to size the area" copy, and this notice's only honest sentence ("… {size}
  // needed.") has no size to quote: painting it anyway fell through to the
  // too-large copy below, so an EMPTY trip was told to "zoom in or reduce
  // distance" — advice with nothing to act on (user report, seen after clearing
  // the Where chain / Reset while a probe for the previous area was in flight).
  var bbox = tdTripCacheBbox(canvasEl);
  if (!bbox) { banner.hidden = true; return; }
  var state = (cov && cov.state) || 'missing';
  if (state === 'ready') state = 'cached'; // the card's vocabulary → the notice's
  if (state === 'cached') {
    // The card's own map row (and the route 💾 badges) carry the ready state:
    // a warning strip would be pure noise.
    banner.hidden = true;
    return;
  }
  var estInfo = tdCacheEstimate(tdTripCacheBbox(canvasEl));
  var estLabel = _tdCacheEstimateLabel(estInfo);
  banner.hidden = false;
  // A check that could not be MADE is not a verdict about the area: while the
  // app can still download, the control stays offered with its cost, because
  // "Unknown" plus no action left the user with no way to store the trip (user
  // report: "it says that unknown but the route is just not cached — it should
  // say not cached and an option to download it"). Only a build with no
  // download seam at all hides it.
  var canWarm = !!(typeof window !== 'undefined' && window.mapLeaflet
    && typeof window.mapLeaflet.warmTilesForBbox === 'function');
  if (state === 'unknown') {
    ico.textContent = '🚫';
    if (!canWarm) {
      _tdBannerText(text, est, suffix, tdResolveBadgeText('designer.where.cacheError', 'Could not check map cache'), '');
      if (action) action.hidden = true;
      return;
    }
    _tdBannerText(text, est, suffix, tdResolveBadgeText('designer.where.cacheUnchecked',
      'Could not check the map cache \u2014 {est} to store it anyway.'), estLabel);
  } else {
    ico.textContent = '⚠️';
    if (state === 'partial') {
      // PARTIAL quotes the share that is actually missing, not the area's whole
      // size: a download that stored 95% of a ~11 MB area is ~½ MB short, and the
      // old copy claimed the full 11 MB was missing (user report). The total stays
      // on the card's own row sub-line; the missing share is measured by the same
      // tiles × average-size arithmetic as the total beside it.
      var missingLabel = formatBytes((cov && typeof cov.missingBytes === 'number' && cov.missingBytes > 0)
        ? cov.missingBytes : 0) || estLabel;
      _tdBannerText(text, est, suffix, tdResolveBadgeText('designer.where.cachePartial', 'Map data incomplete offline — {est} missing.'), missingLabel);
    } else {
      _tdBannerText(text, est, suffix, tdResolveBadgeText('designer.where.cacheMissing', 'Map not available offline — {est} needed.'), estLabel);
      // WHY it asks again, measured from the cache: a brand-new area has no
      // stored tiles to reuse, so the download is the first one — not a repeat.
      // A partially stored area says how much is missing instead (above).
      if (cov && cov.reason === 'new' && suffix) {
        suffix.textContent = ' ' + tdResolveBadgeText('designer.where.cacheWhyNew',
          'This area has not been downloaded before.');
      }
    }
  }
  if (action) {
    // An in-flight warm OWNS the control — its label AND its disabled state.
    // _tdRestoreCacheAction already skips it, but this line used to undo that
    // by force-setting disabled = tooLarge, so a repaint during a download
    // re-enabled the button that the download was using (the "Verifying…"
    // control could be clicked again, and the label/progress line no longer
    // described the state of the control).
    var warming = typeof action.getAttribute === 'function'
      && action.getAttribute('data-td-warming') === '1';
    if (!warming) {
      action.hidden = estInfo.tooLarge;
      action.disabled = estInfo.tooLarge;
    }
  }
}

/**
 * Refresh the trip's map-cache state.
 *
 * With the Offline & freshness card mounted this DELEGATES to it: the card runs
 * the one coverage read, paints its map row, and hands the result back here —
 * so the card and the notice can never quote different coverage. Call sites
 * (tdWireWhere, the state-change subscriber, every location apply path) are
 * unchanged.
 *
 * @param {Element} canvasEl
 * @param {object} [precomputed] — coverage from the card ({ state }), the
 *   literal `null` for "nothing to probe" (plugin off / no area), or omitted
 *   to probe here (partial bootstrap without the card module).
 */
globalThis.tdRefreshCacheReadiness = function tdRefreshCacheReadiness(canvasEl, precomputed) {
  if (!canvasEl || typeof window === 'undefined') return;
  var banner = canvasEl.querySelector('#td-cache-readiness');
  if (!banner) return;
  // Gate: offline support disabled — hide the cache readiness banner.
  if (typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
    banner.hidden = true;
    // Nothing can be offered without offline support, row control included: this
    // is the state where the row's button must not sit there as a dead end.
    _tdSyncAreaDownload(canvasEl, { state: 'off' });
    return;
  }
  // Delegate BEFORE the plugin gate: the Offline & freshness card owns the
  // decision (a map plugin that is off must still render its row as
  // unavailable — with the gate first, the card would never render at all).
  if (precomputed === undefined && typeof tdRenderOfflineReadiness === 'function') {
    try { tdRenderOfflineReadiness(canvasEl, (canvasEl && canvasEl.__tdTripState) || null); } catch (_) { /* card fallback below */ }
    return;
  }
  if (typeof tdIsPluginEnabled === 'function' && !tdIsPluginEnabled('map')) {
    banner.hidden = true;
    _tdSyncAreaDownload(canvasEl, { state: 'off' });
    return;
  }
  if (precomputed === null) {
    banner.hidden = true;
    // "Nothing to probe" is not a verdict about coverage: it means the plugin is
    // off or there is no area at all, and neither leaves anything to download.
    _tdSyncAreaDownload(canvasEl, { state: 'off' });
    return;
  }
  if (precomputed) { _tdPaintCacheNotice(canvasEl, precomputed); return; }
  // Nothing placed yet → nothing to cache → hide.
  var bbox = tdTripCacheBbox(canvasEl);
  if (!bbox) { banner.hidden = true; return; }
  // checking state (brief), then the probe.
  var ico = canvasEl.querySelector('[data-bind="td-cache-readiness-ico"]');
  var text = canvasEl.querySelector('[data-bind="td-cache-readiness-text"]');
  var est = canvasEl.querySelector('[data-bind="td-cache-readiness-est"]');
  var action = canvasEl.querySelector('#td-cache-readiness-action');
  if (!ico || !text || !est) return;
  if (!_tdCacheReadinessDismissed) {
    banner.hidden = false;
    ico.textContent = '⏳';
    _tdBannerText(text, est, tdResolveBadgeText('designer.where.cacheChecking', 'Checking map cache…'), '');
    if (action) action.hidden = true;
  }
  if (_tdCacheReadinessTimer) clearTimeout(_tdCacheReadinessTimer);
  _tdCacheReadinessTimer = setTimeout(function () {
    if (typeof tdIsPluginEnabled === 'function' && !tdIsPluginEnabled('map')) {
      banner.hidden = true;
      return;
    }
    if (!window.mapLeaflet || typeof window.mapLeaflet.checkCacheCoverage !== 'function') {
      banner.hidden = true;
      return;
    }
    // The SHARED reader, not a second probe: it resolves the same fitted zoom
    // window and reports the coverage COUNTS beside the state, which is what
    // the partial sentence quotes as missing. A private `checkCacheCoverage`
    // call here reported only the state, so that sentence could not name the
    // missing share even though it was measured.
    Promise.resolve(readMapArea(bbox))
      .then(function (cov) { _tdPaintCacheNotice(canvasEl, cov); })
      .catch(function () { _tdPaintCacheNotice(canvasEl, { state: 'unknown' }); });
  }, 60);
};

// Set the banner sentence. The copy may embed {est}; the sentence is THREE
// flat sibling nodes (prefix / estimate / suffix), each written on its own node.
// A single node whose textContent is reassigned DETACHES its children — that is
// how the old nested markup lost the Download control, and how the estimate
// node disappeared after the first paint (the handler kept a reference to a
// node that was no longer in the tree, so the next update found nothing).
function _tdBannerText(textEl, estEl, suffixEl, sentence, estLabel) {
  if (!textEl) return;
  var parts = String(sentence).split('{est}');
  var showEst = !!(estEl && estLabel != null && String(estLabel).length > 0);
  textEl.textContent = parts[0] || '';
  if (estEl) {
    estEl.textContent = showEst ? String(estLabel) : '';
    estEl.hidden = !showEst;
  }
  if (suffixEl) suffixEl.textContent = parts[1] || '';
}

/**
 * Put the notice's action back into its resting state (Download map, enabled)
 * unless a warm owns it right now.
 *
 * The click handler writes "⏳ Caching… N/N" / "🔎 Verifying… N/N" and disables
 * the button; nothing used to undo that, so once the banner was re-shown by a
 * later re-render (a Where edit resets the dismiss latch) the user was left with
 * a dead "Verifying…" control that could never run again (user report). The
 * in-flight case is REAL state and travels on the element (`data-td-warming`),
 * so a repaint mid-download cannot clobber the progress line.
 */
function _tdRestoreCacheAction(action) {
  if (!action || typeof action.getAttribute !== 'function') return;
  if (action.getAttribute('data-td-warming') === '1') return;
  action.disabled = false;
  action.textContent = tdResolveBadgeText('designer.where.cacheDownload', 'Download map');
}

// ── The trip AREA's download controls (two entry points, one job) ───────
// The Offline & freshness notice has carried the trip-area download since the
// offline section was consolidated. The WHERE route action row now offers it too
// (user request: "id=td-route-actions we need to be able to download the map")
// — the row is where the route is being built, and the notice is unreachable
// whenever its card is collapsed or the user dismissed the strip, which left the
// trip with NO way to store its area (the ✕ latch lasts for the whole planning
// context).
//
// Everything about the job stays singular: ONE bbox (tdTripCacheBbox), ONE warm
// (tdCacheTripArea → the shared tile-cache seam), ONE progress/retry line, ONE
// verdict. Both controls are painted by the writers below, so neither can price
// or measure the area differently from the other — the failure mode that got the
// canvas map card's own download button retired.

/** The controls that can start this trip's area download. */
function _tdDlControls(canvasEl) {
  var out = [];
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return out;
  var notice = canvasEl.querySelector('#td-cache-readiness-action');
  if (notice) out.push(notice);
  var row = canvasEl.querySelector('#td-route-download');
  if (row) out.push(row);
  return out;
}

/**
 * Does the WHERE row need to be the surface that offers the trip-area download?
 *
 * ONE control per action on screen is the house rule (the same rule that keeps
 * exactly one Calculate and one Save between the map card and this row), so the
 * row's control is the FALLBACK: it appears while no other surface is offering
 * the same download, and stays out of the way while one is. Two surfaces can own
 * it — the notice (when its card is on screen and expanded) and the applied-route
 * chip's own OfflineMapAction control — and both MEASURE the same trip area, so
 * deferring to them costs the user nothing.
 */
function _tdAreaDownloadIsRowOwned(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return false;
  // The applied-route chip states the cache once, on a control that can also
  // delete it. It only counts while the chip it lives in is on screen: the
  // controller keeps painting its button while its container is hidden (an
  // inline calculated route hides the chip but not the button), and reading the
  // button's own flag alone would then hide the row's control with nothing
  // visible to replace it.
  var chipWrap = canvasEl.querySelector('#td-route-applied');
  var chipBtn = canvasEl.querySelector('[data-bind="td-route-cache"]');
  if (chipWrap && !chipWrap.hidden && chipBtn && !chipBtn.hidden) return false;
  // The card's notice carries the sentence AND the action together — but only
  // where the user can reach both. A collapsed card hides its body (the notice
  // is inside it) and dropdown-arrow state lives on the header's aria-expanded,
  // the same observable the disclosure itself reads.
  var card = canvasEl.querySelector('#td-canvas-offline');
  if (card && !card.hidden) {
    var head = card.querySelector('#td-off-head-toggle');
    var open = !head || typeof head.getAttribute !== 'function'
      || head.getAttribute('aria-expanded') !== 'false';
    if (open) return false;
  }
  return true;
}

/**
 * Paint the WHERE row's Download control from a coverage reading.
 *
 * Visibility is a MEASUREMENT, never a guess: the control appears only when
 * offline support is on, the map plugin is on, a device can warm tiles, the trip
 * has an area that a single warm could store, and the coverage read does not say
 * it is already stored. 'unknown' SHOWS it — a check that could not be made is
 * not a verdict (the notice makes the same call), and hiding the control there
 * would leave the user with no download path at all, which is the report the
 * notice's own copy was written for.
 *
 * @param {Element} canvasEl
 * @param {object|null} cov — the coverage read ({state}), or {state:'off'} for
 *   "there is nothing to offer" (plugin off, offline support off, no area) — the
 *   same value the notice painter receives.
 */
function _tdSyncAreaDownload(canvasEl, cov) {
  var btn = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-route-download') : null;
  if (!btn) return;
  // An in-flight download owns the control: its label, its disabled state and
  // its visibility are the job's (the same rule as the notice's action).
  if (typeof btn.getAttribute === 'function' && btn.getAttribute('data-td-warming') === '1') return;
  var allowed = !(typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function')
    || window.isOfflineSupportAllowed();
  var mapOn = (typeof tdIsPluginEnabled !== 'function') || !!tdIsPluginEnabled('map');
  var canWarm = !!(typeof window !== 'undefined' && window.mapLeaflet
    && typeof window.mapLeaflet.warmTilesForBbox === 'function');
  var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
  var est = bbox ? tdCacheEstimate(bbox) : null;
  var state = (cov && cov.state) || 'missing';
  // The card's vocabulary ('ready') → the notice's ('cached'), exactly as the
  // notice painter maps it: one area state, one meaning.
  if (state === 'ready') state = 'cached';
  var stored = (state === 'cached');
  var offerable = (state !== 'off') && !stored;
  var show = !!allowed && !!mapOn && canWarm && !!est && !est.tooLarge && offerable
    && _tdAreaDownloadIsRowOwned(canvasEl);
  btn.hidden = !show;
  btn.disabled = false;
  var label = tdResolveBadgeText('designer.where.cacheDownload', 'Download map');
  btn.textContent = label;
  // The cost belongs in the name/title, because this control has no sentence
  // beside it the way the notice's does (the notice writes '{est} needed').
  var size = est ? (formatBytes((est.kb || 0) * 1024) || '') : '';
  if (typeof btn.setAttribute === 'function') {
    var title = tdResolveBadgeText('designer.where.cacheDownloadTitle',
      'Download this trip\u2019s map area for offline use');
    if (size) title += ' \u00b7 ' + size;
    btn.setAttribute('title', title);
    btn.setAttribute('aria-label', size ? label + ' \u00b7 ' + size : label);
  }
}

/**
 * Run the ONE trip-area download behind BOTH controls.
 *
 * Extracted from the notice's own click handler when the WHERE row gained its
 * control (user request): a second copy of this flow would be a second warm, a
 * second label protocol and a second set of failure verdicts for one job. Both
 * controls are armed together (same progress line, both disabled) so a press on
 * either shows the job that is really running and neither can start a second one.
 */
/**
 * Re-paint the row's control for a change that moves the OWNERSHIP rule without
 * moving the coverage: collapsing or expanding the Offline & freshness card
 * (its notice — sentence AND action — is only reachable while the card is open).
 *
 * The input is the card's own published measurement, the `td-off-map-state`
 * chip's `data-state`, so this stays ONE reading rather than a second probe. A
 * state the card has not reached yet (`checking`, an absent chip) leaves the
 * control exactly as it was: moving it on a hunch is how a control appears and
 * disappears while the one measurement it should follow is still travelling.
 */
globalThis.tdRefreshAreaDownloadControl = function tdRefreshAreaDownloadControl(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var chip = canvasEl.querySelector('[data-bind="td-off-map-state"]');
  var state = (chip && typeof chip.getAttribute === 'function')
    ? chip.getAttribute('data-state') : null;
  if (!state || state === 'checking') return;
  _tdSyncAreaDownload(canvasEl, { state: state });
};

function _tdRunAreaDownload(canvasEl, btn) {
  if (!canvasEl || !btn) return;
  var controls = _tdDlControls(canvasEl);
  var arm = function (phase, done, total) {
    var verifying = phase === 'verifying';
    var line = (verifying ? '\uD83D\uDD0E ' : '\u23F3 ')
      + tdResolveBadgeText(verifying ? 'designer.where.verifying' : 'designer.where.caching',
        verifying ? 'Verifying\u2026' : 'Caching\u2026');
    if (typeof done === 'number' && typeof total === 'number') line += ' ' + done + '/' + total;
    for (var i = 0; i < controls.length; i++) {
      var c = controls[i];
      c.disabled = true;
      // The warm owns the label until it settles; every repaint of this notice
      // (the card re-probing, a Where edit) must leave the progress line alone.
      if (typeof c.setAttribute === 'function') {
        c.setAttribute('data-td-warming', '1');
        c.setAttribute('aria-busy', 'true');
      }
      c.textContent = line;
    }
  };
  var disarm = function (retry) {
    for (var i = 0; i < controls.length; i++) {
      var c = controls[i];
      c.disabled = false;
      if (typeof c.removeAttribute === 'function') {
        c.removeAttribute('data-td-warming');
        c.removeAttribute('aria-busy');
      }
      if (retry) {
        c.textContent = '\u21BB ' + tdResolveBadgeText('designer.where.cacheRetry', 'Retry');
      }
    }
  };
  var toast = function (key, fallback, level) {
    if (typeof window !== 'undefined' && window.globalShowToast) {
      try { window.globalShowToast(tdResolveBadgeText(key, fallback), level || 'error'); } catch (_) {}
    }
  };

  var proceed = function () {
    arm('caching');
    tdCacheTripArea(canvasEl, {
      // Two phases (see warmTilesForBbox): tile fetching, then the slower cache
      // verification — surfaced separately so the label never looks frozen on the
      // last warm count.
      onProgress: function (done, total, phase) { arm(phase, done, total); },
    }).then(function (result) {
    // Fail closed, like the shared controller: a device with no tile store and a
    // warm that stored nothing must NOT be announced as "cached". (This used to
    // fall through to the success toast whenever no worker was controlling the
    // document.)
    function refused(key, fallback) {
      disarm(true);
      try { if (typeof window !== 'undefined' && typeof window.tdSetOfflineCacheJobStatus === 'function') window.tdSetOfflineCacheJobStatus(canvasEl, 'error', tdResolveBadgeText(key, fallback)); } catch (_) {}
      toast(key, fallback);
      if (typeof tdRenderOfflineReadiness === 'function') {
        try { tdRenderOfflineReadiness(canvasEl, (canvasEl && canvasEl.__tdTripState) || null); } catch (_) {}
      } else {
        tdRefreshCacheReadiness(canvasEl);
      }
    }
    // Deadline hit — the warm always settles now, so report it and offer Retry
    // rather than leaving the button on "Caching…" forever.
    if (result && result.timedOut) {
      return refused('designer.where.cacheTimeout', 'Map download timed out — try again');
    }
    if (result && result.cacheUnavailable) {
      return refused('designer.where.cacheUnavailable', 'Offline maps are not available on this device');
    }
    var verified = (result && typeof result.verified === 'number') ? result.verified : null;
    if (verified === 0) {
      return refused('designer.where.cacheStoreFailed',
        'The map could not be stored for offline use — try again');
    }
    toast('designer.where.cacheDone', 'Map cached for offline use', 'success');
    try { if (typeof window !== 'undefined' && typeof window.tdSetOfflineCacheJobStatus === 'function') window.tdSetOfflineCacheJobStatus(canvasEl, 'success', tdResolveBadgeText('designer.where.cacheDone', 'Map cached for offline use')); } catch (_) {}
    try { if (typeof window !== 'undefined' && typeof window.tdMarkOfflineCacheCurrent === 'function') window.tdMarkOfflineCacheCurrent(canvasEl); } catch (_) {}
    _tdCacheReadinessDismissed = true;
    var banner = canvasEl.querySelector('#td-cache-readiness');
    if (banner) banner.hidden = true;
    tdRefreshRouteCacheBadges(canvasEl);
    // …and MEASURE again. Hiding the notice is not a measurement: the card's map
    // row kept the pre-download reading ("Not cached" / "Partial") until
    // something unrelated re-rendered the card, so a finished download looked
    // like it had done nothing (user report: "just downloaded the map
    // successfully but it says that it is partially downloaded").
    disarm(false);
    // Forget the pre-download reading and look again: a re-render alone would
    // reuse it, because the AREA is unchanged even though its coverage is not
    // (see tdRefreshOfflineReadiness).
    if (typeof tdRefreshOfflineReadiness === 'function') tdRefreshOfflineReadiness(canvasEl);
    else if (typeof tdRenderOfflineReadiness === 'function') tdRenderOfflineReadiness(canvasEl);
    else if (typeof tdRefreshCacheReadiness === 'function') tdRefreshCacheReadiness(canvasEl);
    }).catch(function (err) {
      disarm(true);
      var msg = (err && err.message) ? String(err.message) : '';
      var key = 'designer.where.cacheFailed';
      var fallback = 'Could not cache the map — try again';
      var noLocation = false;
      if (/Offline maps unavailable/i.test(msg)) { key = 'designer.where.cacheUnavailable'; fallback = 'Offline maps are not available on this device'; }
      else if (/Nothing to cache yet/i.test(msg)) { key = 'designer.offline.map.none'; fallback = 'Add a location to size the area'; noLocation = true; }
      else if (/Area too large/i.test(msg)) { key = 'designer.where.cacheTooLarge'; fallback = 'Area too large — zoom in or reduce distance'; }
      else if (/Offline support disabled/i.test(msg)) { key = 'designer.where.cacheUnavailable'; fallback = 'Offline maps are not available on this device'; }
      else if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) {
        key = 'designer.where.cacheFailedOffline';
        fallback = 'Could not cache the map — check your connection';
      }
      // "Nothing to cache yet" is a STATE the card's map row states itself, not
      // a job result (user report 2026-11: an error line saying "Add a location
      // to size the area" outlived the location the user then set). Do not
      // record it as an error; the map row is the one place that says it.
      try {
        if (typeof window !== 'undefined' && typeof window.tdSetOfflineCacheJobStatus === 'function') {
          if (noLocation) window.tdSetOfflineCacheJobStatus(canvasEl, 'idle', '');
          else window.tdSetOfflineCacheJobStatus(canvasEl, 'error', tdResolveBadgeText(key, fallback), '');
        }
      } catch (_) {}
      toast(key, fallback);
      if (typeof tdRenderOfflineReadiness === 'function') {
        try { tdRenderOfflineReadiness(canvasEl, (canvasEl && canvasEl.__tdTripState) || null); } catch (_) {}
      } else {
        tdRefreshCacheReadiness(canvasEl);
      }
    });
  };

  // Metered/cellular guard: warn before large map downloads.
  try {
    var bbox = (typeof tdTripCacheBbox === 'function') ? tdTripCacheBbox(canvasEl) : null;
    var est = bbox && typeof tdCacheEstimate === 'function' ? tdCacheEstimate(bbox) : null;
    var bytes = est ? ((typeof est.bytes === 'number') ? est.bytes : ((est.kb || 0) * 1024)) : 0;
    var cellular = !!(typeof window !== 'undefined' && window.NetworkMonitor && typeof window.NetworkMonitor.isCellular === 'function' && window.NetworkMonitor.isCellular());
    var large = bytes >= 5 * 1024 * 1024; // warn on cellular for meaningful downloads
    if (cellular && large) {
      var sizeLabel = (typeof formatBytes === 'function') ? formatBytes(bytes) : (est && est.kb ? (est.kb + ' KB') : '');
      var title = tdResolveBadgeText('designer.offline.meteredTitle', 'Use mobile data for map download?');
      var body = (tdResolveBadgeText('designer.offline.meteredBody', 'Downloading this map area may use about {size} on a cellular/metered connection. Continue?') || '').replace('{size}', sizeLabel || 'a large amount of data');
      var confirmLabel = tdResolveBadgeText('designer.offline.meteredConfirm', 'Download anyway');
      var cancelLabel = tdResolveBadgeText('designer.offline.meteredCancel', 'Not now');
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: title,
          message: body,
          confirmLabel: confirmLabel,
          cancelLabel: cancelLabel,
          onConfirm: function () { proceed(); }
        });
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialog === 'function') {
        window.globalShowConfirmDialog(title, body, confirmLabel, cancelLabel, function () { proceed(); });
        return;
      }
    }
  } catch (_) { /* fall through */ }
  proceed();
}

// Human-readable storage estimate (offline-map §12.5). Formatting is the
// SHARED seam (js/offline-readiness.mjs → formatBytes), so this notice and the
// readiness card's map row always print the same size for the same area.
function _tdCacheEstimateLabel(est) {
  // "Too large" and "nothing measured" are different answers, and only one of
  // them is advice: an absent estimate must NOT borrow the too-large copy (that
  // is how an empty trip was told to zoom in — see the caller's no-area guard,
  // which is the real fix; this keeps the two apart for any future caller).
  if (!est) return '';
  if (est.tooLarge) return tdResolveBadgeText('designer.where.cacheTooLarge', 'Area too large — zoom in or reduce distance');
  return formatBytes((est.kb || 0) * 1024) || '';
}

// Wire the banner's Download + dismiss actions (called once from tdWireWhere).
globalThis.tdWireCacheReadiness = function tdWireCacheReadiness(canvasEl) {
  if (!canvasEl) return;
  var banner = canvasEl.querySelector('#td-cache-readiness');
  if (!banner) return;
  // BOTH controls that can start this trip's area download are wired here, to
  // ONE handler (see _tdRunAreaDownload): the notice's action and the WHERE
  // row's Download map. Sharing the handler is what keeps the job singular — one
  // warm, one progress line, one verdict — however the user starts it.
  var controls = _tdDlControls(canvasEl);
  for (var ci = 0; ci < controls.length; ci++) {
    (function (btn) {
      if (btn.getAttribute('data-wired') !== null) return;
      btn.setAttribute('data-wired', '');
      btn.addEventListener('click', function () { _tdRunAreaDownload(canvasEl, btn); });
    })(controls[ci]);
  }
  var close = canvasEl.querySelector('#td-cache-readiness-close');
  if (close && close.getAttribute('data-wired') === null) {
    close.setAttribute('data-wired', '');
    close.addEventListener('click', function () {
      _tdCacheReadinessDismissed = true;
      banner.hidden = true;
    });
  }
};

// Reset the dismiss latch when the trip changes (new waypoint / route /
// distance) so the banner can re-appear for a NEW planning context.
globalThis.tdCacheReadinessReset = function tdCacheReadinessReset() {
  _tdCacheReadinessDismissed = false;
};

// Hydrate every [data-td-cache-route] badge from the REAL SW tile cache
// (💾 cached / ⚠️ partial / hidden missing) — never from persisted metadata
// (offline-map §0.5) — through the SHARED coverage reader
// (window.OfflineMapAction.hydrateBadges), the same read the Saved Routes rows
// use, so "cached" means one thing app-wide and the same route is read once.
// A route with no download marker (mapCachedAt) keeps its badge hidden: the SW
// tile cache also holds tiles from ordinary browsing, so coverage alone must
// not claim an offline copy. Async + idempotent; safe after any render.
globalThis.tdRefreshRouteCacheBadges = function tdRefreshRouteCacheBadges(canvasEl) {
  if (!canvasEl || typeof window === 'undefined' || !window.OfflineMapAction
    || typeof window.OfflineMapAction.hydrateBadges !== 'function') return;
  var byId = {};
  var routes = tdReadSavedRoutes();
  for (var i = 0; i < routes.length; i++) {
    if (routes[i] && routes[i].id != null) byId[String(routes[i].id)] = routes[i];
  }
  // Mirror the resolved badge state onto the inline status dots that sit next
  // to each row's edit button (`[data-route-status]`).
  //
  // This block used to sit AFTER a bare `return hydrateBadges(...)`, which made
  // every line of it unreachable: the dots were never updated, so a route with a
  // real offline copy still read as uncached in the designer's row. It cannot
  // simply move above the call either — `hydrateBadges` paints the badges
  // ASYNCHRONOUSLY (one shared `isRouteCached` read per route, resolved through
  // Promise.all), and this block READS that painted state (`badgeEl.hidden` /
  // `.cached` / `.partial`). Running it synchronously would read the PREVIOUS
  // render's badges. So it runs when the promise settles, on both outcomes: a
  // failed read resets the badges, and the dots must follow that too.
  var syncStatusDots = function () {
    var statusEls = canvasEl.querySelectorAll('[data-route-status]');
    for (var j = 0; j < statusEls.length; j++) {
      var el = statusEls[j];
      var rid = el.getAttribute('data-route-status');
      var rt = byId[String(rid)] || null;
      var cached = !!(rt && rt.mapCachedAt);
      el.setAttribute('data-cached', cached ? 'true' : 'false');
      var cacheItem = el.querySelector('.td-route-status-item.is-cache');
      var partialItem = el.querySelector('.td-route-status-item.is-partial');
      // Read the existing cache badge text to determine actual state
      var badgeEl = canvasEl.querySelector('.td-route-row-cache-badge[data-td-cache-route="' + rid + '"]');
      var isCached = badgeEl && !badgeEl.hidden && badgeEl.classList.contains('cached');
      var isPartial = badgeEl && !badgeEl.hidden && badgeEl.classList.contains('partial');
      if (cacheItem) cacheItem.hidden = !isCached;
      if (partialItem) partialItem.hidden = !isPartial;
      // The worded offline chip follows the measured state, so the row states
      // Cached / Partial / Not offline from the real tile cache rather than the
      // download marker that painted it first.
      var offEl = canvasEl.querySelector('.td-route-row-offline[data-td-offline-route="' + rid + '"]');
      // `setAttribute` is the guard, not `offEl` alone: a host without the full
      // element surface (the test sandbox) hands back a plain object, and the
      // dots must not throw over a chip the host never rendered.
      if (offEl && typeof offEl.setAttribute === 'function') {
        var offState = isCached ? 'cached' : (isPartial ? 'partial' : 'none');
        var offKey = offState === 'cached' ? 'designer.route.cached'
          : (offState === 'partial' ? 'designer.route.partial' : 'designer.route.notCached');
        var offFallback = offState === 'cached' ? 'Cached' : (offState === 'partial' ? 'Partial' : 'Not offline');
        offEl.setAttribute('data-state', offState);
        offEl.textContent = tdResolveBadgeText(offKey, offFallback);
      }
    }
  };
  var painted = window.OfflineMapAction.hydrateBadges({
    root: canvasEl,
    selector: '[data-td-cache-route]',
    attr: 'data-td-cache-route',
    baseClass: 'td-route-row-cache-badge',
    resolveRoute: function (id) { return byId[String(id == null ? '' : id)] || null; },
    // Read against the tile window the route was actually warmed with (persisted
    // on the record), so a non-OSM basemap or custom zoom is still detected.
    optsFor: function (route) {
      return {
        tileId: (route && route.mapCacheTileId) || 'osm',
        minZoom: (route && route.mapCacheZoomMin) || 12,
        maxZoom: (route && route.mapCacheZoomMax) || 16
      };
    },
    hasDownloadMarker: function (route) { return !!(route && route.mapCachedAt); },
    t: tdResolveBadgeText,
    keys: {
      available: 'designer.routePicker.cacheAvailable',
      partial: 'designer.routePicker.cachePartial'
    }
  });
  if (painted && typeof painted.then === 'function') {
    painted.then(syncStatusDots, syncStatusDots);
  } else {
    // A seam that painted synchronously (or returned nothing) still owes the
    // dots a sync, or they would keep the previous render's state.
    syncStatusDots();
  }
  return painted;
};

globalThis.tdMarkRouteSelected = function tdMarkRouteSelected(canvasEl) {
  if (!canvasEl) return;
  var rows = canvasEl.querySelectorAll('#td-route-list .td-route-row');
  var sel = canvasEl._tdSelectedRouteId;
  for (var i = 0; i < rows.length; i++) {
    var on = rows[i].getAttribute('data-route-id') === sel;
    rows[i].classList.toggle('selected', on);
    rows[i].setAttribute('aria-selected', on ? 'true' : 'false');
  }
  var useBtn = canvasEl.querySelector('#td-route-use');
  if (useBtn) useBtn.disabled = !sel;
};

globalThis.tdOpenRoutePicker = function tdOpenRoutePicker(canvasEl) {
  if (!canvasEl) return;
  var picker = canvasEl.querySelector('#td-route-picker');
  if (!picker) return;
  picker.hidden = false;
  void picker.offsetWidth;
  picker.classList.add('open');
  // Keep the list live while the drawer is open: a route saved from the
  // fullscreen map returns focus to the page, and another tab changes the
  // store — both must repaint the rows instead of leaving the stale list (user
  // report 2026-11-18). Bound once; the closure holds the shell canvas node,
  // which persists across designer remounts (same pattern as the Escape
  // listener below).
  if (!globalThis._tdRouteListSyncBound) {
    globalThis._tdRouteListSyncBound = true;
    var _tdRefreshOpenList = function () {
      var p = canvasEl && canvasEl.querySelector ? canvasEl.querySelector('#td-route-picker') : null;
      if (!p || p.hidden) return;
      var s = canvasEl.querySelector('#td-route-search');
      try { tdRenderRouteList(canvasEl, s ? s.value : ''); } catch (_) { /* the rows stand */ }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', _tdRefreshOpenList);
      window.addEventListener('storage', function (ev) {
        if (!ev || !ev.key || ev.key === 'td_saved_routes') _tdRefreshOpenList();
      });
    }
  }
  var search = canvasEl.querySelector('#td-route-search');
  if (search) {
    search.value = '';
    if (typeof search.focus === 'function') { try { search.focus(); } catch (_) {} }
  }
  tdRenderRouteList(canvasEl, '');
  if (!_tdRoutePickerEscapeBound) {
    globalThis._tdRoutePickerEscapeBound = true;
    // Bound once for the page's lifetime; the closure keeps the designer's
    // canvasEl. Safe here because the shell canvas NODE persists across
    // designer remounts (innerHTML is swapped, the node is not), so the
    // captured element stays the live drawer host. Mirrors the location
    // picker's bound-once Escape pattern.
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        var p = canvasEl && canvasEl.querySelector ? canvasEl.querySelector('#td-route-picker') : null;
        if (p && p.classList.contains('open')) tdCloseRoutePicker(canvasEl);
      }
    });
  }
};

globalThis.tdCloseRoutePicker = function tdCloseRoutePicker(canvasEl) {
  if (!canvasEl) return;
  var picker = canvasEl.querySelector('#td-route-picker');
  if (!picker) return;
  picker.classList.remove('open');
  setTimeout(function () {
    if (picker && !picker.classList.contains('open')) picker.hidden = true;
  }, 350);
};

globalThis.tdSelectRoute = function tdSelectRoute(canvasEl, id) {
  if (!canvasEl || !id) return;
  canvasEl._tdSelectedRouteId = id;
  tdMarkRouteSelected(canvasEl);
};

globalThis.tdApplyRoute = function tdApplyRoute(canvasEl, route) {
  if (!canvasEl || !route) return;
  var wps = route.waypoints || [];
  if (wps.length === 0) return;
  var state = tdGetState();
  // A TRIP-LOCAL record (no library id — the save's buildTripRoute output, or
  // a calculation) is DERIVED from this very chain, so applying one publishes
  // it as the loaded route WITHOUT the library takeover: it never rewrites the
  // trip's fields, and its handle publishes only AFTER the chain fill below —
  // every tdSetField there runs tdInvalidateInlineRoute, which drops an
  // applied inline handle on each location write and would kill it mid-apply.
  // A library route keeps its long-standing behavior (handle first; an id is
  // immune to that invalidation). Both shapes then paint the SAME surfaces —
  // the applied chip owns WHERE, the pills chain stands down (user decision
  // 2026-09: reopening shows the trip's route "exactly like a loaded route").
  var isInline = !route.id;
  // Drop any baseline left by a PREVIOUS apply before publishing this one: the
  // chain fill below calls tdInvalidateInlineRoute on every field write, and a
  // stale baseline would make those writes look like an edit and kill the route
  // mid-apply. A null baseline means "cannot prove staleness", so it is kept.
  canvasEl._tdRouteChainSig = null;
  if (!isInline) canvasEl._tdRoute = route;
  if (state) {
    state.routeId = route.id || '';
    state.routeName = route.name || tdResolveBadgeText('designer.route.untitled', 'Untitled Route');
    // A library apply replaces any inline calculated route — the two live in
    // mutually exclusive slots (routeId ⇄ state.route), never both. An inline
    // record IS this trip's route and IS what we are applying, so it stays.
    state.route = isInline ? route : null;
  }
  // Route-derived trip fields (user request): a loaded route knows its own
  // distance, activity and name, so applying it must populate the trip form
  // instead of leaving Details/What blank while the applied chip shows the
  // numbers. LIBRARY ONLY — an inline record derived from these very fields
  // must never echo back into them (the same route-slot-only rule
  // tdApplyCalculatedRoute follows). Before changing anything, snapshot the
  // current values on the canvas element (NOT on state — the draft is
  // persisted, this must not be) so removing the route is a clean round trip
  // that cannot eat a value the user entered before loading a route.
  if (state && !isInline && !canvasEl._tdRouteFieldBackup) {
    // `before` = the trip as the user left it; `applied` records only the
    // fields this route actually took over (filled in below).
    canvasEl._tdRouteFieldBackup = {
      before: {
        distance: state.distance,
        activity: state.activity,
        tripName: state.tripName,
        tripNameAuto: state.tripNameAuto,
        ascent: state.ascent
      },
      applied: {}
    };
  }
  var _routeApplied = (canvasEl._tdRouteFieldBackup && canvasEl._tdRouteFieldBackup.applied) || null;
  if (state && !isInline) {
    // Distance: the route is the source of truth while it is applied.
    if (typeof route.distance === 'number' && isFinite(route.distance) && route.distance > 0) {
      tdSetField(canvasEl, 'distance', route.distance);
      if (_routeApplied) _routeApplied.distance = route.distance;
      if (typeof tdRefreshDetailPillLabels === 'function') tdRefreshDetailPillLabels(canvasEl);
    }
    // Activity: while a library route is APPLIED it owns the activity — the
    // route states what it was made for, so loading one takes it over instead
    // of leaving whatever activity the trip had before (a hiking track read
    // "trail run" because the earlier choice was never overwritten: user
    // report 2026-11-20). Removing the route restores the trip's own choice
    // from `_tdRouteFieldBackup`, which already snapshots `activity`. It must
    // be written in DESIGNER vocabulary ('hike', not the route's 'hiking'):
    // the form, the gear/intensity logic and the name autofill all key off the
    // base form, so storing the route's -ing id left the trip with an activity
    // nothing downstream recognised (and no radio option to show for it).
    if (route.activity) {
      var _actId = tdRouteActivityDesignerId(route.activity);
      // An unmapped/unknown activity states nothing — never blank a valid choice.
      if (_actId) {
        tdSetField(canvasEl, 'activity', _actId);
        tdSyncActivityGrid(canvasEl, _actId);
        if (_routeApplied) _routeApplied.activity = _actId;
      }
    }
    // Trip name: same rule — never clobber a name the user typed, but replace
    // the auto-generated placeholder with the route's real name. Order
    // matters: write the INPUT first. Every state write emits synchronously to
    // the store's listeners, and tdRefreshCompletion → tdAutoGenerateTripName
    // re-derives + rewrites state.tripName when the input still holds the old
    // auto-name. With the input already carrying the route name the autofill
    // stands down (it never overrides a name it did not generate).
    var _routeName = String(route.name || '').trim();
    if (_routeName && (!state.tripName || state.tripNameAuto === true)) {
      var _nameInput = canvasEl.querySelector('#td-trip-name');
      if (_nameInput) _nameInput.value = _routeName;
      // A route name is NOT a placeholder: exports/archive must keep it.
      // NOTE: do not touch globalThis.tdAutoTripName here — that is the
      // autofill's "last generated" marker, and marking the route name as if
      // the autofill produced it would let tdAutoGenerateTripName overwrite it
      // with a derived placeholder on the very next refresh.
      state.tripNameAuto = false;
      state.tripName = _routeName;
      if (_routeApplied) _routeApplied.tripName = _routeName;
    }
  }
  // Fill the chain from waypoints (origin → stops → end point).
  tdSetField(canvasEl, 'origin', tdRouteWaypointLabel(wps[0]));
  if (wps.length > 1) {
    tdSetField(canvasEl, 'destination', tdRouteWaypointLabel(wps[wps.length - 1]));
  } else {
    // Single-waypoint route: never inherit a stale end point from an
    // earlier route or manual entry.
    tdSetField(canvasEl, 'destination', '');
    if (state) state.destination = '';
  }
  // Location COORDINATES come from the route's own waypoints. The labels
  // above may be place names, and a name never carries coords, so without
  // this the trip kept the home-location coords the mount had prefilled — a
  // trip whose origin label read "Trailhead" but whose stored lat/lon
  // pointed at home. ActiveTripView (and the conditions preview) read
  // originLat/Lon + destinationLat/Lon, so those must describe the same
  // place the labels name. The route's elevation rides along too: its total
  // `ascent` backs ActiveTripView's hero/debrief/map-ascent, and the
  // first/last waypoint elevations back the map card's start/end labels.
  if (state) {
    var _oWp = wps[0];
    if (_oWp && typeof _oWp.lat === 'number' && typeof _oWp.lon === 'number') {
      state.originLat = _oWp.lat;
      state.originLon = _oWp.lon;
      state.originObj = { lat: _oWp.lat, lon: _oWp.lon };
      if (typeof _oWp.elev === 'number') state.startElev = _oWp.elev;
    }
    var _dWp = wps.length > 1 ? wps[wps.length - 1] : null;
    if (_dWp && typeof _dWp.lat === 'number' && typeof _dWp.lon === 'number') {
      state.destinationLat = _dWp.lat;
      state.destinationLon = _dWp.lon;
      state.destinationObj = { lat: _dWp.lat, lon: _dWp.lon };
      if (typeof _dWp.elev === 'number') state.endElev = _dWp.elev;
    }
    if (typeof route.ascent === 'number' && isFinite(route.ascent) && route.ascent > 0) {
      state.ascent = route.ascent;
      if (_routeApplied) _routeApplied.ascent = route.ascent;
    }
  }
  // Middle waypoints → extra stops (dedupe the pill list first).
  var extraContainer = canvasEl.querySelector('#td-extra-dests');
  if (extraContainer) extraContainer.innerHTML = '';
  if (state) state.destinations = [];
  for (var i = 1; i < wps.length - 1; i++) {
    tdAddExtraDestination(canvasEl);
    tdSetField(canvasEl, 'destination-' + i, tdRouteWaypointLabel(wps[i]));
    // Explicit state sync (belt-and-braces): tdSetField updates
    // state.destinations via the hidden input; setting it directly here
    // too keeps the array authoritative even where the input lookup is
    // unavailable (test sandboxes without the dynamically-created input).
    if (state && state.destinations) state.destinations[i - 1] = tdRouteWaypointLabel(wps[i]);
    // …and the stop's own coordinates, in the same flat keys the location
    // picker writes for every field. The label above is a place NAME whenever
    // the waypoint is named, and a name carries no coords — without this the
    // route-distance strip resolved nothing for a middle waypoint, dropped the
    // leg and reported the direct origin→destination line as the trip total.
    // Origin and destination already get this treatment a few lines below for
    // the same reason.
    if (state && typeof wps[i].lat === 'number' && typeof wps[i].lon === 'number') {
      state['destination-' + i + 'Lat'] = wps[i].lat;
      state['destination-' + i + 'Lon'] = wps[i].lon;
    }
  }
  // There is no separate chain surface to stand down (user request 2026-11-18):
  // the road is always on screen and renders whatever the pills hold, so an
  // applied route keeps showing its path instead of swapping surfaces. The bar
  // merely stops offering its "load a route" trigger.
  var trigger = canvasEl.querySelector('#td-route-open');
  if (trigger) trigger.hidden = true;
  var applied = canvasEl.querySelector('#td-route-applied');
  if (applied) applied.hidden = false;
  // The WHERE action row reads this card's visibility: while the card is up it
  // stands its twin "View steps" CTA down (the card's Directions owns the
  // entry). That read must happen AFTER the card is shown — a refresh that ran
  // while it was still hidden would leave the redundant button on screen.
  if (typeof tdRefreshRouteActions === 'function') {
    try { tdRefreshRouteActions(canvasEl, (typeof state !== 'undefined') ? state : null); } catch (_) { /* best-effort */ }
  }
  // This apply fills the destination from the route, so it is a destination
  // change like any other: repaint the stops gate (tdRefreshAddStopCap is the
  // ONE writer of the Add-stop trigger + the stops micro-hint) instead of
  // leaving a stale flag behind. The chip is unhidden ABOVE this call on
  // purpose — the writer reads it to keep the hint off screen while an applied
  // route owns the section (the hint sits in the bar, outside the chain now).
  if (typeof tdRefreshAddStopCap === 'function') tdRefreshAddStopCap(canvasEl);
  // A trip-local record's handle publishes only NOW — after every location
  // write the chain fill made (tdSetField → tdInvalidateInlineRoute would
  // have dropped a handle published before it). The chip/chain visibility
  // above is already in place, so the section lands in one consistent state.
  if (isInline) canvasEl._tdRoute = route;
  // The chain this route was applied FOR (user request 2026-11-19). Every later
  // edit is compared against it by tdInvalidateInlineRoute, so a saved route's
  // steps, duration and ascent cannot outlive the roadmap they were measured
  // for. Recorded HERE, at the end: every field write above runs through
  // tdSetField → tdInvalidateInlineRoute, so an earlier baseline would drop the
  // route while it is still being loaded.
  canvasEl._tdRouteChainSig = (typeof tdRouteChainSignature === 'function')
    ? tdRouteChainSignature(state) : null;
  tdRefreshRouteDetailsCard(canvasEl, route);
  tdCloseRoutePicker(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  if (typeof tdRefreshCanvasMapPreview === 'function') tdRefreshCanvasMapPreview(canvasEl, state);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
};

globalThis.tdClearRoute = function tdClearRoute(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();
  // Removing a TRIP-LOCAL record (no library id — the route derived FROM this
  // chain) keeps every place: the chain is the record's SOURCE, not its
  // payload, so the chip's ✕ means "stop showing this as loaded" — the pills
  // come back exactly as they were and the trip stays complete. A library
  // route's data WAS the origin/stops/end (user request below), so its
  // removal keeps the wipe. Decided off the handle BEFORE it is cleared.
  var tripLocal = !!canvasEl._tdRoute && !canvasEl._tdRoute.id;
  canvasEl._tdRoute = null;
  canvasEl._tdSelectedRouteId = null;
  if (state) {
    state.routeId = '';
    state.routeName = '';
    // ...and the inline calculated route goes with it (otherwise the deployed
    // handoff would keep describing a route the user just cleared).
    state.route = null;
    if (!tripLocal) {
    // User request: the route's data was the origin/stops/end — canceling
    // it must not leave stale locations in the pills.
    state.origin = '';
    state.originName = '';
    state.originLat = null;
    state.originLon = null;
    state.destination = '';
    state.destinationName = '';
    state.destinationLat = null;
    state.destinationLon = null;
    // Coords/objects the route supplied go with it, so the trip never keeps a
    // coordinate that described a route the user already dropped.
    state.originObj = null;
    state.destinationObj = null;
    state.startElev = null;
    state.endElev = null;
    state.destinations = [];
    // Route-derived trip fields: restore what tdApplyRoute took over, so load →
    // remove is a round trip and the trip never keeps a distance, activity or
    // name that described a route the user already dropped. A field is restored
    // ONLY while it still holds the value the route wrote: a value the user
    // changed after loading the route is theirs and must survive the removal.
    var backup = canvasEl._tdRouteFieldBackup;
    if (backup && backup.before && backup.applied) {
      var RESTORE_FIELDS = ['distance', 'activity', 'tripName', 'ascent'];
      for (var ri = 0; ri < RESTORE_FIELDS.length; ri++) {
        var rk = RESTORE_FIELDS[ri];
        if (!Object.prototype.hasOwnProperty.call(backup.applied, rk)) continue;
        if (state[rk] !== backup.applied[rk]) continue;
        state[rk] = backup.before[rk];
        // The name's auto flag belongs to the name: restore them together so a
        // restored placeholder is skipped by the exports again.
        if (rk === 'tripName') state.tripNameAuto = backup.before.tripNameAuto;
      }
    }
    } // !tripLocal — a trip-local record never took the places over
  }
  canvasEl._tdRouteFieldBackup = null;
  var trigger = canvasEl.querySelector('#td-route-open');
  if (trigger) trigger.hidden = false;
  // The chip goes away FIRST: tdRefreshAddStopCap reads it (the stops hint now
  // lives in the route bar, outside the chain, so it needs that state rather
  // than inheriting the chain's hidden flag) and this path is a destination
  // change like any other — it DROPS the destination with the route, so the
  // sentence must not come back merely because the pills did.
  var applied = canvasEl.querySelector('#td-route-applied');
  if (applied) applied.hidden = true;
  if (typeof tdRefreshAddStopCap === 'function') tdRefreshAddStopCap(canvasEl);
  // The chip's offline-map controller was built for the route being dropped:
  // reset it so the next route starts from a fresh coverage read instead of
  // inheriting a stale "Cached" badge.
  if (typeof globalThis._tdResetRouteCacheAction === 'function') {
    try { globalThis._tdResetRouteCacheAction(); } catch (_) { /* best-effort */ }
  }
  var details = canvasEl.querySelector('#td-canvas-route-details');
  if (details) details.hidden = true;
  var routeSvg = canvasEl.querySelector('#td-canvas-map-route');
  if (routeSvg) routeSvg.hidden = true;
  // Clear any materialized extra-stop pills + reset the hidden inputs so
  // the pills return to their empty placeholders (user request) — LIBRARY
  // removal only: a trip-local record's pills ARE the trip's chain (see the
  // tripLocal guard above), so clearing them here would erase the form the
  // user came back to edit.
  if (!tripLocal) {
    var extraContainer = canvasEl.querySelector('#td-extra-dests');
    if (extraContainer) {
      if (typeof extraContainer.replaceChildren === 'function') {
        extraContainer.replaceChildren();
      } else {
        try { while (extraContainer.firstChild) extraContainer.removeChild(extraContainer.firstChild); } catch (_) {}
        if (extraContainer._children) extraContainer._children.length = 0; // test sandbox
      }
    }
    var originInput = canvasEl.querySelector('#td-origin');
    if (originInput) originInput.value = '';
    var destInput = canvasEl.querySelector('#td-dest');
    if (destInput) destInput.value = '';
  }
  // Mirror the restored route-derived fields back into the form (tdSetField
  // only owns location DOM): the Details distance pill, the activity radio
  // group, and the trip-name input — which then falls back to the
  // auto-generated placeholder via tdRefreshCompletion below.
  if (state) {
    var restoredNameInput = canvasEl.querySelector('#td-trip-name');
    if (restoredNameInput) restoredNameInput.value = state.tripName || '';
    if (!state.tripName) globalThis.tdAutoTripName = '';
    tdSyncActivityGrid(canvasEl, state.activity || '');
  }
  if (typeof tdRefreshDetailPillLabels === 'function') tdRefreshDetailPillLabels(canvasEl);
  if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, state);
  tdCloseRoutePicker(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  if (typeof tdRefreshCanvasMapPreview === 'function') tdRefreshCanvasMapPreview(canvasEl, state);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
};

globalThis.tdRefreshRouteDetailsCard = function tdRefreshRouteDetailsCard(canvasEl, route) {
  if (!canvasEl || !route) return;
  // The road's fact chips read the handle this function is handed, so they are
  // refreshed here too — the apply path publishes `_tdRoute` around this call
  // and the pills may not be redrawn again before the user looks.
  if (typeof tdRefreshRouteFacts === 'function') {
    try { tdRefreshRouteFacts(canvasEl, null, route); } catch (_) { /* additive */ }
  }
  // Prefer the trip's current activity over the route's stored activity so
  // route details stay consistent with the designer/hero (e.g. trail run vs hike).
  var effectiveRoute = route;
  var shapeState = (typeof tdGetState === 'function') ? tdGetState() : null;
  try {
    var st = shapeState;
    if (st && st.activity) {
      var act = st.activity;
      var routeAct = act;
      if (act === 'hike') routeAct = 'hiking';
      else if (act === 'walk') routeAct = 'walking';
      else if (act === 'run') routeAct = 'running';
      else if (act === 'cycle') routeAct = 'cycling';
      // custom/unknown: keep route.activity for icon/meta fallback
      if (routeAct && routeAct !== route.activity) {
        effectiveRoute = Object.assign({}, route, { activity: routeAct });
      }
    }
  } catch (_) { effectiveRoute = route; }
  if (shapeState && shapeState.roundTrip) {
    // Same line, travelled back: the card states the doubled duration and
    // climb so it cannot disagree with the strip's round-trip total.
    effectiveRoute = Object.assign({}, effectiveRoute);
    if (typeof effectiveRoute.duration === 'number') effectiveRoute.duration = effectiveRoute.duration * 2;
    if (typeof effectiveRoute.ascent === 'number') effectiveRoute.ascent = effectiveRoute.ascent * 2;
  }
  var meta = tdRouteActivityMeta(effectiveRoute.activity);
  var distTxt = (typeof tdFormatRouteDist === 'function')
    ? tdFormatRouteDist(effectiveRoute.distance)
    : (((typeof effectiveRoute.distance === 'number' && !isNaN(effectiveRoute.distance)) ? effectiveRoute.distance : 0).toFixed(1) + ' km');
  var durTxt = tdRouteDurationText(effectiveRoute);
  // A route that was never routed — a manual chain, or an imported line with no
  // time data — carries no duration, so this read "—" and the chip showed
  // "≈ —" while the WHEN note beside it already knew the walking time (user
  // request 2026-11-19: "using 1 source of truth, can you update the route meta
  // and show the estimated time to complete the route?"). READ the estimate from
  // the one derivation; never grow a second pace model here.
  var durEstimated = false;
  if (!durTxt || durTxt === '\u2014') {
    var estTxt = tdEstimatedRouteTimeText(effectiveRoute);
    if (estTxt) { durTxt = estTxt; durEstimated = true; }
  }
  var set = function (root, sel, txt) {
    var el = root.querySelector(sel);
    if (el) el.textContent = txt;
  };
  // (1) WHERE applied chip — name + meta (dist · dur) + non-repeating
  //     stats (activity · waypoints · ascent). The start → end path is NOT
  //     repeated here: when the route name is auto-generated from the
  //     waypoints it already reads "Waypoint 1 → Waypoint 2". The path
  //     lives in the map card's saved-route mode. Zero stats hide (the
  //     separator is a sibling ::before, so a hidden stat drops its dot).
  var chip = canvasEl.querySelector('#td-route-applied');
  if (chip) {
    set(chip, '#td-route-name', route.name || tdResolveBadgeText('designer.route.untitled', 'Untitled Route'));
    // DURATION + THE PROFILE IT WAS ROUTED FOR (user request 2026-11-19: "45m
    // by bus, or cycle, or walk — whatever transport the user chose"). The
    // duration alone never said which profile produced it, so a 45m walk and a
    // 45m drive read identically. The phrase is localised per mode and simply
    // omits itself when the route carries no transport (an imported GPX).
    //
    // Distance stays out: the trip's distance is stated once, on the
    // shape/distance line — a second km down here read as a different number
    // ("≈ 13 km round trip" above, "9,7 km" here) with nothing saying why.
    var routeMode = effectiveRoute && effectiveRoute.transportMode;
    var modePhrase = '';
    if (routeMode) {
      modePhrase = tdResolveBadgeText('designer.route.modePhrase.' + routeMode, '');
    }
    var metaText = durTxt || '';
    if (modePhrase) metaText = metaText ? (metaText + ' ' + modePhrase) : modePhrase;
    if (!metaText) metaText = distTxt || '';
    // A MANUAL chain's numbers are estimates (user request 2026-11-19), and the
    // same card now serves both sources — so say which one this is.
    // `≈` marks every ESTIMATE: a manual chain's own figures, or a duration this
    // card had to derive because the route carried none. Neither may read as a
    // measurement.
    if (metaText && (durEstimated || (effectiveRoute && effectiveRoute.manual))) {
      if (metaText.indexOf('\u2248 ') !== 0) metaText = '\u2248 ' + metaText;
    }
    // The duration is stated ONCE, on the facts row's clock chip: the card's
    // own meta line repeated it in a second wording (user request 2026-11-26:
    // "the same facts stated three times"), and `#td-route-meta` no longer
    // exists in the markup.
    // Keep the facts-row travel time consistent with the applied route's known
    // duration so the same trip doesn't show conflicting times.
    var factsTime = durTxt || '';
    if (factsTime && factsTime !== '\u2014') {
      if ((durEstimated || (effectiveRoute && effectiveRoute.manual)) && factsTime.indexOf('\u2248 ') !== 0) {
        factsTime = '\u2248 ' + factsTime;
      }
      var factsTimeEstimated = !!(durEstimated || (effectiveRoute && effectiveRoute.manual));
      if (typeof globalThis.tdSetRouteTimeDisplay === 'function') {
        globalThis.tdSetRouteTimeDisplay(canvasEl, factsTime, { estimated: factsTimeEstimated });
      } else {
        var factsTimeEl = canvasEl.querySelector('#td-route-time');
        if (factsTimeEl) {
          var factsTimeVal = (typeof factsTimeEl.querySelector === 'function')
            ? (factsTimeEl.querySelector('.td-route-time-val') || factsTimeEl.querySelector('[data-bind="td-route-time-val"]'))
            : null;
          var factsTimeLbl = (typeof factsTimeEl.querySelector === 'function')
            ? (factsTimeEl.querySelector('.td-route-time-lbl') || factsTimeEl.querySelector('[data-bind="td-route-time-lbl"]'))
            : null;
          if (factsTimeVal) factsTimeVal.textContent = factsTime; else factsTimeEl.textContent = factsTime;
          if (factsTimeLbl) factsTimeLbl.textContent = factsTimeEstimated ? 'Est. time' : 'Time';
          factsTimeEl.hidden = false;
          var factsTimeFull = (factsTimeEstimated ? 'Estimated travel time' : 'Travel time') + ': ' + factsTime;
          if (typeof factsTimeEl.setAttribute === 'function') {
            factsTimeEl.setAttribute('title', factsTimeFull);
            factsTimeEl.setAttribute('aria-label', factsTimeFull);
          }
        }
      }
    }
    var actEl = chip.querySelector('#td-route-detail-act');
    if (actEl) actEl.textContent = meta.ico + ' ' + meta.label;
    // A small map + the elevation profile (user request 2026-11-19: "we are
    // missing a small map or something of the route … we are missing the route
    // elevation profile"). The road draws the ORDER of the places and the action
    // row says what can be done with the line, but nothing showed the line's
    // SHAPE or its climb. Both read the seams the other route surfaces already
    // own — `RouteUiHelpers.projectRouteSvg` for the bounds maths and
    // `tdBuildRouteSparkline` (ELEVATION sampling) for the bars — so the
    // designer cannot grow a second projection or a second sampling.
    // The preview is now the View-on-map BUTTON (user request 2026-11-19), so it
    // is addressed by that id: one element to fill, show and make tappable.
    var preview = chip.querySelector('#td-route-view-map');
    if (preview) {
      var shapePts = [];
      try {
        var _coords = route.routeFeature && route.routeFeature.geometry
          && route.routeFeature.geometry.coordinates;
        if (Array.isArray(_coords)) {
          for (var _ci = 0; _ci < _coords.length; _ci++) {
            var _c = _coords[_ci];
            if (_c && typeof _c[1] === 'number' && typeof _c[0] === 'number') {
              shapePts.push({ lat: _c[1], lon: _c[0] });
            }
          }
        }
      } catch (_) { shapePts = []; }
      if (!shapePts.length) {
        var _wps = route.waypoints || [];
        for (var _pw = 0; _pw < _wps.length; _pw++) {
          var _wp = _wps[_pw];
          if (_wp && typeof _wp.lat === 'number' && typeof _wp.lon === 'number') {
            shapePts.push({ lat: _wp.lat, lon: _wp.lon });
          }
        }
      }
      var _pRU = (typeof window !== 'undefined' && window.RouteUiHelpers)
        || (typeof globalThis !== 'undefined' && globalThis.RouteUiHelpers) || null;
      var _proj = null;
      if (_pRU && typeof _pRU.projectRouteSvg === 'function' && shapePts.length >= 2) {
        try {
          _proj = _pRU.projectRouteSvg(shapePts,
            { width: 100, height: 100, pad: 10, aspect: 'stretch' });
        } catch (_) { _proj = null; }
      }
      var _hasShape = !!(_proj && !_proj.empty && _proj.pathD);
      var mapSvg = preview.querySelector('.td-route-preview-map');
      var lineEl = preview.querySelector('#td-route-preview-line');
      var dotEls = preview.querySelectorAll('.td-route-preview-dot');
      if (lineEl) lineEl.setAttribute('d', _hasShape ? _proj.pathD : '');
      if (_hasShape && dotEls.length >= 2) {
        dotEls[0].setAttribute('cx', String(_proj.start.x));
        dotEls[0].setAttribute('cy', String(_proj.start.y));
        dotEls[1].setAttribute('cx', String(_proj.end.x));
        dotEls[1].setAttribute('cy', String(_proj.end.y));
      }
      if (mapSvg) mapSvg.hidden = !_hasShape;
      var sparkHost = preview.querySelector('#td-route-preview-spark');
      if (sparkHost) {
        // Markup from OUR builder (numbers and class names only, no user text),
        // the same string the Saved Routes row appends.
        sparkHost.innerHTML = (typeof tdBuildRouteSparkline === 'function')
          ? tdBuildRouteSparkline(route) : '';
        sparkHost.hidden = !sparkHost.firstChild;
      }
      var hasSpark = !!(sparkHost && !sparkHost.hidden);
      preview.hidden = !_hasShape && !hasSpark;
    }
    // The waypoint counter states BOTH counts in one badge (user request
    // 2026-11-18: "make the applied route card's waypoint counter also state
    // stops, so one number covers both"). It used to be two chips in this row
    // — "2 stops 4 waypoints" for one route — and then briefly only the
    // waypoint count. One badge now reads "4 waypoints · 2 stops · 💧1 ⛰️1":
    // the stops (the places BETWEEN the ends) are the same list expressed the
    // way the road names them, so the reader sees one count, not two that
    // disagree about what they are counting.
    //
    // Waypoint counter + per-type breakdown (user request: a badge counter
    // with the waypoints and their type). Counts every waypoint, then groups
    // the TAGGED ones by point type using the shared catalog icons; untyped
    // waypoints are shown under the generic 📍. The visible text stays compact
    // (icons + counts) while the accessible name spells the types out in the
    // reader's language.
    var wpsEl = chip.querySelector('#td-route-detail-waypoints');
    if (wpsEl) {
      var _allWps = route.waypoints || [];
      var _RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
      var _typeIcon = (_RU && typeof _RU.pointTypeIcon === 'function') ? _RU.pointTypeIcon : null;
      var counts = {};
      var order = [];
      var untyped = 0;
      for (var _wi = 0; _wi < _allWps.length; _wi++) {
        var _ico = _typeIcon ? _typeIcon(_allWps[_wi]) : null;
        if (!_ico) { untyped++; continue; }
        if (!counts[_ico]) { counts[_ico] = 0; order.push(_ico); }
        counts[_ico]++;
      }
      var parts = [];
      for (var _oi = 0; _oi < order.length; _oi++) {
        parts.push(order[_oi] + counts[order[_oi]]);
      }
      // The breakdown is only worth stating when a waypoint is actually
      // TAGGED: with nothing tagged, every waypoint falls in the generic 📍
      // bucket and the breakdown just repeated the total back ("2 waypoints ·
      // 📍2", user report). The types still travel in the accessible title.
      if (untyped && order.length) parts.push('📍' + untyped);
      // Stops = the places BETWEEN the two ends; a single-point or
      // start→end route has none, so the badge keeps saying just its
      // waypoints rather than "0 stops".
      var _stopCount = _allWps.length > 2 ? (_allWps.length - 2) : 0;
      var _stopTxt = '';
      if (_stopCount === 1) _stopTxt = tdI18nFmt('designer.route.stopsOne', '1 stop', { n: 1 });
      else if (_stopCount > 1) _stopTxt = tdI18nFmt('designer.route.stopsMany', '{n} stops', { n: _stopCount });
      wpsEl.textContent = _allWps.length
        ? ((_allWps.length === 1
          ? tdI18nFmt('designer.route.waypointsOne', '{n} waypoint', { n: 1 })
          : tdI18nFmt('designer.route.waypointsMany', '{n} waypoints', { n: _allWps.length }))
          + (_stopTxt ? ' · ' + _stopTxt : '')
          + (parts.length ? ' · ' + parts.join(' ') : ''))
        : '';
      wpsEl.hidden = _allWps.length === 0;
      if (_allWps.length) {
        var labelParts = [];
        for (var _li = 0; _li < order.length; _li++) labelParts.push(order[_li] + ' ' + counts[order[_li]]);
        if (untyped) labelParts.push('📍 ' + untyped);
        wpsEl.setAttribute('title', tdResolveBadgeText('designer.route.waypointsMany', '{n} waypoints')
          .replace('{n}', String(_allWps.length))
          + (_stopTxt ? ' · ' + _stopTxt : '')
          + ': ' + labelParts.join(', '));
      }
    }
    // Distance and ascent are NOT restated in this row (user request
    // 2026-11-18: "combine all the elements, remove duplications"). The trip's
    // distance is stated once on the shape/distance line, its ascent once in
    // the facts row; a third copy here is what made one route read its own
    // numbers twice.
    // Status badges — calculated route + cache state
    var statusEl = chip.querySelector('#td-route-detail-status');
    if (statusEl) {
      var _srcRU = (typeof window !== 'undefined' && window.RouteUiHelpers)
        || (typeof globalThis !== 'undefined' && globalThis.RouteUiHelpers)
        || null;
      var isCalculatedRoute = false;
      try {
        if (_srcRU && typeof _srcRU.routeStatsSource === 'function') {
          isCalculatedRoute = _srcRU.routeStatsSource(route) === 'calculated';
        } else if (_srcRU && typeof _srcRU.hasRouteLineGeometry === 'function') {
          isCalculatedRoute = !!_srcRU.hasRouteLineGeometry(route);
        } else {
          var _rfCoords = route && route.routeFeature && route.routeFeature.geometry && route.routeFeature.geometry.coordinates;
          isCalculatedRoute = (Array.isArray(_rfCoords) && _rfCoords.length >= 2) || (typeof (route && route.gpx) === 'string' && route.gpx.length > 0);
        }
      } catch (_) { isCalculatedRoute = false; }
      // No "Calculated" badge while the Directions CTA is showing (user request
      // 2026-11-19: the marker is "not needed if showing the directions cta").
      // The two state the same fact — this line carries a step-by-step list — and
      // the button is the useful half of the pair. The badge survives only for a
      // routed route with no steps to open, which is the one case where it says
      // something the button cannot.
      var calcItem = statusEl.querySelector('.td-route-status-item.is-calc');
      var _stepCount = 0;
      try {
        var _calcRU = (typeof window !== 'undefined' && window.RouteUiHelpers)
          || (typeof globalThis !== 'undefined' && globalThis.RouteUiHelpers) || null;
        if (_calcRU && typeof _calcRU.routeSteps === 'function') {
          _stepCount = (_calcRU.routeSteps(route) || []).length;
        }
      } catch (_) { _stepCount = 0; }
      // The CTA's own gate is the second signal: tdRefreshRouteFacts owns its
      // visibility, and a visible button means the steps exist.
      var dirsBtn = chip.querySelector('#td-route-dirs');
      var dirsForSteps = _stepCount > 0 || !!(dirsBtn && !dirsBtn.hidden);
      // The badge never hides: it reports the STATE of the directions — a tick
      // when the route carries step-by-step directions, grey when it does not
      // (user request 2026-11-22). Its icon and title follow the same answer, so
      // a route with geometry but no steps can never wear a checkmark.
      if (calcItem) {
        calcItem.hidden = false;
        if (calcItem.classList) calcItem.classList.toggle('is-missing', !dirsForSteps);
        var calcIco = calcItem.querySelector ? calcItem.querySelector('.td-route-status-ico') : null;
        if (calcIco) {
          var calcIcons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
          calcIco.innerHTML = dirsForSteps
            ? (calcIcons.svgCheck || '\u2713')
            : (calcIcons.svgCopy || '\uD83D\uDCCB');
        }
        // Guarded like the icon above: the badge renderer runs in harnesses and
        // early-boot DOMs whose nodes carry only the attributes under test, and
        // a missing setter must not take the whole applied-row refresh down.
        if (calcItem.setAttribute) {
          var calcTitleKey = dirsForSteps ? 'designer.route.calcTitle' : 'designer.route.calcMissingTitle';
          calcItem.setAttribute('title', tdResolveBadgeText(calcTitleKey,
            dirsForSteps ? 'Step-by-step directions' : 'No step-by-step directions yet'));
          calcItem.setAttribute('data-i18n-title', calcTitleKey);
        }
      }
      // The estimate marker states the ONE thing the number cannot: this
      // row's distance is a straight line between the points, not a routed
      // measurement (user request). It reads the shared provenance seam, so
      // it can never disagree with the Calculated marker — both come from
      // routeStatsSource(), which also answers 'measured' for an imported
      // track (neither badge, because a track is neither routed nor an
      // estimate). The straight-line ESTIMATE marker is not here: the distance
      // line's own `#td-route-dist-est` states it, once.
      // No Saved marker (user request 2026-11-19): this row IS a saved route
      // being loaded from the library, so the badge only restated the surface
      // the user came from. A route calculated in place says Calculated; once
      // saved it simply stops offering Save.
      statusEl.hidden = false;
      // The cache chips are painted AFTER the shared control's own read, from
      // the real measured state (see tdSyncRouteCacheChips) — never from the
      // control's label text, which ships as a placeholder.
    }
  }
  // Offline-map control for THIS route (user request): the shared
  // OfflineMapAction controller paints the button + its cost line and flips
  // it to "\ud83d\udcbe Cached (partial)" from the REAL tile cache. refresh() is
  // the only entry point that can unhide it — the markup ships [hidden] —
  // so it must run on every route (re)apply, not just on click, or the
  // control never appears.
  var _cacheAction = _tdRouteCacheAction(canvasEl);
  if (_cacheAction && typeof _cacheAction.refresh === 'function') {
    try { _cacheAction.refresh(true); } catch (_) { /* best-effort */ }
  }
  // ONE statement of the cache state per row (user report: "we are repeating
  // data"). The shared OfflineMapAction control states it on its own label
  // ("💾 Cached", "💾 Cached (partial)") whenever it is visible; the status
  // chips state it when that control is NOT shown — they are then the row's
  // only cache answer, and they carry the ⚠️ partial flag. This sync runs AFTER
  // the control's refresh() above and reads the controller's own measured
  // state, plus the real `hidden` state of its button.
  tdSyncRouteCacheChips(canvasEl, _cacheAction ? _cacheAction.state() : '');
  // (2) Map card saved-route mode — delegated to the shared module so
  // the route-details strip is the same surface in both hosts.
  if (typeof window !== 'undefined' && window.TripMapPreviewCard) {
    try { window.TripMapPreviewCard.refreshRouteDetails(canvasEl, effectiveRoute); } catch (_) {}
  }
};

globalThis.tdOpenRouteInMap = function tdOpenRouteInMap(canvasEl, route, opts) {
  // The card's View on map serves BOTH sources now: an applied route, or the
  // manual chain's own record when the section is a manual trip (user request
  // 2026-11-19). Resolved here, at CALL time, so both call sites stay dumb.
  // `opts.readOnly` opens the panel as the app's viewer instead of an editor —
  // the route facts chip previews places, it does not edit the route.
  var r = route || (canvasEl && (canvasEl._tdRoute || canvasEl._tdManualRoute)) || null;
  if (!r || typeof window === 'undefined') return;
  // EVERY located point, not just the two ends (user report 2026-11-19: the
  // preview "should show the full map modal preview with all the locations").
  // A record built from a chain carries them already; when it does not, the
  // trip's OWN resolver supplies the chain — the same `orderedTripPoints` the
  // preview card draws with, so the modal can never show a different shape.
  var wps = Array.isArray(r.waypoints) ? r.waypoints.slice() : [];
  if (wps.length < 2) {
    try {
      var _RU = window.RouteUiHelpers;
      var _st = (typeof tdGetState === 'function') ? tdGetState() : null;
      if (_RU && typeof _RU.orderedTripPoints === 'function' && _st) {
        var _chain = _RU.orderedTripPoints(_st) || [];
        if (_chain.length > wps.length) wps = _chain;
      }
    } catch (_) { /* keep the record's own list */ }
  }
  // THE USER'S OWN PLACES RIDE ALONG (user request 2026-11-27: tapping View on
  // map "should also show the POIs in the full map view"). A READ-ONLY mount
  // draws only the places its caller points at (MapPanel's `focusPois`
  // contract) — it does not paint the library, so the viewer showed the line and
  // the stops and none of the saved places the facts chip beside the button had
  // just counted. The count and the pins come from ONE rule: `routePoisNearby`,
  // the shared "near this line" measurement (a place beside a long leg counts,
  // not only one beside a named stop), plus anything the caller's own record
  // carries. The panel de-duplicates by coordinate, so an overlap is one pin.
  var focusPois = Array.isArray(r.focusPois) ? r.focusPois.slice() : [];
  try {
    var _RUpois = window.RouteUiHelpers;
    if (_RUpois && typeof _RUpois.routePoisNearby === 'function' && wps.length) {
      var _hits = _RUpois.routePoisNearby(wps) || [];
      for (var _hi = 0; _hi < _hits.length; _hi++) {
        var _poi = _hits[_hi] && _hits[_hi].poi;
        if (!_poi) continue;
        if (typeof _poi.lat !== 'number' || typeof _poi.lon !== 'number') continue;
        focusPois.push({
          lat: _poi.lat,
          lon: _poi.lon,
          name: String(_poi.name || ''),
          pointType: _poi.pointType || '',
          customPointType: _poi.customPointType || ''
        });
      }
    }
  } catch (_) { /* no saved library — the record's own places stand */ }
  if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
    try {
      window.globalRightInspector.mountPanel('map', {
        routeId: r.id,
        routeName: r.name || '',
        // The record's own activity — the transport mode cannot carry it
        // (a run routes on foot, so the panel derived ⛰️ Hiking).
        activity: r.activity || '',
        waypoints: wps,
        transportMode: r.transportMode || 'walk',
        routeFeature: r.routeFeature || null,
        // Places the caller points at but does not own: the panel frames them
        // with the waypoints and lists them from its own POI source, so they
        // are never seeded as stops (duplicate POIs, user report 2026-11-26).
        focusPois: focusPois.length ? focusPois : undefined,
        readOnly: !!(opts && opts.readOnly)
      }, { push: true, fullscreen: true });
    } catch (_) {}
  }
};

globalThis.tdCreateNewRoute = function tdCreateNewRoute(canvasEl) {
  if (typeof window === 'undefined') return;
  if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
    try {
      // Creating a route is a MAP-FIRST task (user request 2026-11-18: "open
      // the route map creation in a full modal, not just in the right panel").
      // The same 'map' panel in creation mode opens FULLSCREEN, exactly as the
      // read-only drill-in does, so the canvas has the room to place waypoints.
      window.globalRightInspector.mountPanel('map', {
        newRoute: true,
        waypoints: [],
        transportMode: 'walk'
      }, { push: true, fullscreen: true });
    } catch (_) {}
  }
};

/* Open the canvas preview in the FULL read-only Map panel — the ONE drill-in
   both the whole-surface tap and the card's visible ⛶ button run (see the
   expand affordance in TripMapPreviewCard.mjs). The applied route is read off
   the canvas at CALL time, so the fallback chain (applied route → the trip's
   own origin/stops/destination → the live origin-preview coords) stays correct
   however many refreshes happened since the tap was wired. Returns true when a
   map was opened. */
function tdOpenCanvasMapReadOnly(canvasEl) {
  if (!canvasEl) return false;
  var mapArea = canvasEl.querySelector('.td-insp-map');
  var route = canvasEl._tdRoute;
  if (!window.globalRightInspector
      || typeof window.globalRightInspector.mountPanel !== 'function') return false;
  try {
    if (route) {
      window.globalRightInspector.mountPanel('map', {
        routeId: route.id,
        routeName: route.name || '',
        waypoints: route.waypoints || [],
        transportMode: route.transportMode || 'walk',
        routeFeature: route.routeFeature || null,
        readOnly: true
      }, { push: true, fullscreen: true });
      return true;
    }
    // No route applied — open the FULL read-only map at the trip's own
    // chain (origin → stops → destination) through the SAME shared
    // resolver the preview card draws with, so the drill-in can never
    // show a different route than the preview (user request). Falls back
    // to the live origin/destination preview coords when the chain has no
    // coordinates yet.
    var chainWps = [];
    try {
      var chainState = (typeof tdGetState === 'function') ? tdGetState() : null;
      if (chainState && typeof window !== 'undefined' && window.RouteUiHelpers
          && typeof window.RouteUiHelpers.orderedTripPoints === 'function') {
        chainWps = window.RouteUiHelpers.orderedTripPoints(chainState) || [];
      }
    } catch (_) { chainWps = []; }
    if (chainWps.length >= 2) {
      window.globalRightInspector.mountPanel('map', {
        waypoints: chainWps,
        readOnly: true
      }, { push: true, fullscreen: true });
      return true;
    }
    var pm = mapArea && mapArea._tdPreviewMap;
    if (!pm) return false;
    var previewWaypoints = [{ lat: pm.lat, lon: pm.lon, name: 'Origin' }];
    if (pm.dest) previewWaypoints.push({ lat: pm.dest[0], lon: pm.dest[1], name: 'Destination' });
    window.globalRightInspector.mountPanel('map', {
      waypoints: previewWaypoints,
      readOnly: true
    }, { push: true, fullscreen: true });
    return true;
  } catch (_) { return false; }
}

/** Offline-map cache action for the route-applied chip in the Where section.
 *  Mirrors the TripMapPreviewCard pattern: creates an OfflineMapAction
 *  controller over the shared mapLeaflet tile-cache seam. */
/**
 * The applied-route row's cache status chips (💾 Cached / ⚠️ Partial) — the
 * ONE writer of both, painted from a REAL cache state.
 *
 * They used to be inferred by string-matching the shared control's label
 * ("💾" / "cached"), and that label ships as a PLACEHOLDER — "💾 Cached"
 * inside a `[hidden]` button, the label the control shows once something IS
 * stored. So whenever the control was not on screen (offline support off, no
 * coverage seam, no cacheable target) the row kept the placeholder's claim and
 * announced "💾 Cached" for a route with nothing stored (user report: "I have
 * a route without cache and still this says that it is cached"). The state now
 * arrives from the controller — the same measurement behind its own label —
 * via `onStateChange` and `.state()`, and an unknown/absent state hides BOTH
 * chips: no reading, no claim.
 *
 * The chips also stay hidden while the control IS visible, because the row
 * states the cache once (its own "we are repeating data" rule). Partial
 * coverage already means stored, so only the more precise chip shows.
 */
function tdSyncRouteCacheChips(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var statusEl = canvasEl.querySelector('#td-route-detail-status');
  if (!statusEl) return;
  var cacheItem = statusEl.querySelector('.td-route-status-item.is-cache');
  var partialItem = statusEl.querySelector('.td-route-status-item.is-partial');
  if (!cacheItem && !partialItem) return;
  var btn = canvasEl.querySelector('[data-bind="td-route-cache"]');
  var btnVisible = !!(btn && !btn.hidden);
  var st = btnVisible ? '' : (typeof state === 'string' ? state : '');
  // Offline support disabled is not a cache state: the shared badge reader
  // hides its badges for this same gate, so the chips state nothing either
  // (a control hidden for this reason never refreshed, so `state` could
  // still hold the previous route's reading).
  if (typeof window !== 'undefined' && typeof window.isOfflineSupportAllowed === 'function'
    && !window.isOfflineSupportAllowed()) st = '';
  if (cacheItem) cacheItem.hidden = (st !== 'cached');
  if (partialItem) partialItem.hidden = (st !== 'partial');
  // The road's cache chip MIRRORS these two badges, so a coverage read that
  // moves them moves it as well — one measurement, two surfaces.
  if (typeof tdRefreshRouteFacts === 'function') {
    try { tdRefreshRouteFacts(canvasEl); } catch (_) { /* additive */ }
  }
}

var _tdRouteCacheActionState = null;
function _tdRouteCacheAction(canvasEl) {
  if (_tdRouteCacheActionState) return _tdRouteCacheActionState;
  var btn = canvasEl.querySelector('[data-bind="td-route-cache"]');
  if (!btn) return null;
  var OMA = (typeof window !== 'undefined' && window.OfflineMapAction) || null;
  if (!OMA || typeof OMA.create !== 'function') { btn.hidden = true; return null; }
  _tdRouteCacheActionState = OMA.create({
    button: btn,
    label: canvasEl.querySelector('[data-bind="td-route-cache-label"]'),
    hint: canvasEl.querySelector('[data-bind="td-route-cache-hint"]'),
    getTarget: function () {
      var state = (typeof tdGetState === 'function') ? tdGetState() : null;
      var route = (state && state.routeFeature) ? state : null;
      if (!route) return null;
      var wps = [];
      if (route.waypoints && route.waypoints.length) {
        for (var i = 0; i < route.waypoints.length; i++) {
          var wp = route.waypoints[i];
          if (wp && typeof wp.lat === 'number' && typeof wp.lon === 'number') {
            wps.push({ lat: wp.lat, lon: wp.lon });
          }
        }
      }
      if (wps.length < 2) return null;
      return {
        waypoints: wps,
        routeFeature: route.routeFeature || null,
        feature: route.feature || null
      };
    },
    t: (typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText : function (k, def) { return def; },
    // Every coverage read re-states the row's cache chips from the SAME
    // measurement that painted the control's label (see
    // tdSyncRouteCacheChips) — the chips are a mirror of a read, not a guess.
    onStateChange: function (tg, next) { tdSyncRouteCacheChips(canvasEl, next); },
    toast: function (msg, level) {
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          window.globalShowToast(msg, level || 'info');
        }
      } catch (_) { /* toast is best-effort */ }
    }
  });
  return _tdRouteCacheActionState;
}

/** Reset the route-cache action so a new route gets a fresh controller. */
globalThis._tdResetRouteCacheAction = function _tdResetRouteCacheAction() {
  _tdRouteCacheActionState = null;
};

// The BAR is a click target when a bare click opens the saved-routes panel.
// Publish that as a class so the surface can show a pointer + hover state
// (user request 2026-11-19: "when tapping here we show the right panel if we
// have a saved route ... show some kind of hover mouse state ... so the user
// knows that he can click there") instead of reading as static chrome.
globalThis.tdSyncRouteBarClickable = function tdSyncRouteBarClickable(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var bar = canvasEl.querySelector('#td-route-bar');
  if (!bar || !bar.classList || typeof bar.classList.toggle !== 'function') return;
  var st = (typeof tdGetState === 'function') ? tdGetState() : null;
  var appliedRouteId = (canvasEl._tdRoute && canvasEl._tdRoute.id) || '';
  var hasSavedRecord = !!((st && st.routeId) || appliedRouteId);
  var open = true;
  if (hasSavedRecord) {
    // The same rule the click handler applies: an out-of-sync record does not
    // open the panel, so the bar must not promise a click that does nothing.
    var sigNow = (typeof globalThis.tdRouteChainSignature === 'function')
      ? globalThis.tdRouteChainSignature(st)
      : ((typeof tdRouteChainSignature === 'function') ? tdRouteChainSignature(st) : null);
    var sigBase = canvasEl._tdRouteChainSig || null;
    open = !!(sigNow && sigBase && sigNow === sigBase);
  }
  bar.classList.toggle('td-route-bar--clickable', open);
};

globalThis.tdWireRouteBar = function tdWireRouteBar(canvasEl) {
  if (!canvasEl) return;
  var routeBar = canvasEl.querySelector('#td-route-bar');
  if (routeBar && !routeBar._tdBarTapWired) {
    routeBar._tdBarTapWired = true;
    routeBar.addEventListener('click', function (e) {
      var node = e && e.target;
      var control = (node && typeof node.closest === 'function')
        ? node.closest('button, a, input, select, textarea, [role="button"]')
        : null;
      if (control) return;
      var st = (typeof tdGetState === 'function') ? tdGetState() : null;
      var appliedRouteId = (canvasEl._tdRoute && canvasEl._tdRoute.id) || '';
      var hasSavedRecord = !!((st && st.routeId) || appliedRouteId);
      if (hasSavedRecord) {
        var sigNow = (typeof globalThis.tdRouteChainSignature === 'function')
          ? globalThis.tdRouteChainSignature(st) : ((typeof tdRouteChainSignature === 'function') ? tdRouteChainSignature(st) : null);
        var sigBase = canvasEl._tdRouteChainSig || null;
        var savedInSync = !!(sigNow && sigBase && sigNow === sigBase);
        if (!savedInSync) return;
      }
      tdOpenRoutePicker(canvasEl);
    });
  }
  if (typeof globalThis.tdSyncRouteBarClickable === 'function') {
    try { globalThis.tdSyncRouteBarClickable(canvasEl); } catch (_) { /* hover is additive */ }
  }
  var openBtn = canvasEl.querySelector('#td-route-open');
  if (openBtn) {
    openBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (e && e.preventDefault) e.preventDefault();
      tdOpenRoutePicker(canvasEl);
    });
  }
  // WHERE route actions (Calculate / Save to My Routes). Wired once per node:
  // the buttons live in the section template, so they outlive every refresh
  // that only toggles `hidden`.
  var calcActionBtn = canvasEl.querySelector('#td-route-calc');
  if (calcActionBtn && !calcActionBtn._tdWired) {
    calcActionBtn._tdWired = true;
    calcActionBtn.addEventListener('click', function (e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      // ONE CONTROL, TWO JOBS (user request 2026-11-19): a calculated route
      // cannot be calculated again, so the same CTA turns into "View steps" and
      // opens the step-by-step sheet instead of disappearing.
      if (typeof calcActionBtn.getAttribute === 'function'
        && calcActionBtn.getAttribute('data-mode') === 'steps') {
        if (typeof tdOpenRouteDirections === 'function') tdOpenRouteDirections(canvasEl);
        return;
      }
      tdCalculateRoute(canvasEl, calcActionBtn);
    });
  }
  var saveActionBtn = canvasEl.querySelector('#td-route-save');
  if (saveActionBtn && !saveActionBtn._tdWired) {
    saveActionBtn._tdWired = true;
    saveActionBtn.addEventListener('click', function (e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      // The route to keep is the one this section is showing (the inline
      // calculation). A library route has nothing to promote — that is what
      // makes this button hide once the route has an id.
      if (canvasEl._tdRoute) tdSaveCalculatedRoute(canvasEl, canvasEl._tdRoute);
      // A manual chain saves through the same upsert (user request 2026-11-19):
      // "Save to My Routes" the first time, "Update route" while the trip already
      // carries the record's id.
      else if (canvasEl._tdManualRoute && typeof tdSaveManualRoute === 'function') {
        tdSaveManualRoute(canvasEl, canvasEl._tdManualRoute);
      }
    });
  }
  // Trip Map Preview open-in-full-map: the whole preview map is tappable AND
  // the card carries a visible ⛶ button (both run tdOpenCanvasMapReadOnly, so
  // there is ONE drill-in). The route stays uneditable here; editing happens
  // via the route picker's ✎ which reuses tdOpenRouteInMap. Only acts when the
  // card marks the map tappable (data-tappable="true" = a coordinate route is
  // applied).
  var tdMapArea = canvasEl.querySelector('.td-insp-map');
  // === null (not truthiness): the guard attribute is set to '' on wire,
  // and '' is falsy — a truthiness check would re-wire on every call.
  if (tdMapArea && tdMapArea.getAttribute('data-wired-td-map-tap') === null) {
    tdMapArea.setAttribute('data-wired-td-map-tap', '');
    // Click-vs-drag disambiguation: when a REAL Leaflet map renders inside
    // the preview (coordinate route), dragging to pan also fires a click on
    // release. Track pointer-down so a genuine pan (>6px) does NOT open the
    // fullscreen drill-in — only a stationary tap does.
    var tdMapDown = null;
    tdMapArea.addEventListener('pointerdown', function (e) {
      tdMapDown = { x: e.clientX, y: e.clientY };
    });
    var tdOpenMapDrillIn = function (e) {
      if (tdMapArea.getAttribute('data-tappable') !== 'true') return;
      if (tdMapDown && e && typeof e.clientX === 'number') {
        var dx = e.clientX - tdMapDown.x;
        var dy = e.clientY - tdMapDown.y;
        tdMapDown = null;
        if (Math.sqrt(dx * dx + dy * dy) > 6) return; // drag = pan, not a tap
      }
      tdMapDown = null;
      tdOpenCanvasMapReadOnly(canvasEl);
    };
    tdMapArea.addEventListener('click', tdOpenMapDrillIn);
    tdMapArea.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        tdOpenMapDrillIn();
      }
    });
  }
  globalThis.tdSyncRouteMoreButton = globalThis.tdSyncRouteMoreButton || function tdSyncRouteMoreButton(rootEl) {
    if (!rootEl || typeof rootEl.querySelector !== 'function') return;
    var btn = rootEl.querySelector('#td-route-more');
    var menu = rootEl.querySelector('#td-route-more-menu');
    if (!btn) return;
    var items = menu ? menu.querySelectorAll('button, [role="menuitem"]') : [];
    var hasVisible = false;
    for (var i = 0; i < items.length; i++) {
      if (!items[i].hidden) { hasVisible = true; break; }
    }
    btn.hidden = !hasVisible;
    if (!hasVisible && menu) {
      menu.hidden = true;
      if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', 'false');
    }
  };

  // THE QUIET MENU (user request 2026-11-26: "Remove sat beside Save at the same
  // weight"). One control opens the secondary jobs, which keep their own IDs so
  // the handlers below stay the only ones that act on them.
  var moreBtn = canvasEl.querySelector('#td-route-more');
  var moreMenu = canvasEl.querySelector('#td-route-more-menu');
  if (moreBtn && moreMenu && !moreBtn._tdWired) {
    moreBtn._tdWired = true;
    var _tdMoreHome = { parent: moreMenu.parentNode, next: moreMenu.nextSibling };
    var _tdMoreSetOpen = function (open) {
      if (open && typeof moreBtn.getBoundingClientRect === 'function') {
        // Portal to body to escape transformed/overflow ancestors, then
        // position fixed under the opener.
        try {
          if (moreMenu.parentNode !== document.body) {
            _tdMoreHome = { parent: moreMenu.parentNode, next: moreMenu.nextSibling };
            document.body.appendChild(moreMenu);
          }
        } catch (_) { /* keep in place */ }
        try {
          var r = moreBtn.getBoundingClientRect();
          var vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
          var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
          var menuW = 220;
          var left = Math.round(r.right - menuW);
          if (left < 8) left = 8;
          if (vw && left + menuW > vw - 8) left = Math.max(8, vw - menuW - 8);
          var top = Math.round(r.bottom + 6);
          if (vh && top + 160 > vh - 8) top = Math.max(8, Math.round(r.top - 160 - 6));
          moreMenu.style.position = 'fixed';
          moreMenu.style.top = top + 'px';
          moreMenu.style.left = left + 'px';
          moreMenu.style.right = 'auto';
          moreMenu.style.zIndex = '100200';
        } catch (_) { /* keep the CSS position */ }
      }
      moreMenu.hidden = !open;
      if (!open) {
        try {
          if (_tdMoreHome && _tdMoreHome.parent && moreMenu.parentNode === document.body) {
            _tdMoreHome.parent.insertBefore(moreMenu, _tdMoreHome.next || null);
          }
        } catch (_) { /* keep in body */ }
      }
      if (typeof moreBtn.setAttribute === 'function') {
        moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
    };
    moreBtn.addEventListener('click', function (e) {
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      if (typeof globalThis.tdSyncRouteMoreButton === 'function') globalThis.tdSyncRouteMoreButton(canvasEl);
      if (moreBtn.hidden) return;
      _tdMoreSetOpen(moreMenu.hidden !== false);
    });
    // An item action CLOSES the menu: the sheet it opens (picker, confirm) must
    // not sit on top of an open menu, and a menu that lingered read as stuck.
    moreMenu.addEventListener('click', function () { _tdMoreSetOpen(false); });
    canvasEl.addEventListener('click', function (e) {
      if (moreMenu.hidden) return;
      var t = e && e.target;
      if (t && ((moreBtn.contains && moreBtn.contains(t)) || (moreMenu.contains && moreMenu.contains(t)))) return;
      _tdMoreSetOpen(false);
    });
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('keydown', function (e) {
        if (!e || e.key !== 'Escape' || moreMenu.hidden) return;
        _tdMoreSetOpen(false);
        if (typeof moreBtn.focus === 'function') { try { moreBtn.focus(); } catch (_) { /* no focus */ } }
      });
    }
    if (typeof globalThis.tdSyncRouteMoreButton === 'function') globalThis.tdSyncRouteMoreButton(canvasEl);
  }
  // Explicit "Change route" control (clear, focusable affordance).
  var changeBtn = canvasEl.querySelector('#td-route-change');
  if (changeBtn && !changeBtn._tdWired) {
    changeBtn._tdWired = true;
    changeBtn.addEventListener('click', function () {
      tdOpenRoutePicker(canvasEl);
    });
  }
  var clearBtn = canvasEl.querySelector('#td-route-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      tdClearRoute(canvasEl);
    });
  }
  // Offline-map cache button in the route-applied chip — mirrors the
  // TripMapPreviewCard pattern: creates an OfflineMapAction controller
  // over the shared mapLeaflet tile-cache seam.
  var tdRouteCacheBtn = canvasEl.querySelector('[data-bind="td-route-cache"]');
  if (tdRouteCacheBtn && !tdRouteCacheBtn._tdWired) {
    tdRouteCacheBtn._tdWired = true;
    tdRouteCacheBtn.addEventListener('click', function (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      var action = _tdRouteCacheAction(canvasEl);
      if (action) action.toggle();
    });
  }
  var backBtn = canvasEl.querySelector('#td-route-picker-back');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      tdCloseRoutePicker(canvasEl);
    });
  }
  var search = canvasEl.querySelector('#td-route-search');
  if (search) {
    search.addEventListener('input', function () {
      tdRenderRouteList(canvasEl, search.value);
    });
  }
  var list = canvasEl.querySelector('#td-route-list');
  if (list) {
    list.addEventListener('click', function (e) {
      var editBtn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.td-route-row-edit') : null;
      var row = e.target && typeof e.target.closest === 'function' ? e.target.closest('.td-route-row') : null;
      if (editBtn && row) {
        e.stopPropagation();
        var rid = row.getAttribute('data-route-id');
        var routes = tdReadSavedRoutes();
        for (var i = 0; i < routes.length; i++) {
          if (String(routes[i].id) === rid) { tdOpenRouteInMap(canvasEl, routes[i]); break; }
        }
        return;
      }
      if (row) tdSelectRoute(canvasEl, row.getAttribute('data-route-id'));
    });
    list.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var row = e.target && typeof e.target.closest === 'function' ? e.target.closest('.td-route-row') : null;
      if (!row) return;
      e.preventDefault();
      tdSelectRoute(canvasEl, row.getAttribute('data-route-id'));
    });
  }
  var useBtn = canvasEl.querySelector('#td-route-use');
  if (useBtn) {
    useBtn.addEventListener('click', function () {
      var routes = tdReadSavedRoutes();
      var selId = canvasEl._tdSelectedRouteId;
      for (var i = 0; i < routes.length; i++) {
        if (String(routes[i].id) === selId) { tdApplyRoute(canvasEl, routes[i]); return; }
      }
    });
  }
  var createBtn = canvasEl.querySelector('#td-route-create');
  if (createBtn) {
    createBtn.addEventListener('click', function () {
      tdCreateNewRoute(canvasEl);
    });
  }
};

globalThis.tdRefreshCanvasMapPreview = function tdRefreshCanvasMapPreview(canvasEl, state) {
  // Delegates to the shared TripMapPreviewCard module (extracted for
  // reuse in ActiveTripView). The module owns the empty-state / origin-
  // pin / loaded-route SVG + Leaflet layers; this wrapper keeps the
  // designer's public function name + call sites stable.
  if (!canvasEl || !state) return;
  if (typeof window === 'undefined' || !window.TripMapPreviewCard) return;
  try {
    window.TripMapPreviewCard.refresh(canvasEl, state, canvasEl._tdRoute || null, {
      // Calculate + Save are NOT handed to the card here (user request): they
      // moved into the WHERE section, next to the chain that feeds them. The
      // card only renders an action it has a host for, so omitting these two
      // is what removes its duplicates — leaving exactly one Calculate and one
      // Save on screen, with the visibility rule still owned by the card's
      // actionState().
      // The card's visible ⛶ button: the same drill-in as the surface tap, so
      // the affordance and the implicit gesture can never diverge.
      onExpand: function () { tdOpenCanvasMapReadOnly(canvasEl); }
    });
  } catch (_) { /* best-effort — never break the form refresh */ }
  // The WHERE section's own route actions mirror this card's, so they refresh
  // from the same call — after the card has re-read the applied route, which is
  // the input both surfaces decide from. The section's mode rides along: apply
  // and clear are the two transitions the pills-only path cannot see.
  if (typeof tdRefreshRouteActions === 'function') tdRefreshRouteActions(canvasEl, state);
  if (typeof tdRefreshRouteBarMode === 'function') tdRefreshRouteBarMode(canvasEl, state);
};

// The WHERE section's route lifecycle — tdRefreshRouteActions (the mirrored
// Calculate / Save visibility), tdRefreshRouteBarMode (the two-way mode
// exclusion) and tdCalculateRoute (the action) — lives in ./route-actions.mjs,
// not here: this file was already the designer's longest module.

// Manual trip → a real route (user request). The shared card routes the trip's
// own chain through MapRouter (the same seam MapView/MapPanel use) and hands
// the result here.
//
// INLINE and ROUTE-SLOT-ONLY (user requirement): a calculation is an OVERLAY
// derived from the trip the user already described. Unlike tdApplyRoute (the
// library apply, which populates the form from a route the user chose), it must
// never rewrite WHERE the trip goes — origin, destination, stops and their
// coordinates stay exactly as typed. What it contributes is the routed
// geometry + stats + its own named, typed POI waypoints, all of which ride
// INSIDE the route object on state.route (and canvasEl._tdRoute for the card),
// so the map card, the read-only drill-in, the hero band, the GPX export and
// the Active Trip handoff read the same artefact a loaded route would. No
// library write — that is the explicit Save action.
globalThis.tdApplyCalculatedRoute = function tdApplyCalculatedRoute(canvasEl, route) {
  if (!canvasEl || !route) return;
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  canvasEl._tdRoute = route;
  if (state) {
    state.routeId = '';     // never a library reference
    state.route = route;    // inline geometry + stats + POI waypoints
  }
  // The stats readout only (the shared route-details strip) — deliberately NOT
  // the WHERE applied chip or the tdApplyRoute field takeover: nothing in the
  // library is applied, so the picker's own affordances stay untouched and the
  // trip keeps every value the user entered.
  if (typeof tdRefreshRouteDetailsCard === 'function') tdRefreshRouteDetailsCard(canvasEl, route);
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    var msg = (typeof window.globalT === 'function')
      ? (window.globalT('designer.canvas.map.routeReady') || 'Route calculated')
      : 'Route calculated';
    window.globalShowToast(msg, 'success');
  }
  if (typeof tdRefreshCanvasMapPreview === 'function') tdRefreshCanvasMapPreview(canvasEl, state);
  if (typeof tdRefreshRouteDistance === 'function' && state) { try { tdRefreshRouteDistance(canvasEl, state); } catch (_) {} }
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
};

// A calculated route is DERIVED from the trip's chain: when a location changes,
// the geometry/stats no longer describe the trip, so drop the inline route and
// let the map card offer Calculate again. Library routes (an id / routeId) are
// untouched — they are the trip's chosen route and have their own Remove
// affordance. Trip fields are never restored here: a calculation never wrote
// them in the first place.
/**
 * Identity of the chain an applied route was measured for: every ordered point
 * at 5 dp, plus the transport and the trip's shape (a round trip's return leg is
 * already in `orderedTripPoints`, the one chain resolver).
 *
 * Used to answer "does this route still describe the roadmap?" — see
 * tdInvalidateInlineRoute.
 */
/**
 * The trip's chain AS A ROUTE — the record a MANUAL trip already deserves (user
 * request 2026-11-19: "can we unify the look of a manual route and a loaded
 * route? a manual route also needs the view on map. it should also have a save
 * in route cta (or update if already saved)").
 *
 * Deliberately NOT published to `canvasEl._tdRoute`: that handle means "a route
 * is applied", and a manual chain is not one. Its numbers are ESTIMATES —
 * straight-line distance, pace duration, the user's own ascent — which the card
 * states with a leading ≈.
 */
globalThis.tdBuildManualRoute = function tdBuildManualRoute(canvasEl, state) {
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  if (!st) return null;
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers)
    || (typeof globalThis !== 'undefined' && globalThis.RouteUiHelpers) || null;
  var pts = [];
  try {
    if (RU && typeof RU.orderedTripPoints === 'function') pts = RU.orderedTripPoints(st) || [];
  } catch (_) { pts = []; }
  var placed = [];
  for (var i = 0; i < pts.length; i++) {
    var p = pts[i];
    if (p && typeof p.lat === 'number' && isFinite(p.lat)
        && typeof p.lon === 'number' && isFinite(p.lon)) placed.push(p);
  }
  if (placed.length < 2) return null;
  var km = 0;
  try {
    if (RU && typeof RU.haversineKm === 'function') {
      for (var j = 1; j < placed.length; j++) {
        var leg = RU.haversineKm(placed[j - 1].lat, placed[j - 1].lon,
          placed[j].lat, placed[j].lon);
        if (isFinite(leg)) km += leg;
      }
    }
  } catch (_) { km = 0; }
  var actId = String(st.activity || '').trim();
  var routeAct = actId === 'hike' ? 'hiking' : actId === 'walk' ? 'walking'
    : actId === 'run' ? 'running' : actId === 'cycle' ? 'cycling' : (actId || 'hiking');
  var secs = 0;
  try {
    if (RU && typeof RU.estimateRouteDurationSec === 'function') {
      secs = Number(RU.estimateRouteDurationSec(km, routeAct)) || 0;
    }
  } catch (_) { secs = 0; }
  return {
    id: '',
    name: String(st.tripName || '').trim(),
    activity: routeAct,
    transportMode: st.transportMode || st.mode || '',
    waypoints: placed,
    distance: km,
    duration: secs > 0 ? secs : 0,
    ascent: (typeof st.ascent === 'number' && isFinite(st.ascent)) ? st.ascent : 0,
    statsSource: 'estimated',
    manual: true
  };
};

/**
 * Paint the applied card for whatever this section is showing: the APPLIED route
 * if there is one, else the manual chain's own record. ONE card, two sources —
 * which is the unification the user asked for: a manual trip keeps View on map,
 * Save/Update, the facts and the shape/elevation preview without a second
 * surface being invented for it.
 */
globalThis.tdPaintRouteCard = function tdPaintRouteCard(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  var applied = canvasEl._tdRoute || null;
  var route = applied;
  if (route) {
    canvasEl._tdManualRoute = null;
  } else if (typeof tdBuildManualRoute === 'function') {
    route = tdBuildManualRoute(canvasEl, st) || null;
    canvasEl._tdManualRoute = route;
  }
  var chip = canvasEl.querySelector('#td-route-applied');
  var trigger = canvasEl.querySelector('#td-route-open');
  if (!route) {
    if (chip) chip.hidden = true;
    if (trigger) trigger.hidden = false;
    return;
  }
  if (chip) chip.hidden = false;
  if (trigger) trigger.hidden = true;
  if (typeof tdRefreshRouteDetailsCard === 'function') tdRefreshRouteDetailsCard(canvasEl, route);
};

/**
 * Save (or UPDATE) the manual chain in the Saved Routes library. `saveRoute`
 * upserts on the id it is handed, so "update if already saved" is the same call
 * with the trip's existing `routeId` — one writer, no second code path.
 */
globalThis.tdSaveManualRoute = function tdSaveManualRoute(canvasEl, route) {
  var r = route || (canvasEl && canvasEl._tdManualRoute) || null;
  if (!canvasEl || !r) return null;
  var savedRoutes = (typeof window !== 'undefined') ? window.SavedRoutesPanel : null;
  if (!savedRoutes || typeof savedRoutes.saveRoute !== 'function') return null;
  var st = (typeof tdGetState === 'function') ? tdGetState() : null;
  // The applied handle can be the only carrier of the id (a trip-local route
  // published by tdApplyRoute), so it is consulted too — otherwise Update would
  // write a second copy of a record the library already holds.
  var existingId = (st && st.routeId) || (canvasEl._tdRoute && canvasEl._tdRoute.id) || '';
  var updating = !!existingId;
  var saved = null;
  try {
    saved = savedRoutes.saveRoute({
      id: updating ? existingId : undefined,
      name: r.name || (st && st.tripName) || undefined,
      activity: r.activity,
      distance: r.distance,
      duration: r.duration,
      ascent: r.ascent,
      waypoints: r.waypoints,
      transportMode: r.transportMode,
      // Straight line + pace, declared so the library says so rather than
      // presenting a manual chain as a routed measurement.
      statsSource: 'estimated'
    });
  } catch (_) { saved = null; }
  if (!saved) return null;
  if (st) {
    st.routeId = saved.id || st.routeId || '';
    st.routeName = saved.name || st.routeName || '';
    // The chain is still the record's SOURCE, so no route handle is published.
    st.route = null;
  }
  canvasEl._tdRouteChainSig = (typeof tdRouteChainSignature === 'function')
    ? tdRouteChainSignature(st) : null;
  if (typeof tdPaintRouteCard === 'function') tdPaintRouteCard(canvasEl, st);
  if (typeof tdRefreshRouteActions === 'function') tdRefreshRouteActions(canvasEl, st);
  return saved;
};

globalThis.tdRouteChainSignature = function tdRouteChainSignature(state) {
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  if (!st) return '';
  var pts = [];
  try {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers)
      || (typeof globalThis !== 'undefined' && globalThis.RouteUiHelpers) || null;
    if (RU && typeof RU.orderedTripPoints === 'function') {
      pts = RU.orderedTripPoints(st) || [];
    }
  } catch (_) { pts = []; }
  var parts = [];
  for (var i = 0; i < pts.length; i++) {
    var p = pts[i] || {};
    var lat = Number(p.lat);
    var lon = Number(p.lon);
    if (!isFinite(lat) || !isFinite(lon)) continue;
    parts.push(lat.toFixed(5) + ',' + lon.toFixed(5));
  }
  // The trip SHAPE is deliberately NOT part of this identity (user request
  // 2026-11-19: "if I have a saved route or loaded route and I do a round trip.
  // don't consider this as a change. we just doubled the estimation time and
  // distance, and elevation etc.. but the route is still the same"). A round
  // trip travels the SAME line back, so the shape only doubles the trip's
  // numbers — it must not read as a new chain and drop the applied route.
  return (st.transportMode || st.mode || '') + '|' + parts.join(';');
};

globalThis.tdInvalidateInlineRoute = function tdInvalidateInlineRoute(canvasEl) {
  if (!canvasEl) return;
  var route = canvasEl._tdRoute;
  if (!route) return;
  // A LIBRARY route is no longer immune (user request 2026-11-19: "if roadmap
  // changes i.e. adding a new waypoint, we need to update this as it becomes a
  // 'manual' route. the directions is no longer valid and it needs to be
  // recalculated, the estimation of time to complete, elevations won't be the
  // same"). Its line, steps, duration and ascent were measured for the OLD
  // chain, so once the chain differs they describe a trip that no longer
  // exists — and leaving them on screen was the bug.
  //
  // Signature, not "any call": an apply writes several fields in a row and
  // each write calls this, so a route must not be dropped while it is being
  // loaded. With no recorded baseline (a route applied before this rule) the
  // staleness cannot be proven, so it is kept.
  if (!route.inline) {
    var sigNow = (typeof tdRouteChainSignature === 'function')
      ? tdRouteChainSignature(null) : null;
    var sigBase = canvasEl._tdRouteChainSig;
    if (!sigNow || !sigBase || sigNow === sigBase) return;
  }
  canvasEl._tdRoute = null;
  canvasEl._tdRouteChainSig = null;
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (state) {
    state.route = null;
    // The IDENTIFIER survives (user request 2026-11-19: "if route is already
    // saved, we should say update instead of save"): the library entry still
    // exists, it simply no longer describes this chain. Keeping its id is what
    // lets the Save CTA say Update and re-save into the SAME record instead of
    // writing a duplicate of the same trip. Only an explicit clear (✕)
    // detaches the trip from the library.
    state.routeName = '';
    // The route-owned NUMBERS go with it: the trip is a manual chain now, so its
    // duration and elevation are ESTIMATES again. Only the values this route
    // actually wrote are cleared (the backup records them), never a distance or
    // ascent the user entered themselves.
    var applied = canvasEl._tdRouteFieldBackup && canvasEl._tdRouteFieldBackup.applied;
    if (applied) {
      if ('distance' in applied) {
        state.distance = null;
        state.distanceSource = '';
      }
      if ('ascent' in applied) state.ascent = 0;
    }
    // A library route's field backup describes the trip BEFORE it was applied;
    // it cannot be replayed onto a chain the user has since edited.
    canvasEl._tdRouteFieldBackup = null;
  }
  var details = canvasEl.querySelector('#td-canvas-route-details');
  if (details) details.hidden = true;
  if (typeof tdRefreshRouteDistance === 'function' && state) { try { tdRefreshRouteDistance(canvasEl, state); } catch (_) {} }
  // When the dropped route was PUBLISHED as loaded (the applied chip owns the
  // section — a restored trip's route, applied via tdApplyRoute), the manual
  // chain it stood in for comes back: a derived route dropped mid-edit must
  // not leave WHERE showing a chip for a route that no longer exists while
  // the pills stay hidden. Routes that never showed the chip (a live
  // calculation) skip this — their chain was visible the whole time.
  var chip = canvasEl.querySelector('#td-route-applied');
  if (chip && chip.hidden === false) {
    chip.hidden = true;
    var trigger = canvasEl.querySelector('#td-route-open');
    if (trigger) trigger.hidden = false;
    if (typeof tdRefreshAddStopCap === 'function') tdRefreshAddStopCap(canvasEl);
    if (typeof tdRefreshRouteBarMode === 'function') tdRefreshRouteBarMode(canvasEl, state);
    if (typeof tdRefreshRouteActions === 'function') tdRefreshRouteActions(canvasEl, state);
  }
  // The trip is a MANUAL chain again, so its time and elevation are ESTIMATES
  // (user request 2026-11-19: "the estimation of time to complete, elevations
  // won't be the same"). Recompute them from the chain that replaced the route
  // instead of leaving the dropped route's numbers on screen.
  if (typeof tdRefreshCompletion === 'function' && state) {
    try { tdRefreshCompletion(canvasEl, state); } catch (_) {}
  }
  if (typeof tdRefreshCanvasMapPreview === 'function' && state) {
    try { tdRefreshCanvasMapPreview(canvasEl, state); } catch (_) {}
  }
};

// Explicit opt-in: copy the inline calculated route into the Saved Routes
// library (the sync surface). Only from here on does the trip carry a routeId.
globalThis.tdSaveCalculatedRoute = function tdSaveCalculatedRoute(canvasEl, route) {
  if (!canvasEl || !route) return;
  if (typeof window === 'undefined' || !window.SavedRoutesPanel
      || typeof window.SavedRoutesPanel.saveRoute !== 'function') return;
  // The trip's OWN record is the one this write updates (user request
  // 2026-11-19: "it should say update route and allow me to save it again"):
  // saveRoute upserts on the id, so passing it is what makes Update an update
  // instead of a second copy of the same trip.
  var preState = (typeof tdGetState === 'function') ? tdGetState() : null;
  var saved = null;
  try {
    saved = window.SavedRoutesPanel.saveRoute({
      id: (preState && preState.routeId) || route.id || undefined,
      // The Calculate path produced this line, so its distance/elevation are
      // real — declared so the library never shows the "estimates" note on a
      // route the user actually routed (js/route-ui-helpers.mjs).
      statsSource: 'calculated',
      name: route.name,
      activity: route.activity,
      customActivityName: route.customActivityName || null,
      distance: route.distance,
      duration: route.duration,
      ascent: route.ascent,
      descent: route.descent,
      waypoints: route.waypoints,
      transportMode: route.transportMode,
      routeFeature: route.routeFeature,
      gpx: route.gpx
    });
  } catch (_) { saved = null; }
  if (!saved) return;
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  canvasEl._tdRoute = saved;
  if (state) {
    // The library entry is the single source of truth now — clear the inline
    // copy so the handoff never carries two copies of the same geometry.
    state.routeId = saved.id;
    state.route = null;
    state.routeName = saved.name;
  }
  // The promotion is silent state-wise (the trip's route slot just changed
  // owner), so confirm it — and name the entry, since the trip may have been
  // named after the route it was built from.
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    var savedMsg = (typeof window.globalT === 'function')
      ? (window.globalT('designer.canvas.map.routeSaved') || 'Saved to Routes')
      : 'Saved to Routes';
    window.globalShowToast(saved.name ? savedMsg + ' · ' + saved.name : savedMsg, 'success');
  }
  // Repaint the applied-route row from the LIBRARY copy: the Save action
  // itself disappears (canSave needs an id-less route), so without this the
  // only survivor of the save was the toast — the row still looked unsaved
  // (user request: the row must show the route is now saved).
  if (typeof tdRefreshRouteDetailsCard === 'function') tdRefreshRouteDetailsCard(canvasEl, saved);
  // The save CTA must land in its SAVED state (grey, check, disabled) in the
  // same gesture — the library's toast is not this section's repaint.
  if (typeof tdRefreshRouteActions === 'function') {
    tdRefreshRouteActions(canvasEl, (typeof tdGetState === 'function') ? tdGetState() : null);
  }
  if (typeof tdRefreshCanvasMapPreview === 'function') tdRefreshCanvasMapPreview(canvasEl, state);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
};

globalThis.tdLeafletOriginIcon = function tdLeafletOriginIcon(L) {
  if (!L || typeof L.divIcon !== 'function') return undefined;
  return L.divIcon({ className: 'td-leaflet-origin-icon', html: '📍', iconSize: [24, 24], iconAnchor: [12, 24] });
};

globalThis.tdTryInitLeafletMap = function tdTryInitLeafletMap(rootEl, state) {
  if (!rootEl || typeof window === "undefined") return;
  // Need origin with coordinates.
  if (!state || !state.origin) return;
  // Lazy-load Leaflet via the shared mapLeaflet loader: window.L is only
  // set after a map surface boots, so without this the canvas preview
  // stayed a decorative placeholder until the user opened the fullscreen
  // map (which loaded Leaflet itself). ensureLeaflet is idempotent; on
  // resolve the re-entrant call runs the normal first-init path. State is
  // re-read at resolve time so a stale captured snapshot can't pin old
  // coordinates.
  if (!window.L) {
    if (window.mapLeaflet && typeof window.mapLeaflet.ensureLeaflet === 'function') {
      window.mapLeaflet.ensureLeaflet()
        .then(function () { tdTryInitLeafletMap(rootEl, tdGetState()); })
        .catch(function () { /* offline — keep the placeholder */ });
    }
    return;
  }
  // Parse coordinates from origin ("lat, lon" or "lat,lon" format).
  var coordMatch = state.origin.match(/^(\-?\d+\.?\d*)\s*[,;\s]\s*(\-?\d+\.?\d*)$/);
  if (!coordMatch) return;
  var lat = parseFloat(coordMatch[1]);
  var lon = parseFloat(coordMatch[2]);
  if (isNaN(lat) || isNaN(lon)) return;
  // Find the .td-insp-map container.
  var mapContainer = rootEl.querySelector(".td-insp-map");
  if (!mapContainer) return;
  try {
    // Cache check — reuse existing map instance.
    if (mapContainer._leafletMap) {
      mapContainer._leafletMap.setView([lat, lon], 10);
      if (mapContainer._leafletMarker) {
        mapContainer._leafletMarker.setLatLng([lat, lon]);
      } else {
        mapContainer._leafletMarker = window.L.marker([lat, lon], {
          icon: tdLeafletOriginIcon(window.L)
        }).addTo(mapContainer._leafletMap);
      }
      // Update destination marker + polyline on existing map.
      var destCoords = _resolveDestCoords(state);
      if (destCoords) {
        if (mapContainer._leafletDestMarker) mapContainer._leafletDestMarker.remove();
        if (mapContainer._leafletPolyline) mapContainer._leafletPolyline.remove();
        mapContainer._leafletDestMarker = window.L.marker(destCoords, {
          icon: window.L.divIcon({ className: 'td-leaflet-dest-icon', html: '🏁', iconSize: [24,24], iconAnchor: [12,12] })
        }).addTo(mapContainer._leafletMap);
        var _updBounds = window.L.latLngBounds([[lat, lon], destCoords]);
        mapContainer._leafletMap.fitBounds(_updBounds, { padding: [30, 30] });
        mapContainer._leafletPolyline = window.L.polyline([[lat, lon], destCoords], {
          color: '#06b6d4', weight: 2, dashArray: '6 8', opacity: 0.8
        }).addTo(mapContainer._leafletMap);
      }
      tdMarkPreviewTappable(mapContainer, lat, lon, destCoords);
      return;
    }
    // First init — clear the decorative overlay content and create the map.
    // If a loaded-route host map is attached to a child, tear it down
    // cleanly first so the wipe doesn't orphan a live Leaflet instance.
    //
    // Guard: when the trip has 2+ chain points (origin + destination or
    // stops), initRouteMap → renderMiniRouteMap will own the map on the
    // canonical host. tdTryInitLeafletMap must NOT destroy that host or
    // create its own container-level map — the two maps would fight over
    // the same .td-insp-map container, and the deferred ensureLeaflet
    // callback can re-enter after renderMiniRouteMap already set up the
    // host, destroying it with innerHTML="". Yield entirely when a chain
    // route exists so the canonical path is the sole owner.
    var _chainPts = [];
    var _RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    if (_RU && typeof _RU.orderedTripPoints === 'function') {
      try { _chainPts = _RU.orderedTripPoints(state) || []; } catch (_) { _chainPts = []; }
    }
    _chainPts = _chainPts.filter(function (p) {
      return p && typeof p.lat === 'number' && typeof p.lon === 'number';
    });
    if (_chainPts.length >= 2) {
      // A chain route exists — let initRouteMap render it. The host may
      // already be live from a prior initRouteMap call, or will be
      // created by the upcoming tdRefreshCanvasMapPreview → initRouteMap.
      tdMarkPreviewTappable(mapContainer, lat, lon, _resolveDestCoords(state));
      return;
    }
    // The shared card now owns the start-only preview too. Yield before the
    // legacy L.map branch below: its Leaflet loader may be in flight, and a
    // second L.map() on the same canonical host would double-initialize it.
    var _sharedOriginHost = mapContainer.querySelector('#td-canvas-origin-host');
    if (_sharedOriginHost && window.TripMapPreviewCard
        && typeof window.TripMapPreviewCard.initOriginMap === 'function') {
      try {
        window.TripMapPreviewCard.initOriginMap(mapContainer, { lat: lat, lon: lon },
          state.originName || state.origin || '');
        mapContainer._leafletMap = _sharedOriginHost._tdLeafletMap || null;
        mapContainer._leafletMarker = _sharedOriginHost._tdLocationMarker || null;
        tdMarkPreviewTappable(mapContainer, lat, lon, null);
      } catch (_) { /* the shared preview keeps its placeholder */ }
      return;
    }
    var _routeHost = mapContainer.querySelector('#td-canvas-leaflet-host');
    if (_routeHost && _routeHost._tdLeafletMap) {
      try { _routeHost._tdLeafletMap.remove(); } catch (_) {}
      _routeHost._tdLeafletMap = null;
      _routeHost._tdLeafletPolyline = null;
      _routeHost._tdLeafletMarkers = null;
    }
    // This map gets a HOST of its own, exactly like the route preview above —
    // never the .td-insp-map container itself. Creating it on the container
    // required `mapContainer.innerHTML = ""`, and that wipe took the CARD's
    // own layers with it: the empty-state guidance, the SVG route fallback,
    // the origin pin and the coords/hint overlay all live in that container,
    // so one coord-origin init left the card unable to show — or hide — any of
    // them ever again (user report: "No trip map yet" standing over a card
    // that already has a start + destination chain). One owner per layer: this
    // map fills the surface, the card's layers stay above it.
    var originHost = mapContainer.querySelector('#td-canvas-origin-host');
    if (!originHost) {
      originHost = document.createElement('div');
      originHost.id = 'td-canvas-origin-host';
      originHost.className = 'td-canvas-origin-host';
      mapContainer.insertBefore(originHost, mapContainer.firstChild);
    }
    originHost.hidden = false;
    mapContainer.style.background = "none";
    var map = window.L.map(originHost, {
      zoomControl: false, attributionControl: true, dragging: false,
      scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false,
      keyboard: false, tap: false, touchZoom: false
    });
    map.setView([lat, lon], 10);
    // Same basemap every other map surface draws (the shared
    // mapLeaflet.createBaseLayer + the user's tile choice, which is also the
    // service worker's tile whitelist). This keyless origin/destination
    // thumbnail used to pin raw OSM tiles, so it was the ONE preview that
    // ignored the tile preference and went blank offline while the panels
    // kept working (F11 residue). Raw OSM stays the pre-bridge fallback.
    if (window.mapLeaflet && typeof window.mapLeaflet.createBaseLayer === 'function') {
      window.mapLeaflet.createBaseLayer(window.L, window.mapLeaflet.activeTileId()).addTo(map);
    } else {
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18
      }).addTo(map);
    }
    var marker = window.L.marker([lat, lon], {
      icon: tdLeafletOriginIcon(window.L)
    }).addTo(map);

    // Draw route preview line when both origin and destination have coords.
    var destCoords = _resolveDestCoords(state);
    if (destCoords) {
      // Clean up stale destination marker + polyline from previous renders.
      if (mapContainer._leafletDestMarker) { mapContainer._leafletDestMarker.remove(); }
      if (mapContainer._leafletPolyline) { mapContainer._leafletPolyline.remove(); }
      mapContainer._leafletDestMarker = window.L.marker(destCoords, {
        icon: window.L.divIcon({ className: 'td-leaflet-dest-icon', html: '🏁', iconSize: [24, 24], iconAnchor: [12, 12] })
      }).addTo(map);
      // Fit bounds to show both markers.
      var bounds = window.L.latLngBounds([[lat, lon], destCoords]);
      map.fitBounds(bounds, { padding: [30, 30] });
      // Dashed route line.
      mapContainer._leafletPolyline = window.L.polyline([[lat, lon], destCoords], {
        color: '#06b6d4', weight: 2, dashArray: '6 8', opacity: 0.8
      }).addTo(map);
    }

    mapContainer._leafletMap = map;
    mapContainer._leafletMarker = marker;
    tdMarkPreviewTappable(mapContainer, lat, lon, destCoords);
  } catch (_) { /* Leaflet may not be loaded — best-effort */ }
};

globalThis.tdTryInitCanvasRouteMap = function tdTryInitCanvasRouteMap(canvasEl, route) {
  // Delegates to the shared TripMapPreviewCard.initRouteMap (Leaflet
  // host init/teardown for the loaded-route polyline). Kept as a thin
  // wrapper so the designer's call sites + tests stay stable.
  if (typeof window === 'undefined' || !window.TripMapPreviewCard) return false;
  try { return window.TripMapPreviewCard.initRouteMap(canvasEl, route); }
  catch (_) { return false; }
};

globalThis.tdOpenMapLocationPicker = function tdOpenMapLocationPicker(canvasEl, field) {
  if (typeof window === 'undefined') return;
  // Guard: MapView must be available (not all envs have it).
  if (!window.MapService || typeof window.MapService.open !== 'function') {
    if (typeof window.prompt === 'function') {
      var label = field === 'origin' ? tdResolveBadgeText('designer.where.startPoint', 'Start point') : tdResolveBadgeText('designer.where.endPoint', 'End point');
      var val = window.prompt(label + ' location');
      if (val) tdSetField(canvasEl, field, val);
    }
    return;
  }
  // Set the on-close callback: when the user closes the map, reverse-
  // geocode the center coordinates and populate the field.
  window.__mapViewOnClose = function (center) {
    if (!center || typeof center.lat !== 'number' || typeof center.lon !== 'number') return;
    if (window.API && typeof window.API.rpc === 'function') {
      window.cachedRpc('reverseGeocode', { lat: center.lat, lon: center.lon }, { ttl: 21600 })
        .then(function (name) {
          if (name && typeof name === 'string') {
            tdSetField(canvasEl, field, name);
          } else {
            tdSetField(canvasEl, field, center.lat.toFixed(4) + ', ' + center.lon.toFixed(4));
          }
        })
        .catch(function () {
          tdSetField(canvasEl, field, center.lat.toFixed(4) + ', ' + center.lon.toFixed(4));
        });
    } else {
      tdSetField(canvasEl, field, center.lat.toFixed(4) + ', ' + center.lon.toFixed(4));
    }
  };
  // Open MapView in single-point mode. Use the user's home location from
  // localStorage as the initial center; fall back to central Europe if
  // no home is set (the user will pan/zoom from there).
  var defaultLat = 48, defaultLon = 2;
  try {
    var homeRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
    if (homeRaw) {
      var home = JSON.parse(homeRaw);
      if (home && typeof home.lat === 'number' && typeof home.lon === 'number') {
        defaultLat = home.lat;
        defaultLon = home.lon;
      }
    }
  } catch (_) { /* blocked localStorage — use hardcoded default */ }
  window.MapService.open({ mode: 'single', lat: defaultLat, lon: defaultLon, name: 'Pick your ' + (field === 'origin' ? 'origin' : 'destination') + ' on the map, then close' });
  // P5.6 guard: if the map modal didn't open (pro gate blocked, error),
  // clear the callback so it doesn't leak to the next MapView session.
  // Schedule the check after the current tick so async opens can settle.
  setTimeout(function () {
    var modalEl = document.getElementById('map-view-modal');
    if (!modalEl || modalEl.classList.contains('hidden')) {
      window.__mapViewOnClose = null;
    }
  }, 500);
};

globalThis.tdMapInspirationActivity = function tdMapInspirationActivity(label) {
  if (!label) return '';
  var s = String(label).toLowerCase();
  // 'hik' (not 'hike'): the app's canonical display label is 'Hiking'
  // (`RouteUiHelpers.ACTIVITY_LABELS`, the route importer, the gear dialogs),
  // and 'hiking' = h-i-k-i-n-g contains no 'hike' — so the 'hike' stem matched
  // only the short label 'Hike' and every HIKING draft came back with What
  // empty (measured on the served app: a 'Hiking' prefill through this mapper
  // returned ''). 'trek' stays for the trekking alias.
  if (s.indexOf('hik') !== -1 || s.indexOf('trek') !== -1) return 'hike';
  if (s.indexOf('walk') !== -1) return 'walk';
  if (s.indexOf('run') !== -1 || s.indexOf('jog') !== -1) return 'run';
  if (s.indexOf('cycl') !== -1 || s.indexOf('bike') !== -1) return 'cycle';
  return '';
};
