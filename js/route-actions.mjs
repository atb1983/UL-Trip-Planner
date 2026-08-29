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

function _esc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function _fmtDate(ts) {
  var d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function _fmtDuration(totalSec) {
  if (totalSec == null || totalSec <= 0) return '--';
  var hrs = Math.floor(totalSec / 3600);
  var mins = Math.round((totalSec % 3600) / 60);
  if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
  if (hrs > 0) return hrs + 'h';
  return mins + 'm';
}

function _fmtRouteElev(metres) {
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
    return window.Units.formatElevation(metres);
  }
  return Math.round(metres).toLocaleString() + ' m';
}

function _fmtRouteDist(km) {
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
    return window.Units.formatDistance(km, { inKm: true });
  }
  return km.toFixed(1) + ' km';
}

var ACTIVITY_EMOJI = {
  hiking: '⛰️', cycling: '🚴', running: '🏃', walking: '🚶'
};
var ACTIVITY_LABELS = {
  hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking'
};

export const ROUTE_STORAGE_KEY = 'td_saved_routes';

export function createRouteActions(host) {
  host = host || {};

  // Module-owned floating menu state.
  var _actionsMenuEl = null;
  var _actionsRouteId = null;
  var _overflowBtnEl = null;
  var _docHandlers = false;

  function _loadRoutes() {
    if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.get === 'function') {
      return window.TripDialedStorage.get(ROUTE_STORAGE_KEY, []) || [];
    }
    return [];
  }
  function _saveRoutes(routes) {
    if (typeof window !== 'undefined' && window.TripDialedStorage && typeof window.TripDialedStorage.set === 'function') {
      window.TripDialedStorage.set(ROUTE_STORAGE_KEY, routes);
    }
  }

  function _findRoute(id) {
    var routes = _loadRoutes();
    for (var i = 0; i < routes.length; i++) {
      if (routes[i].id === id) return routes[i];
    }
    return null;
  }

  // ── Floating "⋯" context menu ────────────────────────────────────────────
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

  // ── Individual actions ───────────────────────────────────────────────────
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
    if (host.setSelectedRouteId) host.setSelectedRouteId(dup.id);
    if (host.rerender) host.rerender();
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
  // small print-optimised report (stats + map preview + elevation profile)
  // and opens it in a new window.
  function _exportRoutePdf(id) {
    var route = _findRoute(id);
    if (!route) return;
    var w = window.open('', '_blank');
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
  // markers with start/end accents. No tiles required — an honest vector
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
    var scale = Math.min((W - pad * 2) / spanLon, (H - pad * 2) / spanLat);
    var drawW = spanLon * scale, drawH = spanLat * scale;
    var offX = (W - drawW) / 2, offY = (H - drawH) / 2;
    function mx(lon) { return offX + (lon - minLon) * scale; }
    function my(lat) { return offY + (maxLat - lat) * scale; }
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

  return {
    openMenu: _openRouteActionsMenu,
    buildMenuHtml: _buildActionsMenuInner,
    runAction: _runRouteAction,
    find: _findRoute,
    edit: _editRoute,
    duplicate: _duplicateRoute,
    exportGpx: _exportGpx,
    exportPdf: _exportRoutePdf,
    useInTrip: _useInTrip,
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
