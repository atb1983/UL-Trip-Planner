/**
 * mapLeaflet.js — the shared map CORE (P7.5 PR-N extraction of MapView.html).
 * ========================================================================
 *
 * P7 phase: extracted the Leaflet-specific functions (CDN lazy-loading, tile
 * layer management, shared panel/inline-map helpers) from the 1591-line
 * MapView.html IIFE into this module.
 *
 * God-file split (ai-validate MAX_FILE_LENGTH): the ORIGINAL 2,454-line file
 * was split by seam. This file now owns only the map CORE — Leaflet
 * lazy-loading, the base tile layer, the singleton inline-map boot/modal, the
 * waypoint markers and the deep map entrypoint (openMap/registerMapOpener).
 * The self-contained seams moved to real ESM modules under
 * js/components/map-leaflet/ (routes · tile-cache · overlays · exporters ·
 * preview), imported by index.mjs from the shell's module block. They EXTEND
 * `window.mapLeaflet` in place, so the public contract below is unchanged:
 * the same members, the same behaviour, now delivered by two load steps (this
 * classic include first, the module block second).
 *
 * Conventions (per AGENTS.md + P7.1 gearValidator.js pattern):
 *   - Self-contained IIFE that attaches to `window.mapLeaflet`
 *   - Included via GAS `<?!= include('src/components/mapLeaflet.js'); ?>`
 *     in index-shell.html BEFORE MapView.html and BEFORE the module block
 *   - Idempotent: safe to include multiple times (guard checks `window.mapLeaflet`)
 *   - NO import/export (GAS include-pipeline) — the seams are the ESM side
 *
 * Public API — CORE (defined here):
 *   window.mapLeaflet.ensureLeaflet()        → Promise<L>
 *   window.mapLeaflet.createBaseLayer(L, id) → L.TileLayer
 *   window.mapLeaflet.switchBaseLayer(id)    → void
 *   window.mapLeaflet.setActiveTileButton(tileId) → void
 *   window.mapLeaflet.readHomeLocation(props) → {lat,lon,name} (shared home resolver)
 *   window.mapLeaflet.bootInlineMap(opts)    → Promise|null (shared inline-map boot)
 *   window.mapLeaflet.makeWaypointMarker(L, lat, lon, num, color) → L.Marker
 *   window.mapLeaflet.waypointTooltipHtml(values) → string
 *   window.mapLeaflet.expandIconSvg()        → string
 *   window.mapLeaflet.applyMarkerColors(group) → void
 *   window.mapLeaflet.rescueMapModal(container) → void (relocate modal to body)
 *   window.mapLeaflet.resetModalToFullscreen(modal) → void
 *   window.mapLeaflet.inlineMapModal()       → HTMLElement|null
 *   window.mapLeaflet.openMap(...)           → deep map entrypoint (MapView registers)
 *   window.mapLeaflet.registerMapOpener(fn)  → void
 *   window.mapLeaflet.leafletPromise         → Promise|null (shared state)
 *   window.mapLeaflet.mapInstance            → L.Map|null (get/set)
 *   window.mapLeaflet.getConfig()            → object (config accessor)
 *
 * Public API — EXTRACTED SEAMS (added by the ESM modules, unchanged):
 *   preview.mjs     mapPreviewHtml · bootMapPreview · expandMapPreview ·
 *                   collapseMapPreview · renderMiniRouteMap ·
 *                   destroyMiniRouteMap · renderLocationPreview ·
 *                   destroyLocationPreview · MAP_PREVIEW_HOST_ID/CLASS
 *   routes.mjs      routeCoordsToLatLngs · createRoutePolyline ·
 *                   flattenRouteSteps · buildStepMarkers
 *   tile-cache.mjs  activeTileId · tileOptions · routeBbox · bboxForPoints ·
 *                   tilesForBbox · countTilesForBbox · checkCacheCoverage ·
 *                   warmTilesForBbox · warmRouteTiles · isRouteCached ·
 *                   deleteTilesForBbox · clearRouteCache ·
 *                   autoCacheViewport (background viewport warm)
 *                   (tileOptions() is the configured basemap list every tile
 *                    picker renders from — MAP_CONFIG.tiles, in config order)
 *   overlays.mjs    toggleOmRainLayer · omRainLayerState · omRainUrl ·
 *                   toggleRainViewerLayer · rainViewerLayerState ·
 *                   renderGpsTrail · clearGpsTrail · renderSightLines ·
 *                   clearSightLines · clearRouteOverlays
 *   exporters.mjs   buildGpx · downloadTextFile · renderPdfMapImage
 *
 * Tests: src/components/mapLeaflet.tests.js (loads this core + the seam
 * modules through the shared test stack helper).
 */

if (typeof window !== 'undefined' && !window.mapLeaflet) {
  (function () {
    'use strict';

    // ─── Internal state ───────────────────────────────────────────────────
    var leafletPromise = null;
    var mapInstance = null;
    // PR-A7: MapView.html registers its DOM implementation here; callers go
    // through mapLeaflet.openMap so the module (not a window.* global) owns
    // the map lifecycle entrypoint.
    var _mapOpener = null;
    // Cold-start self-heal: the built app strips MapView.html from index.html
    // (server/build-legacy-pipeline.js) and serves it as the lazy
    // 'map-view' fragment, so the opener only registers after
    // FragmentLoader.mount('map-view', …) executes its IIFE. A bootInlineMap
    // call before that would bail and leave the inline map empty. The first
    // miss kicks the fragment load and re-boots with the SAME opts once the
    // opener lands — the caller keeps its unset guard and retry contract
    // intact (bootInlineMap still returns null on the miss).
    var _inlineBootKickPending = false;
    var _inlineBootKickOpts = null;
    var _inlineBootGeneration = 0;
    var _inlineBootState = 'idle';
    var _inlineBootListeners = [];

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

    // ─── Leaflet lazy-loader (vendored, offline-map proposal §0.1) ───────
    // Leaflet 1.9.4 is vendored at src/vendor/leaflet/ → public/vendor/leaflet/
    // (BSD-2-Clause; built by the static-files plugin). Loading it same-origin
    // (instead of unpkg) means the service worker's static cache covers it
    // offline and there is no CDN supply-chain surface (AGENTS §3.6).
    var LEAFLET_CSS_HREF = '/vendor/leaflet/leaflet.css';

    // Leaflet 1.9.4's Icon.Default._detectIconPath() first tries a
    // .leaflet-default-icon-path div's background-image (only works once
    // leaflet.css is applied); when that fails it falls back to the CSS
    // <link> href and strips 'leaflet.css' AND the trailing '/', producing
    // a base like '.../dist' with no 'images/' segment — so the default
    // marker icons 404 as '.../distmarker-shadow.png'. The broken base is
    // cached on IconDefault.imagePath after the FIRST default-icon marker,
    // so it sticks even once the CSS has loaded. Pin the canonical
    // dist/images/ path explicitly (the documented imagePath override)
    // whenever Leaflet becomes available.
    function _pinDefaultIconPath(L) {
      try {
        if (L && L.Icon && L.Icon.Default && typeof L.Icon.Default === 'object') {
          L.Icon.Default.imagePath = LEAFLET_CSS_HREF.substring(0, LEAFLET_CSS_HREF.length - 'leaflet.css'.length) + 'images/';
        }
      } catch (_) { /* best-effort */ }
    }

    function ensureLeaflet() {
      if (window.L && window.L.map) {
        _pinDefaultIconPath(window.L);
        return Promise.resolve(window.L);
      }
      if (leafletPromise) return leafletPromise;
      leafletPromise = new Promise(function (resolve, reject) {

        var css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = LEAFLET_CSS_HREF;
        document.head.appendChild(css);

        var script = document.createElement('script');
        script.src = '/vendor/leaflet/leaflet.js';
        script.onload = function () {
          if (!window.L || !window.L.map) { reject(new Error('Leaflet script loaded but window.L is not defined.')); return; }
          _pinDefaultIconPath(window.L);
          resolve(window.L);
        };
        script.onerror = function () { reject(new Error('Failed to load Leaflet from local vendor.')); };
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
      // The BASEMAP is the one layer that must follow a drag live
      // (`updateWhenIdle: false` loads during the pan instead of after it), and
      // `updateWhenZooming: false` keeps the whole animation from spawning a
      // tile wave per frame — the settled view fetches once.
      //
      // keepBuffer stays at 3: one ring past the viewport is what covers a pan
      // that ends a fraction short of the grid. A 4th ring was measured at
      // ~35% more held tiles (16×13 vs 14×11 on a laptop viewport) for a ring
      // the viewport almost never reveals; the viewport auto-cache (see
      // tile-cache.mjs `autoCacheViewport`) is the cheaper way to make the
      // NEXT pan instant, because it stores tiles instead of holding them.
      return L.tileLayer(tile.url, {
        maxZoom: tile.maxZoom || 19,
        attribution: tile.attribution || '',
        keepBuffer: 3,
        updateWhenIdle: false,
        updateWhenZooming: false
      });
    }

    // ─── Keeping the grid in step with its box ──────────────────────────
    //
    // Leaflet measures its container ONCE, when the map is created, and asks for
    // the tiles that fit THAT box. Every map here lives in a card that can grow
    // afterwards — the inspector widens, a widget expands, a panel slides in, the
    // window is resized — and the box then has a strip Leaflet never planned for.
    // No tile is requested for it, so the map's own background shows through as a
    // black band under an otherwise rendered picture (user report: "sometimes the
    // map shows it with a black part"). The panels that mount a map call
    // invalidateSize() once after layout, which covers the first paint and nothing
    // after it; this watches the host for the life of the map instead.
    var _mapResizeObservers = (typeof WeakMap === 'function') ? new WeakMap() : null;
    function watchResize(map, host) {
      if (!map || !host || typeof ResizeObserver !== 'function' || !_mapResizeObservers) return false;
      if (_mapResizeObservers.has(map)) return true;
      var pending = 0;
      var reflow = (typeof window !== 'undefined' && window.requestAnimationFrame) || setTimeout;
      var ro = new ResizeObserver(function () {
        if (pending) return;
        pending = reflow(function () {
          pending = 0;
          // `pan: false`: the box changed size, not the place. A pan would slide
          // the view under the marker the card is captioned with.
          try { map.invalidateSize({ pan: false }); } catch (_) { /* map removed */ }
        });
      });
      try { ro.observe(host); } catch (_) { return false; }
      _mapResizeObservers.set(map, ro);
      try { map.once('unload', function () { try { ro.disconnect(); } catch (_) {} }); } catch (_) {}
      return true;
    }

    // Raise a map layer above the others, whatever kind of object it is.

    //

    // Leaflet splits this API: `bringToFront` is on L.Path (and on FeatureGroup),

    // NOT on a plain `L.layerGroup()`. The route polyline is a Path; the step and

    // distance markers are layer groups built by `buildStepMarkers` and by the

    // panel's own group. So "bring the group's children forward" is the only

    // spelling that works for all three, and it is a no-op for a child that has

    // nothing to raise (a tooltip-only layer, say).

    function _mpBringToFrontSafe(layer) {

      if (!layer) return;

      if (typeof layer.bringToFront === 'function') {

        try { layer.bringToFront(); return; } catch (_) { /* fall through to the group walk */ }

      }

      if (typeof layer.eachLayer === 'function') {

        try {

          layer.eachLayer(function (child) {

            if (child && typeof child.bringToFront === 'function') {

              try { child.bringToFront(); } catch (_) { /* one child must not stop the rest */ }

            }

          });

        } catch (_) { /* a group that cannot be walked is left as it is */ }

      }

    }


    function switchBaseLayer(tileId) {
      // P7.5: read state from the shared window.mapLeaflet object so
      // MapView.html's IIFE can update it after ensureMap runs.
      var mi = window.mapLeaflet.mapInstance;
      if (!mi || !window.L) return;
      if (mi._baseLayer) mi.removeLayer(mi._baseLayer);
      mi._baseLayer = createBaseLayer(window.L, tileId);
      mi._baseLayer.addTo(mi);
      // Bring route-related layers to front so they aren't hidden by the new base
      // tile. Through `bringToFrontSafe` because the three are NOT the same kind of
      // object: `_mpRoute` is a Polyline (an L.Path, which HAS bringToFront) while
      // `_mpStepMarkers` and `_mpDistMarkers` are `L.layerGroup()`s, which do NOT.
      //
      // Calling it directly threw, and the throw was the whole symptom: switching
      // the basemap is reachable from the tile popover, so `mi._mpStepMarkers.bringToFront
      // is not a function` fired on every base-layer switch that had route steps
      // drawn, and — because it threw inside the popover's click handler — aborted
      // the rest of the switch. The dist group is the same shape and would have
      // thrown on the next line.
      if (mi._mpRoute && mi.hasLayer(mi._mpRoute)) _mpBringToFrontSafe(mi._mpRoute);
      if (mi._mpStepMarkers && mi.hasLayer(mi._mpStepMarkers)) _mpBringToFrontSafe(mi._mpStepMarkers);
      if (mi._mpDistMarkers && mi.hasLayer(mi._mpDistMarkers)) _mpBringToFrontSafe(mi._mpDistMarkers);
      // A new basemap means a new tile population for the SAME view. Ask the
      // viewport auto-cache to warm it (idempotent: it binds once per map and
      // then warms the current view). Guarded — a missing/stub seam must never
      // break a layer switch.
      try {
        var autoCache = window.mapLeaflet && window.mapLeaflet.autoCacheViewport;
        if (typeof autoCache === 'function') {
          var autoHandle = autoCache(mi);
          if (autoHandle && typeof autoHandle.warmNow === 'function') autoHandle.warmNow(250);
        }
      } catch (_) { /* best-effort accelerator */ }
    }

    // ─── Shared panel helpers (MapPanel · SavedRoutesPanel) ───────────────
    // These used to be duplicated inline in MapPanel.mjs + SavedRoutesPanel.mjs
    // (and in MapView.html's IIFE). Single source of truth so the map features
    // don't drift apart.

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
    * stack rather than the legacy map modal, so the MapPanel can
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
      // PASS THE RECORD THROUGH — override only what this seam owns (the
      // numeric coordinates, a display name, a default role). It used to
      // rebuild each point as exactly `{lat, lon, name, type}`, which silently
      // DROPPED the POI identity the MapPanel's own viewer branch goes to
      // lengths to preserve (`_seedWaypoint`): a tagged place arrives as
      // `pointType` / `customPointType` / the legacy `routing:false` mark, and
      // without them `_isRoutingWaypoint` files it as a routing STOP — so the
      // viewer's POI tab stayed empty (`_renderReadOnlyPois` lists only
      // non-routing points) and its pin was an anonymous numbered stop instead
      // of the 💧/🛖 the user tagged (user report: "Map view - view only, on
      // the POI tab or mapview the pois are not shown"). Notes and elevation
      // rode the same way — Favourites/Discovery and the Active Trip panel's
      // own fallback all open through here.
      var point = {};
      for (var key in raw) {
        if (Object.prototype.hasOwnProperty.call(raw, key)) point[key] = raw[key];
      }
      point.lat = lat;
      point.lon = lon;
      if (!point.name) point.name = 'Location ' + (normalized.length + 1);
      if (!point.type) point.type = 'waypt';
      normalized.push(point);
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
    // `fullscreen` is a SHELL mount option, not a panel prop: a caller that
    // wants the reader in the full panel (the Active Trip card's "Open full
    // map") passes it, and it must not ride along inside props.
    var wantsFullscreen = props.fullscreen === true;
    if ('fullscreen' in props) delete props.fullscreen;
    var mountOpts = { push: options.push !== false };
    if (wantsFullscreen) mountOpts.fullscreen = true;
    try {
      if (typeof window !== 'undefined' && window.globalRightInspector
          && typeof window.globalRightInspector.mountPanel === 'function') {
        return window.globalRightInspector.mountPanel('map', props, mountOpts) !== false;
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
     * Boot the singleton inline Leaflet map (mapLeaflet.openMap →
     * #map-inline-container). Callers keep their own re-init guard + timer
     * and wrap this call in setTimeout(…, 50) — the shared part is the
     * container check, the openMap call, and the promise handling.
     *
     * opts: { home: {lat,lon,name}, onReady: fn }
     * Returns the openMap promise (truthy) when the boot fired, or null when
     * the inline container isn't in the DOM yet — in that case the caller
     * must leave its guard unset so it can retry on the next render.
     */
    // Kick the lazy 'map-view' fragment load once (built app serves
    // MapView.html as fragments/map-view.html) and re-boot with the same
    // opts once its IIFE registers the opener. Idempotent + in-flight-safe:
    // FragmentLoader.mount is itself deduped, and the _pending flag stops us
    // stacking re-boots across concurrent callers (MapPanel, SavedRoutes,
    // SetLocationPicker can all miss the same cold start).
    function _kickInlineMapFragment(opts) {
      if (_inlineBootKickPending) {
        // A kick is already in flight — remember the LATEST opts so the
        // re-boot targets the most recent caller (e.g. the user navigated
        // to a different inline map while the fragment was loading).
        _inlineBootKickOpts = opts || null;
        return;
      }
      _inlineBootKickPending = true;
      _inlineBootKickOpts = opts || null;
      var kick = function () {
        try {
          var fl = window && window.FragmentLoader;
          if (!fl || typeof fl.mount !== 'function') {
            // No FragmentLoader (partial shell / tests) — nothing to kick;
            // leave the pending flag clear so a later bootInlineMap can try
            // again on its own (the old behaviour: bail + caller retries).
            _inlineBootKickPending = false;
            _inlineBootKickOpts = null;
            return;
          }
          fl.mount('map-view', 'map-view-mount').then(function () {
            _inlineBootKickPending = false;
            var pendingOpts = _inlineBootKickOpts;
            _inlineBootKickOpts = null;
            if (typeof _mapOpener === 'function' && pendingOpts) {
              bootInlineMap(pendingOpts);
            }
          }).catch(function (err) {
            _inlineBootKickPending = false;
            _inlineBootKickOpts = null;
            console.warn('[mapLeaflet] map-view fragment mount failed:', err && err.message ? err.message : err);
          });
        } catch (err) {
          _inlineBootKickPending = false;
          _inlineBootKickOpts = null;
          console.warn('[mapLeaflet] map-view fragment kick failed:', err && err.message ? err.message : err);
        }
      };
      // Defer so the caller's own guard/retry bookkeeping settles first and
      // the fragment fetch doesn't race the return path.
      setTimeout(kick, 0);
    }

    // Blank-map prevention (user request: editing a saved route sometimes
    // opens the map black): the fullscreen sheet can still be animating when
    // the map boots, so the timed invalidateSize retries may all fire while
    // the container is 0-sized. A ResizeObserver invalidates deterministically
    // on every real container size change (animation steps + final size),
    // whatever the animation duration. Guarded — existing timed retries still
    // cover environments without ResizeObserver.
    function _wireInlineResizeInvalidate(container) {
      try {
        if (!container || typeof window === 'undefined' || typeof window.ResizeObserver !== 'function') return;
        if (container._tdResizeInvalidateWired) return;
        container._tdResizeInvalidateWired = true;
        var ro = new window.ResizeObserver(function () {
          try {
            if (window.mapLeaflet && window.mapLeaflet.mapInstance &&
                typeof window.mapLeaflet.mapInstance.invalidateSize === 'function') {
              window.mapLeaflet.mapInstance.invalidateSize();
            }
          } catch (_) {}
        });
        ro.observe(container);
      } catch (_) { /* ResizeObserver unavailable — timed retries still cover it */ }
    }

    function _emitInlineBootState(state, detail) {
      _inlineBootState = state;
      for (var i = 0; i < _inlineBootListeners.length; i++) {
        try { _inlineBootListeners[i]({ state: state, detail: detail || null }); } catch (_) {}
      }
    }

    function onInlineBootState(fn) {
      if (typeof fn !== 'function') return function () {};
      _inlineBootListeners.push(fn);
      return function () {
        var idx = _inlineBootListeners.indexOf(fn);
        if (idx >= 0) _inlineBootListeners.splice(idx, 1);
      };
    }

    function getInlineBootState() { return _inlineBootState; }

    function bootInlineMap(opts) {
      var home = (opts && opts.home) || readHomeLocation();
      var bootGeneration = ++_inlineBootGeneration;
      _emitInlineBootState('waiting', { generation: bootGeneration });
      if (opts && typeof opts.onState === 'function') { try { opts.onState('waiting'); } catch (_) {} }
      var onReady = (opts && opts.onReady) || function () {};
      // Explicit container wins (SetLocationPicker passes its own preview
      // container): the page can hold several #map-inline-container ids at
      // once, and getElementById alone can't tell the picker's preview from
      // a hidden MapPanel/SavedRoutes step container. Without this the
      // preview could boot into the WRONG container and strand the modal
      // there with stale inline styles.
      var preferredContainer = (opts && opts.container) || null;
      var requestedContainer = preferredContainer;
      var requestedContainerId = opts && opts.containerId ? String(opts.containerId) : null;
      // PR-A7: guard on the REGISTERED opener, not openMap itself (a hoisted
      // function declaration is always present). Without this, a boot before
      // MapView.html registered its opener would report success and fire
      // onReady with no map — the old window-global guard bailed cleanly.
      if (typeof window === 'undefined' || typeof _mapOpener !== 'function') {
        _emitInlineBootState('loading', { generation: bootGeneration });
        if (opts && typeof opts.onState === 'function') { try { opts.onState('loading'); } catch (_) {} }
        // Cold-start: the lazy map-view fragment hasn't registered its opener
        // yet (built app strips MapView.html into fragments/map-view.html).
        // Kick the fragment load once and re-boot when it lands, so the
        // inline map appears without the user retrying. Still return null
        // here — the caller keeps its guard unset and may retry on its own;
        // whichever re-boot runs first wins.
        _kickInlineMapFragment(opts);
        return null;
      }
      var inlineContainer = preferredContainer
        || (requestedContainerId ? document.getElementById(requestedContainerId) : null)
        || document.getElementById('map-inline-container');
      // A caller-provided container is authoritative. Never silently fall
      // back to another same-id container after a panel transition.
      if (requestedContainer && !inlineContainer) return null;
      if (requestedContainerId && !inlineContainer) return null;
      if (!inlineContainer || (typeof document !== 'undefined' && document.body && !document.body.contains(inlineContainer))) {
        _emitInlineBootState('waiting', { generation: bootGeneration });
        if (opts && typeof opts.onState === 'function') { try { opts.onState('waiting'); } catch (_) {} }
        // Caller-gone guard: the panel that requested this boot may have been
        // unmounted/closed while the chain was in flight (open map → close
        // panel within the retry window, or the cold-start fragment re-boot
        // landing after the panel is gone). The panels already clear their own
        // timers on unmount, but THIS internal retry chain is the only thing
        // left probing — stop silently instead of warning about a map nobody
        // wants anymore. (Warn only when the caller still wants the boot.)
        if (opts && typeof opts.cancelCheck === 'function' && opts.cancelCheck()) {
          return null;
        }
        // Transient miss: the panel mounts its inline container right around
        // this boot tick (slot attach / sheet reveal racing the caller's timer).
        // Callers treat a null boot as "retry on next render", which may never
        // come — so self-heal with a bounded retry before bailing. The noisy
        // console.warn is only emitted after the retry budget is exhausted.
        var _bootTries = (opts && typeof opts._bootTry === 'number') ? opts._bootTry : 0;
        if (_bootTries < 20) {
          var _retryOpts = Object.assign({}, opts, { _bootTry: _bootTries + 1 });
          setTimeout(function () { bootInlineMap(_retryOpts); }, 100);
          return null;
        }
        if (opts && typeof opts.cancelCheck === 'function' && opts.cancelCheck()) {
          return null;
        }
        _emitInlineBootState('error', { generation: bootGeneration, code: 'CONTAINER_MISSING' });
        if (opts && typeof opts.onState === 'function') { try { opts.onState('error'); } catch (_) {} }
        console.warn('[mapLeaflet] bootInlineMap bailed — #map-inline-container not in the DOM');
        return null;
      }
      // Deterministic blank-map fix — invalidate whenever the container's
      // size actually changes (sheet reveal animation, panel resize, etc.).
      _wireInlineResizeInvalidate(inlineContainer);
      try {
        // Guard against an opener resolving after navigation replaced the
        // caller's DOM. A stale singleton must never mount into a different
        // panel/container.
        if (typeof document !== 'undefined' && document.body && !document.body.contains(inlineContainer)) return null;
        // PR-A7: boot through the deep interface (mapLeaflet.openMap) — the
        // singleton map lifecycle no longer depends on the window global.
        // Object form with an explicit container when the caller knows its
        // own; legacy 3-arg form otherwise (MapPanel / SavedRoutesPanel).
        // Skip the mode-renderer's home pin when the caller draws its own
        // waypoints/route in onReady (MapPanel, SavedRoutesPanel): the single
        // marker would otherwise stay on the map next to the drawn route — a
        // stray orange pin at home. SetLocationPicker (which HAS no own pin)
        // does not set the flag and keeps the marker as its target pin.
        var _bootOpen = { mode: 'single', lat: home.lat, lon: home.lon, name: home.name, container: preferredContainer };
        if (opts && opts.skipSingleMarker) _bootOpen.skipSingleMarker = true;
        // Always use the object form so skipSingleMarker (and any future boot
        // opts) thread through to the opener on every path — the legacy 3-arg
        // call dropped the flag and re-introduced the stray home pin.
        var p = openMap(_bootOpen);
        _emitInlineBootState('loading', { generation: bootGeneration });
        if (opts && typeof opts.onState === 'function') { try { opts.onState('loading'); } catch (_) {} }
        // Re-measure the map immediately before each consumer's draw/fit so a
        // fitBounds always sees the container's CURRENT size — the singleton
        // modal is rescued and re-mounted across renders/sheet toggles, which
        // leaves Leaflet's internal size stale. A fit computed against a stale
        // size lands at the wrong zoom (world view / not centered on the
        // waypoints) and never re-corrects, because invalidateSize re-renders
        // tiles but does not re-fit. Central fix: every bootInlineMap consumer
        // (SavedRoutesPanel preview, MapPanel edit, SetLocation preview…)
        // now fits the real sized container.
        function _mapReadyForConsumer() {
          var _mi = window.mapLeaflet && window.mapLeaflet.mapInstance;
          if (_mi && typeof _mi.invalidateSize === 'function') { try { _mi.invalidateSize(); } catch (_) {} }
          onReady();
        }
        if (p && typeof p.then === 'function') {
          p.then(function () {
            _emitInlineBootState('ready', { generation: bootGeneration });
            if (opts && typeof opts.onState === 'function') { try { opts.onState('ready'); } catch (_) {} }
            _mapReadyForConsumer();
          }).catch(function (err) {
            _emitInlineBootState('error', { generation: bootGeneration, code: 'OPEN_FAILED' });
            if (opts && typeof opts.onState === 'function') { try { opts.onState('error'); } catch (_) {} }
            console.warn('[mapLeaflet] bootInlineMap open rejected:', err && err.message ? err.message : err);
          });
        } else {
          _emitInlineBootState('ready', { generation: bootGeneration });
          if (opts && typeof opts.onState === 'function') { try { opts.onState('ready'); } catch (_) {} }
          _mapReadyForConsumer();
        }
        return p || true;
      } catch (err) {
        _emitInlineBootState('error', { generation: bootGeneration, code: 'OPEN_THROWN' });
        if (opts && typeof opts.onState === 'function') { try { opts.onState('error'); } catch (_) {} }
        console.warn('[mapLeaflet] bootInlineMap threw:', err && err.message ? err.message : err);
        return null;
      }
    }

    /**
     * Rescue the singleton #map-view-modal (Leaflet modal) back to <body>
     * when it currently lives inside `container`. Panels MUST call this
     * before clearing their slot's innerHTML (render/unmount), otherwise the
     * modal — which the map opener moved into the panel's inline container —
     * is destroyed with the slot and the next map open finds null → blank
     * map. Shared by MapPanel + SavedRoutesPanel (was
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
     * and MapView.html's opener.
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
     * the opener). Used when a fullscreen open returns the modal to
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
     * Shared expand / fit-to-route glyph — ONE definition for every surface
     * that renders it (MapView's toolbar fit button, the Saved Routes preview's
     * first-waypoint marker). Consumers pass only the ink/size they need, so
     * the shape can never drift between surfaces.
     * opts: { size?: number (default 16), stroke?: string (default currentColor) }
     */
    var EXPAND_ICON_PATH = 'M16 3h5v5M21 3l-6 6M8 21H3v-5M3 21l6-6';
    function expandIconSvg(opts) {
      opts = opts || {};
      var size = opts.size != null ? opts.size : 16;
      var stroke = opts.stroke || 'currentColor';
      return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '"'
        + ' fill="none" stroke="' + stroke + '" stroke-width="2" stroke-linecap="round"'
        + ' stroke-linejoin="round" aria-hidden="true" focusable="false">'
        + '<path d="' + EXPAND_ICON_PATH + '"/></svg>';
    }

    /**
     * THE START OF A ROUTE, drawn as a pennant on a pole — ONE definition for
     * every surface that marks the route's origin with a glyph (user report
     * 2026-11-28: the saved-route preview's first waypoint wore the expand
     * arrows, which read as "maximise this map", not "this is where the route
     * starts"). Same shape the Map panel draws, so the two surfaces that both
     * show a route start cannot disagree.
     * opts: { size?: number (default 16), stroke?: string (default currentColor) }
     */
    function startIconSvg(opts) {
      opts = opts || {};
      var size = opts.size != null ? opts.size : 16;
      var stroke = opts.stroke || 'currentColor';
      return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '"'
        + ' fill="' + stroke + '" fill-opacity="0.22" stroke="' + stroke + '"'
        + ' stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"'
        + ' aria-hidden="true" focusable="false">'
        + '<path d="M5.5 21V3.5" fill="none"></path>'
        + '<path d="M5.5 4h11l-2.6 3.6L16.5 11h-11z"></path></svg>';
    }

    /**
     * Waypoint label card — ONE definition for every surface that shows a
     * waypoint label (Map panel markers, Saved Routes preview). The numbers are
     * captioned (Distance / Elevation / Coordinates) and grouped in a row grid
     * under the waypoint's own name, so the label reads as a small card rather
     * than one run-on line of "Label: value" pairs (user request: icons +
     * separation + a wider body).
     *
     * The optional footer button opens the surface's own waypoint context menu
     * (the right-click popover). Only surfaces that HAVE one ask for it: the Map
     * panel passes `menu: true`, the read-only Saved Routes preview does not, so
     * its card never offers an action it cannot honour.
     *
     * User input (waypoint names, custom point types) is escaped — this string
     * becomes tooltip markup (AGENTS §3.6).
     *
     * values: { name, type, lat, lon, distanceKm?, elev?, prevElev?, fromHomeKm?,
     *           nameIcon?, typeIcon?, menu? }
     *   distanceKm — leg distance from the PREVIOUS waypoint (omit for start)
     *   fromHomeKm — straight-line distance from the reader's saved home base
     *                (omit when no home is set — the row then simply is not there)
     *   prevElev   — previous waypoint's elevation (omit to hide the delta)
     *   nameIcon   — emoji shown before the name (role icon / point type)
     *   typeIcon   — emoji shown in the type badge
     *   menu       — render the "more options" button (opens the ctx menu)
     */
    function waypointTooltipHtml(values) {
      values = values || {};
      var UH = (typeof window !== 'undefined' && window.RouteUiHelpers) || {};
      function esc(s) {
        if (typeof UH.esc === 'function') return UH.esc(s);
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
          .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      }
      function t(key, fallback) {
        if (typeof UH.t === 'function') return UH.t(key, fallback) || fallback || key;
        return fallback || key;
      }
      function dist(km) {
        if (typeof UH.fmtRouteDist === 'function') return UH.fmtRouteDist(km);
        return km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km';
      }
      // null/'' must not coerce to 0 — Number(null) === 0 would print a bogus
      // 0.00000 for a waypoint that has no coordinates at all.
      function coord(v) {
        if (v == null || v === '') return '--';
        var n = Number(v);
        return isFinite(n) ? n.toFixed(5) : '--';
      }
      // One metric line: icon + caption + value. The caption is the SAME
      // translated string the flat label used, so existing locales keep working.
      function row(icon, label, value, valueClass) {
        return '<div class="mp-wp-tip-row">'
          + '<span class="mp-wp-tip-ico" aria-hidden="true">' + icon + '</span>'
          + '<span class="mp-wp-tip-label">' + esc(label) + '</span>'
          + '<span class="mp-wp-tip-val' + (valueClass ? ' ' + valueClass : '') + '">' + value + '</span>'
          + '</div>';
      }
      function iconHtml(v) {
        if (!v) return '';
        var s = String(v);
        // Allow trusted internal SVG icons; escape anything scriptable.
        if (/<svg[\s>]/i.test(s) && !/\son\w+\s*=|javascript:|<script/i.test(s)) return s;
        return esc(s);
      }
      var html = '<div class="mp-wp-tip">';
      // Head — the waypoint itself (name + its type badge).
      html += '<div class="mp-wp-tip-head">'
        + '<span class="mp-wp-tip-name">'
        + (values.nameIcon ? '<span class="mp-wp-tip-ico" aria-hidden="true">' + iconHtml(values.nameIcon) + '</span>' : '')
        + esc(values.name)
        + '</span>';
      if (values.type) {
        html += '<span class="mp-wp-tip-type">'
          + (values.typeIcon ? '<span aria-hidden="true">' + iconHtml(values.typeIcon) + '</span> ' : '')
          + esc(values.type) + '</span>';
      }
      html += '</div>';
      // Metrics — each on its own line, so a long name never crowds the numbers.
      var rows = '';
      if (typeof values.distanceKm === 'number' && isFinite(values.distanceKm)) {
        rows += row('🛣️', t('panel.map.distance', 'Distance'), '→ ' + esc(dist(values.distanceKm)));
      }
      if (typeof values.elev === 'number' && isFinite(values.elev)) {
        var deltaHtml = '';
        if (typeof values.prevElev === 'number' && isFinite(values.prevElev)) {
          var delta = values.elev - values.prevElev;
          deltaHtml = '<span class="mp-wp-tip-delta ' + (delta >= 0 ? 'is-up' : 'is-down') + '">'
            + (delta >= 0 ? '+' : '') + Math.round(delta) + ' m</span>';
        }
        rows += row('⛰️', t('panel.map.wpTooltipElevation', 'Elevation'), Math.round(values.elev) + ' m' + deltaHtml);
      }
      // How far this point is from the reader's HOME BASE — the question a POI
      // popover raises the moment you look at it (user request). Straight-line
      // distance, not along the route: the card says where the place is, and a
      // route leg does not exist for a POI that is not on this route.
      if (typeof values.fromHomeKm === 'number' && isFinite(values.fromHomeKm)) {
        rows += row('🏠', t('panel.map.fromHomeBase', 'From home base'), esc(dist(values.fromHomeKm)));
      }
      rows += row('🧭', t('panel.map.wpTooltipCoords', 'Coordinates'), esc(coord(values.lat) + ', ' + coord(values.lon)));
      html += '<div class="mp-wp-tip-rows">' + rows + '</div>';
      // Actions — compact inline actions (replaces the old "More options" hop).
      if (values.actions) {
        var aIco = function (paths) {
          return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>';
        };
        html += '<div class="mp-wp-tip-actions">'
          + '<button type="button" class="mp-wp-tip-act" data-mp-wp-tip-action="type" aria-label="' + esc(t('map.ctx.editType', 'Edit type')) + '" title="' + esc(t('map.ctx.editType', 'Edit type')) + '">'
          + aIco('<path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>') + '</button>'
          + '<button type="button" class="mp-wp-tip-act" data-mp-wp-tip-action="copy" aria-label="' + esc(t('map.ctx.copyCoords', 'Copy Coordinates')) + '" title="' + esc(t('map.ctx.copyCoords', 'Copy Coordinates')) + '">'
          + aIco('<rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>') + '</button>'
          + '<button type="button" class="mp-wp-tip-act" data-mp-wp-tip-action="maps" aria-label="' + esc(t('map.ctx.googleMaps', 'See on Google Maps')) + '" title="' + esc(t('map.ctx.googleMaps', 'See on Google Maps')) + '">'
          + aIco('<path d="M18 13v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><path d="M15 3h6v6"></path><path d="M10 14 21 3"></path>') + '</button>'
          + '<button type="button" class="mp-wp-tip-act is-danger" data-mp-wp-tip-action="remove" aria-label="' + esc(values.removeLabel || t('panel.map.removeWaypoint', 'Remove waypoint')) + '" title="' + esc(values.removeLabel || t('panel.map.removeWaypoint', 'Remove waypoint')) + '">'
          + aIco('<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path>') + '</button>'
          + '</div>';
      } else if (values.menu) {
        html += '<div class="mp-wp-tip-foot">'
          + '<button type="button" class="mp-wp-tip-menu" data-mp-wp-tip-action="menu">'
          + esc(t('panel.map.wpTooltipMenu', 'More options'))
          + '</button>'
          + '</div>';
      }
      html += '</div>';
      return html;
    }

    /**
     * Numbered waypoint marker (shared by MapPanel + SavedRoutesPanel).
     * Stores the color on marker._wpColor for applyMarkerColors().
     * `tipTooltip` overrides the tooltip options (e.g. { permanent: false } for
     * a tap/hover-only label). The default stays pinned, so a caller that wants
     * a tap/hover label must opt in with { permanent: false }.
     * `markerOpts.draggable` lets the point be dragged (user request: "allow me
     * to drag positions"). It is OPT-IN because only the surface that owns the
     * record behind the pin may move it — a saved-route preview or a read-only
     * viewer must not offer a drag that cannot be saved. The caller wires
     * `dragend` itself: this module does not know what the point means.
     */
    function makeWaypointMarker(L, lat, lon, num, color, icon, tip, tipTooltip, markerOpts) {
      // When an icon (emoji point-type) is provided, render it in place of the
      // numbered badge while keeping the colored chip look. The tooltip shows
      // the order number (plus an optional type label) for traceability.
      var html = icon
        ? '<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:12px;line-height:1;">' + icon + '</span>'
        : '<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-weight:900;font-size:10px;font-family:Sora,sans-serif;color:#0b0f19;">' + num + '</span>';
      var marker = L.marker([lat, lon], {
        icon: L.divIcon({
          html: html,
          className: 'mp-wp-map-marker mp-wp-map-marker-icon',
          iconSize: [24, 24], iconAnchor: [12, 12]
        }),
        // Leaflet only builds a `dragging` handler when the marker is created
        // with the option, so it has to be decided here, not later.
        draggable: !!(markerOpts && markerOpts.draggable)
      });
      marker._wpColor = color || '#3b82f6';
      // Tooltip only when it ADDS info beyond the badge: the badge already
      // shows the number (or the point-type icon). When an icon replaces the
      // number, the tooltip preserves traceability with the order number; when
      // an explicit tip label is passed it shows that. A plain numbered badge
      // gets NO duplicate numeric tooltip (user report: "marker 2 shows twice
      // — orange badge + black tooltip").
      var tipText = icon ? (tip || String(num)) : (tip || null);
      if (tipText) {
        var tipCfg = Object.assign(
          { permanent: true, direction: 'right', offset: [4, 0], className: 'mp-wp-map-label' },
          tipTooltip || {}
        );
        marker.bindTooltip(tipText, tipCfg);
      }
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



    // ─── PR-A7: deep map interface ───────────────────────────────────────
    // One interface for single point / multi-point / route modes + inline /
    // modal. Callers go through mapLeaflet.openMap(...); MapView.html
    // registers its DOM implementation via registerMapOpener, and
    // window.MapService.open is the named module surface over it. This
    // inverts the old dependency (mapLeaflet → window global) so the module
    // owns the map lifecycle entrypoint (audit PR-A7).
    function normalizeMapOpenArgs(arg1, arg2, arg3) {
      var forceModal = !!(arg1 && typeof arg1 === 'object' && arg1.forceModal);
      var preferredInline = (arg1 && typeof arg1 === 'object' && arg1.container) || null;
      var editable = !!(arg1 && typeof arg1 === 'object' && arg1.editable === true);
      var pick = !!(arg1 && typeof arg1 === 'object' && arg1.pick === true);

      var opts;
      var noArgsFallback = false;
      if (arg1 && typeof arg1 === 'object' && 'mode' in arg1) {
        // Object form: deep copy to allow mutations; forceModal/container
        // are read above and must not ride along as unused keys.
        opts = JSON.parse(JSON.stringify(arg1));
        delete opts.forceModal;
        delete opts.container;
      } else if (arg1 === undefined && arg2 === undefined && arg3 === undefined) {
        // No-args sidebar "Map" click. Probe localStorage.user_location_coords
        // first (authoritative for "user has coords even before Plan Trip
        // submits"), then window.lastApiResult for legacy callers.
        noArgsFallback = true;
        var resolvedFallbackFrom = null;
        try {
          var raw = (typeof localStorage !== 'undefined') ? localStorage.getItem('user_location_coords') : null;
          if (raw && raw !== 'null') {
            var c = (typeof JSON !== 'undefined') ? JSON.parse(raw) : null;
            if (c && typeof c.lat === 'number' && typeof c.lon === 'number' &&
                !isNaN(c.lat) && !isNaN(c.lon) &&
                c.lat >= -90 && c.lat <= 90 && c.lon >= -180 && c.lon <= 180) {
              var rawName = (typeof localStorage !== 'undefined') ? localStorage.getItem('user_location_name') : '';
              var cachedName = (rawName && rawName !== 'null' && rawName !== 'RESOLVING...') ? String(rawName) : '';
              opts = { mode: 'single', lat: c.lat, lon: c.lon, name: cachedName };
              resolvedFallbackFrom = 'localStorage';
            }
          }
        } catch (e) { /* localStorage blocked OR corrupt JSON — fall through */ }
        if (!resolvedFallbackFrom) {
          var lar = window.lastApiResult;
          var fallbackLat = lar ? (lar.lat ?? lar.weather?.lat) : undefined;
          var fallbackLon = lar ? (lar.lon ?? lar.weather?.lon) : undefined;
          var fallbackName = lar ? (lar.cityInput || lar.weather?.location || '') : '';
          if (fallbackLat !== undefined && fallbackLon !== undefined &&
              !isNaN(parseFloat(fallbackLat)) && !isNaN(parseFloat(fallbackLon))) {
            opts = { mode: 'single', lat: parseFloat(fallbackLat), lon: parseFloat(fallbackLon), name: fallbackName };
            resolvedFallbackFrom = 'lastApiResult';
          }
        }
        if (!resolvedFallbackFrom) {
          // No fallback available — undefined coords so the single-mode
          // validation fires its dedicated "no coords" branch below.
          opts = { mode: 'single', lat: undefined, lon: undefined, name: undefined };
        }
      } else {
        opts = { mode: 'single', lat: arg1, lon: arg2, name: arg3 };
      }
      return { opts: opts, noArgsFallback: noArgsFallback, forceModal: forceModal, preferredInline: preferredInline, editable: editable, pick: pick };
    }

    // Per-mode coercion + validation. Mutates opts (coerces coords, filters
    // multi points) and returns { ok:true } or { ok:false, toast, level,
    // warn } — the caller decides how to surface the failure so this stays
    // pure and unit-testable.
    function validateMapOpenOpts(opts, noArgsFallback, pick) {
      if (opts.lat !== undefined && opts.lat !== null) opts.lat = parseFloat(opts.lat);
      if (opts.lon !== undefined && opts.lon !== null) opts.lon = parseFloat(opts.lon);
      if (opts.origin) {
        if (opts.origin.lat !== undefined && opts.origin.lat !== null) opts.origin.lat = parseFloat(opts.origin.lat);
        if (opts.origin.lon !== undefined && opts.origin.lon !== null) opts.origin.lon = parseFloat(opts.origin.lon);
      }
      if (opts.destination) {
        if (opts.destination.lat !== undefined && opts.destination.lat !== null) opts.destination.lat = parseFloat(opts.destination.lat);
        if (opts.destination.lon !== undefined && opts.destination.lon !== null) opts.destination.lon = parseFloat(opts.destination.lon);
      }

      if (opts.mode === 'multi') {
        if (!Array.isArray(opts.points) || opts.points.length === 0) {
          return { ok: false, toast: 'No locations to show on the map.', level: 'error', warn: ['[MapView] multi mode called with no points'] };
        }
        var valid = opts.points.map(function (p) {
          if (!p) return null;
          var latVal = parseFloat(p.lat);
          var lonVal = parseFloat(p.lon);
          return { ...p, lat: latVal, lon: lonVal };
        }).filter(function (p) { return p && !isNaN(p.lat) && !isNaN(p.lon); });
        if (valid.length === 0) {
          return { ok: false, toast: 'No locations with valid coordinates.', level: 'error', warn: null };
        }
        opts.points = valid;
      } else if (opts.mode === 'route') {
        if (!opts.origin || !opts.destination ||
            isNaN(opts.origin.lat) || isNaN(opts.origin.lon) ||
            isNaN(opts.destination.lat) || isNaN(opts.destination.lon)) {
          return { ok: false, toast: 'Both a base and a destination with valid coordinates are needed for a route.', level: 'error', warn: ['[MapView] route mode called with missing/invalid origin or destination'] };
        }
      } else {
        // single (default)
        if (opts.lat === undefined || opts.lat === null || isNaN(opts.lat) ||
            opts.lon === undefined || opts.lon === null || isNaN(opts.lon)) {
          if (noArgsFallback) {
            return { ok: false, toast: 'Map needs a location — paste coordinates or pick a city first.', level: 'info', warn: null };
          }
          if (pick) {
            // Pick mode: coordinates are OPTIONAL — fall through and open
            // the map at the default view (live GPS / tap to drop the pin).
          } else {
            return { ok: false, toast: 'Map needs a location — paste coordinates or pick a city first.', level: 'error', warn: ['[MapView] openMap called with invalid coords:', opts.lat, opts.lon] };
          }
        }
      }
      return { ok: true };
    }

    function registerMapOpener(fn) {
      _mapOpener = (typeof fn === 'function') ? fn : null;
    }

    // Unified entrypoint: permission gate → normalize → validate → dispatch
    // to the registered MapView implementation.
    async function openMap(arg1, arg2, arg3) {
      if (typeof window.globalIsProUser === 'function' && !window.globalIsProUser()) {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('🌍 In-app map is an Advanced feature. Switch in Preferences → Plan.', 'error');
        }
        return undefined;
      }
      var bundle = normalizeMapOpenArgs(arg1, arg2, arg3);
      var v = validateMapOpenOpts(bundle.opts, bundle.noArgsFallback, bundle.pick);
      if (!v.ok) {
        if (v.warn) console.warn.apply(console, v.warn);
        if (v.toast && typeof window.globalShowToast === 'function') {
          window.globalShowToast(v.toast, v.level || 'error');
        }
        return undefined;
      }
      var opener = _mapOpener;
      if (typeof opener !== 'function') {
        console.warn('[mapLeaflet] openMap called before MapView.html registered its opener');
        return undefined;
      }
      return opener(bundle);
    }






    window.mapLeaflet = {
      ensureLeaflet: ensureLeaflet,
      createBaseLayer: createBaseLayer,
      watchResize: watchResize,
      switchBaseLayer: switchBaseLayer,
      setActiveTileButton: setActiveTileButton,
      getConfig: getConfig,
      readHomeLocation: readHomeLocation,
      openReadOnlyLocationsMap: openReadOnlyLocationsMap,
      bootInlineMap: bootInlineMap,
      onInlineBootState: onInlineBootState,
      getInlineBootState: getInlineBootState,
      // PR-A7 deep interface: module owns the map entrypoint; MapView.html
      // registers its DOM implementation; callers use openMap(...).
      openMap: openMap,
      registerMapOpener: registerMapOpener,
      normalizeMapOpenArgs: normalizeMapOpenArgs,
      validateMapOpenOpts: validateMapOpenOpts,
      get isOpenerRegistered() { return typeof _mapOpener === 'function'; },
      makeWaypointMarker: makeWaypointMarker,
      waypointTooltipHtml: waypointTooltipHtml,
      expandIconSvg: expandIconSvg,
      startIconSvg: startIconSvg,
      applyMarkerColors: applyMarkerColors,
      resetModalToFullscreen: resetModalToFullscreen,
      inlineMapModal: inlineMapModal,
      rescueMapModal: rescueMapModal,

      // Shared state getters/setters (read/written by MapView.html's IIFE).
      get leafletPromise() { return leafletPromise; },
      set leafletPromise(v) { leafletPromise = v; },
      get mapInstance() { return mapInstance; },
      set mapInstance(v) { mapInstance = v; },

      /* The EXTRACTED seams are added to THIS object in place by the ESM
         modules under js/components/map-leaflet/ (entry: index.mjs, imported
         by the shell's module block):
           routes.mjs      routeCoordsToLatLngs · createRoutePolyline ·
                           flattenRouteSteps · buildStepMarkers
           tile-cache.mjs  tile math + real-cache coverage/warm/delete +
                           routeBbox/bboxForPoints/countTilesForBbox/
                           checkCacheCoverage/warmRouteTiles/isRouteCached/…
           overlays.mjs    Open-Meteo rain · RainViewer radar · GPS trail ·
                           sight lines · clearRouteOverlays · omRainUrl
           exporters.mjs   buildGpx · downloadTextFile · renderPdfMapImage
           preview.mjs     canonical preview host/boot/expand/collapse +
                           renderMiniRouteMap/destroyMiniRouteMap (private route
                           preview) + renderLocationPreview/
                           destroyLocationPreview (private single-place
                           preview) + MAP_PREVIEW_HOST_ID/HOST_CLASS
         They extend the surface AFTER this classic include (the module block
         is deferred), so never assign window.mapLeaflet again and never
         reorder that include below the module block — a re-assignment would
         silently drop every extracted member. */
    };

    /* Non-enumerable stamp: the ESM seam modules (js/components/map-leaflet/*)
       only extend the surface THIS core created. A host page or test sandbox
       that installs its own window.mapLeaflet stub is left untouched, so a
       stub keeps winning exactly as it did before the god-file split.
       Non-enumerable on purpose — it is not part of the public surface. */
    Object.defineProperty(window.mapLeaflet, '__mapLeafletCore', {
      value: true, enumerable: false, configurable: true,
    });

    window.ensureLeaflet = ensureLeaflet;
  })();
}
