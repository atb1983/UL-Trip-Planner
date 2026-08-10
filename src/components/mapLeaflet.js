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
 *   window.mapLeaflet.readHomeLocation(props) → {lat,lon,name} (shared home resolver)
 *   window.mapLeaflet.bootInlineMap(opts)    → Promise|null (shared inline-map boot)
 *   window.mapLeaflet.makeWaypointMarker(L, lat, lon, num, color) → L.Marker
 *   window.mapLeaflet.applyMarkerColors(group) → void
 *   window.mapLeaflet.rescueMapModal(container) → void (relocate modal to body)
 *   window.mapLeaflet.routeCoordsToLatLngs(coords) → [[lat,lon],...]
 *   window.mapLeaflet.createRoutePolyline(latlngs, opts) → L.Polyline|null
 *   window.mapLeaflet.flattenRouteSteps(feature) → steps[]
 *   window.mapLeaflet.buildStepMarkers(routeCoords, steps, opts) → L.LayerGroup|null
 *   window.mapLeaflet.buildGpx(opts)         → string|null (shared GPX builder)
 *   window.mapLeaflet.downloadTextFile(opts) → void (shared blob download)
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

    // PR-A11: Leaflet tooltips/popups render string content as HTML, so
    // external data (Overpass OSM element names) and user-supplied names
    // must be escaped before bindTooltip/bindPopup (AGENTS.md §3.6).
    function _escHtml(str) {
      return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    // ─── Internal state ───────────────────────────────────────────────────
    var leafletPromise = null;
    var mapInstance = null;
    var overlayLayerCache = new Map();
    var overlayState = new Map();

    // ─── Suppress Firefox deprecation warnings (must run at load time,
    //     before any MouseEvent fires — not just before Leaflet loads) ──
    // Override the accessors UNCONDITIONALLY: when the deprecated native
    // properties are absent (older engines) this installs silent
    // 0-returning getters; when they exist (Firefox) it REPLACES the
    // deprecated native accessor so library reads (Leaflet's browser
    // sniffing) hit our getter instead — reading the native accessor is
    // what logs "MouseEvent.mozPressure is deprecated" in the console.
    // The old `!('prop' in MouseEvent.prototype)` guard skipped exactly
    // the Firefox case that needed the override (`in` never touches the
    // accessor, and these properties are configurable, so defineProperty
    // replaces them cleanly).
    if (typeof MouseEvent !== 'undefined') {
      try {
        ['mozPressure', 'mozInputSource'].forEach(function (prop) {
          Object.defineProperty(MouseEvent.prototype, prop, { get: function () { return 0; }, configurable: true });
        });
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
          L.marker([el.lat, el.lon], { icon: icon }).bindTooltip(_escHtml(name), { direction: 'top' }).addTo(layer);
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
              .bindTooltip(_escHtml(relName), { direction: 'top' }).addTo(layer);
          }
        }
      });
    }

    // ─── Shared panel helpers (MapPanel · SavedRoutesPanel) ───────────────
    // These used to be duplicated inline in MapPanel.mjs + SavedRoutesPanel.mjs
    // (and in MapView.html's IIFE). Single source of truth so the map features
    // don't drift apart. QuickMapPanel uses its own distinct marker icons and
    // is intentionally not covered by these.

    /**
     * Resolve the user's home location from panel props or persisted storage.
     * Precedence: props {lat,lon} → localStorage 'user_location_coords' →
     * 'td_home_location' → canonical fallback (Ciudad Real, ES).
     * Returns { lat, lon, name }.
     */
  /**
   * Open the canonical read-only MapPanel with a collection of locations.
   *
   * This is the shared entry point for reference-location surfaces such as
   * Favourites and Discovery. It deliberately uses the Inspector navigation
   * stack rather than the legacy globalOpenMapView modal, so the MapPanel can
   * hydrate markers, frame all supplied points, and provide a working back
   * action. Returns false when the route or payload is unavailable.
   */
  function openReadOnlyLocationsMap(points, options) {
    options = options || {};
    var rawPoints = Array.isArray(points) ? points.slice() : [];
    var normalized = [];
    for (var i = 0; i < rawPoints.length; i++) {
      var raw = rawPoints[i] || {};
      var lat = parseFloat(raw.lat);
      var lon = parseFloat(raw.lon);
      if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
      normalized.push({
        lat: lat,
        lon: lon,
        name: raw.name || ('Location ' + (normalized.length + 1)),
        type: raw.type || 'waypt'
      });
    }

    // Preserve the single-location callers' center metadata when they do not
    // pass an explicit waypoint array, while still using one shared contract.
    if (!normalized.length) {
      var centerLat = parseFloat(options.lat);
      var centerLon = parseFloat(options.lon);
      if (!isNaN(centerLat) && !isNaN(centerLon)
          && centerLat >= -90 && centerLat <= 90
          && centerLon >= -180 && centerLon <= 180) {
        normalized.push({
          lat: centerLat,
          lon: centerLon,
          name: options.name || 'Location',
          type: 'origin'
        });
      }
    }
    if (!normalized.length) return false;

    var center = normalized[0];
    var optionLat = parseFloat(options.lat);
    var optionLon = parseFloat(options.lon);
    if (!isNaN(optionLat) && !isNaN(optionLon)
        && optionLat >= -90 && optionLat <= 90
        && optionLon >= -180 && optionLon <= 180) {
      center = { lat: optionLat, lon: optionLon, name: options.name || normalized[0].name };
    }

    var props = Object.assign({}, options, {
      lat: center.lat,
      lon: center.lon,
      name: center.name || '',
      waypoints: normalized,
      readOnly: true
    });
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector
          && typeof window.globalRightInspector.mountPanel === 'function') {
        return window.globalRightInspector.mountPanel('map', props, { push: options.push !== false }) !== false;
      }
    } catch (_) {}
    return false;
  }

  function readHomeLocation(props) {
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

    /**
     * Boot the singleton inline Leaflet map (globalOpenMapView →
     * #map-inline-container). Callers keep their own re-init guard + timer
     * and wrap this call in setTimeout(…, 50) — the shared part is the
     * container check, the globalOpenMapView call, and the promise handling.
     *
     * opts: { home: {lat,lon,name}, onReady: fn }
     * Returns the globalOpenMapView promise (truthy) when the boot fired, or
     * null when the inline container isn't in the DOM yet — in that case the
     * caller must leave its guard unset so it can retry on the next render.
     */
    function bootInlineMap(opts) {
      var home = (opts && opts.home) || readHomeLocation();
      var onReady = (opts && opts.onReady) || function () {};
      // Explicit container wins (SetLocationPicker passes its own preview
      // container): the page can hold several #map-inline-container ids at
      // once, and getElementById alone can't tell the picker's preview from
      // a hidden MapPanel/SavedRoutes step container. Without this the
      // preview could boot into the WRONG container and strand the modal
      // there with stale inline styles.
      var preferredContainer = (opts && opts.container) || null;
      if (typeof window === 'undefined' || typeof window.globalOpenMapView !== 'function') {
        console.warn('[mapLeaflet] bootInlineMap bailed — window.globalOpenMapView not available');
        return null;
      }
      var inlineContainer = preferredContainer || document.getElementById('map-inline-container');
      if (!inlineContainer || !document.body.contains(inlineContainer)) {
        console.warn('[mapLeaflet] bootInlineMap bailed — #map-inline-container not in the DOM');
        return null;
      }
      try {
        // Object form with an explicit container when the caller knows its
        // own; legacy 3-arg form otherwise (MapPanel / SavedRoutesPanel).
        var p = preferredContainer
          ? window.globalOpenMapView({ mode: 'single', lat: home.lat, lon: home.lon, name: home.name, container: preferredContainer })
          : window.globalOpenMapView(home.lat, home.lon, home.name);
        if (p && typeof p.then === 'function') {
          p.then(onReady).catch(function (err) {
            console.warn('[mapLeaflet] bootInlineMap open rejected:', err && err.message ? err.message : err);
          });
        } else {
          onReady();
        }
        return p || true;
      } catch (err) {
        console.warn('[mapLeaflet] bootInlineMap threw:', err && err.message ? err.message : err);
        return null;
      }
    }

    /**
     * Rescue the singleton #map-view-modal (Leaflet modal) back to <body>
     * when it currently lives inside `container`. Panels MUST call this
     * before clearing their slot's innerHTML (render/unmount), otherwise the
     * modal — which globalOpenMapView() moved into the panel's inline
     * container — is destroyed with the slot and the next globalOpenMapView()
     * finds null → blank map. Shared by MapPanel + SavedRoutesPanel (was
     * duplicated 3×; that drift let the blank-map bug slip through).
     */
    /**
     * Reset the shared #map-view-modal to the clean CSS fullscreen state:
     * clears every inline layout override applied by the inline mount
     * (position: relative, z-index: auto, transparent bg, …). The page can
     * hold SEVERAL #map-inline-container singletons (MapPanel, SavedRoutes
     * panel, SetLocationPicker preview), and the modal may be handed back to
     * <body> (rescueMapModal) or re-opened fullscreen while still carrying
     * those stale styles — which rendered the modal collapsed ("Pick on map
     * shows only an ✕"). Single source of truth, shared by rescueMapModal
     * and MapView.html's globalOpenMapView.
     */
    function resetModalToFullscreen(mapModal) {
      if (!mapModal) return;
      mapModal.style.position = '';
      mapModal.style.inset = '';
      mapModal.style.zIndex = '';
      mapModal.style.background = '';
      mapModal.style.backdropFilter = '';
      mapModal.style.webkitBackdropFilter = '';
      mapModal.style.padding = '';
      mapModal.style.display = '';
      mapModal.style.alignItems = '';
      mapModal.style.justifyContent = '';
      var mapPanel = mapModal.querySelector('.map-panel');
      if (mapPanel) {
        mapPanel.style.maxWidth = '';
        mapPanel.style.width = '';
        mapPanel.style.height = '';
        mapPanel.style.maxHeight = '';
        mapPanel.style.borderRadius = '';
      }
    }

    /**
     * Re-parent the shared #map-view-modal into an inline container and
     * apply the inline preview styling (mirror of the inline mount inside
     * globalOpenMapView). Used when a fullscreen open returns the modal to
     * the caller's preview (SetLocationPicker) after close — without this
     * the preview's container stays empty after "Pick on map" (blank).
     */
    function inlineMapModal(mapModal, container) {
      if (!mapModal || !container) return;
      container.appendChild(mapModal);
      mapModal.style.position = 'relative';
      mapModal.style.inset = 'auto';
      mapModal.style.zIndex = 'auto';
      mapModal.style.background = 'transparent';
      mapModal.style.backdropFilter = 'none';
      mapModal.style.webkitBackdropFilter = 'none';
      mapModal.style.padding = '0';
      mapModal.style.display = 'flex';
      mapModal.style.alignItems = 'stretch';
      mapModal.style.justifyContent = 'stretch';
      var mapPanel = mapModal.querySelector('.map-panel');
      if (mapPanel) {
        mapPanel.style.maxWidth = 'none';
        mapPanel.style.width = '100%';
        mapPanel.style.height = '100%';
        mapPanel.style.maxHeight = 'none';
        mapPanel.style.borderRadius = '0';
      }
      mapModal.classList.remove('hidden');
    }

    function rescueMapModal(container) {
      if (!container) return;
      var mapModal = document.getElementById('map-view-modal');
      if (mapModal && container.contains(mapModal)) {
        document.body.appendChild(mapModal);
        mapModal.classList.add('hidden');
        resetModalToFullscreen(mapModal);
      }
    }

    /**
     * Numbered waypoint marker (shared by MapPanel + SavedRoutesPanel).
     * Stores the color on marker._wpColor for applyMarkerColors().
     */
    function makeWaypointMarker(L, lat, lon, num, color) {
      var marker = L.marker([lat, lon], {
        icon: L.divIcon({
          html: '<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-weight:900;font-size:10px;font-family:Outfit,sans-serif;color:#0b0f19;">' + num + '</span>',
          className: 'mp-wp-map-marker',
          iconSize: [24, 24], iconAnchor: [12, 12]
        })
      });
      marker._wpColor = color || '#3b82f6';
      marker.bindTooltip(String(num), { permanent: true, direction: 'right', offset: [4, 0], className: 'mp-wp-map-label' });
      return marker;
    }

    /**
     * Apply --mp-wp-color CSS custom properties to a marker group's icons
     * (colors are set via CSS vars so the shared .mp-wp-map-marker badge
     * matches the waypoint list colors). Colors live on each layer's
     * marker._wpColor (set by makeWaypointMarker).
     */
    function applyMarkerColors(group) {
      setTimeout(function () {
        group.eachLayer(function (layer) {
          var el = layer._icon;
          if (el) el.style.setProperty('--mp-wp-color', layer._wpColor || '#3b82f6');
        });
      }, 10);
    }

    // ─── Shared route-drawing helpers (MapPanel · SavedRoutesPanel preview) ──
    // The route polyline + numbered step markers used to live only inside
    // MapPanel._drawRoutePolyline. Extracted so the SavedRoutesPanel preview
    // renders the exact same visuals (saved routes persist routeFeature, so
    // the preview can draw the real ORS geometry + steps too).

    /**
     * Convert a GeoJSON LineString coordinates array ([lon, lat] pairs) into
     * Leaflet latlngs ([[lat, lon], ...]).
     */
    function routeCoordsToLatLngs(routeCoords) {
      var latlngs = [];
      if (!routeCoords) return latlngs;
      for (var i = 0; i < routeCoords.length; i++) {
        var c = routeCoords[i];
        if (c && typeof c[0] === 'number' && typeof c[1] === 'number') {
          latlngs.push([c[1], c[0]]);
        }
      }
      return latlngs;
    }

    /**
     * Create the shared cyan route polyline layer.
     * opts: { color, weight, opacity }
     * Returns an L.Polyline (NOT added — caller adds/stores it) or null when
     * fewer than 2 valid points.
     */
    function createRoutePolyline(latlngs, opts) {
      var L = window.L;
      if (!L || !latlngs || latlngs.length < 2) return null;
      return L.polyline(latlngs, {
        color: (opts && opts.color) || '#06b6d4',
        weight: (opts && opts.weight) || 5,
        opacity: (opts && opts.opacity) != null ? opts.opacity : 0.85,
        lineCap: 'round', lineJoin: 'round'
      });
    }

    /**
     * Flatten ORS route segments into one ordered list of steps.
     * feature: { properties: { segments: [{ steps: [...] }] } }
     */
    function flattenRouteSteps(feature) {
      var allSteps = [];
      if (!feature || !feature.properties || !feature.properties.segments) return allSteps;
      var segments = feature.properties.segments;
      for (var s = 0; s < segments.length; s++) {
        var seg = segments[s];
        if (seg.steps && seg.steps.length) {
          for (var st = 0; st < seg.steps.length; st++) allSteps.push(seg.steps[st]);
        }
      }
      return allSteps;
    }

    /**
     * Build numbered step markers on the route (shared by MapPanel + preview).
     * routeCoords: GeoJSON [lon, lat] coordinate pairs (step positions are
     *   taken from the midpoint of each step's way_points index range).
     * steps: flattened ORS steps (see flattenRouteSteps).
     * opts: { maxMarkers, color }
     * Returns an L.LayerGroup (NOT added) or null when nothing to draw.
     */
    function buildStepMarkers(routeCoords, steps, opts) {
      var L = window.L;
      if (!L || !routeCoords || !routeCoords.length) return null;
      var maxMarkers = Math.min((steps || []).length, (opts && opts.maxMarkers) || 8);
      if (maxMarkers <= 0) return null;
      var color = (opts && opts.color) || '#06b6d4';
      var STEP_NUMS = ['①','②','③','④','⑤','⑥','⑦','⑧'];
      var group = L.layerGroup();
      for (var m = 0; m < maxMarkers; m++) {
        var step = steps[m];
        var wp = step && step.way_points;
        if (!wp || wp.length < 2) continue;
        var midIdx = Math.floor((wp[0] + wp[1]) / 2);
        if (midIdx < 0 || midIdx >= routeCoords.length) continue;
        var mLon = routeCoords[midIdx][0];
        var mLat = routeCoords[midIdx][1];
        var mkr = L.circleMarker([mLat, mLon], {
          radius: 11, fillColor: color, fillOpacity: 0.85,
          color: 'rgba(0,0,0,0.25)', weight: 1, opacity: 1,
          className: 'mp-step-map-marker'
        });
        mkr.bindTooltip(STEP_NUMS[m] || String(m + 1), {
          permanent: true, direction: 'center',
          className: 'mp-step-map-label'
        });
        group.addLayer(mkr);
      }
      return group;
    }

    // ─── Shared GPX export helpers (MapPanel · SavedRoutesPanel · MapView.html) ─
    // Replaces 3 near-identical GPX builders (one in each consumer) with a
    // single source of truth. MapView.html previously branded its export as
    // "Trailflow" — unified to the app's "UL Trip Planner" creator.

    /** Minimal XML-escaping for GPX names. */
    function _xmlEsc(s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    /**
     * Build a GPX 1.1 document string from waypoints.
     * opts: { name: string, waypoints: [{lat, lon, name?}] }
     * Returns the GPX XML string, or null when waypoints is empty.
     */
    function buildGpx(opts) {
      var name = (opts && opts.name) || 'UL Trip Planner Route';
      var wps = (opts && opts.waypoints) || [];
      if (!wps.length) return null;
      var gpx = '<?xml version="1.0" encoding="UTF-8"?>\n'
        + '<gpx version="1.1" creator="UL Trip Planner" xmlns="http://www.topografix.com/GPX/1/1">\n'
        + '  <trk>\n    <name>' + _xmlEsc(name) + '</name>\n    <trkseg>\n';
      for (var i = 0; i < wps.length; i++) {
        var wp = wps[i];
        if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
        gpx += '      <trkpt lat="' + wp.lat.toFixed(6) + '" lon="' + wp.lon.toFixed(6) + '">\n'
          + '        <name>' + _xmlEsc(wp.name || ('WP' + (i + 1))) + '</name>\n'
          + '      </trkpt>\n';
      }
      gpx += '    </trkseg>\n  </trk>\n</gpx>';
      return gpx;
    }

    /**
     * Trigger a browser download of a string as a file (blob → anchor → click).
     * opts: { filename, text, mime } — mime defaults to 'application/gpx+xml'.
     */
    function downloadTextFile(opts) {
      var filename = (opts && opts.filename) || 'ul-trip-route.gpx';
      var text = opts && opts.text;
      // buildGpx can return null on empty waypoints — skip the download entirely
      // instead of producing an empty or "null" blob.
      if (text == null) return;
      var mime = (opts && opts.mime) || 'application/gpx+xml';
      var blob = new Blob([text], { type: mime });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
    }

    // ─── Public API ───────────────────────────────────────────────────────
    window.mapLeaflet = {
      ensureLeaflet: ensureLeaflet,
      createBaseLayer: createBaseLayer,
      switchBaseLayer: switchBaseLayer,
      renderOverpassIntoLayer: renderOverpassIntoLayer,
      setActiveTileButton: setActiveTileButton,
      getConfig: getConfig,
      readHomeLocation: readHomeLocation,
      openReadOnlyLocationsMap: openReadOnlyLocationsMap,
      bootInlineMap: bootInlineMap,
      makeWaypointMarker: makeWaypointMarker,
      applyMarkerColors: applyMarkerColors,
      resetModalToFullscreen: resetModalToFullscreen,
      inlineMapModal: inlineMapModal,
      rescueMapModal: rescueMapModal,
      routeCoordsToLatLngs: routeCoordsToLatLngs,
      createRoutePolyline: createRoutePolyline,
      flattenRouteSteps: flattenRouteSteps,
      buildStepMarkers: buildStepMarkers,
      buildGpx: buildGpx,
      downloadTextFile: downloadTextFile,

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
