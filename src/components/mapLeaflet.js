/**
 * mapLeaflet.js — P7.5 PR-N — extracted Leaflet utilities from MapView.html.
 * =========================================================================
 *
 * God-file decomposition (P7 phase): extracts the Leaflet-specific
 * functions (CDN lazy-loading, tile layer management, Overpass rendering)
 * from the 1591-line MapView.html IIFE into a standalone module.
 *
 * Conventions (per AGENTS.md + P7.1 gearValidator.js pattern):
 *   - Self-contained IIFE that attaches to `window.mapLeaflet`
 *   - Included via GAS `<?!= include('src/components/mapLeaflet'); ?>`
 *     in index-shell.html BEFORE MapView.html
 *   - Idempotent: safe to include multiple times (guard checks `window.mapLeaflet`)
 *   - NO import/export (GAS include-pipeline)
 *
 * Public API:
 *   window.mapLeaflet.ensureLeaflet()        → Promise<L>
 *   window.mapLeaflet.createBaseLayer(L, id) → L.TileLayer
 *   window.mapLeaflet.switchBaseLayer(id)    → void
 *   window.mapLeaflet.renderOverpassIntoLayer(overlayId, def, data, layer) → void
 *   window.mapLeaflet.setActiveTileButton(tileId) → void
 *   window.mapLeaflet.leafletPromise         → Promise|null (shared state)
 *   window.mapLeaflet.mapInstance            → L.Map|null (get/set)
 *   window.mapLeaflet.overlayLayerCache      → Map (shared state)
 *   window.mapLeaflet.getConfig()            → object (config accessor)
 *
 * Tests: extracted from src/components/MapView.html (1591-line god-file).
 * No standalone tests yet — covered by MapView integration tests.
 */

if (typeof window !== 'undefined' && !window.mapLeaflet) {
  (function () {
    'use strict';

    // ─── Internal state ───────────────────────────────────────────────────
    var leafletPromise = null;
    var mapInstance = null;
    var overlayLayerCache = new Map();
    var overlayState = new Map();

    // ─── Suppress Firefox deprecation warnings (must run at load time,
    //     before any MouseEvent fires — not just before Leaflet loads) ──
    if (typeof MouseEvent !== 'undefined') {
      try {
        if (!('mozPressure' in MouseEvent.prototype)) {
          Object.defineProperty(MouseEvent.prototype, 'mozPressure', { get: function () { return 0; }, configurable: true });
        }
        if (!('mozInputSource' in MouseEvent.prototype)) {
          Object.defineProperty(MouseEvent.prototype, 'mozInputSource', { get: function () { return 0; }, configurable: true });
        }
      } catch (_) {}
    }

    // ─── Config accessor ──────────────────────────────────────────────────
    function getConfig() {
      return (typeof window !== 'undefined' && window.MAP_CONFIG)
        || (typeof getMapConfig === 'function' ? getMapConfig() : null)
        || { tiles: [], overlays: [], routing: {}, geocoding: {}, defaults: { zoom: 12 } };
    }

    // ─── Tile button UI ───────────────────────────────────────────────────
    function setActiveTileButton(tileId) {
      var tileGroup = document.getElementById('map-tile-group');
      if (!tileGroup) return;
      var btns = tileGroup.querySelectorAll('.map-tile-btn');
      for (var i = 0; i < btns.length; i++) {
        btns[i].setAttribute('aria-pressed', String(btns[i].getAttribute('data-tile-id') === tileId));
      }
    }

    // ─── Leaflet CDN lazy-loader ──────────────────────────────────────────
    function ensureLeaflet() {
      if (window.L && window.L.map) return Promise.resolve(window.L);
      if (leafletPromise) return leafletPromise;
      leafletPromise = new Promise(function (resolve, reject) {

        var css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
        css.crossOrigin = '';
        document.head.appendChild(css);

        var script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
        script.crossOrigin = '';
        script.onload = function () {
          if (!window.L || !window.L.map) { reject(new Error('Leaflet script loaded but window.L is not defined.')); return; }
          resolve(window.L);
        };
        script.onerror = function () { reject(new Error('Failed to load Leaflet from unpkg.')); };
        document.head.appendChild(script);
      });
      return leafletPromise;
    }

    // ─── Tile layer management ────────────────────────────────────────────
    function createBaseLayer(L, tileId) {
      var config = getConfig();
      var tile = (config.tiles || []).filter(function (t) { return t.id === tileId; })[0] || (config.tiles || [])[0];
      if (!tile) {
        return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' });
      }
      return L.tileLayer(tile.url, { maxZoom: tile.maxZoom || 19, attribution: tile.attribution || '' });
    }

    function switchBaseLayer(tileId) {
      // P7.5: read state from the shared window.mapLeaflet object so
      // MapView.html's IIFE can update it after ensureMap runs.
      var mi = window.mapLeaflet.mapInstance;
      if (!mi || !window.L) return;
      if (mi._baseLayer) mi.removeLayer(mi._baseLayer);
      mi._baseLayer = createBaseLayer(window.L, tileId);
      mi._baseLayer.addTo(mi);
      var cache = window.mapLeaflet.overlayLayerCache;
      if (cache && typeof cache.forEach === 'function') {
        cache.forEach(function (layer) {
          if (layer && typeof layer.bringToFront === 'function' && mi.hasLayer(layer)) layer.bringToFront();
        });
      }
      // Bring route-related layers to front so they aren't hidden by the new base tile
      if (mi._mpRoute && mi.hasLayer(mi._mpRoute)) mi._mpRoute.bringToFront();
      if (mi._mpStepMarkers && mi.hasLayer(mi._mpStepMarkers)) mi._mpStepMarkers.bringToFront();
      if (mi._mpDistMarkers && mi.hasLayer(mi._mpDistMarkers)) mi._mpDistMarkers.bringToFront();
    }

    // ─── Overpass → Leaflet renderer ──────────────────────────────────────
    function renderOverpassIntoLayer(overlayId, def, data, layer) {
      layer.clearLayers();
      var L = window.L;
      var style = def.style || { color: '#3498db', fillColor: '#3498db' };
      (data.elements || []).forEach(function (el) {
        if (el.type === 'node' && el.lat != null && el.lon != null) {
          var icon = L.divIcon({
            className: 'mapview-overlay-pin',
            html: '<div style=\"background:' + style.fillColor + ';width:14px;height:14px;border-radius:50%;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;font-size:9px;line-height:1;\">' + (def.icon || '') + '</div>',
            iconSize: [14, 14], iconAnchor: [7, 7]
          });
          var name = (el.tags && (el.tags.name || el.tags.operator || el.tags.ref)) || def.label;
          L.marker([el.lat, el.lon], { icon: icon }).bindTooltip(name, { direction: 'top' }).addTo(layer);
        } else if (el.type === 'way' && el.geometry && el.geometry.length > 1) {
          var latlngs = el.geometry.filter(function (p) { return p.lat != null; }).map(function (p) { return [p.lat, p.lon]; });
          if (latlngs.length > 1) {
            L.polyline(latlngs, { color: style.color, weight: 3, opacity: 0.85 }).addTo(layer);
          }
        } else if (el.type === 'relation' && el.members) {
          var centers = el.members.filter(function (m) { return m.type === 'node' && m.lat != null; });
          if (centers.length) {
            var lat = centers.reduce(function (a, c) { return a + c.lat; }, 0) / centers.length;
            var lon = centers.reduce(function (a, c) { return a + c.lon; }, 0) / centers.length;
            var relName = (el.tags && (el.tags.name || el.tags.operator)) || def.label;
            L.circleMarker([lat, lon], { radius: 8, color: style.color, fillColor: style.fillColor, fillOpacity: 0.5, weight: 2 })
              .bindTooltip(relName, { direction: 'top' }).addTo(layer);
          }
        }
      });
    }

    // ─── Public API ───────────────────────────────────────────────────────
    window.mapLeaflet = {
      ensureLeaflet: ensureLeaflet,
      createBaseLayer: createBaseLayer,
      switchBaseLayer: switchBaseLayer,
      renderOverpassIntoLayer: renderOverpassIntoLayer,
      setActiveTileButton: setActiveTileButton,
      getConfig: getConfig,

      // Shared state getters/setters (read/written by MapView.html's IIFE).
      get leafletPromise() { return leafletPromise; },
      set leafletPromise(v) { leafletPromise = v; },
      get mapInstance() { return mapInstance; },
      set mapInstance(v) { mapInstance = v; },
      get overlayLayerCache() { return overlayLayerCache; },
      get overlayState() { return overlayState; },
    };
    window.ensureLeaflet = ensureLeaflet;
  })();
}
