/**
 * SavedRoutesPanel — Panel matching proposal/saved_routes_panel_mockup.html v3.
 * ===============================================================================
 * Layout:
 *   Header:  Title + subtitle (route count) + New Route button
 *   Body:    Sidebar (search → sort pills → course list → + Create button)
 *            + Main area (map preview SVG + detail panel with stats, info, actions,
 *              elevation chart)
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
 *     waypoints:[{lat,lon,name}], transportMode, createdAt, routeFeature? }
 */

'use strict';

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
  var _haversineKm = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.haversineKm) || function (lat1, lon1, lat2, lon2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };
  var _fmtRouteDist = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.fmtRouteDist) || function (km) {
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
  var DETAIL_KEY = 'td_sr_detail_collapsed';

  var ACTIVITY_EMOJI = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.ACTIVITY_EMOJI) || { hiking: '⛰️', cycling: '🚴', running: '🏃', walking: '🚶' };
  var ACTIVITY_LABELS = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.ACTIVITY_LABELS) || { hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking' };
  var TRANSPORT_EMOJI = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.TRANSPORT_EMOJI) || { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' };
  var TRANSPORT_LABELS = (typeof window !== 'undefined' && window.RouteUiHelpers && window.RouteUiHelpers.TRANSPORT_LABELS) || { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' };

  /* ═══════════════════════════════════════════════════════════════
     STATE
     ═══════════════════════════════════════════════════════════════ */
  var _slotEl = null;
  var _sidebarCollapsed = false;
  var _detailCollapsed = false;
  var _selectedRouteId = null;
  var _searchQuery = '';
  var _sortOrder = 'recent';  // 'recent' | 'name' | 'distance'
  var _filterActivity = '';   // '' = any | 'hiking' | 'cycling' | 'running' | 'walking'
  var _filterMaxDist = 0;     // 0 = any | max-distance cap in km
  var _filterToggleEl = null;   // current filter popover toggle (for doc listeners)
  var _filterPopoverEl = null;  // current filter popover element
  var _overflowBtnEl = null;    // current ⋯ trigger (for doc outside-click dismissal)
  var _overflowMenuEl = null;   // current ⋯ actions menu
  var _actionsMenuEl = null;    // single reusable floating route-actions menu
  var _actionsRouteId = null;   // route id for the open actions menu
  var _docPopoverHandlers = false; // document click/esc attached once
  var _importFlow = null;       // { stage, ... } in-panel GPX import overlay state
  var _importTimer = null;      // progress-bar animation timer
  var _importStepers = null;    // rAF/timeout handle for staged progress
  var _dragDepth = 0;           // dragenter/leave depth counter on the drop zone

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
  function _findRoute(id) { var a = _getRouteActions(); return a ? a.find(id) : null; }
  function _renameRoute(id, name) { var a = _getRouteActions(); return a ? a.rename(id, name) : false; }
  function _editRoute(id) { var a = _getRouteActions(); if (a) a.edit(id); }
  function _duplicateRoute(id) { var a = _getRouteActions(); if (a) a.duplicate(id); }
  function _exportGpx(id) { var a = _getRouteActions(); if (a) a.exportGpx(id); }
  function _exportRoutePdf(id) { var a = _getRouteActions(); if (a) a.exportPdf(id); }
  function _useInTrip(id) { var a = _getRouteActions(); if (a) a.useInTrip(id); }
  function _deleteRoute(id) { var a = _getRouteActions(); if (a) a.remove(id); }

  var _drawMode = false;      // true when drawing a new route on an inline map
  var _drawWaypoints = [];     // [{ lat, lon, name }] — temporary waypoints being drawn
  var _drawMapInit = false;    // track whether Leaflet was initialized for draw mode
  var _drawInitTimer = null;
  var _previewMapInit = false; // track whether Leaflet was initialized for route preview map
  var _previewMapTimer = null;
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
  // Persist the cache metadata on the route record (a HINT — the badge and
  // every state read derive from the real SW cache via isRouteCached, §0.5).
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

  // Populate every visible [data-cache-route] badge from the real SW tile
  // cache (💾 cached / ⚠️ partial / hidden missing). Async + idempotent.
  function _refreshCacheBadges(slotEl) {
    if (!slotEl || typeof window === 'undefined' || !window.mapLeaflet
      || typeof window.mapLeaflet.isRouteCached !== 'function') return;
    var routes = _loadRoutes();
    var detailBtn = slotEl.querySelector('#sr-cache-btn');
    var detailRoute = null;
    if (detailBtn) {
      var _did = detailBtn.getAttribute('data-route-id');
      for (var dr = 0; dr < routes.length; dr++) if (String(routes[dr].id == null ? '' : routes[dr].id) === String(_did == null ? '' : _did)) { detailRoute = routes[dr]; break; }
    }
    var badges = slotEl.querySelectorAll('[data-cache-route]');
    // Update the detail cache button from the SELECTED route's real cache
    // state (so a reopened panel shows "Cached — click to delete" instead of
    // always "Download map"). Same tile/zoom opts the download used.
    if (detailRoute) {
      window.mapLeaflet.isRouteCached(detailRoute, {
        tileId: detailRoute.mapCacheTileId || 'osm',
        minZoom: detailRoute.mapCacheZoomMin || 12,
        maxZoom: detailRoute.mapCacheZoomMax || 16
      }).then(function (state) {
        if (!detailBtn) return;
        if (state === 'cached' || state === 'partial') {
          detailBtn.innerHTML = '💾 ' + (state === 'partial'
            ? _t('panel.savedRoutes.cachePartialShort', 'Cached (partial)')
            : _t('panel.savedRoutes.cached', 'Cached'));
          detailBtn.setAttribute('data-cache-state', state);
          detailBtn.setAttribute('aria-label', _t('panel.savedRoutes.deleteCacheLabel', 'Delete cached map'));
          detailBtn.title = _t('panel.savedRoutes.deleteCacheTitle', 'This route\'s map is stored offline — click to delete it');
          detailBtn.classList.remove('ul-cta--ghost');
          detailBtn.classList.add('ul-cta--ghost', 'sr-cache-btn--cached');
        } else {
          detailBtn.innerHTML = '⬇️ ' + _t('panel.savedRoutes.downloadMap', 'Download map');
          detailBtn.removeAttribute('data-cache-state');
          detailBtn.setAttribute('aria-label', _t('panel.savedRoutes.downloadMap', 'Download map'));
          detailBtn.title = _t('panel.savedRoutes.cacheTitle', 'Download this route\'s map area for offline use');
          detailBtn.classList.remove('sr-cache-btn--cached');
        }
      }).catch(function () { /* keep default label */ });
    }
    if (!badges.length) return;
    for (var b = 0; b < badges.length; b++) {
      (function (badge) {
        var id = badge.getAttribute('data-cache-route');
        var route = null;
        for (var r = 0; r < routes.length; r++) if (String(routes[r].id == null ? '' : routes[r].id) === String(id == null ? '' : id)) { route = routes[r]; break; }
        if (!route) { badge.hidden = true; return; }
        // Check against the SAME tile/zoom the download used (persisted on the
        // route record) — detection must match what was actually warmed. A
        // non-OSM tile or custom zoom range would otherwise always report
        // 'missing' on reopen (user report: map not detected after download).
        window.mapLeaflet.isRouteCached(route, {
          tileId: (route && route.mapCacheTileId) || 'osm',
          minZoom: (route && route.mapCacheZoomMin) || 12,
          maxZoom: (route && route.mapCacheZoomMax) || 16
        }).then(function (state) {
          if (state === 'cached') {
            badge.hidden = false;
            badge.textContent = '💾';
            badge.className = 'sr-cache-badge cached';
            badge.title = _t('panel.savedRoutes.cacheAvailable', 'Available offline');
          } else if (state === 'partial') {
            badge.hidden = false;
            badge.textContent = '⚠️';
            badge.className = 'sr-cache-badge partial';
            badge.title = _t('panel.savedRoutes.cachePartial', 'Partial offline coverage');
          } else {
            badge.hidden = true;
          }
        }).catch(function () { badge.hidden = true; });
      })(badges[b]);
    }
  }

  // Download a route's map area for offline use — <img> preload warming
  // through the SW (offline-map §0.3 fix). Reports progress on the button
  // and persists the cache hint on completion.
  function _downloadRouteMap(id, btn, slotEl) {
    var route = _findRoute(id);
    if (!route) return;
    if (!window.mapLeaflet || typeof window.mapLeaflet.warmRouteTiles !== 'function') {
      _toast(_t('panel.savedRoutes.cacheUnavailable', 'Offline maps are not available on this device'), 'error');
      return;
    }      var tileId = (route && route.mapCacheTileId) || 'osm';
    var zoomMin = (route && route.mapCacheZoomMin) || 12;
    var zoomMax = (route && route.mapCacheZoomMax) || 16;
    btn.disabled = true;      btn.innerHTML = '⏳ ' + _t('panel.savedRoutes.caching', 'Caching…') + ' <span class="sr-cache-progress" aria-hidden="true"></span>';
    var warmPromise;
    try {
      warmPromise = window.mapLeaflet.warmRouteTiles(route, {
      tileId: tileId, minZoom: zoomMin, maxZoom: zoomMax,
      maxTiles: 2000,
      onProgress: function (done, total) {
        btn.innerHTML = '⏳ ' + _t('panel.savedRoutes.caching', 'Caching…') + ' ' + done + '/' + total;
      },
      onComplete: function (loaded, failed, result) {
        var attempted = result && typeof result.attempted === 'number' ? result.attempted : loaded + failed;
        var cacheUnavailable = result && result.cacheUnavailable;
        var cacheCoverage = result && typeof result.coverage === 'number' ? result.coverage : null;
        var cacheCapped = !!(result && result.capped);
        // After warming, never claim success unless the tiles REALLY landed in
        // the SW tile cache. `loaded` counts network <img> fetches — if the
        // service worker wasn't controlling the page, nothing was stored, and
        // the button must say "Download" after a restart (it would be lying
        // otherwise). warmTilesForBbox re-verifies the real cache and reports
        // `verified`/`verifiedAll`; here we surface that truth (§ review).
        var verified = result && typeof result.verified === 'number' ? result.verified : null;
        var verifiedAll = !!(result && result.verifiedAll);
        if (cacheUnavailable) {
          btn.disabled = false;
          btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
          _toast(_t('panel.savedRoutes.cacheUnavailable', 'Offline maps are not available on this device'), 'error');
          return;
        }
        if (attempted === 0 && loaded === 0 && failed === 0) {
          btn.disabled = false;
          btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
          _toast(_t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection'), 'warn');
          return;
        }
        if (failed > 0 && loaded === 0) {

          btn.disabled = false;
          btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
          _toast(_t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection'), 'error');
        } else if (verified === 0 || (verified != null && !verifiedAll && cacheCoverage === 0)) {
          // Tiles fetched over the network but NOT persisted to the real SW
          // cache (e.g. the service worker wasn't ready/controlling yet).
          // Don't lie with “Cached” — surface a retry instead, so the user
          // knows the download didn't take.
          btn.disabled = false;
          btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
          _toast(_t('panel.savedRoutes.cacheRetryWaiting', 'Service worker not ready — try again in a moment'), 'warn');
        } else {
          // Re-enable on SUCCESS too — every error path resets it, so without
          // this the button stays disabled after a successful download (the
          // user request: it must flip to a clickable "Cached" / delete state,
          // never a dead disabled "Download map"). Only claim success when
          // warmTilesForBbox verified the tiles are REALLY in the cache.
          btn.disabled = false;
          _persistRouteCacheInfo(id, { tileId: tileId, zoomMin: zoomMin, zoomMax: zoomMax, at: Date.now() });
          btn.innerHTML = '✓ ' + _t('panel.savedRoutes.cached', 'Cached') + (cacheCoverage != null ? ' ' + cacheCoverage + '%' : '');
          _toast(cacheCapped
            ? _t('panel.savedRoutes.cachePartial', 'Partial offline coverage')
            : _t('panel.savedRoutes.cacheDone', 'Map cached for offline use'), cacheCapped ? 'warn' : 'success');
        }
        _refreshCacheBadges(slotEl);
      },
      onError: function () {
        btn.disabled = false;
        btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
        _toast(_t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection'), 'error');
      }
      });
    } catch (_) {
      btn.disabled = false;
      btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
      _toast(_t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection'), 'error');
      return;
    }
    // warmRouteTiles reports asynchronous failures through its rejected
    // promise. Handle them explicitly; otherwise the button remains stuck on
    // “Caching…” and browsers may log an unhandled rejection.
    if (warmPromise && typeof warmPromise.catch === 'function') {
      warmPromise.catch(function () {
        btn.disabled = false;
        btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
        _toast(_t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection'), 'error');
      });
    }
  }

  // Delete a route's cached map area from the REAL SW tile cache (user
  // request: once a route is cached, allow removing that cache). Removes the
  // persisted hint too, so the badge + button truthfully return to
  // "Download map".
  function _deleteRouteCache(id, btn, slotEl) {
    var route = _findRoute(id);
    if (!route) return;
    if (!window.mapLeaflet || typeof window.mapLeaflet.clearRouteCache !== 'function') {
      _toast(_t('panel.savedRoutes.cacheUnavailable', 'Offline maps are not available on this device'), 'error');
      return;
    }      var tileId = (route && route.mapCacheTileId) || 'osm';
    var zoomMin = (route && route.mapCacheZoomMin) || 12;
    var zoomMax = (route && route.mapCacheZoomMax) || 16;
    var doDelete = function () {
      btn.disabled = true;
      btn.innerHTML = '⏳ ' + _t('panel.savedRoutes.deletingCache', 'Deleting…');
      window.mapLeaflet.clearRouteCache(route, {
        tileId: tileId, minZoom: zoomMin, maxZoom: zoomMax
      }).then(function (res) {
        btn.disabled = false;
        if (res && res.deleted > 0) {
          _clearRouteCacheInfo(id);
          btn.removeAttribute('data-cache-state');
          btn.innerHTML = '⬇️ ' + _t('panel.savedRoutes.downloadMap', 'Download map');
          btn.title = _t('panel.savedRoutes.cacheTitle', 'Download this route\'s map area for offline use');
          _toast('🗑️ ' + _t('panel.savedRoutes.cacheDeleted', 'Cached map deleted'), 'success');
        } else {
          btn.innerHTML = '💾 ' + _t('panel.savedRoutes.cached', 'Cached');
          _toast(_t('panel.savedRoutes.cacheDeleteFailed', 'Nothing cached to delete'), 'warn');
        }
        _refreshCacheBadges(slotEl);
      }).catch(function () {
        btn.disabled = false;
        btn.innerHTML = '💾 ' + _t('panel.savedRoutes.cached', 'Cached');
        _toast(_t('panel.savedRoutes.cacheDeleteFailed', 'Nothing cached to delete'), 'warn');
        _refreshCacheBadges(slotEl);
      });
    };
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _t('panel.savedRoutes.deleteCacheTitle', 'Delete cached map'),
        message: _t('panel.savedRoutes.deleteCacheMsg', 'Remove this route\'s offline map? You will need an internet connection to download it again.'),
        confirmLabel: _t('panel.savedRoutes.deleteCache', 'Delete cache'),
        cancelLabel: _t('panel.savedRoutes.cancel', 'Cancel'),
        iconHtml: '🗑️',
        type: 'danger',
        onConfirm: doDelete
      });
    } else {
      doDelete();
    }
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

  function _loadDetailState() {
    try {
      return window.localStorage.getItem(DETAIL_KEY) === 'true';
    } catch (_) { return false; }
  }

  function _saveDetailState(collapsed) {
    try {
      window.localStorage.setItem(DETAIL_KEY, String(collapsed));
    } catch (_) {}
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
      '<h2><span aria-hidden="true">🗺️</span> ' + _t('panel.savedRoutes.title', 'Routes') +
      '<span class="subtitle">' + (total === 1 ? '1 route' : total + ' routes') + '</span>' +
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
      '<span class="sr-empty-icon-side" aria-hidden="true">🌍</span>' +
      '<span class="sr-empty-icon-main" aria-hidden="true">📭</span>' +
      '<span class="sr-empty-icon-side" aria-hidden="true">⛰️</span>' +
      '</div>' +
      '<div class="sr-empty-title">' + _t('panel.savedRoutes.empty', 'No routes yet') + '</div>' +
      '<div class="sr-empty-desc">' + _t('panel.savedRoutes.emptyDesc', 'Routes you create in the Trip Designer or save from the Map panel will appear here. Start planning your next adventure!') + '</div>' +
      '<div class="sr-empty-drop-hint">' +
      '<span class="sr-empty-drop-hint-ico" aria-hidden="true">📥</span>' +
      '<span class="sr-empty-drop-hint-txt" data-i18n="panel.savedRoutes.dropHint">Or drop a .gpx / .kml / .kmz file here to import it</span>' +
      '</div>' +
      '<div class="sr-empty-actions">' +
      '<button type="button" class="ul-cta ul-cta--solid sr-empty-cta" id="sr-empty-create">' +
      '＋ ' + _t('panel.savedRoutes.createFirst', 'Create First Route') + '</button>' +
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
      '<button type="button" class="ul-cta ul-cta--ghost ul-cta--sm sr-no-results-clear" id="sr-no-results-clear">🧹 ' +
      _t('panel.savedRoutes.clearSearch', 'Clear search') + '</button>' +
      '</div></div>';
  }

  // ── Intensity pill — ⚡ graded easy / moderate / strenuous ──
  function _buildIntensity(difficulty) {
    var level = Math.min(3, Math.max(1, parseInt(difficulty, 10) || 1));
    var key = level >= 3 ? 'strenuous' : (level === 2 ? 'moderate' : 'easy');
    var label = _t('panel.savedRoutes.intensity.' + key,
      key === 'strenuous' ? 'Strenuous' : (key === 'moderate' ? 'Moderate' : 'Easy'));
    return '<span class="sr-intensity ' + key + '" title="' + label + ' difficulty">' +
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
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].x < minX) minX = pts[i].x;
      if (pts[i].x > maxX) maxX = pts[i].x;
      if (pts[i].y < minY) minY = pts[i].y;
      if (pts[i].y > maxY) maxY = pts[i].y;
    }
    var spanX = Math.max(1e-9, maxX - minX);
    var spanY = Math.max(1e-9, maxY - minY);
    var d = '', sx = 0, sy = 0, ex = 0, ey = 0;
    for (var j = 0; j < pts.length; j++) {
      var px = pad + ((pts[j].x - minX) / spanX) * (W - pad * 2);
      // Invert lat so north is up.
      var py = pad + ((maxY - pts[j].y) / spanY) * (H - pad * 2);
      px = Math.max(pad, Math.min(W - pad, px));
      py = Math.max(pad, Math.min(H - pad, py));
      if (j === 0) {
        d += 'M' + px.toFixed(1) + ' ' + py.toFixed(1);
        sx = px; sy = py;
      } else {
        d += 'L' + px.toFixed(1) + ' ' + py.toFixed(1);
      }
      ex = px; ey = py;
    }
    // Decorative (aria-hidden): the row's name/meta carry the real info.
    // Start/end dots mirror the map preview colours (green start, amber end).
    // xMidYMid meet keeps the drawn shape honest (no axis stretch) — the
    // strip's background/border still read as a mini map chip.
    return '<div class="sr-route-preview">' +
      '<svg class="sr-route-preview-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
      '<path d="' + d + '" fill="none" stroke="var(--accent, #06b6d4)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>' +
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
      return { act: 'custom', icon: '✏️', label: cn };
    }
    return { act: act, icon: ACTIVITY_EMOJI[act] || '📍', label: ACTIVITY_LABELS[act] || act };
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

    return '<div class="' + cls + '" data-route-id="' + _esc(route.id) + '">' +
      '<div class="sr-course-header">' +
      '<span class="sr-course-icon" aria-hidden="true">' + ico + '</span>' +
      '<div class="sr-course-name">' + _esc(route.name) + '</div>' +
      _buildIntensity(diff) +
      '<button type="button" class="sr-overflow-trigger" aria-label="' + _t('panel.savedRoutes.routeActions', 'Route actions') + '" aria-haspopup="true" aria-expanded="false" data-route-id="' + _esc(route.id) + '">⋯</button>' +
      '</div>' +
      '<div class="sr-course-meta">' +
      '<span class="sr-badge ' + act + '">' + _esc(actDisp.label) + '</span>' +
      '<span>' + dist + '</span><span class="meta-sep">·</span>' +
      '<span>' + dur + '</span><span class="meta-sep">·</span>' +
      '<span>' + relTime + '</span>' +
      // Offline cache badge — populated async from the REAL SW tile cache
      // (offline-map §0.5: cache truth, never the mapCachedAt timestamp).
      '<span class="sr-cache-badge" data-cache-route="' + _esc(route.id) + '" hidden title="' + _t('panel.savedRoutes.cacheAvailable', 'Available offline') + '"></span>' +
      '</div>' +
      _buildRoutePreview(route) +
      _buildSparkline(route) +
      '</div>';
  }

  // ── Route map preview — real Leaflet map (initialized by _wirePreviewMap) ──
  function _buildRouteMap(route) {
    var wps = route && route.waypoints ? route.waypoints : [];
    if (wps.length < 2) {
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
      '<div id="map-inline-container" class="map-readonly pp-fill" ></div>' +
      // Map tools: locate-me (center on the user's device location) +
      // zoom-to-waypoints (re-fit the route bounds after panning/zooming).
      '<div class="sr-map-tools">' +
        '<button type="button" class="sr-map-tool" id="sr-map-locate" aria-label="' + _t('panel.savedRoutes.mapLocate', 'Center on my location') + '">📍</button>' +
        '<button type="button" class="sr-map-tool" id="sr-map-fit" aria-label="' + _t('panel.savedRoutes.mapFit', 'Zoom to route waypoints') + '">⛶</button>' +
      '</div>' +
      '<div class="sr-map-overlay-info">' +
      '<span class="dot origin"></span> Start' +
      '<span class="dot dest"></span> End' +
      '<span style="color:var(--text-tertiary,#64748b);">' + wps.length + ' waypoints</span>' +
      '</div></div>';
  }

  // ── Elevation chart SVG ──
  function _buildElevationChart(route) {
    var wps = route && route.waypoints ? route.waypoints : [];
    if (wps.length < 2) return '';

    // Honest elevation (user request): the profile only renders when EVERY
    // waypoint carries real elevation data. Waypoints are stored as
    // { lat, lon, name } with no elev, so the old `: 500` / midpoint
    // fallbacks drew a fake flat chart on every saved route — the section
    // is now omitted until real per-waypoint elevation exists.
    for (var k = 0; k < wps.length; k++) {
      if (wps[k].elev == null) return '';
    }

    var VB = { W: 400, H: 90, padX: 24, padY: 14 };
    var chartW = VB.W - VB.padX * 2;
    var chartH = VB.H - VB.padY * 2;
    var minE = Infinity, maxE = -Infinity;

    for (var i = 0; i < wps.length; i++) {
      var e = wps[i].elev;
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
    }
    var eRange = maxE - minE || 100;
    minE = Math.max(0, minE - 20);
    maxE = maxE + 20;
    eRange = maxE - minE || 100;

    var pathD = '';
    var areaD = '';
    for (var j = 0; j < wps.length; j++) {
      var x = VB.padX + (j / Math.max(1, wps.length - 1)) * chartW;
      var elev = wps[j].elev;
      var y = VB.padY + (1 - (elev - minE) / eRange) * chartH;
      if (j === 0) {
        pathD = 'M ' + x.toFixed(1) + ' ' + y.toFixed(1);
      } else {
        pathD += ' L ' + x.toFixed(1) + ' ' + y.toFixed(1);
      }
    }
    var lastY = pathD.match(/[\d.]+$/);
    lastY = lastY ? parseFloat(lastY[0]) : VB.padY + chartH;
    areaD = pathD + ' L ' + (VB.W - VB.padX) + ' ' + (VB.padY + chartH) + ' L ' + VB.padX + ' ' + (VB.padY + chartH) + ' Z';

    // Gradient IDs must be unique; suffix with route id
    var uid = (route.id || '0').replace(/[^a-z0-9]/gi, '');
    var lineId = 'srElevLine' + uid;
    var areaId = 'srElevArea' + uid;

    // Collapsed by default (user request): the chart hides behind the
    // header toggle (chevron) — the min/max/gain readout stays visible so
    // the card still earns its space when closed. Toggle wiring in
    // _bindEvents (header is a real <button>, so keyboard works natively).
    var chartId = 'sr-elev-chart-' + (uid || 'x');
    var svg = '<div class="sr-elev-wrap collapsed">' +
      '<button type="button" class="sr-elev-wrap-header" aria-expanded="false" aria-controls="' + chartId + '" aria-label="' + _t('panel.savedRoutes.elevationToggle', 'Toggle elevation profile') + '">' +
      '<span class="sr-elev-title"><span class="sr-elev-chev" aria-hidden="true">▸</span> 📈 ' + _t('panel.savedRoutes.elevation', 'Elevation Profile') + '</span>' +
      '<span class="sr-elev-minmax">' +
      '<span>Min ' + Math.round(minE).toLocaleString() + 'm</span>' +
      '<span>Max ' + Math.round(maxE).toLocaleString() + 'm</span>' +
      '<span class="gain">+' + Math.round(route.ascent || 0) + 'm gain</span>' +
      '</span></button>' +
      '<div class="sr-elev-chart" id="' + chartId + '">' +
      '<svg viewBox="0 0 ' + VB.W + ' ' + VB.H + '" style="width:100%;height:100%;overflow:visible;" aria-label="Elevation profile">' +
      '<defs><linearGradient id="' + lineId + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="var(--accent, #06b6d4)"/><stop offset="100%" stop-color="var(--accent-blue, #3b82f6)"/></linearGradient>' +
      '<linearGradient id="' + areaId + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent, #06b6d4)" stop-opacity="0.35"/><stop offset="100%" stop-color="var(--accent, #06b6d4)" stop-opacity="0.02"/></linearGradient></defs>' +
      '<line x1="' + VB.padX + '" y1="' + VB.padY + '" x2="' + (VB.W - VB.padX) + '" y2="' + VB.padY + '" stroke="rgba(255,255,255,0.04)" stroke-width="0.5"/>' +
      '<line x1="' + VB.padX + '" y1="' + (VB.padY + chartH / 2) + '" x2="' + (VB.W - VB.padX) + '" y2="' + (VB.padY + chartH / 2) + '" stroke="rgba(255,255,255,0.04)" stroke-width="0.5"/>' +
      '<line x1="' + VB.padX + '" y1="' + (VB.padY + chartH) + '" x2="' + (VB.W - VB.padX) + '" y2="' + (VB.padY + chartH) + '" stroke="rgba(255,255,255,0.04)" stroke-width="0.5"/>' +
      '<path d="' + areaD + '" fill="url(#' + areaId + ')"/>' +
      '<path d="' + pathD + '" fill="none" stroke="url(#' + lineId + ')" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

    // Waypoint dots
    for (var d = 0; d < wps.length; d++) {
      var dx = VB.padX + (d / Math.max(1, wps.length - 1)) * chartW;
      var delev = wps[d].elev;
      var dy = VB.padY + (1 - (delev - minE) / eRange) * chartH;
      var isEndpoint = (d === 0 || d === wps.length - 1);
      svg += '<circle cx="' + dx.toFixed(1) + '" cy="' + dy.toFixed(1) + '" r="' + (isEndpoint ? '4' : '3') + '" fill="' + (d === 0 ? 'var(--success, #10b981)' : (d === wps.length - 1 ? 'var(--sr-dest, #e67e22)' : 'var(--accent-blue, #3b82f6)')) + '" stroke="var(--sr-mapBg, #0b0c10)" stroke-width="' + (isEndpoint ? '1.5' : '1') + '"/>';
      if (isEndpoint) {
        svg += '<text x="' + dx.toFixed(1) + '" y="' + (dy - 8) + '" fill="' + (d === 0 ? 'var(--success, #10b981)' : 'var(--sr-dest, #e67e22)') + '" font-size="8" font-weight="900" text-anchor="middle" font-family="Sora,sans-serif">' + (d + 1) + '</text>';
      }
    }

    // Axis labels
    var totalDist = route.distance || 0;
    svg += '<text x="' + VB.padX + '" y="' + (VB.H + 4) + '" fill="var(--text-tertiary, #64748b)" font-size="7" font-weight="700" font-family="Sora,sans-serif">0</text>' +
      '<text x="' + (VB.W - VB.padX) + '" y="' + (VB.H + 4) + '" fill="var(--text-tertiary, #64748b)" font-size="7" font-weight="700" font-family="Sora,sans-serif" text-anchor="end">' + totalDist.toFixed(1) + ' km</text>';

    svg += '</svg></div></div>';
    return svg;
  }

  // ── Detail panel ──
  function _buildDetail(route) {
    if (!route) return '';

    var actDisp = _activityDisplay(route);
    var act = actDisp.act;
    var ico = actDisp.icon;
    var dist = route.distance != null ? _fmtRouteDist(route.distance) : '--';
    var dur = _fmtDuration(route.duration);
    var ascent = route.ascent != null ? '+' + _fmtRouteElev(route.ascent) : '-- m';
    var wps = route.waypoints || [];
    var createdAt = _fmtDate(route.createdAt);
    var transport = route.transportMode || 'walk';
    var diff = route.difficulty != null ? route.difficulty : 1;

    var detailCls = _detailCollapsed ? ' collapsed' : '';
    var detailExpanded = !_detailCollapsed;

    return '<div class="sr-detail' + detailCls + '">' +
      // Collapsible top bar — toggles the whole detail section (state persisted).
      '<div class="sr-detail-header">' +
      '<button type="button" class="sr-detail-toggle" id="sr-detail-toggle" ' +
      'aria-label="' + _t('panel.savedRoutes.toggleDetails', 'Toggle route details') + '" ' +
      'aria-expanded="' + (detailExpanded ? 'true' : 'false') + '" aria-controls="sr-detail-body">' +
      '<span class="sr-detail-toggle-chevron" aria-hidden="true">▾</span>' +
      '<span class="sr-detail-toggle-label">' + _t('panel.savedRoutes.routeDetails', 'Route details') + '</span>' +
      '</button>' +
      '</div>' +
      '<div class="sr-detail-body" id="sr-detail-body">' +
      '<div class="sr-detail-title" id="sr-detail-title" data-route-id="' + _esc(route.id) + '">' +
      '<span aria-hidden="true">' + ico + '</span> ' +
      '<span class="sr-title-text" id="sr-title-text">' + _esc(route.name) + '</span>' +
      '<button type="button" class="sr-title-rename" id="sr-title-rename" aria-label="' + _t('panel.savedRoutes.rename', 'Rename route') + '" title="' + _t('panel.savedRoutes.rename', 'Rename route') + '">✏️</button>' +
      '<span class="route-id">#' + _esc((route.id || '000').substring(0, 7)) + '</span>' +
      '</div>' +
      '<div class="sr-stats">' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">📏</span> ' + _t('panel.savedRoutes.distance', 'Distance') + '</div><div class="sr-stat-val accent">' + dist + '</div></div>' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">⏱️</span> ' + _t('panel.savedRoutes.duration', 'Duration') + ' <span class="sr-stat-est">(' + _t('panel.savedRoutes.estimated', 'est.') + ')</span></div><div class="sr-stat-val">' + dur + '</div></div>' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">⛰️</span> ' + _t('panel.savedRoutes.ascent', 'Ascent') + '</div><div class="sr-stat-val green">' + ascent + '</div></div>' +
      '</div>' +
      '<div class="sr-detail-group">' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">🎯</span> ' + _t('panel.savedRoutes.activity', 'Activity') + '</span><span class="sr-badge ' + act + '">' + _esc(actDisp.label) + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">' + (TRANSPORT_EMOJI[transport] || '🚶') + '</span> ' + _t('panel.savedRoutes.transport', 'Transport') + '</span><span>' + (TRANSPORT_LABELS[transport] || transport) + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">📅</span> ' + _t('panel.savedRoutes.created', 'Created') + '</span><span>' + createdAt + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">📍</span> ' + _t('panel.savedRoutes.waypoints', 'Waypoints') + '</span><span>' + wps.length + ' ' + _t('panel.savedRoutes.stops', 'stops') + '</span></div>' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">⚡</span> ' + _t('panel.savedRoutes.difficulty', 'Difficulty') + '</span>' + _buildIntensity(diff) + '</div>' +
      '</div>' +
      '<div class="sr-detail-actions">' +
      '<button type="button" class="ul-cta ul-cta--primary" id="sr-edit-btn" data-route-id="' + _esc(route.id) + '">✏️ ' + _t('panel.savedRoutes.edit', 'Edit Route') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--success" id="sr-plan-btn" data-route-id="' + _esc(route.id) + '">🧭 ' + _t('panel.savedRoutes.planTrip', 'Plan Trip') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--ghost" id="sr-cache-btn" data-route-id="' + _esc(route.id) + '" title="' + _t('panel.savedRoutes.cacheTitle', 'Download this route\'s map area for offline use') + '">⬇️ ' + _t('panel.savedRoutes.downloadMap', 'Download map') + '</button>' +
      '<button type="button" class="sr-overflow-trigger sr-overflow-trigger--detail" aria-label="' + _t('panel.savedRoutes.routeActions', 'Route actions') + '" aria-haspopup="true" aria-expanded="false" data-route-id="' + _esc(route.id) + '">⋯</button>' +
      '</div>' +
      _buildElevationChart(route) +
      '</div>' +
      '</div>';
  }

  // ── Draw mode view ──
  function _buildDrawMode() {
    var n = _drawWaypoints.length;
    return '<div class="sr-draw-map" id="sr-draw-map">' +
      '<div id="map-inline-container" class="map-readonly pp-fill"></div>' +
      '<div class="sr-draw-toolbar">' +
      '<span class="sr-draw-hint">🌍 ' + _t('panel.savedRoutes.drawHint', 'Click the map to place waypoints') + '</span>' +
      '<span class="sr-draw-hint pp-flex" ></span>' +
      '<span class="sr-draw-counter"><span aria-hidden="true">📍</span> <span class="count">' + n + '</span> ' + _t('panel.savedRoutes.drawPoints', 'points') + '</span>' +
      '<button type="button" class="ul-cta ul-cta--ghost" id="sr-draw-cancel">✕ ' + _t('panel.savedRoutes.cancel', 'Cancel') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--primary" id="sr-draw-save"' + (n < 2 ? ' disabled' : '') + '>💾 ' + _t('panel.savedRoutes.drawSave', 'Save Route') + '</button>' +
      '</div></div>';
  }

  // ── Full HTML ──
  // ── Condensed view — recent saved routes list (mirrors Favourites) ──
  function _buildCondensedView(routes, total) {
    var recent = routes.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var totalKm = 0;
    var actSet = {};
    for (var s = 0; s < routes.length; s++) {
      totalKm += (routes[s].distance || 0);
      actSet[routes[s].activity || 'hiking'] = true;
    }
    var actCount = Object.keys(actSet).length;

    // In the inspector sheet, the rail-sheet-head already carries the
    // title ("Routes") + route count via _syncSheetHead — skip the in-body
    // condensed header to avoid duplicated text (same guard as _buildHeader).
    // Standalone mounts keep the header as a fallback.
    var html = '<div class="sheet-condensed"><div class="panel-condensed panel-hero-tint--emerald">' +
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
        '<div class="panel-mini-stat"><div class="v v--warning">' + actCount + '</div><div class="l">' + _t('panel.savedRoutes.condActivities', 'Activities') + '</div></div>' +
      '</div>';

    if (recent.length === 0) {
      html += '<div class="sr-cond-empty">' +
        '<div class="sr-cond-empty-ico" aria-hidden="true">🌍</div>' +
        '<div class="sr-cond-empty-text">' + _t('panel.savedRoutes.empty', 'No routes yet') + '</div>' +
        '</div>';
    } else {
      html += '<div class="panel-featured">' +
        '<div class="panel-featured-title">' + _t('panel.savedRoutes.recentRoutes', 'Recent Routes') + '</div>';
      for (var k = 0; k < Math.min(recent.length, 4); k++) {
        var r = recent[k];
        var ico = ACTIVITY_EMOJI[r.activity] || '📍';
        html += '<div class="panel-featured-item sr-cond-item" data-route-id="' + _esc(r.id) + '" role="button" tabindex="0">' +
          '<div class="panel-featured-ico">' + ico + '</div>' +
          '<div class="panel-featured-body">' +
            '<div class="panel-featured-name">' + _esc(r.name || 'Untitled Route') + '</div>' +
            '<div class="panel-featured-cat">' + (ACTIVITY_LABELS[r.activity] || r.activity || 'Route') + '</div>' +
          '</div>' +
          '<div class="panel-featured-dist">' + (r.distance != null ? _fmtRouteDist(r.distance) : '') + '</div>' +
          '<span class="sr-cache-badge" data-cache-route="' + _esc(r.id) + '" hidden title="' + _t('panel.savedRoutes.cacheAvailable', 'Available offline') + '"></span>' +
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
  var ACTIVITY_ORDER = ['hiking', 'cycling', 'running', 'walking'];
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
        emoji: ACTIVITY_EMOJI[k] || '📍',
        label: ACTIVITY_LABELS[k] || (k.charAt(0).toUpperCase() + k.slice(1))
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
    var sidebarCls = _sidebarCollapsed ? ' collapsed' : '';
    var sidebarExpanded = !_sidebarCollapsed;

    var html = '<div class="sr-root">' +
      _buildHeader(routes);

    if (total === 0) {
      html += _buildEmptyState() + '</div>';
      return html;
    }

    // Filter and sort
    var filtered = _computeFilteredSorted(routes);

    // Auto-select first route if none selected
    if (!_selectedRouteId && filtered.length > 0) {
      _selectedRouteId = filtered[0].id;
    }
    var selectedRoute = null;
    for (var sr = 0; sr < routes.length; sr++) {
      if (routes[sr].id === _selectedRouteId) { selectedRoute = routes[sr]; break; }
    }
    // Fallback: if selected route was filtered out, pick first available
    if (!selectedRoute && filtered.length > 0) {
      _selectedRouteId = filtered[0].id;
      selectedRoute = filtered[0];
    }

    html += '<div class="sr-body">';

    // Sidebar
    html += '<div class="sr-sidebar' + sidebarCls + '" id="sr-sidebar">' +
      '<button type="button" class="sr-sidebar-toggle" id="sr-sidebar-toggle" aria-label="Toggle sidebar" aria-expanded="' + (sidebarExpanded ? 'true' : 'false') + '"></button>' +
      '<div class="sr-sidebar-content" id="sr-sidebar-content">' +
      '<div class="sr-search-bar">' +
      '<div class="sr-search-wrap">' +
      '<span class="search-ico" aria-hidden="true">🔍</span>' +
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
      '<button type="button" class="sr-popover-clear" id="sr-filter-clear">' + _t('panel.savedRoutes.clearFilters', 'Clear filters') + '</button>' +
      '<div class="sr-popover-divider"></div>' +
      '<button type="button" class="sr-popover-action" data-action="import-route">📥 ' + _t('panel.savedRoutes.importRouteFormats', 'Import route (GPX · KML/KMZ)') + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="sr-sort-row">' +
      '<span>' + _t('panel.savedRoutes.sort', 'Sort:') + '</span>' +
      '<button type="button" class="sr-sort-pill' + (_sortOrder === 'recent' ? ' active' : '') + '" data-sort="recent">' + _t('panel.savedRoutes.sortRecent', 'Recent') + '</button>' +
      '<button type="button" class="sr-sort-pill' + (_sortOrder === 'name' ? ' active' : '') + '" data-sort="name">' + _t('panel.savedRoutes.sortName', 'Name') + '</button>' +
      '<button type="button" class="sr-sort-pill' + (_sortOrder === 'distance' ? ' active' : '') + '" data-sort="distance">' + _t('panel.savedRoutes.sortDistance', 'Distance') + '</button>' +
      '</div>';

    if (filtered.length === 0) {
      html += _buildNoResults();
    } else {
      html += '<div class="sr-course-list" id="sr-course-list">';
      for (var ci = 0; ci < filtered.length; ci++) {
        html += _buildCourseItem(filtered[ci], filtered[ci].id === _selectedRouteId);
      }
      html += '<button type="button" class="sr-create-route-btn" id="sr-create-route">' +
        '＋ ' + _t('panel.savedRoutes.newRoute', 'New Route') + '</button>' +
      '</div>';
    }

    html += '</div></div>'; // .sr-sidebar-content / .sr-sidebar

    // Main area
    html += '<div class="sr-main">';
    if (_drawMode) {
      html += _buildDrawMode();
    } else if (selectedRoute) {
      html += _buildRouteMap(selectedRoute);
      html += _buildDetail(selectedRoute);
    } else {
      html += '<div class="sr-empty"><div class="sr-empty-content">' +
        '<div class="sr-empty-icons"><span class="sr-empty-icon-select" aria-hidden="true">📂</span></div>' +
        '<div class="sr-empty-title">' + _t('panel.savedRoutes.selectRoute', 'Select a route') + '</div>' +
        '<div class="sr-empty-desc">' + _t('panel.savedRoutes.selectRouteDesc', 'Choose a route from the sidebar to view its details.') + '</div>' +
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
        listHtml += '<button type="button" class="sr-create-route-btn" id="sr-create-route">＋ ' +
          _t('panel.savedRoutes.newRoute', 'New Route') + '</button>';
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
        var cbtn = listEl.querySelector('#sr-create-route');
        if (cbtn) cbtn.addEventListener('click', function () { _enterDrawMode(); });
      }
    }
    // Re-check any offline-cache badges that now exist in the refreshed list.
    _refreshCacheBadges(slotEl);
  }

  function bindEvents(slotEl) {
    if (!slotEl) return;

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
        toggleBtn.setAttribute('aria-expanded', _sidebarCollapsed ? 'false' : 'true');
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

    // ── Detail section collapse/expand (persisted) ──
    // Toggled IN PLACE on the live .sr-detail element — never a full panel
    // rebuild. The old _rerender() wiped #map-inline-container and re-booted
    // the singleton Leaflet map on every toggle, which raced the sheet
    // reveal/size change and repeatedly landed as a BLANK map. Flipping the
    // collapsed class + aria-expanded preserves the map DOM; the map only
    // needs an invalidateSize when collapse/expand changes its available
    // height (ResizeObserver usually covers it, this is a belt-and-braces
    // nudge so tiles re-layout immediately).
    var detailToggle = slotEl.querySelector('#sr-detail-toggle');
    if (detailToggle) {
      detailToggle.addEventListener('click', function () {
        _detailCollapsed = !_detailCollapsed;
        _saveDetailState(_detailCollapsed);
        var detailEl = slotEl.querySelector('.sr-detail');
        if (detailEl) {
          detailEl.classList.toggle('collapsed', _detailCollapsed);
        }
        detailToggle.setAttribute('aria-expanded', _detailCollapsed ? 'false' : 'true');
        // Collapse/expand changes .sr-map's share of .sr-main — nudge Leaflet
        // so tiles render at the new size instead of staying blurred/blank.
        setTimeout(function () {
          try {
            if (window.mapLeaflet && window.mapLeaflet.mapInstance
                && typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
              window.mapLeaflet.mapInstance.invalidateSize();
            }
          } catch (_) {}
        }, 60);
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

    // ── Elevation Profile toggle — collapsed by default ──
    var elevHeaders = slotEl.querySelectorAll('.sr-elev-wrap-header');
    for (var eh = 0; eh < elevHeaders.length; eh++) {
      (function (hdr) {
        hdr.addEventListener('click', function () {
          var wrap = hdr.parentNode;
          var open = wrap.classList.toggle('collapsed') === false;
          hdr.setAttribute('aria-expanded', String(open));
        });
      })(elevHeaders[eh]);
    }

    // ── Sort pills ──
    var sortPills = slotEl.querySelectorAll('.sr-sort-pill');
    for (var sp = 0; sp < sortPills.length; sp++) {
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

    // ── Empty state create button ──
    var emptyCreate = slotEl.querySelector('#sr-empty-create');
    if (emptyCreate) {
      emptyCreate.addEventListener('click', function () {
        _enterDrawMode();
      });
    }

    // ── Edit button (top-level primary action) ──
    var editBtn = slotEl.querySelector('#sr-edit-btn');
    if (editBtn) {
      editBtn.addEventListener('click', function () {
        _editRoute(this.getAttribute('data-route-id'));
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
    var cacheBtn = slotEl.querySelector('#sr-cache-btn');
    if (cacheBtn) {
      cacheBtn.addEventListener('click', function () {
        var _rid = this.getAttribute('data-route-id');
        if (this.getAttribute('data-cache-state')) {
          _deleteRouteCache(_rid, this, slotEl);
        } else {
          _downloadRouteMap(_rid, this, slotEl);
        }
      });
    }
    // Reflect REAL cache truth on every visible route badge + the detail
    // cache button (offline-map §0.5) — async, runs after render so the
    // course items exist.
    _refreshCacheBadges(slotEl);

    // ── Plan Trip button ──
    var planBtn = slotEl.querySelector('#sr-plan-btn');
    if (planBtn) {
      planBtn.addEventListener('click', function () {
        // Flip the shell into designing (trip planning) mode — the
        // 'plan' panel isn't registered with InspectorSlot, and the
        // welcome banner's "Plan a Trip" CTA uses globalShellMode.
        if (typeof window !== 'undefined' && window.globalShellMode
          && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('designing');
        }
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
      if (_srSel && _srSel.waypoints && _srSel.waypoints.length >= 2) {
        _wirePreviewMap(_srSel);
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     ROUTE PREVIEW MAP
     ═══════════════════════════════════════════════════════════════ */

  // Initialize the inline Leaflet map (singleton #map-view-modal mounted
  // into #map-inline-container) and draw the route's waypoints + polyline.
  function _wirePreviewMap(route) {
    if (typeof window === 'undefined' || !window.mapLeaflet || typeof window.mapLeaflet.bootInlineMap !== 'function') return;
    if (_previewMapInit) return;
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
        onReady: function () { _drawPreviewRoute(route); }
      });
      // Only mark initialized when the boot actually fired (container was
      // present) — otherwise leave the guard unset so we retry next render.
      if (booted) _previewMapInit = true;
    }, 50);
  }

  // Draw numbered waypoint markers + connecting polyline, fit bounds.
  function _drawPreviewRoute(route) {
    var L = window.L;
    var mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (!L || !mi) return;
    var wps = (route && route.waypoints) || [];
    if (wps.length < 2) return;

    // Remove any previous preview group (route switch)
    if (mi._srPreviewGroup) { try { mi.removeLayer(mi._srPreviewGroup); } catch (_) {} }
    var group = L.layerGroup();
    mi._srPreviewGroup = group;
    group.addTo(mi);

    var latlngs = [];
    for (var w = 0; w < wps.length; w++) {
      var wp = wps[w];
      if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
      latlngs.push([wp.lat, wp.lon]);
      var isFirst = w === 0;
      var isLast = w === wps.length - 1 && wps.length >= 2;
      var color = isFirst ? 'var(--success, #10b981)' : (isLast ? 'var(--sr-dest, #e67e22)' : 'var(--accent-blue, #3b82f6)');
      var marker = window.mapLeaflet.makeWaypointMarker(L, wp.lat, wp.lon, w + 1, color);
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

    _wirePreviewMapTools(mi, group);
  }

  // Map tools (user request): 📍 locate-me centers the map on the device's
  // GPS position; ⛶ fit re-fits the route bounds after the user pans/zooms.
  // The buttons live in the freshly rendered .sr-map-tools markup, so a
  // per-render bind flag prevents listener stacking across re-renders.
  function _wirePreviewMapTools(mi, group) {
    if (!_slotEl || !mi) return;
    var tools = _slotEl.querySelector('.sr-map-tools');
    if (!tools || tools._srToolsBound) return;
    tools._srToolsBound = true;
    var locateBtn = tools.querySelector('#sr-map-locate');
    if (locateBtn) {
      locateBtn.addEventListener('click', function () {
        if (!navigator || !navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
          if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') window.globalShowToast('Location isn\'t available in this browser.', 'error');
          return;
        }
        navigator.geolocation.getCurrentPosition(function (pos) {
          try { mi.setView([pos.coords.latitude, pos.coords.longitude], 13, { animate: true }); } catch (_) {}
        }, function () {
          if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') window.globalShowToast('Could not get your location.', 'error');
        }, { timeout: 8000, maximumAge: 30000 });
      });
    }
    var fitBtn = tools.querySelector('#sr-map-fit');
    if (fitBtn) {
      fitBtn.addEventListener('click', function () {
        // Read the CURRENT preview group off the map instance instead of
        // the captured `group` param: _drawPreviewRoute stores it as
        // mi._srPreviewGroup, so a route redraw in place never leaves a
        // stale bounds closure.
        var cur = mi._srPreviewGroup;
        if (!cur) return;
        try { mi.fitBounds(cur.getBounds(), { padding: [24, 24] }); } catch (_) {}
      });
    }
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

  // Safe removal of the transient hidden file <input>: the { once: true }
  // focus listener can fire and detach it BEFORE the change handler runs
  // (the picker auto-focuses the hidden input), so both cleanup sites guard
  // on parentNode — never call removeChild on an already-detached node
  // (avoids "node is not a child of this node" console warnings).
  function _removeHiddenInput(input) {
    try {
      if (input && input.parentNode) input.parentNode.removeChild(input);
    } catch (_) {}
  }

  // ── GPX Import (shared js/gpx.mjs GpxParser) — creates a saved route
  // directly from a .gpx file, without needing to draw it in the map first.
  //
  // User request (2026-08): the flow is now a guided in-panel overlay —
  //   1. read the file → 2. show a PRE-IMPORT summary (what will be imported:
  //      name, waypoint count, distance, duration, ascent) → 3. on Confirm,
  //      run a short progress stage → 4. save → 5. show a POST-IMPORT summary.
  // Drag-and-drop over the empty state feeds a File directly into the same
  // _startGpxImport path (no separate picker-round-trip).
  function _importGpxRoute() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gpx,.xml,.kml,.kmz';
    input.style.display = 'none';
    document.body.appendChild(input);
    var _cleanupInput = function () {
      window.removeEventListener('focus', _cleanupInput);
      _removeHiddenInput(input);
    };
    window.addEventListener('focus', _cleanupInput, { once: true });
    input.addEventListener('change', function () {
      window.removeEventListener('focus', _cleanupInput);
      var file = input.files && input.files[0];
      _removeHiddenInput(input);
      if (!file) return;
      _startGpxImport(file);
    });
    input.click();
  }

  // Build the import-overlay DOM from the current _importFlow state.
  function _buildImportOverlayHtml() {
    var f = _importFlow;
    if (!f) return '';
    if (f.stage === 'error') {
      return '<div class="sr-import-overlay" data-sr-import-stage="error" role="alertdialog" aria-label="' + _esc(_t('panel.savedRoutes.importError', 'Import failed')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">⚠️</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.importError', 'Import failed')) + '</div>' +
        '<div class="sr-import-card-msg">' + _esc(f.error || '') + '</div>' +
        '<div class="sr-import-actions">' +
        '<button type="button" class="ul-cta ul-cta--ghost" id="sr-import-close">' + _esc(_t('panel.savedRoutes.close', 'Close')) + '</button>' +
        '</div>' +
        '</div></div>';
    }
    if (f.stage === 'preview') {
      var kmTxt = _fmtRouteDist(f.km);
      var durTxt = _importFmtDuration(f.durMin);
      var wpTxt = f.wps.length + (f.truncatedTo && f.totalWps ? ' / ' + f.totalWps : '');
      return '<div class="sr-import-overlay" data-sr-import-stage="preview" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.savedRoutes.importPreviewTitle', 'Review import')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">🗺️</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.importPreviewTitle', 'Review import')) + '</div>' +
        '<div class="sr-import-card-sub">' + _esc(_t('panel.savedRoutes.importPreviewSub', 'This is what will be imported:')) + '</div>' +
        '<div class="sr-import-stats">' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.name">' + _esc(_t('panel.savedRoutes.name', 'Name')) + '</span><span class="sr-import-stat-val">' + _esc(f.name) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.waypoints">' + _esc(_t('panel.savedRoutes.waypoints', 'Waypoints')) + '</span><span class="sr-import-stat-val">' + wpTxt + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.distance">' + _esc(_t('panel.savedRoutes.distance', 'Distance')) + '</span><span class="sr-import-stat-val">' + kmTxt + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.duration">' + _esc(_t('panel.savedRoutes.duration', 'Duration')) + '</span><span class="sr-import-stat-val">' + durTxt + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.ascent">' + _esc(_t('panel.savedRoutes.ascent', 'Ascent')) + '</span><span class="sr-import-stat-val">' + _fmtRouteElev(f.ascent) + '</span></div>' +
        '</div>' +
        _importCapNoteHtml(f) +
        _importActivityPickerHtml(f) +
        '<div class="sr-import-actions">' +
        '<button type="button" class="ul-cta ul-cta--ghost" id="sr-import-cancel">' + _esc(_t('panel.savedRoutes.cancel', 'Cancel')) + '</button>' +
        '<button type="button" class="ul-cta ul-cta--primary" id="sr-import-confirm">📥 ' + _esc(_t('panel.savedRoutes.importConfirm', 'Import')) + '</button>' +
        '</div>' +
        '</div></div>';
    }
    if (f.stage === 'progress') {
      var pct = f.pct || 0;
      return '<div class="sr-import-overlay" data-sr-import-stage="progress" role="status" aria-label="' + _esc(_t('panel.savedRoutes.gpxImporting', 'Importing…')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">⏳</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.gpxImporting', 'Importing…')) + '</div>' +
        '<div class="sr-import-card-msg">' + _esc(f.progressMsg || '') + '</div>' +
        '<div class="sr-import-progress">' +
        '<div class="sr-import-progress-bar"><div class="sr-import-progress-fill" data-bind="sr-import-progress-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="sr-import-progress-pct" data-bind="sr-import-progress-pct">' + pct + '%</div>' +
        '</div>' +
        '</div></div>';
    }
    if (f.stage === 'done') {
      var wpTxtD = f.wps.length + (f.truncatedTo && f.totalWps ? ' / ' + f.totalWps : '');
      return '<div class="sr-import-overlay" data-sr-import-stage="done" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.savedRoutes.importedDone', 'Import complete')) + '">' +
        '<div class="sr-import-card">' +
        '<div class="sr-import-card-ico" aria-hidden="true">✅</div>' +
        '<div class="sr-import-card-title">' + _esc(_t('panel.savedRoutes.importedDone', 'Import complete')) + '</div>' +
        '<div class="sr-import-card-sub">' + _esc(_t('panel.savedRoutes.importedDoneSub', 'Your new route has been saved:')) + '</div>' +
        '<div class="sr-import-stats">' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.name">' + _esc(_t('panel.savedRoutes.name', 'Name')) + '</span><span class="sr-import-stat-val">' + _esc(f.name) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.waypoints">' + _esc(_t('panel.savedRoutes.waypoints', 'Waypoints')) + '</span><span class="sr-import-stat-val">' + wpTxtD + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.distance">' + _esc(_t('panel.savedRoutes.distance', 'Distance')) + '</span><span class="sr-import-stat-val">' + _fmtRouteDist(f.km) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.duration">' + _esc(_t('panel.savedRoutes.duration', 'Duration')) + '</span><span class="sr-import-stat-val">' + _importFmtDuration(f.durMin) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.ascent">' + _esc(_t('panel.savedRoutes.ascent', 'Ascent')) + '</span><span class="sr-import-stat-val">' + _fmtRouteElev(f.ascent) + '</span></div>' +
        '<div class="sr-import-stat"><span class="sr-import-stat-lbl" data-i18n="panel.savedRoutes.activity">' + _esc(_t('panel.savedRoutes.activity', 'Activity')) + '</span><span class="sr-import-stat-val">' + _esc(_importActivityLabel(f)) + '</span></div>' +
        '</div>' +
        _importCapNoteHtml(f) +
        '<div class="sr-import-actions">' +
        '<button type="button" class="ul-cta ul-cta--primary" id="sr-import-view">👁️ ' + _esc(_t('panel.savedRoutes.importViewRoute', 'View Route')) + '</button>' +
        '<button type="button" class="ul-cta ul-cta--ghost" id="sr-import-close">' + _esc(_t('panel.savedRoutes.close', 'Close')) + '</button>' +
        '</div>' +
        '</div></div>';
    }
    return '';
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

  // Live-nudge the progress bar without re-rendering the overlay card —
  // used by FileReader.onprogress while a large GPX file is being read.
  function _updateImportProgressUi(pct) {
    if (!_slotEl) return;
    var fill = _slotEl.querySelector('[data-bind="sr-import-progress-fill"]');
    var pctEl = _slotEl.querySelector('[data-bind="sr-import-progress-pct"]');
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (fill) fill.style.width = pct + '%';
    if (pctEl) pctEl.textContent = pct + '%';
  }

  // Cap notice in the review/done summaries when the file's point count
  // exceeded the import limit — the summary must tell the honest story
  // behind a truncation instead of silently hiding the dropped points.
  function _importCapNoteHtml(f) {
    if (!f || !f.truncatedTo || !f.totalWps || f.totalWps <= f.wps.length) return '';
    return '<div class="sr-import-cap-note" role="note">' +
      '⚠️ ' + _esc(_t('panel.savedRoutes.importCapped', 'Large file: {total} points found — limited to the first {limit}.')
        .replace('{total}', String(f.totalWps)).replace('{limit}', String(f.truncatedTo))) +
      '</div>';
  }

  // ── Import activity picker (user request) ────────────────────────────
  // Shown on the review card only when the Activities Customisation extension
  // is enabled (plugin_activities !== 'false'). Options mirror the app's
  // canonical catalog: the UNIFIED_ACTIVITIES labels map to the route record
  // vocabulary (hiking/cycling/running/walking), each honoring its
  // activity_<Label> toggle, plus the saved custom activity when one exists.
  var IMPORT_ACTIVITY_MAP = [
    { toggle: 'Walk',  value: 'walking',  label: 'Walking',  icon: '🚶' },
    { toggle: 'Hike',  value: 'hiking',   label: 'Hiking',   icon: '⛰️' },
    { toggle: 'Run',   value: 'running',  label: 'Running',  icon: '🏃' },
    { toggle: 'Cycle', value: 'cycling',  label: 'Cycling',  icon: '🚴' }
  ];
  function _importActivityOptions() {
    if (typeof localStorage === 'undefined') return null;
    if (localStorage.getItem('plugin_activities') === 'false') return null;
    var opts = [];
    for (var i = 0; i < IMPORT_ACTIVITY_MAP.length; i++) {
      var m = IMPORT_ACTIVITY_MAP[i];
      if (localStorage.getItem('activity_' + m.toggle) === 'false') continue;
      opts.push({ value: m.value, label: m.label, icon: m.icon });
    }
    var customName = String(localStorage.getItem('customActivityName') || '').trim();
    if (customName) {
      var em = customName.match(/^([\u{1F000}-\u{1FFFF}\u{2300}-\u{27BF}]+)/u);
      opts.push({ value: 'custom', label: customName, icon: (em && em[1]) || '✏️', custom: true });
    }
    if (!opts.length) {
      // Broken config (every toggle off): fall back to the full built-in set
      // so the picker never renders empty.
      for (var j = 0; j < IMPORT_ACTIVITY_MAP.length; j++) {
        opts.push({ value: IMPORT_ACTIVITY_MAP[j].value, label: IMPORT_ACTIVITY_MAP[j].label, icon: IMPORT_ACTIVITY_MAP[j].icon });
      }
    }
    return opts;
  }
  function _importDefaultActivity() {
    var opts = _importActivityOptions();
    if (!opts || !opts.length) return 'hiking';
    for (var i = 0; i < opts.length; i++) if (opts[i].value === 'hiking') return 'hiking';
    return opts[0].value;
  }
  function _importActivityPickerHtml(f) {
    var opts = _importActivityOptions();
    if (!opts || !opts.length) return '';
    var pills = '';
    for (var i = 0; i < opts.length; i++) {
      var on = opts[i].value === (f.activity || 'hiking');
      pills += '<button type="button" class="sr-import-act-opt' + (on ? ' active' : '') + '" data-import-activity="' + opts[i].value + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" title="' + _esc(opts[i].label) + '">' +
        '<span class="sr-import-act-ico" aria-hidden="true">' + opts[i].icon + '</span>' +
        '<span class="sr-import-act-name">' + _esc(opts[i].label) + '</span>' +
        '</button>';
    }
    return '<div class="sr-import-act">' +
      '<div class="sr-import-act-lbl" data-i18n="panel.savedRoutes.activity">' + _esc(_t('panel.savedRoutes.activity', 'Activity')) + '</div>' +
      '<div class="sr-import-act-opts" role="radiogroup" aria-label="' + _esc(_t('panel.savedRoutes.activity', 'Activity')) + '">' + pills + '</div>' +
      '</div>';
  }
  function _importActivityLabel(f) {
    if (!f) return 'Hiking';
    if (f.activity === 'custom') {
      return (f.customName && String(f.customName).trim()) ? String(f.customName).trim() : 'Custom';
    }
    var opts = _importActivityOptions();
    if (opts) {
      for (var i = 0; i < opts.length; i++) if (opts[i].value === f.activity) return opts[i].label;
    }
    var map = { hiking: 'Hiking', walking: 'Walking', running: 'Running', cycling: 'Cycling' };
    return map[f.activity] || 'Hiking';
  }

  // Human-readable duration from minutes (same walking-pace estimate the
  // import persists).
  function _importFmtDuration(min) {
    min = Number(min) || 0;
    if (min < 60) return Math.round(min) + ' min';
    var h = Math.floor(min / 60);
    var m = Math.round(min % 60);
    return h + ' h ' + (m ? m + ' min' : '');
  }

  // Render (or update) the in-panel import overlay. Calling with a stage
  // change re-renders the card; calling with the same stage only nudges the
  // progress bar percentages (no DOM teardown). Appended inside .sr-root (the
  // positioned context) so the absolute overlay spans the panel body.
  function _renderImportOverlay() {
    if (!_slotEl) return;
    var existing = _slotEl.querySelector('.sr-import-overlay');
    var html = _buildImportOverlayHtml();
    if (existing) {
      existing.outerHTML = html;
    } else {
      var tmp = document.createElement('div');
      tmp.innerHTML = html;
      var node = tmp.firstElementChild;
      if (node) {
        var root = _slotEl.querySelector('.sr-root');
        (root || _slotEl).appendChild(node);
      }
    }
    _bindImportOverlay();
  }

  function _closeImportOverlay() {
    if (_importTimer) { try { clearTimeout(_importTimer); } catch (_) {} _importTimer = null; }
    _importFlow = null;
    var el = _slotEl && _slotEl.querySelector('.sr-import-overlay');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  // Wire the overlay buttons (preview confirm/cancel, progress, done, error).
  function _bindImportOverlay() {
    if (!_slotEl) return;
    var cancel = _slotEl.querySelector('#sr-import-cancel');
    if (cancel) cancel.addEventListener('click', function () { _closeImportOverlay(); });
    var close = _slotEl.querySelector('#sr-import-close');
    if (close) close.addEventListener('click', function () {
      var wasDone = _importFlow && _importFlow.stage === 'done';
      _closeImportOverlay();
      if (wasDone) _rerender();
    });
    var confirmBtn = _slotEl.querySelector('#sr-import-confirm');
    if (confirmBtn) confirmBtn.addEventListener('click', function () { _runImportProgress(); });
    // Activity picker pills (review card): selecting one updates the flow's
    // activity and the radiogroup state (active pill + aria-checked).
    var actOpts = _slotEl.querySelectorAll('[data-import-activity]');
    for (var a = 0; a < actOpts.length; a++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          if (!_importFlow) return;
          var val = btn.getAttribute('data-import-activity');
          _importFlow.activity = val;
          var all = _slotEl.querySelectorAll('[data-import-activity]');
          for (var x = 0; x < all.length; x++) {
            var on = all[x].getAttribute('data-import-activity') === val;
            all[x].classList.toggle('active', on);
            all[x].setAttribute('aria-checked', on ? 'true' : 'false');
          }
        });
      })(actOpts[a]);
    }
    var viewBtn = _slotEl.querySelector('#sr-import-view');
    if (viewBtn) viewBtn.addEventListener('click', function () {
      var id = _importFlow && _importFlow.routeId;
      var wasDone = _importFlow && _importFlow.stage === 'done';
      _closeImportOverlay();
      _rerender();
      if (id) { _selectedRouteId = id; _rerender(); }
    });
  }

  // Entry point for BOTH the file picker and drag-and-drop. Reads + parses
  // the file, then shows the pre-import review.
  function _startGpxImport(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      _toast(_t('panel.savedRoutes.gpxTooLarge', 'GPX file too large') + ' (' + (file.size / 1024 / 1024).toFixed(1) + ' MB). ' + _t('panel.savedRoutes.maxSize', 'Max is 10 MB.'), 'warn');
      return;
    }
    // Reading phase: drive the bar from the FileReader's REAL byte progress
    // (6% → 48%) so genuinely large GPX files show live movement instead of a
    // frozen bar. Small files read near-instantly and onprogress may never
    // fire — the baseline below still paints a determinate bar.
    _importFlow = { stage: 'progress', pct: 6, progressMsg: _t('panel.savedRoutes.reading', 'Reading file…') };
    _renderImportOverlay();
    _toast(_t('panel.savedRoutes.gpxImporting', 'Reading GPX file…'), 'info');
    var reader = new FileReader();
    reader.onprogress = function (e) {
      if (!_importFlow || _importFlow.stage !== 'progress') return;
      if (e && e.lengthComputable && e.total > 0) {
        var p = 6 + Math.round(42 * (e.loaded / e.total));
        if (p > (_importFlow.pct || 0)) {
          _importFlow.pct = p;
          _updateImportProgressUi(p);
        }
      }
    };
    reader.onload = function () {
      _importFlow = _importFlow || {};
      _importFlow.stage = 'progress';
      _importFlow.pct = 52;
      _importFlow.progressMsg = _t('panel.savedRoutes.parsing', 'Parsing waypoints…');
      _renderImportOverlay();
      // Route by the selected filename: .kml/.kmz → KmlParser, else GpxParser.
      // Keeps a single import entry accepting every supported route format.
      var isKml = /(\.km[lz])$/i.test(String(file && file.name || ''));
      if (isKml && (!window.KmlParser || typeof window.KmlParser.parse !== 'function')) {
        _importFlow = { stage: 'error', error: _t('panel.savedRoutes.gpxUnavailable', 'KML importer unavailable. Please update the app.') };
        _renderImportOverlay();
        return;
      }
      if (!isKml && (!window.GpxParser || typeof window.GpxParser.parse !== 'function')) {
        _importFlow = { stage: 'error', error: _t('panel.savedRoutes.gpxUnavailable', 'GPX importer unavailable. Please update the app.') };
        _renderImportOverlay();
        return;
      }
      var result;
      try {
        result = isKml
          ? window.KmlParser.parse(reader.result, { limit: 1000 })
          : window.GpxParser.parse(reader.result, { limit: 1000 });
      } catch (_) {
        _importFlow = { stage: 'error', error: _t('panel.savedRoutes.gpxParseError', 'Invalid route file') };
        _renderImportOverlay();
        return;
      }
      var wps = result && result.waypoints ? result.waypoints : [];
      // True point count BEFORE the 1000-waypoint cap + whether it truncated,
      // so the review/done summaries tell the honest story ("1,000 of 2,431").
      var totalWps = (result && typeof result.total === 'number') ? result.total : wps.length;
      var truncatedTo = (result && result.truncatedTo != null) ? result.truncatedTo : null;
      if (!wps || !wps.length) {
        _importFlow = { stage: 'error', error: _t('panel.savedRoutes.gpxEmpty', 'No waypoints found in file') };
        _renderImportOverlay();
        return;
      }
      if (wps.length) wps[0].type = 'origin';
      if (wps.length) wps[wps.length - 1].type = 'dest';
      var name = String(file.name || '').replace(/\.(gpx|kml|kmz|xml)$/i, '') || _t('panel.savedRoutes.importedRoute', 'Imported Route');
      var km = 0;
      for (var i = 1; i < wps.length; i++) {
        km += _haversineKm(wps[i - 1].lat, wps[i - 1].lon, wps[i].lat, wps[i].lon);
      }
      var durMin = (km / 4.5) * 60; // walking pace
      // Best-effort ascent from GPX <ele> z-values (position unknown in the
      // parser output — GPX rarely carries elevation; flat estimate otherwise).
      var ascent = 0;
      for (var j = 1; j < wps.length; j++) {
        var z0 = wps[j - 1] && wps[j - 1].z;
        var z1 = wps[j] && wps[j].z;
        if (z0 != null && z1 != null && z1 > z0) ascent += (z1 - z0);
      }
      _importFlow = {
        stage: 'preview',
        file: file,
        name: name,
        wps: wps,
        totalWps: totalWps,
        truncatedTo: truncatedTo,
        km: km,
        durMin: durMin,
        ascent: ascent,
        activity: _importDefaultActivity(),
        customName: String((typeof localStorage !== 'undefined' && localStorage.getItem('customActivityName')) || '').trim() || null
      };
      _renderImportOverlay();
    };
    reader.onerror = function () {
      _importFlow = { stage: 'error', error: _t('panel.savedRoutes.gpxReadError', 'Failed to read file') };
      _renderImportOverlay();
    };
    reader.readAsText(file);
  }

  // Animate the progress bar to 90% over ~600ms, then persist + show the
  // post-import summary at 100%.
  function _runImportProgress() {
    if (!_importFlow || _importFlow.stage !== 'preview') return;
    _importFlow.stage = 'progress';
    _importFlow.pct = 58;
    // Paint the progress card — without this the bar never became visible
    // during import (the old code only nudged fill/percent elements that
    // live on the progress card, while the preview card stayed on screen).
    _renderImportOverlay();
    var next = function () {
      var pct = _importFlow ? _importFlow.pct || 0 : 0;
      if (pct < 90) {
        _importFlow.pct = Math.min(90, pct + 12);
        var fillEl = _slotEl && _slotEl.querySelector('[data-bind="sr-import-progress-fill"]');
        var pctEl = _slotEl && _slotEl.querySelector('[data-bind="sr-import-progress-pct"]');
        if (fillEl) fillEl.style.width = _importFlow.pct + '%';
        if (pctEl) pctEl.textContent = _importFlow.pct + '%';
        _importTimer = setTimeout(next, 60);
      } else {
        var f = _importFlow;
        var route = saveRoute({
          name: f.name,
          activity: f.activity || 'hiking',
          customActivityName: (f.activity === 'custom' && f.customName) ? f.customName : null,
          distance: f.km,
          // SECONDS, not minutes: the panel/PDF read route.duration through
          // _fmtDuration(totalSec) (draw-mode and MapPanel save seconds too).
          // durMin stays minutes for the overlay cards' own display.
          duration: Math.round(f.durMin * 60),
          ascent: f.ascent || 0,
          waypoints: f.wps,
          transportMode: 'walk'
        });
        f.routeId = route ? route.id : null;
        f.pct = 100;
        f.stage = 'done';
        _renderImportOverlay();
        if (_slotEl) {
          var fill = _slotEl.querySelector('[data-bind="sr-import-progress-fill"]');
          var pctText = _slotEl.querySelector('[data-bind="sr-import-progress-pct"]');
          if (fill) fill.style.width = '100%';
          if (pctText) pctText.textContent = '100%';
        }
        _toast('📥 ' + _esc(f.name) + ' — ' + f.wps.length +
          (f.truncatedTo && f.totalWps ? ' / ' + f.totalWps : '') + ' ' +
          _t('panel.savedRoutes.gpxImported', 'waypoints imported'), 'success');
      }
    };
    next();
  }

  function _exitDrawMode() {
    _drawMode = false;
    _drawWaypoints = [];
    _drawMapInit = false;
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
        message: _t('panel.savedRoutes.discardMsg', 'You have ' + _drawWaypoints.length + ' waypoints placed. Discard them?'),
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
      _toast('🌍 ' + _t('panel.savedRoutes.drawSaved', 'Route saved with ') + _drawWaypoints.length + _t('panel.savedRoutes.drawSavedWps', ' waypoints'), 'success');
    }
    _drawMode = false;
    _drawWaypoints = [];
    _drawMapInit = false;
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
    _detailCollapsed = _loadDetailState();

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
    if (window.mapLeaflet && typeof window.mapLeaflet.rescueMapModal === 'function') {
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    var routes = _loadRoutes();
    _slotEl.innerHTML = _buildHtml(routes);
    // Integrate into the sheet head (title + count + New Route action) when
    // mounted inside the inspector rail sheet.
    _syncSheetHead(routes);
    bindEvents(_slotEl);
    // Preserve any in-flight GPX import overlay (innerHTML wipe above would
    // otherwise drop the progress/preview/summary mid-flow). Re-appended so
    // a done-state rerender keeps the summary on screen until the user closes
    // it.
    if (_importFlow && _importFlow.stage !== 'done') {
      _renderImportOverlay();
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
    // Reset inline flex styles on the sheet body
    if (_slotEl && _slotEl.style) {
      _slotEl.style.display = '';
      _slotEl.style.flexDirection = '';
    }
    // Shared rescue (mapLeaflet.js) — move the singleton modal back to <body>
    // if a preview or draw map is mounted inside this panel's DOM.  Without
    // this, closing the panel destroys the modal and the next map open
    // call (MapPanel, draw mode, QuickMapPanel) finds null.
    if (_drawMapInit || _previewMapInit) {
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
    // Tear down any in-flight import overlay + timer so it can't leak into
    // the next mounted panel.
    if (_importTimer) { try { clearTimeout(_importTimer); } catch (_) {} _importTimer = null; }
    _importFlow = null;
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
      name: routeData.name || 'Untitled Route',
      activity: routeData.activity || 'hiking',
      customActivityName: routeData.customActivityName || null,
      difficulty: routeData.difficulty != null ? routeData.difficulty : 1,
      distance: routeData.distance || 0,
      duration: routeData.duration || 0,
      ascent: routeData.ascent || 0,
      waypoints: routeData.waypoints || [],
      transportMode: routeData.transportMode || 'walk',
      createdAt: routeData.createdAt || Date.now(),
      routeFeature: routeData.routeFeature || null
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
        '<span>' + (ACTIVITY_EMOJI[r.activity] || '📍') + '</span>' +
        '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + _esc(r.name) + '</span>' +
        '<span style="color:var(--text-tertiary,#64748b);font-size:9px;">' + (r.distance || 0).toFixed(1) + ' km</span>' +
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
    saveRoute: saveRoute
  };

  export { mount, unmount, refresh, getContent, getRoutes, saveRoute };
