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
 * NO `import` / `export` — GAS include-pipeline.
 *
 * Data layer: localStorage (td_saved_routes) — each route:
 *   { id, name, activity, difficulty, distance, duration, ascent,
 *     waypoints:[{lat,lon,name}], transportMode, createdAt, routeFeature? }
 */

(function () {
  'use strict';

  /* ═══════════════════════════════════════════════════════════════
     HELPERS
     ═══════════════════════════════════════════════════════════════ */
  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Resolve an i18n key; falls back to key when dict is unavailable. */
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  function _toast(msg, type) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type || 'info');
    }
  }

  /** Haversine distance in km */
  function _haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /** Format total seconds as "Xh Ym" */
  // PR-TF.23 — distance/elevation formatting via the canonical window.Units
  // module (falls back to the historic metre-system strings).
  function _fmtRouteDist(km) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
      return window.Units.formatDistance(km, { inKm: true });
    }
    return km.toFixed(1) + ' km';
  }
  function _fmtRouteElev(metres) {
    if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
      return window.Units.formatElevation(metres);
    }
    return Math.round(metres).toLocaleString() + ' m';
  }

  function _fmtDuration(totalSec) {
    if (totalSec == null || totalSec <= 0) return '--';
    var hrs = Math.floor(totalSec / 3600);
    var mins = Math.round((totalSec % 3600) / 60);
    if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
    if (hrs > 0) return hrs + 'h';
    return mins + 'm';
  }

  /** Format a Date as YYYY-MM-DD */
  function _fmtDate(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  /** Relative time: "2d ago", "1w ago", "just now" */
  function _relativeTime(ts) {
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

  var ACTIVITY_EMOJI = {
    hiking: '⛰️', cycling: '🚴', running: '🏃', walking: '🚶'
  };
  var ACTIVITY_LABELS = {
    hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking'
  };
  var TRANSPORT_EMOJI = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' };
  var TRANSPORT_LABELS = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' };

  /* ═══════════════════════════════════════════════════════════════
     STATE
     ═══════════════════════════════════════════════════════════════ */
  var _slotEl = null;
  var _sidebarCollapsed = false;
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
  function _buildActionsMenuInner(routeId) {
    var id = _esc(routeId);
    return '' +
      // Manage group
      '<button type="button" class="ul-cta ul-cta--ghost" data-action="edit" data-route-id="' + id + '">✏️ ' + _t('panel.savedRoutes.edit', 'Edit Route') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--ghost" data-action="duplicate" data-route-id="' + id + '">📋 ' + _t('panel.savedRoutes.duplicate', 'Duplicate') + '</button>' +
      '<div class="sr-overflow-divider"></div>' +
      // Export group
      '<button type="button" class="ul-cta ul-cta--ghost" data-action="export-gpx" data-route-id="' + id + '">📤 ' + _t('panel.savedRoutes.exportGpx', 'Export GPX') + '</button>' +
      '<button type="button" class="ul-cta ul-cta--ghost" data-action="export-pdf" data-route-id="' + id + '">📄 ' + _t('panel.savedRoutes.exportPdf', 'Export PDF') + '</button>' +
      '<div class="sr-overflow-divider"></div>' +
      // Trip group
      '<button type="button" class="ul-cta ul-cta--ghost" data-action="use-trip" data-route-id="' + id + '">🧭 ' + _t('panel.savedRoutes.useInTrip', 'Use in a Trip') + '</button>' +
      '<div class="sr-overflow-divider"></div>' +
      // Danger group
      '<button type="button" class="ul-cta ul-cta--ghost sr-overflow-danger" data-action="delete" data-route-id="' + id + '">🗑️ ' + _t('panel.savedRoutes.delete', 'Delete') + '</button>';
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
      var action = btn.getAttribute('data-action');
      var rid = _actionsRouteId;
      _closeActionsMenu();
      if (rid) _runRouteAction(action, rid);
    });
    document.body.appendChild(m);
    _actionsMenuEl = m;
    _overflowMenuEl = m;
  }
  function _openRouteActionsMenu(triggerEl, routeId) {
    _ensureActionsMenu();
    _closeFilterOnly(); // only one popover open at a time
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
  // Closes only the ⋯ menu (used by the doc outside-click handler). The
  // floating menu keeps position:fixed; we just hide it + reset aria.
  function _closeOverflowOnly() {
    _closeActionsMenu();
  }
  // Dispatch a route action invoked from the floating menu.
  function _runRouteAction(action, routeId) {
    switch (action) {
      case 'edit': _editRoute(routeId); break;
      case 'export-gpx': _exportGpx(routeId); break;
      case 'export-pdf': _exportRoutePdf(routeId); break;
      case 'duplicate': _duplicateRoute(routeId); break;
      case 'use-trip': _useInTrip(routeId); break;
      case 'delete': _deleteRoute(routeId); break;
      default: break;
    }
  }

  function _findRoute(id) {
    var routes = _loadRoutes();
    for (var i = 0; i < routes.length; i++) {
      if (routes[i].id === id) return routes[i];
    }
    return null;
  }

  // Open a saved route in the Map Panel in edit mode (drill-in, returns here
  // via the navigation-stack back button).
  function _editRoute(id) {
    var route = _findRoute(id);
    if (!route) return;
    if (typeof window !== 'undefined' && window.globalRightInspector
      && typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('map', {
        routeId: id,
        waypoints: route.waypoints || [],
        transportMode: route.transportMode || 'walk',
        routeFeature: route.routeFeature || null
      }, { push: true, fullscreen: true });
    }
    _toast(_t('panel.savedRoutes.openingMap', 'Opening route in Map Panel…'), 'info');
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
    _selectedRouteId = dup.id;
    _rerender();
    _toast('📋 ' + _t('panel.savedRoutes.duplicated', 'Route duplicated'), 'success');
  }

  // Export a saved route's waypoints as a GPX file download.
  function _exportGpx(id) {
    var route = _findRoute(id);
    if (!route || !route.waypoints || !route.waypoints.length) {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn');
      return;
    }
    if (typeof window !== 'undefined' && window.mapLeaflet
      && typeof window.mapLeaflet.buildGpx === 'function'
      && typeof window.mapLeaflet.downloadTextFile === 'function') {
      window.mapLeaflet.downloadTextFile({
        filename: (route.name || 'route').replace(/[^a-z0-9]/gi, '-').toLowerCase() + '.gpx',
        text: window.mapLeaflet.buildGpx({ name: route.name, waypoints: route.waypoints })
      });
      _toast('📤 ' + _t('panel.savedRoutes.gpxExported', 'GPX exported'), 'success');
    } else {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn');
    }
  }

  // Export a route as a printable PDF via the browser print dialog — builds a
  // small print-optimised report and opens it in a new window.
  function _exportRoutePdf(id) {
    var route = _findRoute(id);
    if (!route) return;
    var w = (typeof window !== 'undefined') ? window.open('', '_blank') : null;
    if (!w) {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn');
      return;
    }
    w.document.open();
    w.document.write(_buildRoutePdfHtml(route));
    w.document.close();
    w.focus();
    setTimeout(function () { try { w.print(); } catch (_) {} }, 350);
    _toast('📄 ' + _t('panel.savedRoutes.exportPdf', 'Export PDF'), 'success');
  }

  function _buildRoutePdfHtml(route) {
    var act = route.activity || 'hiking';
    var dist = route.distance != null ? _fmtRouteDist(route.distance) : '--';
    var dur = _fmtDuration(route.duration);
    var ascent = route.ascent != null ? '+' + _fmtRouteElev(route.ascent) : '-- m';
    var wps = route.waypoints || [];
    var rows = '';
    for (var i = 0; i < wps.length; i++) {
      rows += '<tr><td>' + (i + 1) + '</td><td>' + _esc(wps[i].name || ('Waypoint ' + (i + 1))) + '</td>' +
        '<td>' + (typeof wps[i].lat === 'number' ? wps[i].lat.toFixed(5) : '--') + '</td>' +
        '<td>' + (typeof wps[i].lon === 'number' ? wps[i].lon.toFixed(5) : '--') + '</td></tr>';
    }
    return '<!doctype html><html><head><meta charset="utf-8"><title>' + _esc(route.name) + '</title>' +
      '<style>body{font-family:system-ui,sans-serif;color:#111;padding:24px;max-width:640px;margin:0 auto;}' +
      'h1{font-size:20px;margin:0 0 4px;} .meta{color:#555;font-size:12px;margin-bottom:16px;}' +
      '.stats{display:flex;gap:16px;margin-bottom:16px;} .stats div{font-size:13px;}' +
      '.stats b{display:block;font-size:16px;} table{width:100%;border-collapse:collapse;font-size:12px;}' +
      'th,td{border:1px solid #ddd;padding:6px 8px;text-align:left;} th{background:#f5f5f5;}' +
      '@media print{body{padding:0;}}</style></head><body>' +
      '<h1>' + _esc(route.name) + '</h1>' +
      '<div class="meta">' + (ACTIVITY_LABELS[act] || act) + ' · ' + _esc(_fmtDate(route.createdAt)) + '</div>' +
      '<div class="stats">' +
      '<div>' + _t('panel.savedRoutes.distance', 'Distance') + '<b>' + dist + '</b></div>' +
      '<div>' + _t('panel.savedRoutes.duration', 'Duration') + '<b>' + dur + '</b></div>' +
      '<div>' + _t('panel.savedRoutes.ascent', 'Ascent') + '<b>' + ascent + '</b></div>' +
      '<div>' + _t('panel.savedRoutes.waypoints', 'Waypoints') + '<b>' + wps.length + '</b></div>' +
      '</div>' +
      '<table><thead><tr><th>#</th><th>' + _t('panel.savedRoutes.waypoints', 'Waypoints') + '</th><th>Lat</th><th>Lon</th></tr></thead><tbody>' +
      rows + '</tbody></table>' +
      _buildRoutePdfMapSvg(route) +
      _buildRoutePdfElevSvg(route) +
      '<p style="margin-top:16px;font-size:11px;color:#888;">' + _t('panel.savedRoutes.title', 'Routes') + ' · Trip Dialed</p>' +
      '</body></html>';
  }

  // Fit-to-bounds schematic map for the PDF: every waypoint is projected into
  // a single viewBox (zoom-to-all-waypoints), drawn as a polyline + numbered
  // markers with start/end accents. No tiles required — it's an honest vector
  // preview consistent with the in-app route shape (real geometry only).
  function _buildRoutePdfMapSvg(route) {
    var wps = route && route.waypoints ? route.waypoints : [];
    var pts = [];
    for (var i = 0; i < wps.length; i++) {
      if (typeof wps[i].lat === 'number' && typeof wps[i].lon === 'number') pts.push(wps[i]);
    }
    if (pts.length < 2) {
      return '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.routeMap', 'Route Map') + '</h2>' +
        '<p style="color:#888;font-size:12px;">' + _t('panel.savedRoutes.mapPreview', 'Map preview not available') + '</p>';
    }
    var W = 600, H = 340, pad = 30;
    var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (var b = 0; b < pts.length; b++) {
      if (pts[b].lat < minLat) minLat = pts[b].lat;
      if (pts[b].lat > maxLat) maxLat = pts[b].lat;
      if (pts[b].lon < minLon) minLon = pts[b].lon;
      if (pts[b].lon > maxLon) maxLon = pts[b].lon;
    }
    var spanLat = Math.max(1e-9, maxLat - minLat);
    var spanLon = Math.max(1e-9, maxLon - minLon);
    // Uniform scale (preserve aspect) + center the drawing in the viewBox.
    var scale = Math.min((W - pad * 2) / spanLon, (H - pad * 2) / spanLat);
    var drawW = spanLon * scale, drawH = spanLat * scale;
    var offX = (W - drawW) / 2, offY = (H - drawH) / 2;
    function mx(lon) { return offX + (lon - minLon) * scale; }
    function my(lat) { return offY + (maxLat - lat) * scale; }
    // Subtle grid so it reads as a map chip.
    var grid = '';
    for (var gx = 0; gx <= 6; gx++) {
      var gxp = (pad + (W - pad * 2) * gx / 6).toFixed(1);
      grid += '<line x1="' + gxp + '" y1="' + pad + '" x2="' + gxp + '" y2="' + (H - pad) + '" stroke="#e2e8f0" stroke-width="0.5"/>';
    }
    for (var gy = 0; gy <= 4; gy++) {
      var gyp = (pad + (H - pad * 2) * gy / 4).toFixed(1);
      grid += '<line x1="' + pad + '" y1="' + gyp + '" x2="' + (W - pad) + '" y2="' + gyp + '" stroke="#e2e8f0" stroke-width="0.5"/>';
    }
    var d = '';
    for (var p = 0; p < pts.length; p++) {
      d += (p === 0 ? 'M' : 'L') + mx(pts[p].lon).toFixed(1) + ' ' + my(pts[p].lat).toFixed(1) + ' ';
    }
    var markers = '';
    for (var mm = 0; mm < pts.length; mm++) {
      var cx = mx(pts[mm].lon).toFixed(1), cy = my(pts[mm].lat).toFixed(1);
      var isEnd = (mm === 0 || mm === pts.length - 1);
      var fill = (mm === 0) ? '#10b981' : (mm === pts.length - 1 ? '#e67e22' : '#06b6d4');
      markers += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (isEnd ? 5 : 3.5) + '" fill="' + fill + '" stroke="#0b0c10" stroke-width="1"/>';
      markers += '<text x="' + cx + '" y="' + (cy - 8) + '" fill="#334155" font-size="9" font-weight="800" text-anchor="middle" font-family="system-ui,sans-serif">' + (mm + 1) + '</text>';
    }
    return '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.routeMap', 'Route Map') + '</h2>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;" role="img" aria-label="' + _esc(route.name) + ' route map">' +
      grid +
      '<path d="' + d + '" fill="none" stroke="#06b6d4" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      markers +
      '</svg>';
  }

  // Elevation profile for the PDF, plotted from each waypoint's real `elev`
  // (the same data the in-app chart uses). Omitted with a note when waypoints
  // carry no elevation — never fabricated.
  function _buildRoutePdfElevSvg(route) {
    var wps = route && route.waypoints ? route.waypoints : [];
    var hasElev = wps.length >= 2;
    var minE = Infinity, maxE = -Infinity;
    for (var k = 0; k < wps.length && hasElev; k++) {
      if (typeof wps[k].elev !== 'number') { hasElev = false; break; }
      if (wps[k].elev < minE) minE = wps[k].elev;
      if (wps[k].elev > maxE) maxE = wps[k].elev;
    }
    if (!hasElev) {
      return '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.elevation', 'Elevation Profile') + '</h2>' +
        '<p style="color:#888;font-size:12px;">' + _t('panel.savedRoutes.mapPreview', 'Map preview not available') + '</p>';
    }
    var W = 600, H = 150, padX = 20, padY = 16;
    var chartW = W - padX * 2, chartH = H - padY * 2;
    var eRange = (maxE - minE) || 100;
    var d = '', area = '';
    for (var j = 0; j < wps.length; j++) {
      var x = padX + (j / (wps.length - 1)) * chartW;
      var y = padY + (1 - (wps[j].elev - minE) / eRange) * chartH;
      d += (j === 0 ? 'M ' : ' L ') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    area = d + ' L ' + (W - padX) + ' ' + (H - padY) + ' L ' + padX + ' ' + (H - padY) + ' Z';
    var lastE = wps[wps.length - 1].elev;
    return '<h2 style="font-size:14px;margin:18px 0 6px;">' + _t('panel.savedRoutes.elevation', 'Elevation Profile') +
      ' <span style="font-weight:600;color:#64748b;font-size:12px;">(' + Math.round(minE) + '–' + Math.round(maxE) + ' m)</span></h2>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;" role="img" aria-label="Elevation profile">' +
      '<path d="' + area + '" fill="rgba(6,182,212,0.15)"/>' +
      '<path d="' + d + '" fill="none" stroke="#06b6d4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<text x="' + padX + '" y="12" fill="#64748b" font-size="9" font-family="system-ui,sans-serif">' + Math.round(maxE) + ' m</text>' +
      '<text x="' + padX + '" y="' + (H - 4) + '" fill="#64748b" font-size="9" font-family="system-ui,sans-serif">' + Math.round(minE) + ' m</text>' +
      '<text x="' + (W - padX) + '" y="' + (H - 4) + '" fill="#64748b" font-size="9" font-family="system-ui,sans-serif" text-anchor="end">+' + Math.round(lastE) + ' m</text>' +
      '</svg>';
  }

  // Send a saved route into trip planning (designing mode).
  function _useInTrip(id) {
    if (typeof window !== 'undefined' && window.globalShellMode
      && typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('designing');
      _toast('🧭 ' + _t('panel.savedRoutes.useInTrip', 'Use in a Trip'), 'info');
    }
  }

  // Delete a saved route after confirmation (danger action).
  function _deleteRoute(id) {
    var route = _findRoute(id);
    if (!route) return;
    var name = route.name;
    var doDelete = function () {
      var routes2 = _loadRoutes();
      routes2 = routes2.filter(function (r2) { return r2.id !== id; });
      _saveRoutes(routes2);
      if (_selectedRouteId === id) _selectedRouteId = null;
      _rerender();
      _refreshSidebarBadge();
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
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (_) {}
    return [];
  }

  // ── Offline map cache (offline-map proposal) ──────────────────────────
  // Persist the cache metadata on the route record (a HINT — the badge and
  // every state read derive from the real SW cache via isRouteCached, §0.5).
  function _persistRouteCacheInfo(id, info) {
    var routes = _loadRoutes();
    for (var i = 0; i < routes.length; i++) {
      if (routes[i].id === id) {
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
    var badges = slotEl.querySelectorAll('[data-cache-route]');
    if (!badges.length) return;
    var routes = _loadRoutes();
    for (var b = 0; b < badges.length; b++) {
      (function (badge) {
        var id = badge.getAttribute('data-cache-route');
        var route = null;
        for (var r = 0; r < routes.length; r++) if (routes[r].id === id) { route = routes[r]; break; }
        if (!route) { badge.hidden = true; return; }
        window.mapLeaflet.isRouteCached(route).then(function (state) {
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
    }
    var tileId = (route && route.mapCacheTileId) || 'osm';
    var zoomMin = (route && route.mapCacheZoomMin) || 12;
    var zoomMax = (route && route.mapCacheZoomMax) || 16;
    btn.disabled = true;
    btn.innerHTML = '⏳ ' + _t('panel.savedRoutes.caching', 'Caching…');
    window.mapLeaflet.warmRouteTiles(route, {
      tileId: tileId, minZoom: zoomMin, maxZoom: zoomMax,
      onProgress: function (done, total) {
        btn.innerHTML = '⏳ ' + _t('panel.savedRoutes.caching', 'Caching…') + ' ' + done + '/' + total;
      },
      onComplete: function (loaded, failed) {
        _persistRouteCacheInfo(id, { tileId: tileId, zoomMin: zoomMin, zoomMax: zoomMax, at: Date.now() });
        if (failed > 0 && loaded === 0) {
          btn.disabled = false;
          btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
          _toast(_t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection'), 'error');
        } else {
          btn.innerHTML = '✓ ' + _t('panel.savedRoutes.cached', 'Cached');
          _toast(_t('panel.savedRoutes.cacheDone', 'Map cached for offline use'), 'success');
        }
        _refreshCacheBadges(slotEl);
      },
      onError: function () {
        btn.disabled = false;
        btn.innerHTML = '↻ ' + _t('panel.savedRoutes.cacheRetry', 'Retry');
        _toast(_t('panel.savedRoutes.cacheFailed', 'Could not cache the map — check your connection'), 'error');
      }
    });
  }

  function _saveRoutes(routes) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(routes));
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

  // Populate the inspector sheet head with the panel's title + route count.
  // (The New Route + ⋯ actions were moved out of the sheet head into the
  // panel body — the bottom "New Route" button and the per-route "⋯" menu —
  // so the head only carries the title + live count now.)
  function _syncSheetHead(routes) {
    if (!_hasSheetHead() || !_slotEl) return;
    var panel = _slotEl.closest('.rail-sheet-panel');
    var head = panel.querySelector('.rail-sheet-head');
    if (!head) return;
    var textEl = head.querySelector('.sheet-title-text');
    var subEl = head.querySelector('.sheet-title-sub');
    if (textEl) textEl.textContent = _t('panel.savedRoutes.title', 'Routes');
    if (subEl) {
      var total = routes ? routes.length : 0;
      subEl.textContent = total === 1 ? '1 route' : total + ' routes';
    }
  }

  // ── Empty state ──
  function _buildEmptyState() {
    return '<div class="sr-empty">' +
      '<div class="sr-empty-content">' +
      '<div class="sr-empty-icons">' +
      '<span class="sr-empty-icon-side" aria-hidden="true">🌍</span>' +
      '<span class="sr-empty-icon-main" aria-hidden="true">📭</span>' +
      '<span class="sr-empty-icon-side" aria-hidden="true">⛰️</span>' +
      '</div>' +
      '<div class="sr-empty-title">' + _t('panel.savedRoutes.empty', 'No routes yet') + '</div>' +
      '<div class="sr-empty-desc">' + _t('panel.savedRoutes.emptyDesc', 'Routes you create in the Trip Designer or save from the Map panel will appear here. Start planning your next adventure!') + '</div>' +
      '<button type="button" class="ul-cta ul-cta--solid sr-empty-cta" id="sr-empty-create">' +
      '＋ ' + _t('panel.savedRoutes.createFirst', 'Create First Route') + '</button>' +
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

  // ── Course item ──
  function _buildCourseItem(route, isSelected) {
    var act = route.activity || 'hiking';
    var ico = ACTIVITY_EMOJI[act] || '📍';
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
      '<span class="sr-badge ' + act + '">' + (ACTIVITY_LABELS[act] || act) + '</span>' +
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

    var act = route.activity || 'hiking';
    var ico = ACTIVITY_EMOJI[act] || '📍';
    var dist = route.distance != null ? _fmtRouteDist(route.distance) : '--';
    var dur = _fmtDuration(route.duration);
    var ascent = route.ascent != null ? '+' + _fmtRouteElev(route.ascent) : '-- m';
    var wps = route.waypoints || [];
    var createdAt = _fmtDate(route.createdAt);
    var transport = route.transportMode || 'walk';
    var diff = route.difficulty != null ? route.difficulty : 1;

    return '<div class="sr-detail">' +
      '<div class="sr-detail-title">' +
      '<span aria-hidden="true">' + ico + '</span> ' + _esc(route.name) +
      '<span class="route-id">#' + _esc((route.id || '000').substring(0, 7)) + '</span>' +
      '</div>' +
      '<div class="sr-stats">' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">📏</span> ' + _t('panel.savedRoutes.distance', 'Distance') + '</div><div class="sr-stat-val accent">' + dist + '</div></div>' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">⏱️</span> ' + _t('panel.savedRoutes.duration', 'Duration') + ' <span class="sr-stat-est">(' + _t('panel.savedRoutes.estimated', 'est.') + ')</span></div><div class="sr-stat-val">' + dur + '</div></div>' +
      '<div class="sr-stat"><div class="sr-stat-label"><span class="sr-stat-label-ico" aria-hidden="true">⛰️</span> ' + _t('panel.savedRoutes.ascent', 'Ascent') + '</div><div class="sr-stat-val green">' + ascent + '</div></div>' +
      '</div>' +
      '<div class="sr-detail-group">' +
      '<div class="sr-detail-row"><span class="label"><span class="ico" aria-hidden="true">🎯</span> ' + _t('panel.savedRoutes.activity', 'Activity') + '</span><span class="sr-badge ' + act + '">' + (ACTIVITY_LABELS[act] || act) + '</span></div>' +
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
      '<button type="button" class="sr-filter-toggle" id="sr-filter-toggle" aria-label="' + _t('panel.savedRoutes.filter', 'Filters') + '" title="' + _t('panel.savedRoutes.filter', 'Filters') + '" aria-haspopup="true" aria-expanded="false"><span class="sr-filter-toggle-label">' + _t('panel.savedRoutes.filter', 'Filters') + '</span></button>' +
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
  function bindEvents(slotEl) {
    if (!slotEl) return;

    // ── Sidebar toggle ──
    var toggleBtn = slotEl.querySelector('#sr-sidebar-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        _sidebarCollapsed = !_sidebarCollapsed;
        _saveSidebarState(_sidebarCollapsed);
        _rerender();
      });
    }

    // ── Search ──
    // Typing must NOT blow away the whole view / lose input focus. We update
    // the query, re-render, then restore focus + caret to the (rebuilt) input
    // so the user can keep typing uninterrupted.
    var searchInput = slotEl.querySelector('#sr-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var caret = this.selectionStart;
        _searchQuery = this.value || '';
        _rerender();
        var again = slotEl.querySelector('#sr-search');
        if (again) {
          again.focus();
          var p = (caret == null) ? again.value.length : Math.min(caret, again.value.length);
          try { again.setSelectionRange(p, p); } catch (_) {}
        }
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

    // ── Download map for offline use (offline-map proposal) ──
    var cacheBtn = slotEl.querySelector('#sr-cache-btn');
    if (cacheBtn) {
      cacheBtn.addEventListener('click', function () {
        _downloadRouteMap(this.getAttribute('data-route-id'), this, slotEl);
      });
    }
    // Reflect REAL cache truth on every visible route badge (offline-map
    // §0.5) — async, runs after render so the course items exist.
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

    // ── Delete button (also reachable from the ⋯ menu) ──
    var deleteBtn = slotEl.querySelector('#sr-delete-btn');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', function () {
        _deleteRoute(this.getAttribute('data-route-id'));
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

    // Fit bounds to the whole route
    try { mi.fitBounds(group.getBounds(), { padding: [24, 24] }); } catch (_) {}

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
          if (typeof globalShowToast === 'function') globalShowToast('Location isn\'t available in this browser.', 'error');
          return;
        }
        navigator.geolocation.getCurrentPosition(function (pos) {
          try { mi.setView([pos.coords.latitude, pos.coords.longitude], 13, { animate: true }); } catch (_) {}
        }, function () {
          if (typeof globalShowToast === 'function') globalShowToast('Could not get your location.', 'error');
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
      }, { push: true }) !== false) {
      return;
    }
    // Fallback (no inspector, e.g. widget preview): inline draw map.
    _drawMode = true;
    _drawWaypoints = [];
    _drawMapInit = false;
    _rerender();
    _toast(_t('panel.savedRoutes.drawStarted', 'Click the map to place waypoints'), 'info');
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
    if (_drawMode || _previewMapInit) {
      _drawMapInit = false;
      _previewMapInit = false;
      window.mapLeaflet.rescueMapModal(_slotEl);
    }
    var routes = _loadRoutes();
    _slotEl.innerHTML = _buildHtml(routes);
    // Integrate into the sheet head (title + count + New Route action) when
    // mounted inside the inspector rail sheet.
    _syncSheetHead(routes);
    bindEvents(_slotEl);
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
      if (routes[i].id === id) { existingIdx = i; break; }
    }

    var route = {
      id: id,
      name: routeData.name || 'Untitled Route',
      activity: routeData.activity || 'hiking',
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

  // Shared bridge: route context menu + action methods + PDF/map helpers,
  // usable by MapView and any other surface without re-implementing them.
  // Sanctioned window bridge (see scripts/window-namespace-repo-baseline.json).
  // Single source of truth lives in this IIFE; consumers call these directly.
  window.RouteActions = {
    // Open the floating "⋯" menu anchored to a trigger element.
    openMenu: _openRouteActionsMenu, // (triggerEl, routeId) -> positions + shows menu
    // Build the menu's inner HTML (for embedding inline instead of floating).
    buildMenuHtml: _buildActionsMenuInner, // (routeId) -> HTML string
    // Dispatch a single menu action for a route.
    runAction: _runRouteAction, // (action, routeId)
    // Individual actions.
    find: _findRoute,
    edit: _editRoute,
    duplicate: _duplicateRoute,
    exportGpx: _exportGpx,
    exportPdf: _exportRoutePdf,
    useInTrip: _useInTrip,
    remove: _deleteRoute,
    // PDF composition helpers (map preview + elevation profile).
    buildPdfHtml: _buildRoutePdfHtml,
    buildPdfMapSvg: _buildRoutePdfMapSvg,
    buildPdfElevSvg: _buildRoutePdfElevSvg
  };

  window.SavedRoutesPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: getContent,
    getRoutes: getRoutes,
    saveRoute: saveRoute
  };
})();
