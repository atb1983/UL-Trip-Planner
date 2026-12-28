/**
 * MapPanel — P5.2 / P.1 PR-N — complete rewrite matching map_full_panel_mockup.html.
 * ================================================================================
 * Supports 2 views: 'condensed' (inspector slot) and 'full' (expanded workspace).
 * The full view renders Leaflet inline via mapLeaflet.openMap (PR-A7 deep
 * interface; bootInlineMap → #map-inline-container inline-mode detection).
 *
 * Panel contract: mount(slotEl, props) · refresh(slotEl, props) · unmount()
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 *
 * Phase 173: i18n wired via [data-i18n] attributes + globalReapplyI18n() call
 * after render. All visible UI strings translatable (en + es).
 *
 * The ONE import below is the sanctioned service path (this file is loaded as
 * a real ES module — index-shell.html: `<script type="module" src="/js/panels/
 * MapPanel.mjs">`): the browser half of the user's GLOBAL POI store. POIs live
 * outside the route (src/services/PoiStore.mjs + server/rpc/pois.js), so the
 * panel reads them from there instead of keeping them in route.waypoints.
 * The classic vm harness in MapPanel.tests.js strips import lines; every use
 * goes through _resolvePoiStore(), which tolerates an unresolved binding, so
 * the panel degrades to "no global POIs" there instead of throwing.
 */
import { getPoiStore } from '/js/services/PoiStore.mjs';
import {
  isRoutingWaypoint as _ruIsRoutingWaypoint,
  routeEndpoints as _ruRouteEndpoints,
  assignRouteRoles as _ruAssignRouteRoles,
} from '/js/route-ui-helpers.mjs';
// The shared "Details and Elevation" strip (title row + the four stat cells +
// the elevation profile). This panel is its FIRST consumer, not its owner: the
// markup, the stat formatting and the profile painter live in js/route-details
// .mjs so another surface mounts the identical strip (user request). The map
// supplies only what is map-specific — the pulsing dot on the route under the
// profile cursor, and flying to a tapped profile point.
import {
  DETAILS_IDS as _rdIds,
  buildRouteDetailsHtml as _rdBuildHtml,
  attachRouteDetails as _rdAttach,
  paintRouteStats as _rdPaintStats,
  paintElevationProfile as _rdPaintElevation,
  showElevationCursor as _rdShowCursor,
  hideElevationCursor as _rdHideCursor
} from '/js/route-details.mjs';
// ON-ROUTE MODE (user request): when the full map is opened "in route-live
// mode" the walker gets a HUD over it — elapsed time, measured pace, ETA, the
// next stop — plus a Registrar button for that stop and for any nearby place
// (POI or resupply). The module owns the HUD, the follow toggle and the screen
// wake lock; this panel supplies only what lives here: the Leaflet instance to
// centre, and the ONE check-in writer (`WaypointCheckins.checkIn`).
import { attachRouteLiveHud, routeLiveDistanceM } from '/js/route-live.mjs';
import { buildTrailProgress } from '/js/services/TrailProgress.mjs';
// The OSM POI import sets (Menu → More → Developer → Import …). The selectors,
// the Overpass query and the element→POI mapping live in the module so a new
// set is a table row instead of a second copy of the query. Reached through a
// resolver because the classic test harness strips import lines.
import * as _osmPoiSets from '/js/osm-poi-sets.mjs';
// The fallback provider's reader + its bbox cap (the OSM API, when Overpass is
// down, busy, or refusing this network). Reached through a resolver for the
// same reason as the sets module.
import * as _osmApiMap from '/js/osm-api-0.6.mjs';
// The shaping points a painted line passes through (js/route-vias.mjs): a
// dragged line is stored on the waypoints, so it saves and loads with them.
import * as _routeVias from '/js/route-vias.mjs';
// The edit toolbar's arithmetic and the every-whole-unit markers
// (js/route-shapes.mjs) — pure, so the panel only paints.
import * as _routeShapes from '/js/route-shapes.mjs';

(function () {
  'use strict';

  /* ═══════════════════════════════════════════════════════════════
     HELPERS
     ═══════════════════════════════════════════════════════════════ */
  /** THE START WAYPOINT DRAWN, NOT EMOJI-ED (user request 2026-11-27: use a
   *  better start emoji or stroke svg). ⛳ was a text-default pictograph from a
   *  font that does not carry it everywhere — the same reason the panel's other
   *  camp/flag marks are written out. A pennant on a pole, in the chip's own ink
   *  (dark on the green origin chip), so it reads as "start here" rather than
   *  "golf" and stays crisp at 16px. The destination keeps its checkered flag:
   *  two different ends, two different shapes.
   *  Used for the stop rows' badge and for the map marker's innerHTML (both
   *  accept markup), never for text-only surfaces. */
  function _mpStartGlyph(size, color) {
    var px = Number(size) || 14;
    // A HAIRLINE ON A DARK ROW IS NOT A GLYPH (user report 2026-11-27: "add
    // some vg otherwise it is difficult to see"). The pennant now has a filled
    // body and a brighter ink, and a `color` argument lets the green map chip
    // keep its dark mark while the sidebar row gets the emerald one.
    var ink = color || 'currentColor';
    return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '"'
      + ' fill="' + ink + '" fill-opacity="0.22"'
      + ' stroke="' + ink + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'
      + ' aria-hidden="true" focusable="false" style="display:block">'
      + '<path d="M5.5 21V3.5" fill="none"></path>'
      + '<path d="M5.5 4h11l-2.6 3.6L16.5 11h-11z"></path>'
      + '</svg>';
  }

  /** The DESTINATION, drawn in the same vocabulary as the start pennant (user
   *  report 2026-11-27: the stops list "should show the start location stroke
   *  svg and bg, and tint, and the destination ones"). A checkered flag: two
   *  different ends, two different shapes, both stroke SVG so neither depends on
   *  a font that may not carry the emoji. */
  function _mpDestGlyph(size, color) {
    var px = Number(size) || 14;
    var ink = color || 'currentColor';
    return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '"'
      + ' fill="' + ink + '" fill-opacity="0.18"'
      + ' stroke="' + ink + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'
      + ' aria-hidden="true" focusable="false" style="display:block">'
      + '<path d="M5.5 21V3.5" fill="none"></path>'
      + '<path d="M5.5 4h13v8h-13z"></path>'
      + '<path d="M9 4v8"></path><path d="M12.5 4v8"></path><path d="M5.5 8h13"></path>'
      + '</svg>';
  }

  /** Does this stop list carry EXPLICIT endpoints? A route loaded from a saved
   *  GPX or handed to the read-only viewer can arrive without `type: 'origin' /
   *  'dest'` on its ends; the list then called every row a mid stop, drew every
   *  row with the neutral pin and never said where the route starts (user report
   *  2026-11-27: the first row should read as the start). When no row claims a
   *  terminal, the ends ARE the terminals — position is then the only role the
   *  data has. */
  function _mpStopsHaveRoles(list) {
    for (var i = 0; i < list.length; i++) {
      var t = list[i] && list[i].wp ? list[i].wp.type : null;
      if (t === 'origin' || t === 'dest') return true;
    }
    return false;
  }

  /** The badge every stop row draws: the start pennant, the destination flag, or
   *  the row's own place TYPE in the canonical stroke set (a water stop is a
   *  droplet, an untyped one the neutral pin). No emoji reaches the list — a
   *  glyph that depends on a font is not a glyph (user report 2026-11-27). */
  function _mpStopGlyphHtml(stopCls, wp, stopNum) {
    var num = (typeof stopNum === 'number' && isFinite(stopNum)) ? stopNum : null;
    var badge = num != null ? '<span class="mp-stop-num">' + num + '</span>' : '';
    if (stopCls === 'is-origin') {
      return '<div class="mp-stop-icon mp-stop-icon--origin">' + _mpStartGlyph(16) + badge + '</div>';
    }
    if (stopCls === 'is-dest') {
      return '<div class="mp-stop-icon mp-stop-icon--dest">' + _mpDestGlyph(16) + badge + '</div>';
    }
    var key = (wp && wp.pointType && wp.pointType !== 'location') ? wp.pointType : '';
    var tint = '';
    var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (key && RU && typeof RU.pointTypeTint === 'function') tint = RU.pointTypeTint(key);
    return '<div class="mp-stop-icon mp-stop-icon--mid"'
      + (tint ? ' style="color:' + _escM(tint) + '"' : '') + '>'
      + _mpTypeSvg(key, 15) + badge + '</div>';
  }

  /** Legacy point-type text → catalog key (user report 2026-11-27: a water POI
   *  "is not using our canonical way" [sic]). Older rows and facets carry the
   *  EMOJI rather than the key, so an emoji is resolved through the same catalog
   *  before it reaches a glyph. Unknown text falls through unchanged, which the
   *  glyph helper then renders as the neutral pin. */
  function _mpTypeKeyFor(value) {
    var raw = String(value == null ? '' : value).trim();
    if (!raw) return '';
    var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var types = (RU && Array.isArray(RU.POINT_TYPES)) ? RU.POINT_TYPES : [];
    var lower = raw.toLowerCase();
    for (var i = 0; i < types.length; i++) {
      if (types[i].key === lower) return types[i].key;
      if (types[i].icon === raw) return types[i].key;
    }
    return lower;
  }

  /** The ONE stroke glyph for a place type (user request 2026-11-27): read
   *  from `RouteUiHelpers.pointTypeSvgHtml`, the catalog the saved-places rail
   *  reads too, so a water source cannot look like a droplet here and a pin
   *  there. Falls back to the neutral marker only if the shared module is
   *  missing (classic harness). */
  function _mpTypeSvg(key, size) {
    key = _mpTypeKeyFor(key);
    var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RU && typeof RU.pointTypeSvgHtml === 'function') {
      var html = RU.pointTypeSvgHtml(key, size || 14);
      if (html) return html;
    }
    var px = Number(size) || 14;
    return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '" fill="none" stroke="currentColor"'
      + ' stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path>'
      + '<circle cx="12" cy="11" r="2"></circle></svg>';
  }

  function _mpSvg(name, fallback) {
    var b = 'class="ul-ico-svg mp-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
    var p = {
      search: '<circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.35-4.35"></path>',
      edit: '<path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>',
      copy: '<rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>',
      close: '<path d="M18 6 6 18"></path><path d="M6 6l12 12"></path>',
      trash: '<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path>',
      download: '<path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M5 21h14"></path>',
      compass: '<circle cx="12" cy="12" r="9"></circle><path d="m15 9-2 6-6 2 2-6 6-2z"></path>',
      list: '<path d="M9 6h11"></path><path d="M9 12h11"></path><path d="M9 18h11"></path><path d="M4 6h.01"></path><path d="M4 12h.01"></path><path d="M4 18h.01"></path>',
      warning: '<path d="M12 4 3.5 19h17L12 4z"></path><path d="M12 9v4"></path><path d="M12 16.5h.01"></path>',
      pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path><circle cx="12" cy="11" r="2"></circle>',
      route: '<path d="M4 19c4-2 4-10 8-12s4 8 8 10"></path><circle cx="6" cy="18" r="2"></circle><circle cx="18" cy="6" r="2"></circle>',
      upload: '<path d="M12 17V5"></path><path d="m7 10 5-5 5 5"></path><path d="M5 21h14"></path>',
      external: '<path d="M18 13v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><path d="M15 3h6v6"></path><path d="M10 14 21 3"></path>',
      globe: '<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path>',
      broom: '<path d="M3 21h6"></path><path d="M6 21l6-10"></path><path d="m11 12 5 3 4-8-6 1-3 4z"></path>',
      trail: '<circle cx="5" cy="18" r="2"></circle><circle cx="12" cy="12" r="2"></circle><circle cx="19" cy="6" r="2"></circle><path d="M6.7 16.7 10.3 13.3"></path><path d="M13.7 10.7 17.3 7.3"></path>',
      map: '<path d="M3 6.5 9 4l6 2.5 6-2.5v13L15 19.5 9 17 3 19.5z"></path><path d="M9 4v13"></path><path d="M15 6.5V19.5"></path>',
      layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"></path><path d="m3 12 9 5 9-5"></path><path d="m3 16 9 5 9-5"></path>',
      satellite: '<path d="M13 7 9 3 3 9l4 4"></path><path d="m10 10 4 4"></path><path d="m14 6 4 4"></path><path d="M17 13a5 5 0 0 1-5 5"></path><path d="M20 13a8 8 0 0 1-8 8"></path>',
      mountain: '<path d="M3 20h18"></path><path d="M5 20l7-12 7 12"></path><path d="M9.5 14.5 12 11l2.5 3.5"></path>',
      walk: '<circle cx="13" cy="5" r="1.8"></circle><path d="M9.5 21l2.2-6.2 2.3-2.1"></path><path d="M11.7 14.8 14 12.2l2 1.3 2.5 1.8"></path><path d="M12 9.2 10 12l-2.8 1.6"></path><path d="M14 12.2l-.7 4.1L15 21"></path>',
      run: '<circle cx="14" cy="5" r="1.8"></circle><path d="M6 17.5l3.2-2.6 2.3-3.4 3.2 1.5"></path><path d="M11.5 11.5 13 8.8l3.2.9 2.8 2.3"></path><path d="M14.7 13l1.1 3.4 3.2 2.6"></path><path d="M9.2 14.9 8 18.5"></path>',
      cycle: '<circle cx="6.5" cy="17.5" r="3"></circle><circle cx="17.5" cy="17.5" r="3"></circle><path d="M6.5 17.5 10 11h4l2 3.5"></path><path d="M14 11l-1.8-4"></path><path d="M12.2 7H15"></path>',
      moreV: '<circle cx="12" cy="5" r="1.5"></circle><circle cx="12" cy="12" r="1.5"></circle><circle cx="12" cy="19" r="1.5"></circle>',
      plus: '<path d="M12 5v14"></path><path d="M5 12h14"></path>',
      save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><path d="M17 21v-8H7v8"></path><path d="M7 3v5h8"></path>',
      rocket: '<path d="M14 4c2.8.6 5 2.8 5.6 5.6L14 15l-5-5L14 4z"></path><path d="M9 15l-3 3"></path><path d="M7 12l-3 1 3 3 1-3"></path><path d="M14 4 9 9"></path>',
      ruler: '<path d="M3 7.5 7.5 3 21 16.5 16.5 21 3 7.5z"></path><path d="m8 7 1.5 1.5"></path><path d="m10.5 9.5 1.5 1.5"></path><path d="m13 12 1.5 1.5"></path><path d="m15.5 14.5 1.5 1.5"></path>',
      clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
      ascent: '<path d="M3 20h18"></path><path d="M6 20l6-10 6 10"></path><path d="M12 10V4"></path><path d="m9 7 3-3 3 3"></path>',
      descent: '<path d="M3 20h18"></path><path d="M6 10l6 10 6-10"></path><path d="M12 4v10"></path><path d="m9 11 3 3 3-3"></path>',
      steps: '<path d="M8 7h12"></path><path d="M8 12h12"></path><path d="M8 17h12"></path><path d="M4 7h.01"></path><path d="M4 12h.01"></path><path d="M4 17h.01"></path>',
      droplet: '<path d="M12 3s6 6.2 6 10.5a6 6 0 1 1-12 0C6 9.2 12 3 12 3z"></path>'
    };
    if (p[name]) return '<svg ' + b + '>' + p[name] + '</svg>';
    return fallback || '';
  }

  function _mpIconSpan(name, fallback, extraClass) {
    return '<span aria-hidden="true" class="mp-ui-ico' + (extraClass ? ' ' + extraClass : '') + '">' + _mpSvg(name, fallback || '') + '</span>';
  }

  /** Idle / armed insides of an "Add …" button. The glyph is MARKUP and the
   *  copy is the i18n target, so a locale walk rewrites the words and leaves the
   *  stroke icon standing — a `data-i18n` on the button itself would replace the
   *  whole thing with text, which is how the fullwidth ＋ survived here. */
  function _addBtnIdleHtml(i18nKey, fallback) {
    return '<span class="mp-add-btn-ico" aria-hidden="true">' + _mpSvg('plus', '') + '</span>'
      // The class is the hook the idle wrapper reads its NAME from: the hint
      // rides inside this same button, so `textContent` no longer stops at the
      // label (see _syncAddIdleWrap).
      + '<span class="mp-add-btn-label" data-i18n="' + i18nKey + '">' + _escM(fallback) + '</span>';
  }
  function _addBtnArmedHtml(label, coords) {
    return '<span class="mp-add-btn-ico" aria-hidden="true">' + _mpSvg('pin', '') + '</span>'
      + '<span>' + _escM(label) + ' (' + coords + ')</span>';
  }

  function _mpTileIconSvg(tileId) {
    var id = String(tileId || '').toLowerCase();
    if (id === 'satellite') return _mpSvg('satellite', '');
    if (id === 'topo') return _mpSvg('layers', '');
    if (id === 'terrain') return _mpSvg('mountain', '');
    return _mpSvg('map', ''); // osm/street/default
  }

  function _mpActivityIconSvg(activity) {
    var a = String(activity || '').toLowerCase();
    if (a === 'walking' || a === 'walk') return _mpSvg('walk', '');
    if (a === 'running' || a === 'run') return _mpSvg('run', '');
    if (a === 'cycling' || a === 'cycle') return _mpSvg('cycle', '');
    if (a === 'custom') return _mpSvg('edit', '');
    return _mpSvg('mountain', ''); // hiking/default
  }

  /** The icon a POI/facet draws. It used to keep a SECOND, hand-rolled table
   *  (water → droplet, camp → route, food → compass …) that disagreed with the
   *  catalog, so a water place was a droplet in the rail and a pin here (user
   *  report 2026-11-27). One catalog now answers every surface. */
  function _mpPoiTypeIconSvg(wpOrInfo) {
    var key = '';
    if (wpOrInfo && typeof wpOrInfo === 'object') {
      if (wpOrInfo.svg) return wpOrInfo.svg;
      key = wpOrInfo.key || wpOrInfo.pointType || wpOrInfo.icon || wpOrInfo.label || '';
    } else {
      key = wpOrInfo || '';
    }
    var resolved = _mpTypeKeyFor(key);
    if (resolved) return _mpTypeSvg(resolved, 14);
    return _mpSvg('pin', '');
  }

  function _escM(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Display-friendly location name: strip the internal no-server-geocoder
   *  marker prefix ("(no-server-geocoder) 38.9839, -3.9305") so the UI shows
   *  just the plain name, per the app-wide naming TODO. */
  function _friendlyName(name) {
    return String(name || '').trim().replace(/^\(no-server-geocoder\)\s*/i, '').trim();
  }

  /** Coordinate label for the condensed hero — '—' when the value isn't a
   *  finite number (name-only homes carry lat: null; never crash on
   *  lat.toFixed). */
  function _mpCoordLabel(v) {
    return (typeof v === 'number' && Number.isFinite(v)) ? v.toFixed(4) : '—';
  }

  /** Resolve an i18n key; falls back to key when dict is unavailable. */
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  // ── Unsaved-changes guard (edit mode) ───────────────────────────
  // Snapshots the original waypoints when entering edit mode so back/close
  // can warn before discarding changes.

  function _snapshotWaypoints(wps) {
    if (!Array.isArray(wps)) return null;
    return wps.map(function (wp) {
      return {
        lat: wp.lat, lon: wp.lon, name: wp.name || '', type: wp.type || 'waypt',
        pointType: wp.pointType || null, customPointType: wp.customPointType || null,
        // A shaped line is an EDIT of the route, so dragging a point has to
        // leave the session dirty (the close guard asks this snapshot).
        vias: _routeVias.normalizeVias(wp.vias)
      };
    });
  }

  function _waypointsEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i].lat !== b[i].lat || a[i].lon !== b[i].lon || a[i].name !== b[i].name) return false;
      if ((a[i].pointType || null) !== (b[i].pointType || null)) return false;
      if ((a[i].customPointType || null) !== (b[i].customPointType || null)) return false;
      var av = _routeVias.normalizeVias(a[i].vias);
      var bv = _routeVias.normalizeVias(b[i].vias);
      if (av.length !== bv.length) return false;
      for (var vi = 0; vi < av.length; vi++) {
        if (av[vi].lat !== bv[vi].lat || av[vi].lon !== bv[vi].lon) return false;
      }
    }
    return true;
  }

  function _hasUnsavedChanges() {
    if (!_originalWaypoints || !Array.isArray(_panelState.waypoints)) return false;
    return !_waypointsEqual(_originalWaypoints, _panelState.waypoints);
  }

  /**
   * Guide a DESTRUCTIVE action behind the app's shared confirmation dialog.
   * The copy is passed in (message included — the dialog escapes it as text, so
   * never pre-escape a name into it).
   *
   * @returns {boolean} TRUE when the question was asked (the dialog owns the
   *   action now), FALSE when it could not be asked.
   *
   * A REMOVAL passes `requireConfirmation`, and it FAILS CLOSED: the dialog is
   * the only thing between the user and a deletion, so with no dialog host to
   * show, nothing is removed. Without that flag every delete entry point — the
   * map's right-click menu included — secretly depended on the modal layer
   * having loaded: the fallback ran the removal with no question at all, which
   * no confirmation can be said to guard. Callers that pass the flag MUST honor
   * the false return.
   *
   * Paths whose fallback is "let the user continue" rather than "lose their
   * work" leave it off and keep running the action: the leave guard must never
   * ask for a question it cannot show and then trap the user in the panel.
   */
  function _confirmDanger(opts) {
    var o = opts || {};
    var onConfirm = o.onConfirm;
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: o.title,
        message: o.message,
        confirmLabel: o.confirmLabel,
        cancelLabel: o.cancelLabel || _t('panel.map.cancel', 'Cancel'),
        iconHtml: o.iconHtml || '⚠️',
        type: 'danger',
        onConfirm: onConfirm
      });
      return true;
    }
    if (o.requireConfirmation) return false;
    if (typeof onConfirm === 'function') onConfirm();
    return true;
  }

  function _confirmLeaveEdit(onConfirm) {
    if (!_hasUnsavedChanges()) {
      if (typeof onConfirm === 'function') onConfirm();
      return;
    }
    _confirmDanger({
      title: _t('panel.map.discardTitle', 'Discard route changes?'),
      message: _t('panel.map.discardMsg', 'You have unsaved changes to this route.'),
      confirmLabel: _t('panel.map.discardConfirm', 'Discard'),
      onConfirm: onConfirm
    });
  }

  /**
   * Retire the editable session's WORKING route.
   *
   * The working route is MODULE state that deliberately outlives the panel
   * (unmount() only clears it for a viewer), so a route drawn or loaded in the
   * create-route canvas was still there when a later mount that carries no
   * route context took the panel over: the rail's Map tab and the dashboard
   * home-base card re-drew a CLOSED route on the shared singleton map, and
   * — since a condensed card expands as a viewer — even labelled it VIEW ONLY
   * while its own hero called it a location preview (user report). A route the
   * user has finished with belongs to Saved Routes, not to this panel.
   *
   * The user's global map PREFERENCES (basemap, precipitation, radar) are NOT
   * part of this and are never touched: those are meant to be shared.
   */
  function _retireWorkingRoute() {
    _panelState.waypoints = [];
    _routeFeature = null;
    _routeElevCoords = null;
    _routeMovedSinceSave = false;   // no working route left to be stale against
    _routeLoadFromProps = false;
    _lastTransportMode = '';
    _pendingWaypoint = null;
    // The baseline becomes an EMPTY route rather than null: the panel may stay
    // live after the leave guard runs (a cancelled navigation, a reused
    // panel), and a null baseline would blind the unsaved-changes detector for
    // the rest of the session — the next stop added would never be guarded.
    _originalWaypoints = _snapshotWaypoints(_panelState.waypoints);
    _viewerRouteId = null;
    _editRouteId = null;
    _editRouteName = '';
    _routeTitle = '';
    _routeActivity = '';
    _clearPendingMarker();
    // A NEW route must not open under the PREVIOUS one's painted line (user
    // report 2026-12-08). Every layer a route session draws belongs to that
    // session: the preview line and its casing, its distance markers, its
    // shape handles, its direction arrows and the routed polyline.
    try { _clearFallbackRouteLine(); } catch (_) { /* no map yet */ }
    try { _clearRouteArrows(); } catch (_) { /* decoration only */ }
    try {
      var _retireMi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
      if (_retireMi && window.mapLeaflet && typeof window.mapLeaflet.clearRouteOverlays === 'function') {
        window.mapLeaflet.clearRouteOverlays(_retireMi);
      }
    } catch (_) { /* best-effort */ }
  }

  /* ═══════════════════════════════════════════════════════════════
     HOME LOCATION RESOLVER
     ═══════════════════════════════════════════════════════════════ */
  function _mapPanelReadHome(props) {
    // Shared resolver lives in mapLeaflet.js (single source of truth — also
    // used by SavedRoutesPanel). Fallback only for isolated test envs where
    // mapLeaflet isn't loaded.
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.readHomeLocation === 'function') {
      return window.mapLeaflet.readHomeLocation(props);
    }
    return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL STATE
     ═══════════════════════════════════════════════════════════════ */
  var _slotEl = null;
  // The SHARED offline-map action (window.OfflineMapAction) bound to this
  // mount's "More → Download map" item; dropped on unmount.
  var _dlMapAction = null;
  var _headerHostEl = null; // element now holding the map header (sheet-head when relocated, else _slotEl)
  var _sheetHeadTitleHidden = false; // true while the map owns the sheet head (title block hidden)
  var _mounted = false;
  var _mapInitialized = false;
  var _initTimer = null;  // track _initInlineMap setTimeout to avoid races
  var _locationUnsub = function () {};
  var _connectionUnsub = function () {};
  /** Track document-level listeners so we can remove them in unmount(). */
  var _docListeners = [];
  /**
   * The configured basemap choices, in config order: [{ id, label, icon, name }].
   * ONE source — `mapLeaflet.tileOptions()` (tile-cache seam) over
   * MAP_CONFIG.tiles — so adding a tile to the config puts it in this picker
   * (and in every other picker) with no code edit. The pre-boot fallback
   * derives from the same config rather than a literal list; an empty config
   * yields no choices, and the caller then renders no picker at all.
   */
  function _tileOptions() {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (ml && typeof ml.tileOptions === 'function') {
      var opts = ml.tileOptions();
      if (Array.isArray(opts)) return opts;
    }
    var cfg = (typeof window !== 'undefined' && window.MAP_CONFIG) || null;
    var tiles = (cfg && cfg.tiles) || [];
    var out = [];
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i] || {};
      if (!t.id) continue;
      var name = t.name ? String(t.name) : String(t.id);
      out.push({
        id: String(t.id),
        label: t.label ? String(t.label) : name,
        icon: t.icon ? String(t.icon) : '',
        name: name
      });
    }
    return out;
  }

  /** The option for an id, else the first configured one, else null. */
  function _tileOption(tileId) {
    var opts = _tileOptions();
    for (var i = 0; i < opts.length; i++) { if (opts[i].id === tileId) return opts[i]; }
    return opts[0] || null;
  }

  /**
   * Adopt the configured tile when this panel's id (its default, or one
   * persisted before the config changed) no longer exists. The map itself
   * already falls back to the FIRST configured layer (mapLeaflet.activeTileId),
   * so the pill must not claim a basemap nothing is drawing.
   */
  function _resolvePanelTile() {
    var opt = _tileOption(_panelState.activeTileId);
    if (opt && opt.id !== _panelState.activeTileId) _panelState.activeTileId = opt.id;
    return _panelState.activeTileId;
  }

  /** The basemap picker (pill + popover), or '' when nothing is configured. */
  function _tilePickerHtml() {
    var opts = _tileOptions();
    var active = _tileOption(_panelState.activeTileId);
    if (!opts.length || !active) return '';
    var h = '<div class="pp-relative" id="mp-tile-wrap">'
      + '<button type="button" class="mp-pill active" id="mp-tile-pill" aria-haspopup="true" aria-expanded="false">'
      // The icon span is ALWAYS present so _selectTile can swap it in place
      // without rebuilding the button. The glyph is the STROKE icon the popover
      // and the layer list share — a configured emoji here rendered as a
      // colour glyph beside those stroke icons (user request).
      + '<span class="mp-pill-ico" aria-hidden="true">' + _mpTileIconSvg(active.id) + '</span>'
      + '<span id="mp-tile-label">' + _escM(_t('panel.map.tile.' + active.id, active.label)) + '</span> ▾'
      + '</button>'
      + '<div class="mp-popover" id="mp-tile-popover" role="menu" hidden>';
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      var isActive = _panelState.activeTileId === o.id;
      var tileLabel = _t('panel.map.tile.' + o.id, o.label);
      h += '<div class="mp-popover-item' + (isActive ? ' active' : '') + '" data-tile-id="' + _escM(o.id) + '" role="menuitemradio" aria-checked="' + (isActive ? 'true' : 'false') + '" tabindex="0">'
        + '<span class="mp-item-ico" aria-hidden="true">' + _mpTileIconSvg(o.id) + '</span>' + _escM(tileLabel) + '</div>';
    }
    return h + '</div></div>';
  }

  var _panelState = {
    view: 'condensed',         // 'condensed' | 'full'
    // A STARTING id only — _resolvePanelTile() adopts the first CONFIGURED tile
    // whenever this one is not in MAP_CONFIG.tiles.
    activeTileId: 'osm',
    waypoints: [],             // { lat, lon, name, type, pointType?, customPointType?, routing? }
    // The user's GLOBAL POIs — a read-only mirror of the store snapshot
    // ({ id, name, lat, lon, pointType?, customPointType?, note?, elev? }).
    // Deliberately NOT part of `waypoints`: a POI belongs to the account, so
    // discarding the route (or starting a new one) must leave it standing.
    pois: []
  };
  // Global POI library (src/services/PoiStore.mjs). `_poiStore` stays null when
  // the app seams are missing (classic test harness, signed-out/desktop shell),
  // in which case the panel simply has no global POIs.
  var _poiStore = null;
  var _poiStoreUnsub = null;
  // Which GLOBAL POI the open map context menu targets. The shared popover
  // bridges only a numeric target (window._mpCtxWpIdx), so a POI is addressed
  // with POI_CTX_SENTINEL and this id says which one — see _openWaypointCtxPopover.
  var _ctxPoiId = null;
  var POI_CTX_SENTINEL = -1;
  var _geocodedName = '';      // persists geocoded subtitle across re-renders
  var _pendingWaypoint = null; // { lat, lon } — draft waypoint placed by map clicks, not yet committed
  var _pendingWaypointName = ''; // best-effort reverse-geocoded name for the pending waypoint
  // THE POI'S OWN ANCHOR (user report 2026-12-05: a POI added from the map menu
  // landed where the menu sat). `addPoiFromMap` is handed the right-clicked
  // point, but the pending waypoint it arms is shared with plain map clicks —
  // and the menu press itself (or any click before the type is chosen) rewrote
  // it. A POI armed from the menu keeps its point here, and `_createDraftPoi`
  // reads this first. Cleared with the draft.
  var _poiDraftPoint = null;
  // What the LAST create handed to the store, so the after-apply step can say
  // whether the place it just added is actually visible (see _poiHiddenNotice).
  var _lastCreatedPoi = null;
  var _routeFeature = null;    // cached ORS GeoJSON feature with segments + steps for route-details panel
  // Set when a stop is DRAGGED. The geometry, the ascents and the saved record
  // then describe a route through positions that no longer exist (see
  // _dropStaleRouteGeometry), so the saved record's numbers must not answer for
  // the stops that are on the map now. Cleared the moment fresh geometry is
  // committed (_drawRoutePolyline).
  var _routeMovedSinceSave = false;
  var _stopHighlightLayer = null; // temporary polyline highlighting a clicked stop's route section
  var _lastTransportMode = '';  // transport mode used for the last calculated route ('walk'|'cycle'|'car'|'bus')
  var _routeLoadFromProps = false; // true when a saved route was loaded via mount(props)
  var _newRouteMode = false;       // true when mounted as a fresh "New Route" drill-in from SavedRoutes
  var _readOnlyMode = false;       // true for simple viewer mounts (e.g. Favourite locations)
  var _viewerRouteId = null;       // saved-route id a VIEWER mount was handed (props.routeId) — the More menu's Plan-a-trip handoff, never an edit target
  // Coordinates the caller POINTS AT (props.focusPois): framed with the
  // mount's waypoints so the open view covers them, but never seeded as
  // waypoints — each one is already a row in this panel's own POI list, and
  // seeding it painted and listed the same place twice (user report
  // 2026-11-26: "we are duplicating the POI when tapping here").
  var _focusPois = [];
  var _editRouteId = null;         // saved-route id being edited (designer/SavedRoutes drill-in) — save overrides it
  var _editRouteName = '';         // saved route name preserved across an edit save (single source of truth)
  var _routeTitle = '';            // editable route title (sidebar header) — overrides the derived name on save
  var _routeActivity = '';         // activity the user picked in the sidebar header ('' = derive from transport)
  var _routeGuardState = null;     // shared stale-response guard (js/map-router.mjs, audit F23)
  var _fallbackRouteLine = null;   // dashed preview line drawn while the ORS key is missing (audit F19)
  var _fallbackJoinCasing = null;  // the dark casing under that preview (readability over imagery)
  // The join's own look, adjustable in the ⋮ menu's Map section (user request
  // 2026-12-08) and persisted per device like every other map preference. Royal
  // blue is the default because the local-paths overlay owns violet/amber/green/
  // teal (see LOCAL_PATH_COLORS) and the calculated route and GPS trail own cyan,
  // so this is the one hue nothing else on the map is.
  //
  // Two keys rather than one blob: each value is validated on read on its own, so
  // a junk colour can never discard a good thickness.
  var JOIN_COLOR_KEY = 'td_map_join_color';
  var JOIN_WEIGHT_KEY = 'td_map_join_weight';
  var JOIN_COLOR_DEFAULT = '#2563eb';
  var JOIN_WEIGHT_DEFAULT = 6;
  var JOIN_WEIGHT_MIN = 2;
  var JOIN_WEIGHT_MAX = 12;
  // What the LINE between the stops actually is, for the list's total: the kind
  // ('routed' follows ways, 'straight' cuts across) and, for the preview, its
  // own length. A route line owns its total (see _routePathCumulativeKm), so
  // these only matter when no route exists.
  var _fallbackJoinKind = '';
  var _fallbackJoinKm = null;
  // The standalone map's join (MapView publishes it): the list must total the
  // line the user is looking at, not the straight hops between the stops.
  var _mapJoinInfo = null;
  var _routeCapNoticeShown = false; // one-time "too many route points" notice per panel session (audit F22)
  var _originalWaypoints = null;   // snapshot of waypoints when entering edit mode (for unsaved-changes guard)
  // True when the session that just ended was LEFT WITH UNSAVED WORK.
  // unmount() captures it because it also clears _originalWaypoints — the
  // baseline _hasUnsavedChanges() compares against — so a later mount could no
  // longer tell a finished session (saved / pristine / explicitly discarded)
  // from an interrupted one. Only the former is retired on a fresh open.
  var _leftWithUnsavedWork = false;
  var _returnToCaller = null;  // see beforeShellNav (cleared on unmount)
  var _beforeUnloadHandler = null; // stored beforeunload handler (removed on unmount)
  var _importFlow = null;          // shared RouteImporter flow ({ stage, render(), close() })
  var _wpCtxCloser = null;      // persistent document click listener for waypoint context popovers
  var _gpsTrailOn = false;      // PR-TF.2: GPS breadcrumb recording active
  var _gpsTrailUnsub = null;    // TripDialedGps subscription (single source of truth)
  var _gpsOffTrailToastAt = 0;  // throttle off-trail toasts to once/min
  var _trailAutoUnsub = null;   // auto-enable trail display when trip recording is allowed
  var _poiUserDistLast = 0;     // throttle POI user-distance refresh

  // PR-TF.2: stop the breadcrumb geolocation watch. IIFE-level so both the
  // bindEvents toggle and unmount() can reach it (no watcher leaks).
  // ── Header root ───────────────────────────────────────────────
  // The map's toolbar (tile / overlays / transport / ⋮) lives in the
  // .mp-header. When the full map renders inside an inspector rail sheet
  // that has a .rail-sheet-head, the header is RELOCATED into that shared
  // head chrome (one header row instead of a duplicate in-body one). Every
  // toolbar binding must therefore resolve its elements against the CURRENT
  // header host (headerRoot) — never hard-code _slotEl — or a relocated
  // header's pills/popovers go dark after the move. _headerHostEl is set
  // when the header is moved and cleared on unmount/render resets.
  function _headerRoot() {
    return _headerHostEl || _slotEl;
  }
  /**
   * The planned geometry the trail is compared against: cached ORS geometry,
   * else the drawn route feature, else the waypoints themselves. Shared by the
   * trail renderer and the off-trail check.
   */
  function _routePointsForSnap() {
    if (Array.isArray(_routeElevCoords) && _routeElevCoords.length >= 2) {
      var pts = [];
      for (var i = 0; i < _routeElevCoords.length; i++) {
        var c = _routeElevCoords[i];
        if (c && typeof c[1] === 'number' && typeof c[0] === 'number') {
          pts.push({ lat: c[1], lon: c[0] });
        }
      }
      if (pts.length >= 2) return pts;
    }
    if (_routeFeature && _routeFeature.geometry &&
        Array.isArray(_routeFeature.geometry.coordinates)) {
      var coords = _routeFeature.geometry.coordinates;
      var pts2 = [];
      for (var j = 0; j < coords.length; j++) {
        var cc = coords[j];
        if (cc && typeof cc[1] === 'number' && typeof cc[0] === 'number') {
          pts2.push({ lat: cc[1], lon: cc[0] });
        }
      }
      if (pts2.length >= 2) return pts2;
    }
    var wps = _panelState.waypoints;
    if (Array.isArray(wps) && wps.length >= 2) {
      var pts3 = [];
      for (var k = 0; k < wps.length; k++) {
        if (wps[k] && typeof wps[k].lat === 'number') pts3.push({ lat: wps[k].lat, lon: wps[k].lon });
      }
      if (pts3.length >= 2) return pts3;
    }
    return null;
  }

  /**
   * Draw the recorded walk: the raw trail (dashed), the same trail snapped to
   * the planned route (green), and every fix that strayed too far (red).
   *
   * A READ of `td_gps_breadcrumbs` — it starts nothing, records nothing, and is
   * therefore safe on a read-only viewer, which is where the walker wants it.
   */
  function _renderTrailFromFixes() {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (!ml || typeof ml.renderGpsTrail !== 'function') return;
    var fixes = (typeof window !== 'undefined' && window.GpsTrail) ? window.GpsTrail.getFixes() : [];
    if (!fixes.length) return;
    var trail = [];
    for (var t = 0; t < fixes.length; t++) {
      trail.push([fixes[t].lat, fixes[t].lon]);
    }
    var routePts = _routePointsForSnap();
    var snapped = null;
    var offTrail = null;
    if (routePts && typeof window !== 'undefined' && window.GpsTrail) {
      snapped = [];
      offTrail = [];
      for (var s = 0; s < fixes.length; s++) {
        var snap = window.GpsTrail.snapPointToRoute(fixes[s], routePts, 100);
        snapped.push([snap.snapped ? snap.lat : fixes[s].lat, snap.snapped ? snap.lon : fixes[s].lon]);
        if (window.GpsTrail.isOffTrail(fixes[s], routePts, 100)) offTrail.push(fixes[s]);
      }
    }
    ml.renderGpsTrail({ trail: trail, snapped: snapped, offTrail: offTrail });
  }

  function _stopGpsWatch() {
    if (typeof _gpsTrailUnsub === 'function') {
      try { _gpsTrailUnsub(); } catch (_) { /* noop */ }
    }
    _gpsTrailUnsub = null;
  }
  function _stopTrailAutoSync() {
    if (typeof _trailAutoUnsub === 'function') {
      try { _trailAutoUnsub(); } catch (_) { /* noop */ }
    }
    _trailAutoUnsub = null;
  }
  function _startTrailAutoSync() {
    _stopTrailAutoSync();
    try {
      var api = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      if (!api || typeof api.subscribe !== 'function') return;
      var apply = function () {
        // DRAW FIRST, on every fix and on every map: the walked path is the main
        // thing a live map is for, and on a READ-ONLY map (a trip's full map is
        // readOnly: true) it is the only thing that moves. This used to return
        // before drawing, so that map showed the planned route and never the
        // trail collected since the trip started (user report: "map view is not
        // drawing the user location's path since the app started").
        //
        // Recording is NOT this panel's job: the shell appends every fix for a
        // running trip (ChromeMounts -> GpsTrail.appendFix). The branch that used
        // to start a second recorder here called `_toggleGpsTrail`, which is
        // declared inside `bindEvents` — a ReferenceError the catch below
        // swallowed, so it silently did nothing on every mount.
        try { _renderTrailFromFixes(); } catch (_) {}
        // An enrichment, wrapped on its own so it can never swallow the trail.
        try {
          var now = Date.now();
          if (now - _poiUserDistLast > 15000) {
            _poiUserDistLast = now;
            _refreshPoiUserDistances();
          }
        } catch (_) {}
      };
      _trailAutoUnsub = api.subscribe(function () { apply(); });
      apply();
    } catch (_) {}
  }
  // The shared Details-and-Elevation strip's handle (js/route-details.mjs): the
  // component owns the markup, the stat cells, the profile painter and the
  // disclosure; this panel drives it (stats, profile, collapse) and supplies the
  // map-specific hover hooks. Re-created on every mount, dropped on unmount.
  var _routeDetailsHandle = null;
  var _routeElevCoords = null;   // cached full ORS geometry [lon,lat,elev] for detailed profile
  // F3: canonical NUMERIC route stats (km / metres / seconds) as last written
  // by the stats renderer. _displayedRouteStats used to re-parse the on-screen
  // strings, which are unit-formatted (miles/feet under the Imperial
  // preference) — saving an Imperial route therefore persisted miles as km and
  // feet as metres. These fields are the persistence/export source of truth;
  // the DOM text is display only.
  var _lastNumericStats = null;  // { distance:km, ascent:m, descent:m, duration:sec } | null
  // Auto-fetch guard for per-waypoint elevation (user request: freshly
  // dropped waypoints should show a profile without waiting for Calculate
  // Route). _elevFetchInflight prevents duplicate concurrent requests.
  // _elevBlockedUntil is keyed by coordinate and holds a retry-after stamp: a
  // point the provider could not resolve (null) — or every point of a request
  // that threw — is skipped until the stamp passes, so the resolve→re-check
  // cycle can never loop on an unresolvable point while a later retry stays
  // possible. Kept as a plain object (not a Set) so the map stays ES5-friendly
  // like the rest of this panel.
  var _elevFetchInflight = false;
  var _elevBlockedUntil = {};
  var ELEV_RETRY_MS = 20000;
  // Debounce handle for the auto-route (user request: a real path line
  // between waypoints without pressing Calculate Route). Any waypoint
  // geometry change schedules a quiet route calculation 900ms later; the
  // manual Calculate button stays for forcing a re-calc with another profile.
  var _autoRouteTimer = null;

  // ── Stop reordering (drag the colour bar / ↑↓ on it) ────────────────
  // The routing stops are reorderable, which is what the section's hint has
  // promised since v2. The ORIGIN and DESTINATION are defined BY POSITION
  // (first / last waypoint), so they are pinned: a drag clamps to the range
  // between them and the keyboard path refuses to move a terminal. Reordering
  // goes through ONE commit path (`reorderStop` → `_applyStopOrder`), fed by
  // both the pointer drag and the keyboard.
  var _stopDragEl = null;      // the row that has LATCHED into a drag
  var _stopDragMoved = false;  // did the pointer actually move it to a new slot?
  var _stopDragDoc = null;     // document listeners added for the drag, so unmount can drop them
  var _stopDragPending = null; // { row, y } — a grab that has not moved yet
  // The whole row is the drag surface (the hint says "drag to reorder", and a
  // user drags the ROW, not the 4px grip), so a grab only becomes a reorder
  // once it has moved this far — below it the gesture stays a tap and the
  // row's own click-to-center / double-click-rename run as before.
  var STOP_DRAG_THRESHOLD_PX = 5;

  // The basemap list is deliberately NOT declared here. It lives in
  // MAP_CONFIG.tiles and reaches this panel through the shared map seam —
  // a hardcoded id/label/icon map here is exactly how a newly configured tile
  // used to be invisible in this picker (and how the labels drifted from the
  // config). Read it via _tileOptions() below.
  var TRANSPORT_ICONS = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' };
  var TRANSPORT_LABELS = { walk: 'Walk', cycle: 'Cycle', car: 'Drive', bus: 'Bus' };
  // Route activity (sidebar header): the editable title's companion picker.
  // Matches the SavedRoutes/importer vocabulary (hiking/walking/running/
  // cycling + the saved custom activity) so a saved route reads back correctly.
  var ROUTE_ACTIVITIES = [
    { value: 'hiking',  label: 'Hiking',  icon: '⛰️' },
    { value: 'walking', label: 'Walking', icon: '🚶' },
    { value: 'running', label: 'Running', icon: '🏃' },
    { value: 'cycling', label: 'Cycling', icon: '🚴' }
  ];
  // Map the transport mode to a sensible default activity (walk→hiking,
  // cycle→cycling, car/bus→walking) until the user picks one explicitly.
  function _transportActivity(transport) {
    return transport === 'cycle' ? 'cycling' : (transport === 'car' || transport === 'bus' ? 'walking' : 'hiking');
  }
  // The route algorithm (transport) default follows the user's ACTIVITY:
  // walking-family activities → on foot, cycling → cycle. Transport-only
  // modes (car/bus) are chosen explicitly at Calculate time, never derived.
  function _activityDefaultTransport(act) {
    return act === 'cycling' ? 'cycle' : 'walk';
  }
  function _activityMeta(act) {
    for (var i = 0; i < ROUTE_ACTIVITIES.length; i++) {
      if (ROUTE_ACTIVITIES[i].value === act) return ROUTE_ACTIVITIES[i];
    }
    return null;
  }

  // Effective route activity: the user's explicit pick wins, otherwise derive
  // from the current transport mode (walk→hiking, cycle→cycling, …).
  function _effectiveActivity() {
    var act = _routeActivity || _transportActivity(_lastTransportMode || 'walk');
    return _activityMeta(act) ? act : 'hiking';
  }

  // Default editable-title value when nothing else names the route yet:
  // "Origin → Destination" from the route's ENDPOINTS (the roles
  // _syncRouteRoles derives), not from the first and last array entries — a POI
  // parked at either end is not what the route is called.
  function _routeDefaultTitle() {
    var ends = _routeEnds();
    if (!ends.origin) return '';
    var dest = ends.destination || ends.origin;
    return (ends.origin.name || 'Waypoint 1') + ' → ' + (dest.name || 'Destination');
  }

  // Activities are a core feature (the Activities Customisation extension was
  // retired): the header activity pill is always offered. Kept as one named
  // seam so the header and the popover cannot disagree.
  function _activitiesPluginOn() {
    return true;
  }

  // The activity pill shows the current activity: a stroke icon (the same one
  // the popover draws) plus the plain label. The icon is markup, not text, so a
  // locale walk over the label span cannot swallow it.
  function _activityPillLabel() {
    var meta = _activityMeta(_effectiveActivity()) || ROUTE_ACTIVITIES[0];
    var val = meta ? meta.value : 'hiking';
    return _t('panel.map.activity.' + val, meta ? meta.label : 'Hiking');
  }
  function _activityPillIco() {
    return _mpActivityIconSvg(_effectiveActivity());
  }

  // Radiogroup items for the activity popover — gated by the canonical
  // availability checker (tdActivityAvailable) so disabled built-in activities
  // and the custom activity are hidden when their plugin/preconditions are not
  // met. Falls back to the legacy behaviour when the global is absent.
  function _activityOptionsHtml() {
    var html = '';
    var current = _effectiveActivity();
    var i;
    for (i = 0; i < ROUTE_ACTIVITIES.length; i++) {
      var a = ROUTE_ACTIVITIES[i];
      var storageId = a.value;
      if (a.value === 'hiking') storageId = 'hike';
      else if (a.value === 'walking') storageId = 'walk';
      else if (a.value === 'running') storageId = 'run';
      else if (a.value === 'cycling') storageId = 'cycle';
      if (typeof window !== 'undefined' && typeof window.tdActivityAvailable === 'function' && !window.tdActivityAvailable(storageId)) continue;
      var active = a.value === current;
      var label = _t('panel.map.activity.' + a.value, a.label);
      html += '<div class="mp-transport-item' + (active ? ' active' : '') + '" data-map-activity="' + a.value + '" role="menuitemradio" tabindex="0" aria-checked="' + (active ? 'true' : 'false') + '"><span class="mp-item-ico" aria-hidden="true">' + _mpActivityIconSvg(a.value) + '</span> <span data-i18n="panel.map.activity.' + a.value + '">' + _escM(label) + '</span></div>';
    }
    var showCustom = typeof window !== 'undefined' && typeof window.tdActivityAvailable === 'function' && window.tdActivityAvailable('custom');
    if (showCustom) {
      var customName = '';
      try {
        if (typeof window !== 'undefined' && typeof window.tdLoadCustomActivity === 'function') {
          var customDef = window.tdLoadCustomActivity();
          if (customDef && (customDef.name || '').trim()) customName = String(customDef.name).trim();
        }
        // No flat-key fallback: it was a second reader of a store the writer had
        // stopped updating (D20), so after a save from either panel this surface
        // could offer a stale `custom` option beside a correct one. The owner's read
        // already covers a legacy-only device — it migrates on first use.
        if (!customName && typeof window !== 'undefined' && window.CustomActivity
            && typeof window.CustomActivity.read === 'function') {
          var ownerDef = window.CustomActivity.read();
          if (ownerDef) customName = String(ownerDef.name || '').trim();
        }
      } catch (_) {}
      if (customName) {
        var cactive = current === 'custom';
        html += '<div class="mp-transport-item' + (cactive ? ' active' : '') + '" data-map-activity="custom" role="menuitemradio" tabindex="0" aria-checked="' + (cactive ? 'true' : 'false') + '" data-custom-name="' + _escM(customName) + '"><span class="mp-item-ico" aria-hidden="true">' + _mpActivityIconSvg('custom') + '</span> ' + _escM(customName) + '</div>';
      }
    }
    return html;
  }
  // Persisted transport-mode selection ('walk' default). Written by the
  // header transport pill and used by the Calculate button + waypoint ETAs.
  var TRANSPORT_STORAGE_KEY = 'mp_transport_mode';
  // Assumed walking pace (km/h) — feeds the gradient-adjusted duration
  // estimate (PaceEngine). F8: this must equal PaceEngine.DEFAULT_BASE_KPH (5)
  // so the same route doesn't render ~10% different times depending on which
  // code path drew it; _walkBaseKph() reads the canonical value at runtime.
  var WALK_SPEED_KPH = 5;
  // Flat planning speeds (km/h) per transport for the pre-calc estimate — a
  // cycle/car/bus draft is not walked at 5 km/h.
  var TRANSPORT_SPEED_KPH = { walk: 5, cycle: 15, car: 45, bus: 30 };
  function _walkBaseKph() {
    return (typeof window !== 'undefined' && window.PaceEngine
      && typeof window.PaceEngine.DEFAULT_BASE_KPH === 'number')
      ? window.PaceEngine.DEFAULT_BASE_KPH : WALK_SPEED_KPH;
  }
  function _transportSpeedKph(mode) {
    return TRANSPORT_SPEED_KPH[mode] || WALK_SPEED_KPH;
  }

  // Waypoint routing cap (user request): routing waypoints are the ones sent
  // to ORS for route calculation. POI waypoints (water, camp, food, …) are
  // excluded from the coordinate list. Origin/destination always route.
  var ROUTING_WAYPOINT_SOFT_CAP = 15;
  var ROUTING_WAYPOINT_HARD_CAP = 20;
  // Per-session latch for the soft-cap nudge toast.
  var _routingSoftCapNoticed = false;
  // POI visibility (Map sidebar v2 mockup): the POIs section's Show/Hide chip
  // hides the NON-routing markers on the map. It is the user's last choice
  // ACROSS sessions (user request) — the same class of device-level UI
  // preference as the sidebar tab / collapse and the "Steps on map" toggle
  // above and below — so it rides the same versioned helper
  // (`tripdialed.storage.v1.td_map_pois_visible`) instead of a raw localStorage
  // call. This is NOT the retired pre-v2 hidden-TYPE list (`mp_hiddenPointTypes`,
  // stored per route): that was per-route filter state and stays gone. The read
  // is fail-SAFE — only a stored `false` hides the pins, so a malformed or
  // foreign value can never start the map with the user's own places invisible
  // (and the POI search / type chips hidden with them) with no visible cause.
  // Without the helper (classic vm harness, a shell that has not loaded it) the
  // toggle still works for the session; it just is not remembered.
  var POIS_VISIBLE_KEY = 'td_map_pois_visible';
  function _readPoisVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return true;
      return st.get(POIS_VISIBLE_KEY, true) !== false;
    } catch (_) { return true; }
  }
  function _persistPoisVisible(visible) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(POIS_VISIBLE_KEY, !!visible);
    } catch (_) { /* quota / private mode — the toggle itself still worked */ }
  }
  var _poisVisible = _readPoisVisible();
  // "Near this route" filter (user request 2026-11-26): a PERSISTED device
  // preference, unlike the per-type chips below — the ask was that the pill is
  // remembered. It narrows the saved-place library to the places the shared
  // `RouteUiHelpers.routePoisNearby` rule (300 m to the route LINE) counts, so
  // this tab, the Saved Routes detail row and the Nearby Trails card answer the
  // same question with one radius and one rule.
  var POI_NEAR_ROUTE_KEY = 'td_map_poi_near_route';
  function _readNearRouteOnly() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return false;
      return st.get(POI_NEAR_ROUTE_KEY, false) === true;
    } catch (_) { return false; }
  }
  function _persistNearRouteOnly(on) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(POI_NEAR_ROUTE_KEY, !!on);
    } catch (_) { /* quota / private mode — the pill itself still worked */ }
  }
  var _nearRouteOnly = _readNearRouteOnly();
  // Per-TYPE marker filter (user request). Session-scoped on purpose, like
  // `_poisVisible` above: the pre-v2 map persisted a hidden-type list per route
  // (`mp_hiddenPointTypes`) and it was removed deliberately — a map filter is a
  // transient view state, not a saved setting, so there is no storage key here
  // and nothing to migrate. Keys are filter buckets (`_poiTypeFilterKey`).
  var _hiddenPoiTypes = {};
  // The POI tab's NAME SEARCH (user request: "a search box that narrows the
  // sidebar rows and map pins by name as you type"). Session-scoped like the
  // filters above — a query is a transient view, never a saved setting, so
  // there is no storage key and nothing to migrate. Deliberately NOT reset by
  // _render: a store change rebuilds the sidebar, and the input's value is
  // restored from here on mount, so a half-typed query is not thrown away.
  var _poiQuery = '';
  // Which sidebar tab is showing (user request): 'stops' (route stops) or
  // 'pois'. Module state, not DOM state, because a full re-render wipes the
  // sidebar (`_render`) — the active tab has to survive adding a waypoint or
  // switching the panel view, or the user gets bounced back to Route stops.
  //
  // It is ALSO the user's last choice ACROSS sessions (user request), so it is a
  // device-level UI preference — the same class as the tile choice — and it is
  // stored through the versioned helper (js/trip-dialed-storage.mjs,
  // `tripdialed.storage.v1.td_map_sidebar_tab`) rather than a raw localStorage
  // call. Without the helper (the classic vm harness, a shell that has not
  // loaded it) the tab still works for the session; it just is not remembered.
  var SIDEBAR_TAB_KEY = 'td_map_sidebar_tab';
  /** The remembered tab, or null when nothing usable is stored. An unknown or
   *  malformed value is IGNORED rather than applied: the sidebar must never
   *  open with neither list showing because storage held something unexpected. */
  function _readSidebarTab() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return null;
      var saved = st.get(SIDEBAR_TAB_KEY, null);
      return (saved === 'stops' || saved === 'pois') ? saved : null;
    } catch (_) { return null; }
  }
  function _persistSidebarTab(tab) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(SIDEBAR_TAB_KEY, tab);
    } catch (_) { /* quota / private mode — the switch itself still worked */ }
  }
  var _sidebarTab = _readSidebarTab() || 'stops';
  // Sidebar collapsed ⇄ expanded (user request). Same class of preference as
  // the tab above — a device-level UI choice, stored through the versioned
  // helper (`tripdialed.storage.v1.td_map_sidebar_collapsed`) — and the same
  // fail-open read: only a stored `true` collapses the rail, so a malformed or
  // foreign value can never open the map with the sidebar's contents hidden and
  // no obvious cause. Without the helper (classic vm harness, a shell that has
  // not loaded it) the toggle still works for the session; it just is not
  // remembered.
  var SIDEBAR_COLLAPSED_KEY = 'td_map_sidebar_collapsed';
  /** The stored choice: `true` collapsed, `false` expanded, `null` NEVER
   *  CHOSEN. The third answer is the one that matters — see
   *  _syncSidebarCollapsedToMode — so a boolean here (`st.get(key, false)`)
   *  could not tell "the user expanded it" from "nobody has ever pressed the
   *  grip", and a viewer would keep opening the way an editor left it. */
  function _readSidebarCollapsedPref() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return null;
      var saved = st.get(SIDEBAR_COLLAPSED_KEY, null);
      return (saved === true || saved === false) ? saved : null;
    } catch (_) { return null; }
  }
  function _readSidebarCollapsed() {
    return _readSidebarCollapsedPref() === true;
  }

  /** Where the sidebar starts for THIS mount.
   *
   *  A stored choice always wins (including an expansion the user made in a
   *  viewer). With nothing stored the default follows the MODE: a VIEWER opens
   *  map-first with the sidebar folded to its 45px rail — it exists to read the
   *  map, and the expanded ~299px column took a third of the canvas for a list
   *  it did not need on screen (user request: "the map is showing in a column
   *  because to the right we should show the sidebar … make the sidebar
   *  collapsed but the user can also expand it") — while an EDITOR opens with
   *  its sidebar out, because that is where the route is built. Called from
   *  mount() and from the viewer drill-in (_viewerOnExpand); the grip's own
   *  handler persists whatever the user picks, so this default is only ever the
   *  starting point of a mount that has no preference to honour. */
  function _syncSidebarCollapsedToMode() {
    var pref = _readSidebarCollapsedPref();
    _sidebarCollapsed = (pref === null) ? _readOnlyMode === true : pref;
  }
  function _persistSidebarCollapsed(collapsed) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(SIDEBAR_COLLAPSED_KEY, !!collapsed);
    } catch (_) { /* quota / private mode — the toggle itself still worked */ }
  }
  var _sidebarCollapsed = _readSidebarCollapsed();

  /** Apply the collapsed state to the LIVE DOM and remember it. Deliberately
   *  NOT a re-render: `_render` rewrites the slot's innerHTML, which tears down
   *  the Leaflet map and drops the user's pan/zoom — the same reason the tab
   *  switch flips classes in place. The width change also invalidates the map's
   *  measured size, so the route is re-framed for the new column. */
  function _setSidebarCollapsed(collapsed, rootEl) {
    _sidebarCollapsed = !!collapsed;
    _persistSidebarCollapsed(_sidebarCollapsed);
    var root = rootEl || _slotEl;
    if (root && root.querySelector) {
      var body = root.querySelector('.mp-body');
      if (body && body.classList) {
        body.classList.toggle('mp-body--collapsed', _sidebarCollapsed);
        body.classList.toggle('td-side-drawer-layout--collapsed', _sidebarCollapsed);
        body.classList.toggle('td-side-drawer-layout--open', !_sidebarCollapsed);
      }
      var drawer = root.querySelector('#mp-sidebar');
      if (drawer && drawer.classList) drawer.classList.toggle('td-side-drawer--collapsed', _sidebarCollapsed);
      var sidebarBody = root.querySelector('#mp-sidebar-content');
      if (sidebarBody) sidebarBody.hidden = !!_sidebarCollapsed;
      var btn = root.querySelector('#mp-sidebar-toggle');
      if (btn) {
        if (btn.setAttribute) btn.setAttribute('data-td-side-drawer', _sidebarCollapsed ? 'expand' : 'collapse');
        // The button is the rail's only control once collapsed, so its visual
        // (rotated chevron) and its accessible name both flip with the state —
        // the label says what the press DOES, and aria-expanded says where the
        // sidebar is now.
        var label = _sidebarCollapsed
          ? _t('panel.map.expandSidebar', 'Expand sidebar')
          : _t('panel.map.collapseSidebar', 'Collapse sidebar');
        btn.setAttribute('aria-expanded', String(!_sidebarCollapsed));
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
      }
    }
    // The map column changed width: Leaflet measures on its own schedule and
    // `invalidateSize` does not re-fit, so the route would sit off-centre in the
    // widened map. Re-frame now and once more after the layout settles (the
    // staggered shape onModeChange uses).
    _fitMapToRoute();
    setTimeout(_fitMapToRoute, 300);
  }

  // Numbered step markers on the map (user request: "Route Details should also
  // have a toggle that allows us to show [the steps] in map"). Same class of
  // preference as the sidebar tab/collapse above — a device-level UI choice,
  // stored through the versioned helper (`tripdialed.storage.v1.td_map_step_markers`)
  // — and the same fail-SAFE read, mirrored the other way: only a stored `false`
  // takes the steps off the map, so a malformed or foreign value can never hide
  // the route's own turn-by-turn markers with no visible cause. Without the
  // helper (classic vm harness, a shell that has not loaded it) the toggle still
  // works for the session; it just is not remembered.
  var STEP_MARKERS_KEY = 'td_map_step_markers';
  function _readStepMarkersVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return true;
      return st.get(STEP_MARKERS_KEY, true) !== false;
    } catch (_) { return true; }
  }
  function _persistStepMarkersVisible(visible) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(STEP_MARKERS_KEY, !!visible);
    } catch (_) { /* quota / private mode — the toggle itself still worked */ }
  }
  var _stepMarkersVisible = _readStepMarkersVisible();

  // Hiking trails overlay (Waymarked Trails, OSM-based, no API key). On by
  // default for new users; the user's choice is remembered like other map UI prefs.
  var HIKING_TRAILS_KEY = 'td_map_hiking_trails';
  function _readHikingTrailsVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return true;
      return st.get(HIKING_TRAILS_KEY, true) !== false;
    } catch (_) { return true; }
  }
  function _persistHikingTrailsVisible(on) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(HIKING_TRAILS_KEY, on === true);
    } catch (_) { /* storage is best-effort */ }
  }
  var _hikingTrailsVisible = _readHikingTrailsVisible();

  // Place names overlay (Esri reference labels, no API key). On by default for
  // new users; shows cities/towns/places visible in the current map view.
  var PLACE_LABELS_KEY = 'td_map_place_labels';
  function _readPlaceLabelsVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return true;
      return st.get(PLACE_LABELS_KEY, true) !== false;
    } catch (_) { return true; }
  }
  function _persistPlaceLabelsVisible(on) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(PLACE_LABELS_KEY, on === true);
    } catch (_) { /* storage is best-effort */ }
  }
  var _placeLabelsVisible = _readPlaceLabelsVisible();

  var CYCLING_TRAILS_KEY = 'td_map_cycling_trails';
  function _readCyclingTrailsVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return true;
      return st.get(CYCLING_TRAILS_KEY, true) !== false;
    } catch (_) { return true; }
  }
  function _persistCyclingTrailsVisible(on) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(CYCLING_TRAILS_KEY, on === true);
    } catch (_) { /* storage is best-effort */ }
  }
  var _cyclingTrailsVisible = _readCyclingTrailsVisible();

  var ROADS_KEY = 'td_map_roads';
  function _readRoadsVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return true;
      return st.get(ROADS_KEY, true) !== false;
    } catch (_) { return true; }
  }
  function _persistRoadsVisible(on) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(ROADS_KEY, on === true);
    } catch (_) { /* storage is best-effort */ }
  }
  var _roadsVisible = _readRoadsVisible();

  var MTB_TRAILS_KEY = 'td_map_mtb_trails';
  function _readMtbTrailsVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return false;
      return st.get(MTB_TRAILS_KEY, false) === true;
    } catch (_) { return false; }
  }
  function _persistMtbTrailsVisible(on) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(MTB_TRAILS_KEY, on === true);
    } catch (_) { /* storage is best-effort */ }
  }
  var _mtbTrailsVisible = _readMtbTrailsVisible();

  var LOCAL_PATHS_KEY = 'td_map_local_paths';
  function _readLocalPathsVisible() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return false;
      return st.get(LOCAL_PATHS_KEY, false) === true;
    } catch (_) { return false; }
  }
  function _persistLocalPathsVisible(on) {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') st.set(LOCAL_PATHS_KEY, on === true);
    } catch (_) { /* storage is best-effort */ }
  }
  var _localPathsVisible = _readLocalPathsVisible();

  // ── The waypoint join's look ──
  // Anything that is not a plain #rrggbb falls back to the default, and the
  // weight is clamped into the range the slider offers: a stored value from a
  // future build (or a hand-edited localStorage) can never paint an invisible
  // line or a 200px slab.
  function _normalizeJoinColor(raw) {
    var v = String(raw == null ? '' : raw).trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(v) ? v : JOIN_COLOR_DEFAULT;
  }
  function _normalizeJoinWeight(raw) {
    var n = Number(raw);
    if (!isFinite(n)) return JOIN_WEIGHT_DEFAULT;
    n = Math.round(n);
    if (n < JOIN_WEIGHT_MIN) return JOIN_WEIGHT_MIN;
    if (n > JOIN_WEIGHT_MAX) return JOIN_WEIGHT_MAX;
    return n;
  }
  function _readJoinColor() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return JOIN_COLOR_DEFAULT;
      return _normalizeJoinColor(st.get(JOIN_COLOR_KEY, JOIN_COLOR_DEFAULT));
    } catch (_) { return JOIN_COLOR_DEFAULT; }
  }
  function _readJoinWeight() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (!st || typeof st.get !== 'function') return JOIN_WEIGHT_DEFAULT;
      return _normalizeJoinWeight(st.get(JOIN_WEIGHT_KEY, JOIN_WEIGHT_DEFAULT));
    } catch (_) { return JOIN_WEIGHT_DEFAULT; }
  }
  var _joinColor = _readJoinColor();
  var _joinWeight = _readJoinWeight();
  function _persistJoinStyle() {
    try {
      var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
      if (st && typeof st.set === 'function') {
        st.set(JOIN_COLOR_KEY, _joinColor);
        st.set(JOIN_WEIGHT_KEY, _joinWeight);
      }
    } catch (_) { /* storage is best-effort */ }
  }
  // The local-paths overlay reports its own state: the public Overpass
  // instances can be busy, blocked, or refuse an address entirely, and an empty
  // map with no word about it reads as "no paths here". One message per mount.
  var _localPathsStatusHandler = null;
  var _localPathsErrorNoticed = false;
  var _localPathsDataHandler = null;
  var _mapJoinHandler = null;
  function _bindLocalPathsStatus() {
    if (typeof window === 'undefined' || _localPathsStatusHandler
        || typeof window.addEventListener !== 'function') return;
    _localPathsStatusHandler = function (ev) {
      var detail = (ev && ev.detail) || {};
      if (detail.state !== 'error' || !_localPathsVisible || _localPathsErrorNoticed) return;
      _localPathsErrorNoticed = true;
      _toast(_t('panel.map.localPathsUnavailable',
        'OpenStreetMap path data is unavailable right now. Try the Bike basemap — it shows lanes and trails without it.'), 'warn');
    };
    window.addEventListener('td:local-paths-status', _localPathsStatusHandler);
    // New path geometry arrived (cache, device store, or the join's own
    // fetch): a preview drawn straight can now follow it.
    if (!_localPathsDataHandler) {
      _localPathsDataHandler = function () {
        try { _applyMissingRoutingKey({ quiet: true }); } catch (_) {}
      };
      window.addEventListener('td:local-paths-data', _localPathsDataHandler);
    }
    // The standalone map publishes its join line; the list totals THAT line.
    if (!_mapJoinHandler) {
      _mapJoinHandler = function (ev) {
        var d = (ev && ev.detail) || {};
        _mapJoinInfo = (d.km > 0) ? { km: d.km, routed: !!d.routed, stops: d.stops || 0 } : null;
        try { _renderWaypointList(); } catch (_) {}
      };
      window.addEventListener('td:map-join', _mapJoinHandler);
    }
  }
  function _unbindLocalPathsStatus() {
    if (typeof window === 'undefined') return;
    if (_localPathsStatusHandler) {
      try { window.removeEventListener('td:local-paths-status', _localPathsStatusHandler); } catch (_) {}
      _localPathsStatusHandler = null;
    }
    if (_localPathsDataHandler) {
      try { window.removeEventListener('td:local-paths-data', _localPathsDataHandler); } catch (_) {}
      _localPathsDataHandler = null;
    }
    if (_mapJoinHandler) {
      try { window.removeEventListener('td:map-join', _mapJoinHandler); } catch (_) {}
      _mapJoinHandler = null;
    }
  }
  // Trace mode: each map click commits a routing waypoint immediately so the
  // user can follow a visible path by clicking along it (offline, no routing API).
  var _traceMode = false;

  /** Add/remove the ALREADY-BUILT step-marker group on the live map.
   *  `_drawRoutePolyline` builds the group whether or not it is visible (see the
   *  gate there), so this is a layer add/remove — never a rebuild, and never a
   *  re-render, which would tear Leaflet down and lose the user's pan/zoom. */
  function _applyStepMarkersVisibility() {
    if (typeof window === 'undefined' || !window.mapLeaflet) return;
    var mi = window.mapLeaflet.mapInstance;
    if (!mi || !mi._mpStepMarkers) return;  // nothing drawn: no route, or no steps
    try {
      if (_stepMarkersVisible) mi._mpStepMarkers.addTo(mi);
      else mi.removeLayer(mi._mpStepMarkers);
    } catch (_) { /* a detached layer is not worth taking the panel down for */ }
  }

  /** Apply the choice to the LIVE DOM, remember it, and show/hide the markers.
   *  The control's LABEL stays put because it is a real aria-pressed toggle; the
   *  tooltip names the action the next press performs. */
  function _setStepMarkersVisible(visible, rootEl) {
    _stepMarkersVisible = !!visible;
    _persistStepMarkersVisible(_stepMarkersVisible);
    var root = rootEl || _slotEl;
    var btn = (root && root.querySelector) ? root.querySelector('#mp-step-toggle') : null;
    if (btn) {
      if (btn.classList) btn.classList.toggle('on', _stepMarkersVisible);
      btn.setAttribute('aria-pressed', String(_stepMarkersVisible));
      btn.setAttribute('title', _stepMarkersVisible
        ? _t('panel.map.hideStepsOnMap', 'Hide the numbered steps on the map')
        : _t('panel.map.showStepsOnMap', 'Show the numbered steps on the map'));
    }
    _applyStepMarkersVisibility();
  }

  // Calculated-route PAGE state (user request). `_routeDetailsOpen` is the
  // user's navigation (link → page → back arrow); `_routeDetailsAvailable` is
  // whether there is a step list to show at all — a route with geometry but
  // no ORS steps has neither page nor link, so the link can never open an
  // empty page. Both are module state so a re-render keeps the page open.
  var _routeDetailsOpen = false;
  var _routeDetailsAvailable = false;

  function _routingWaypointCount() {
    var wps = _panelState.waypoints;
    var count = 0;
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i])) count++;
    }
    return count;
  }

  // Cap feedback for the "＋ Add route stop" button (Map sidebar v2 mockup):
  // a one-time nudge when the route gets long, a hard stop at the ceiling.
  // The server's own cap is 50; 15/20 keeps a day trip honest long before
  // that, and POIs never count. Returns false when a new stop must be refused.
  function _canAddRoutingStop() {
    var count = _routingWaypointCount();
    if (count >= ROUTING_WAYPOINT_HARD_CAP) {
      _toast(_t('panel.map.routingHardCap', 'Maximum {n} route stops — remove a stop or split the route.')
        .replace('{n}', String(ROUTING_WAYPOINT_HARD_CAP)), 'warn');
      return false;
    }
    if (count >= ROUTING_WAYPOINT_SOFT_CAP && !_routingSoftCapNoticed) {
      _routingSoftCapNoticed = true;
      _toast(_t('panel.map.routingSoftCap', 'Many stops — consider splitting this route into two days.'), 'info');
    }
    return true;
  }

  // Does a waypoint take part in the routed line?
  //
  // The rule is a property of the WAYPOINT, never of its position in the list —
  // it lives in js/route-ui-helpers.mjs (`isRoutingWaypoint`) so the Map panel
  // and every read-only surface share ONE definition:
  // - a legacy `routing` flag is the user's own earlier statement (LEGACY-READ
  //   ONLY: no current code path writes it, but saved routes persist their
  //   waypoints verbatim, so a route saved by the old build still carries
  //   `routing:false` on its POIs and must not suddenly route through them),
  // - a POI point type (water, camp, food, shelter, summit, hazard, …) or a
  //   custom label marks a SIDE-NOTE rather than a via-point, so it stays out
  //   of the coordinate list: the server's 50-point cap is real and a water
  //   marker should not consume one,
  // - anything else — the neutral 📍 location that addWaypoint / insertWaypoint
  //   stamp, or no type at all — is a stop.
  //
  // That makes the type picker the routing toggle: tag a stop with a POI
  // category to sideline it, or set it back to 📍 Location to put it back on
  // the route. Position decides nothing, which is the point: a POI parked first
  // or last is a side note, not the route's start or finish.
  function _isRoutingWaypoint(wp) {
    return _ruIsRoutingWaypoint(wp);
  }

  /** Does the CURRENT mount carry a route at all?
   *
   *  A route is two or more ROUTING waypoints (a stop is not a stop on its
   *  own), or supplied geometry ≥2 points. This is the question the viewer's
   *  Stops tab asks (user request: "if route is not loaded we do not show
   *  Stops") and the one `mp-readonly-route-mode` answers for the CSS, so it
   *  lives here once instead of being re-derived per consumer. A mount that was
   *  handed only tagged places is NOT a route: nothing on that map is a stop,
   *  which is exactly why those points are listed as POIs. */
  function _readOnlyHasRoute() {
    var wps = (_panelState && _panelState.waypoints) || [];
    var routing = 0;
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i])) routing++;
      if (routing >= 2) return true;
    }
    return !!(_routeFeature && _routeFeature.geometry
      && Array.isArray(_routeFeature.geometry.coordinates)
      && _routeFeature.geometry.coordinates.length >= 2);
  }

  /**
   * Write the route roles ('origin' | 'dest' | 'waypt') onto the waypoints.
   *
   * `wp.type` is DERIVED — the first routing stop is the origin, the last is the
   * destination — and stored explicitly so markers, sidebar rows, saved routes
   * and exports agree on which stop is which end. Called after every structural
   * change (add / insert / remove / reorder / import / re-tag / seed); a POI
   * sitting at either end stays 'waypt', so it can never be the start or the
   * finish. Returns true when a role actually changed.
   */
  function _syncRouteRoles(wps) {
    return _ruAssignRouteRoles(wps || _panelState.waypoints);
  }

  /** The route's two ends by ROLE (js/route-ui-helpers.mjs owns the rule). */
  function _routeEnds() {
    return _ruRouteEndpoints(_panelState.waypoints);
  }

  /**
   * One seeded waypoint from a caller-supplied record (a saved route opened for
   * editing, a Favourites/Discovery "create route" seed, the read-only location
   * viewer).
   *
   * The POI identity has to ride along: `pointType` / `customPointType` (and the
   * legacy `routing` flag) are what make a waypoint a SIDE NOTE rather than a
   * route stop, so dropping them on load silently promoted every tagged POI to
   * a stop — and, while the endpoints were positional, to the route's origin or
   * destination. The role (`type`) is NOT taken from here; `_syncRouteRoles`
   * derives it from the routing subset once the list is complete.
   */
  function _seedWaypoint(src, idx) {
    var wp = {
      lat: src.lat, lon: src.lon,
      name: src.name || ('Waypoint ' + (idx + 1)),
      type: 'waypt',
      notes: (typeof src.notes === 'string' && src.notes.trim()) ? src.notes : undefined,
      // Preserve real per-waypoint elevation (imported GPX/KML routes carry
      // it) — without this the edit drill-in drops .elev and the elevation
      // profile shows the empty state despite real data.
      elev: (typeof src.elev === 'number' ? src.elev : (typeof src.z === 'number' ? src.z : undefined)),
    };
    if (src.pointType) {
      var migrated = (typeof window.RouteUiHelpers !== 'undefined' && typeof window.RouteUiHelpers.migratePointType === 'function')
        ? window.RouteUiHelpers.migratePointType(src.pointType)
        : src.pointType;
      if (migrated) wp.pointType = migrated;
    }
    if (src.customPointType && String(src.customPointType).trim()) wp.customPointType = String(src.customPointType);
    if (src.routing === true || src.routing === false) wp.routing = src.routing;
    // Shaping points ride the waypoint: reopening a saved route redraws the
    // line the user shaped, not the straight chord it started as.
    var vias = _routeVias.normalizeVias(src.vias);
    if (vias.length) wp.vias = vias;
    return wp;
  }

  // Waypoint point-type catalog (user request): the ⋮ context menu can tag a
  // waypoint as a landmark / water source / … with an icon, or with a custom
  // name. Stored on the waypoint as wp.pointType (built-in key) + optional
  // wp.customPointType. Rides through _panelState.waypoints → saveRoute, so a
  // tagged type survives the route save/export.
  //
  // The catalog itself is canonical in js/route-ui-helpers.mjs
  // (window.RouteUiHelpers.POINT_TYPES) so the picker here and the Trip
  // Designer's applied-route waypoint badge share one vocabulary. Resolved
  // lazily: this is a classic window-attached module, and the ES-module helper
  // can still be in flight when this function body first runs.
  function _pointTypes() {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    return (RU && Array.isArray(RU.POINT_TYPES)) ? RU.POINT_TYPES : [];
  }
  // Resolve a waypoint's point-type badge (icon + label). Returns null when
  // the waypoint has no type assigned.
  function _pointTypeInfo(wp) {
    if (!wp) return null;
    if (wp.pointType) {
      var types = _pointTypes();
      for (var p = 0; p < types.length; p++) {
        if (types[p].key === wp.pointType) {
          return {
            icon: types[p].icon,
            // `svg` is what every surface DRAWS now; `icon` stays for the
            // tooltip's text fallback and for older stored screenshots.
            svg: _mpTypeSvg(types[p].key, 14),
            tint: types[p].tint || '#94a3b8',
            label: _t(types[p].labelKey, wp.pointType)
          };
        }
      }
      return { icon: '📍', svg: _mpTypeSvg('', 14), tint: '#94a3b8', label: String(wp.pointType) };
    }
    if (wp.customPointType && String(wp.customPointType).trim()) {
      return { icon: '✏️', label: String(wp.customPointType).trim() };
    }
    return null;
  }
  /** The filter bucket a marker belongs to: its built-in type key, the custom
   *  type's own text (prefixed, so a custom "Water" can never collapse into the
   *  built-in `water` chip), or '' for an untyped marker. */
  function _poiTypeFilterKey(poi) {
    if (!poi) return '';
    if (poi.pointType) return String(poi.pointType);
    var custom = poi.customPointType ? String(poi.customPointType).trim() : '';
    return custom ? ('custom:' + custom) : '';
  }

  /** True when the marker filter is hiding this marker's type. */
  function _isPoiTypeHidden(poi) {
    return !!_hiddenPoiTypes[_poiTypeFilterKey(poi)];
  }

  /** The route's own coordinates — the line the nearby rule measures against.
   *  Only points with usable numbers count: a half-typed waypoint must not turn
   *  a distance into NaN and silently drop every place. */
  function _routeLinePoints() {
    var wps = (_panelState && _panelState.waypoints) || [];
    var out = [];
    for (var i = 0; i < wps.length; i++) {
      var lat = Number(wps[i] && wps[i].lat);
      var lon = Number(wps[i] && wps[i].lon);
      if (isFinite(lat) && isFinite(lon)) out.push({ lat: lat, lon: lon });
    }
    return out;
  }

  /** Is there a route LINE to be near? Two points, so the rule measures the legs
   *  between them and not just a single stop. */
  function _canFilterNearRoute() {
    return _routeLinePoints().length >= 2;
  }

  /** The shared nearby radius, in km (300 m unless the helper is absent). */
  function _poiNearRadiusKm() {
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    return (helpers && typeof helpers.POI_NEARBY_MAX_KM === 'number')
      ? helpers.POI_NEARBY_MAX_KM : 2;
  }

  /** Does the SHARED rule count this place as near the route? Asks
   *  `routePoisNearby` with a one-place list rather than re-deriving a distance
   *  here: a second implementation is a second answer, and the whole point of
   *  the pill is that this tab and the trip summary agree. */
  function _isPoiNearRoute(poi) {
    if (!poi) return false;
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (!helpers || typeof helpers.routePoisNearby !== 'function') return false;
    var points = _routeLinePoints();
    if (points.length < 2) return false;
    try { return helpers.routePoisNearby(points, [poi]).length > 0; } catch (_) { return false; }
  }

  /** True when this place survives the "near route" pill. A remembered pill in a
   *  state with no route line (cleared route, a single stop) filters NOTHING: a
   *  stored preference must never blank the tab, and the pill is not offered in
   *  that state at all. */
  function _poiPassesNearRoute(poi) {
    if (!_nearRouteOnly) return true;
    if (!_canFilterNearRoute()) return true;
    return _isPoiNearRoute(poi);
  }

  /** Is this place kept OFF the map and the sidebar by the filters? ONE
   *  predicate, so the viewer's controls and an editor's agree: the type chips
   *  hide a TYPE, the search box hides a NAME, and the proximity pill hides a
   *  place that is not near the route. A read-only mount must honour all three —
   *  its chips and pill flipped state while the map stayed put, because the
   *  viewer paths only ever filtered the LIBRARY (user report 2026-12-05: "I
   *  should be able to toggle this even in read mode"). */
  function _poiFilteredOut(poi) {
    if (!poi) return false;
    if (_isPoiTypeHidden(poi)) return true;
    if (!_poiNameMatches(poi.name)) return true;
    return !_poiPassesNearRoute(poi);
  }

  /** A distance to the route, worded for a row: metres under a kilometre. This
   *  is a proximity cue, not a route stat, so it is not unit-converted the way
   *  leg distances are. */
  function _fmtRouteGap(km) {
    // `Number(null)` is 0 — a place the rule does not count must render NO
    // distance, not "0 m from the route".
    if (km == null || km === '') return '';
    var n = Number(km);
    if (!isFinite(n) || n < 0) return '';
    if (n < 1) return Math.round(n * 1000) + ' m';
    return (Math.round(n * 10) / 10) + ' km';
  }

  /** How far this saved place is from the route LINE, worded ("80 m from the
   *  route"), or '' when there is no route or the place is not near it. The
   *  distance comes from the shared rule's own `routeKm`, never a second
   *  measurement (user request 2026-11-26). */
  function _poiRouteDistanceText(poi) {
    if (!poi) return '';
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (!helpers || typeof helpers.routePoisNearby !== 'function') return '';
    var points = _routeLinePoints();
    if (points.length < 2) return '';
    var hits = [];
    try { hits = helpers.routePoisNearby(points, [poi]) || []; } catch (_) { hits = []; }
    var km = (hits[0] && typeof hits[0].routeKm === 'number') ? hits[0].routeKm : null;
    var gap = _fmtRouteGap(km);
    if (!gap) return '';
    return _t('panel.map.poiRouteDistance', '{d} from the route').replace('{d}', gap);
  }

  function _poiUserDistanceText(poi) {
    try {
      if (!poi) return '';
      var lat = Number(poi.lat), lon = Number(poi.lon);
      if (!isFinite(lat) || !isFinite(lon)) return '';
      var api = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      var snap = (api && typeof api.getSnapshot === 'function') ? api.getSnapshot() : null;
      if (!snap) return '';
      // NO FIX IS NOT A POSITION. An off/searching snapshot carries `lat: null`
      // and `lon: null`, and `Number(null)` is 0 — so every saved place used to
      // be measured from 0\u00b00\u00b0 and read "4352 km from you" while the
      // reader stood next to it (user report 2026-12-11, Ciudad Real). The
      // snapshot has to be CONNECTED and its numbers have to exist; a row that
      // cannot be measured draws no distance rather than an invented one.
      if (snap.status !== 'connected') return '';
      if (snap.lat == null || snap.lon == null || snap.lat === '' || snap.lon === '') return '';
      var uLat = Number(snap.lat);
      var uLon = Number(snap.lon);
      if (!isFinite(uLat) || !isFinite(uLon)) return '';
      if (uLat === 0 && uLon === 0) return ''; // null island is a fix that is not one
      var km = _haversineKm(uLat, uLon, lat, lon);
      var gap = _fmtRouteGap(km);
      if (!gap) return '';
      return _t('panel.map.poiUserDistance', '{d} from you').replace('{d}', gap);
    } catch (_) { return ''; }
  }

  function _refreshPoiUserDistances() {
    try {
      if (!_slotEl || !_slotEl.querySelectorAll) return;
      var rows = _slotEl.querySelectorAll('.mp-poi[data-poi-lat][data-poi-lon], .mp-poi[data-wp-lat][data-wp-lon]');
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var lat = Number(row.getAttribute('data-poi-lat') || row.getAttribute('data-wp-lat'));
        var lon = Number(row.getAttribute('data-poi-lon') || row.getAttribute('data-wp-lon'));
        var txt = _poiUserDistanceText({ lat: lat, lon: lon });
        var body = row.querySelector('.mp-poi-body');
        if (!body) continue;
        var distEl = body.querySelector('.mp-poi-dist-user');
        if (!txt) {
          if (distEl) distEl.remove();
          continue;
        }
        if (!distEl) {
          distEl = document.createElement('span');
          distEl.className = 'mp-poi-dist mp-poi-dist-user';
          var label = body.querySelector('.mp-poi-label');
          if (label && label.nextSibling) body.insertBefore(distEl, label.nextSibling);
          else if (label) body.appendChild(distEl);
          else body.appendChild(distEl);
        }
        distEl.textContent = txt;
      }
    } catch (_) {}
  }

  /** How many saved places the nearby rule counts for this route. */
  function _poisNearRouteCount() {
    var total = 0;
    var pois = (_panelState && _panelState.pois) || [];
    for (var i = 0; i < pois.length; i++) {
      if (_isPoiNearRoute(pois[i])) total++;
    }
    return total;
  }

  /** Fold a string for name matching: case-insensitive AND accent-insensitive,
   *  so "penon" finds "Peñón" and "SIERRA" finds "Sierra Nevada". NFD splits a
   *  composed letter into base + combining mark and the range strip removes the
   *  marks; a name typed with accents matches a query without them and the
   *  reverse. Falls back to plain lower-casing where `normalize` is unavailable
   *  (very old engines) — the search then simply is not accent-folded. */
  function _poiSearchFold(value) {
    var s = String(value == null ? '' : value).toLowerCase();
    if (typeof s.normalize === 'function') {
      s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    return s;
  }

  /** The active query, folded; '' when the box is empty (or only whitespace). */
  function _poiSearchNeedle() {
    return _poiSearchFold(_poiQuery).trim();
  }

  /** True while a name query is narrowing the list. */
  function _poiSearchActive() {
    return _poiSearchNeedle() !== '';
  }

  /** Does this name satisfy the active query? Every POI without a query — the
   *  query looks at the NAME only, which is what the user asked to search by. */
  function _poiNameMatches(name) {
    var needle = _poiSearchNeedle();
    if (!needle) return true;
    return _poiSearchFold(name).indexOf(needle) !== -1;
  }

  /** The clear button exists only while there is something to clear, and the
   *  live region is seeded empty (see `_renderWaypointList`, which fills it with
   *  the counts once the rows are known). */
  function _syncPoiSearchClear() {
    var btn = _slotEl ? _slotEl.querySelector('#mp-poi-search-clear') : null;
    if (!btn) return;
    btn.hidden = !_poiSearchActive();
  }

  /** The box belongs to the POI section, so it follows the section's master
   *  switch: with the markers hidden (and their list with them) there is nothing
   *  to narrow, and a live input over an empty area would be a dead control.
   *  Mirrors how the type chips hide themselves while `!_poisVisible`. */
  function _syncPoiSearchVisibility() {
    var wrap = _slotEl ? _slotEl.querySelector('.mp-poi-search') : null;
    if (wrap) wrap.hidden = !_poisVisible;
  }

  /** The POI area with the markers switched OFF: the list is hidden, so this
   *  note stands where its rows would be and names the switch that hid them.
   *  It exists because the choice is REMEMBERED (a device preference, see
   *  POIS_VISIBLE_KEY): the user who turned the markers off in an earlier
   *  session arrives at an empty tab with no cause on screen, and "Show" / "Hide"
   *  in the row above is a state label they have to already suspect to read.
   *  Driven from `_poisVisible` alone, so the note, the chip, the list and the
   *  pins can never disagree. Silent when the markers are shown — the list has
   *  its own empty states for a tab with no places in it. */
  function _syncPoiHiddenNote(rootEl) {
    var root = rootEl || _slotEl;
    if (!root || !root.querySelector) return;
    var note = root.querySelector('#mp-poi-hidden-note');
    if (note) note.hidden = _poisVisible;
    var status = root.querySelector('#mp-poi-hidden-status');
    if (status) status.textContent = _poisVisible ? '' : _t('panel.map.poisHiddenTitle', 'Map markers are off');
    // …and the Stops tab's twin, which answers to the same switch AND to the
    // route's own composition (see _syncStopsPlacesNote).
    _syncStopsPlacesNote(root);
  }

  /** True when the route holds points but NOT ONE routing stop: every point is a
   *  tagged place (a POI type or a custom label) or carries the legacy
   *  `routing:false` mark, so `_isRoutingWaypoint` files them all under the POIs
   *  tab and this tab's list is empty BY DESIGN — not because the route is. */
  function _routeHasNoStops() {
    var wps = _panelState.waypoints || [];
    if (!wps.length) return false;
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i])) return false;
    }
    return true;
  }

  /** The Stops tab's copy of the hidden-markers explainer (see the markup
   *  comment): shown from the SAME state the pins follow (`_poisVisible`) plus
   *  the route's own composition, so this note, the POIs tab's note and the
   *  markers can never disagree — and silent in a route that HAS routing stops,
   *  where the list speaks for itself. Never in a read-only mount: a viewer
   *  cannot switch its own markers on, and its stops list is the mount's own
   *  points rather than the editor's routing subset. */
  function _syncStopsPlacesNote(rootEl) {
    var root = rootEl || _slotEl;
    if (!root || !root.querySelector) return;
    var note = root.querySelector('#mp-stops-places-note');
    if (!note) return;
    var show = !_readOnlyMode && !_poisVisible && _routeHasNoStops();
    note.hidden = !show;
    var status = root.querySelector('#mp-stops-places-status');
    if (status) status.textContent = show ? _t('panel.map.poisHiddenTitle', 'Map markers are off') : '';
  }

  /** Apply the POI visibility choice to the LIVE DOM, remember it, and repaint
   *  the POI pins. Both entry points (the chip's press and the mount that has
   *  to honour a remembered `false`) go through here, so the chip, the list, the
   *  type chips, the search box and the markers can never disagree — and the
   *  preference is written by exactly one place (`_persistPoisVisible`).
   *
   *  Deliberately a class/attribute flip, never a re-render: `_render` rewrites
   *  the slot's innerHTML, which tears down Leaflet and drops the user's
   *  pan/zoom — the same reason the tab switch and the sidebar collapse flip in
   *  place. The MARKERS are repainted (layer work, not a rebuild). The chip's
   *  own copy follows the state (Show ⇄ Hide), and its `data-i18n` key is moved
   *  with it so a later language change re-applies the RIGHT one.*/
  function _setPoisVisible(visible, rootEl) {
    var next = !!visible;
    // Only an actual CHANGE is written (the sidebar tab's contract). The mount
    // calls this to APPLY the remembered value, and stamping storage every time
    // the panel opens would make "what did the user choose?" unanswerable from
    // the stored value alone.
    var changed = next !== _poisVisible;
    _poisVisible = next;
    if (changed) _persistPoisVisible(_poisVisible);
    var root = rootEl || _slotEl;
    var btn = (root && root.querySelector) ? root.querySelector('#mp-toggle-pois') : null;
    if (btn) {
      if (btn.classList) btn.classList.toggle('on', _poisVisible);
      btn.setAttribute('aria-pressed', String(_poisVisible));
      btn.setAttribute('aria-checked', String(_poisVisible));
      var stateLbl = (btn.querySelector && btn.querySelector('[data-poi-toggle-state]')) || null;
      if (stateLbl) {
        var key = _poisVisible ? 'panel.map.showing' : 'panel.map.hidden';
        stateLbl.textContent = _t(key, _poisVisible ? 'Showing' : 'Hidden');
        stateLbl.setAttribute('data-i18n', key);
      }
    }
    var poiList = (root && root.querySelector) ? root.querySelector('#mp-poi-list') : null;
    if (poiList && poiList.style) poiList.style.display = _poisVisible ? '' : 'none';
    // The chips are about the markers, so they follow this master switch (the
    // row hides itself while the markers are off). The search box goes with
    // them — it narrows a list that is not being shown — and the explainer
    // takes the list's place so the empty tab says WHY it is empty.
    _syncPoiSearchVisibility();
    _syncPoiHiddenNote(root);
    _renderPoiTypeFilters();
    _renderPoiNearControl();
    // The chip is about the MAP, not just the list: hiding the POIs section
    // must drop the POI markers too, else the rows disappear while their pins
    // keep cluttering the route (the mockup's stated purpose). Both groups are
    // affected — the route's tagged POIs and the global ones.
    _renderWaypointMarkers();
    _renderPoiMarkers();
  }

  /** The type chips to offer, DERIVED FROM THE MARKERS on the map (the global
   *  library + the route-tagged POIs that share its pins) — the user asked for
   *  filters "based on the type", and a list built from the catalog instead
   *  would offer eight types they own none of while omitting a custom type
   *  entirely. Ordered by the canonical catalog, custom types after it, untyped
   *  last, so the chips never jump around between renders. */
  function _poiTypeFacets() {
    var counts = {};
    var keys = [];
    function count(poi) {
      var key = _poiTypeFilterKey(poi);
      if (counts[key] === undefined) { counts[key] = 0; keys.push(key); }
      counts[key]++;    }
    var i;
    // Chips count what the pill currently SHOWS: a type whose places are all far
    // from the route must not advertise a count the list cannot produce.
    for (i = 0; i < _panelState.pois.length; i++) {
      if (!_poiPassesNearRoute(_panelState.pois[i])) continue;
      count(_panelState.pois[i]);
    }
    var wps = _panelState.waypoints;
    for (i = 0; i < wps.length; i++) {
      // A ROUTING stop is part of the route, not a POI pin: its marker is the
      // route's own, so a marker-type filter must never hide it.
      if (_isRoutingWaypoint(wps[i])) continue;
      count(wps[i]);
    }
    // A VIEWER draws the places its caller pointed at (`_focusPois`) and holds no
    // library — without them the chip row had nothing to count and vanished, so
    // the very mount whose pins needed filtering offered no filter at all.
    if (_readOnlyMode && Array.isArray(_focusPois)) {
      for (i = 0; i < _focusPois.length; i++) {
        if (!_poiPassesNearRoute(_focusPois[i])) continue;
        count(_focusPois[i]);
      }
    }
    var catalog = _pointTypes();
    var facets = [];
    for (i = 0; i < catalog.length; i++) {
      var key = catalog[i].key;
      if (counts[key]) {
        facets.push({ key: key, icon: catalog[i].icon, label: _t(catalog[i].labelKey, key), count: counts[key] });
        delete counts[key];
      }
    }
    var rest = [];
    for (i = 0; i < keys.length; i++) {
      if (counts[keys[i]] === undefined) continue;
      var k = keys[i];
      var custom = k.indexOf('custom:') === 0;
      rest.push({
        key: k,
        icon: custom ? '✏️' : '📍',
        label: custom ? k.slice('custom:'.length) : _t('panel.map.filterUntyped', 'Untyped'),
        count: counts[k]
      });
    }
    // Custom types before the untyped bucket (the untyped bucket is the least
    // specific thing on the row, so it reads last).
    rest.sort(function (a, b) {
      var au = a.key === '', bu = b.key === '';
      if (au !== bu) return au ? 1 : -1;
      return 0;
    });
    return facets.concat(rest);
  }

  /** Paint the type-filter chips for the markers currently on the map. The row
   *  hides itself when there is nothing to filter (fewer than two buckets), and
   *  prunes the hidden set as it goes: a type with no markers left must not come
   *  back hidden when the user adds one again. */
  function _renderPoiTypeFilters() {
    var row = _slotEl ? _slotEl.querySelector('#mp-poi-filters') : null;
    if (!row) return;
    var facets = _poiTypeFacets();
    var present = {};
    for (var f = 0; f < facets.length; f++) present[facets[f].key] = true;
    var staleKeys = Object.keys(_hiddenPoiTypes);
    for (var s = 0; s < staleKeys.length; s++) {
      if (!present[staleKeys[s]]) delete _hiddenPoiTypes[staleKeys[s]];
    }
    if (facets.length < 2 || !_poisVisible) {
      row.innerHTML = '';
      row.hidden = true;
      return;
    }
    row.hidden = false;
    var anyHidden = Object.keys(_hiddenPoiTypes).length > 0;
    // "All TYPES" — this row chooses which TYPES are drawn AND listed (a type
    // switched off leaves the list too, user request 2026-12-09). The place
    // COUNT is the proximity scope's job, on its own row above (see
    // _renderPoiNearControl): "All types" restores every type, not every place.
    var h = '<button type="button" class="mp-poi-filter mp-poi-filter--all' + (anyHidden ? ' off' : ' active') + '"'
      + ' data-poi-type-filter="*" aria-pressed="' + (anyHidden ? 'false' : 'true') + '"'
      + ' title="' + _escM(_t('panel.map.filterShowAll', 'Show every type')) + '">'
      + _escM(_t('panel.map.filterAllTypes', 'All types')) + '</button>';
    for (var i = 0; i < facets.length; i++) {
      var facet = facets[i];
      var off = !!_hiddenPoiTypes[facet.key];
      var chipLabel = facet.label + ' (' + facet.count + ')';
      var tint = '';
      var _pt = _pointTypes();
      for (var pti = 0; pti < _pt.length; pti++) {
        if (_pt[pti].key === facet.key) { tint = _pt[pti].tint || ''; break; }
      }
      if (!/^#[0-9a-f]{3,8}$/i.test(String(tint || '').trim())) tint = '';
      h += '<button type="button" class="mp-poi-filter' + (off ? ' off' : ' active') + '"'
        + ' data-poi-type-filter="' + _escM(facet.key) + '" aria-pressed="' + (off ? 'false' : 'true') + '"'
        + (tint ? ' style="--mp-poi-tint:' + _escM(tint) + '"' : '')
        + ' title="' + _escM(chipLabel + ' — ' + _t(off ? 'panel.map.filterHidden' : 'panel.map.filterShown', off ? 'Hidden on the map' : 'Shown on the map')) + '">'
        + '<span class="mp-poi-filter-ico" aria-hidden="true">' + _mpPoiTypeIconSvg(facet.key || facet.label) + '</span> ' + _escM(facet.label)
        + ' <span class="mp-poi-filter-n">' + facet.count + '</span></button>';
    }
    row.innerHTML = h;
  }

  /** The proximity SCOPE, on its own row above the type chips.
   *
   * The two controls answer different questions — WHICH places (near the route,
   * or all of them) and WHICH TYPES are drawn — and sharing one row made "All"
   * read as "all the places" while the near scope was hiding them (user report
   * 2026-11-26). The pill is worded as a scope ("Only near the route"), and while
   * it hides places it says HOW MANY and offers the way back in one press.
   *
   * Visible only while the map has a route LINE and its markers are on: with no
   * line there is nothing to be near, so the scope would be a control that
   * cannot answer. */
  function _renderPoiNearControl() {
    var row = _slotEl ? _slotEl.querySelector('#mp-poi-near') : null;
    if (!row) return;
    if (!_poisVisible || !_canFilterNearRoute()) {
      row.innerHTML = '';
      row.hidden = true;
      return;
    }
    row.hidden = false;
    var nearCount = _poisNearRouteCount();
    var total = _panelState.pois.length;
    var hidden = Math.max(0, total - nearCount);
    var on = !!_nearRouteOnly;
    var metres = String(Math.round(_poiNearRadiusKm() * 1000));
    var h = '<button type="button" class="mp-poi-filter mp-poi-filter--near' + (on ? ' active' : ' off') + '"'
      + ' data-poi-near-filter="1" aria-pressed="' + (on ? 'true' : 'false') + '"'
      + ' title="' + _escM(_t('panel.map.filterNearRouteTitle', 'Only places within {m} m of the route').replace('{m}', metres)) + '">'
      + '<span class="mp-poi-filter-ico" aria-hidden="true">' + _mpPoiTypeIconSvg('route') + '</span> '
      + _escM(_t('panel.map.filterNearRouteOnly', 'Only near the route'))
      + ' <span class="mp-poi-filter-n">' + nearCount + '</span></button>';
    if (on && hidden > 0) {
      var note = hidden === 1
        ? _t('panel.map.poiNearHiddenOne', '1 place is not shown because it is not near the route.')
        : _t('panel.map.poiNearHidden', '{n} places are not shown because they are not near the route.').replace('{n}', String(hidden));
      h += '<div class="mp-poi-near-note" role="status">' + _escM(note)
        + ' <button type="button" class="mp-poi-near-show-all" data-poi-near-show-all="1">'
        + _escM(_t('panel.map.poiNearShowAll', 'Show all')) + '</button></div>';
    }
    row.innerHTML = h;
  }

  /** A chip press: flip that bucket, or clear every filter with the All chip. */
  function _onPoiFilterClick(e, row) {
    // The nearby pill narrows BOTH the rows and the pins (it is a "show me only
    // what is near the route" question, not a marker styling choice like the
    // type chips, which only hide pins), so it repaints the sidebar as well.
    var showAllBtn = e && e.target && typeof e.target.closest === 'function'
      ? e.target.closest('[data-poi-near-show-all]') : null;
    var nearBtn = e && e.target && typeof e.target.closest === 'function'
      ? e.target.closest('[data-poi-near-filter]') : null;
    if (nearBtn && typeof nearBtn.getAttribute === 'function'
      && nearBtn.getAttribute('data-poi-near-filter') === null) nearBtn = null;
    if (showAllBtn && typeof showAllBtn.getAttribute === 'function'
      && showAllBtn.getAttribute('data-poi-near-show-all') === null) showAllBtn = null;
    if (showAllBtn && _nearRouteOnly) {
      // "Show all" is the note's own way out: it only ever turns the scope OFF
      // (a control that toggled would close the note it belongs to).
      _nearRouteOnly = false;
      _persistNearRouteOnly(false);
      _renderPoiNearControl();
      _renderWaypointList();
      _renderPoiMarkers();
      _renderWaypointMarkers();
      var pillAfter = _slotEl ? _slotEl.querySelector('[data-poi-near-filter]') : null;
      if (pillAfter && typeof pillAfter.focus === 'function') {
        try { pillAfter.focus({ preventScroll: true }); } catch (_) {}
      }
      return;
    }
    if (nearBtn) {
      _nearRouteOnly = !_nearRouteOnly;
      _persistNearRouteOnly(_nearRouteOnly);
      _renderPoiNearControl();
      _renderWaypointList();
      _renderPoiMarkers();
      _renderWaypointMarkers();
      // The row was rebuilt around the click, so focus returns to the same pill
      // or a keyboard user is dropped at the top of the document.
      var rebuilt = _slotEl ? _slotEl.querySelector('[data-poi-near-filter]') : null;
      if (rebuilt && typeof rebuilt.focus === 'function') {
        try { rebuilt.focus({ preventScroll: true }); } catch (_) {}
      }
      return;
    }
    var btn = e && e.target && typeof e.target.closest === 'function'
      ? e.target.closest('[data-poi-type-filter]') : null;
    if (!btn) return;
    var key = btn.getAttribute('data-poi-type-filter');
    if (key === null) return;
    if (key === '*') _hiddenPoiTypes = {};
    else if (_hiddenPoiTypes[key]) delete _hiddenPoiTypes[key];
    else _hiddenPoiTypes[key] = true;
    _renderPoiTypeFilters();
    // The chips narrow the LIST as well as the pins (user request 2026-12-09:
    // "if some POI is disabled because we toggle off the pill we need to hide
    // those from the list as well"). A row whose type is switched off is not
    // shown on the map, so leaving it in the list made the tab disagree with
    // the map beside it. The All-types chip is the way back, and the empty
    // state names the chips when they hide everything.
    _renderWaypointList();
    // The row was rewritten, so the node the user pressed is gone: hand focus
    // back to the equivalent chip or a keyboard user loses their place. Matched
    // by attribute VALUE (a custom type is free text — never a CSS selector).
    var chips = row.querySelectorAll ? row.querySelectorAll('[data-poi-type-filter]') : [];
    for (var c = 0; c < chips.length; c++) {
      if (chips[c].getAttribute && chips[c].getAttribute('data-poi-type-filter') !== key) continue;
      if (typeof chips[c].focus === 'function') { try { chips[c].focus({ preventScroll: true }); } catch (_) {} }
      break;
    }
    _renderPoiMarkers();
    _renderWaypointMarkers();
  }

  /** A keystroke in the POI name box: remember the query, then repaint the rows
   *  (which also refreshes the tab badge and the live region) and the library
   *  pins. The INPUT is never re-rendered, so the caret keeps its place — and a
   *  no-op query (the field's value already matches the state, e.g. a
   *  programmatic set) repaints nothing. */
  function _onPoiSearchInput(input) {
    var next = input && typeof input.value === 'string' ? input.value : '';
    if (next === _poiQuery) return;
    _poiQuery = next;
    _renderWaypointList();
    // Both marker renderers: the library pins AND the route's tagged POIs
    // follow the query (a routing stop never does), exactly as the type filter
    // repaints them. No debounce on purpose — these lists are capped (20 routing
    // stops, plus whatever the account has saved), the query is local DOM work
    // with no network, and a filter that lags a keystroke reads as broken.
    _renderPoiMarkers();
    _renderWaypointMarkers();
  }
  // the user chooses "Set type": an icon grid of the built-in point types, a
  // custom-name input (Enter applies), and a clear action when one is set.
  // `opts.label` renames the surface (the add-POI flow asks for a POI type).
  // Exactly ONE option is highlighted — the ASSIGNED type, else None. It used
  // to default the highlight to Location, which meant an untyped marker opened
  // with both None and Location reported as checked.
  function _buildPointTypePicker(wp, opts) {
    opts = opts || {};
    var cur = (wp && wp.pointType) || null;
    var customVal = (wp && wp.customPointType) ? String(wp.customPointType) : '';
    var hasType = !!_pointTypeInfo(wp);
    var labelText = opts.label || _t('panel.map.chooseType', 'Waypoint type');
    // A custom type lives in the input below, so only a clean slate highlights
    // None — a custom-typed marker highlights nothing in the grid.
    var noneActive = cur === null && !customVal;
    // THE PLACES RAIL'S PICKER IS THE CANONICAL ONE (user request 2026-11-27):
    // a trigger that states the current type, and a popover that lists the
    // catalog. The map used to open a nine-tile grid that pushed the panel
    // around; the same `.sr-poi-type-*` markup is used here (both stylesheets
    // are loaded by the shell), so the two surfaces cannot drift again.
    var curLabel = customVal
      ? customVal
      : (cur ? _t((_pointTypes().filter(function (t) { return t.key === cur; })[0] || {}).labelKey || '', cur) : _t('panel.map.pointTypeNone', 'None'));
    var curTint = cur ? (function () {
      var m = _pointTypes().filter(function (t) { return t.key === cur; })[0];
      return (m && m.tint) || '#94a3b8';
    })() : '#94a3b8';
    // TWO HOSTS, ONE CATALOGUE (user report 2026-11-29).
    //
    // The sidebar's picker is a trigger with a popover anchored under it —
    // `<div class="sr-poi-type-pop" hidden>` is that popover. The FLOATING
    // surfaces (the POI row icon's popover, the waypoint menu's "Set type"
    // submenu) are the popover themselves, and they clip what they contain
    // (`overflow: hidden` on `.mp-wp-ctx-popover`). Nesting the anchored
    // popover inside them therefore clipped the list to the few pixels the
    // absolutely-positioned box could reach: the picker read as a sliver and
    // the custom-type row was never visible, which is what "very narrow" and
    // "missing the custom option" were describing. `opts.floating` renders
    // the same option list directly into the host, which then scrolls it.
    var labelHtml = '<div class="mp-wp-type-picker-label">' + _escM(labelText) + '</div>';
    var triggerHtml = '<button type="button" class="sr-poi-type-btn" data-mp-type-toggle aria-haspopup="true" aria-expanded="false"'
      // Each part escaped at its own boundary: an accessible name is plain
      // text, and a place-type label carrying a quote must not end the
      // attribute early.
      + ' aria-label="' + _escM(labelText) + ': ' + _escM(curLabel) + '">'
      + '<span class="sr-poi-type-ico" style="color:' + _escM(curTint) + '">' + _mpTypeSvg(cur || '', 14) + '</span>'
      + '<span class="sr-poi-type-val">' + _escM(curLabel) + '</span>'
      + '<svg class="ul-ico-svg sr-poi-type-caret" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg>'
      + '</button>';
    var h = '<div class="mp-wp-type-grid" role="radiogroup" aria-label="' + _escM(labelText) + '">';
    // "None" option — clears any assigned type.
    h += '<button type="button" class="mp-wp-type-opt sr-poi-type-opt' + (noneActive ? ' active' : '') + '" data-point-type-key="" role="menuitemradio" aria-checked="' + (noneActive ? 'true' : 'false') + '" title="' + _escM(_t('panel.map.pointTypeNone', 'None')) + '">'
      + '<span class="mp-wp-type-opt-ico sr-poi-type-ico" aria-hidden="true">' + _mpTypeSvg('', 14) + '</span>'
      + '<span class="mp-wp-type-opt-label">' + _escM(_t('panel.map.pointTypeNone', 'None')) + '</span>'
      + '</button>';
    // The SAME catalog, in the SAME order and with the SAME stroke art the saved
    // places use (user request 2026-11-27: "unify... one source of truth"):
    // alphabetical by the reader's label, each option in its type's tint.
    var typeCatalog = _pointTypes().slice().sort(function (a, b) {
      var al = String(_t(a.labelKey, a.key)).toLowerCase();
      var bl = String(_t(b.labelKey, b.key)).toLowerCase();
      return al < bl ? -1 : (al > bl ? 1 : 0);
    });
    for (var p = 0; p < typeCatalog.length; p++) {
      var pt = typeCatalog[p];
      var active = !!cur && pt.key === cur;
      h += '<button type="button" class="mp-wp-type-opt sr-poi-type-opt' + (active ? ' active' : '') + '" data-point-type-key="' + pt.key + '" role="menuitemradio" aria-checked="' + (active ? 'true' : 'false') + '" title="' + _escM(_t(pt.labelKey, pt.key)) + '">'
        + '<span class="mp-wp-type-opt-ico sr-poi-type-ico" aria-hidden="true" style="color:' + _escM(pt.tint || '#94a3b8') + '">' + _mpTypeSvg(pt.key, 14) + '</span>'
        + '<span class="mp-wp-type-opt-label">' + _escM(_t(pt.labelKey, pt.key)) + '</span>'
        + '</button>';
    }
    h += '</div>'
      + '<div class="mp-wp-type-custom-row">'
      + '<input type="text" class="mp-wp-type-custom-input" data-point-type-custom-input placeholder="' + _escM(_t('panel.map.customTypePlaceholder', 'Custom type…')) + '" value="' + _escM(customVal) + '" maxlength="40" aria-label="' + _escM(_t('panel.map.customTypePlaceholder', 'Custom type…')) + '">'
      + (customVal ? '<button type="button" class="mp-wp-type-clear" data-point-type-clear title="' + _escM(_t('panel.map.clearType', 'Clear type')) + '" aria-label="' + _escM(_t('panel.map.clearType', 'Clear type')) + '">' + _mpSvg('close','✕') + '</button>' : '')
      + '</div>';
    if (opts.floating) {
      return '<div class="mp-wp-type-picker mp-wp-type-picker--floating">' + labelHtml + h + '</div>';
    }
    return '<div class="mp-wp-type-picker">'
      + labelHtml
      + triggerHtml
      + '<div class="sr-poi-type-pop" hidden>' + h + '</div>'
      + '</div>';
  }
  // Position an open waypoint context popover (moved to document.body) with
  // fixed coords anchored to its ⋮ button, flipping above when it would
  // overflow the viewport bottom.
  function _wpRepositionPopover(popover) {
    var ownerBtn = popover._mpOwnerBtn;
    // The anchor is usually the button that opened the popover, but a MAP CLICK
    // has no button: the type chooser for a right-click "Add as POI" anchors on
    // the click POINT (`_mpAnchorRect`), so it opens where the user is looking
    // instead of at a sidebar control that may be scrolled or collapsed away.
    var btnRect = popover._mpAnchorRect
      || (ownerBtn && typeof ownerBtn.getBoundingClientRect === 'function'
        ? ownerBtn.getBoundingClientRect() : null);
    if (!btnRect) return;
    var popoverH = popover.offsetHeight || 180;
    var popoverW = popover.offsetWidth || 170;
    var gap = 4;
    // Default: right-aligned, below button
    var top = btnRect.bottom + gap;
    if (top + popoverH > window.innerHeight - 8) {
      // Flip above
      top = btnRect.top - popoverH - gap;
      if (top < 8) top = 8;
    }
    var left = btnRect.right - popoverW;
    if (left < 8) left = 8;
    if (left + popoverW > window.innerWidth - 8) left = window.innerWidth - popoverW - 8;
    popover.style.top = top + 'px';
    popover.style.left = left + 'px';
    popover.style.right = 'auto';
    popover.style.bottom = 'auto';
  }
  // Open/close a waypoint context popover (shared by the ⋮ button AND the
  // map-marker click, which opens the same menu so the user can edit the
  // waypoint's type without reaching for the sidebar).
  function _wpTogglePopover(wrap, popover, btn, forceOpen) {
    // Close all other open waypoint popovers (in list AND in body)
    var allPops = document.querySelectorAll('.mp-wp-ctx-popover:not(.hidden)');
    for (var ap = 0; ap < allPops.length; ap++) {
      if (allPops[ap] !== popover) {
        allPops[ap].classList.add('hidden');
        // Restore to original parent if moved to body
        var op = allPops[ap];
        if (op._mpOwnerWrap && op.parentNode !== op._mpOwnerWrap) {
          try { op._mpOwnerWrap.appendChild(op); } catch (_) {}
        }
        if (op._mpOwnerBtn) op._mpOwnerBtn.setAttribute('aria-expanded', 'false');
      }
    }
    var hiddenNow = popover.classList.contains('hidden');
    var opening = forceOpen ? true : hiddenNow;
    popover.classList.toggle('hidden', !opening);
    if (btn) btn.setAttribute('aria-expanded', String(opening));
    if (opening) {
      // Move to document.body to escape all stacking contexts + overflow clipping
      if (popover.parentNode !== document.body) {
        popover._mpOwnerWrap = wrap;  // store direct refs for closer + restore
        popover._mpOwnerBtn = btn;
        document.body.appendChild(popover);
      }
      // A previous close may have left the picker sublevel in place.
      _wpRestoreMenuIfNeeded(popover);
      _wpRepositionPopover(popover);
    }
  }
  // Close a waypoint context popover: hide it and move it back to its owner
  // wrap so it never lingers orphaned in document.body.
  function _wpHidePopover(popover) {
    popover.classList.add('hidden');
    var ownerWrap = popover._mpOwnerWrap;
    if (ownerWrap && popover.parentNode !== ownerWrap) {
      try { ownerWrap.appendChild(popover); } catch (_) {}
    }
    var ownerBtn = popover._mpOwnerBtn;
    if (ownerBtn) ownerBtn.setAttribute('aria-expanded', 'false');
  }
  // If a popover was hidden while showing a sublevel (type picker), restore
  // the main menu before the next open so stale picker state never lingers.
  function _wpRestoreMenuIfNeeded(popover) {
    if (!popover._mpMenuKids) return;
    var sub = popover.querySelector('.mp-wp-type-submenu');
    if (sub) sub.remove();
    var saved = popover._mpMenuKids;
    for (var k = 0; k < saved.length; k++) popover.appendChild(saved[k]);
    popover._mpMenuKids = null;
  }
  // "Set type" sublevel: the context popover swaps its content to the
  // point-type picker (icon grid + custom input + back item) instead of
  // collapsing into an inline row. The menu's DOM nodes are detached — their
  // listeners survive — so "back" re-appends them without re-wiring.
  // A point-type TARGET: the picker only needs to READ the current type and
  // WRITE a new one, so it takes this adapter rather than a waypoint index. A
  // route stop is addressed by list index, a global POI by store id — the
  // picker no longer knows (or cares) which kind it is editing, which is what
  // lets the same icon grid + custom input serve both.
  function _waypointTypeTarget(idx) {
    return {
      get: function () { return _panelState.waypoints[idx] || null; },
      set: function (patch) {
        var wp = _panelState.waypoints[idx];
        if (!wp) return false;
        if (patch.pointType !== undefined) {
          if (patch.pointType) wp.pointType = patch.pointType; else delete wp.pointType;
        }
        if (patch.customPointType !== undefined) {
          if (patch.customPointType) wp.customPointType = patch.customPointType; else delete wp.customPointType;
        }
        // Tagging a stop with a POI category sidelines it, and clearing the tag
        // puts it back — so the roles are re-derived HERE, before the caller's
        // re-render: a stop that left the route must stop being (or claiming to
        // be) the origin/destination, and one that rejoined must take the role
        // its new position in the routing subset gives it.
        _syncRouteRoles();
        return true;
      }
    };
  }
  function _poiTypeTarget(id) {
    return {
      get: function () { return _findPoi(id); },
      set: function (patch) {
        if (!_poiStore) return false;
        var clean = {};
        // null (not 'absent') is what CLEARS a field for the store/server pair.
        if (patch.pointType !== undefined) clean.pointType = patch.pointType || null;
        if (patch.customPointType !== undefined) clean.customPointType = patch.customPointType || null;
        try {
          var pending = _poiStore.update(id, clean);
          if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
        } catch (_) { return false; }
        return true;
      }
    };
  }
  function _wpShowTypeSubmenu(popover, target) {
    var current = (target && typeof target.get === 'function') ? target.get() : null;
    var menuKids = [];
    while (popover.firstChild) menuKids.push(popover.removeChild(popover.firstChild));
    var sub = document.createElement('div');
    sub.className = 'mp-wp-type-submenu';
    sub.innerHTML = '<button type="button" class="mp-wp-ctx-item mp-wp-type-back" data-action="type-back" role="menuitem">'
      + '<span aria-hidden="true">←</span> ' + _escM(_t('panel.map.backToMenu', 'Back to menu')) + '</button>'
      // The submenu IS the popover surface — render the catalogue directly
      // instead of nesting the anchored popover inside a clipping host.
      + _buildPointTypePicker(current, { floating: true });
    popover.appendChild(sub);
    popover._mpMenuKids = menuKids;
    // The picker is wider than the menu — re-anchor to the button.
    _wpRepositionPopover(popover);
    var backBtn = sub.querySelector('[data-action="type-back"]');
    if (backBtn) backBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      sub.remove();
      var saved = popover._mpMenuKids || [];
      for (var k = 0; k < saved.length; k++) popover.appendChild(saved[k]);
      popover._mpMenuKids = null;
      _wpRepositionPopover(popover);
    });
    _wireTypePickerControls(sub, target, function () {
      _wpHidePopover(popover);
    });
  }
  // Wire a point-type picker's icon grid + custom input + clear action.
  // onDone closes the picker surface after a choice is made or cancelled.
  // `opts.afterApply` hands the aftermath to a target that CREATES its subject
  // (the add-POI flow): there is no existing row to redraw and its copy is
  // "POI added", not "type set".
  function _wireTypePickerControls(rootEl, target, onDone, opts) {
    var afterApply = (opts && typeof opts.afterApply === 'function') ? opts.afterApply : null;
    // ONE write path for both target kinds: apply the patch, close the surface,
    // redraw the list (the row/icon follows the store snapshot) and say so.
    function apply(patch, toastKey, toastFallback, toastType) {
      if (!target || typeof target.set !== 'function') return;
      if (!target.set(patch)) return;
      if (onDone) onDone();
      if (afterApply) { afterApply(patch); return; }
      _renderWaypointList();
      _toast('🏷️ ' + _t(toastKey, toastFallback), toastType);
    }
    // The canonical trigger opens/closes its popover; the options below keep
    // their own click wiring, so one press still means one write.
    var typeToggle = rootEl.querySelector('[data-mp-type-toggle]');
    var typePop = rootEl.querySelector('.sr-poi-type-pop');
    if (typeToggle && typePop) {
      typeToggle.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var open = typePop.hidden;
        typePop.hidden = !open;
        typeToggle.setAttribute('aria-expanded', String(open));
      });
    }
    var hasTarget = !!(target && typeof target.get === 'function' && target.get());
    var opts = rootEl.querySelectorAll('.mp-wp-type-opt');
    for (var oi = 0; oi < opts.length; oi++) {
      (function (optEl) {
        optEl.addEventListener('click', function () {
          if (!hasTarget) return;
          var key = optEl.getAttribute('data-point-type-key');
          if (key === null) return;
          if (!key) {
            // Default "None" option — clear any assigned built-in/custom type.
            apply({ pointType: null, customPointType: null },
              'panel.map.typeCleared', 'Waypoint type cleared', 'info');
            return;
          }
          apply({ pointType: key, customPointType: null },
            'panel.map.typeSet', 'Waypoint type set', 'success');
        });
      })(opts[oi]);
    }
    var clearBtn = rootEl.querySelector('[data-point-type-clear]');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      apply({ pointType: null, customPointType: null },
        'panel.map.typeCleared', 'Waypoint type cleared', 'info');
    });
    var customInput = rootEl.querySelector('[data-point-type-custom-input]');
    if (customInput) customInput.addEventListener('keydown', function (ev) {
      if (ev && ev.key === 'Enter') {
        ev.preventDefault();
        if (!hasTarget) return;
        var val = customInput.value.trim();
        if (val) {
          apply({ customPointType: val, pointType: null },
            'panel.map.typeSet', 'Waypoint type set', 'success');
        } else {
          apply({ pointType: null, customPointType: null },
            'panel.map.typeCleared', 'Waypoint type cleared', 'info');
        }
      }
      if (ev && ev.key === 'Escape') {
        ev.preventDefault();
        if (onDone) onDone();
      }
    });
    // Typing in the custom input must not bubble to row/menu handlers.
    if (customInput) customInput.addEventListener('click', function (ev) { if (ev) ev.stopPropagation(); });
  }
  // DEV-user gate for the GPS trail (PR-TF.2): the breadcrumb recorder is a
  // developer/testing feature, not end-user UI (user request). Same seam as
  // ProfilePanel._profileIsDev / PluginsManager._isDevUser: globalIsUserDeveloper
  // preferred, __userIdentity.isDeveloper fallback, FAILS CLOSED (missing
  // identity ⇒ non-dev ⇒ feature hidden).
  function _isDevUser() {
    if (typeof window === 'undefined') return false;
    if (typeof window.globalIsUserDeveloper === 'function') {
      try { return !!window.globalIsUserDeveloper(); } catch (_) {}
    }
    return !!(window.__userIdentity && window.__userIdentity.isDeveloper);
  }
  function _persistedTransport() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(TRANSPORT_STORAGE_KEY);
      if (raw && TRANSPORT_LABELS[raw]) return raw;
    } catch (_) {}
    return null;
  }
  function _persistTransport(mode) {
    try { if (window.localStorage) window.localStorage.setItem(TRANSPORT_STORAGE_KEY, mode); } catch (_) {}
  }
  // Current route profile (transport): an explicit/last choice wins, else the
  // persisted one, else the default derived from the header ACTIVITY
  // (walking-family → on foot, cycling → cycle). Car/bus are only reachable
  // via an explicit choice at Calculate time.
  function _currentTransport() {
    var actDefault = _activityDefaultTransport(_effectiveActivity());
    return _lastTransportMode || _persistedTransport() || actDefault || 'walk';
  }
  /* ═══════════════════════════════════════════════════════════════
     ACTION-BUTTON ICONS (inline SVG — never emoji)
     ═══════════════════════════════════════════════════════════════ */
  // The stop / POI row buttons drew emoji (🌤️ ✏️ 🗑️). An emoji glyph comes
  // from the PLATFORM's emoji font, so where a codepoint is missing the browser
  // substitutes a placeholder box: the delete button rendered as a boxed glyph
  // while its neighbours looked fine (user report). These buttons are panel
  // chrome, not content, so they are drawn as inline SVG — the same convention
  // the map's own fit-all / expand controls already use. `stroke: currentColor`
  // lets the icon-button primitive's colour drive them, which also means the
  // destructive button tints on hover like the rest of the row.
  function _icoSvg(inner, size) {
    var px = size || 14;
    return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '"'
      + ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"'
      + ' stroke-linejoin="round" aria-hidden="true" focusable="false">' + inner + '</svg>';
  }
  // Pencil (edit).
  var ICO_EDIT = _icoSvg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>');
  // Wastebasket (delete).
  var ICO_TRASH = _icoSvg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/>');
  // Download (export the route details).
  var ICO_DOWNLOAD = _icoSvg('<path d="M12 3v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 20h16"/>');
  // Magnifier (the POI tab's name search) and a plain ✕ (clear it). Inline SVG
  // for the same reason as the buttons above: chrome icons must not depend on
  // the platform's emoji font.
  var ICO_SEARCH = _icoSvg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>');
  var ICO_CLEAR = _icoSvg('<path d="M6 6l12 12"/><path d="M18 6 6 18"/>');
  // Closed eye (the remembered "Map markers are off" explainer). Same shape as
  // the app's UL_ICONS.svgEyeOff, so the hidden-places idea reads the same here
  // as it does on the eye toggles elsewhere.
  var ICO_EYE_OFF = _icoSvg('<path d="M3 3l18 18"/><path d="M10.6 6.2A9.9 9.9 0 0 1 12 6c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1"/>'
    + '<path d="M6.2 6.2A16.6 16.6 0 0 0 2 13s3.5 7 10 7a10 10 0 0 0 4.3-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>');

  /* ═══════════════════════════════════════════════════════════════
     HTML BUILDERS
     ═══════════════════════════════════════════════════════════════ */

  /** Canonical compact preview host (mapLeaflet.mapPreviewHtml). Returns ''
   *  when the shared map module is absent — a degraded env loses the picture,
   *  it never gets a bespoke host that defeats every inline-chrome rule. */
  function _mapPreviewHostHtml() {
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    // The CONDENSED card shows ONE place (the home base), so it names itself a
    // location preview — the pin drawn there is a location pin, not a route
    // marker. The read-only ROUTE preview keeps panel.map.readOnlyPreview.
    return (ml && typeof ml.mapPreviewHtml === 'function')
      ? ml.mapPreviewHtml({ ariaLabel: _t('panel.map.locationPreview', 'Location preview') })
      : '';
  }

  // ── Condensed view (inspector slot) ──
  function _buildCondensedHtml(home) {
    var h = '<div class="mp-condensed' + (_readOnlyMode ? ' mp-readonly-mode' : '') + '">';
    // NO availability banner (user request 2026-11-26: remove it). It stated a
    // limitation on every mount, online or not, above the first thing the reader
    // came for; the offline story belongs to the Download-map control that owns
    // it.

    // Hero card with the clean location name (no internal marker, no fake
    // elevation — the coordinates live inside the map itself).
    h += '<div class="mp-cond-hero panel-hero-tinted panel-hero-tint--emerald">'
      + '<div class="mp-cond-hero-ico" aria-hidden="true">' + _mpSvg('pin','📍') + '</div>'
      + '<div class="mp-cond-hero-body">'
      + '<div class="mp-cond-hero-title">' + _escM(_friendlyName(home.name)) + '</div>'
      + '<div class="mp-cond-hero-sub">' + _escM(_mpCoordLabel(home.lat)) + ', ' + _escM(_mpCoordLabel(home.lon)) + '</div>'
      + '</div></div>';

    // Small inline map preview — the CANONICAL host (mapLeaflet.mapPreviewHtml).
    // The host id + `mp-cond-map map-readonly` pair ARE the contract MapView.html
    // / MapPanel.css key the inline-chrome rules on, so this panel never
    // hand-writes the div.
    h += _mapPreviewHostHtml();

    // Open Full Map CTA — data-i18n so Spanish users see translated label
    h += '<button type="button" class="mp-open-full-btn" id="mp-open-full-btn" data-i18n="panel.map.openFull"><span aria-hidden="true">' + _mpSvg('external','⛶') + '</span> Open Full Map Canvas</button>'
      // Hidden backward-compat ID for panel-content.tests.js
      + '<button type="button" class="mp-open-full-btn" id="map-panel-open-full" style="display:none;" aria-hidden="true"><span aria-hidden="true">' + _mpSvg('external','⛶') + '</span> Open Full Map Canvas</button>';

    h += '</div>'; // .mp-condensed
    return h;
  }

  // ── Sidebar tabs (route stops ⇄ POIs) ──
  /** One sidebar tab button. Both tabs are the same markup with different
   *  ids/icon/label, so it is generated rather than written out twice (the two
   *  copies is how the pair could drift). */
  function _sidebarTabHtml(key, icon, i18nKey, label, countClass, countId, isActive) {
    // `isActive` lets the caller pass the EFFECTIVE tab (see activeTab in
    // _buildFullHtml): a viewer with no route has no Stops tab, so the POIs tab
    // must open selected even when the remembered tab was 'stops'.
    var on = (typeof isActive === 'boolean') ? isActive : (_sidebarTab === key);
    return '<button type="button" class="mp-tab' + (on ? ' active' : '') + '"'
      + ' id="mp-tab-' + key + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"'
      + ' aria-controls="mp-tabpanel-' + key + '" tabindex="' + (on ? '0' : '-1') + '">'
      + '<span aria-hidden="true">' + icon + '</span> '
      + '<span class="mp-tab-label" data-i18n="' + i18nKey + '">' + label + '</span>'
      + '<span class="' + countClass + '" id="' + countId + '">0</span>'
      + '</button>';
  }

  /** Show a sidebar tab: swaps which list is on screen, keeps the roving
   *  tabindex + aria-selected in sync, and (optionally) moves focus to the tab
   *  it just activated (keyboard path). No-op when the full view is not
   *  mounted (condensed card renders no tabs). */
  function _activateSidebarTab(which, focusTab) {
    var next = which === 'pois' ? 'pois' : 'stops';
    // Selecting a tab that is not on screen would hide BOTH panels (the viewer
    // with no route renders no Stops tab), so the request falls back to the one
    // tab that always exists.
    if (_slotEl && _slotEl.querySelector && !_slotEl.querySelector('#mp-tab-' + next)) {
      next = 'pois';
    }
    // Remember the choice (user request). This is the ONLY write path, and it
    // is deliberately not a render-time default: it covers both the user's tab
    // press and the programmatic reveals the user CAUSED (Add POI → the POIs
    // tab, tapping a POI row), and writes only when the tab actually changes.
    if (next !== _sidebarTab) _persistSidebarTab(next);
    _sidebarTab = next;
    if (!_slotEl) return;
    var keys = ['stops', 'pois'];
    for (var i = 0; i < keys.length; i++) {
      var on = keys[i] === _sidebarTab;
      var tab = _slotEl.querySelector('#mp-tab-' + keys[i]);
      var panel = _slotEl.querySelector('#mp-tabpanel-' + keys[i]);
      if (panel) panel.hidden = !on;
      if (!tab) continue;
      if (on) tab.classList.add('active'); else tab.classList.remove('active');
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      // Roving tabindex (WAI-ARIA tabs): only the selected tab is a tab stop,
      // the pair is reached with ←/→ from it.
      tab.setAttribute('tabindex', on ? '0' : '-1');
      if (on && focusTab && typeof tab.focus === 'function') tab.focus();
    }
  }

  // ── Full view (expanded workspace) ──
  function _buildFullHtml(home) {
    // GPS trail is DEV-only (user request): the breadcrumb recorder toggle + its
    // clear action render ONLY for developer users, flagged with a DEV badge.
    var isDevUser = _isDevUser();
    var hasReadOnlyRoute = _readOnlyMode && _readOnlyHasRoute();
    // …and the same fact decides whether the sidebar has a Stops tab to show.
    // An editor always keeps it: that tab is where a route is built, even while
    // it is still empty (the ＋ Add route stop button and the empty-state copy
    // live in it).
    var showStopsTab = !_readOnlyMode || hasReadOnlyRoute;
    var viewerNoRoute = _readOnlyMode && !hasReadOnlyRoute;
    // A viewer WITHOUT a route is the other half of view-only (user request):
    // "just the map". Nothing here describes or hands over a route, so the
    // route's own header chrome — the activity label and the ⋮ menu, whose
    // every item is a route action (Export, Download map, Plan a trip) — does
    // not render at all, instead of showing a label that means nothing and a
    // menu that opens onto route actions with no route. The basemap picker
    // stays: it is a MAP option, true of any map. `_readOnlyHasRoute()` is the
    // same predicate the Stops tab uses, so the two halves of the sidebar and
    // the toolbar agree on what "this viewer holds a route" means.
    // Which tab the sidebar actually opens on. A viewer with no route has no
    // Stops tab, so a remembered 'stops' tab must not leave both panels hidden.
    var activeTab = (showStopsTab || _sidebarTab === 'pois') ? _sidebarTab : 'pois';
    var h = '<div class="mp-full' + (_readOnlyMode ? ' mp-readonly-mode' : '')
      + (hasReadOnlyRoute ? ' mp-readonly-route-mode' : '') + '">';

    // Header
    h += '<div class="mp-header">'
      + '<div class="mp-header-title">'
      + '<span aria-hidden="true">' + _mpSvg('globe','🌍') + '</span> <span data-i18n="panel.map.title">MAP</span>'
      // A viewer announces itself with an ELEMENT, not a CSS ::after: this is
      // copy, so it exists in both locales (a pseudo-element could only ever
      // say "VIEW ONLY"). It matters more now that every condensed card
      // expands into a read-only canvas — this marker is the only thing that
      // tells the user the map they just opened cannot draft or edit.
      + (_readOnlyMode
        ? ' <span class="mp-viewonly" data-i18n="panel.map.viewOnly">· VIEW ONLY</span>'
        : '')
      + '<span class="mp-header-sub"><span class="mp-header-sub-label" data-i18n="panel.map.homeBase">Home base</span> ' + _escM(_friendlyName(_geocodedName || home.name)) + '</span>'
      + '</div>'
      + '<div class="mp-header-toolbar">'

      // Tile selector popover — built from the CONFIGURED basemap list
      // (_tilePickerHtml → mapLeaflet.tileOptions), so a new tile shows up here
      // without touching this file; '' when nothing is configured.
      + _tilePickerHtml()

      // Types pill + popover (waypoint-type map filter — replaces the old
      // Overpass POI overlays; user request)
      // Activity pill + popover (header toolbar, user request): what the
      // user is doing — the route's persistent identity + pace. Drives the
      // Calculate-time route-profile default (walking-family → on foot,
      // cycling → cycle). Transport-only modes (car/bus) are chosen at
      // Calculate time, so they never clutter the header.
      // A VIEWER gets the activity as a LABEL, not a control (user report: the
      // pill "is not tappable but … looks like you can click on it"): switching
      // the activity is an EDITING action (it sets the route's profile), so the
      // popover, the aria-haspopup/expanded pair and the ▾ come off together in
      // read-only mode. What is left still tells the user what the route is FOR.
      //
      // The ACTIVITIES-CUSTOMIZATION plugin owns the pill outright: with it off
      // the whole control (wrap, label and popover) is withheld from the markup
      // — the same way a bare viewer withholds it — so nothing has to unpick a
      // rendered pill, and the wiring below stays null-safe. The route's
      // activity itself is untouched: `_effectiveActivity()` still derives the
      // profile from the transport mode, and a route handed in with an explicit
      // activity keeps it (the plugin gates the CHOICE, not the route's data).
      + ((viewerNoRoute || !_activitiesPluginOn()) ? '' :
        '<div class="pp-relative" id="mp-activity-wrap">'
      + (_readOnlyMode
        ? '<span class="mp-pill mp-pill--static" id="mp-activity-pill" title="' + _escM(_t('panel.map.activityLabel', 'Activity')) + '">'
          + '<span class="mp-pill-ico" aria-hidden="true">' + _activityPillIco() + '</span>'
          + '<span id="mp-activity-pill-label">' + _escM(_activityPillLabel()) + '</span></span>'
        : '<button type="button" class="mp-pill" id="mp-activity-pill" aria-haspopup="true" aria-expanded="false" title="' + _escM(_t('panel.map.activityLabel', 'Activity')) + '" aria-label="' + _escM(_t('panel.map.activityLabel', 'Activity')) + '">'
          + '<span class="mp-pill-ico" aria-hidden="true">' + _activityPillIco() + '</span>'
          + '<span id="mp-activity-pill-label">' + _escM(_activityPillLabel()) + '</span> ▾'
          + '</button>'
          + '<div class="mp-transport-popover" id="mp-activity-popover" role="menu" hidden>'
          + '<div class="mp-transport-popover-label" data-i18n="panel.map.activityLabel">Activity</div>'
          + _activityOptionsHtml()
          + '</div>')
      + '</div>')

      // More (⋮) popover — every item in it belongs to a ROUTE (Export,
      // Download map, Plan a trip, open the ends elsewhere), so a viewer
      // without one is not offered the menu (user request). Withheld in the
      // MARKUP: _wireMorePopover / _bindPopover are null-safe, so nothing else
      // has to care.
      + (viewerNoRoute ? '' :
        '<div class="pp-relative" id="mp-more-wrap">'
      + '<button type="button" class="mp-more-btn" id="mp-more-btn" aria-haspopup="true" aria-expanded="false" aria-label="' + _escM(_t('panel.map.moreOptions', 'More options')) + '">⋮</button>'
      + '<div class="mp-popover right" id="mp-more-popover" role="menu" hidden>'
      + '<div class="mp-popover-label">Route</div>'
      // Import REPLACES the drawn route — its own confirm dialog says as much
      // ("Importing a file replaces your current route and its waypoints") — so
      // it is an EDITING entry and a viewer never gets one. It is not merely
      // unwanted: the importer's confirm handler assigns _panelState.waypoints
      // outright, so a viewer that could reach it would overwrite the trip
      // route it was handed.
      + (_readOnlyMode ? '' : '<div class="mp-popover-item" data-action="import-route" role="menuitem" tabindex="0" hidden><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('upload','') + '</span><span data-i18n="panel.map.importRoute">Import route</span></div>')
      + '<div class="mp-popover-item" data-action="export-route" role="menuitem" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('download','') + '</span><span data-i18n="panel.map.exportGpx">Export route</span></div>'
      // Offline map: same warm/check/clear path as Saved Routes, scoped to the
      // route being edited here. Label flips to "💾 Cached (click to delete)"
      // when the waypoint bbox is already in the REAL SW tile cache (refreshed
      // async every render). The shared OfflineMapAction controller paints the
      // label AND the area's cost ([data-cache-hint]) — the popover is only
      // 180px wide, so the price rides its own sub-line (see MapPanel.css).
      // Offline download-map item intentionally hidden per UI request.
      // The GPS breadcrumb recorder is an EDITING/tooling surface, so it stays
      // out of a viewer's menu — as does everything above it that writes
      // (Import, Download map); what a viewer keeps is Export and the
      // open-elsewhere links, which read.
      // ONE entry for every free set we import from OpenStreetMap (water,
      // shelters, food, summits/viewpoints, trailheads), for EVERY user: the
      // five separate rows that only a developer could see were a settings
      // screen pretending to be a map menu (user request 2026-12-08). The
      // dialog behind this lists the sets, imports them one at a time and
      // reports what it found, in place.
      + (_readOnlyMode ? ''
        : '<div class="mp-popover-item" data-action="import-public-pois" id="mp-more-import-public-pois" role="menuitem" tabindex="0">'
          + '<span class="mp-item-ico" aria-hidden="true">' + _mpSvg('pin','') + '</span>'
          + '<span data-i18n="panel.map.publicPois">Public POIs</span></div>')
      + ((isDevUser && !_readOnlyMode)
        ? '<div class="mp-popover-separator" role="separator"></div><div class="mp-popover-label">Developer</div>'
          + '<div class="mp-popover-item" data-action="gps-trail" id="mp-more-trail" role="menuitemcheckbox" aria-checked="false" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('trail','') + '</span><span data-i18n="panel.map.gpsTrail">GPS trail</span><span class="mp-dev-badge" data-i18n="preferences.developer.devBadge">DEV</span></div>'
          + '<div class="mp-popover-item" data-action="gps-trail-clear" id="mp-more-trail-clear" role="menuitem" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('broom','') + '</span><span data-i18n="panel.map.gpsTrailClear">Clear trail</span><span class="mp-dev-badge" data-i18n="preferences.developer.devBadge">DEV</span></div>'
          + '<div class="mp-popover-item" data-action="export-trail" id="mp-more-trail-export" role="menuitem" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('trail','') + '</span><span data-i18n="panel.map.gpsTrailExport">Export trail</span><span class="mp-dev-badge" data-i18n="preferences.developer.devBadge">DEV</span></div>'
          // The OSM POI imports moved OUT of this developer block: they now live
          // behind More → Public POIs, for every user (see the item above).
        : '')
      // A viewer has no pinned Create/Save CTA (see .mp-actions-pin). Map view
      // is view-only, so it does not offer a plan-trip handoff either.
      // Divider between the route-owning actions and the "open elsewhere"
      // links (map sidebar v2 mockup). The rule went away when the standalone
      // Export button moved into this menu, which left the items reading as
      // one flat list.
      + '<div class="mp-popover-separator" role="separator"></div>'
      // ONE entry for the map's own overlays (user request 2026-12-08): six
      // toggle rows plus the join's colour/weight fields were a settings page
      // living inside a menu. The dialog behind this toggles them, each with
      // its icon and tint, and applies the change on the spot.
      + '<div class="mp-popover-item" data-action="map-layers" id="mp-more-map-layers" role="menuitem" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('route','') + '</span><span data-i18n="panel.map.mapLayers">Map layers</span></div>'
      // The waypoint line's colour and thickness are NOT in the menu any more
      // (user request 2026-12-08): the join keeps its royal blue and its
      // weight, both still read from `td_map_join_color` / `td_map_join_weight`
      // so an existing preference survives — there is simply no field to
      // fiddle with in a menu that is about the map's content.
      + '<div class="mp-popover-separator" role="separator"></div>'
      + '<div class="mp-popover-label" data-i18n="panel.map.openIn">Open in</div>'
      + '<div class="mp-popover-item" data-action="google-maps" role="menuitem" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('external','') + '</span><span data-i18n="panel.map.googleMaps">Google Maps</span></div>'
      + '<div class="mp-popover-item" data-action="openstreetmap" role="menuitem" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' + _mpSvg('external','') + '</span><span data-i18n="panel.map.openstreetmap">OpenStreetMap</span></div>'
      + '</div></div>')

      + '</div>' // .mp-header-toolbar
      + '</div>'; // .mp-header

    // Body (map column + sidebar). The collapsed state is emitted here so the
    // FIRST paint already matches the stored preference — the toggle's own
    // handler flips the class in place afterwards.
    h += '<div class="mp-body td-side-drawer-layout td-side-drawer-layout--right '
      + (_sidebarCollapsed ? 'td-side-drawer-layout--collapsed mp-body--collapsed' : 'td-side-drawer-layout--open') + '">'

      // Map column — flex-direction: column so the map fills the top and
      // the details panel hugs the bottom of the map area.
      + '<div class="mp-map-col td-side-drawer-main">'

      // Map area
      // The accessible name tracks the mode: a read-only drill-in and an
      // editable route map are different surfaces, and labelling the editable
      // one "Read-only map" described the wrong thing to screen readers.
      + '<div class="mp-map' + (_readOnlyMode ? ' map-readonly' : '') + '" id="map-inline-container" aria-label="'
      + _escM(_readOnlyMode ? _t('panel.map.ariaReadOnly', 'Read-only map')
        : _t('panel.map.ariaInteractive', 'Interactive route map')) + '">'
      + '<div class="mp-map-lifecycle" data-map-lifecycle role="status" aria-live="polite">' + _t('panel.map.mapPreparing', 'Preparing map…') + '</div>'
      + '<div class="mp-map-connectivity" data-map-connectivity role="status" aria-live="polite" hidden></div>'
      + '</div>'

      // Details panel — at the bottom of the map area (inside .mp-map-col).
      // The strip itself comes from the SHARED component (js/route-details.mjs):
      // the same markup is what any other surface mounts, so the two can never
      // drift. This panel only contributes its title state; the cells and the
      // profile are painted afterwards through the component's handle.
      + _rdBuildHtml({
        ids: _rdIds,
        collapsed: true,
        titleField: {
          value: _routeTitle || _editRouteName || _geocodedName || _routeDefaultTitle(),
          placeholder: _t('panel.map.routeTitlePlaceholder', 'Route title…'),
          label: _t('panel.map.titleLabel', 'Title')
        },
        t: _t,
        esc: _escM
      })
      // Close the LEFT grid column. Without this the map column swallows the
      // sidebar, which then stacks under the Details panel and leaves the grid's
      // second column empty (the sidebar IS a direct .mp-body child in the
      // design; .mp-body's grid only keeps it right-hand if the map column is
      // actually closed).
      + '</div>' // .mp-map-col

      // Sidebar
      + '<div class="mp-sidebar td-side-drawer' + (_sidebarCollapsed ? ' td-side-drawer--collapsed' : '') + '" id="mp-sidebar">'
      // Canonical SideDrawer top row: title + collapse action. The existing
      // grip id/attributes stay so the map's DOM-only state applier keeps
      // working without rebuilding Leaflet.
      + '<div class="td-side-drawer__top mp-sidebar-top">'
      + '<div class="td-side-drawer__title-wrap"><span class="td-side-drawer__title">' + _escM(_t('panel.map.sidebarTitle', 'Map')) + '</span></div>'
      + '<div class="td-side-drawer__actions">'
      // Collapse grip (user request): a slim VERTICAL bar on the sidebar's inner
      // edge, in the same control family as the Saved Routes rail grip
      // (.sr-sidebar-toggle) so a collapsing column looks the same wherever the
      // user meets one. It is taller than any header row, so the affordance
      // reads from anywhere in the column instead of hiding in one small
      // chevron, and it fills the 44px rail it creates (a collapsed column whose
      // only control is a 28px dot was the complaint). The `›` / `‹` glyph is
      // drawn in CSS ::before, so the button carries no text: its accessible
      // name is the aria-label below, which the panel swaps with the state.
      + '<button type="button" class="mp-sidebar-grip td-side-drawer__toggle" id="mp-sidebar-toggle" aria-expanded="' + (_sidebarCollapsed ? 'false' : 'true') + '" aria-controls="mp-sidebar-content" aria-label="'
      + _escM(_sidebarCollapsed ? _t('panel.map.expandSidebar', 'Expand sidebar') : _t('panel.map.collapseSidebar', 'Collapse sidebar')) + '" title="'
      + _escM(_sidebarCollapsed ? _t('panel.map.expandSidebar', 'Expand sidebar') : _t('panel.map.collapseSidebar', 'Collapse sidebar')) + '"'
      + ' data-td-side-drawer="' + (_sidebarCollapsed ? 'expand' : 'collapse') + '"></button>'
      + '</div>'
      + '</div>'
      + '<div class="mp-sidebar-content td-side-drawer__body" id="mp-sidebar-content">'

      // ── Normal view (search + the two list tabs) ──
      // Wrapped so the calculated-route PAGE can replace it wholesale: the page
      // is a sibling of this wrapper, not a section inside it.
      + '<div class="mp-sidebar-normal" id="mp-sidebar-normal">'

      // Search
      + '<div class="mp-search-wrap">'
      + '<span class="search-ico" aria-hidden="true">' + _mpSvg('search','🔍') + '</span>'
      + '<input type="text" id="mp-search" data-i18n-placeholder="panel.map.searchPlaceholder" placeholder="Search location or coordinates…">'
      + '<button type="button" class="mp-search-go" id="mp-search-go" title="' + _escM(_t('panel.map.searchGoTitle', 'Search (Enter)')) + '" aria-label="' + _escM(_t('panel.map.searchAria', 'Search')) + '"><span aria-hidden="true">' + _mpSvg('search','🔍') + '</span><span class="sr-only">' + _escM(_t('panel.map.searchAria', 'Search')) + '</span></button>'
      + '</div>'

      // Sidebar lists — TWO TABS (user request): route stops and points of
      // interest are peers, not a stack. Each tab owns its list, its count
      // badge and its add button, and the POI list no longer pushes the stop
      // list down the column (or the reverse) in a ~299px rail.
      //
      // The per-list collapse headers retired with the tabs: a tab already
      // shows and hides its list, so keeping a second, independently
      // collapsible header row for the same list was duplicate chrome — the
      // count chip it held now lives in the tab, where it doubles as the
      // "there is something in the other tab" affordance.
      // The strip renders only when there are TWO lists to switch between
      // (showStopsTab above): a viewer whose mount carries no route has no
      // Stops tab (user request: "if route is not loaded we do not show
      // Stops"), and a lone tab is chrome that says nothing — so the POIs panel
      // below drops its tab semantics and stands on its own.
      + (showStopsTab
        ? '<div class="mp-tabs" role="tablist" aria-label="' + _escM(_t('panel.map.sidebarTabs', 'Map lists')) + '">'
          // SHORT tab labels on purpose: half a ~299px strip is ~143px, and the
          // full names ("Points of interest") truncated to nothing there. The tab's
          // accessible name is the icon (aria-hidden) + this label + the count, so
          // a screen reader still hears "Stops 3" / "POIs 0".
          + _sidebarTabHtml('stops', _mpSvg('pin','📍'), 'panel.map.tabStops', 'Stops', 'mp-tab-count is-routing', 'mp-route-stops-count', activeTab === 'stops')
          + _sidebarTabHtml('pois', _mpSvg('route','🏕️'), 'panel.map.tabPois', 'POIs', 'mp-tab-count is-poi', 'mp-pois-count', activeTab === 'pois')
          + '</div>'
        : '')

      // Panel 1 — route stops
      + (showStopsTab ? '<div class="mp-tabpanel" id="mp-tabpanel-stops" role="tabpanel" aria-labelledby="mp-tab-stops"'
      + (activeTab === 'stops' ? '' : ' hidden') + '>'
      + '<div class="mp-route-stops" id="mp-route-stops"></div>'
      // A route whose every point is a TAGGED PLACE (water, camp, a custom type)
      // has no routing stops at all — _isRoutingWaypoint files them all under the
      // POIs tab — so this tab renders an empty list with nothing on screen
      // saying why. That is harmless while the places are on the map (their rows
      // are one tab away) and a dead end once the markers are switched off,
      // because then the POIs tab hides its rows too (user report). This note
      // stands where the list would, names the switch and carries the SAME way
      // back the POIs tab's explainer does. A SIBLING of #mp-route-stops (which
      // _renderWaypointList rewrites wholesale) so no list render can drop it;
      // _syncStopsPlacesNote shows it from the same two facts the list uses.
      + '<div class="mp-poi-hidden-note" id="mp-stops-places-note" hidden>'
      + '<span class="mp-poi-hidden-ico" aria-hidden="true">' + ICO_EYE_OFF + '</span>'
      + '<div class="mp-poi-hidden-title" data-i18n="panel.map.poisHiddenTitle">Map markers are off</div>'
      + '<div class="mp-poi-hidden-desc" data-i18n="panel.map.stopsPlacesHiddenDesc">Every point on this route is a saved place, so the stops list is empty while your places are hidden.</div>'
      + '<button type="button" class="mp-poi-hidden-show" id="mp-stops-places-show" data-i18n="panel.map.poisHiddenShow">Show my places</button>'
      + '</div>'
      // Announced like the POIs tab's note: a screen-reader user meets the same
      // empty list, and the button inside it is only found by exploring.
      + '<span class="sr-only" id="mp-stops-places-status" role="status" aria-live="polite"></span>'
      // Reorder feedback for assistive tech: the drag is invisible to a screen
      // reader, so every committed move is announced here (the focused handle
      // also moves to the stop's new row, so the next ↑/↓ continues from there).
      + '<span class="sr-only" id="mp-stops-status" role="status" aria-live="polite"></span>'
      // Reorder hint — shown only when there is an INTERMEDIATE stop to move
      // (a 2-stop route has nothing between its terminals).
      // _renderWaypointList toggles it.
      + '<div class="mp-list-hint" id="mp-route-stops-hint" data-i18n="panel.map.tapToReorder" hidden>drag to reorder</div>'
      // Neither list button is clickable until a map tap has selected a point
      // (user request) — the ARMED state is the only state in which they do
      // something, so they open disabled and _updateAddWpBtn owns both states.
      // A disabled button swallows its own clicks, so each one is wrapped in the
      // container that ANSWERS a click while idle — the hint the old
      // click-to-toast path delivered, without ever making the button live.
      // The ADD button is an editing affordance, so a viewer does not get one
      // (user request: "hide the ADD POI or ADD WAYPOINT") — the tab still
      // LISTS the route's stops, it just cannot grow them.
      + (_readOnlyMode ? '' :
        '<div class="mp-add-wrap" id="mp-add-route-stop-wrap">'
      + '<button type="button" class="mp-add-btn" id="mp-add-route-stop-btn" disabled aria-disabled="true" title="' + _escM(_t('panel.map.addWaypointClickFirst', 'Select a point on the map to add it')) + '">'
      + _addBtnIdleHtml('panel.map.addRouteStop', 'Add route stop')
      // The reason it cannot be clicked, IN SIGHT and INSIDE the button it
      // belongs to (user request 2026-12-05: "combine both"): a hover title and
      // a toast both need the user to already suspect something, and a second
      // line under the button read as one more control. Empty on purpose —
      // _syncAddIdleWrap writes the copy, so the face, the accessible name and
      // the toast can never disagree.
      + '<span class="mp-add-hint" id="mp-add-route-stop-hint" hidden></span>'
      + '</button>'
      + '</div>')
      + '</div>' : '')

      // Panel 2 — points of interest
      + '<div class="mp-tabpanel" id="mp-tabpanel-pois"'
      + (showStopsTab
        ? ' role="tabpanel" aria-labelledby="mp-tab-pois"'
        : ' role="region" aria-label="' + _escM(_t('panel.map.tabPois', 'POIs')) + '"')
      + (activeTab === 'pois' ? '' : ' hidden') + '>'
      // Name search (user request): narrows the POI rows AND the POI pins as
      // you type. It is scoped to this TAB on purpose — it filters the POI
      // list's two lifetimes (the saved library + the route's tagged stops),
      // and the geocode box above is a different job entirely (find a place to
      // fly to), so the two never share a field or a state.
      //
      // A read-only mount renders no box: its POI list is the handful of points
      // that mount was handed (and, for a route, its tagged stops), so there is
      // nothing to narrow — and the box's live region + type-chip machinery is
      // editor-scoped. _renderReadOnlyPois fills the list itself.
      + (_readOnlyMode ? '' :
        '<div class="mp-poi-search">'
      + '<span class="mp-poi-search-ico" aria-hidden="true">' + ICO_SEARCH + '</span>'
      + '<input type="search" id="mp-poi-search" class="mp-poi-search-input" autocomplete="off" autocorrect="off" spellcheck="false"'
      + ' aria-label="' + _escM(_t('panel.map.poiSearchAria', 'Search points of interest by name')) + '"'
      + ' aria-controls="mp-poi-list"'
      + ' data-i18n-placeholder="panel.map.poiSearchPlaceholder" placeholder="Search POIs by name…">'
      + '<button type="button" class="mp-poi-search-clear" id="mp-poi-search-clear" hidden'
      + ' aria-label="' + _escM(_t('panel.map.poiSearchClear', 'Clear the POI search')) + '"'
      + ' title="' + _escM(_t('panel.map.poiSearchClear', 'Clear the POI search')) + '">' + ICO_CLEAR + '</button>'
      + '</div>'
        // The result count is announced, not just drawn: the badge in the tab and
        // the rows are visual, so a screen-reader user gets the same answer here.
        + '<span class="sr-only" id="mp-poi-search-status" role="status" aria-live="polite"></span>')
      // Map-markers toggle is rendered hidden in the POIs tab (visibility is
      // controlled elsewhere); keep the element for existing state wiring/tests.
      + '<div class="mp-toggle-row" hidden>'
      + '<button type="button" class="mp-toggle-pois' + (_poisVisible ? ' on' : '') + '" id="mp-toggle-pois" role="switch" aria-checked="' + String(_poisVisible) + '" aria-pressed="' + String(_poisVisible) + '">'
      + '<span class="mp-toggle-row-label" data-i18n="panel.map.showPoisInMap">' + _escM(_t('panel.map.showPoisInMap', 'Show POIs in map')) + '</span>'
      + '<span class="mp-toggle-state" data-poi-toggle-state data-i18n="' + (_poisVisible ? 'panel.map.showing' : 'panel.map.hidden') + '">' + _escM(_poisVisible ? _t('panel.map.showing', 'Showing') : _t('panel.map.hidden', 'Hidden')) + '</span>'
      + '</button>'
      + '</div>'
      // Per-type marker filter: the chips are built from the types actually on
      // the map (_renderPoiTypeFilters) and hide those markers only — the rows
      // stay listed, so a filtered place is still reachable for editing. They
      // keep reporting the WHOLE inventory while a name query is active (see
      // _renderPoiTypeFilters): a chip is a type control, and pruning it with
      // the search would silently drop the user's type filter on the next edit.
      + '<div class="mp-poi-near" id="mp-poi-near" hidden></div>'
      + '<div class="mp-poi-filters" id="mp-poi-filters" role="group" aria-label="' + _escM(_t('panel.map.filterTypes', 'Filter markers by type')) + '" hidden></div>'
      + '<div class="mp-poi-list" id="mp-poi-list"></div>'
      // The switch is a REMEMBERED device preference (user request), so a mount
      // can open with the markers already off — and then this tab is empty with
      // nothing on screen connecting that emptiness to a control the user
      // pressed days ago. This note takes the place of the list it hides and
      // names the switch that did it, with its own way back. A SIBLING of
      // #mp-poi-list (which _renderWaypointList rewrites wholesale) so no list
      // render can drop it, and _setPoisVisible — the one applier — owns its
      // visibility, like the search box and the type chips beside it.
      + '<div class="mp-poi-hidden-note" id="mp-poi-hidden-note" hidden>'
      + '<span class="mp-poi-hidden-ico" aria-hidden="true">' + ICO_EYE_OFF + '</span>'
      + '<div class="mp-poi-hidden-title" data-i18n="panel.map.poisHiddenTitle">Map markers are off</div>'
      + '<div class="mp-poi-hidden-desc" data-i18n="panel.map.poisHiddenDesc">You hid your places on an earlier visit — the Map markers switch is remembered on this device, so they stay off the map and out of this list. Turn it back on to see them again.</div>'
      + '<button type="button" class="mp-poi-hidden-show" id="mp-poi-hidden-show" data-i18n="panel.map.poisHiddenShow">Show my places</button>'
      + '</div>'
      // The note is announced as well as drawn: a screen-reader user meets the
      // same empty area, and the button inside it is only found by exploring.
      + '<span class="sr-only" id="mp-poi-hidden-status" role="status" aria-live="polite"></span>'
      + (_readOnlyMode ? '' :
        '<div class="mp-add-wrap" id="mp-add-poi-wrap">'
      + '<button type="button" class="mp-add-btn poi-add" id="mp-add-poi-btn" disabled aria-disabled="true" title="' + _escM(_t('panel.map.addWaypointClickFirst', 'Select a point on the map to add it')) + '">'
      + _addBtnIdleHtml('panel.map.addPoi', 'Add POI')
      + '<span class="mp-add-hint" id="mp-add-poi-hint" hidden></span>'
      + '</button>'
      + '</div>')
      + '</div>'

      + '</div>' // .mp-sidebar-normal

      // ── Calculated-route page — full height, replaces the normal view ──
      // Back arrow returns to the sidebar; the destructive Clear route lives
      // HERE (user request) so removing the route is a deliberate act from the
      // page that shows what is being removed, rather than a stray icon next to
      // the list. Both the sidebar footer and the normal view step aside while
      // this page is open — it owns the whole column.
      + '<div class="mp-route-page" id="mp-route-details-page" role="region" aria-labelledby="mp-route-page-title" hidden>'
      + '<div class="mp-route-page-head">'
      + '<button type="button" class="panel-icon-btn-sm mp-route-page-back" id="mp-route-details-back" aria-label="' + _escM(_t('panel.map.backToSidebar', 'Back to sidebar')) + '" title="' + _escM(_t('panel.map.backToSidebar', 'Back to sidebar')) + '">←</button>'
      + '<span class="mp-route-page-title" id="mp-route-page-title">'
      + '<span aria-hidden="true">' + _mpSvg('list','📋') + '</span> <span data-i18n="panel.map.routeDetails">Route Details</span>'
      + '<span class="mp-route-details-mode" id="mp-route-details-mode"></span>'
      + '</span>'
      // The page's own control over what the MAP draws (user request): the
      // numbered turn markers come off the route without leaving the step list.
      // It is a real aria-pressed toggle, so its label is constant ("Steps on
      // map") and the press states the new state — while the tooltip names the
      // action the NEXT press performs, so a pointer user reads what happens.
      // It rides the tail of the head row and WRAPS to its own row when the
      // sidebar is too narrow for it next to the title (see .mp-route-page-head),
      // rather than squeezing the page title into an ellipsis.
      + '<button type="button" class="mp-step-toggle' + (_stepMarkersVisible ? ' on' : '') + '" id="mp-step-toggle"'
      + ' aria-pressed="' + String(_stepMarkersVisible) + '"'
      + ' title="' + _escM(_stepMarkersVisible
        ? _t('panel.map.hideStepsOnMap', 'Hide the numbered steps on the map')
        : _t('panel.map.showStepsOnMap', 'Show the numbered steps on the map')) + '">'
      + '<span class="mp-step-toggle-ico" aria-hidden="true">' + _mpSvg('steps','') + '</span>'
      + ' <span data-i18n="panel.map.stepsOnMap">Steps on map</span></button>'
      + '</div>'
      + '<div class="mp-route-page-body" id="mp-route-details-body"></div>'
      // The page's action row. EXPORT is a reader action — a read-only preview
      // can be exported from too — so the row is always rendered; Clear is an
      // EDITING action and stays editable-only (user request: export sits ABOVE
      // the destructive CTA).
      + '<div class="mp-route-page-foot">'
      // Export rides the shared route exporter (window.RouteExporter
      // .exportRouteSheet): the sheet's format lives in that seam, not here, so
      // Saved Routes / Active Trip can write the identical document. Its label
      // sits in its own span because the button also carries an inline SVG — a
      // data-i18n on the button itself would replace the icon with the string.
      + '<button type="button" class="ul-cta mp-export-details-btn" id="mp-export-details-btn">'
      + '<span aria-hidden="true">' + _mpSvg('download','⬇️') + '</span> <span data-i18n="panel.map.exportDetails">Export route details</span></button>'
      + (_readOnlyMode ? '' :
        // The bin is the stroke icon, NOT a character in the dictionary value:
        // a `data-i18n` on the button rewrote its whole content, icon included,
        // which is why this CTA painted an emoji next to SVG neighbours. The
        // key now targets the label span only.
        '<button type="button" class="ul-cta ul-cta--danger" id="mp-clear-route-btn"><span class="mp-cta-ico" aria-hidden="true">' + _mpSvg('trash','') + '</span><span data-i18n="panel.map.clearRoute">Clear route</span></button>')
      + '</div>'
      + '</div>' // .mp-route-page

      + '</div>' // .mp-sidebar-content

      // Sidebar footer — conditional actions
      + '<div class="mp-sidebar-footer" id="mp-sidebar-footer">'
      // "See route details" — the calculated route's ONLY sidebar entry point
      // (user request): the turn-by-turn list lives on its own full-height page
      // below, so the column is not spent on a collapsed block. Hidden until a
      // route with steps actually exists (_renderRouteDetails owns the flag).
      // It sits at the BOTTOM of the column (user request) — the last thing
      // under the scrollable lists, in the footer that the pinned actions
      // already own — so it is always in the same place however long the stop /
      // POI lists grow, instead of scrolling away with them. The footer hides
      // itself on the route page, which takes this link off screen with it.
      + '<button type="button" class="mp-details-link" id="mp-route-details-link" hidden>'
      + '<span class="mp-details-link-ico" aria-hidden="true">' + _mpSvg('list','📋') + '</span>'
      + '<span class="mp-details-link-body">'
      + '<span class="mp-details-link-label" data-i18n="panel.map.routeDetails">Directions</span>'
      // What is behind the link (user request: est. time, distance, steps) — a
      // second line filled by _renderRouteDetailsMeta from the same ORS summary
      // the stats row reads, so the entry point advertises the route the page
      // below actually lists.
      + '<span class="mp-details-link-meta" id="mp-route-details-meta"></span>'
      + '</span>'
      + '<span class="mp-details-link-arrow" aria-hidden="true">→</span>'
      + '</button>'
      // Footer CTAs ride the canonical .ul-cta system (AGENTS §5.1; the note in
      // _buttons.css lists .mp-calc-route-btn as one of the classes it replaced).
      // The mp-* classes are now only hooks + layout: they must not re-declare
      // the canonical font, colour, border or radius. Clear route uses the
      // canonical destructive modifier instead of the inline red gradient it
      // used to carry.
      // "Get directions" is a TOOL, not the commit action, and it must not read
      // as a variant of the Save/Update CTA it sits above (user request): it
      // owns a row of its own, an OUTLINED treatment instead of the commit's
      // filled pill, and a caption stating that calculating saves nothing. The panel
      // class keeps the state hook (mp-cta-primary:disabled); the look is the
      // new modifier's, so the CTA class stays rule-free.
      // Calculate + the Create/Save pin are the route's EDITING ends, so a
      // viewer gets neither (user request: "hide 🚀 Create Trip from Route").
      // The route it was handed is already drawn and already calculated; the
      // sidebar it still gets (route mode) is there to READ the stops. A viewer
      // that wants to act on the route uses the More menu's Plan a trip item.
      + (_readOnlyMode ? '' :
        '<div class="mp-calc-wrap" id="mp-calc-route-wrap"' + (_hasCalculatedRoute() ? ' hidden' : '') + '>'
      + '<button type="button" class="ul-cta ul-cta--primary mp-cta-primary mp-calc-route-cta" id="mp-calc-route-footer-btn"' + (_hasCalculatedRoute() ? ' hidden' : '') + '><span class="mp-cta-ico" aria-hidden="true">' + _mpSvg('compass','') + '</span><span data-i18n="panel.map.calcRoute">Get directions</span></button>'
      + '<p class="mp-calc-hint" id="mp-calc-route-hint" data-i18n="panel.map.calcRouteHint">Builds the route line &amp; steps from your stops. Saving is a separate step.</p>'
      + '</div>'
      // Clear route moved onto the details page (see .mp-route-page above).
      + '<div class="mp-actions-pin" id="mp-actions-pin">'
      + '<button type="button" class="ul-cta ul-cta--primary mp-btn-primary' + ((_newRouteMode || _editRouteId) ? ' mp-btn-primary--tall' : '') + '" id="mp-create-trip-btn">'
      + '<span class="mp-cta-ico" aria-hidden="true">' + _mpSvg(_editRouteId || _newRouteMode ? 'save' : 'rocket', '') + '</span>'
      // The key is on the label span, so the icon survives every render and the
      // locale walk cannot replace the button's whole content with text.
      + '<span data-i18n="' + (_editRouteId ? 'panel.map.updateRoute' : (_newRouteMode ? 'panel.map.saveRoute' : 'panel.map.createTrip')) + '">'
      + _escM(_editRouteId ? 'Update Route' : (_newRouteMode ? 'Save Route' : 'Create Trip from Route')) + '</span></button>'
      + (_editRouteId ? '<button type="button" class="ul-cta ul-cta--success" id="mp-save-plan-btn"><span class="mp-cta-ico" aria-hidden="true">' + _mpSvg('route','') + '</span><span data-i18n="panel.map.updatePlanTrip">Update &amp; plan trip</span></button>' : '')
      + '</div>')
      + '</div>'

      + '</div>' // .mp-sidebar

      + '</div>'; // .mp-body

    h += '</div>'; // .mp-body-root flex wrapper
    return h;
  }

  // ── Render sidebar waypoint lists ──
  // Splits waypoints into route stops (routing) and POIs (non-routing) and
  // renders each into its own collapsible section.
  // ── Stop reordering ────────────────────────────────────────────────

  /** Array indices of the ROUTING waypoints, in current order. */
  function _routingSlots(wps) {
    var out = [];
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i])) out.push(i);
    }
    return out;
  }

  /** Announce a committed move in the sidebar's live region (screen readers
   *  cannot see a drag, and the row's own position text is visual only). */
  function _announceStopMove(name, pos, total) {
    var el = _slotEl ? _slotEl.querySelector('#mp-stops-status') : null;
    if (!el) return;
    el.textContent = _t('panel.map.stopMoved', '{name} moved to position {n} of {total}')
      .replace('{name}', String(name == null ? '' : name))
      .replace('{n}', String(pos))
      .replace('{total}', String(total));
  }

  /**
   * Commit a new ROUTING order. `idxOrder` carries the OLD array indices in the
   * new order (one entry per routing slot), so POIs keep their array positions —
   * the stops list never showed them, and moving a POI would be a silent edit
   * the user never asked for. `focusIdx` is the moved stop's NEW array index:
   * its handle takes focus back after the re-render, so a keyboard reorder can
   * continue with another ↑ / ↓ instead of dropping focus to the document.
   */
  function _applyStopOrder(idxOrder, focusIdx) {
    var wps = _panelState.waypoints;
    var slots = _routingSlots(wps);
    if (!idxOrder || idxOrder.length !== slots.length) return false;
    var seen = {};
    for (var k = 0; k < idxOrder.length; k++) {
      var old = idxOrder[k];
      if (typeof old !== 'number' || !wps[old] || seen[old]) return false;
      seen[old] = true;
    }
    var next = wps.slice();
    for (var s = 0; s < slots.length; s++) next[slots[s]] = wps[idxOrder[s]];
    _panelState.waypoints = next;
    // A move can change which stop is first or last in the routing subset.
    _syncRouteRoles();
    if (_slotEl) {
      _renderWaypointList();
      _updateStats();
    }
    // The route's geometry follows the waypoint order, so the drawn route is
    // stale now — recalculate quietly, exactly like every other waypoint edit.
    _scheduleAutoRoute();
    if (_slotEl && typeof focusIdx === 'number' && focusIdx >= 0) {
      var row = _slotEl.querySelector('#mp-route-stops .mp-stop[data-wp-idx="' + focusIdx + '"]');
      var handle = row ? row.querySelector('.mp-stop-bar--handle') : null;
      if (handle && typeof handle.focus === 'function') handle.focus();
    }
    return true;
  }

  /**
   * Move a routing stop. Both arguments are ARRAY indices: the waypoint at
   * `fromIdx` lands in the slot `toIdx` names, and everything between shifts.
   * The terminals (origin / destination) are defined by position, so a move is
   * refused when either end is one. ONE commit path for every caller — the drag
   * and the keyboard both land here.
   */
  function _reorderStop(fromIdx, toIdx) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    var wps = _panelState.waypoints;
    if (!Array.isArray(wps) || wps.length < 3) return false;
    var slots = _routingSlots(wps);
    var order = slots.slice();
    var from = order.indexOf(fromIdx);
    var to = order.indexOf(toIdx);
    // index 0 is the origin, the last slot the destination.
    if (from <= 0 || to <= 0) return false;
    if (from >= order.length - 1 || to >= order.length - 1) return false;
    if (from === to) return false;
    var moved = order.splice(from, 1)[0];
    order.splice(to, 0, moved);
    var pos = order.indexOf(fromIdx);
    var movedWp = wps[fromIdx];
    var ok = _applyStopOrder(order, slots[pos]);
    if (ok) {
      _announceStopMove((movedWp && movedWp.name) || ('Waypoint ' + (slots[pos] + 1)), pos + 1, order.length);
    }
    return ok;
  }

  /** Document listeners for an in-flight drag (removed on drop AND on unmount,
   *  so a drag that outlives the panel cannot leave handlers behind). */
  function _stopDragHandlers() {
    return {
      move: function (e) {
        // A grab turns into a drag only past the threshold (see above).
        if (_stopDragPending && !_stopDragEl) {
          var dy = Math.abs((typeof e.clientY === 'number' ? e.clientY : 0) - _stopDragPending.y);
          if (dy < STOP_DRAG_THRESHOLD_PX) return;
          _latchStopDrag();
        }
        if (!_stopDragEl) return;
        var list = _stopDragEl.parentNode;
        if (!list) return;
        var rows = list.querySelectorAll('.mp-stop');
        var target = null;
        for (var i = 0; i < rows.length; i++) {
          if (rows[i] === _stopDragEl) continue;
          var b = rows[i].getBoundingClientRect ? rows[i].getBoundingClientRect() : null;
          if (!b) continue;
          if (e.clientY < b.top + b.height / 2) { target = rows[i]; break; }
        }
        if (target) {
          // Above the origin: the best reachable slot is right AFTER it — the
          // origin is the route's first stop and never moves.
          if (target.classList && target.classList.contains('is-origin')) {
            if (_stopDragEl.previousSibling !== target) {
              list.insertBefore(_stopDragEl, target.nextSibling);
              _stopDragMoved = true;
            }
          } else if (_stopDragEl.nextSibling !== target) {
            list.insertBefore(_stopDragEl, target);
            _stopDragMoved = true;
          }
          return;
        }
        // Past the last row's midpoint: the row belongs immediately before the
        // destination (which is always the last routing row).
        var last = rows.length ? rows[rows.length - 1] : null;
        if (last && last !== _stopDragEl && last.classList && last.classList.contains('is-dest')
          && _stopDragEl.nextSibling !== last) {
          list.insertBefore(_stopDragEl, last);
          _stopDragMoved = true;
        }
      },
      up: function () {
        var el = _stopDragEl;
        var moved = _stopDragMoved;
        _stopStopDrag();
        if (!el || !moved) return;
        var list = el.parentNode;
        if (!list) return;
        var rows = list.querySelectorAll('.mp-stop');
        var order = [];
        for (var i = 0; i < rows.length; i++) order.push(parseInt(rows[i].getAttribute('data-wp-idx'), 10));
        var movedOldIdx = parseInt(el.getAttribute('data-wp-idx'), 10);
        var slots = _routingSlots(_panelState.waypoints);
        var pos = order.indexOf(movedOldIdx);
        if (pos < 0) return;
        var wp = _panelState.waypoints[movedOldIdx];
        if (_applyStopOrder(order, slots[pos])) {
          _announceStopMove((wp && wp.name) || ('Waypoint ' + (slots[pos] + 1)), pos + 1, order.length);
        }
      }
    };
  }

  /** Promote a pending grab into a real drag (the row lifts and follows the
   *  pointer). Called from the first pointermove past the threshold. */
  function _latchStopDrag() {
    var pending = _stopDragPending;
    if (!pending) return;
    _stopDragPending = null;
    _stopDragEl = pending.row;
    _stopDragMoved = false;
    if (_stopDragEl.classList) _stopDragEl.classList.add('mp-stop--dragging');
  }

  /** Begin a grab on `row`. The pointerdown itself changes nothing visible —
   *  even the row's own click stays intact — until the pointer moves. */
  function _startStopDrag(e, row) {
    if (!row || _stopDragEl || _stopDragPending) return;
    if (e.button != null && e.button !== 0) return;   // primary button / single touch
    if (_readOnlyMode || _panelState.view === 'condensed') return;
    // Only an INTERMEDIATE row can move — the terminals are position-defined and
    // carry no handle, so this is also what makes a whole-row grab safe.
    if (!row.querySelector || !row.querySelector('.mp-stop-bar--handle')) return;
    _stopDragPending = { row: row, y: typeof e.clientY === 'number' ? e.clientY : 0 };
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    _stopDragDoc = _stopDragHandlers();
    document.addEventListener('pointermove', _stopDragDoc.move);
    document.addEventListener('pointerup', _stopDragDoc.up);
    document.addEventListener('pointercancel', _stopDragDoc.up);
    // Cancels text selection / the native drag, and NOT the activation: click and
    // dblclick are not compatibility mouse events, so the row still flies the map
    // on a tap and the name still opens its rename on a double-click.
    if (e.preventDefault) e.preventDefault();
  }

  function _stopStopDrag() {
    if (_stopDragEl && _stopDragEl.classList) _stopDragEl.classList.remove('mp-stop--dragging');
    _stopDragEl = null;
    _stopDragMoved = false;
    _stopDragPending = null;
    if (_stopDragDoc && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('pointermove', _stopDragDoc.move);
      document.removeEventListener('pointerup', _stopDragDoc.up);
      document.removeEventListener('pointercancel', _stopDragDoc.up);
    }
    _stopDragDoc = null;
  }

  /** ↑ / ↓ on a focused handle moves that stop one position (the accessible
   *  path for the same reorder a drag performs). */
  function _onStopHandleKeydown(e, row) {
    var delta = e.key === 'ArrowUp' ? -1 : (e.key === 'ArrowDown' ? 1 : 0);
    if (!delta) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    var idx = parseInt(row.getAttribute('data-wp-idx'), 10);
    var slots = _routingSlots(_panelState.waypoints);
    var pos = slots.indexOf(idx);
    if (pos <= 0 || pos >= slots.length - 1) return;
    var target = slots[pos + delta];
    if (typeof target !== 'number') return;
    _reorderStop(idx, target);
  }

  /* ── Global POI library (the user's own places, independent of the route) ──
     A POI is a place the user curated on the map (camp, water, summit…). It
     belongs to the ACCOUNT: it is drawn on every route — including a brand-new
     one — and discarding the route must never take it with it, which is why it
     lives in the store and not in `_panelState.waypoints`.

     The POIs tab therefore lists TWO things: the global library (durable) and
     route stops the user tagged with a POI category (route-scoped — unchanged
     behaviour, they are still saved with and discarded with the route). */

  /** Resolve the shared POI store, or null when the app seams are absent. */
  function _resolvePoiStore() {
    try {
      // The import above is stripped by the classic vm harness, so the binding
      // can genuinely be missing at runtime — `typeof` is the safe probe.
      if (typeof getPoiStore === 'function') return getPoiStore();
    } catch (_) { /* no store seam — global POIs are unavailable, not fatal */ }
    return null;
  }

  function _findPoi(id) {
    var pois = _panelState.pois;
    for (var i = 0; i < pois.length; i++) { if (pois[i].id === id) return pois[i]; }
    return null;
  }

  /** Attach to the user's global POI library. The CACHED list is applied first
   *  so its pins are on the map immediately; then the server list replaces it
   *  and anything queued offline is replayed. Every path here is best-effort:
   *  offline or signed-out leaves the cached list and the outbox intact, which
   *  is exactly what the store exists for. */
  function _attachPoiStore() {
    var store = _resolvePoiStore();
    _poiStore = store;
    if (!store) { _panelState.pois = []; return; }
    _panelState.pois = store.snapshot().pois;
    if (!_poiStoreUnsub) {
      _poiStoreUnsub = store.subscribe(function (snap) {
        _panelState.pois = snap.pois;
        if (_slotEl && _slotEl.isConnected !== false) _renderWaypointList();
      });
    }
    try {
      var synced = store.refresh();
      if (synced && typeof synced.then === 'function') synced.then(function () {}, function () {});
    } catch (_) { /* refresh is best-effort */ }
  }

  /** Drop the subscription — the store itself is app-wide and stays alive. */
  function _detachPoiStore() {
    if (_poiStoreUnsub) { try { _poiStoreUnsub(); } catch (_) { /* already gone */ } }
    _poiStoreUnsub = null;
    _poiStore = null;
  }

  /** Open the point-type picker for a GLOBAL POI as a sublevel of the map
   *  context popover that is already open on it (the map menu is the POI's only
   *  host — a POI row has no ⋮ of its own). */
  function _editPoiType(id) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    if (!_findPoi(id)) return false;
    var popover = document.getElementById('map-ctx-popover');
    if (!popover) return false;
    _wpRestoreMenuIfNeeded(popover);
    _wpShowTypeSubmenu(popover, _poiTypeTarget(id));
    return true;
  }

  /* ── The POI row's ICON is its type control (user request) ──────────────
     Tapping the icon at the head of a POI row opens the point-type picker in a
     popover anchored to that icon, so changing a POI's category never has to go
     through the map's context menu. Both row kinds share the one picker and the
     one commit path: a saved POI writes through the store (durable, id-keyed),
     a route-tagged POI through its waypoint (index-keyed). */
  var _poiTypePopover = null;
  var _poiTypeAnchor = null;

  /** The row's icon rendered as a button. `keyAttr` is the SAME key the row
   *  itself carries — store id for a saved POI, waypoint index for a tagged
   *  one — so the click handler never has to guess which row it came from. */
  /** The row's TYPE TINT as a custom property (user report 2026-11-28: "it is
   *  not showing the correct tint"). Every place row painted the same violet —
   *  the bar and the icon box were hardcoded — so a food row and a water row
   *  looked identical while their icon and label said otherwise. One property
   *  on the row lets the stylesheet tint the bar, the icon box and the glyph
   *  from the SAME reading the label comes from, and leaves an untyped row on
   *  the old violet. Only a hex from the shared point-type catalog is accepted,
   *  so this can never be the way markup reaches a style attribute. */
  function _mpPoiTintAttr(info) {
    var tint = (info && typeof info.tint === 'string') ? info.tint.trim() : '';
    if (!/^#[0-9a-f]{3,8}$/i.test(tint)) return '';
    return ' style="--mp-poi-tint:' + tint + '"';
  }

  function _poiTypeIconHtml(keyAttr, info, name) {
    var hint = _t('panel.map.changeTypeFor', 'Change type: {name}').replace('{name}', name);
    return '<button type="button" class="mp-poi-icon mp-poi-icon-btn" ' + keyAttr
      + ' aria-haspopup="true" aria-expanded="false"'
      + ' title="' + _escM(hint) + '" aria-label="' + _escM(hint) + '">'
      + _mpPoiTypeIconSvg(info) + '</button>';
  }

  function _onPoiTypeDocClick(e) {
    if (!_poiTypePopover) return;
    var target = e && e.target;
    if (!target) return;
    // A click inside the picker (an option, the custom input) drives the
    // picker's own handlers; only a click OUTSIDE dismisses it.
    if (_poiTypePopover.contains && _poiTypePopover.contains(target)) return;
    if (_poiTypeAnchor && target === _poiTypeAnchor) return;
    _closePoiTypePopover(false);
  }

  function _onPoiTypeDocKey(e) {
    if (!e || e.key !== 'Escape') return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    _closePoiTypePopover(true);
  }

  /** Close the POI-type picker popover. `refocus` hands focus back to the icon
   *  that opened it — meaningful for a cancel (the row is still there), skipped
   *  after a pick (that choice redraws the row, detaching the old icon). */
  function _closePoiTypePopover(refocus) {
    var pop = _poiTypePopover;
    var anchor = _poiTypeAnchor;
    _poiTypePopover = null;
    _poiTypeAnchor = null;
    if (typeof document.removeEventListener === 'function') {
      document.removeEventListener('click', _onPoiTypeDocClick, true);
      document.removeEventListener('keydown', _onPoiTypeDocKey);
    }
    if (pop) {
      pop.classList.add('hidden');
      if (pop.parentNode && typeof pop.parentNode.removeChild === 'function') {
        pop.parentNode.removeChild(pop);
      }
    }
    if (anchor && anchor.setAttribute) anchor.setAttribute('aria-expanded', 'false');
    if (refocus && anchor && anchor.isConnected && typeof anchor.focus === 'function') {
      try { anchor.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  /** Open (or toggle shut) the point-type picker for the POI row whose icon is
   *  `anchorEl`. Returns true when the picker is now open. `opts` carries the
   *  add-flow's differences (surface label, aftermath). */
  function _openPoiTypePicker(anchorEl, target, opts) {
    opts = opts || {};
    // A point anchor (a map click) is as good as a button: `anchorRect` says
    // where the chooser goes when there is no control to hang it on.
    if ((!anchorEl && !opts.anchorRect) || !target || _readOnlyMode) return false;
    var current = typeof target.get === 'function' ? target.get() : null;
    if (!current) return false;
    // A second tap on the SAME icon closes it (the icon is a toggle). Requires a
    // REAL anchor: a point anchor (the map menu) has no element, and a closed
    // picker leaves `_poiTypeAnchor` null — so a null-vs-null comparison would
    // read the first map-menu open as "the same anchor again" and close it on
    // the spot (caught by the no-sidebar-button test).
    var wasThisAnchor = !!anchorEl && _poiTypeAnchor === anchorEl;
    _closePoiTypePopover(false);
    if (wasThisAnchor) return false;
    var pop = document.createElement('div');
    pop.className = 'mp-wp-ctx-popover mp-poi-type-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', opts.label || _t('panel.map.changeType', 'Change type'));
    // The popover IS the picker's surface (see the two-host note in
    // _buildPointTypePicker): render the catalogue directly so the host's
    // clipping cannot swallow the list or the custom-type row.
    pop.innerHTML = _buildPointTypePicker(current, Object.assign({}, opts, { floating: true }));
    // The shared repositioner anchors on this; the popover itself is moved to
    // <body> so the sidebar's scroll/clipping cannot cut the picker off.
    pop._mpOwnerBtn = anchorEl;
    if (opts.anchorRect) pop._mpAnchorRect = opts.anchorRect;
    document.body.appendChild(pop);
    _poiTypePopover = pop;
    _poiTypeAnchor = anchorEl;
    if (anchorEl && anchorEl.setAttribute) anchorEl.setAttribute('aria-expanded', 'true');
    _wpRepositionPopover(pop);
    // Capture phase, so a click that another handler swallows still dismisses.
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('click', _onPoiTypeDocClick, true);
      document.addEventListener('keydown', _onPoiTypeDocKey);
    }
    _wireTypePickerControls(pop, target, function () { _closePoiTypePopover(false); }, opts);
    return true;
  }

  /** Only an EDITABLE mount may move a point by dragging it: a read-only
   *  preview and a condensed mini-map show someone else's route, and a drag
   *  there would either be thrown away or rewrite a trip the viewer cannot save. */
  function _canDragMarkers() {
    return !_readOnlyMode && _panelState.view !== 'condensed';
  }

  /** Re-place a SAVED place. A global POI lives in the library, so the move goes
   *  through the store (which owns the write, the offline outbox and the
   *  repaint) exactly like a rename or a type change does — the ONE writer for
   *  that record, and the reason a dragged pin cannot go out of sync. */
  function _movePoiTo(id, lat, lon) {
    if (typeof id !== 'string' || !id) return false;
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    if (!_poiStore) return false;
    if (typeof lat !== 'number' || typeof lon !== 'number') return false;
    if (!isFinite(lat) || !isFinite(lon)) return false;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
    try {
      var pending = _poiStore.update(id, { lat: lat, lon: lon });
      if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
    } catch (_) { return false; }
    _toast('📍 ' + lat.toFixed(5) + ', ' + lon.toFixed(5), 'info');
    return true;
  }

  /** Add the draft pin to the global library. Throws only on invalid input;
   *  an unreachable server queues the write instead (the store's contract). */
  function _addGlobalPoi(fields) {
    if (!_poiStore) {
      _toast(_t('panel.map.poiSaveUnavailable', 'Points of interest need a signed-in account to be saved'), 'warn');
      return null;
    }
    try {
      var pending = _poiStore.add(fields);
      if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
      return fields;
    } catch (err) {
      _toast(_t('panel.map.poiAddFailed', 'Could not add the point of interest'), 'warn');
      return null;
    }
  }

  /* Overpass mirrors, in the order we try them.
   *
   * `overpass-api.de` is the canonical public instance and the one a single URL
   * used to hardcode — but it answers **502 "at capacity"** (an HTML page, not
   * JSON) whenever its query queue is full, which is a normal load state, not an
   * outage (user report 2026-12-06: the water-point import died on that page).
   * The ladder carries the same three hosts as `server/overpass-discovery.mjs`
   * (which asks them in PARALLEL; this one walks them, one at a time).
   * kumi.systems sits first here because overpass-api.de is the instance that
   * answered the reported 502 — the server list is polled together, so its
   * order is not a preference and must not be read as one.
   */
  var _OVERPASS_ENDPOINTS = [
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter'
  ];

  /* THE CLIENT'S BUDGET, and the one rule it must respect: the query's own
   * `[timeout:15]` has to sit INSIDE the abort. The old pair aborted at 20 s
   * beside a `[timeout:25]`, so the client reported "took too long" about a
   * query Overpass was still allowed to finish — a timeout the user could never
   * wait out. The ladder also has a total deadline: three hosts x two attempts
   * of a 20 s abort is two minutes of "Importing…" with no way to stop. */
  var _OVERPASS_ATTEMPT_MS = 20000;
  var _OVERPASS_TOTAL_MS = 45000;

  /** Jittered exponential backoff — the same shape `js/offline-aware-fetch.mjs`
   *  and `server/external-http.js` use (50–100% of 2^attempt × base, capped at
   *  8×). A busy Overpass asks for BACKOFF, not persistence: one retry per host,
   *  then the next host, and give up rather than hammer a shared public queue. */
  function _overpassRetryDelay(attempt) {
    var exp = Math.min(Math.pow(2, attempt), 8) * 700;
    return Math.floor(exp * (0.5 + Math.random() * 0.5));
  }

  /**
   * Ask Overpass for a query, surviving a busy instance.
   *
   * Returns `{ data }` on success or `{ error, status }` where `error` is one of
   * 'busy' (429/502/503/504 everywhere we tried), 'timeout' (aborted after the
   * request budget), 'network' (the fetch itself threw) or 'refused' (a 4xx —
   * OUR query is wrong, so retrying it would only annoy the host).
   *
   * Never throws: the caller turns the reason into copy the user can act on.
   */
  async function _overpassQuery(query) {
    var lastError = 'network';
    var lastStatus = 0;
    var busy = false;
    var deadline = Date.now() + _OVERPASS_TOTAL_MS;
    for (var host = 0; host < _OVERPASS_ENDPOINTS.length; host++) {
      for (var attempt = 0; attempt < 2; attempt++) {
        if (attempt) await new Promise(function (r) { setTimeout(r, _overpassRetryDelay(attempt)); });
        // The attempt never outlives the ladder's total budget, so a slow first
        // host cannot spend the time the fallbacks were added for.
        var budget = Math.min(_OVERPASS_ATTEMPT_MS, deadline - Date.now());
        if (!(budget > 0)) break;
        var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, budget) : null;
        try {
          var res = await fetch(_OVERPASS_ENDPOINTS[host] + '?data=' + encodeURIComponent(query), {
            method: 'GET',
            signal: ctrl ? ctrl.signal : undefined,
            headers: { 'Accept': 'application/json' }
          });
          lastStatus = (res && res.status) ? res.status : 0;
          if (res && res.ok) {
            var data = null;
            try { data = await res.json(); } catch (_) { data = null; }
            // A 200 that is not Overpass JSON (a captive portal, a proxy page)
            // is a failure, but not a busy one: try the next host.
            if (data && Array.isArray(data.elements)) return { data: data };
            lastError = 'network';
            break;
          }
          busy = lastStatus === 429 || lastStatus === 502 || lastStatus === 503 || lastStatus === 504;
          lastError = busy ? 'busy' : 'refused';
          if (!busy) break;   // 400/401 is the query, not the host
        } catch (err) {
          lastError = (err && err.name === 'AbortError') ? 'timeout' : 'network';
          busy = false;
          if (!ctrl) break;   // no way to time out: don't retry blindly
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
      // A refused query is refused by every mirror; a timeout or a network
      // failure may still be host-specific, so those keep walking the ladder.
      if (lastError === 'refused') break;
    }
    return { error: lastError, status: lastStatus };
  }

  /** The OSM POI import module, or null when the import line is absent (the
   *  classic test harness runs this file with imports stripped). */
  function _osmPoiModule() {
    try {
      if (typeof _osmPoiSets !== 'undefined' && _osmPoiSets && _osmPoiSets.OSM_POI_SETS) return _osmPoiSets;
    } catch (_) { /* not loaded */ }
    return null;
  }

  /** The OSM API module, or null when the import line is absent (test harness). */
  function _osmApiModule() {
    try {
      if (typeof _osmApiMap !== 'undefined' && _osmApiMap && typeof _osmApiMap.parseOsmApiNodes === 'function') return _osmApiMap;
    } catch (_) { /* not loaded */ }
    return null;
  }

  /** Ask api.openstreetmap.org for the same box — the non-Overpass provider.
   *  Returns the node list, or null when it cannot be asked (view bigger than
   *  the API's 0.25 square degrees) or does not answer. Never throws: the caller
   *  reports the outcome. */
  async function _osmApiPoiFetch(s, w, n, e) {
    var mod = _osmApiModule();
    if (!mod || typeof mod.fetchOsmApiTiles !== 'function') return null;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, _OVERPASS_ATTEMPT_MS) : null;
    try {
      // Tiled: `/map` refuses any answer over 50,000 nodes, so a city view has
      // to be asked for in pieces (see fetchOsmApiTiles).
      var res = await mod.fetchOsmApiTiles(s, w, n, e, { signal: ctrl ? ctrl.signal : undefined });
      if (!res || !res.texts || !res.texts.length) return null;
      var nodes = [];
      for (var i = 0; i < res.texts.length; i++) {
        var part = mod.parseOsmApiNodes(res.texts[i]);
        for (var j = 0; j < part.length; j++) nodes.push(part[j]);
      }
      return nodes;
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Import one OSM POI set into the POI list, one Overpass query per run.
   *  `setKey` is an OSM_POI_SETS key (water · shelters · food · views ·
   *  trailheads). Every run ends with a toast that says how many points it
   *  added, how many were already on the map, and what could not be saved —
   *  "it seemed to work" with no count is not feedback. */
  async function _importPoisFromOsm(setKey, opts) {
    // No developer gate: free public data is for everyone (user request
    // 2026-12-08). The dialog calls this once per set with `quiet` and reports
    // the counts itself; the per-set menu rows are gone.
    var o = opts || {};
    if (!_poiStore) {
      _toast(_t('panel.map.poiSaveUnavailable', 'Points of interest need a signed-in account to be saved'), 'warn');
      return;
    }
    var map = (typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance) ? window.mapLeaflet.mapInstance : null;
    if (!map || typeof map.getBounds !== 'function') { _toast(_t('panel.map.mapNotReady', 'The map is still loading — try again in a moment'), 'warn'); return; }
    var b = map.getBounds();
    if (!b || typeof b.getSouth !== 'function') { _toast(_t('panel.map.mapBoundsUnavailable', 'The map area is not available yet — pan the map and try again'), 'warn'); return; }
    var s = b.getSouth(), w = b.getWest(), n = b.getNorth(), e = b.getEast();
    if ((Math.abs(n - s) * Math.abs(e - w)) > 1.5) {
      _toast(_t('panel.map.osmImportZoomIn', 'Zoom in closer before importing points'), 'warn');
      return;
    }
    var mod = _osmPoiModule();
    var set = mod ? mod.osmPoiSet(setKey) : null;
    if (!set) {
      _toast(_t('panel.map.osmImportUnavailable', 'OSM import is unavailable. Please update the app.'), 'warn');
      return;
    }
    // `[timeout:15]` is the SERVER's budget and it must be shorter than the
    // client's 20 s abort (see _OVERPASS_ATTEMPT_MS), or the client gives up on
    // a query the server is still entitled to answer.
    var query = mod.buildOsmPoiQuery(setKey, { south: s, west: w, north: n, east: e });
    if (!query) {
      _toast(_t('panel.map.osmImportBadArea', 'That map area could not be read — pan the map and try again'), 'warn');
      return;
    }
    // The per-type row carries its own bar, so the dialog asks for silence and
    // toasts only the finished result.
    if (!o.quiet) _toast(_t('panel.map.osmImportRunning', 'Importing from OpenStreetMap...'), 'info');
    var out = await _overpassQuery(query);
    var overpassFailed = !out || !out.data;
    var els = (out && out.data && Array.isArray(out.data.elements)) ? out.data.elements : [];
    var usedFallback = false;
    if (!els.length) {
      // Overpass has nothing for us — down, at capacity, or refusing this
      // network entirely (the 502s on every mirror). api.openstreetmap.org is a
      // DIFFERENT service, answers those networks, and carries the same tags; it
      // also has its own bbox cap, which `osmApiMapUrl` enforces by returning
      // null so an over-large view is reported instead of read as "no points".
      var fbEls = await _osmApiPoiFetch(s, w, n, e);
      if (fbEls) { els = fbEls; usedFallback = true; }
    }
    if (overpassFailed && !usedFallback) {
      // Say WHAT went wrong. "Request failed" on a 502 capacity page told the
      // user nothing; these are the actionable cases.
      var reason = out && out.error;
      var failMsg;
      if (reason === 'busy') {
        failMsg = _t('panel.map.osmImportBusy', 'OpenStreetMap is at capacity right now (all Overpass mirrors are busy) — try again in a minute');
      } else if (reason === 'timeout') {
        failMsg = _t('panel.map.osmImportTimeout', 'OpenStreetMap took too long to answer — try again');
      } else if (reason === 'refused') {
        failMsg = _t('panel.map.osmImportRefused', 'OpenStreetMap refused the query (HTTP {status})').replace('{status}', String((out && out.status) || '?'));
      } else {
        failMsg = _t('panel.map.osmImportNetwork', 'Could not reach OpenStreetMap — check your connection and try again');
      }
      var apiMod = _osmApiModule();
      var apiUrl = (apiMod && typeof apiMod.osmApiMapUrl === 'function') ? apiMod.osmApiMapUrl(s, w, n, e) : null;
      if (!apiUrl) {
        // Only the API's own bbox cap lands here; a dense view is tiled, not
        // refused, so "zoom in" is now genuinely about a big area.

        failMsg += ' ' + _t('panel.map.osmImportFallbackZoom', 'Zoom in to import through the OpenStreetMap API instead');
      }
      _toast(failMsg, 'warn');
      return;
    }
    var existing = {};
    var allPois = (_panelState && Array.isArray(_panelState.pois)) ? _panelState.pois : [];
    for (var i = 0; i < allPois.length; i++) {
      var p = allPois[i];
      if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') continue;
      existing[p.lat.toFixed(5) + ',' + p.lon.toFixed(5)] = true;
    }
    var added = 0;
    var skipped = 0;
    var failed = 0;
    for (var j = 0; j < els.length && added < 200; j++) {
      var fields = mod.poiFieldsFromElement(els[j], setKey);
      if (!fields) continue;
      var k = mod.poiDedupeKey(fields.lat, fields.lon);
      if (!k) continue;
      if (existing[k]) { skipped++; continue; }
      // Only a POI the store ACCEPTED counts: `_addGlobalPoi` returns null when
      // the write is refused, and a count that included it would report points
      // the list does not have.
      if (_addGlobalPoi(fields)) { existing[k] = true; added++; } else { failed++; }
    }
    try { _renderWaypointList(); } catch (_) {}
    try { _renderPoiMarkers(); } catch (_) {}
    try { _renderWaypointMarkers(); } catch (_) {}
    var msg;
    if (added > 0) {
      msg = _t('panel.map.osmImportAdded', 'Added {n} points to your POIs').replace('{n}', String(added));
      // Name the provider when Overpass was not the one that answered: the user
      // is looking at points the "Overpass import" did not fetch.
      if (usedFallback) msg += ' ' + _t('panel.map.osmImportViaApi', '(via the OpenStreetMap API — Overpass was unavailable)');
    } else if (skipped > 0) {
      msg = _t('panel.map.osmImportNothingNew', 'Nothing new here — every match is already on the map');
    } else {
      msg = _t('panel.map.osmImportNoneFound', 'No matching points in this map area');
    }
    if (added > 0 && skipped > 0) {
      msg += ' ' + _t('panel.map.osmImportSkipped', '({n} already on the map)').replace('{n}', String(skipped));
    }
    var kind = 'info';
    if (added > 0) kind = 'success';
    if (failed > 0) {
      msg += ' ' + _t('panel.map.osmImportFailed', '({n} could not be saved)').replace('{n}', String(failed));
      kind = 'warn';
    }
    if (!o.quiet) _toast(msg, kind);
    return { added: added, skipped: skipped, failed: failed, viaApi: usedFallback };
  }

  // ── Public POIs: one dialog, one import PER TYPE (user request 2026-12-08) ──
  // A batch waited for every set before it showed anything, so one slow mirror
  // held the whole job ("takes forever"). Each type is now its own button: tap
  // it, that single request runs in the background behind its own bar, and the
  // result arrives as a toast — the dialog does not have to stay open.
  var PUBLIC_POI_SETS = ['water', 'shelters', 'food', 'views', 'trailheads'];
  // Imports that are BUILT but do not deliver yet stay out of reach for end
  // users: `trailheads` asks OSM for `highway=trailhead` + `information=trailhead`,
  // which the database carries in ~19k nodes worldwide but in none of the
  // hiking areas this app is used in (measured 2026-12-09: 0 matches in
  // Chamonix, the Black Forest, the Dolomites and Zakopane; 1 in Prague), so
  // every tap answered "no new points". DEV keeps the row — with its DEV badge
  // — for the day the tagging lands; everyone else is not offered a button that
  // cannot work. Same seam as the GPS trail (see _isDevUser, fails closed).
  var PUBLIC_POI_SETS_DEV_ONLY = ['trailheads'];
  function _publicPoiSetsVisible() {
    var dev = _isDevUser();
    return PUBLIC_POI_SETS.filter(function (key) {
      return dev || PUBLIC_POI_SETS_DEV_ONLY.indexOf(key) === -1;
    });
  }
  var PUBLIC_POI_ICONS = {
    water: { tint: '#38bdf8', path: '<path d="M12 3s6 6.2 6 10.5a6 6 0 1 1-12 0C6 9.2 12 3 12 3z"/>' },
    shelters: { tint: '#a78bfa', path: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>' },
    food: { tint: '#f59e0b', path: '<path d="M4 20h16"/><path d="M8 4v7a2 2 0 0 0 4 0V4"/><path d="M17 4v16"/><path d="M15 4h4"/>' },
    views: { tint: '#34d399', path: '<path d="M3 20h18"/><path d="M5 20l7-12 7 12"/><path d="M9.5 14.5 12 11l2.5 3.5"/>' },
    trailheads: { tint: '#f472b6', path: '<path d="M12 21V4"/><path d="M12 5h7l-2 3 2 3h-7"/>' }
  };

  // Import state lives on the module, not in the dialog closure: a request keeps
  // running after the dialog closes and reports through a toast.
  var _poiImportStates = {};   // setKey -> { state: 'queued'|'running'|'done'|'failed', added }
  var _poiImportQueue = [];    // setKeys waiting their turn
  var _poiImportBusy = false;  // ONE request on the wire at a time
  var _poiImportLast = '';     // last result line, for a dialog that reopens
  var _poiImportSync = null;   // repaint hook of the OPEN dialog, null when closed

  function _poiImportLabel(key) {
    var mod = _osmPoiModule();
    var set = (mod && mod.OSM_POI_SETS) ? mod.OSM_POI_SETS[key] : null;
    return set ? _t(set.labelKey, set.fallbackName) : key;
  }

  function _poiImportNotify() {
    if (!_poiImportSync) return;
    try { _poiImportSync(); } catch (_) {}
  }

  function _startPoiImport(key) {
    if (_readOnlyMode) return false;
    // A stale dialog (opened as DEV, then the identity changed) must not be
    // able to run a set the current user is not shown.
    if (PUBLIC_POI_SETS_DEV_ONLY.indexOf(key) !== -1 && !_isDevUser()) {
      _toast(_t('panel.map.osmImportUnavailable', 'OSM import is unavailable. Please update the app.'), 'warn');
      return false;
    }
    var cur = _poiImportStates[key];
    // A second tap on a type already waiting or running is a no-op, not a
    // second request for the same points.
    if (cur && (cur.state === 'queued' || cur.state === 'running')) return false;
    _poiImportStates[key] = { state: 'queued' };
    _poiImportQueue.push(key);
    _poiImportLast = '';
    _drainPoiImports();
    return true;
  }

  // One at a time across every type: a burst of five asks is what the Overpass
  // mirrors answer with 429 — the same lesson the local-path lane learned.
  function _drainPoiImports() {
    if (_poiImportBusy) return;
    var key = _poiImportQueue.shift();
    if (!key) return;
    _poiImportBusy = true;
    _poiImportStates[key] = { state: 'running' };
    _poiImportNotify();
    var next = function () {
      _poiImportBusy = false;
      _poiImportNotify();
      _drainPoiImports();
    };
    Promise.resolve(_importPoisFromOsm(key, { quiet: true })).then(function (res) {
      if (!res || typeof res.added !== 'number') {
        // A pre-flight refusal (no account, map not ready, area too large) has
        // already said why; the row returns to idle so it can be tapped again.
        delete _poiImportStates[key];
        return next();
      }
      var added = res.added || 0;
      var skipped = res.skipped || 0;
      var msg;
      if (added > 0) {
        msg = _t('panel.map.publicPoisResult', '{type}: added {n} points')
          .replace('{type}', _poiImportLabel(key)).replace('{n}', String(added));
        if (skipped > 0) msg += ' ' + _t('panel.map.osmImportSkipped', '({n} already on the map)').replace('{n}', String(skipped));
      } else {
        msg = _t('panel.map.publicPoisResultNone', '{type}: no new points in this area')
          .replace('{type}', _poiImportLabel(key));
      }
      _poiImportStates[key] = { state: 'done', added: added };
      _poiImportLast = msg;
      _toast(msg, added > 0 ? 'success' : 'info');
      next();
    }, function () {
      _poiImportStates[key] = { state: 'failed' };
      _poiImportLast = _t('panel.map.publicPoisResultFailed', '{type}: import failed — try again')
        .replace('{type}', _poiImportLabel(key));
      _toast(_poiImportLast, 'warn');
      next();
    });
  }

  function _openPublicPoiDialog() {
    if (_readOnlyMode) return false;
    var mod = _osmPoiModule();
    if (!mod || !mod.OSM_POI_SETS) {
      _toast(_t('panel.map.osmImportUnavailable', 'OSM import is unavailable. Please update the app.'), 'warn');
      return false;
    }
    var host = _slotEl || document.body;
    if (!host || !document.createElement) return false;
    var rows = '';
    var visibleSets = _publicPoiSetsVisible();
    for (var i = 0; i < visibleSets.length; i++) {
      var key = visibleSets[i];
      var set = mod.OSM_POI_SETS[key];
      if (!set) continue;
      var meta = PUBLIC_POI_ICONS[key] || { tint: '#94a3b8', path: '' };
      var devBadge = PUBLIC_POI_SETS_DEV_ONLY.indexOf(key) !== -1
        ? '<span class="mp-dev-badge" data-i18n="preferences.developer.devBadge">DEV</span>' : '';
      // A ROW is the action: a button, not a checkbox in a batch.
      rows += '<button type="button" class="mp-poi-import-row mp-poi-import-go" data-poi-set="' + key + '">'
        + '<span class="mp-poi-import-ico" style="color:' + meta.tint + '" aria-hidden="true">'
        + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"'
        + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + meta.path + '</svg></span>'
        + '<span class="mp-poi-import-name">' + _escM(_t(set.labelKey, set.fallbackName)) + '</span>'
        + devBadge
        + '<span class="mp-poi-import-rowbar" data-poi-bar="' + key + '" hidden aria-hidden="true"><span></span></span>'
        + '<span class="mp-poi-import-result" data-poi-result="' + key + '"></span></button>';
    }
    var wrap = document.createElement('div');
    wrap.className = 'mp-poi-import-overlay';
    wrap.innerHTML = '<div class="mp-poi-import-dialog" role="dialog" aria-modal="true" aria-labelledby="mp-poi-import-title">'
      + '<div class="mp-poi-import-title" id="mp-poi-import-title">' + _escM(_t('panel.map.publicPoisTitle', 'Public POIs')) + '</div>'
      + '<p class="mp-poi-import-sub">' + _escM(_t('panel.map.publicPoisSub', 'Free points from OpenStreetMap for the area on screen. Tap a type to import it — you can keep working while it loads.')) + '</p>'
      + '<div class="mp-poi-import-list" role="group" aria-label="' + _escM(_t('panel.map.publicPoisTypes', 'Types')) + '">' + rows + '</div>'
      + '<div class="mp-poi-import-status" role="status" aria-live="polite"></div>'
      + '<div class="mp-poi-import-actions">'
      + '<button type="button" class="mp-poi-import-close">' + _escM(_t('common.close', 'Close')) + '</button></div>'
      + '</div>';
    host.appendChild(wrap);
    var list = wrap.querySelector('.mp-poi-import-list');
    var closeBtn = wrap.querySelector('.mp-poi-import-close');
    var status = wrap.querySelector('.mp-poi-import-status');

    // The dialog only REPAINTS the shared state; it never owns the request, so
    // closing it mid-import costs nothing.
    function paint() {
      var runningKey = '';
      var painted = _publicPoiSetsVisible();
      for (var j = 0; j < painted.length; j++) {
        var k = painted[j];
        var st = _poiImportStates[k] || null;
        var state = st ? st.state : '';
        var row = wrap.querySelector('[data-poi-set="' + k + '"]');
        var bar = wrap.querySelector('[data-poi-bar="' + k + '"]');
        var cell = wrap.querySelector('[data-poi-result="' + k + '"]');
        if (row) {
          row.classList.toggle('is-running', state === 'running');
          row.classList.toggle('is-queued', state === 'queued');
          row.classList.toggle('is-done', state === 'done');
          row.classList.toggle('is-failed', state === 'failed');
          row.setAttribute('aria-busy', state === 'running' ? 'true' : 'false');
        }
        if (bar) bar.hidden = !(state === 'running' || state === 'queued');
        if (cell) {
          var added = (st && typeof st.added === 'number') ? st.added : 0;
          cell.textContent = (state === 'done' && added > 0) ? '+' + added : (state === 'failed' ? '!' : '');
          cell.classList.toggle('is-added', state === 'done' && added > 0);
          cell.classList.toggle('is-failed', state === 'failed');
        }
        if (state === 'running') runningKey = k;
      }
      if (runningKey) {
        status.textContent = _t('panel.map.publicPoisRunningOne', 'Importing {type}…').replace('{type}', _poiImportLabel(runningKey))
          + (_poiImportQueue.length ? ' ' + _t('panel.map.publicPoisQueued', '{n} waiting').replace('{n}', String(_poiImportQueue.length)) : '');
      } else {
        status.textContent = _poiImportLast || '';
      }
    }

    function close() {
      // Closing never cancels: a request on the wire finishes and reports as a toast.
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      document.removeEventListener('keydown', onKey);
      if (_poiImportSync === paint) _poiImportSync = null;
    }
    function onKey(ev) { if (ev.key === 'Escape') { ev.preventDefault(); close(); } }
    document.addEventListener('keydown', onKey);
    closeBtn.addEventListener('click', close);
    wrap.addEventListener('click', function (ev) { if (ev.target === wrap) close(); });
    list.addEventListener('click', function (ev) {
      var node = ev.target;
      while (node && node !== list && !(node.getAttribute && node.getAttribute('data-poi-set'))) node = node.parentNode;
      if (!node || node === list) return;
      if (_startPoiImport(node.getAttribute('data-poi-set'))) paint();
    });
    _poiImportSync = paint;
    paint();
    if (closeBtn.focus) { try { closeBtn.focus(); } catch (_) {} }
    return true;
  }

  // ── Map layers: one dialog for the overlays (user request 2026-12-08) ──
  // Same shape as the Public POIs dialog, because they are the same kind of
  // thing: a list of things you can switch on for this map, each with an icon
  // and a tint. These apply IMMEDIATELY (a layer is a view choice, not a job),
  // so there is no Import button and no progress — just switches and Close.
  // The rows are DATA — a label, a tint, and a sample of the line the option
  // draws. Their state and their switch live in `_layerControls`, filled by the
  // mount: these toggles run in the mount's closure, and referring to them from
  // here resolved to nothing at all, so every tap threw, the checkbox reverted
  // and a layer could never be switched OFF (user report 2026-12-08: "I cannot
  // uncheck elements").
  var _layerControls = null;

  var MAP_LAYER_ROWS = [
    // The raster overlays are vendor tiles; the swatch is the colour and dash
    // they read as on the map (a legend, not a pixel-exact reproduction).
    { action: 'hiking-trails', labelKey: 'panel.map.hikingTrails', fallback: 'Hiking trails', tint: '#f472b6', swatch: { color: '#f97316', weight: 3 }, path: '<path d="M4 19c4-2 4-10 8-12s4 8 8 10"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/>' },
    { action: 'place-labels', labelKey: 'panel.map.placeLabels', fallback: 'Cities and towns', tint: '#38bdf8', swatch: { color: '#38bdf8' }, path: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"/><circle cx="12" cy="11" r="2"/>' },
    { action: 'cycling-trails', labelKey: 'panel.map.cyclingTrails', fallback: 'Cycling routes', tint: '#a78bfa', swatch: { color: '#a855f7', weight: 3 }, path: '<circle cx="6" cy="17" r="4"/><circle cx="18" cy="17" r="4"/><path d="M6 17l4-6h6l2 6"/><path d="M10 11 8 8"/>' },
    { action: 'mtb-trails', labelKey: 'panel.map.mtbTrails', fallback: 'MTB routes', tint: '#f59e0b', swatch: { color: '#b45309', weight: 3, dash: '6 4' }, path: '<path d="M3 20h18"/><path d="M5 20l5-9 4 5 2-3 3 7"/>' },
    // The one layer this app draws itself: teal ways, and the dash says the surface.
    { action: 'local-paths', labelKey: 'panel.map.localPaths', fallback: 'Local paths (OSM)', tint: '#2dd4bf', swatch: { color: '#2dd4bf', weight: 2 }, path: '<path d="M5 20c0-6 14-6 14-16"/><path d="M3 20h4"/><path d="M16 3l3 1-1 3"/>' },
    { action: 'roads', labelKey: 'panel.map.roads', fallback: 'Roads', tint: '#f97316', swatch: { color: '#f97316', weight: 3 }, path: '<path d="M4 21 9 3"/><path d="M20 21 15 3"/><path d="M12 6v3"/><path d="M12 13v3"/>' }
  ];

  /** The saved on/off of one overlay — the state the dialog must state, whether
   *  or not a mount has published its switches. */
  var MAP_LAYER_STATE = {
    'hiking-trails': { get: function () { return _hikingTrailsVisible; }, set: function (v) { _hikingTrailsVisible = !!v; _persistHikingTrailsVisible(!!v); } },
    'place-labels': { get: function () { return _placeLabelsVisible; }, set: function (v) { _placeLabelsVisible = !!v; _persistPlaceLabelsVisible(!!v); } },
    'cycling-trails': { get: function () { return _cyclingTrailsVisible; }, set: function (v) { _cyclingTrailsVisible = !!v; _persistCyclingTrailsVisible(!!v); } },
    'mtb-trails': { get: function () { return _mtbTrailsVisible; }, set: function (v) { _mtbTrailsVisible = !!v; _persistMtbTrailsVisible(!!v); } },
    'local-paths': { get: function () { return _localPathsVisible; }, set: function (v) { _localPathsVisible = !!v; _persistLocalPathsVisible(!!v); } },
    'roads': { get: function () { return _roadsVisible; }, set: function (v) { _roadsVisible = !!v; _persistRoadsVisible(!!v); } }
  };

  /** Paint one overlay straight on the map, for a surface with no mount of its
   *  own (a viewer, or a dialog opened before the panel published its switches).
   *  Best effort: a map that is not there simply draws nothing. */
  function _applyLayerDirect(action, on) {
    try {
      var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
      if (!ml) return false;
      var fn = {
        'hiking-trails': 'toggleHikingTrailsLayer',
        'place-labels': 'togglePlaceLabelsLayer',
        'cycling-trails': 'toggleCyclingTrailsLayer',
        'mtb-trails': 'toggleMtbTrailsLayer',
        'local-paths': 'toggleLocalPathsLayer',
        'roads': 'toggleRoadsLayer'
      }[action];
      if (!fn || typeof ml[fn] !== 'function') return false;
      return !!ml[fn](!!on);
    } catch (_) { return false; }
  }

  /**
   * The switch for one row.
   *
   * THE MOUNT'S OWN SWITCH WINS when it exists: it also repaints the menu item
   * and the map. It does NOT always exist — a viewer mount never publishes
   * `_layerControls`, and the dialog then stated every layer as OFF while the
   * saved preferences were ON (user report 2026-12-12: "it is not loading the
   * saved map layers … I have all of them supposedly enabled but it doesn't show
   * here"). The saved state is module scope, so the fallback states and turns
   * the layer without a mount.
   */
  function _layerControl(action) {
    var live = _layerControls && _layerControls[action];
    if (live && typeof live.on === 'function' && typeof live.toggle === 'function') return live;
    var saved = MAP_LAYER_STATE[action];
    if (!saved) return null;
    return {
      on: function () { try { return !!saved.get(); } catch (_) { return false; } },
      toggle: function () {
        var want = !saved.get();
        saved.set(want);
        _applyLayerDirect(action, want);
      }
    };
  }

  /** A 40×8 stroke sample of the line this option puts on the map — a linetype
   *  legend beside the icon (user request 2026-12-08). */
  function _mpLayerSwatch(row) {
    var sw = row.swatch || {};
    var color = sw.color || row.tint || '#94a3b8';
    if (row.action === 'place-labels') {
      return '<svg class="mp-layer-swatch" viewBox="0 0 40 8" width="40" height="8" aria-hidden="true">'
        + '<circle cx="20" cy="4" r="3" fill="' + color + '"/></svg>';
    }
    var weight = sw.weight || 3;
    var dash = sw.dash ? ' stroke-dasharray="' + sw.dash + '"' : '';
    return '<svg class="mp-layer-swatch" viewBox="0 0 40 8" width="40" height="8" aria-hidden="true">'
      + '<line x1="2" y1="4" x2="38" y2="4" stroke="' + color + '" stroke-width="' + weight + '"'
      + ' stroke-linecap="round"' + dash + '/></svg>';
  }

  /** One dash sample for the local-path legend (solid / dotted / dashed). */
  function _mpLegendSwatch(dash) {
    var d = dash ? ' stroke-dasharray="' + dash + '"' : '';
    return '<svg class="mp-layer-swatch" viewBox="0 0 24 8" width="24" height="8" aria-hidden="true">'
      + '<line x1="1" y1="4" x2="23" y2="4" stroke="#2dd4bf" stroke-width="2"'
      + ' stroke-linecap="round"' + d + '/></svg>';
  }

  function _openMapLayersDialog() {
    // A VIEWER SWITCHES LAYERS TOO (user report 2026-12-12: "mapview view only …
    // I click on it and it doesn't show the dialog"). The entry is drawn on every
    // mount, and what it opens is a DISPLAY setting — trails, labels and path
    // lines on this map — not an edit to the route. Refusing it left a live menu
    // item that did nothing.
    var host = _slotEl || document.body;
    if (!host || !document.createElement) return false;
    var rows = '';
    for (var i = 0; i < MAP_LAYER_ROWS.length; i++) {
      var r = MAP_LAYER_ROWS[i];
      var control = _layerControl(r.action);
      var on = false;
      try { on = !!(control && control.on()); } catch (_) { on = false; }
      rows += '<label class="mp-poi-import-row">'
        + '<input type="checkbox" role="switch" data-layer="' + r.action + '"' + (on ? ' checked' : '') + '>'
        + '<span class="mp-poi-import-ico" style="color:' + r.tint + '" aria-hidden="true">'
        + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"'
        + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + r.path + '</svg></span>'
        + '<span class="mp-poi-import-name">' + _escM(_t(r.labelKey, r.fallback)) + '</span>'
        + _mpLayerSwatch(r) + '</label>';
    }
    // Local paths are the one layer drawn here, and their dash IS the surface
    // reading: a legend explains the three strokes once, under the list.
    var legend = '<div class="mp-layer-legend" role="group" aria-label="'
      + _escM(_t('panel.map.legendTitle', 'Local path lines')) + '">'
      + '<span class="mp-layer-legend-title">' + _escM(_t('panel.map.legendTitle', 'Local path lines')) + '</span>'
      + '<span>' + _mpLegendSwatch('') + _escM(_t('panel.map.legendPaved', 'Paved')) + '</span>'
      + '<span>' + _mpLegendSwatch('2 4') + _escM(_t('panel.map.legendUnpaved', 'Unpaved')) + '</span>'
      + '<span>' + _mpLegendSwatch('6 4') + _escM(_t('panel.map.legendUnknown', 'Surface unknown')) + '</span>'
      + '</div>';
    var wrap = document.createElement('div');
    wrap.className = 'mp-poi-import-overlay';
    wrap.innerHTML = '<div class="mp-poi-import-dialog" role="dialog" aria-modal="true" aria-labelledby="mp-map-layers-title">'
      + '<div class="mp-poi-import-title" id="mp-map-layers-title">' + _escM(_t('panel.map.mapLayers', 'Map layers')) + '</div>'
      + '<p class="mp-poi-import-sub">' + _escM(_t('panel.map.mapLayersSub', 'Extra map content for this view. Each one switches on and off as you tap it.')) + '</p>'
      + '<div class="mp-poi-import-list" role="group" aria-label="' + _escM(_t('panel.map.publicPoisTypes', 'Types')) + '">' + rows + '</div>'
      + legend
      + '<div class="mp-poi-import-actions">'
      + '<button type="button" class="mp-poi-import-close">' + _escM(_t('common.close', 'Close')) + '</button></div>'
      + '</div>';
    host.appendChild(wrap);
    var closeBtn = wrap.querySelector('.mp-poi-import-close');
    function close() {
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(ev) { if (ev.key === 'Escape') { ev.preventDefault(); close(); } }
    document.addEventListener('keydown', onKey);
    closeBtn.addEventListener('click', close);
    wrap.addEventListener('click', function (ev) { if (ev.target === wrap) close(); });
    var boxes = wrap.querySelectorAll('[data-layer]');
    for (var b = 0; b < boxes.length; b++) {
      (function (box) {
        box.addEventListener('change', function () {
          var control = _layerControl(box.getAttribute('data-layer'));
          if (!control) { box.checked = false; return; }
          try { control.toggle(); } catch (_) { /* a dead map leaves the box alone */ }
          // The switch states what ACTUALLY happened, not what was clicked — so a
          // layer that refused to switch back cannot look switched.
          var now = false;
          try { now = !!control.on(); } catch (_) { now = false; }
          box.checked = now;
        });
      })(boxes[b]);
    }
    if (closeBtn.focus) { try { closeBtn.focus(); } catch (_) {} }
    return true;
  }

  /** Create the POI the armed draft describes, stamped with the type the user
   *  picked. Returns the created fields, or null when there is no draft or the
   *  store refused (it has already said why). NOTHING is created before the
   *  choice: the picker IS the commit step. */
  function _createDraftPoi(patch) {
    // THE POINT THE POI WAS ARMED WITH WINS: a POI added from the map menu was
    // right-clicked somewhere, and anything that moved the shared pending
    // waypoint since (a menu press bubbling to the map, a stray click) must not
    // relocate it.
    var point = (_poiDraftPoint && typeof _poiDraftPoint.lat === 'number') ? _poiDraftPoint : _pendingWaypoint;
    if (!(point && typeof point.lat === 'number')) return null;
    var fields = {
      name: _geocodedName || (_t('panel.map.poiLabel', 'POI') + ' ' + (_panelState.pois.length + 1)),
      lat: point.lat,
      lon: point.lon
    };
    // A type is only sent when the user chose one: "None" means an untyped
    // marker, which is what the add button produced before this picker existed.
    if (patch && patch.pointType) fields.pointType = patch.pointType;
    if (patch && patch.customPointType) fields.customPointType = patch.customPointType;
    var created = _addGlobalPoi(fields);
    _lastCreatedPoi = created || null;
    return created;
  }

  /** Say it when the place just added cannot be SEEN (user report: a POI added
   *  while the library toggles were on "just vanished"). Both toggles hide pins
   *  and rows BY DESIGN, so a successful add that draws nothing reads as a failed
   *  add — the notice names the toggle that hid it, because that is the one thing
   *  the user has to change. Returns null when there is nothing to say. */
  function _poiHiddenNotice(poi) {
    if (!poi) return null;
    if (!_poisVisible) {
      return _t('panel.map.poiAddedHiddenShowing',
        'Point of interest added — hidden because the “Showing” toggle is off');
    }
    if (!_poiPassesNearRoute(poi)) {
      return _t('panel.map.poiAddedHiddenNearRoute',
        'Point of interest added — hidden because it is not near this route');
    }
    return null;
  }

  /** Add-POI flow (user request): the type is chosen AT ADD TIME, so the marker
   *  is created once, with the type it is meant to have — instead of landing
   *  untyped and needing a second trip through its own menu. The picker is the
   *  commit step, so dismissing it (outside click, Escape, a second press)
   *  creates nothing and leaves the draft armed for another try. */
  function _openNewPoiTypePicker(anchorEl, anchorRect) {
    if ((!anchorEl && !anchorRect) || _readOnlyMode) return false;
    if (!(_pendingWaypoint && typeof _pendingWaypoint.lat === 'number')) return false;
    var target = {
      // Nothing is assigned yet: the grid opens on None and the choice is what
      // the new marker becomes.
      get: function () { return { pointType: null, customPointType: null }; },
      set: function (patch) { return !!_createDraftPoi(patch); }
    };
    return _openPoiTypePicker(anchorEl, target, {
      label: _t('panel.map.choosePoiType', 'POI type'),
      anchorRect: anchorRect || null,
      afterApply: function () {
        // Read the created place BEFORE the draft is cleared: whether it is
        // visible depends on the library toggles, not on the draft.
        var added = _lastCreatedPoi;
        _lastCreatedPoi = null;
        var hiddenNotice = _poiHiddenNotice(added);
        _clearPendingWaypoint();
        _renderWaypointList();
        _updateStats();
        // Same as the add-stop path: reveal + flash the row just added — for a
        // POI that is always the POIs tab, which the user may not be on.
        _highlightWaypointSection(null, 'pois');
        _toast(hiddenNotice || _t('panel.map.poiAdded', 'POI added'), hiddenNotice ? 'warn' : 'success');
      }
    });
  }

  /**
   * The ONE waypoint-removal path. The sidebar's 🗑️ (a stop row, a route-tagged
   * POI row) and the map menu's `removeWaypoint` all land here, so a removal can
   * never leave the route in a state the other entry point would have cleaned
   * up: the endpoint roles are re-derived, the stats re-read, and the calculated
   * route either rebuilt from the stops that remain or — when fewer than two
   * routing stops are left, so no route can exist — dropped along with the
   * geometry and step list that described the stops that are now gone.
   */
  function _deleteWaypointAt(idx) {
    var wps = _panelState.waypoints;
    if (typeof idx !== 'number' || isNaN(idx) || idx < 0 || idx >= wps.length) return false;
    if (_readOnlyMode || _panelState.view === 'condensed') return false;  // read-only preview
    var wasRouting = _isRoutingWaypoint(wps[idx]);
    var name = wps[idx].name || ('Waypoint ' + (idx + 1));
    _ensureRouteHistory();   // a removed stop is undoable, like every other edit
    wps.splice(idx, 1);
    // Removing a ROUTING stop can promote its neighbour into an endpoint role.
    // A POI sits outside the routing subset (see _isRoutingWaypoint), so it
    // moves no role and leaves the calculated route alone.
    if (wasRouting) _syncRouteRoles();
    if (_slotEl) {
      _renderWaypointList();
      _updateStats();
    }
    if (wasRouting) {
      if (_routingSlots(wps).length < 2) _clearRoute({ quiet: true });
      else {
        // The painted line still runs to the stop that was just removed, and
        // nothing redraws a join on its own when there is no router key to ask
        // — so the segment stayed on the map pointing at a stop that no longer
        // exists (user report 2026-12-08). Drop what was drawn and paint the
        // remaining stops immediately; a calculated route is then rebuilt by
        // the scheduler (which replaces its own line when the answer lands).
        try { _clearFallbackRouteLine(); } catch (_) { /* no map yet */ }
        try { _clearRouteArrows(); } catch (_) { /* decoration only */ }
        try { _applyMissingRoutingKey({ quiet: true }); } catch (_) { /* best-effort */ }
        _scheduleAutoRoute();
      }
    }
    _pushRouteHistory();
    // The bin rides the dictionary value (`panel.map.itemRemoved`) with its
    // U+FE0F selector: bare, U+1F5D1 asks the platform for a TEXT glyph and the
    // removal toast drew a boxed hex code instead of a bin (user report).
    _toast(_t('panel.map.itemRemoved', '{name} removed').replace('{name}', _escM(name)), 'info');
    return true;
  }

  /** Confirmation copy for removing the stop at `idx`. A stop removal is NOT a
   *  route clear, so the copy says which of the two the calculated route does:
   *  rebuilt from the stops that remain, or — with fewer than two left — gone. */
  function _deleteStopMessage(idx) {
    var wp = _panelState.waypoints[idx];
    var name = (wp && wp.name) || ('Waypoint ' + (idx + 1));
    // NOT pre-escaped: the dialog escapes its plain `message` as text.
    var msg = _t('panel.map.deleteStopMsg', '{name} will be removed from this route.').replace('{name}', name);
    if (!_hasCalculatedRoute()) return msg;
    var stopsLeft = _routingSlots(_panelState.waypoints).length - 1;
    return msg + ' ' + (stopsLeft >= 2
      ? _t('panel.map.deleteStopRecalc', 'The calculated route will be discarded and recalculated from the remaining stops.')
      : _t('panel.map.deleteStopDiscard', 'The calculated route will be discarded.'));
  }

  /** Confirmation copy for removing the ROUTE-TAGGED POI at `idx`. A POI sits
   *  outside the routing subset, so the copy answers the question the warning is
   *  about — the calculated route — instead of leaving the user to guess. */
  function _deleteRoutePoiMessage(idx) {
    var wp = _panelState.waypoints[idx];
    var name = (wp && wp.name) || _t('panel.map.poiLabel', 'POI');
    // NOT pre-escaped: the dialog escapes its plain `message` as text.
    return _t('panel.map.deleteRoutePoiMsg', '{name} will be removed from this route. It is not part of the calculated route, so the route is not affected.')
      .replace('{name}', name);
  }

  /**
   * The ONE waypoint-removal ENTRY POINT. Every surface that can remove a row
   * from the route calls this and nothing else: the sidebar's 🗑️ (a stop row and
   * a route-tagged POI row) and the map's right-click "Delete Waypoint"
   * (`removeWaypoint`, MapView's bridge) all land here.
   *
   * It decides WHICH thing the index is, because only one place may classify it:
   * a routing stop carries the calculated route with it and can move an endpoint
   * role, a route-tagged POI does neither — so the two need different copy. Let
   * each caller pick the dialog and the surface the user reached for decides
   * what the warning says (the map menu used to skip the warning entirely); now
   * the classification, the copy, the confirmation and the removal are one path,
   * ending in _deleteWaypointAt, which re-derives the roles, re-reads the stats
   * and rebuilds — or, with fewer than two stops left, drops — the route.
   *
   * @returns {boolean} true when a confirmation was requested (and, since the
   *   removal only happens from the dialog's callback, when it is the ONLY thing
   *   that can still remove the row — a false means nothing was removed)
   */
  function _requestDeleteWaypoint(idx) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;  // read-only preview
    var wps = _panelState.waypoints;
    if (typeof idx !== 'number' || isNaN(idx) || idx < 0 || idx >= wps.length) return false;
    var isStop = _isRoutingWaypoint(wps[idx]);
    return _confirmDanger({
      title: isStop
        ? _t('panel.map.deleteStopTitle', 'Delete this stop?')
        : _t('panel.map.deletePoiTitle', 'Delete this point of interest?'),
      message: isStop ? _deleteStopMessage(idx) : _deleteRoutePoiMessage(idx),
      confirmLabel: _t('common.delete', 'Delete'),
      requireConfirmation: true,
      onConfirm: function () { _deleteWaypointAt(idx); }
    });
  }

  /** The id-addressed twin: a SAVED point of interest (the account's library)
   *  belongs to every route, so the confirmation names it and says the route is
   *  untouched. Same two entry points — the library row's 🗑️ and the map menu's
   *  Delete on a saved POI (the sentinel bridge).
   *  @returns {boolean} true when a confirmation was requested */
  function _requestDeletePoi(id) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    var poi = _findPoi(id);
    if (!poi) return false;
    return _confirmDanger({
      title: _t('panel.map.deletePoiTitle', 'Delete this point of interest?'),
      message: _t('panel.map.deletePoiMsg', '{name} will be removed from your saved points of interest, for every route. The calculated route is not affected.')
        .replace('{name}', poi.name || _t('panel.map.poiLabel', 'POI')),
      confirmLabel: _t('common.delete', 'Delete'),
      requireConfirmation: true,
      onConfirm: function () { _removeGlobalPoi(id); }
    });
  }

  function _removeGlobalPoi(id) {
    if (!_poiStore || !id) return false;
    var poi = _findPoi(id);
    try {
      var pending = _poiStore.remove(id);
      if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
    } catch (_) { return false; }
    // Same dictionary value (and its U+FE0F selector) as the waypoint toast.
    _toast(_t('panel.map.itemRemoved', '{name} removed').replace('{name}', _escM((poi && poi.name) || _t('panel.map.poiLabel', 'POI'))), 'info');
    return true;
  }

  /** Is this event target a text field the reader is typing in?
   *
   *  A route-stop row is a `role="button"` whose keydown handler preventDefaults
   *  Enter/Space to activate it. The INLINE RENAME INPUT lives inside that row,
   *  so without this guard a space could never be typed into a stop name — and
   *  the row's activation ran on every space, re-highlighting the route section
   *  and moving the map under the reader (user report 2026-11-26: "I cannot type
   *  an empty space, and the map moves every time I type"). Any control that
   *  accepts text is the reader's keyboard, never the row's. */
  function _isTextFieldTarget(target) {
    if (!target) return false;
    var tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable === true) return true;
    return !!(typeof target.closest === 'function'
      && target.closest('input, textarea, select, [contenteditable="true"]'));
  }

  /** Inline rename for a route stop's row. The stop row's ✏️ button and a
   *  double-click on its name both land here, so the button really does make
   *  the name editable instead of only highlighting the row. The commit writes
   *  into the panel's own waypoints — the same contract as the row's other
   *  edits (delete, reorder), which the route save then picks up. */
  function _startStopRename(nameEl, idx) {
    var wps = _panelState.waypoints;
    if (!nameEl || typeof idx !== 'number' || isNaN(idx) || idx < 0 || idx >= wps.length) return;
    var originalName = wps[idx].name || '';
    var placeholder = originalName || ('Waypoint ' + (idx + 1));
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'mp-wp-name-input';
    input.value = placeholder;
    input.setAttribute('aria-label', _t('panel.map.renameHint', 'Double-click to rename'));
    // WRITTEN AS TEXT, never _escM — pre-escaping a name that is set through
    // textContent would show "&amp;" literally.
    nameEl.textContent = '';
    nameEl.appendChild(input);
    input.focus();
    input.select();
    var done = false;
    function commit() {
      if (done) return;
      done = true;
      var next = input.value.trim();
      if (next && next !== originalName) wps[idx].name = next;
      // Redraw either way: an unchanged or blank name simply comes back with
      // the name that is still stored.
      _renderWaypointList();
    }
    function cancel() {
      if (done) return;
      done = true;
      _renderWaypointList();
    }
    input.addEventListener('keydown', function (ev) {
      // The row is a button: its keydown activation would eat every SPACE
      // (preventDefault) and re-highlight the route, moving the map while the
      // reader types. Keys typed here belong to the field only.
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      if (ev.key === 'Escape') { ev.preventDefault(); cancel(); }
    });
    // Typing must not reach the row (whose click flies the map).
    input.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    input.addEventListener('blur', function () { commit(); });
  }

  /** The row's elevation chip: the STORED value as a control (so a typo can be
   *  corrected or the number cleared), and nothing otherwise (user request
   *  2026-12-09: the "Add elevation" chip was removed — a row that has no height
   *  states no control, rather than growing a second button next to the row's
   *  own actions). An imported number still shows whichever type the place is;
   *  it is a fact the record carries. */
  function _poiElevHtml(poi) {
    if (!poi || !poi.id) return '';
    var elev = (typeof poi.elev === 'number' && isFinite(poi.elev)) ? poi.elev : null;
    if (elev == null) return '';
    var name = poi.name || _t('panel.map.poiLabel', 'POI');
    var idAttr = ' data-poi-elev-id="' + _escM(poi.id) + '"';
    var editLabel = _t('panel.map.poiElevEdit', 'Edit elevation: {name}').replace('{name}', name);
    return '<button type="button" class="mp-poi-elev mp-poi-elev-btn"' + idAttr
      + ' title="' + _escM(editLabel) + '" aria-label="' + _escM(editLabel) + '">'
      + _escM(_fmtUnitElev(elev)) + '</button>';
  }

  /** Inline elevation editor for a saved place. The value is stored in METRES
   *  (the canonical unit everywhere else in the app) but TYPED in the reader's
   *  own unit — an imperial hiker knows their summit in feet — so the number
   *  typed and the chip that replaces it agree. Empty clears the height. */
  function _startPoiElevation(chipEl, poi) {
    if (!chipEl || !poi || !_poiStore) return;
    var imperial = false;
    try { imperial = !!(window.Units && typeof window.Units.isImperial === 'function' && window.Units.isImperial()); } catch (_) {}
    var hadElev = typeof poi.elev === 'number' && isFinite(poi.elev);
    var input = document.createElement('input');
    input.type = 'number';
    input.step = '1';
    input.className = 'mp-poi-elev-input';
    input.setAttribute('inputmode', 'numeric');
    input.setAttribute('aria-label', _t(imperial ? 'panel.map.poiElevFeet' : 'panel.map.poiElevMeters',
      imperial ? 'Elevation in feet' : 'Elevation in metres'));
    input.setAttribute('placeholder', _t('panel.map.poiElevPlaceholder', 'e.g. 1240'));
    if (hadElev) input.value = String(Math.round(imperial ? poi.elev / 0.3048 : poi.elev));
    // The chip steps aside so the field takes its own line; the row's click
    // (fly to the place) must not fire while the reader is typing a number.
    chipEl.hidden = true;
    if (chipEl.parentNode && typeof chipEl.parentNode.appendChild === 'function') {
      chipEl.parentNode.appendChild(input);
    }
    input.focus();
    if (input.select) input.select();
    var done = false;
    function commit() {
      if (done) return;
      done = true;
      var raw = String(input.value == null ? '' : input.value).trim().replace(',', '.');
      var next = null;
      if (raw) {
        var num = Number(raw);
        var metres = imperial ? num * 0.3048 : num;
        // Dead Sea shore (−430 m) to Everest (8,849 m): outside that range the
        // number is a typo, not a place, and storing it would poison the
        // route's elevation profile.
        if (!isFinite(metres) || metres < -500 || metres > 9000) {
          _toast(_t('panel.map.poiElevInvalid', 'Enter a number for the elevation'), 'warn');
          _renderWaypointList();
          return;
        }
        next = Math.round(metres);
      }
      try {
        var pending = _poiStore.update(poi.id, { elev: next });
        if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
        if (next != null) _toast('⛰️ ' + _t('panel.map.poiElevSaved', 'Elevation saved'), 'success');
      } catch (_) { /* store refused — the row redraws with the stored value */ }
      _renderWaypointList();
    }
    function cancel() {
      if (done) return;
      done = true;
      _renderWaypointList();
    }
    input.addEventListener('keydown', function (ev) {
      // Same contract as the rename field: keys typed here belong to the field,
      // never to the row (whose activation re-highlights the route).
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      if (ev.key === 'Escape') { ev.preventDefault(); cancel(); }
    });
    input.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    input.addEventListener('blur', function () { commit(); });
  }

  /** Inline rename for a global POI's row. The commit goes through the store,
   *  which applies it locally first — so the new name is durable the moment it
   *  is typed, online or not, instead of only after a successful round-trip. */
  function _startPoiRename(nameEl, poi) {
    if (!nameEl || !poi || !_poiStore) return;
    var originalName = poi.name || '';
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'mp-wp-name-input';
    input.value = originalName || _t('panel.map.poiLabel', 'POI');
    input.setAttribute('aria-label', _t('panel.map.renameHint', 'Double-click to rename'));
    nameEl.textContent = '';
    nameEl.appendChild(input);
    input.focus();
    input.select();
    var done = false;
    function commit() {
      if (done) return;
      done = true;
      var next = input.value.trim();
      if (next && next !== originalName) {
        try {
          var pending = _poiStore.update(poi.id, { name: next });
          if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
          _toast('✏️ ' + _t('panel.map.poiRenamed', 'Point of interest renamed'), 'success');
        } catch (_) { /* store refused — the row redraws with the stored name */ }
      }
      _renderWaypointList();
    }
    function cancel() {
      if (done) return;
      done = true;
      _renderWaypointList();
    }
    input.addEventListener('keydown', function (ev) {
      // The row is a button: its keydown activation would eat every SPACE
      // (preventDefault) and re-highlight the route, moving the map while the
      // reader types. Keys typed here belong to the field only.
      if (ev.stopPropagation) ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      if (ev.key === 'Escape') { ev.preventDefault(); cancel(); }
    });
    // Typing must not reach the row (whose click flies the map).
    input.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); });
    input.addEventListener('blur', function () { commit(); });
  }

  /** Select (and reveal) a global POI's sidebar row. */
  function _selectPoiInSidebar(id) {
    if (!_slotEl || typeof id !== 'string' || !id) return;
    var rows = _slotEl.querySelectorAll('.mp-poi[data-poi-id]');
    for (var i = 0; i < rows.length; i++) {
      var isSel = rows[i].getAttribute('data-poi-id') === id;
      rows[i].classList.toggle('selected', isSel);
      if (isSel && rows[i].scrollIntoView) {
        rows[i].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }

  /** Open a global POI's map label card by id (the marker group is rebuilt on
   *  every render, so the group is scanned rather than caching per id). One card
   *  at a time, exactly like the waypoint cards. */
  function _openPoiMarkerTooltip(id) {
    if (!id) return;
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || !mi._mpPoiGroup || typeof mi._mpPoiGroup.eachLayer !== 'function') return;
    mi._mpPoiGroup.eachLayer(function (layer) {
      if (!layer || layer._mpPoiId == null) return;
      if (String(layer._mpPoiId) === String(id)) {
        if (layer._mpRichTip && typeof layer.setTooltipContent === 'function') {
          try { layer.setTooltipContent(layer._mpRichTip); } catch (_) {}
        }
        layer._mpTipPinned = true;
        if (typeof layer.openTooltip === 'function') { try { layer.openTooltip(); } catch (_) {} }
        _wirePoiTipMenu(layer, id);
      } else if (typeof layer.closeTooltip === 'function') {
        layer._mpTipPinned = false;
        if (layer._mpHoverTip && typeof layer.setTooltipContent === 'function') {
          try { layer.setTooltipContent(layer._mpHoverTip); } catch (_) {}
        }
        try { layer.closeTooltip(); } catch (_) {}
      }
    });
  }

  /** Close every global-POI label card, optionally sparing one marker. */
  function _closePoiCards(except) {
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || !mi._mpPoiGroup || typeof mi._mpPoiGroup.eachLayer !== 'function') return;
    mi._mpPoiGroup.eachLayer(function (layer) {
      if (!layer || layer === except) return;
      layer._mpTipPinned = false;
      if (typeof layer.closeTooltip === 'function') { try { layer.closeTooltip(); } catch (_) {} }
    });
  }

  /** Draw the global library as its own marker group. Separate from
   *  `_mpWpGroup` on purpose: the route's markers are rebuilt whenever the route
   *  changes, and these pins must survive that (the route does not own them). */
  // ── Home base pin ────────────────────────────────────────────────────────
  // This surface opens with `skipSingleMarker` (it draws its own route), and
  // nothing drew the home base again — so the route map showed the trip and the
  // POI library but not WHERE they are relative to where the reader lives. The
  // dashboard's map preview has always drawn it (the pulsing teardrop); the same
  // canonical LOCATION pin belongs here (user request), never a route waypoint
  // chip, and it carries the panel's own "Home base" name for hover + AT.
  //
  // Lives on the shared map as `_mpHomeMarker` — registered in
  // overlay-ownership.mjs under the 'route' policy, so the teardown that drops
  // waypoints/POIs on the next open drops this too and it can never be inherited.
  function _renderHomeMarker(home) {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    if (mi._mpHomeMarker) { try { mi.removeLayer(mi._mpHomeMarker); } catch (_) {} mi._mpHomeMarker = null; }
    var lat = home ? Number(home.lat) : NaN;
    var lon = home ? Number(home.lon) : NaN;
    if (!isFinite(lat) || !isFinite(lon)) return;
    if (typeof window.mapLeaflet.makeLocationMarker !== 'function') return;
    var label = _t('panel.map.homeBase', 'Home base');
    var name = home && home.name ? _friendlyName(home.name) : '';
    var marker = window.mapLeaflet.makeLocationMarker(L, lat, lon, {
      // Explicit: this is the HOME pin (cyan, pulsing). A selected point wears
      // the gold 'selected' variant instead, so the two can never be mistaken.
      variant: 'home',
      label: name ? label + ' · ' + name : label
    });
    if (!marker) return;
    marker.addTo(mi);
    mi._mpHomeMarker = marker;
  }

  // ── Terrain elevation for places that carry none ───────────────────────────
  // A saved place knows its own elevation only when the source it came from
  // had one (an OSM summit's `ele`, a GPX point). A water source, a restaurant
  // or a pin dropped by hand still sits on ground with a height, so its card
  // can state it: Open-Meteo's free elevation endpoint is the SAME provider
  // relationship the rain overlay, the point forecast and the ridge-shadow
  // sampler already use (js/ridge-shadow.mjs fetches the same URL). One batch
  // per redraw, cached per place for the session, and NEVER written back to the
  // store — a terrain lookup is a reading, not the user's record.
  var _elevCache = {};      // '<lat>,<lon>' → metres
  var _elevWaiting = {};    // key → [{ marker, model }] awaiting one request

  function _elevKey(lat, lon) { return Number(lat).toFixed(4) + ',' + Number(lon).toFixed(4); }

  /** The hover label and the rich card for one place, built from its model so
   *  both can be rebuilt when an elevation arrives after the pin was drawn. */
  function _poiTipStrings(model) {
    var elev = (typeof model.elev === 'number' && isFinite(model.elev)) ? model.elev : null;
    var hover = _escM(model.name)
      + (model.typeLabel && model.typeLabel !== model.name
        ? '<span class="mp-wp-hover-type"> \u00b7 ' + _escM(model.typeLabel) + '</span>' : '')
      + (elev != null ? '<span class="mp-wp-hover-type"> \u00b7 ' + _escM(Math.round(elev) + ' m') + '</span>' : '');
    var rich = (typeof window !== 'undefined' && window.mapLeaflet
        && typeof window.mapLeaflet.waypointTooltipHtml === 'function')
      ? window.mapLeaflet.waypointTooltipHtml({
          name: model.name,
          type: model.typeLabel,
          nameIcon: model.nameIcon,
          typeIcon: model.typeIcon,
          actions: model.actions,
          removeLabel: model.removeLabel,
          lat: model.lat,
          lon: model.lon,
          fromHomeKm: _homeDistanceKm(model.lat, model.lon),
          elev: elev
        })
      : hover;
    return { hover: hover, rich: rich };
  }

  /** Repaint one pin's stored tips, and the one on screen if it is open. */
  function _applyPoiElevation(entry) {
    try {
      var marker = entry && entry.marker;
      if (!marker || !entry.model) return;
      var tips = _poiTipStrings(entry.model);
      marker._mpHoverTip = tips.hover;
      marker._mpRichTip = tips.rich;
      if (typeof marker.isTooltipOpen !== 'function' || !marker.isTooltipOpen()) return;
      if (typeof marker.setTooltipContent === 'function') {
        marker.setTooltipContent(marker._mpTipPinned ? tips.rich : tips.hover);
      }
    } catch (_) { /* a reading that cannot be painted is not worth breaking a map over */ }
  }

  function _dropElevationBatch(batch) {
    for (var i = 0; i < batch.length; i++) delete _elevWaiting[batch[i].key];
  }

  function _requestElevationBatch(batch) {
    var lat = [], lon = [];
    for (var i = 0; i < batch.length; i++) {
      lat.push(batch[i].lat.toFixed(6));
      lon.push(batch[i].lon.toFixed(6));
    }
    var url = 'https://api.open-meteo.com/v1/elevation?latitude=' + lat.join(',')
      + '&longitude=' + lon.join(',');
    var opts = { method: 'GET', headers: { Accept: 'application/json' } };
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController === 'function') { ctrl = new AbortController(); opts.signal = ctrl.signal; }
      // A tooltip is a hint: eight seconds without an answer and the card keeps
      // the coordinates it already had.
      timer = setTimeout(function () { try { if (ctrl) ctrl.abort(); } catch (_) {} }, 8000);
      fetch(url, opts)
        .then(function (r) { return (r && r.ok) ? r.json() : null; })
        .then(function (data) {
          if (timer) clearTimeout(timer);
          var els = (data && Array.isArray(data.elevation)) ? data.elevation : [];
          for (var i2 = 0; i2 < batch.length; i2++) {
            var v = els[i2];
            var ok = (typeof v === 'number' && isFinite(v));
            var wait = _elevWaiting[batch[i2].key] || [];
            delete _elevWaiting[batch[i2].key];
            if (!ok) continue;
            _elevCache[batch[i2].key] = Math.round(v);
            for (var w = 0; w < wait.length; w++) {
              wait[w].model.elev = Math.round(v);
              _applyPoiElevation(wait[w]);
            }
          }
        })
        .catch(function () { if (timer) clearTimeout(timer); _dropElevationBatch(batch); });
    } catch (_) { _dropElevationBatch(batch); }
  }

  /** Ask for the places that arrived without an elevation, one cached batch. */
  function _resolvePoiElevations(entries) {
    if (!entries || !entries.length) return;
    var ask = [];
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var key = _elevKey(e.model.lat, e.model.lon);
      var hit = _elevCache[key];
      if (typeof hit === 'number') { e.model.elev = hit; _applyPoiElevation(e); continue; }
      if (_elevWaiting[key]) { _elevWaiting[key].push(e); continue; }
      _elevWaiting[key] = [e];
      ask.push({ key: key, lat: e.model.lat, lon: e.model.lon });
    }
    if (!ask.length) return;
    // No fetch in this environment (a read-only harness, an offline tab): the
    // cards keep the coordinates they can prove and claim nothing more.
    if (typeof fetch !== 'function') {
      _dropElevationBatch(ask);
      return;
    }
    // 50 points per request is the provider's documented batch ceiling.
    for (var b = 0; b < ask.length; b += 50) _requestElevationBatch(ask.slice(b, b + 50));
  }

  function _renderPoiMarkers() {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    if (mi._mpPoiGroup) { try { mi.removeLayer(mi._mpPoiGroup); } catch (_) {} mi._mpPoiGroup = null; }
    var pois = _panelState.pois;
    // The places the CALLER pointed at (`props.focusPois`). A read-only viewer
    // attaches no POI store (see mount), so these are the only pins it could
    // draw — and a tap that opened the map "on this place" landed on a map
    // with the route and no place at all (user report 2026-11-27: the route
    // preview's pins vanished in the full map). Drawn like the library pins so
    // the same place never looks like two different things. Not gated on
    // `_poisVisible`: that chip lives in the sidebar a viewer does not show, so
    // a stored "hidden" would blank the one place the view was opened for.
    // The markers switch governs a viewer too (user report 2026-11-27: the
    // toggle "doesn't seem to work when read only" — rows hid, pins stayed).
    var pointed = (_readOnlyMode && _poisVisible) ? _focusPois : [];
    var stored = _poisVisible ? pois : [];
    if (!stored.length && !pointed.length) return;
    var drawn = false;
    // One pin per coordinate: an editable mount already pinned a place the
    // caller also pointed at (they come from the same library).
    var seen = {};
    var group = L.layerGroup();
    // The library pins, kept so the drag can be enabled once they are on a map
    // (Leaflet builds `marker.dragging` on add, not at construction).
    var poiMarkers = [];
    var elevWanted = [];
    for (var i = 0; i < stored.length; i++) {
      var poi = stored[i];
      if (!poi || typeof poi.lat !== 'number' || typeof poi.lon !== 'number') continue;
      // The type filter removes the PIN, nothing else: the row stays in the
      // sidebar (that is where the user can retype or delete it).
      if (_isPoiTypeHidden(poi)) continue;
      // The NAME search removes both (user request: "narrows the sidebar rows
      // AND map pins"): a pin with no row beside it cannot be found, and a
      // search that leaves the map unchanged is not a search.
      if (!_poiNameMatches(poi.name)) continue;
      if (!_poiPassesNearRoute(poi)) continue;
      drawn = true;
      seen[poi.lat.toFixed(5) + ',' + poi.lon.toFixed(5)] = true;
      var info = _pointTypeInfo(poi);
      var poiName = poi.name || _t('panel.map.poiLabel', 'POI');
      var poiTypeLabel = info ? info.label : _t('panel.map.poiLabel', 'POI');
      // A summit/viewpoint place states its elevation on the HOVER label too,
      // not only in the tap card: a read-only viewer never opens the rich card
      // (its pins are not editable), so the hover label is the only place an
      // elevation could ever appear there. Same `mp-wp-hover-type` styling as
      // the type suffix so the two read as one line.
      var poiModel = {
        name: poiName,
        typeLabel: poiTypeLabel,
        nameIcon: info ? info.icon : '📍',
        typeIcon: info ? info.icon : null,
        actions: !_readOnlyMode,
        removeLabel: _t('panel.map.removePoi', 'Remove POI'),
        lat: poi.lat,
        lon: poi.lon,
        elev: (typeof poi.elev === 'number' && isFinite(poi.elev)) ? poi.elev : null
      };
      var poiTips = _poiTipStrings(poiModel);
      var hoverTip = poiTips.hover;
      var tip = poiTips.rich;
      // The PIN draws the catalog's stroke glyph, not the legacy emoji (user
      // report 2026-11-27: the water POI "is not using our canonical way"): the
      // same droplet the rail and the type picker show.
      var marker = window.mapLeaflet.makeWaypointMarker(L, poi.lat, poi.lon, i + 1,
        info ? info.tint : 'var(--mp-poi, #a78bfa)', _mpTypeSvg(poi.pointType || '', 12), hoverTip,
        { permanent: false, direction: 'top', offset: [0, -10] }, { draggable: _canDragMarkers() });
      marker._mpHoverTip = hoverTip;
      marker._mpRichTip = tip;
      marker._mpTipModel = poiModel;
      marker._mpPoiId = poi.id;
      if (poiModel.elev == null) elevWanted.push({ marker: marker, model: poiModel });
      poiMarkers.push(marker);
      marker.on('click', function (e) {
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        if (_readOnlyMode || _panelState.view === 'condensed') return;
        var clickId = this._mpPoiId;
        this._mpTipPinned = true;   // let the pointer travel onto the card
        _selectPoiInSidebar(clickId);
        _openPoiMarkerTooltip(clickId);
      });
      marker.on('tooltipclose', function () {
        if (this._mpHoverTip && typeof this.setTooltipContent === 'function') {
          try { this.setTooltipContent(this._mpHoverTip); } catch (_) {}
        }
        this._mpTipPinned = false;
      });
      marker.on('contextmenu', function (e) {
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        _openPoiCtxPopover(this._mpPoiId, e.latlng);
      });
      if (!_readOnlyMode) {
        marker.on('tooltipopen', function () { _wirePoiTipMenu(this, this._mpPoiId); });
      }
      group.addLayer(marker);
    }
    for (var fp = 0; fp < pointed.length; fp++) {
      var pp = pointed[fp];
      if (!pp || typeof pp.lat !== 'number' || typeof pp.lon !== 'number') continue;
      // A viewer's own pins obey the same chips and pill as the library's.
      if (_poiFilteredOut(pp)) continue;
      var pKey = pp.lat.toFixed(5) + ',' + pp.lon.toFixed(5);
      if (seen[pKey]) continue;
      seen[pKey] = true;
      drawn = true;
      var pInfo = _pointTypeInfo(pp);
      var pLabel = pp.name || _t('panel.map.poiLabel', 'POI');
      var pTypeLabel = pInfo ? pInfo.label : _t('panel.map.poiLabel', 'POI');
      // The caller's record carries its own elevation too (an OSM summit
      // import stores the `ele` tag): the viewer used to hardcode null here,
      // so the same place lost its elevation in a read-only map view.
      var pModel = {
        name: pLabel,
        typeLabel: pTypeLabel,
        nameIcon: pInfo ? pInfo.icon : '📍',
        typeIcon: pInfo ? pInfo.icon : null,
        actions: false,
        lat: pp.lat,
        lon: pp.lon,
        elev: (typeof pp.elev === 'number' && isFinite(pp.elev)) ? pp.elev : null
      };
      var pTips = _poiTipStrings(pModel);
      var pHoverTip = pTips.hover;
      var pTip = pTips.rich;
      var pMarker = window.mapLeaflet.makeWaypointMarker(L, pp.lat, pp.lon, fp + 1,
        pInfo ? pInfo.tint : 'var(--mp-poi, #a78bfa)', _mpTypeSvg(pp.pointType || '', 12), pHoverTip,
        { permanent: false, direction: 'top', offset: [0, -10] });
      pMarker._mpHoverTip = pHoverTip;
      pMarker._mpRichTip = pTip;
      pMarker._mpTipModel = pModel;
      if (pModel.elev == null) elevWanted.push({ marker: pMarker, model: pModel });
      pMarker.on('tooltipclose', function () {
        if (this._mpHoverTip && typeof this.setTooltipContent === 'function') {
          try { this.setTooltipContent(this._mpHoverTip); } catch (_) {}
        }
      });
      group.addLayer(pMarker);
    }
    if (!drawn) return;   // every saved POI is filtered out — nothing to add
    if (typeof group.getLayers === 'function' && !group.getLayers().length) return;
    group.addTo(mi);
    mi._mpPoiGroup = group;
    // DRAG TO MOVE A SAVED PLACE (user request 2026-12-05: "allow me to move
    // this dragging"). Enabled AFTER the group is on the map — Leaflet only
    // builds `marker.dragging` when a marker is added to one, which is why the
    // earlier attempt, which wired `dragend` at construction, never fired.
    // `_canDragMarkers()` keeps a read-only mount and the condensed strip from
    // offering a move they could not save; the caller's own `focusPois` are
    // deliberately not in this list — the panel does not own those records.
    if (_canDragMarkers()) {
      for (var dm = 0; dm < poiMarkers.length; dm++) {
        (function (poiMarker) {
          if (!poiMarker.dragging) return;
          poiMarker.dragging.enable();
          poiMarker.on('dragstart', function () {
            // A card and a type popover are anchored to the OLD spot.
            poiMarker._mpTipPinned = false;
            if (typeof poiMarker.closeTooltip === 'function') {
              try { poiMarker.closeTooltip(); } catch (_) {}
            }
            _closePoiTypePopover(false);
          });
          poiMarker.on('dragend', function () {
            var dropAt = poiMarker.getLatLng();
            // Deferred: the store's write repaints this layer, and a repaint
            // inside `dragend` would remove the element Leaflet is still using.
            setTimeout(function () {
              _movePoiTo(poiMarker._mpPoiId, dropAt.lat, dropAt.lng);
            }, 0);
          });
        })(poiMarkers[dm]);
      }
    }
    // A pinned card is dismissed by a click anywhere else (touch fires no
    // mouseout), same rule as the waypoint cards.
    if (mi._mpPoiCardDismissWired !== true) {
      mi._mpPoiCardDismissWired = true;
      mi.on('click', function () { _closePoiCards(null); });
    }
    window.mapLeaflet.applyMarkerColors(group);
    // A pin drawn without an elevation asks the terrain for one; the card it
    // already has gains the row when the answer lands (user request 2026-12-11:
    // "is it possible to know the elevation? … add the elevation to the
    // tooltip").
    _resolvePoiElevations(elevWanted);
  }

  /** Wire a global POI's label-card action button to that POI's context menu.
   *  Mirrors _wireWaypointTipMenu, but keyed by id — and it must also replace
   *  Leaflet's mouseout-close so a PINNED card survives the reach to the button. */
  function _wirePoiTipMenu(marker, id) {
    marker.off('mouseout');
    marker.on('mouseout', function () {
      if (this._mpTipPinned) return;
      if (typeof this.closeTooltip === 'function') this.closeTooltip();
    });
    var tip = marker && typeof marker.getTooltip === 'function' ? marker.getTooltip() : null;
    var el = tip && typeof tip.getElement === 'function' ? tip.getElement() : null;
    if (!el || typeof el.querySelectorAll !== 'function') return;
    var buttons = el.querySelectorAll('[data-mp-wp-tip-action]');
    for (var i = 0; i < buttons.length; i++) {
      (function (btn) {
        if (btn._mpPoiMenuWired) return;
        btn._mpPoiMenuWired = true;
        btn.addEventListener('click', function (ev) {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var action = btn.getAttribute('data-mp-wp-tip-action') || '';
          var poi = _findPoi(id);
          if (action === 'menu') {
            if (typeof marker.closeTooltip === 'function') { try { marker.closeTooltip(); } catch (_) {} }
            _openPoiCtxPopover(id, null);
            return;
          }
          if (!poi) return;
          if (action === 'type') {
            if (typeof marker.closeTooltip === 'function') { try { marker.closeTooltip(); } catch (_) {} }
            _editPoiType(id);
            return;
          }
          if (action === 'copy') {
            var coords = poi.lat.toFixed(5) + ', ' + poi.lon.toFixed(5);
            var announce = function () { _toast(_t('toast.map.coordsCopiedText', '{coords}').replace('{coords}', coords), 'success'); };
            try {
              if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(coords).then(announce, announce);
              } else announce();
            } catch (_) { announce(); }
            return;
          }
          if (action === 'maps') {
            window.open('https://www.google.com/maps/search/?api=1&query=' + poi.lat + ',' + poi.lon, '_blank', 'noopener');
            return;
          }
          if (action === 'remove') {
            if (typeof marker.closeTooltip === 'function') { try { marker.closeTooltip(); } catch (_) {} }
            _requestDeletePoi(id);
          }
        });
      })(buttons[i]);
    }
  }

  /**
   * The VIEWER's Stops list.
   *
   * A read-only mount used to render no rows at all (`_renderWaypointList`
   * bailed), so its Stops tab was a permanently EMPTY list standing next to a
   * drawn route (user report: "this should work and should show the STOPS").
   * The route's own stops are exactly what a viewer came to read, so they are
   * listed with the same vocabulary the editor uses — role bubble, name, and
   * the leg distance that places them along the route — and with no part of the
   * editing surface: no drag handle, no rename affordance, no ✏️/🗑️/weather
   * actions (those write to the route, and every one of them is guarded in
   * read-only mode anyway). Rendering is idempotent, so whatever re-render
   * brought us here can safely run it again.
   */
  function _renderReadOnlyStops() {
    var routeStopsEl = _slotEl ? _slotEl.querySelector('#mp-route-stops') : null;
    if (!routeStopsEl) return;
    var wps = _panelState.waypoints || [];
    var routing = [];
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i])) routing.push({ wp: wps[i], idx: i });
    }
    var countEl = _slotEl.querySelector('#mp-route-stops-count');
    if (countEl) countEl.textContent = String(routing.length);
    // The reorder hint belongs to the drag handles that are not rendered here.
    var hintEl = _slotEl.querySelector('#mp-route-stops-hint');
    if (hintEl) hintEl.hidden = true;
    var h = '';
    var routePath = _routePathCumulativeKm();
    if (!routing.length) {
      h = '<div class="mp-empty"><div class="mp-empty-ico" aria-hidden="true">' + _mpSvg('pin','📍') + '</div>'
        + '<div class="mp-empty-title" data-i18n="panel.map.noWaypoints">No waypoints yet</div>'
        + '<div class="mp-empty-desc" data-i18n="panel.map.noWaypointsDesc">Click the map or use search to add waypoints to your route.</div>'
        + '</div>';
    } else {
      var hasRoles = _mpStopsHaveRoles(routing);
      for (var r = 0; r < routing.length; r++) {
        var rWp = routing[r].wp;
        var rIdx = routing[r].idx;
        var isFirst = hasRoles ? rWp.type === 'origin' : (r === 0 && routing.length > 1);
        var isLast = hasRoles ? rWp.type === 'dest' : (r === routing.length - 1 && routing.length > 1);
        var originWp = routing.length ? routing[0].wp : null;
        var isReturnToStart = !!(isLast && rIdx > 0 && originWp
          && typeof rWp.lat === 'number' && typeof rWp.lon === 'number'
          && _haversineKm(originWp.lat, originWp.lon, rWp.lat, rWp.lon) < 0.05);
        var stopCls = isFirst ? 'is-origin' : (isLast ? 'is-dest' : 'is-mid');
        var stopName = rWp.name || 'Waypoint';
        if (isReturnToStart) stopName = _t('panel.map.returnToStart', 'Return to start');
        var meta = '';
        if (rIdx > 0) {
          var d = _haversineKm(wps[rIdx - 1].lat, wps[rIdx - 1].lon, rWp.lat, rWp.lon);
          var totalD = 0;
          for (var td = 1; td <= rIdx; td++) {
            if (td < wps.length) totalD += _haversineKm(wps[td - 1].lat, wps[td - 1].lon, wps[td].lat, wps[td].lon);
          }
          // Measured along the LINE when the route has one (see
          // _routePathCumulativeKm) — the straight hop is only the fallback.
          var pathKm = _routeKmAtStop(routePath, rWp);
          var prevPathKm = _routeKmAtStop(routePath, wps[rIdx - 1]);
          if (pathKm != null && prevPathKm != null) {
            if (pathKm >= prevPathKm) {
              d = pathKm - prevPathKm;
              totalD = pathKm;
            } else if (isReturnToStart && routePath && routePath.cum && routePath.cum.length) {
              var pathTotalKm = routePath.cum[routePath.cum.length - 1];
              d = prevPathKm - pathKm;
              totalD = pathTotalKm + d;
            } else {
              totalD = pathKm;
            }
          } else if (pathKm != null) {
            totalD = pathKm;
          }
          meta = '<div class="mp-stop-meta"><span class="mp-stop-leg">→ ' + _fmtUnitDist(d) + '</span>'
            + (isLast ? '<span class="mp-stop-total">' + _fmtUnitDist(totalD) + ' total</span>' : '')
            + '</div>';
        } else if (isFirst) {
          meta = _mpStartTimeMeta();
        }
        // A stop row in a VIEWER is a door to its pin, exactly like the place
        // rows beside it (user report 2026-11-28: tapping a stop "should center
        // the zoom of the map to that location" — nothing happened, because the
        // coordinates existed only in `title`). Same role/tab keys as the
        // editor's rows, and the coordinates now ride their own data keys so
        // the wiring below does not have to parse a tooltip.
        h += '<div class="mp-stop ' + stopCls + '" data-wp-idx="' + rIdx + '"'
          + ' data-wp-lat="' + rWp.lat + '" data-wp-lon="' + rWp.lon + '"'
          + ' role="button" tabindex="0"'
          + ' title="' + rWp.lat.toFixed(5) + ', ' + rWp.lon.toFixed(5) + '">'
          + '<div class="mp-stop-bar"></div>'
          + _mpStopGlyphHtml(stopCls, rWp, rIdx + 1)
          + '<div class="mp-stop-body">'
          + '<div class="mp-stop-name">' + _escM(stopName) + '</div>'
          + meta
          + '</div>'
          + '</div>';
      }
    }
    routeStopsEl.innerHTML = h;
    _applyI18n(routeStopsEl);
    _wireReadOnlyStopRows(routeStopsEl);
  }

  /**
   * The VIEWER's POIs list.
   *
   * A read-only mount used to fill only the Stops list, so its POIs tab sat
   * permanently empty — badge and all — while the map showed the very points it
   * was refusing to name (user report: "we should show the available POIs").
   * What the tab lists depends on what the mount IS:
   *
   *   - a ROUTE viewer: the route's own TAGGED places (a stop carrying a POI
   *     type), the split `_isRoutingWaypoint` already makes for the editor, so
   *     the same route reads the same way in both modes;
   *   - a PLACES viewer (no route at all — Favourites/Discovery, a location
   *     preview): every point it was handed, because none of them is a stop on
   *     a route that does not exist. That is why the places a viewer came for
   *     are POIs here and not "waypoints".
   *
   * Rows are the editor's read-only vocabulary — type icon, name, the type's
   * label, coordinates in the title — and carry none of its controls: no type
   * picker, no ✏️/🗑️, no role="button". Idempotent, like the stops list beside
   * it, so any re-render can safely run it again.
   */
  function _renderReadOnlyPois() {
    var poiListEl = _slotEl ? _slotEl.querySelector('#mp-poi-list') : null;
    if (!poiListEl) return;
    var countEl = _slotEl ? _slotEl.querySelector('#mp-pois-count') : null;
    var wps = _panelState.waypoints || [];
    var hasRoute = _readOnlyHasRoute();
    var rows = [];
    var seenPoi = {};
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      // With a route, only the tagged places are POIs (the rest are its stops).
      // Without one, every point is a place — there is nothing to be a stop ON.
      if (hasRoute && _isRoutingWaypoint(wp)) continue;
      // A place row the chips / search / pill hide must not be in the list
      // either — the map and the list answer the SAME question or neither is
      // trustworthy.
      if (_poiFilteredOut(wp)) continue;
      var wpKey = (typeof wp.lat === 'number' && typeof wp.lon === 'number')
        ? wp.lat.toFixed(5) + ',' + wp.lon.toFixed(5) : '';
      if (wpKey) seenPoi[wpKey] = true;
      rows.push(wp);
    }
    // THE LIBRARY, WHEN THIS MOUNT STILL HOLDS ONE. A viewer normally attaches
    // no store (see mount), but a mount that BECAME a viewer — the condensed
    // card's CTA or the sheet's expand flipping `_readOnlyMode` after an
    // editable mount attached the library — keeps `_panelState.pois`, and
    // `_renderPoiMarkers` keeps DRAWING those pins. This list read only the
    // waypoints and the caller's places, so the map showed a water cache beside
    // a sidebar that said it had no points at all (user report 2026-11-27).
    // The filters are the pins' own, so the two surfaces cannot disagree: the
    // markers switch, a hidden type and the name search remove BOTH.
    var storedPois = _poisVisible ? (_panelState.pois || []) : [];
    for (var sp = 0; sp < storedPois.length; sp++) {
      var spPoi = storedPois[sp];
      if (!spPoi || typeof spPoi.lat !== 'number' || typeof spPoi.lon !== 'number') continue;
      if (_isPoiTypeHidden(spPoi)) continue;
      if (!_poiNameMatches(spPoi.name)) continue;
      if (!_poiPassesNearRoute(spPoi)) continue;
      var spKey = spPoi.lat.toFixed(5) + ',' + spPoi.lon.toFixed(5);
      if (seenPoi[spKey]) continue;
      seenPoi[spKey] = true;
      rows.push(spPoi);
    }
    // Focused POIs (caller-pointed places) are drawn on the map in read-only
    // mode but live outside _panelState.waypoints; include them in the list so
    // the sidebar reflects what the map shows.
    var pointed = Array.isArray(_focusPois) ? _focusPois : [];
    for (var fp = 0; fp < pointed.length; fp++) {
      var pp = pointed[fp];
      if (!pp || typeof pp.lat !== 'number' || typeof pp.lon !== 'number') continue;
      if (_poiFilteredOut(pp)) continue;
      var pKey = pp.lat.toFixed(5) + ',' + pp.lon.toFixed(5);
      if (seenPoi[pKey]) continue;
      seenPoi[pKey] = true;
      rows.push(pp);
    }
    // Nearest first when we know the user's position (stable otherwise).
    var userPos = null;
    try {
      var _distApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      var _distSnap = (_distApi && typeof _distApi.getSnapshot === 'function') ? _distApi.getSnapshot() : null;
      var _uLat = _distSnap ? Number(_distSnap.lat) : NaN;
      var _uLon = _distSnap ? Number(_distSnap.lon) : NaN;
      if (isFinite(_uLat) && isFinite(_uLon)) userPos = { lat: _uLat, lon: _uLon };
    } catch (_) { userPos = null; }
    if (userPos) {
      rows.sort(function (a, b) {
        var da = (a && isFinite(Number(a.lat)) && isFinite(Number(a.lon))) ? _haversineKm(userPos.lat, userPos.lon, Number(a.lat), Number(a.lon)) : Infinity;
        var db = (b && isFinite(Number(b.lat)) && isFinite(Number(b.lon))) ? _haversineKm(userPos.lat, userPos.lon, Number(b.lat), Number(b.lon)) : Infinity;
        return da - db;
      });
    }
    if (countEl) countEl.textContent = String(rows.length);
    var h = '';
    if (!rows.length) {
      // A viewer cannot act on the editor's "tag a stop with the ⋮ menu"
      // copy — there is no ⋮ menu here — so the empty tab names what it is
      // instead of instructing nothing.
      h = '<div class="mp-empty"><div class="mp-empty-ico">' + ((window.UL_ICONS || {}).svgCamp || '') + '</div>'
        + '<div class="mp-empty-title" data-i18n="panel.map.noPois">No points of interest yet</div>'
        + '<div class="mp-empty-desc" data-i18n="panel.map.noPoisViewerDesc">This read-only map has no saved places to list.</div>'
        + '</div>';
    } else {
      for (var r = 0; r < rows.length; r++) {
        var rWp = rows[r];
        var rInfo = _pointTypeInfo(rWp);
        var rUser = _poiUserDistanceText(rWp);
        // A row in a VIEWER is a door to its pin (user request 2026-11-27: "tapping
        // this should center the map into that selected POI"): the coordinates
        // were only ever in `title`, so nothing said the row could be pressed.
        // Same role/tab keys as the editor's rows, so keyboard reaches it too.
        h += '<div class="mp-poi" role="button" tabindex="0"' + _mpPoiTintAttr(rInfo)
          + ' data-poi-lat="' + rWp.lat + '" data-poi-lon="' + rWp.lon + '"'
          + ' title="' + rWp.lat.toFixed(5) + ', ' + rWp.lon.toFixed(5) + '">'
          + '<div class="mp-poi-bar" aria-hidden="true"></div>'
          + '<div class="mp-poi-icon">' + _mpPoiTypeIconSvg(rWp) + '</div>'
          + '<div class="mp-poi-body">'
          + '<div class="mp-poi-name">' + _escM(rWp.name || _t('panel.map.poiLabel', 'POI')) + '</div>'
          + '<span class="mp-poi-label">' + _escM(rInfo ? rInfo.label : _t('panel.map.poiLabel', 'POI')) + '</span>'
          + (rUser ? '<span class="mp-poi-dist mp-poi-dist-user">' + _escM(rUser) + '</span>' : '')
          + '</div>'
          + '</div>';
      }
    }
    if (rows.length) poiListEl.classList.remove('mp-list-empty');
    else poiListEl.classList.add('mp-list-empty');
    poiListEl.innerHTML = h;
    _applyI18n(poiListEl);
    _wireReadOnlyPoiRows(poiListEl);
  }

  /** Fly the map to a point — the ONE camera move every read-only row uses
   *  (a place row, a stop row). Never closer than the neighbourhood (zoom 15),
   *  whatever the current zoom, and never further out than it. */
  function _flyMapToPoint(lat, lon) {
    var mi = (typeof window !== 'undefined' && window.mapLeaflet)
      ? window.mapLeaflet.mapInstance : null;
    if (!mi || typeof mi.flyTo !== 'function') return false;
    var zoom = (typeof mi.getZoom === 'function' && isFinite(mi.getZoom())) ? mi.getZoom() : 13;
    mi.flyTo([lat, lon], Math.max(zoom, 15), { duration: 0.6 });
    return true;
  }

  /** A viewer's STOP row centers the map on it (user report 2026-11-28). Same
   *  reading-only press as the place rows: it moves the camera and writes
   *  nothing, and rows are rebuilt each render so each listener goes with its
   *  row. */
  function _wireReadOnlyStopRows(listEl) {
    if (!listEl || typeof listEl.querySelectorAll !== 'function') return;
    var rows = listEl.querySelectorAll('.mp-stop[data-wp-lat]');
    for (var i = 0; i < rows.length; i++) {
      (function (row) {
        function centerOnStop(ev) {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          var lat = parseFloat(row.getAttribute('data-wp-lat'));
          var lon = parseFloat(row.getAttribute('data-wp-lon'));
          if (isNaN(lat) || isNaN(lon)) return;
          _flyMapToPoint(lat, lon);
        }
        row.addEventListener('click', centerOnStop);
        row.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          centerOnStop(ev);
        });
      })(rows[i]);
    }
  }

  /** A viewer's place row centers the map on its pin.
   *  The editor has flown the map from a POI row for a long time; the viewer's
   *  rows carried their coordinates only in `title`, so pressing one did
   *  nothing at all (user report 2026-11-27). The press is a READING action, so
   *  it writes nothing — it only moves the camera — and it is idempotent: rows
   *  are rebuilt each render, so each listener goes with its row. */
  function _wireReadOnlyPoiRows(listEl) {
    if (!listEl || typeof listEl.querySelectorAll !== 'function') return;
    var rows = listEl.querySelectorAll('.mp-poi[data-poi-lat]');
    for (var i = 0; i < rows.length; i++) {
      (function (row) {
        function centerOnPoi(ev) {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          var lat = parseFloat(row.getAttribute('data-poi-lat'));
          var lon = parseFloat(row.getAttribute('data-poi-lon'));
          if (isNaN(lat) || isNaN(lon)) return;
          _flyMapToPoint(lat, lon);
        }
        row.addEventListener('click', centerOnPoi);
        row.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          centerOnPoi(ev);
        });
      })(rows[i]);
    }
  }

  function _renderWaypointList() {
    // A VIEWER lists what it was handed — the route's stops and/or the places
    // on its map (see _renderReadOnlyPois) — never the POI library (which it
    // does not hold) and never an edit affordance.
    if (_readOnlyMode) { _renderReadOnlyStops(); _renderReadOnlyPois(); return; }
    // The edit toolbar rides the map and must exist BEFORE the first stop: its
    // undo history begins with the route as it was found, and a toolbar that
    // only appeared once two stops drew a line could never undo those two.
    try {
      var _tbMap = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
      _ensureEditToolbar(_tbMap);
    } catch (_) { /* no map yet: the next render tries again */ }
    var routeStopsEl = _slotEl ? _slotEl.querySelector('#mp-route-stops') : null;
    var poiListEl = _slotEl ? _slotEl.querySelector('#mp-poi-list') : null;
    // Clean up any orphaned popovers lingering in document.body from previous
    // renders (the POI type picker is one of these: it lives in <body> to escape
    // the sidebar's clipping). A chooser goes down when THIS render destroys what
    // it hangs on — a ROW's own icon — and stays when it hangs on something this
    // render does not touch: the map click that opened the add flow, or the
    // footer's Add-POI button. Closing those unconditionally made the chooser
    // vanish out from under the user the moment an unrelated repaint landed (a
    // keystroke in the POI search box, a store refresh), so the type the user
    // was asked to choose was never actually choosable.
    if (_poiTypePopover) {
      var pickerAnchor = _poiTypeAnchor;
      var anchorInLists = !!(pickerAnchor
        && ((routeStopsEl && routeStopsEl.contains && routeStopsEl.contains(pickerAnchor))
          || (poiListEl && poiListEl.contains && poiListEl.contains(pickerAnchor))));
      var orphaned = !pickerAnchor && !_poiTypePopover._mpAnchorRect;
      if (anchorInLists || orphaned) _closePoiTypePopover(false);
    }
    var orphans = document.querySelectorAll('.mp-wp-ctx-popover');
    for (var o = 0; o < orphans.length; o++) {
      // The picker is one of these nodes: the sweep takes the ones whose owner is
      // gone, and must not delete a chooser that just outlived this render.
      if (orphans[o] === _poiTypePopover) continue;
      if (orphans[o].parentNode === document.body) orphans[o].remove();
    }
    if (!routeStopsEl && !poiListEl) return;
    var wps = _panelState.waypoints;
    // Split into routing waypoints and POIs
    var routingWps = [];
    var poiWps = [];
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i])) {
        routingWps.push({ wp: wps[i], idx: i });
      } else {
        poiWps.push({ wp: wps[i], idx: i });
      }
    }
    // Update section counts
    var routeCountEl = _slotEl ? _slotEl.querySelector('#mp-route-stops-count') : null;
    var poiCountEl = _slotEl ? _slotEl.querySelector('#mp-pois-count') : null;
    if (routeCountEl) routeCountEl.textContent = String(routingWps.length);
    // ── The POI tab's NAME SEARCH (user request) ──────────────────────────
    // Both lifetimes are narrowed by ONE query: the saved library and the
    // route's tagged stops are peers in this tab, so a search that reached only
    // one of them would answer half the question. Rows are matched on the name
    // the user SEES (an unnamed POI renders its fallback label), so what is
    // typed is matched against what is on screen. Matching is case- AND
    // accent-insensitive (_poiSearchFold).
    var searching = _poiSearchActive();
    var shownGlobal = [];
    var shownPoiWps = [];
    var sg, spw;
    for (sg = 0; sg < _panelState.pois.length; sg++) {
      if (_isPoiTypeHidden(_panelState.pois[sg])) continue;
      if (!_poiNameMatches(_panelState.pois[sg].name || _t('panel.map.poiLabel', 'POI'))) continue;
      if (!_poiPassesNearRoute(_panelState.pois[sg])) continue;
      shownGlobal.push(_panelState.pois[sg]);
    }
    for (spw = 0; spw < poiWps.length; spw++) {
      if (_isPoiTypeHidden(poiWps[spw].wp)) continue;
      if (!_poiNameMatches(poiWps[spw].wp.name || 'Waypoint')) continue;
      if (!_poiPassesNearRoute(poiWps[spw].wp)) continue;
      shownPoiWps.push(poiWps[spw]);
    }
    // The POIs tab shows BOTH lifetimes: the global library (this account's
    // places, which survive discarding the route) and route stops tagged with a
    // POI category (route-scoped, exactly as before).
    //
    // The badge counts what the tab is SHOWING, so it can never disagree with
    // the rows beneath it while a query is active; the un-narrowed total moves
    // to the live region instead ("2 of 7 POIs shown").
    // Nearest first when we know the user's position.
    var _userPos = null;
    try {
      var _distApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      var _distSnap = (_distApi && typeof _distApi.getSnapshot === 'function') ? _distApi.getSnapshot() : null;
      var _uLat = _distSnap ? Number(_distSnap.lat) : NaN;
      var _uLon = _distSnap ? Number(_distSnap.lon) : NaN;
      if (isFinite(_uLat) && isFinite(_uLon)) _userPos = { lat: _uLat, lon: _uLon };
    } catch (_) { _userPos = null; }
    if (_userPos) {
      var _distM = function (p) {
        var la = p ? Number(p.lat) : NaN, lo = p ? Number(p.lon) : NaN;
        return (isFinite(la) && isFinite(lo)) ? _haversineKm(_userPos.lat, _userPos.lon, la, lo) : Infinity;
      };
      shownGlobal.sort(function (a, b) { return _distM(a) - _distM(b); });
      shownPoiWps.sort(function (a, b) { return _distM(a && a.wp) - _distM(b && b.wp); });
    }
    // A hidden TYPE narrows the rows too, so the badge counts what is shown in
    // that case as well — a badge that says 38 over 12 rows is the same lie as
    // a row the map does not draw.
    var typeFiltered = Object.keys(_hiddenPoiTypes).length > 0;
    if (poiCountEl) {
      poiCountEl.textContent = String((searching || typeFiltered || (_nearRouteOnly && _canFilterNearRoute()))
        ? (shownGlobal.length + shownPoiWps.length)
        : (_panelState.pois.length + poiWps.length));
    }
    // The type chips follow the markers, so they are rebuilt with the rows that
    // produce them (this runs on mount, on every store change and after any
    // add / remove / retype).
    _renderPoiTypeFilters();
    _renderPoiNearControl();
    // The reorder hint follows the handles: at least one INTERMEDIATE stop.
    var reorderHintEl = _slotEl ? _slotEl.querySelector('#mp-route-stops-hint') : null;
    if (reorderHintEl) reorderHintEl.hidden = routingWps.length < 3;
    // Render route stops
    var routeH = '';
    var routePath = _routePathCumulativeKm();
    if (!routingWps.length && !wps.length) {
      routeH = '<div class="mp-empty"><div class="mp-empty-ico" aria-hidden="true">' + _mpSvg('pin','📍') + '</div>'
        + '<div class="mp-empty-title" data-i18n="panel.map.noWaypoints">No waypoints yet</div>'
        + '<div class="mp-empty-desc" data-i18n="panel.map.noWaypointsDesc">Click the map or use search to add waypoints to your route.</div>'
        + '</div>';
    } else {
      var hasRoles = _mpStopsHaveRoles(routingWps);
      for (var r = 0; r < routingWps.length; r++) {
        var rItem = routingWps[r];
        var rWp = rItem.wp;
        var rIdx = rItem.idx;
        // The ROW's role comes from the stop's own role (derived from the
        // routing subset by _syncRouteRoles), not from its array index: a POI
        // parked at either end is on the other tab entirely and must never
        // take the start/destination badge away from a real stop. Position is
        // only consulted when NO row declares a role (see _mpStopsHaveRoles).
        var isFirst = hasRoles ? rWp.type === 'origin' : (r === 0 && routingWps.length > 1);
        var isLast = hasRoles ? rWp.type === 'dest' : (r === routingWps.length - 1 && routingWps.length > 1);
        var originWp = routingWps.length ? routingWps[0].wp : null;
        var isReturnToStart = !!(isLast && rIdx > 0 && originWp
          && typeof rWp.lat === 'number' && typeof rWp.lon === 'number'
          && _haversineKm(originWp.lat, originWp.lon, rWp.lat, rWp.lon) < 0.05);
        var stopCls = isFirst ? 'is-origin' : (isLast ? 'is-dest' : 'is-mid');
        var stopName = rWp.name || 'Waypoint';
        if (isReturnToStart) stopName = _t('panel.map.returnToStart', 'Return to start');
        // NO terminal role chip (user request — it was removed from the row).
        // The bubble already says which end is which, by position: green ⛳ for
        // the origin, amber 🏁 for the destination, 📍 for the middle stops —
        // the same colours the map markers use. The chip duplicated that, and it
        // cost the name column 32-87px of the sidebar's ~299px content width
        // (the destination's own name clipped at full chip width). The MAP
        // MARKERS keep their long role labels.
        var segDist = '';
        if (rIdx > 0) {
          var prevWp = wps[rIdx - 1];
          var d = _haversineKm(prevWp.lat, prevWp.lon, rWp.lat, rWp.lon);
          var totalD = 0;
          for (var td = 1; td <= rIdx; td++) {
            if (td < wps.length) totalD += _haversineKm(wps[td - 1].lat, wps[td - 1].lon, wps[td].lat, wps[td].lon);
          }
          // Measured along the LINE when the route has one (see
          // _routePathCumulativeKm) — the straight hop is only the fallback.
          var pathKm = _routeKmAtStop(routePath, rWp);
          var prevPathKm = _routeKmAtStop(routePath, prevWp);
          if (pathKm != null && prevPathKm != null) {
            if (pathKm >= prevPathKm) {
              d = pathKm - prevPathKm;
              totalD = pathKm;
            } else if (isReturnToStart && routePath && routePath.cum && routePath.cum.length) {
              var pathTotalKm = routePath.cum[routePath.cum.length - 1];
              d = prevPathKm - pathKm;
              totalD = pathTotalKm + d;
            } else {
              totalD = pathKm;
            }
          } else if (pathKm != null) {
            totalD = pathKm;
          }
          var joinTotalKm = isLast ? _mpJoinTotalKm() : null;
          if (joinTotalKm != null) totalD = joinTotalKm;
          segDist = '<div class="mp-stop-meta"><span class="mp-stop-leg">→ ' + _fmtUnitDist(d) + '</span>'
            + (isLast ? '<span class="mp-stop-total">' + _fmtUnitDist(totalD) + ' total</span>' + _mpJoinKindBadge() : '')
            + '</div>';
        } else if (isFirst) {
          segDist = _mpStartTimeMeta();
        }
        // The colour bar is the DRAG HANDLE for intermediate stops — the bar a
        // user already reads as the row's grip. The terminals keep a plain bar:
        // origin / destination are position-defined, so they cannot move.
        var barHtml = (isFirst || isLast)
          ? '<div class="mp-stop-bar"></div>'
          : '<button type="button" class="mp-stop-bar mp-stop-bar--handle" data-stop-handle="' + rIdx + '"'
            + ' aria-label="' + _escM(_t('panel.map.reorderStop', 'Reorder {name} — drag, or press ↑ / ↓'))
              .replace('{name}', _escM(rWp.name || ('Waypoint ' + (rIdx + 1)))) + '"'
            + ' title="' + _escM(_t('panel.map.reorderStopHint', 'Drag to reorder, or press ↑ / ↓')) + '"></button>';
        routeH += '<div class="mp-stop ' + stopCls + '" data-wp-idx="' + rIdx + '" data-wp-lat="' + rWp.lat + '" data-wp-lon="' + rWp.lon + '" role="button" tabindex="0" title="' + rWp.lat.toFixed(5) + ', ' + rWp.lon.toFixed(5) + ' — ' + _escM(_t('panel.map.stopCenterRenameHint', 'Click to center · Double-click name to edit')) + '">'
          + barHtml
          + _mpStopGlyphHtml(stopCls, rWp, rIdx + 1)
          + '<div class="mp-stop-body">'
          + '<div class="mp-stop-name" data-wp-idx="' + rIdx + '" title="Double-click to rename" data-i18n-title="panel.map.doubleClickRename">' + _escM(stopName) + '</div>'
          + segDist
          + '</div>'
          + '<div class="mp-stop-actions">'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn mp-edit-btn" title="' + _escM(_t('common.edit', 'Edit')) + '" aria-label="' + _escM(_t('common.edit', 'Edit')) + '" data-wp-idx="' + rIdx + '">' + ICO_EDIT + '</button>'
          // EVERY stop row can be deleted, the origin included (user report:
          // the start row shipped without the button). The origin is not
          // special-cased anywhere else — the map menu's removeWaypoint has
          // always been able to remove it — so hiding the sidebar's button only
          // made the gesture depend on which surface the user reached for.
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn danger mp-delete-btn" title="' + _escM(_t('common.delete', 'Delete')) + '" aria-label="' + _escM(_t('common.delete', 'Delete')) + '" data-wp-idx="' + rIdx + '">' + ICO_TRASH + '</button>'
          + '</div>'
          + '</div>';
      }
    }
    if (routeStopsEl) {
      routeStopsEl.innerHTML = routeH;
      _applyI18n(routeStopsEl);
    }
    // The Stops tab's stand-in is re-derived with the rows: the route's
    // composition changes without the markers ever being touched (a point
    // retyped into a place, a stop re-tagged, a route loaded).
    _syncStopsPlacesNote();
    // Render POIs — the GLOBAL library first, then route-scoped tagged stops.
    var globalPois = _panelState.pois;
    var poiH = '';
    // The POI list has its OWN tab now, so an empty one has to explain itself:
    // the old `&& !wps.length` guard only covered a completely empty route, and
    // a saved route full of stops (the common case) opened onto a blank POI tab
    // with just an Add button. Copy is the existing EN + ES pair.
    if (!globalPois.length && !poiWps.length) {
      poiH = '<div class="mp-empty"><div class="mp-empty-ico">' + ((window.UL_ICONS || {}).svgCamp || '') + '</div>'
        + '<div class="mp-empty-title" data-i18n="panel.map.noPois">No points of interest yet</div>'
        + '<div class="mp-empty-desc" data-i18n="panel.map.noPoisDesc">Tag waypoints as POIs using the ⋮ menu.</div>'
        + '</div>';
    } else if (_nearRouteOnly && _canFilterNearRoute() && !shownGlobal.length && !shownPoiWps.length) {
      // The nearby pill hid everything: name the pill and the way out, instead of
      // the search copy (which would blame a query nobody typed).
      poiH = '<div class="mp-empty mp-search-empty"><div class="mp-empty-ico">' + ICO_SEARCH + '</div>'
        + '<div class="mp-empty-title">' + _escM(_t('panel.map.poiNearEmpty', 'No places within {m} m of this route').replace('{m}', String(Math.round(_poiNearRadiusKm() * 1000)))) + '</div>'
        + '<div class="mp-empty-desc">' + _escM(_t('panel.map.poiNearEmptyDesc', 'Turn off Near route to see every point of interest.')) + '</div>'
        + '</div>';
    } else if (!shownGlobal.length && !shownPoiWps.length && typeFiltered) {
      // The TYPE chips hid every row: name the chips and the way out (All
      // types) instead of blaming a search nobody typed.
      poiH = '<div class="mp-empty mp-search-empty"><div class="mp-empty-ico">' + ICO_EYE_OFF + '</div>'
        + '<div class="mp-empty-title">' + _escM(_t('panel.map.poiTypeEmpty', 'No places of the shown types')) + '</div>'
        + '<div class="mp-empty-desc">' + _escM(_t('panel.map.poiTypeEmptyDesc', 'Turn a type back on, or press All types, to see every place again.')) + '</div>'
        + '</div>';
    } else if (!shownGlobal.length && !shownPoiWps.length) {
      // Non-empty tab, nothing matching the query: say WHICH query, and point at
      // the way out (the clear button in the box above). Distinct from "No
      // points of interest yet" on purpose — that one would be a lie here, and
      // the fix is a different gesture (clear vs add). The query rides its own
      // escaped node (no data-i18n hook: _applyI18n would wipe the {q}).
      poiH = '<div class="mp-empty mp-search-empty"><div class="mp-empty-ico">' + ICO_SEARCH + '</div>'
        + '<div class="mp-empty-title">' + _escM(_t('panel.map.poiSearchNoMatches', 'No POI matches ‘{q}’').replace('{q}', String(_poiQuery).trim())) + '</div>'
        + '<div class="mp-empty-desc">' + _escM(_t('panel.map.poiSearchNoMatchesDesc', 'Clear the search to see every point of interest again.')) + '</div>'
        + '</div>';
    } else {
      // ── The user's saved POIs (id-keyed rows) ──
      for (var gp = 0; gp < shownGlobal.length; gp++) {
        var gPoi = shownGlobal[gp];
        var gId = _escM(gPoi.id);
        var gInfo = _pointTypeInfo(gPoi);
        // The second line states the type AND (when the route is drawn) how far
        // the place is from it, from the shared rule.
        var gGap = _poiRouteDistanceText(gPoi);
        var gUser = _poiUserDistanceText(gPoi);
        poiH += '<div class="mp-poi is-global"' + _mpPoiTintAttr(gInfo) + ' data-poi-id="' + gId + '" data-poi-lat="' + gPoi.lat + '" data-poi-lon="' + gPoi.lon + '" role="button" tabindex="0" title="' + gPoi.lat.toFixed(5) + ', ' + gPoi.lon.toFixed(5) + '">'
          + '<div class="mp-poi-bar" aria-hidden="true"></div>'
          + _poiTypeIconHtml('data-poi-id="' + gId + '"', gInfo, gPoi.name || _t('panel.map.poiLabel', 'POI'))
          // Name, type, and distance(s) each on their own row so the ~300px
          // sidebar stays readable.
          + '<div class="mp-poi-body">'
          + '<div class="mp-poi-name" data-poi-id="' + gId + '" title="' + _escM(_t('panel.map.renameHint', 'Double-click to rename')) + '">' + _escM(gPoi.name || _t('panel.map.poiLabel', 'POI')) + '</div>'
          + '<span class="mp-poi-label">' + _escM(gInfo ? gInfo.label : _t('panel.map.poiLabel', 'POI')) + '</span>'
          // A place's HEIGHT, when it has one (a summit's number is the user's
          // to state — the map knows every other type's position, not its
          // elevation). Avoids a fourth line for the ~300px sidebar.
          + _poiElevHtml(gPoi)
          + (gUser ? '<span class="mp-poi-dist mp-poi-dist-user">' + _escM(gUser) + '</span>' : '')
          + (gGap ? '<span class="mp-poi-dist">' + _escM(gGap) + '</span>' : '')
          + '</div>'
          + '<div class="mp-poi-actions">'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn mp-poi-rename-btn" title="' + _escM(_t('common.edit', 'Edit')) + '" aria-label="' + _escM(_t('common.edit', 'Edit')) + '" data-poi-id="' + gId + '">' + ICO_EDIT + '</button>'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn danger mp-poi-delete-btn" title="' + _escM(_t('common.delete', 'Delete')) + '" aria-label="' + _escM(_t('common.delete', 'Delete')) + '" data-poi-id="' + gId + '">' + ICO_TRASH + '</button>'
          + '</div>'
          + '</div>';
      }
      for (var p = 0; p < shownPoiWps.length; p++) {
        var pItem = shownPoiWps[p];
        var pWp = pItem.wp;
        var pIdx = pItem.idx;
        var ptInfo = _pointTypeInfo(pWp);
        var pUser = _poiUserDistanceText(pWp);
        poiH += '<div class="mp-poi"' + _mpPoiTintAttr(ptInfo) + ' data-wp-idx="' + pIdx + '" data-wp-lat="' + pWp.lat + '" data-wp-lon="' + pWp.lon + '" role="button" tabindex="0" title="' + pWp.lat.toFixed(5) + ', ' + pWp.lon.toFixed(5) + '">'
          + '<div class="mp-poi-bar" aria-hidden="true"></div>'
          + _poiTypeIconHtml('data-wp-idx="' + pIdx + '"', ptInfo, pWp.name || 'Waypoint')
          + '<div class="mp-poi-body">'
          + '<div class="mp-poi-name" data-wp-idx="' + pIdx + '">' + _escM(pWp.name || 'Waypoint') + '</div>'
          + '<span class="mp-poi-label">' + _escM(ptInfo ? ptInfo.label : 'poi') + '</span>'
          // Read-only here: a route-tagged stop's elevation came with the OSM
          // import (`elev` tag) and is edited on the stop, not the library row.
          + ((typeof pWp.elev === 'number' && isFinite(pWp.elev))
            ? '<span class="mp-poi-elev mp-poi-elev-read">' + _escM(_fmtUnitElev(pWp.elev)) + '</span>' : '')
          + (pUser ? '<span class="mp-poi-dist mp-poi-dist-user">' + _escM(pUser) + '</span>' : '')
          + '</div>'
          + '<div class="mp-poi-actions">'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn mp-edit-btn" title="' + _escM(_t('common.edit', 'Edit')) + '" aria-label="' + _escM(_t('common.edit', 'Edit')) + '" data-wp-idx="' + pIdx + '">' + ICO_EDIT + '</button>'
          + '<button type="button" class="panel-icon-btn-sm mp-icon-btn danger mp-delete-btn" title="' + _escM(_t('common.delete', 'Delete')) + '" aria-label="' + _escM(_t('common.delete', 'Delete')) + '" data-wp-idx="' + pIdx + '">' + ICO_TRASH + '</button>'
          + '</div>'
          + '</div>';
      }
    }
    var shownPoiRows = shownGlobal.length + shownPoiWps.length;
    if (poiListEl) {
      // The POI list caps its height (180px) so a long list scrolls INSIDE the
      // panel; the empty-state block is taller than that cap, so it is clipped
      // to a sliver with its own scrollbar unless the cap is lifted for it.
      // Expressed as a state class — the stylesheet cannot know a list is empty.
      // Keyed on the rows actually RENDERED, so the no-matches block (taller
      // than the cap) is never clipped either.
      if (shownPoiRows) poiListEl.classList.remove('mp-list-empty');
      else poiListEl.classList.add('mp-list-empty');
      poiListEl.innerHTML = poiH;
      _applyI18n(poiListEl);
    }
    // The search box's own state: the clear button appears once there is
    // something to clear, and the live region reports the narrowing for a
    // screen reader (the badge and the rows are visual). Both are no-ops
    // without the input (a panel host that renders no POI tab).
    _syncPoiSearchClear();
    var poiSearchStatusEl = _slotEl ? _slotEl.querySelector('#mp-poi-search-status') : null;
    if (poiSearchStatusEl) {
      poiSearchStatusEl.textContent = searching
        ? _t('panel.map.poiSearchStatus', '{shown} of {total} POIs shown')
          .replace('{shown}', String(shownPoiRows))
          .replace('{total}', String(_panelState.pois.length + poiWps.length))
        : '';
    }
    // Reorder — the ROW is the drag surface (that is what "drag to reorder"
    // means to a user), with the colour bar as its visible grip: intermediate
    // stops only (origin / destination are position-defined, so they carry no
    // handle and their rows are not wired). A grab that never moves past the
    // threshold stays a tap, so click-to-center and the name's double-click
    // rename keep working. ↑ / ↓ on the focused bar is the keyboard path; the
    // pointer drag, the keyboard and the public bridge all funnel into
    // _reorderStop.
    var stopRows = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-stop') : [];
    for (var sr = 0; sr < stopRows.length; sr++) {
      (function (row) {
        var handle = row.querySelector ? row.querySelector('.mp-stop-bar--handle') : null;
        if (!handle) return;
        row.addEventListener('pointerdown', function (e) {
          // The row's own action buttons keep their taps.
          if (e.target && e.target.closest && e.target.closest('.mp-stop-actions')) return;
          // Touch is the one pointer that has to start on the grip: the row
          // body still belongs to the sidebar's scroller there (only the grip
          // declares touch-action: none), and a scroll must never lift a row.
          // A mouse or pen drag may grab anywhere on the row.
          if (e.pointerType === 'touch'
            && (!e.target || !e.target.closest || !e.target.closest('.mp-stop-bar--handle'))) return;
          _startStopDrag(e, row);
        });
        handle.addEventListener('keydown', function (e) { _onStopHandleKeydown(e, row); });
        // The bar sits INSIDE the row, whose click centers the map: a grab (or a
        // Space/Enter press on the handle) must not also fly the map there.
        handle.addEventListener('click', function (e) { if (e.stopPropagation) e.stopPropagation(); });
      })(stopRows[sr]);
    }
    // Click on route stop → highlight section (route loaded) or zoom to waypoint
    var stopItems = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-stop') : [];
    for (var si = 0; si < stopItems.length; si++) {
      (function (row) {
        row.addEventListener('click', function (e) {
          if (e.target && e.target.closest && e.target.closest('.mp-stop-actions')) return;
          _highlightStopSection(this.getAttribute('data-wp-idx'));
        });
        row.addEventListener('keydown', function (e) {
          // Keys typed into the row's inline rename field are the reader's text,
          // not the row's activation.
          if (_isTextFieldTarget(e && e.target)) return;
          if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
          if (e.target && e.target.closest && e.target.closest('.mp-stop-actions, .mp-stop-bar--handle')) return;
          e.preventDefault();
          _highlightStopSection(this.getAttribute('data-wp-idx'));
        });
      })(stopItems[si]);
    }
    // Click on POI → center map
    var poiItems = poiListEl ? poiListEl.querySelectorAll('.mp-poi:not(.is-global)') : [];
    for (var pi = 0; pi < poiItems.length; pi++) {
      poiItems[pi].addEventListener('click', function (e) {
        if (e.target && e.target.closest && e.target.closest('.mp-poi-actions')) return;
        // The icon opens the type picker — it must not also fly the map.
        if (e.target && e.target.closest && e.target.closest('.mp-poi-icon-btn')) return;
        var lat = parseFloat(this.getAttribute('data-wp-lat'));
        var lon = parseFloat(this.getAttribute('data-wp-lon'));
        if (isNaN(lat) || isNaN(lon)) return;
        if (window.mapLeaflet && window.mapLeaflet.mapInstance
          && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
          window.mapLeaflet.mapInstance.flyTo([lat, lon], 15, { duration: 0.6 });
        }
        _openWaypointMarkerTooltip(this.getAttribute('data-wp-idx'));
      });
    }
    // Double-click on stop/POI name → inline rename
    var stopNames = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-stop-name') : [];
    for (var sn = 0; sn < stopNames.length; sn++) {
      stopNames[sn].addEventListener('dblclick', function (e) {
        e.stopPropagation();
        _startStopRename(this, parseInt(this.getAttribute('data-wp-idx'), 10));
      });
    }
    var poiNames = poiListEl ? poiListEl.querySelectorAll('.mp-poi-name:not([data-poi-id])') : [];
    for (var pn = 0; pn < poiNames.length; pn++) {
      poiNames[pn].addEventListener('dblclick', function (e) {
        e.stopPropagation();
        _startStopRename(this, parseInt(this.getAttribute('data-wp-idx'), 10));
      });
    }
    // Edit buttons
    var editBtns = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-edit-btn') : [];
    for (var eb = 0; eb < editBtns.length; eb++) {
      editBtns[eb].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        // Reveal the row AND make its name editable — the same inline editor
        // the name's double-click opens. The name node is addressed by the same
        // data-wp-idx the row itself carries, inside THIS list.
        _selectWaypointInSidebar(idx);
        _startStopRename(routeStopsEl.querySelector('.mp-stop-name[data-wp-idx="' + idx + '"]'), idx);
      });
    }
    var poiEditBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi:not(.is-global) .mp-poi-actions .mp-edit-btn') : [];
    for (var peb = 0; peb < poiEditBtns.length; peb++) {
      poiEditBtns[peb].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (isNaN(idx) || idx < 0 || idx >= _panelState.waypoints.length) return;
        _selectWaypointInSidebar(idx);
        _startStopRename(poiListEl.querySelector('.mp-poi-name[data-wp-idx="' + idx + '"]'), idx);
      });
    }
    // The row's ICON is the type control (user request): a saved POI is keyed
    // by store id, a route-tagged POI by its waypoint index, and the picker
    // writes through whichever target the key names.
    var typeIconBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi-icon-btn') : [];
    for (var tib = 0; tib < typeIconBtns.length; tib++) {
      typeIconBtns[tib].addEventListener('click', function (e) {
        e.stopPropagation();
        var poiId = this.getAttribute('data-poi-id');
        var wpIdx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (poiId) _openPoiTypePicker(this, _poiTypeTarget(poiId));
        else if (!isNaN(wpIdx)) _openPoiTypePicker(this, _waypointTypeTarget(wpIdx));
      });
    }
    // Delete buttons — BOTH row kinds go through the one removal entry point,
    // which confirms first and decides the copy from what the index actually is
    // (a routing stop can take the calculated route with it; a route-tagged POI
    // cannot). The map's right-click menu reaches the same function, so the
    // gesture cannot change meaning with the surface the user reached for.
    var deleteBtns = routeStopsEl ? routeStopsEl.querySelectorAll('.mp-delete-btn') : [];
    for (var db = 0; db < deleteBtns.length; db++) {
      deleteBtns[db].addEventListener('click', function (e) {
        e.stopPropagation();
        _requestDeleteWaypoint(parseInt(this.getAttribute('data-wp-idx'), 10));
      });
    }
    var poiDeleteBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi:not(.is-global) .mp-poi-actions .mp-delete-btn') : [];
    for (var pdb = 0; pdb < poiDeleteBtns.length; pdb++) {
      poiDeleteBtns[pdb].addEventListener('click', function (e) {
        e.stopPropagation();
        _requestDeleteWaypoint(parseInt(this.getAttribute('data-wp-idx'), 10));
      });
    }
    // ── Global POIs (the account's saved places) — id-keyed rows ──
    var globalPoiRows = poiListEl ? poiListEl.querySelectorAll('.mp-poi.is-global[data-poi-id]') : [];
    for (var gpr = 0; gpr < globalPoiRows.length; gpr++) {
      globalPoiRows[gpr].addEventListener('click', function (e) {
        if (e.target && e.target.closest && (e.target.closest('.mp-poi-actions') || e.target.closest('.mp-poi-icon-btn') || e.target.closest('.mp-poi-elev'))) return;
        var id = this.getAttribute('data-poi-id');
        var lat = parseFloat(this.getAttribute('data-poi-lat'));
        var lon = parseFloat(this.getAttribute('data-poi-lon'));
        if (isNaN(lat) || isNaN(lon)) return;
        if (window.mapLeaflet && window.mapLeaflet.mapInstance && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
          window.mapLeaflet.mapInstance.flyTo([lat, lon], 15, { duration: 0.6 });
        }
        _selectPoiInSidebar(id);
        _openPoiMarkerTooltip(id);
      });
    }
    // The elevation chip: a summit's height is data the map does not have, and
    // an existing number is correctable from the same chip.
    var poiElevBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi-elev-btn, .mp-poi-elev-add') : [];
    for (var peb = 0; peb < poiElevBtns.length; peb++) {
      poiElevBtns[peb].addEventListener('click', function (e) {
        e.stopPropagation();
        var poi = _findPoi(this.getAttribute('data-poi-elev-id'));
        if (poi) _startPoiElevation(this, poi);
      });
    }
    var poiRenameBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi-rename-btn') : [];
    for (var prb = 0; prb < poiRenameBtns.length; prb++) {
      poiRenameBtns[prb].addEventListener('click', function (e) {
        e.stopPropagation();
        var id = this.getAttribute('data-poi-id');
        var poi = _findPoi(id);
        var nameEl = poiListEl ? poiListEl.querySelector('.mp-poi-name[data-poi-id="' + id + '"]') : null;
        if (poi && nameEl) _startPoiRename(nameEl, poi);
      });
    }
    var globalPoiNames = poiListEl ? poiListEl.querySelectorAll('.mp-poi-name[data-poi-id]') : [];
    for (var gpn = 0; gpn < globalPoiNames.length; gpn++) {
      globalPoiNames[gpn].addEventListener('dblclick', function (e) {
        e.stopPropagation();
        var poi = _findPoi(this.getAttribute('data-poi-id'));
        if (poi) _startPoiRename(this, poi);
      });
    }
    var globalPoiDeleteBtns = poiListEl ? poiListEl.querySelectorAll('.mp-poi-delete-btn') : [];
    for (var gpdb = 0; gpdb < globalPoiDeleteBtns.length; gpdb++) {
      globalPoiDeleteBtns[gpdb].addEventListener('click', function (e) {
        e.stopPropagation();
        _requestDeletePoi(this.getAttribute('data-poi-id'));
      });
    }
    // Sync waypoint markers on the Leaflet map
    _renderWaypointMarkers();
    // …and the global POI pins, which the route does not own.
    _renderPoiMarkers();
  }

  // ── PR-TF.27: in-app waypoint point forecast (Open-Meteo) ─────────
  // Replaces the old external weathermap tab. The overlay module owns the
  // DOM; MapPanel supplies the translated labels through the flat-key dict.
  // ── Render numbered waypoint markers on the Leaflet map ──
  /** Commit a DRAGGED stop's new position (user request 2026-11-29).
   *
   *  The marker IS the stop, so dragging it is the pointer's way of changing
   *  that stop's coordinates — and it commits through the same path every other
   *  stop edit uses: mutate the waypoint, re-derive the roles, repaint the list
   *  and stats, and schedule the same quiet recalculation. The cached terrain
   *  elevation is dropped because it describes the OLD spot (the elevation
   *  filler only fills waypoints that are missing one). The marker repaint is
   *  deferred a tick: `dragend` fires while Leaflet is still unwinding its own
   *  drag handler, and removing the very marker being dragged mid-dispatch is
   *  how a drag ends in an exception.
   *
   *  Read-only and condensed surfaces never enable dragging, so this refuses
   *  them too rather than trusting the caller.
   */
  function _moveStopTo(marker, latlng) {
    if (!marker || !latlng) return false;
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    var idx = marker._mpWpIdx;
    var wp = _panelState.waypoints[idx];
    if (!wp) return false;
    var lat = Number(latlng.lat);
    var lon = Number(latlng.lng);
    if (!isFinite(lat) || !isFinite(lon)) return false;
    if (Math.abs(lat - wp.lat) < 1e-9 && Math.abs(lon - wp.lon) < 1e-9) return true;
    var wasRouting = _isRoutingWaypoint(wp);
    wp.lat = lat;
    wp.lon = lon;
    delete wp.elev;
    _syncRouteRoles();
    // THE LINE FOLLOWS THE STOP IMMEDIATELY (user request 2026-11-29: "when
    // dragging waypoints, and we are showing a polyline for the route, we need
    // to update the polyline … and the distances info, elevation etc"). The
    // calculated geometry described the old position: left in place it kept
    // claiming a road the stop had just left, with the old distance, ascent and
    // turn list beside it. So the stale route is retired here and the JOIN is
    // repainted through the new point by the `_scheduleAutoRoute()` below —
    // snapped to the cached local paths, with the corridor requested for any
    // span it does not hold yet — before the quiet recalculation replaces it
    // with routed geometry and a measured profile. The straight viewer chord is
    // deliberately NOT drawn: it painted a cyan line across the map that claimed
    // a path the stop never took (user report 2026-12-08).
    if (wasRouting) _dropStaleRouteGeometry();
    if (_slotEl) {
      _renderWaypointList();
      _updateStats();
    }
    // Both marker groups: the waypoint chips, and the POI pins whose position
    // is derived from these same coordinates (a typed stop appears in both
    // lists). Deferred a tick so the marker being dragged is not torn out of
    // the map while Leaflet is still unwinding its own drag handler.
    if (typeof setTimeout === 'function') {
      setTimeout(function () {
        if (_slotEl) { _renderWaypointMarkers(); _renderPoiMarkers(); }
      }, 0);
    } else if (_slotEl) {
      _renderWaypointMarkers();
      _renderPoiMarkers();
    }
    // Only a stop INSIDE the routing subset changes the calculated route; a
    // POI-tagged waypoint sits outside it (see _isRoutingWaypoint), so moving
    // one must not fire a recalculation it cannot belong to.
    if (wasRouting && _routingSlots(_panelState.waypoints).length >= 2) _scheduleAutoRoute();
    // A drag is invisible to assistive tech: the same live region the keyboard
    // reorder announces into says where this stop landed.
    var live = _slotEl ? _slotEl.querySelector('#mp-stops-status') : null;
    if (live) {
      live.textContent = _t('panel.map.stopDragged', '{name} moved to {coords}')
        .replace('{name}', String(wp.name || ('Waypoint ' + (idx + 1))))
        .replace('{coords}', lat.toFixed(5) + ', ' + lon.toFixed(5));
    }
    _toast('📍 ' + lat.toFixed(5) + ', ' + lon.toFixed(5), 'info');
    return true;
  }

  function _renderWaypointMarkers() {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    // Remove previous marker group
    if (mi._mpWpGroup) { try { mi.removeLayer(mi._mpWpGroup); } catch (_) {} }
    var wps = _panelState.waypoints;
    if (!wps.length) { mi._mpWpGroup = null; return; }
    var group = L.layerGroup();
    var COLORS = { origin: 'var(--success, #10b981)', dest: 'var(--mp-dest, #e67e22)', waypt: 'var(--accent-blue, #3b82f6)' };
    // Every route waypoint renders a marker (the Types map filter was
    // removed); markers keep the waypoint's ORIGINAL list index via _mpWpIdx
    // so right-click delete/edit still hits the right waypoint.
    var visible = wps;
    for (var w = 0; w < visible.length; w++) {
      var wp = visible[w];
      // POI visibility: the loop still walks the WHOLE list, so a skipped POI
      // costs its marker and nothing else — the position stays the original
      // one the right-click delete/edit bridge depends on (never re-indexed).
      if (!_poisVisible && !_isRoutingWaypoint(wp)) continue;
      // A route-tagged POI shares the POI pins and the POI filter; a ROUTING
      // stop never does (it is part of the route the user asked to see).
      if (!_isRoutingWaypoint(wp) && _isPoiTypeHidden(wp)) continue;
      // ...and it follows the POI NAME query for the same reason: the search
      // narrows the pins the POI tab lists, and a tagged stop is one of them.
      // A routing stop is still exempt — its marker belongs to the route.
      if (!_isRoutingWaypoint(wp) && !_poiNameMatches(wp.name)) continue;
      // A tagged place OUTSIDE the routing subset is a place, so the proximity
      // pill governs its pin too. A routing STOP never moves: the pill scopes
      // places, not the route.
      if (!_isRoutingWaypoint(wp) && !_poiPassesNearRoute(wp)) continue;
      // visible == all waypoints (Types filter removed), so index == position
      var wpOrigIdx = w;
      // The marker's colour is the stop's ROLE — the role is explicit state
      // (see _syncRouteRoles), so a POI parked last keeps the POI colour it is
      // drawn with instead of being painted as the destination.
      var color = COLORS[wp.type] || COLORS.waypt;
      var markerNum = w + 1;
      // Point-type icon marker (landmark, water, camp…) when the waypoint has
      // a type set; otherwise fall back to the numbered badge. Tooltip shows
      // the order number + the type label when set.
      var ptInfo = _pointTypeInfo(wp);
      // The FIRST and LAST waypoints carry their role emojis (⛳ start, 🏁
      // destination) like the sidebar rows do — the role wins over the
      // point-type icon so the route's ends stay instantly recognizable
      // (user request). Middle waypoints keep their type icon / number.
      // Resolved BEFORE the label: the old order read isFirstWp/isLastWp
      // before their own `var` assignments, so the no-name fallback always
      // said "Waypoint N".
      var isFirstWp = wp.type === 'origin';
      var isLastWp = wp.type === 'dest';
      var roleLabel = isFirstWp
        ? _t('panel.map.startWaypoint', 'Start')
        : (isLastWp ? _t('panel.map.destinationWaypoint', 'Destination')
          : (_t('panel.map.waypointLabel', 'Waypoint') + ' ' + markerNum));
      // On the chip, whose fill IS the role colour, the mark stays dark.
      var roleIcon = isFirstWp ? _mpStartGlyph(16, '#0b0f19') : (isLastWp ? '🏁' : null);
      // A typed waypoint draws its type's STROKE glyph and takes its type's
      // tint (user request 2026-11-27), so the chip's colour and its glyph come
      // from the same catalog entry the type picker and the places rail read.
      var markerIcon = roleIcon || (ptInfo ? ptInfo.svg : null);
      var markerColor = (!roleIcon && ptInfo && ptInfo.tint) ? ptInfo.tint : color;
      var wpLabel = wp.name || roleLabel;
      // Hover tooltip: name + type only. Tap/click opens the full rich card.
      var hoverType = ptInfo ? ptInfo.label : ((isFirstWp || isLastWp) ? roleLabel : '');
      var markerTip = _escM(wpLabel) + (hoverType && hoverType !== wpLabel ? '<span class="mp-wp-hover-type"> · ' + _escM(hoverType) + '</span>' : '');
      var richTip = (window.mapLeaflet && typeof window.mapLeaflet.waypointTooltipHtml === 'function')
        ? window.mapLeaflet.waypointTooltipHtml({
            name: wpLabel,
            type: ptInfo ? ptInfo.label : roleLabel,
            nameIcon: markerIcon,
            typeIcon: ptInfo ? ptInfo.icon : null,
            actions: !_readOnlyMode,
            removeLabel: _isRoutingWaypoint(wp) ? _t('panel.map.removeWaypoint', 'Remove waypoint') : _t('panel.map.removePoi', 'Remove POI'),
            lat: wp.lat,
            lon: wp.lon,
            distanceKm: w > 0 ? _haversineKm(visible[w - 1].lat, visible[w - 1].lon, wp.lat, wp.lon) : null,
            fromHomeKm: _homeDistanceKm(wp.lat, wp.lon),
            elev: typeof wp.elev === 'number' ? wp.elev : null,
            prevElev: (w > 0 && typeof visible[w - 1].elev === 'number') ? visible[w - 1].elev : null
          })
        : markerTip;
      // Label is tap/hover-only (user request): a pinned chip sat over the map
      // next to every marker.
      // DRAGGABLE AT CREATION. Leaflet only builds `marker.dragging` for a marker
      // created with the option, so enabling it later (see the group wiring
      // below) found nothing to enable and every chip stayed put (user report
      // 2026-12-05: "allow me to drag positions"). The DROP is handled by that
      // group wiring — one path, `_moveStopTo`.
      var marker = window.mapLeaflet.makeWaypointMarker(L, wp.lat, wp.lon, markerNum, markerColor, markerIcon, markerTip, { permanent: false, direction: 'top', offset: [0, -10] }, { draggable: _canDragMarkers() });
      marker._mpWpIdx = wpOrigIdx;  // ORIGINAL waypoints index for right-click delete (visible array is filtered)
      marker._mpHoverTip = markerTip;
      marker._mpRichTip = richTip;
      marker.on('tooltipclose', function () {
        if (this._mpHoverTip && typeof this.setTooltipContent === 'function') {
          try { this.setTooltipContent(this._mpHoverTip); } catch (_) {}
        }
        this._mpTipPinned = false;
      });
      // Click on an EXISTING waypoint marker → highlight that waypoint in the
      // sidebar list so it can be edited (rename/type), instead of letting the
      // click bubble to the map and placing a NEW draft waypoint on top of the
      // same spot (user request). stopPropagation keeps the map's click handler
      // (setPendingWaypoint) from firing.
      marker.on('click', function (e) {
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        if (_readOnlyMode || _panelState.view === 'condensed') return;
        var clickIdx = this._mpWpIdx;
        _selectWaypointInSidebar(clickIdx);
        // A tap/click PINS the label card: the pointer has to be able to travel
        // from the marker onto the card's action button, and only the pin buys
        // that time (the hover rule closes an unpinned card on mouseout). One
        // card at a time — _openWaypointMarkerTooltip closes (and unpins) the
        // others, which is also what a sidebar row tap does.
        this._mpTipPinned = true;
        _openWaypointMarkerTooltip(clickIdx);
        // Also open the waypoint's context menu (Set type is the FIRST item)
        // so editing the waypoint type is one click away from the map
        // (user request: clicking an existing waypoint offers type editing).
        var _wrap = (_slotEl || document).querySelector('.mp-wp-ctx-wrap[data-wp-idx="' + clickIdx + '"]');
        if (_wrap) {
          var _pop = _wrap.querySelector('.mp-wp-ctx-popover');
          var _btn = _wrap.querySelector('.mp-wp-ctx-btn');
          if (_pop && _btn) _wpTogglePopover(_wrap, _pop, _btn, true);
        }
      });
      // Unpin whenever the card goes away for any reason (another marker, a map
      // click, a map rebuild) so a stale flag can never keep one sticky.
      marker.on('tooltipclose', function () { this._mpTipPinned = false; });
      // Right-click on waypoint marker → show context popover with delete option
      marker.on('contextmenu', function (e) {
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        // The marker-stored index (not the loop var — closure bug) is the same
        // one the label card's "more options" button passes, and both open the
        // panel-owned menu (see _openWaypointMenu on why not #map-ctx-popover).
        _openWaypointMenu(this._mpWpIdx, typeof this.getElement === 'function' ? this.getElement() : null);
      });
      // The label card's footer button opens that SAME menu (user request), so a
      // touch user does not have to know the right-click gesture exists. Wired
      // on every open because Leaflet builds the tooltip DOM lazily.
      if (!_readOnlyMode) {
        // `this` is the marker, so the index comes from the marker itself (a
        // loop var would be shared by every marker once the loop ends).
        marker.on('tooltipopen', function () { _wireWaypointTipMenu(this, this._mpWpIdx); });
      }
      group.addLayer(marker);
    }
    group.addTo(mi);
    mi._mpWpGroup = group;
    // DRAG TO MOVE A WAYPOINT (user request 2026-11-29). Enabled after the group
    // is on the map, because Leaflet only builds `marker.dragging` when the
    // marker is added to one. EVERY marker this group draws is draggable — a
    // typed stop's point type is a category tag on THIS route's waypoint, not a
    // saved-place record (those are drawn by _renderPoiMarkers and stay put), so
    // there is nothing here that a drag would move out of sync. Read-only and
    // condensed surfaces never enable it at all.
    if (_canDragMarkers()) {
      group.eachLayer(function (layer) {
        var dragWp = _panelState.waypoints[layer._mpWpIdx];
        if (!dragWp || !layer.dragging) return;
        layer.dragging.enable();
        layer.on('dragstart', function () {
          // A pinned label card and an open menu are positioned for the OLD
          // spot; close them so nothing keeps pointing at a coordinate this
          // stop no longer has.
          _closeWaypointCards(null);
          _closePoiTypePopover(false);
          _closeWpMenu(false);
        });
        layer.on('dragend', function () { _moveStopTo(this, this.getLatLng()); });
      });
    }
    // A pinned card is dismissed by a click anywhere else (touch fires no
    // mouseout at all, so this is the only reliable way out there). Wired once
    // per map instance, like the route step label's dismissal.
    if (mi._mpWpCardDismissWired !== true) {
      mi._mpWpCardDismissWired = true;
      mi.on('click', function () { _closeWaypointCards(null); });
    }
    // Apply marker colors via CSS custom properties (after they're in DOM)
    window.mapLeaflet.applyMarkerColors(group);
  }

  /** Open the shared waypoint context menu (the map's right-click popover) for
   *  waypoint `w`, positioned at `latlng` (defaults to the waypoint's own
   *  coordinates). ONE definition: the marker's `contextmenu` event and the
   *  label card's "More options" button both come through here, so the menu
   *  cannot offer a different set of actions depending on how it was opened. */
  /** Name the shared map menu's delete item for the target the menu is on.
   *
   *  The item belongs to MapView's markup (hardcoded English, and the SAME word
   *  for both targets), but only the panel knows WHAT the menu was opened on —
   *  so the panel writes the label, exactly as it already writes the header
   *  above it. The two targets must not say the same thing: one removes a stop
   *  from the route, the other a saved place from the library, and the
   *  confirmation behind each says so. Rewritten on every open (the dictionary
   *  is read then), the 🗑️ span untouched — it carries U+FE0F.
   *  ONE writer for both openers, so the labels cannot drift apart. */
  function _setMapCtxDeleteLabel(text, i18nKey) {
    var popover = document.getElementById('map-ctx-popover');
    var item = popover ? popover.querySelector('[data-ctx-action="delete-waypoint"]') : null;
    if (!item || !text) return false;
    // Prefer the explicit label span (data-i18n); fall back to the last direct
    // child span that isn't the icon, then to a trailing text node. Updating the
    // data-i18n key keeps locale reapply in sync and avoids duplicate text.
    var label = item.querySelector('[data-i18n]');
    if (!label) {
      var spans = item.querySelectorAll('span');
      for (var s = spans.length - 1; s >= 0; s--) {
        if (spans[s].getAttribute('aria-hidden') !== 'true') { label = spans[s]; break; }
      }
    }
    if (label) {
      if (i18nKey) label.setAttribute('data-i18n', i18nKey);
      else label.removeAttribute('data-i18n');
      label.textContent = text;
      return true;
    }
    var nodes = item.childNodes || [];
    for (var i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i] && nodes[i].nodeType === 3 && String(nodes[i].nodeValue).trim()) {
        nodes[i].nodeValue = ' ' + text;
        return true;
      }
    }
    if (item.appendChild && document.createTextNode) {
      item.appendChild(document.createTextNode(' ' + text));
      return true;
    }
    return false;
  }

  function _openWaypointCtxPopover(w, latlng) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    var wp = _panelState.waypoints[w];
    if (!mi || !wp) return false;
    var popover = document.getElementById('map-ctx-popover');
    if (!popover) return false;
    // Opening on an EXISTING waypoint is editing it — the "Add as Waypoint"
    // item makes no sense here (you're already on one), so hide it. The
    // bare-map right-click handler re-shows it.
    var addBtn = popover.querySelector('[data-ctx-action="add-waypoint"]');
    if (addBtn) addBtn.style.display = 'none';
    var addPoiBtn = popover.querySelector('[data-ctx-action="add-poi"]');
    if (addPoiBtn) addPoiBtn.style.display = 'none';
    // Show the "Edit type" item (first in the menu, above Copy Coordinates).
    // Hidden by the bare-map right-click handler; user request.
    var editTypeBtn = popover.querySelector('[data-ctx-action="edit-waypoint-type"]');
    if (editTypeBtn) editTypeBtn.style.display = '';
    var delBtn = popover.querySelector('[data-ctx-action="delete-waypoint"]');
    if (delBtn) delBtn.style.display = '';
    // …and the item says what it removes HERE: this menu is on a route stop.
    _setMapCtxDeleteLabel(_t('panel.map.removeWaypoint', 'Remove waypoint'), 'panel.map.removeWaypoint');
    // Show "Clear waypoint type" only when the waypoint actually has one;
    // otherwise keep it hidden (it shares the _mpCtxWpIdx delete bridge).
    var clearTypeBtn = popover.querySelector('[data-ctx-action="clear-waypoint-type"]');
    if (clearTypeBtn) clearTypeBtn.style.display = (wp.pointType || wp.customPointType) ? '' : 'none';
    // Set bridge so the click handler knows which waypoint to delete. Clearing
    // the POI target here is what keeps the two kinds from ever overlapping:
    // whichever menu was opened LAST is the one the actions apply to.
    _ctxPoiId = null;
    window._mpCtxWpIdx = w;
    var coordEl = document.getElementById('map-ctx-coords');
    if (coordEl) coordEl.textContent = wp.name || ('Waypoint ' + (w + 1));
    // Position + show popover
    var target = latlng || [wp.lat, wp.lon];
    var pt = mi.latLngToContainerPoint(target);
    popover.style.left = pt.x + 'px';
    popover.style.top = pt.y + 'px';
    if (typeof window !== 'undefined' && window.globalT) {
      popover.querySelectorAll('[data-i18n]').forEach(function (n) { var k = n.getAttribute('data-i18n'); if (k) n.textContent = window.globalT(k, n.textContent); });
      popover.querySelectorAll('[data-i18n-aria-label]').forEach(function (n) { var k = n.getAttribute('data-i18n-aria-label'); if (k) n.setAttribute('aria-label', window.globalT(k, n.getAttribute('aria-label') || '')); });
    }
    popover.classList.remove('hidden');
    return true;
  }

  /** Open the shared map context menu on a GLOBAL POI (a saved place, not a
   *  route waypoint). Same popover, same actions — only the target differs, so
   *  the two entry points (the marker's right-click and the label card's
   *  "More options" button) cannot offer different action sets.
   *
   *  The popover bridges a NUMERIC target only (window._mpCtxWpIdx, read back by
   *  MapView), so a POI is addressed with POI_CTX_SENTINEL and `_ctxPoiId` says
   *  which one. That keeps the public MapPanel methods MapView already calls
   *  (removeWaypoint / editWaypointType / clearWaypointType) as the single
   *  action path — no second bridge, no parallel handler in MapView. */
  function _openPoiCtxPopover(id, latlng) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    var poi = _findPoi(id);
    if (!mi || !poi) return false;
    var popover = document.getElementById('map-ctx-popover');
    if (!popover) return false;
    // A POI is already a place: "Add as Waypoint" and "Edit waypoint type"
    // (which edits the ROUTE stop at an index) make no sense here. Delete +
    // clear-type stay, and the header names the target so it is unambiguous
    // which menu is open.
    var addBtn = popover.querySelector('[data-ctx-action="add-waypoint"]');
    if (addBtn) addBtn.style.display = 'none';
    var addPoiBtn = popover.querySelector('[data-ctx-action="add-poi"]');
    if (addPoiBtn) addPoiBtn.style.display = 'none';
    var editTypeBtn = popover.querySelector('[data-ctx-action="edit-waypoint-type"]');
    if (editTypeBtn) editTypeBtn.style.display = '';
    var delBtn = popover.querySelector('[data-ctx-action="delete-waypoint"]');
    if (delBtn) delBtn.style.display = '';
    // …and the item says what it removes HERE: this menu is on a saved place,
    // whose removal takes it out of the library for every route.
    _setMapCtxDeleteLabel(_t('panel.map.removePoi', 'Remove POI'), 'panel.map.removePoi');
    var clearTypeBtn = popover.querySelector('[data-ctx-action="clear-waypoint-type"]');
    if (clearTypeBtn) clearTypeBtn.style.display = (poi.pointType || poi.customPointType) ? '' : 'none';
    _ctxPoiId = id;
    window._mpCtxWpIdx = POI_CTX_SENTINEL;
    var coordEl = document.getElementById('map-ctx-coords');
    if (coordEl) coordEl.textContent = poi.name || _t('panel.map.poiLabel', 'POI');
    var target = latlng || [poi.lat, poi.lon];
    var pt = mi.latLngToContainerPoint(target);
    popover.style.left = pt.x + 'px';
    popover.style.top = pt.y + 'px';
    if (typeof window !== 'undefined' && window.globalT) {
      popover.querySelectorAll('[data-i18n]').forEach(function (n) { var k = n.getAttribute('data-i18n'); if (k) n.textContent = window.globalT(k, n.textContent); });
      popover.querySelectorAll('[data-i18n-aria-label]').forEach(function (n) { var k = n.getAttribute('data-i18n-aria-label'); if (k) n.setAttribute('aria-label', window.globalT(k, n.getAttribute('aria-label') || '')); });
    }
    popover.classList.remove('hidden');
    return true;
  }

  /** Close every waypoint label card in the group (clearing its pinned flag),
   *  optionally sparing one marker. ONE card at a time is this panel's rule:
   *  a marker tap, a sidebar row tap, and a click elsewhere all converge here. */
  function _closeWaypointCards(except) {
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || !mi._mpWpGroup || typeof mi._mpWpGroup.eachLayer !== 'function') return;
    mi._mpWpGroup.eachLayer(function (layer) {
      if (!layer || layer === except) return;
      layer._mpTipPinned = false;
      if (typeof layer.closeTooltip === 'function') { try { layer.closeTooltip(); } catch (_) {} }
    });
  }

  /* ── The waypoint ACTION MENU, owned by this panel ──────────────────────
     The label card's "More options" button (and a marker right-click) used to
     open `#map-ctx-popover` — markup that lives in MapView.html, which the
     build serves as /fragments/map-view.html and only injects when the legacy
     full-screen map modal opens. On the workspace shell that host is normally
     absent, so the button closed the card and opened NOTHING (user report
     2026-11-29: "more option shows nothing"). The panel now draws the menu
     itself, at the marker, offering the actions it can execute on its own —
     the same set the sidebar row offers. */
  var _wpMenuEl = null;
  var _wpMenuAnchorEl = null;

  function _wpMenuDocClick(e) {
    if (!_wpMenuEl) return;
    var target = e && e.target;
    if (!target) return;
    if (_wpMenuEl.contains && _wpMenuEl.contains(target)) return;
    if (_wpMenuAnchorEl && target === _wpMenuAnchorEl) return;
    _closeWpMenu(false);
  }

  function _wpMenuDocKey(e) {
    if (!e || e.key !== 'Escape') return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    _closeWpMenu(true);
  }

  /** Dismiss the menu, optionally handing focus back to what opened it. */
  function _closeWpMenu(refocus) {
    var el = _wpMenuEl;
    var anchor = _wpMenuAnchorEl;
    _wpMenuEl = null;
    _wpMenuAnchorEl = null;
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('click', _wpMenuDocClick, true);
      document.removeEventListener('keydown', _wpMenuDocKey);
    }
    if (el && el.parentNode) { try { el.parentNode.removeChild(el); } catch (_) { /* already gone */ } }
    if (refocus && anchor && anchor.isConnected && typeof anchor.focus === 'function') {
      try { anchor.focus({ preventScroll: true }); } catch (_) { /* detached */ }
    }
  }

  /** Open the waypoint action menu next to the marker for `idx`. Returns true
   *  when a menu is now on screen. `anchorEl` is only the element focus returns
   *  to on Escape — the position always comes from the waypoint's coordinates,
   *  because the label card that can open this menu is torn down first. */
  function _openWaypointMenu(idx, anchorEl) {
    if (_readOnlyMode || _panelState.view === 'condensed') return false;
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    var wp = _panelState.waypoints[idx];
    if (!mi || !wp || typeof document === 'undefined' || !document.body) return false;
    _closeWpMenu(false);
    var label = wp.name || (_t('panel.map.waypointLabel', 'Waypoint') + ' ' + (idx + 1));
    var el = document.createElement('div');
    el.className = 'mp-wp-ctx-popover mp-wp-menu';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', label);
    el.innerHTML = '<div class="mp-wp-menu-head">' + _escM(label) + '</div>'
      + '<button type="button" class="mp-wp-ctx-item" role="menuitem" data-mp-wp-menu="type">'
      + '<span class="mp-wp-ctx-ico" aria-hidden="true">' + _mpSvg('edit','') + '</span><span class="mp-wp-ctx-label">' + _escM(_t('map.ctx.editType', 'Edit type')) + '</span></button>'
      + '<button type="button" class="mp-wp-ctx-item" role="menuitem" data-mp-wp-menu="copy">'
      + '<span class="mp-wp-ctx-ico" aria-hidden="true">' + _mpSvg('copy','') + '</span><span class="mp-wp-ctx-label">' + _escM(_t('map.ctx.copyCoords', 'Copy Coordinates')) + '</span></button>'
      + '<button type="button" class="mp-wp-ctx-item" role="menuitem" data-mp-wp-menu="maps">'
      + '<span class="mp-wp-ctx-ico" aria-hidden="true">' + _mpSvg('external','') + '</span><span class="mp-wp-ctx-label">' + _escM(_t('map.ctx.googleMaps', 'See on Google Maps')) + '</span></button>'
      + '<button type="button" class="mp-wp-ctx-item is-danger" role="menuitem" data-mp-wp-menu="remove">'
      + '<span class="mp-wp-ctx-ico" aria-hidden="true">' + _mpSvg('trash','') + '</span><span class="mp-wp-ctx-label">' + _escM(_t('panel.map.removeWaypoint', 'Remove waypoint')) + '</span></button>';
    // Measured off-screen first so the clamp below uses the real size.
    el.style.left = '-9999px';
    el.style.top = '-9999px';
    document.body.appendChild(el);
    _wpMenuEl = el;
    _wpMenuAnchorEl = anchorEl || null;
    var buttons = el.querySelectorAll('[data-mp-wp-menu]');
    for (var b = 0; b < buttons.length; b++) {
      buttons[b].addEventListener('click', function (ev) {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var act = this.getAttribute('data-mp-wp-menu');
        var coords = wp.lat.toFixed(5) + ', ' + wp.lon.toFixed(5);
        if (act === 'copy') {
          var announce = function () {
            _toast(_t('toast.map.coordsCopiedText', '{coords}').replace('{coords}', coords), 'success');
          };
          try {
            if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(coords).then(announce, announce);
            } else announce();
          } catch (_) { announce(); }
          _closeWpMenu(false);
          return;
        }
        if (act === 'type') {
          // The picker hangs off the pressed item's own rect (a point anchor),
          // because the card this menu replaced is already closed.
          var rect = typeof this.getBoundingClientRect === 'function' ? this.getBoundingClientRect() : null;
          _closeWpMenu(false);
          _openPoiTypePicker(null, _waypointTypeTarget(idx), rect ? { anchorRect: rect } : {});
          return;
        }
        if (act === 'maps') {
          _closeWpMenu(false);
          if (typeof window !== 'undefined' && typeof window.open === 'function') {
            window.open('https://www.google.com/maps?q=' + wp.lat + ',' + wp.lon, '_blank', 'noopener,noreferrer');
          }
          return;
        }
        if (act === 'remove') {
          _closeWpMenu(false);
          _requestDeleteWaypoint(idx);
        }
      });
    }
    // Position above/below the marker, clamped into the viewport like every
    // other floating surface in this panel.
    var container = typeof mi.getContainer === 'function' ? mi.getContainer() : null;
    var hostRect = container && container.getBoundingClientRect ? container.getBoundingClientRect() : { left: 0, top: 0 };
    var pt = mi.latLngToContainerPoint([wp.lat, wp.lon]);
    var w = el.offsetWidth || 208;
    var h = el.offsetHeight || 190;
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
    var x = hostRect.left + pt.x - (w / 2);
    var y = hostRect.top + pt.y + 16;
    if (vw) x = Math.max(8, Math.min(x, vw - w - 8));
    if (vh && y + h > vh - 8) y = Math.max(8, hostRect.top + pt.y - h - 16);
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('click', _wpMenuDocClick, true);
      document.addEventListener('keydown', _wpMenuDocKey);
    }
    var first = el.querySelector('[data-mp-wp-menu]');
    if (first && typeof first.focus === 'function') {
      try { first.focus({ preventScroll: true }); } catch (_) { /* focus is best-effort */ }
    }
    return true;
  }

  /** Wire the waypoint label card's footer button to that context menu. Runs
   *  on every `tooltipopen` (Leaflet builds the tooltip DOM lazily and drops it
   *  on close) with a per-button guard so a re-opened card never stacks a
   *  second listener. The click is stopped here on purpose: the map's own click
   *  handler would otherwise drop a DRAFT waypoint under the menu. */
  function _wireWaypointTipMenu(marker, idx) {
    // Hover-close override: the card is interactive now (it carries actions),
    // so while it is PINNED the pointer must be allowed to travel onto it.
    marker.off('mouseout');
    marker.on('mouseout', function () {
      if (this._mpTipPinned) return;
      if (typeof this.closeTooltip === 'function') this.closeTooltip();
    });
    var tip = marker && typeof marker.getTooltip === 'function' ? marker.getTooltip() : null;
    var el = tip && typeof tip.getElement === 'function' ? tip.getElement() : null;
    if (!el || typeof el.querySelectorAll !== 'function') return;
    var buttons = el.querySelectorAll('[data-mp-wp-tip-action]');
    for (var i = 0; i < buttons.length; i++) {
      (function (btn) {
        if (btn._mpMenuWired) return;
        btn._mpMenuWired = true;
        btn.addEventListener('click', function (ev) {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var action = btn.getAttribute('data-mp-wp-tip-action') || '';
          var wp = _panelState.waypoints[idx];
          if (action === 'menu') {
            if (typeof marker.closeTooltip === 'function') { try { marker.closeTooltip(); } catch (_) {} }
            _openWaypointMenu(idx, typeof marker.getElement === 'function' ? marker.getElement() : null);
            return;
          }
          if (!wp) return;
          if (action === 'type') {
            if (typeof marker.closeTooltip === 'function') { try { marker.closeTooltip(); } catch (_) {} }
            var anchor = _slotEl && _slotEl.querySelector ? _slotEl.querySelector('.mp-stop[data-wp-idx="' + idx + '"] .mp-stop-name, .mp-poi[data-wp-idx="' + idx + '"] .mp-poi-name') : null;
            _openPointTypePicker(idx, anchor || (typeof marker.getElement === 'function' ? marker.getElement() : null));
            return;
          }
          if (action === 'copy') {
            var coords = wp.lat.toFixed(5) + ', ' + wp.lon.toFixed(5);
            var announce = function () { _toast(_t('toast.map.coordsCopiedText', '{coords}').replace('{coords}', coords), 'success'); };
            try {
              if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(coords).then(announce, announce);
              } else announce();
            } catch (_) { announce(); }
            return;
          }
          if (action === 'maps') {
            window.open('https://www.google.com/maps/search/?api=1&query=' + wp.lat + ',' + wp.lon, '_blank', 'noopener');
            return;
          }
          if (action === 'remove') {
            if (typeof marker.closeTooltip === 'function') { try { marker.closeTooltip(); } catch (_) {} }
            if (_isRoutingWaypoint(wp) && _routingWaypointCount() <= 2) {
              _toast(_t('panel.map.waypointLimitReached', 'A route needs at least 2 stops.'), 'warn');
              return;
            }
            _requestWaypointRemoval(idx);
          }
        });
      })(buttons[i]);
    }
  }

  // Open a waypoint's map tooltip by sidebar list index (user request: tapping
  // a row centers the map AND reveals the label). The markers are rebuilt on
  // every render, so the group is scanned by its stored _mpWpIdx rather than
  // cached per index. Only one label is left open — Leaflet keeps
  // non-permanent tooltips on the map until something explicitly closes them.
  function _openWaypointMarkerTooltip(idx) {
    var wanted = parseInt(idx, 10);
    if (isNaN(wanted)) return;
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || !mi._mpWpGroup || typeof mi._mpWpGroup.eachLayer !== 'function') return;
    mi._mpWpGroup.eachLayer(function (layer) {
      if (!layer || layer._mpWpIdx == null) return;
      if (String(layer._mpWpIdx) === String(wanted)) {
        if (layer._mpRichTip && typeof layer.setTooltipContent === 'function') {
          try { layer.setTooltipContent(layer._mpRichTip); } catch (_) { /* best-effort */ }
        }
        layer._mpTipPinned = true;
        if (typeof layer.openTooltip === 'function') {
          try { layer.openTooltip(); } catch (_) { /* label is best-effort */ }
        }
        _wireWaypointTipMenu(layer, wanted);
      } else if (typeof layer.closeTooltip === 'function') {
        layer._mpTipPinned = false;  // only the card just opened stays pinned
        if (layer._mpHoverTip && typeof layer.setTooltipContent === 'function') {
          try { layer.setTooltipContent(layer._mpHoverTip); } catch (_) {}
        }
        try { layer.closeTooltip(); } catch (_) { /* nothing to close */ }
      }
    });
  }

  // Highlight a waypoint in the sidebar list when its marker is clicked on
  // the map (user request): select the row so the user can edit it
  // (rename / set type), and scroll it into view if the list is long.
  function _selectWaypointInSidebar(idx) {
    if (typeof idx !== 'number' || idx < 0) return;
    var routeStopsEl = _slotEl ? _slotEl.querySelector('#mp-route-stops') : null;
    var poiListEl = _slotEl ? _slotEl.querySelector('#mp-poi-list') : null;
    var items = [];
    if (routeStopsEl) items = items.concat(Array.prototype.slice.call(routeStopsEl.querySelectorAll('.mp-stop')));
    if (poiListEl) items = items.concat(Array.prototype.slice.call(poiListEl.querySelectorAll('.mp-poi')));
    for (var s = 0; s < items.length; s++) {
      var rowIdx = parseInt(items[s].getAttribute('data-wp-idx'), 10);
      var isSel = !isNaN(rowIdx) && rowIdx === idx;
      items[s].classList.toggle('selected', isSel);
      if (isSel && typeof items[s].scrollIntoView === 'function') {
        try { items[s].scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
      }
    }
    // Focus the route stop or POI so keyboard editing is a keystroke away
    var selected = (_slotEl || document).querySelector('.mp-stop.selected, .mp-poi.selected');
    if (selected && typeof selected.focus === 'function') {
      try { selected.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  // ── Call i18n resolution on a container ──
  // The global walker handles [data-i18n] → textContent. We also resolve
  // data-i18n-aria-label → aria-label and data-i18n-placeholder → placeholder
  // manually since the walker doesn't support those patterns.
  function _applyI18n(container) {
    if (!container) return;
    // Delegate to the standard global walker for [data-i18n] textContent
    if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
      try { window.globalReapplyI18n(container); } catch (_) {}
    }
    // Manually resolve data-i18n-aria-label and data-i18n-placeholder
    var ariaEls = container.querySelectorAll ? container.querySelectorAll('[data-i18n-aria-label]') : [];
    for (var ai = 0; ai < ariaEls.length; ai++) {
      var key = ariaEls[ai].getAttribute('data-i18n-aria-label');
      if (key) ariaEls[ai].setAttribute('aria-label', _t(key, ariaEls[ai].getAttribute('aria-label') || key));
    }
    var phEls = container.querySelectorAll ? container.querySelectorAll('[data-i18n-placeholder]') : [];
    for (var pi = 0; pi < phEls.length; pi++) {
      var phKey = phEls[pi].getAttribute('data-i18n-placeholder');
      if (phKey) phEls[pi].setAttribute('placeholder', _t(phKey, phEls[pi].getAttribute('placeholder') || phKey));
    }
  }

  // ── Real stats from waypoint elevation (user request) ──
  // Builds a PaceEngine-compatible elevation point list from the waypoints'
  // own .elev values (auto-fetch / import / ORS geometry). Used to compute a
  // real ascent and a gradient-adjusted walking duration for a fresh draw —
  // instead of the flat x25 m/km estimate.
  function _waypointElevPts(wps) {
    var pts = [];
    for (var i = 0; i < wps.length; i++) {
      var e = wps[i] && wps[i].elev;
      if (typeof e === 'number' && isFinite(e)) pts.push({ elev: e });
    }
    return pts;
  }

  // ── Haversine distance (km) ──
  // Straight-line distance from the reader's saved HOME BASE to a point on this
  // map — the number the pin cards state (user request: "in the popover we need
  // to include how far we are from the current user location"). null when no
  // home resolves, so the card simply does not carry the row rather than print
  // a distance to a fabricated base.
  function _homeDistanceKm(lat, lon) {
    var la = Number(lat), lo = Number(lon);
    if (!isFinite(la) || !isFinite(lo)) return null;
    var home = _mapPanelReadHome(null);
    var hla = home ? Number(home.lat) : NaN;
    var hlo = home ? Number(home.lon) : NaN;
    if (!isFinite(hla) || !isFinite(hlo)) return null;
    return _haversineKm(hla, hlo, la, lo);
  }

  function _haversineKm(lat1, lon1, lat2, lon2) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
        return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
      }
    } catch (_) {}
    // Last-resort inline fallback.
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ── Distance ALONG the drawn route ────────────────────────────────────
  // A stop's leg is what the traveller covers, not the chord between two pins:
  // on an imported track the start and finish sit 3.9 km apart across a 14.4 km
  // loop, and the row must state 14.4 km. When the mount carries route geometry
  // (an imported GPX/KML track, an ORS line) each stop is mapped to its nearest
  // vertex and the cumulative distance along the line is read there; with no
  // line the caller keeps the straight hop it has always used.
  /** Km along a list of [lat, lon] points (or Leaflet latlngs). */
  function _kmAlongLatLngs(points) {
    var list = Array.isArray(points) ? points : [];
    var km = 0;
    for (var i = 1; i < list.length; i++) {
      var a = list[i - 1], b = list[i];
      var alat = (a && typeof a.lat === 'number') ? a.lat : (a ? a[0] : NaN);
      var alon = (a && typeof a.lng === 'number') ? a.lng : (a ? a[1] : NaN);
      var blat = (b && typeof b.lat === 'number') ? b.lat : (b ? b[0] : NaN);
      var blon = (b && typeof b.lng === 'number') ? b.lng : (b ? b[1] : NaN);
      if (![alat, alon, blat, blon].every(function (v) { return typeof v === 'number' && isFinite(v); })) continue;
      km += _haversineKm(alat, alon, blat, blon);
    }
    return km;
  }

  /** Which kind of line the list is describing right now, or '' when there is
   *  no line at all (nothing to say about a total that is only straight hops). */
  function _mpJoinKind() {
    if (_routeFeature) return 'routed';
    if (_fallbackJoinKind) return _fallbackJoinKind;
    if (_mapJoinInfo && _mapJoinInfo.km > 0) return _mapJoinInfo.routed ? 'routed' : 'straight';
    return '';
  }

  /** The total the LAST stop row shows, measured along the drawn line when one
   *  exists. Null means "use the route/straight arithmetic as before". */
  function _mpJoinTotalKm() {
    if (_routeFeature) return null;          // the route line owns its total
    if (_fallbackJoinKm != null) return _fallbackJoinKm;
    if (_mapJoinInfo && _mapJoinInfo.km > 0) return _mapJoinInfo.km;
    return null;
  }

  /** The little "via mapped paths" / "straight line" chip beside the total —
   *  now HIDDEN (user request 2026-12-08). It described how the line was
   *  derived rather than anything the walker can act on, and in an area with no
   *  path geometry it read as a promise the line did not keep. The line itself
   *  still says the same thing where it matters: solid follows ways, dashed
   *  cuts across. `_mpJoinKind()` is unchanged for the callers that need the
   *  distinction (the dash, the tooltip, the total). */
  function _mpJoinKindBadge() {
    return '';
  }

  function _routePathCumulativeKm() {
    var coords = (_routeFeature && _routeFeature.geometry
      && Array.isArray(_routeFeature.geometry.coordinates))
      ? _routeFeature.geometry.coordinates : [];
    if (coords.length < 2) return null;
    var cum = [0];
    for (var i = 1; i < coords.length; i++) {
      cum.push(cum[i - 1] + _haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]));
    }
    return { coords: coords, cum: cum };
  }
  function _routeIndexAtStop(path, wp) {
    if (!path || !wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') return -1;
    var latScale = 111320;
    var lonScale = 111320 * Math.cos(wp.lat * Math.PI / 180);
    var best = -1, bestD2 = Infinity;
    for (var i = 0; i < path.coords.length; i++) {
      var c = path.coords[i];
      var dLat = (c[1] - wp.lat) * latScale;
      var dLon = (c[0] - wp.lon) * lonScale;
      var d2 = dLat * dLat + dLon * dLon;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    return best;
  }
  /** Km along `path` at the vertex nearest `wp`, or null when there is no line.
   *  Planar distance (metres, scaled at the stop's latitude) instead of a
   *  haversine per vertex: a 1,000-point track times a 1,000-stop route would
   *  otherwise run a million trig calls on every repaint. */
  function _routeKmAtStop(path, wp) {
    if (!path || !wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') return null;
    var best = _routeIndexAtStop(path, wp);
    return best >= 0 ? path.cum[best] : null;
  }

  function _clearStopHighlight() {
    try {
      if (_stopHighlightLayer && _stopHighlightLayer.remove) _stopHighlightLayer.remove();
    } catch (_) {}
    _stopHighlightLayer = null;
  }

  function _highlightStopSection(wpIdx) {
    _clearStopHighlight();
    var wps = _panelState && Array.isArray(_panelState.waypoints) ? _panelState.waypoints : [];
    var idx = parseInt(wpIdx, 10);
    if (isNaN(idx) || idx < 0 || idx >= wps.length) return;
    var wp = wps[idx];
    var map = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
    var L = (typeof window !== 'undefined') ? window.L : null;
    var path = _routePathCumulativeKm();

    // Find routing stop neighbors for section highlighting.
    var routing = [];
    for (var i = 0; i < wps.length; i++) { if (_isRoutingWaypoint(wps[i])) routing.push(i); }
    var rPos = routing.indexOf(idx);
    var fromIdx = -1, toIdx = -1;
    if (rPos > 0) { fromIdx = routing[rPos - 1]; toIdx = idx; }
    else if (rPos === 0 && routing.length > 1) { fromIdx = idx; toIdx = routing[1]; }

    if (path && L && map && fromIdx >= 0 && toIdx >= 0) {
      var a = _routeIndexAtStop(path, wps[fromIdx]);
      var b = _routeIndexAtStop(path, wps[toIdx]);
      if (a >= 0 && b >= 0 && a !== b) {
        var start = Math.min(a, b), end = Math.max(a, b);
        var seg = [];
        for (var si = start; si <= end; si++) {
          var c = path.coords[si];
          if (c && typeof c[1] === 'number' && typeof c[0] === 'number') seg.push([c[1], c[0]]);
        }
        if (seg.length >= 2) {
          try {
            _stopHighlightLayer = L.polyline(seg, {
              color: '#22d3ee', weight: 6, opacity: 0.95, lineCap: 'round', lineJoin: 'round'
            }).addTo(map);
            if (typeof _stopHighlightLayer.bringToFront === 'function') _stopHighlightLayer.bringToFront();
            if (typeof map.fitBounds === 'function' && typeof _stopHighlightLayer.getBounds === 'function') {
              var bounds = _stopHighlightLayer.getBounds();
              if (bounds && typeof bounds.isValid === 'function' ? bounds.isValid() : true) {
                map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16, duration: 0.6 });
              }
            }
            _openWaypointMarkerTooltip(String(idx));
            return;
          } catch (_) { _clearStopHighlight(); }
        }
      }
    }

    // Fallback: zoom to waypoint.
    if (wp && typeof wp.lat === 'number' && typeof wp.lon === 'number' && map && typeof map.flyTo === 'function') {
      map.flyTo([wp.lat, wp.lon], 15, { duration: 0.6 });
    }
    _openWaypointMarkerTooltip(String(idx));
  }

  // ── Geocode via Nominatim and fly the map to the result ──
  /** The sidebar search box, wired for BOTH modes (called from the shared READ
   *  block above the viewer return). Both gestures — Enter in the field and the
   *  GO button — run the ONE lookup, so they can never diverge. */
  function _wireSearch(slotEl) {
    var searchInput = slotEl.querySelector('#mp-search');
    if (searchInput) {
      searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          var q = searchInput.value.trim();
          if (!q) return;
          _geocodeAndFly(q, searchInput);
        }
      });
    }
    var goBtn = slotEl.querySelector('#mp-search-go');
    if (goBtn) {
      goBtn.addEventListener('click', function () {
        if (!searchInput) return;
        var q = searchInput.value.trim();
        if (!q) return;
        _geocodeAndFly(q, searchInput);
      });
    }
  }

  function _geocodeAndFly(query, inputEl) {
    var icoEl = _slotEl ? _slotEl.querySelector('.mp-search-wrap .search-ico') : null;
    var _stopSpinner = function () { if (icoEl) icoEl.classList.remove('loading'); };
    if (icoEl) icoEl.classList.add('loading');
    // A VIEWER looks a place up; it does not adopt it. `_geocodedName` is the
    // panel's own place (it seeds the header's "Home base" line, the route
    // default title and the next geocode pass), so writing a lookup result into
    // it would silently rename the thing the viewer is showing. The fly-to and
    // the toast are the whole viewer contract.
    var _readOnlyLookup = _readOnlyMode;

    // Fast path: parse coordinate input like "40.4168, -3.7038" without hitting
    // Nominatim. The PARSE is the owner's (`RouteUiHelpers.coordinatePair`); the
    // range guard is local, because the search box must reject an impossible
    // pair with its own message rather than fly the map there. This panel
    // carried its own regex, and its rule — comma, semicolon or space between
    // the numbers — was not the rule the rest of the app used, so the same
    // string could fly the map on one surface and read as a place name on
    // another.
    var RU_pair = (typeof window !== 'undefined' && window.RouteUiHelpers
      && typeof window.RouteUiHelpers.coordinatePair === 'function')
      ? window.RouteUiHelpers.coordinatePair(query) : null;
    if (RU_pair) {
      var cLat = RU_pair.lat;
      var cLon = RU_pair.lon;
      if (!isNaN(cLat) && !isNaN(cLon) && cLat >= -90 && cLat <= 90 && cLon >= -180 && cLon <= 180) {
        var cName = cLat.toFixed(4) + ', ' + cLon.toFixed(4);
        if (!_readOnlyLookup) _geocodedName = cName;
        if (window.mapLeaflet && window.mapLeaflet.mapInstance
          && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
          window.mapLeaflet.mapInstance.flyTo([cLat, cLon], 13, { duration: 1.5 });
        }
        if (!_readOnlyLookup) _setHeaderSub(cName);
        if (inputEl) { inputEl.value = ''; inputEl.blur(); }
        _stopSpinner();
        _toast(cName, 'success');
        return;
      } else {
        // Coord format matched but values out of range — don't hit Nominatim
        _stopSpinner();
        _toast(_t('panel.map.badCoords', 'Invalid coordinates (lat ±90, lon ±180)'), 'warn');
        if (inputEl) { inputEl.value = ''; inputEl.blur(); }
        return;
      }
    }

    // Nominatim path
    _toast(_t('panel.map.searching', 'Searching…'), 'info');
    var url = 'https://nominatim.openstreetmap.org/search?q='
      + encodeURIComponent(query) + '&format=json&limit=1';
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.setRequestHeader('User-Agent', 'UL-Trip-Planner/1.0');
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.timeout = 8000;
      xhr.onload = function () {
        _stopSpinner();
        if (xhr.status !== 200) {
          _toast(_t('panel.map.searchError', 'Location not found'), 'warn');
          return;
        }
        try {
          var results = JSON.parse(xhr.responseText);
          if (!results || !results.length) {
            _toast(_t('panel.map.noResults', 'No results for that location'), 'warn');
            return;
          }
          var r = results[0];
          var lat = parseFloat(r.lat);
          var lon = parseFloat(r.lon);
          if (isNaN(lat) || isNaN(lon)) {
            _toast(_t('panel.map.searchError', 'Location not found'), 'warn');
            return;
          }
          var name = r.display_name.split(',')[0];
          if (!_readOnlyLookup) _geocodedName = name;  // persist across re-renders
          // Fly the Leaflet map to the result
          if (window.mapLeaflet && window.mapLeaflet.mapInstance
            && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
            window.mapLeaflet.mapInstance.flyTo([lat, lon], 13, { duration: 1.5 });
          }
          // Update the header subtitle (an editor adopts the place; a viewer
          // only goes there — see _readOnlyLookup above)
          if (!_readOnlyLookup) _setHeaderSub(name);
          // Clear the input
          if (inputEl) { inputEl.value = ''; inputEl.blur(); }
          _toast(name, 'success');
        } catch (_) {
          _toast(_t('panel.map.searchError', 'Search failed'), 'warn');
        }
      };
      xhr.onerror = function () {
        _stopSpinner();
        _toast(_t('panel.map.searchFailed', 'Search failed — check connection'), 'warn');
      };
      xhr.ontimeout = function () {
        _stopSpinner();
        _toast(_t('panel.map.searchTimeout', 'Search timed out'), 'warn');
      };
      xhr.send();
    } catch (_) {
      _stopSpinner();
      _toast(_t('panel.map.searchError', 'Search unavailable'), 'warn');
    }
  }

  // ── Toast helper ──
  function _toast(msg, type) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type || 'info');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     MOUNT / RERENDER / UNMOUNT
     ═══════════════════════════════════════════════════════════════ */

  function mount(slotEl, props) {
    if (!slotEl) return;
    _slotEl = slotEl;
    // A CALLER CAN ASK FOR A TAB (user request 2026-11-27: the places rail's
    // "new place" CTA opens this panel "with Puntos selected automatically").
    // It goes through the same `_activateSidebarTab` as a press, so the tab's
    // aria state, persisted choice and count all agree. Never a silent write
    // when the caller asked for nothing: no prop, no move.
    if (props && (props.openTab === 'pois' || props.openTab === 'stops')) {
      try { _activateSidebarTab(props.openTab, false); } catch (_) { /* pre-render: the initial state already applies */ }
    }
    // Reset the map boot guard + pending init timer on every mount so a fresh
    // drill-in (Saved Routes → Edit) re-boots the map into its NEW DOM. Without
    // this, _mapInitialized stays true from the previous map session and
    // _initInlineMap early-returns, leaving the freshly rendered
    // #map-inline-container empty → blank map.
    _mapInitialized = false;
    clearTimeout(_initTimer);
    _initTimer = null;
    if (!_mounted) {
      _panelState.view = 'condensed';
      _mounted = true;
      // Restore persisted tile layer preference
      try {
        var savedTile = window.localStorage && window.localStorage.getItem('mp_activeTile');
        var savedOpt = savedTile ? _tileOption(savedTile) : null;
        if (savedOpt && savedOpt.id === savedTile) { _panelState.activeTileId = savedTile; }
      } catch (_) {}
      // A persisted (or default) id that is no longer configured adopts the
      // first configured tile — the same one the map actually draws.
      _resolvePanelTile();
    }
    // Load a saved route's waypoints + transport mode when opened from
    // SavedRoutesPanel (props.waypoints / props.transportMode). Replaces
    // any existing waypoints so the route is editable in the map panel.
    // Drill-in from SavedRoutesPanel "New Route": clear any stale module-level
    // drawing state (waypoints persist across mounts!) so the map starts blank
    // and the user places waypoints fresh. The CTA relabels to "Save Route".
    var wasReadOnlyMode = _readOnlyMode;
    _newRouteMode = (props && props.newRoute === true);
    _readOnlyMode = !!(props && props.readOnly === true) && !_newRouteMode;
    // Where this mount's sidebar starts (see _syncSidebarCollapsedToMode): a
    // viewer folds it to the rail so the map gets the width, an editor opens
    // with its route column out, and a stored choice always wins either way.
    _syncSidebarCollapsedToMode();
    // Reset per mount: only the viewer branch below may claim a route id, and a
    // later editable mount must never inherit a previous viewer's route.
    _viewerRouteId = null;
    _focusPois = [];
    if (wasReadOnlyMode && !_readOnlyMode && !_newRouteMode
        && !(props && Array.isArray(props.waypoints))) {
      // A normal map mount after the Favourite viewer starts clean instead of
      // inheriting its temporary reference markers.
      _panelState.waypoints = [];
      _routeFeature = null;
      _routeElevCoords = null;
      _routeLoadFromProps = false;
      // Not an edit drill-in — a later "draw + save" must create a NEW route.
      _editRouteId = null;
      _editRouteName = '';
      _routeTitle = '';
      _routeActivity = '';
    }
    // Snapshot (and consume) the previous session's "left with unsaved work"
    // flag before the branches below decide what this mount may keep.
    var _prevSessionHadUnsavedWork = _leftWithUnsavedWork;
    _leftWithUnsavedWork = false;
    if (_readOnlyMode) {
      // A viewer mount must never inherit a previous editable route from the
      // module singleton — but a route SUPPLIED by this mount (the trip map
      // preview's read-only drill-in passes routeFeature) must draw. Read only
      // props here, never stale singleton state (user report 2026-09: tapping
      // the trip map preview opened a blank full map because the supplied
      // geometry was dropped).
      _panelState.waypoints = [];
      _routeFeature = (props && props.routeFeature && props.routeFeature.geometry)
        ? props.routeFeature : null;
      _routeElevCoords = null;
      _routeLoadFromProps = false;
      _lastTransportMode = '';
      _pendingWaypoint = null;
      _clearPendingMarker();
      _editRouteId = null;
      _editRouteName = '';
      _routeTitle = '';
      _routeActivity = '';
      // Remember WHICH saved route this viewer shows, separately from the edit
      // target above (a viewer must never save over it): the More menu's
      // "Plan a trip" offers the same designer handoff Saved Routes runs.
      _viewerRouteId = (props && props.routeId) ? String(props.routeId) : null;
      if (props && Array.isArray(props.focusPois)) {
        for (var fpI = 0; fpI < props.focusPois.length; fpI++) {
          var fpSrc = props.focusPois[fpI];
          var fpLa = parseFloat(fpSrc && fpSrc.lat);
          var fpLo = parseFloat(fpSrc && fpSrc.lon);
          if (isFinite(fpLa) && isFinite(fpLo)) {
            // The place's TYPE rides along: the pin draws its icon, and a
            // water cache must not look like a generic dot on the full map.
            _focusPois.push({
              lat: fpLa, lon: fpLo, name: String((fpSrc && fpSrc.name) || ''),
              pointType: (fpSrc && fpSrc.pointType) || '',
              customPointType: (fpSrc && fpSrc.customPointType) || ''
            });
          }
        }
      }
      if (props && Array.isArray(props.waypoints)) {
        for (var ri = 0; ri < props.waypoints.length; ri++) {
          var readOnlyWp = props.waypoints[ri];
          var readOnlyLat = parseFloat(readOnlyWp && readOnlyWp.lat);
          var readOnlyLon = parseFloat(readOnlyWp && readOnlyWp.lon);
          if (isNaN(readOnlyLat) || isNaN(readOnlyLon)) continue;
          // Seeded through the SAME helper an editable mount uses. This branch
          // used to build the record by hand and, in doing so, dropped the POI
          // identity — `pointType` / `customPointType` / the legacy `routing`
          // flag (the exact loss _seedWaypoint exists to prevent). A saved route
          // with a water cache or a camp marker therefore opened in a viewer
          // with that place PROMOTED to a routing stop: it took a slot in the
          // route line and in the Stops list, and the viewer's own Stops/POIs
          // split had nothing left to file under POIs (user request: "we should
          // show the available POIs. if route is not loaded we do not show
          // Stops"). Only the ROLE is taken from the caller verbatim — and only
          // for a ROUTING point: a viewer is handed 'origin'/'dest' by whichever
          // surface opened it, but a caller that derives that role from ARRAY
          // POSITION (the Active Trip panel's `_atfRouteMapPoints`, the
          // single-location fallback below) would otherwise crown a tagged
          // place as an endpoint — listed under POIs yet painted ⛳/🏁, because
          // `_renderWaypointMarkers` gives the role icon priority over the
          // point-type icon. A POI is never an endpoint.
          var readOnlySeeded = _seedWaypoint({
            lat: readOnlyLat,
            lon: readOnlyLon,
            name: readOnlyWp.name || ('Location ' + (_panelState.waypoints.length + 1)),
            notes: readOnlyWp.notes,
            elev: readOnlyWp.elev,
            z: readOnlyWp.z,
            pointType: readOnlyWp.pointType,
            customPointType: readOnlyWp.customPointType,
            routing: readOnlyWp.routing
          }, _panelState.waypoints.length);
          if (readOnlyWp.type && _isRoutingWaypoint(readOnlySeeded)) {
            readOnlySeeded.type = readOnlyWp.type;
          }
          _panelState.waypoints.push(readOnlySeeded);
        }
      }
    } else if (_newRouteMode) {
      _panelState.waypoints = [];
      _routeFeature = null;
      _routeElevCoords = null;
      _geocodedName = '';
      _editRouteName = '';
      _lastTransportMode = (props && props.transportMode) || 'walk';
      _pendingWaypoint = null;
      _clearPendingMarker();
      _editRouteId = null;
      _editRouteName = '';
      _routeTitle = props.routeName != null ? String(props.routeName) : '';
      _routeActivity = props.activity || '';
      // Favourites/Discovery "Create route" seed the map with the selected
      // location as the first waypoint ({lat, lon, name, type:'origin'}).
      // The blank-start case (SavedRoutes "New Route") passes an EMPTY
      // array, so seeding from props.waypoints preserves both flows.
      if (props && Array.isArray(props.waypoints) && props.waypoints.length) {
        for (var nrwi = 0; nrwi < props.waypoints.length; nrwi++) {
          var nrwp = props.waypoints[nrwi];
          if (!nrwp || typeof nrwp.lat !== 'number' || typeof nrwp.lon !== 'number') continue;
          _panelState.waypoints.push(_seedWaypoint(nrwp, nrwi));
        }
        // The ROLE is derived AFTER the seed, never from this array's index: a
        // seeded POI at either end stays a POI.
        _syncRouteRoles();
      }
      // Snapshot the seeded/blank start so back/exit warns about unsaved
      // waypoint additions on a FRESH route too (user request: creating a
      // route, adding waypoints, then back/exit silently dropped everything).
      _originalWaypoints = _snapshotWaypoints(_panelState.waypoints);
    } else if (props && Array.isArray(props.waypoints) && props.waypoints.length) {
      // Editable drill-in (SavedRoutesPanel / designer route picker): keep
      // the route's id + name so a later save OVERRIDES the saved route
      // instead of creating a duplicate (single source of truth).
      _editRouteId = props.routeId ? String(props.routeId) : null;
      _editRouteName = props.routeName != null ? String(props.routeName) : (_editRouteName || '');
      _routeTitle = _editRouteName || _routeTitle || '';
      _routeActivity = props.activity || _routeActivity || '';
      _routeLoadFromProps = true;
      var _wps = [];
      for (var wi = 0; wi < props.waypoints.length; wi++) {
        var _wp = props.waypoints[wi];
        if (!_wp || typeof _wp.lat !== 'number' || typeof _wp.lon !== 'number') continue;
        _wps.push(_seedWaypoint(_wp, wi));
      }
      _panelState.waypoints = _wps;
      // Roles are derived from the routing subset, not from position (see
      // _seedWaypoint for why the tags ride along).
      _syncRouteRoles();
      if (props.transportMode) _lastTransportMode = props.transportMode;
      // Restore the saved route geometry (polyline + details) when present
      if (props.routeFeature && props.routeFeature.geometry) {
        _routeFeature = props.routeFeature;
      } else {
        _routeFeature = null;
      }
      // Snapshot the original waypoints so back/close can warn on unsaved edits.
      _originalWaypoints = _snapshotWaypoints(_panelState.waypoints);
    } else {
      // A mount with NO route context at all — the rail's Map tab, the
      // dashboard home-base card, any plain `mountPanel('map')` — is a
      // "show me the map" request, not a continuation of the last session.
      // Retire the previous session's working route so a CLOSED route is never
      // drawn again under a preview (user report: "if we just did a route in
      // the create route mapview, then we go to the dashboard … that route
      // can't be shown if we are just seeing the map").
      //
      // An UNFINISHED draft is left alone: refresh() and a goBack() into this
      // same session re-mount with no props, and those must keep the user's
      // work. Only a session with nothing unsaved — a saved route, a pristine
      // one, a discarded one (see beforeShellNav) — is retired here. A session
      // that already UNMOUNTED reports its state through the captured flag,
      // because unmount clears the baseline _hasUnsavedChanges() needs.
      if (!_hasUnsavedChanges() && !_prevSessionHadUnsavedWork) _retireWorkingRoute();
      _originalWaypoints = null;
    }
    // The user's GLOBAL POI library — attached BEFORE the first render, so its
    // pins and rows are there from the start instead of popping in after a
    // server round-trip. Read-only viewers attach it too (user report
    // 2026-11-27: opening a saved route's "Ver ruta" showed a Puntos tab with
    // 0 places and "no points yet" while the route's own places exist): the
    // library is the user's, not the editor's, and the viewer's Puntos tab is
    // exactly where they expect to find it. `_poisVisible` still decides
    // whether the pins and rows appear, and every editing control stays gated
    // on `_readOnlyMode`.
    _attachPoiStore();
    // Subscribe to location changes (re-render non-map parts when home location updates)
    _locationUnsub();
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      _locationUnsub = window.globalLocationStore.onChange(function () {
        if (_slotEl && _slotEl.isConnected) {
          var home = _mapPanelReadHome(props);
          _rebuildNonMap(home);
        }
      });
    }
    // Observe the rail-sheet-wrapper for fullscreen class changes.
    // When the user clicks the sheet's expand button or mp-open-full-btn,
    // we switch to the full embedded view (with sidebar, waypoints, etc.).
    _observeSheetFullscreen();
    // Sync initial view with the sheet's CURRENT fullscreen state (mirrors
    // SavedRoutesPanel) so a drill-in from a full SavedRoutes panel opens
    // the map full — the observer only fires on class CHANGES, so an
    // already-full wrapper would otherwise leave us stuck in condensed.
    var _wrInit = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    // An editable drill-in (Saved Routes → Edit/New Route: real waypoints or
    // newRoute, and not a read-only Favourites viewer) must ALWAYS open the
    // FULL canvas so the collapsible/expandable sidebar (search, waypoints,
    // actions) is present. Relying only on the wrapper-fullscreen check can
    // race a sheet that mounts just after this sync, leaving the panel stuck
    // in the condensed card — which shows the map but NO #mp-sidebar.
    var _isEditDrillIn = !!props && !_readOnlyMode
      && (_newRouteMode || (Array.isArray(props.waypoints) && props.waypoints.length >= 2));
    var _isReadOnlyRouteDrillIn = !!props && _readOnlyMode
      && ((Array.isArray(props.waypoints) && props.waypoints.length >= 2)
        || (props.routeFeature && props.routeFeature.geometry
          && Array.isArray(props.routeFeature.geometry.coordinates)
          && props.routeFeature.geometry.coordinates.length >= 2));
    if (_isEditDrillIn || _isReadOnlyRouteDrillIn
        || (_wrInit && _wrInit.classList && _wrInit.classList.contains('fullscreen'))) {
      _panelState.view = 'full';
    }
    // Only a caller that explicitly asks for route-live mode gets the HUD; a
    // plain map edit keeps its toolbar-only chrome.
    _routeLiveProps = (props && props.routeLive === true) ? props : null;
    _render(_mapPanelReadHome(props));
    // Fresh drill-in from SavedRoutesPanel "New Route": one-shot hint so the
    // user knows the map is in add-waypoint mode.
    if (_newRouteMode && typeof _toast === 'function') {
      setTimeout(function () {
        _toast(_t('panel.map.clickMapHint', 'click map to add'), 'info');
      }, 400);
    }
    // Return-to-caller: when this map was opened as a "Create route" drill-in
    // from a detail subpanel (Favourites/Discovery), DISMISSING the map
    // (✕/ESC) restores the item detail the route was created from — after the
    // unsaved-changes confirmation (user request).
    _returnToCaller = (props && typeof props.onMapClosed === 'function') ? props.onMapClosed : null;
    // Unsaved-changes guard: the SHELL asks this panel before it leaves it
    // (beforeShellNav, in the panel object below) so BOTH fresh "New Route"
    // draws and saved-route edits warn before back/exit drops unsaved
    // waypoints (user request: creating a route, adding waypoints, then
    // back/exit lost everything with no warning). Read-only viewers skip the
    // guard (nothing to lose). The warning therefore lands BEFORE the sheet
    // animates or tears down, not after.
    // beforeunload is defensive-guarded so sandbox/test windows without
    // addEventListener don't crash; real browsers always have it.
    if (!_readOnlyMode && typeof window !== 'undefined'
        && typeof window.addEventListener === 'function') {
      window.addEventListener('beforeunload', _beforeUnloadHandler = function (e) {
        if (_hasUnsavedChanges()) {
          e.preventDefault();
          e.returnValue = '';
        }
      });
    }
  }

  var _sheetObserver = null;
  var _sheetRefitTimer = null;  // late fallback for the sheet transition refit
  // ── Leaving the condensed card is a VIEWER transition (user request) ──
  /** The condensed card is a PREVIEW of a location / route, never an editing
   *  surface — so EVERY way it expands opens the map READ-ONLY. The flag is set
   *  BEFORE the full render, because every reader of it (the `.mp-readonly-mode`
   *  root class, the sidebar gate, `map-readonly` on the map host) is read at
   *  render time. The three affordances all route here: the card's own "Open Full
   *  Map Canvas" CTA and a press on the thumbnail go through
   *  _expandCondensedCard(); the sheet's own ⛶ fullscreen button is caught by
   *  _observeSheetFullscreen's class transition (the class IS the trigger, so one
   *  rule covers it without a second listener).
   *
   *  The editable canvas is still one press away and never needs this path: the
   *  rail's Map tool and Saved Routes → New/Edit route mount the panel with
   *  view='full' (and no readOnly) directly, and every later mount re-reads
   *  `readOnly` from its props — so this flag is per-EXPANSION, not sticky. */
  function _viewerOnExpand() {
    if (_panelState.view === 'full') return;   // nothing to expand
    // ...but a session with something to EDIT is not a preview. The sheet's ⛶
    // button also COLLAPSES an editor to the inspector slot (that is how the
    // condensed view is reached from an edit drill-in), so re-expanding must
    // hand the user their route back — the editing kit, the commit CTA and the
    // leave guard — instead of silently converting the editor into a viewer.
    // A fresh "New Route", an existing route being edited, or any unsaved stop
    // change all mean "this is work in progress", never "this is a thumbnail".
    if (_newRouteMode || _editRouteId || _routeLoadFromProps || _hasUnsavedChanges()) return;
    _readOnlyMode = true;
    // Same starting point a viewer mount gets — a read-only drill-in is a
    // viewer, whether it arrived from a fresh mount or from this expansion.
    _syncSidebarCollapsedToMode();
  }

  /** Expand the condensed card into the full canvas.
   *  With a rail sheet available it flips the wrapper's fullscreen class and
   *  lets _observeSheetFullscreen do the view switch + the post-animation refit
   *  exactly once (the same mechanism the sheet's own expand button uses). A
   *  bare slot with no sheet has no observer to do that, so it switches in
   *  place — which is also the case where the old handler silently did nothing
   *  (a CTA that could not work at all). */
  function _expandCondensedCard() {
    if (!_slotEl || _panelState.view === 'full') return;
    _viewerOnExpand();
    var wrapper = _slotEl.closest ? _slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper && wrapper.classList) {
      if (!wrapper.classList.contains('fullscreen')) {
        wrapper.classList.add('fullscreen');
        return;
      }
    }
    _panelState.view = 'full';
    _rerender();
  }

  function _observeSheetFullscreen() {
    // Disconnect previous observer if any
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} }
    if (!_slotEl) return;
    // Walk up to find .rail-sheet-wrapper
    var wrapper = _slotEl.closest ? _slotEl.closest('.rail-sheet-wrapper') : null;
    if (!wrapper) return;
    var MO = window.MutationObserver;
    if (!MO) return;
    // Blank-map prevention (user request: edit/create sometimes opens the map
    // empty): the fullscreen flip animates the sheet's size, and bootInlineMap's
    // timed invalidateSize retries (50/200/450ms) can ALL fire while the
    // container is still mid-animation — so the base tiles render at a stale
    // (0 or partial) size and stay blank. Re-measure + refit once the sheet's
    // transition ACTUALLY ends, with a late fallback for environments where
    // transitionend never fires.
    function _refitAfterSheetAnimation() {
      // Re-frame the route so tiles re-render at the real, final container
      // size. Prefers the drawn route polyline when present (editing a saved
      // route with routeFeature geometry keeps the fit ON the route), falling
      // back to the waypoint marker group (fresh draw / favourites viewer).
      _fitMapToRoute();
    }
    function _armSheetTransitionRefit() {
      // One-shot transitionend → refit; guard so repeated open/close flips
      // don't stack handlers on the wrapper.
      wrapper.removeEventListener('transitionend', _refitAfterSheetAnimation);
      wrapper.addEventListener('transitionend', _refitAfterSheetAnimation, { once: true });
      clearTimeout(_sheetRefitTimer);
      // Fallback: if the animation is very long / no transitionend (e.g.
      // reduced-motion), refit on a delayed timer once the container is static.
      _sheetRefitTimer = setTimeout(_refitAfterSheetAnimation, 900);
    }
    _sheetObserver = new MO(function (mutations) {
      for (var m = 0; m < mutations.length; m++) {
        if (mutations[m].attributeName === 'class') {
          var isNowFullscreen = wrapper.classList.contains('fullscreen');
          if (isNowFullscreen && _panelState.view !== 'full') {
            // Sheet expanded → switch to full embedded view. Expanding a
            // CONDENSED card is a viewer transition (see _viewerOnExpand):
            // this is the path the sheet's own ⛶ button takes, and it must
            // agree with the card's CTA and the thumbnail press.
            _viewerOnExpand();
            _mapInitialized = false;
            if (window.MapService && typeof window.MapService.close === 'function') {
              try { window.MapService.close(); } catch (_) {}
            }
            _panelState.view = 'full';
            _rerender();
            _armSheetTransitionRefit();
          } else if (!isNowFullscreen && _panelState.view !== 'condensed') {
            // Sheet collapsed → back to condensed
            _mapInitialized = false;
            if (window.MapService && typeof window.MapService.close === 'function') {
              try { window.MapService.close(); } catch (_) {}
            }
            _panelState.view = 'condensed';
            _rerender();
            clearTimeout(_sheetRefitTimer);
          }
        }
      }
    });
    try { _sheetObserver.observe(wrapper, { attributes: true, attributeFilter: ['class'] }); } catch (_) {}
  }

  // ON-ROUTE MODE state: the props that asked for the HUD (null when this mount
  // is a plain map), and the live HUD handle. The HUD is re-mounted after every
  // `_render` because a view switch rewrites `.mp-full` from scratch.
  var _routeLiveProps = null;
  var _routeLiveHud = null;

  function _teardownRouteLiveHud() {
    if (_routeLiveHud && typeof _routeLiveHud.destroy === 'function') {
      try { _routeLiveHud.destroy(); } catch (_) {}
    }
    _routeLiveHud = null;
    try {
      var old = (_slotEl && typeof _slotEl.querySelector === 'function') ? _slotEl.querySelector('.rl-host') : null;
      if (old && old.parentNode) old.parentNode.removeChild(old);
    } catch (_) {}
  }

  // A place checked in from the map is a LOGGED stop: it goes through the one
  // writer, under its own `poi:` id namespace, so the route progress engines
  // (which count waypoint ids) are untouched by it while the trail record still
  // shows the walker actually stood there.
  function _routeLiveCheckIn(props, target) {
    var wc = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!wc || typeof wc.checkIn !== 'function') return { ok: false };
    var p = props || {};
    var routeKey = _routeLiveKey(p);
    try {
      if (target && target.kind === 'poi') {
        var pid = String(target.id || target.name || '').trim();
        if (!pid) return { ok: false };
        return wc.checkIn(null, null, {
          waypoints: [], totalWps: 0, wpId: 'poi:' + pid,
          lat: Number(target.lat), lon: Number(target.lon),
          routeKey: routeKey, since: p.liveSince
        }) || { ok: false };
      }
      var idx = Number(target && target.index);
      var wps = (_panelState && Array.isArray(_panelState.waypoints) && _panelState.waypoints.length)
        ? _panelState.waypoints : (Array.isArray(p.waypoints) ? p.waypoints : []);
      if (!isFinite(idx) || idx < 0 || !wps.length) return { ok: false };
      return wc.checkIn(null, null, {
        waypoints: wps, index: idx, totalWps: wps.length,
        routeKey: routeKey, since: p.liveSince
      }) || { ok: false };
    } catch (_) { return { ok: false }; }
  }

  // Take back the LAST check-in for this route, through the store's own
  // correction API (`removeCheckin` + `saveCheckins`, which announces the write
  // so every reader re-reads). Only the last: an earlier record with later ones
  // above it is a re-order, not a correction.
  function _routeLiveUndo(props) {
    var wc = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!wc || typeof wc.loadCheckins !== 'function' || typeof wc.saveCheckins !== 'function'
        || typeof wc.removeCheckin !== 'function') return false;
    var p = props || {};
    var key = _routeLiveKey(p);
    try {
      var list = wc.loadCheckins(window.localStorage, key) || [];
      if (!list.length) return false;
      var last = list[list.length - 1];
      if (!last || last.wpId == null) return false;
      var next = wc.removeCheckin(list, { wpId: last.wpId, routeKey: key, timestamp: last.timestamp });
      if (!Array.isArray(next) || next.length === list.length) return false;
      wc.saveCheckins(next, window.localStorage);
      return true;
    } catch (_) { return false; }
  }

  function _routeLiveKey(props) {
    var p = props || {};
    if (p.routeKey != null && String(p.routeKey) !== '' && String(p.routeKey) !== 'default') return String(p.routeKey);
    try {
      // The draft comes from the app's OWN reader (`window.atReadTripDraft`, the
      // seam every other panel uses). It read `window.tdGetDraft`, which nothing
      // in the codebase defines — so a mount that did not pass `routeKey`
      // resolved to 'default' and the HUD looked for its check-ins in a bucket
      // no check-in was ever written to (user report: the trip's stops still
      // asked to be checked in after the trip said 1/2 checked in).
      var draft = null;
      if (typeof window !== 'undefined') {
        if (typeof window.atReadTripDraft === 'function') draft = window.atReadTripDraft();
        else if (typeof window.globalGetDesignerDraft === 'function') draft = window.globalGetDesignerDraft();
      }
      if (draft && window.RouteUiHelpers && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
        return window.RouteUiHelpers.activeRouteKey(draft);
      }
      if (draft && draft.routeId) return String(draft.routeId);
    } catch (_) {}
    if (p.routeKey != null && String(p.routeKey) !== '') return String(p.routeKey);
    return 'default';
  }

  function _routeLiveState(props) {
    var p = props || {};
    var wps = (_panelState && Array.isArray(_panelState.waypoints) && _panelState.waypoints.length)
      ? _panelState.waypoints : (Array.isArray(p.waypoints) ? p.waypoints : []);
    var checkins = Array.isArray(p.checkins) ? p.checkins : [];
    var wc = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var routeKey = _routeLiveKey(p);
    // The store, not `null` (user report: the HUD's ordered rows still said
    // "Heading to Ciudadreal — Check in" after the trip had checked it in,
    // while the trip panel showed 1/2). `loadCheckins(null, key)` reads no store
    // at all — it returns an empty list, so every render started from zero
    // progress and offered the first stop again. Every other caller passes
    // `window.localStorage`; this one did not, and the shared event
    // (`td:waypoint-checkin`) could therefore only ever repaint the same empty
    // answer.
    var _store = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
    if (_store && wc && typeof wc.loadCheckins === 'function') {
      try { checkins = wc.loadCheckins(_store, routeKey) || checkins; } catch (_) {}
    }
    // The progress engine states a remaining DISTANCE only from per-leg km
    // (`legsKm`); the caller's total cannot be split into legs without
    // pretending. When the caller has no legs, the stop-to-stop great-circle
    // distance is used — a real measurement of the remaining hops, which is what
    // the HUD's "Quedan" says.
    var legsKm = Array.isArray(p.routeLegsKm) ? p.routeLegsKm : null;
    if (!legsKm) {
      legsKm = [];
      var ok = wps.length > 1;
      for (var li = 0; ok && li < wps.length - 1; li++) {
        var a = wps[li] || {};
        var b = wps[li + 1] || {};
        var dM = routeLiveDistanceM(a, b);
        if (dM == null || dM <= 0) { ok = false; break; }
        legsKm.push(dM / 1000);
      }
      if (!ok) legsKm = null;
    }
    var progress = null;
    try {
      progress = buildTrailProgress({
        waypoints: wps,
        checkins: checkins,
        since: p.liveSince,
        legsKm: legsKm
      });
    } catch (_) { progress = null; }
    // The stop IDs are the CHECK-IN STORE's own rule (`WaypointCheckins.waypointId`),
    // exactly the ids the card's rows and `buildTrailProgress` use — the HUD
    // resolves none of them itself, so its numbered list and the card's list are
    // the same list.
    var stopIds = [];
    var stopNames = [];
    for (var si = 0; si < wps.length; si++) {
      var wid = null;
      try { wid = (wc && typeof wc.waypointId === 'function') ? wc.waypointId(wps[si], si) : null; } catch (_) { wid = null; }
      stopIds.push(wid == null ? ('wp-' + si) : String(wid));
      stopNames.push(String((wps[si] && wps[si].name) || ''));
    }
    return {
      waypoints: wps,
      progress: progress,
      stopIds: stopIds,
      stopNames: stopNames,
      // A record is a record: a POI check-in is not counted by the route
      // progress, but it IS something "take back" can remove.
      canUndo: Array.isArray(checkins) && checkins.length > 0,
      since: p.liveSince,
      tripStartMs: p.liveSince,
      planKm: p.routeDistanceKm,
      planMin: p.planDurationMin,
      pois: Array.isArray(p.livePois) ? p.livePois : []
    };
  }

  /**
   * Mount the on-route HUD into `root` for `props`.
   *
   * The ONE implementation of the surface: the full map mounts it over
   * `.mp-full`, and the Active Trip's canvas card mounts the SAME HUD into its
   * thumbnail (user request: "show the same on-route HUD on the Active Trip
   * canvas map") through `window.MapPanel.mountRouteLive`, so the two surfaces
   * cannot state different paces or offer different check-ins.
   *
   * `opts.allowFollow === false` hides the follow toggle: a non-interactive
   * thumbnail has nothing to centre.
   *
   * @param {Element} root   container the HUD is written into
   * @param {Object}  props  { waypoints, routeKey, liveSince, routeLegsKm,
   *                          planDurationMin, livePois }
   * @param {Object}  [opts] { allowFollow }
   * @returns {Object|null} the HUD handle (render/destroy)
   */
  function mountRouteLive(root, props, opts) {
    if (!root || !props) return null;
    var o = opts || {};
    var allowFollow = o.allowFollow !== false;
    // The caller's props are a LIVE view: a mounted HUD outlives a trip edit, and
    // it used to keep the snapshot it was mounted with, so a re-routed trip kept
    // listing the stops it started with. `setProps` swaps them and re-renders —
    // no remount, which would drop focus from the button just pressed.
    var liveProps = props;
    var handle;
    try {
      handle = attachRouteLiveHud({
        root: root,
        t: _t,
        document: (typeof document !== 'undefined') ? document : null,
        gps: (typeof window !== 'undefined') ? window.TripDialedGps : null,
        allowFollow: allowFollow,
        getState: function () { return _routeLiveState(liveProps); },
        // Centring is not "follow me": a place chip centres the map on its pin
        // even in the Active Trip thumbnail, where the follow toggle is hidden
        // (it has nothing to follow). `allowFollow` gates the BUTTON only.
        onCenter: function (pos) {
          // Centre through the panel's own Leaflet instance: the map is a
          // singleton owned by mapLeaflet.js, and the user's dot is on it.
          try {
            var mi = (window.mapLeaflet && window.mapLeaflet.mapInstance) || null;
            if (!mi || !pos || !isFinite(pos.lat) || !isFinite(pos.lon)) return;
            var zoom = (typeof mi.getZoom === 'function' && mi.getZoom() >= 15) ? mi.getZoom() : 15;
            if (typeof mi.setView === 'function') mi.setView([pos.lat, pos.lon], zoom, { animate: true });
            // Brief glow on the focused POI so the eye lands on it.
            try {
              var Lg = (typeof window !== 'undefined') ? window.L : null;
              if (Lg && typeof Lg.marker === 'function' && typeof Lg.divIcon === 'function') {
                var glow = Lg.marker([pos.lat, pos.lon], {
                  interactive: false,
                  icon: Lg.divIcon({
                    className: '',
                    html: '<span data-td-poi-glow="1" style="display:block;width:30px;height:30px;border-radius:50%;box-shadow:0 0 0 2px rgba(34,211,238,.9),0 0 18px 8px rgba(34,211,238,.35);"></span>',
                    iconSize: [30, 30],
                    iconAnchor: [15, 15]
                  })
                }).addTo(mi);
                var gel = glow.getElement && glow.getElement();
                var gspan = gel && gel.querySelector ? gel.querySelector('[data-td-poi-glow]') : null;
                if (gspan && gspan.animate) {
                  gspan.animate([
                    { transform: 'scale(0.7)', opacity: 0.9 },
                    { transform: 'scale(1.7)', opacity: 0 }
                  ], { duration: 900, iterations: 3, easing: 'ease-out' });
                }
                setTimeout(function () { try { mi.removeLayer(glow); } catch (_) {} }, 2600);
              }
            } catch (_) {}
          } catch (_) {}
        },
        onCheckIn: function (target) { return _routeLiveCheckIn(liveProps, target); },
        onUndo: function () { return _routeLiveUndo(liveProps); },
        // The canonical place identity, read from the shared catalog the pins
        // themselves use — one glyph/tint per point type, never a private map.
        placeIcon: function (key, size) { return _mpTypeSvg(key, size || 15); },
        placeTint: function (key) {
          var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
          try { return (RU && typeof RU.pointTypeTint === 'function') ? (RU.pointTypeTint(_mpTypeKeyFor(key)) || '') : ''; } catch (_) { return ''; }
        }
      });
    } catch (_) { return null; }
    if (handle) {
      handle.setProps = function (next) {
        if (next && typeof next === 'object') liveProps = next;
        try { handle.render(); } catch (_) {}
      };
    }
    return handle;
  }

  function _mountRouteLiveHud() {
    var props = _routeLiveProps;
    if (!props || !_slotEl || typeof document === 'undefined') return;
    // THE MAP, not the panel: `.mp-full` also holds the details strip with the
    // elevation profile, so anchoring the HUD to the panel covered it (user
    // report). Inside the map container the HUD floats over the tiles and ends
    // above the strip, which keeps both readable.
    var host = null;
    try {
      host = _slotEl.querySelector('#map-inline-container')
        || _slotEl.querySelector('.mp-map')
        || _slotEl.querySelector('.mp-full')
        || _slotEl;
    } catch (_) { host = null; }
    // Still mounted where it belongs: hand it the new props instead of
    // rebuilding. A rebuild drops focus from the button just pressed and
    // restarts the HUD's own track and follow state — every panel re-render used
    // to do exactly that. `_render` wipes `innerHTML` first, so a replaced map
    // fails this test and the HUD IS rebuilt.
    if (_routeLiveHud && _routeLiveHud.root && host && host.contains && host.contains(_routeLiveHud.root)) {
      if (typeof _routeLiveHud.setProps === 'function') _routeLiveHud.setProps(props);
      else { try { _routeLiveHud.render(); } catch (_) {} }
      try { _renderTrailFromFixes(); } catch (_) {}
      return;
    }
    _teardownRouteLiveHud();
    try {
      var box = document.createElement('div');
      box.className = 'rl-host';
      host.appendChild(box);
      _routeLiveHud = mountRouteLive(box, props, { allowFollow: true });
    } catch (_) { _routeLiveHud = null; }
    // Draw the walk so far immediately, outside the HUD's own try: waiting for
    // the next GPS fix left the on-route map without the recorded path for as
    // long as the phone was still (user report).
    try { _renderTrailFromFixes(); } catch (_) {}
  }

  function _render(home) {
    if (!_slotEl) return;
    // Remove stale document-level popover listeners from prior render
    for (var d = 0; d < _docListeners.length; d++) {
      try { document.removeEventListener('click', _docListeners[d]); } catch (_) {}
    }
    _docListeners = [];
    _wpCtxCloser = null;
    // Shared rescue (mapLeaflet.js) — move the singleton modal back to body
    // before innerHTML destroys the old DOM (blank-map prevention).
    if (window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    var isFull = _panelState.view === 'full';
    // _buildCondensedHtml OWNS the `.mp-condensed` root (getContent() returns it
    // verbatim), so the sheet wrapper must not add a second one: nested copies
    // applied the card's padding + gap twice, inset and spacing doubled.
    _slotEl.innerHTML = isFull ? _buildFullHtml(home) : ('<div class="sheet-condensed">' + _buildCondensedHtml(home) + '</div>');
    _applyI18n(_slotEl);
    // User request: when the full map renders inside an inspector rail sheet
    // that has a .rail-sheet-head, move the map's toolbar header INTO that
    // shared head chrome (one header row, no duplicate in-body one). This
    // must run AFTER innerHTML so the transferred element exists, but BEFORE
    // bindEvents so the toolbar listeners attach to the live elements (the
    // popover/tile/transport bindings already resolve via _headerRoot()).
    // When NOT full, restore the sheet-head's default title block if this
    // panel had hidden it earlier (e.g. it owns a prior mount).
    if (isFull) _relocateHeaderToSheetHead();
    else {
      // Full → condensed (the sheet collapsed, or the reader pressed back): the
      // relocated .mp-header belonged to the FULL markup this render just
      // replaced. Leaving it in the shared head drew a SECOND header beside the
      // sheet's own ← / title / ✕ (user report: "if I go to the map view and go
      // back, the navigation bar shows like this"). It is removed, not moved
      // back into the card — the condensed card has no header of its own.
      _dropRelocatedHeader();
      _restoreSheetHeadTitleBlock();
    }
    bindEvents(_slotEl);
    // Preserve any in-flight route-file import overlay across a view-switch
    // re-render (innerHTML wipe above destroys the old .mp-full). The shared
    // RouteImporter flow re-appends itself into the fresh container.
    if (_importFlow && typeof _importFlow.render === 'function') {
      _importFlow.render(_slotEl.querySelector('.mp-full') || _slotEl);
    }
    _wireReliabilityStatus();
    if (isFull) {
      _renderWaypointList();
      _updateStats();
      _evaluateElevationVisibility();
      // Draw the profile from real per-waypoint elevation (imported routes /
      // saved-route edits) when no ORS geometry is cached yet.
      _renderElevationChart();
      // Re-place pending marker on the map after re-render (view switch)
      if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
        _placePendingMarker(_pendingWaypoint.lat, _pendingWaypoint.lon);
      }
      // Re-render route details after view switch (DOM was rebuilt from scratch)
      if (_routeFeature) _renderRouteDetails();
      _updateFooterState();
      // Re-render waypoint markers on the map after view switch
      _renderWaypointMarkers();
    }
    _initInlineMap(home);
    _startTrailAutoSync();
    // After the map exists: the route-live HUD draws over `.mp-full` and reads
    // the map instance only when it centres on a fix.
    _mountRouteLiveHud();
  }

  // Remove a header this panel relocated into the shared sheet head. Used when
  // the panel re-renders CONDENSED (the relocated header belonged to the full
  // markup that was just replaced). `unmount` uses `_restoreSheetHeadHeader`
  // instead: there the slot still exists for the next mount, so the header is
  // parked back inside it rather than dropped.
  function _dropRelocatedHeader() {
    var _panel = (_slotEl && typeof _slotEl.closest === 'function') ? _slotEl.closest('.rail-sheet-panel') : null;
    var _head = (_panel && typeof _panel.querySelector === 'function') ? _panel.querySelector('.rail-sheet-head') : null;
    var headerEl = (_head && typeof _head.querySelector === 'function') ? _head.querySelector('.mp-header') : null;
    if (headerEl && headerEl.parentNode) {
      try { headerEl.parentNode.removeChild(headerEl); } catch (_) {}
    }
    _headerHostEl = null;
  }

  // Restore the sheet-head's default title block if this panel hid it on a
  // previous mount, so a later panel's title text is visible again.
  function _restoreSheetHeadTitleBlock() {
    if (!_sheetHeadTitleHidden || !_slotEl || typeof _slotEl.closest !== 'function') return;
    var _panel = _slotEl.closest('.rail-sheet-panel');
    var _head = _panel && _panel.querySelector('.rail-sheet-head');
    var tb = _head && _head.querySelector('.h');
    if (tb) tb.style.display = '';
    _sheetHeadTitleHidden = false;
  }

  // The .mp-header (title + toolbar: tile / overlays / transport / ⋮) was
  // physically TRANSFERRED into the shared .rail-sheet-head while the map
  // owned the sheet. The sheet head is shell chrome that survives panel
  // switches (only .rail-sheet-body is cleared), so on unmount the header
  // must be moved back into _slotEl — otherwise the map toolbar stays in the
  // head and leaks into whichever panel opens next.
  function _restoreSheetHeadHeader() {
    if (!_slotEl || typeof _slotEl.querySelector !== 'function' || typeof document === 'undefined') return;
    var headerEl = _slotEl.querySelector('.mp-header');
    if (!headerEl) {
      // Relocated: the header currently lives inside the sheet head.
      if (typeof _slotEl.closest !== 'function') return;
      var _panel = _slotEl.closest('.rail-sheet-panel');
      var _head = (_panel && typeof _panel.querySelector === 'function') ? _panel.querySelector('.rail-sheet-head') : null;
      headerEl = (_head && typeof _head.querySelector === 'function') ? _head.querySelector('.mp-header') : null;
    }
    if (!headerEl) return;
    try {
      if (headerEl.parentNode && headerEl.parentNode !== _slotEl) {
        _slotEl.insertBefore(headerEl, _slotEl.firstChild);
      }
    } catch (_) { /* best-effort — the slot's innerHTML is cleared right after anyway */ }
  }

  // User request: when the full map renders inside an inspector rail sheet
  // (it is the .rail-sheet-body's mount target, so it can look UP to the
  // sheet chrome), move the map's own .mp-header into the shared
  // .rail-sheet-head. The header carries the title + the toolbar (tile /
  // overlays / transport / ⋮), so this yields ONE header row — the sheet's
  // default title block is hidden only while the map owns the head, then
  // restored. The in-body .mp-header is physically transferred (it is the
  // same element), so its live event listeners follow it. _headerHostEl
  // points bindings at the head afterwards.
  function _relocateHeaderToSheetHead() {
    _headerHostEl = null;
    if (!_slotEl || typeof _slotEl.closest !== 'function' || typeof document === 'undefined') return;
    var panel = _slotEl.closest('.rail-sheet-panel');
    var head = (panel && typeof panel.querySelector === 'function') ? panel.querySelector('.rail-sheet-head') : null;
    var headerEl = (typeof _slotEl.querySelector === 'function') ? _slotEl.querySelector('.mp-header') : null;
    if (!head || !headerEl) return;
    var actions = (typeof head.querySelector === 'function') ? head.querySelector('.actions') : null;
    var titleBlock = (typeof head.querySelector === 'function') ? head.querySelector('.h') : null;
    if (actions && typeof actions.parentNode === 'object' && actions.parentNode) head.insertBefore(headerEl, actions);
    else head.appendChild(headerEl);
    if (titleBlock && titleBlock.style) titleBlock.style.display = 'none';
    _sheetHeadTitleHidden = true;
    _headerHostEl = head;
  }

  function _rerender() {
    if (!_slotEl) return;
    var home = _mapPanelReadHome(null);
    _render(home);
  }

  function unmount() {
    _mounted = false;
    _mapInitialized = false;
    _geocodedName = '';
    // Drop an in-flight stop drag: its pointer listeners live on the document,
    // so a drag that outlives the panel would keep reordering a dead list.
    _stopStopDrag();
    // Drop the shared cache action bound to the torn-down More-popover item;
    // a reopened panel rebinds to its own element.
    _dlMapAction = null;
    // Tear down any in-flight import overlay so it can't leak into the next
    // mounted panel.
    if (_importFlow && typeof _importFlow.close === 'function') { _importFlow.close(); }
    _importFlow = null;
    var wasReadOnlyMode = _readOnlyMode;
    _newRouteMode = false;
    _readOnlyMode = false;
    _routeLoadFromProps = false;
    if (wasReadOnlyMode) {
      // Favourite markers are transient viewer state, not an editable route.
      _panelState.waypoints = [];
      _routeFeature = null;
      _routeElevCoords = null;
    }
    // The on-route HUD holds a GPS subscription, an interval and (while
    // following) a screen wake lock — all of them must go before the slot is
    // reused, or the next panel inherits a ticking HUD.
    _teardownRouteLiveHud();
    _routeLiveProps = null;
    // The waypoint menu is a body-level node with document listeners: a menu
    // that outlived the panel would keep acting on a torn-down waypoint list.
    _closeWpMenu(false);
    _clearPendingWaypoint();
    _clearStopHighlight();
    _clearWaypointMarkers();
    // The POI store is app-wide and outlives this panel; only the subscription
    // is ours, and it must go before the slot is torn down (a later store change
    // — an outbox replay, a background refresh — must not render into it).
    _detachPoiStore();
    _ctxPoiId = null;
    // Elevation backoff is per-route state: a coordinate the provider could
    // not resolve for THIS route must not keep the next mount's waypoints
    // from being looked up.
    _elevBlockedUntil = {};
    _elevFetchInflight = false;
    // PR-TF.2: stop GPS breadcrumb recording so no geolocation watcher leaks.
    _stopTrailAutoSync();
    _stopGpsWatch();
    _gpsTrailOn = false;
    clearTimeout(_initTimer);
    _initTimer = null;
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} _sheetObserver = null; }
    clearTimeout(_sheetRefitTimer);
    _sheetRefitTimer = null;
    _unbindLocalPathsStatus();
    _locationUnsub();
    _locationUnsub = function () {};
    _connectionUnsub();
    _connectionUnsub = function () {};
    // The sheet-head title block was hidden while the map owned the head —
    // restore it and move the relocated .mp-header back out of the sheet head.
    _restoreSheetHeadTitleBlock();
    _restoreSheetHeadHeader();
    _headerHostEl = null;

    // Remove all document-level listeners accumulated by _bindPopover
    for (var d = 0; d < _docListeners.length; d++) {
      try { document.removeEventListener('click', _docListeners[d]); } catch (_) {}
    }
    _docListeners = [];
    _wpCtxCloser = null;
    // Shared rescue (mapLeaflet.js) — move the singleton modal back to body
    // before InspectorSlot clears the slot's innerHTML (blank-map prevention).
    if (window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
      try { window.MapService.close(); } catch (_) {}
    }
    // Restore inspector navigation + remove beforeunload guard.
    if (typeof window !== 'undefined'
        && _beforeUnloadHandler && typeof window.removeEventListener === 'function') {
      window.removeEventListener('beforeunload', _beforeUnloadHandler);
    }
    _returnToCaller = null;
    // The shared strip's handle holds listeners on the chrome it rendered; the
    // panel is being torn down, so release them with it.
    if (_routeDetailsHandle) {
      try { _routeDetailsHandle.destroy(); } catch (_) { /* best-effort */ }
      _routeDetailsHandle = null;
    }
    _beforeUnloadHandler = null;
    // Capture BEFORE the baseline goes: the next mount needs to know whether
    // this session was left with work in progress (see _leftWithUnsavedWork).
    _leftWithUnsavedWork = _hasUnsavedChanges();
    _originalWaypoints = null;
  }

  // ── Initialize the inline map via the deep interface ──
  function _wireReliabilityStatus() {
    if (typeof window === 'undefined' || !_slotEl) return;
    var monitor = window.ConnectionMonitor;
    if (monitor && typeof monitor.onChange === 'function') {
      _connectionUnsub();
      _connectionUnsub = monitor.onChange(function (snap) {
        var status = _slotEl && _slotEl.querySelector('[data-map-connectivity]');
        if (status) {
          status.hidden = snap.status === 'online';
          status.textContent = _mapConnectivityText(snap.status);
        }
      });
      var initial = typeof monitor.getSnapshot === 'function' ? monitor.getSnapshot() : null;
      if (initial) _setMapConnectivityState(initial);
    }
  }

  function _setMapConnectivityState(snap) {
    if (!_slotEl || !snap) return;
    var status = _slotEl.querySelector('[data-map-connectivity]');
    if (!status) return;
    status.hidden = snap.status === 'online';
    status.textContent = _mapConnectivityText(snap.status);
  }

  // Connectivity banner copy (F13) — localized, shared by both call sites.
  function _mapConnectivityText(status) {
    return status === 'offline'
      ? _t('panel.map.statusOffline', 'Offline — showing cached map data')
      : _t('panel.map.statusLimited', 'Limited connection — map may load slowly');
  }

  function _setMapLifecycleState(state) {
    if (!_slotEl) return;
    var status = _slotEl.querySelector('[data-map-lifecycle]');
    if (!status) return;
    var labels = {
      waiting: _t('panel.map.mapPreparing', 'Preparing map…'),
      loading: _t('panel.map.mapLoading', 'Loading map…'),
      ready: _t('panel.map.mapReady', 'Map ready'),
      error: _t('panel.map.mapUnavailable', 'Map unavailable')
    };
    status.textContent = labels[state] || labels.waiting;
    status.dataset.state = state || 'waiting';
    status.hidden = state === 'ready';
  }

  function _initInlineMap(home) {
    if (typeof window === 'undefined' || !window.mapLeaflet || typeof window.mapLeaflet.openMap !== 'function') return;
    if (_mapInitialized) return;
    clearTimeout(_initTimer);
    var _activeTile = _resolvePanelTile();
    // The layer the map boots on is the FIRST configured tile (mapLeaflet
    // createBaseLayer/activeTileId), so that — not the literal 'osm' — is what
    // "already showing" means here.
    var _bootTile = (_tileOptions()[0] || {}).id || 'osm';
    _initTimer = setTimeout(function () {
      // Shared boot helper (mapLeaflet.js): checks #map-inline-container,
      // calls mapLeaflet.openMap (PR-A7 deep interface), runs onReady once
      // the map exists.
      var _ml = window.mapLeaflet;
      if (!_ml || typeof _ml.bootInlineMap !== 'function') return;
      var booted = _ml.bootInlineMap({
        home: home,
        onState: function (state) { _setMapLifecycleState(state); },
        // This panel draws its own waypoints in onReady — don't leave MapView's
        // single-mode home pin on the map next to the route.
        skipSingleMarker: true,
        // New/edit map drill-ins are mounted fullscreen; pass the actual
        // container so the shared opener cannot select another map preview.
        container: _slotEl && _slotEl.querySelector('#map-inline-container'),
        containerId: 'map-inline-container',
        // Caller-gone guard: stop the internal retry chain silently if this
        // panel unmounts during the boot window (open map → close quickly =
        // a stale chain warning otherwise).
        cancelCheck: function () { return !_mounted || !_slotEl || !_slotEl.isConnected; },
        onReady: function () {
          // Apply persisted tile layer after map is ready
          if (_activeTile !== _bootTile && window.mapLeaflet && typeof window.mapLeaflet.switchBaseLayer === 'function') {
            window.mapLeaflet.switchBaseLayer(_activeTile);
          }
          // The walked path, drawn the moment the map exists (user report: "map
          // view is not drawing the user location's path since the app started").
          // The trail is a READ of what the trip recorder stored, so a read-only
          // viewer still shows the real route taken; drawing here also covers a
          // host that mounts without a HUD.
          try { _renderTrailFromFixes(); } catch (_) {}
          try { _applyHikingTrailsLayer(); } catch (_) {}
          try { _setHikingTrailsToggleItem(_slotEl, _hikingTrailsVisible); } catch (_) {}
          try { _applyPlaceLabelsLayer(); } catch (_) {}
          try { _setPlaceLabelsToggleItem(_slotEl, _placeLabelsVisible); } catch (_) {}
          try { _applyCyclingTrailsLayer(); } catch (_) {}
          try { _setCyclingTrailsToggleItem(_slotEl, _cyclingTrailsVisible); } catch (_) {}
          try { _applyMtbTrailsLayer(); } catch (_) {}
          try { _setMtbTrailsToggleItem(_slotEl, _mtbTrailsVisible); } catch (_) {}
          try { _bindLocalPathsStatus(); } catch (_) {}
          try { _applyLocalPathsLayer(); } catch (_) {}
          try { _setLocalPathsToggleItem(_slotEl, _localPathsVisible); } catch (_) {}
          try { _applyRoadsLayer(); } catch (_) {}
          try { _setRoadsToggleItem(_slotEl, _roadsVisible); } catch (_) {}
          if (window.mapLeaflet && window.mapLeaflet.mapInstance && typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
            setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 50);
            setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 200);
            setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 450);
          }
          // Stale-overlay guard (user report: "a new route showed the
          // previously shown waypoints"): the inline map is a singleton the
          // shell never rebuilds, so a previous panel's waypoint pins /
          // polyline / Saved-Routes preview group are still attached. Drop
          // them ALL before drawing this mount's own route — including the
          // empty new-route case, which previously skipped marker rendering
          // entirely and left the old pins on screen.
          if (typeof window.mapLeaflet.clearRouteOverlays === 'function') {
            try { window.mapLeaflet.clearRouteOverlays(); } catch (_) {}
          } else {
            _clearWaypointMarkers();
          }
          // Draw waypoint markers for a loaded route — the inline map is
          // initialized async, so markers must be placed here (after the
          // map exists) for both condensed + full views. Called even with
          // zero waypoints so the group reference is reset.
          _renderWaypointMarkers();
          // …and the global POI pins, which the route teardown above just
          // cleared with everything else. They are the user's, not the route's,
          // so they are re-drawn here rather than left off the map.
          _renderPoiMarkers();
          // …and the home base, so the route reads against where the reader
          // lives (same frame as the dashboard's map preview).
          _renderHomeMarker(home);
          // Restore the saved route polyline + stats + elevation when present.
          if (_routeFeature && _routeFeature.geometry) {
            _drawRoutePolyline(_routeFeature);
            _updateStatsFromRoute(_routeFeature);
            _pushElevationData(_routeFeature);
            _renderRouteDetails();
            _updateFooterState();
          } else if (_panelState.waypoints.length || _focusPois.length) {
            // No routed geometry (waypoint-only route, or a read-only viewer
            // with no routeFeature): draw a straight line through the
            // waypoints so the full map shows the route the preview showed
            // instead of an empty canvas. Editable mode gets this from the
            // route calculation / missing-key fallback; read-only viewers have
            // no calculation, so this is their only line (user report 2026-09).
            if (_panelState.waypoints.length >= 2) _drawWaypointPolyline();
            // Fit the map to the route's waypoints on open (user request):
            // when waypoints already exist, the view opens ON them — a single
            // waypoint gets a useful local zoom, multiple fit together. Only
            // a brand-new route with NO waypoints stays centered on home.
            // (Routes with saved geometry are fit by _drawRoutePolyline.)
            var _mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
            var _fitToWaypoints = function () {
              var m = window.mapLeaflet && window.mapLeaflet.mapInstance;
              if (!m) return;
              try { if (typeof m.invalidateSize === 'function') m.invalidateSize(); } catch (_) {}
              try {
                // The same single-place frame the route fit uses (see
                // _centerFocusedPoi): a viewer opened on one place centres it,
                // even when the route has no geometry to fit.
                if (_centerFocusedPoi()) return;
                if (_focusPois.length) {
                  // The frame is the mount's waypoints PLUS the places the
                  // caller pointed at, so a viewer opened on the user's
                  // location still shows the POIs around it (user request
                  // 2026-11-26: "zoom to fit in all the near by POIS and the
                  // user location").
                  var pts = [];
                  for (var wf = 0; wf < _panelState.waypoints.length; wf++) {
                    var wfp = _panelState.waypoints[wf] || {};
                    var wfLa = parseFloat(wfp.lat), wfLo = parseFloat(wfp.lon);
                    if (isFinite(wfLa) && isFinite(wfLo)) pts.push([wfLa, wfLo]);
                  }
                  for (var ff = 0; ff < _focusPois.length; ff++) pts.push([_focusPois[ff].lat, _focusPois[ff].lon]);
                  var minLa = pts[0][0], maxLa = pts[0][0], minLo = pts[0][1], maxLo = pts[0][1];
                  for (var pf = 1; pf < pts.length; pf++) {
                    if (pts[pf][0] < minLa) minLa = pts[pf][0];
                    if (pts[pf][0] > maxLa) maxLa = pts[pf][0];
                    if (pts[pf][1] < minLo) minLo = pts[pf][1];
                    if (pts[pf][1] > maxLo) maxLo = pts[pf][1];
                  }
                  // maxZoom keeps two places metres apart from framing one
                  // street: fit, but never closer than a neighbourhood.
                  m.fitBounds([[minLa, minLo], [maxLa, maxLo]], { padding: [30, 30], maxZoom: 15 });
                } else if (_panelState.waypoints.length === 1) {
                  var sw = _panelState.waypoints[0];
                  m.setView([sw.lat, sw.lon], 13);
                } else if (m._mpWpGroup && typeof m._mpWpGroup.getBounds === 'function') {
                  m.fitBounds(m._mpWpGroup.getBounds(), { padding: [30, 30] });
                }
              } catch (_) {}
            };
            _fitToWaypoints();
            // The boot-time fit can run while the sheet is still settling at
            // a stale/zero container size — fitBounds then lands off the
            // waypoints and never re-corrects (invalidateSize re-measures
            // without re-fitting). Same failure mode as the route-polyline
            // path (which re-fits at 500ms); re-fit here once the container
            // has settled so opening with waypoints lands ON them.
            setTimeout(_fitToWaypoints, 500);
          }
          _routeLoadFromProps = false;
        }
      });
      // Only mark initialized when the boot actually fired (container was
      // present) — otherwise leave the guard unset so we retry next render.
      if (booted) _mapInitialized = true;
    }, 50);
  }

  // Update the header subtitle to "Home base · <name>" — keeps the label
  // chip and only replaces the name text node (a plain textContent write
  // would wipe the label).
  function _setHeaderSub(name) {
    if (!_slotEl) return;
    var subEl = (_headerRoot() || _slotEl).querySelector('.mp-header-sub');
    if (!subEl) return;
    subEl.textContent = '';
    var label = document.createElement('span');
    label.className = 'mp-header-sub-label';
    label.textContent = _t('panel.map.homeBase', 'Home base');
    subEl.appendChild(label);
    subEl.appendChild(document.createTextNode(' ' + _friendlyName(name)));
  }

  // ── Rebuild only non-map parts (for location changes, avoids destroying Leaflet) ──
  function _rebuildNonMap(home) {
    if (!_slotEl) return;
    // The saved location can change while this panel is open (Set Location in
    // another panel/sheet): move the pin with it, not just the hero card.
    _renderHomeMarker(home);
    if (_panelState.view === 'full') {
      _setHeaderSub(home.name);
      _renderWaypointList();
      _updateStats();
    } else {
      // Condensed view: update hero-card location name + coords
      var titleEl = _slotEl.querySelector('.mp-cond-hero-title');
      if (titleEl) titleEl.textContent = _friendlyName(home.name);
      var subEl = _slotEl.querySelector('.mp-cond-hero-sub');
      if (subEl) subEl.textContent = _mpCoordLabel(home.lat) + ', ' + _mpCoordLabel(home.lon);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     EVENT BINDING
     ═══════════════════════════════════════════════════════════════ */

  function _onAll(slotEl, sel, fn) {
    var els = slotEl.querySelectorAll(sel);
    for (var e = 0; e < els.length; e++) els[e].addEventListener('click', fn);
  }

  // ── Generic popover binder ──
  // The document-level click listener is stored in _docListeners and
  // removed in unmount() to prevent accumulation across re-renders.
  function _bindPopover(slotEl, wrapId, pillId, popoverId, itemSelector) {
    // Header popovers may have been relocated into the sheet head — query
    // against the CURRENT header host so pills/popovers still bind after the
    // move (never a hard _slotEl lookup).
    var root = _headerRoot() || slotEl;
    var wrap = root.querySelector('#' + wrapId);
    var pill = root.querySelector('#' + pillId);
    var popover = root.querySelector('#' + popoverId);
    if (!wrap || !pill || !popover) return;

    pill.addEventListener('click', function (e) {
      e.stopPropagation();
      var isVisible = !popover.hidden;
      popover.hidden = isVisible;
      pill.setAttribute('aria-expanded', String(!isVisible));
    });

    var closer = function _mpPopoverCloser(e) {
      if (!document.body.contains(popover)) return;
      if (popover.hidden) return;
      if (!wrap.contains(e.target)) {
        popover.hidden = true;
        pill.setAttribute('aria-expanded', 'false');
      }
    };
    document.addEventListener('click', closer);
    _docListeners.push(closer);

    if (itemSelector) {
      var items = popover.querySelectorAll(itemSelector);
      for (var i = 0; i < items.length; i++) {
        items[i].addEventListener('click', function () {
          popover.hidden = true;
          pill.setAttribute('aria-expanded', 'false');
        });
      }
    }
  }

  function bindEvents(slotEl) {
    var isFull = _panelState.view === 'full';

    if (!isFull) {
      // ── Condensed view events ──

      // Open Full Map → expand the card as a VIEWER (the sheet's fullscreen
      // class is flipped by _expandCondensedCard, and the MutationObserver
      // picks up the class change to switch views).
      _onAll(slotEl, '#mp-open-full-btn', function () {
        _expandCondensedCard();
      });

      // A press INSIDE the thumbnail expands too (user request: "clicking on
      // the map or on the open full map"). The compact host is deliberately
      // `pointer-events: none` in editable mode — an inert 180px thumbnail
      // whose card already lights up on hover — so the press lands on the
      // condensed card: this handler only expands when it landed inside the
      // preview's box, which leaves the hero and the rest of the card inert.
      // The CTA stays the KEYBOARD path (a press on inert pixels is not a
      // focus target), and the listener rides a node this render created, so it
      // cannot accumulate across re-renders.
      //
      // A READ-ONLY card is the one case where the thumbnail itself is live
      // (.mp-readonly-mode #map-inline-container.map-readonly gets
      // `pointer-events: auto`), so a PAN over it also ends in a click — and a
      // press that travelled is a map drag, not an expansion. The pointer
      // travel between press and release is what tells them apart.
      var condCard = slotEl.querySelector('.mp-condensed');
      var condPreview = slotEl.querySelector('#map-inline-container');
      if (condCard && condPreview && condCard.addEventListener) {
        var _pressX = null;
        var _pressY = null;
        condCard.addEventListener('pointerdown', function (ev) {
          if (!ev) return;
          _pressX = ev.clientX;
          _pressY = ev.clientY;
        });
        condCard.addEventListener('click', function (ev) {
          if (!ev || ev.defaultPrevented) return;
          var moved = _pressX != null && _pressY != null
            && (Math.abs(ev.clientX - _pressX) > 6 || Math.abs(ev.clientY - _pressY) > 6);
          _pressX = null;
          _pressY = null;
          if (moved) return;   // a drag over a live preview pans it
          var r = condPreview.getBoundingClientRect ? condPreview.getBoundingClientRect() : null;
          if (!r || !r.width || !r.height) return;
          if (ev.clientX < r.left || ev.clientX > r.right
              || ev.clientY < r.top || ev.clientY > r.bottom) return;
          _expandCondensedCard();
        });
      }

      return;
    }

    // The calculated-route page is a READER, not an editor, so it is wired for
    // viewers too: a read-only route preview keeps its sidebar (see
    // .mp-readonly-route-mode) and reaching the turn-by-turn steps is exactly
    // what that sidebar is for. Its destructive Clear CTA is not rendered in
    // read-only mode at all (markup), and its handler lives below the viewer
    // return with the other editing-only wiring.
    var rdLink = slotEl.querySelector('#mp-route-details-link');
    if (rdLink) rdLink.addEventListener('click', function () { _openRouteDetails(); });
    var rdBack = slotEl.querySelector('#mp-route-details-back');
    if (rdBack) rdBack.addEventListener('click', function () { _closeRouteDetails(); });
    var rdPage = slotEl.querySelector('#mp-route-details-page');
    if (rdPage) {
      // Step rows are focusable, so Escape reaches this listener by bubbling
      // from whichever control inside the page has focus.
      rdPage.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { e.preventDefault(); _closeRouteDetails(); }
      });
    }
    // Export route details — also a reader action, so it is wired here with the
    // page navigation rather than below the viewer return.
    var exportDetailsBtn = slotEl.querySelector('#mp-export-details-btn');
    if (exportDetailsBtn) {
      exportDetailsBtn.addEventListener('click', function () { _exportRouteDetails(); });
    }

    // ── The READ surface — wired for BOTH modes ─────────────────────
    // Basemap switching and the ⋮ menu's reader actions are things a VIEWER
    // does too (user report: the tile pill "should be tappable" and the menu
    // "should work" in view-only mode), so both are wired before the viewer
    // return below and the editor path calls the same pair. What a viewer may
    // NOT do stays below the return, where the guards already live.
    _wireTilePopover(slotEl);
    _wireMorePopover(slotEl);
    // The two list tabs are the sidebar's only navigation, and a read-only
    // route preview keeps its sidebar (see .mp-readonly-route-mode) precisely
    // to read it (user report: the Stops tab "should work").
    _wireSidebarTabs(slotEl);
    // The Details & Elevation strip's disclosure belongs to the shared
    // component, and a viewer must be able to fold the panel away like anyone
    // else (user report: the header "should work (toggle/expand)").
    _attachDetailsStrip(slotEl);
    // The sidebar's collapse grip, for the same reason the tabs are wired here:
    // a VIEWER is where the rail is the resting state (it opens folded — see
    // _syncSidebarCollapsedToMode) so the grip is the ONLY way to reach the
    // lists a viewer now holds (user request: "make the sidebar collapsed but
    // the user can also expand it"). Wiring it below the viewer return left the
    // rail permanently folded in exactly the mode that needs expanding. The
    // flip is DOM-only — re-rendering here would rebuild Leaflet and lose the
    // user's view — so one applier serves both modes.
    var sidebarToggle = slotEl.querySelector('#mp-sidebar-toggle');
    if (sidebarToggle) {
      sidebarToggle.addEventListener('click', function () {
        _setSidebarCollapsed(!_sidebarCollapsed, slotEl);
      });
    }
    // The "Map markers" switch, for the same reason: it lives INSIDE the POIs
    // panel, which a viewer now opens on purpose. Wiring it below the viewer
    // return left a visible, dead control on that panel — and, worse, ignored
    // the remembered OFF preference, so a viewer drew the very markers the user
    // had switched off. It is a READING action (a map preference, not route
    // content), so both modes get it; the apply half must run here because the
    // hidden list, the withdrawn chips and the pins are imperative.
    var togglePoisBtn = slotEl.querySelector('#mp-toggle-pois');
    if (togglePoisBtn) {
      togglePoisBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _setPoisVisible(!_poisVisible, slotEl);
      });
      // Apply the REMEMBERED choice. The markup already paints it (so there is
      // never a flash of the wrong label), but the imperative halves — the
      // hidden list, the withdrawn search box, the explainer that stands in its
      // place, the hidden chips and the map's markers — have to be applied here,
      // and this is the ONE place both paths share.
      _setPoisVisible(_poisVisible, slotEl);
    }
    // The explainer's own way back (user request: a user who hid the markers and
    // forgot needs the empty tab to lead somewhere). It calls the SAME applier
    // the switch does, so a press here and a press there cannot diverge; the
    // switch above stays the visible control, and this is the shortcut at the
    // point of confusion. Focus follows the fix: the first place that just came
    // back, else the switch itself — never <body>, which would drop a keyboard
    // user at the top of the panel. Wired here with the switch it undoes: the
    // note renders in a viewer too, and a dead button inside an explainer is
    // worse than no explainer.
    var poiHiddenShowBtn = slotEl.querySelector('#mp-poi-hidden-show');
    if (poiHiddenShowBtn) {
      poiHiddenShowBtn.addEventListener('click', function (e) {
        if (e.stopPropagation) e.stopPropagation();
        _setPoisVisible(true, slotEl);
        var list = slotEl.querySelector('#mp-poi-list');
        var firstRow = (list && typeof list.querySelector === 'function') ? list.querySelector('.mp-poi') : null;
        var target = firstRow || slotEl.querySelector('#mp-toggle-pois');
        if (target && typeof target.focus === 'function') target.focus();
      });
    }

    // The sidebar search, for the same reason as the tile pill: looking a place
    // up on the map is READING. It used to be wired below the viewer return, so
    // the box a viewer can see (the sidebar renders it in every mode) accepted
    // typing and then did nothing at all (user report). `_geocodeAndFly` drops
    // its state writes in a viewer, so a lookup flies the map and never
    // relabels the panel's place.
    _wireSearch(slotEl);

    // POI filters/search are read interactions (filter what the map shows), so
    // they work in VIEW ONLY mode too.
    var poiFilterRow = slotEl.querySelector('#mp-poi-filters');
    if (poiFilterRow) {
      poiFilterRow.addEventListener('click', function (e) { _onPoiFilterClick(e, poiFilterRow); });
    }
    var poiNearRow = slotEl.querySelector('#mp-poi-near');
    if (poiNearRow) {
      poiNearRow.addEventListener('click', function (e) { _onPoiFilterClick(e, poiNearRow); });
    }
    var poiSearchInput = slotEl.querySelector('#mp-poi-search');
    if (poiSearchInput) {
      poiSearchInput.value = _poiQuery;
      poiSearchInput.addEventListener('input', function () { _onPoiSearchInput(poiSearchInput); });
      poiSearchInput.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !poiSearchInput.value) return;
        e.preventDefault();
        e.stopPropagation();
        poiSearchInput.value = '';
        _onPoiSearchInput(poiSearchInput);
      });
    }
    var poiSearchClearBtn = slotEl.querySelector('#mp-poi-search-clear');
    if (poiSearchClearBtn) {
      poiSearchClearBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (poiSearchInput) poiSearchInput.value = '';
        _onPoiSearchInput(poiSearchInput);
        if (poiSearchInput && typeof poiSearchInput.focus === 'function') {
          try { poiSearchInput.focus({ preventScroll: true }); } catch (_) {}
        }
      });
    }
    _syncPoiSearchClear();
    _syncPoiSearchVisibility();

    // Simple viewer mounts deliberately expose no waypoint, route,
    // import/export, or trip-creation interactions. Leaflet still provides its
    // normal pan/zoom gestures and the supplied markers remain visible.
    if (_readOnlyMode) return;

    // ── Full view events ──

    /** Basemap picker — the pill's disclosure plus the four choices. Switching
     *  the basemap writes nothing to the route, which is why a viewer gets it. */
    function _wireTilePopover(slotEl) {
      _bindPopover(slotEl, 'mp-tile-wrap', 'mp-tile-pill', 'mp-tile-popover', '.mp-popover-item');
      var tileItems = (_headerRoot() || slotEl).querySelectorAll('#mp-tile-popover .mp-popover-item');
      for (var ti = 0; ti < tileItems.length; ti++) {
        tileItems[ti].addEventListener('click', function () {
          _selectTile(slotEl, this.getAttribute('data-tile-id'));
        });
        tileItems[ti].addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _selectTile(slotEl, this.getAttribute('data-tile-id')); }
        });
      }
    }
    function _selectTile(slotEl, tid) {
      if (!tid) return;
      _panelState.activeTileId = tid;
      // Persist tile preference
      try { if (window.localStorage) window.localStorage.setItem('mp_activeTile', tid); } catch (_) {}
      var headRoot = _headerRoot() || slotEl;
      // Label + icon come from the SAME configured entry the popover rendered,
      // so a config-only tile reads correctly without a per-id lookup here.
      var opt = _tileOption(tid);
      var label = headRoot.querySelector('#mp-tile-label');
      if (label) label.textContent = _t('panel.map.tile.' + tid, (opt && opt.label) || tid);
      // Also update the icon inside the pill button — the same stroke icon the
      // popover row draws, never the configured emoji.
      var pillIcon = headRoot.querySelector('#mp-tile-pill .mp-pill-ico');
      if (pillIcon) pillIcon.innerHTML = _mpTileIconSvg(tid);
      var allItems = headRoot.querySelectorAll('#mp-tile-popover .mp-popover-item');
      for (var a = 0; a < allItems.length; a++) {
        var isActive = allItems[a].getAttribute('data-tile-id') === tid;
        allItems[a].classList.toggle('active', isActive);
        allItems[a].setAttribute('aria-checked', String(isActive));
      }
      // MapService doesn't expose switchBaseLayer — call mapLeaflet directly
      if (window.mapLeaflet && typeof window.mapLeaflet.switchBaseLayer === 'function') {
        window.mapLeaflet.switchBaseLayer(tid);
      }
    }

    /** The ⋮ menu — disclosure plus one delegation to _handleMoreAction per
     *  item. The markup decides WHICH items exist in each mode (a viewer gets
     *  no GPS-trail tooling and gains Plan a trip), so the wiring is identical. */
    function _wireMorePopover(slotEl) {
      _bindPopover(slotEl, 'mp-more-wrap', 'mp-more-btn', 'mp-more-popover', '.mp-popover-item');
      var moreItems = (_headerRoot() || slotEl).querySelectorAll('#mp-more-popover .mp-popover-item');
      for (var mi = 0; mi < moreItems.length; mi++) {
        moreItems[mi].addEventListener('click', function () {
          _handleMoreAction(this.getAttribute('data-action'));
        });
        moreItems[mi].addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _handleMoreAction(this.getAttribute('data-action')); }
        });
      }
      _wireJoinStyleControls(slotEl);
      // Reflect the real SW-cache state on the Download-map item (async; flips
      // to "💾 Cached" when the waypoint bbox is already stored offline). An
      // editor-only item, so a viewer spends nothing on it and never attaches
      // the controller.
      if (!_readOnlyMode) _refreshDownloadMapItem();
    }

    /** Colour + thickness of the waypoint join: persist the choice, then
     *  repaint the SAME line. A look change is not a waypoint edit, so the
     *  repaint re-uses the snap already in memory rather than re-routing. */
    function _wireJoinStyleControls(slotEl) {
      var root = _headerRoot() || slotEl;
      var colour = root.querySelector('#mp-join-color');
      var weight = root.querySelector('#mp-join-weight');
      var readout = root.querySelector('#mp-join-weight-val');
      if (colour) {
        colour.value = _joinColor;
        colour.addEventListener('input', function () {
          _joinColor = _normalizeJoinColor(this.value);
          _persistJoinStyle();
          try { _applyMissingRoutingKey({ quiet: true }); } catch (_) {}
        });
      }
      if (weight) {
        weight.value = String(_joinWeight);
        var onWeight = function () {
          _joinWeight = _normalizeJoinWeight(this.value);
          if (readout) readout.textContent = String(_joinWeight);
          _persistJoinStyle();
          try { _applyMissingRoutingKey({ quiet: true }); } catch (_) {}
        };
        weight.addEventListener('input', onWeight);
        weight.addEventListener('change', onWeight);
      }
    }
    // ── Import helpers (shared with the guided route importer) ──
    // ONE import cap for BOTH panels (F6) — the shared importer owns the
    // number; fall back to its default when that bridge isn't up yet.
    var MAX_WP = (typeof window !== 'undefined' && window.RouteImporter
      && window.RouteImporter.MAX_WAYPOINTS) || 1000;

    // Commit a parsed waypoint list into the panel (truncate, render, toast,
    // recentre). Called by the shared RouteImporter's onConfirm with the WHOLE
    // flow (`imported`), because a GPX/KML TRACK is a line plus its stops: the
    // geometry is the route, and keeping only the stops drew a straight hop
    // across an 18 km loop and dropped the file's own elevation profile.
    function _ingestImportedWaypoints(wps, imported) {
      if (!wps || !wps.length) {
        _toast(_t('panel.map.gpxEmpty', 'No waypoints found in file'), 'warn');
        return;
      }
      if (wps.length > MAX_WP) {
        _toast(_t('panel.map.gpxTruncated', 'Too many waypoints') + ' (' + wps.length + '). ' + _t('panel.map.truncatedTo', 'Truncated to') + ' ' + MAX_WP + '.', 'warn');
        wps = wps.slice(0, MAX_WP);
      }
      var feature = (imported && imported.routeFeature
        && imported.routeFeature.geometry
        && Array.isArray(imported.routeFeature.geometry.coordinates)
        && imported.routeFeature.geometry.coordinates.length >= 2)
        ? imported.routeFeature : null;
      _panelState.waypoints = wps;
      // The imported line REPLACES any previous route's geometry — otherwise a
      // stale polyline/stats from the route this import replaced would linger.
      _routeFeature = feature;
      _routeElevCoords = null;
      if (imported && imported.transportMode) _lastTransportMode = imported.transportMode;
      // GPX/KML semantics (first point is the origin, last the destination) are
      // satisfied by deriving the roles over the ROUTING subset: an imported
      // waypoint that carries a POI type or the legacy routing:false flag keeps
      // its own type instead of taking an end away from a real stop.
      _syncRouteRoles();
      _clearPendingWaypoint();  // clear any pending draft
      _renderWaypointList();
      _updateStats();
      if (feature) {
        // Draw the real line and carry its profile into the waypoints/chart —
        // the same two steps a saved-route edit drill-in runs on mount.
        _drawRoutePolyline(feature);
        _pushElevationData(feature);
        _renderRouteDetails();
        // The importer measured distance/ascent/descent over the FULL parsed
        // file (pre-simplification), so its numbers are the honest ones — the
        // simplified line can be a hair shorter. Keep them canonical (km / m /
        // sec) so a later save stores what the review card showed.
        if (imported && typeof imported.km === 'number' && isFinite(imported.km)) {
          var impAscent = (typeof imported.ascent === 'number' && isFinite(imported.ascent))
            ? Math.round(imported.ascent) : null;
          var impDescent = (typeof imported.descent === 'number' && isFinite(imported.descent))
            ? Math.round(imported.descent) : null;
          var impDurSec = (typeof imported.durMin === 'number' && isFinite(imported.durMin))
            ? Math.round(imported.durMin * 60) : null;
          if (impDurSec == null || impDurSec <= 0) {
            impDurSec = Math.round((imported.km / _transportSpeedKph(_currentTransport())) * 3600);
          }
          _lastNumericStats = {
            distance: imported.km,
            ascent: impAscent == null ? 0 : impAscent,
            descent: impDescent == null ? 0 : impDescent,
            duration: impDurSec
          };
          _paintStatsRow({
            km: imported.km, durationSec: impDurSec,
            ascentM: impAscent, descentM: impDescent
          });
        }
      }
      // A file with no track draws its profile from the stops' own elevation.
      _renderElevationChart();
      // A TRACK import brings stops and a line, not a pile of waypoints — the
      // toast says exactly those two counts (mirrors the Saved Routes copy).
      _toast(imported && imported.kind === 'track'
        ? '📥 ' + wps.length + ' ' + _t('panel.savedRoutes.stopsLabel', 'Stops').toLowerCase()
          + ' · ' + ((imported.trackPts || (feature ? feature.geometry.coordinates.length : wps.length)) + ' '
            + _t('panel.savedRoutes.trackPoints', 'points'))
        : (wps.length + ' ' + _t('panel.map.gpxImported', 'waypoints imported')), 'success');
      if (window.mapLeaflet && window.mapLeaflet.mapInstance
        && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
        window.mapLeaflet.mapInstance.flyTo([wps[0].lat, wps[0].lon], 12, { duration: 1 });
      }
    }

    // ── Unified Import (GPX · KML/KMZ) via the SHARED RouteImporter ──
    // One entry point accepts all supported route formats. The guided flow
    // (pick file → read → parse via GpxParser/KmlParser → PRE-IMPORT review
    // summary → confirm → progress → POST-IMPORT summary) is the SAME
    // source of truth as SavedRoutesPanel (js/route-importer.mjs) — this
    // panel only supplies the confirm action (ingest the waypoints into the
    // editor) and a couple of resolved strings.
    //
    // Import REPLACES the whole current route, so when waypoints already
    // exist we first confirm (user request): Save current & import,
    // Discard current & import, or Cancel. With nothing to lose (no
    // waypoints) the file picker opens straight away.
    function _importRoute() {
      var hasCurrent = !!(_panelState.waypoints && _panelState.waypoints.length);
      if (!hasCurrent) {
        _startMapImport();
        return;
      }
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: _t('panel.map.importConfirmTitle', 'Import route?'),
          message: _t('panel.map.importConfirmMsg', 'Importing a file replaces your current route and its waypoints.'),
          confirmLabel: _t('panel.map.importSaveAndOpen', '💾 Save current & import'),
          extraLabel: _t('panel.map.importDiscardAndOpen', '🗑️ Discard current & import'),
          cancelLabel: _t('panel.map.cancel', 'Cancel'),
          iconHtml: '📥',
          type: 'warning',
          onConfirm: function () {
            // Save first, then import. If persisting fails (e.g. <2
            // waypoints) abort so the current route is never lost silently.
            var savedId = _persistRoute();
            if (savedId === null) return;
            _startMapImport();
          },
          onExtra: function () {
            // Discard current route — don't persist; the ingested waypoints
            // fully replace _panelState.waypoints when the file lands.
            _startMapImport();
          }
        });
      } else {
        _startMapImport();
      }
    }

    // Open the shared guided importer (same flow as SavedRoutesPanel).
    function _startMapImport() {
      if (typeof window === 'undefined' || !window.RouteImporter || typeof window.RouteImporter.start !== 'function') {
        _toast(_t('panel.map.gpxUnavailable', 'Route importer unavailable. Please update the app.'), 'warn');
        return;
      }
      if (_importFlow && typeof _importFlow.close === 'function') _importFlow.close();
      _importFlow = window.RouteImporter.start({
        container: _slotEl && (_slotEl.querySelector('.mp-full') || _slotEl),
        maxWaypoints: MAX_WP,
        showActivity: false,
        doneSub: _t('panel.map.importDoneSub', 'Your route is ready on the map:'),
        viewLabel: _t('panel.map.importDone', 'Done'),
        onConfirm: function (f) {
          _ingestImportedWaypoints(f.wps, f);
        },
        onView: function (f) {
          _importFlow = null;
          f.close();
        },
        onClose: function (f) {
          _importFlow = null;
          f.close();
        }
      });
    }

    // Read the numeric route stats the panel is currently displaying
    // ("12.4 km" / "+840 m" / "5h 20m") back into the numeric fields a route
    // record stores. Shared by _persistRoute (what a save writes) and
    // _currentRouteForExport (what the export dialog summarizes), so both
    // agree with the on-screen numbers.
    function _displayedRouteStats() {
      // F3: prefer the canonical numeric stats the renderer recorded. The
      // string parse below remains only as a legacy fallback for state that
      // predates the first render; those strings are unit-formatted, so they
      // must never be the persistence source.
      if (_lastNumericStats) {
        return {
          distance: _lastNumericStats.distance,
          ascent: _lastNumericStats.ascent,
          // RT-1: descent is persisted with the route so the AT Route card, the
          // designer's route details strip and the elevation widgets can show a
          // real number instead of a permanent '—' on hand-drawn routes (there
          // is no ORS geometry to fall back to without a key).
          descent: (_lastNumericStats.descent == null) ? 0 : _lastNumericStats.descent,
          duration: _lastNumericStats.duration
        };
      }
      if (!slotEl) return { distance: 0, ascent: 0, descent: 0, duration: 0 };
      // The sidebar stats row is the only visible stats surface (the v2 sidebar
      // replaced the old #mp-stat-* details row) — read the ids that exist, or
      // this fallback silently returns zeroes for a route it could measure.
      var distEl = slotEl.querySelector('#mp-preview-dist');
      var elevEl = slotEl.querySelector('#mp-preview-elev');
      var durEl = slotEl.querySelector('#mp-preview-dur');
      var distance = parseFloat(distEl ? distEl.textContent.trim() : '') || 0;
      var ascent = parseFloat(elevEl ? elevEl.textContent.trim() : '') || 0;
      var durText = durEl ? durEl.textContent.trim() : '';
      // _fmtDuration emits "5h 20m" (>= 1h) or "45m" (< 1h) — parse both.
      var duration = 0;
      var durHm = durText.match(/(\d+)\s*h\s*(\d*)\s*m?/);
      var durM = durText.match(/^(\d+)\s*m$/);
      if (durHm) duration = parseInt(durHm[1], 10) * 3600 + parseInt(durHm[2] || '0', 10) * 60;
      else if (durM) duration = parseInt(durM[1], 10) * 60;
      // RT-1: the descent cell is display only — it carries a formatted,
      // locale- and unit-dependent string ("1.234 ft" / "40 m"), exactly the
      // kind of value F3 forbids parsing back into the record. Derive the real
      // number from the geometry/waypoints instead, so an early-boot save still
      // carries measured data rather than the zeroes this fallback used to give.
      return { distance: distance, ascent: ascent, descent: _deriveRouteDescent(), duration: duration };
    }

    // Route object for the shared export dialog (js/route-exporter.mjs): the
    // panel's CURRENT draft, so unsaved waypoints export too. Mirrors
    // _persistRoute's name/activity/stats derivation for consistency.
    function _currentRouteForExport() {
      var stats = _displayedRouteStats();
      var saved = _savedRouteStats();
      return {
        id: _editRouteId || undefined,
        name: (_routeTitle && _routeTitle.trim())
          ? _routeTitle.trim()
          : ((_editRouteId ? (_editRouteName || _geocodedName) : _geocodedName) || _routeDefaultTitle()),
        activity: _effectiveActivity(),
        transportMode: _currentTransport(),
        waypoints: _panelState.waypoints,
        distance: stats.distance,
        duration: stats.duration,
        ascent: stats.ascent,
        descent: stats.descent,
        routeFeature: _routeFeature || null,
        // Carry the saved record's identity/date so the PDF report and the
        // offline tile hint match the route being edited.
        createdAt: saved ? saved.createdAt : undefined,
        mapCacheTileId: saved ? saved.mapCacheTileId : undefined
      };
    }

    // ── Export route (shared guided dialog) ──
    // Opens the SAME exporter the Saved Routes ⋯ menu uses (user request): a
    // summary + format picker (GPX · KML · KMZ · PDF · JPG) instead of a direct
    // GPX download.
    function _exportRoute() {
      var wps = _panelState.waypoints;
      if (!wps.length) {
        _toast(_t('panel.map.gpxNoWaypoints', 'No waypoints to export'), 'warn');
        return;
      }
      if (typeof window === 'undefined' || !window.RouteExporter
          || typeof window.RouteExporter.start !== 'function') {
        _toast(_t('panel.map.exportUnavailable', 'Route exporter unavailable. Please update the app.'), 'warn');
        return;
      }
      window.RouteExporter.start(_currentRouteForExport(), {
        container: _slotEl && (_slotEl.querySelector('.mp-full') || _slotEl),
        // PDF delegates to the same print-window report the Saved Routes menu
        // uses, so the format stays in one place.
        onPdf: function (route) {
          if (typeof window.createRouteActions !== 'function') return;
          var actions = window.createRouteActions({});
          if (actions && typeof actions.exportPdfObject === 'function') {
            actions.exportPdfObject(route, 'auto');
          }
        }
      });
    }

    // ── Offline map cache ─────────────────────────────────────────────────
    // Download / "💾 Cached" for the CURRENT map area (the edited waypoints'
    // bbox) is the SHARED OfflineMapAction controller — one offline-map flow
    // for the whole app. This panel only supplies its own target, the
    // saved-route cache hint, and the More-popover item lifecycle; the warm,
    // the real SW-cache read and the toggle/deletes all live in that module.
    // What the offline item covers. When this panel is editing a SAVED route
    // whose stops are unchanged, the area is the RECORD's — the same object,
    // geometry and window the Saved Routes badge/detail CTA read — so the two
    // surfaces answer "is this route's map stored?" with one tile set instead
    // of two (user report: Map view said "Cached (partial)" for a route the
    // Saved Routes list called fully cached, because the panel measured a live
    // geometry the record has no copy of). An unsaved edit — a moved/added stop
    // — changes the stop signature, and the panel goes back to reading its own
    // live draft, because then the area on screen genuinely IS a different one.
    /**
     * The route record this mount's Download-map item belongs to: the route
     * being EDITED (the item is editor-only — see the markup note on it).
     * Returns null for a fresh draw, where the panel's own default window
     * applies.
     */
    function _cacheRouteRecord() {
      return _routeRecordById(_attachedRouteId());
    }

    // The zoom window the route's offline copy is measured in. Taken from the
    // record when it has one: Saved Routes detects coverage with THAT window
    // (its own `optsFor`), so warming anything else would leave the two surfaces
    // disagreeing about the very same tiles (the "cached here, missing there"
    // report). No record → the panel's long-standing default.
    function _cacheWindowFor(rec) {
      return {
        minZoom: (rec && rec.mapCacheZoomMin) || 12,
        maxZoom: (rec && rec.mapCacheZoomMax) || 16
      };
    }

    function _cacheTargetForMap() {
      var wps = _panelState.waypoints;
      if (!Array.isArray(wps) || wps.length < 2) return null;   // nothing to cache
      var liveFeature = _routeFeature || null;
      var rec = _cacheRouteRecord();
      var win = _cacheWindowFor(rec);
      if (rec) {
        var sig = _stopSignature(wps);
        if (sig && sig === _stopSignature(rec.waypoints)) {
          return {
            waypoints: wps,
            feature: (rec.routeFeature && rec.routeFeature.geometry) ? rec.routeFeature : liveFeature,
            tileId: rec.mapCacheTileId || _panelState.activeTileId || 'osm',
            minZoom: win.minZoom,
            maxZoom: win.maxZoom
          };
        }
      }
      return {
        waypoints: wps, feature: liveFeature,
        tileId: (rec && rec.mapCacheTileId) ? rec.mapCacheTileId : (_panelState.activeTileId || 'osm'),
        minZoom: win.minZoom, maxZoom: win.maxZoom
      };
    }
    // Persist the tile/zoom we just warmed onto the SAVED route record (F10),
    // so Saved Routes checks the same basemap instead of the 'osm' default —
    // otherwise a non-OSM download from the Map panel reads "missing" there.
    // The hint records the window the warm ACTUALLY used (outcome.opts), not
    // the panel's live guesses: detection is only correct if it replays what
    // was warmed, and the two differ whenever a download runs against a
    // record's own window.
    function _persistMapCacheHint(usedOpts) {
      var id = _attachedRouteId();
      if (!id) return;   // a fresh draw has no record to carry the hint
      var SRP = (typeof window !== 'undefined' && window.SavedRoutesPanel) || null;
      if (!SRP || typeof SRP.updateRouteCacheInfo !== 'function') return;
      var o = usedOpts || {};
      try {
        SRP.updateRouteCacheInfo(id, {
          tileId: o.tileId || _panelState.activeTileId || 'osm',
          zoomMin: o.minZoom != null ? o.minZoom : 12,
          zoomMax: o.maxZoom != null ? o.maxZoom : 16,
          at: Date.now()
        });
      } catch (_) { /* hint only — never block the toast */ }
    }
    // The shared controller, bound to whichever #mp-more-dlmap element the
    // current render produced (the More popover is rebuilt from markup on
    // every render, so the control is a new element each time).
    function _downloadMapAction() {
      if (_dlMapAction) return _dlMapAction;
      var OMA = (typeof window !== 'undefined' && window.OfflineMapAction) || null;
      if (!OMA || typeof OMA.attach !== 'function') return null;
      _dlMapAction = OMA.attach({
        getButton: function () { return (_headerRoot() || slotEl).querySelector('#mp-more-dlmap'); },
        label: '[data-cache-label]',
        hint: '[data-cache-hint]',
        getTarget: _cacheTargetForMap,
        // Same tile window the Saved Routes download uses for this route
        // record (see `_cacheWindowFor`): what is warmed here is what that
        // panel later measures, so the two can never disagree.
        optsFor: function (target) {
          return {
            tileId: (target && target.tileId) || 'osm',
            minZoom: (target && target.minZoom != null) ? target.minZoom : 12,
            maxZoom: (target && target.maxZoom != null) ? target.maxZoom : 16,
            maxTiles: 2000
          };
        },
        // The menu item stays put with nothing to cache (its click explains
        // what is missing), and the popover's delegated handler below owns
        // activation — never a second listener on the same item.
        hideWhenNoTarget: false,
        hideWhenUnavailable: false,
        bind: false,
        onMissingTarget: function () {
          _toast(_t('panel.map.needWaypointsArea', 'Add at least 2 waypoints to download a map area'), 'warn');
        },
        // Record which basemap/zoom landed in the SW cache (F10) — only for a
        // download that REALLY stored tiles, so a failed warm never leaves a
        // Saved Routes record claiming an offline copy it does not have.
        onSettled: function (target, outcome) {
          if (outcome && outcome.kind === 'download' && outcome.ok) _persistMapCacheHint(outcome.opts);
        },
        t: _t,
        toast: _toast
      });
      return _dlMapAction;
    }
    function _refreshDownloadMapItem() {
      var action = _downloadMapAction();
      if (action) action.refresh();
    }
    function _toggleDownloadMap() {
      var action = _downloadMapAction();
      if (action) action.toggle();
    }
    function _handleMoreAction(action) {
      if (!action) return;
      var home = _mapPanelReadHome(null);
      switch (action) {
        case 'import-route':
          _importRoute();
          break;
        case 'export-route':
          _exportRoute();
          break;
        case 'download-map':
          _toggleDownloadMap();
          break;
        case 'google-maps':
          window.open('https://www.google.com/maps?q=' + home.lat + ',' + home.lon, '_blank');
          break;
        case 'openstreetmap':
          window.open('https://www.openstreetmap.org/?mlat=' + home.lat + '&mlon=' + home.lon + '&zoom=12', '_blank');
          break;
        // A viewer's way to ACT on the route it is reading (the pinned
        // Create/Save CTA does not exist there): hand the SAME saved route to
        // the trip designer, the handoff Saved Routes' "Plan Trip" runs.
        case 'plan-trip':
          if (_viewerRouteId) _planTripWithRoute(_viewerRouteId);
          break;
        // ONE map-layers entry: the dialog owns the six toggles.
        case 'map-layers':
          _openMapLayersDialog();
          break;
        case 'hiking-trails':
          _toggleHikingTrails();
          break;
        case 'place-labels':
          _togglePlaceLabels();
          break;
        case 'cycling-trails':
          _toggleCyclingTrails();
          break;
        case 'mtb-trails':
          _toggleMtbTrails();
          break;
        case 'local-paths':
          _toggleLocalPaths();
          break;
        case 'roads':
          _toggleRoads();
          break;
        // PR-TF.2 slices 2–3: GPS breadcrumb trail — record on/off + clear.
        case 'gps-trail':
          _toggleGpsTrail();
          break;
        case 'gps-trail-clear':
          _clearGpsTrailAction();
          break;
        case 'export-trail':
          _exportRecordedTrail();
          break;
        // One item per OSM POI set (js/osm-poi-sets.mjs). Each is its own
        // action so the switch stays a table of actions, not a lookup.
        // ONE public-POI entry: the dialog chooses the sets (all of them by
        // default), imports them sequentially and shows progress + result.
        case 'import-public-pois':
          _openPublicPoiDialog();
          break;
        case 'import-water-osm':
          _importPoisFromOsm('water');
          break;
        case 'import-shelters-osm':
          _importPoisFromOsm('shelters');
          break;
        case 'import-food-osm':
          _importPoisFromOsm('food');
          break;
        case 'import-views-osm':
          _importPoisFromOsm('views');
          break;
        case 'import-trailheads-osm':
          _importPoisFromOsm('trailheads');
          break;
      }
    }

    // ── PR-TF.2 slices 2–3: GPS breadcrumb trail + route snapping ──────
    // Recording control (More → 📍 GPS trail) drives the GpsTrail engine
    // (storage + snap/off-trail math) and renders through mapLeaflet's
    // trail LayerGroup. Off-trail toasts are throttled to once/minute and
    // only fire when a planned route is available (no route → no alerts).
    //
    // `_routePointsForSnap` / `_renderTrailFromFixes` used to be declared HERE,
    // inside `bindEvents`, so only the More-menu handler could draw the trail.
    // Every caller outside that closure — the mount, the auto-sync, the map's
    // own onReady — hit a ReferenceError that its try/catch swallowed, and the
    // read-only map therefore never showed the walked path. They live at module
    // scope now (see "The recorded trail" above `_startTrailAutoSync`).
    function _toggleGpsTrail(force, opts) {
      var wantOn = force === undefined ? !_gpsTrailOn : !!force;
      var silent = !!(opts && opts.silent);
      var toast = (silent || typeof window.globalShowToast !== 'function')
        ? function () {}
        : window.globalShowToast;
      if (!wantOn) {
        _stopGpsWatch();
        _gpsTrailOn = false;
        _setTrailToggleItem(slotEl, false);
        toast(_t('panel.map.gpsTrailOff', '📍 GPS trail recording stopped'), 'info');
        return;
      }
      var gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      if (!gpsApi || typeof gpsApi.subscribe !== 'function') {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          toast(_t('panel.map.gpsUnavailable', '⚠️ GPS unavailable — enable location access and try again.'), 'error');
          return;
        }
      }
      _gpsTrailOn = true;
      _setTrailToggleItem(slotEl, true);
      _renderTrailFromFixes(); // immediately draw any previously stored fixes
      var lastFixKey = '';
      var onFix = function (fix, status) {
        if (status === 'blocked' || status === 'unavailable') {
          toast(_t('panel.map.gpsError', '⚠️ GPS signal lost'), 'error');
          return;
        }
        if (!fix || typeof fix.lat !== 'number' || typeof fix.lon !== 'number') return;
        var key = fix.lat.toFixed(6) + ',' + fix.lon.toFixed(6) + ',' + (fix.lastFixAt || 0);
        if (key === lastFixKey) return;
        lastFixKey = key;
        var canRecord = (typeof window !== 'undefined' && window.TripDialedGps && typeof window.TripDialedGps.isTripRecordingAllowed === 'function')
          ? !!window.TripDialedGps.isTripRecordingAllowed()
          : true;
        var added = (canRecord && typeof window !== 'undefined' && window.GpsTrail)
          ? window.GpsTrail.appendFix({ lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy }) : 0;
        _renderTrailFromFixes();
        var routePts = _routePointsForSnap();
        var now = Date.now();
        if (added > 0 && routePts && typeof window !== 'undefined' && window.GpsTrail &&
            window.GpsTrail.isOffTrail({ lat: fix.lat, lon: fix.lon }, routePts, 100) &&
            now - _gpsOffTrailToastAt > 60 * 1000) {
          _gpsOffTrailToastAt = now;
          toast(_t('panel.map.offTrail', '⚠️ Off the planned route — check your bearing'), 'warn');
        }
      };
      if (gpsApi && typeof gpsApi.subscribe === 'function') {
        _gpsTrailUnsub = gpsApi.subscribe(function (snap) {
          if (!snap) return;
          if (snap.status === 'connected') onFix({ lat: snap.lat, lon: snap.lon, accuracy: snap.accuracyM, lastFixAt: snap.lastFixAt }, snap.status);
          else if (snap.status === 'blocked' || snap.status === 'unavailable') onFix(null, snap.status);
        });
        try { if (typeof gpsApi.start === 'function') gpsApi.start(); } catch (_) {}
      } else {
        var watchId = navigator.geolocation.watchPosition(
          function (pos) {
            var coords = pos && pos.coords;
            if (!coords || typeof coords.latitude !== 'number') return;
            onFix({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, lastFixAt: Date.now() }, 'connected');
          },
          function () { onFix(null, 'unavailable'); },
          { enableHighAccuracy: true, maximumAge: 10 * 1000, timeout: 30 * 1000 }
        );
        _gpsTrailUnsub = function () { try { navigator.geolocation.clearWatch(watchId); } catch (_) {} };
      }
      toast(_t('panel.map.gpsTrailOn', '📍 GPS trail recording — walk the route'), 'success');
    }

    function _clearGpsTrailAction() {
      if (typeof window !== 'undefined' && window.GpsTrail) window.GpsTrail.clearFixes();
      if (window.mapLeaflet && typeof window.mapLeaflet.clearGpsTrail === 'function') {
        window.mapLeaflet.clearGpsTrail();
      }
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.map.gpsTrailCleared', '🧹 GPS trail cleared'), 'info');
      }
    }

    // More → 📍 Export trail: the recorded breadcrumb as a GPX track. The
    // document + download live in the GpsTrail engine (the owner of
    // td_gps_breadcrumbs, and the same call the Active Trip wrap-up hub makes),
    // so this panel only supplies the route's own name and never touches the
    // GPX format itself.
    function _exportRecordedTrail() {
      if (typeof window === 'undefined' || !window.GpsTrail
          || typeof window.GpsTrail.exportTrackGpx !== 'function') {
        _toast(_t('panel.map.gpsTrailExportUnavailable', 'Trail export unavailable. Please update the app.'), 'warn');
        return;
      }
      window.GpsTrail.exportTrackGpx({ name: _currentRouteForExport().name });
    }

    function _setHikingTrailsToggleItem(hostEl, on) {
      var root = _headerRoot() || hostEl;
      var item = root && root.querySelector ? root.querySelector('#mp-more-hiking-trails') : null;
      if (!item && hostEl && hostEl.querySelector) item = hostEl.querySelector('#mp-more-hiking-trails');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on);
    }

    /**
     * A CONDENSED mini-map shows the route and nothing else it was not asked
     * for.
     *
     * IT IS NOT A VIEWER RULE (user report 2026-12-12: "it is not loading the
     * saved map layers … all of them supposedly enabled but it doesn't show
     * here", plus "allow me to toggle and untoggle, even if view mode only"). A
     * read-only map is a map the reader LOOKS AT, and trails, place names, roads
     * and path lines are what they came to look at; suppressing the saved
     * preferences there made the Map layers dialog state one thing and the map
     * draw another. Every layer switch stays live in view mode — it changes what
     * is drawn, never what is stored about the route. */
    function _previewNoOverlays() { return _panelState.view === 'condensed'; }

    function _applyHikingTrailsLayer() {
      if (typeof window === 'undefined' || !window.mapLeaflet
          || typeof window.mapLeaflet.toggleHikingTrailsLayer !== 'function') return false;
      if (_previewNoOverlays()) return !!window.mapLeaflet.toggleHikingTrailsLayer(false);
      return !!window.mapLeaflet.toggleHikingTrailsLayer(!!_hikingTrailsVisible);
    }

    function _toggleHikingTrails(force) {
      var wantOn = force === undefined ? !_hikingTrailsVisible : !!force;
      _hikingTrailsVisible = !!wantOn;
      _persistHikingTrailsVisible(_hikingTrailsVisible);
      _setHikingTrailsToggleItem(slotEl, _hikingTrailsVisible);
      _applyHikingTrailsLayer();
    }

    function _setPlaceLabelsToggleItem(hostEl, on) {
      var root = _headerRoot() || hostEl;
      var item = root && root.querySelector ? root.querySelector('#mp-more-place-labels') : null;
      if (!item && hostEl && hostEl.querySelector) item = hostEl.querySelector('#mp-more-place-labels');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on);
    }

    function _applyPlaceLabelsLayer() {
      if (typeof window === 'undefined' || !window.mapLeaflet
          || typeof window.mapLeaflet.togglePlaceLabelsLayer !== 'function') return false;
      if (_previewNoOverlays()) return !!window.mapLeaflet.togglePlaceLabelsLayer(false);
      return !!window.mapLeaflet.togglePlaceLabelsLayer(!!_placeLabelsVisible);
    }

    function _togglePlaceLabels(force) {
      var wantOn = force === undefined ? !_placeLabelsVisible : !!force;
      _placeLabelsVisible = !!wantOn;
      _persistPlaceLabelsVisible(_placeLabelsVisible);
      _setPlaceLabelsToggleItem(slotEl, _placeLabelsVisible);
      _applyPlaceLabelsLayer();
    }

    function _setCyclingTrailsToggleItem(hostEl, on) {
      var root = _headerRoot() || hostEl;
      var item = root && root.querySelector ? root.querySelector('#mp-more-cycling-trails') : null;
      if (!item && hostEl && hostEl.querySelector) item = hostEl.querySelector('#mp-more-cycling-trails');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on);
    }

    function _applyCyclingTrailsLayer() {
      if (typeof window === 'undefined' || !window.mapLeaflet
          || typeof window.mapLeaflet.toggleCyclingTrailsLayer !== 'function') return false;
      if (_previewNoOverlays()) return !!window.mapLeaflet.toggleCyclingTrailsLayer(false);
      return !!window.mapLeaflet.toggleCyclingTrailsLayer(!!_cyclingTrailsVisible);
    }

    function _toggleCyclingTrails(force) {
      var wantOn = force === undefined ? !_cyclingTrailsVisible : !!force;
      _cyclingTrailsVisible = !!wantOn;
      _persistCyclingTrailsVisible(_cyclingTrailsVisible);
      _setCyclingTrailsToggleItem(slotEl, _cyclingTrailsVisible);
      _applyCyclingTrailsLayer();
    }

    function _setMtbTrailsToggleItem(hostEl, on) {
      var root = _headerRoot() || hostEl;
      var item = root && root.querySelector ? root.querySelector('#mp-more-mtb-trails') : null;
      if (!item && hostEl && hostEl.querySelector) item = hostEl.querySelector('#mp-more-mtb-trails');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on);
    }

    function _applyMtbTrailsLayer() {
      if (typeof window === 'undefined' || !window.mapLeaflet
          || typeof window.mapLeaflet.toggleMtbTrailsLayer !== 'function') return false;
      if (_previewNoOverlays()) return !!window.mapLeaflet.toggleMtbTrailsLayer(false);
      return !!window.mapLeaflet.toggleMtbTrailsLayer(!!_mtbTrailsVisible);
    }

    function _toggleMtbTrails(force) {
      var wantOn = force === undefined ? !_mtbTrailsVisible : !!force;
      _mtbTrailsVisible = !!wantOn;
      _persistMtbTrailsVisible(_mtbTrailsVisible);
      _setMtbTrailsToggleItem(slotEl, _mtbTrailsVisible);
      _applyMtbTrailsLayer();
    }

    function _setLocalPathsToggleItem(hostEl, on) {
      var root = _headerRoot() || hostEl;
      var item = root && root.querySelector ? root.querySelector('#mp-more-local-paths') : null;
      if (!item && hostEl && hostEl.querySelector) item = hostEl.querySelector('#mp-more-local-paths');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on);
    }

    function _applyLocalPathsLayer() {
      if (typeof window === 'undefined' || !window.mapLeaflet
          || typeof window.mapLeaflet.toggleLocalPathsLayer !== 'function') return false;
      // Local paths are drawn to place a stop ON them: a viewer has no stops to
      // place, and every switch would be an Overpass request (user report
      // 2026-12-08).
      if (_previewNoOverlays()) return !!window.mapLeaflet.toggleLocalPathsLayer(false);
      return !!window.mapLeaflet.toggleLocalPathsLayer(!!_localPathsVisible);
    }

    function _toggleLocalPaths(force) {
      var wantOn = force === undefined ? !_localPathsVisible : !!force;
      _localPathsVisible = !!wantOn;
      _persistLocalPathsVisible(_localPathsVisible);
      _setLocalPathsToggleItem(slotEl, _localPathsVisible);
      _applyLocalPathsLayer();
      if (_localPathsVisible) {
        _toast(_t('panel.map.localPathsHint', 'Local paths load for the current view (zoom in if needed).'), 'info');
      }
    }

    function _setRoadsToggleItem(hostEl, on) {
      var root = _headerRoot() || hostEl;
      var item = root && root.querySelector ? root.querySelector('#mp-more-roads') : null;
      if (!item && hostEl && hostEl.querySelector) item = hostEl.querySelector('#mp-more-roads');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on);
    }

    function _applyRoadsLayer() {
      if (typeof window === 'undefined' || !window.mapLeaflet
          || typeof window.mapLeaflet.toggleRoadsLayer !== 'function') return false;
      if (_previewNoOverlays()) return !!window.mapLeaflet.toggleRoadsLayer(false);
      return !!window.mapLeaflet.toggleRoadsLayer(!!_roadsVisible);
    }

    function _toggleRoads(force) {
      var wantOn = force === undefined ? !_roadsVisible : !!force;
      _roadsVisible = !!wantOn;
      _persistRoadsVisible(_roadsVisible);
      _setRoadsToggleItem(slotEl, _roadsVisible);
      _applyRoadsLayer();
    }

    // The seam the Map layers dialog calls through (see `_layerControl`). These
    // toggles live HERE, in the mount's closure: a module-level reference to
    // them is a ReferenceError, which is why every switch used to snap back.
    _layerControls = {
      'hiking-trails': { on: function () { return !!_hikingTrailsVisible; }, toggle: function () { _toggleHikingTrails(); } },
      'place-labels': { on: function () { return !!_placeLabelsVisible; }, toggle: function () { _togglePlaceLabels(); } },
      'cycling-trails': { on: function () { return !!_cyclingTrailsVisible; }, toggle: function () { _toggleCyclingTrails(); } },
      'mtb-trails': { on: function () { return !!_mtbTrailsVisible; }, toggle: function () { _toggleMtbTrails(); } },
      'local-paths': { on: function () { return !!_localPathsVisible; }, toggle: function () { _toggleLocalPaths(); } },
      'roads': { on: function () { return !!_roadsVisible; }, toggle: function () { _toggleRoads(); } }
    };


    function _setTrailToggleItem(hostEl, on) {
      var item = hostEl && hostEl.querySelector ? hostEl.querySelector('#mp-more-trail') : null;
      if (!item) item = (_headerRoot() || hostEl) && (_headerRoot() || hostEl).querySelector('#mp-more-trail');
      if (!item) return;
      item.setAttribute('aria-checked', String(!!on));
      item.classList.toggle('active', !!on); // reuse .mp-popover-item.active styling
    }

    // Details strip — the SHARED component (js/route-details.mjs) owns its own
    // disclosure (header + chevron, aria-expanded, single hit area) and the
    // profile's hover. This panel holds the handle and feeds it the map-specific
    // half: the pulsing dot on the route under the cursor, and flying to a
    // tapped profile point.
    function _attachDetailsStrip(slotEl) {
    _routeDetailsHandle = _rdAttach(slotEl, {
      ids: _rdIds,
      t: _t,
      esc: _escM,
      onHoverPoint: function (pt) { _showMapElevMarker(pt.lat, pt.lon); },
      onHoverEnd: function () { _hideMapElevMarker(); },
      onClickPoint: function (pt) {
        var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
        if (!mi || typeof mi.flyTo !== 'function') return;
        mi.flyTo([pt.lat, pt.lon], Math.max(mi.getZoom(), 13), { duration: 0.6 });
      },
      // The collapse chevron opens the route-details PAGE (turn-by-turn steps),
      // not the inline strip toggle. The header bar still toggles the inline
      // section; the button is the shortcut to the full view.
      onToggleClick: function () { _openRouteDetails(); }
    });
    }

    // Clear route — the destructive action now lives ON the page (user
    // request). It always confirms first, and on confirm removes the route,
    // returns to the sidebar and hands focus back to the Calculate CTA that
    // just reappeared (the button the user was on is gone with the page).
    var clearRouteBtn = slotEl.querySelector('#mp-clear-route-btn');
    if (clearRouteBtn) {
      clearRouteBtn.addEventListener('click', function () {
        var removeRoute = function () {
          _clearRoute(); // closes the page, hides the link, empties the steps
          var calcBtn = _slotEl && _slotEl.querySelector('#mp-calc-route-footer-btn');
          if (calcBtn && !calcBtn.hidden && typeof calcBtn.focus === 'function') calcBtn.focus();
        };
        // The ONE destructive-dialog helper, so this confirmation cannot drift
        // from the others: it brings the shared ⚠️ icon, which is what a
        // confirmation wants — the bin belongs to the button that opens it.
        _confirmDanger({
          title: _t('panel.map.clearRouteConfirmTitle', 'Remove calculated route?'),
          message: _t('panel.map.clearRouteConfirmMsg', 'The route line and its turn-by-turn steps are removed. Your waypoints stay on the map.'),
          confirmLabel: _t('panel.map.clearRouteConfirm', 'Remove route'),
          requireConfirmation: true,
          onConfirm: removeRoute
        });
      });
    }

    // Sidebar tabs — route stops ⇄ POIs (user request). Clicking a tab shows
    // its list; ←/→ (and Home/End) move between them from the focused tab, per
    // the WAI-ARIA tabs pattern. The lists themselves are always present in the
    // DOM (one is [hidden]), so every querySelector the panel already does for
    // a row / count / add button keeps working on whichever tab is showing.
    function _wireSidebarTabs(slotEl) {
    var tabStops = slotEl.querySelector('#mp-tab-stops');
    var tabPois = slotEl.querySelector('#mp-tab-pois');
    if (tabStops) tabStops.addEventListener('click', function () { _activateSidebarTab('stops', false); });
    if (tabPois) tabPois.addEventListener('click', function () { _activateSidebarTab('pois', false); });
    function _tabKeydown(e, other) {
      // Enter/Space are the browser's own button activation — leave them alone.
      // Two tabs, so ←/→ both mean "the other one"; Home/End name the ends.
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        _activateSidebarTab(other, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        _activateSidebarTab('stops', true);
      } else if (e.key === 'End') {
        e.preventDefault();
        _activateSidebarTab('pois', true);
      }
    }
    if (tabStops) tabStops.addEventListener('keydown', function (e) { _tabKeydown(e, 'pois'); });
    if (tabPois) tabPois.addEventListener('keydown', function (e) { _tabKeydown(e, 'stops'); });
    }

    // The Stops tab's explainer leads back through the SAME applier the chip and
    // the POIs tab's explainer use, and then lands the user where the rows are:
    // this tab has no rows to reveal, so the place that just came back IS the
    // destination. Focus follows the fix — the first restored row, else the tab
    // itself, never <body>.
    var stopsPlacesBtn = slotEl.querySelector('#mp-stops-places-show');
    if (stopsPlacesBtn) {
      stopsPlacesBtn.addEventListener('click', function (e) {
        if (e.stopPropagation) e.stopPropagation();
        _setPoisVisible(true, slotEl);
        _activateSidebarTab('pois');
        var list = slotEl.querySelector('#mp-poi-list');
        var firstRow = (list && typeof list.querySelector === 'function') ? list.querySelector('.mp-poi') : null;
        var target = firstRow || slotEl.querySelector('#mp-tab-pois');
        if (target && typeof target.focus === 'function') target.focus();
      });
    }

    // "Steps on map" toggle on the Route Details page — DOM-only, like the
    // sidebar collapse above (re-rendering to flip a map layer would rebuild
    // Leaflet and drop the user's view).
    var stepToggleBtn = slotEl.querySelector('#mp-step-toggle');
    if (stepToggleBtn) {
      stepToggleBtn.addEventListener('click', function () {
        _setStepMarkersVisible(!_stepMarkersVisible, slotEl);
      });
    }

    // (POI filters/search are wired in the shared READ block above — both modes.)

    // Add waypoint — commits the pending draft if one exists, otherwise hints
    var addRouteBtn = slotEl.querySelector('#mp-add-route-stop-btn');
    var addPoiBtn = slotEl.querySelector('#mp-add-poi-btn');
    // The idle buttons explain themselves on demand (user request): `disabled`
    // swallows the button's own click, so the WRAPPER around it takes the
    // gesture and says why nothing is clickable — the pointer path and the
    // keyboard path (Tab reaches the wrapper only while idle; Enter/Space says
    // the same thing), both reading _addIdleHint so they cannot disagree. While
    // the button is armed the wrapper is inert and this returns immediately,
    // leaving the click to the button's own handler.
    var addWraps = [
      { wrap: slotEl.querySelector('#mp-add-route-stop-wrap'), btn: addRouteBtn, kind: 'stop' },
      { wrap: slotEl.querySelector('#mp-add-poi-wrap'), btn: addPoiBtn, kind: 'poi' },
    ];
    for (var aw = 0; aw < addWraps.length; aw++) {
      (function (pair) {
        var wrap = pair.wrap;
        if (!wrap || typeof wrap.addEventListener !== 'function' || wrap._mpIdleHintWired) return;
        wrap._mpIdleHintWired = true;
        var explain = function (e) {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          // Only a gesture on the WRAPPER's own area is a request for the hint.
          // A click on the armed button bubbles up here — and by the time it
          // arrives the handler has already committed the draft, so the button
          // reads `disabled` again and the hint would fire on the click that
          // just did the real thing (measured in Chromium). The button is out of
          // the pointer path while idle, so an idle gesture targets the wrapper.
          if (e && e.target && e.target !== wrap) return;
          if (!pair.btn || !pair.btn.disabled) return;  // armed → the button owns the click
          _toast(_addIdleHint(pair.kind), 'info');
        };
        wrap.addEventListener('click', explain);
        wrap.addEventListener('keydown', function (e) {
          if (!e) return;
          if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
          explain(e);
        });
      })(addWraps[aw]);
    }
    if (addRouteBtn) {
      _updateAddWpBtn();
      addRouteBtn.addEventListener('click', function () {
        if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
          if (!_canAddRoutingStop()) return;
          var n = _panelState.waypoints.length;
          var pendingName = _geocodedName || ('Waypoint ' + (n + 1));
          var addedWp = {
            lat: _pendingWaypoint.lat, lon: _pendingWaypoint.lon,
            name: pendingName,
            // A plain stop. Its ROLE comes from the routing subset, so adding
            // the second stop is what makes the first the origin and this one
            // the destination — never the array index alone.
            type: 'waypt'
          };
          _panelState.waypoints.push(addedWp);
          _syncRouteRoles();
          _clearPendingWaypoint();
          _renderWaypointList();
          _updateStats();
          _highlightWaypointSection();
          // The sidebar commits the stop the user tapped on the map, so this is
          // the same FIRST stop as the right-click add and gets the same zoom.
          _ensureDrawingZoom(addedWp);
          if (!pendingName || /^Waypoint \d+$/i.test(String(pendingName))) _reverseNameWaypoint(addedWp);
          // An added stop must also redraw what CONNECTS the stops. Every other
          // waypoint mutation goes through _scheduleAutoRoute; this button only
          // pushed the waypoint, so two stops sat on the map with no line
          // between them until one was dragged (user report 2026-12-08).
          // No "Waypoint added" toast: the new row, the pin and the join say
          // it, and a toast on every stop was noise (user request 2026-12-08).
          _renderWaypointMarkers();
          _scheduleAutoRoute();
        } else {
          _toast(_t('panel.map.addWaypointClickFirst', 'Select a point on the map to add it'), 'info');
        }
      });
    }
    if (addPoiBtn) {
      addPoiBtn.addEventListener('click', function () {
        if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
          // POIs belong to the ACCOUNT, not to the route (user request): the
          // pin goes straight into the global library, so it is drawn on every
          // route — including a brand-new one — and discarding the route leaves
          // it standing. This is also why NOTHING here touches
          // _panelState.waypoints: a waypoint-shaped POI had to be inserted in
          // front of the destination to avoid stealing the route's endpoint,
          // and it still vanished with the route it was hiding inside.
          //
          // NO invented type: the button is a marker placer, it does not know
          // what the marker IS. It used to force `water`, which put a false 💧
          // icon on every camp/summit/food pin; forcing nothing instead left
          // the user to find the pin again and set the type afterwards. So the
          // TYPE IS ASKED FOR HERE (user request) — the same picker a route
          // stop gets — and the choice is what creates the marker.
          _openNewPoiTypePicker(addPoiBtn);
        } else {
          // No pending waypoint — the button is in its inactive state. Don't
          // silently drop a waypoint at the map center (the old behaviour):
          // a marker with no context lands somewhere the user never chose.
          // Hint instead, and let the map click set the pending draft.
          _toast(_t('panel.map.addWaypointClickFirst', 'Select a point on the map to add it'), 'info');
        }
      });
    }

    // Calculate route — runs with the selected transport mode directly.
    // The transport profile no longer lives in the header — it's chosen at
    // Calculate time (or derived from the header Activity). Clicking Calculate
    // runs with the current profile (activity default / last explicit choice).
    var calcBtn = _slotEl ? _slotEl.querySelector('#mp-calc-route-footer-btn') : null;
    if (calcBtn) {
      calcBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _showTransportDialog(_slotEl);
      });
    }
    // Footer actions intentionally have no separate "Edit route stops" CTA:
    // route stops are edited directly in the sidebar list. The footer exposes
    // Calculate when no calculated geometry exists; Clear route moved onto the
    // calculated-route page (it is a destructive action and now sits next to
    // the steps it removes).

    // Route-profile chooser — removed (transport dialog shown from calc button).

    // Editable route title (sidebar head) — commit on Enter/blur, re-render
    // refresh not needed since the value lives in the input/state.
    var titleInput = slotEl.querySelector('#mp-route-title-input');
    if (titleInput) {
      titleInput.addEventListener('input', function () {
        _routeTitle = titleInput.value;
      });
      titleInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); titleInput.blur(); }
      });
    }

    // Route activity picker — popover radiogroup. Now in the header toolbar
    // (moved out of the collapsed Details bar, user request), so it binds via
    // _bindPopover + the CURRENT header root — this resolves the relocated
    // sheet head when the map owns it, keeping the pill live after the move.
    _bindPopover(slotEl, 'mp-activity-wrap', 'mp-activity-pill', 'mp-activity-popover', null);
    var headRoot = _headerRoot() || slotEl;
    var actItems = headRoot.querySelectorAll('#mp-activity-popover .mp-transport-item[data-map-activity]');
    for (var ai = 0; ai < actItems.length; ai++) {
      (function (el) {
        el.addEventListener('click', function () {
          var val = el.getAttribute('data-map-activity') || 'hiking';
          var popover = headRoot.querySelector('#mp-activity-popover');
          if (popover) popover.hidden = true;
          var pill = headRoot.querySelector('#mp-activity-pill');
          if (pill) pill.setAttribute('aria-expanded', 'false');
          _routeActivity = val;
          var lbl = headRoot.querySelector('#mp-activity-pill-label');
          if (lbl) lbl.textContent = _activityPillLabel();
          var pillIco = headRoot.querySelector('#mp-activity-pill .mp-pill-ico');
          if (pillIco) pillIco.innerHTML = _activityPillIco();
          // The route profile follows the chosen activity when Calculate runs
          // (_currentTransport derives it), so nothing else is refreshed here.
        });
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
        });
      })(actItems[ai]);
    }
    // Route export lives in the header More menu (`export-route`) — there is no
    // separate sidebar export button in the v2 sidebar.


    // ── Persist the current waypoints to SavedRoutesPanel ──
    // Returns the saved route id (or null). Extracted so the primary CTA
    // (Save/Update) and the secondary "Save & plan trip" share one path.
    function _persistRoute() {
      if (_panelState.waypoints.length < 2) {
        _toast(_t('panel.map.needWaypointsForTrip', 'Add at least 2 waypoints to create a trip'), 'warn');
        return null;
      }
      if (!window.SavedRoutesPanel || typeof window.SavedRoutesPanel.saveRoute !== 'function') {
        return null;
      }
      // Parse numeric values from the stat display strings ("12.4 km",
      // "+840 m", "5h 20m") — shared with the export dialog's summary.
      var _stats = _displayedRouteStats();
      var distance = _stats.distance;
      var ascent = _stats.ascent;
      var duration = _stats.duration;
      // The route profile saved to the route: the last explicit/derived
      // transport (the calc-time chooser or the activity default) — a saved
      // route remembers how it was (or is meant to be) routed.
      var transport = _currentTransport();
      // Activity: the header picker's explicit choice wins; otherwise fall
      // back to the transport-derived default (walk→hiking, cycle→cycling, …).
      var activity = _effectiveActivity();
      // Real elevation at save time (user request): when the ORS geometry
      // with elevation is cached, re-attach it to the waypoints being
      // saved. _pushElevationData usually does this when the route lands,
      // but this covers waypoints added or changed after the elevation
      // response — so stored routes carry real per-waypoint elevation
      // whenever it was available. (Saving BEFORE the response lands still
      // saves without elevation; closing that race needs an await/refetch.)
      if (_routeElevCoords) {
        _attachWaypointElevation(_panelState.waypoints, _routeElevCoords);
      }
      var _saved = window.SavedRoutesPanel.saveRoute({
        // Override contract: when this map was opened to EDIT a saved
        // route, carry its id so saveRoute overwrites by id (preserving
        // createdAt) instead of creating a duplicate. name falls back to
        // the preserved route name before the generated origin → dest.
        id: _editRouteId || undefined,
        // An edited saved route keeps its title unless the user explicitly
        // changes it in the map editor. Do not let a newly geocoded waypoint
        // name silently overwrite the saved title on Enter/save. The editable
        // sidebar title input (when used) wins over all derived names.
        name: (_routeTitle && _routeTitle.trim())
          ? _routeTitle.trim()
          : (_editRouteId
            ? (_editRouteName || _geocodedName || _routeDefaultTitle())
            : (_geocodedName || _routeDefaultTitle())),
        waypoints: _panelState.waypoints,
        distance: distance,
        duration: duration,
        ascent: ascent,
        // RT-1: descent was computed by the stats renderer and then dropped on
        // save, so every consumer that displays it (AT Route card, designer
        // route details, elevation widgets) showed a permanent '—'.
        descent: _deriveRouteDescent(),
        transportMode: transport,
        activity: activity,
        // A real router's geometry wins. Without one, the line the user has
        // just shaped/followed IS the route: saving only the stops meant
        // reopening the route drew a straight chord over work that was
        // visible a second earlier (user request 2026-12-08: "save them as
        // part of the route and load it too").
        routeFeature: _routeFeature || _paintedRouteFeature()
      });
      if (_saved && _saved.id) {
        // The save SUCCEEDED — adopt the persisted route as this panel's
        // baseline (user report: "saving a route still said discard
        // changes"). Without this the entry snapshot kept differing from
        // the live waypoints, so _hasUnsavedChanges() stayed true forever
        // and the close/beforeunload guard fired after a clean save. Also
        // switch into edit mode so a second save UPDATES this route instead
        // of silently creating a duplicate.
        _editRouteId = String(_saved.id);
        _newRouteMode = false;
        _editRouteName = _routeTitle || _editRouteName || _saved.name || '';
        _routeTitle = _routeTitle || _editRouteName || '';
        _originalWaypoints = _snapshotWaypoints(_panelState.waypoints);
        return String(_saved.id);
      }
      return null;
    }

    // Return to the Saved Routes panel after persisting (navigation-stack
    // aware: go back if drilled in from SavedRoutes, otherwise push it).
    function _landOnSavedRoutes(savedId) {
      var _insp = window.globalRightInspector;
      if (_insp && typeof _insp.canGoBack === 'function' && _insp.canGoBack()) {
        if (typeof _insp.goBack === 'function') _insp.goBack({ routeId: savedId });
      } else if (_insp && typeof _insp.mountPanel === 'function') {
        _insp.mountPanel('saved-routes', savedId ? { routeId: savedId } : null, { push: true });
      } else if (typeof window !== 'undefined' && typeof window.globalConfirmStartFreshTrip === 'function') {
        // Fallback (no inspector): preserve the legacy create-trip flow.
        window.globalConfirmStartFreshTrip();
      } else if (typeof window !== 'undefined' && typeof window.globalStartFreshTrip === 'function') {
        window.globalStartFreshTrip();
      }
    }

    // Create trip / Save Route / Update Route — the primary pinned CTA.
    var createBtn = slotEl.querySelector('#mp-create-trip-btn');
    if (createBtn) {
      createBtn.addEventListener('click', function () {
        var _savedId = _persistRoute();
        if (_savedId === null) return;
        _landOnSavedRoutes(_savedId);
        _toast(_t('panel.map.creating', 'Creating trip from route…'), 'success');
      });
    }

    // Save & plan trip — secondary action in edit mode: persists the edited
    // route, then opens the trip designer WITH that route applied (user
    // request).
    var planBtn = slotEl.querySelector('#mp-save-plan-btn');
    if (planBtn) {
      planBtn.addEventListener('click', function () {
        var _savedId = _persistRoute();
        if (_savedId === null) return;
        _toast(_t('panel.map.savedPlan', 'Route saved — planning your trip…'), 'success');
        _planTripWithRoute(_savedId);
      });
    }
  }

  // The record handed to the designer by id — the route that was just saved.
  function _routeById(id) {
    if (id == null || typeof window === 'undefined' || !window.SavedRoutesPanel
      || typeof window.SavedRoutesPanel.getRoutes !== 'function') return null;
    try {
      var routes = window.SavedRoutesPanel.getRoutes() || [];
      for (var i = 0; i < routes.length; i++) {
        if (String(routes[i].id) === String(id)) return routes[i] || null;
      }
    } catch (_) { /* store unavailable — the designer opens without it */ }
    return null;
  }

  // Open the trip designer with a saved route APPLIED (user report: pressing
  // "Update & plan trip" flipped the shell to the designer and the route was
  // not loaded there — the old handler called globalStartFreshTrip(), which
  // only mounts the designer and never hands it anything). This mirrors the
  // SavedRoutes "Plan Trip" sequence exactly, the one path already proven to
  // open the trip WITH the route:
  //   1. close the inspector overlay (this panel is stacked; flipping the mode
  //      underneath it leaves the user staring at the same full panel),
  //   2. flip the shell into 'designing',
  //   3. mount the designer DEFERRED with `{ route }` as an explicit mount
  //      prop, because the shell needs the mode flip to land before the canvas
  //      can be mounted.
  // The shared create-trip gate runs first, so an active trip is never
  // silently discarded.
  function _planTripWithRoute(savedId) {
    var planRoute = _routeById(savedId);
    var go = function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
      } catch (_) { /* best-effort */ }
      if (typeof window !== 'undefined' && window.globalShellMode
        && typeof window.globalShellMode.set === 'function') {
        try { window.globalShellMode.set('designing'); } catch (_) {}
      }
      setTimeout(function () {
        var canvas = document.getElementById('shell-canvas');
        if (canvas && typeof window.globalMountTripDesignerView === 'function') {
          try {
            window.globalMountTripDesignerView(canvas, planRoute ? { route: planRoute } : {});
          } catch (_) {}
        }
      }, 50);
    };
    if (typeof window !== 'undefined' && typeof window.globalConfirmTripCreation === 'function') {
      window.globalConfirmTripCreation(go);
    } else {
      go();
    }
  }

  // ── ORS-key + demo explainer (shared by Calculate + the demo badge) ──
  function _hasOrsKey() {
    // Single source of truth is js/map-router.mjs (shared with the trip-map
    // router, audit F19). The inline read stays as the fallback for sandboxes
    // that mount the panel without the router module.
    var r = _mapRouter();
    if (r && typeof r.hasKey === 'function') return r.hasKey();
    var status = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
    return !!(status.openrouteservice && status.openrouteservice.configured);
  }
  function _openOrsDemoDialog(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    var d = (typeof window !== 'undefined') ? window.DemoDataDialog : null;
    if (d && typeof d.open === 'function') {
      try {
        d.open({
          providerKey: 'openrouteservice',
          titleKey: 'widget.demoData.dialog.title',
          titleFallback: 'Demo data',
          bodyKey: 'widget.demoData.dialog.body',
          bodyFallback: 'This is a preview, not live data, because an API key isn\u2019t connected yet. Add your free key to unlock live data.',
          actionKey: 'widget.demoData.dialog.action.apiKey',
          actionFallback: 'Add API key'
        });
        return;
      } catch (_) { /* fall through to the Preferences modal */ }
    }
    if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
      try { window.globalOpenPreferencesModal('apikeys'); } catch (_) {}
    }
  }
  // ── Shared routing seams (js/map-router.mjs) ────────────────────
  // The router owns the key probe, the 2..50 coordinate cap, the
  // transport/activity → profile map, the missing-key policy and the
  // stale-response guard, so the Map panel and the MapView route mode can
  // never disagree again (audit F19/F22/F23/F25/F26). Each helper keeps a
  // small inline fallback so the panel still works in harnesses that load
  // it without the module.
  function _mapRouter() {
    return (typeof window !== 'undefined' && window.MapRouter) ? window.MapRouter : null;
  }
  function _routeGuard() {
    var r = _mapRouter();
    if (_routeGuardState) return _routeGuardState;
    if (r && typeof r.createGuard === 'function') {
      _routeGuardState = r.createGuard();
    } else {
      _routeGuardState = (function () {
        var cur = 0;
        return { begin: function () { cur += 1; return cur; }, isCurrent: function (id) { return id === cur; } };
      })();
    }
    return _routeGuardState;
  }
  function _routeProfile(mode) {
    var r = _mapRouter();
    if (r && typeof r.profileFor === 'function') return r.profileFor(mode, _effectiveActivity());
    var PROFILES = { walk: 'foot-hiking', cycle: 'cycling-regular', car: 'driving-car', bus: 'driving-car' };
    return PROFILES[mode] || 'foot-hiking';
  }
  function _routeCoordinateCapExceeded(count) {
    var r = _mapRouter();
    if (r && typeof r.exceedsCoordinateCap === 'function') return r.exceedsCoordinateCap(count);
    return count > 50;
  }
  function _routeCoordinateCap() {
    var r = _mapRouter();
    return (r && r.MAX_ROUTE_COORDINATES) || 50;
  }
  // "Too many route points (57) — the router accepts up to 50 waypoints."
  // The limit is named so the user can act on it (audit F22).
  function _tooManyPointsMessage(count) {
    var max = _routeCoordinateCap();
    return _t('panel.map.tooManyPoints',
      'Too many route points ({count}) — the router accepts up to {max} waypoints. Remove stops or split the route.')
      .replace('{count}', String(count)).replace('{max}', String(max));
  }
  function _routeErrorInfo(error) {
    var r = _mapRouter();
    if (r && typeof r.classifyError === 'function') return r.classifyError(error);
    var message = (error && error.message) ? String(error.message) : '';
    if (message.indexOf('PROVIDER_AUTH_FAILED') !== -1 || message.indexOf('Invalid') !== -1) {
      return { key: 'panel.map.badApiKey', fallback: 'Invalid ORS API key. Update it in Preferences → API Keys.', level: 'error' };
    }
    return { key: 'panel.map.routeError', fallback: 'Could not calculate route.', level: 'warn' };
  }
  // The dashed preview line is a route-shaped placeholder, never a route:
  // remove it as soon as a real route (or a cleared route) takes over.
  function _clearFallbackRouteLine() {
    var hadPreview = !!_fallbackRouteLine;
    try {
      var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
      if (_fallbackRouteLine && mi && typeof mi.removeLayer === 'function') mi.removeLayer(_fallbackRouteLine);
      if (_fallbackJoinCasing && mi && typeof mi.removeLayer === 'function') mi.removeLayer(_fallbackJoinCasing);
    } catch (_) { /* best-effort */ }
    // The shaping handles belong to the line being replaced.
    if (_joinViaGroup) {
      try {
        var vmi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
        if (vmi && typeof vmi.removeLayer === 'function') vmi.removeLayer(_joinViaGroup);
      } catch (_) { /* best-effort */ }
      _joinViaGroup = null;
    }
    // The distance markers belong to the line being replaced.
    _clearDistanceMarkers();
    _fallbackRouteLine = null;
    _fallbackJoinCasing = null;
    _fallbackJoinKind = '';
    _fallbackJoinKm = null;
    // The preview carried its own direction arrows. A calculated route clears
    // the preview and then draws ITS arrows, so dropping the preview's set here
    // is both safe and the correct order.
    if (hadPreview) _clearRouteArrows();
  }
  // Local dashed preview (no APIs): connect routing waypoints in order so the
  // user sees a path without calling the directions service. Explicit/manual
  // no-key actions may still show the missing-key notice once per session.
  function _applyMissingRoutingKey(opts) {
    var o = opts || {};
    _clearFallbackRouteLine();
    var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
    // The straight chord the mount painted as a placeholder is superseded the
    // moment a route-shaped line exists: leaving it beside the shaped one drew
    // TWO lines between the same stops (user report 2026-12-09: "one that
    // follows the path … and another cyan that is a straight line between
    // waypoints. why do we have both?").
    _clearWaypointPlaceholder(mi);
    // The stops AND the shaping points between them — a line the user dragged
    // has to be the line that gets painted back (js/route-vias.mjs).
    var pts = _routeVias.joinPoints(_panelState.waypoints, _isRoutingWaypoint);
    if (mi && pts.length >= 2 && !_readOnlyMode && typeof window !== 'undefined' && window.L && typeof window.L.polyline === 'function') {
      var drawPts = pts;
      var snappedOk = false;
      try {
        var ml = window.mapLeaflet;
        // ONE LEG AT A TIME. `routed` is the snap's answer for the WHOLE line and
        // it is true when ANY pair followed a way — which is exactly how a join
        // kept a straight chord in the middle while the stops claimed mapped
        // paths (user report 2026-12-08: "sometimes instead of following the path
        // it draws a straight line"). So the line is composed leg by leg: the
        // downloaded ways for that pair, then the router's cached answer for the
        // same pair, and only then the straight span that is all we have until
        // one of the two answers.
        var snap = (ml && typeof ml.snapToLocalPathsReport === 'function')
          ? ml.snapToLocalPathsReport(pts) : null;
        var legs = (snap && Array.isArray(snap.legs) && snap.legs.length === pts.length - 1)
          ? snap.legs : null;
        if (legs) {
          var composed = [];
          var missing = [];
          for (var li = 0; li < legs.length; li++) {
            var legPath = (legs[li] && legs[li].routed && Array.isArray(legs[li].path)
              && legs[li].path.length >= 2) ? legs[li].path : null;
            if (!legPath && ml && typeof ml.osrmLegPath === 'function') {
              var routedLeg = ml.osrmLegPath(pts[li], pts[li + 1]);
              if (Array.isArray(routedLeg) && routedLeg.length >= 2) legPath = routedLeg;
            }
            if (!legPath) {
              legPath = [pts[li], pts[li + 1]];
              missing.push(li);
            }
            for (var pi = 0; pi < legPath.length; pi++) {
              var lp = legPath[pi];
              var tail = composed[composed.length - 1];
              if (tail && tail[0] === lp[0] && tail[1] === lp[1]) continue;
              composed.push(lp);
            }
          }
          drawPts = composed;
          snappedOk = missing.length === 0;
          // Ask for exactly what is missing — the free corridor first, then the
          // router — never for a leg one of them already holds. Either answer
          // redraws the line (`td:local-paths-data`).
          if (missing.length) {
            if (ml && typeof ml.ensurePathsForJoin === 'function') ml.ensurePathsForJoin(pts);
            if (ml && typeof ml.ensureJoinRoute === 'function') {
              for (var mq = 0; mq < missing.length; mq++) {
                ml.ensureJoinRoute([pts[missing[mq]], pts[missing[mq] + 1]]);
              }
            }
          }
        } else {
          // No per-leg report (nothing downloaded near the stops, or an older
          // surface): the whole line or nothing.
          if (snap && Array.isArray(snap.path) && snap.path.length >= 2) {
            drawPts = snap.path;
            snappedOk = !!snap.routed;
          }
          // The keyless OSRM fallback covers the case the downloads cannot —
          // the usual one while the Overpass mirrors answer 502. An answer it
          // already holds is reused with no request at all.
          if (!snappedOk && ml && typeof ml.osrmJoinPath === 'function') {
            var routedLine = ml.osrmJoinPath(pts);
            if (Array.isArray(routedLine) && routedLine.length >= 2) {
              drawPts = routedLine;
              snappedOk = true;
            }
          }
          if (!snappedOk && ml && typeof ml.ensurePathsForJoin === 'function') ml.ensurePathsForJoin(pts);
          if (!snappedOk && ml && typeof ml.ensureJoinRoute === 'function') ml.ensureJoinRoute(pts);
        }
      } catch (_) { /* best-effort snap */ }
      // Stacking is a pane decision, not an add-order accident: the join lives
      // above every path overlay (see `ensureJoinPane`), and a wider dark casing
      // keeps it readable over imagery and over the ways it follows.
      var joinPane = (window.mapLeaflet && typeof window.mapLeaflet.ensureJoinPane === 'function')
        ? window.mapLeaflet.ensureJoinPane(mi) : null;
      if (joinPane) {
        _fallbackJoinCasing = window.L.polyline(drawPts, {
          // The casing scales with the line so a thick join still reads as one
          // stroke rather than a bar with a hairline of colour.
          color: '#0b0f19', weight: _joinWeight + 4, opacity: 0.45,
          lineCap: 'round', lineJoin: 'round', pane: joinPane
        }).addTo(mi);
        if (_fallbackJoinCasing && _fallbackJoinCasing.bringToBack) _fallbackJoinCasing.bringToBack();
      }
      var joinStyle = { color: _joinColor, weight: _joinWeight, opacity: 1, lineCap: 'round', lineJoin: 'round' };
      if (joinPane) joinStyle.pane = joinPane;
      // Solid follows mapped ways, dashed cuts across: the dash is the legend.
      if (!snappedOk) joinStyle.dashArray = '10 8';
      _fallbackRouteLine = window.L.polyline(drawPts, joinStyle).addTo(mi);
      // The line can be SHAPED: click it to drop a point, drag a point to move
      // it, and the next paint follows the paths through it (user request
      // 2026-12-08: "allow me to modify the drawing path between waypoints"
      // ... "it should try to follow the path too of course").
      _bindJoinPathEditing(mi, _fallbackRouteLine);
      // The list's total comes from THIS line, and says which kind it is.
      _fallbackJoinKind = snappedOk ? 'routed' : 'straight';
      _fallbackJoinKm = _kmAlongLatLngs(drawPts);
      // A preview is still a route-shaped line, so it carries the same
      // direction arrows a calculated route does: dropping two stops used to
      // leave a dashed line with no way to tell which end is first.
      _drawRouteArrows(drawPts);
      // …and a marker at every whole km/mile, so the line can be read as a
      // distance without measuring it (user request 2026-12-08).
      _drawDistanceMarkers(drawPts);
      // A preview that follows mapped paths and one that cuts straight across
      // look different, but WHY differs is what the tooltip says.
      try {
        if (_fallbackRouteLine.bindTooltip) {
          _fallbackRouteLine.bindTooltip(
            snappedOk ? _t('map.join.followsPaths', 'Follows mapped paths')
              : _t('map.join.straightLine', 'Straight line — no mapped path here yet'),
            { sticky: true }
          );
        }
      } catch (_) { /* decoration only */ }
    } else if (mi && !_readOnlyMode) {
      var r = _mapRouter();
      var ends = _routeEnds();
      if (r && typeof r.applyMissingKeyPolicy === 'function') {
        var res = r.applyMissingKeyPolicy({
          map: mi, origin: ends.origin, destination: ends.destination,
          draw: !!mi && !!ends.origin && !!ends.destination,
          quiet: true,
          notify: function () {}
        });
        if (res && res.layer) {
          _fallbackRouteLine = res.layer;
          if (typeof res.layer.getLatLngs === 'function') {
            try { _drawRouteArrows(res.layer.getLatLngs()); } catch (_) { /* decoration only */ }
          }
        }
      }
    }
    if (!o.quiet) {
      var r2 = _mapRouter();
      if (r2 && typeof r2.applyMissingKeyPolicy === 'function') {
        r2.applyMissingKeyPolicy({ draw: false, quiet: false, notify: function (level, key, fallback) { _toast(_t(key, fallback), level); } });
      } else {
        _toast(_t('panel.map.needApiKey', 'Only the route line needs a key — add a free OpenRouteService key in Preferences → API Keys. The map, tiles and saved routes work without one.'), 'warn');
      }
    }
  }

  // ── Shaping the painted line between stops ─────────────────────────────
  // The model is js/route-vias.mjs (pure, unit-tested): a via is a point the
  // line must pass through, stored ON the stop it leaves from, so it rides the
  // waypoint through save → account → load with no second store. The snap
  // already follows ways between consecutive points, so more points is all the
  // routing this needs — and it costs no API call.
  var _joinViaGroup = null;

  // A marker at every whole unit along the painted line. The unit is the user's
  // own (pref_dist_unit via the canonical Units module), and the count is
  // bounded so a 300 km line does not paper the map.
  var _distanceMarkerGroup = null;
  function _clearDistanceMarkers() {
    if (!_distanceMarkerGroup) return;
    try {
      var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
      if (mi && typeof mi.removeLayer === 'function') mi.removeLayer(_distanceMarkerGroup);
    } catch (_) { /* best-effort */ }
    _distanceMarkerGroup = null;
  }
  function _drawDistanceMarkers(latlngs) {
    _clearDistanceMarkers();
    if (_readOnlyMode || !window.L || typeof window.L.marker !== 'function'
        || typeof window.L.divIcon !== 'function' || typeof window.L.layerGroup !== 'function') return;
    var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
    if (!mi) return;
    var unit = _routeShapes.distanceUnit(window.Units);
    var marks = _routeShapes.distanceMarkersAlong(latlngs, { unit: unit });
    if (!marks.length) return;
    var group = window.L.layerGroup().addTo(mi);
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      var icon = window.L.divIcon({
        className: 'mp-km-marker', iconSize: [1, 1], iconAnchor: [0, 0],
        html: '<span>' + _escM(String(m.value)) + '</span>'
      });
      try {
        var marker = window.L.marker([m.lat, m.lon], {
          icon: icon, interactive: false, keyboard: false,
          title: _t('panel.map.unitMarkerTitle', 'Distance marker')
        });
        group.addLayer(marker);
      } catch (_) { /* decoration only */ }
    }
    _distanceMarkerGroup = group;
  }

  /** The painted line as a minimal GeoJSON LineString. */
  function _paintedRouteFeature() {
    if (!_fallbackRouteLine || typeof _fallbackRouteLine.getLatLngs !== 'function') return null;
    var latlngs = [];
    try { latlngs = _fallbackRouteLine.getLatLngs() || []; } catch (_) { return null; }
    if (!Array.isArray(latlngs) || latlngs.length < 2) return null;
    var coords = [];
    for (var i = 0; i < latlngs.length; i++) {
      var p = latlngs[i];
      if (!p || typeof p.lat !== 'number' || typeof p.lng !== 'number') continue;
      coords.push([Math.round(p.lng * 1e6) / 1e6, Math.round(p.lat * 1e6) / 1e6]);
    }
    if (coords.length < 2) return null;
    return {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: coords },
      properties: { source: 'local-paths', routed: _fallbackJoinKind === 'routed' }
    };
  }

  function _refreshShapedLine() {
    try { _applyMissingRoutingKey({ quiet: true }); } catch (_) { /* best-effort */ }
    try { _renderWaypointList(); } catch (_) { /* list is optional */ }
  }

  // ── The edit toolbar (user request 2026-12-08) ────────────────────────
  // Loop back to the start · out and back · swap the ends, then undo/redo. The
  // SHAPES are js/route-shapes.mjs (pure, unit-tested); this block owns only the
  // buttons and the history they step through.
  var _routeHistory = [];
  var _routeHistoryAt = -1;

  function _routeSnapshot() {
    try { return JSON.parse(JSON.stringify(_panelState.waypoints || [])); }
    catch (_) { return []; }
  }

  /**
   * Make sure the history has a starting point BEFORE the first change.
   *
   * Undo used to begin at whatever the route looked like when the toolbar first
   * appeared — which is when a polyline first exists, i.e. after the second
   * stop — so the stops already on the map could never be undone (user report
   * 2026-12-08: "the new toolbar has an undo option but it doesn't let me undo
   * an added waypoint"). Called at the start of every mutation.
   */
  function _ensureRouteHistory() {
    if (!_routeHistory.length) _pushRouteHistory();
  }

  /** Record the state AFTER a change, so undo has somewhere to go back to. */
  function _pushRouteHistory() {
    var snap = _routeSnapshot();
    _routeHistory = _routeHistory.slice(0, _routeHistoryAt + 1);
    // A deep history of a long route is memory the map does not need.
    if (_routeHistory.length >= 40) _routeHistory.shift();
    _routeHistory.push(snap);
    _routeHistoryAt = _routeHistory.length - 1;
    _syncToolbarButtons();
  }

  function _stepRouteHistory(delta) {
    var next = _routeHistoryAt + delta;
    if (next < 0 || next >= _routeHistory.length) return false;
    _routeHistoryAt = next;
    _panelState.waypoints = JSON.parse(JSON.stringify(_routeHistory[next]));
    _syncRouteRoles();
    if (_slotEl) { _renderWaypointList(); _updateStats(); }
    _refreshShapedLine();
    _syncToolbarButtons();
    return true;
  }

  function _syncToolbarButtons() {
    var host = document.getElementById ? document.getElementById('map-inline-container') : null;
    var bar = host && host.querySelector ? host.querySelector('.mp-edit-toolbar') : null;
    if (!bar) return;
    var undo = bar.querySelector('[data-tb="undo"]');
    var redo = bar.querySelector('[data-tb="redo"]');
    if (undo) undo.disabled = _routeHistoryAt <= 0;
    if (redo) redo.disabled = _routeHistoryAt >= _routeHistory.length - 1;
  }

  var _TB_ICONS = {
    loop: '<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v5h-5"/>',
    back: '<path d="M6 20V9a4 4 0 0 1 8 0v11"/><path d="M10 16l4 4 4-4"/>',
    swap: '<path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/>',
    undo: '<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v6h6"/>',
    redo: '<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v6h-6"/>'
  };
  var _TB_ITEMS = [
    ['loop', 'panel.map.tbLoop', 'Loop back to the start'],
    ['back', 'panel.map.tbBack', 'Out and back'],
    ['swap', 'panel.map.tbSwap', 'Swap start and end'],
    ['sep', '', ''],
    ['undo', 'panel.map.tbUndo', 'Undo'],
    ['redo', 'panel.map.tbRedo', 'Redo']
  ];

  function _applyRouteShape(shapeFn) {
    if (_readOnlyMode) return false;
    _ensureRouteHistory();
    var res = null;
    try { res = shapeFn(_panelState.waypoints, _isRoutingWaypoint); } catch (_) { return false; }
    if (!res || !res.changed) {
      if (res && res.reason === 'fewerThanTwo') {
        _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to calculate a route'), 'warn');
      } else if (res && res.reason === 'alreadyLoop') {
        _toast(_t('panel.map.tbAlreadyLoop', 'This route already ends where it started'), 'info');
      }
      return false;
    }
    _panelState.waypoints = res.waypoints;
    _syncRouteRoles();
    if (_slotEl) { _renderWaypointList(); _updateStats(); }
    _refreshShapedLine();
    _pushRouteHistory();
    return true;
  }

  /** The toolbar lives IN the map container, so it travels with the map. */
  function _ensureEditToolbar(mi) {
    if (_readOnlyMode || !mi || typeof mi.getContainer !== 'function' || !document.createElement) return;
    var host = null;
    try { host = mi.getContainer(); } catch (_) { return; }
    if (!host || !host.appendChild) return;
    if (host.querySelector && host.querySelector('.mp-edit-toolbar')) { _syncToolbarButtons(); return; }
    var bar = document.createElement('div');
    bar.className = 'mp-edit-toolbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', _t('panel.map.editToolbar', 'Route edits'));
    var html = '';
    for (var i = 0; i < _TB_ITEMS.length; i++) {
      var key = _TB_ITEMS[i][0];
      if (key === 'sep') { html += '<span class="mp-edit-tb-sep" aria-hidden="true"></span>'; continue; }
      var label = _t(_TB_ITEMS[i][1], _TB_ITEMS[i][2]);
      html += '<button type="button" class="mp-edit-tb" data-tb="' + key + '"'
        + ' title="' + _escM(label) + '" aria-label="' + _escM(label) + '">'
        + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"'
        + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + (_TB_ICONS[key] || '') + '</svg></button>';
    }
    bar.innerHTML = html;
    host.appendChild(bar);
    bar.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-tb]') : null;
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      var what = btn.getAttribute('data-tb');
      if (what === 'loop') _applyRouteShape(_routeShapes.loopBack);
      else if (what === 'back') _applyRouteShape(_routeShapes.outAndBack);
      else if (what === 'swap') _applyRouteShape(_routeShapes.swapEnds);
      else if (what === 'undo') _stepRouteHistory(-1);
      else if (what === 'redo') _stepRouteHistory(1);
    });
    // A tap on the bar must not become a map click (which would add a stop).
    ['mousedown', 'touchstart', 'dblclick', 'wheel'].forEach(function (evt) {
      bar.addEventListener(evt, function (e) {
        e.stopPropagation();
        if (window.L && window.L.DomEvent && typeof window.L.DomEvent.disableClickPropagation === 'function') {
          try { window.L.DomEvent.disableClickPropagation(bar); } catch (_) {}
        }
      });
    });
    if (!_routeHistory.length) _pushRouteHistory();
    _syncToolbarButtons();
  }

  /** Drawing needs to SEE the paths it follows. The local-path overlay draws
   *  from z12, but a single trail is only legible from about z16 — so the FIRST
   *  stop zooms there, centred on the stop itself, and switches the overlay on
   *  (user request 2026-12-08: "zoom in to the level where we can actually see
   *  the local paths"). Later stops leave the view alone: the user framed that
   *  map, and moving it under them on every add loses the route being built. */
  var DRAWING_ZOOM = 16;
  function _ensureDrawingZoom(point) {
    var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
    if (!mi || typeof mi.setView !== 'function') return;
    // Not the first stop: the zoom belongs to the user from here on.
    if (_panelState.waypoints && _panelState.waypoints.length > 1) return;
    var lat = (point && typeof point.lat === 'number') ? point.lat : null;
    var lon = (point && typeof point.lon === 'number') ? point.lon : null;
    var z = 0;
    try { z = (typeof mi.getZoom === 'function') ? mi.getZoom() : 0; } catch (_) { z = 0; }
    // Only ever zoom IN, and only with a known point: setView also centres, so
    // the stop that was just added cannot end up off-screen after the zoom.
    if (lat !== null && lon !== null && !(z >= DRAWING_ZOOM)) {
      try { mi.setView([lat, lon], DRAWING_ZOOM); } catch (_) { /* a stub map has no view to set */ }
    }
    // Zooming in to a map with the paths switched off would show none of them:
    // the overlay comes on with the first stop, so the second one can be placed
    // on the path it will actually follow.
    try {
      var ml = window.mapLeaflet;
      if (ml && typeof ml.localPathsLayerState === 'function' && !ml.localPathsLayerState()
          && typeof ml.toggleLocalPathsLayer === 'function') ml.toggleLocalPathsLayer(true);
    } catch (_) { /* the overlay is optional */ }
  }

  /** One draggable handle per shaping point, in the join's own pane. */
  function _drawViaHandles(mi) {
    if (_joinViaGroup) {
      try { if (mi && typeof mi.removeLayer === 'function') mi.removeLayer(_joinViaGroup); } catch (_) {}
      _joinViaGroup = null;
    }
    if (!mi || _readOnlyMode || !window.L || typeof window.L.marker !== 'function'
        || typeof window.L.divIcon !== 'function' || typeof window.L.layerGroup !== 'function') return;
    var pane = (window.mapLeaflet && typeof window.mapLeaflet.ensureJoinPane === 'function')
      ? window.mapLeaflet.ensureJoinPane(mi) : null;
    var group = window.L.layerGroup().addTo(mi);
    var wps = _panelState.waypoints || [];
    var icon = window.L.divIcon({ className: 'mp-via-handle', iconSize: [44, 44], iconAnchor: [22, 22] });
    for (var i = 0; i < wps.length; i++) {
      var vias = _routeVias.normalizeVias(wps[i].vias);
      for (var vi = 0; vi < vias.length; vi++) {
        (function (legIndex, viaIndex, via) {
          var marker = window.L.marker([via.lat, via.lon], {
            draggable: true, icon: icon, zIndexOffset: 1200,
            title: _t('panel.map.viaHandleTitle', 'Drag to move this point · double-tap to remove'),
            pane: pane || undefined
          });
          marker.on('dragend', function () {
            _ensureRouteHistory();
            var ll = null;
            try { ll = marker.getLatLng(); } catch (_) { return; }
            if (!ll) return;
            var res = _routeVias.moveVia(_panelState.waypoints, legIndex, viaIndex, { lat: ll.lat, lon: ll.lng });
            if (!res.moved) return;
            _panelState.waypoints = res.waypoints;
            _refreshShapedLine();
            _pushRouteHistory();
          });
          // Double-tap / double-click removes it (the drag is the primary use).
          var lastTap = 0;
          marker.on('click', function () {
            _ensureRouteHistory();
            var now = Date.now();
            if (now - lastTap > 350) { lastTap = now; return; }
            lastTap = 0;
            var res = _routeVias.removeVia(_panelState.waypoints, legIndex, viaIndex);
            if (!res.removed) return;
            _panelState.waypoints = res.waypoints;
            _refreshShapedLine();
            _pushRouteHistory();
            _toast(_t('panel.map.viaRemoved', 'Point removed'), 'info');
          });
          group.addLayer(marker);
        })(i, vi, vias[vi]);
      }
    }
    _joinViaGroup = group;
  }

  /**
   * Grab the painted line and drag it (user request 2026-12-08).
   *
   * A press on the line drops a shaping point where the finger is and takes
   * over the gesture: the line stops panning the map, a dashed ghost previews
   * the new leg, and on release the real line re-snaps along the downloaded
   * paths THROUGH the point — no API call, the same snap the join always uses.
   * Re-snapping on every mousemove would rebuild the path graph dozens of
   * times a second, which is why the drag previews and the release routes.
   */
  function _beginLineDrag(mi, ev) {
    if (_readOnlyMode || !mi || !ev || !ev.latlng) return false;
    _ensureRouteHistory();
    var wps = _panelState.waypoints || [];
    var grab = { lat: ev.latlng.lat, lon: ev.latlng.lng };
    var leg = _routeVias.legIndexForPoint(wps, grab, _isRoutingWaypoint);
    if (leg < 0) return false;
    var ins = _routeVias.insertVia(wps, leg, grab, _isRoutingWaypoint);
    if (!ins.added) {
      if (ins.reason === 'leg' || ins.reason === 'total') {
        _toast(_t('panel.map.viaLimit', 'This route has as many shaping points as it can hold'), 'warn');
      }
      return false;
    }
    _panelState.waypoints = ins.waypoints;
    // Which of the leg's points did the insert add? It is the one at the grab.
    var vias = _routeVias.normalizeVias(_panelState.waypoints[leg].vias);
    var target = { lat: Math.round(grab.lat * 1e6) / 1e6, lon: Math.round(grab.lon * 1e6) / 1e6 };
    var viaIndex = -1;
    for (var vi = 0; vi < vias.length; vi++) {
      if (vias[vi].lat === target.lat && vias[vi].lon === target.lon) { viaIndex = vi; break; }
    }
    if (viaIndex < 0) return false;
    var prev = _panelState.waypoints[leg];
    var next = null;
    for (var ni = leg + 1; ni < _panelState.waypoints.length; ni++) {
      if (_isRoutingWaypoint(_panelState.waypoints[ni])) { next = _panelState.waypoints[ni]; break; }
    }
    var L = window.L;
    var pane = (window.mapLeaflet && typeof window.mapLeaflet.ensureJoinPane === 'function')
      ? window.mapLeaflet.ensureJoinPane(mi) : null;
    var ghost = null;
    if (L && typeof L.polyline === 'function' && prev && next) {
      var ghostStyle = { color: _joinColor, weight: _joinWeight, opacity: 0.75, dashArray: '8 6', lineCap: 'round' };
      if (pane) ghostStyle.pane = pane;
      try { ghost = L.polyline([[prev.lat, prev.lon], [grab.lat, grab.lon], [next.lat, next.lon]], ghostStyle).addTo(mi); } catch (_) { ghost = null; }
    }
    // The map must not pan while the line is being dragged.
    var draggingWasOn = false;
    try { if (mi.dragging && mi.dragging.enabled && mi.dragging.enabled()) { draggingWasOn = true; mi.dragging.disable(); } } catch (_) {}
    var container = null;
    try { container = mi.getContainer(); } catch (_) { container = null; }
    var onMove = function (e) {
      if (!e) return;
      var ll = e.latlng || null;
      if (!ll && container) return;
      if (!ll) return;
      var moved = _routeVias.moveVia(_panelState.waypoints, leg, viaIndex, { lat: ll.lat, lon: ll.lng });
      if (moved.moved) _panelState.waypoints = moved.waypoints;
      if (ghost && ghost.setLatLngs) {
        try { ghost.setLatLngs([[prev.lat, prev.lon], [ll.lat, ll.lng], [next.lat, next.lon]]); } catch (_) {}
      }
    };
    var finish = function () {
      try { mi.off('mousemove', onMove); mi.off('mouseup', finish); } catch (_) {}
      try { if (container && container.removeEventListener) container.removeEventListener('mouseup', finish); } catch (_) {}
      if (ghost && typeof mi.removeLayer === 'function') { try { mi.removeLayer(ghost); } catch (_) {} }
      if (draggingWasOn) { try { mi.dragging.enable(); } catch (_) {} }
      // Now the expensive part, once: follow the paths through the new point.
      _refreshShapedLine();
      _pushRouteHistory();
    };
    try {
      mi.on('mousemove', onMove);
      mi.on('mouseup', finish);
      // A release outside the map still ends the drag.
      if (container && container.addEventListener) container.addEventListener('mouseup', finish);
    } catch (_) { finish(); }
    return true;
  }

  /** Press the painted line to shape the leg under it (drag to place the point). */
  function _bindJoinPathEditing(mi, line) {
    // The edit toolbar rides the map, and a route line is exactly when its
    // actions mean something (loop · out-and-back · swap · undo/redo).
    _ensureEditToolbar(mi);
    if (!mi || !line || _readOnlyMode || typeof line.on !== 'function') { _drawViaHandles(mi); return; }
    // mousedown, not click: the gesture is a DRAG of the line, and a click is
    // simply a drag that did not move. Stopping propagation here is what keeps
    // the map from panning out from under it.
    line.on('mousedown', function (ev) {
      if (ev && ev.originalEvent && window.L && window.L.DomEvent && typeof window.L.DomEvent.stopPropagation === 'function') {
        try { window.L.DomEvent.stopPropagation(ev.originalEvent); } catch (_) {}
      }
      _beginLineDrag(mi, ev);
    });
    _drawViaHandles(mi);
  }

  // Transport selection dialog — shown when the user clicks "Get directions".
  // Creates an inline overlay with transport options. Selecting one runs the
  // route calculation immediately.
  function _showTransportDialog(slotEl) {
    if (_panelState.waypoints.length < 2) {
      _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to calculate a route'), 'warn');
      return;
    }
    var cur = _currentTransport();
    var modes = ['walk', 'cycle', 'car', 'bus'];
    var h = '<div class="mp-transport-dialog-overlay" role="dialog" aria-label="' + _escM(_t('panel.map.chooseTransport', 'Choose transport')) + '">'
      + '<div class="mp-transport-dialog">'
      + '<div class="mp-transport-dialog-title">' + _escM(_t('panel.map.routeByLabel', 'Route by')) + '</div>'
      + '<div class="mp-transport-dialog-options">';
    for (var i = 0; i < modes.length; i++) {
      var m = modes[i];
      var isCur = m === cur;
      h += '<button type="button" class="mp-transport-dialog-opt' + (isCur ? ' active' : '') + '" data-transport="' + m + '">'
        + '<span class="mp-transport-dialog-ico" aria-hidden="true">' + (TRANSPORT_ICONS[m] || '🚶') + '</span>'
        + '<span class="mp-transport-dialog-label">' + _escM(TRANSPORT_LABELS[m] || m) + '</span>'
        + '</button>';
    }
    h += '</div>'
      + '<button type="button" class="mp-transport-dialog-cancel">' + _escM(_t('common.cancel', 'Cancel')) + '</button>'
      + '</div></div>';
    var host = slotEl || document.body;
    var wrap = document.createElement('div');
    wrap.innerHTML = h;
    var overlay = wrap.firstChild;
    host.appendChild(overlay);
    function _close() { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }
    overlay.querySelector('.mp-transport-dialog-cancel').addEventListener('click', _close);
    overlay.addEventListener('click', function (ev) { if (ev.target === overlay) _close(); });
    var optBtns = overlay.querySelectorAll('.mp-transport-dialog-opt');
    for (var j = 0; j < optBtns.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.getAttribute('data-transport') || 'walk';
          _close();
          // Remember the choice (the retired header "Route by" pill was the
          // only other writer of the persisted mode).
          _lastTransportMode = mode;
          _persistTransport(mode);
          _calculateRoute(mode);
        });
      })(optBtns[j]);
    }
  }

  // Shared calculate entry: waypoint-count + coordinate-cap + ORS-key checks,
  // then run the route with the given (or current) transport profile. Used by
  // the primary Calculate button AND the calc-time profile chooser (pick a
  // mode → run).
  function _attemptCalculate(e, mode) {
    if (_panelState.waypoints.length < 2) {
      _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to calculate a route'), 'warn');
      return;
    }
    // Over-cap: explain the limit instead of letting the server reject the
    // request with a generic failure (audit F22).
    if (_routeCoordinateCapExceeded(_panelState.waypoints.length)) {
      _toast(_tooManyPointsMessage(_panelState.waypoints.length), 'warn');
      return;
    }
    if (!_hasOrsKey()) {
      // Shared missing-key policy: dashed preview + one explanation (the
      // demo badge stays clickable for the guided "add API key" dialog).
      _applyMissingRoutingKey({ quiet: false });
      _updateStats();
      return;
    }
    _calculateRoute(mode || _currentTransport());
  }

  // ── Calculate real route via OpenRouteService ──
  // opts.quiet suppresses the progress/success toasts for the auto-route path
  // (the demo badge already explains the key requirement, and spamming
  // "Route ready!" on every waypoint drop would be noise). Failures always
  // speak up: the response is stamped with a guard id so only the newest
  // request may paint (audit F23), and the error taxonomy is shared with the
  // MapView router (audit F25).
  function _calculateRoute(mode, opts) {
    var wps = _panelState.waypoints;
    if (wps.length < 2) return;
    mode = mode || 'walk';
    opts = opts || {};

    // Route requests use the authenticated server adapter; the browser only
    // needs the status-only DTO to decide whether to offer the action.
    if (!_hasOrsKey()) {
      _applyMissingRoutingKey({ quiet: !!opts.quiet });
      _updateStats();
      return;
    }

    // Build coordinates in GeoJSON order [lon, lat] — only routing waypoints
    // participate in the ORS request. POI waypoints (water, camp, food, …)
    // are displayed on the map but excluded from route calculation.
    var coords = [];
    var routingIndices = [];
    for (var i = 0; i < wps.length; i++) {
      if (_isRoutingWaypoint(wps[i])) {
        coords.push([wps[i].lon, wps[i].lat]);
        routingIndices.push(i);
      }
    }
    if (coords.length < 2) {
      if (!opts.quiet) _toast(_t('panel.map.needWaypoints', 'Add at least 2 route stops to calculate a route'), 'warn');
      _updateStats();
      return;
    }
    // The server adapter accepts at most _routeCoordinateCap() points, while
    // imports can hold far more. Name the limit rather than letting the
    // request bounce (audit F22).
    if (_routeCoordinateCapExceeded(coords.length)) {
      if (!opts.quiet) {
        _toast(_tooManyPointsMessage(coords.length), 'warn');
      } else if (!_routeCapNoticeShown) {
        _routeCapNoticeShown = true;
        _toast(_tooManyPointsMessage(coords.length), 'warn');
      }
      _updateStats();
      return;
    }

    if (!opts.quiet) _toast(_t('panel.map.calculating', 'Calculating route…'), 'info');
    _lastTransportMode = mode;  // remember transport mode for stats + details display

    var profile = _routeProfile(mode);
    var guard = _routeGuard();
    var guardId = guard.begin();

    // Call the authenticated provider adapter. The server owns the
    // credential and returns only route data.
    try {
      if (!window.API || typeof window.API.apiRequest !== 'function') throw new Error('Routing unavailable');
      window.API.apiRequest('/providers/openrouteservice/route', 'POST', {
        profile,
        coordinates: coords,
        elevation: true,
      }).then(function (response) {
        if (!guard.isCurrent(guardId)) return;  // a newer route request won
        var collection = response && response.route;
        var feat = collection && collection.features && collection.features[0];
        if (!feat) throw new Error('No route returned.');
        // Commit the calculated feature BEFORE rendering stats. The footer state
        // is derived from this marker, so Calculate must disappear as soon as
        // the routing response is accepted (not one render later).
        _routeFeature = feat;
        _drawRoutePolyline(feat);
        _updateStatsFromRoute(feat);
        _pushElevationData(feat);
        _renderRouteDetails();
        _updateFooterState();
        // Expand the Details strip so the user sees route metadata + elevation
        // immediately after calculation (the component keeps aria in sync).
        if (_routeDetailsHandle) _routeDetailsHandle.setCollapsed(false);
        if (!opts.quiet) _toast(_t('panel.map.routeReady', 'Route ready!'), 'success');
      }).catch(function (error) {
        if (!guard.isCurrent(guardId)) return;  // stale failure — ignore
        var info = _routeErrorInfo(error);
        _toast(_t(info.key, info.fallback), info.level || 'warn');
        _updateStats();
      });
    } catch (_) {
      if (guard.isCurrent(guardId)) {
        _toast(_t('panel.map.routeError', 'Could not calculate route.'), 'warn');
        _updateStats();
      }
    }
  }

  // ── Auto-route between waypoints ──
  // No automatic directions API calls when adding/editing waypoints for now.
  // Keep a local dashed preview between endpoints so the route shape is still
  // visible without any external API. Manual Trace mode and explicit Calculate
  // Route remain available.
  function _scheduleAutoRoute() {
    if (_readOnlyMode || _panelState.view === 'condensed') return;
    if (_autoRouteTimer) { clearTimeout(_autoRouteTimer); _autoRouteTimer = null; }
    if (!_panelState.waypoints || _panelState.waypoints.length < 2) {
      _clearFallbackRouteLine();
      return;
    }
    if (!_mounted) return;
    // No API routing: draw/update the local dashed preview only.
    _applyMissingRoutingKey({ quiet: true });
  }

  // Re-fit the map to the route content once the container has reached its
  // final size. Editing a saved route (routeFeature geometry) must keep the
  // view ON the route polyline (_mpRoute); a fresh draw / favourites viewer
  // fits the waypoint marker group (_mpWpGroup) instead. Includes the
  // invalidateSize so a fit measured against a stale container size is
  // corrected — invalidateSize alone re-renders tiles but never re-fits.
  /** Frame the ONE place the caller pointed at (`props.focusPois`).
   *  A viewer opened on a single place — a Saved Routes row's "Show on the
   *  map", a nearby-trail row — used to fit the ROUTE it was also handed, so
   *  the map opened somewhere along the line with the place it named off to one
   *  side (user report 2026-11-28: "it shows the map but it is not centered on
   *  the selected POI"). Zoom 15 is the same "show this place" zoom the rail
   *  preview uses, so tapping a row and then opening its map land identically.
   *  Several pointed places keep the fit-all behaviour (the nearby-trails
   *  request: frame every POI around the user's location), and a mount that
   *  points at nothing fits the route exactly as before. */
  function _centerFocusedPoi() {
    if (_focusPois.length !== 1) return false;
    var fp = _focusPois[0];
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || typeof mi.setView !== 'function') return false;
    if (!fp || !isFinite(fp.lat) || !isFinite(fp.lon)) return false;
    try { if (typeof mi.invalidateSize === 'function') mi.invalidateSize(); } catch (_) {}
    try { mi.setView([fp.lat, fp.lon], 15); } catch (_) { return false; }
    return true;
  }

  function _fitMapToRoute() {
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || typeof mi.fitBounds !== 'function') return;
    try { if (typeof mi.invalidateSize === 'function') mi.invalidateSize(); } catch (_) {}
    // One pointed place IS the frame: the caller opened the map on it. Checked
    // here rather than at the boot fit alone, because the sheet's settle refit
    // and the sidebar toggle re-run this afterwards — centring once and then
    // re-fitting the route would slide the place back off screen.
    if (_centerFocusedPoi()) return;
    var target = mi._mpRoute || mi._mpWpGroup;
    if (!target || typeof target.getBounds !== 'function') return;
    var pad = mi._mpRoute ? 40 : 30;
    try { mi.fitBounds(target.getBounds(), { padding: [pad, pad] }); } catch (_) {}
  }

  /* ── Direction arrows along the route (user request 2026-11-29) ─────────
     A single cyan line says where the route goes but not which END is which,
     and that changes the plan: the same leg ridden downhill is a different
     ride from the one climbed. Arrows ride the geometry at a spacing measured
     in SCREEN pixels, so their density follows the zoom the user is at rather
     than the number of ORS vertices (a motorway leg and a hairpin both get
     readable arrows), and they are redrawn on zoom for the same reason. */
  var ROUTE_ARROW_GAP_PX = 130;

  function _routeArrowIcon(deg) {
    var svg = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">'
      + '<path d="M12 2.6 20 21l-8-4.6L4 21z" fill="#0b0f19" fill-opacity="0.55"'
      + ' stroke="#22d3ee" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    return window.L.divIcon({
      className: 'mp-route-arrow',
      html: '<span class="mp-route-arrow-glyph" style="transform: rotate(' + deg.toFixed(1) + 'deg)">' + svg + '</span>',
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });
  }

  function _clearRouteArrows() {
    var mi = typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi) return;
    mi._mpRouteLatLngs = null;
    if (!mi._mpRouteArrows) return;
    try { mi.removeLayer(mi._mpRouteArrows); } catch (_) { /* already gone */ }
    mi._mpRouteArrows = null;
  }

  /** Draw the direction arrows for `latlngs`, replacing any previous set. */
  function _drawRouteArrows(latlngs) {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet
        || !window.mapLeaflet.mapInstance) return;
    var mi = window.mapLeaflet.mapInstance;
    var L = window.L;
    // Arrows are decoration on top of the line, never a precondition for it:
    // a map instance without the projection API (or a Leaflet stub) simply
    // loses the arrows instead of taking the route paint down with it.
    if (typeof mi.latLngToLayerPoint !== 'function' || typeof mi.layerPointToLatLng !== 'function') return;
    if (typeof L.point !== 'function' || typeof L.marker !== 'function' || typeof L.divIcon !== 'function') return;
    var path = Array.isArray(latlngs) && latlngs.length >= 2 ? latlngs : null;
    _clearRouteArrows();
    if (!path) return;
    mi._mpRouteLatLngs = path;
    var pts = [];
    for (var i = 0; i < path.length; i++) pts.push(mi.latLngToLayerPoint(path[i]));
    var group = L.layerGroup();
    // Half a gap in, so no arrow sits under the start chip.
    var carry = ROUTE_ARROW_GAP_PX / 2;
    for (var s = 1; s < pts.length; s++) {
      var a = pts[s - 1];
      var b = pts[s];
      var dx = b.x - a.x;
      var dy = b.y - a.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (!len) continue;
      // Screen bearing: the glyph points UP, so north (dy<0) is 0deg.
      var deg = Math.atan2(dy, dx) * 180 / Math.PI + 90;
      for (var travel = carry; travel <= len; travel += ROUTE_ARROW_GAP_PX) {
        var t = travel / len;
        var ll = mi.layerPointToLatLng(L.point(a.x + dx * t, a.y + dy * t));
        group.addLayer(L.marker(ll, {
          icon: _routeArrowIcon(deg),
          interactive: false,   // decoration: never steals a tap from the line
          keyboard: false,
          zIndexOffset: -1000   // under every waypoint chip
        }));
      }
      carry = travel - len;
    }
    group.addTo(mi);
    mi._mpRouteArrows = group;
    // Spacing is in pixels, so a zoom changes how many arrows fit.
    if (!mi._mpArrowZoomBound) {
      mi._mpArrowZoomBound = true;
      mi.on('zoomend', function () {
        if (mi._mpRouteLatLngs) _drawRouteArrows(mi._mpRouteLatLngs);
      });
    }
  }

  /** Retire the straight chord `_drawWaypointPolyline` drew as a placeholder.
   *
   *  It marks the line it created (`mi._mpWaypointPlaceholder`) so a route that
   *  already replaced `mi._mpRoute` is never mistaken for it — the shaped line
   *  and the real calculated route write that same property.
   */
  function _clearWaypointPlaceholder(mi) {
    if (!mi || !mi._mpWaypointPlaceholder) return;
    try {
      if (typeof mi.removeLayer === 'function') mi.removeLayer(mi._mpWaypointPlaceholder);
    } catch (_) { /* already gone */ }
    if (mi._mpRoute === mi._mpWaypointPlaceholder) mi._mpRoute = null;
    mi._mpWaypointPlaceholder = null;
  }

  // ── Draw route polyline on the Leaflet map ──
  // Straight line through the current waypoints — the viewer's route when no
  // routed geometry exists. Mirrors _drawRoutePolyline's polyline creation
  // (shared builder + shared color) without the ORS step/elevation coupling.
  function _drawWaypointPolyline(routingOnly) {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet
        || !window.mapLeaflet.mapInstance) return;
    if (typeof window.mapLeaflet.createRoutePolyline !== 'function') return;
    var mi = window.mapLeaflet.mapInstance;
    // A line that already follows the paths IS the route. This chord exists for
    // its ABSENCE (a viewer with no geometry), so it must never be drawn beside
    // it — whichever of the two painted first.
    if (_fallbackRouteLine) return;
    var wps = _panelState.waypoints || [];
    var latlngs = [];
    for (var i = 0; i < wps.length; i++) {
      // `routingOnly` is the line the ROUTE runs along, so a tagged place (water,
      // camp) the router skips cannot bend it out of the way. A viewer's line
      // keeps every stop (its only caller passes nothing): those mounts have no
      // calculation to disagree with.
      if (routingOnly && !_isRoutingWaypoint(wps[i])) continue;
      if (wps[i] && typeof wps[i].lat === 'number' && typeof wps[i].lon === 'number') {
        latlngs.push([wps[i].lat, wps[i].lon]);
      }
    }
    if (latlngs.length < 2) return;
    if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} }
    try {
      mi._mpRoute = window.mapLeaflet.createRoutePolyline(latlngs, { weight: 5 });
      if (mi._mpRoute && typeof mi._mpRoute.addTo === 'function') mi._mpRoute.addTo(mi);
      // Remember it as the PLACEHOLDER (see _clearWaypointPlaceholder): the same
      // `mi._mpRoute` property holds the calculated route later, and only this
      // mark says which of the two may be retired by a shaped preview.
      mi._mpWaypointPlaceholder = mi._mpRoute;
      _drawRouteArrows(latlngs);
    } catch (_) { mi._mpRoute = null; mi._mpWaypointPlaceholder = null; _clearRouteArrows(); }
  }

  /** Retire every trace of the route that ran through a stop's OLD position.
   *
   *  A stop being dragged is the one edit that makes the calculated geometry a
   *  claim about a place the route no longer touches. Everything that described
   *  it goes together: the polyline, the kilometre dots, the turn markers and
   *  tooltip, the direction arrows, the elevation series, and the saved record's
   *  own numbers (`_routeMovedSinceSave`). What is left is the map's answer for
   *  the stops that exist: a straight line between them and their own distance,
   *  until the quiet recalculation that follows puts real path geometry, the
   *  measured ascent and the new turn list back. */
  function _dropStaleRouteGeometry() {
    _routeFeature = null;
    _routeElevCoords = null;
    _lastNumericStats = null;
    _routeMovedSinceSave = true;
    var mi = (typeof window !== 'undefined' && window.mapLeaflet)
      ? window.mapLeaflet.mapInstance : null;
    if (mi) {
      if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} mi._mpRoute = null; }
      if (mi._mpStepMarkers) { try { mi.removeLayer(mi._mpStepMarkers); } catch (_) {} mi._mpStepMarkers = null; }
      if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} mi._mpDistMarkers = null; }
      if (mi._mpStepTooltip) { try { mi.removeLayer(mi._mpStepTooltip); } catch (_) {} mi._mpStepTooltip = null; }
    }
    _clearRouteArrows();
    _clearRouteSurface();
    _clearFallbackRouteLine();
    if (_slotEl) {
      _renderElevationChart();   // the old series is gone; stops are the fallback
      _renderRouteDetails();     // no feature → the step page closes itself
      _updateFooterState();
    }
  }

  /* ── Paved / unpaved surface of the calculated route ─────────────────────
     The route adapter asks ORS for `extra_info: ['surface']`, which answers
     with triples of [fromVertex, toVertex, surfaceCode] over the route's own
     geometry. A gravel or dirt leg is what changes the plan — the same
     distance ridden on 28 mm tyres is a different ride — so those ranges are
     re-drawn over the route as a dotted white trace: solid means paved, dotted
     means not, the same reading the local-paths overlay uses. A response with
     no `extras` (driving profiles, an imported feature) paints nothing. */
  var UNPAVED_SURFACE_CODES = { 2: 1, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1, 15: 1, 16: 1, 17: 1, 18: 1 };

  /** ORS surface triples → the vertex ranges that are NOT paved. */
  function _unpavedSurfaceRanges(values) {
    var out = [];
    if (!Array.isArray(values)) return out;
    for (var i = 0; i + 2 < values.length; i += 3) {
      var from = values[i];
      var to = values[i + 1];
      if (typeof from !== 'number' || typeof to !== 'number' || to <= from) continue;
      if (!UNPAVED_SURFACE_CODES[values[i + 2]]) continue;
      out.push([from, to]);
    }
    return out;
  }

  function _clearRouteSurface() {
    var mi = (typeof window !== 'undefined' && window.mapLeaflet)
      ? window.mapLeaflet.mapInstance : null;
    if (!mi || !mi._mpRouteUnpaved) return;
    try { mi.removeLayer(mi._mpRouteUnpaved); } catch (_) { /* already gone */ }
    mi._mpRouteUnpaved = null;
  }

  /** Paint the route's unpaved ranges over the line (replaces any previous set). */
  function _drawRouteSurface(feature, latlngs) {
    _clearRouteSurface();
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    var L = window.L;
    if (!mi || !L || typeof L.layerGroup !== 'function' || typeof L.polyline !== 'function') return;
    var extras = feature && feature.properties && feature.properties.extras;
    var ranges = _unpavedSurfaceRanges(extras && extras.surface && extras.surface.values);
    if (!ranges.length) return;
    var group = L.layerGroup();
    for (var r = 0; r < ranges.length; r++) {
      var end = Math.min(ranges[r][1] + 1, latlngs.length);
      var seg = latlngs.slice(ranges[r][0], end);
      if (seg.length < 2) continue;
      group.addLayer(L.polyline(seg, {
        color: '#f8fafc', weight: 5, opacity: 0.95,
        dashArray: '1 7', lineCap: 'round'
      }));
    }
    group.addTo(mi);
    mi._mpRouteUnpaved = group;
  }

  function _drawRoutePolyline(feature) {
    if (!window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    var routeCoords = (feature && feature.geometry && feature.geometry.coordinates) || [];
    var latlngs = window.mapLeaflet.routeCoordsToLatLngs(routeCoords);
    if (latlngs.length >= 2) _clearFallbackRouteLine();  // only a real route supersedes the preview
    // A call carrying no geometry replaces nothing, so it must also delete
    // nothing: clearing unconditionally here wiped the dashed preview trace
    // mode had drawn one line earlier, which is how a stop ended up with no
    // line to the others until one of them was dragged (user report 2026-12-08).
    // Fresh geometry answers for the stops on the map now.
    _routeMovedSinceSave = false;
    // Remove previous route + step markers + dist markers if any. The chord the
    // mount left as a placeholder goes with them, and the mark goes with it.
    if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} }
    mi._mpWaypointPlaceholder = null;
    if (mi._mpStepMarkers) { try { mi.removeLayer(mi._mpStepMarkers); } catch (_) {} }
    if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} }
    if (mi._mpStepTooltip) { try { mi.removeLayer(mi._mpStepTooltip); } catch (_) {} mi._mpStepTooltip = null; }
    _clearRouteSurface();
    if (latlngs.length < 2) return;
    // Shared route polyline (mapLeaflet.js) — same styling as the SavedRoutesPanel preview.
    mi._mpRoute = window.mapLeaflet.createRoutePolyline(latlngs, { weight: 5 });
    if (!mi._mpRoute) return;
    mi._mpRoute.addTo(mi);
    // The same geometry carries the direction arrows (see _drawRouteArrows)
    // and the unpaved trace (see _drawRouteSurface).
    _drawRouteArrows(latlngs);
    _drawRouteSurface(feature, latlngs);
    // Boot-time fit runs while the fullscreen container may still be settling
    // at a stale/zero size, so the immediate fit can land off the route. The
    // staggered invalidateSize retries re-measure WITHOUT re-fitting, so a
    // settled re-fit once the container has settled guarantees the edit opens
    // zoomed to the route (user request: editing a route must fit after load).
    _fitMapToRoute();
    setTimeout(function () { if (mi) mi.invalidateSize(); }, 100);
    setTimeout(_fitMapToRoute, 500);

    // ── Distance markers every 1km along the route ──
    if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} }
    var distGroup = L.layerGroup();
    var cumDist = 0;
    var kmTarget = 1;
    for (var d = 1; d < latlngs.length; d++) {
      var segLen = _haversineKm(latlngs[d - 1][0], latlngs[d - 1][1], latlngs[d][0], latlngs[d][1]);
      cumDist += segLen;
      if (cumDist >= kmTarget) {
        var pct = 1 - (cumDist - kmTarget) / (segLen || 0.001);
        var mLat = latlngs[d][0] * pct + latlngs[d - 1][0] * (1 - pct);
        var mLon = latlngs[d][1] * pct + latlngs[d - 1][1] * (1 - pct);
        var dot = L.circleMarker([mLat, mLon], {
          radius: 4, fillColor: 'var(--mp-step, #fbbf24)', fillOpacity: 0.9,
          color: '#fff', weight: 1.5, opacity: 1,
          className: 'mp-dist-marker-dot'
        });
        // Tap/hover-only (user request): the distance chip used to sit pinned
        // over the map for every kilometre of the route.
        dot.bindTooltip(kmTarget + 'km', {
          permanent: false, direction: 'top', offset: [0, -2],
          className: 'mp-dist-marker'
        });
        distGroup.addLayer(dot);
        kmTarget++;
      }
    }
    distGroup.addTo(mi);
    mi._mpDistMarkers = distGroup;

    // ── Draw numbered step markers on the route (shared builder) ──
    var allSteps = window.mapLeaflet.flattenRouteSteps(feature);
    if (!allSteps.length) return;
    mi._mpStepMarkers = window.mapLeaflet.buildStepMarkers(routeCoords, allSteps, {});
    // Built whether or not it is VISIBLE: the Route Details toggle is then a
    // layer add/remove, so turning the steps back on never rebuilds or refetches
    // anything (and a remembered "off" draws the route without them).
    if (mi._mpStepMarkers && _stepMarkersVisible) mi._mpStepMarkers.addTo(mi);

    // ── Map-to-chart hover: highlight elevation profile when hovering route ──
    // Compute cumulative distances for each route vertex so we can map latlng → chart X
    var cumDists = [0];
    for (var cd = 1; cd < latlngs.length; cd++) {
      cumDists.push(cumDists[cd - 1] + _haversineKm(latlngs[cd - 1][0], latlngs[cd - 1][1], latlngs[cd][0], latlngs[cd][1]));
    }
    var _routeTotalDist = cumDists[cumDists.length - 1] || 1;
    // Build a step-lookup: for each route vertex index, which step covers it
    var _stepLookup = new Array(latlngs.length);
    for (var sl = 0; sl < latlngs.length; sl++) _stepLookup[sl] = -1;
    for (var ss = 0; ss < allSteps.length; ss++) {
      var wp = allSteps[ss].way_points;
      if (!wp || wp.length < 2) continue;
      for (var wi = wp[0]; wi <= wp[1] && wi < latlngs.length; wi++) {
        _stepLookup[wi] = ss;
      }
    }
    // Nearest route vertex → index. Shared by the hover linkage and the
    // tap-to-show step label.
    function _nearestRouteIdx(latlng) {
      var bestIdx = 0, bestDist = Infinity;
      for (var ri = 0; ri < latlngs.length; ri++) {
        var d = _haversineKm(latlng.lat, latlng.lng, latlngs[ri][0], latlngs[ri][1]);
        if (d < bestDist) { bestDist = d; bestIdx = ri; }
      }
      return bestIdx;
    }
    // Shared step tooltip — tap/click-only (user request): a follow-the-cursor
    // label appeared just from moving the pointer across the route.
    var _stepTooltip = L.tooltip({ direction: 'top', offset: [0, -8], className: 'mp-route-step-tooltip', opacity: 0.92 });
    mi._mpStepTooltip = _stepTooltip;
    // Map → chart hover linkage (unchanged): hovering the route still
    // highlights the matching point on the elevation profile. No label here.
    // The shared component owns the cursor's geometry; this panel only says
    // WHERE along the route the pointer is (km), so the two can never disagree
    // about the x-axis.
    mi._mpRoute.on('mousemove', function (e) {
      var bestIdx = _nearestRouteIdx(e.latlng);
      _showElevCursor(cumDists[bestIdx]);
    });
    // Show the step label on tap/click. stopPropagation keeps the map's own
    // click handler (which drafts a waypoint) from firing on the same tap.
    mi._mpRoute.on('click', function (e) {
      L.DomEvent.stopPropagation(e);
      var stepIdx = _stepLookup[_nearestRouteIdx(e.latlng)];
      if (stepIdx < 0 || stepIdx >= allSteps.length) return;
      var stp = allSteps[stepIdx];
      var distM = stp.distance || 0;
      var distStr = distM >= 1000 ? (distM / 1000).toFixed(1) + ' km' : Math.round(distM) + ' m';
      _stepTooltip.setLatLng(e.latlng).setContent('<b>' + (stepIdx + 1) + '.</b> ' + (stp.instruction || 'Continue') + ' <span style="color:var(--text-secondary, #94a3b8);font-size:9px;">· ' + distStr + '</span>');
      if (!mi.hasLayer(_stepTooltip)) _stepTooltip.addTo(mi);
    });
    // A click anywhere else dismisses the label (touch devices fire no
    // mouseout). Wired once per map instance.
    if (!mi._mpStepTipDismissWired) {
      mi._mpStepTipDismissWired = true;
      mi.on('click', function () {
        if (mi._mpStepTooltip && mi.hasLayer(mi._mpStepTooltip)) mi.removeLayer(mi._mpStepTooltip);
      });
    }
    mi._mpRoute.on('mouseout', function () {
      _showElevCursor(-1);
    });
  }

  /** Highlight the elevation-profile point at `distKm` along the route (the map
   *  hover linkage). A negative distance hides it. Delegates to the shared
   *  component, which owns the cursor geometry, so the profile and the map can
   *  never disagree about where a kilometre sits. */
  function _showElevCursor(distKm) {
    if (!_slotEl) return;
    if (typeof distKm !== 'number' || !isFinite(distKm) || distKm < 0) {
      _rdHideCursor(_slotEl.querySelector('#' + _rdIds.chart));
      return;
    }
    _rdShowCursor(_slotEl.querySelector('#' + _rdIds.chart), distKm);
  }

  // ── Attach real elevation (m) to waypoints from ORS geometry coords ──
  // Each coord is a [lon, lat, elev] triplet; a waypoint inherits the
  // elevation of the closest geometry point (within 500 m — far enough to
  // absorb waypoint snapping, tight enough to never attach a foreign
  // peak). No-op when there is no elevation data, so waypoints keep no
  // fake values. Shared by _pushElevationData (route time) and
  // _persistRoute (save-time safety net for async races / late adds).
  function _attachWaypointElevation(wps, coords) {
    if (!wps || !coords || !coords.length) return;
    for (var w = 0; w < wps.length; w++) {
      var wp = wps[w];
      if (!wp) continue;
      var minDist = Infinity, bestElev = null;
      for (var c = 0; c < coords.length; c++) {
        if (!coords[c] || coords[c].length < 3) continue;
        var dLat = (wp.lat - coords[c][1]) * 111320;
        var dLon = (wp.lon - coords[c][0]) * 111320 * Math.cos(wp.lat * Math.PI / 180);
        var dist = Math.sqrt(dLat * dLat + dLon * dLon);
        if (dist < minDist) { minDist = dist; bestElev = coords[c][2]; }
      }
      if (bestElev != null && minDist < 500) wps[w].elev = Math.round(bestElev);
    }
  }

  // ── Push real elevation data from ORS geometry into waypoints ──
  function _pushElevationData(feature) {
    if (!_slotEl) return;
    var coords = (feature.geometry && feature.geometry.coordinates) || [];
    if (!coords.length || coords[0].length < 3) return;  // no elevation in response
    _routeElevCoords = coords;  // cache full geometry for detailed chart
    _attachWaypointElevation(_panelState.waypoints, coords);
    _evaluateElevationVisibility();
    _renderElevationChart();
  }

  // ── Route elevation profile ──
  // The chart itself lives in the SHARED Details-and-Elevation component
  // (js/route-details.mjs): the profile painter, its hover tooltip and its
  // cursor geometry are the very ones another surface mounts. This panel
  // supplies the route data and only the map-specific half of the interaction —
  // the pulsing dot on the route under the cursor, and flying to a tapped
  // profile point.
  function _renderElevationChart() {
    if (!_slotEl) return;
    var chartEl = _slotEl.querySelector('#' + _rdIds.chart);
    if (!chartEl) return;
    // The full ORS geometry is the preferred series (a profile per vertex); the
    // waypoint elevations are the fallback while there is no routed profile yet.
    // The component draws nothing (and restores its honest empty state) with
    // fewer than two real values, so a stale or invented profile can never
    // linger on this chart.
    _rdPaintElevation(chartEl, {
      coords: (_routeElevCoords && _routeElevCoords.length >= 2) ? _routeElevCoords : null,
      waypoints: _panelState.waypoints,
      t: _t,
      esc: _escM,
      onHoverPoint: function (pt) { _showMapElevMarker(pt.lat, pt.lon); },
      onHoverEnd: function () { _hideMapElevMarker(); },
      onClickPoint: function (pt) {
        var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
        if (!mi || typeof mi.flyTo !== 'function') return;
        mi.flyTo([pt.lat, pt.lon], Math.max(mi.getZoom(), 13), { duration: 0.6 });
      }
    });
  }


  /** Show a pulsing dot on the Leaflet map at the given lat/lon. */
  function _showMapElevMarker(lat, lon) {
    var L = window.L;
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!mi || !L || typeof lat !== 'number' || typeof lon !== 'number') return;
    if (mi._mpElevHoverMarker) {
      mi._mpElevHoverMarker.setLatLng([lat, lon]);
    } else {
      mi._mpElevHoverMarker = L.circleMarker([lat, lon], {
        radius: 8,
        color: 'var(--accent, #06b6d4)',
        fillColor: 'var(--accent, #06b6d4)',
        fillOpacity: 0.35,
        weight: 2,
        interactive: false,
        pane: 'markerPane',
        className: 'mp-elev-hover-pulse'
      }).addTo(mi);
    }
  }

  /** Hide/remove the map elevation hover marker. */
  function _hideMapElevMarker() {
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (mi && mi._mpElevHoverMarker) {
      mi.removeLayer(mi._mpElevHoverMarker);
      mi._mpElevHoverMarker = null;
    }
  }

  // ── Render route details panel (turn-by-turn steps from ORS) ──
  /** Show the calculated-route PAGE (and its "See route details" link), or the
   *  sidebar's normal view. The page replaces the search + tabs + sidebar
   *  footer so the step list owns the whole column; the back arrow returns. */
  function _applyRouteDetailsView() {
    if (!_slotEl) return;
    // The page cannot outlive its route: a Clear, a fresh Calculate or a
    // waypoint edit that invalidates the route must never leave the user on an
    // empty page with no way back to the lists.
    if (!_routeDetailsAvailable) _routeDetailsOpen = false;
    var link = _slotEl.querySelector('#mp-route-details-link');
    var page = _slotEl.querySelector('#mp-route-details-page');
    var normal = _slotEl.querySelector('#mp-sidebar-normal');
    var footer = _slotEl.querySelector('#mp-sidebar-footer');
    if (link) link.hidden = !_routeDetailsAvailable;
    if (page) page.hidden = !(_routeDetailsOpen && _routeDetailsAvailable);
    if (normal) normal.hidden = _routeDetailsOpen;
    if (footer) footer.hidden = _routeDetailsOpen;
  }

  function _openRouteDetails() {
    if (!_routeDetailsAvailable) return;
    _routeDetailsOpen = true;
    _applyRouteDetailsView();
    // Focus follows the view: the page is a new context, and the back arrow is
    // its way out (Escape also works, handled on the page).
    var back = _slotEl && _slotEl.querySelector('#mp-route-details-back');
    if (back && typeof back.focus === 'function') back.focus();
  }

  function _closeRouteDetails() {
    _routeDetailsOpen = false;
    _applyRouteDetailsView();
    var link = _slotEl && _slotEl.querySelector('#mp-route-details-link');
    if (link && !link.hidden && typeof link.focus === 'function') link.focus();
  }

  /**
   * The sidebar Route Details link's second line (user request): the route at a
   * glance — distance · est. duration · steps.
   *
   * The numbers come from the SAME ORS summary `_updateStatsFromRoute` feeds the
   * stats row from (falling back to the canonical recorded stats), so the link
   * can never advertise a route the page below disagrees with. Anything unknown
   * is left out instead of printed as a zero, and a single step is ONE step —
   * "1 steps" is not a sentence. No feature (no calculated route) → the line is
   * empty; the link itself is hidden in that case anyway.
   */
  function _renderRouteDetailsMeta(feature, stepCount) {
    if (!_slotEl) return;
    var metaEl = _slotEl.querySelector('#mp-route-details-meta');
    if (!metaEl) return;
    var summary = (feature && feature.properties && feature.properties.summary) || null;
    // The recorded fallback is the SAVED record's stats (or a routing summary),
    // never numbers measured from geometry alone: those are real for the stats
    // cells, but a geometry-only route has no directions around them.
    var useRecorded = !!summary || !!_savedRouteStats();
    var bits = [];
    var km = (summary && typeof summary.distance === 'number' && isFinite(summary.distance))
      ? summary.distance / 1000
      : ((useRecorded && _lastNumericStats && typeof _lastNumericStats.distance === 'number') ? _lastNumericStats.distance : null);
    if (km != null && km > 0) bits.push(_fmtUnitDist(km));
    var durSec = (summary && typeof summary.duration === 'number' && isFinite(summary.duration))
      ? Math.round(summary.duration)
      : ((useRecorded && _lastNumericStats && typeof _lastNumericStats.duration === 'number') ? _lastNumericStats.duration : null);
    // "~" because an ORS duration is a modelled pace, not a measurement — the
    // same marker the stats row puts on it.
    if (durSec != null && durSec > 0) bits.push('~' + _fmtDuration(durSec));
    if (stepCount > 0) {
      bits.push(stepCount === 1
        ? _t('panel.map.stepOne', '1 step')
        : (stepCount + ' ' + _t('panel.map.stepsUnit', 'steps')));
    }
    metaEl.textContent = bits.join(' · ');
  }

  /** The geometry index a step row STANDS FOR. ORS gives every step
   *  `way_points: [startIdx, endIdx]` into the route geometry, and its
   *  instruction describes the maneuver at the step's START; the arrival step
   *  (ORS type 10) is the exception — it describes reaching its END. Returns -1
   *  when the response carried no usable range. */
  function _stepAnchorIndex(step) {
    var wp = step && step.way_points;
    if (!wp || wp.length < 2) return -1;
    var idx = (step.type === 10) ? wp[1] : wp[0];
    return (typeof idx === 'number' && idx >= 0) ? idx : -1;
  }

  /** Geometry index → the routing stop's OWN coordinate. ORS returns
   *  `properties.way_points`: one geometry index per waypoint it was sent, in
   *  request order (documented for GeoJSON: the feature's properties carry the
   *  same fields as the JSON routes element, "indices of way points
   *  corresponding to the geometry"). `_calculateRoute` sends exactly the
   *  routing stops, so the two lists line up one-for-one.
   *
   *  Anything else — an imported or hand-built route, an older stored feature
   *  without the field, a length that does not match the routed stops — yields
   *  an EMPTY map, and the caller falls back to the geometry vertex. A partial
   *  match is refused on purpose: attributing a stop's coordinates to the wrong
   *  vertex would put the forecast in the wrong valley. */
  function _routeStopPoints(feature) {
    var out = {};
    var idxs = (feature && feature.properties && feature.properties.way_points) || null;
    if (!Array.isArray(idxs) || !idxs.length) return out;
    var stops = [];
    var wps = _panelState.waypoints || [];
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      if (_isRoutingWaypoint(wp) && typeof wp.lat === 'number' && typeof wp.lon === 'number') stops.push(wp);
    }
    if (stops.length !== idxs.length) return out;
    for (var k = 0; k < idxs.length; k++) {
      if (typeof idxs[k] !== 'number' || idxs[k] < 0) return {};
      out[idxs[k]] = { lat: stops[k].lat, lon: stops[k].lon };
    }
    return out;
  }

  function _renderRouteDetails() {
    if (!_slotEl) return;
    var body = _slotEl.querySelector('#mp-route-details-body');
    if (!body) return;
    if (!_routeFeature) { _setRouteDependentVisible(false); return; }
    // Check if we have segments with steps
    var segments = (_routeFeature.properties && _routeFeature.properties.segments) || [];
    var allSteps = [];
    for (var s = 0; s < segments.length; s++) {
      var seg = segments[s];
      if (seg.steps && seg.steps.length) {
        for (var st = 0; st < seg.steps.length; st++) {
          allSteps.push(seg.steps[st]);
        }
      }
    }
    if (!allSteps.length) { _setRouteDependentVisible(false); return; }
    var modeLabel = _lastTransportMode ? ((TRANSPORT_ICONS[_lastTransportMode] || '🚶') + ' ' + (TRANSPORT_LABELS[_lastTransportMode] || 'Walk')) : '';
    var modeEl = _slotEl.querySelector('#mp-route-details-mode');
    if (modeEl) modeEl.textContent = modeLabel ? ('· ' + modeLabel) : '';
    // The sidebar link's headline, from the same summary the stats row uses.
    _renderRouteDetailsMeta(_routeFeature, allSteps.length);
    _routeDetailsAvailable = true;
    _applyRouteDetailsView();
    // Get geometry coordinates for step position lookups
    var routeCoords = (_routeFeature.geometry && _routeFeature.geometry.coordinates) || [];
    // The stops' own coordinates, by geometry index (empty for a route whose
    // response did not carry ORS's waypoint indices — see _routeStopPoints).
    var stopPoints = _routeStopPoints(_routeFeature);
    // Build steps HTML. The list used to stop at 8 steps ("for brevity in
    // sidebar"); on the full-height page there is nothing to be brief for, so
    // every step of the route is listed (user request: see ALL the details).
    var maxSteps = allSteps.length;
    var h = '';
    var totalDist = 0;
    // Numbered circle glyphs for steps 1–8
    var STEP_NUMS = ['①','②','③','④','⑤','⑥','⑦','⑧'];
    for (var i = 0; i < maxSteps; i++) {
      var step = allSteps[i];
      var distM = step.distance || 0;
      totalDist += distM;
      var distStr = distM < 1000 ? (Math.round(distM) + ' m') : ((distM / 1000).toFixed(1) + ' km');
      // Clean HTML entities from ORS instruction
      var instr = String(step.instruction || 'Continue').replace(/<[^>]*>/g, '');
      var icon = _routeStepIcon(step.type);
      // Resolve the step's own point: the maneuver point (the step's start, or
      // its END for the arrival step) instead of the midpoint of its geometry
      // range, and a route stop's own coordinates win over the vertex ORS
      // snapped it to — a stop is where the user put it, so tapping the row
      // flies to the place the step is ABOUT.
      //
      // NOTE: the numbered markers the map draws for these same steps
      // (mapLeaflet.buildStepMarkers) deliberately keep their per-step MIDPOINT
      // — they spread the numbers along the route for legibility, where anchors
      // at every turn would bunch the first eight steps into one corner. The two
      // are different jobs: a row is about a PLACE, a marker is an index along
      // the line.
      var anchorIdx = _stepAnchorIndex(step);
      var stepLat = 0, stepLon = 0;
      if (anchorIdx >= 0) {
        var anchorStop = stopPoints[anchorIdx];
        if (anchorStop) { stepLat = anchorStop.lat; stepLon = anchorStop.lon; }
        else if (anchorIdx < routeCoords.length) {
          stepLon = routeCoords[anchorIdx][0];
          stepLat = routeCoords[anchorIdx][1];
        }
      }
      h += '<div class="mp-route-step" role="button" tabindex="0"'
        + ' data-step-lat="' + stepLat.toFixed(6) + '" data-step-lon="' + stepLon.toFixed(6) + '"'
        + ' data-step-idx="' + i + '" title="' + _escM(_t('panel.map.viewOnMap', 'Click to view on map')) + '">'
        + '<span class="mp-route-step-num" aria-hidden="true">' + (STEP_NUMS[i] || (i + 1)) + '</span>'
        + '<span class="mp-route-step-icon" aria-hidden="true">' + icon + '</span>'
        + '<span class="mp-route-step-instr">' + _escM(instr) + '</span>'
        + '<span class="mp-route-step-dist">' + distStr + '</span>'
        + '</div>';
    }
    if (allSteps.length > maxSteps) {
      h += '<div class="mp-route-step more">'
        + '<span class="mp-route-step-num" aria-hidden="true">···</span>'
        + '<span class="mp-route-step-icon" aria-hidden="true">···</span>'
        + '<span class="mp-route-step-instr">+ ' + (allSteps.length - maxSteps) + ' more steps</span>'
        + '<span class="mp-route-step-dist">—</span>'
        + '</div>';
    }
    body.innerHTML = h;
    // Make steps clickable → center map on step location
    var stepEls = body.querySelectorAll('.mp-route-step[data-step-lat]');
    for (var se = 0; se < stepEls.length; se++) {
      (function (el) {
        el.addEventListener('click', function () {
          var lat = parseFloat(el.getAttribute('data-step-lat'));
          var lon = parseFloat(el.getAttribute('data-step-lon'));
          if (!isNaN(lat) && !isNaN(lon) && lat !== 0 && lon !== 0
            && window.mapLeaflet && window.mapLeaflet.mapInstance
            && typeof window.mapLeaflet.mapInstance.flyTo === 'function') {
            window.mapLeaflet.mapInstance.flyTo([lat, lon], 16, { duration: 0.5 });
          }
        });
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
        });
      })(stepEls[se]);
    }
  }

  /** Export this panel's calculated route as the shared route-details sheet
   *  (user request: a button on the Route Details page). The document — header,
   *  summary, stops with their coordinates, every turn-by-turn step — and the
   *  download both live in the SHARED exporter, so any surface holding a route
   *  object writes the identical sheet; this panel only supplies the route and
   *  reports the one case the seam cannot: being absent. */
  function _exportRouteDetails() {
    var ex = (typeof window !== 'undefined' && window.RouteExporter) || null;
    if (!ex || typeof ex.exportRouteSheet !== 'function') {
      _toast(_t('panel.savedRoutes.exportRouteUnavailable', 'Route exporter unavailable. Please update the app.'), 'warn');
      return;
    }
    if (!_routeFeature) {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn');
      return;
    }
    // The exporter's own toast reports the outcome — one message per action.
    ex.exportRouteSheet({
      name: _routeTitle || '',
      transportMode: _lastTransportMode || '',
      waypoints: _panelState.waypoints || [],
      routeFeature: _routeFeature
    });
  }

  /** Map ORS step type (integer) to a Unicode icon. */
  function _routeStepIcon(type) {
    // ORS step types: 0=left, 1=right, 2=sharp-left, 3=sharp-right,
    // 4=slight-left, 5=slight-right, 6=straight, 7=enter-roundabout,
    // 8=leave-roundabout, 9=u-turn, 10=arrive, 11-14=depart/keep/ferry/etc.
    switch (type) {
      case 0: case 2: return '↰';   // left / sharp-left
      case 4: return '↖';          // slight-left
      case 1: case 3: return '↱';  // right / sharp-right
      case 5: return '↗';          // slight-right
      case 6: return '↑';          // straight
      case 7: case 8: return '⟳';  // roundabout
      case 9: return '↶';          // u-turn
      case 10: return '🏁';         // arrive
      default: return '→';
    }
  }

  // ── Update stats from real route response ──
  /** Format total seconds → human-readable "Xh Ym" or "Ym" string. */
  function _fmtDuration(totalSec) {
    var h = Math.floor(totalSec / 3600);
    var m = Math.round((totalSec % 3600) / 60);
    if (m === 60) { h++; m = 0; }
    return h > 0 ? (h + 'h ' + m + 'm') : (m + 'm');
  }

  // PR-TF.23 — distance/elevation formatting via the canonical window.Units
  // module (falls back to the historic metre-system strings). Delegated to the
  // shared RouteUiHelpers seam (god-file decoupling) with an inline fallback.
  function _fmtUnitDist(km) {
    var fx = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.fmtRouteDist) || function (d) {
      if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
        return window.Units.formatDistance(d, { inKm: true });
      }
      return d.toFixed(1) + ' km';
    };
    return fx(km);
  }
  function _fmtUnitElev(metres) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
      return window.Units.formatElevation(metres);
    }
    return metres.toLocaleString() + ' m';
  }

  function _mpStartTimeMeta() {
    try {
      var draft = (typeof window !== 'undefined' && typeof window.atReadRawTripDraft === 'function')
        ? window.atReadRawTripDraft()
        : ((typeof window !== 'undefined' && typeof window.atReadTripDraft === 'function') ? window.atReadTripDraft() : null);
      var raw = draft && (draft.startDate || draft.startTime || draft.plannedStart || draft.departureTime);
      if (!raw) return '';
      var d = new Date(raw);
      if (isNaN(d.getTime())) return '';
      var txt = '';
      try {
        if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatClock === 'function') {
          txt = window.TimeFormat.formatClock(d.getTime()) || '';
        }
      } catch (_) {}
      if (!txt) {
        try { txt = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
        catch (_) { txt = ''; }
      }
      if (!txt) return '';
      var tpl = (typeof _t === 'function') ? _t('panel.map.startTime', 'Start {time}') : 'Start {time}';
      var label = String(tpl).replace('{time}', txt);
      return '<div class="mp-stop-meta"><span class="mp-stop-leg">' + _escM(label) + '</span></div>';
    } catch (_) { return ''; }
  }

  /** Sum positive elevation deltas across geometry coords [lon,lat,elev]. */
  function _computeAscentFromCoords(feature) {
    var coords = (feature && feature.geometry && feature.geometry.coordinates) || _routeElevCoords;
    var fx = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.ascentFromCoords) || function (c) {
      if (!c || !c.length || c.length < 2) return 0;
      var total = 0;
      for (var ci = 1; ci < c.length; ci++) {
        if (c[ci].length < 3 || c[ci - 1].length < 3) continue;
        var dp = c[ci][2] - c[ci - 1][2];
        if (dp > 0) total += dp;
      }
      return Math.round(total);
    };
    return fx(coords);
  }

  // RT-1: mirror of _computeAscentFromCoords for the downhill half of the
  // profile. Shares RouteUiHelpers.descentFromCoords with every other surface
  // so the map stats, the saved record and the AT/designer cards agree.
  function _computeDescentFromCoords(feature) {
    var coords = (feature && feature.geometry && feature.geometry.coordinates) || _routeElevCoords;
    var fx = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.descentFromCoords) || function (c) {
      if (!c || !c.length || c.length < 2) return 0;
      var total = 0;
      for (var ci = 1; ci < c.length; ci++) {
        if (c[ci].length < 3 || c[ci - 1].length < 3) continue;
        var dp = c[ci - 1][2] - c[ci][2];
        if (dp > 0) total += dp;
      }
      return Math.round(total);
    };
    var v = fx(coords);
    return (typeof v === 'number' && isFinite(v) && v > 0) ? Math.round(v) : 0;
  }

  // RT-1: descent from whatever real elevation this panel has — the ORS
  // geometry cache first (full profile), else the per-waypoint elevations the
  // keyless Open-Meteo backfill fills in. Returns 0 when no elevation exists,
  // never a fabricated number. Module scope on purpose: both _updateStats and
  // the bindEvents-scoped _displayedRouteStats call it.
  function _deriveRouteDescent() {
    if (_routeElevCoords && _routeElevCoords.length >= 2) {
      var fromGeo = _computeDescentFromCoords(null);
      if (fromGeo > 0) return fromGeo;
    }
    var wps = _panelState.waypoints || [];
    var total = 0;
    for (var i = 1; i < wps.length; i++) {
      var a = wps[i - 1], b = wps[i];
      if (a && b && typeof a.elev === 'number' && typeof b.elev === 'number') {
        var drop = a.elev - b.elev;
        if (drop > 0) total += drop;
      }
    }
    return total > 0 ? Math.round(total) : 0;
  }

  /** Paint the four stat cells through the SHARED strip (js/route-details.mjs).
   *  `null` — or a route that does not exist yet — restores the resting
   *  placeholders. The formatter lives in the component, so this panel only
   *  supplies the canonical metric numbers (and whether they are estimates). */
  function _paintStatsRow(stats) {
    if (!_slotEl) return false;
    return _rdPaintStats(_slotEl, stats, { ids: _rdIds, t: _t, esc: _escM });
  }

  /** Paint the SAVED record's measured stats (distance / ascent / descent /
   *  duration). Returns false when this mount has no record — the caller then
   *  measures the live route instead. */
  function _paintSavedRouteStats() {
    var savedStats = _savedRouteStats();
    if (!savedStats || !_slotEl) return false;
    // A route whose stops have been DRAGGED is no longer the saved route: its
    // stored kilometres and ascent were measured between positions the user has
    // since moved. Report the stops on the map instead of the record until a
    // fresh calculation lands (see _dropStaleRouteGeometry).
    if (_routeMovedSinceSave) return false;
    var sDistNum = parseFloat(savedStats.distance) || 0;
    var sAscentNum = Math.round(parseFloat(savedStats.ascent) || 0);
    var sDurNum = Math.round(parseFloat(savedStats.duration) || 0);
    // RT-1: a route saved before descent was persisted has no stored value —
    // derive it from the real elevation we have rather than reporting 0, so
    // re-saving an old route repairs the record instead of cementing the loss.
    var sDescentNum = (typeof savedStats.descent === 'number' && isFinite(savedStats.descent))
      ? Math.round(savedStats.descent) : _deriveRouteDescent();
    // F3: the stored route IS the canonical source here (already metric).
    _lastNumericStats = { distance: sDistNum, ascent: sAscentNum, descent: sDescentNum, duration: sDurNum };
    // PROVENANCE COMES FROM THE RECORD, NOT FROM AN ASSUMPTION. A route saved
    // from a straight-line draft stores the same straight-line numbers the strip
    // would estimate, and painting them as facts left this row with no caveat
    // while the Saved Routes row beside it had one (user report 2026-11-26: the
    // estimate warning belongs "here too"). `routeStatsAreEstimated` is the one
    // shared rule that row reads, so both surfaces flag the same records.
    var savedRec = _savedRouteRecord();
    var savedEstimated = false;
    try {
      var ruStats = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      // No record, no question to ask: `routeStatsAreEstimated({})` answered a
      // confident "not estimated" about a route that does not exist, which is
      // the silent masking the guard discipline exists to stop.
      if (savedRec && ruStats && typeof ruStats.routeStatsAreEstimated === 'function') {
        savedEstimated = !!ruStats.routeStatsAreEstimated(savedRec);
      } else if (savedRec) {
        savedEstimated = savedRec.statsSource === 'estimated'
          || (!(savedRec.routeFeature && savedRec.routeFeature.geometry
            && Array.isArray(savedRec.routeFeature.geometry.coordinates)
            && savedRec.routeFeature.geometry.coordinates.length > 2)
            && !(typeof savedRec.gpx === 'string' && savedRec.gpx.length > 0));
      }
    } catch (_) { savedEstimated = false; }
    _paintStatsRow({
      km: sDistNum, durationSec: sDurNum, ascentM: sAscentNum, descentM: sDescentNum,
      // Drives the strip's caveat icon only: the cells keep printing the stored
      // numbers exactly as the Saved Routes row prints them.
      estimated: savedEstimated
    });
    return true;
  }

  /** Stats for a route that has GEOMETRY but no routing summary (an imported
   *  track): distance along the line, ascent/descent from its z values, and a
   *  duration at the active transport's pace. Nothing is fabricated — the
   *  elevation cells stay placeholders unless the line carries z. */
  function _paintStatsFromGeometry(feature) {
    var coords = (feature && feature.geometry && Array.isArray(feature.geometry.coordinates))
      ? feature.geometry.coordinates : [];
    if (coords.length < 2) { _paintStatsRow(null); return; }
    var km = 0;
    for (var i = 1; i < coords.length; i++) {
      km += _haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    }
    var hasZ = coords[0].length >= 3;
    var ascent = hasZ ? Math.round(_computeAscentFromCoords(feature) || 0) : null;
    var descent = hasZ ? Math.round(_computeDescentFromCoords(feature) || 0) : null;
    var durSec = Math.round((km / _transportSpeedKph(_currentTransport())) * 3600);
    _lastNumericStats = {
      distance: km,
      ascent: ascent == null ? 0 : ascent,
      descent: descent == null ? 0 : descent,
      duration: durSec
    };
    _paintStatsRow({ km: km, durationSec: durSec, ascentM: ascent, descentM: descent });
    _evaluateElevationVisibility();
  }

  function _updateStatsFromRoute(feature) {
    if (!_slotEl) return;
    var summary = feature.properties && feature.properties.summary;
    // Imported TRACK geometry (GPX/KML) is a real line with its own elevation
    // but no routing summary — no routing call ever ran. Reading only
    // `summary` left all four cells at their placeholders while the profile
    // beneath them drew the whole route (user report: "this is empty"). The
    // saved record measured those numbers at import; with no record (a fresh
    // ingest) the geometry itself is measured.
    if (!summary) {
      if (_paintSavedRouteStats()) return;
      _paintStatsFromGeometry(feature);
      return;
    }
    var kmNum = summary.distance / 1000;
    var durSec = Math.round(summary.duration || 0);
    // Is the ascent a MEASUREMENT or a gap? A third coordinate exists only when
    // the profile request succeeded, and `summary.ascent` only when the server
    // measured one; with neither, the elevation is UNKNOWN — and the strip's
    // resting placeholder is the honest answer. Handing it a 0 would print a
    // measured `+0 m` over 25 km, which is the fabricated number the whole
    // stats seam exists to prevent (the waypoint path says the same thing with
    // `ascentEstimated`; a real 0 that DOES come with a profile still prints as
    // a real 0).
    var geomCoords = (feature.geometry && feature.geometry.coordinates) || [];
    var hasProfile = geomCoords.length >= 2 && !!geomCoords[0] && geomCoords[0].length >= 3;
    var summaryAscent = (typeof summary.ascent === 'number' && summary.ascent > 0)
      ? Math.round(summary.ascent) : null;
    var hasElev = summaryAscent != null || hasProfile;
    var elevGain = summaryAscent != null ? summaryAscent : Math.round(_computeAscentFromCoords(feature) || 0);
    var elevLoss = Math.round(_computeDescentFromCoords(feature) || 0);
    // F3: record the canonical numbers (km / m / sec) — what a save/export uses.
    // The record stays numeric; only the CELLS distinguish unknown from zero.
    _lastNumericStats = { distance: kmNum, ascent: elevGain, descent: elevLoss, duration: durSec };
    // The cells are painted by the SHARED strip (js/route-details.mjs): the
    // formatter — unit preference, the `+` on the ascent, the `~` on a modelled
    // duration — lives there, so this panel cannot drift from the export sheet
    // or any other surface.
    _paintStatsRow({
      km: kmNum,
      durationSec: durSec,
      ascentM: hasElev ? elevGain : null,
      descentM: hasElev ? elevLoss : null
    });
    // The footer CTA flips to Clear/Edit once a route exists, and the
    // transport mode is rendered in the Route Details header.
    _updateFooterState();
    // Warn if no elevation data came back from the server (neither ORS nor coords)
    if (!elevGain) {
      _toast(_t('panel.map.noElevation', 'No elevation data from server — ascent shown as estimate.'), 'info');
    }
    // Never fabricate per-waypoint elevation from a route SUM (F5): writing a
    // synthetic linear ramp here overwrote the real profile (and fed the
    // elevation readout, duration and the KML/JPG export path with invented
    // data). The real per-waypoint profile comes from ORS geometry via
    // _attachWaypointElevation/_pushElevationData, or — when nothing is known
    // yet — _evaluateElevationVisibility triggers the real elevation fetch.
    _evaluateElevationVisibility();
  }

  // ── Update stats from waypoints ──
  function _updateStats() {
    if (!_slotEl) return;
    var wps = _panelState.waypoints;
    if (wps.length < 2) {
      // No route to report: the shared strip restores its resting placeholders.
      _paintStatsRow(null);
      // Hide route details when stats reset
      _routeFeature = null;
      _routeElevCoords = null;
      _lastNumericStats = null;
      _renderRouteDetails();
      _updateFooterState();
      return;
    }
    // Fewer than two waypoints disables the footer's Calculate CTA (the old
    // in-sidebar CTA owned that rule).
    _updateFooterState();
    // Prefer cached ORS route data when available
    if (_routeFeature) {
      _updateStatsFromRoute(_routeFeature);
      return;
    }
    // Editing a SAVED route: show its REAL stored stats (distance / ascent /
    // duration — same source the SavedRoutes preview reads) instead of a
    // straight-line estimate, so the map Details and the saved-route preview
    // agree. Only falls through to the estimate for a brand-new draw.
    if (_paintSavedRouteStats()) {
      _evaluateElevationVisibility();
      return;
    }
    var totalDist = 0;
    for (var i = 0; i < wps.length - 1; i++) {
      totalDist += _haversineKm(wps[i].lat, wps[i].lon, wps[i + 1].lat, wps[i + 1].lon);
    }
    // Real stats from waypoint elevation (user request): when consecutive
    // waypoints carry elevation (auto-fetch / import / ORS geometry), use the
    // real gains instead of the flat x25 m/km estimate — and for WALKING,
    // adjust the duration through the shared gradient PaceEngine so uphill/
    // downhill shape is reflected, not just straight-line distance.
    var hasRealElev = false;
    var estAscent = Math.round(totalDist * 25);  // fallback stays flat
    var estDurSec = Math.round((totalDist / _transportSpeedKph(_currentTransport())) * 60 * 60);
    var elevPts = _waypointElevPts(wps);
    // RT-1: descent is the same single pass as ascent — the elevation deltas
    // were already being read here and the downhill half was thrown away.
    var estDescent = 0;
    if (elevPts.length >= 2) {
      var ascent = 0;
      for (var ei = 1; ei < wps.length; ei++) {
        var ea = wps[ei - 1], eb = wps[ei];
        if (ea && eb && typeof ea.elev === 'number' && typeof eb.elev === 'number') {
          var gain = eb.elev - ea.elev;
          if (gain > 0) ascent += gain;
          else if (gain < 0) estDescent += (-gain);
        }
      }
      if (estDescent > 0) estDescent = Math.round(estDescent);
      if (ascent > 0) { estAscent = Math.round(ascent); hasRealElev = true; }
      // Walking + a real profile → gradient-adjusted duration (only when the
      // shared engine is available; never throws — fall back to flat).
      if (_currentTransport() === 'walk' && totalDist > 0
          && typeof window !== 'undefined' && window.PaceEngine
          && typeof window.PaceEngine.timeAtDistance === 'function') {
        try {
          var _ec = window.PaceEngine.timeAtDistance(elevPts, totalDist, totalDist, _walkBaseKph());
          if (_ec && isFinite(_ec.hours)) {
            estDurSec = Math.round(_ec.hours * 60 * 60);
          }
        } catch (_) { /* keep the flat estimate */ }
      }
    }
    // RT-1: descent rides along (real per-waypoint deltas, else the geometry).
    // ONE value for the record and the cell, so the displayed number and the
    // saved one can never drift apart.
    var descentVal = estDescent > 0 ? estDescent : _deriveRouteDescent();
    // F3: record the estimate's canonical numbers (km / m / sec). The strings
    // below are display only and must never be parsed back into the record.
    _lastNumericStats = {
      distance: totalDist,
      ascent: estAscent,
      descent: descentVal,
      duration: estDurSec
    };
    // The SHARED strip paints the cells (js/route-details.mjs), so the strings
    // come from one formatter — unit preference included. What stays here is
    // PROVENANCE: `hasRealElev` false means the ascent is the flat x25 m/km
    // estimate, and a descent that had to be derived from geometry rather than
    // summed from the profile says so with the '~' marker.
    _paintStatsRow({
      km: totalDist,
      durationSec: estDurSec,
      ascentM: estAscent,
      descentM: descentVal,
      ascentEstimated: !hasRealElev,
      descentEstimated: estDescent <= 0
    });
    // Re-evaluate elevation visibility — hide section if elevation data disappeared
    _evaluateElevationVisibility();
  }

  // The stored saved route this panel is editing (by _editRouteId), or null.
  // Reads the SAME store the SavedRoutes list reads, so both views agree, and
  // it is the ONE lookup every "does this panel know the record?" question
  // goes through (stats fallback, offline-map area, plan-trip handoff).
  /**
   * The saved route this mount's offline-map flow belongs to: the route being
   * EDITED. Both halves of that flow (`_cacheTargetForMap` and
   * `_persistMapCacheHint`) ask for it, so the area warmed here and the tile
   * hint recorded with it describe ONE route and agree with what Saved Routes
   * measures. A reader's mount has no download item at all (markup), so it has
   * nothing to warm and nothing to record.
   */
  function _attachedRouteId() {
    return _editRouteId || null;
  }

  /** Look one saved route up by id (the ONE reader both accessors below use). */
  function _routeRecordById(id) {
    if (!id) return null;
    if (typeof window === 'undefined' || !window.SavedRoutesPanel
      || typeof window.SavedRoutesPanel.getRoutes !== 'function') return null;
    try {
      var routes = window.SavedRoutesPanel.getRoutes() || [];
      for (var r = 0; r < routes.length; r++) {
        if (String(routes[r].id) === String(id)) return routes[r] || null;
      }
    } catch (_) { /* store unavailable — the caller falls back */ }
    return null;
  }

  function _savedRouteRecord() {
    return _routeRecordById(_editRouteId);
  }

  // Look up the stored saved route being edited so the map can surface its real
  // stats instead of a straight-line estimate. Returns null when not editing a
  // known route (fresh draw) or when the record carries no stored stats.
  function _savedRouteStats() {
    var rt = _savedRouteRecord();
    return (rt && rt.distance != null) ? rt : null;
  }

  // Cheap identity of a waypoint set — the same shape OfflineMapAction uses for
  // its change detection, so "the stops did not change" means the same thing on
  // both sides of the offline-map question. '' when there is nothing to compare.
  function _stopSignature(list) {
    if (!Array.isArray(list) || list.length < 2) return '';
    var a = list[0], b = list[list.length - 1];
    if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') return '';
    return list.length + ':' + a.lat.toFixed(3) + ',' + a.lon.toFixed(3)
      + ':' + b.lat.toFixed(3) + ',' + b.lon.toFixed(3);
  }

  // ── Elevation strip visibility (user request): ALWAYS visible (collapsed)
  // at the bottom of the full map view — never display:none. The strip is
  // only relevant to the full (non-readonly) view; readonly/condensed hide it
  // via CSS (.mp-readonly-mode .mp-details / condensed has no strip). When
  // real per-point elevation data is present the bar expands to the real
  // plot; without data it keeps the honest empty-state.
  function _evaluateElevationVisibility() {
    if (!_slotEl || _panelState.view !== 'full') return;
    var elevSec = _slotEl.querySelector('#mp-details');
    if (!elevSec) return;
    // Always visible in full view — never hide the strip.
    elevSec.style.display = '';
    // Keep the strip collapsed-by-default on first data arrival (markup has
    // the .collapsed class), but if the user already expanded it, leave their
    // state alone on subsequent stats updates.
    //
    // Fetch whenever ANY waypoint still lacks elevation — not only while
    // nothing is known yet. The old "no data at all" gate meant a route drawn
    // one waypoint at a time kept only the first pair's elevations (the second
    // fetch never fired), so the profile covered the first leg and the rest of
    // the route had no elevation at all. ORS geometry still wins when cached
    // (see the guard inside _fetchWaypointElevation).
    _fetchWaypointElevation();
  }

  // ── Auto-fetch per-waypoint elevation (Open-Meteo, keyless) ──
  // Freshly dropped / searched waypoints carry no elevation until a route is
  // calculated. Fetch real elevations so the profile renders immediately —
  // the full ORS geometry still takes over when the user calculates a route.
  // The request is INCREMENTAL: only the waypoints that still lack elevation
  // are sent, and each response is merged back onto the exact waypoint it was
  // requested for, so adding waypoints one at a time ends with a complete
  // profile instead of a truncated one.

  /** Stable map key for a coordinate (blocks are per-point, not per-index). */
  function _elevCoordKey(wp) {
    return String(wp.lat) + ',' + String(wp.lon);
  }

  /**
   * Waypoints that still need a real elevation: has finite lat/lon, no
   * numeric .elev, and is not currently backing off from a failed lookup.
   * Expired backoff entries are pruned here (this runs on every stats update).
   */
  function _waypointsMissingElevation(wps) {
    var out = [];
    var now = Date.now();
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
      if (typeof wp.elev === 'number' && isFinite(wp.elev)) continue;
      var key = _elevCoordKey(wp);
      var until = _elevBlockedUntil[key];
      if (until) {
        if (now < until) continue;   // still backing off
        delete _elevBlockedUntil[key];
      }
      out.push(wp);
    }
    return out;
  }

  function _blockElevationLookup(wp) {
    _elevBlockedUntil[_elevCoordKey(wp)] = Date.now() + ELEV_RETRY_MS;
  }

  function _fetchWaypointElevation() {
    if (!_slotEl || _panelState.view !== 'full') return;
    if (_readOnlyMode) return;
    var wps = _panelState.waypoints;
    if (!wps || wps.length < 2) return;      // no profile to draw from a lone point
    if (_routeElevCoords) return;            // real ORS geometry wins
    if (_elevFetchInflight) return;
    var missing = _waypointsMissingElevation(wps);
    if (!missing.length) return;
    var coords = [];
    for (var i = 0; i < missing.length; i++) coords.push([missing[i].lon, missing[i].lat]);
    if (typeof window === 'undefined' || !window.API || typeof window.API.apiRequest !== 'function') return;
    _elevFetchInflight = true;
    // Chunked through the shared router: the server adapter caps a request at
    // 50 coordinates, so a long imported track used to lose ALL elevations
    // (the whole call failed) — now only a genuinely failed chunk degrades to
    // gaps (audit F22).
    var r = _mapRouter();
    var request = (r && typeof r.fetchElevations === 'function')
      ? r.fetchElevations(coords)
      : window.API.apiRequest('/providers/elevation', 'POST', { coordinates: coords })
        .then(function (res) { return (res && res.elevations) || []; });
    request.then(function (elevs) {
      _elevFetchInflight = false;
      var applied = 0;
      for (var e = 0; e < missing.length; e++) {
        var v = elevs && elevs[e];
        if (typeof v === 'number' && Number.isFinite(v)) {
          missing[e].elev = Math.round(v);
          applied++;
        } else {
          // Provider could not resolve this point — back off instead of
          // re-asking on the very next stats update.
          _blockElevationLookup(missing[e]);
        }
      }
      if (!applied) return;  // nothing new: keep the honest empty/partial state
      // Recompute the canonical stats (ascent, and the gradient-adjusted
      // walking duration) from the real elevations that just landed, then
      // redraw the profile. _updateStats re-evaluates visibility itself, so a
      // backlog of still-missing points is picked up here too.
      _updateStats();
      _renderElevationChart();
    }).catch(function () {
      _elevFetchInflight = false;
      for (var b = 0; b < missing.length; b++) _blockElevationLookup(missing[b]);
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL EXPORT
     ═══════════════════════════════════════════════════════════════ */

  var MapPanel = {
    mount: mount,
    unmount: unmount,
    /** The on-route HUD for any host (see `mountRouteLive`). */
    mountRouteLive: mountRouteLive,
    /**
     * Shell leave guard (InspectorSlot's `beforeShellNav` hook). The inspector
     * asks the ACTIVE panel before it navigates away — Back (the sheet's
     * "← Routes") and dismiss (✕ / ESC / backdrop) both route through here —
     * and only runs the navigation once `proceed()` is called. Unsaved
     * waypoints (a fresh "New Route" draw or a saved-route edit) therefore get
     * their discard confirmation BEFORE the sheet animates or tears down;
     * previously the guard intercepted the inspector methods, so the back
     * animation played first and the dialog arrived on top of a navigation
     * that had already visibly happened (user report).
     *
     * Read-only viewers have nothing to lose and always proceed.
     *
     * @param {'back'|'close'} intent — Back keeps the drill-in stack (it
     *   restores the pushed panel); Close dismisses the sheet entirely.
     * @param {Function} proceed — run the navigation the shell asked for.
     */
    beforeShellNav: function (intent, proceed) {
      if (typeof proceed !== 'function') return;
      if (_readOnlyMode) { proceed(); return; }
      _confirmLeaveEdit(function () {
        // The user CONFIRMED the discard this dialog promised — so make it
        // real: retire the working route instead of leaving it in module state
        // for the next plain mount to re-draw as if it were still live. (With
        // nothing unsaved this is the same "finished with it" cleanup the
        // fresh-open branch of mount() runs.)
        _retireWorkingRoute();
        // Return-to-caller (user request): a map opened as a "Create route"
        // drill-in from a Favourites/Discovery item detail re-opens that
        // detail when the sheet is DISMISSED — Back restores the pushed panel
        // instead, so the callback is Close-only. Held across proceed()
        // because unmount() (inside it) clears it, and invoked after the
        // close so the rebuilt panel wins.
        var returnToCaller = (intent === 'close') ? _returnToCaller : null;
        proceed();
        if (returnToCaller) {
          try { returnToCaller(); } catch (_) { /* best-effort */ }
        }
      });
    },
    /** Always returns the CURRENT waypoints array (not a stale reference). */
    getWaypoints: function () { return _panelState.waypoints; },
    refresh: function (slotEl, props) {
      _mapInitialized = false;
      _geocodedName = '';
      if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
        try { window.MapService.close(); } catch (_) {}
      }
      mount(slotEl, props);
    },
    onModeChange: function () {
      if (window.mapLeaflet && window.mapLeaflet.mapInstance && typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
        setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 100);
        setTimeout(function () { try { window.mapLeaflet.mapInstance.invalidateSize(); } catch (_) {} }, 300);
      }
    },
    getContent: function (props) {
      // Keep the modal fallback consistent with mounted panels: Favourite
      // callers can still request a simple viewer even if the inspector
      // bridge is temporarily unavailable. Rendering must not mutate the
      // persistent panel mode or waypoint state.
      var previousReadOnlyMode = _readOnlyMode;
      _readOnlyMode = !!(props && props.readOnly);
      var home = _mapPanelReadHome(props);
      var html = _panelState.view === 'full' ? _buildFullHtml(home) : _buildCondensedHtml(home);
      _readOnlyMode = previousReadOnlyMode;
      return html;
    },
    /** Public hook for MapView's right-click context menu. */
    addWaypoint: function (lat, lon, name) {
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview
      _ensureRouteHistory();   // the added stop must be undoable, even as the first one
      _clearPendingWaypoint();  // clear any pending draft
      var n = _panelState.waypoints.length;
      // Waypoint numbering must match the mp-wp-num badge (1-based list
      // position). Callers that pass an auto-generated 'Waypoint N' name
      // (e.g. the map right-click menu, which counts its OWN map markers —
      // often 0 when editing an existing route) would otherwise mislabel
      // the new row 'Waypoint 1'. Re-derive the number from the list.
      var autoName = /^Waypoint \d+$/i.test(String(name || ''));
      var wpName = autoName ? ('Waypoint ' + (n + 1)) : (name || _geocodedName || ('Waypoint ' + (n + 1)));
      if (!_canAddRoutingStop()) return;
      var newWp = {
        lat: lat, lon: lon,
        name: wpName,
        // A plain stop — no pointType — so it joins the route; the endpoint roles
        // are derived from the routing subset below.
        type: 'waypt'
      };
      _panelState.waypoints.push(newWp);
      // A new stop can become the destination — or, as the first stop, the
      // origin — so re-derive the roles before anything renders them.
      _syncRouteRoles();
      if (_slotEl) {
        _renderWaypointList();
        _updateStats();
        _highlightWaypointSection();
      }
      _scheduleAutoRoute();
      if (autoName || !name) _reverseNameWaypoint(newWp);
      // A stop dropped while zoomed out cannot be placed on a path you cannot
      // see: the FIRST stop frames itself at the zoom single trails are legible.
      _ensureDrawingZoom({ lat: lat, lon: lon });
      _pushRouteHistory();
    },
    /** Public hook for MapView's right-click "Add as POI". Arms the pending
     *  waypoint at the given coordinates and opens the POI type picker directly,
     *  skipping the intermediate left-click step. The picker is the commit step:
     *  choosing a type creates the POI via _createDraftPoi, dismissing it leaves
     *  the draft armed for another try. */
    addPoiFromMap: function (lat, lon, opts) {
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (_readOnlyMode || _panelState.view === 'condensed') return;
      _pendingWaypoint = { lat: lat, lon: lon };
      // …and this POI's OWN point, which a later map click cannot move.
      _poiDraftPoint = { lat: lat, lon: lon };
      _placePendingMarker(lat, lon);
      _updateAddWpBtn();
      // Anchor the chooser on the CLICK POINT when MapView hands one over: the
      // menu item is pressed on the map, so the type grid must open there. The
      // sidebar button stays the fallback (and the keyboard path's anchor) — it
      // is not required for the picker to open at all.
      var anchor = _slotEl && _slotEl.querySelector ? _slotEl.querySelector('#mp-add-poi-btn') : null;
      _openNewPoiTypePicker(anchor, (opts && opts.anchorRect) || null);
    },
    /**
     * Move a routing stop to another position in the routing sequence (array
     * indices; the waypoint at `fromIdx` lands in the slot `toIdx` names).
     * Terminal stops — origin / destination, which are defined by position —
     * cannot be moved or displaced, so such a move returns false. Public
     * action: the sidebar's drag and its ↑/↓ keyboard reorder both call it.
     */
    reorderStop: function (fromIdx, toIdx) { return _reorderStop(fromIdx, toIdx); },
    /** Called by MapView's right-click context menu — removes a waypoint by index,
     *  or the global POI the menu was opened on (see _openPoiCtxPopover).
     *
     *  Deliberately routed through the same two entry points the sidebar's 🗑️
     *  buttons use (`_requestDeleteWaypoint` for a row of the route, by index,
     *  `_requestDeletePoi` for a saved POI, by id), so the menu asks the same
     *  question with the same copy, behind the same role re-derivation and the
     *  same recalculation-or-discard — it used to delete straight away while the
     *  sidebar warned, which silently threw a calculated route away. */
    removeWaypoint: function (idx) {
      if (idx === POI_CTX_SENTINEL) return _ctxPoiId ? _requestDeletePoi(_ctxPoiId) : false;
      return _requestDeleteWaypoint(idx);
    },
    /** Called by MapView's right-click context menu — opens the waypoint
     *  point-type picker (icon grid + custom) for the given index, mirroring
     *  the sidebar ⋮ "Set type" action (user request: "Edit type" in the
     *  map marker context menu, above Copy Coordinates). */
    editWaypointType: function (idx) {
      // A GLOBAL POI opened from the map's context menu: the same picker, keyed
      // by store id instead of a list index.
      if (idx === POI_CTX_SENTINEL && _ctxPoiId) return _editPoiType(_ctxPoiId);
      if (typeof idx !== 'number' || idx < 0 || idx >= _panelState.waypoints.length) return false;
      if (_readOnlyMode || _panelState.view === 'condensed') return false;  // read-only preview
      var wp = _panelState.waypoints[idx];
      var wrap = _slotEl ? _slotEl.querySelector('.mp-wp-ctx-wrap[data-wp-idx="' + idx + '"]') : null;
      if (!wrap) return false;
      var popover = wrap.querySelector('.mp-wp-ctx-popover');
      var btn = wrap.querySelector('.mp-wp-ctx-btn');
      if (!popover || !btn) return false;
      // Select + scroll the row, open its ⋮ popover, then swap to the type
      // picker sublevel (the same picker the sidebar "Set type" action uses).
      _selectWaypointInSidebar(idx);
      _wpTogglePopover(wrap, popover, btn, true);
      _wpRestoreMenuIfNeeded(popover);
      _wpShowTypeSubmenu(popover, _waypointTypeTarget(idx));
      return true;
    },
    /** Called by MapView's right-click context menu — clears the point type
     *  (and custom type) from the waypoint at the given index, dropping the
     *  icon marker back to the numbered badge. */
    clearWaypointType: function (idx) {
      // A GLOBAL POI: clearing its type goes through the store so it persists.
      if (idx === POI_CTX_SENTINEL && _ctxPoiId) {
        if (_readOnlyMode || _panelState.view === 'condensed' || !_poiStore) return false;
        try {
          var pending = _poiStore.update(_ctxPoiId, { pointType: null, customPointType: null });
          if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
        } catch (_) { return false; }
        _toast('🏷️ ' + _t('panel.map.typeCleared', 'Waypoint type cleared'), 'info');
        return true;
      }
      if (typeof idx !== 'number' || idx < 0 || idx >= _panelState.waypoints.length) return false;
      if (_readOnlyMode || _panelState.view === 'condensed') return false;  // read-only preview
      var wp = _panelState.waypoints[idx];
      delete wp.pointType;
      delete wp.customPointType;
      // Clearing the tag puts the stop back on the route, so its role is
      // re-derived here exactly as the picker's own write path does.
      _syncRouteRoles();
      if (_slotEl) {
        _renderWaypointList();
        _renderWaypointMarkers();
      }
      _toast('🏷️ ' + _t('panel.map.typeCleared', 'Waypoint type cleared'), 'info');
      return true;
    },
    /** Insert a waypoint at a specific list index (before the element at that
     *  position), re-rendering the list + markers + stats. Used by the Active
     *  Trip MAP panel to place name-only stops (forward-geocoded in the
     *  background) just before the trip's destination so route order and the
     *  destination marker stay correct. Purely additive to addWaypoint/remove. */
    insertWaypoint: function (index, lat, lon, name) {
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview — no edits
      var n = _panelState.waypoints.length;
      var at = (typeof index === 'number' && !isNaN(index)) ? Math.max(0, Math.min(index, n)) : n;
      var autoName = /^Waypoint \d+$/i.test(String(name || ''));
      var wpName = autoName ? ('Waypoint ' + (n + 1)) : (name || _geocodedName || ('Waypoint ' + (n + 1)));
      _panelState.waypoints.splice(at, 0, { lat: lat, lon: lon, name: wpName, type: 'waypt' });
      // Never steals origin/dest from existing elements: the roles are derived
      // from the routing subset AFTER the splice, so inserting a stop before the
      // origin leaves the origin where it was.
      _syncRouteRoles();
      if (_slotEl) {
        _renderWaypointList();
        _updateStats();
      }
      _scheduleAutoRoute();
    },
    /** Called by MapView on map click in inline mode — sets a draft waypoint
     *  that the user can commit via the "+ Add Waypoint" button. */
    setPendingWaypoint: function (lat, lon) {
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (!_mounted) return;  // panel not active — don't draft on another panel's map
      if (_readOnlyMode || _panelState.view === 'condensed') return;  // read-only preview — no drafting
      // Trace mode: each click commits a routing waypoint immediately so the
      // user can follow a visible path by clicking along it (no routing API).
      if (_traceMode) {
        _clearPendingMarker();
        _pendingWaypoint = null;
        if (!_canAddRoutingStop()) { _toast(_t('panel.map.waypointLimitReached', 'Waypoint limit reached for this plan.'), 'warn'); return; }
        var n = _panelState.waypoints.length;
        var traceWp = { lat: lat, lon: lon, name: 'Waypoint ' + (n + 1), type: 'waypt' };
        _ensureRouteHistory();
        _panelState.waypoints.push(traceWp);
        _syncRouteRoles();
        if (_slotEl) { _renderWaypointList(); _updateStats(); _highlightWaypointSection(); }
        _ensureDrawingZoom({ lat: lat, lon: lon });
        _scheduleAutoRoute();
        _drawRoutePolyline();
        _reverseNameWaypoint(traceWp);
        return;
      }
      // Remove previous pending marker from the Leaflet map
      _clearPendingMarker();
      _pendingWaypoint = { lat: lat, lon: lon };
      _pendingWaypointName = '';
      // Place a visual pending marker on the map
      _placePendingMarker(lat, lon);
      // Update the button to show active state with coords. No toast: the pin,
      // the armed buttons and the sidebar row already say a point is selected
      // (user request 2026-12-08: "we add a marker but we also show a toast").
      _updateAddWpBtn();
      _reverseNamePending(lat, lon);
    }
  };

  // Best-effort reverse name for a newly added waypoint (no API key).
  // Updates the waypoint only if it still exists and still has a default name.
  function _reverseNameWaypoint(wp) {
    if (!wp || typeof fetch !== 'function') return;
    if (typeof wp.lat !== 'number' || typeof wp.lon !== 'number') return;
    var url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat='
      + encodeURIComponent(wp.lat) + '&lon=' + encodeURIComponent(wp.lon)
      + '&zoom=16&addressdetails=1';
    fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !_panelState || !Array.isArray(_panelState.waypoints)) return;
        if (_panelState.waypoints.indexOf(wp) === -1) return;
        if (!/^Waypoint \d+$/i.test(String(wp.name || ''))) return;
        var a = data.address || {};
        var road = a.road || a.pedestrian || a.footway || a.cycleway || a.path || '';
        var place = a.city || a.town || a.village || a.hamlet || a.suburb || a.neighbourhood || a.locality || '';
        var name = '';
        if (road && place && road !== place) name = road + ', ' + place;
        else name = road || place || a.amenity || a.building || data.name || '';
        name = String(name || '').trim().replace(/\s+/g, ' ');
        if (!name) return;
        wp.name = name.slice(0, 60);
        if (_slotEl) { try { _renderWaypointList(); _updateStats(); } catch (_) {} }
      })
      .catch(function () { /* best-effort */ });
  }

  function _reverseNamePending(lat, lon) {
    if (typeof fetch !== 'function') return;
    if (typeof lat !== 'number' || typeof lon !== 'number') return;
    var key = lat.toFixed(5) + ',' + lon.toFixed(5);
    var url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat='
      + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon)
      + '&zoom=16&addressdetails=1';
    fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !_pendingWaypoint) return;
        if ((_pendingWaypoint.lat.toFixed(5) + ',' + _pendingWaypoint.lon.toFixed(5)) !== key) return;
        var a = data.address || {};
        var road = a.road || a.pedestrian || a.footway || a.cycleway || a.path || '';
        var place = a.city || a.town || a.village || a.hamlet || a.suburb || a.neighbourhood || a.locality || '';
        var name = '';
        if (road && place && road !== place) name = road + ', ' + place;
        else name = road || place || a.amenity || a.building || data.name || '';
        name = String(name || '').trim().replace(/\s+/g, ' ');
        if (!name) return;
        _pendingWaypointName = name.slice(0, 60);
        _updateAddWpBtn();
      })
      .catch(function () { /* best-effort */ });
  }

  // ── Pending waypoint helpers (called from setPendingWaypoint & addWpBtn) ──

  /** Place or replace a numbered pin marker on the Leaflet map. */
  function _placePendingMarker(lat, lon) {
    if (typeof window === 'undefined' || !window.L || !window.mapLeaflet || !window.mapLeaflet.mapInstance) return;
    var L = window.L;
    var mi = window.mapLeaflet.mapInstance;
    // Remove any existing pending marker
    _clearPendingMarker();
    var num = _panelState.waypoints.length + 1;
    mi._mpPendingMarker = L.marker([lat, lon], {
      icon: L.divIcon({
        html: '<div class="mp-pending-pin"><span class="mp-pending-pin-num">' + num + '</span><div class="mp-pending-pin-arrow"></div></div>',
        className: 'mp-pending-pin-wrap',
        iconSize: [32, 42],
        iconAnchor: [16, 42]
      })
    // The hint names the buttons that actually commit the draft. It used to
    // say 'Tap "+ Add Waypoint"' — a label no button has carried since the
    // sidebar split into Stops/POIs, and both lists' buttons are armed by this
    // one draft (user request), so it must not send the user looking for a
    // POI-less "Add Waypoint".
    }).addTo(mi).bindTooltip(_t('panel.map.pendingCommitHint', 'Tap Add Selected or Add POI in the sidebar'), {
      direction: 'top', offset: [0, -22],
      className: 'mp-pending-tooltip'
    }).openTooltip();
  }

  /** Remove the pending marker from the map. */
  function _clearPendingMarker() {
    if (typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance) {
      var mi = window.mapLeaflet.mapInstance;
      if (mi._mpPendingMarker) { try { mi.removeLayer(mi._mpPendingMarker); } catch (_) {} mi._mpPendingMarker = null; }
    }
  }

  /** Clear pending state (marker + DOM). */
  function _clearPendingWaypoint() {
    _clearPendingMarker();
    _pendingWaypoint = null;
    _pendingWaypointName = '';
    _poiDraftPoint = null;
    _updateAddWpBtn();
  }

  /** Show or hide the route-dependent UI (the details page + its link).
   *  Hiding also drops any open page and empties the step list — a stale step
   *  list must never be readable after the route it describes is gone. */
  function _setRouteDependentVisible(show) {
    if (!_slotEl) return;
    if (!show) {
      _routeDetailsAvailable = false;
      _routeDetailsOpen = false;
      var rdBody = _slotEl.querySelector('#mp-route-details-body');
      if (rdBody) rdBody.innerHTML = '';
      // The link's headline describes the route too — a stale "8.2 km · 34
      // steps" must not survive the route it describes.
      var rdMeta = _slotEl.querySelector('#mp-route-details-meta');
      if (rdMeta) rdMeta.textContent = '';
    }
    _applyRouteDetailsView();
  }

  /** A calculated route is the accepted route feature with usable geometry.
   *  Draft waypoints, estimates, fallback lines, and stale objects do not
   *  count: Calculate must remain available until the routing response has
   *  actually produced a route. */
  function _hasCalculatedRoute() {
    var feature = _routeFeature;
    var coords = feature && feature.geometry && feature.geometry.coordinates;
    return !!(feature && feature.geometry && Array.isArray(coords) && coords.length >= 2);
  }

  /** Update sidebar footer buttons based on route state. The footer no longer
   *  carries Clear route (it moved to the calculated-route page). */
  function _updateFooterState() {
    if (!_slotEl) return;
    var hasRoute = _hasCalculatedRoute();
    var calcBtn = _slotEl.querySelector('#mp-calc-route-footer-btn');
    if (calcBtn) {
      calcBtn.hidden = hasRoute;
      calcBtn.setAttribute('aria-hidden', String(hasRoute));
      // One owner for "can this route be calculated at all?" — the retired
      // in-sidebar CTA carried the same rule.
      calcBtn.disabled = _panelState.waypoints.length < 2;
    }
    // The caption explains the button, so it steps aside WITH it — a hint over
    // an absent control would be the dead-control problem in reverse.
    var calcWrap = _slotEl.querySelector('#mp-calc-route-wrap');
    if (calcWrap) calcWrap.hidden = hasRoute;
  }

  /** Clear the calculated route — removes polyline, step markers, dist markers,
   *  hides route-dependent UI, resets calc button to no-route state, closes and
   *  empties the route-details page, and shows the Calculate Route CTA in the
   *  footer (the button the user lands on after confirming the removal). */
  function _clearRoute(opts) {
    _routeFeature = null;
    _lastTransportMode = '';
    if (_autoRouteTimer) { clearTimeout(_autoRouteTimer); _autoRouteTimer = null; }
    _clearFallbackRouteLine();
    // Clear all route layers from the Leaflet map
    if (typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance) {
      var mi = window.mapLeaflet.mapInstance;
      if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} mi._mpRoute = null; }
      _clearRouteArrows();
      _clearRouteSurface();
      if (mi._mpStepMarkers) { try { mi.removeLayer(mi._mpStepMarkers); } catch (_) {} mi._mpStepMarkers = null; }
      if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} mi._mpDistMarkers = null; }
      if (mi._mpStepTooltip) { try { mi.removeLayer(mi._mpStepTooltip); } catch (_) {} mi._mpStepTooltip = null; }
    }
    // Hide route-dependent UI: the details page closes (the user was ON it
    // when they confirmed the removal — Clear lives there), its link goes
    // away and the step list is emptied.
    _renderRouteDetails();
    if (_slotEl) {
      // Update footer to show the Calculate Route CTA
      _updateFooterState();
    }
    // The "Route cleared" toast belongs to the user's own Clear press. A stop
    // removal that leaves no route announces itself through its own toast.
    if (!(opts && opts.quiet)) _toast(_t('panel.map.routeCleared', 'Route cleared'), 'info');
  }

  /** Remove waypoint markers from the Leaflet map. */
  function _clearWaypointMarkers() {
    if (_autoRouteTimer) { clearTimeout(_autoRouteTimer); _autoRouteTimer = null; }
    if (typeof window !== 'undefined' && window.mapLeaflet && window.mapLeaflet.mapInstance) {
      var mi = window.mapLeaflet.mapInstance;
      if (mi._mpWpGroup) { try { mi.removeLayer(mi._mpWpGroup); } catch (_) {} mi._mpWpGroup = null; }
      // The global POI pins go with the panel (this is a TEARDOWN, not a route
      // clear — clearing the route deliberately leaves them attached).
      if (mi._mpPoiGroup) { try { mi.removeLayer(mi._mpPoiGroup); } catch (_) {} mi._mpPoiGroup = null; }
      if (mi._mpRoute) { try { mi.removeLayer(mi._mpRoute); } catch (_) {} mi._mpRoute = null; }
      _clearRouteArrows();
      _clearRouteSurface();
      if (mi._mpStepMarkers) { try { mi.removeLayer(mi._mpStepMarkers); } catch (_) {} mi._mpStepMarkers = null; }
      if (mi._mpDistMarkers) { try { mi.removeLayer(mi._mpDistMarkers); } catch (_) {} mi._mpDistMarkers = null; }
      if (mi._mpStepTooltip) { try { mi.removeLayer(mi._mpStepTooltip); } catch (_) {} mi._mpStepTooltip = null; }
    }
  }

  /** Briefly highlight the list the last waypoint landed in + scroll it into
   *  view. The two lists live on separate TABS now, so the tab has to follow
   *  the new row first — otherwise a POI flashes on a hidden panel (and the
   *  old `#mp-route-stops || #mp-poi-list` chain always flashed the STOPS list,
   *  even for a POI). */
  function _highlightWaypointSection(atIdx, tabOverride) {
    if (!_slotEl) return;
    var wps = _panelState.waypoints;
    // WHICH list to reveal is the question the waypoint that was just added
    // answers — not the array's tail. They stopped being the same thing once
    // Add POI started inserting before the destination: the tail is then the
    // destination (a routing waypoint), so asking the tail would drop the user
    // on the Stops tab while their new POI sat on the other one.
    //
    // tabOverride is for callers whose addition is NOT a route waypoint at all:
    // a global POI is never in `waypoints`, so there is no index to interrogate.
    var idx = (typeof atIdx === 'number' && atIdx >= 0 && atIdx < wps.length) ? atIdx : wps.length - 1;
    var added = wps[idx] || null;
    var onPoisTab = (tabOverride === 'pois') || (tabOverride !== 'stops' && !!(added && !_isRoutingWaypoint(added)));
    _activateSidebarTab(onPoisTab ? 'pois' : 'stops', false);
    var list = _slotEl.querySelector(onPoisTab ? '#mp-poi-list' : '#mp-route-stops');
    if (!list) return;
    // Flash blue accent border on the waypoint list
    list.classList.add('mp-stop-list-active');
    setTimeout(function () { if (list) list.classList.remove('mp-stop-list-active'); }, 1200);
    // Scroll the waypoint list into view inside the sidebar
    if (list.scrollIntoView) { list.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }

  /** Why an add button is not clickable right now — the copy the old
   *  click-to-toast path delivered. ONE function for both modalities (the
   *  wrapper's pointer click and its Enter/Space), so the explanation cannot
   *  depend on how the user asked, and the route button can name the CEILING
   *  when that is what is blocking it instead of blaming the missing map tap. */
  function _addIdleHint(kind) {
    if (kind === 'stop' && _routingWaypointCount() >= ROUTING_WAYPOINT_HARD_CAP) {
      return _t('panel.map.routingHardCap', 'Maximum {n} route stops — remove a stop or split the route.')
        .replace('{n}', String(ROUTING_WAYPOINT_HARD_CAP));
    }
    return _t('panel.map.addWaypointClickFirst', 'Select a point on the map to add it');
  }

  /** Keep an idle add button's WRAPPER in step with the button it wraps.
   *
   *  While the button is `disabled` the wrapper is the thing that answers: it is
   *  the live affordance (not-allowed cursor, focus ring, `pointer-events: none`
   *  on the button so the click always lands on the wrapper) and it is reachable
   *  with the keyboard, since a disabled button is not. Its role/name are
   *  assigned here rather than shipped in the markup, so the armed state leaves
   *  exactly one control in the tab order — the real button.
   *
   *  The accessible name is the button's own label (`＋ Add route stop`), because
   *  that is the control the user is looking at; the hint is what activating the
   *  dimmed control tells them. The label arrives as an ARGUMENT rather than
   *  being scraped off the button: the hint now rides inside that button, so its
   *  `textContent` no longer stops at the label.
   *
   *  `hintEl` is the reason IN SIGHT, under the button (user request): a hover
   *  title and a click toast both need the user to already suspect something, so
   *  the idle state says so where it happens. It is the SAME `hint` string that
   *  names the wrapper and answers the gesture (one source, three surfaces), and
   *  it is emptied when the button is armed — a hidden leftover would be read by
   *  the next show. */
  function _syncAddIdleWrap(wrap, btn, hintEl, hint, label) {
    if (!wrap) return;
    var idle = !!(btn && btn.disabled);
    wrap.classList.toggle('is-idle', idle);
    if (hintEl) {
      hintEl.textContent = idle ? hint : '';
      // `[hidden]` is authoritative in this app, so the state is one attribute
      // and the stylesheet needs no counterpart rule.
      hintEl.hidden = !idle;
    }
    if (idle) {
      // The label ALONE, never the button's whole text: the hint rides inside
      // the button now, and a name that repeated it would say the reason twice
      // ("Add POI Select a point… — Select a point…").
      var name = String(label || '').trim();
      wrap.setAttribute('role', 'button');
      wrap.setAttribute('tabindex', '0');
      wrap.setAttribute('aria-disabled', 'true');
      wrap.setAttribute('aria-label', name + ' — ' + hint);
    } else {
      wrap.removeAttribute('role');
      wrap.removeAttribute('tabindex');
      wrap.removeAttribute('aria-disabled');
      wrap.removeAttribute('aria-label');
    }
  }

  /** Update the "+ Add Waypoint" buttons' text, armed state and clickability.
   *
   *  A button with nothing selected has nothing to add, so it is NOT clickable
   *  at all (user request): `disabled` + `aria-disabled` while idle, released
   *  only once a map tap has armed the draft. The idle `title` carries the
   *  "click the map first" hint, and the wrapper around the button delivers that
   *  same hint on demand (click, or Enter/Space on the idle wrapper) — see
   *  _syncAddIdleWrap. The click guards stay in place as the last line of
   *  defence against a stale render or a programmatic click. */
  function _updateAddWpBtn() {
    if (!_slotEl) return;
    var routeBtn = _slotEl.querySelector('#mp-add-route-stop-btn');
    var poiBtn = _slotEl.querySelector('#mp-add-poi-btn');
    var routeWrap = _slotEl.querySelector('#mp-add-route-stop-wrap');
    var poiWrap = _slotEl.querySelector('#mp-add-poi-wrap');
    // Re-read inside each branch, AFTER that button's face is written: the hint
    // is a child of the button, so arming (which replaces the button's markup)
    // retires the node these would have pointed at.
    var routeHintEl = null;
    var poiHintEl = null;
    var armed = !!(_pendingWaypoint && typeof _pendingWaypoint.lat === 'number');
    var idleHint = _t('panel.map.addWaypointClickFirst', 'Select a point on the map to add it');
    if (routeBtn) {
      // Ceiling reached → the button says so and stops accepting stops (the
      // click guard still runs, so a stale render can never slip one through).
      var atCap = _routingWaypointCount() >= ROUTING_WAYPOINT_HARD_CAP;
      var routeOff = atCap || !armed;
      routeBtn.disabled = routeOff;
      routeBtn.setAttribute('aria-disabled', routeOff ? 'true' : 'false');
      routeBtn.title = armed ? '' : idleHint;
      if (armed) {
        routeBtn.classList.add('active');
        var shortCoords = _pendingWaypoint.lat.toFixed(3) + ', ' + _pendingWaypoint.lon.toFixed(3);
        var displayPlace = _pendingWaypointName ? _pendingWaypointName : shortCoords;
        routeBtn.innerHTML = _addBtnArmedHtml(_t('panel.map.addSelected', 'Add Selected'), displayPlace);
        routeBtn.title = _pendingWaypointName ? shortCoords : '';
      } else {
        routeBtn.classList.remove('active');
        routeBtn.innerHTML = _addBtnIdleHtml('panel.map.addRouteStop', 'Add route stop');
      }
      // The hint lives inside the button, so the face that was just re-written
      // owns a NEW span: the reference is taken after the markup, never before.
      routeHintEl = _slotEl.querySelector('#mp-add-route-stop-hint');
      // The wrapper explains the same state the button is in — including the cap
      // case, where the button is disabled although a point IS selected.
      _syncAddIdleWrap(routeWrap, routeBtn, routeHintEl, _addIdleHint('stop'),
        _t('panel.map.addRouteStop', 'Add route stop'));
    }
    if (poiBtn) {
      // POIs are armed by the SAME pending draft (user request): a map tap
      // while the POIs tab is showing must light up THIS button with the
      // selected coordinates, not just the stop button on the hidden Stops
      // tab. Both buttons mirror one draft — whichever tab is on screen shows
      // the armed state, so switching tabs needs no re-render and can never
      // show a stale label. The routing cap does not apply: a POI is not a
      // route stop, so only the draft decides whether this button is live.
      poiBtn.disabled = !armed;
      poiBtn.setAttribute('aria-disabled', armed ? 'false' : 'true');
      poiBtn.title = armed ? '' : idleHint;
      if (armed) {
        poiBtn.classList.add('active');
        var poiCoords = _pendingWaypoint.lat.toFixed(3) + ', ' + _pendingWaypoint.lon.toFixed(3);
        var poiDisplay = _pendingWaypointName ? _pendingWaypointName : poiCoords;
        poiBtn.innerHTML = _addBtnArmedHtml(_t('panel.map.addSelectedPoi', 'Add POI'), poiDisplay);
        poiBtn.title = _pendingWaypointName ? poiCoords : '';
      } else {
        poiBtn.classList.remove('active');
        poiBtn.innerHTML = _addBtnIdleHtml('panel.map.addPoi', 'Add POI');
      }
      poiHintEl = _slotEl.querySelector('#mp-add-poi-hint');
      _syncAddIdleWrap(poiWrap, poiBtn, poiHintEl, _addIdleHint('poi'),
        _t('panel.map.addPoi', 'Add POI'));
    }
  }

  if (typeof window !== 'undefined') {
    window.MapPanel = MapPanel;
  }
})();
