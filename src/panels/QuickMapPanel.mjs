/**
 * QuickMapPanel — lightweight map overlay summoned on any page.
 * =========================================================================
 * Renders a full-screen overlay with a bordered map card containing:
 *   • Header bar (title · location · tile pills · close button)
 *   • Leaflet map showing user position, base location, and/or custom points
 *   • Auto zoom-to-fit all markers
 *
 * Usage:
 *   window.QuickMapPanel.show({ title, lat, lon, name, points, onClose });
 *   window.QuickMapPanel.close();
 *
 * NO imports — GAS include-pipeline pattern.  Tests: QuickMapPanel.tests.js
 */

(function () {
  'use strict';

  /* ═══════════════════════════════════════════════════════════════
     STATE
     ═══════════════════════════════════════════════════════════════ */
  var _mapInstance = null;
  var _overlayEl = null;
  var _activeTileId = 'osm';
  var _onCloseCb = null;
  var _pendingWaypoint = null;  // { lat, lon } — draft waypoint from map tap, not yet committed

  var TILE_ICONS = { osm: '🌍', topo: '⛰️', satellite: '🛰️', terrain: '🏔️' };
  var TILE_LABELS = { osm: 'OSM', topo: 'Topo', satellite: 'Sat', terrain: 'Terrain' };
  var TILE_IDS = ['osm', 'topo', 'satellite', 'terrain'];

  /* ═══════════════════════════════════════════════════════════════
     HELPERS
     ═══════════════════════════════════════════════════════════════ */
  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Resolve i18n key. */
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  /* ═══════════════════════════════════════════════════════════════
     BUILD HTML
     ═══════════════════════════════════════════════════════════════ */
  function _buildHtml(props) {
    var title = _esc(props.title || _t('quickmap.title', 'Quick Map'));
    var location = _esc(props.name || '—');
    var h = '<div class="qmp-overlay" id="qmp-overlay">'
      + '<div class="qmp-card" id="qmp-card" role="dialog" aria-label="' + title + '">'

      // Header
      + '<div class="qmp-header">'
      + '<span class="qmp-title">🌍 ' + title + '</span>'
      + '<span class="qmp-location">📍 ' + location + '</span>'
      + '<div class="qmp-spacer"></div>'

      // Tile pills
      + '<div class="qmp-tile-group" id="qmp-tile-group">';
    for (var ti = 0; ti < TILE_IDS.length; ti++) {
      var tid = TILE_IDS[ti];
      var active = tid === _activeTileId ? ' active' : '';
      h += '<button type="button" class="qmp-tile-pill' + active + '" data-tile-id="' + tid + '" aria-pressed="' + (tid === _activeTileId ? 'true' : 'false') + '">'
        + TILE_ICONS[tid] + ' ' + TILE_LABELS[tid] + '</button>';
    }
    h += '</div>'

      // Add Waypoint button (active when pending draft exists)
      + '<button type="button" class="qmp-add-wp-btn" id="qmp-add-wp-btn" data-i18n="quickmap.addWaypoint">+ Add Waypoint</button>'

      // Close button
      + '<button type="button" class="qmp-close-btn" id="qmp-close-btn" aria-label="' + _t('quickmap.close', 'Close map') + '" title="' + _t('quickmap.close', 'Close map') + '">✕</button>'
      + '</div>' // .qmp-header

      // Map area
      + '<div class="qmp-map" id="qmp-map"></div>'

      + '</div></div>'; // .qmp-card / .qmp-overlay
    return h;
  }

  /* ═══════════════════════════════════════════════════════════════
     TILE LAYER
     ═══════════════════════════════════════════════════════════════ */
  function _createTileLayer(L, tileId) {
    var config = (typeof window !== 'undefined' && window.MAP_CONFIG) || {};
    var tiles = config.tiles || [];
    var tile = tiles.filter(function (t) { return t.id === tileId; })[0] || tiles[0];
    if (tile) {
      return L.tileLayer(tile.url, { maxZoom: tile.maxZoom || 19, attribution: tile.attribution || '' });
    }
    return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' });
  }

  /* ═══════════════════════════════════════════════════════════════
     INIT MAP
     ═══════════════════════════════════════════════════════════════ */
  var _markers = [];

  function _initMap(props) {
    var container = document.getElementById('qmp-map');
    if (!container) return;

    var doInit = function (L) {
      if (!L || !L.map) {
        console.warn('QuickMapPanel: Leaflet not loaded');
        return;
      }
      _mapInstance = L.map(container, {
        center: [props.lat || 40, props.lon || -3],
        zoom: 12,
        zoomControl: true
      });
      _mapInstance._baseLayer = _createTileLayer(L, _activeTileId);
      _mapInstance._baseLayer.addTo(_mapInstance);
      _addMarkers(L, props);
      _mapInstance.invalidateSize();
      _fitAllMarkers(L);

      // ── Map click → pending waypoint (tap to mark, button to commit) ──
      _mapInstance.on('click', function (e) {
        _setPendingWaypoint(e.latlng.lat, e.latlng.lng);
      });
      // Right-click context menu
      _mapInstance.on('contextmenu', function (e) {
        L.DomEvent.preventDefault(e);
        _setPendingWaypoint(e.latlng.lat, e.latlng.lng);
      });
    };

    if (window.L && window.L.map) {
      doInit(window.L);
    } else if (window.mapLeaflet && typeof window.mapLeaflet.ensureLeaflet === 'function') {
      window.mapLeaflet.ensureLeaflet().then(doInit, function () {
        console.warn('QuickMapPanel: Failed to load Leaflet');
      });
    } else {
      console.warn('QuickMapPanel: Leaflet not available');
    }
  }

  function _addMarkers(L, props) {
    _markers = [];

    // 1. User's current position (geolocation)
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(function (pos) {
        var userMarker = L.marker([pos.coords.latitude, pos.coords.longitude], {
          icon: L.divIcon({ className: 'qmp-marker-user', html: '<div style="width:12px;height:12px;border-radius:50%;background:var(--accent-blue, #3b82f6);border:2px solid #fff;box-shadow:0 0 8px rgba(59,130,246,0.6);"></div>', iconSize: [12,12], iconAnchor: [6,6] })
        }).bindPopup('📍 ' + _t('quickmap.youAreHere', 'You are here')).addTo(_mapInstance);
        _markers.push(userMarker);
        if (_mapInstance) { _mapInstance.invalidateSize(); _fitAllMarkers(L); }
      }, function () { /* silent fail */ },
      { timeout: 5000, enableHighAccuracy: true });
    }

    // 2. Base location
    if (typeof props.lat === 'number' && typeof props.lon === 'number') {
      var baseMarker = L.marker([props.lat, props.lon], {
        icon: L.divIcon({ className: 'qmp-marker-base', html: '<div style="width:14px;height:14px;border-radius:50%;background:var(--success, #10b981);border:2px solid #fff;box-shadow:0 0 10px rgba(16,185,129,0.6);"></div>', iconSize: [14,14], iconAnchor: [7,7] })
      }).bindPopup('🏠 ' + _esc(props.name || 'Base')).addTo(_mapInstance);
      _markers.push(baseMarker);
    }

    // 3. Custom points array
    var pts = props.points;
    if (pts && pts.length) {
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i];
        if (typeof p.lat !== 'number' || typeof p.lon !== 'number') continue;
        var ptMarker = L.marker([p.lat, p.lon], {
          icon: L.divIcon({ className: 'qmp-marker-pt', html: '📍', iconSize: [20, 20], iconAnchor: [10, 20] })
        }).bindPopup(_esc(p.label || ('Point ' + (i + 1)))).addTo(_mapInstance);
        _markers.push(ptMarker);
      }
    }
  }

  function _fitAllMarkers(L) {
    if (!_mapInstance || !_markers.length) return;
    if (_markers.length === 1) {
      _mapInstance.setView(_markers[0].getLatLng(), 14);
      return;
    }
    try {
      var group = L.featureGroup(_markers);
      _mapInstance.fitBounds(group.getBounds().pad(0.15));
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════
     DESTROY MAP
     ═══════════════════════════════════════════════════════════════ */
  function _destroyMap() {
    if (_mapInstance) {
      try { _mapInstance.remove(); } catch (_) {}
      _mapInstance = null;
    }
    _pendingWaypoint = null;
  }

  /* ═══════════════════════════════════════════════════════════════
     PENDING WAYPOINT
     ═══════════════════════════════════════════════════════════════ */

  function _setPendingWaypoint(lat, lon) {
    _clearPendingMarker();
    _pendingWaypoint = { lat: lat, lon: lon };
    _placePendingMarker(lat, lon);
    _updateAddWpBtn();
  }

  function _placePendingMarker(lat, lon) {
    if (!_mapInstance || !window.L) return;
    var L = window.L;
    _mapInstance._qmpPendingMarker = L.marker([lat, lon], {
      icon: L.divIcon({
        html: '<div class="qmp-pending-pin"><span class="qmp-pending-pin-num">1</span><div class="qmp-pending-pin-arrow"></div></div>',
        className: 'qmp-pending-pin-wrap',
        iconSize: [32, 42],
        iconAnchor: [16, 42]
      })
    }).addTo(_mapInstance).bindTooltip('Tap "+ Add Waypoint" to commit', {
      direction: 'top', offset: [0, -22], className: 'qmp-pending-tooltip'
    }).openTooltip();
  }

  function _clearPendingMarker() {
    if (_mapInstance && _mapInstance._qmpPendingMarker) {
      try { _mapInstance.removeLayer(_mapInstance._qmpPendingMarker); } catch (_) {}
      _mapInstance._qmpPendingMarker = null;
    }
  }

  function _updateAddWpBtn() {
    var btn = document.getElementById('qmp-add-wp-btn');
    if (!btn) return;
    if (_pendingWaypoint && typeof _pendingWaypoint.lat === 'number') {
      btn.classList.add('active');
      btn.innerHTML = '<span aria-hidden="true">📍</span> Add (' + _pendingWaypoint.lat.toFixed(3) + ', ' + _pendingWaypoint.lon.toFixed(3) + ')';
    } else {
      btn.classList.remove('active');
      btn.textContent = '+ Add Waypoint';
    }
  }

  function _commitWaypoint() {
    if (!_pendingWaypoint) return;
    var L = window.L;
    if (!L || !_mapInstance) return;
    var name = 'Waypoint';
    var marker = L.marker([_pendingWaypoint.lat, _pendingWaypoint.lon], {
      icon: L.divIcon({ className: 'qmp-marker-wp', html: '📍', iconSize: [20, 20], iconAnchor: [10, 20] })
    }).addTo(_mapInstance).bindPopup(name).openPopup();
    _markers.push(marker);
    _toast(name + ' added at ' + _pendingWaypoint.lat.toFixed(4) + ', ' + _pendingWaypoint.lon.toFixed(4), 'success');
    _clearPendingMarker();
    _pendingWaypoint = null;
    _updateAddWpBtn();
  }

  function _toast(msg, type) {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type || 'info');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     EVENT BINDING
     ═══════════════════════════════════════════════════════════════ */
  function _bindEvents() {
    // Close button
    var closeBtn = document.getElementById('qmp-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', close);

    // Add Waypoint button
    var addWpBtn = document.getElementById('qmp-add-wp-btn');
    if (addWpBtn) addWpBtn.addEventListener('click', _commitWaypoint);

    // Escape key
    document.addEventListener('keydown', _onKeyDown);

    // Click backdrop to close
    var overlay = document.getElementById('qmp-overlay');
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) close();
      });
    }

    // Tile pills
    var pills = document.querySelectorAll('#qmp-tile-group .qmp-tile-pill');
    for (var i = 0; i < pills.length; i++) {
      pills[i].addEventListener('click', function () {
        var tid = this.getAttribute('data-tile-id');
        if (!tid || tid === _activeTileId) return;
        _activeTileId = tid;
        // Update pill active states
        var all = document.querySelectorAll('#qmp-tile-group .qmp-tile-pill');
        for (var a = 0; a < all.length; a++) {
          var isActive = all[a].getAttribute('data-tile-id') === tid;
          all[a].classList.toggle('active', isActive);
          all[a].setAttribute('aria-pressed', String(isActive));
        }
        // Switch tile on the map
        if (_mapInstance && window.L) {
          if (_mapInstance._baseLayer) _mapInstance.removeLayer(_mapInstance._baseLayer);
          _mapInstance._baseLayer = _createTileLayer(window.L, tid);
          _mapInstance._baseLayer.addTo(_mapInstance);
        }
      });
    }
  }

  function _onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }

  /* ═══════════════════════════════════════════════════════════════
     PUBLIC API
     ═══════════════════════════════════════════════════════════════ */

  function show(props) {
    // Close any existing instance first
    if (_overlayEl) close();

    props = props || {};
    _activeTileId = props.tileId || 'osm';
    _onCloseCb = props.onClose || null;

    // Inject HTML
    var wrapper = document.createElement('div');
    wrapper.innerHTML = _buildHtml(props);
    _overlayEl = wrapper.firstElementChild;
    document.body.appendChild(_overlayEl);

    _bindEvents();
    _initMap(props);
  }

  function close() {
    _destroyMap();
    document.removeEventListener('keydown', _onKeyDown);
    if (_overlayEl && _overlayEl.parentNode) {
      _overlayEl.parentNode.removeChild(_overlayEl);
    }
    _overlayEl = null;
    if (typeof _onCloseCb === 'function') {
      try { _onCloseCb(); } catch (_) {}
    }
    _onCloseCb = null;
  }

  /* ═══════════════════════════════════════════════════════════════
     EXPORT
     ═══════════════════════════════════════════════════════════════ */
  if (typeof window !== 'undefined') {
    window.QuickMapPanel = { show: show, close: close };
  }
})();
