/**
 * js/route-details.mjs — the shared "Details and Elevation" route strip.
 * ============================================================================
 *
 * The ONE definition of how a route's details are shown on a panel surface: the
 * title row, the four stat cells (distance · duration · ascent · descent) and
 * the interactive elevation profile — extracted from `src/panels/MapPanel.mjs`
 * (god-file decoupling, AGENTS §4.2) so a second surface renders the SAME
 * thing instead of growing a copy (user request).
 *
 * The markup is deliberately self-contained: it reuses the `.mp-details*` /
 * `.mp-preview-stats` / `.mp-elevation-chart` classes that already ship globally
 * with the shell (`src/panels/MapPanel.css`, included once as `#map-css`), so a
 * consumer only needs this module + a host element.
 *
 * Posture: a real ESM module with named exports, imported by consumers — no
 * `window.*` bridge (AGENTS §4.6/§8: the sanctioned-bridge list is closed and
 * this seam needs no global: every consumer of the strip is already ESM).
 * It reads the shared formatting from `js/route-ui-helpers.mjs` rather than
 * re-deriving it, so the strip can never disagree with the export sheet, the
 * saved-route preview or the widgets about what "46,1 km" means.
 *
 * API:
 *   DETAILS_IDS                     — the default ids (override with opts.ids)
 *   ELEVATION_VIEWBOX               — the profile SVG viewBox constants
 *   statValues(stats)               — { distance, duration, ascent, descent }
 *                                     display strings from canonical metric
 *                                     numbers (see statsFromRoute)
 *   statsFromRoute(route)           — canonical numbers + provenance for a route
 *                                     record/object (convenience for a consumer
 *                                     that holds a route rather than numbers)
 *   buildRouteDetailsHtml(opts)     — the strip markup (string), embeddable in
 *                                     any markup pipeline
 *   paintRouteStats(root, stats, opts) — write the four cells (null → placeholders)
 *   paintElevationProfile(chartEl, opts) — draw the profile; returns the painted
 *                                     series (or null when there is no real
 *                                     elevation, leaving the honest empty state)
 *   showElevationCursor(chartEl, km) / hideElevationCursor(chartEl)
 *                                   — drive the profile cursor from the outside
 *                                     (the map highlights the profile point under
 *                                     the pointer)
 *   attachRouteDetails(root, opts)  — wire an already-rendered strip →
 *                                     { root, ids, paintStats, paintElevation,
 *                                       showCursor, hideCursor, setCollapsed,
 *                                       isCollapsed, destroy }
 *   mountRouteDetails(host, opts)   — buildRouteDetailsHtml + attach (the entry
 *                                     point for a surface with no markup
 *                                     pipeline) → the same handle
 *
 * opts (build/mount/attach):
 *   ids        — id overrides, keyed by DETAILS_IDS
 *   stats      — canonical metric numbers (see statsFromRoute) painted at build
 *   titleField — { value, placeholder, label, maxLength } | false to omit the
 *                title row entirely
 *   collapsed  — start collapsed (default true: the shipping map behaviour)
 *   waypoints  — [{ lat, lon, elev, type }] — profile fallback + marker dots
 *   coords     — route geometry [lon, lat, elev] (the full ORS profile)
 *   units      — { distance(km), elevation(metres), duration(sec) } formatters
 *   t / esc    — i18n + escaping seams (default: route-ui-helpers)
 *
 * Chart hooks (usually supplied by attach/mount):
 *   onHoverPoint(pt) — { lat, lon, elev, dist } under the cursor
 *   onHoverEnd()     — cursor left the chart (the map drops its marker)
 *   onClickPoint(pt) — the profile was tapped at a point
 *   onProfile(series) — the painted series (or null) — for a consumer that
 *                      needs the derived min/max/total
*   onToggle(collapsed)  — the USER expanded/collapsed the strip (not fired by
*                      a programmatic setCollapsed), for a consumer that
*                      persists the disclosure across renders
*   onToggleClick()     — replaces the chevron button's default toggle behaviour
*                      (Map panel: open the route-details page instead of
*                      collapsing the inline strip). The header bar still
*                      toggles the inline section when this option is set.
 */

import {
  esc as _rdEsc,
  t as _rdT,
  fmtDuration as _rdFmtDuration,
  fmtRouteDist as _rdFmtDist,
  fmtRouteElev as _rdFmtElev,
  haversineKm as _rdHaversine,
  computeRouteStats as _rdComputeRouteStats,
  routeStatsAreEstimated as _rdStatsAreEstimated,
  routeStatsSource as _rdStatsSource
} from '/js/route-ui-helpers.mjs';

/** The canonical ids the strip renders. A consumer may override any of them. */
export const DETAILS_IDS = {
  root: 'mp-details',
  header: 'mp-details-header',
  toggle: 'mp-details-collapse-btn',
  body: 'mp-details-body',
  title: 'mp-route-title-input',
  stats: 'mp-preview-stats',
  distance: 'mp-preview-dist',
  duration: 'mp-preview-dur',
  ascent: 'mp-preview-elev',
  descent: 'mp-preview-desc',
  chart: 'mp-elevation-chart',
  empty: 'mp-elevation-empty'
};

/** Profile viewBox constants — the chart is drawn in this coordinate space. */
export const ELEVATION_VIEWBOX = { W: 800, H: 130, padX: 24, padY: 22 };

function _rdStatIcon(name) {
  var base = '<svg class="ul-ico-svg mp-stat-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
  if (name === 'distance') return base + '<path d="M4 7h16"></path><path d="M7 4v6"></path><path d="M17 4v6"></path><path d="M12 4v3"></path></svg>';
  if (name === 'duration') return base + '<circle cx="12" cy="12" r="8"></circle><path d="M12 8v4l3 2"></path></svg>';
  if (name === 'ascent') return base + '<path d="M4 18h16"></path><path d="M7 18l5-9 5 9"></path><path d="M10.5 13h3"></path></svg>';
  if (name === 'descent') return base + '<path d="M4 6h16"></path><path d="M7 6l5 9 5-9"></path><path d="M10.5 11h3"></path></svg>';
  return base + '<circle cx="12" cy="12" r="8"></circle></svg>';
}

/** The four cells, in display order, with their label key, icon and tone. */
const STAT_CELLS = [
  { key: 'distance', id: 'distance', icon: _rdStatIcon('distance'), i18n: 'panel.map.distance', label: 'Distance', tone: 'accent' },
  { key: 'duration', id: 'duration', icon: _rdStatIcon('duration'), i18n: 'panel.map.duration', label: 'Duration', tone: '', est: true },
  { key: 'ascent', id: 'ascent', icon: _rdStatIcon('ascent'), i18n: 'panel.map.ascent', label: 'Ascent', tone: 'green' },
  { key: 'descent', id: 'descent', icon: _rdStatIcon('descent'), i18n: 'panel.map.descent', label: 'Descent', tone: 'pink' }
];

/** The resting values the cells show before a route exists. */
const EMPTY_STAT_VALUES = { distance: '--', duration: '-- hrs', ascent: '+-- m', descent: '-- m' };

function _rdResolveIds(opts) {
  var o = opts || {};
  var out = {};
  for (var k in DETAILS_IDS) { if (Object.prototype.hasOwnProperty.call(DETAILS_IDS, k)) out[k] = DETAILS_IDS[k]; }
  var over = o.ids || {};
  for (var ok in over) { if (Object.prototype.hasOwnProperty.call(over, ok)) out[ok] = over[ok]; }
  return out;
}

function _rdT2(opts, key, fallback) {
  var t = (opts && typeof opts.t === 'function') ? opts.t : _rdT;
  return t(key, fallback) || fallback || key;
}
function _rdEsc2(opts, value) {
  var escFn = (opts && typeof opts.esc === 'function') ? opts.esc : _rdEsc;
  return escFn(value == null ? '' : value);
}
function _rdFmt(opts, which, value) {
  var u = (opts && opts.units) || {};
  if (typeof u[which] === 'function') return u[which](value);
  if (which === 'distance') return _rdFmtDist(value);
  if (which === 'elevation') return _rdFmtElev(value);
  return _rdFmtDuration(value);
}
function _rdIsNum(v) {
  return typeof v === 'number' && isFinite(v);
}

/* ═══════════════════════════════════════════════════════════════════════════
   STATS — one formatter for the cells, one for a route record
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Canonical numbers → the four DISPLAY strings. Everything that decides how a
 * stat reads (the unit preference, the `~` on a modelled duration, the `+` on
 * an ascent, "magnitude only" for the descent — the cell beside it already
 * carries the direction) lives here, so no consumer re-derives it.
 *
 * @param {object|null} stats — { km, durationSec, ascentM, descentM,
 *   ascentEstimated?, descentEstimated? }. Anything missing or non-finite keeps
 *   its resting placeholder instead of printing a fabricated zero.
 * @param {object} [opts] — { units }
 * @returns {{distance: string, duration: string, ascent: string, descent: string}}
 */
export function statValues(stats, opts) {
  var s = stats || {};
  var out = {
    distance: EMPTY_STAT_VALUES.distance,
    duration: EMPTY_STAT_VALUES.duration,
    ascent: EMPTY_STAT_VALUES.ascent,
    descent: EMPTY_STAT_VALUES.descent
  };
  if (_rdIsNum(s.km)) out.distance = _rdFmt(opts, 'distance', s.km);
  if (_rdIsNum(s.durationSec) && s.durationSec > 0) {
    // '~' because a route duration is a modelled pace, not a measurement.
    out.duration = '~' + _rdFmt(opts, 'duration', s.durationSec);
  }
  if (_rdIsNum(s.ascentM)) {
    out.ascent = (s.ascentEstimated ? '+~' : '+') + _rdFmt(opts, 'elevation', s.ascentM);
  }
  if (_rdIsNum(s.descentM)) {
    out.descent = (s.descentEstimated ? '~' : '') + _rdFmt(opts, 'elevation', s.descentM);
  }
  return out;
}

function _rdStatsEstimated(stats) {
  var s = stats || {};
  if (s.estimated || s.distanceEstimated || s.ascentEstimated || s.descentEstimated) return true;
  return s.source === 'estimated';
}

function _rdStatsWarnHtml(opts, estimated) {
  var msg = _rdT2(opts, 'panel.savedRoutes.statsEstimatedWhy', 'This route has no calculated route: the distance is straight-line between the points, and duration and elevation are estimates.');
  // Escaped AT the attribute boundary, in both places. The value is text, and
  // the boundary audit reads the call where it is written — a pre-escaped local
  // is indistinguishable from an unescaped one at the concatenation site.
  return '<span class="sr-stats-warn" role="img"'
    + ' title="' + _rdEsc2(opts, msg) + '"'
    + ' aria-label="' + _rdEsc2(opts, msg) + '"'
    + (estimated ? '' : ' hidden')
    + '><svg class="ul-ico-svg sr-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
    + '<path d="M12 4 3.5 19h17L12 4z"></path><path d="M12 9v4"></path><path d="M12 16.5h.01"></path></svg></span>';
}

/**
 * A route object/record → the canonical metric numbers `statValues` consumes
 * (canonical because every producer — the map, a save, the exporter — reads the
 * same `RouteUiHelpers.computeRouteStats`). `*Estimated` follows the route's own
 * stats provenance: a record with no real line reports straight-line numbers and
 * a modelled duration, and the strip says so with the `~` markers.
 *
 * @param {object} route — { distance, ascent, descent, duration, waypoints,
 *   routeFeature, statsSource }
 * @returns {object} stats for statValues/paintRouteStats
 */
export function statsFromRoute(route) {
  var r = route || {};
  var c = _rdComputeRouteStats(r);
  var source = _rdStatsSource(r);
  var estimated = (typeof _rdStatsAreEstimated === 'function') ? !!_rdStatsAreEstimated(r) : (source === 'estimated');
  return {
    km: c.dist,
    durationSec: c.duration,
    ascentM: c.ascent,
    descentM: c.descent,
    ascentEstimated: estimated,
    descentEstimated: estimated,
    distanceEstimated: estimated,
    source: source
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   MARKUP
   ═══════════════════════════════════════════════════════════════════════════ */

function _rdStatCellHtml(cell, ids, values, opts) {
  var tone = cell.tone ? ' ' + cell.tone : '';
  // The duration cell carries the "(est.)" marker: every route duration is a
  // modelled pace, including a calculated one.
  var est = cell.est
    ? ' <span class="mp-stat-est">(' + _rdEsc2(opts, _rdT2(opts, 'panel.map.estimated', 'est.')) + ')</span>'
    : '';
  return '<div class="mp-stat"><div class="mp-stat-label">'
    + '<span class="mp-stat-ico" aria-hidden="true">' + cell.icon + '</span> '
    + '<span class="mp-stat-label-text" data-i18n="' + cell.i18n + '">' + cell.label + '</span>'
    + est
    + '</div><div class="mp-stat-val' + tone + '" id="' + ids[cell.id] + '">'
    + _rdEsc2(opts, values[cell.key]) + '</div></div>';
}

/** The strip's honest empty state — no elevation to plot means no plot. */
export function elevationEmptyHtml(opts) {
  var ids = _rdResolveIds(opts);
  return '<div class="mp-elevation-empty" id="' + ids.empty + '">'
    + '<span class="mp-elevation-empty-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span>'
    + '<span data-i18n="panel.map.elevationEmpty">'
    + _rdEsc2(opts, _rdT2(opts, 'panel.map.elevationEmpty', 'Add waypoints with elevation to see the profile'))
    + '</span></div>';
}

/**
 * The strip markup: header + disclosure, title row, the four stat cells and the
 * elevation profile host (with its empty state). Pure — pass it to any markup
 * pipeline, then `attachRouteDetails` to wire it.
 *
 * The four cells are built from the shared label/icon/tone table with each
 * label in its own span, so a narrow rail ellipsizes the WORD instead of
 * overflowing the cell.
 */
export function buildRouteDetailsHtml(opts) {
  var o = opts || {};
  var ids = _rdResolveIds(o);
  var values = statValues(o.stats, o);
  var collapsed = o.collapsed !== false;
  var titleField = (o.titleField === false) ? null : (o.titleField || {});
  var out = '<div class="mp-details' + (collapsed ? ' collapsed' : '') + '" id="' + ids.root + '">'
    + '<div class="mp-details-header" id="' + ids.header + '">'
    + '<div class="mp-details-header-label">'
    + '<h4 data-i18n="panel.map.detailsAndElevation">'
    + _rdEsc2(o, _rdT2(o, 'panel.map.detailsAndElevation', 'Details and Elevation'))
    + '</h4></div>'
    // Disclosure chevron on the RIGHT: the header is space-between, so the
    // label takes the leading edge and the control the trailing one.
    + '<button type="button" class="panel-icon-btn-sm mp-details-collapse-btn" id="' + ids.toggle + '"'
    + ' aria-label="' + _rdEsc2(o, _rdT2(o, 'panel.savedRoutes.toggleDetails', 'Toggle route details')) + '"'
    + ' aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-controls="' + ids.body + '">▼</button>'
    + '</div>'
    + '<div class="mp-details-body" id="' + ids.body + '">';
  if (titleField) {
    var placeholder = titleField.placeholder != null
      ? titleField.placeholder
      : _rdT2(o, 'panel.map.routeTitlePlaceholder', 'Route title…');
    var label = titleField.label != null
      ? titleField.label
      : _rdT2(o, 'panel.map.titleLabel', 'Title');
    var maxLength = titleField.maxLength || 80;
    out += '<div class="mp-route-head" id="mp-route-head">'
      + '<label class="mp-field-label" for="' + ids.title + '" data-i18n="panel.map.titleLabel">'
      + _rdEsc2(o, label) + '</label>'
      + '<input type="text" class="mp-route-title-input" id="' + ids.title + '" maxlength="' + maxLength + '"'
      + ' placeholder="' + _rdEsc2(o, placeholder) + '" aria-label="' + _rdEsc2(o, placeholder) + '"'
      + ' value="' + _rdEsc2(o, titleField.value == null ? '' : titleField.value) + '">'
      + '</div>';
  }
  var est = o.statsEstimated === true || (_rdStatsEstimated(o.stats) && !!o.stats);
  out += '<div class="mp-preview-stats' + (est ? ' is-estimated' : '') + '" id="' + ids.stats + '">';
  for (var i = 0; i < STAT_CELLS.length; i++) {
    out += _rdStatCellHtml(STAT_CELLS[i], ids, values, o);
  }
  out += _rdStatsWarnHtml(o, est);
  out += '</div>'
    + '<div class="mp-elevation-chart" id="' + ids.chart + '">'
    + elevationEmptyHtml(o)
    + '</div>'
    + '</div>'
    + '</div>';
  return out;
}

/**
 * Write the four cells. `stats === null` restores the resting placeholders (a
 * panel with fewer than two stops has nothing to report and says so).
 * @returns {boolean} true when the cells were found and written.
 */
export function paintRouteStats(root, stats, opts) {
  if (!root || typeof root.querySelector !== 'function') return false;
  var ids = _rdResolveIds(opts);
  var values = statValues(stats, opts);
  var wrote = false;
  for (var i = 0; i < STAT_CELLS.length; i++) {
    var cell = STAT_CELLS[i];
    var el = root.querySelector('#' + ids[cell.id]);
    if (!el) continue;
    el.textContent = values[cell.key];
    wrote = true;
  }
  var statsEl = root.querySelector('#' + ids.stats);
  if (statsEl) {
    var est = _rdStatsEstimated(stats) && !!stats;
    if (est) statsEl.classList.add('is-estimated');
    else statsEl.classList.remove('is-estimated');
    var warn = statsEl.querySelector('.sr-stats-warn');
    if (warn) warn.hidden = !est;
  }
  return wrote;
}

/* ═══════════════════════════════════════════════════════════════════════════
   ELEVATION PROFILE
   ═══════════════════════════════════════════════════════════════════════════ */

/** The chart's painted series description (also stored on the host element so
 *  the cursor can be driven later without re-deriving anything). */
function _rdSeries(totalKm, series) {
  return {
    source: series.source,
    cumDists: series.cumDists,
    elevs: series.elevs,
    coords: series.coords,
    minE: series.minE,
    maxE: series.maxE,
    totalKm: totalKm,
    markers: series.markers
  };
}

/**
 * Build the profile series from real elevation data — the ORS polyline first
 * (per-vertex z), else the waypoints' own elevations. Returns null when neither
 * carries at least two real values: a profile is never fabricated (a partial
 * set is refused rather than drawn through invented zeroes).
 */
export function elevationSeries(opts) {
  var o = opts || {};
  var coords = Array.isArray(o.coords) ? o.coords : null;
  var wps = Array.isArray(o.waypoints) ? o.waypoints : [];
  var haversine = (typeof o.haversineKm === 'function') ? o.haversineKm : _rdHaversine;

  if (coords && coords.length >= 2 && _rdIsNum(coords[0] && coords[0][2])) {
    var cumDists = [0];
    var elevs = [coords[0][2]];
    var minE = coords[0][2], maxE = coords[0][2];
    for (var ci = 1; ci < coords.length; ci++) {
      if (coords[ci].length < 3) continue;
      cumDists.push(cumDists[cumDists.length - 1]
        + haversine(coords[ci - 1][1], coords[ci - 1][0], coords[ci][1], coords[ci][0]));
      elevs.push(coords[ci][2]);
      if (coords[ci][2] < minE) minE = coords[ci][2];
      if (coords[ci][2] > maxE) maxE = coords[ci][2];
    }
    if (cumDists.length < 2) return null;
    var totalKm = cumDists[cumDists.length - 1] || 1;
    // Waypoint dots sit on the profile where their coordinate is closest to the
    // track — the profile's x axis is DISTANCE along the route, not index.
    var markers = [];
    var markerColors = o.markerColors || { origin: 'var(--success, #10b981)', dest: 'var(--mp-dest, #e67e22)' };
    for (var wi = 0; wi < wps.length; wi++) {
      var wp = wps[wi];
      if (!wp || !_rdIsNum(wp.lat) || !_rdIsNum(wp.lon)) continue;
      var bestCi = 0, bestDist = Infinity;
      for (var wc = 0; wc < coords.length; wc++) {
        if (coords[wc].length < 3) continue;
        var d = haversine(wp.lat, wp.lon, coords[wc][1], coords[wc][0]);
        if (d < bestDist) { bestDist = d; bestCi = wc; }
      }
      markers.push({
        km: cumDists[bestCi] || 0,
        elev: coords[bestCi][2],
        color: markerColors[wp.type] || 'var(--accent-blue, #3b82f6)',
        num: wi + 1
      });
    }
    return _rdSeries(totalKm, {
      source: 'geometry', cumDists: cumDists, elevs: elevs, coords: coords,
      minE: minE, maxE: maxE, markers: markers
    });
  }

  // Waypoint-only fallback: fewer than two real per-waypoint elevations cannot
  // make a profile.
  var elevData = [];
  var fbCumDists = [0];
  var fbTotal = 0;
  var fbCoords = [];
  for (var f = 0; f < wps.length; f++) {
    var w = wps[f];
    if (w && _rdIsNum(w.lat) && _rdIsNum(w.lon)) fbCoords.push([w.lon, w.lat]);
    if (w && _rdIsNum(w.elev)) elevData.push(w.elev);
    if (f > 0) {
      var prev = wps[f - 1];
      if (prev && _rdIsNum(prev.lat) && _rdIsNum(prev.lon) && w && _rdIsNum(w.lat) && _rdIsNum(w.lon)) {
        fbTotal += haversine(prev.lat, prev.lon, w.lat, w.lon);
        if (w && _rdIsNum(w.elev)) fbCumDists.push(fbTotal);
      }
    }
  }
  if (elevData.length < 2) return null;
  var minF = Math.min.apply(null, elevData);
  var maxF = Math.max.apply(null, elevData);
  return _rdSeries(fbTotal || 1, {
    source: 'waypoints', cumDists: fbCumDists, elevs: elevData, coords: fbCoords,
    minE: minF, maxE: maxF, markers: []
  });
}

function _rdBuildSvg(chartEl, series, opts) {
  var W = ELEVATION_VIEWBOX.W, H = ELEVATION_VIEWBOX.H;
  var padX = ELEVATION_VIEWBOX.padX, padY = ELEVATION_VIEWBOX.padY;
  var cumDists = series.cumDists, elevs = series.elevs;
  var minE = series.minE, maxE = series.maxE;
  var totalKm = series.totalKm;
  var range = (maxE - minE) || 1;
  var denominator = Math.max(0.0001, totalKm);
  function xOf(km) { return padX + (km / denominator) * (W - padX * 2); }
  function yOf(elev) { return padY + (1 - (elev - minE) / range) * (H - padY * 2); }

  // ── Grid lines every 25% of the elevation range ──
  var gridLines = '';
  for (var g = 0; g <= 4; g++) {
    var gy = padY + (g / 4) * (H - padY * 2);
    gridLines += '<line x1="' + padX + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padX) + '" y2="' + gy.toFixed(1)
      + '" stroke="rgba(255,255,255,0.05)" stroke-width="0.5"/>';
  }
  // ── Km markers every 1 km (matching the map's distance markers) ──
  var kmMarkers = '';
  for (var km = 0; km <= Math.floor(totalKm); km += 1) {
    var kx = xOf(km);
    if (kx > W - padX) break;
    kmMarkers += '<line x1="' + kx.toFixed(1) + '" y1="' + padY + '" x2="' + kx.toFixed(1) + '" y2="' + (H - padY + 4)
      + '" stroke="rgba(255,255,255,0.06)" stroke-width="0.5"/>';
    kmMarkers += '<text x="' + kx.toFixed(0) + '" y="' + (H - 2)
      + '" fill="var(--text-tertiary, #64748b)" font-size="8" font-weight="700" text-anchor="middle" font-family="Sora,sans-serif">' + km + '</text>';
  }
  // ── Profile path (x = distance along the route, so climbs sit where they
  //    happened instead of where the vertex index happens to fall) ──
  var pts = '';
  for (var p = 0; p < cumDists.length; p++) {
    pts += (p === 0 ? 'M' : 'L') + ' ' + xOf(cumDists[p]).toFixed(1) + ' ' + yOf(elevs[p]).toFixed(1) + ' ';
  }
  var areaPath = pts + 'L ' + (W - padX) + ' ' + (H - padY) + ' L ' + padX + ' ' + (H - padY) + ' Z';
  // ── Waypoint dots ──
  var wpDots = '';
  for (var m = 0; m < series.markers.length; m++) {
    var mk = series.markers[m];
    var mx = xOf(mk.km), my = yOf(mk.elev);
    wpDots += '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="4" fill="' + mk.color
      + '" stroke="#fff" stroke-width="1.5" class="mp-elev-wp-dot"/>';
    wpDots += '<text x="' + mx.toFixed(0) + '" y="' + (my - 8) + '" fill="' + mk.color
      + '" font-size="9" font-weight="900" text-anchor="middle" font-family="Sora,sans-serif">' + mk.num + '</text>';
  }

  chartEl.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:100%;overflow:visible;"'
    + ' aria-label="' + _rdEsc2(opts, _rdT2(opts, 'panel.map.elevationChartAria', 'Elevation profile chart')) + '" id="mp-elev-svg">'
    + '<defs><linearGradient id="mpElevLine" x1="0" y1="0" x2="1" y2="0">'
    + '<stop offset="0%" stop-color="var(--accent, #06b6d4)"/><stop offset="100%" stop-color="var(--accent-blue, #3b82f6)"/></linearGradient>'
    + '<linearGradient id="mpElevArea" x1="0" y1="0" x2="0" y2="1">'
    + '<stop offset="0%" stop-color="var(--accent, #06b6d4)" stop-opacity="0.35"/>'
    + '<stop offset="100%" stop-color="var(--accent, #06b6d4)" stop-opacity="0.02"/></linearGradient></defs>'
    + gridLines + kmMarkers
    + '<path d="' + areaPath + '" fill="url(#mpElevArea)"/>'
    + '<path d="' + pts + '" fill="none" stroke="url(#mpElevLine)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    + wpDots
    + '<text x="' + padX + '" y="12" fill="var(--text-secondary, #94a3b8)" font-size="9" font-weight="700" font-family="Sora,sans-serif">'
    + Math.round(minE).toLocaleString() + 'm</text>'
    + '<text x="' + (W - padX) + '" y="12" fill="var(--text-secondary, #94a3b8)" font-size="9" font-weight="700" font-family="Sora,sans-serif" text-anchor="end">'
    + Math.round(maxE).toLocaleString() + 'm</text>'
    + '<text x="' + (W / 2) + '" y="' + (H - 2) + '" fill="var(--accent, #06b6d4)" font-size="9" font-weight="800" text-anchor="middle" font-family="Sora,sans-serif">'
    + totalKm.toFixed(0) + ' km</text>'
    + '<line x1="0" y1="' + padY + '" x2="0" y2="' + (H - padY) + '" class="mp-elev-cursor" id="mp-elev-cursor" style="display:none;"/>'
    + '<rect x="0" y="0" width="0" height="0" class="mp-elev-tooltip" id="mp-elev-tooltip" style="display:none;"/>'
    + '<text x="0" y="0" class="mp-elev-tooltip-text" id="mp-elev-tooltip-text" style="display:none;"></text></svg>';
}

/** The profile point at a fraction (0..1) of the route, interpolated between
 *  the two bracketing vertices — elevation, distance and the map coordinate. */
function _rdPointAt(series, frac) {
  var totalKm = series.totalKm;
  var cumDists = series.cumDists, elevs = series.elevs, coords = series.coords;
  var interpDist = frac * totalKm;
  var bi = 0, t = 0;
  for (; bi < cumDists.length - 1; bi++) {
    if (cumDists[bi] / totalKm >= frac) break;
  }
  bi = Math.max(0, Math.min(bi, cumDists.length - 2));
  if (bi > 0 && cumDists[bi] / totalKm >= frac && cumDists[bi - 1] / totalKm < frac) bi = bi - 1;
  t = totalKm > 0 ? (interpDist - cumDists[bi]) / Math.max(0.001, cumDists[bi + 1] - cumDists[bi]) : 0;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  var elev = elevs[bi] + t * (elevs[bi + 1] - elevs[bi]);
  var lat, lon;
  if (coords && coords.length > bi + 1) {
    lat = coords[bi][1] + t * (coords[bi + 1][1] - coords[bi][1]);
    lon = coords[bi][0] + t * (coords[bi + 1][0] - coords[bi][0]);
  }
  return { frac: frac, km: interpDist, elev: elev, lat: lat, lon: lon };
}

/** Position the profile cursor by DISTANCE along the route (km). `km < 0`
 *  hides it. Used by the chart's own hover and by a consumer highlighting the
 *  profile point under the map pointer. */
export function showElevationCursor(chartEl, km) {
  if (!chartEl || typeof chartEl.querySelector !== 'function') return false;
  var cursor = chartEl.querySelector('#mp-elev-cursor');
  var tipRect = chartEl.querySelector('#mp-elev-tooltip');
  var tipText = chartEl.querySelector('#mp-elev-tooltip-text');
  if (!cursor || !tipRect || !tipText) return false;
  var W = ELEVATION_VIEWBOX.W, H = ELEVATION_VIEWBOX.H;
  var padX = ELEVATION_VIEWBOX.padX, padY = ELEVATION_VIEWBOX.padY;
  var series = chartEl.__rdSeries;
  // No painted profile means there is no x-axis to position against — the
  // cursor would point at nothing, so it stays hidden (a caller highlighting a
  // map position on an empty chart is a no-op, not a stray line).
  if (!series || !_rdIsNum(km) || km < 0) {
    cursor.style.display = 'none';
    tipRect.style.display = 'none';
    tipText.style.display = 'none';
    return false;
  }
  var totalKm = series.totalKm || 0;
  var frac = totalKm > 0 ? (km / totalKm) : 0;
  var x = padX + Math.max(0, Math.min(1, frac)) * (W - padX * 2);
  cursor.setAttribute('x1', x); cursor.setAttribute('x2', x);
  cursor.setAttribute('y1', padY); cursor.setAttribute('y2', H - padY);
  cursor.style.display = '';
  var tipW = 70, tipH = 24;
  var tipX = x - tipW / 2;
  if (tipX < 2) tipX = 2;
  if (tipX + tipW > W - 2) tipX = W - tipW - 2;
  tipRect.setAttribute('x', tipX); tipRect.setAttribute('y', 2);
  tipRect.setAttribute('width', tipW); tipRect.setAttribute('height', tipH);
  tipRect.style.display = '';
  tipText.setAttribute('x', tipX + tipW / 2);
  tipText.setAttribute('y', 18);
  tipText.textContent = km.toFixed(0) + ' km';
  return true;
}

/** Hide the profile cursor. */
export function hideElevationCursor(chartEl) {
  return showElevationCursor(chartEl, -1);
}

function _rdWireHover(chartEl, series, opts) {
  var o = opts || {};
  if (typeof window === 'undefined' || !chartEl || typeof chartEl.querySelector !== 'function') return;
  var W = ELEVATION_VIEWBOX.W, H = ELEVATION_VIEWBOX.H;
  var padX = ELEVATION_VIEWBOX.padX, padY = ELEVATION_VIEWBOX.padY;
  setTimeout(function () {
    var svg = chartEl.querySelector('#mp-elev-svg');
    var cursor = chartEl.querySelector('#mp-elev-cursor');
    var tipRect = chartEl.querySelector('#mp-elev-tooltip');
    var tipText = chartEl.querySelector('#mp-elev-tooltip-text');
    if (!svg || !cursor || !tipRect || !tipText || typeof svg.addEventListener !== 'function') return;

    function hide() {
      cursor.style.display = 'none';
      tipRect.style.display = 'none';
      tipText.style.display = 'none';
      if (typeof o.onHoverEnd === 'function') {
        try { o.onHoverEnd(); } catch (_) { /* consumer error must not break the chart */ }
      }
    }
    function pointFromEvent(e) {
      if (typeof svg.createSVGPoint !== 'function') return null;
      var pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      var ctm = svg.getScreenCTM && svg.getScreenCTM();
      if (!ctm || typeof pt.matrixTransform !== 'function') return null;
      var svgPt = pt.matrixTransform(ctm.inverse());
      return svgPt;
    }

    svg.addEventListener('mousemove', function (e) {
      var svgPt = pointFromEvent(e);
      if (!svgPt) return;
      var mx = svgPt.x;
      if (mx < padX || mx > W - padX) { hide(); return; }
      var frac = (mx - padX) / (W - padX * 2);
      var bp = _rdPointAt(series, frac);
      var range = (series.maxE - series.minE) || 1;
      var interpElev = _rdIsNum(bp.elev) ? bp.elev : (series.minE + frac * range);
      if (typeof bp.lat === 'number' && typeof o.onHoverPoint === 'function') {
        try { o.onHoverPoint(bp); } catch (_) { /* consumer error must not break the chart */ }
      }
      var interpY = padY + (1 - (interpElev - series.minE) / Math.max(1, range)) * (H - padY * 2);
      cursor.setAttribute('x1', mx); cursor.setAttribute('x2', mx);
      cursor.setAttribute('y1', padY); cursor.setAttribute('y2', H - padY);
      cursor.style.display = '';
      var tipW = 80, tipH = 24;
      var tipX = mx - tipW / 2;
      if (tipX < 2) tipX = 2;
      if (tipX + tipW > W - 2) tipX = W - tipW - 2;
      var tipY = interpY - tipH - 8;
      if (tipY < 2) tipY = interpY + 8;
      tipRect.setAttribute('x', tipX); tipRect.setAttribute('y', tipY);
      tipRect.setAttribute('width', tipW); tipRect.setAttribute('height', tipH);
      tipRect.style.display = '';
      tipText.setAttribute('x', tipX + tipW / 2);
      tipText.setAttribute('y', tipY + 16);
      tipText.textContent = bp.km.toFixed(1) + ' km  \u00b7  ' + Math.round(interpElev).toLocaleString() + 'm';
      tipText.style.display = '';
    });
    svg.addEventListener('click', function (e) {
      if (typeof o.onClickPoint !== 'function') return;
      var svgPt = pointFromEvent(e);
      if (!svgPt) return;
      var mx = svgPt.x;
      if (mx < padX || mx > W - padX) return;
      var bp = _rdPointAt(series, (mx - padX) / (W - padX * 2));
      if (typeof bp.lat !== 'number' || typeof bp.lon !== 'number') return;
      try { o.onClickPoint(bp); } catch (_) { /* consumer error must not break the chart */ }
    });
    svg.addEventListener('mouseleave', hide);
  }, 20);
}

/**
 * Draw the elevation profile into `chartEl` and wire its hover/click.
 *
 * @param {Element} chartEl — the `.mp-elevation-chart` host
 * @param {object} opts — { coords, waypoints, markerColors, onHoverPoint,
 *   onHoverEnd, onClickPoint, onProfile, t, esc, haversineKm }
 * @returns {object|null} the painted series (min/max/total + markers), or null
 *   when there is no real elevation — in which case the host shows the honest
 *   empty state instead of a stale or invented profile.
 */
export function paintElevationProfile(chartEl, opts) {
  if (!chartEl) return null;
  var o = opts || {};
  var series = elevationSeries(o);
  if (!series) {
    chartEl.__rdSeries = null;
    chartEl.innerHTML = elevationEmptyHtml(o);
    if (typeof o.onProfile === 'function') {
      try { o.onProfile(null); } catch (_) { /* consumer error must not break the palette */ }
    }
    return null;
  }
  _rdBuildSvg(chartEl, series, o);
  chartEl.__rdSeries = series;
  _rdWireHover(chartEl, series, o);
  if (typeof o.onProfile === 'function') {
    try { o.onProfile(series); } catch (_) { /* consumer error must not break the palette */ }
  }
  return series;
}

/* ═══════════════════════════════════════════════════════════════════════════
   ATTACH / MOUNT
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Wire an ALREADY-RENDERED strip (from buildRouteDetailsHtml) to a route: the
 * disclosure, the four cells and the profile. Everything the consumer wants to
 * do with the strip afterwards goes through the returned handle, so nothing
 * reaches into ids again.
 *
 * @param {Element} root — the element containing the strip (the panel slot, or
 *   the .mp-details element itself)
 * @param {object} [opts] — see buildRouteDetailsHtml + the chart hooks
 * @returns {object|null} handle
 */
export function attachRouteDetails(root, opts) {
  if (!root || typeof root.querySelector !== 'function') return null;
  var o = opts || {};
  var ids = _rdResolveIds(o);
  var section = root.querySelector('#' + ids.root);
  var header = root.querySelector('#' + ids.header);
  var toggle = root.querySelector('#' + ids.toggle);
  var chart = root.querySelector('#' + ids.chart);
  var listeners = [];

  function on(el, type, fn) {
    if (!el || typeof el.addEventListener !== 'function') return;
    el.addEventListener(type, fn);
    listeners.push([el, type, fn]);
  }

  function setCollapsed(on2) {
    if (!section || !section.classList) return;
    var collapsed = !!on2;
    section.classList.toggle('collapsed', collapsed);
    if (toggle && typeof toggle.setAttribute === 'function') {
      toggle.setAttribute('aria-expanded', String(!collapsed));
    }
  }
  function isCollapsed() {
    return !!(section && section.classList && section.classList.contains('collapsed'));
  }

  // Disclosure: the whole header is the hit area, the chevron stops the
  // propagation so a tap on it toggles exactly once. `onToggle` is the USER
  // path only — a consumer that persists the state must not be told about its
  // own programmatic setCollapsed().
  function toggleCollapsed() {
    var next = !isCollapsed();
    setCollapsed(next);
    if (typeof o.onToggle === 'function') {
      try { o.onToggle(next); } catch (_) { /* a consumer error must not break the strip */ }
    }
  }
  if (section && header) {
    on(header, 'click', toggleCollapsed);
    if (toggle) {
      var toggleClick = (typeof o.onToggleClick === 'function')
        ? function (e) {
            if (e && e.preventDefault) e.preventDefault();
            if (e && e.stopPropagation) e.stopPropagation();
            try { o.onToggleClick(); } catch (_) { /* a consumer error must not break the strip */ }
          }
        : function (e) {
            if (e && e.preventDefault) e.preventDefault();
            if (e && e.stopPropagation) e.stopPropagation();
            toggleCollapsed();
          };
      on(toggle, 'click', toggleClick);
    }
  }

  var handle = {
    root: root,
    ids: ids,
    /** The strip element itself (for a consumer that needs to style/reposition it). */
    section: section,
    setCollapsed: setCollapsed,
    isCollapsed: isCollapsed,
    /** Write the four cells (null restores the placeholders). */
    paintStats: function (stats) { return paintRouteStats(root, stats, o); },
    /** Draw the profile for this route (null → the empty state). */
    paintElevation: function (elevOpts) {
      var merged = {};
      for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) merged[k] = o[k]; }
      var over = elevOpts || {};
      for (var k2 in over) { if (Object.prototype.hasOwnProperty.call(over, k2)) merged[k2] = over[k2]; }
      return paintElevationProfile(chart, merged);
    },
    /** Highlight the profile point at `km` along the route (map → profile). */
    showCursor: function (km) { return showElevationCursor(chart, km); },
    hideCursor: function () { return hideElevationCursor(chart); },
    /** The series currently painted (null when the empty state is showing). */
    series: function () { return chart ? (chart.__rdSeries || null) : null; },
    destroy: function () {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i][0].removeEventListener(listeners[i][1], listeners[i][2]); } catch (_) { /* best-effort */ }
      }
      listeners = [];
    }
  };
  return handle;
}

/**
 * Render the strip into `host` and wire it: the entry point for a surface with
 * no markup pipeline of its own (a widget, a panel mounting its own content).
 *
 * @param {Element} host — container; its content is replaced
 * @param {object} [opts] — build/attach opts; `stats`, `coords` and `waypoints`
 *   are painted immediately when present
 * @returns {object|null} handle (see attachRouteDetails)
 */
export function mountRouteDetails(host, opts) {
  if (!host) return null;
  var o = opts || {};
  host.innerHTML = buildRouteDetailsHtml(o);
  var handle = attachRouteDetails(host, o);
  if (!handle) return null;
  if (o.stats) handle.paintStats(o.stats);
  if (o.coords || o.waypoints) handle.paintElevation({});
  return handle;
}

var RouteDetails = {
  DETAILS_IDS: DETAILS_IDS,
  ELEVATION_VIEWBOX: ELEVATION_VIEWBOX,
  statValues: statValues,
  statsFromRoute: statsFromRoute,
  buildRouteDetailsHtml: buildRouteDetailsHtml,
  elevationEmptyHtml: elevationEmptyHtml,
  paintRouteStats: paintRouteStats,
  elevationSeries: elevationSeries,
  paintElevationProfile: paintElevationProfile,
  showElevationCursor: showElevationCursor,
  hideElevationCursor: hideElevationCursor,
  attachRouteDetails: attachRouteDetails,
  mountRouteDetails: mountRouteDetails
};

if (typeof module !== 'undefined' && module.exports) module.exports = RouteDetails;
