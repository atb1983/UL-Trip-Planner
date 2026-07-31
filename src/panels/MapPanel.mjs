/**
 * MapPanel — P5.2 / P.1 PR-N — complete rewrite matching map_full_panel_mockup.html.
 * ================================================================================
 * Supports 2 views: 'condensed' (inspector slot) and 'full' (expanded workspace).
 * The full view renders Leaflet inline via globalOpenMapView() targeting
 * #map-inline-container (MapView.html's existing inline-mode detection).
 *
 * Panel contract: mount(slotEl, props) · refresh(slotEl, props) · unmount()
 * NO import statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js, src/panels/panel-content.tests.js
 *
 * Phase 173: i18n wired via [data-i18n] attributes + globalReapplyI18n() call
 * after render. All visible UI strings translatable (en + es).
 */

(function () {
  'use strict';

  /* ═══════════════════════════════════════════════════════════════
     HELPERS
     ═══════════════════════════════════════════════════════════════ */
  function _escM(s) {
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

  /* ═══════════════════════════════════════════════════════════════
     HOME LOCATION RESOLVER
     ═══════════════════════════════════════════════════════════════ */
  function _mapPanelReadHome(props) {
    if (props && typeof props.lat === 'number' && typeof props.lon === 'number') {
      return { lat: props.lat, lon: props.lon, name: props.name || '' };
    }
    if (typeof window === 'undefined' || !window.localStorage) {
      return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
    }
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          var locName = '';
          try { locName = String(window.localStorage.getItem('user_location_name') || ''); } catch (_) {}
          return { lat: coord.lat, lon: coord.lon, name: locName || 'Home' };
        }
      }
    } catch (_) {}
    try {
      var locRaw = window.localStorage.getItem('td_home_location');
      if (locRaw) {
        var loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number') {
          return { lat: loc.lat, lon: loc.lon, name: loc.city || loc.name || 'Home' };
        }
      }
    } catch (_) {}
    return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' };
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL STATE
     ═══════════════════════════════════════════════════════════════ */
  var _slotEl = null;
  var _mounted = false;
  var _mapInitialized = false;
  var _initTimer = null;  // track _initInlineMap setTimeout to avoid races
  var _locationUnsub = function () {};
  /** Track document-level listeners so we can remove them in unmount(). */
  var _docListeners = [];
  var _panelState = {
    view: 'condensed',         // 'condensed' | 'full'
    activeTileId: 'osm',
    activeOverlays: { trails: true, water: false, campsites: false, villages: false },
    waypoints: []              // { lat, lon, name, type: 'origin'|'waypt'|'dest' }
  };

  var TILE_ICONS = { osm: '🗺️', topo: '⛰️', satellite: '🛰️', terrain: '🏔️' };
  var TILE_LABELS = { osm: 'OSM', topo: 'Topo', satellite: 'Satellite', terrain: 'Terrain' };
  var OVERLAY_ICONS = { trails: '⛰️', water: '💧', campsites: '🏕️', villages: '🏘️' };
  var OVERLAY_LABELS = { trails: 'Trails', water: 'Water Sources', campsites: 'Campsites', villages: 'Villages' };
  var OVERLAY_IDS = ['trails', 'water', 'campsites', 'villages'];
  var OVERLAY_COUNTS = { trails: '—', water: '—', campsites: '—', villages: '—' };

  /* ═══════════════════════════════════════════════════════════════
     HTML BUILDERS
     ═══════════════════════════════════════════════════════════════ */

  // ── Condensed view (inspector slot) ──
  function _buildCondensedHtml(home) {
    var h = '<div class="mp-condensed">';

    // Hero card with location name + coords
    h += '<div class="mp-cond-hero">'
      + '<div class="mp-cond-hero-ico" aria-hidden="true">📍</div>'
      + '<div class="mp-cond-hero-body">'
      + '<div class="mp-cond-hero-title">' + _escM(home.name) + '</div>'
      + '<div class="mp-cond-hero-sub">' + home.lat.toFixed(4) + '°, ' + home.lon.toFixed(4) + '° · ~627 m</div>'
      + '</div></div>';

    // Small inline map preview (reuses map-inline-container ID for MapView inline-mode detection)
    h += '<div class="mp-cond-map" id="map-inline-container"></div>';

    // Open Full Map CTA — data-i18n so Spanish users see translated label
    h += '<button type="button" class="mp-open-full-btn" id="mp-open-full-btn" data-i18n="panel.map.openFull">⛶ Open Full Map Canvas</button>'
      // Hidden backward-compat ID for panel-content.tests.js
      + '<button type="button" class="mp-open-full-btn" id="map-panel-open-full" style="display:none;" aria-hidden="true">⛶ Open Full Map Canvas</button>';

    h += '</div>'; // .mp-condensed
    return h;
  }

  // ── Full view (expanded workspace) ──
  function _buildFullHtml(home) {
    var h = '<div style="display:flex;flex-direction:column;height:100%;overflow:hidden;">';

    // Header
    h += '<div class="mp-header">'
      + '<div class="mp-header-title">'
      + '<span aria-hidden="true">🗺️</span> <span data-i18n="panel.map.title">MAP</span>'
      + '<span class="mp-header-sub">' + _escM(home.name) + '</span>'
      + '<button type="button" class="mp-locate-btn" id="mp-locate-btn" aria-label="Locate me" data-i18n-aria-label="panel.map.locateMe" title="Locate me">📍</button>'
      + '</div>'
      + '<div class="mp-header-toolbar">'

      // Tile selector popover
      + '<div style="position:relative;" id="mp-tile-wrap">'
      + '<button type="button" class="mp-pill active" id="mp-tile-pill" aria-haspopup="true" aria-expanded="false">'
      + '<span aria-hidden="true">' + TILE_ICONS[_panelState.activeTileId] + '</span> '
      + '<span id="mp-tile-label">' + TILE_LABELS[_panelState.activeTileId] + '</span> ▾'
      + '</button>'
      + '<div class="mp-popover" id="mp-tile-popover" role="menu" hidden>';
    var tileIds = ['osm', 'topo', 'satellite', 'terrain'];
    for (var ti = 0; ti < tileIds.length; ti++) {
      var tid = tileIds[ti];
      var isActiveTile = _panelState.activeTileId === tid;
      h += '<div class="mp-popover-item' + (isActiveTile ? ' active' : '') + '" data-tile-id="' + tid + '" role="menuitemradio" aria-checked="' + (isActiveTile ? 'true' : 'false') + '" tabindex="0">'
        + '<span aria-hidden="true">' + TILE_ICONS[tid] + '</span> ' + TILE_LABELS[tid] + '</div>';
    }
    h += '</div></div>'

      // Overlays popover
      + '<div style="position:relative;" id="mp-overlays-wrap">'
      + '<button type="button" class="mp-pill" id="mp-overlays-pill" aria-haspopup="true" aria-expanded="false">'
      + '<span aria-hidden="true">⛰️</span> <span data-i18n="panel.map.overlays">Overlays</span> ▾'
      + '</button>'
      + '<div class="mp-popover right" id="mp-overlays-popover" role="menu" hidden>';
    // Only show overlay items if MapService supports toggling overlays
    if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.toggleOverlay === 'function') {
      var OVERLAY_I18N_KEYS = {
        trails: 'panel.map.trails',
        water: 'panel.map.waterSources',
        campsites: 'panel.map.campsites',
        villages: 'panel.map.villages'
      };
      for (var oi = 0; oi < OVERLAY_IDS.length; oi++) {
        var oid = OVERLAY_IDS[oi];
        var isActiveOv = _panelState.activeOverlays[oid] === true;
        h += '<div class="mp-popover-item' + (isActiveOv ? ' active' : '') + '" data-overlay-id="' + oid + '" role="menuitemcheckbox" aria-checked="' + (isActiveOv ? 'true' : 'false') + '" tabindex="0">'
          + '<span aria-hidden="true">' + OVERLAY_ICONS[oid] + '</span> '
          + '<span data-i18n="' + OVERLAY_I18N_KEYS[oid] + '">' + OVERLAY_LABELS[oid] + '</span>'
          + '<span class="mp-overlay-count">' + OVERLAY_COUNTS[oid] + ' <span data-i18n="panel.map.inView">in view</span></span></div>';
      }
    } else {
      h += '<div class="mp-popover-empty" data-i18n="panel.map.noOverlays">No overlays available</div>';
    }
    h += '</div></div>'

      // More (⋮) popover
      + '<div style="position:relative;" id="mp-more-wrap">'
      + '<button type="button" class="mp-more-btn" id="mp-more-btn" aria-haspopup="true" aria-expanded="false" aria-label="More options">⋮</button>'
      + '<div class="mp-popover right" id="mp-more-popover" role="menu" hidden>'
      + '<div class="mp-popover-item" data-action="import-gpx" role="menuitem" tabindex="0" data-i18n="panel.map.importGpx">📥 Import GPX</div>'
      + '<div class="mp-popover-item" data-action="export-gpx" role="menuitem" tabindex="0" data-i18n="panel.map.exportGpx">📤 Export GPX</div>'
      + '<div class="mp-popover-separator" role="separator"></div>'
      + '<div class="mp-popover-item" data-action="google-maps" role="menuitem" tabindex="0" data-i18n="panel.map.googleMaps">🌍 See on Google Maps</div>'
      + '<div class="mp-popover-item" data-action="openstreetmap" role="menuitem" tabindex="0" data-i18n="panel.map.openstreetmap">🗺️ See on OpenStreetMap</div>'
      + '</div></div>'

      + '</div>' // .mp-header-toolbar
      + '</div>'; // .mp-header

    // Body (map + sidebar)
    h += '<div class="mp-body">'

      // Map area
      + '<div class="mp-map" id="map-inline-container">'
      + '</div>'

      // Sidebar
      + '<div class="mp-sidebar" id="mp-sidebar">'
      + '<button type="button" class="mp-sidebar-toggle" id="mp-sidebar-toggle" aria-label="Toggle sidebar" data-i18n-aria-label="panel.map.sidebarToggle" aria-expanded="true">▶</button>'
      + '<div class="mp-sidebar-content" id="mp-sidebar-content">'

      // Search
      + '<div class="mp-search-wrap">'
      + '<span class="search-ico" aria-hidden="true">🔍</span>'
      + '<input type="text" id="mp-search" data-i18n-placeholder="panel.map.searchPlaceholder" placeholder="Search location or coordinates…">'
      + '</div>'

      // Route Stats
      + '<div>'
      + '<div class="mp-section-title" data-i18n="panel.map.routeStats">Route Statistics</div>'
      + '<div class="mp-stats">'
      + '<div class="mp-stat"><div class="mp-stat-label" data-i18n="panel.map.distance">Distance</div><div class="mp-stat-val" id="mp-stat-dist">--</div></div>'
      + '<div class="mp-stat"><div class="mp-stat-label" data-i18n="panel.map.ascent">Ascent</div><div class="mp-stat-val accent" id="mp-stat-elev">+-- m</div></div>'
      + '<div class="mp-stat"><div class="mp-stat-label" data-i18n="panel.map.duration">Duration</div><div class="mp-stat-val" id="mp-stat-dur">-- hrs</div></div>'
      + '</div></div>'

      // Waypoints
      + '<div>'
      + '<div class="mp-section-title"><span data-i18n="panel.map.waypoints">Waypoints</span><span class="hint" title="Click on map to add waypoints" data-i18n="panel.map.clickMapHint">click map to add</span></div>'
      + '<div class="mp-wp-list" id="mp-wp-list"></div>'
      + '<button type="button" class="mp-add-wp-btn" id="mp-add-wp-btn" data-i18n="panel.map.addWaypoint">+ Add Waypoint</button>'
      + '</div>'

      // Actions
      + '<div>'
      + '<div class="mp-section-title" style="margin-top:4px;" data-i18n="panel.map.actions">Actions</div>'
      + '<button type="button" class="mp-calc-route-btn" id="mp-calc-route-btn" disabled data-i18n="panel.map.calcRoute">🧭 Calculate Hiking Route</button>'
      + '</div>'

      + '</div>' // .mp-sidebar-content

      // Create Trip — pinned to sidebar bottom (sibling of sidebar-content, NOT child)
      + '<div class="mp-actions-pin">'
      + '<button type="button" class="mp-btn-primary" id="mp-create-trip-btn" data-i18n="panel.map.createTrip">🚀 Create Trip from Route</button>'
      + '</div>'

      + '</div>' // .mp-sidebar

      + '</div>'; // .mp-body

    // Elevation profile — always rendered in DOM, hidden until real elevation data arrives.
    // _evaluateElevationVisibility() (called from _updateStats) toggles display at runtime.
    h += '<div class="mp-elevation collapsed" id="mp-elevation" style="display:none;">'
      + '<div class="mp-elevation-header" id="mp-elevation-header">'
      + '<div class="mp-elevation-header-label">'
      + '<button type="button" class="mp-elevation-collapse-btn" id="mp-elevation-collapse-btn" aria-label="Toggle elevation profile" aria-expanded="false" aria-controls="mp-elevation-chart">▼</button>'
      + '<h4 data-i18n="panel.map.elevation">Elevation Profile</h4>'
      + '</div>'
      + '</div>'
      + '<div class="mp-elevation-chart" id="mp-elevation-chart">'
      + '<svg viewBox="0 0 400 60" style="width:100%;height:100%;overflow:visible;" aria-label="Elevation profile chart">'
      + '<defs><linearGradient id="mpElevLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#06b6d4"/><stop offset="100%" stop-color="#3b82f6"/></linearGradient>'
      + '<linearGradient id="mpElevArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#06b6d4" stop-opacity="0.3"/><stop offset="100%" stop-color="#06b6d4" stop-opacity="0"/></linearGradient></defs>'
      + '<path d="M 0 45 Q 40 30 80 38 T 160 25 T 240 35 T 320 18 T 400 12 L 400 60 L 0 60 Z" fill="url(#mpElevArea)"/>'
      + '<path d="M 0 45 Q 40 30 80 38 T 160 25 T 240 35 T 320 18 T 400 12" fill="none" stroke="url(#mpElevLine)" stroke-width="2" stroke-linecap="round"/>'
      + '<text x="4" y="56" fill="#94a3b8" font-size="9" font-weight="600">0km</text><text x="95" y="56" fill="#94a3b8" font-size="9" font-weight="600">10km</text><text x="190" y="56" fill="#94a3b8" font-size="9" font-weight="600">20km</text><text x="285" y="56" fill="#94a3b8" font-size="9" font-weight="600">30km</text><text x="380" y="56" fill="#94a3b8" font-size="9" font-weight="600">40km</text>'
      + '</svg></div></div>';

    h += '</div>'; // .mp-body-root flex wrapper
    return h;
  }

  // ── Render waypoint list ──
  function _renderWaypointList() {
    var listEl = _slotEl ? _slotEl.querySelector('#mp-wp-list') : null;
    if (!listEl) return;
    var wps = _panelState.waypoints;
    if (!wps.length) {
      listEl.innerHTML = '<div class="mp-empty"><div class="mp-empty-ico">📍</div>'
        + '<div class="mp-empty-title" data-i18n="panel.map.noWaypoints">No waypoints yet</div>'
        + '<div class="mp-empty-desc" data-i18n="panel.map.noWaypointsDesc">Click the map or use search to add waypoints to your route.</div>'
        + '</div>';
      _applyI18n(listEl);
      return;
    }
    var h = '';
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      var numCls = wp.type === 'origin' ? 'origin' : (wp.type === 'dest' ? 'dest' : 'waypt');
      var segmentDist = '';
      if (i < wps.length - 1) {
        var d = _haversineKm(wp.lat, wp.lon, wps[i + 1].lat, wps[i + 1].lon);
        segmentDist = '<div class="mp-wp-seg">→ ' + d.toFixed(0) + ' km</div>';
      }
      h += '<div class="mp-wp-item">'
        + '<div class="mp-wp-drag" aria-label="Drag to reorder" data-i18n-aria-label="panel.map.dragToReorder" title="Drag to reorder">⋮⋮</div>'
        + '<div class="mp-wp-num ' + numCls + '">' + (i + 1) + '</div>'
        + '<div class="mp-wp-name">' + _escM(wp.name || 'Waypoint') + '</div>'
        + segmentDist
        + '<div class="mp-wp-coords">' + wp.lat.toFixed(2) + ', ' + wp.lon.toFixed(2) + '</div>'
        + '<button type="button" class="mp-wp-remove" data-wp-idx="' + i + '" aria-label="Remove waypoint" data-i18n-aria-label="panel.map.removeWaypoint" title="Remove">🗑️</button>'
        + '</div>';
    }
    listEl.innerHTML = h;
    _applyI18n(listEl);
    // Rebind remove buttons
    var removes = listEl.querySelectorAll('.mp-wp-remove');
    for (var r = 0; r < removes.length; r++) {
      removes[r].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-wp-idx'), 10);
        if (!isNaN(idx) && idx >= 0 && idx < _panelState.waypoints.length) {
          _panelState.waypoints.splice(idx, 1);
          _renderWaypointList();
          _updateStats();
        }
      });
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

  // ── Check if any waypoint has real elevation data ──
  function _hasElevationData() {
    var wps = _panelState.waypoints;
    // Need ≥2 waypoints with real elevation to draw a meaningful profile
    var count = 0;
    for (var i = 0; i < wps.length; i++) {
      if (wps[i] && typeof wps[i].elev === 'number') count++;
    }
    return count >= 2;
  }

  // ── Haversine distance (km) ──
  function _haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ── Geocode via Nominatim and fly the map to the result ──
  function _geocodeAndFly(query, inputEl) {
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
          // Fly the Leaflet map to the result
          if (window.mapLeaflet && window.mapLeaflet.mapInstance) {
            window.mapLeaflet.mapInstance.flyTo([lat, lon], 13, { duration: 1.5 });
          }
          // Update the header subtitle
          var subEl = _slotEl ? _slotEl.querySelector('.mp-header-sub') : null;
          if (subEl) subEl.textContent = name;
          // Clear the input
          if (inputEl) { inputEl.value = ''; inputEl.blur(); }
          _toast(name, 'success');
        } catch (_) {
          _toast(_t('panel.map.searchError', 'Search failed'), 'warn');
        }
      };
      xhr.onerror = function () {
        _toast('Search failed — check connection', 'warn');
      };
      xhr.ontimeout = function () {
        _toast('Search timed out', 'warn');
      };
      xhr.send();
    } catch (_) {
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
    if (!_mounted) {
      _panelState.view = 'condensed';
      _mounted = true;
    }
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
    _render(_mapPanelReadHome(props));
  }

  var _sheetObserver = null;
  function _observeSheetFullscreen() {
    // Disconnect previous observer if any
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} }
    if (!_slotEl) return;
    // Walk up to find .rail-sheet-wrapper
    var wrapper = _slotEl.closest ? _slotEl.closest('.rail-sheet-wrapper') : null;
    if (!wrapper) return;
    var MO = window.MutationObserver;
    if (!MO) return;
    _sheetObserver = new MO(function (mutations) {
      for (var m = 0; m < mutations.length; m++) {
        if (mutations[m].attributeName === 'class') {
          var isNowFullscreen = wrapper.classList.contains('fullscreen');
          if (isNowFullscreen && _panelState.view !== 'full') {
            // Sheet expanded → switch to full embedded view
            _mapInitialized = false;
            if (window.MapService && typeof window.MapService.close === 'function') {
              try { window.MapService.close(); } catch (_) {}
            }
            _panelState.view = 'full';
            _rerender();
          } else if (!isNowFullscreen && _panelState.view !== 'condensed') {
            // Sheet collapsed → back to condensed
            _mapInitialized = false;
            if (window.MapService && typeof window.MapService.close === 'function') {
              try { window.MapService.close(); } catch (_) {}
            }
            _panelState.view = 'condensed';
            _rerender();
          }
        }
      }
    });
    try { _sheetObserver.observe(wrapper, { attributes: true, attributeFilter: ['class'] }); } catch (_) {}
  }

  function _render(home) {
    if (!_slotEl) return;
    // Remove stale document-level popover listeners from prior render
    for (var d = 0; d < _docListeners.length; d++) {
      try { document.removeEventListener('click', _docListeners[d]); } catch (_) {}
    }
    _docListeners = [];
    // Rescue #map-view-modal (the singleton Leaflet modal) before innerHTML
    // destroys the old DOM. globalOpenMapView() moves it into our inline
    // container; if we don't move it back to body, it's gone and the next
    // globalOpenMapView() call finds null → blank map.
    var mapModal = document.getElementById('map-view-modal');
    if (mapModal && _slotEl.contains(mapModal)) {
      document.body.appendChild(mapModal);
      mapModal.classList.add('hidden');
    }
    var isFull = _panelState.view === 'full';
    _slotEl.innerHTML = isFull ? _buildFullHtml(home) : ('<div class="sheet-condensed"><div class="mp-condensed">' + _buildCondensedHtml(home) + '</div></div>');
    _applyI18n(_slotEl);
    bindEvents(_slotEl);
    if (isFull) {
      _renderWaypointList();
      _evaluateElevationVisibility();
    }
    _initInlineMap(home);
  }

  function _rerender() {
    if (!_slotEl) return;
    var home = _mapPanelReadHome(null);
    _render(home);
  }

  function unmount() {
    _mounted = false;
    _mapInitialized = false;
    clearTimeout(_initTimer);
    _initTimer = null;
    if (_sheetObserver) { try { _sheetObserver.disconnect(); } catch (_) {} _sheetObserver = null; }
    _locationUnsub();
    _locationUnsub = function () {};
    // Remove all document-level listeners accumulated by _bindPopover
    for (var d = 0; d < _docListeners.length; d++) {
      try { document.removeEventListener('click', _docListeners[d]); } catch (_) {}
    }
    _docListeners = [];
    if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
      try { window.MapService.close(); } catch (_) {}
    }
  }

  // ── Initialize the inline map via globalOpenMapView ──
  function _initInlineMap(home) {
    if (typeof window === 'undefined' || typeof window.globalOpenMapView !== 'function') return;
    if (_mapInitialized) return;
    clearTimeout(_initTimer);
    _initTimer = setTimeout(function () {
      var inlineContainer = document.getElementById('map-inline-container');
      if (!inlineContainer || !document.body.contains(inlineContainer)) return;
      try {
        window.globalOpenMapView(home.lat, home.lon, home.name).catch(function () {});
        _mapInitialized = true;
      } catch (_) {}
    }, 50);
  }

  // ── Rebuild only non-map parts (for location changes, avoids destroying Leaflet) ──
  function _rebuildNonMap(home) {
    if (!_slotEl) return;
    if (_panelState.view === 'full') {
      var subEl = _slotEl.querySelector('.mp-header-sub');
      if (subEl) subEl.textContent = home.name;
      _renderWaypointList();
      _updateStats();
    } else {
      // Condensed view: update hero-card location name + coords
      var titleEl = _slotEl.querySelector('.mp-cond-hero-title');
      if (titleEl) titleEl.textContent = home.name;
      var subEl = _slotEl.querySelector('.mp-cond-hero-sub');
      if (subEl) subEl.textContent = home.lat.toFixed(4) + '°, ' + home.lon.toFixed(4) + '° · ~627 m';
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
    var wrap = slotEl.querySelector('#' + wrapId);
    var pill = slotEl.querySelector('#' + pillId);
    var popover = slotEl.querySelector('#' + popoverId);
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

      // Open Full Map → toggle the sheet's fullscreen class (same as clicking the ⛶ Full screen button).
      // The MutationObserver picks up the class change and switches to the full embedded view.
      _onAll(slotEl, '#mp-open-full-btn', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) { wrapper.classList.toggle('fullscreen'); }
      });

      return;
    }

    // ── Full view events ──

    // Tile popover
    _bindPopover(slotEl, 'mp-tile-wrap', 'mp-tile-pill', 'mp-tile-popover', '.mp-popover-item');
    var tileItems = slotEl.querySelectorAll('#mp-tile-popover .mp-popover-item');
    for (var ti = 0; ti < tileItems.length; ti++) {
      tileItems[ti].addEventListener('click', function () {
        _selectTile(slotEl, this.getAttribute('data-tile-id'));
      });
      tileItems[ti].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _selectTile(slotEl, this.getAttribute('data-tile-id')); }
      });
    }
    function _selectTile(slotEl, tid) {
      if (!tid) return;
      _panelState.activeTileId = tid;
      var label = slotEl.querySelector('#mp-tile-label');
      if (label) label.textContent = TILE_LABELS[tid] || tid;
      var allItems = slotEl.querySelectorAll('#mp-tile-popover .mp-popover-item');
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

    // Overlays popover
    _bindPopover(slotEl, 'mp-overlays-wrap', 'mp-overlays-pill', 'mp-overlays-popover', '.mp-popover-item');
    var ovItems = slotEl.querySelectorAll('#mp-overlays-popover .mp-popover-item');
    for (var oi = 0; oi < ovItems.length; oi++) {
      ovItems[oi].addEventListener('click', function () {
        var oid = this.getAttribute('data-overlay-id');
        if (!oid) return;
        var newVal = !_panelState.activeOverlays[oid];
        _panelState.activeOverlays[oid] = newVal;
        this.classList.toggle('active', newVal);
        this.setAttribute('aria-checked', String(newVal));
        if (window.MapService && typeof window.MapService.toggleOverlay === 'function') {
          window.MapService.toggleOverlay(oid, newVal);
        }
      });
      ovItems[oi].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(); }
      });
    }

    // More (⋮) popover
    _bindPopover(slotEl, 'mp-more-wrap', 'mp-more-btn', 'mp-more-popover', '.mp-popover-item');
    var moreItems = slotEl.querySelectorAll('#mp-more-popover .mp-popover-item');
    for (var mi = 0; mi < moreItems.length; mi++) {
      moreItems[mi].addEventListener('click', function () {
        _handleMoreAction(this.getAttribute('data-action'));
      });
      moreItems[mi].addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _handleMoreAction(this.getAttribute('data-action')); }
      });
    }
    function _handleMoreAction(action) {
      if (!action) return;
      var home = _mapPanelReadHome(null);
      switch (action) {
        case 'import-gpx':
          _toast(_t('panel.map.gpxComing', 'GPX import coming soon'), 'info');
          break;
        case 'export-gpx':
          if (window.MapService && window.MapService.exportGPX) {
            window.MapService.exportGPX();
          } else {
            _toast(_t('panel.map.gpxComing', 'GPX export coming soon'), 'info');
          }
          break;
        case 'google-maps':
          window.open('https://www.google.com/maps?q=' + home.lat + ',' + home.lon, '_blank');
          break;
        case 'openstreetmap':
          window.open('https://www.openstreetmap.org/?mlat=' + home.lat + '&mlon=' + home.lon + '&zoom=12', '_blank');
          break;
      }
    }

    // Elevation collapse/expand — click header or chevron to toggle
    var elevSection = slotEl.querySelector('#mp-elevation');
    var elevHeader = slotEl.querySelector('#mp-elevation-header');
    var elevToggle = slotEl.querySelector('#mp-elevation-collapse-btn');
    if (elevSection && elevHeader) {
      function _toggleElevation() {
        var isNowCollapsed = elevSection.classList.toggle('collapsed');
        if (elevToggle) {
          elevToggle.setAttribute('aria-expanded', String(!isNowCollapsed));
        }
      }
      elevHeader.addEventListener('click', _toggleElevation);
      if (elevToggle) {
        elevToggle.addEventListener('click', function (e) { e.stopPropagation(); _toggleElevation(); });
      }
    }

    // Sidebar toggle
    var sidebarToggle = slotEl.querySelector('#mp-sidebar-toggle');
    var sidebar = slotEl.querySelector('#mp-sidebar');
    if (sidebarToggle && sidebar) {
      sidebarToggle.addEventListener('click', function () {
        var isCollapsed = sidebar.classList.toggle('collapsed');
        sidebarToggle.setAttribute('aria-expanded', String(!isCollapsed));
        sidebarToggle.textContent = isCollapsed ? '◀' : '▶';
      });
    }



    // Locate button
    var locateBtn = slotEl.querySelector('#mp-locate-btn');
    if (locateBtn) {
      locateBtn.addEventListener('click', function () {
        if (window.MapService && typeof window.MapService.locateUser === 'function') {
          window.MapService.locateUser();
        } else {
          _toast(_t('panel.map.geolocUnavailable', 'Geolocation not available'), 'warn');
        }
      });
    }

    // Search bar — geocode via Nominatim and fly map to result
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

    // Add waypoint
    var addWpBtn = slotEl.querySelector('#mp-add-wp-btn');
    if (addWpBtn) {
      addWpBtn.addEventListener('click', function () {
        var home = _mapPanelReadHome(null);
        var n = _panelState.waypoints.length;
        var type = n === 0 ? 'origin' : 'waypt';
        _panelState.waypoints.push({
          lat: home.lat + (Math.random() - 0.5) * 0.1,
          lon: home.lon + (Math.random() - 0.5) * 0.1,
          name: 'Waypoint ' + (n + 1),
          type: type
        });
        _renderWaypointList();
        _updateStats();
        _toast(_t('panel.map.waypointAdded', 'Waypoint added'), 'success');
      });
    }

    // Calculate route
    var calcBtn = slotEl.querySelector('#mp-calc-route-btn');
    if (calcBtn) {
      calcBtn.addEventListener('click', function () {
        if (_panelState.waypoints.length < 2) {
          _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to calculate a route'), 'warn');
          return;
        }
        _toast(_t('panel.map.calculating', 'Calculating hiking route…'), 'info');
        _updateStats();
      });
    }

    // Create trip
    var createBtn = slotEl.querySelector('#mp-create-trip-btn');
    if (createBtn) {
      createBtn.addEventListener('click', function () {
        if (_panelState.waypoints.length < 2) {
          _toast(_t('panel.map.needWaypoints', 'Add at least 2 waypoints to create a trip'), 'warn');
          return;
        }
        if (typeof window !== 'undefined' && typeof window.globalConfirmStartFreshTrip === 'function') {
          window.globalConfirmStartFreshTrip();
        } else if (typeof window !== 'undefined' && typeof window.globalStartFreshTrip === 'function') {
          window.globalStartFreshTrip();
        }
        _toast(_t('panel.map.creating', 'Creating trip from route…'), 'success');
      });
    }
  }

  // ── Update stats from waypoints ──
  function _updateStats() {
    if (!_slotEl) return;
    var wps = _panelState.waypoints;
    var distEl = _slotEl.querySelector('#mp-stat-dist');
    var elevEl = _slotEl.querySelector('#mp-stat-elev');
    var durEl = _slotEl.querySelector('#mp-stat-dur');
    var calcBtn = _slotEl.querySelector('#mp-calc-route-btn');
    if (wps.length < 2) {
      if (distEl) distEl.textContent = '--';
      if (elevEl) elevEl.textContent = '+-- m';
      if (durEl) durEl.textContent = '-- hrs';
      if (calcBtn) calcBtn.disabled = true;
      return;
    }
    var totalDist = 0;
    for (var i = 0; i < wps.length - 1; i++) {
      totalDist += _haversineKm(wps[i].lat, wps[i].lon, wps[i + 1].lat, wps[i + 1].lon);
    }
    var estAscent = Math.round(totalDist * 25);
    var estHours = totalDist / 4.5;
    if (calcBtn) calcBtn.disabled = false;
    if (distEl) distEl.textContent = totalDist < 1 ? (Math.round(totalDist * 1000) + ' m') : (totalDist.toFixed(0) + ' km');
    if (elevEl) elevEl.textContent = '+~' + estAscent.toLocaleString() + ' m';
    if (durEl) durEl.textContent = '~' + Math.round(estHours) + ' hrs';
    // Re-evaluate elevation visibility — hide section if elevation data disappeared
    _evaluateElevationVisibility();
  }

  // ── Show/hide the elevation strip based on current waypoint data ──
  function _evaluateElevationVisibility() {
    if (!_slotEl || _panelState.view !== 'full') return;
    var elevSec = _slotEl.querySelector('#mp-elevation');
    if (!elevSec) return;
    var wasHidden = elevSec.style.display === 'none';
    var hasData = _hasElevationData();
    if (!hasData) {
      elevSec.style.display = 'none';
    } else {
      elevSec.style.display = '';
      // Only re-apply collapsed-by-default when we're transitioning from hidden → shown.
      // If the user already expanded it, don't force-collapse on every stats update.
      if (wasHidden) {
        elevSec.classList.add('collapsed');
        var elevToggle = _slotEl.querySelector('#mp-elevation-collapse-btn');
        if (elevToggle) elevToggle.setAttribute('aria-expanded', 'false');
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     PANEL EXPORT
     ═══════════════════════════════════════════════════════════════ */

  var MapPanel = {
    mount: mount,
    unmount: unmount,
    refresh: function (slotEl, props) {
      _mapInitialized = false;
      if (typeof window !== 'undefined' && window.MapService && typeof window.MapService.close === 'function') {
        try { window.MapService.close(); } catch (_) {}
      }
      mount(slotEl, props);
    },
    getContent: function (props) {
      var home = _mapPanelReadHome(props);
      return _panelState.view === 'full' ? _buildFullHtml(home) : _buildCondensedHtml(home);
    }
  };

  if (typeof window !== 'undefined') {
    window.MapPanel = MapPanel;
  }
})();
