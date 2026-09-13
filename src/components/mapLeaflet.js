/**
 * mapLeaflet.js — P7.5 PR-N — extracted Leaflet utilities from MapView.html.
 * =========================================================================
 *
 * God-file decomposition (P7 phase): extracts the Leaflet-specific
 * functions (CDN lazy-loading, tile layer management, shared panel
 * helpers) from the 1591-line MapView.html IIFE into a standalone module.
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
 *   window.mapLeaflet.getConfig()            → object (config accessor)
 *
 * Tests: extracted from src/components/MapView.html (1591-line god-file).
 * No standalone tests yet — covered by MapView integration tests.
 */

if (typeof window !== 'undefined' && !window.mapLeaflet) {
  (function () {
    'use strict';

    // PR-A11: Leaflet tooltips/popups render string content as HTML, so
    // external data and user-supplied names must be escaped before
    // bindTooltip/bindPopup (AGENTS.md §3.6).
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
      // Bring route-related layers to front so they aren't hidden by the new base tile
      if (mi._mpRoute && mi.hasLayer(mi._mpRoute)) mi._mpRoute.bringToFront();
      if (mi._mpStepMarkers && mi.hasLayer(mi._mpStepMarkers)) mi._mpStepMarkers.bringToFront();
      if (mi._mpDistMarkers && mi.hasLayer(mi._mpDistMarkers)) mi._mpDistMarkers.bringToFront();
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
     * Captioned waypoint label body — ONE definition for every surface that
     * shows a waypoint label (Map panel markers, Saved Routes preview).
     * Values are captioned (Name / Type / Coordinates / Distance / Elevation)
     * so the numbers are readable, and user input (waypoint names, custom
     * point types) is escaped because this string becomes tooltip markup.
     *
     * values: { name, type, lat, lon, distanceKm?, elev?, prevElev? }
     *   distanceKm — leg distance from the PREVIOUS waypoint (omit for start)
     *   prevElev   — previous waypoint's elevation (omit to hide the delta)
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
      var lines = [
        t('panel.map.wpTooltipName', 'Name') + ': ' + esc(values.name),
        t('panel.map.wpTooltipType', 'Type') + ': ' + esc(values.type),
        t('panel.map.wpTooltipCoords', 'Coordinates') + ': ' + coord(values.lat) + ', ' + coord(values.lon)
      ];
      if (typeof values.distanceKm === 'number' && isFinite(values.distanceKm)) {
        lines.push(t('panel.map.distance', 'Distance') + ': → ' + dist(values.distanceKm));
      }
      if (typeof values.elev === 'number' && isFinite(values.elev)) {
        var elevLine = t('panel.map.wpTooltipElevation', 'Elevation') + ': ' + Math.round(values.elev) + ' m';
        if (typeof values.prevElev === 'number' && isFinite(values.prevElev)) {
          var delta = values.elev - values.prevElev;
          elevLine += ' (' + (delta >= 0 ? '+' : '') + Math.round(delta) + ' m)';
        }
        lines.push(elevLine);
      }
      return lines.join('<br>');
    }

    /**
     * Numbered waypoint marker (shared by MapPanel + SavedRoutesPanel).
     * Stores the color on marker._wpColor for applyMarkerColors().
     * `tipTooltip` overrides the tooltip options (e.g. { permanent: false } for
     * a tap/hover-only label). The default stays pinned, so a caller that wants
     * a tap/hover label must opt in with { permanent: false }.
     */
    function makeWaypointMarker(L, lat, lon, num, color, icon, tip, tipTooltip) {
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
        })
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
     * Create the shared cyan route polyline layer — the canonical route line
     * every surface draws (one colour, one cap style), so a widget cannot fork
     * the route colour. opts: { color, weight, opacity, dashArray }.
     * opts.color is for the rare non-route overlay (a measurement line), not
     * for per-widget route branding.
     * Returns an L.Polyline (NOT added — caller adds/stores it) or null when
     * fewer than 2 valid points.
     */
    function createRoutePolyline(latlngs, opts) {
      var L = window.L;
      if (!L || !latlngs || latlngs.length < 2) return null;
      var style = {
        color: (opts && opts.color) || '#06b6d4',
        weight: (opts && opts.weight) || 5,
        opacity: (opts && opts.opacity) != null ? opts.opacity : 0.85,
        lineCap: 'round', lineJoin: 'round'
      };
      // Dashed variant (the un-routed / straight-line preview). Only set when
      // asked, so a solid route never carries a stray dash pattern.
      if (opts && opts.dashArray) style.dashArray = opts.dashArray;
      return L.polyline(latlngs, style);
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
     * Build a GPX 1.1 document string from a route.
     *
     * opts: {
     *   name: string,
     *   waypoints: [{lat, lon, name?, elev?}],  // fallback track
     *   track:     [{lat, lon, elev?, name?}]    // full route geometry (wins)
     * }
     *
     * The FULL geometry (when supplied) is written as the <trk> with per-point
     * <ele>, so export → import preserves the real route and its elevation
     * instead of a coarse polyline through the stops. Without `track` the
     * waypoints still form the track (legacy behaviour) — plus <ele> when they
     * carry elevation. Returns the GPX XML string, or null when nothing exists.
     */
    function buildGpx(opts) {
      var name = (opts && opts.name) || 'UL Trip Planner Route';
      var wps = (opts && opts.waypoints) || [];
      var track = (opts && Array.isArray(opts.track) && opts.track.length) ? opts.track : null;
      if (!wps.length && !track) return null;
      var pts = track || wps;
      var gpx = '<?xml version="1.0" encoding="UTF-8"?>\n'
        + '<gpx version="1.1" creator="UL Trip Planner" xmlns="http://www.topografix.com/GPX/1/1">\n'
        + '  <trk>\n    <name>' + _xmlEsc(name) + '</name>\n    <trkseg>\n';
      for (var i = 0; i < pts.length; i++) {
        var wp = pts[i];
        if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
        var ele = (typeof wp.elev === 'number' && isFinite(wp.elev)) ? wp.elev : null;
        gpx += '      <trkpt lat="' + wp.lat.toFixed(6) + '" lon="' + wp.lon.toFixed(6) + '">\n'
          + (ele != null ? '        <ele>' + ele.toFixed(1) + '</ele>\n' : '')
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
          window.globalShowToast('🌍 In-app map is a Pro feature. Upgrade in Preferences → Plan.', 'error');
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

    // ─── Open-Meteo precipitation overlay (PR-TF.27) ──────────────────────
    // The vendored UMD build (src/vendor/om-weather-map-layer.js →
    // public/vendor/, generated by scripts/build-om-vendor.mjs from
    // @openmeteo/weather-map-layer@0.1.0, GPL-2.0) is lazy-loaded on first
    // toggle — same pattern as the Leaflet CDN load, but same-origin (no CDN,
    // strictest-CSP compatible). Its Leaflet adapter registers the `om://`
    // protocol against the shared window.L once; the precip GridLayer draws
    // ImageBitmap tiles onto canvases above the base map.
    var OM_RAIN_URL = 'om://https://openmeteo.s3.amazonaws.com/data_spatial/dwd_icon/latest.json'
      + '?variable=precipitation&time_step=current_time_1H&dark=true';
    // prod: mirrored public/vendor/; dev (vite middleware, publicDir:false):
    // served from the project root.
    var OM_VENDOR_PATHS = ['/vendor/om-weather-map-layer.js', '/src/vendor/om-weather-map-layer.js'];
    var _omLibPromise = null;  // Promise resolving to globalThis.OMWeatherMapLayer
    var _omAdapter = null;     // Leaflet protocol adapter (om:// registered once)
    var _omLayer = null;       // current precipitation L.GridLayer
    var _omLayerMap = null;    // map instance the layer was created for
    var _omEnabled = false;    // overlay on/off intent (survives map re-mounts)

    function _loadOmWeatherScript() {
      return new Promise(function (resolve, reject) {
        var tryPath = function (i) {
          if (i >= OM_VENDOR_PATHS.length) {
            reject(new Error('Failed to load Open-Meteo weather layer (no vendor path served)'));
            return;
          }
          var script = document.createElement('script');
          script.src = OM_VENDOR_PATHS[i];
          script.onload = function () {
            if (globalThis.OMWeatherMapLayer) resolve(globalThis.OMWeatherMapLayer);
            else reject(new Error('om-weather lib loaded but globalThis.OMWeatherMapLayer missing'));
          };
          script.onerror = function () {
            try { script.parentNode && script.parentNode.removeChild(script); } catch (_) {}
            tryPath(i + 1);
          };
          document.head.appendChild(script);
        };
        tryPath(0);
      });
    }

    function _ensureOmWeatherLib() {
      if (globalThis.OMWeatherMapLayer) return Promise.resolve(globalThis.OMWeatherMapLayer);
      if (_omLibPromise) return _omLibPromise;
      _omLibPromise = _loadOmWeatherScript();
      _omLibPromise.catch(function () { _omLibPromise = null; }); // allow retry after transient failure
      return _omLibPromise;
    }

    function _getOmAdapter(L) {
      if (_omAdapter) return Promise.resolve(_omAdapter);
      return _ensureOmWeatherLib().then(function (lib) {
        if (!lib || typeof lib.addLeafletProtocolSupport !== 'function') {
          throw new Error('om-weather lib missing addLeafletProtocolSupport');
        }
        _omAdapter = lib.addLeafletProtocolSupport(L);
        // The adapter's addLeafletProtocolSupport only CREATES the protocol
        // registry — the consumer must register the om:// handler or the
        // first om:// tile layer throws "No handler registered for protocol:
        // om". Register once with the engine's default settings.
        if (typeof _omAdapter.addProtocol === 'function' && typeof lib.omProtocol === 'function') {
          _omAdapter.addProtocol('om', lib.omProtocol,
            lib.defaultOmProtocolSettings || undefined);
        }
        return _omAdapter;
      });
    }
    // Keep the OM engine's viewport bounds current while the rain overlay is
    // on, so its data fetches stay scoped to the visible area (same wiring as
    // the upstream leaflet example: map moveend → updateCurrentBounds).
    function _wireOmBounds(map, on) {
      var lib = (typeof globalThis !== 'undefined' && globalThis.OMWeatherMapLayer) || null;
      if (!lib || typeof lib.updateCurrentBounds !== 'function') return;
      var update = function () {
        try {
          var b = map.getBounds();
          lib.updateCurrentBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
        } catch (_) {}
      };
      if (on) {
        map.on('moveend', update);
        update();  // initial bounds (map may already be settled)
        if (map._omBoundsHandler) map.off('moveend', map._omBoundsHandler);
        map._omBoundsHandler = update;
      } else if (map._omBoundsHandler) {
        map.off('moveend', map._omBoundsHandler);
        map._omBoundsHandler = null;
      }
    }

    /**
     * Toggle the Open-Meteo precipitation overlay on the current map.
     * Returns a Promise<boolean> (true = overlay on). force omitted → flip.
     */
    function toggleOmRainLayer(force) {
      var map = window.mapLeaflet.mapInstance;
      if (!map) return Promise.resolve(false);
      var wantOn = force === undefined ? !_omEnabled : !!force;
      // The map was re-created since we added the layer → drop the stale one.
      if (_omLayer && _omLayerMap !== map) { _omLayer = null; _omLayerMap = null; }
      if (!wantOn) {
        if (_omLayer && map.hasLayer && map.hasLayer(_omLayer)) map.removeLayer(_omLayer);
        _omLayer = null; _omLayerMap = null; _omEnabled = false;
        _wireOmBounds(map, false);
        return Promise.resolve(false);
      }
      if (_omLayer && map.hasLayer && map.hasLayer(_omLayer)) {
        _omEnabled = true;
        _wireOmBounds(map, true);
        return Promise.resolve(true);
      }
      if (!window.L || !window.L.GridLayer) return Promise.resolve(false);
      return _getOmAdapter(window.L).then(function (adapter) {
        if (typeof adapter.createTileLayer !== 'function') return false;
        // CC BY 4.0 (Open-Meteo terms): the precipitation data requires
        // attribution — Leaflet's default attribution control picks this up
        // from the layer option automatically.
        var layer = adapter.createTileLayer(OM_RAIN_URL, {
          opacity: 0.75,
          attribution: 'Precipitation &copy; <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0)'
        });
        layer.addTo(map);
        _omLayer = layer; _omLayerMap = map; _omEnabled = true;
        _wireOmBounds(map, true);
        return true;
      }).catch(function (err) {
        console.warn('[om-rain] Open-Meteo precipitation layer unavailable: '
          + (err && err.message ? err.message : String(err)));
        return false;
      });
    }

    function omRainLayerState() { return _omEnabled; }

    // ─── RainViewer radar overlay (PR-TF.7) ────────────────────────────
    // Free Weather Maps API (personal/educational use): past-radar tiles,
    // 2h of 10-minute frames, max zoom 7. The manifest fetch + frame pick
    // live in MapPanel (window.RainViewer, js/rainviewer.mjs); this seam
    // only draws the chosen frame as an L.TileLayer. Attribution required
    // under the free terms — shown via Leaflet's default attribution
    // control.
    var _rvLayer = null;
    var _rvMap = null;
    var _rvEnabled = false;

    /**
     * Toggle the RainViewer radar overlay. `frame` = { host, path } from
     * RainViewer.latestFrame(); pass null/undefined when turning off.
     * force omitted → flip. Returns a Promise<boolean> (true = overlay on).
     */
    function toggleRainViewerLayer(frame, force) {
      var map = window.mapLeaflet.mapInstance;
      if (!map) return Promise.resolve(false);
      var wantOn = force === undefined ? !_rvEnabled : !!force;
      if (_rvLayer && _rvMap !== map) { _rvLayer = null; _rvMap = null; }
      if (!wantOn || !frame) {
        if (_rvLayer && map.hasLayer && map.hasLayer(_rvLayer)) map.removeLayer(_rvLayer);
        _rvLayer = null; _rvMap = null; _rvEnabled = false;
        return Promise.resolve(false);
      }
      if (_rvLayer && map.hasLayer && map.hasLayer(_rvLayer)) {
        _rvEnabled = true;
        return Promise.resolve(true);
      }
      if (!window.L || !window.L.TileLayer || !window.RainViewer
          || typeof window.RainViewer.tileUrlTemplate !== 'function') {
        return Promise.resolve(false);
      }
      var template = window.RainViewer.tileUrlTemplate(frame);
      if (!template) return Promise.resolve(false);
      try {
        var layer = window.L.tileLayer(template, {
          opacity: 0.7,
          maxZoom: window.RainViewer.MAX_ZOOM || 7,
          attribution: 'Radar &copy; <a href="https://www.rainviewer.com/" target="_blank" rel="noopener noreferrer">RainViewer</a>'
        });
        layer.addTo(map);
        _rvLayer = layer; _rvMap = map; _rvEnabled = true;
        return Promise.resolve(true);
      } catch (err) {
        console.warn('[rainviewer] radar overlay unavailable: '
          + (err && err.message ? err.message : String(err)));
        return false;
      }
    }

    function rainViewerLayerState() { return _rvEnabled; }

    // ─── GPS trail rendering (PR-TF.2 slices 2–3) ───────────────────────
    // Owns a LayerGroup on the live map. Layers are pre-computed by the
    // GpsTrail engine (MapPanel) — this seam only draws: raw breadcrumb
    // trail (cyan dashed), snapped-to-route trail (green, when the route
    // exists), and red markers for off-trail fixes.
    var _trailGroup = null;
    var _trailMap = null;

    function renderGpsTrail(layers, opts) {
      var map = window.mapLeaflet.mapInstance;
      if (!map || !window.L) return false;
      layers = layers || {};
      opts = opts || {};
      // Map was re-created since we drew → drop the stale group.
      if (_trailGroup && _trailMap !== map) { _trailGroup = null; _trailMap = null; }
      if (!_trailGroup) {
        _trailGroup = window.L.layerGroup().addTo(map);
        _trailMap = map;
      }
      _trailGroup.clearLayers();
      var trail = layers.trail;
      if (Array.isArray(trail) && trail.length >= 2) {
        _trailGroup.addLayer(window.L.polyline(trail, {
          color: opts.color || '#22d3ee',
          weight: 3, opacity: 0.85, dashArray: '6 6'
        }));
      }
      var snapped = layers.snapped;
      if (Array.isArray(snapped) && snapped.length >= 2) {
        _trailGroup.addLayer(window.L.polyline(snapped, {
          color: opts.snapColor || '#34d399',
          weight: 2, opacity: 0.6
        }));
      }
      var offTrail = layers.offTrail;
      if (Array.isArray(offTrail)) {
        offTrail.forEach(function (f) {
          if (!f || typeof f.lat !== 'number') return;
          _trailGroup.addLayer(window.L.circleMarker([f.lat, f.lon], {
            radius: 5, color: '#f87171', weight: 1,
            fillColor: '#ef4444', fillOpacity: 0.9
          }));
        });
      }
      return true;
    }

    function clearGpsTrail() {
      var map = window.mapLeaflet.mapInstance;
      if (_trailGroup && map && map.hasLayer && map.hasLayer(_trailGroup)) {
        map.removeLayer(_trailGroup);
      }
      _trailGroup = null;
      _trailMap = null;
    }

    // ─── Waypoint sight lines (PR-TF.3) ──────────────────────────────────
    // Bearing-assist polylines between waypoints. MapPanel computes the
    // geometry (window.SightLines.sightLinesFor) — this seam only draws:
    // dashed amber lines + faint endpoint dots. Re-render replaces.
    var _sightGroup = null;
    var _sightMap = null;

    function renderSightLines(lines, opts) {
      var map = window.mapLeaflet.mapInstance;
      if (!map || !window.L) return false;
      lines = lines || [];
      opts = opts || {};
      if (_sightGroup && _sightMap !== map) { _sightGroup = null; _sightMap = null; }
      if (!_sightGroup) {
        _sightGroup = window.L.layerGroup().addTo(map);
        _sightMap = map;
      }
      _sightGroup.clearLayers();
      for (var i = 0; i < lines.length; i++) {
        var s = lines[i];
        if (!s || !s.from || !s.to || typeof s.from.lat !== 'number'
            || typeof s.to.lat !== 'number') continue;
        _sightGroup.addLayer(window.L.polyline([s.from, s.to], {
          color: opts.color || '#fbbf24',
          weight: 2, opacity: 0.7, dashArray: '8 6'
        }));
        if (window.L.circleMarker) {
          _sightGroup.addLayer(window.L.circleMarker([s.from.lat, s.from.lon], {
            radius: 3, color: '#fbbf24', weight: 1, fillColor: '#fbbf24', fillOpacity: 0.9
          }));
        }
      }
      return true;
    }

    function clearSightLines() {
      var map = window.mapLeaflet.mapInstance;
      if (_sightGroup && map && map.hasLayer && map.hasLayer(_sightGroup)) {
        map.removeLayer(_sightGroup);
      }
      _sightGroup = null;
      _sightMap = null;
    }

    // ─── Public API ───────────────────────────────────────────────────────
    // ═══ Offline tile warming & coverage (offline-map proposal) ══════════
    // Pure, unit-testable helpers: bbox → tile URL expansion (with {s}
    // subdomain enumeration, §0.2), real-cache coverage checks (cache truth,
    // not metadata, §0.5), and <img>-preload warming (the SW's cacheFirst
    // stores the opaque response — §0.3 fix). Exposed via window.mapLeaflet
    // so SavedRoutesPanel and the trip designer share one implementation.
    function _tileSubdomains(template) {
      if (template.indexOf('{s}') === -1) return [template];
      // Leaflet's default subdomains for {s} templates (OSM/OpenTopoMap).
      return ['a', 'b', 'c'].map(function (s) { return template.replace('{s}', s); });
    }

    function _fillTileUrl(template, z, x, y) {
      return template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    }

    // Web Mercator: lat/lon → tile x/y at zoom z (the standard slippy-map
    // formula Leaflet uses).
    function _latLonToTile(lat, lon, z) {
      var latRad = lat * Math.PI / 180;
      var n = Math.pow(2, z);
      var x = Math.floor((lon + 180) / 360 * n);
      var y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
      return { x: x, y: y };
    }

    // Expand a bbox [south, west, north, east] into the full tile URL list
    // for zoomMin..zoomMax using a tile template (subdomains expanded).
    function _bboxTileUrls(bbox, template, zoomMin, zoomMax) {
      var urls = [];
      for (var z = zoomMin; z <= zoomMax; z++) {
        var n = Math.pow(2, z);
        var sw = _latLonToTile(bbox[0], bbox[1], z);
        var ne = _latLonToTile(bbox[2], bbox[3], z);
        var x0 = Math.max(0, Math.min(sw.x, ne.x));
        var x1 = Math.min(n - 1, Math.max(sw.x, ne.x));
        var y0 = Math.max(0, Math.min(sw.y, ne.y));
        var y1 = Math.min(n - 1, Math.max(sw.y, ne.y));
        var templates = _tileSubdomains(template);
        for (var t = 0; t < templates.length; t++) {
          for (var x = x0; x <= x1; x++) {
            for (var y = y0; y <= y1; y++) {
              urls.push(_fillTileUrl(templates[t], z, x, y));
            }
          }
        }
      }
      return urls;
    }

    // The user's selected basemap id (persisted by the Map panel in
    // localStorage['mp_activeTile']) — shared with the preview widgets/cards
    // so they honour the same choice and stay inside the SW tile whitelist
    // (F11). Falls back to the first configured tile when nothing is saved.
    function activeTileId() {
      var config = getConfig();
      var tiles = (config && config.tiles) || [];
      var saved = null;
      try {
        if (typeof window !== 'undefined' && window.localStorage) saved = window.localStorage.getItem('mp_activeTile');
      } catch (_) { /* private mode — use the default */ }
      if (saved) {
        for (var i = 0; i < tiles.length; i++) if (tiles[i].id === saved) return saved;
      }
      return (tiles[0] && tiles[0].id) || 'osm';
    }

    // Resolve the tile config for a tileId (defaults to osm/first).
    function _tileConfig(tileId) {
      var config = getConfig();
      var tiles = (config && config.tiles) || [];
      var tile = null;
      for (var i = 0; i < tiles.length; i++) {
        if (tiles[i].id === (tileId || 'osm')) { tile = tiles[i]; break; }
      }
      if (!tile) tile = tiles[0];
      return tile || { id: 'osm', url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 };
    }

    // The real, versioned tile cache name (offline-map §0.4) — bridged from
    // the shared module so page helpers and the SW can never drift.
    function _tileCacheName() {
      try {
        if (typeof window !== 'undefined' && window.OfflineCache && window.OfflineCache.TILE_CACHE) {
          return window.OfflineCache.TILE_CACHE;
        }
      } catch (_) { /* best-effort */ }
      return null;
    }

    // Route → padded bbox. Accepts waypoints [{lat,lon}] or a GeoJSON
    // feature geometry; returns null when there are no usable points.
    // Bounding box for a raw point list — [{ lat, lon }] (or [lat, lon]
    // pairs). Padded so the area is never flush against the tile edges.
    // Shared by routeBbox and the trip-designer area cache (§12.2).
    function bboxForPoints(pts) {
      if (!pts || !pts.length) return null;
      var south = 90, north = -90, west = 180, east = -180;
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i];
        var lat = Number(p.lat != null ? p.lat : p[0]);
        var lon = Number(p.lon != null ? p.lon : (p[1] != null ? p[1] : p[0]));
        if (!isFinite(lat) || !isFinite(lon)) continue;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
        if (lon < west) west = lon;
        if (lon > east) east = lon;
      }
      if (south > north || west > east) return null;
      var dLat = Math.max(0.01, (north - south) * 0.15);
      var dLon = Math.max(0.01, (east - west) * 0.15);
      return [south - dLat, west - dLon, north + dLat, east + dLon];
    }

    function routeBbox(route) {
      var pts = [];
      // Prefer the REAL geometry when present (F10): a route polyline bows
      // outside the bbox of its stops, so warming from the waypoints alone can
      // miss tiles the route actually crosses. Accepts `feature` (Map panel
      // draft / warm route) or `routeFeature` (saved route record).
      var geom = route && ((route.feature && route.feature.geometry) || (route.routeFeature && route.routeFeature.geometry));
      if (geom && Array.isArray(geom.coordinates) && geom.coordinates.length) {
        pts = geom.coordinates.map(function (c) { return { lat: c[1], lon: c[0] }; });
      } else if (route && Array.isArray(route.waypoints) && route.waypoints.length) {
        pts = route.waypoints;
      } else if (route && Array.isArray(route.points) && route.points.length) {
        pts = route.points;
      }
      return bboxForPoints(pts);
    }

    // Full tile URL list covering a bbox (or route) at zoomMin..zoomMax.
    function tilesForBbox(bbox, opts) {
      opts = opts || {};
      var tile = _tileConfig(opts.tileId);
      var zoomMin = opts.minZoom != null ? opts.minZoom : 12;
      var zoomMax = opts.maxZoom != null ? opts.maxZoom : 16;
      zoomMax = Math.min(zoomMax, tile.maxZoom || 19);
      return _bboxTileUrls(bbox, tile.url, zoomMin, zoomMax);
    }

    // Coverage against the REAL SW tile cache (cache truth, §0.5). Resolves
    // { state: 'cached'|'partial'|'missing', cached, total, missingUrls }.
    //
    // Matching runs with bounded concurrency (COVERAGE_CONCURRENCY in flight)
    // — the previous one-at-a-time promise chain issued a `cache.match` per
    // tile serially, so a zoom 12–16 bbox (thousands of URLs, ×{s} subdomains)
    // left the "Caching…" state frozen for minutes with no error surfaced
    // (user report: "download map / caching is stuck, no error").
    var COVERAGE_CONCURRENCY = 32;
    // A bbox counts as "cached" once this share of its tiles is stored. Some
    // tiles are simply unavailable upstream (404, host throttling, sub-domain
    // gaps), so demanding 100% reported a fully usable download as "partial"
    // forever (user report). Kept as a ratio so it also behaves for small
    // bboxes where one missing tile is a big percentage.
    var COVERAGE_FULL_RATIO = 0.95;
    // onProgress (optional) is called with (checked, total) as the scan walks.
    // The scan runs `cache.match` per tile, so over a warmed bbox (hundreds of
    // entries) it takes tens of seconds — without progress the caller's label
    // sat on the last warm count and looked frozen (user report).
    function checkCacheCoverage(bbox, opts, onProgress) {
      opts = opts || {};
      var urls = tilesForBbox(bbox, opts);
      var cacheName = _tileCacheName();
      var noCache = { state: 'missing', cached: 0, total: urls.length, missingUrls: urls, cacheUnavailable: true };
      if (!cacheName || typeof caches === 'undefined' || typeof caches.open !== 'function') {
        return Promise.resolve(noCache);
      }
      var report = typeof onProgress === 'function' ? onProgress : function () {};
      return caches.open(cacheName).then(function (cache) {
        return new Promise(function (resolve) {
          var cached = 0;
          var missingUrls = [];
          var idx = 0;
          var active = 0;
          var checked = 0;
          function classify() {
            if (!cached) return 'missing';
            return (cached === urls.length || (cached / urls.length) >= COVERAGE_FULL_RATIO)
              ? 'cached' : 'partial';
          }
          function settleIfDone() {
            if (idx < urls.length || active > 0) return;
            resolve({ state: classify(), cached: cached, total: urls.length, missingUrls: missingUrls });
          }
          // One tile per call, so the async handlers close over THAT tile's
          // URL. Declaring `url` in the while body with `var` hoists it to
          // pump()'s scope, so every callback in a batch resolved against
          // whichever URL was assigned last: a miss was counted correctly but
          // `missingUrls` named the WRONG tile (a scan with 4 misses pushed the
          // same URL 4×). Since warmTilesForBbox warms exactly `missingUrls`,
          // the warm re-fetched tiles that were already cached and left the
          // genuinely missing ones on the shelf — a download could never
          // converge to “Cached” (user report: stuck / partial forever).
          function classifyOne(url) {
            active++;
            cache.match(url).then(function (hit) {
              if (hit) cached++; else missingUrls.push(url);
            }, function () {
              // A single unusable entry never fails the whole scan.
              missingUrls.push(url);
            }).then(function () {
              active--;
              checked++;
              if (checked === urls.length || checked % COVERAGE_CONCURRENCY === 0) {
                try { report(checked, urls.length); } catch (_) {}
              }
              pump();
            });
          }
          function pump() {
            while (active < COVERAGE_CONCURRENCY && idx < urls.length) {
              classifyOne(urls[idx++]);
            }
            settleIfDone();
          }
          pump();
        });
      }).catch(function () { return noCache; });
    }

    // Warm every missing tile for a bbox via detached <img> preloads (the
    // browser fetches them no-cors; the SW stores the opaque response — the
    // §0.3 fix — so they land in the tile cache). Skips already-cached
    // tiles (dedup, §11.2). Bounded by maxTiles (default 2000, §6).
    //
    // Persistence gate: an <img> preload only lands in td-tiles-* when the
    // service worker actually CONTROLS the page (its cacheFirst intercepts
    // the fetch). The SW registers on window.load and isn't controlling until
    // it activates + claims. If we preload before that, every tile loads over
    // the network but none are stored — the button would claim "Cached" and
    // the real cache would read empty on next load (§ review). So we wait for
    // a controlling SW (when one exists) before firing preloads, and then
    // re-verify REAL coverage before declaring success.
    function warmTilesForBbox(bbox, opts) {
      opts = opts || {};
      var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
      var onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : function () {};
      var concurrency = opts.concurrency || 8;
      var maxTiles = opts.maxTiles || 2000;
      // Hard ceilings, all overridable so tests/exotic callers stay fast.
      // Without them a browser that can never activate a service worker
      // (`navigator.serviceWorker.ready` stays pending forever when
      // registration is blocked, storage is disabled, or the worker script
      // fails) or a tile host that never answers left the caller stuck on
      // "Caching…" with NO error — the user-reported silent freeze.
      var swReadyTimeoutMs = opts.swReadyTimeoutMs != null ? opts.swReadyTimeoutMs : 5000;
      var tileTimeoutMs = opts.tileTimeoutMs != null ? opts.tileTimeoutMs : 20000;
      var totalTimeoutMs = opts.timeoutMs != null ? opts.timeoutMs : 120000;
      // Wait until a service worker controls this page (or resolve true when
      // there's no SW API / control is already established — unit tests and
      // browsers without offline support must not hang here).
      function ensureSwControl() {
        if (typeof navigator === 'undefined' || !navigator.serviceWorker
          || typeof navigator.serviceWorker.ready !== 'object') {
          return Promise.resolve(true);
        }
        if (navigator.serviceWorker.controller) return Promise.resolve(true);
        // `ready` never settles while no worker can activate (registration
        // blocked, storage disabled, worker script failure), so race it against
        // a deadline — the caller then fails closed with `cacheUnavailable`
        // instead of hanging forever. A rejected registration can never grant
        // control, so that path bails out immediately.
        var readyRace = Promise.race([
          Promise.resolve(navigator.serviceWorker.ready).then(function () { return 'ready'; }, function () { return 'failed'; }),
          new Promise(function (resolveRace) { setTimeout(function () { resolveRace('timeout'); }, swReadyTimeoutMs); })
        ]).catch(function () { return 'failed'; });
        return readyRace.then(function (why) {
          if (why === 'failed') return false;
          return new Promise(function (resolveWait) {
            var attempts = 0;
            var maxAttempts = Math.max(1, Math.ceil(swReadyTimeoutMs / 100));
            var poll = function () {
              if (navigator.serviceWorker.controller) return resolveWait(true);
              if (attempts++ >= maxAttempts) return resolveWait(false);
              setTimeout(poll, 100);
            };
            poll();
          });
        }).catch(function () { return false; });
      }
      return ensureSwControl().then(function (controlled) {
        if (!controlled) {
          var rNc = { attempted: 0, skipped: 0, failed: 0, cached: 0, total: 0, cacheUnavailable: true, coverage: 0 };
          onComplete(0, 0, rNc);
          return rNc;
        }
        return new Promise(function (resolve, reject) {
          var loaded = 0, failedC = 0, idx = 0, active = 0;
          var settled = false;
          var skipped = 0;
          var covRef = null;
          var watchdog = setTimeout(function () {
            // Diagnostic for the tail stall: name how far the warm got so the
            // console shows why it bailed instead of silently flipping to
            // Retry (console.warn is a sanctioned seam, AGENTS §4.5).
            console.warn('[mapLeaflet] tile warm timed out after ' + totalTimeoutMs + 'ms — '
              + (loaded + failedC) + ' settled, ' + active + ' still in flight');
            finalize({ attempted: loaded + failedC, skipped: skipped, failed: failedC, cached: 0,
              total: covRef ? covRef.total : 0, capped: false, timedOut: true,
              coverage: covRef && covRef.total ? Math.round((covRef.cached / covRef.total) * 100) : 0 });
          }, totalTimeoutMs);
          // Single settle point: onComplete + resolve fire exactly once (the
          // watchdog and the normal path race each other).
          function finalize(result) {
            if (settled) return;
            settled = true;
            if (watchdog) { clearTimeout(watchdog); watchdog = null; }
            onComplete(loaded, failedC, result);
            resolve(result);
          }
          checkCacheCoverage(bbox, opts).then(function (cov) {
            covRef = cov;
            var queue = (cov.missingUrls || []).slice(0, maxTiles);
            skipped = cov.total - queue.length;
            var doc = (typeof document !== 'undefined') ? document : null;
            if (!doc || typeof doc.createElement !== 'function') {
              finalize({ attempted: 0, skipped: skipped, failed: 0, cached: 0, total: cov.total, cacheUnavailable: true, coverage: cov.cached ? Math.round((cov.cached / cov.total) * 100) : 0 });
              return;
            }
            function finishTile(ok) {
              if (ok) loaded++; else failedC++;
              active--;
              onProgress(loaded + failedC, queue.length, 'warming');
              pump();
            }
            // One tile per call so `done`/`tileTimer` are scoped to THAT tile.
            // Declaring them in the while body with `var` hoists them to
            // pump()'s scope, so every tile started in the same batch shared a
            // single `done` flag and a single timer: the first tile of the
            // batch to settle flipped `done`, and every sibling's
            // onload/onerror then early-returned WITHOUT calling finishTile —
            // its `active` slot was never released. `active` therefore stayed
            // pegged at `concurrency`, the queue drained one tile per network
            // round-trip, and the final batch's leaked slots meant
            // `active === 0` never became true, so a warm with a handful of
            // tiles left hung on “Caching… N/N” until the watchdog fired
            // (user report: stuck almost at the end).
            function startTile(url) {
              active++;
              var img = doc.createElement('img');
              // 'origin' (NOT 'no-referrer'): OSM's tile usage policy requires a
              // valid HTTP Referer, and blocks requests with none ("Access blocked
              // — referer is required…"). Sending only the site origin keeps the
              // privacy intent (no full path/query) while satisfying the policy —
              // same signal the default strict-origin-when-cross-origin policy
              // sends for the interactive map's own tiles.
              img.referrerPolicy = 'origin';
              // A preload that never fires load/error (hung socket, dead
              // proxy, flaky tile host) must not hold the warm open forever —
              // after tileTimeoutMs it counts as failed and the queue keeps
              // moving, so the user gets an error/retry instead of a freeze.
              var done = false;
              var tileTimer = setTimeout(function () {
                if (done) return;
                done = true;
                finishTile(false);
              }, tileTimeoutMs);
              img.onload = function () {
                if (done) return;
                done = true;
                clearTimeout(tileTimer);
                finishTile(true);
              };
              img.onerror = function () {
                if (done) return;
                done = true;
                clearTimeout(tileTimer);
                finishTile(false);
              };
              img.src = url;
            }
            function pump() {
              while (active < concurrency && idx < queue.length) {
                startTile(queue[idx++]);
              }
              if (idx >= queue.length && active === 0) {
                var attempted = loaded + failedC;
                var result = { attempted: attempted, skipped: skipped, failed: failedC, cached: loaded, total: cov.total,
                  capped: (cov.missingUrls || []).length > maxTiles,
                  coverage: cov.total ? Math.round(((cov.cached + loaded) / cov.total) * 100) : 0 };
                // Verify the tiles actually landed in the REAL tile cache.
                // onload counts a network fetch — without SW interception the
                // response is never stored. Re-check coverage and report the
                // real stored count as `cached` / `verified` so callers never
                // claim success for tiles that aren't cached (§ review).
                // The verification scan is the long tail of a warm, so report
                // it as its own phase — the caller can then show movement
                // instead of a progress label stuck on the last warm count.
                checkCacheCoverage(bbox, opts, function (checked, totalCov) {
                  onProgress(checked, totalCov, 'verifying');
                }).then(function (after) {
                  result.cached = after.cached;
                  result.verified = after.cached;
                  result.verifiedAll = after.state === 'cached';
                  result.coverage = cov.total ? Math.round((after.cached / cov.total) * 100) : 0;
                  finalize(result);
                }).catch(function () {
                  finalize(result);
                });
              }
            }
            pump();
          }).catch(function (err) {
            if (typeof opts.onError === 'function') opts.onError(err);
            if (settled) return;
            settled = true;
            if (watchdog) { clearTimeout(watchdog); watchdog = null; }
            reject(err);
          });
        });
      }).catch(function (err) {
        if (typeof opts.onError === 'function') opts.onError(err);
        throw err;
      });
    }

    // Warm a saved route's bbox. Rejects (with onError) when the route has
    // no usable waypoints.
    function warmRouteTiles(route, opts) {
      opts = opts || {};
      var bbox = routeBbox(route);
      if (!bbox) {
        var err = new Error('Route has no usable waypoints to cache.');
        if (typeof opts.onError === 'function') opts.onError(err);
        return Promise.reject(err);
      }
      return warmTilesForBbox(bbox, opts);
    }

    // 'cached' | 'partial' | 'missing' for a route (cache truth, §0.5).
    function isRouteCached(route, opts) {
      var bbox = routeBbox(route);
      if (!bbox) return Promise.resolve('missing');
      return checkCacheCoverage(bbox, opts).then(function (cov) { return cov.state; });
    }

    // ─── Route-overlay cleanup (bug: stale waypoints on a shared map) ──
    // The inline map is a SINGLETON modal whose container lives in the shell,
    // so it is never rebuilt between panel mounts. Every consumer therefore
    // inherits whatever the previous one drew: the Map panel's waypoint group
    // (`_mpWpGroup`), its route polyline/steps (`_mpRoute`, `_mpStepMarkers`,
    // `_mpDistMarkers`, `_mpStepTooltip`), its draft pin and elevation hover
    // marker, and the Saved Routes preview group (`_srPreviewGroup`).
    // User report: "creating a new route showed the previously shown
    // waypoints". Each consumer now drops ALL route overlays before drawing
    // its own, so a fresh route (or another route's preview) starts blank.
    var ROUTE_OVERLAY_KEYS = [
      '_mpWpGroup', '_mpRoute', '_mpStepMarkers', '_mpDistMarkers',
      '_mpStepTooltip', '_mpPendingMarker', '_mpElevHoverMarker',
      '_srPreviewGroup'
    ];
    function clearRouteOverlays(map) {
      var mi = map || (typeof window !== 'undefined' && window.mapLeaflet
        ? window.mapLeaflet.mapInstance : null);
      if (!mi || typeof mi.removeLayer !== 'function') return 0;
      var removed = 0;
      for (var i = 0; i < ROUTE_OVERLAY_KEYS.length; i++) {
        var key = ROUTE_OVERLAY_KEYS[i];
        if (!mi[key]) continue;
        try { mi.removeLayer(mi[key]); removed++; } catch (_) {}
        mi[key] = null;
      }
      return removed;
    }

    // Delete every cached tile covering a bbox from the REAL SW tile cache
    // (the inverse of warmTilesForBbox — cache truth, §0.5). Resolves
    // { deleted, total } — callers surface a toast. No-op on the network;
    // only removes entries already stored in the versioned tile cache.
    function deleteTilesForBbox(bbox, opts) {
      var urls = tilesForBbox(bbox, opts);
      var cacheName = _tileCacheName();
      if (!cacheName || typeof caches === 'undefined' || typeof caches.open !== 'function') {
        return Promise.resolve({ deleted: 0, total: urls.length, cacheUnavailable: true });
      }
      return caches.open(cacheName).then(function (cache) {
        return Promise.all(urls.map(function (u) {
          return cache.delete(u).then(function (did) { return !!did; }, function () { return false; });
        })).then(function (results) {
          var deleted = 0;
          for (var i = 0; i < results.length; i++) if (results[i]) deleted++;
          return { deleted: deleted, total: urls.length };
        });
      }).catch(function () {
        return { deleted: 0, total: urls.length, cacheUnavailable: true };
      });
    }

    // Delete a route's cached map area. Rejects (with onError) when the route
    // has no usable waypoints.
    function clearRouteCache(route, opts) {
      opts = opts || {};
      var bbox = routeBbox(route);
      if (!bbox) {
        var err = new Error('Route has no usable waypoints to clear.');
        if (typeof opts.onError === 'function') opts.onError(err);
        return Promise.reject(err);
      }
      return deleteTilesForBbox(bbox, opts);
    }

    // ─── High-res PDF raster basemap renderer (saved-route + trip reports) ───
    // Renders base tiles + a stamped route (polyline + numbered markers) onto
    // an offscreen <canvas> at a print-DPI scale and resolves a PNG data-URL.
    // Offline reuse is handled by the service worker (its cacheFirst serves
    // cached tiles for the <img> fetches), so previously-downloaded areas
    // render even offline. Zoom can be explicit (detail presets) or auto-fit.
    // Resolves null on ANY failure so callers can fall back to a vector
    // schematic — the export never blocks or crashes over tiles.
    function _fitPdfZoom(bbox) {
      var z;
      for (z = 15; z >= 8; z--) {
        var n = Math.pow(2, z);
        var wTiles = Math.max(1, Math.ceil((bbox[3] - bbox[1]) / 360 * n));
        var hTiles = Math.max(1, Math.ceil((bbox[2] - bbox[0]) / 180 * (n / 1.4)));
        if (wTiles <= 5 && hTiles <= 4) return z;
      }
      return 10;
    }

    function _pdfGridFor(bbox, zoom) {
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

    function _pdfTileUrl(template, zoom, t) {
      return template.replace('{z}', String(zoom)).replace('{x}', String(t.x)).replace('{y}', String(t.y)).replace('{s}', 'a');
    }

    // Load a tile <img> (crossOrigin so a CORS-capable tile host yields an
    // untainted canvas; the SW serves cached tiles when offline) and draw it
    // onto the scaled canvas. Resolves regardless of load success so one bad
    // tile never blocks the rest.
    function _drawPdfTile(ctx, template, zoom, t, grid, scale) {
      return new Promise(function (resolve) {
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') { resolve(); return; }
        var img = document.createElement('img');
        img.crossOrigin = 'anonymous';
        // 'origin' (NOT 'no-referrer'): OSM's tile usage policy requires a
        // valid HTTP Referer and blocks requests without one — the PDF raster
        // map came out blank/grey with "Access blocked — referer is required
        // by tile usage policy of openstreetmap" in the console. Sending the
        // site origin satisfies the policy without leaking the full URL.
        img.referrerPolicy = 'origin';
        var settled = false;
        var timer = (typeof setTimeout === 'function')
          ? setTimeout(function () { if (!settled) { settled = true; resolve(); } }, 3500)
          : null;
        img.onload = function () {
          if (settled) return; settled = true;
          if (timer) clearTimeout(timer);
          try {
            ctx.drawImage(img, (t.x - grid.originX) * 256 * scale, (t.y - grid.originY) * 256 * scale, 256 * scale, 256 * scale);
          } catch (_) {}
          resolve();
        };
        img.onerror = function () { if (!settled) { settled = true; if (timer) clearTimeout(timer); } resolve(); };
        img.src = _pdfTileUrl(template, zoom, t);
      });
    }

    // Stamped route overlay on the scaled canvas (dark casing + accent core +
    // numbered start/end markers) in the same mercator projection as the tiles.
    function _drawPdfRoute(ctx, pts, grid, zoom, scale) {
      if (!ctx || !grid || !pts || !pts.length) return;
      var originX = grid.originX * 256 * scale;
      var originY = grid.originY * 256 * scale;
      function pan(lat, lon) {
        var x = (lon + 180) / 360;
        var y = (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2;
        var n = Math.pow(2, zoom);
        return [x * n * 256 * scale - originX, y * n * 256 * scale - originY];
      }
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(11,12,16,0.85)'; ctx.lineWidth = 8 * scale;
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) {
        var a = pan(pts[i].lat, pts[i].lon);
        if (i === 0) ctx.moveTo(a[0], a[1]); else ctx.lineTo(a[0], a[1]);
      }
      ctx.stroke();
      ctx.strokeStyle = '#06b6d4'; ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      for (var j = 0; j < pts.length; j++) {
        var b = pan(pts[j].lat, pts[j].lon);
        if (j === 0) ctx.moveTo(b[0], b[1]); else ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
      ctx.restore();
      for (var k = 0; k < pts.length; k++) {
        var m = pan(pts[k].lat, pts[k].lon);
        var r = 7 * scale;
        var fill = (k === 0) ? '#10b981' : (k === pts.length - 1 ? '#e67e22' : '#06b6d4');
        ctx.beginPath(); ctx.arc(m[0], m[1], r + 3 * scale, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
        ctx.beginPath(); ctx.arc(m[0], m[1], r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
        ctx.fillStyle = '#0b0c10'; ctx.font = '800 ' + (9 * scale) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(k + 1), m[0], m[1]);
      }
    }

    // Public: render a point list to a print-quality PNG data-URL. Accepts
    // [{lat,lon}] or [[lon,lat]] points. Resolves null when the area is too
    // large, tiles can't load, or a canvas isn't available.
    function renderPdfMapImage(points, opts) {
      opts = opts || {};
      return new Promise(function (resolve) {
        try {
          if (typeof document === 'undefined' || typeof document.createElement !== 'function') { resolve(null); return; }
          var pts = [];
          if (Array.isArray(points)) {
            for (var i = 0; i < points.length; i++) {
              var p = points[i];
              var lat = p && typeof p.lat === 'number' ? p.lat : (Array.isArray(p) ? Number(p[1]) : NaN);
              var lon = p && typeof p.lon === 'number' ? p.lon : (Array.isArray(p) ? Number(p[0]) : NaN);
              if (isFinite(lat) && isFinite(lon)) pts.push({ lat: lat, lon: lon });
            }
          }
          if (pts.length < 2) { resolve(null); return; }
          var bbox = bboxForPoints(pts);
          if (!bbox) { resolve(null); return; }
          var scale = Math.max(1, Math.min(4, Math.round(opts.scale || 2) || 2));
          var zoom = (typeof opts.zoom === 'number' && isFinite(opts.zoom)) ? Math.floor(opts.zoom) : _fitPdfZoom(bbox);
          var tile = _tileConfig(opts.tileId);
          if (!tile || !tile.url) { resolve(null); return; }
          var grid = _pdfGridFor(bbox, zoom);
          if (!grid) { resolve(null); return; }
          var maxTiles = (typeof opts.maxTiles === 'number' && opts.maxTiles > 0) ? opts.maxTiles : 54;
          if (grid.tiles.length > maxTiles) { resolve(null); return; }
          var canvas = document.createElement('canvas');
          if (!canvas || typeof canvas.getContext !== 'function') { resolve(null); return; }
          canvas.width = grid.w * 256 * scale;
          canvas.height = grid.h * 256 * scale;
          var ctx = canvas.getContext('2d');
          if (!ctx) { resolve(null); return; }
          ctx.fillStyle = '#e8edf2';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          var jobs = [];
          for (var ti = 0; ti < grid.tiles.length; ti++) {
            jobs.push(_drawPdfTile(ctx, tile.url, zoom, grid.tiles[ti], grid, scale));
          }
          Promise.all(jobs).then(function () {
            _drawPdfRoute(ctx, pts, grid, zoom, scale);
            try { resolve(canvas.toDataURL('image/png')); }
            catch (_) { resolve(null); }
          }).catch(function () { resolve(null); });
        } catch (_) { resolve(null); }
      });
    }

    window.mapLeaflet = {
      ensureLeaflet: ensureLeaflet,
      createBaseLayer: createBaseLayer,
      activeTileId: activeTileId,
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
      // PR-TF.27: Open-Meteo precipitation overlay
      toggleOmRainLayer: toggleOmRainLayer,
      omRainLayerState: omRainLayerState,
      get omRainUrl() { return OM_RAIN_URL; },
      // PR-TF.7: RainViewer radar overlay
      toggleRainViewerLayer: toggleRainViewerLayer,
      rainViewerLayerState: rainViewerLayerState,
      // PR-TF.2 slices 2–3: GPS breadcrumb trail rendering
      renderGpsTrail: renderGpsTrail,
      clearGpsTrail: clearGpsTrail,
      // PR-TF.3: waypoint sight-line polylines
      renderSightLines: renderSightLines,
      clearSightLines: clearSightLines,
      // offline-map proposal: tile warming + coverage (cache truth)
      routeBbox: routeBbox,
      bboxForPoints: bboxForPoints,
      tilesForBbox: tilesForBbox,
      checkCacheCoverage: checkCacheCoverage,
      warmTilesForBbox: warmTilesForBbox,
      warmRouteTiles: warmRouteTiles,
      isRouteCached: isRouteCached,
      deleteTilesForBbox: deleteTilesForBbox,
      clearRouteCache: clearRouteCache,
      // Stale-layer guard for the shared inline map (every route consumer
      // calls this before drawing its own overlays).
      clearRouteOverlays: clearRouteOverlays,
      renderPdfMapImage: renderPdfMapImage,
    };
    window.ensureLeaflet = ensureLeaflet;
  })();
}
