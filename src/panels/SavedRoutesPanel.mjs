/**
 * SavedRoutesPanel — Panel matching proposal/saved_routes_panel_mockup.html v3.
 * ===============================================================================
 * Layout:
 *   Header:  Title + subtitle (route count) + New Route button
 *   Body:    Sidebar (search → sort pills → course list → + Create button)
 *            + Main area (map preview SVG + detail panel with stats, info, actions)
 *   States:  Loaded (list + detail), Empty (no routes), No-results (search filter)
 *
 * Architecture: Panel mounts inside the right-inspector slot · grip-bar sidebar toggle.
 * Registered as window.SavedRoutesPanel = { mount, unmount, refresh, getContent }.
 * Real ESM module (legacy-gas-runtime-findings P3): loaded as
 * `/js/panels/SavedRoutesPanel.mjs` and imported by the shell. A thin
 * `window.SavedRoutesPanel` shim stays for the transitional classic
 * registration + the designer's window.SavedRoutesPanel.getRoutes()
 * consumer (delete when both are modules, findings P4).
 *
 * Data layer: localStorage (td_saved_routes) — each route:
 *   { id, name, activity, difficulty, distance, duration, ascent,
 *     waypoints:[{lat,lon,name}], transportMode, createdAt, routeFeature?,
 *     gpx? } — gpx is the literal GPX text for a route the designer
 *     calculated (manual trip), so export/share/import round-trip it.
 */

'use strict';

  // The SHARED Details-and-Elevation strip (js/route-details.mjs) — the very
  // component the Map panel mounts on its map column. Imported by name (this
  // file is a real ESM module, findings P3): the route preview shows the same
  // cells + profile instead of a second implementation, and no window bridge
  // is involved (AGENTS §4.6).
  import { mountRouteDetails as _rdMount, statsFromRoute as _rdStatsFromRoute } from '/js/route-details.mjs';

  // The ONE "open the trip designer with this route" journey, shared with the
  // row menu's 🧭 Use in a Trip (js/route-actions.mjs) — user request: both
  // CTAs must perform the same action, so neither may own a private copy.
  import { planTripWithRoute as _planTripWithRoute } from '/js/route-actions.mjs';

  // The user's saved places, from their ONE owner (src/services/PoiStore.mjs) —
  // the same store the Map panel draws. Read through the store's own API; its
  // persisted cache key belongs to that store (AGENTS §4.3), never to a reader.
  import { getPoiStore } from '/js/services/PoiStore.mjs';

  // The FILE half of that library: pure parse / serialise, no DOM and no store
  // (src/services/PoiFile.mjs). Imported the same way the store is, and probed
  // with `typeof` at the call site because the classic harness strips imports.
  import { parsePoiText, toGeoJson, poiKey, POI_FILE_MAX_BYTES } from '/js/services/PoiFile.mjs';

  /* ═══════════════════════════════════════════════════════════════
     HELPERS
     ═══════════════════════════════════════════════════════════════ */
  // Shared helpers from js/route-ui-helpers.mjs (single source of truth —
  // findings F2/P1). Classic include cannot `import`, so it consumes the
  // sanctioned `window.RouteUiHelpers` bridge (AGENTS §8); a thin local
  // alias keeps every existing call site unchanged. Falls back to inline
  // definitions only when the bridge is absent (test-sandbox edge).
  var _esc = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.esc) || function (s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  // The activity LABEL is localized copy, not data: RouteUiHelpers.activityLabel
  // is the one resolver (it passes a custom activity's user-typed name through
  // untouched and falls back to the English ACTIVITY_LABELS vocabulary), so a
  // Spanish panel stops saying "Hiking" / "Cycling".
  // A route saved with no name stores the English auto-name literal, so a
  // display-time `name || fallback` never fires. Recognizing that one stored
  // value (and only that) is what lets the label localize without a migration
  // or a locale-dependent write — the same byte-equality reasoning
  // js/trip-route-reconcile.mjs applies to a route's name.
  var AUTO_ROUTE_NAME = 'Untitled Route';
  function _routeName(r) {
    var n = r && r.name ? String(r.name) : '';
    if (!n || n === AUTO_ROUTE_NAME) return _t('panel.savedRoutes.untitled', 'Untitled Route');
    return n;
  }

  // "{n} routes" / "{n} route": globalT is a lookup only, so the placeholder is
  // filled here, and a pair of keys keeps the singular honest.
  function _count(t, n, manyKey, oneKey) {
    var raw = (n === 1) ? t(oneKey, '{n} item') : t(manyKey, '{n} items');
    return String(raw).replace('{n}', String(n));
  }

  var _actLabel = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.activityLabel)
    ? function (id, opts) { return window.RouteUiHelpers.activityLabel(id, opts); }
    : function (id) { return (ACTIVITY_LABELS[id] || id || ''); };

  var _t = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.t) || function (key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  };
  var _toast = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.toast) || function (msg, type) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type || 'info');
    }
  };
  var _haversineKm = (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function' && window.RouteUiHelpers.haversineKm) || function (lat1, lon1, lat2, lon2) {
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
  };
  // Whether the stats row's numbers are measurements or placeholders — the ONE
  // rule lives in js/route-ui-helpers.mjs (routeStatsAreEstimated) so the
  // designer / AT cards can say the same thing instead of re-deriving it. The
  // inline fallback mirrors the shared rule for the test sandbox, which has no
  // bridge: an explicit statsSource wins, otherwise real line geometry means the
  // numbers were measured. (AGENTS §8 bridge pattern — same shape as the
  // helpers around it.)
  // The bridge itself, for the seams that are called (not aliased) at use
  // time — a late-published RouteUiHelpers still answers.
  function _ruHelpers() {
    return (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  }

  var _routeStatsAreEstimated = (typeof window !== 'undefined' && window.RouteUiHelpers
    && typeof window.RouteUiHelpers.routeStatsAreEstimated === 'function'
    && window.RouteUiHelpers.routeStatsAreEstimated) || function (route) {
    route = route || {};
    if (route.statsSource === 'calculated' || route.statsSource === 'measured'
      || route.statsSource === 'estimated') {
      return route.statsSource === 'estimated';
    }
    var coords = route.routeFeature && route.routeFeature.geometry
      && route.routeFeature.geometry.coordinates;
    var hasPolyline = Array.isArray(coords) && coords.length > 2;
    var hasGpx = typeof route.gpx === 'string' && route.gpx.length > 0;
    if (hasPolyline || hasGpx) return false;
    return true;
  };
  var _fmtRouteDist = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.fmtRouteDist) || function (km) {
    km = Number(km);
    if (!isFinite(km)) return '--';
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
      return window.Units.formatDistance(km, { inKm: true });
    }
    return km.toFixed(1) + ' km';
  };
  var _fmtRouteElev = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.fmtRouteElev) || function (metres) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
      return window.Units.formatElevation(metres);
    }
    return Math.round(metres).toLocaleString() + ' m';
  };
  var _fmtDuration = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.fmtDuration) || function (totalSec) {
    if (totalSec == null || totalSec <= 0) return '--';
    var hrs = Math.floor(totalSec / 3600);
    var mins = Math.round((totalSec % 3600) / 60);
    if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
    if (hrs > 0) return hrs + 'h';
    return mins + 'm';
  };
  var _fmtDate = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.fmtDate) || function (ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  };
  var _relativeTime = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.relativeTime) || function (ts) {
    var now = Date.now();
    var diff = now - ts;
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.round(diff / 60000) + 'm ago';
    if (diff < 86400000) return Math.round(diff / 3600000) + 'h ago';
    if (diff < 604800000) return Math.round(diff / 86400000) + 'd ago';
    return Math.round(diff / 604800000) + 'w ago';
  }

  /* ═══════════════════════════════════════════════════════════════
     CONSTANTS
     ═══════════════════════════════════════════════════════════════ */
  var STORAGE_KEY = 'td_saved_routes';
  var SIDEBAR_KEY = 'td_sr_sidebar_collapsed';
  // RETIRED (2026-09-17): the detail section's collapse preference. The section
  // is ALWAYS expanded now, so the value no longer means anything — mount drops
  // it instead of leaving an orphan that nothing reads (it was written by every
  // press of the retired title-row chevron).
  var RETIRED_DETAIL_KEY = 'td_sr_detail_collapsed';
  // Disclosure of the preview's shared Details strip (js/route-details.mjs).
  // Same panel-local convention as the two keys above (td_sr_*).
  var DETAILS_KEY = 'td_sr_details_collapsed';

  function _srSvg(name, fallback) {
    var b = 'class="ul-ico-svg sr-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
    var p = {
      search: '<circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.35-4.35"></path>',
      edit: '<path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>',
      close: '<path d="M18 6 6 18"></path><path d="M6 6l12 12"></path>',
      download: '<path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M5 21h14"></path>',
      compass: '<circle cx="12" cy="12" r="9"></circle><path d="m15 9-2 6-6 2 2-6 6-2z"></path>',
      map: '<path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4z"></path><path d="M9 4v13"></path><path d="M15 6.5v13"></path>',
      // POI types, in the sheet's own 2px stroke language (user request
      // 2026-11-27: "we need stroke svgs and tint colors here too"). The
      // catalog in js/route-ui-helpers.mjs still carries an emoji per type for
      // the surfaces that print a glyph into text (GPX desc, PDF row); these
      // are what a READER sees in this list.
      landmark: '<path d="M3 21h18"></path><path d="M5 21V10h14v11"></path><path d="m4 10 8-6 8 6"></path><path d="M10 21v-5h4v5"></path>',
      water: '<path d="M12 3.5c3.2 3.6 5 6.4 5 8.9a5 5 0 0 1-10 0c0-2.5 1.8-5.3 5-8.9z"></path>',
      shelter: '<path d="m3.5 11 8.5-7 8.5 7"></path><path d="M6 10.5V20h12v-9.5"></path><path d="M10 20v-5h4v5"></path>',
      food: '<path d="M6.5 3v6.5a2.5 2.5 0 0 0 5 0V3"></path><path d="M9 3v18"></path><path d="M17 3c1.6 1.4 2.5 3.6 2.5 6.5H17"></path><path d="M17 3v18"></path>',
      summit: '<path d="M2.5 19.5h19"></path><path d="m9 19.5 4.5-10 5 10"></path><path d="m5 19.5 3-7 2 4.5"></path>',
      trailhead: '<path d="M4 16.5h9a3 3 0 0 1 3 3v.5H4v-3.5z"></path><path d="M7 16.5V9a3 3 0 0 1 3-3h1l2 3-2 2 2 2v3.5"></path><path d="M13 19.5h4"></path>',
      hazard: '<path d="M12 4.5 21 19.5H3L12 4.5z"></path><path d="M12 10v4"></path><path d="M12 17h.01"></path>',
      trash: '<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path>',
      clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
      pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path><circle cx="12" cy="11" r="2"></circle>',
      list: '<path d="M9 6h11"></path><path d="M9 12h11"></path><path d="M9 18h11"></path><path d="M4 6h.01"></path><path d="M4 12h.01"></path><path d="M4 18h.01"></path>',
      warning: '<path d="M12 4 3.5 19h17L12 4z"></path><path d="M12 9v4"></path><path d="M12 16.5h.01"></path>',
      bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"></path>',
      globe: '<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path>',
      inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"></path><path d="M5 7h14l3 5v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6l3-5z"></path>',
      upload: '<path d="M12 17V5"></path><path d="m7 10 5-5 5 5"></path><path d="M5 21h14"></path>',
      folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"></path>',
      broom: '<path d="M3 21h6"></path><path d="M6 21l6-10"></path><path d="m11 12 5 3 4-8-6 1-3 4z"></path>'
    };
    if (p[name]) return '<svg ' + b + '>' + p[name] + '</svg>';
    return fallback || '';
  }

  // The route's activity glyph is the app's ONE activity icon
  // (`js/activity-icons.mjs`, published as `globalThis.ActivityIcons`) — stroke
  // SVG + id normaliser, the same drawing the designer tile uses. The emoji
  // table and the '📍' fallback this used to keep are retired: a route row and
  // the tile that created it must not show two different glyphs.
  function _routeActivityGlyph(id) {
    var api = (typeof globalThis !== 'undefined') ? globalThis.ActivityIcons : null;
    if (api && typeof api.svg === 'function') return api.svg(id);
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) ? window.RouteUiHelpers : null;
    return (RU && RU.ACTIVITY_EMOJI && RU.ACTIVITY_EMOJI[id]) || '';
  }
  var ACTIVITY_LABELS = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.ACTIVITY_LABELS) || { hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking' };
  var TRANSPORT_EMOJI = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.TRANSPORT_EMOJI) || { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' };
  var TRANSPORT_LABELS = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.TRANSPORT_LABELS) || { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' };

  /* ═══════════════════════════════════════════════════════════════
     STATE
     ═══════════════════════════════════════════════════════════════ */
  var _slotEl = null;
  var _sidebarCollapsed = false;
  var _selectedRouteId = null;
  var _routeDetailsAvailable = false;
  var _searchQuery = '';
  var _sortOrder = 'recent';  // 'recent' | 'name' | 'distance'
  // The POI pane has its own order: the two lists hold different things, so a
  // route sort must not silently reorder the places. Default is the order the
  // pane has always drawn (alphabetical), so adding the control changes
  // nothing until the user presses a pill.
  var _poiSortOrder = 'name';  // 'recent' | 'name' | 'distance'
  // The places list searches and filters on its own state, beside its own sort
  // order: a query typed here must never narrow the routes list, and a route
  // distance filter must never hide a place.
  var _poiQuery = '';
  var _poiMaxDistKm = 0;
  var _filterActivity = '';   // '' = any | 'hiking' | 'cycling' | 'running' | 'walking'
  var _filterMaxDist = 0;     // 0 = any | max-distance cap in km
  var _filterToggleEl = null;   // current filter popover toggle (for doc listeners)
  var _filterPopoverEl = null;  // current filter popover element
  var _overflowBtnEl = null;    // current ⋯ trigger (for doc outside-click dismissal)
  var _overflowMenuEl = null;   // current ⋯ actions menu
  var _actionsMenuEl = null;    // single reusable floating route-actions menu
  var _actionsRouteId = null;   // route id for the open actions menu
  var _docPopoverHandlers = false; // document click/esc attached once
  var _importFlow = null;       // shared RouteImporter flow ({ stage, render(), close() })
  var _dragDepth = 0;           // dragenter/leave depth counter on the drop zone
  // Sidebar tabs (user request 2026-11-27: an extra tab that lists every saved
  // POI so the walker can manage them, modelled on the Map panel's Stops/POIs
  // tabs). 'routes' is the list this panel was built around; 'pois' is the
  // library, managed through PoiStore's own API — this panel never writes the
  // cache key itself.
  var _sidebarTab = 'routes';   // 'routes' | 'pois'
  var _poiRenameId = null;      // POI row whose name is open for editing

  /* Document-level popover dismissal (outside-click + Escape) — attached
     ONCE at module scope; the element refs are refreshed by bindEvents on
     every render, so no listener stacking across re-renders. */
  function _closePopovers() {
    _closeFilterOnly();
    _closeOverflowOnly();
  }
  function _closeFilterOnly() {
    if (_filterPopoverEl) _filterPopoverEl.classList.remove('open');
    if (_filterToggleEl) _filterToggleEl.setAttribute('aria-expanded', 'false');
  }
  function _closeOverflowOnly() {
    if (_overflowMenuEl) {
      _overflowMenuEl.classList.remove('open');
      _overflowMenuEl.style.position = '';
      _overflowMenuEl.style.top = '';
      _overflowMenuEl.style.left = '';
    }
    if (_overflowBtnEl) _overflowBtnEl.setAttribute('aria-expanded', 'false');
  }
  function _onDocClick(e) {
    if (_filterPopoverEl && !_filterPopoverEl.contains(e.target) && e.target !== _filterToggleEl) _closePopovers();
    if (_overflowMenuEl && !_overflowMenuEl.contains(e.target) && e.target !== _overflowBtnEl) _closePopovers();
  }
  function _onDocKey(e) { if (e.key === 'Escape') _closePopovers(); }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !_docPopoverHandlers) {
    document.addEventListener('click', _onDocClick);
    document.addEventListener('keydown', _onDocKey);
    _docPopoverHandlers = true;
  }

  /* Reusable floating "⋯" route-actions menu. A SINGLE element is created
     once and appended to <body> so it is never clipped by the panel's scroll
     containers, and is reused for every trigger (each course row + the
     detail panel) — the menu content is (re)built per open with the target
     route's id. */

  // ── Route actions delegated to the ESM module (js/route-actions.mjs) ──
  // Implementation now lives in a real ES module (single source of truth,
  // importable by any ESM consumer such as MapView). This classic inlined
  // script cannot `import`, so it forwards to the module via the transitional
  // window.createRouteActions factory. See docs/legacy-gas-runtime-findings.md (P4).
  var _routeActionsRef = null;
  function _getRouteActions() {
    if (_routeActionsRef) return _routeActionsRef;
    if (typeof window !== "undefined" && typeof window.createRouteActions === "function") {
      _routeActionsRef = window.createRouteActions({
        getSelectedRouteId: function () { return _selectedRouteId; },
        setSelectedRouteId: function (v) { _selectedRouteId = v; },
        rerender: _rerender,
        refreshSidebarBadge: _refreshSidebarBadge
      });
    }
    return _routeActionsRef;
  }
  function _openRouteActionsMenu(triggerEl, routeId) { var a = _getRouteActions(); if (a) a.openMenu(triggerEl, routeId); }

  // ── Activity picker (editable route badge) ──
  // A small floating menu, positioned next to the badge trigger, listing the
  // enabled built-in activities plus the saved custom activity. Picking one
  // persists through the shared route-actions store and re-renders.
  var _activityPickerEl = null;
  var _activityPickerTrigger = null;
  function _ensureActivityPicker() {
    if (_activityPickerEl || typeof document === 'undefined') return;
    var m = document.createElement('div');
    m.className = 'sr-actions-overflow-menu sr-floating sr-activity-picker';
    m.id = 'sr-activity-picker';
    m.setAttribute('role', 'radiogroup');
    m.style.display = 'none';
    m.addEventListener('keydown', function (e) { if (e.key === 'Escape') _closeActivityPicker(); });
    m.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-route-activity-opt]') : null;
      if (!btn) return;
      e.stopPropagation();
      e.preventDefault();
      var val = btn.getAttribute('data-route-activity-opt');
      var rid = _activityPickerTrigger ? _activityPickerTrigger.getAttribute('data-route-activity') : null;
      var aria = btn.getAttribute('aria-label');
      _closeActivityPicker();
      if (val && rid) {
        _changeRouteActivity(rid, val, { customName: aria && val === 'custom' ? aria : undefined });
        _refreshSidebarBadge();
      }
    });
    document.body.appendChild(m);
    _activityPickerEl = m;
    document.addEventListener('click', _closeActivityPickerIfOutside);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') _closeActivityPicker(); });
  }
  function _closeActivityPickerIfOutside(e) {
    if (_activityPickerEl && !_activityPickerEl.contains(e.target)) _closeActivityPicker();
  }
  function _closeActivityPicker() {
    if (_activityPickerEl) {
      _activityPickerEl.classList.remove('open');
      _activityPickerEl.style.display = 'none';
    }
    if (_activityPickerTrigger) _activityPickerTrigger.setAttribute('aria-expanded', 'false');
    _activityPickerTrigger = null;
  }
  function _openActivityPicker(triggerEl, routeId) {
    // Toggle: the badge handler stops propagation, so the document's
    // outside-click closer never sees this press — without this guard a second
    // press on the same badge only rebuilt the picker in place.
    if (_activityPickerEl && _activityPickerTrigger === triggerEl
      && _activityPickerEl.style.display !== 'none') {
      _closeActivityPicker();
      return;
    }
    var a = _getRouteActions();
    var route = a ? a.find(routeId) : null;
    _ensureActivityPicker();
    if (!_activityPickerEl) return;
    _activityPickerTrigger = triggerEl;
    var current = (route && route.activity) || 'hiking';
    var items = '';
    for (var ai = 0; ai < ACTIVITY_ORDER.length; ai++) {
      var k = ACTIVITY_ORDER[ai];
      var on = current === k;
      items += '<button type="button" class="sr-import-act-opt' + (on ? ' active' : '') + '" data-route-activity-opt="' + k + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" title="' + _esc(_actLabel(k)) + '">' +
        '<span class="sr-import-act-ico" aria-hidden="true">' + _routeActivityGlyph(k) + '</span>' +
        '<span class="sr-import-act-name">' + _esc(_actLabel(k)) + '</span>' +
        '</button>';
    }
    // The ONE owner (js/custom-activity.mjs) via its frozen bridge — an INLINED
    // include cannot `import` (PR-SEP-91). This read the legacy flat key, which
    // the writer no longer maintains, so the route importer's activity picker could
    // offer a custom activity the config panels had already renamed (D20).
    var customName = '';
    if (typeof window !== 'undefined' && window.CustomActivity
        && typeof window.CustomActivity.read === 'function') {
      var _customDef = window.CustomActivity.read();
      if (_customDef) customName = String(_customDef.name || '').trim();
    }
    if (customName) {
      var cactive = current === 'custom';
      items += '<button type="button" class="sr-import-act-opt"' + (cactive ? ' active' : '') + ' data-route-activity-opt="custom" role="radio" aria-checked="' + (cactive ? 'true' : 'false') + '" title="' + _esc(customName) + '" aria-label="' + _esc(customName) + '">' +
        '<span class="sr-import-act-ico" aria-hidden="true">✏️</span>' +
        '<span class="sr-import-act-name">' + _esc(customName) + '</span>' +
        '</button>';
    }
    _activityPickerEl.innerHTML =
      '<div class="sr-import-act-lbl" data-i18n="panel.savedRoutes.changeActivity">' + _esc(_t('panel.savedRoutes.changeActivity', 'Change activity')) + '</div>' +
      '<div class="sr-import-act-opts" role="radiogroup" aria-label="' + _esc(_t('panel.savedRoutes.changeActivity', 'Change activity')) + '">' + items + '</div>';
    _activityPickerEl.style.display = 'flex';
    _activityPickerEl.style.flexDirection = 'column';
    var r = triggerEl.getBoundingClientRect();
    var pw = _activityPickerEl.offsetWidth;
    var ph = _activityPickerEl.offsetHeight;
    var left = r.left;
    var top = r.bottom + 6;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
    if (left + pw > window.innerWidth - 8) left = window.innerWidth - pw - 8;
    if (left < 8) left = 8;
    _activityPickerEl.style.position = 'fixed';
    _activityPickerEl.style.top = top + 'px';
    _activityPickerEl.style.left = left + 'px';
    _activityPickerEl.classList.add('open');
    triggerEl.setAttribute('aria-expanded', 'true');
  }
  function _findRoute(id) { var a = _getRouteActions(); return a ? a.find(id) : null; }
  function _renameRoute(id, name) { var a = _getRouteActions(); return a ? a.rename(id, name) : false; }
  function _editRoute(id) { var a = _getRouteActions(); if (a) a.edit(id); }
  // The route's primary CTA LOOKS at the route; editing is the ⋯ menu's own
  // "Edit Route" entry, so a viewer mount can never arm the waypoint tools
  // (user report 2026-11-27).
  function _viewRoute(id) { var a = _getRouteActions(); if (a && a.view) a.view(id); else _editRoute(id); }
  function _duplicateRoute(id) { var a = _getRouteActions(); if (a) a.duplicate(id); }
  function _exportGpx(id) { var a = _getRouteActions(); if (a) a.exportGpx(id); }
  function _exportRoutePdf(id) { var a = _getRouteActions(); if (a) a.exportPdf(id); }
  function _useInTrip(id) { var a = _getRouteActions(); if (a) a.useInTrip(id); }
  function _deleteRoute(id) { var a = _getRouteActions(); if (a) a.remove(id); }
  function _changeRouteActivity(id, value, opts) { var a = _getRouteActions(); return a ? a.setActivity(id, value, opts) : false; }

  // Shared offline-map action (window.OfflineMapAction) bound to the detail
  // view's Download-map CTA; dropped on unmount.
  var _detailCacheAction = null;
  var _drawMode = false;      // true when drawing a new route on an inline map
  var _drawWaypoints = [];     // [{ lat, lon, name }] — temporary waypoints being drawn
  var _drawMapInit = false;    // track whether Leaflet was initialized for draw mode
  var _drawInitTimer = null;
  var _previewMapInit = false; // track whether Leaflet was initialized for route preview map
  var _previewMapTimer = null;
  // Handle for the shared Details strip mounted on the route preview
  // (js/route-details.mjs); destroyed on every re-render + on unmount.
  var _detailsHandle = null;
  var _view = 'condensed';    // 'condensed' (recent-routes list) | 'full' (sidebar + map editor)
  var _sheetObserver = null;  // MutationObserver on .rail-sheet-wrapper.fullscreen
  var _viewObserverTimer = null;

  /* ═══════════════════════════════════════════════════════════════
     DATA LAYER
     ═══════════════════════════════════════════════════════════════ */
  function _loadRoutes() {
    // Canonical store is the FLAT key: every surface (this panel, the widgets,
    // MapPanel, Trip Designer) reads/writes td_saved_routes directly, so the
    // list you see IS the flat array. Read it first and prefer it whenever it
    // holds data so a stale EMPTY namespaced copy can never shadow real routes
    // (which made delete appear to "persist but still show" / edits report
    // "route unavailable" — the action operated on a different copy than this
    // panel rendered). Fall back to the namespaced adapter only as a migration
    // courtesy for routes stranded there by the old migrate-retire writes.
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
      var stored = (typeof window !== 'undefined' && window.TripDialedStorage
        && typeof window.TripDialedStorage.get === 'function')
        ? window.TripDialedStorage.get(STORAGE_KEY, []) : [];
      if (Array.isArray(stored) && stored.length) return stored;
    } catch (_) {}
    return [];
  }

  // ── Offline map cache (offline-map proposal) ──────────────────────────
  // Download / "💾 Cached" is the SHARED OfflineMapAction controller (one
  // offline-map flow for the whole app); this panel supplies only the route,
  // the persisted tile window, the download-marker gate and the record
  // metadata. Persist the cache metadata on the route record (a HINT — the
  // badge and every state read derive from the real SW cache through the
  // shared reader, OfflineMapAction.hydrateBadges, §0.5).
  function _persistRouteCacheInfo(id, info) {
    var routes = _loadRoutes();
    for (var i = 0; i < routes.length; i++) {
      if (String(routes[i].id == null ? '' : routes[i].id) === String(id == null ? '' : id)) {
        routes[i].mapCachedAt = info.at || Date.now();
        routes[i].mapCacheZoomMin = info.zoomMin || 12;
        routes[i].mapCacheZoomMax = info.zoomMax || 16;
        routes[i].mapCacheTileId = info.tileId || 'osm';
        break;
      }
    }
    _saveRoutes(routes);
  }

  // Populate every visible [data-cache-route] badge (💾 cached / ⚠️ partial /
  // hidden missing) through the SHARED coverage reader — the one read path the
  // trip designer's badges use too, so "cached" means the same thing and the
  // same route is read once however many lists render it. The detail view's
  // Download-map CTA is NOT painted here — the shared OfflineMapAction
  // controller owns it (see _cacheActionForDetail). Async + idempotent.
  function _refreshCacheBadges(slotEl) {
    if (!slotEl || typeof window === 'undefined' || !window.OfflineMapAction
      || typeof window.OfflineMapAction.hydrateBadges !== 'function') return;
    var byId = {};
    var routes = _loadRoutes();
    for (var i = 0; i < routes.length; i++) {
      if (routes[i] && routes[i].id != null) byId[String(routes[i].id)] = routes[i];
    }
    // Mirror the resolved badge state onto the inline status dots beside the
    // overflow button (`[data-route-status]`).
    //
    // This block used to sit AFTER a bare `return hydrateBadges({...})`, which
    // made every line of it unreachable — the dots were never updated, so a
    // route with a real offline copy still read as uncached in the list. It
    // cannot simply move above the call either: `hydrateBadges` paints the
    // badges ASYNCHRONOUSLY (one shared `isRouteCached` read per route, settled
    // through Promise.all) and this block READS that painted state
    // (`badgeEl.hidden` / `.cached` / `.partial`), so a synchronous run would
    // read the PREVIOUS render's badges. It runs when the promise settles, on
    // BOTH outcomes — a failed read resets the badges, and the dots must
    // follow that rather than keep claiming a cached copy.
    //
    // This is the same seam and the same ordering as the trip designer's
    // tdRefreshRouteCacheBadges (js/views/trip-designer/map.mjs), which had the
    // identical defect.
    var syncStatusDots = function () {
      var statusEls = slotEl.querySelectorAll('[data-route-status]');
      for (var j = 0; j < statusEls.length; j++) {
        var el = statusEls[j];
        var rid = el.getAttribute('data-route-status');
        var rt = byId[String(rid)] || null;
        var cached = !!(rt && rt.mapCachedAt);
        el.setAttribute('data-cached', cached ? 'true' : 'false');
        var badgeEl = slotEl.querySelector('.sr-cache-badge[data-cache-route="' + rid + '"]');
        var isCached = badgeEl && !badgeEl.hidden && badgeEl.classList.contains('cached');
        var isPartial = badgeEl && !badgeEl.hidden && badgeEl.classList.contains('partial');
        var cacheItem = el.querySelector('.sr-route-status-item.is-cache');
        var partialItem = el.querySelector('.sr-route-status-item.is-partial');
        if (cacheItem) cacheItem.hidden = !isCached;
        if (partialItem) partialItem.hidden = !isPartial;
      }
    };
    var painted = window.OfflineMapAction.hydrateBadges({
      root: slotEl,
      selector: '[data-cache-route]',
      attr: 'data-cache-route',
      baseClass: 'sr-cache-badge',
      resolveRoute: function (id) { return byId[String(id == null ? '' : id)] || null; },
      // Check against the SAME tile/zoom the download used (persisted on the
      // route record) — detection must match what was actually warmed. A
      // non-OSM tile or custom zoom range would otherwise always report
      // 'missing' on reopen (user report: map not detected after download).
      optsFor: function (route) {
        return {
          tileId: (route && route.mapCacheTileId) || 'osm',
          minZoom: (route && route.mapCacheZoomMin) || 12,
          maxZoom: (route && route.mapCacheZoomMax) || 16
        };
      },
      // No download marker → this route was never warmed for offline use.
      // Tiles cached by ordinary map browsing must not masquerade as coverage
      // for it (user report: premature "Partial offline coverage").
      hasDownloadMarker: function (route) { return !!(route && route.mapCachedAt); },
      t: _t,
      keys: {
        available: 'panel.savedRoutes.cacheAvailable',
        partial: 'panel.savedRoutes.cachePartial'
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
  }

  // The detail view's Download-map CTA — the SHARED offline-map flow
  // (window.OfflineMapAction): warm the route's bbox into the real SW tile
  // cache, read that cache back, and toggle "Download map" ⇄ "💾 Cached"
  // (click → delete behind the shared confirmation). One controller per
  // mount; attach() rebinds when the detail view re-renders its button.
  function _cacheActionForDetail(slotEl) {
    if (typeof window === 'undefined' || !window.OfflineMapAction
      || typeof window.OfflineMapAction.attach !== 'function') return null;
    if (_detailCacheAction) return _detailCacheAction;
    // Hidden by UI request; skip binding when the CTA is absent.
    if (!slotEl.querySelector('#sr-cache-btn')) return null;
    _detailCacheAction = window.OfflineMapAction.attach({
      getButton: function () { return slotEl.querySelector('#sr-cache-btn'); },
      label: '[data-cache-label]',
      progress: '[data-cache-progress]',
      hint: '[data-cache-hint]',
      activeClass: 'sr-cache-btn--cached',
      getTarget: function () {
        var btn = slotEl.querySelector('#sr-cache-btn');
        var id = btn && btn.getAttribute('data-route-id');
        return id ? _findRoute(id) : null;
      },
      // Check against the SAME tile/zoom the download used (persisted on the
      // route record) — detection must match what was actually warmed. A
      // non-OSM tile or custom zoom range would otherwise always report
      // 'missing' on reopen (user report: map not detected after download).
      optsFor: function (route) {
        return {
          tileId: (route && route.mapCacheTileId) || 'osm',
          minZoom: (route && route.mapCacheZoomMin) || 12,
          maxZoom: (route && route.mapCacheZoomMax) || 16,
          maxTiles: 2000
        };
      },
      // The SW tile cache is shared with ordinary browsing, so coverage alone
      // reported "Partial offline coverage" for a route nobody warmed (user
      // report). Only a route the user ACTUALLY downloaded (persisted
      // `mapCachedAt` marker) may claim an offline copy.
      hasDownloadMarker: function (route) { return !!(route && route.mapCachedAt); },
      // Keep the CTA visible without the cache seam (its click explains the
      // device can't do offline maps) instead of yanking it from the actions.
      hideWhenUnavailable: false,
      onSettled: function (route, outcome) {
        // Only a download that REALLY stored tiles records the marker, so the
        // badge/CTA can never claim an offline copy the tile store lacks.
        if (outcome && outcome.kind === 'download' && outcome.ok && route && outcome.opts) {
          _persistRouteCacheInfo(route.id, {
            tileId: outcome.opts.tileId,
            zoomMin: outcome.opts.minZoom,
            zoomMax: outcome.opts.maxZoom,
            at: Date.now()
          });
        }
        _refreshCacheBadges(slotEl);
      },
      onStateChange: function (route, state) {
        // The recorded download is gone from the tile store — forget it so the
        // state stops claiming an offline copy.
        if (route && route.mapCachedAt && state === 'missing') _clearRouteCacheInfo(route.id);
      },
      t: _t,
      toast: _toast
    });
    return _detailCacheAction;
  }

  // Detail cache state: the shared CTA first (it owns the button label/title),
  // then the list badges. Idempotent — safe to call after every render.
  function _refreshCacheState(slotEl) {
    var action = _cacheActionForDetail(slotEl);
    if (action) action.refresh();
    _refreshCacheBadges(slotEl);
  }

  // Remove the persisted cache hint from the route record (the real SW cache
  // deletion is handled by clearRouteCache; this just drops the metadata so
  // the badge/button revert to truth).
  function _clearRouteCacheInfo(id) {
    var routes = _loadRoutes();
    for (var i = 0; i < routes.length; i++) {
      if (String(routes[i].id == null ? '' : routes[i].id) === String(id == null ? '' : id)) {
        delete routes[i].mapCachedAt;
        delete routes[i].mapCacheZoomMin;
        delete routes[i].mapCacheZoomMax;
        delete routes[i].mapCacheTileId;
        break;
      }
    }
    _saveRoutes(routes);
  }

  function _saveRoutes(routes) {
    // Write the canonical FLAT key (what this panel + every widget renders)
    // and mirror into the namespaced adapter WITHOUT retiring the flat key.
    // Keeping both copies authoritative equalises the read/write surface so a
    // stale split never reappears. (The old migrate-retire write deleted the
    // flat key while consumers still read it — routes "vanished" or lingered
    // as copies the renderer didn't reflect.)
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(routes));
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage
          && typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(STORAGE_KEY, routes);
      }
    } catch (_) {}
    // Notify dashboard widgets (SavedRoutesWidget) that the route store
    // changed so they re-render without a full reload. The widget subscribes
    // to ('saved-routes', 'data:updated') in its mount; without this emit,
    // saving a new route (draw mode, MapPanel saveRoute, duplicate, delete)
    // leaves the dashboard widget stale until the next full mount.
    try {
      if (typeof window !== 'undefined' && window.PluginEventBus
          && typeof window.PluginEventBus.emit === 'function') {
        window.PluginEventBus.emit('saved-routes', 'data:updated', { routes: routes || [] });
      }
    } catch (_) {}
    // Account sync (js/saved-routes-sync.mjs) listens for this and uploads the
    // routes whose payload changed. A DOM event keeps the classic panel and
    // the ESM sync module decoupled — no new window global, no import edge.
    try {
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function'
          && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('saved-routes:save-requested', {
          detail: { routes: routes || [] },
        }));
      }
    } catch (_) { /* sync is progressive */ }
  }

  function _loadSidebarState() {
    try {
      return window.localStorage.getItem(SIDEBAR_KEY) === 'true';
    } catch (_) { return false; }
  }

  function _saveSidebarState(collapsed) {
    try {
      window.localStorage.setItem(SIDEBAR_KEY, String(collapsed));
    } catch (_) {}
  }

  /** Best-effort removal of the retired detail-collapse preference (see
   *  RETIRED_DETAIL_KEY). Never throws: a storage-denied context just keeps an
   *  unread value, which is exactly what it was before this ran. */
  function _dropRetiredDetailState() {
    try { window.localStorage.removeItem(RETIRED_DETAIL_KEY); } catch (_) {}
  }

  // The preview Details strip's disclosure (js/route-details.mjs). The strip
  // owns the toggling and reports the USER's change through `onToggle`, so this
  // panel only remembers it — no second header handler competing with it.
  function _loadDetailsState() {
    try {
      var raw = window.localStorage.getItem(DETAILS_KEY);
      // Map-panel parity: the strip starts COLLAPSED (a slim bar under the
      // map), so a preview stays a preview until the user asks for the cells.
      return raw == null ? true : raw === 'true';
    } catch (_) { return true; }
  }

  function _saveDetailsState(collapsed) {
    try {
      window.localStorage.setItem(DETAILS_KEY, String(collapsed));
    } catch (_) {}
  }

  // ── Route Details modal (user request) ────────────────────────────────────
  // The stats-row "Route details" control opens the CALCULATED route's
  // turn-by-turn steps in the SHARED modal (window.globalShowSharedModal) — not
  // an in-panel page: the step list is a long read-only detail surface, and the
  // shared modal already owns the chrome every dialog in the app reuses (focus
  // trap + restoration of the trigger, Escape, backdrop, stacking, fullscreen
  // toggle) so this panel must not grow a second implementation of it. The modal
  // body is built at CLICK time from the route the panel currently has selected,
  // so it always shows what the user is looking at; the control itself is hidden
  // unless the selected route really carries steps (`_routeDetailsAvailable`).

  /** The route's turn-by-turn steps, flattened across segments (the router
   *  returns one `steps` array per segment). Empty when it was never
   *  calculated — which is the detail-less case the control hides for. The
   *  flattening rule lives in the shared seam (RouteUiHelpers.routeSteps) now,
   *  beside the ONE step-list renderer this panel and the Trip Route full
   *  panel both insert, so the same route reads identically in both. */
  function _routeSteps(route) {
    var RH = _ruHelpers();
    if (RH && typeof RH.routeSteps === 'function') {
      try { return RH.routeSteps(route) || []; } catch (_) { /* fall through */ }
    }
    return [];
  }

  function _applyRouteDetailsView() {
    if (!_slotEl) return;
    var link = _slotEl.querySelector('#sr-route-details-link');
    if (link) link.hidden = !_routeDetailsAvailable;
  }

  /** Point the control at the selected route (or at none, which hides it). */
  function _syncRouteDetailsLink(route) {
    _routeDetailsAvailable = _routeSteps(route).length > 0;
    _applyRouteDetailsView();
  }

  /** The modal body: the route's own summary line, then the step list. The
   *  step list itself is the SHARED renderer (RouteUiHelpers.routeStepsHtml)
   *  under this panel's `sr-step-*` classes — every instruction is escaped
   *  there, at the one output boundary, instead of per-surface. */
  function _routeDetailsModalBody(route) {
    var steps = _routeSteps(route);
    var wps = (route && route.waypoints) || [];
    var dist = (route && route.distance != null) ? _fmtRouteDist(route.distance) : '--';
    var dur = _fmtDuration(route && route.duration);
    // No local fallback list: the modal only opens when `_routeSteps` found
    // steps, and that lookup IS the shared seam — so a boot without it renders
    // no steps and hides the control instead of a second markup copy.
    var RH = _ruHelpers();
    var list = (RH && typeof RH.routeStepsHtml === 'function')
      ? RH.routeStepsHtml(route, { prefix: 'sr-step' })
      : '';
    var h = '<div class="sr-route-modal">'
      + '<div class="sr-route-modal-summary">'
      + '<span class="sr-route-modal-stat"><span aria-hidden="true">📏</span> ' + _esc(dist) + '</span>'
      + '<span class="sr-route-modal-stat"><span aria-hidden="true">' + _srSvg('clock','⏱️') + '</span> ' + _esc(dur) + '</span>'
      + '<span class="sr-route-modal-stat"><span aria-hidden="true">' + _srSvg('pin','📍') + '</span> '
      + wps.length + ' ' + _esc(_t('panel.savedRoutes.stops', 'stops')) + '</span>'
      + '<span class="sr-route-modal-stat"><span aria-hidden="true">' + _srSvg('list','📋') + '</span> '
      + steps.length + ' ' + _esc(_t('panel.map.stepsUnit', 'steps')) + '</span>'
      + '</div>'
      + list
      + '</div>';
    return h;
  }

  /** The directions modal's footer: its ONE action is the export. The step list
   *  is what a user prints and carries on the trail, so the export lives on the
   *  surface that shows it rather than only in the route's ⋯ menu. */
  function _routeDetailsModalFooter() {
    var aria = _t('panel.savedRoutes.exportDirectionsPdf', 'Export these directions as a PDF');
    return '<button type="button" class="sr-modal-export" data-action="export-route-pdf"'
      + ' aria-label="' + _esc(aria) + '" title="' + _esc(aria) + '">'
      + '<span aria-hidden="true">' + _srSvg('download', '📄') + '</span>'
      + _esc(_t('panel.savedRoutes.exportPdf', 'Export PDF'))
      + '</button>';
  }

  /** Bind the footer's export control. The shared modal is re-created on every
   *  open and its listeners die with the overlay, so there is no handle to
   *  release on close. The export itself is the ONE route PDF flow
   *  (js/route-actions.mjs): it already prints the turn-by-turn steps from the
   *  shared step reader, so this adds a door, not a second renderer. */
  function _wireRouteDetailsModalExport(overlay, route) {
    if (!overlay || typeof overlay.addEventListener !== 'function') return;
    overlay.addEventListener('click', function (ev) {
      var target = ev.target;
      var btn = target && typeof target.closest === 'function'
        ? target.closest('[data-action="export-route-pdf"]') : null;
      if (!btn) return;
      ev.preventDefault();
      if (route && route.id) { _exportRoutePdf(route.id); return; }
      // An unsaved draft has no library id to resolve; the same implementation
      // takes the route OBJECT for exactly this case.
      var actions = _getRouteActions();
      if (actions && typeof actions.exportPdfObject === 'function') actions.exportPdfObject(route);
    });
  }

  /** Open the shared modal for the selected route's steps. Returns false when
   *  there is nothing to show or no modal seam (a partial boot renders the
   *  panel without the shell), so a caller can report instead of dead-ending. */
  function _openRouteDetailsModal() {
    var route = _findRoute(_selectedRouteId);
    if (!route || !_routeDetailsAvailable) return false;
    if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.savedRoutes.routeDetailsUnavailable',
          'Route details are not available right now'), 'warn');
      }
      return false;
    }
    var overlay = null;
    try {
      overlay = window.globalShowSharedModal({
        id: 'sr-route-details-modal',
        icon: '📋',
        // The route's own name is the title, so the modal says WHICH route is
        // being read (the panel behind it may be listing several).
        title: route.name && String(route.name) !== AUTO_ROUTE_NAME ? String(route.name) : _t('panel.savedRoutes.routeDetails', 'Directions'),
        fullscreen: true,
        localMount: true,
        bodyHtml: _routeDetailsModalBody(route),
        footerHtml: _routeDetailsModalFooter(),
      });
    } catch (_) { return false; }
    _wireRouteDetailsModalExport(overlay, route);
    return true;
  }

  /** Refresh the sidebar rail badge counter for saved routes. */
  function _refreshSidebarBadge() {
    // Phase 1 (reactive badge system): announce on the app event bus —
    // the rail subscribes to saved-routes:changed and re-syncs its badge.
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
        typeof window.globalAppEventBus.emit === 'function') {
      try {
        var routes = _loadRoutes();
        window.globalAppEventBus.emit('saved-routes:changed', { tabId: 'saved-routes', count: routes.length });
      } catch (_) {}
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     HTML BUILDERS
     ═══════════════════════════════════════════════════════════════ */

  // ── Header ──
  // When mounted inside the inspector's rail sheet, the sheet head already
  // carries the title ("Routes") + New Route action — see _syncSheetHead.
  // The in-body .sr-header is then skipped to save a header row and avoid
  // duplicated text (user request). Standalone mounts (no sheet head) keep
  // the in-body header as a fallback.
  function _buildHeader(routes) {
    if (_hasSheetHead()) return '';
    var total = routes ? routes.length : 0;
    return '<div class="sr-header">' +
      '<h2><span aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span> ' + _t('panel.savedRoutes.title', 'Routes') +
      '<span class="subtitle">' + _esc(_count(_t, total,
        'panel.savedRoutes.routeCount', 'panel.savedRoutes.routeCountOne')) + '</span>' +
      '</h2>' +
      '</div>';
  }

  // True when this panel is mounted inside the inspector rail sheet (has a
  // .rail-sheet-head to integrate with). The sheet body is the mount target,
  // so we look up from it.
  function _hasSheetHead() {
    if (!_slotEl || typeof _slotEl.closest !== 'function') return false;
    var panel = _slotEl.closest('.rail-sheet-panel');
    return !!(panel && panel.querySelector('.rail-sheet-head'));
  }

  // Populate the inspector sheet head with the panel's title only. The
  // route count is intentionally NOT set on the head subtitle — the live
  // count already appears in the condensed widget preview / panel summary,
  // so a "N routes" sub here duplicated it (user request). The sub span is
  // cleared + hidden to avoid a stale count from a previously-open panel.
  function _syncSheetHead(routes) {
    if (!_hasSheetHead() || !_slotEl) return;
    var panel = _slotEl.closest('.rail-sheet-panel');
    var head = panel.querySelector('.rail-sheet-head');
    if (!head) return;
    var textEl = head.querySelector('.sheet-title-text');
    var subEl = head.querySelector('.sheet-title-sub');
    if (textEl) textEl.textContent = _t('panel.savedRoutes.title', 'Routes');
    if (subEl) {
      subEl.textContent = '';
      subEl.setAttribute('hidden', '');
    }
  }

  // ── Empty state ──
  // Double as a drop target: the user can drag-and-drop a .gpx/.xml file
  // directly onto the empty state to import it (user request). The dashed
  // outline + prompt highlight when a file hovers; the whole block is
  // keyboard/tap reachable through the Create + Import buttons.
  function _buildEmptyState() {
    return '<div class="sr-empty" id="sr-drop-zone" data-sr-drop-zone="1">' +
      '<div class="sr-empty-content">' +
      '<div class="sr-empty-icons">' +
      '<span class="sr-empty-icon-side" aria-hidden="true">' + _srSvg('globe','🌍') + '</span>' +
      '<span class="sr-empty-icon-main" aria-hidden="true">' + _srSvg('inbox','📭') + '</span>' +
      '<span class="sr-empty-icon-side" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span>' +
      '</div>' +
      '<div class="sr-empty-title">' + _t('panel.savedRoutes.empty', 'No routes yet') + '</div>' +
      '<div class="sr-empty-desc">' + _t('panel.savedRoutes.emptyDesc', 'Routes you create in the Trip Designer or save from the Map panel will appear here. Start planning your next adventure!') + '</div>' +
      '<div class="sr-empty-drop-hint">' +
      '<span class="sr-empty-drop-hint-ico" aria-hidden="true">' + _srSvg('upload','📥') + '</span>' +
      '<span class="sr-empty-drop-hint-txt" data-i18n="panel.savedRoutes.dropHint">Or drop a .gpx / .kml / .kmz file here to import it</span>' +
      '</div>' +
      '<div class="sr-empty-actions">' +
      '<button type="button" class="ul-cta ul-cta--solid sr-empty-cta" id="sr-empty-create">' +
      '＋ ' + _t('panel.savedRoutes.createFirst', 'Create First Route') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--ghost sr-empty-cta sr-empty-import" id="sr-empty-import"><span aria-hidden="true">' + _srSvg('upload','📥') + '</span> ' +
      _t('panel.savedRoutes.importFile', 'Import from file') + '</button>' +
      '</div>' +
      '</div></div>';
  }

  // ── No-results state ──
  function _buildNoResults() {
    return '<div class="sr-no-results">' +
      '<div class="sr-no-results-content">' +
      '<div class="sr-no-results-ico" aria-hidden="true">🔍</div>' +
      '<div class="sr-no-results-title">' + _t('panel.savedRoutes.noResults', 'No routes found') + '</div>' +
      '<div class="sr-no-results-desc">' + _t('panel.savedRoutes.noResultsDesc', 'Try a different search term or adjust the filters.') + '</div>' +
      '<button type="button" class="ul-cta ul-cta--ghost ul-cta--sm sr-no-results-clear" id="sr-no-results-clear"><span aria-hidden="true">' + _srSvg('broom','🧹') + '</span> ' +
      _t('panel.savedRoutes.clearSearch', 'Clear search') + '</button>' +
      '</div></div>';
  }

  // ── Intensity pill — ⚡ graded easy / moderate / strenuous ──
  // The stored field is still `route.difficulty` (a level 1-3; renaming a
  // persisted key is a migration, not a copy change), but the metric the UI
  // shows is INTENSITY — the row label and the pill's tooltip say so. The
  // tooltip is per-level and dictionary-driven: it is a full phrase in each
  // language ("Easy intensity" / "Intensidad suave"), so it cannot be glued
  // together from a translated label plus a suffix, whose word order differs.
  // Defaults are activity-aware (unified activities): hiking/cycling → moderate
  // (2), running → strenuous (3), walking/unknown → easy (1).
  function _defaultDifficulty(activity) {
    var a = String(activity || '').toLowerCase();
    if (a === 'hiking' || a === 'hike' || a === 'cycling' || a === 'cycle') return 2;
    if (a === 'running' || a === 'run') return 3;
    return 1;
  }

  function _buildIntensity(difficulty, activity) {
    var level = Math.min(3, Math.max(1, parseInt(difficulty, 10) || _defaultDifficulty(activity)));
    var key = level >= 3 ? 'strenuous' : (level === 2 ? 'moderate' : 'easy');
    var label = _t('panel.savedRoutes.intensity.' + key,
      key === 'strenuous' ? 'Strenuous' : (key === 'moderate' ? 'Moderate' : 'Easy'));
    var title = _t('panel.savedRoutes.intensityTitle.' + key,
      label + ' intensity');
    return '<span class="sr-intensity ' + key + '" title="' + _esc(title) + '">' +
      '<span class="sr-intensity-ico" aria-hidden="true">⚡</span> ' + label + '</span>';
  }

  // ── Sparkline bars — real elevation only ──
  function _extractElevationPoints(route) {
    // Shared extraction (js/elevation-profile.mjs) — never fabricate.
    if (typeof window !== 'undefined' && window.ElevationProfile
        && typeof window.ElevationProfile.extractPoints === 'function') {
      return window.ElevationProfile.extractPoints(route);
    }
    return [];
  }

  function _buildSparkline(route) {
    // Honest profile (user request): bars are sampled from the route's real
    // elevation points — never fabricated from a seed. Omitted entirely when
    // the route carries no per-point elevation (same rule as the elevation
    // chart, which only renders when every point has real z-values).
    var pts = _extractElevationPoints(route);
    if (!pts || pts.length < 2) return '';
    // Shared sampling (js/elevation-profile.mjs) — same bar math the
    // TripDesignerView route picker uses; only the CSS classes are local.
    var sampled = (typeof window !== 'undefined' && window.ElevationProfile
      && typeof window.ElevationProfile.sampleBars === 'function')
      ? window.ElevationProfile.sampleBars(pts, 10) : [];
    if (!sampled.length) return '';
    var h = '<div class="sr-spark">';
    for (var b = 0; b < sampled.length; b++) {
      h += '<span class="sr-spark-bar" style="height:' + (3 + Math.round(sampled[b].norm * 11)) + 'px"></span>';
    }
    h += '</div>';
    return h;
  }

  // ── Mini route-shape preview — real coordinates only ──
  // Small polyline thumbnail for each course row. Points come from the
  // route's REAL geometry: the saved ORS polyline (routeFeature GeoJSON
  // [lon, lat] coordinates) when present, otherwise the waypoints. Both
  // are real data — never fabricated. Returns '' when fewer than 2 valid
  // points exist, so rows without coordinates just skip the preview.
  function _routePreviewPoints(route) {
    var out = [];
    if (!route) return out;
    // Saved ORS geometry wins (denser polyline). GeoJSON positions are
    // [lon, lat] (optionally [lon, lat, elev]) — same shape the map
    // preview's routeCoordsToLatLngs consumes.
    var feat = route.routeFeature;
    var coords = (feat && feat.geometry && Array.isArray(feat.geometry.coordinates))
      ? feat.geometry.coordinates : null;
    if (coords && coords.length >= 2) {
      for (var i = 0; i < coords.length; i++) {
        var c = coords[i];
        if (!Array.isArray(c) || c.length < 2) continue;
        var lon = Number(c[0]);
        var lat = Number(c[1]);
        if (!isFinite(lon) || !isFinite(lat)) continue;
        out.push({ x: lon, y: lat });
      }
      if (out.length >= 2) return out;
      out = [];
    }
    // Fallback: waypoints [{ lat, lon, name }]
    var wps = route.waypoints || [];
    for (var w = 0; w < wps.length; w++) {
      var wp = wps[w];
      if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
      out.push({ x: wp.lon, y: wp.lat });
    }
    return out;
  }

  function _buildRoutePreview(route) {
    var pts = _routePreviewPoints(route);
    if (pts.length < 2) return '';
    var W = 100, H = 40, pad = 5;
    // Shared projection (RouteUiHelpers.projectRouteSvg) — the same bounds
    // math the Trip Map Preview card, the AT Route Map card and the PDF export
    // draw with, so one route renders one shape across the surfaces. The
    // SVG's own preserveAspectRatio="xMidYMid meet" keeps the thumbnail's
    // drawn shape honest (no axis stretch at display time).
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    var proj = (RU && typeof RU.projectRouteSvg === 'function')
      ? RU.projectRouteSvg(pts.map(function (p) { return { lat: p.y, lon: p.x }; }),
          { width: W, height: H, pad: pad, aspect: 'stretch' })
      : null;
    if (!proj || proj.empty) return '';
    var sx = proj.start.x, sy = proj.start.y, ex = proj.end.x, ey = proj.end.y;
    // Decorative (aria-hidden): the row's name/meta carry the real info.
    // Start/end dots mirror the map preview colours (green start, amber end).
    return '<div class="sr-route-preview">' +
      '<svg class="sr-route-preview-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
      '<path d="' + proj.pathD + '" fill="none" stroke="var(--accent, #06b6d4)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>' +
      '<circle cx="' + sx.toFixed(1) + '" cy="' + sy.toFixed(1) + '" r="3" fill="var(--success, #10b981)" stroke="var(--sr-mapBg, #0b0c10)" stroke-width="1"/>' +
      '<circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="3" fill="var(--sr-dest, #e67e22)" stroke="var(--sr-mapBg, #0b0c10)" stroke-width="1"/>' +
      '</svg></div>';
  }

  // Resolve a route's activity to display (icon + label). Custom activities
  // (activity:'custom' + customActivityName) read their saved name so an
  // imported custom route reads correctly everywhere in the panel.
  function _activityDisplay(route) {
    var act = (route && route.activity) || 'hiking';
    if (act === 'custom') {
      var cn = (route && route.customActivityName && String(route.customActivityName).trim())
        ? String(route.customActivityName).trim() : 'Custom';
      return { act: 'custom', icon: _routeActivityGlyph('custom'), label: cn };
    }
    return { act: act, icon: _routeActivityGlyph(act), label: _actLabel(act) };
  }

  // ── Course item ──
  function _buildCourseItem(route, isSelected) {
    var actDisp = _activityDisplay(route);
    var act = actDisp.act;
    var ico = actDisp.icon;
    var dist = route.distance != null ? _fmtRouteDist(route.distance) : '-- km';
    var dur = _fmtDuration(route.duration);
    var relTime = _relativeTime(route.createdAt || 0);
    var diff = route.difficulty != null ? route.difficulty : 1;

    var cls = 'sr-course-item ' + act;
    if (isSelected) cls += ' selected';

    // "Route calculated" means measured/computed stats, not an estimate/placeholder.
    // Hide the badge when the route carries no meaningful computed stats yet
    // (e.g. a bare start/end draft saved without routing results).
    var _hasMeaningfulStats = (typeof route.distance === 'number' && isFinite(route.distance) && route.distance > 0)
      || (typeof route.duration === 'number' && isFinite(route.duration) && route.duration > 0)
      || (typeof route.ascent === 'number' && isFinite(route.ascent) && Math.abs(route.ascent) > 0)
      || (typeof route.gpx === 'string' && route.gpx.length > 0);
    var isCalc = !_routeStatsAreEstimated(route) && _hasMeaningfulStats;

    return '<div class="' + cls + '" data-route-id="' + _esc(route.id) + '">' +
      '<div class="sr-course-header">' +
      '<span class="sr-course-icon" aria-hidden="true">' + ico + '</span>' +
      '<div class="sr-course-name">' + _esc(_routeName(route)) + '</div>' +
      '<span class="sr-route-status" data-route-status="' + _esc(route.id) + '"' +
        ' data-calculated="' + (isCalc ? 'true' : 'false') + '"' +
        ' data-cached="false">' +
        '<span class="sr-route-status-item is-cache" title="' + _esc(_t('panel.savedRoutes.cacheLabelTitle', 'Cached offline')) + '" hidden><span aria-hidden="true">\uD83D\uDCBE</span> <span class="sr-route-status-label">' + _esc(_t('panel.savedRoutes.cacheLabel', 'Cached')) + '</span></span>' +
        '<span class="sr-route-status-item is-partial" title="' + _esc(_t('panel.savedRoutes.partialLabelTitle', 'Partial offline coverage')) + '" hidden><span aria-hidden="true">\u26A0\uFE0F</span> <span class="sr-route-status-label">' + _esc(_t('panel.savedRoutes.partialLabel', 'Partial')) + '</span></span>' +
      '</span>' +
      _buildIntensity(diff, route.activity) +
      '<button type="button" class="sr-overflow-trigger" aria-label="' + _t('panel.savedRoutes.routeActions', 'Route actions') + '" aria-haspopup="true" aria-expanded="false" data-route-id="' + _esc(route.id) + '">⋯</button>' +
      '</div>' +
      '<div class="sr-course-meta">' +
      '<button type="button" class="sr-badge ' + act + ' sr-badge--editable" data-route-activity="' + _esc(route.id) + '" aria-haspopup="true" aria-expanded="false" title="' + _t('panel.savedRoutes.changeActivity', 'Change activity') + '"><span class="sr-badge-label">' + _esc(actDisp.label) + '</span><span class="sr-badge-caret" aria-hidden="true">▾</span></button>' +
      '<span>' + dist + '</span><span class="meta-sep">·</span>' +
      '<span>' + dur + '</span><span class="meta-sep">·</span>' +
      '<span>' + relTime + '</span>' +
      // One right-aligned tail (user request): the route-calculated marker sits
      // immediately LEFT of the offline badge, because both answer the same
      // kind of question about the route's data (is there a real line? are the
      // tiles stored?) — the clipboard replaced the old inline checkmark.
      // The cluster owns the auto margin, so the two stay adjacent instead of
      // being split apart by the badge's own `margin-left: auto`.
      '<span class="sr-meta-tail">' +
      (isCalc ? '<span class="sr-route-status-item is-calc" title="' + _t('panel.savedRoutes.routeCalculated', 'Route calculated') + '"><span aria-hidden="true">' + _srSvg('list','') + '</span></span>' : '') +
      // Offline cache button — populated async from the REAL SW tile cache
      // (offline-map §0.5: cache truth, never the mapCachedAt timestamp).
      '<button type="button" class="sr-cache-badge" data-cache-route="' + _esc(route.id) + '" hidden title="' + _t('panel.savedRoutes.cacheAvailable', 'Available offline') + '" aria-label="' + _t('panel.savedRoutes.cacheAvailable', 'Available offline') + '"></button>' +
      '</span>' +
      '</div>' +
      _buildRoutePreview(route) +
      _buildSparkline(route) +
      '</div>';
  }

  // A route is drawable on the preview map when it carries >= 2 waypoints OR
  // a saved polyline geometry with >= 2 coordinates — imported tracks persist
  // routeFeature geometry without always populating route.waypoints, and the
  // mini route-preview thumbnail (_routePreviewPoints) already accepts both.
  // The map + the fit-all-waypoints zoom must accept the same shapes, or
  // selecting such a route shows no map at all ("need at least 2 waypoints").
  function _routeHasMapData(route) {
    var wps = route && Array.isArray(route.waypoints) ? route.waypoints : [];
    if (wps.length >= 2) return true;
    var feat = route && route.routeFeature;
    var coords = (feat && feat.geometry && Array.isArray(feat.geometry.coordinates))
      ? feat.geometry.coordinates : [];
    return coords.length >= 2;
  }

  /** The shared inline-map host (mapLeaflet.mapPreviewHtml, 'readonly'
   *  variant). Both the route preview and draw mode render this exact markup;
   *  the host id + `map-readonly` marker ARE the contract MapView.html /
   *  MapPanel.css key their inline rules on, so the panel never hand-writes
   *  the div. Returns '' when the shared map module is absent. */
  function _srPreviewHostHtml() {
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    if (!ml || typeof ml.mapPreviewHtml !== 'function') return '';
    return ml.mapPreviewHtml({
      variant: 'readonly',
      ariaLabel: _t('panel.savedRoutes.mapPreview', 'Route map preview'),
      extraClass: 'pp-fill'
    });
  }

  // ── Route map preview — real Leaflet map (initialized by _wirePreviewMap) ──
  function _buildRouteMap(route) {
    var wps = route && route.waypoints ? route.waypoints : [];
    if (!_routeHasMapData(route)) {
      return '<div class="sr-map">' +
        '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-tertiary,#64748b);font-size:11px;font-weight:600;">' +
        '🌍 ' + _t('panel.savedRoutes.mapPreview', 'Map preview not available') +
        '</div></div>';
    }

    // Real Leaflet map — the singleton #map-view-modal is mounted into
    // #map-inline-container and the route's waypoints + polyline are drawn
    // by _wirePreviewMap() after render (same pattern as draw mode).
    // The map-readonly class marks this as a view-only preview: MapView.html
    // suppresses waypoint drafting, the context menu, and measurement here.
    // (Draw mode's container intentionally has NO such class — it must stay
    // interactive so the user can place waypoints by clicking.)
    return '<div class="sr-map">' +
      _srPreviewHostHtml() +
      // The preview map's tools are the SHARED map's own chrome — nothing is
      // drawn here. 📍 locate-me comes from the map's `.map-actions-ctrl`
      // (MapView), which a read-only full map keeps visible (see the viewer
      // rules in MapPanel.css): the user's position is the one thing a viewer
      // map may show about them. The zoom-to-waypoints control rides the map's
      // own zoom bar as the canonical `leaflet-control-zoom-out map-fit-zoom-btn`
      // anchor; _ensurePreviewFitControl only makes sure it is there and never
      // binds a second handler over it. The panel used to draw its OWN 📍 chip
      // because that whole control stack was hidden in read-only maps, which
      // left two locate buttons once the viewer rules were fixed.
      '<div class="sr-map-overlay-info">' +
      '<span class="dot origin"></span> ' + _esc(_t('panel.savedRoutes.overlayStart', 'Start')) +
      '<span class="dot dest"></span> ' + _esc(_t('panel.savedRoutes.overlayEnd', 'End')) +
      '<span style="color:var(--text-tertiary,#64748b);">' + _esc(_count(_t, wps.length,
        'panel.savedRoutes.waypointCount', 'panel.savedRoutes.waypointCountOne')) + '</span>' +
      '</div></div>';
  }

  /** Host for the SHARED Details-and-Elevation strip on the route preview.
   *  A sibling of the map, full width directly beneath it: the canonical
   *  `.mp-details` block is built as the bottom bar of a map column (top
   *  border + dark blurred card), so the preview reads exactly like the Map
   *  panel's map column instead of growing a second stats/elevation design.
   *  Emptied markup collapses in CSS (`:empty`). */
  function _routeDetailsHostHtml() {
    return '<div class="sr-map-details" id="sr-map-details"></div>';
  }

  // ── Detail panel ──
  function _buildDetail(route) {
    if (!route) return '';

    var actDisp = _activityDisplay(route);
    var act = actDisp.act;
    var ico = actDisp.icon;
    var dist = route.distance != null ? _fmtRouteDist(route.distance) : '--';
    var dur = _fmtDuration(route.duration);
    var ascent = route.ascent != null ? '+' + _fmtRouteElev(route.ascent) : '--';
    // RT-1: descent is persisted with the route now, so the panel detail shows
    // it too — matching the AT Route card, the designer route details strip and
    // the elevation widgets. Magnitude only (no sign), like those surfaces; '--'
    // when the route carries no elevation data at all.
    var descent = (typeof route.descent === 'number' && isFinite(route.descent) && route.descent > 0)
      ? _fmtRouteElev(route.descent) : '--';
    var wps = route.waypoints || [];
    var createdAt = _fmtDate(route.createdAt);
    var transport = route.transportMode || 'walk';
    var diff = route.difficulty != null ? route.difficulty : 1;
    // No calculated route → distance / duration / elevation above are
    // placeholders, and the row must say so (see the note in the markup).
    var statsEstimated = _routeStatsAreEstimated(route);

    // The section has NO disclosure any more (user request): it is always
    // expanded, with nothing to press — the retired full-width bar and the
    // title-row chevron that replaced it are both gone, and so is the persisted
    // collapsed state that could fold it behind the user's back.
    return '<div class="sr-detail">' +
      '<div class="sr-detail-body" id="sr-detail-body">' +
      '<div class="sr-detail-header">' +
      '<div class="sr-detail-title" id="sr-detail-title" data-route-id="' + _esc(route.id) + '">' +
      '<span aria-hidden="true">' + ico + '</span> ' +
      '<span class="sr-title-text" id="sr-title-text">' + _esc(_routeName(route)) + '</span>' +
      '<button type="button" class="sr-title-rename" id="sr-title-rename" aria-label="' + _t('panel.savedRoutes.rename', 'Rename route') + '" title="' + _t('panel.savedRoutes.rename', 'Rename route') + '"><span aria-hidden="true">' + _srSvg('edit','✏️') + '</span></button>' +
      '<span class="route-id">#' + _esc((route.id || '000').substring(0, 7)) + '</span>' +
      '</div>' +
      '<div class="sr-detail-actions">' +
      // Download-map CTA intentionally hidden per UI request. Keep markup out
      // of the detail actions row; controller binding is guarded.
      // Read-only by default (user report 2026-11-27): opening a saved route
      // shows it. The editor is the ⋯ menu's explicit "Edit Route".
      '<button type="button" class="ul-cta ul-cta--primary" id="sr-view-btn" data-route-id="' + _esc(route.id) + '"><span aria-hidden="true">' + _srSvg('map','🗺️') + '</span> ' + _t('panel.savedRoutes.view', 'View Route') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--success" id="sr-plan-btn" data-route-id="' + _esc(route.id) + '"><span aria-hidden="true">' + _srSvg('compass','🧭') + '</span> ' + _t('panel.savedRoutes.planTrip', 'Plan Trip') + '</button>' +
      '<button type="button" class="sr-overflow-trigger sr-overflow-trigger--detail" aria-label="' + _t('panel.savedRoutes.routeActions', 'Route actions') + '" aria-haspopup="true" aria-expanded="false" data-route-id="' + _esc(route.id) + '">⋯</button>' +
      '</div>' +
      '</div>' +
      // Stats row — ONE line (user request): four equal columns that can each
      // shrink (minmax(0,1fr)) instead of a 3+1 grid that wrapped the descent
      // onto a second row. Each label text is its own span so a narrow rail
      // ellipsizes the WORD rather than wrapping the cell.
      '<div class="sr-stats' + (statsEstimated ? ' is-estimated' : '') + '">' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">' + _srSvg('list','📏') + '</span> <span class="sr-stat-label-text">' + _t('panel.savedRoutes.distance', 'Distance') + '</span></div><div class="sr-stat-val accent">' + dist + '</div></div>' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">' + _srSvg('clock','⏱️') + '</span> <span class="sr-stat-label-text">' + _t('panel.savedRoutes.duration', 'Duration') + '</span><span class="sr-stat-est">(' + _t('panel.savedRoutes.estimated', 'est.') + ')</span></div><div class="sr-stat-val">' + dur + '</div></div>' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span> <span class="sr-stat-label-text">' + _t('panel.savedRoutes.ascent', 'Ascent') + '</span></div><div class="sr-stat-val green">' + ascent + '</div></div>' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">⛷️</span> <span class="sr-stat-label-text">' + _t('panel.savedRoutes.descent', 'Descent') + '</span></div><div class="sr-stat-val pink">' + descent + '</div></div>' +
      // Route Details control (user request): a fifth cell in the stats row that
      // opens the calculated route's step list in the shared modal. It is a
      // dialog TRIGGER, not a disclosure — hence aria-haspopup (no
      // aria-expanded, which described the retired in-panel page). Hidden by
      // _syncRouteDetailsLink unless the selected route has steps.
      '<button type="button" class="sr-details-link" id="sr-route-details-link" aria-label="' + _t('panel.savedRoutes.routeDetails', 'Directions') + '" aria-haspopup="dialog" hidden>'
      // STROKE icon, not emoji (user request 2026-11-19: "use stroke svgs"):
      // the shared list glyph rides the link's own colour and weight, the same
      // way the map panel's identical link draws it.
      + '<span class="sr-details-link-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgList || (window.UL_ICONS || {}).svgCopy || '📋') + '</span>'
      + '<span class="sr-details-link-body">'
      + '<span class="sr-details-link-label" data-i18n="panel.savedRoutes.routeDetails">' + _t('panel.savedRoutes.routeDetails', 'Directions') + '</span>'
      + '</span>'
      + '<span class="sr-details-link-arrow" aria-hidden="true">→</span>'
      + '</button>' +
      (statsEstimated
        ? '<span class="sr-stats-warn" role="img"'
          + ' title="' + _esc(_t('panel.savedRoutes.statsEstimatedWhy', 'This route has no calculated route: the distance is straight-line between the points, and duration and elevation are estimates.')) + '"'
          + ' aria-label="' + _esc(_t('panel.savedRoutes.statsEstimatedWhy', 'This route has no calculated route: the distance is straight-line between the points, and duration and elevation are estimates.')) + '">' + _srSvg('warning','⚠️') + '</span>'
        : '') +
      '</div>' +
      '<div class="sr-detail-group">' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">🎯</span> ' + _t('panel.savedRoutes.activity', 'Activity') + '</span><span class="sr-badge ' + act + '">' + _esc(actDisp.label) + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">' + (TRANSPORT_EMOJI[transport] || '🚶') + '</span> ' + _t('panel.savedRoutes.transport', 'Transport') + '</span><span>' + (TRANSPORT_LABELS[transport] || transport) + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true"><svg class="ul-ico-svg sr-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4"></path><path d="M8 3v4"></path><path d="M3 10h18"></path></svg></span> ' + _t('panel.savedRoutes.created', 'Created') + '</span><span>' + createdAt + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">' + _srSvg('pin','📍') + '</span> ' + _t('panel.savedRoutes.waypoints', 'Waypoints') + '</span><span>' + wps.length + ' ' + _t('panel.savedRoutes.stops', 'stops') + '</span></div>' +
      // How many saved places sit near this route (user request 2026-11-26).
      // The count is the shared `routePoisNearby` answer over the SAME store the
      // preview draws, so the map pins and this figure cannot disagree; the row
      // states the radius rather than hiding it, and "None" is a real answer.
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">' + _srSvg('pin','📍') + '</span> ' + _t('panel.savedRoutes.poisNearbyLabel', 'POIs nearby') + '</span><span>' + _esc(_poisNearby(wps).text) + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">⚡</span> ' + _t('panel.savedRoutes.intensityLabel', 'Intensity') + '</span>' + _buildIntensity(diff, route.activity) + '</div>' +
      '</div>' +
      '</div>' +
      // The route-details PAGE that used to be appended here is retired (user
      // request): the step list opens in the shared modal, so the detail section
      // has no second view to swap to and no back button to leave it with.
      '</div>';
  }

  // ── Draw mode view ──
  function _buildDrawMode() {
    var n = _drawWaypoints.length;
    return '<div class="sr-draw-map" id="sr-draw-map">' +
      _srPreviewHostHtml() +
      '<div class="sr-draw-toolbar">' +
      '<span class="sr-draw-hint">🌍 ' + _t('panel.savedRoutes.drawHint', 'Click the map to place waypoints') + '</span>' +
      '<span class="sr-draw-hint pp-flex" ></span>' +
      '<span class="sr-draw-counter"><span aria-hidden="true">' + _srSvg('pin','📍') + '</span> <span class="count">' + n + '</span> ' + _t('panel.savedRoutes.drawPoints', 'points') + '</span>' +
      '<button type="button" class="ul-cta ul-cta--ghost" id="sr-draw-cancel"><span aria-hidden="true">' + _srSvg('close','✕') + '</span> ' + _t('panel.savedRoutes.cancel', 'Cancel') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--primary" id="sr-draw-save"' + (n < 2 ? ' disabled' : '') + '><span aria-hidden="true">' + _srSvg('download','💾') + '</span> ' + _t('panel.savedRoutes.drawSave', 'Save Route') + '</button>' +
      '</div></div>';
  }

  // ── Full HTML ──
  // ── Condensed view — recent saved routes list (mirrors Favourites) ──
  function _buildCondensedView(routes, total) {
    var recent = routes.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var totalKm = 0;
    for (var s = 0; s < routes.length; s++) {
      totalKm += (routes[s].distance || 0);
    }
    // The third stat counts the user's SAVED PLACES (user request 2026-11-28),
    // not the activities the routes happen to use: a route already states its
    // own activity, while the places are a library of their own — the one the
    // POIs tab manages. Read through `_savedPois()`, the store's single reader,
    // so this counter can never disagree with that tab.

    // In the inspector sheet, the rail-sheet-head already carries the
    // title ("Routes") + route count via _syncSheetHead — skip the in-body
    // condensed header to avoid duplicated text (same guard as _buildHeader).
    // Standalone mounts keep the header as a fallback.
    var html = '<div class="sheet-condensed"><div class="panel-condensed panel-hero-tint--emerald">' +
      '<div class="panel-data-status sr-data-status" role="status" aria-live="polite">' + _esc(_t('panel.savedRoutes.offlineReady', 'Saved routes available offline from this device')) + '</div>' +
      // Hero header always renders (same panel-condensed-header pattern as
      // Favourites/Celestial) — the inspector sheet head is an additional
      // chrome, not a replacement for the condensed hero.
      '<div class="panel-condensed-header">' +
        '<div class="panel-condensed-emoji">' + (typeof window !== 'undefined' && window.__renderPanelIcon ? window.__renderPanelIcon('saved-routes', '🗺️') : '🗺️') + '</div>' +
        '<div class="panel-condensed-title">' + _t('panel.savedRoutes.title', 'Routes') + '</div>' +
        '<div class="panel-condensed-sub">' + (total === 1
          ? '1 ' + _t('panel.savedRoutes.condRoute', 'route')
          : total + ' ' + _t('panel.savedRoutes.routes', 'routes')) + '</div>' +
      '</div>' +
      '<div class="panel-mini-stats">' +
        '<div class="panel-mini-stat"><div class="v">' + total + '</div><div class="l">' + _t('panel.savedRoutes.condRoutes', 'Routes') + '</div></div>' +
        '<div class="panel-mini-stat"><div class="v v--accent">' + (totalKm > 0 ? totalKm.toFixed(1) : '0') + ' km</div><div class="l">' + _t('panel.savedRoutes.condTotal', 'Total km') + '</div></div>' +
        '<div class="panel-mini-stat"><div class="v v--warning">' + _savedPois().length + '</div><div class="l">' + _t('panel.savedRoutes.tabPois', 'POIs') + '</div></div>' +
      '</div>';

    if (recent.length === 0) {
      html += '<div class="sr-cond-empty">' +
        '<div class="sr-cond-empty-ico" aria-hidden="true">' + _srSvg('globe','🌍') + '</div>' +
        '<div class="sr-cond-empty-text">' + _t('panel.savedRoutes.empty', 'No routes yet') + '</div>' +
        '</div>';
    } else {
      html += '<div class="panel-featured">' +
        '<div class="panel-featured-title">' + _t('panel.savedRoutes.recentRoutes', 'Recent Routes') + '</div>';
      for (var k = 0; k < Math.min(recent.length, 4); k++) {
        var r = recent[k];
        // The canonical per-route activity accessor (same one the course items
        // and the detail header read): it owns the icon AND the label, so a
        // custom activity keeps the name the user typed instead of resolving
        // to the generic "Custom" — and the four built-ins are localized.
        var rAct = _activityDisplay(r);
        html += '<div class="panel-featured-item sr-cond-item" data-route-id="' + _esc(r.id) + '" role="button" tabindex="0">' +
          '<div class="panel-featured-ico">' + rAct.icon + '</div>' +
          '<div class="panel-featured-body">' +
            '<div class="panel-featured-name">' + _esc(_routeName(r)) + '</div>' +
            '<div class="panel-featured-cat">' + _esc(rAct.label) + '</div>' +
          '</div>' +
          '<div class="panel-featured-dist">' + (r.distance != null ? _fmtRouteDist(r.distance) : '') + '</div>' +
          // The same one-tail cluster the full course rows use, and for the
          // same reason: the route-calculated pip and the offline badge answer
          // the same kind of question about the route's data (is there a real
          // line? are the tiles stored?), so they travel together. The
          // `.sr-meta-tail` box + the icon-only pip's square rule already
          // declare `--sr-icon-box` for exactly this cluster.
          '<span class="sr-meta-tail">' +
          ((!_routeStatsAreEstimated(r) && ((typeof r.distance === 'number' && isFinite(r.distance) && r.distance > 0) || (typeof r.duration === 'number' && isFinite(r.duration) && r.duration > 0) || (typeof r.ascent === 'number' && isFinite(r.ascent) && Math.abs(r.ascent) > 0) || (typeof r.gpx === 'string' && r.gpx.length > 0))) ? '<span class="sr-route-status-item is-calc" title="' + _esc(_t('panel.savedRoutes.routeCalculated', 'Route calculated')) + '"><span aria-hidden="true">' + _srSvg('list','') + '</span></span>' : '') +
          // A <span>, not the full rows' <button>: the badge is hydrated from a
          // READ (the real tile cache) and has no action anywhere, so a focusable
          // control here would be a dead stop for keyboard users.
          '<span class="sr-cache-badge" data-cache-route="' + _esc(r.id) + '" hidden title="' + _t('panel.savedRoutes.cacheAvailable', 'Available offline') + '" aria-label="' + _t('panel.savedRoutes.cacheAvailable', 'Available offline') + '"></span>' +
          '</span>' +
        '</div>';
      }
      html += '</div>'; // close .panel-featured
    }

    html += '<button type="button" class="panel-open-full-btn" id="sr-open-full"><span class="panel-condensed-open-full-ico" aria-hidden="true">⤶</span> ' +
      _t('panel.savedRoutes.openFull', 'Open Routes') + ' (' + total + ')</button>' +
      '</div></div>';
    return html;
  }

  // Compute the activity filter chips dynamically from the activities that
  // actually exist across the saved routes (so the filter never offers an
  // activity with zero matches). Known activities render with their emoji +
  // label; any other activity falls back to a capitalised key. "Any" is
  // always first.
  // The app's one activity order: walk, hike, cycling, running (user request).
  var ACTIVITY_ORDER = ['walking', 'hiking', 'cycling', 'running'];
  function _activityFilterOptions(routes) {
    var present = {};
    for (var i = 0; i < routes.length; i++) {
      present[routes[i].activity || 'hiking'] = true;
    }
    var keys = [];
    for (var o = 0; o < ACTIVITY_ORDER.length; o++) {
      if (present[ACTIVITY_ORDER[o]]) keys.push(ACTIVITY_ORDER[o]);
    }
    var extra = Object.keys(present);
    for (var e = 0; e < extra.length; e++) {
      if (keys.indexOf(extra[e]) === -1) keys.push(extra[e]);
    }
    return keys.map(function (k) {
      return {
        key: k,
        emoji: _routeActivityGlyph(k),
        label: _actLabel(k)
      };
    });
  }

  // Single source of truth for filter + sort, shared by _buildHtml and the
  // live search re-render so they can never drift.
  function _computeFilteredSorted(routes) {
    var filtered = routes.slice();
    if (_searchQuery) {
      var q = _searchQuery.toLowerCase();
      filtered = filtered.filter(function (r) {
        return (r.name || '').toLowerCase().indexOf(q) !== -1;
      });
    }
    if (_filterActivity) {
      filtered = filtered.filter(function (r) {
        return (r.activity || 'hiking') === _filterActivity;
      });
    }
    if (_filterMaxDist > 0) {
      filtered = filtered.filter(function (r) {
        return (r.distance || 0) <= _filterMaxDist;
      });
    }
    if (_sortOrder === 'name') {
      filtered.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    } else if (_sortOrder === 'distance') {
      filtered.sort(function (a, b) { return (a.distance || 99999) - (b.distance || 99999); });
    } else {
      filtered.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    }
    return filtered;
  }

  function _buildHtml(routes) {
    // Condensed state: show the recent-routes list (not the full editor).
    if (_view === 'condensed') {
      return _buildCondensedView(routes || [], routes ? routes.length : 0);
    }

    var total = routes.length;
    var sidebarCls = _sidebarCollapsed ? ' td-side-drawer--collapsed collapsed' : '';
    var layoutCls = 'sr-body td-side-drawer-layout ' + (_sidebarCollapsed ? 'td-side-drawer-layout--collapsed' : 'td-side-drawer-layout--open');
    var sidebarExpanded = !_sidebarCollapsed;

    var html = '<div class="sr-root">' +
      _buildHeader(routes);

    if (total === 0) {
      html += _buildEmptyState() + '</div>';
      return html;
    }

    // Filter and sort
    var filtered = _computeFilteredSorted(routes);

    // Do not auto-select: user must tap a route to see details.
    var selectedRoute = null;
    if (_selectedRouteId != null && _selectedRouteId !== '') {
      for (var sr = 0; sr < routes.length; sr++) {
        if (routes[sr].id === _selectedRouteId) { selectedRoute = routes[sr]; break; }
      }
      // If the selected route is filtered out by search/filter, clear selection.
      if (selectedRoute && filtered.indexOf(selectedRoute) < 0) {
        selectedRoute = null;
        _selectedRouteId = null;
      }
    }

    html += '<div class="' + layoutCls + '">';

    // Sidebar
    html += '<div class="sr-sidebar td-side-drawer' + sidebarCls + '" id="sr-sidebar">' +
      '<div class="td-side-drawer__top sr-sidebar-top">' +
      '<div class="td-side-drawer__title-wrap"><span class="td-side-drawer__title sr-sidebar-title">' + _esc(_t('panel.savedRoutes.title', 'Saved Routes')) + '</span></div>' +
      '<div class="td-side-drawer__actions">' +
      '<button type="button" class="sr-sidebar-toggle td-side-drawer__toggle" id="sr-sidebar-toggle" data-td-side-drawer="' + (_sidebarCollapsed ? 'expand' : 'collapse') + '" aria-label="' + _esc(_t('panel.savedRoutes.sidebarToggle', 'Toggle sidebar')) + '" aria-controls="sr-sidebar-content" aria-expanded="' + (sidebarExpanded ? 'true' : 'false') + '"></button>' +
      '</div>' +
      '</div>' +
      '<div class="sr-sidebar-content td-side-drawer__body' + (_sidebarTab === 'pois' ? ' is-pois' : '') + '" id="sr-sidebar-content">' +
      _buildSidebarTabs(routes.length) +
      '<div class="sr-search-bar" data-sr-pane="routes" id="sr-pane-routes">' +
      '<div class="sr-search-wrap">' +
      '<span class="search-ico" aria-hidden="true">' + _srSvg('search','🔍') + '</span>' +
      '<input type="text" id="sr-search" placeholder="' + _t('panel.savedRoutes.search', 'Search routes…') + '" value="' + _esc(_searchQuery) + '">' +
      '</div>' +
      '<div class="sr-filter-wrap">' +
      '<button type="button" class="sr-filter-toggle" id="sr-filter-toggle" aria-label="' + _t('panel.savedRoutes.moreOptions', 'More options') + '" title="' + _t('panel.savedRoutes.moreOptions', 'More options') + '" aria-haspopup="true" aria-expanded="false"><span class="sr-filter-toggle-ico" aria-hidden="true">⋯</span></button>' +
      '<div class="sr-filter-popover" id="sr-filter-popover">' +
      '<div class="sr-popover-section">' +
      '<div class="sr-popover-label">' + _t('panel.savedRoutes.activity', 'Activity') + '</div>' +
      '<div class="sr-popover-options">' +
      '<button type="button" class="sr-popover-option' + (_filterActivity === '' ? ' active' : '') + '" data-filter-activity="">' + _t('panel.savedRoutes.any', 'Any') + '</button>' +
      (function () {
        var opts = _activityFilterOptions(routes);
        var html = '';
        for (var ai = 0; ai < opts.length; ai++) {
          var opt = opts[ai];
          html += '<button type="button" class="sr-popover-option' + (_filterActivity === opt.key ? ' active' : '') + '" data-filter-activity="' + _esc(opt.key) + '">' + opt.emoji + ' ' + _esc(opt.label) + '</button>';
        }
        return html;
      })() +
      '</div></div>' +
      '<div class="sr-popover-section">' +
      '<div class="sr-popover-label">' + _t('panel.savedRoutes.distance', 'Distance') + '</div>' +
      '<div class="sr-popover-options">' +
      '<button type="button" class="sr-popover-option' + (_filterMaxDist === 0 ? ' active' : '') + '" data-filter-dist="0">' + _t('panel.savedRoutes.any', 'Any') + '</button>' +
      '<button type="button" class="sr-popover-option' + (_filterMaxDist === 5 ? ' active' : '') + '" data-filter-dist="5">≤ 5 km</button>' +
      '<button type="button" class="sr-popover-option' + (_filterMaxDist === 10 ? ' active' : '') + '" data-filter-dist="10">≤ 10 km</button>' +
      '<button type="button" class="sr-popover-option' + (_filterMaxDist === 25 ? ' active' : '') + '" data-filter-dist="25">≤ 25 km</button>' +
      '<button type="button" class="sr-popover-option' + (_filterMaxDist === 50 ? ' active' : '') + '" data-filter-dist="50">≤ 50 km</button>' +
      '</div></div>' +
      '<div class="sr-popover-divider"></div>' +
      '<button type="button" class="sr-popover-clear" id="sr-filter-clear"><span aria-hidden="true">' + _srSvg('broom','🧹') + '</span> ' + _t('panel.savedRoutes.clearFilters', 'Clear filters') + '</button>' +
      '<div class="sr-popover-divider"></div>' +
      '<button type="button" class="sr-popover-action" data-action="import-route"><span aria-hidden="true">' + _srSvg('upload','📥') + '</span> ' + _t('panel.savedRoutes.importRouteFormats', 'Import route') + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="sr-sort-row" data-sr-pane="routes">' +
      '<span>' + _t('panel.savedRoutes.sort', 'Sort:') + '</span>' +
      '<button type="button" class="sr-sort-pill' + (_sortOrder === 'recent' ? ' active' : '') + '" data-sort="recent">' + _t('panel.savedRoutes.sortRecent', 'Recent') + '</button>' +
      '<button type="button" class="sr-sort-pill' + (_sortOrder === 'name' ? ' active' : '') + '" data-sort="name">' + _t('panel.savedRoutes.sortName', 'Name') + '</button>' +
      '<button type="button" class="sr-sort-pill' + (_sortOrder === 'distance' ? ' active' : '') + '" data-sort="distance">' + _t('panel.savedRoutes.sortDistance', 'Distance') + '</button>' +
      '</div>';

    // The POI tab's pane: every saved place, with the doors that manage one
    // (user request 2026-11-27). Hidden — not absent — so switching tabs is a
    // class toggle and the route list keeps its scroll position and wiring.
    // Emitted BEFORE the list so the create CTA stays the content column's last
    // child (a short list must not leave it riding up under the last row).
    html += _buildPoisPane();

    if (filtered.length === 0) {
      html += _buildNoResults();
    } else {
      html += '<div class="sr-course-list" id="sr-course-list" data-sr-pane="routes">';
      for (var ci = 0; ci < filtered.length; ci++) {
        html += _buildCourseItem(filtered[ci], filtered[ci].id === _selectedRouteId);
      }
      html += '</div>';
    }

    // Sidebar footer (user request): the create action is the LAST child of
    // the rail's content column — a sibling AFTER the scrollable list, never a
    // child of it — so a short route list can no longer leave it riding up
    // under the last row. It is the canonical .ul-cta--solid CTA (the app's
    // primary filled button, no panel-local blue) and stays hidden while the
    // no-results state owns the rail, whose own action is the one to press.
    html += '<button type="button" class="ul-cta ul-cta--solid sr-create-route-btn" id="sr-create-route" data-sr-pane="routes"' +
      (filtered.length === 0 ? ' hidden' : '') + '>＋ ' +
      _t('panel.savedRoutes.newRoute', 'New Route') + '</button>';

    html += '</div></div>'; // .sr-sidebar-content / .sr-sidebar

    // Main area
    html += '<div class="sr-main td-side-drawer-main">';
    if (_drawMode) {
      html += _buildDrawMode();
    } else if (selectedRoute) {
      html += _buildRouteMap(selectedRoute);
      // The shared strip sits between the map and the detail: the map's own
      // bottom bar (js/route-details.mjs), wired by _wireRouteDetails.
      html += _routeDetailsHostHtml();
      html += _buildDetail(selectedRoute);
    } else {
      html += '<div class="sr-empty"><div class="sr-empty-content">' +
        '<div class="sr-empty-icons"><span class="sr-empty-icon-select" aria-hidden="true">' + _srSvg('folder','📂') + '</span></div>' +
        '<div class="sr-empty-title">' + _t('panel.savedRoutes.selectRoute', 'Select a route') + '</div>' +
        '<div class="sr-empty-desc">' + _t('panel.savedRoutes.selectRouteDesc', 'Choose a route from the sidebar to view details, or create or import a new route.') + '</div>' +
        '<div class="sr-empty-actions" style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:12px;">' +
          '<button type="button" class="ul-cta ul-cta--solid" id="sr-empty-create">＋ ' + _t('panel.savedRoutes.newRoute', 'New Route') + '</button>' +
          '<button type="button" class="ul-cta ul-cta--secondary" id="sr-empty-import"><span aria-hidden="true">' + _srSvg('upload','📥') + '</span> ' + _t('panel.savedRoutes.importRoute', 'Import route') + '</button>' +
        '</div>' +
        '</div></div>';
    }
    html += '</div>';

    html += '</div></div>'; // .sr-body / .sr-root
    return html;
  }

  /* ═══════════════════════════════════════════════════════════════
     EVENT BINDING
     ═══════════════════════════════════════════════════════════════ */

  // Live search — re-render ONLY the course-list region (rows + no-results),
  // never the whole panel. Typing must not blow away the view / drop input
  // focus: the search input, map, detail and filter UI stay mounted, and only
  // the sibling region that lists routes is swapped in place (same slot the
  // full build gives .sr-course-list / .sr-no-results, so the sidebar flex
  // layout is unchanged).
  function _renderSearchList(slotEl) {
    if (!slotEl) return;
    var routes = _loadRoutes();
    var filtered = _computeFilteredSorted(routes);
    // If the selected route is filtered out, clear selection and re-render main area.
    if (_selectedRouteId) {
      var stillThere = false;
      for (var ki = 0; ki < filtered.length; ki++) { if (filtered[ki].id === _selectedRouteId) { stillThere = true; break; } }
      if (!stillThere) { _selectedRouteId = null; _rerender(); return; }
    }
    var sortRow = slotEl.querySelector('.sr-sort-row');
    var listEl = slotEl.querySelector('#sr-course-list');
    var noResEl = slotEl.querySelector('.sr-no-results');

    if (filtered.length === 0) {
      if (listEl) { listEl.remove(); listEl = null; }
      if (!noResEl && sortRow) {
        var ntmp = document.createElement('div');
        ntmp.innerHTML = _buildNoResults();
        noResEl = ntmp.firstElementChild;
        if (noResEl) sortRow.insertAdjacentElement('afterend', noResEl);
      }
      if (noResEl) {
        var nclear = noResEl.querySelector('#sr-no-results-clear');
        if (nclear) {
          nclear.addEventListener('click', function () {
            _searchQuery = ''; _filterActivity = ''; _filterMaxDist = 0; _rerender();
          });
        }
      }
    } else {
      if (noResEl) { noResEl.remove(); noResEl = null; }
      if (!listEl && sortRow) {
        var ltmp = document.createElement('div');
        ltmp.innerHTML = '<div class="sr-course-list" id="sr-course-list"></div>';
        listEl = ltmp.firstElementChild;
        if (listEl) sortRow.insertAdjacentElement('afterend', listEl);
      }
      if (listEl) {
        var listHtml = '';
        for (var li = 0; li < filtered.length; li++) {
          listHtml += _buildCourseItem(filtered[li], filtered[li].id === _selectedRouteId);
        }
        listEl.innerHTML = listHtml;
        var rows = listEl.querySelectorAll('.sr-course-item');
        for (var rr = 0; rr < rows.length; rr++) {
          (function (item) {
            item.addEventListener('click', function () {
              _selectedRouteId = item.getAttribute('data-route-id');
              _rerender();
            });
          })(rows[rr]);
        }
        // Rebind the per-row ⋯ route-actions triggers — the list innerHTML
        // was just replaced, so the mount-time bindings are gone. Without
        // this, delete / export-PDF / duplicate / edit silently no-op after
        // the first search keystroke (regression: most route-panel buttons
        // dead). Same handler as bindEvents (stopPropagation + open menu).
        var overflowTriggers = listEl.querySelectorAll('.sr-overflow-trigger');
        for (var otr = 0; otr < overflowTriggers.length; otr++) {
          (function (trigger) {
            trigger.addEventListener('click', function (e) {
              e.stopPropagation();
              e.preventDefault();
              _openRouteActionsMenu(trigger, trigger.getAttribute('data-route-id'));
            });
          })(overflowTriggers[otr]);
        }
        // Rebind the editable activity badges after the list innerHTML swap.
        var actBadges = listEl.querySelectorAll('.sr-badge--editable');
        for (var abr = 0; abr < actBadges.length; abr++) {
          (function (badge) {
            badge.addEventListener('click', function (e) {
              e.stopPropagation();
              e.preventDefault();
              _openActivityPicker(badge, badge.getAttribute('data-route-activity'));
            });
          })(actBadges[abr]);
        }
      }
    }
    // The footer CTA lives OUTSIDE the list, so a list swap never touches it
    // (its click handler is bound once at mount) — only its visibility has to
    // follow the results, mirroring the `hidden` the builder ships.
    var footerCreate = slotEl.querySelector('#sr-create-route');
    if (footerCreate) footerCreate.hidden = filtered.length === 0;
    // Re-check the detail CTA + any offline-cache badges that now exist in
    // the refreshed list.
    _refreshCacheState(slotEl);
  }

  /* ── The POI tab's behaviour (user request 2026-11-27) ────────────────────
     Switching tabs is a class + `hidden` toggle, never a re-render: the route
     list keeps its scroll position and its row wiring, and the map column is
     not rebuilt for a change of list. Every write goes through PoiStore. */

  function _applySidebarTab(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var isPois = _sidebarTab === 'pois';
    var content = slotEl.querySelector('#sr-sidebar-content');
    if (content && content.classList) {
      if (isPois) content.classList.add('is-pois'); else content.classList.remove('is-pois');
    }
    var tabs = (typeof slotEl.querySelectorAll === 'function') ? slotEl.querySelectorAll('[data-sr-tab]') : [];
    for (var i = 0; i < tabs.length; i++) {
      var tab = tabs[i];
      if (!tab || typeof tab.getAttribute !== 'function') continue;
      var on = tab.getAttribute('data-sr-tab') === _sidebarTab;
      if (tab.classList) { if (on) tab.classList.add('active'); else tab.classList.remove('active'); }
      if (typeof tab.setAttribute === 'function') {
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.setAttribute('tabindex', on ? '0' : '-1');
      }
    }
    var panes = (typeof slotEl.querySelectorAll === 'function') ? slotEl.querySelectorAll('[data-sr-pane]') : [];
    for (var p = 0; p < panes.length; p++) {
      var pane = panes[p];
      if (!pane || typeof pane.getAttribute !== 'function') continue;
      pane.hidden = (pane.getAttribute('data-sr-pane') === 'pois') ? !isPois : isPois;
    }
    // The create CTA also obeys the no-results rule, so it is the one pane
    // member whose hidden flag is recomputed rather than toggled.
    var createBtn = slotEl.querySelector('#sr-create-route');
    if (createBtn && !isPois) {
      var empty = _computeFilteredSorted(_loadRoutes()).length === 0;
      createBtn.hidden = empty;
    }
  }

  function _poiById(id) {
    var pois = _savedPois();
    var want = String(id == null ? '' : id);
    for (var i = 0; i < pois.length; i++) {
      if (String(pois[i] && pois[i].id) === want) return pois[i];
    }
    return null;
  }

  function _refreshPoiPane(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var pois = _savedPois();
    var list = slotEl.querySelector('#sr-poi-list');
    if (list) list.innerHTML = _buildPoiListRows(pois) || _poiEmptyHtml();
    // The sort pills paint from the state, exactly like the list they order:
    // a press re-sorts the rows and this re-marks the pressed pill, so the two
    // cannot disagree about which order is on screen.
    var pills = slotEl.querySelectorAll('[data-poi-sort]');
    for (var pi = 0; pi < pills.length; pi++) {
      var isOn = pills[pi].getAttribute('data-poi-sort') === _poiSortOrder;
      if (pills[pi].classList) pills[pi].classList.toggle('active', isOn);
    }
    var head = slotEl.querySelector('.sr-pois-count');
    if (head) head.textContent = String(pois.length);
    var tabCount = slotEl.querySelector('#sr-tab-pois .sr-tab-count');
    if (tabCount) tabCount.textContent = String(pois.length);
  }

  /** Centre the rail's PREVIEW map on a place (user request 2026-11-27: "tapping
   *  here should center the map in the POI tapped"). The preview is the shared
   *  singleton (`mapLeaflet.mapInstance`, drawn into #map-inline-container), so
   *  this is a setView on the map already on screen — never a new mount, which
   *  would replace the route the user is looking at. Zoom only ever rises:
   *  tapping a place should not pull the map back out from where the route was
   *  framed. Returns false when there is no map to move. */
  function _centerPoiOnPreviewMap(poi) {
    var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
    var lat = Number(poi && poi.lat);
    var lon = Number(poi && poi.lon);
    if (!mi || typeof mi.setView !== 'function' || !isFinite(lat) || !isFinite(lon)) return false;
    var z = (typeof mi.getZoom === 'function') ? Math.max(Number(mi.getZoom()) || 0, 15) : 15;
    try { mi.setView([lat, lon], z); } catch (_) { return false; }
    return true;
  }

  /** The ONE answer to "show me this place": frame it on the preview map and
   *  mark its row. Both the row's name/head and the place's PIN on that map run
   *  through this (user report 2026-11-28: tapping the pin did nothing while
   *  tapping the row centred the map — the same place, two behaviours). The row
   *  is also brought into view, because a pin tap may name a row that is
   *  scrolled off the rail. Returns false when the map cannot move. */
  function _focusPoi(slotEl, id) {
    if (id == null) return false;
    var poi = _savedPois().filter(function (p) { return String(p.id) === String(id); })[0];
    if (!poi || !_centerPoiOnPreviewMap(poi)) return false;
    var rows = slotEl ? slotEl.querySelectorAll('.sr-poi') : [];
    var target = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute && rows[i].getAttribute('data-sr-poi-id') === String(id)) {
        target = rows[i];
        break;
      }
    }
    for (var j = 0; j < rows.length; j++) {
      if (rows[j].classList) rows[j].classList.remove('is-framed');
    }
    if (target && target.classList) {
      target.classList.add('is-framed');
      if (typeof target.scrollIntoView === 'function') {
        try { target.scrollIntoView({ block: 'nearest' }); } catch (_) { /* already visible */ }
      }
    }
    return true;
  }

  /** Show the place in the map's own body: the Map panel mounted read-only and
   *  FRAMED on it, with the selected route when there is one — `focusPois` is
   *  that panel's framing contract, so the place is framed and never seeded as
   *  a waypoint. */
  function _showPoiOnMap(poi) {
    if (!poi || !isFinite(Number(poi.lat)) || !isFinite(Number(poi.lon))) return false;
    var props = {
      readOnly: true,
      // "Ver en el mapa" must land on the READ-ONLY map's Puntos tab (user
      // request 2026-11-27), not the editor with a place framed in it.
      openTab: 'pois',
      focusPois: [{ lat: Number(poi.lat), lon: Number(poi.lon), name: String(poi.name || '') }]
    };
    var route = _selectedRouteId ? _findRoute(_selectedRouteId) : null;
    if (route) {
      props.routeId = route.id;
      props.routeName = route.name || '';
      props.waypoints = Array.isArray(route.waypoints) ? route.waypoints : [];
      props.transportMode = route.transportMode || 'walk';
      props.routeFeature = route.routeFeature || null;
    }
    var ri = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (ri && typeof ri.mountPanel === 'function') {
      try { ri.mountPanel('map', props, { push: true, fullscreen: true }); return true; } catch (_) { /* no map */ }
    }
    return false;
  }

  /** The place equivalent of "New Route": the full map panel, drilled in via
   *  the nav stack, with its Puntos tab already selected (`openTab` is that
   *  panel's contract, so the rail never reaches into its DOM). */
  function _openPoiCreator() {
    var ri = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (ri && typeof ri.mountPanel === 'function') {
      try {
        ri.mountPanel('map', { openTab: 'pois' }, { push: true, fullscreen: true });
        return true;
      } catch (_) { /* no map */ }
    }
    return false;
  }

  function _commitPoiRename(slotEl, id, value) {
    var name = String(value == null ? '' : value).trim();
    _poiRenameId = null;
    var store = _poiStoreHandle();
    if (!name || !store || typeof store.update !== 'function') { _refreshPoiPane(slotEl); return; }
    Promise.resolve(store.update(id, { name: name })).then(function (res) {
      if (!res || res.ok !== false) _toast('✏️ ' + _t('panel.savedRoutes.poiRenamed', 'Place renamed'), 'success');
      _refreshPoiPane(slotEl);
    }, function () {
      _toast(_t('panel.savedRoutes.poiSaveFailed', 'Could not save that place'), 'error');
      _refreshPoiPane(slotEl);
    });
  }

  function _deletePoi(slotEl, id) {
    var store = _poiStoreHandle();
    if (!store || typeof store.remove !== 'function') return;
    var poi = _poiById(id);
    var name = String((poi && poi.name) || _t('panel.savedRoutes.poiUntitled', 'Saved place'));
    var doDelete = function () {
      Promise.resolve(store.remove(id)).then(function () {
        _toast('🗑️ ' + _t('panel.savedRoutes.poiDeleted', 'Place deleted'), 'info');
        _refreshPoiPane(slotEl);
      }, function () {
        _toast(_t('panel.savedRoutes.poiSaveFailed', 'Could not save that place'), 'error');
        _refreshPoiPane(slotEl);
      });
    };
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _t('panel.savedRoutes.poiConfirmDelete', 'Delete this place?'),
        message: _t('panel.savedRoutes.poiConfirmDeleteMsg', '{name} will be removed from your saved places.').replace('{name}', name),
        confirmLabel: _t('panel.savedRoutes.deleteConfirm', 'Delete'),
        cancelLabel: _t('panel.savedRoutes.cancel', 'Cancel'),
        iconHtml: '🗑️',
        type: 'danger',
        onConfirm: doDelete
      });
      return;
    }
    doDelete();
  }

  /** Assign a place's type. `customName` writes a type the catalogue does not
   *  have (the picker's free-text row); without it the chosen catalogue key
   *  replaces whatever was there, custom text included — the same pair of
   *  writes the map's own picker makes, so a place means one thing everywhere. */
  function _setPoiType(slotEl, id, key, customName) {
    var store = _poiStoreHandle();
    if (!store || typeof store.update !== 'function') return;
    var custom = String(customName == null ? '' : customName).trim().slice(0, 40);
    var patch; /* the patch this press writes */
    if (key === '__custom') {
      if (!custom) return;
      patch = { pointType: null, customPointType: custom };
    } else {
      patch = { pointType: key || '', customPointType: '' };
    }
    Promise.resolve(store.update(id, patch)).then(function (res) {
      if (!res || res.ok !== false) _refreshPoiPane(slotEl);
    }, function () {
      _toast(_t('panel.savedRoutes.poiSaveFailed', 'Could not save that place'), 'error');
    });
  }

  /* ── Import / export the library (user request 2026-11-27) ───────────────
     File in, file out. Everything a file claims is parsed and bounded by the
     PURE module (src/services/PoiFile.mjs, unit-tested without a browser);
     this side owns only the picker, the store writes and the words. Every
     write is `store.add` — the same call a place dropped on the map makes, so
     an import is local-first, queued and upsert-safe like any other edit. */
  var _poiFileTypeKeys = function () {
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var types = (helpers && Array.isArray(helpers.POINT_TYPES)) ? helpers.POINT_TYPES : [];
    var keys = [];
    for (var i = 0; i < types.length; i++) {
      if (types[i] && types[i].key && types[i].key !== 'location') keys.push(types[i].key);
    }
    return keys;
  };

  function _poiFileText(count) {
    return String(_t('panel.savedRoutes.poiExportDone', '{n} places exported'))
      .replace('{n}', String(count));
  }

  function _exportPois(only) {
    if (typeof toGeoJson !== 'function') {
      _toast(_t('panel.savedRoutes.poiFileUnavailable', 'File actions are unavailable here'), 'warn');
      return false;
    }
    // ONE PLACE OR THE LIBRARY (user request 2026-11-27): the row menu exports
    // the place it belongs to and passes it in; the pane's own door passes
    // nothing and writes everything.
    var one = Array.isArray(only) ? only : null;
    var pois = one || _savedPois();
    var text = null;
    try { text = toGeoJson(pois); } catch (_) { text = null; }
    if (!text) {
      _toast('\uD83D\uDCE4 ' + _t('panel.savedRoutes.poiExportEmpty', 'No saved places to export yet'), 'warn');
      return false;
    }
    try {
      var doc = (typeof document !== 'undefined') ? document : null;
      var blob = new Blob([text], { type: 'application/geo+json' });
      var url = window.URL.createObjectURL(blob);
      var anchor = doc.createElement('a');
      anchor.href = url;
      anchor.download = (one ? 'trip-dialed-place-' : 'trip-dialed-places-') + _fmtDate(Date.now()) + '.geojson';
      if (doc.body && typeof doc.body.appendChild === 'function') doc.body.appendChild(anchor);
      if (typeof anchor.click === 'function') anchor.click();
      // The blob is the browser's now; the node and the URL are ours to drop.
      var cleanup = function () {
        try { window.URL.revokeObjectURL(url); } catch (_) {}
        try { if (doc.body && typeof doc.body.removeChild === 'function') doc.body.removeChild(anchor); } catch (_) {}
      };
      if (typeof setTimeout === 'function') setTimeout(cleanup, 1500); else cleanup();
    } catch (_) {
      _toast('\u26A0\uFE0F ' + _t('panel.savedRoutes.poiExportFail', 'Could not build the file'), 'error');
      return false;
    }
    _toast('\uD83D\uDCE4 ' + _poiFileText(pois.length), 'success');
    return true;
  }

  /** Add the parsed rows, skipping places the library already has. Re-reading
   *  the same file therefore adds nothing, and the toast says so instead of
   *  pretending a second import happened. */
  function _applyPoiImport(slotEl, parsed) {
    var store = _poiStoreHandle();
    if (!store || typeof store.add !== 'function') {
      _toast(_t('panel.savedRoutes.poiSaveFailed', 'Could not save that place'), 'error');
      return false;
    }
    if (typeof poiKey !== 'function') return false;
    var rows = (parsed && parsed.pois) || [];
    if (!rows.length) {
      _toast('\u26A0\uFE0F ' + _t('panel.savedRoutes.poiImportNone', 'No places found in that file'), 'warn');
      return false;
    }
    var seen = {};
    var have = _savedPois();
    for (var i = 0; i < have.length; i++) {
      var k = poiKey(have[i]);
      if (k) seen[k] = true;
    }
    var added = 0;
    var dup = 0;
    var failed = 0;
    var writes = [];
    for (var j = 0; j < rows.length; j++) {
      var row = rows[j];
      var key = poiKey(row);
      if (key && seen[key]) { dup++; continue; }
      try {
        writes.push(Promise.resolve(store.add(row)));
        if (key) seen[key] = true;
        added++;
      } catch (_) {
        // The store throws only on input it refuses (the per-user ceiling),
        // and it names that in the reason — count it, keep the rest.
        failed++;
      }
    }
    var finish = function () {
      var bits = [];
      if (added) bits.push(String(_t('panel.savedRoutes.poiImportDone', '{n} places imported')).replace('{n}', String(added)));
      if (dup) bits.push(String(_t('panel.savedRoutes.poiImportDup', '{n} already saved')).replace('{n}', String(dup)));
      if (failed) bits.push(String(_t('panel.savedRoutes.poiImportFailed', '{n} could not be saved')).replace('{n}', String(failed)));
      if (parsed && parsed.invalid) bits.push(String(_t('panel.savedRoutes.poiImportInvalid', '{n} rows skipped')).replace('{n}', String(parsed.invalid)));
      if (parsed && parsed.truncated) bits.push(_t('panel.savedRoutes.poiImportLimit', 'place limit reached'));
      if (!bits.length) bits.push(_t('panel.savedRoutes.poiImportNone', 'No places found in that file'));
      _toast('\uD83D\uDCE5 ' + bits.join(' \u00b7 '), added ? 'success' : 'warn');
      if (slotEl) _refreshPoiPane(slotEl);
    };
    if (!writes.length) { finish(); return added > 0; }
    Promise.all(writes).then(finish, finish);
    return added > 0;
  }

  /** Read a picked file as text: `File.text()` where it exists, else the
   *  FileReader the desktop shell has. Never throws into the click handler. */
  function _readPoiFile(file, onText, onFail) {
    try {
      if (file && typeof file.text === 'function') {
        file.text().then(function (txt) { onText(String(txt == null ? '' : txt)); }, onFail);
        return;
      }
    } catch (_) { /* fall through to FileReader */ }
    try {
      var Reader = (typeof window !== 'undefined' && window.FileReader) ? window.FileReader : null;
      if (!Reader) { onFail(); return; }
      var reader = new Reader();
      reader.onload = function () { onText(String(reader.result == null ? '' : reader.result)); };
      reader.onerror = function () { onFail(); };
      reader.readAsText(file);
    } catch (_) { onFail(); }
  }

  /** One picker node for the whole session. Recreated per press it would leak a
   *  hidden input into <body> on every cancel (no `change` fires then). */
  var _poiImportInput = null;

  function _handlePoiFile(file) {
    if (!file) return;
    if (typeof file.size === 'number' && file.size > POI_FILE_MAX_BYTES) {
      _toast('\u26A0\uFE0F ' + _t('panel.savedRoutes.poiImportTooBig', 'That file is too large to import'), 'warn');
      return;
    }
    _readPoiFile(file, function (text) {
      var parsed = null;
      try { parsed = parsePoiText(text, { typeKeys: _poiFileTypeKeys() }); } catch (_) { parsed = null; }
      if (!parsed || parsed.format === 'unknown') {
        _toast('\u26A0\uFE0F ' + _t('panel.savedRoutes.poiImportNone', 'No places found in that file'), 'warn');
        return;
      }
      _applyPoiImport(_slotEl, parsed);
    }, function () {
      _toast('\u26A0\uFE0F ' + _t('panel.savedRoutes.poiImportReadFail', 'Could not read that file'), 'error');
    });
  }

  function _ensurePoiImportInput(doc) {
    if (_poiImportInput) return _poiImportInput;
    var input = doc.createElement('input');
    input.type = 'file';
    input.accept = '.geojson,.json,.gpx,application/geo+json,application/json,application/gpx+xml';
    if (input.style) input.style.display = 'none';
    if (typeof input.addEventListener === 'function') {
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        // Reset so choosing the SAME file again still fires `change`.
        try { input.value = ''; } catch (_) {}
        _handlePoiFile(file);
      });
    }
    if (doc.body && typeof doc.body.appendChild === 'function') doc.body.appendChild(input);
    _poiImportInput = input;
    return input;
  }

  function _importPois() {
    if (typeof parsePoiText !== 'function') {
      _toast(_t('panel.savedRoutes.poiFileUnavailable', 'File actions are unavailable here'), 'warn');
      return false;
    }
    var doc = (typeof document !== 'undefined') ? document : null;
    if (!doc || typeof doc.createElement !== 'function') {
      _toast(_t('panel.savedRoutes.poiFileUnavailable', 'File actions are unavailable here'), 'warn');
      return false;
    }
    var input = _ensurePoiImportInput(doc);
    if (typeof input.click === 'function') input.click();
    return true;
  }

  function _bindSidebarTabs(slotEl) {
    var tabs = (typeof slotEl.querySelectorAll === 'function') ? slotEl.querySelectorAll('[data-sr-tab]') : [];
    for (var i = 0; i < tabs.length; i++) {
      (function (tab) {
        if (!tab || typeof tab.addEventListener !== 'function') return;
        tab.addEventListener('click', function () {
          var next = tab.getAttribute && tab.getAttribute('data-sr-tab');
          if (!next || next === _sidebarTab) return;
          _sidebarTab = next;
          _poiRenameId = null;
          _applySidebarTab(slotEl);
        });
      })(tabs[i]);
    }
  }

  /* ── The place's ⋯ popover ────────────────────────────────────────────────
     One floating menu for every row, created once and appended to <body> so
     the rail's scroll container can never clip it — the same pattern as the
     activity picker beside it. The three CTAs live here (show on the map,
     rename, delete) instead of three buttons fighting the name for width. */
  var _poiMenuEl = null;
  var _poiMenuTrigger = null;
  function _ensurePoiMenu() {
    if (_poiMenuEl || typeof document === 'undefined') return;
    var m = document.createElement('div');
    m.className = 'sr-actions-overflow-menu sr-floating sr-poi-menu';
    m.id = 'sr-poi-menu';
    m.setAttribute('role', 'menu');
    m.style.display = 'none';
    m.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-sr-poi-action]') : null;
      if (!btn) return;
      e.stopPropagation();
      e.preventDefault();
      var action = btn.getAttribute('data-sr-poi-action');
      var id = btn.getAttribute('data-sr-poi-menu-id') || '';
      _closePoiMenu();
      _runPoiAction(action, id);
    });
    document.body.appendChild(m);
    _poiMenuEl = m;
    document.addEventListener('click', _closePoiMenuIfOutside);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') _closePoiMenu(); });
  }
  function _closePoiMenuIfOutside(e) {
    if (_poiMenuEl && _poiMenuEl.style.display !== 'none' && !_poiMenuEl.contains(e.target)) _closePoiMenu();
  }
  function _closePoiMenu() {
    if (_poiMenuEl) {
      _poiMenuEl.classList.remove('open');
      _poiMenuEl.style.display = 'none';
    }
    if (_poiMenuTrigger && typeof _poiMenuTrigger.setAttribute === 'function') {
      _poiMenuTrigger.setAttribute('aria-expanded', 'false');
    }
    _poiMenuTrigger = null;
  }
  /** One door of the place's menu, rendered with its own stroke glyph + tint. */
  /** THE FILE CARDS (user request 2026-11-27: "add an import and export feature
   *  that also shows that export or import cards"). Same `.sr-export-card`
   *  vocabulary the route export uses, so the two read as one family: the
   *  numbers first, then what the file will contain, then the one button that
   *  does it. Built on <body> and closed by ✕, Escape or a backdrop press. */
  function _poiCardRow(label, value) {
    return '<div class="sr-export-stat"><span class="sr-export-stat-lbl">' + _esc(label) + '</span>'
      + '<span class="sr-export-stat-val">' + _esc(String(value)) + '</span></div>';
  }

  function _closePoiFileCard() {
    var el = (typeof document !== 'undefined') ? document.getElementById('sr-poi-file-card') : null;
    if (!el) return;
    if (el._srKeyHandler) { try { document.removeEventListener('keydown', el._srKeyHandler); } catch (_) {} }
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  function _openPoiFileCard(kind, poi) {
    if (typeof document === 'undefined' || !document.body) return false;
    _closePoiFileCard();
    var pois = _savedPois();
    var typing = (!poi.pointType && !(poi.customPointType && String(poi.customPointType).trim()))
      ? _t('panel.savedRoutes.poiTypeNone', 'No type') : _poiTabTypeLabel(poi);
    var dist = _poiDistanceFromBase(poi);
    var isExport = kind === 'export';
    var title = isExport
      ? _t('panel.savedRoutes.poiExportTitle', 'Export places')
      : _t('panel.savedRoutes.poiImportTitle', 'Import places');
    var sub = isExport
      ? _t('panel.savedRoutes.poiExportSub', 'This is what will be exported:')
      : _t('panel.savedRoutes.poiImportSub', 'Places are matched by name and coordinates, so importing twice does not duplicate them.');
    var stats = isExport
      ? _poiCardRow(_t('panel.savedRoutes.poiCardName', 'Name'), poi.name || _t('panel.savedRoutes.poiUntitled', 'Saved place'))
        + _poiCardRow(_t('panel.savedRoutes.poiCardType', 'Type'), typing)
        + _poiCardRow(_t('panel.savedRoutes.poiCardCoords', 'Coordinates'), (isFinite(Number(poi.lat)) && isFinite(Number(poi.lon)))
          ? (Math.round(Number(poi.lat) * 1e5) / 1e5) + ', ' + (Math.round(Number(poi.lon) * 1e5) / 1e5) : '\u2014')
        + _poiCardRow(_t('panel.savedRoutes.poiCardDist', 'From your base'), dist || '\u2014')
        + _poiCardRow(_t('panel.savedRoutes.poiCardCount', 'Places in the file'), (poi && poi.id) ? '1' : String(pois.length))
      : _poiCardRow(_t('panel.savedRoutes.poiCardFormats', 'Formats'), 'GeoJSON \u00b7 GPX')
        + _poiCardRow(_t('panel.savedRoutes.poiCardCount', 'Places in the file'), _t('panel.savedRoutes.poiCardCountAny', 'Every place it finds'))
        + _poiCardRow(_t('panel.savedRoutes.poiCardSaved', 'Already saved'), String(pois.length));
    var goLbl = isExport
      ? _t('panel.savedRoutes.poiExportGo', 'Export')
      : _t('panel.savedRoutes.poiImportGo', 'Choose a file');
    // IMPORT HAS ITS OWN CARD (user request 2026-11-27): the same shape the
    // route import uses — drop zone, format chips, browse — because an import
    // is a thing you start by pointing at a file, not a list of numbers you
    // confirm. Export keeps the stats card, where the numbers ARE the point.
    var cardInner = isExport
      ? '<div class="sr-export-card" role="dialog" aria-modal="true" aria-label="' + _esc(title) + '">'
        + '<button type="button" class="sr-card-close" data-sr-card-close aria-label="' + _esc(_t('panel.savedRoutes.poiCardClose', 'Close')) + '">\u2715</button>'
        + '<div class="sr-export-card-ico" aria-hidden="true">\uD83D\uDCE4</div>'
        + '<div class="sr-export-card-title">' + _esc(title) + '</div>'
        + '<div class="sr-export-card-sub">' + _esc(sub) + '</div>'
        + '<div class="sr-export-stats">' + stats + '</div>'
        + '<div class="sr-export-actions">'
          + '<button type="button" class="ul-cta ul-cta--ghost" data-sr-card-close>' + _esc(_t('panel.savedRoutes.poiCardCancel', 'Cancel')) + '</button>'
          + '<button type="button" class="ul-cta ul-cta--primary" id="sr-poi-file-go">' + _esc(goLbl) + '</button>'
        + '</div></div>'
      : '<div class="sr-import-card" role="dialog" aria-modal="true" aria-label="' + _esc(title) + '">'
        + '<button type="button" class="sr-card-close" data-sr-card-close aria-label="' + _esc(_t('panel.savedRoutes.poiCardClose', 'Close')) + '">\u2715</button>'
        + '<div class="sr-import-card-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 3v12"></path><path d="M8 11l4 4 4-4"></path><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"></path></svg></div>'
        + '<div class="sr-import-card-title">' + _esc(title) + '</div>'
        + '<div class="sr-import-card-sub">' + _esc(sub) + '</div>'
        + '<button type="button" class="sr-import-pick-drop" id="sr-poi-import-drop" title="' + _esc(_t('panel.savedRoutes.poiImportDropTitle', 'Drop a places file here')) + '">'
          + '<span class="sr-import-pick-drop-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg></span>'
          + '<span class="sr-import-pick-drop-txt">' + _esc(_t('panel.savedRoutes.poiImportDrop', 'Drop a places file here')) + '</span>'
        + '</button>'
        + '<div class="sr-import-pick-or">' + _esc(_t('panel.savedRoutes.poiImportOr', 'or choose a format')) + '</div>'
        + '<div class="sr-import-pick-chips">'
          + '<button type="button" class="sr-import-pick-chip" data-sr-import-pick="geojson">GeoJSON</button>'
          + '<button type="button" class="sr-import-pick-chip" data-sr-import-pick="gpx">GPX</button>'
          + '<button type="button" class="sr-import-pick-chip" data-sr-import-pick="any">' + _esc(_t('panel.savedRoutes.poiImportAny', 'Any places file')) + '</button>'
        + '</div>'
        + '<div class="sr-import-actions">'
          + '<button type="button" class="ul-cta ul-cta--ghost" data-sr-card-close>' + _esc(_t('panel.savedRoutes.poiCardCancel', 'Cancel')) + '</button>'
          + '<button type="button" class="ul-cta ul-cta--primary" id="sr-poi-file-go"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="vertical-align:-2px;margin-right:4px;"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path></svg>' + _esc(_t('panel.savedRoutes.poiImportBrowse', 'Browse files')) + '</button>'
        + '</div></div>';
    var wrap = document.createElement('div');
    wrap.id = 'sr-poi-file-card';
    wrap.className = 'sr-card-overlay';
    wrap.innerHTML = cardInner;
    document.body.appendChild(wrap);
    var keyHandler = function (e) { if (e && e.key === 'Escape') _closePoiFileCard(); };
    wrap._srKeyHandler = keyHandler;
    document.addEventListener('keydown', keyHandler);
    wrap.addEventListener('click', function (e) {
      var t = e && e.target;
      if (t === wrap) { _closePoiFileCard(); return; }
      if (t && t.closest && t.closest('[data-sr-card-close]')) { _closePoiFileCard(); return; }
      if (t && t.closest && (t.closest('#sr-poi-file-go') || t.closest('[data-sr-import-pick]') || t.closest('#sr-poi-import-drop'))) {
        _closePoiFileCard();
        if (isExport) _exportPois(poi && poi.id ? [poi] : null); else _importPois();
      }
    });
    // DROP IS A REAL DOOR (user request 2026-11-27): a file released on the
    // drop zone goes through the same `_handlePoiFile` the picker feeds, so a
    // dragged file and a browsed one cannot take different paths.
    var dropEl = wrap.querySelector('#sr-poi-import-drop');
    if (dropEl && typeof dropEl.addEventListener === 'function') {
      dropEl.addEventListener('dragover', function (e) {
        if (e && e.preventDefault) e.preventDefault();
        if (dropEl.classList) dropEl.classList.add('is-over');
      });
      dropEl.addEventListener('dragleave', function () {
        if (dropEl.classList) dropEl.classList.remove('is-over');
      });
      dropEl.addEventListener('drop', function (e) {
        if (e && e.preventDefault) e.preventDefault();
        if (dropEl.classList) dropEl.classList.remove('is-over');
        var file = e && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (!file) return;
        _closePoiFileCard();
        try { _handlePoiFile(file); } catch (_) { /* the picker's own errors surface via toast */ }
      });
    }
    var go = wrap.querySelector('#sr-poi-file-go');
    if (go && typeof go.focus === 'function') { try { go.focus(); } catch (_) {} }
    return true;
  }

  function _poiMenuItemHtml(action, icon, tint, labelKey, fallback, ariaKey, ariaFallback, shown, idEsc, danger) {
    var title = _t(labelKey, fallback);
    var aria = _t(ariaKey, ariaFallback).replace('{name}', shown);
    return '<button type="button" class="sr-poi-menu-item is-tint-' + tint + (danger ? ' is-danger' : '') + '"'
      + ' data-sr-poi-action="' + action + '" data-sr-poi-menu-id="' + idEsc + '" role="menuitem"'
      + ' title="' + _esc(title) + '" aria-label="' + _esc(aria) + '">'
      + '<span class="sr-poi-menu-ico" aria-hidden="true">' + _srSvg(icon, '') + '</span>'
      + '<span class="sr-poi-menu-txt">' + _esc(title) + '</span></button>';
  }
  function _openPoiMenu(triggerEl, id) {
    var poi = _poiById(id);
    if (!poi || !triggerEl) return false;
    _ensurePoiMenu();
    if (!_poiMenuEl) return false;
    // Toggle: the trigger's own press stops propagation, so the document's
    // outside-click closer never sees it (the activity picker's guard).
    if (_poiMenuTrigger === triggerEl && _poiMenuEl.style.display !== 'none') {
      _closePoiMenu();
      return true;
    }
    var shown = String(poi.name || '').trim() || _t('panel.savedRoutes.poiUntitled', 'Saved place');
    var idEsc = _esc(String(poi.id));
    _poiMenuTrigger = triggerEl;
    _poiMenuEl.innerHTML = ''
      + _poiMenuItemHtml('show', 'pin', 'accent',
        'panel.savedRoutes.poiShow', 'Show on the map',
        'panel.savedRoutes.poiShowAria', 'Show {name} on the map', shown, idEsc, false)
      + _poiMenuItemHtml('rename', 'edit', 'warning',
        'panel.savedRoutes.poiRename', 'Rename',
        'panel.savedRoutes.poiRenameAria', 'Rename {name}', shown, idEsc, false)
      // The library's file doors, here too (user request 2026-11-27): a place's
      // menu is where the user looks for "something about my places", and both
      // open a CARD that says what will be written or read before it happens.
      + '<div class="sr-poi-menu-divider" role="separator"></div>'
      // Export is about THIS place (user request 2026-11-27): the menu belongs
      // to one row, so it writes one place. Import is gone from here — a file
      // of places is a library action, and it lives in the filter popover.
      + _poiMenuItemHtml('export', 'download', 'info',
        'panel.savedRoutes.poiExportOne', 'Export this place',
        'panel.savedRoutes.poiExportOneAria', 'Export {name} to a file', shown, idEsc, false)
      + '<div class="sr-poi-menu-divider" role="separator"></div>'
      + _poiMenuItemHtml('delete', 'trash', 'critical',
        'panel.savedRoutes.poiDelete', 'Delete',
        'panel.savedRoutes.poiDeleteAria', 'Delete {name}', shown, idEsc, true);
    _poiMenuEl.style.display = 'flex';
    _poiMenuEl.style.flexDirection = 'column';
    var r = triggerEl.getBoundingClientRect();
    var mw = _poiMenuEl.offsetWidth;
    var mh = _poiMenuEl.offsetHeight;
    // Right-aligned to the trigger, like the route row's menu.
    var left = r.right - mw;
    var top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
    if (left < 8) left = 8;
    _poiMenuEl.style.position = 'fixed';
    _poiMenuEl.style.top = top + 'px';
    _poiMenuEl.style.left = left + 'px';
    _poiMenuEl.classList.add('open');
    triggerEl.setAttribute('aria-expanded', 'true');
    return true;
  }
  /** Run one door of the place's menu. Same handlers the three buttons used,
   *  so the menu adds a container, not a second behaviour. */
  function _runPoiAction(action, id) {
    if (!action || !id) return;
    var slotEl = _slotEl;
    if (action === 'export' || action === 'import') {
      // The card says what the file will hold before anything is written; for
      // the row's own export that card is about THIS place.
      var cardPoi = _poiById(id) || { id: id, name: '' };
      _openPoiFileCard(action, cardPoi);
      return;
    }
    if (action === 'show') {
      var poi = _poiById(id);
      if (poi && !_showPoiOnMap(poi)) {
        _toast(_t('panel.savedRoutes.poiMapUnavailable', 'The map cannot open here'), 'info');
      }
      return;
    }
    if (!slotEl) return;
    if (action === 'rename') {
      _poiRenameId = id;
      _refreshPoiPane(slotEl);
      var input = slotEl.querySelector('.sr-poi-name-input');
      if (input && typeof input.focus === 'function') { try { input.focus(); } catch (_) {} }
      return;
    }
    if (action === 'delete') _deletePoi(slotEl, id);
  }

  /** DISMISS ON AN OUTSIDE PRESS (user request 2026-11-27). The type popover
   *  lives inside a row and the pane's own handler only sees presses that
   *  bubble through it, so a tap on the map, the search bar or another card left
   *  the menu hanging open. One document listener, bound once, closes every open
   *  popover and puts its trigger's `aria-expanded` back; Escape does the same,
   *  because a menu you can only dismiss with a pointer is not dismissible on a
   *  keyboard. The trigger's own press stops propagation, so it never closes
   *  the menu it is about to open. */
  var _poiTypeOutsideBound = false;
  function _closePoiTypePops() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var pops = document.querySelectorAll('.sr-poi-type-pop');
    for (var i = 0; i < pops.length; i++) {
      if (pops[i].hidden) continue;
      pops[i].hidden = true;
      var b = pops[i].parentNode ? pops[i].parentNode.querySelector('[data-sr-poi-type-btn]') : null;
      if (b && b.setAttribute) b.setAttribute('aria-expanded', 'false');
    }
  }
  function _bindPoiTypeOutside() {
    if (_poiTypeOutsideBound || typeof document === 'undefined') return;
    _poiTypeOutsideBound = true;
    document.addEventListener('click', function (e) {
      var t = e && e.target;
      if (t && t.closest && (t.closest('.sr-poi-type-pop') || t.closest('[data-sr-poi-type-btn]'))) return;
      _closePoiTypePops();
      // The places FILTER popover closes on any outside press too (user request
      // 2026-11-27): it sits at the top of the pane, so a tap on a card, the map
      // or the sort row is exactly where a user goes next.
      if (!(t && t.closest && (t.closest('#sr-poi-filter-popover') || t.closest('#sr-poi-filter-toggle')))) {
        var fp = document.getElementById('sr-poi-filter-popover');
        if (fp && fp.classList && fp.classList.contains('open')) {
          fp.classList.remove('open');
          var ft = document.getElementById('sr-poi-filter-toggle');
          if (ft && ft.setAttribute) ft.setAttribute('aria-expanded', 'false');
        }
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e && e.key === 'Escape') _closePoiTypePops();
    });
  }

  function _bindPoiPane(slotEl) {
    var pane = slotEl.querySelector('#sr-pane-pois');
    if (!pane || typeof pane.addEventListener !== 'function') return;
    _bindPoiTypeOutside();
    pane.addEventListener('input', function (e) {
      var el = e && e.target;
      if (!el || el.id !== 'sr-poi-search') return;
      _poiQuery = el.value || '';
      // In place, never a pane rebuild: the input keeps focus and caret.
      _refreshPoiPane(slotEl);
    });
    pane.addEventListener('click', function (e) {
      var target = e && e.target;
      var closest = (target && typeof target.closest === 'function') ? target.closest.bind(target) : null;
      if (!closest) return;
      // The library's two file doors (user request 2026-11-27).
      if (closest('#sr-create-poi')) { _openPoiCreator(); return; }
      if (closest('#sr-poi-import')) { _openPoiFileCard('import'); return; }
      var poiFile = closest('[data-poi-file]');
      if (poiFile && poiFile.getAttribute) {
        var which = poiFile.getAttribute('data-poi-file');
        var fp = slotEl.querySelector('#sr-poi-filter-popover');
        if (fp) fp.classList.remove('open');
        _openPoiFileCard(which);
        return;
      }
      if (closest('#sr-poi-export')) { _openPoiFileCard('export'); return; }
      // The places' search filter popover, its own pair of nodes and its own
      // state (see _buildPoisPane): a press here never touches the route filter.
      var poiFilterToggle = closest('#sr-poi-filter-toggle');
      var poiFilterPop = slotEl.querySelector('#sr-poi-filter-popover');
      if (poiFilterToggle && poiFilterPop) {
        if (e.stopPropagation) e.stopPropagation();
        var poiOpen = !poiFilterPop.classList.contains('open');
        poiFilterPop.classList.toggle('open', poiOpen);
        poiFilterToggle.setAttribute('aria-expanded', String(poiOpen));
        return;
      }
      var poiDistBtn = closest('[data-poi-filter-dist]');
      if (poiDistBtn && poiDistBtn.getAttribute) {
        _poiMaxDistKm = parseInt(poiDistBtn.getAttribute('data-poi-filter-dist'), 10) || 0;
        if (poiFilterPop) poiFilterPop.classList.remove('open');
        _refreshPoiPane(slotEl);
        _refreshPoiFilterMarks(slotEl);
        return;
      }
      if (closest('[data-poi-clear-dist]') || closest('#sr-poi-filter-clear')) {
        _poiQuery = '';
        _poiMaxDistKm = 0;
        var poiInputEl = slotEl.querySelector('#sr-poi-search');
        if (poiInputEl) poiInputEl.value = '';
        if (poiFilterPop) poiFilterPop.classList.remove('open');
        _refreshPoiPane(slotEl);
        _refreshPoiFilterMarks(slotEl);
        return;
      }
      // The places' own sort pills: the route row's handler only owns the
      // routes, so these are read here and repaint the pane in place.
      var poiSortBtn = closest('[data-poi-sort]');
      if (poiSortBtn && poiSortBtn.getAttribute) {
        _poiSortOrder = poiSortBtn.getAttribute('data-poi-sort') || 'name';
        _refreshPoiPane(slotEl);
        return;
      }
      var menuBtn = closest('[data-sr-poi-menu]');
      if (menuBtn && menuBtn.getAttribute) {
        // Stops the press reaching the document's outside-click closer, which
        // would otherwise shut the menu in the same tick it opened.
        if (e.stopPropagation) e.stopPropagation();
        _openPoiMenu(menuBtn, menuBtn.getAttribute('data-sr-poi-menu'));
        return;
      }
      var showBtn = closest('[data-sr-poi-show]');
      if (showBtn && showBtn.getAttribute) {
        var shown = _poiById(showBtn.getAttribute('data-sr-poi-show'));
        if (shown && !_showPoiOnMap(shown)) {
          _toast(_t('panel.savedRoutes.poiMapUnavailable', 'The map cannot open here'), 'info');
        }
        return;
      }
      var renameBtn = closest('[data-sr-poi-rename]');
      if (renameBtn && renameBtn.getAttribute) {
        _poiRenameId = renameBtn.getAttribute('data-sr-poi-rename');
        _refreshPoiPane(slotEl);
        // The cursor belongs in the field that just appeared.
        var input = slotEl.querySelector('.sr-poi-name-input');
        if (input && typeof input.focus === 'function') { try { input.focus(); } catch (_) {} }
        return;
      }
      // The type picker opens, picks and closes in the pane: the write is still
      // `_setPoiType`, so the row and the map marker cannot disagree with it.
      var typeBtn = closest('[data-sr-poi-type-btn]');
      if (typeBtn) {
        if (e.stopPropagation) e.stopPropagation();
        var popEl = typeBtn.parentNode ? typeBtn.parentNode.querySelector('.sr-poi-type-pop') : null;
        var willOpen = !!(popEl && popEl.hidden);
        slotEl.querySelectorAll('.sr-poi-type-pop').forEach(function (p) {
          p.hidden = true;
          var b = p.parentNode ? p.parentNode.querySelector('[data-sr-poi-type-btn]') : null;
          if (b && b.setAttribute) b.setAttribute('aria-expanded', 'false');
        });
        if (popEl) popEl.hidden = !willOpen;
        if (typeBtn.setAttribute) typeBtn.setAttribute('aria-expanded', String(willOpen));
        return;
      }
      var typeOpt = closest('[data-sr-poi-type-set]');
      if (typeOpt && typeOpt.getAttribute) {
        if (e.stopPropagation) e.stopPropagation();
        _setPoiType(slotEl, typeOpt.getAttribute('data-sr-poi-type-set'), typeOpt.getAttribute('data-sr-poi-type-val') || '');
        return;
      }
      // The custom type's clear door, beside the place it belongs to.
      var typeClear = closest('[data-sr-poi-type-clear]');
      if (typeClear && typeClear.getAttribute) {
        if (e.stopPropagation) e.stopPropagation();
        _setPoiType(slotEl, typeClear.getAttribute('data-sr-poi-type-clear'), '');
        return;
      }
      // The place's own head button, and any press on the card that is not one
      // of its controls: both frame the place on the preview map and mark the
      // row, so the map and the list say the same thing.
      if (closest('[data-sr-poi-focus]')) {
        var headBtn = closest('[data-sr-poi-focus]');
        var headId = headBtn.getAttribute ? headBtn.getAttribute('data-sr-poi-focus') : null;
        _focusPoi(slotEl, headId);
        return;
      }
      var poiRow = closest('.sr-poi');
      if (poiRow && !closest('.sr-poi-overflow') && !closest('.sr-poi-type-row')
          && !closest('.sr-poi-name-input')) {
        var rowId = poiRow.getAttribute ? poiRow.getAttribute('data-sr-poi-id') : null;
        _focusPoi(slotEl, rowId);
        return;
      }
      var delBtn = closest('[data-sr-poi-delete]');
      if (delBtn && delBtn.getAttribute) {
        _deletePoi(slotEl, delBtn.getAttribute('data-sr-poi-delete'));
      }
    });
    pane.addEventListener('change', function (e) {
      var target = e && e.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      var id = target.getAttribute('data-sr-poi-type');
      if (id == null) return;
      _setPoiType(slotEl, id, target.value == null ? '' : String(target.value));
    });
    // Rename commits on Enter or when the field loses focus, and Escape puts
    // the old name back — the row is the editor, so leaving it is a decision.
    pane.addEventListener('keydown', function (e) {
      var target = e && e.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      var id = target.getAttribute('data-sr-poi-name');
      if (id == null) return;
      if (e.key === 'Enter') { _commitPoiRename(slotEl, id, target.value); }
      else if (e.key === 'Escape') { _poiRenameId = null; _refreshPoiPane(slotEl); }
    });
    pane.addEventListener('focusout', function (e) {
      var target = e && e.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      var id = target.getAttribute('data-sr-poi-name');
      if (id == null || !_poiRenameId) return;
      _commitPoiRename(slotEl, id, target.value);
    });
    // A CUSTOM TYPE APPLIES ON ENTER, exactly as the map's picker does: a field
    // inside a menu must not save on every keystroke, and Escape must be able
    // to put the menu away without writing anything.
    pane.addEventListener('keydown', function (e) {
      var target = e && e.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      var cid = target.getAttribute('data-sr-poi-type-custom');
      if (cid == null) return;
      if (e.key === 'Enter') {
        if (e.preventDefault) e.preventDefault();
        _setPoiType(slotEl, cid, '__custom', target.value);
      } else if (e.key === 'Escape') {
        _closePoiTypePops();
      }
    });
  }

  function bindEvents(slotEl) {
    if (!slotEl) return;

    // ── The rail's tabs + the POI list's doors (user request 2026-11-27) ──
    _bindSidebarTabs(slotEl);
    _bindPoiPane(slotEl);
    _applySidebarTab(slotEl);

    // ── Sidebar toggle ──
    // Collapse/expand is a CSS-only class toggle on .sr-sidebar (never a full
    // innerHTML rebuild). A rebuild would rescue + re-boot the Leaflet map
    // mid-width-transition, which renders the map BLANK (tiles measured at a
    // stale/mid-size). Kept the map instance alive and just invalidateSize()
    // after the width transition so tiles re-measure at the final layout.
    var toggleBtn = slotEl.querySelector('#sr-sidebar-toggle');
    var sidebarEl = slotEl.querySelector('#sr-sidebar');
    if (toggleBtn && sidebarEl) {
      toggleBtn.addEventListener('click', function () {
        _sidebarCollapsed = !_sidebarCollapsed;
        _saveSidebarState(_sidebarCollapsed);
        sidebarEl.classList.toggle('collapsed', _sidebarCollapsed);
        sidebarEl.classList.toggle('td-side-drawer--collapsed', _sidebarCollapsed);
        var layoutEl = slotEl.querySelector('.sr-body');
        if (layoutEl && layoutEl.classList) {
          layoutEl.classList.toggle('td-side-drawer-layout--collapsed', _sidebarCollapsed);
          layoutEl.classList.toggle('td-side-drawer-layout--open', !_sidebarCollapsed);
        }
        var sidebarContent = slotEl.querySelector('#sr-sidebar-content');
        if (sidebarContent) sidebarContent.hidden = !!_sidebarCollapsed;
        toggleBtn.setAttribute('aria-expanded', _sidebarCollapsed ? 'false' : 'true');
        toggleBtn.setAttribute('data-td-side-drawer', _sidebarCollapsed ? 'expand' : 'collapse');
        // Leaflet re-measures once the width transition settles (0.25s).
        if (window && window.mapLeaflet && window.mapLeaflet.mapInstance
          && typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
          var mi2 = window.mapLeaflet.mapInstance;
          [280, 380].forEach(function (ms) {
            setTimeout(function () { try { mi2.invalidateSize(); } catch (_) {} }, ms);
          });
        }
      });
    }

    // The detail section's collapse wiring retired with its control: there is
    // no toggle to bind, no class to flip and no stored preference to read, so
    // the section renders expanded and stays that way.

    // Route Details control in the stats row (user request): opens the shared
    // modal with the calculated route's steps. The modal owns its own close
    // paths (✕ / Escape / backdrop) and restores focus to this trigger, so the
    // panel binds nothing else — no page to swap, no second Escape handler.
    var detailsLink = slotEl.querySelector('#sr-route-details-link');
    if (detailsLink) {
      detailsLink.addEventListener('click', function () {
        _openRouteDetailsModal();
      });
    }

    // ── Search ──
    // Live-filter the course list IN PLACE — never a full panel rebuild. The
    // old per-keystroke _rerender() rescued + re-booted the Leaflet map and
    // rebuilt the whole view on every keystroke, which read as "invalidating
    // everything". The input stays mounted, so focus + caret are naturally
    // preserved while only the route-list region updates.
    var searchInput = slotEl.querySelector('#sr-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        _searchQuery = this.value || '';
        _renderSearchList(slotEl);
      });
    }
    // ── Filter popover (⋯) — toggle + option clicks ──
    _filterToggleEl = slotEl.querySelector('#sr-filter-toggle');
    _filterPopoverEl = slotEl.querySelector('#sr-filter-popover');
    if (_filterToggleEl && _filterPopoverEl) {
      _filterToggleEl.addEventListener('click', function (e) {
        e.stopPropagation();
        _closeOverflowOnly(); // only one popover open at a time
        var open = !_filterPopoverEl.classList.contains('open');
        _filterPopoverEl.classList.toggle('open', open);
        _filterToggleEl.setAttribute('aria-expanded', String(open));
      });
      var actOpts = _filterPopoverEl.querySelectorAll('[data-filter-activity]');
      for (var fa = 0; fa < actOpts.length; fa++) {
        actOpts[fa].addEventListener('click', function () {
          _filterActivity = this.getAttribute('data-filter-activity') || '';
          _rerender();
        });
      }
      var distOpts = _filterPopoverEl.querySelectorAll('[data-filter-dist]');
      for (var fd = 0; fd < distOpts.length; fd++) {
        distOpts[fd].addEventListener('click', function () {
          _filterMaxDist = parseInt(this.getAttribute('data-filter-dist'), 10) || 0;
          _rerender();
        });
      }
      var filterClear = slotEl.querySelector('#sr-filter-clear');
      if (filterClear) {
        filterClear.addEventListener('click', function () {
          _filterActivity = '';
          _filterMaxDist = 0;
          _rerender();
        });
      }
      // The ⋯ menu also hosts the unified route import (GPX · KML/KMZ).
      var importItem = _filterPopoverEl.querySelector('[data-action="import-route"]');
      if (importItem) {
        importItem.addEventListener('click', function () {
          _closeFilterOnly();
          _importGpxRoute();
        });
      }
    }

    // ── ⋯ route-actions menu (per course row + detail) ──
    // A single reusable floating menu is opened for whichever "⋯" trigger
    // was clicked; the trigger carries the route id.
    var overflowTriggers = slotEl.querySelectorAll('.sr-overflow-trigger');
    for (var oti = 0; oti < overflowTriggers.length; oti++) {
      (function (trigger) {
        trigger.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          _openRouteActionsMenu(trigger, trigger.getAttribute('data-route-id'));
        });
      })(overflowTriggers[oti]);
    }

    // ── editable activity badge → inline activity picker ──
    var actBadges = slotEl.querySelectorAll('.sr-badge--editable');
    for (var abi = 0; abi < actBadges.length; abi++) {
      (function (badge) {
        badge.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          _openActivityPicker(badge, badge.getAttribute('data-route-activity'));
        });
      })(actBadges[abi]);
    }

    // ── No-results: clear search + filters ──
    var noResultsClear = slotEl.querySelector('#sr-no-results-clear');
    if (noResultsClear) {
      noResultsClear.addEventListener('click', function () {
        _searchQuery = '';
        _filterActivity = '';
        _filterMaxDist = 0;
        _rerender();
      });
    }

    // ── Sort pills ──
    var sortPills = slotEl.querySelectorAll('.sr-sort-pill');
    for (var sp = 0; sp < sortPills.length; sp++) {
      // The POI pane's pills carry `data-poi-sort` and are owned by that pane's
      // handler — wiring them here too would re-sort the ROUTES on a place sort.
      if (sortPills[sp].getAttribute && sortPills[sp].getAttribute('data-poi-sort') != null) continue;
      sortPills[sp].addEventListener('click', function () {
        _sortOrder = this.getAttribute('data-sort') || 'recent';
        _rerender();
      });
    }

    // ── Course item clicks ──
    var courseItems = slotEl.querySelectorAll('.sr-course-item');
    for (var ci = 0; ci < courseItems.length; ci++) {
      courseItems[ci].addEventListener('click', function () {
        _selectedRouteId = this.getAttribute('data-route-id');
        _rerender();
      });
    }

    // ── Condensed view: featured route items (select + expand) ──
    var condItems = slotEl.querySelectorAll('.sr-cond-item');
    for (var cdi = 0; cdi < condItems.length; cdi++) {
      condItems[cdi].addEventListener('click', function () {
        _selectedRouteId = this.getAttribute('data-route-id');
        _expandToFull(slotEl);
      });
      condItems[cdi].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(); }
      });
    }

    // ── Condensed view: Open Saved Routes button → fullscreen ──
    var openFullBtn = slotEl.querySelector('#sr-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        _expandToFull(slotEl);
      });
    }

    // ── Create new route button (bottom of course list) ──
    var createRouteBtn = slotEl.querySelector('#sr-create-route');
    if (createRouteBtn) {
      createRouteBtn.addEventListener('click', function () {
        _enterDrawMode();
      });
    }
    // Empty-state actions (when no route selected but panel open)
    var emptyCreate = slotEl.querySelector('#sr-empty-create');
    if (emptyCreate) {
      emptyCreate.addEventListener('click', function () {
        _enterDrawMode();
      });
    }
    var emptyImport = slotEl.querySelector('#sr-empty-import');
    if (emptyImport) {
      emptyImport.addEventListener('click', function () {
        _importGpxRoute();
      });
    }

    // ── Drag-and-drop GPX over the empty state ──
    // User request: when there are no routes, drop a .gpx file directly on
    // the empty state to import it (same _startGpxImport path as the picker).
    // The zone is guarded against double-wiring because bindEvents re-runs on
    // every render.
    var dropZone = slotEl.querySelector('[data-sr-drop-zone]');
    if (dropZone && !dropZone.getAttribute('data-sr-drop-wired')) {
      dropZone.setAttribute('data-sr-drop-wired', '1');
      var onDragEnter = function (ev) {
        if (!_dragAllowedFile(ev)) return;
        ev.preventDefault();
        _dragDepth++;
        dropZone.classList.add('sr-drop-active');
      };
      var onDragOver = function (ev) {
        if (!_dragAllowedFile(ev)) return;
        ev.preventDefault();
        dropZone.classList.add('sr-drop-active');
      };
      var onDragLeave = function (ev) {
        _dragDepth = Math.max(0, _dragDepth - 1);
        if (_dragDepth === 0) dropZone.classList.remove('sr-drop-active');
      };
      var onDrop = function (ev) {
        _dragDepth = 0;
        dropZone.classList.remove('sr-drop-active');
        if (!_dragAllowedFile(ev)) return;
        ev.preventDefault();
        var files = ev.dataTransfer && ev.dataTransfer.files;
        var file = (files && files[0]) || null;
        if (!file) return;
        _startGpxImport(file);
      };
      dropZone.addEventListener('dragenter', onDragEnter);
      dropZone.addEventListener('dragover', onDragOver);
      dropZone.addEventListener('dragleave', onDragLeave);
      dropZone.addEventListener('drop', onDrop);
      dropZone._srDropWired = true;
    }

    // ── Empty state buttons: Create (draw mode) + Import from file ──
    var emptyCreate = slotEl.querySelector('#sr-empty-create');
    if (emptyCreate) {
      emptyCreate.addEventListener('click', function () {
        _enterDrawMode();
      });
    }
    var emptyImport = slotEl.querySelector('#sr-empty-import');
    if (emptyImport) {
      emptyImport.addEventListener('click', function () {
        _importGpxRoute();
      });
    }

    // ── View button (top-level primary action): read-only map ──
    var viewBtn = slotEl.querySelector('#sr-view-btn');
    if (viewBtn) {
      viewBtn.addEventListener('click', function () {
        _viewRoute(this.getAttribute('data-route-id'));
      });
    }

    // ── Inline rename: the route title in the detail panel. Click the pencil
    // (or the name) to swap it for a text input; Enter/blur persists, Escape
    // cancels. Persisted via the shared route-actions `rename` (same storage
    // adapter as every other route mutation) and re-rendered immediately.
    var titleRenameBtn = slotEl.querySelector('#sr-title-rename');
    var titleTextEl = slotEl.querySelector('#sr-title-text');
    var titleSel = slotEl.querySelector('#sr-detail-title');
    var _titleInputActive = false;

    function _finishTitleEdit(input) {
      if (!input) return;
      var val = input.value;
      var rid = input.getAttribute('data-route-id');
      _titleInputActive = false;
      input.remove();
      var titleBtn = slotEl.querySelector('#sr-title-rename');
      if (titleBtn) titleBtn.hidden = false;
      var textEl = slotEl.querySelector('#sr-title-text');
      if (textEl && textEl.parentNode) {
        textEl.style.display = '';
      }
      if (rid && _renameRoute(rid, val)) {
        // _renameRoute triggers host.rerender → fresh DOM; nothing more here.
      }
    }

    function _beginTitleEdit() {
      if (_titleInputActive || !titleSel) return;
      var currentText = titleTextEl ? titleTextEl.textContent.trim() : '';
      var rid = titleSel.getAttribute('data-route-id') || (editBtn && editBtn.getAttribute('data-route-id')) || '';
      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'sr-title-input';
      input.value = currentText;
      input.setAttribute('data-route-id', rid);
      input.setAttribute('maxlength', '80');
      input.setAttribute('aria-label', _t('panel.savedRoutes.rename', 'Rename route'));
      _titleInputActive = true;
      if (titleTextEl) titleTextEl.style.display = 'none';
      if (titleRenameBtn) titleRenameBtn.hidden = true;
      titleSel.appendChild(input);
      input.focus();
      input.select();
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); _finishTitleEdit(input); }
        else if (ev.key === 'Escape') { ev.preventDefault(); input.value = currentText; _finishTitleEdit(input); }
      });
      input.addEventListener('blur', function () { _finishTitleEdit(input); });
      input.addEventListener('click', function (ev) { ev.stopPropagation(); });
    }

    if (titleRenameBtn) {
      titleRenameBtn.addEventListener('click', function (ev) { ev.stopPropagation(); _beginTitleEdit(); });
    }
    if (titleTextEl) {
      titleTextEl.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var tgt = titleSel;
        var rid = (tgt && tgt.getAttribute('data-route-id')) || (editBtn && editBtn.getAttribute('data-route-id')) || '';
        if (rid) _beginTitleEdit();
      });
    }

    // ── Download map for offline use (offline-map proposal) ──
    // The shared controller binds the detail CTA itself (its own click
    // listener + toggle), so there is no per-panel wiring here.
    // Reflect REAL cache truth on the detail CTA + every visible route badge
    // (offline-map §0.5) — async, runs after render so the list items exist.
    _refreshCacheState(slotEl);

    // ── Plan Trip button ──
    // The journey itself lives in ONE place — the shared route-actions module
    // (planTripWithRoute): leave the stacked inspector overlay, flip the shell
    // into 'designing', then mount the designer one tick later WITH the route
    // as an explicit mount prop (without it the trip opened with the route
    // missing — user report), all behind the shared create-trip gate. Imported
    // by name rather than reached through a window bridge, so the CTA keeps
    // working in a sandbox where the transitional factory isn't registered.
    // The row menu's 🧭 Use in a Trip runs the SAME function (user request).
    // This handler only resolves WHICH route the CTA belongs to.
    var planBtn = slotEl.querySelector('#sr-plan-btn');
    if (planBtn) {
      planBtn.addEventListener('click', function () {
        var _planId = this.getAttribute('data-route-id') || _selectedRouteId;
        var _planRoute = _planId ? _findRoute(_planId) : null;
        _planTripWithRoute(_planRoute);
      });
    }

    // ── Draw mode: cancel button ──
    var drawCancel = slotEl.querySelector('#sr-draw-cancel');
    if (drawCancel) {
      drawCancel.addEventListener('click', _cancelDraw);
    }

    // ── Draw mode: save button ──
    var drawSave = slotEl.querySelector('#sr-draw-save');
    if (drawSave) {
      drawSave.addEventListener('click', _saveDrawRoute);
    }

    // ── Draw mode: initialize map + wire click handlers ──
    if (_drawMode) {
      _wireDrawMap();
    } else if (_selectedRouteId) {
      // Route preview map: find the selected route and draw its waypoints
      var _srRoutes = _loadRoutes();
      var _srSel = null;
      for (var rvi = 0; rvi < _srRoutes.length; rvi++) {
        if (String(_srRoutes[rvi].id) === String(_selectedRouteId)) {
          _srSel = _srRoutes[rvi];
          break;
        }
      }
      if (_srSel && _routeHasMapData(_srSel)) {
        _wirePreviewMap(_srSel);
      }
      // The shared strip does not need a drawable map: a route with stats but
      // no line geometry still reports them (and its honest empty profile state).
      if (_srSel) _wireRouteDetails(_srSel);
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     ROUTE PREVIEW — SHARED DETAILS STRIP
     ═══════════════════════════════════════════════════════════════ */

  /** Does this record carry ANY real elevation — a 3D route profile or at least
   *  one per-waypoint elevation? Drives the preview strip's honesty guard below
   *  and mirrors the detail row's own rule (which renders '--' for a 0 ascent
   *  only when nothing was ever measured). */
  function _routeHasElevationData(route) {
    var wps = (route && route.waypoints) || [];
    for (var i = 0; i < wps.length; i++) {
      if (wps[i] && typeof wps[i].elev === 'number' && isFinite(wps[i].elev)) return true;
    }
    var coords = route && route.routeFeature && route.routeFeature.geometry
      && route.routeFeature.geometry.coordinates;
    if (coords && coords.length >= 2 && coords[0] && coords[0].length >= 3) return true;
    if (typeof route.ascent === 'number' && route.ascent > 0) return true;
    if (typeof route.descent === 'number' && route.descent > 0) return true;
    return false;
  }

  /** Mount the SHARED Details-and-Elevation strip for the selected route
   *  (js/route-details.mjs — the component the Map panel mounts too).
   *
   *  The host is rebuilt by every _render, so the previous handle is destroyed
   *  first (its listeners die with the old DOM). Numbers come from the same
   *  canonical stats the detail row reads (`statsFromRoute`), and the profile
   *  from the route's own 3D geometry / per-waypoint elevation — a route with
   *  neither keeps the component's honest empty state rather than a drawn
   *  zero. `onToggle` persists the disclosure under the panel's `td_sr_*`
   *  convention. */
  function _wireRouteDetails(route) {
    _destroyRouteDetails();
    if (!route || !_slotEl || typeof _rdMount !== 'function') return;
    var host = _slotEl.querySelector('#sr-map-details');
    if (!host) return;
    var feat = route.routeFeature;
    var coords = (feat && feat.geometry && Array.isArray(feat.geometry.coordinates)
      && feat.geometry.coordinates.length >= 2) ? feat.geometry.coordinates : null;
    var stats = (typeof _rdStatsFromRoute === 'function') ? _rdStatsFromRoute(route) : null;
    // Honesty guard: a record with no elevation ANYWHERE reports no elevation —
    // the component's resting placeholders — instead of a modelled `0 m`
    // (`saveRoute` stores 0 for an unknown ascent, and a descent cannot be
    // modelled from distance at all). The detail row beside it says the same
    // thing with its own '--'.
    if (stats && !_routeHasElevationData(route)) {
      stats.ascentM = null;
      stats.descentM = null;
      stats.ascentEstimated = false;
      stats.descentEstimated = false;
    }
    _detailsHandle = _rdMount(host, {
      // No title row: the detail header above already names the route, and an
      // editable input here would read as a rename prompt.
      titleField: false,
      collapsed: _loadDetailsState(),
      stats: stats,
      coords: coords,
      waypoints: route.waypoints,
      t: _t,
      esc: _esc,
      onToggle: _saveDetailsState
    });
  }

  /** Release the shared strip's listeners (re-render, route switch, unmount). */
  function _destroyRouteDetails() {
    if (_detailsHandle && typeof _detailsHandle.destroy === 'function') {
      try { _detailsHandle.destroy(); } catch (_) { /* best-effort */ }
    }
    _detailsHandle = null;
  }

  /* ═══════════════════════════════════════════════════════════════
     ROUTE PREVIEW MAP
     ═══════════════════════════════════════════════════════════════ */

  // Initialize the inline Leaflet map (singleton #map-view-modal mounted
  // into #map-inline-container) and draw the route's waypoints + polyline.
  // Called on EVERY render that has a selected route: the first call boots the
  // map, later calls redraw + refit it (see the guard below).
  function _wirePreviewMap(route) {
    if (typeof window === 'undefined' || !window.mapLeaflet || typeof window.mapLeaflet.bootInlineMap !== 'function') return;
    // The preview is a SINGLETON map (#map-inline-container), so a second
    // selection must REDRAW on it rather than return here. This used to bail
    // out once the map had booted, which left the FIRST route's pins and line
    // on screen: tapping another course item changed the detail column while
    // the map still showed — and was still fitted to — the route before it
    // (user report: "tapping here … we need to fit all waypoints in the map
    // preview"). _drawPreviewRoute drops the previous preview group, draws the
    // new route and fits ITS bounds, so one tap re-frames the map.
    if (_previewMapInit) {
      clearTimeout(_previewMapTimer);
      if (typeof window.mapLeaflet.clearRouteOverlays === 'function') {
        try { window.mapLeaflet.clearRouteOverlays(); } catch (_) { /* best-effort */ }
      }
      _drawPreviewRoute(route);
      return;
    }
    clearTimeout(_previewMapTimer);
    _previewMapTimer = setTimeout(function () {
      // Shared boot helper (mapLeaflet.js): checks #map-inline-container,
      // calls mapLeaflet.openMap (PR-A7 deep interface), runs onReady once
      // the map exists. Home location comes from the shared resolver too
      // (no local duplicate).
      var _ml = window.mapLeaflet;
      if (!_ml || typeof _ml.bootInlineMap !== 'function') return;
      var booted = _ml.bootInlineMap({
        home: _ml.readHomeLocation(),
        // This panel draws its own waypoints in _drawPreviewRoute — don't
        // leave MapView's single-mode home pin on the map next to the route.
        skipSingleMarker: true,
        container: _slotEl && _slotEl.querySelector('#map-inline-container'),
        containerId: 'map-inline-container',
        // Caller-gone guard: stop the internal retry chain silently if this
        // panel unmounts during the boot window.
        cancelCheck: function () { return !_slotEl || !_slotEl.isConnected; },
        onReady: function () {
          // Drop every route overlay a previous consumer left on this shared
          // singleton map (the Map editor's waypoint pins/polyline above all)
          // before drawing this route's preview — otherwise opening Saved
          // Routes after editing showed the old route's waypoints too.
          if (typeof window.mapLeaflet.clearRouteOverlays === 'function') {
            try { window.mapLeaflet.clearRouteOverlays(); } catch (_) {}
          }
          _drawPreviewRoute(route);
        }
      });
      // Only mark initialized when the boot actually fired (container was
      // present) — otherwise leave the guard unset so we retry next render.
      if (booted) _previewMapInit = true;
    }, 50);
  }

  // First waypoint of the detail map preview: a START PENNANT (user report
  // 2026-11-28: the chip showed the expand arrows, which say "maximise", not
  // "this is where the route begins"). mapLeaflet.startIconSvg is the shared
  // definition the Map panel draws too. The ink matches the badge it replaces
  // (#0b0f19 on the coloured chip); the chip keeps the first-waypoint green via
  // makeWaypointMarker's colour argument. Returns null when the map helper is
  // absent — the caller then falls back to the numbered badge.
  function _previewFirstWpIcon() {
    if (typeof window === 'undefined' || !window.mapLeaflet
      || typeof window.mapLeaflet.startIconSvg !== 'function') return null;
    return window.mapLeaflet.startIconSvg({ stroke: '#0b0f19' });
  }

  // Captioned label for a preview marker (user request: tapping a saved-route
  // waypoint shows the same kind of label the Map panel shows). The body comes
  // from the SHARED builder (mapLeaflet.js) so the two surfaces agree — this
  // only resolves the preview's own name/type/role wording.
  function _previewWpLabel(wp, prev, index, total) {
    if (!wp || typeof window === 'undefined' || !window.mapLeaflet
      || typeof window.mapLeaflet.waypointTooltipHtml !== 'function') return undefined;
    // ENDPOINTS come from the waypoint's own role, not from its index: the Map
    // panel derives `type` from the routing subset, so a POI saved at either end
    // is a side note there and must not be labelled the route's start or finish
    // here either. Position remains the fallback for records saved before roles
    // existed (`rw === null`), which is why `total` is still an argument.
    var rw = (wp.type === 'origin' || wp.type === 'dest') ? wp.type : null;
    var isOrigin = rw ? rw === 'origin' : index === 0;
    var isDest = rw ? rw === 'dest' : (index === total - 1 && total >= 2);
    var roleLabel = isOrigin
      ? _t('panel.map.startWaypoint', 'Start')
      : (isDest
        ? _t('panel.map.destinationWaypoint', 'Destination')
        : (_t('panel.map.waypointLabel', 'Waypoint') + ' ' + (index + 1)));
    // Point types are stored as a key ('water_source') on this surface (the
    // Map panel owns the icon/translated catalog), so humanise the key and let
    // an explicit custom name win.
    var typeLabel = '';
    if (wp.customPointType && String(wp.customPointType).trim()) typeLabel = String(wp.customPointType).trim();
    else if (wp.pointType) typeLabel = String(wp.pointType).replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    if (!typeLabel) typeLabel = roleLabel;
    return window.mapLeaflet.waypointTooltipHtml({
      name: wp.name || roleLabel,
      type: typeLabel,
      lat: wp.lat,
      lon: wp.lon,
      distanceKm: (prev && typeof prev.lat === 'number' && typeof prev.lon === 'number')
        ? _haversineKm(prev.lat, prev.lon, wp.lat, wp.lon) : null,
      elev: typeof wp.elev === 'number' ? wp.elev : null,
      prevElev: (prev && typeof prev.elev === 'number') ? prev.elev : null
    });
  }

  // Draw numbered waypoint markers + connecting polyline, fit bounds.
  /** The user's saved places, resolved through their ONE owner. Empty when the
   *  seams are absent (classic harness, signed-out shell) — a preview or a row
   *  without POIs is a smaller loss than a panel that throws. */
  function _savedPois() {
    var store = null;
    try {
      // The import is stripped by the classic vm harness, so the binding can be
      // genuinely missing — `typeof` is the safe probe.
      if (typeof getPoiStore === 'function') store = getPoiStore();
    } catch (_) { store = null; }
    if (!store || typeof store.snapshot !== 'function') return [];
    try { return store.snapshot().pois || []; } catch (_) { return []; }
  }

  /* ═══════════════════════════════════════════════════════════════
     THE POI TAB (user request 2026-11-27)
     The rail listed routes only, so the user's own places had no management
     surface outside the Map panel. This tab lists EVERY saved place and the
     three doors that manage one — show, rename, delete — through PoiStore's
     own API (add/update/remove). It reads and writes nothing directly: the
     cache key belongs to that store (AGENTS §4.3).
     ═══════════════════════════════════════════════════════════════ */

  /** The store handle, tolerating a classic harness where the import was
   *  stripped — `typeof` is the safe probe. */
  function _poiStoreHandle() {
    try {
      if (typeof getPoiStore === 'function') return getPoiStore();
    } catch (_) { /* no store in this environment */ }
    return null;
  }

  /* ═══════════════════════════════════════════════════════════════
     LIVE PLACES (user report 2026-11-28: "any change should update [the
     pin] automatically")
     The pins, the list and its counts are all views of ONE store, so they
     subscribe to it instead of only repainting after this panel's own
     writes: a place renamed or re-typed in the Map panel (or replayed from
     the outbox) now reaches the rail with no re-open. Re-rendering the
     panel is NOT how this refreshes — that would tear down the map the
     user is looking at — so the pins and the places pane are patched in
     place. */
  var _poiStoreUnsub = null;
  function _subscribePoiStore() {
    if (_poiStoreUnsub) return;
    var store = _poiStoreHandle();
    if (!store || typeof store.subscribe !== 'function') return;
    try {
      var off = store.subscribe(function () {
        _refreshPreviewPoiPins();
        // A row whose name is OPEN for editing keeps its input: a store
        // notification (an outbox flush, another surface's write) must not
        // swallow what the user is typing.
        if (_slotEl && !_poiRenameId) {
          try { _refreshPoiPane(_slotEl); } catch (_) { /* pane not painted */ }
        }
      });
      if (typeof off === 'function') _poiStoreUnsub = off;
    } catch (_) { /* no store in this environment */ }
  }
  function _unsubscribePoiStore() {
    if (!_poiStoreUnsub) return;
    try { _poiStoreUnsub(); } catch (_) { /* already gone */ }
    _poiStoreUnsub = null;
  }

  /** The place's TYPE in the same words the Map panel uses: the label the user
   *  typed when they made a custom type, else the catalog's translated name,
   *  else nothing (the neutral location pin is not a POI type). */
  function _poiTabTypeLabel(poi) {
    if (!poi) return '';
    var custom = poi.customPointType && String(poi.customPointType).trim();
    if (custom) return custom;
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var built = null;
    try { built = (helpers && typeof helpers.pointType === 'function') ? helpers.pointType(poi.pointType) : null; } catch (_) { built = null; }
    if (!built || built.key === 'location') return '';
    return _t(built.labelKey, built.key);
  }

  /** A place's icon + tint: the type's own glyph when it has a built-in type,
   *  and the neutral pin otherwise. A custom type is still a place the user
   *  named, so it keeps the pin (its label already says what it is). */
  var _POI_TYPE_VISUALS = {
    landmark: { svg: 'landmark', tint: 'accent' },
    water: { svg: 'water', tint: 'info' },
    shelter: { svg: 'shelter', tint: 'success' },
    food: { svg: 'food', tint: 'warning' },
    summit: { svg: 'summit', tint: 'purple' },
    trailhead: { svg: 'trailhead', tint: 'success' },
    hazard: { svg: 'hazard', tint: 'critical' }
  };
  function _poiTypeVisual(poi) {
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var built = null;
    try { built = (helpers && typeof helpers.pointType === 'function') ? helpers.pointType(poi.pointType) : null; } catch (_) { built = null; }
    var key = (built && built.key) ? built.key : '';
    return _POI_TYPE_VISUALS[key] || { svg: 'pin', tint: '' };
  }

  /** How far a place is from the walker's base — the one reference the app
   *  already knows about them (user request 2026-11-27: "it should say how far
   *  it is from the user base"). '' when there is no base or no coordinate:
   *  a distance from nowhere is not a distance. */
  function _readHomeBase() {
    // Canonical store first (writes user_location_coords / _name).
    try {
      var store = (typeof window !== 'undefined') ? window.globalLocationStore : null;
      if (store && typeof store.getHomeLocationFlat === 'function') {
        var loc = store.getHomeLocationFlat();
        if (loc && loc.lat != null && loc.lon != null) {
          return { lat: Number(loc.lat), lon: Number(loc.lon) };
        }
      }
    } catch (_) {}
    // Legacy fallback, same pair FavouritesPanel reads.
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem('td_home_location') : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.lat != null && parsed.lon != null) {
          return { lat: Number(parsed.lat), lon: Number(parsed.lon) };
        }
      }
    } catch (_) {}
    return null;
  }
  /** How far a place is from the base, in km — or null when either end is
   *  unknown. The row's caption and the Distance sort read the SAME number, so
   *  the order can never disagree with the "x from your base" text. */
  function _poiDistanceKm(poi) {
    var lat = Number(poi && poi.lat);
    var lon = Number(poi && poi.lon);
    if (!isFinite(lat) || !isFinite(lon)) return null;
    var home = _readHomeBase();
    if (!home || !isFinite(home.lat) || !isFinite(home.lon)) return null;
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var km = null;
    try {
      if (helpers && typeof helpers.haversineKm === 'function') {
        km = helpers.haversineKm(home.lat, home.lon, lat, lon);
      }
    } catch (_) { km = null; }
    return (km == null || !isFinite(km)) ? null : km;
  }

  function _poiDistanceFromBase(poi) {
    var km = _poiDistanceKm(poi);
    if (km == null) return '';
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var distText = '';
    try {
      if (helpers && typeof helpers.fmtRouteDist === 'function') distText = helpers.fmtRouteDist(km);
    } catch (_) { distText = ''; }
    if (!distText) distText = (Math.round(km * 10) / 10) + ' km';
    return _t('panel.savedRoutes.poiFromBase', '{d} from your base').replace('{d}', distText);
  }

  /** The type picker: the built-in catalog, with the place's own custom label
   *  kept as an unselectable "current" option so choosing a built-in type is
   *  an explicit act and the row never lies about what it is. */
  // STROKE, NOT EMOJI (user request 2026-11-27: "we need stroke svgs for the
  // popover options"). The catalog's own icon field is an emoji; the picker
  // draws the same eight meanings as line art at 1em, so the menu reads as one
  // set with every other icon in the rail.
  var _POI_TYPE_SVG = {
    '': '<circle cx="12" cy="12" r="7"></circle>',
    landmark: '<path d="M4 21h16"></path><path d="M6 21V9l6-5 6 5v12"></path><path d="M10 21v-6h4v6"></path>',
    water: '<path d="M12 3.5c3.2 3.6 5 6.4 5 8.9a5 5 0 0 1-10 0c0-2.5 1.8-5.3 5-8.9z"></path>',
    shelter: '<path d="M3 11 12 3l9 8"></path><path d="M5 10v10h14V10"></path><path d="M10 20v-6h4v6"></path>',
    food: '<path d="M7 3v8"></path><path d="M5 3v4a2 2 0 0 0 4 0V3"></path><path d="M7 11v10"></path><path d="M16 3c1.4 1.6 2 3.6 2 6s-.6 3-2 3"></path><path d="M16 12v9"></path>',
    summit: '<path d="m3 19 6-11 3 5 2-3 7 9H3z"></path>',
    trailhead: '<path d="M6 21V4"></path><path d="M6 4h11l-2 4 2 4H6"></path>',
    hazard: '<path d="M12 4 2.5 20h19L12 4z"></path><path d="M12 10v4"></path><path d="M12 17h.01"></path>'
  };
  function _poiTypeSvg(key) {
    // ONE SOURCE (user request 2026-11-27): the catalog in RouteUiHelpers owns
    // the glyph and the tint; this rail only draws them. The local table is a
    // harness-time fallback for a shell that has not loaded the shared module.
    var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RU && typeof RU.pointTypeSvgHtml === 'function') {
      var shared = RU.pointTypeSvgHtml(key, 14);
      if (shared) {
        // Glyph in its type's tint, label in the row's own colour.
        return '<span class="sr-poi-type-ico" style="color:' + _esc(_poiTypeTint(key)) + '">' + shared + '</span>';
      }
    }
    var body = _POI_TYPE_SVG[key] || _POI_TYPE_SVG[''];
    return '<svg class="ul-ico-svg sr-poi-type-ico" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';
  }

  /** The type's family colour, from the same catalog (inline custom properties
   *  beat the class table, so a new type needs no CSS edit to be tinted). */
  function _poiTypeTint(key) {
    var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RU && typeof RU.pointTypeTint === 'function') return RU.pointTypeTint(key || '');
    return '#94a3b8';
  }

  function _poiTabTypeSelect(poi) {
    var helpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var types = (helpers && Array.isArray(helpers.POINT_TYPES)) ? helpers.POINT_TYPES : [];
    var idEsc = _esc(String(poi && poi.id != null ? poi.id : ''));
    var custom = poi && poi.customPointType && String(poi.customPointType).trim();
    var current = custom ? '__custom' : String(poi.pointType || '');
    var currentLbl = custom
      ? custom
      : (current ? _t('panel.map.pointType' + current.charAt(0).toUpperCase() + current.slice(1), current) : _t('panel.savedRoutes.poiTypeNone', 'No type'));
    // A native <select> can only offer text options, so the menu is a button +
    // popover: same catalogue, same `_setPoiType` write, one row taller than the
    // old control only while it is open.
    //
    // THE POPOVER IS THE MAP'S PICKER (user request 2026-11-29: "we need this
    // popover here: when tapping here"). The rail's menu was a bare list — no
    // heading, no type grid, no way to name a type the catalogue does not have
    // — while the map's waypoint picker next door already had all three. The
    // same `.mp-wp-type-*` markup is rendered here (MapPanel.css owns its look,
    // including the single-column grid inside `.sr-poi-type-pop`), so the two
    // surfaces cannot drift and a custom type finally has a home in the rail.
    var pickerLabel = _t('panel.map.chooseType', 'Waypoint type');
    var optHtml = function (key, label) {
      var on = !custom && String(poi.pointType || '') === key;
      return '<button type="button" class="mp-wp-type-opt sr-poi-type-opt' + (on ? ' active' : '') + '"'
        // …and the key on the element, which is what the shared CSS tints by.
        + ' data-point-type-key="' + _esc(key) + '"'
        + ' data-sr-poi-type-set="' + idEsc + '" data-sr-poi-type-val="' + _esc(key) + '"'
        + ' role="menuitemradio" aria-checked="' + (on ? 'true' : 'false') + '"'
        + ' title="' + _esc(label) + '">'
        + '<span class="mp-wp-type-opt-ico">' + _poiTypeSvg(key) + '</span>'
        + '<span class="mp-wp-type-opt-label">' + _esc(label) + '</span></button>';
    };
    // ORDERED BY NAME (user request 2026-11-27), in the reader's own language:
    // the catalog's order is the map's legend, not a menu's. "Sin tipo" stays
    // first because it is the empty choice, not a type.
    var sorted = types.filter(function (t) { return t && t.key !== 'location'; }).slice()
      .sort(function (a, b) {
        var al = String(_t(a.labelKey, a.key)).toLowerCase();
        var bl = String(_t(b.labelKey, b.key)).toLowerCase();
        return al < bl ? -1 : (al > bl ? 1 : 0);
      });
    var gridHtml = optHtml('', _t('panel.savedRoutes.poiTypeNone', 'No type'));
    for (var i = 0; i < sorted.length; i++) {
      gridHtml += optHtml(sorted[i].key, _t(sorted[i].labelKey, sorted[i].key));
    }
    var customPlaceholder = _t('panel.map.customTypePlaceholder', 'Custom type…');
    return '<button type="button" class="sr-poi-type-btn' + (custom ? ' is-custom' : '') + '"'
      + ' data-sr-poi-type-btn="' + idEsc + '" aria-haspopup="true" aria-expanded="false"'
      // Escaped part by part: the type name is a place's own label, and it must
      // not be able to end the attribute it sits in.
      + ' aria-label="' + _esc(_t('panel.savedRoutes.poiTypeAria', 'Type of this place')) + ': ' + _esc(currentLbl) + '">'
      + _poiTypeSvg(custom ? '' : current) + '<span class="sr-poi-type-val">' + _esc(currentLbl) + '</span>'
      + '<svg class="ul-ico-svg sr-poi-type-caret" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"></path></svg>'
      + '</button>'
      + '<div class="sr-poi-type-pop" hidden>'
        + '<div class="mp-wp-type-picker-label">' + _esc(pickerLabel) + '</div>'
        + '<div class="mp-wp-type-grid" role="radiogroup" aria-label="' + _esc(pickerLabel) + '">'
        + gridHtml
        + '</div>'
        + '<div class="mp-wp-type-custom-row">'
        + '<input type="text" class="mp-wp-type-custom-input" data-sr-poi-type-custom="' + idEsc + '"'
          + ' placeholder="' + _esc(customPlaceholder) + '" value="' + _esc(custom || '') + '" maxlength="40"'
          + ' aria-label="' + _esc(customPlaceholder) + '">'
        // A custom type is a WRITE, so it gets the same clear door the map
        // picker has instead of a dead "active" row nobody could undo.
        + (custom ? '<button type="button" class="mp-wp-type-clear" data-sr-poi-type-clear="' + idEsc + '"'
          + ' title="' + _esc(_t('panel.map.clearType', 'Clear type')) + '"'
          + ' aria-label="' + _esc(_t('panel.map.clearType', 'Clear type')) + '">\u2715</button>' : '')
        + '</div>'
      + '</div>';
  }

  /** One place: what it is, what it is called, and its doors. */
  function _buildPoiRow(poi) {
    var id = String(poi && poi.id != null ? poi.id : '');
    var idEsc = _esc(id);
    var name = String((poi && poi.name) || '').trim();
    var fallback = _t('panel.savedRoutes.poiUntitled', 'Saved place');
    var shown = name || fallback;
    var editing = !!(_poiRenameId && String(_poiRenameId) === id);
    var typeTxt = _poiTabTypeLabel(poi);
    var nameHtml = editing
      ? '<input type="text" class="sr-poi-name-input" data-sr-poi-name="' + idEsc + '"'
        + ' value="' + _esc(name) + '" aria-label="' + _esc(_t('panel.savedRoutes.poiNameAria', 'Name of this place')) + '">'
      : '<div class="sr-poi-name">' + _esc(shown) + '</div>';
    // NO TYPE LABEL IN THE META (user request 2026-11-27: redundant — the type
    // picker sits directly under the name and states it). The meta keeps the
    // one thing the picker does not say: how far it is.
    var metaHtml = '';
    // The one reference the app has about the walker: how far this place is
    // from their base. Absent (not "0 km") when either end is unknown.
    var distTxt = _poiDistanceFromBase(poi);
    var distHtml = distTxt ? '<span class="sr-poi-dist">' + _esc(distTxt) + '</span>' : '';
    var vis = _poiTypeVisual(poi);
    // THE TYPE'S OWN COLOUR (user request 2026-11-27): the card's left line is
    // tinted by what the place IS, so a list of places reads by kind before any
    // label is parsed. Unknown/custom types keep the quiet neutral.
    var tintKey = String(poi.pointType || '').replace(/[^a-z]/g, '');
    return '<div class="sr-poi sr-poi--type-' + (tintKey || 'none') + (editing ? ' is-editing' : '') + '"'
      + ' style="--sr-poi-tint:' + _esc(_poiTypeTint(tintKey)) + '" data-sr-poi-id="' + idEsc + '">'
      // THE WHOLE HEAD IS THE DOOR (user request 2026-11-27: "make the whole
      // tappable, not just the name"). Icon + name + meta are one real button,
      // so the empty space to the right of a short name is a target too, and the
      // keyboard reaches it like any button. While renaming it stays a plain
      // group: a text field inside a button is not markup a parser honours.
      + (editing
        ? '<span class="sr-poi-ico' + (vis.tint ? ' is-tint-' + vis.tint : '') + '" aria-hidden="true">' + _srSvg(vis.svg, '📍') + '</span>'
          + '<div class="sr-poi-body">' + nameHtml
            + '<div class="sr-poi-meta">' + metaHtml + distHtml + '</div>'
          + '</div>'
        : '<button type="button" class="sr-poi-hit" data-sr-poi-focus="' + idEsc + '"'
          + ' aria-label="' + _esc(_t('panel.savedRoutes.poiCenterAria', 'Centre {name} on the map').replace('{name}', shown)) + '">'
          + '<span class="sr-poi-ico' + (vis.tint ? ' is-tint-' + vis.tint : '') + '" aria-hidden="true">' + _srSvg(vis.svg, '📍') + '</span>'
          + '<div class="sr-poi-body">' + nameHtml
            + '<div class="sr-poi-meta">' + metaHtml + distHtml + '</div>'
          + '</div>'
        + '</button>')
      // One ⋯ per place, the same grammar as a route row (user request
      // 2026-11-27: "the ctas could be all put in a popover"). Three always-
      // visible buttons in a rail-width row left the name almost no room.
      + '<button type="button" class="sr-poi-overflow" data-sr-poi-menu="' + idEsc + '"'
        + ' aria-haspopup="true" aria-expanded="false"'
        + ' title="' + _esc(_t('panel.savedRoutes.poiActions', 'Actions for this place')) + '"'
        + ' aria-label="' + _esc(_t('panel.savedRoutes.poiActionsAria', 'Actions for {name}').replace('{name}', shown)) + '">⋯</button>'
      + '<div class="sr-poi-type-row">' + _poiTabTypeSelect(poi) + '</div>'
      + '</div>';
  }

  /** The place's newest known stamp. The store keeps the server's
   *  `updatedAt`/`createdAt` (see PoiStore.pickPoiFields); a record cached by an
   *  older build has neither, and sorts as "oldest" rather than being dropped. */
  function _poiRecency(poi) {
    var stamp = (poi && (poi.updatedAt || poi.createdAt)) || '';
    var ms = Date.parse(stamp);
    return isFinite(ms) ? ms : 0;
  }

  /** The pressed radius option and the toggle's "filter is on" mark, painted
   *  from state after a press so the popover cannot describe an older radius. */
  function _refreshPoiFilterMarks(slotEl) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var opts = slotEl.querySelectorAll('[data-poi-filter-dist]');
    for (var i = 0; i < opts.length; i++) {
      var km = parseInt(opts[i].getAttribute('data-poi-filter-dist'), 10) || 0;
      if (opts[i].classList) opts[i].classList.toggle('active', km === _poiMaxDistKm);
    }
    var toggle = slotEl.querySelector('#sr-poi-filter-toggle');
    if (toggle && toggle.classList) toggle.classList.toggle('active', _poiMaxDistKm > 0);
  }

  function _buildPoiListRows(pois) {
    var rowsIn = (pois || []).slice();
    var q = String(_poiQuery || '').trim().toLowerCase();
    if (q) {
      rowsIn = rowsIn.filter(function (p) {
        return String((p && p.name) || '').toLowerCase().indexOf(q) !== -1;
      });
    }
    if (_poiMaxDistKm > 0) {
      // A place with no known distance cannot prove it is within the radius, so
      // the filter excludes it rather than guessing a position for it.
      rowsIn = rowsIn.filter(function (p) {
        var k = _poiDistanceKm(p);
        return k != null && k <= _poiMaxDistKm;
      });
    }
    var list = rowsIn.sort(function (a, b) {
      var an = String((a && a.name) || '').toLowerCase();
      var bn = String((b && b.name) || '').toLowerCase();
      if (_poiSortOrder === 'recent') {
        var ar = _poiRecency(a);
        var br = _poiRecency(b);
        if (ar !== br) return br - ar;
      } else if (_poiSortOrder === 'distance') {
        // A place with no known distance sinks below the ones that have one
        // (the caption says nothing, so it cannot claim a position either).
        var ad = _poiDistanceKm(a);
        var bd = _poiDistanceKm(b);
        if (ad == null && bd != null) return 1;
        if (bd == null && ad != null) return -1;
        if (ad != null && bd != null && ad !== bd) return ad - bd;
      }
      // Name is both the default order and the tiebreak of the other two, so
      // equal stamps/distances still read alphabetically.
      if (an === bn) return 0;
      return an < bn ? -1 : 1;
    });
    if (!list.length) return '';
    var out = '';
    for (var i = 0; i < list.length; i++) out += _buildPoiRow(list[i]);
    return out;
  }

  /** One empty state, two meanings (user request 2026-11-27): a vault with no
   *  places and a query that matches none are different facts, and saying "no
   *  places yet" to someone who has forty of them reads as lost data. */
  function _poiEmptyHtml() {
    var filtered = String(_poiQuery || '').trim() !== '' || _poiMaxDistKm > 0;
    return '<div class="sr-pois-empty">'
      + _esc(filtered
        ? _t('panel.savedRoutes.poiNoMatches', 'No places match this search.')
        : _t('panel.savedRoutes.poisEmpty', 'No saved places yet — add them from the map.'))
      + '</div>';
  }

  function _buildPoisPane() {
    var pois = _savedPois();
    var rows = _buildPoiListRows(pois);

    return '<div class="sr-pois-pane" id="sr-pane-pois" data-sr-pane="pois"'
      + (_sidebarTab === 'pois' ? '' : ' hidden') + '>'
      // THE HEAD IS GONE (user request 2026-11-27). "Tus lugares", its import/
      // export buttons and its count were a second toolbar for a pane whose own
      // tabs already count the places; the file doors live in the filter
      // popover above, beside the radius they belong with.
      // A place list you cannot search is a list you scroll (user request
      // 2026-11-27). Same bar the courses use, its own ids and its own state:
      // typing here narrows places only, and the radius options are the same
      // five the route filter offers.
      + '<div class="sr-search-bar sr-search-bar--pois" data-sr-pane="pois" id="sr-poi-search-bar">'
        + '<div class="sr-search-wrap">'
          + '<span class="search-ico" aria-hidden="true">' + _srSvg('search', '\uD83D\uDD0D') + '</span>'
          + '<input type="text" id="sr-poi-search" autocomplete="off"'
            + ' placeholder="' + _esc(_t('panel.savedRoutes.poiSearch', 'Search places…')) + '"'
            + ' aria-label="' + _esc(_t('panel.savedRoutes.poiSearchAria', 'Search saved places')) + '"'
            + ' value="' + _esc(_poiQuery) + '">'
        + '</div>'
        + '<div class="sr-filter-wrap">'
          + '<button type="button" class="sr-filter-toggle' + (_poiMaxDistKm > 0 ? ' active' : '') + '"'
            + ' id="sr-poi-filter-toggle" aria-label="' + _esc(_t('panel.savedRoutes.poiFilterMore', 'More filters')) + '"'
            + ' title="' + _esc(_t('panel.savedRoutes.poiFilterMore', 'More filters')) + '"'
            + ' aria-haspopup="true" aria-expanded="false">'
            + '<span class="sr-filter-toggle-ico" aria-hidden="true">\u22EF</span></button>'
          + '<div class="sr-filter-popover" id="sr-poi-filter-popover">'
            + '<div class="sr-popover-section">'
              + '<div class="sr-popover-label">' + _esc(_t('panel.savedRoutes.filterDistance', 'Distance')) + '</div>'
              + '<div class="sr-popover-options">'
                + [_t('panel.savedRoutes.any', 'Any')].map(function (lbl) {
                  return '<button type="button" class="sr-popover-option' + (_poiMaxDistKm === 0 ? ' active' : '') + '" data-poi-filter-dist="0">' + _esc(lbl) + '</button>';
                }).join('')
                + [5, 10, 25, 50].map(function (km) {
                  return '<button type="button" class="sr-popover-option' + (_poiMaxDistKm === km ? ' active' : '') + '" data-poi-filter-dist="' + km + '">\u2264 ' + km + ' km</button>';
                }).join('')
              + '</div>'
            + '</div>'
            + '<div class="sr-popover-divider"></div>'
            + '<button type="button" class="sr-popover-clear" id="sr-poi-filter-clear">'
              + _esc(_t('panel.savedRoutes.poiClearFilters', 'Clear filters')) + '</button>'
            // The library's file doors, where the routes popover keeps its own
            // import (user request 2026-11-27). Same handlers as the head
            // buttons, so the two doors cannot drift apart.
            + '<div class="sr-popover-divider"></div>'
            + '<button type="button" class="sr-popover-action" id="sr-poi-import-pop" data-poi-file="import">'
              + _srSvg('upload', '\uD83D\uDCE5') + ' '
              + _esc(_t('panel.savedRoutes.poiImport', 'Import places')) + '</button>'
            + '<button type="button" class="sr-popover-action" id="sr-poi-export-pop" data-poi-file="export">'
              + _srSvg('download', '\uD83D\uDCE4') + ' '
              + _esc(_t('panel.savedRoutes.poiExport', 'Export places')) + '</button>'
          + '</div>'
        + '</div>'
      + '</div>'
      // A FILTER IN FORCE SAYS SO (user request 2026-11-27): a radius typed
      // into a popover is invisible once the popover closes, and a short list
      // then reads as missing places. The note names the radius and offers the
      // one press that drops it.
      + (_poiMaxDistKm > 0
        ? '<div class="sr-poi-filter-note" role="status">'
          + '<span class="sr-poi-filter-note-ico" aria-hidden="true">' + _srSvg('filter', '\u25BC') + '</span>'
          + '<span class="sr-poi-filter-note-txt">'
            + _esc(_t('panel.savedRoutes.poiFilterNote', 'Showing places within {km} km').replace('{km}', String(_poiMaxDistKm)))
          + '</span>'
          + '<button type="button" class="sr-poi-filter-note-clear" data-poi-clear-dist>'
            + _esc(_t('panel.savedRoutes.poiFilterNoteClear', 'Show all')) + '</button>'
        + '</div>'
        : '')
      // The routes pane has had a sort row since it shipped; the places list
      // was stuck in one order (alphabetical). Same three choices, same pills,
      // its own state (`_poiSortOrder`), so sorting routes never moves a place
      // and vice versa (user request 2026-11-27).
      + '<div class="sr-sort-row sr-sort-row--pois" id="sr-poi-sort">'
        + '<span>' + _t('panel.savedRoutes.sort', 'Sort:') + '</span>'
        + '<button type="button" class="sr-sort-pill' + (_poiSortOrder === 'recent' ? ' active' : '') + '" data-poi-sort="recent">' + _t('panel.savedRoutes.sortRecent', 'Recent') + '</button>'
        + '<button type="button" class="sr-sort-pill' + (_poiSortOrder === 'name' ? ' active' : '') + '" data-poi-sort="name">' + _t('panel.savedRoutes.sortName', 'Name') + '</button>'
        + '<button type="button" class="sr-sort-pill' + (_poiSortOrder === 'distance' ? ' active' : '') + '" data-poi-sort="distance">' + _t('panel.savedRoutes.sortDistance', 'Distance') + '</button>'
      + '</div>'
      + '<div class="sr-poi-list" id="sr-poi-list">' + (rows || _poiEmptyHtml()) + '</div>'
      // The places rail gets the routes rail's own footer CTA (user request
      // 2026-11-27): pinned under the list, same .ul-cta--solid grammar, and it
      // opens the full map on the Puntos tab so a new place is drawn where the
      // map already puts it.
      + '<button type="button" class="ul-cta ul-cta--solid sr-create-poi-btn"'
        + ' id="sr-create-poi" data-sr-pane="pois">\uFF0B '
        + _esc(_t('panel.savedRoutes.poiNew', 'New Place')) + '</button>'
      + '</div>';
  }

  /** The rail's tabs, modelled on the Map panel's Stops/POIs pair: role=tablist,
   *  a real selected tab, and counts that say how much sits behind each one. */
  function _buildSidebarTabs(routeCount) {
    var poiCount = _savedPois().length;
    var routesActive = _sidebarTab !== 'pois';
    var lbl = function (key, fb) { return _esc(_t(key, fb)); };
    return '<div class="sr-tabs" role="tablist" aria-label="' + _esc(_t('panel.savedRoutes.tablistLabel', 'Saved items')) + '">'
      + '<button type="button" class="sr-tab' + (routesActive ? ' active' : '') + '"'
        + ' id="sr-tab-routes" role="tab" aria-selected="' + routesActive + '" aria-controls="sr-pane-routes"'
        + ' tabindex="' + (routesActive ? '0' : '-1') + '" data-sr-tab="routes">'
        + '<span class="sr-tab-label">' + lbl('panel.savedRoutes.tabRoutes', 'Routes') + '</span>'
        + '<span class="sr-tab-count">' + routeCount + '</span></button>'
      + '<button type="button" class="sr-tab' + (routesActive ? '' : ' active') + '"'
        + ' id="sr-tab-pois" role="tab" aria-selected="' + (!routesActive) + '" aria-controls="sr-pane-pois"'
        + ' tabindex="' + (routesActive ? '-1' : '0') + '" data-sr-tab="pois">'
        + '<span class="sr-tab-label">' + lbl('panel.savedRoutes.tabPois', 'POIs') + '</span>'
        + '<span class="sr-tab-count">' + poiCount + '</span></button>'
      + '</div>';
  }

  /** Saved POIs to draw under the preview, filtered by the shared helper (valid
   *  coordinates, no duplicates of the route's own stops). */
  function _previewPois(wps) {
    var helpers = window.RouteUiHelpers;
    if (!helpers || typeof helpers.previewPois !== 'function') return [];
    return helpers.previewPois(_savedPois(), wps);
  }

  /** The "POIs nearby" truth: how many saved places sit within the SHARED
   *  radius of any of this route's stops, and how that radius is phrased. Both
   *  the distance and the counting come from `RouteUiHelpers`, so the Nearby
   *  Trails card and this row can never disagree about what "nearby" means. */
  function _poisNearby(wps) {
    var helpers = window.RouteUiHelpers;
    var maxKm = (helpers && typeof helpers.POI_NEARBY_MAX_KM === 'number')
      ? helpers.POI_NEARBY_MAX_KM : 2;
    var metres = String(Math.round(maxKm * 1000));
    var hits = (helpers && typeof helpers.routePoisNearby === 'function')
      ? helpers.routePoisNearby(wps, _savedPois()) : [];
    var text;
    if (!hits.length) {
      text = _t('panel.savedRoutes.poisNearbyNone', 'None within {m} m').replace('{m}', metres);
    } else if (hits.length === 1) {
      text = _t('panel.savedRoutes.poisNearbyOne', '1 within {m} m').replace('{m}', metres);
    } else {
      text = _t('panel.savedRoutes.poisNearbyCount', '{n} within {m} m')
        .replace('{n}', String(hits.length)).replace('{m}', metres);
    }
    return { count: hits.length, text: text };
  }

  /** A saved POI's pin: the stroke marker glyph in the panel's violet, so a
   *  place reads as context and never as a route stop (those are numbered). */
  /** The preview pin DRAWS THE PLACE's OWN TYPE (user request 2026-11-27: it
   *  showed one generic droplet for every place). Glyph and tint come from the
   *  shared catalog; the chip's tint arrives through the same
   *  `.sr-poi--type-*` custom property the row's left line uses. */
  function _previewPoiPinHtml(poi) {
    var key = String((poi && poi.pointType) || '').replace(/[^a-z]/g, '');
    return '<span aria-hidden="true" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:'
      + _esc(_poiTypeTint(key)) + ';">'
      + _poiTypeSvg(key)
      + '</span>';
  }

  /** Redraw the preview's place pins from the CURRENT store snapshot — the
   *  pins draw each place's own TYPE glyph and tint, so a type (or name) change
   *  that did not repaint left the old glyph on the map while the row said
   *  otherwise (user report 2026-11-28: "any change should update [it]
   *  automatically"). The waypoints come from the route the preview is showing,
   *  so no route has to be re-selected to get here. `_srPreviewGroup` is this
   *  panel's live preview on the SHARED map: when it is absent — no route
   *  selected yet, or another surface has since opened the map and cleared the
   *  route overlays — there are no pins of ours to update, so nothing is
   *  painted. */
  function _refreshPreviewPoiPins() {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    var mi = ml && ml.mapInstance;
    if (!_slotEl || !mi || !mi._srPreviewGroup) return;
    var routes = _loadRoutes();
    var route = null;
    for (var i = 0; i < routes.length; i++) {
      if (routes[i] && routes[i].id === _selectedRouteId) { route = routes[i]; break; }
    }
    var wps = (route && Array.isArray(route.waypoints)) ? route.waypoints : [];
    try { _drawPreviewPoiPins(mi, wps); } catch (_) { /* best-effort */ }
  }

  /** Draw the saved POIs of a preview route. They live in their OWN layer group
   *  (`_srPreviewPoiGroup`, registered in overlay-ownership.mjs) so a saved
   *  place far from the route can never stretch the preview's fit bounds, and
   *  every clear/open drops them with the rest of the route content. Each pin
   *  names its place on tap; none of them takes a route number. */
  function _drawPreviewPoiPins(mi, wps) {
    var L = window.L;
    if (!L || !mi) return;
    if (mi._srPreviewPoiGroup) { try { mi.removeLayer(mi._srPreviewPoiGroup); } catch (_) {} }
    mi._srPreviewPoiGroup = null;
    var pois = _previewPois(wps);
    if (!pois.length) return;
    var group = L.layerGroup();
    mi._srPreviewPoiGroup = group;
    for (var i = 0; i < pois.length; i++) {
      var poi = pois[i];
      var pinName = String(poi.name || '').trim();
      var marker;
      try {
        marker = L.marker([Number(poi.lat), Number(poi.lon)], {
          icon: L.divIcon({
            html: _previewPoiPinHtml(poi),
            className: 'sr-poi-marker sr-poi--type-' + (String((poi && poi.pointType) || '').replace(/[^a-z]/g, '') || 'none'),
            iconSize: [18, 18], iconAnchor: [9, 9]
          }),
          // The pin is an ACTION now, so it is reachable: Leaflet makes it a tab
          // stop with `keyboard` and Enter/Space run the same click. Its name is
          // the accessible label, exactly like the row's.
          keyboard: true,
          title: pinName || undefined,
          riseOnHover: true
        });
      } catch (_) { continue; }
      // A PIN IS THE PLACE TOO (user report 2026-11-28): tapping it does what
      // tapping the row's name does — frames it and marks its row.
      marker.on('click', function (ev) {
        if (ev && ev.originalEvent && L.DomEvent) {
          L.DomEvent.stopPropagation(ev.originalEvent);
        }
        _focusPoi(_slotEl, poi.id);
      });
      var name = pinName;
      if (name && typeof marker.bindTooltip === 'function') {
        try {
          marker.bindTooltip(name, {
            direction: 'top', offset: [0, -10],
            className: 'sr-poi-tip', permanent: false
          });
        } catch (_) { /* a pin without its label still shows the place */ }
      }
      group.addLayer(marker);
    }
    group.addTo(mi);
  }

  function _drawPreviewRoute(route) {
    var L = window.L;
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!L || !mi) return;
    if (!_routeHasMapData(route)) return;

    // Remove any previous preview group (route switch)
    if (mi._srPreviewGroup) { try { mi.removeLayer(mi._srPreviewGroup); } catch (_) {} }
    var group = L.layerGroup();
    mi._srPreviewGroup = group;
    group.addTo(mi);

    var wps = (route && Array.isArray(route.waypoints)) ? route.waypoints : [];
    var latlngs = [];
    for (var w = 0; w < wps.length; w++) {
      var wp = wps[w];
      if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
      latlngs.push([wp.lat, wp.lon]);
      var isFirst = w === 0;
      var isLast = w === wps.length - 1 && wps.length >= 2;
      var color = isFirst ? 'var(--success, #10b981)' : (isLast ? 'var(--sr-dest, #e67e22)' : 'var(--accent-blue, #3b82f6)');
      // Only the FIRST waypoint swaps its number for the glyph — every other
      // marker keeps the numbered badge so the route order stays readable.
      var prev = w > 0 ? wps[w - 1] : null;
      var marker = window.mapLeaflet.makeWaypointMarker(
        L, wp.lat, wp.lon, w + 1, color, isFirst ? _previewFirstWpIcon() : null,
        _previewWpLabel(wp, prev, w, wps.length), { permanent: false, direction: 'top', offset: [0, -10] });
      // One label at a time (user request): tapping a marker opens its label,
      // tapping another closes the first — Leaflet keeps non-permanent
      // tooltips on the map until something explicitly closes them. `this` is
      // the tapped marker (a loop `var` would be shared by every handler).
      marker.on('click', function () {
        var self = this;
        group.eachLayer(function (layer) {
          if (layer !== self && typeof layer.closeTooltip === 'function') {
            try { layer.closeTooltip(); } catch (_) {}
          }
        });
      });
      group.addLayer(marker);
    }
    // Apply marker colors via CSS custom properties (after icons attach)
    window.mapLeaflet.applyMarkerColors(group);

    // Route line: prefer the saved ORS geometry when the route has it,
    // otherwise connect the waypoints — shared helper (mapLeaflet.js).
    var feat = (route && route.routeFeature) || null;
    var routeCoords = (feat && feat.geometry && feat.geometry.coordinates) || [];
    var lineLatlngs = routeCoords.length >= 2
      ? window.mapLeaflet.routeCoordsToLatLngs(routeCoords)
      : latlngs;
    var routePoly = window.mapLeaflet.createRoutePolyline(lineLatlngs, { weight: 3 });
    if (routePoly) group.addLayer(routePoly);

    // Numbered step markers when the route has ORS segments (shared builder)
    var allSteps = window.mapLeaflet.flattenRouteSteps(feat);
    var stepGroup = window.mapLeaflet.buildStepMarkers(routeCoords, allSteps, {});
    if (stepGroup) group.addLayer(stepGroup);

    // Fit bounds to the whole route. Invalidate FIRST so fitBounds measures
    // the container's CURRENT size — after a rescue → re-boot the singleton
    // map's internal size can be stale (hidden during rescue, re-shown on
    // boot), and a fit computed against a stale size lands at the wrong zoom
    // (world view / not centered on the waypoints). Without this the
    // staggered re-measure below re-renders tiles but never re-fits, so the
    // wrong view would persist.
    try { mi.invalidateSize(); } catch (_) {}
    try { mi.fitBounds(group.getBounds(), { padding: [24, 24] }); } catch (_) {}

    // Staggered re-measure after a rescue → re-boot cycle (e.g. closing the
    // GPX import dialog): the singleton modal is hidden during rescue and
    // re-shown on boot, so the map's measured size is stale when we draw.
    // Without staggered invalidateSize the tiles can stay blank — same
    // 50/200/450ms pattern MapPanel's onReady uses.
    if (window.mapLeaflet && window.mapLeaflet.mapInstance
        && typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
      var _miRemount = window.mapLeaflet.mapInstance;
      [50, 200, 450].forEach(function (ms) {
        setTimeout(function () { try { _miRemount.invalidateSize(); } catch (_) {} }, ms);
      });
      // Settled re-fit: once the layout has fully settled (after the last
      // staggered re-measure), re-fit the route bounds so the final view is
      // ALWAYS centered on the waypoints at the correct zoom — a fit that
      // ran against a stale size would otherwise stay wrong forever. Reads
      // the CURRENT preview group (same as the ⛶ fit button) so a route
      // redraw in place never leaves a stale bounds closure.
      setTimeout(function () {
        try {
          var _fitGroup = _miRemount._srPreviewGroup;
          if (_fitGroup && typeof _fitGroup.getBounds === 'function') {
            _miRemount.fitBounds(_fitGroup.getBounds(), { padding: [24, 24] });
          }
        } catch (_) {}
      }, 500);
    }

    // Guaranteed final fit (user request: selecting a route must fit all
    // waypoints by default). The sheet reveal animation and the detail
    // section's render can still resize .sr-map AFTER the 500ms refit above,
    // leaving a fit computed against a mid-layout size (zoomed out / off
    // center). Re-fit once the wrapper's transition actually ENDS, plus a
    // late fallback for reduced-motion / no-transition environments — same
    // pattern as MapPanel's _refitAfterSheetAnimation. Reads the CURRENT
    // preview group so a route redraw never leaves a stale bounds closure.
    function _refitPreviewBounds() {
      var _mi2 = window.mapLeaflet && window.mapLeaflet.mapInstance;
      var _g2 = _mi2 && _mi2._srPreviewGroup;
      if (!_mi2 || !_g2 || typeof _g2.getBounds !== 'function') return;
      try { _mi2.invalidateSize(); } catch (_) {}
      try { _mi2.fitBounds(_g2.getBounds(), { padding: [24, 24] }); } catch (_) {}
    }
    var _sheetWrap = _slotEl && _slotEl.closest ? _slotEl.closest('.rail-sheet-wrapper') : null;
    if (_sheetWrap && typeof _sheetWrap.addEventListener === 'function') {
      _sheetWrap.addEventListener('transitionend', function _srSheetRefit() {
        _sheetWrap.removeEventListener('transitionend', _srSheetRefit);
        setTimeout(_refitPreviewBounds, 0);
      });
    }
    setTimeout(_refitPreviewBounds, 900);

    // The preview's map tools are the SHARED map's own chrome (📍 locate-me in
    // `.map-actions-ctrl`, which a read-only full map keeps visible) plus the
    // canonical fit anchor on the zoom bar — so the only thing this panel does
    // is make sure the fit anchor exists. It deliberately carries NO 📍 handler
    // of its own: the shared button already owns geolocation, its permission
    // diagnostics and the "you are here" pin, and a panel copy would be a
    // second, weaker implementation of all three.
    _ensurePreviewFitControl(mi);

    // Saved POIs LAST, after the fit: they are context around the route, so
    // they are added to their own group once the route's bounds are settled.
    _drawPreviewPoiPins(mi, wps);
  }

  // The preview's fit control is NOT a panel widget — it is the canonical
  // `leaflet-control-zoom-out map-fit-zoom-btn` anchor in the map's own zoom
  // bar (user request), the same one the full map appends in MapView's
  // addFitToZoomControl. Selecting a route here only makes sure it is present:
  // the shared map usually already carries it (MapView injects it at map
  // creation, and its action walks `_srPreviewGroup` among the groups it fits),
  // so this returns that anchor and NEVER binds a handler over it — a
  // panel-owned handler would shadow the shared one for every later Map
  // panel open. A host with no Leaflet chrome at all has no home for the
  // anchor, so it gets none rather than a bespoke panel tool row (the row was
  // retired with the panel's own 📍 chip): the zoom bar IS the control bar.
  function _ensurePreviewFitControl(mi) {
    if (!mi || !_slotEl) return null;
    var host = (typeof mi.getContainer === 'function') ? mi.getContainer() : null;
    var zoomBar = (host && typeof host.querySelector === 'function')
      ? host.querySelector('.leaflet-bar.leaflet-control-zoom') : null;
    var parent = zoomBar;
    if (!parent || typeof parent.appendChild !== 'function') return null;
    var existing = (typeof parent.querySelector === 'function') ? parent.querySelector('.map-fit-zoom-btn') : null;
    if (existing) return existing;
    var L = (typeof window !== 'undefined') ? window.L : null;
    var anchor = null;
    if (L && L.DomUtil && typeof L.DomUtil.create === 'function') {
      anchor = L.DomUtil.create('a', 'leaflet-control-zoom-out map-fit-zoom-btn', parent);
    } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      anchor = document.createElement('a');
      anchor.className = 'leaflet-control-zoom-out map-fit-zoom-btn';
      parent.appendChild(anchor);
    }
    if (!anchor) return null;
    anchor.id = 'sr-map-fit';
    anchor.href = '#';
    var label = _t('panel.savedRoutes.mapFit', 'Zoom to route waypoints');
    anchor.title = label;
    anchor.setAttribute('aria-label', label);
    // Icon from the shared map module (same shape the full map's fit control
    // draws) — never a second copy of the path.
    var iconHtml = (window.mapLeaflet && typeof window.mapLeaflet.expandIconSvg === 'function')
      ? window.mapLeaflet.expandIconSvg() : '⛶';
    anchor.innerHTML = '<span aria-hidden="true">' + iconHtml + '</span>';
    anchor.addEventListener('click', function (e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      // Shared collector first — it reads the CURRENT route groups off the
      // instance (never a captured closure), so a redraw in place cannot leave
      // stale bounds. The preview-group fit below only runs when this map has
      // no shared fit action at all.
      if (typeof mi._fitAllWaypoints === 'function') {
        try { mi._fitAllWaypoints(); return; } catch (_) {}
      }
      var cur = mi._srPreviewGroup;
      if (!cur || typeof cur.getBounds !== 'function') return;
      try { mi.fitBounds(cur.getBounds(), { padding: [24, 24] }); } catch (_) {}
    });
    return anchor;
  }

  /* ═══════════════════════════════════════════════════════════════
     DRAW MODE
     ═══════════════════════════════════════════════════════════════ */

  function _enterDrawMode() {
    // Preferred path: drill into the full MapPanel via the nav stack so the
    // user draws the route with the full map toolset. Saving there ("Save
    // Route" CTA) persists to SavedRoutesPanel and goBack() returns here with
    // the new route selected.
    if (typeof window !== 'undefined' && window.globalRightInspector
      && typeof window.globalRightInspector.mountPanel === 'function'
      && window.globalRightInspector.mountPanel('map', {
        newRoute: true,
        waypoints: [],
        transportMode: 'walk'
      }, { push: true, fullscreen: true }) !== false) {
      return;
    }
    // Fallback (no inspector, e.g. widget preview): inline draw map.
    _drawMode = true;
    _drawWaypoints = [];
    _drawMapInit = false;
    _rerender();
    _toast(_t('panel.savedRoutes.drawStarted', 'Click the map to place waypoints'), 'info');
  }

  // ── Route-file import (shared js/route-importer.mjs RouteImporter) ──
  // Single source of truth with MapPanel: the guided flow (pick file → read →
  // parse via GpxParser/KmlParser → PRE-IMPORT review summary → confirm →
  // progress → POST-IMPORT summary) lives in the shared module. This panel
  // only supplies the confirm action (save a route), the view action (select
  // the new route) and a couple of resolved strings. Drag-and-drop over the
  // empty state feeds a File straight into the same _startGpxImport path (no
  // separate picker round-trip).
  function _importFlowOpts() {
    return {
      container: _slotEl && (_slotEl.querySelector('.sr-root') || _slotEl),
      maxWaypoints: 1000,
      showActivity: true,
      onConfirm: function (f) {
        var route = saveRoute({
          // Declared provenance: the imported file carried a real line and its
          // own elevation, so distance/ascent/descent are MEASURED — only the
          // duration is derived. Without this the record would look like a
          // manual chain to routeStatsSource() and get wrongly labelled with
          // the estimates note (an imported route has no routeFeature to infer
          // from).
          statsSource: 'measured',
          name: f.name,
          activity: f.activity || 'hiking',
          customActivityName: (f.activity === 'custom' && f.customName) ? f.customName : null,
          distance: f.km,
          // SECONDS, not minutes: the panel/PDF read route.duration through
          // _fmtDuration(totalSec) (draw-mode and MapPanel save seconds too).
          // durMin stays minutes for the overlay cards' own display.
          duration: Math.round(f.durMin * 60),
          ascent: f.ascent || 0,
          // RT-1: the import computes descent from the file's own elevation
          // (<ele>/<altitude>), so the imported route shows a real Descent
          // instead of '—' (an imported route has no routeFeature to fall back
          // to). Null when the file carried no elevation.
          descent: (typeof f.descent === 'number' && isFinite(f.descent)) ? Math.round(f.descent) : null,
          waypoints: f.wps,
          // A GPX TRACK arrives as GEOMETRY: `waypoints` is the file's own
          // stops, and this is the line between them. Persisting only the stops
          // would draw a straight hop across an 18 km loop.
          routeFeature: f.routeFeature || null,
          // F8: keep the activity's transport profile (walk/cycle) instead of
          // stamping every import as a walk.
          transportMode: f.transportMode || 'walk'
        });
        f.routeId = route ? route.id : null;
        // A TRACK import brings stops and a line, not a pile of waypoints — the
        // toast says exactly those two counts (the old copy would have read
        // "1 waypoints imported" for an 18 km loop).
        _toast('📥 ' + _esc(f.name) + ' — ' + (f.kind === 'track'
          ? (f.wps.length + ' ' + _t('panel.savedRoutes.stopsLabel', 'Stops').toLowerCase()
            + ' · ' + f.trackPts + ' ' + _t('panel.savedRoutes.trackPoints', 'points'))
          : (f.wps.length + (f.truncatedTo && f.totalWps ? ' / ' + f.totalWps : '') + ' '
            + _t('panel.savedRoutes.gpxImported', 'waypoints imported'))), 'success');
      },
      onView: function (f) {
        // "View Route" opens the freshly imported route in the map editor
        // (edit mode), not just a passive list selection (user request).
        var id = f.routeId;
        _importFlow = null;
        f.close();
        _rerender();
        if (id) {
          _selectedRouteId = id;
          _rerender();
          _editRoute(id);
        }
      },
      onClose: function (f, wasDone) {
        _importFlow = null;
        f.close();
        if (wasDone) _rerender();
      }
    };
  }

  function _importGpxRoute() {
    if (typeof window === 'undefined' || !window.RouteImporter || typeof window.RouteImporter.start !== 'function') {
      _toast(_t('panel.savedRoutes.gpxUnavailable', 'Route importer unavailable. Please update the app.'), 'warn');
      return;
    }
    _importFlow = window.RouteImporter.start(_importFlowOpts());
  }

  function _startGpxImport(file) {
    if (typeof window === 'undefined' || !window.RouteImporter || typeof window.RouteImporter.startWithFile !== 'function') {
      _toast(_t('panel.savedRoutes.gpxUnavailable', 'Route importer unavailable. Please update the app.'), 'warn');
      return;
    }
    _importFlow = window.RouteImporter.startWithFile(file, _importFlowOpts());
  }


  // True when a drag event is a file drag (not text/link) — used by the
  // empty-state drop zone so regular text selects never highlight it.
  function _dragAllowedFile(ev) {
    if (!ev || !ev.dataTransfer) return false;
    var types = ev.dataTransfer.types;
    if (types && typeof types.indexOf === 'function' && types.indexOf('Files') === -1) return false;
    // No .files available (hover-time) but a Files type IS present → treat as
    // a file drag; the drop handler validates the extension + parses.
    return true;
  }


  /**
   * Drop this panel's OWN draw-mode layers + click handler from the shared
   * singleton map. Both members are registered in the map's ownership table
   * (js/components/map-leaflet/overlay-ownership.mjs), so every map open also
   * clears them — but leaving draw mode is THIS panel's own teardown, and
   * without it the bound handler kept dropping draw pins into whatever surface
   * opened the shared map next.
   */
  function _teardownDrawMapLayers() {
    var mi = (typeof window !== 'undefined' && window.mapLeaflet) ? window.mapLeaflet.mapInstance : null;
    if (!mi) return;
    if (typeof mi._srDrawHandler === 'function' && typeof mi.off === 'function') {
      try { mi.off('click', mi._srDrawHandler); } catch (_) {}
    }
    mi._srDrawHandler = null;
    if (mi._srDrawGroup) { try { mi.removeLayer(mi._srDrawGroup); } catch (_) {} }
    mi._srDrawGroup = null;
  }

  function _exitDrawMode() {
    _drawMode = false;
    _drawWaypoints = [];
    _drawMapInit = false;
    _teardownDrawMapLayers();
    clearTimeout(_drawInitTimer);
    _drawInitTimer = null;
    if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
      try { window.MapService.close(); } catch (_) {}
    }
    _rerender();
  }

  function _cancelDraw() {
    if (_drawWaypoints.length > 0 && typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _t('panel.savedRoutes.discardTitle', 'Discard route?'),
        message: _count(_t, _drawWaypoints.length,
          'panel.savedRoutes.discardMsgCount', 'panel.savedRoutes.discardMsgCount'),
        confirmLabel: _t('panel.savedRoutes.discardConfirm', 'Discard'),
        cancelLabel: _t('panel.savedRoutes.cancel', 'Cancel'),
        type: 'danger',
        onConfirm: _exitDrawMode
      });
    } else {
      _exitDrawMode();
    }
  }

  function _saveDrawRoute() {
    if (_drawWaypoints.length < 2) {
      _toast(_t('panel.savedRoutes.needMorePoints', 'Add at least 2 waypoints to save a route'), 'warn');
      return;
    }
    // Compute distances
    var totalDist = 0;
    for (var i = 1; i < _drawWaypoints.length; i++) {
      totalDist += _haversineKm(_drawWaypoints[i - 1].lat, _drawWaypoints[i - 1].lon,
        _drawWaypoints[i].lat, _drawWaypoints[i].lon);
    }
    // Estimate duration (assume hiking at 4 km/h)
    var estDuration = Math.round((totalDist / 4) * 3600);
    var route = saveRoute({
      name: (_drawWaypoints[0].name || 'Waypoint 1') + ' → ' +
        (_drawWaypoints[_drawWaypoints.length - 1].name || 'Waypoint ' + _drawWaypoints.length),
      waypoints: _drawWaypoints,
      distance: totalDist,
      duration: estDuration,
      ascent: 0,
      transportMode: 'walk',
      activity: 'hiking'
    });
    if (route) {
      _toast(_count(_t, _drawWaypoints.length,
        'panel.savedRoutes.drawSavedCount', 'panel.savedRoutes.drawSavedCount'), 'success');
    }
    _drawMode = false;
    _drawWaypoints = [];
    _drawMapInit = false;
    _teardownDrawMapLayers();
    clearTimeout(_drawInitTimer);
    _drawInitTimer = null;
    if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
      try { window.MapService.close(); } catch (_) {}
    }
    _rerender();
  }

  function _wireDrawMap() {
    if (typeof window === 'undefined' || !window.mapLeaflet || typeof window.mapLeaflet.bootInlineMap !== 'function') return;
    if (_drawMapInit) return;
    clearTimeout(_drawInitTimer);
    _drawInitTimer = setTimeout(function () {
      // Shared boot helper (mapLeaflet.js) — same pattern as _wirePreviewMap.
      var _ml = window.mapLeaflet;
      if (!_ml || typeof _ml.bootInlineMap !== 'function') return;
      var booted = _ml.bootInlineMap({
        home: _ml.readHomeLocation(),
        // Draw mode places/owns its own waypoint markers — skip the home pin.
        skipSingleMarker: true,
        container: _slotEl && _slotEl.querySelector('#map-inline-container'),
        containerId: 'map-inline-container',
        // Caller-gone guard: stop the internal retry chain silently if this
        // panel unmounts during the boot window.
        cancelCheck: function () { return !_slotEl || !_slotEl.isConnected; },
        onReady: function () { _wireDrawMapClicks(); }
      });
      if (booted) _drawMapInit = true;
    }, 50);
  }

  function _wireDrawMapClicks() {
    var L = window.L;
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!L || !mi) return;

    // Remove previous click handler group
    if (mi._srDrawHandler) { try { mi.off('click', mi._srDrawHandler); } catch (_) {} }

    var _drawMarkerGroup = L.layerGroup();
    if (mi._srDrawGroup) { try { mi.removeLayer(mi._srDrawGroup); } catch (_) {} }
    mi._srDrawGroup = _drawMarkerGroup;
    _drawMarkerGroup.addTo(mi);

    // Re-draw any existing waypoints on the map
    function _redrawMarkers() {
      _drawMarkerGroup.clearLayers();
      for (var w = 0; w < _drawWaypoints.length; w++) {
        var wp = _drawWaypoints[w];
        var isFirst = w === 0;
        var isLast = w === _drawWaypoints.length - 1 && _drawWaypoints.length >= 2;
        var color = isFirst ? 'var(--success, #10b981)' : (isLast ? 'var(--sr-dest, #e67e22)' : 'var(--accent-blue, #3b82f6)');
        var marker = window.mapLeaflet.makeWaypointMarker(L, wp.lat, wp.lon, w + 1, color);
        marker._srWpIdx = w;
        // Right-click to remove
        marker.on('contextmenu', function (e) {
          L.DomEvent.preventDefault(e);
          L.DomEvent.stopPropagation(e);
          var idx = this._srWpIdx;
          _drawWaypoints.splice(idx, 1);
          _rerender();
          // After re-render, re-wire the map and redraw markers
          setTimeout(function () { if (_drawMode) { _wireDrawMap(); } }, 100);
        });
        _drawMarkerGroup.addLayer(marker);
      }
      // Apply marker colors via CSS custom properties
      window.mapLeaflet.applyMarkerColors(_drawMarkerGroup);
    }
    _redrawMarkers();

    // Wire map click → add waypoint
    mi._srDrawHandler = function (e) {
      var lat = e.latlng.lat;
      var lon = e.latlng.lng;
      _drawWaypoints.push({
        lat: lat, lon: lon,
        name: 'Waypoint ' + (_drawWaypoints.length + 1)
      });
      _rerender();
      _toast('📍 ' + lat.toFixed(4) + ', ' + lon.toFixed(4), 'success');
      // Re-wire map after DOM rebuild
      setTimeout(function () { if (_drawMode) { _wireDrawMap(); } }, 100);
    };
    mi.on('click', mi._srDrawHandler);
  }

  /* ═══════════════════════════════════════════════════════════════
     MOUNT / RERENDER / UNMOUNT
     ═══════════════════════════════════════════════════════════════ */

  function mount(slotEl, props) {
    if (!slotEl) return;
    _slotEl = slotEl;
    _sidebarCollapsed = _loadSidebarState();
    // One-time cleanup of the retired collapse preference — a user who had the
    // section folded now simply finds it open, with no dead key left behind.
    _dropRetiredDetailState();

    // Make the parent (.rail-sheet-body) a flex container so sr-root
    // with flex:1 can fill available height. Without this, height:100%
    // resolves to 0 because the sheet body has no explicit height.
    if (slotEl.style) {
      slotEl.style.display = 'flex';
      slotEl.style.flexDirection = 'column';
    }

    if (props && props.routeId) {
      _selectedRouteId = props.routeId;
    }

    // Sync view state with the sheet's fullscreen class before first render.
    var _wr = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    _view = (_wr && _wr.classList && _wr.classList.contains('fullscreen')) ? 'full' : 'condensed';
    _observeSheetFullscreen();

    _render();
    // Follow the store from now on (dropped in unmount).
    _subscribePoiStore();
  }

  // Expand the sheet to fullscreen (used by the condensed view's featured
  // items + Open Saved Routes button). If no sheet wrapper exists, fall
  // back to forcing the full view directly.
  function _expandToFull(slotEl) {
    var wrapper = slotEl && slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
    if (wrapper) {
      wrapper.classList.add('fullscreen');
    } else {
      _view = 'full';
      _rerender();
    }
  }

  // Watch .rail-sheet-wrapper for the fullscreen class (same pattern as
  // MapPanel). When the sheet expands we render the full editor; when it
  // collapses we render the condensed recent-routes list.
  function _observeSheetFullscreen() {
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} }
    if (!_slotEl) return;
    var wrapper = _slotEl.closest ? _slotEl.closest('.rail-sheet-wrapper') : null;
    if (!wrapper) return;
    var MO = window.MutationObserver;
    if (!MO) return;
    _sheetObserver = new MO(function (mutations) {
      for (var m = 0; m < mutations.length; m++) {
        if (mutations[m].attributeName === 'class') {
          var isFull = wrapper.classList.contains('fullscreen');
          var want = isFull ? 'full' : 'condensed';
          if (want !== _view) {
            _view = want;
            clearTimeout(_viewObserverTimer);
            _viewObserverTimer = setTimeout(function () { _rerender(); }, 120);
          }
        }
      }
    });
    try { _sheetObserver.observe(wrapper, { attributes: true, attributeFilter: ['class'] }); } catch (_) {}
  }

  function _render() {
    if (!_slotEl) return;
    // Rescue map modal + reset map init flags before innerHTML destroys the DOM.
    // Draw mode clicks and route switches both trigger full re-renders which
    // tear down the old map container.  Without this rescue, the singleton
    // #map-view-modal is destroyed and the next map open finds null.
    // UNCONDITIONAL (MapPanel parity): gating the rescue on _previewMapInit
    // missed the cold-start case where bootInlineMap's INTERNAL retry chain
    // mounted the modal while the panel's own flag was still false (lazy
    // map-view fragment) — closing the import dialog then wiped the modal
    // and the next boot found no #map-view-modal (blank map). rescueMapModal
    // is a no-op when the modal isn't inside this slot.
    _drawMapInit = false;
    _previewMapInit = false;
    // The shared Details strip (js/route-details.mjs) is rebuilt below, so drop
    // the previous handle and its listeners before the DOM it points at is gone.
    _destroyRouteDetails();
    if (window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    var routes = _loadRoutes();
    _slotEl.innerHTML = _buildHtml(routes);
    // Integrate into the sheet head (title + count + New Route action) when
    // mounted inside the inspector rail sheet.
    _syncSheetHead(routes);
    bindEvents(_slotEl);
    // Point the route-details control at the selected route after the new DOM
    // exists: it is offered only when that route carries turn-by-turn steps.
    var selectedRoute = null;
    for (var sri = 0; sri < routes.length; sri++) {
      if (routes[sri].id === _selectedRouteId) { selectedRoute = routes[sri]; break; }
    }
    _syncRouteDetailsLink(selectedRoute);
    // Preserve any in-flight route-file import overlay (innerHTML wipe above
    // would otherwise drop the progress/preview/summary mid-flow). The shared
    // RouteImporter flow re-appends itself into the (fresh) .sr-root so a
    // done-state rerender keeps the summary on screen until the user closes it.
    if (_importFlow && _importFlow.stage !== 'done' && typeof _importFlow.render === 'function') {
      _importFlow.render(_slotEl.querySelector('.sr-root') || _slotEl);
    }
    // Apply i18n
    if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
      try { window.globalReapplyI18n(_slotEl); } catch (_) {}
    }
    // Refresh sidebar badge
    _refreshSidebarBadge();
  }

  function _rerender() {
    _render();
  }

  function unmount() {
    // A place's ⋯ menu outlives its row otherwise (it lives on <body>).
    _closePoiMenu();
    // Drop the shared cache action bound to the torn-down detail CTA; a
    // reopened panel rebinds to its own button.
    _detailCacheAction = null;
    // Release the shared Details strip (js/route-details.mjs) with the panel.
    _destroyRouteDetails();
    // Stop following the place store before anything it could repaint is gone.
    _unsubscribePoiStore();
    // Reset inline flex styles on the sheet body
    if (_slotEl && _slotEl.style) {
      _slotEl.style.display = '';
      _slotEl.style.flexDirection = '';
    }
    // Shared rescue (mapLeaflet.js) — move the singleton modal back to <body>
    // if a preview or draw map is mounted inside this panel's DOM.  Without
    // this, closing the panel destroys the modal and the next map open
    // call (MapPanel, draw mode) finds null.
    // UNCONDITIONAL (MapPanel parity, same rationale as _render): gating on
    // _drawMapInit/_previewMapInit misses the cold-start case where
    // bootInlineMap's INTERNAL retry chain mounted the modal while the
    // panel's own flag was still false — unmounting then wiped the modal
    // and the next map open (Saved Routes → Edit) found no #map-view-modal
    // (blank map on first open). rescueMapModal is a no-op when the modal
    // isn't inside this slot.
    if (window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    // Remove the single reusable floating actions menu (appended to <body>)
    // so it can't leak into the next panel.
    if (_actionsMenuEl && _actionsMenuEl.parentNode) {
      _actionsMenuEl.parentNode.removeChild(_actionsMenuEl);
    }
    _drawMode = false;
    _drawWaypoints = [];
    _drawMapInit = false;
    clearTimeout(_drawInitTimer);
    _drawInitTimer = null;
    _previewMapInit = false;
    clearTimeout(_previewMapTimer);
    _previewMapTimer = null;
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} _sheetObserver = null; }
    clearTimeout(_viewObserverTimer);
    _viewObserverTimer = null;
    _view = 'condensed';
    _filterToggleEl = null;
    _filterPopoverEl = null;
    _overflowBtnEl = null;
    _overflowMenuEl = null;
    _actionsMenuEl = null;
    _actionsRouteId = null;
    // Tear down any in-flight import overlay so it can't leak into the next
    // mounted panel.
    if (_importFlow && typeof _importFlow.close === 'function') { _importFlow.close(); }
    _importFlow = null;
    // F14: the activity picker is appended to <body> and otherwise only closes
    // on outside-click/Escape/selection — close it explicitly so it can't stay
    // on screen after the panel unmounts.
    _closeActivityPicker();
    _dragDepth = 0;
    _slotEl = null;
  }

  /**
   * Called by MapPanel when a route is saved — adds or updates a route in
   * the saved routes store. Accepts: { name, waypoints, distance, duration,
   * ascent, transportMode, activity, routeFeature }.
   * Returns the stored route object.
   */
  function saveRoute(routeData) {
    if (!routeData) return null;
    var routes = _loadRoutes();
    var id = routeData.id || ('sr-' + Date.now());
    var existingIdx = -1;
    for (var i = 0; i < routes.length; i++) {
      if (String(routes[i].id == null ? '' : routes[i].id) === String(id == null ? '' : id)) { existingIdx = i; break; }
    }

    var route = {
      id: id,
      name: routeData.name || AUTO_ROUTE_NAME,
      activity: routeData.activity || 'hiking',
      customActivityName: routeData.customActivityName || null,
      difficulty: routeData.difficulty != null ? routeData.difficulty : _defaultDifficulty(routeData.activity),
      distance: routeData.distance || 0,
      duration: routeData.duration || 0,
      ascent: routeData.ascent || 0,
      // RT-1: descent is persisted too. Three surfaces display it (AT Route
      // card, designer route details strip, elevation widgets), and
      // computeRouteStats can only fall back to the geometry when a 3D
      // routeFeature exists — which a hand-drawn/keyless route never has. Null
      // (not 0) when unknown so those surfaces can keep their honest '—'
      // instead of claiming a flat route.
      descent: (typeof routeData.descent === 'number' && isFinite(routeData.descent))
        ? Math.round(routeData.descent) : null,
      waypoints: routeData.waypoints || [],
      transportMode: routeData.transportMode || 'walk',
      createdAt: routeData.createdAt || Date.now(),
      // Stats provenance (js/route-ui-helpers.mjs routeStatsSource). Producers
      // that know how the numbers were made declare it ('calculated' from the
      // routing seam, 'measured' from an imported file); when nothing is
      // declared the line geometry decides, which is right for every record
      // saved before this field existed.
      statsSource: routeData.statsSource || null,
      routeFeature: routeData.routeFeature || null,
      // Literal GPX for a designer-calculated route (user request): keeping
      // the text on the route means a manual trip and an imported GPX are the
      // same artefact for export/share/import. null when not provided.
      gpx: (typeof routeData.gpx === 'string' && routeData.gpx) ? routeData.gpx : null,
      // The route's real LINE, when the producer had one — an imported GPX track
      // (its `routeFeature`) or a router's polyline. `routeLinePoints`,
      // `routeElevationProfile` and `computeRouteStats` all read this shape, so a
      // track saved here draws and measures as a route instead of as a chain of
      // invented stops. Null when the producer passed nothing (every record
      // saved before this field existed reads exactly as it did).
      routeFeature: (routeData.routeFeature && routeData.routeFeature.geometry
        && Array.isArray(routeData.routeFeature.geometry.coordinates)
        && routeData.routeFeature.geometry.coordinates.length >= 2)
        ? routeData.routeFeature : null
    };

    if (existingIdx !== -1) {
      route.createdAt = routes[existingIdx].createdAt; // preserve original date
      routes[existingIdx] = route;
    } else {
      routes.unshift(route);
    }

    _saveRoutes(routes);
    _selectedRouteId = id;
    _rerender();
    _refreshSidebarBadge();
    _toast('💾 ' + _t('panel.savedRoutes.saved', 'Route saved'), 'success');
    return route;
  }

  function refresh(slotEl, props) {
    mount(slotEl, props);
  }

  /** Return HTML for external embedding (inspector preview). */
  function getContent(props) {
    var routes = _loadRoutes();
    var total = routes.length;
    if (total === 0) {
      return '<div style="padding:16px;text-align:center;">' +
        '<div style="font-size:28px;margin-bottom:8px;">📭</div>' +
        '<div style="font-size:12px;font-weight:700;color:var(--text-secondary,#94a3b8);">' + _t('panel.savedRoutes.noRoutes', 'No saved routes') + '</div>' +
        '</div>';
    }
    var h = '<div style="padding:14px 18px;">' +
      '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">' +
      '<span style="font-size:20px;">📂</span>' +
      '<span style="font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);">' + total + ' ' + _t('panel.savedRoutes.routes', 'routes') + '</span>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:4px;max-height:120px;overflow-y:auto;">';
    for (var i = 0; i < Math.min(total, 3); i++) {
      var r = routes[i];
      h += '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:600;display:flex;align-items:center;gap:6px;">' +
        '<span>' + _routeActivityGlyph(r.activity) + '</span>' +
        '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + _esc(r.name) + '</span>' +
        // F17: Number() so an imported string distance can never throw here.
        '<span style="color:var(--text-tertiary,#64748b);font-size:9px;">' + (Number(r.distance) || 0).toFixed(1) + ' km</span>' +
        '</div>';
    }
    h += '</div></div>';
    return h;
  }

  /* ═══════════════════════════════════════════════════════════════
     EXPORT
     ═══════════════════════════════════════════════════════════════ */
  /** Return the raw saved-routes array (single source of truth for the
   *  designer's light route picker — no second parser, same store). */
  function getRoutes() {
    return _loadRoutes();
  }


  // Transitional window shim for classic consumers (findings P4 — delete
  // when the shell imports this module directly).
  window.SavedRoutesPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: getContent,
    getRoutes: getRoutes,
    saveRoute: saveRoute,
    // Persist the offline-cache hint for a saved route (F10) — the Map panel
    // warms tiles with its ACTIVE basemap, so it must record which tile it
    // warmed or the routes list would check the 'osm' default and report it
    // missing. The hint is metadata only; state still comes from the SW cache.
    updateRouteCacheInfo: function (id, info) {
      if (id == null || !info) return;
      _persistRouteCacheInfo(id, info);
    }
  };

  export { mount, unmount, refresh, getContent, getRoutes, saveRoute };
