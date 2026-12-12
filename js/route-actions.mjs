// js/route-actions.mjs
//
// ESM module: route context-menu + actions + PDF/map helpers.
//
// This replaces the legacy `window.RouteActions` bridge. The implementation
// now lives in a real ES module (single source of truth, importable by any
// ESM consumer such as MapView). A panel that is still a classic inlined
// script cannot `import`, so it receives the API via the transitional
// `window.createRouteActions` factory; ESM consumers import `createRouteActions`
// directly. See docs/legacy-gas-runtime-findings.md (Phase 4).
//
// `host` provides the panel-specific hooks the actions need to mutate panel
// state (selected route + re-render + sidebar badge). Everything else is
// resolved from existing stable globals: window.TripDialedStorage (routes),
// window.globalT (i18n), window.globalShowToast, window.mapLeaflet,
// window.globalRightInspector, window.globalShellMode,
// window.globalShowConfirmDialogV2.
//
// Shared formatting/escaping/activity helpers come from js/route-ui-helpers.mjs
// (single source of truth — findings F2/P1); no per-file redefinitions.

import { esc as _esc, t as _t, toast as _toast, fmtDate as _fmtDate, fmtDuration as _fmtDuration, fmtRouteElev as _fmtRouteElev, fmtRouteDist as _fmtRouteDist, haversineKm as _haversineKm, projectRouteSvg as _projectRouteSvg, pointTypeLabel as _pointTypeLabel, routeElevationProfile as _routeElevationProfile, routeLinePoints as _routeLinePoints, ACTIVITY_EMOJI, ACTIVITY_LABELS, TRANSPORT_LABELS, TRANSPORT_EMOJI } from '/js/route-ui-helpers.mjs';

export const ROUTE_STORAGE_KEY = 'td_saved_routes';

/**
 * Open the trip designer with a saved route APPLIED. The ONE implementation
 * of that journey, shared by the row menu's 🧭 Use in a Trip and the detail
 * view's 🧭 Plan Trip (user request: both must do the same thing — the menu
 * entry only flipped the shell mode, so the trip opened with no route).
 *
 * The steps are load-bearing, in this order:
 *   1. close the inspector overlay — the calling panel is STACKED on it, so
 *      leaving it open leaves the user staring at the same full panel with
 *      nothing apparently happening,
 *   2. mount the designer with `{ route }` as an explicit mount prop,
 *   3. flip the shell into 'designing'.
 * Step 2 must PRECEDE step 3: the mode flip mounts the designer on its own, so
 * remounting afterwards painted two designers into one canvas.
 * The shared create-trip gate runs first, so an active trip is never
 * silently discarded.
 */
export function planTripWithRoute(route) {
  var go = function () {
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector
        && typeof window.globalRightInspector.close === 'function') {
        window.globalRightInspector.close();
      }
    } catch (_) { /* best-effort */ }
    var canvas = (typeof document !== 'undefined')
      ? document.getElementById('shell-canvas') : null;
    // MOUNT FIRST, THEN FLIP THE MODE — the order this used to run in was the
    // duplicate (user report: "shows the trip designer twice").
    //
    // Flipping the shell into 'designing' already mounts the designer: its own
    // subscriber does it (`js/views/trip-designer/mount.mjs`, the P2.10 wiring
    // that exists so the FIRST dashboard→designing transition mounts a view).
    // Setting the mode and THEN calling globalMountTripDesignerView here mounted
    // a second designer into the same canvas. Mounting with the explicit
    // `route` prop first means the route is carried, and the mode listener's
    // own mount is skipped because the canvas already hosts a designer (see the
    // guard it gained).
    if (canvas && typeof window !== 'undefined'
      && typeof window.globalMountTripDesignerView === 'function') {
      try { window.globalMountTripDesignerView(canvas, route ? { route: route } : {}); } catch (_) {}
    }
    if (typeof window !== 'undefined' && window.globalShellMode
      && typeof window.globalShellMode.set === 'function') {
      try { window.globalShellMode.set('designing'); } catch (_) {}
    }
  };
  if (typeof window !== 'undefined' && typeof window.globalConfirmTripCreation === 'function') {
    window.globalConfirmTripCreation(go);
  } else {
    go();
  }
}

export function createRouteActions(host) {
  host = host || {};

  // Module-owned floating menu state.
  var _actionsMenuEl = null;
  var _actionsRouteId = null;
  var _overflowBtnEl = null;
  var _docHandlers = false;

  function _loadRoutes() {
    // The PANEL + every widget read/write td_saved_routes FLAT directly, so
    // the flat key is the canonical store the user actually edits from. Read
    // it FIRST and prefer it when it holds data — a stale EMPTY array in the
    // namespaced adapter key (left over from an earlier migrate write) must
    // never shadow the real routes, which made _findRoute() miss every route
    // and fire the misleading "route unavailable" warning on edit.
    try {
      var raw = typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(ROUTE_STORAGE_KEY) : null;
      var parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length) return parsed;
      // Compatibility fallback for the incremental-storage era: if the flat
      // key holds no routes, read the namespaced adapter value (which itself
      // falls back to flat). Ignore an empty namespaced array so it can't
      // mask real data.
      var stored = (typeof window !== 'undefined' && window.TripDialedStorage
        && typeof window.TripDialedStorage.get === 'function')
        ? window.TripDialedStorage.get(ROUTE_STORAGE_KEY, []) : [];
      if (Array.isArray(stored) && stored.length) return stored;
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
    return [];
  }
  function _saveRoutes(routes) {
    // Write the FLAT key (the canonical store every surface reads) and mirror
    // into the namespaced adapter WITHOUT retiring the flat key. The old
    // adapter 'migrate' write REMOVED td_saved_routes while the panel and
    // widgets still read it, so routes "vanished" from the list after any
    // action save and edits reported "route unavailable".
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(routes));
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage
          && typeof window.TripDialedStorage.set === 'function') {
        window.TripDialedStorage.set(ROUTE_STORAGE_KEY, routes);
      }
    } catch (_) {}
    // Account sync (js/saved-routes-sync.mjs) uploads changed routes. The
    // action layer and the module stay decoupled; no global is introduced.
    try {
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function'
          && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('saved-routes:save-requested', {
          detail: { routes: routes || [] },
        }));
      }
    } catch (_) { /* sync is progressive */ }
  }

  function _findRoute(id) {
    var routes = _loadRoutes();
    var wanted = String(id == null ? '' : id);
    for (var i = 0; i < routes.length; i++) {
      // DOM data attributes are strings, while older callers/storage records
      // may contain numeric ids. Normalize both sides so actions target the
      // selected route instead of falling through to a misleading warning.
      if (String(routes[i].id == null ? '' : routes[i].id) === wanted) return routes[i];
    }
    return null;
  }

  // ── Floating "⋯" context menu ────────────────────────────────────────────
  function _buildActionsMenuInner(routeId) {
    var id = _esc(routeId);
    var ico = {
      edit: '<svg class="ul-ico-svg sr-ov-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>',
      dup: '<svg class="ul-ico-svg sr-ov-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="11" height="11" rx="2"></rect><rect x="4" y="4" width="11" height="11" rx="2"></rect></svg>',
      exp: '<svg class="ul-ico-svg sr-ov-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12"></path><path d="m7 8 5-5 5 5"></path><path d="M5 21h14"></path></svg>',
      trip: '<svg class="ul-ico-svg sr-ov-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="m16.2 7.8-2.6 6-6 2.6 2.6-6z"></path></svg>',
      del: '<svg class="ul-ico-svg sr-ov-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path></svg>'
    };
    return '' +
      // Manage group
      '<button type="button" class="ul-cta ul-cta--ghost sr-overflow-tint-edit" data-action="edit" data-route-id="' + id + '">' + ico.edit + ' ' + _t('panel.savedRoutes.edit', 'Edit Route') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--ghost sr-overflow-tint-dup" data-action="duplicate" data-route-id="' + id + '">' + ico.dup + ' ' + _t('panel.savedRoutes.duplicate', 'Duplicate') + '</button>' +
      '<div class="sr-overflow-divider"></div>' +
      // Export group — one "Export" opens the shared exporter dialog
      // (js/route-exporter.mjs) with a summary + format picker (GPX · KML ·
      // KMZ · PDF · JPG) + share, instead of separate GPX/PDF buttons.
      '<button type="button" class="ul-cta ul-cta--ghost sr-overflow-tint-export" data-action="export" data-route-id="' + id + '">' + ico.exp + ' ' + _t('panel.savedRoutes.exportGpx', 'Export') + '</button>' +
      '<div class="sr-overflow-divider"></div>' +
      // Trip group
      '<button type="button" class="ul-cta ul-cta--ghost sr-overflow-tint-trip" data-action="use-trip" data-route-id="' + id + '">' + ico.trip + ' ' + _t('panel.savedRoutes.useInTrip', 'Use in a Trip') + '</button>' +
      '<div class="sr-overflow-divider"></div>' +
      // Danger group
      '<button type="button" class="ul-cta ul-cta--ghost sr-overflow-danger" data-action="delete" data-route-id="' + id + '">' + ico.del + ' ' + _t('panel.savedRoutes.delete', 'Delete') + '</button>';
  }

  function _ensureActionsMenu() {
    if (_actionsMenuEl || typeof document === 'undefined') return;
    var m = document.createElement('div');
    m.className = 'sr-actions-overflow-menu sr-floating';
    m.id = 'sr-actions-overflow-menu';
    m.setAttribute('role', 'menu');
    m.style.display = 'none';
    m.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
      if (!btn) return;
      e.stopPropagation();
      e.preventDefault();
      var action = btn.getAttribute('data-action');
      var rid = _actionsRouteId;
      _closeActionsMenu();
      // Prefer the action button's own id. The floating menu is reused and
      // can retain stale module state if a render/navigation occurs between
      // opening it and clicking an item.
      var buttonRouteId = btn.getAttribute('data-route-id');
      if (buttonRouteId) rid = buttonRouteId;
      if (rid) _runRouteAction(action, rid);
    });
    document.body.appendChild(m);
    _actionsMenuEl = m;
    if (!_docHandlers) {
      document.addEventListener('click', function (e) {
        if (_actionsMenuEl && !_actionsMenuEl.contains(e.target)) _closeActionsMenu();
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') _closeActionsMenu();
      });
      _docHandlers = true;
    }
  }

  function _openRouteActionsMenu(triggerEl, routeId) {
    _ensureActionsMenu();
    // Toggle: a second press on the SAME trigger closes the menu. The trigger
    // handlers stop propagation, so the document outside-click closer never
    // sees this click — without this guard the menu could only be dismissed
    // by clicking somewhere else. A DIFFERENT trigger (or the same one after
    // a list re-render) still opens normally.
    if (_actionsMenuEl.classList.contains('open') && _overflowBtnEl === triggerEl) {
      _closeActionsMenu();
      return;
    }
    // Moving to a DIFFERENT trigger: clear the old one's aria-expanded, or the
    // menu reads as open on two rows at once.
    if (_overflowBtnEl && _overflowBtnEl !== triggerEl
      && typeof _overflowBtnEl.setAttribute === 'function') {
      _overflowBtnEl.setAttribute('aria-expanded', 'false');
    }
    _actionsRouteId = routeId;
    _overflowBtnEl = triggerEl;
    _actionsMenuEl.innerHTML = _buildActionsMenuInner(routeId);
    _actionsMenuEl.style.display = 'flex';
    var r = triggerEl.getBoundingClientRect();
    var menuW = _actionsMenuEl.offsetWidth;
    var menuH = _actionsMenuEl.offsetHeight;
    var left = r.right - menuW;
    var top = r.bottom + 6;
    if (top + menuH > window.innerHeight - 8) top = Math.max(8, r.top - menuH - 6);
    if (left < 8) left = 8;
    if (left + menuW > window.innerWidth - 8) left = window.innerWidth - menuW - 8;
    _actionsMenuEl.style.position = 'fixed';
    _actionsMenuEl.style.top = top + 'px';
    _actionsMenuEl.style.left = left + 'px';
    _actionsMenuEl.classList.add('open');
    triggerEl.setAttribute('aria-expanded', 'true');
  }

  function _closeActionsMenu() {
    if (_actionsMenuEl) {
      _actionsMenuEl.classList.remove('open');
      _actionsMenuEl.style.display = 'none';
    }
    if (_overflowBtnEl) _overflowBtnEl.setAttribute('aria-expanded', 'false');
  }

  // Dispatch a route action invoked from the floating menu.
  function _runRouteAction(action, routeId) {
    // Keep this dispatcher defensive because the menu is a DOM boundary:
    // values are strings and the menu may outlive the panel that opened it.
    routeId = routeId == null ? '' : String(routeId);
    switch (action) {
      case 'view': _viewRoute(routeId); break;
      case 'edit': _editRoute(routeId); break;
      case 'export': _exportRoute(routeId); break;
      case 'duplicate': _duplicateRoute(routeId); break;
      case 'use-trip': _useInTrip(routeId); break;
      case 'delete': _deleteRoute(routeId); break;
      default: break;
    }
  }

  // ── Individual actions ───────────────────────────────────────────────────
  /**
   * Open a saved route on the Map panel. LOOKING at a saved route and EDITING
   * it are two intents, and only the editor may arm the waypoint tools:
   * `readOnly: true` is the panel's viewer mode (no drafting, no stop
   * editing), so simply opening a finished record cannot change it.
   */
  function _mountSavedRoute(id, readOnly) {
    var route = _findRoute(id);
    if (!route) {
      _toast(_t('panel.savedRoutes.routeUnavailable', 'This route is no longer available'), 'warn');
      return false;
    }
    if (typeof window === 'undefined' || !window.globalRightInspector
      || typeof window.globalRightInspector.mountPanel !== 'function') {
      _toast(readOnly
        ? _t('panel.savedRoutes.mapViewUnavailable', 'The map view is not available')
        : _t('panel.savedRoutes.mapUnavailable', 'The map editor is not available'), 'warn');
      return false;
    }
    var waypoints = Array.isArray(route.waypoints) ? route.waypoints : [];
    // The editor needs a line to edit; a viewer shows whatever the record has.
    if (!readOnly && waypoints.length < 2) {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to edit'), 'warn');
      return false;
    }
    var opened = window.globalRightInspector.mountPanel('map', {
      routeId: String(route.id),
      routeName: route.name || '',
      // The RECORD's activity, not the transport mode: a running route is
      // transported on foot, so a mount that only knew `transportMode` showed
      // the derived default (⛰️ Hiking) and a save could cement the wrong one.
      activity: route.activity || '',
      waypoints: waypoints,
      transportMode: route.transportMode || 'walk',
      routeFeature: route.routeFeature || null,
      readOnly: readOnly === true
    }, { push: true, fullscreen: true });
    if (opened === false) {
      _toast(readOnly
        ? _t('panel.savedRoutes.mapViewUnavailable', 'The map view is not available')
        : _t('panel.savedRoutes.mapUnavailable', 'The map editor is not available'), 'warn');
      return false;
    }
    _toast(readOnly
      ? _t('panel.savedRoutes.openingRouteMap', 'Opening the route map…')
      : _t('panel.savedRoutes.openingMap', 'Opening route in Map Panel…'), 'info');
    return true;
  }

  /** View a saved route: the read-only map, never the editor (user report
   *  2026-11-27: "this should open the map but in read only mode"). */
  function _viewRoute(id) { return _mountSavedRoute(id, true); }

  /** Edit a saved route: the editor, reached only from a control that says so. */
  function _editRoute(id) { return _mountSavedRoute(id, false); }

  // Rename a saved route (inline title edit). Persists through the shared
  // storage adapter and surfaces the new name everywhere (sidebar badge counter
  // stays the same — only the label changes).
  function _renameRoute(id, newName) {
    var name = String(newName == null ? '' : newName).trim();
    var route = _findRoute(id);
    if (!route) return false;
    if (!name) { _toast(_t('panel.savedRoutes.nameEmpty', 'Route name cannot be empty'), 'warn'); return false; }
    if (name === route.name) return false;
    var routes = _loadRoutes();
    var wanted = String(id == null ? '' : id);
    for (var i = 0; i < routes.length; i++) {
      if (String(routes[i].id == null ? '' : routes[i].id) === wanted) {
        routes[i].name = name;
        break;
      }
    }
    _saveRoutes(routes);
    if (host.rerender) host.rerender();
    if (host.refreshSidebarBadge) host.refreshSidebarBadge();
    _toast('✏️ ' + _t('panel.savedRoutes.renamed', 'Route renamed'), 'success');
    return true;
  }

  // Change a saved route's activity (badge picker). Persists through the
  // shared storage adapter and re-renders so the new activity surfaces in the
  // list, details, featured strip and sidebar. `custom` sets the stored
  // custom-activity name so an exported/imported custom route keeps its label.
  function _setActivity(id, value, opts) {
    var val = String(value == null ? '' : value);
    var route = _findRoute(id);
    if (!route) {
      _toast(_t('panel.savedRoutes.routeUnavailable', 'This route is no longer available'), 'warn');
      return false;
    }
    if (!val) return false;
    var routes = _loadRoutes();
    var wanted = String(id == null ? '' : id);
    for (var i = 0; i < routes.length; i++) {
      if (String(routes[i].id == null ? '' : routes[i].id) === wanted) {
        routes[i].activity = val;
        if (val === 'custom') {
          var customName = opts && typeof opts.customName === 'string' && String(opts.customName).trim()
            ? String(opts.customName).trim() : null;
          if (customName) {
            routes[i].customActivityName = customName;
          } else {
            // Keep any previously saved custom name so switching to custom
            // without a fresh label doesn't blank the display.
            var prevName = typeof routes[i].customActivityName === 'string'
              ? String(routes[i].customActivityName).trim() : '';
            if (!prevName) routes[i].customActivityName = 'Custom';
          }
        } else {
          delete routes[i].customActivityName;
        }
        break;
      }
    }
    _saveRoutes(routes);
    if (host.rerender) host.rerender();
    if (host.refreshSidebarBadge) host.refreshSidebarBadge();
    _toast('🏷️ ' + _t('panel.savedRoutes.activityChanged', 'Activity updated'), 'success');
    return true;
  }

  // Duplicate a saved route with a fresh id + "(copy)" name.
  function _duplicateRoute(id) {
    var route = _findRoute(id);
    if (!route) return;
    var routes = _loadRoutes();
    var dup = JSON.parse(JSON.stringify(route));
    dup.id = 'sr-' + Date.now();
    dup.name = (dup.name || 'Route') + ' (copy)';
    dup.createdAt = Date.now();
    routes.unshift(dup);
    _saveRoutes(routes);
    if (host.setSelectedRouteId) host.setSelectedRouteId(dup.id);
    if (host.rerender) host.rerender();
    _toast('📋 ' + _t('panel.savedRoutes.duplicated', 'Route duplicated'), 'success');
  }

  // Open the shared route exporter dialog for a saved route — a summary of
  // what will be exported plus a format picker (GPX · KML · KMZ · PDF · JPG)
  // and share actions. Delegates the PDF format to the existing print-window
  // export so the exporter stays a single source of truth for exporting.
  function _exportRoute(id) {
    var route = _findRoute(id);
    if (!route) {
      _toast(_t('panel.savedRoutes.routeUnavailable', 'This route is no longer available'), 'warn');
      return;
    }
    if (typeof window === 'undefined' || !window.RouteExporter || typeof window.RouteExporter.start !== 'function') {
      _toast(_t('panel.savedRoutes.exportRouteUnavailable', 'Route exporter unavailable. Please update the app.'), 'warn');
      return;
    }
    window.RouteExporter.start(route, {
      container: (typeof document !== 'undefined' ? document.body : null),
      onPdf: function (r) {
        _exportRoutePdf(r && r.id != null ? r.id : id, 'auto');
      }
    });
  }

  // Export a saved route's waypoints as a GPX file download.
  function _exportGpx(id) {
    var route = _findRoute(id);
    var waypoints = route && Array.isArray(route.waypoints) ? route.waypoints : [];
    if (!route || waypoints.length === 0) {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn');
      return;
    }
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.buildGpx === 'function'
      && typeof window.mapLeaflet.downloadTextFile === 'function') {
      // A designer-calculated route carries its literal GPX (the full ORS
      // track); export THAT verbatim so a manual trip round-trips like an
      // imported one. Otherwise re-serialize — preferring the routed geometry
      // over the sparse waypoint chain, so a route with a routeFeature never
      // exports just its 2–3 chain points.
      var track = null;
      var coords = (route.routeFeature && route.routeFeature.geometry
        && Array.isArray(route.routeFeature.geometry.coordinates))
        ? route.routeFeature.geometry.coordinates : null;
      if (coords && coords.length >= 2) {
        track = [];
        for (var ci = 0; ci < coords.length; ci++) {
          var c = coords[ci];
          if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') {
            track.push({ lat: c[1], lon: c[0], elev: (typeof c[2] === 'number' ? c[2] : null) });
          }
        }
        if (!track.length) track = null;
      }
      // Re-serialize instead of replaying a cached `route.gpx`. The builder now
      // writes the waypoints as <wpt> stops beside the <trk> geometry, and a
      // GPX cached before that carries NO stops at all — exporting it verbatim
      // would hand the user a file whose stops are silently gone. The cached
      // string stays as the fallback for when the builder produces nothing.
      var gpxText = window.mapLeaflet.buildGpx({ name: route.name, waypoints: waypoints, track: track })
        || ((typeof route.gpx === 'string' && route.gpx) ? route.gpx : null);
      window.mapLeaflet.downloadTextFile({
        filename: (route.name || 'route').replace(/[^a-z0-9]/gi, '-').toLowerCase() + '.gpx',
        text: gpxText
      });
      _toast('📤 ' + _t('panel.savedRoutes.gpxExported', 'GPX exported'), 'success');
    } else {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn');
    }
  }

  // Export a route as a printable PDF via the browser print dialog — builds a
  // small print-optimised report (stats + map preview + elevation profile)
  // and opens it in a new window. The map is a REAL raster basemap rendered
  // to a <canvas> when possible (raster tiles + stamped route); any network /
  // CORS / canvas failure falls back to the offline vector schematic — the
  // export never blocks on or crashes over tiles.
  // Zoom/detail → render options for the raster PDF map. 'auto' fits the route
  // bbox; 'detailed' bumps one zoom level; 'overview' steps back two for a
  // wider context. Fixed at 2× print DPI so the full-page raster stays sharp.
  function _pdfRenderOpts(route, detail) {
    detail = detail || 'auto';
    var pts = [];
    var wps = (route && route.waypoints) || [];
    for (var i = 0; i < wps.length; i++) {
      if (typeof wps[i].lat === 'number' && typeof wps[i].lon === 'number') pts.push({ lat: wps[i].lat, lon: wps[i].lon });
    }
    var autoZoom = null;
    if (pts.length >= 2) {
      try {
        var bbox = (typeof window !== 'undefined' && window.mapLeaflet && typeof window.mapLeaflet.bboxForPoints === 'function')
          ? window.mapLeaflet.bboxForPoints(pts) : _simpleBbox(pts);
        if (bbox) autoZoom = _fitPdfZoom(bbox);
      } catch (_) {}
    }
    var zoom = (autoZoom == null) ? undefined
      : (detail === 'detailed' ? autoZoom + 1 : detail === 'overview' ? Math.max(8, autoZoom - 2) : autoZoom);
    return { tileId: (route && route.mapCacheTileId) || undefined, zoom: zoom, scale: 2 };
  }

  function _exportRoutePdf(id, detail) {
    var route = _findRoute(id);
    if (!route) return;
    _exportRoutePdfObject(route, detail);
  }

  // Export a route as a printable PDF via the browser print dialog — builds a
  // small print-optimised report (stats + high-res raster map + elevation
  // profile) and opens it in a new window. detail: 'auto' | 'overview' |
  // 'detailed'. The map is a REAL raster basemap at 2× print DPI when possible
  // (tiles + stamped route, offline-cache-aware through the SW); any failure
  // falls back to the offline vector schematic — the export never blocks on
  // or crashes over tiles.
  //
  // Takes the route OBJECT (not an id) so the Map panel's export dialog can
  // print its current unsaved draft through the SAME implementation the saved
  // route menu uses. Exposed as exportPdfObject on the public surface.
  function _exportRoutePdfObject(route, detail) {
    if (!route) return;
    // Detect a blocked popup BEFORE claiming 'no waypoints' — a browser
    // that returns null from window.open has suppressed the print window,
    // not an empty route. Surface an actionable allow-pop-ups message.
    var w = window.open('', '_blank');
    if (!w) {
      _toast(_t('panel.savedRoutes.exportPdfBlocked', 'The print window was blocked. Allow pop-ups for this site, then try exporting again.'), 'warn');
      return;
    }
    var opts = _pdfRenderOpts(route, detail);
    // Render the raster map first (async), then write the report with the
    // embedded basemap image. If it never resolves (offline / blocked / slow),
    // the vector schematic is used instead — the window is always written.
    // Always resolve the print window, even if a browser-specific map
    // renderer throws synchronously or returns a rejected/non-Promise value.
    // The vector report is a valid PDF/print fallback and must not be blocked
    // by optional raster map generation.
    var renderPromise;
    try {
      renderPromise = Promise.resolve(_renderPdfRouteMapImage(route, opts));
    } catch (_) {
      renderPromise = Promise.resolve(null);
    }
    renderPromise.catch(function () { return null; }).then(function (mapDataUrl) {
      try {
        w.document.open();
        w.document.write(_buildRoutePdfHtml(route, mapDataUrl));
        w.document.close();
        w.focus();
        setTimeout(function () { try { w.print(); } catch (_) {} }, 350);
      } catch (_) {
        try { w.close(); } catch (__) {}
        _toast(_t('panel.savedRoutes.exportPdfFailed', 'Could not create the PDF'), 'warn');
      }
    });
    _toast('📄 ' + _t('panel.savedRoutes.exportPdf', 'Export PDF'), 'success');
  }

  // ── Raster basemap for the PDF map (user request) ───────────────────────
  // Fetch the configured base tiles covering the route bbox at a fit zoom,
  // project + draw the route polyline and numbered start/end markers onto a
  // <canvas>, and return a data-URL for embedding. Uses crossOrigin so the
  // canvas is never tainted (OSM / OpenTopoMap send Access-Control-Allow-
  // Origin: *). Resolves null on ANY failure — callers fall back to the
  // vector schematic.
  // Render a route's map area to a PNG data-URL at print DPI. Delegates to the
  // shared high-res renderer (mapLeaflet.renderPdfMapImage) which supports an
  // explicit zoom (detail presets), a print-DPI scale, and offline-cache reuse
  // via the SW. Falls back to the local tile renderer below only when
  // mapLeaflet's renderer is unavailable (lighter test sandboxes).
  function _renderPdfRouteMapImage(route, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
      if (ml && typeof ml.renderPdfMapImage === 'function') {
        // THE LINE, NOT THE STOPS (user report 2026-12-12: "the route has
        // directions (step by step) but it only exports a straight line between
        // the waypoints"). The raster map was built from the stops alone, so a
        // 25 km calculated route printed as one chord across the page while the
        // sheet beside it listed 55 steps. `routeLinePoints` is the shared
        // reader — the routed geometry when the record carries one, the stops
        // when it does not.
        var wps = (route && route.waypoints) || [];
        var fallbackPts = [];
        for (var pi = 0; pi < wps.length; pi++) {
          if (typeof wps[pi].lat === 'number' && typeof wps[pi].lon === 'number') {
            fallbackPts.push({ lat: wps[pi].lat, lon: wps[pi].lon });
          }
        }
        var pts = _routeLinePoints(route, fallbackPts);
        if (pts.length < 2) { resolve(null); return; }
        ml.renderPdfMapImage(pts, {
          zoom: (typeof opts.zoom === 'number' && isFinite(opts.zoom)) ? opts.zoom : undefined,
          scale: (typeof opts.scale === 'number' && opts.scale > 0) ? opts.scale : 2,
          tileId: opts.tileId || undefined,
          maxTiles: (typeof opts.maxTiles === 'number') ? opts.maxTiles : undefined
        }).then(resolve).catch(function () { resolve(null); });
        return;
      }
      _renderPdfRouteMapImageLocal(route).then(resolve);
    });
  }

  // Local tile renderer (auto-fit zoom, 1x) — fallback for sandboxes without
  // the shared mapLeaflet renderer. Kept so the raster path stays exercised in
  // test isolation without a real canvas pipeline.
  function _renderPdfRouteMapImageLocal(route) {
    return new Promise(function (resolve) {
      try {
        if (typeof document === 'undefined' || typeof window === 'undefined'
          || typeof Image !== 'function' || !document.createElement
          || !document.createElement('canvas') || !document.createElement('canvas').getContext) {
          resolve(null); return;
        }
        // Same rule as the shared renderer: the line the route states wins over
        // the stops that bound it.
        var wps = (route && route.waypoints) || [];
        var fallbackPts = [];
        for (var i = 0; i < wps.length; i++) {
          if (typeof wps[i].lat === 'number' && typeof wps[i].lon === 'number') fallbackPts.push({ lat: wps[i].lat, lon: wps[i].lon });
        }
        var line = _routeLinePoints(route, fallbackPts);
        var pts = [];
        for (var li = 0; li < line.length; li++) pts.push([line[li].lat, line[li].lon]);
        if (pts.length < 2) { resolve(null); return; }

        // Padded bbox around the route (shared helper when available).
        var bbox = null;
        if (typeof window.mapLeaflet === 'object' && typeof window.mapLeaflet.bboxForPoints === 'function') {
          bbox = window.mapLeaflet.bboxForPoints(pts.map(function (p) { return { lat: p[0], lon: p[1] }; }));
        }
        if (!bbox) bbox = _simpleBbox(pts);

        // Fit zoom: choose the largest z where the bbox fits within a sane
        // tile grid (at most 5x4 tiles). Derived from the standard slippy-map math.
        var zoom = _fitPdfZoom(bbox);
        var tile = _pdfTileTemplate();
        var grid = _pdfTileGrid(bbox, zoom);
        if (!grid || grid.w > 6 || grid.h > 6) { resolve(null); return; }

        var canvas = document.createElement('canvas');
        canvas.width = grid.w * 256;
        canvas.height = grid.h * 256;
        var ctx = canvas.getContext('2d');
        if (!ctx) { resolve(null); return; }
        ctx.fillStyle = '#e8edf2';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        var jobs = [];
        for (var txIdx = 0; txIdx < grid.tiles.length; txIdx++) {
          jobs.push(_loadPdfTile(tile, zoom, grid.tiles[txIdx], grid, canvas, ctx));
        }
        Promise.all(jobs).then(function () {
          _drawPdfRouteOverlay(ctx, pts, grid, zoom, canvas);
          try { resolve(canvas.toDataURL('image/png')); }
          catch (_) { resolve(null); }
        }).catch(function () { resolve(null); });
      } catch (_) { resolve(null); }
    });
  }

  // Draw the route polyline + numbered start/end markers on the raster canvas
  // in the same web-mercator projection the tiles use.
  function _drawPdfRouteOverlay(ctx, pts, grid, zoom, canvas) {
    if (!ctx || !grid || !pts || pts.length < 1) return;
    function proj(lat, lon) {
      var n = Math.pow(2, zoom);
      var latRad = lat * Math.PI / 180;
      var x = (lon + 180) / 360 * n * 256;
      var y = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n * 256;
      return [x - grid.originX * 256, y - grid.originY * 256];
    }
    // Route line (dark casing + accent core for legibility over the tiles).
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(11,12,16,0.85)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) {
      var p = proj(pts[i][0], pts[i][1]);
      if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (var j = 0; j < pts.length; j++) {
      var q = proj(pts[j][0], pts[j][1]);
      if (j === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
    }
    ctx.stroke();
    ctx.restore();
    // Numbered markers (start green, end orange, via accent — white halo +
    // dark numeral so they read on any basemap).
    for (var k = 0; k < pts.length; k++) {
      var m = proj(pts[k][0], pts[k][1]);
      var r = 7;
      var fill = (k === 0) ? '#10b981' : (k === pts.length - 1 ? '#e67e22' : '#06b6d4');
      ctx.beginPath();
      ctx.arc(m[0], m[1], r + 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(m[0], m[1], r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.fillStyle = '#0b0c10';
      ctx.font = '800 9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(k + 1), m[0], m[1]);
    }
  }

  function _pdfTileTemplate() {
    try {
      var cfg = (typeof window.mapLeaflet === 'object' && typeof window.mapLeaflet.getConfig === 'function')
        ? window.mapLeaflet.getConfig() : null;
      var tiles = (cfg && cfg.tiles) || [];
      var tile = tiles[0] || null;
      if (tile && tile.url) return tile.url;
    } catch (_) {}
    return 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  }

  function _pdfTileGrid(bbox, zoom) {
    var n = Math.pow(2, zoom);
    function latlonToTile(lat, lon) {
      var latRad = lat * Math.PI / 180;
      var x = (lon + 180) / 360 * n;
      var y = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n;
      return { x: Math.floor(x), y: Math.floor(y) };
    }
    var sw = latlonToTile(bbox[0], bbox[1]);
    var ne = latlonToTile(bbox[2], bbox[3]);
    var minX = Math.max(0, Math.min(sw.x, ne.x));
    var maxX = Math.min(n - 1, Math.max(sw.x, ne.x));
    var minY = Math.max(0, Math.min(sw.y, ne.y));
    var maxY = Math.min(n - 1, Math.max(sw.y, ne.y));
    if (maxX < minX || maxY < minY) return null;
    var tiles = [];
    for (var x = minX; x <= maxX; x++) {
      for (var y = minY; y <= maxY; y++) tiles.push({ x: x, y: y });
    }
    return { originX: minX, originY: minY, w: maxX - minX + 1, h: maxY - minY + 1, tiles: tiles };
  }

  function _fitPdfZoom(bbox) {
    var n;
    for (var z = 15; z >= 8; z--) {
      n = Math.pow(2, z);
      var swLon = bbox[1], neLon = bbox[3];
      var wTiles = Math.max(1, Math.ceil((neLon - swLon) / 360 * n));
      // Approximate height via lat span mapped to mercator ratio ~2.
      var hTiles = Math.max(1, Math.ceil((bbox[2] - bbox[0]) / 180 * (n / 1.4)));
      if (wTiles <= 5 && hTiles <= 4) return z;
    }
    return 10;
  }

  // Standalone padded bbox when mapLeaflet is unavailable.
  function _simpleBbox(pts) {
    var s = 90, w = 180, n = -90, e = -180;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i][0] < s) s = pts[i][0];
      if (pts[i][0] > n) n = pts[i][0];
      if (pts[i][1] < w) w = pts[i][1];
      if (pts[i][1] > e) e = pts[i][1];
    }
    var dLat = Math.max(0.004, (n - s) * 0.15);
    var dLon = Math.max(0.004, (e - w) * 0.15);
    return [s - dLat, w - dLon, n + dLat, e + dLon];
  }

  function _loadPdfTile(template, zoom, tile, grid, canvas, ctx) {
    var url = template
      .replace('{z}', String(zoom)).replace('{x}', String(tile.x)).replace('{y}', String(tile.y))
      .replace('{s}', 'a');
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      var settled = false;
      var timer = setTimeout(function () { if (!settled) { settled = true; resolve(); } }, 3500);
      img.onload = function () {
        if (settled) return; settled = true; clearTimeout(timer);
        try {
          ctx.drawImage(img, (tile.x - grid.originX) * 256, (tile.y - grid.originY) * 256, 256, 256);
          resolve();
        } catch (_) { resolve(); }
      };
      img.onerror = function () { if (!settled) { settled = true; clearTimeout(timer); resolve(); } };
      img.src = url;
    });
  }

  // 🧭 Use in a Trip — the row menu entry: resolve the route, then run the
  // shared journey above (it used to only flip the shell mode, which is why
  // the designer opened without the route the user asked for).
  function _useInTrip(id) {
    var route = _findRoute(id);
    if (!route) {
      _toast(_t('panel.savedRoutes.routeUnavailable', 'This route is no longer available'), 'warn');
      return false;
    }
    _toast('🧭 ' + _t('panel.savedRoutes.useInTrip', 'Use in a Trip'), 'info');
    planTripWithRoute(route);
    return true;
  }

  // Delete a saved route after confirmation (danger action).
  function _deleteRoute(id) {
    var route = _findRoute(id);
    if (!route) return;
    var name = route.name;
    var doDelete = function () {
      var routes2 = _loadRoutes();
      var wantedId = String(id == null ? '' : id);
      routes2 = routes2.filter(function (r2) {
        return String(r2 && r2.id == null ? '' : r2.id) !== wantedId;
      });
      _saveRoutes(routes2);
      // Tombstone + server delete are owned by the sync module; the id is
      // enough because the local list above is already the user's intent.
      try {
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function'
            && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('saved-routes:delete-requested', {
            detail: { id: wantedId },
          }));
        }
      } catch (_) { /* sync is progressive */ }
      if (host.setSelectedRouteId) host.setSelectedRouteId(null);
      if (host.rerender) host.rerender();
      if (host.refreshSidebarBadge) host.refreshSidebarBadge();
      _toast('🗑️ ' + _t('panel.savedRoutes.deleted', 'Route deleted'), 'info');
    };
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _t('panel.savedRoutes.confirmDelete', 'Delete') + ' "' + (name || 'this route') + '"?',
        message: _t('panel.savedRoutes.confirmDeleteMsg', 'This saved route will be permanently removed.'),
        confirmLabel: _t('panel.savedRoutes.deleteConfirm', 'Delete'),
        cancelLabel: _t('panel.savedRoutes.cancel', 'Cancel'),
        iconHtml: '🗑️',
        type: 'danger',
        onConfirm: doDelete
      });
    } else {
      doDelete();
    }
  }

  // ── PDF composition ──────────────────────────────────────────────────────
  // Straight-line leg distance for the PDF's waypoint table. The routed
  // distance is a route total, not a per-leg figure — measuring the chain
  // keeps the column honest (and the SAME shared haversine the strip and the
  // preview card use, so the numbers agree across surfaces).
  function _pdfLegKm(lat1, lon1, lat2, lon2) {
    return _haversineKm(lat1, lon1, lat2, lon2);
  }

  // Normalized ORS turn-by-turn steps for the printed report. [] when the
  // route was never routed — the report then simply has no directions
  // section instead of an empty heading.
  function _pdfRouteSteps(route) {
    var segs = (route && route.routeFeature && route.routeFeature.properties
      && route.routeFeature.properties.segments) || [];
    var out = [];
    for (var s = 0; s < segs.length; s++) {
      var steps = segs[s] && segs[s].steps;
      if (!Array.isArray(steps)) continue;
      for (var i = 0; i < steps.length; i++) {
        var st = steps[i] || {};
        var instr = String(st.instruction || '').replace(/<[^>]*>/g, '').trim();
        if (!instr) continue;
        out.push({
          instruction: instr,
          distance: (typeof st.distance === 'number' && isFinite(st.distance)) ? st.distance : null
        });
      }
    }
    return out;
  }

  function _buildRoutePdfHtml(route, rasterMapDataUrl) {
    var act = route.activity || 'hiking';
    var actLabel = (act === 'custom' && route.customActivityName && String(route.customActivityName).trim())
      ? String(route.customActivityName).trim() : (ACTIVITY_LABELS[act] || act);
    var dist = route.distance != null ? _fmtRouteDist(route.distance) : '--';
    var dur = _fmtDuration(route.duration);
    var ascent = route.ascent != null ? '+' + _fmtRouteElev(route.ascent) : '-- m';
    // Descent + transport mode ride the stats row too — the export used to show
    // three of the route's five headline numbers (v13 §27.2).
    var descent = (typeof route.descent === 'number' && isFinite(route.descent))
      ? '-' + _fmtRouteElev(route.descent) : '-- m';
    var transport = route.transportMode
      ? ((TRANSPORT_EMOJI[route.transportMode] || '') + ' ' + (TRANSPORT_LABELS[route.transportMode] || route.transportMode)).trim()
      : '';
    var wps = route.waypoints || [];
    var rows = '';
    // Leg distance + cumulative distance make the table a route sheet rather
    // than a coordinate dump; a POI row carries its type label.
    var cumKm = 0;
    for (var i = 0; i < wps.length; i++) {
      var w = wps[i];
      var legKm = null;
      var prev = wps[i - 1];
      if (prev && typeof prev.lat === 'number' && typeof prev.lon === 'number'
        && typeof w.lat === 'number' && typeof w.lon === 'number') {
        legKm = _pdfLegKm(prev.lat, prev.lon, w.lat, w.lon);
        cumKm += legKm;
      }
      var poiLabel = _pointTypeLabel(w);
      rows += '<tr><td>' + (i + 1) + '</td><td>' + _esc(w.name || ('Waypoint ' + (i + 1)))
        + (poiLabel ? ' <span class="poi">' + _esc(poiLabel) + '</span>' : '') + '</td>'
        + '<td>' + (legKm != null ? _fmtRouteDist(legKm) : '--') + '</td>'
        + '<td>' + (legKm != null ? _fmtRouteDist(cumKm) : '--') + '</td>'
        + '<td>' + (typeof w.lat === 'number' ? w.lat.toFixed(5) : '--') + '</td>'
        + '<td>' + (typeof w.lon === 'number' ? w.lon.toFixed(5) : '--') + '</td></tr>';
    }
    // Turn-by-turn directions from the ORS response. Omitted entirely for a
    // hand-drawn chain (no geometry → nothing invented).
    var steps = _pdfRouteSteps(route);
    var stepsSection = '';
    if (steps.length) {
      var stepRows = '';
      for (var s = 0; s < steps.length; s++) {
        stepRows += '<li>' + _esc(steps[s].instruction)
          + (steps[s].distance != null ? ' <span class="step-dist">'
            + _esc(_fmtRouteDist(steps[s].distance / 1000)) + '</span>' : '') + '</li>';
      }
      stepsSection = '<h2 style="font-size:14px;margin:18px 0 6px;">'
        + _t('panel.map.routeDetails', 'Route details') + '</h2>'
        + '<ol class="steps">' + stepRows + '</ol>';
    }
    // Map section: a real raster basemap <img> when rendered, else the
    // offline vector schematic. rasterMapDataUrl is a validated data: URL
    // (only ever produced by _renderPdfRouteMapImage), so embedding it here is
    // safe — never interpolates user input.
    var mapSection = rasterMapDataUrl && /^data:image\/png;base64,/.test(rasterMapDataUrl)
      ? '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.routeMap', 'Route Map') + '</h2>' +
        '<img src="' + rasterMapDataUrl + '" alt="' + _t('panel.savedRoutes.routeMapAlt', 'Route map') + '" style="width:100%;height:auto;border:1px solid #cbd5e1;border-radius:8px;"/>'
      : _buildRoutePdfMapSvg(route);
    return '<!doctype html><html><head><meta charset="utf-8"><title>' + _esc(route.name) + '</title>' +
      '<style>body{font-family:system-ui,sans-serif;color:#111;padding:24px;max-width:640px;margin:0 auto;}' +
      'h1{font-size:20px;margin:0 0 4px;} .meta{color:#555;font-size:12px;margin-bottom:16px;}' +
      '.stats{display:flex;flex-wrap:wrap;gap:16px;margin-bottom:16px;} .stats div{font-size:13px;}' +
      '.stats b{display:block;font-size:16px;} table{width:100%;border-collapse:collapse;font-size:12px;}' +
      'th,td{border:1px solid #ddd;padding:6px 8px;text-align:left;} th{background:#f5f5f5;}' +
      '.poi{display:inline-block;margin-left:6px;padding:1px 5px;border-radius:4px;background:#e0f2fe;color:#075985;font-size:10px;}' +
      '.steps{margin:0;padding-left:20px;font-size:12px;line-height:1.6;} .step-dist{color:#666;}' +
      '@media print{body{padding:0;}}</style></head><body>' +
      '<h1>' + _esc(route.name) + '</h1>' +
      '<div class="meta">' + _esc(actLabel)
        + (transport ? ' · ' + _esc(transport) : '')
        + ' · ' + _esc(_fmtDate(route.createdAt)) + '</div>' +
      '<div class="stats">' +
      '<div>' + _t('panel.savedRoutes.distance', 'Distance') + '<b>' + dist + '</b></div>' +
      '<div>' + _t('panel.savedRoutes.duration', 'Duration') + '<b>' + dur + '</b></div>' +
      '<div>' + _t('panel.savedRoutes.ascent', 'Ascent') + '<b>' + ascent + '</b></div>' +
      '<div>' + _t('panel.savedRoutes.descent', 'Descent') + '<b>' + descent + '</b></div>' +
      '<div>' + _t('panel.savedRoutes.waypoints', 'Waypoints') + '<b>' + wps.length + '</b></div>' +
      '</div>' +
      '<table><thead><tr><th>#</th><th>' + _t('panel.savedRoutes.waypoints', 'Waypoints') + '</th>'
        + '<th>' + _t('panel.savedRoutes.leg', 'Leg') + '</th>'
        + '<th>' + _t('panel.savedRoutes.total', 'Total') + '</th><th>Lat</th><th>Lon</th></tr></thead><tbody>' +
      rows + '</tbody></table>' +
      mapSection +
      _buildRoutePdfElevSvg(route) +
      stepsSection +
      '<p style="margin-top:16px;font-size:11px;color:#888;">' + _t('panel.savedRoutes.title', 'Routes') + ' · Trip Dialed</p>' +
      '</body></html>';
  }

  // Fit-to-bounds schematic map for the PDF: every waypoint is projected into
  // a single viewBox (zoom-to-all-waypoints), drawn as a polyline + numbered
  // markers with start/end accents. No tiles required — an honest vector
  // preview consistent with the in-app route shape (real geometry only).
  function _buildRoutePdfMapSvg(route) {
    // THE LINE, NOT THE STOPS: the offline schematic draws the same shape the
    // raster map and the app draw (user report 2026-12-12), so a route with 55
    // steps is never printed as one chord between its two ends.
    var wps = route && route.waypoints ? route.waypoints : [];
    var fallbackPts = [];
    for (var i = 0; i < wps.length; i++) {
      if (typeof wps[i].lat === 'number' && typeof wps[i].lon === 'number') fallbackPts.push(wps[i]);
    }
    var pts = _routeLinePoints(route, fallbackPts);
    if (pts.length < 2) {
      return '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.routeMap', 'Route Map') + '</h2>' +
        '<p style="color:#888;font-size:12px;">' + _t('panel.savedRoutes.mapPreview', 'Map preview not available') + '</p>';
    }
    var W = 600, H = 340, pad = 30;
    // Shared projection (js/route-ui-helpers.mjs) — aspect 'meet' fits the
    // shape uniformly and centres it, so this PDF vector map is the same shape
    // the in-app mini maps draw (no per-axis stretch) instead of a private
    // copy of the bounds math.
    var proj = _projectRouteSvg(pts, { width: W, height: H, pad: pad, aspect: 'meet' });
    if (proj.empty) {
      return '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.routeMap', 'Route Map') + '</h2>' +
        '<p style="color:#888;font-size:12px;">' + _t('panel.savedRoutes.mapPreview', 'Map preview not available') + '</p>';
    }
    var grid = '';
    for (var gx = 0; gx <= 6; gx++) {
      var gxp = (pad + (W - pad * 2) * gx / 6).toFixed(1);
      grid += '<line x1="' + gxp + '" y1="' + pad + '" x2="' + gxp + '" y2="' + (H - pad) + '" stroke="#e2e8f0" stroke-width="0.5"/>';
    }
    for (var gy = 0; gy <= 4; gy++) {
      var gyp = (pad + (H - pad * 2) * gy / 4).toFixed(1);
      grid += '<line x1="' + pad + '" y1="' + gyp + '" x2="' + (W - pad) + '" y2="' + gyp + '" stroke="#e2e8f0" stroke-width="0.5"/>';
    }
    var markers = '';
    for (var mm = 0; mm < proj.dots.length; mm++) {
      var dt = proj.dots[mm];
      var cx = dt.x.toFixed(1), cy = dt.y.toFixed(1);
      var fill = dt.isFirst ? '#10b981' : (dt.isLast ? '#e67e22' : '#06b6d4');
      markers += '<circle cx="' + cx + '" cy="' + cy + '" r="' + ((dt.isFirst || dt.isLast) ? 5 : 3.5) + '" fill="' + fill + '" stroke="#0b0c10" stroke-width="1"/>';
      markers += '<text x="' + cx + '" y="' + (cy - 8) + '" fill="#334155" font-size="9" font-weight="800" text-anchor="middle" font-family="system-ui,sans-serif">' + (mm + 1) + '</text>';
    }
    return '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.routeMap', 'Route Map') + '</h2>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;" role="img" aria-label="' + _esc(route.name) + ' route map">' +
      grid +
      '<path d="' + proj.pathD + '" fill="none" stroke="#06b6d4" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      markers +
      '</svg>';
  }

  // Elevation profile for the PDF. Plotted from the SHARED series
  // (RouteUiHelpers.routeElevationProfile), which prefers the calculated
  // route's own polyline — so a routed trip prints the real profile instead of
  // the "not available" note the waypoint-only version showed whenever the
  // stops carried no elevations (which is the normal case for ORS output).
  // X is cumulative distance, not point index: a profile plotted by index lies
  // about where the climbs are. Omitted with a note when nothing carries
  // elevation — never fabricated.
  function _buildRoutePdfElevSvg(route) {
    var heading = '<h2 style="font-size:14px;margin:18px 0 6px;">'
      + _t('panel.savedRoutes.elevation', 'Elevation Profile');
    var profile = (typeof _routeElevationProfile === 'function') ? _routeElevationProfile(route) : null;
    if (!profile || !profile.points || profile.points.length < 2 || profile.distance <= 0) {
      return heading + '</h2>'
        + '<p style="color:#888;font-size:12px;">'
        + _t('panel.savedRoutes.noElevationData', 'No elevation data for this route') + '</p>';
    }
    var W = 600, H = 150, padX = 20, padY = 16;
    var chartW = W - padX * 2, chartH = H - padY * 2;
    var minE = profile.min, maxE = profile.max;
    var eRange = (maxE - minE) || 100;
    var d = '', area = '';
    var pts = profile.points;
    for (var j = 0; j < pts.length; j++) {
      var x = padX + (pts[j].dist / profile.distance) * chartW;
      var y = padY + (1 - (pts[j].elev - minE) / eRange) * chartH;
      d += (j === 0 ? 'M ' : ' L ') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    area = d + ' L ' + (W - padX) + ' ' + (H - padY) + ' L ' + padX + ' ' + (H - padY) + ' Z';
    var lastE = pts[pts.length - 1].elev;
    var fromStops = profile.source === 'waypoints';
    return heading +
      ' <span style="font-weight:600;color:#64748b;font-size:12px;">(' + minE + '–' + maxE + ' m'
      + (fromStops ? ' · ' + _t('panel.savedRoutes.elevationFromStops', 'stops only') : '') + ')</span></h2>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;" role="img" aria-label="Elevation profile">' +
      '<path d="' + area + '" fill="rgba(6,182,212,0.15)"/>' +
      '<path d="' + d + '" fill="none" stroke="#06b6d4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<text x="' + padX + '" y="12" fill="#64748b" font-size="9" font-family="system-ui,sans-serif">' + maxE + ' m</text>' +
      '<text x="' + padX + '" y="' + (H - 4) + '" fill="#64748b" font-size="9" font-family="system-ui,sans-serif">' + minE + ' m</text>' +
      '<text x="' + (W - padX) + '" y="' + (H - 4) + '" fill="#64748b" font-size="9" font-family="system-ui,sans-serif" text-anchor="end">+' + Math.round(lastE) + ' m</text>' +
      '</svg>';
  }

  return {
    openMenu: _openRouteActionsMenu,
    buildMenuHtml: _buildActionsMenuInner,
    runAction: _runRouteAction,
    find: _findRoute,
    view: _viewRoute,
    edit: _editRoute,
    rename: _renameRoute,
    setActivity: _setActivity,
    duplicate: _duplicateRoute,
    export: _exportRoute,
    exportGpx: _exportGpx,
    exportPdf: _exportRoutePdf,
    exportPdfObject: _exportRoutePdfObject,
    useInTrip: _useInTrip,
    // The shared "open the designer with this route" journey — the one owner
    // of the sequence both the row menu and the detail CTA run.
    planTripWithRoute: planTripWithRoute,
    remove: _deleteRoute,
    buildPdfHtml: _buildRoutePdfHtml,
    buildPdfMapSvg: _buildRoutePdfMapSvg,
    buildPdfElevSvg: _buildRoutePdfElevSvg
  };
}

// Transitional factory for classic inlined scripts that cannot `import`.
// ESM consumers (e.g. MapView) should `import { createRouteActions }` directly.
if (typeof window !== 'undefined') {
  window.createRouteActions = createRouteActions;
}
