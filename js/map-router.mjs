/**
 * js/map-router.mjs — Single source of truth for route requests.
 * ============================================================================
 *
 * Before this module two independent routers repeated the same work with
 * different answers (audit F19):
 *
 *   - src/panels/MapPanel.mjs    — `_hasOrsKey` / `_calculateRoute` /
 *                                  `_scheduleAutoRoute` (route builder)
 *   - src/components/MapView.html — `hasOrsKey` / `fetchRoute` /
 *                                  `maybeAutoFireRoute` (trip map modal)
 *
 * They duplicated the key probe, mapped profiles differently (MapView always
 * routed on foot), disagreed about what to do when the ORS key is missing
 * (blocking dialog vs dashed straight line) and disagreed about stale
 * responses (MapView guarded, MapPanel did not). Every one of those is a
 * user-visible inconsistency, so the logic lives here now and both surfaces
 * consume it.
 *
 * API:
 *   MapRouter.MAX_ROUTE_COORDINATES     — server cap (2..50), mirrors the
 *                                         `coordinatesSchema` in
 *                                         server/api/providers.routes.mjs
 *   MapRouter.PROFILES                  — transport mode → ORS profile
 *   MapRouter.hasKey()                  → boolean (status-only DTO)
 *   MapRouter.profileFor(mode, activity) → ORS profile id
 *   MapRouter.exceedsCoordinateCap(n)   → boolean
 *   MapRouter.requestRoute({ coordinates, mode, activity, elevation })
 *                                       → Promise<GeoJSON feature>
 *   MapRouter.fetchElevations(coordinates)
 *                                       → Promise<number[]> (chunked at the
 *                                         server cap; nulls for gaps)
 *   MapRouter.createGuard()             → { begin(), isCurrent(id) }
 *   MapRouter.classifyError(error)      → { code, level, key, fallback }
 *   MapRouter.missingKeyNotice()        → { key, fallback }
 *   MapRouter.drawStraightLineFallback(map, origin, destination) → layer|null
 *   MapRouter.applyMissingKeyPolicy(opts)
 *                                       → { drew, notified } — THE one policy
 *
 * Keep this file free of `import`/`export` statements — the GAS
 * include-pipeline inlines it (same contract as js/units.mjs and
 * js/pace-engine.mjs). Loaded in src/views/index-shell.html next to
 * js/pace-engine.mjs.
 */

(function () {
  'use strict';

  // ── Server contract ───────────────────────────────────────────────
  // server/api/providers.routes.mjs `coordinatesSchema` accepts 2..50
  // points for BOTH /openrouteservice/route and /elevation. The import
  // cap is far higher (RouteImporter.maxWaypoints = 1000), so a long
  // track used to fail with a generic "Could not calculate route." —
  // and the quiet auto-route failed silently (audit F22).
  var MAX_ROUTE_COORDINATES = 50;

  // Transport mode → ORS profile. ORS offers no trail-running profile,
  // so the whole walking family (walk / hike / run / custom) routes on
  // foot-hiking; that mapping is deliberate, not incidental (audit F26).
  var PROFILES = {
    walk: 'foot-hiking',
    hike: 'foot-hiking',
    run: 'foot-hiking',
    cycle: 'cycling-regular',
    car: 'driving-car',
    bus: 'driving-car'
  };

  // Audit F18: the map itself (tiles, location card, saved routes,
  // elevation profiles, offline cache) needs NO key — say so, so the
  // missing-key prompt can never read as "the map needs a key".
  var MISSING_KEY_NOTICE = {
    key: 'panel.map.needApiKey',
    fallback: 'Only the route line needs a key — add a free OpenRouteService key in Preferences → API Keys. The map, tiles and saved routes work without one.'
  };

  // ── Status + profiles ─────────────────────────────────────────────

  function _statusMap() {
    if (typeof window === 'undefined') return {};
    return (window && window.__apiKeyStatus) || {};
  }

  /**
   * True when the server status DTO reports a configured ORS key. The
   * browser never sees the key itself — only this boolean (PR-A3).
   */
  function hasKey() {
    var status = _statusMap();
    return !!(status.openrouteservice && status.openrouteservice.configured);
  }

  /** Activity-only fallback: used when no transport mode is supplied. */
  function activityProfile(activity) {
    var a = String(activity || '').toLowerCase();
    if (a === 'cycling' || a === 'cycle' || a === 'bike' || a === 'bicycle') return PROFILES.cycle;
    if (a === 'driving' || a === 'car' || a === 'bus') return PROFILES.car;
    return PROFILES.walk;   // hiking / walking / running / custom
  }

  /**
   * Resolve the ORS profile for a route request. The explicit transport
   * mode (chosen at Calculate time) wins; the activity refines the
   * walking family and is the only signal when no mode is given.
   */
  function profileFor(mode, activity) {
    var m = String(mode || '').toLowerCase();
    if (PROFILES[m]) return PROFILES[m];
    return activityProfile(activity);
  }

  // ── Coordinate cap ────────────────────────────────────────────────

  function exceedsCoordinateCap(coordinates) {
    var n = Array.isArray(coordinates) ? coordinates.length : (Number(coordinates) || 0);
    return n > MAX_ROUTE_COORDINATES;
  }

  // ── Request plumbing ──────────────────────────────────────────────

  function _api() {
    if (typeof window === 'undefined') return null;
    var api = window.API;
    return (api && typeof api.apiRequest === 'function') ? api : null;
  }

  function _routeError(code, message) {
    var e = new Error(message || code);
    e.code = code;
    return e;
  }

  // ── Request cache: the same route is never paid for twice ─────────
  // Directions themselves are LOCAL — the turn-by-turn steps ride on the
  // applied route's `properties.segments` — so bandwidth is spent when a route
  // is CALCULATED. Asking for the same route again (re-opening a saved route
  // from two surfaces, pressing Calculate twice on an unchanged chain) used to
  // POST the identical request again. Identical requests now share ONE promise
  // and, once resolved, one stored feature (user request 2026-11-19: "cache the
  // directions so if the user requests the directions for the same route we
  // save some bandwidth").
  var ROUTE_CACHE_MAX = 12;
  var ROUTE_CACHE_STORE_KEY = 'map_router_route_cache';
  // One route line is a few kilobytes. This ceiling keeps the STORED copy to a
  // handful of routes and nowhere near the quota; past it the stored copy is
  // dropped while the in-memory cache keeps working.
  var ROUTE_CACHE_BYTES_MAX = 160 * 1024;
  var _routeCache = {};       // key → feature
  var _routeInflight = {};    // key → Promise<feature>
  var _routeCacheHydrated = false;

  /**
   * Identity of a routing request: the resolved profile, the elevation flag and
   * the coordinates rounded to ~1 m. Rounding keeps a re-render producing the
   * same key; a genuinely moved point can never reuse another route's line.
   */
  function _routeCacheKey(o, coords) {
    var parts = [];
    for (var i = 0; i < coords.length; i++) {
      var c = coords[i] || [];
      var lon = Number(c[0]);
      var lat = Number(c[1]);
      parts.push((isFinite(lon) ? lon.toFixed(5) : '') + ',' + (isFinite(lat) ? lat.toFixed(5) : ''));
    }
    return profileFor(o.mode, o.activity) + '|' + (o.elevation !== false ? 'e' : 'n') + '|' + parts.join(';');
  }

  function _routeCacheStore(key, feature) {
    var keys = Object.keys(_routeCache);
    // Bounded: the OLDEST key goes first (insertion order), so a long session
    // cannot grow this without limit.
    if (keys.length >= ROUTE_CACHE_MAX && !_routeCache[key]) delete _routeCache[keys[0]];
    _routeCache[key] = feature;
    _routeCacheWrite();
  }

  /**
   * The route cache SURVIVES A RELOAD (user request 2026-11-19: "persist the
   * route cache across reloads so a saved route never re-costs a request").
   *
   * It is written through the app's OWN storage adapter — TripDialedStorage, the
   * version-prefixed namespace that `resetOwned()` clears — so this is not a
   * second storage contract: a sign-out or reset drops it with everything else.
   * With no adapter (Node harness, private mode) it degrades to the memory cache,
   * never to a bare `localStorage` key.
   */
  function _storage() {
    var s = (typeof window !== 'undefined' && window.TripDialedStorage) || null;
    return (s && typeof s.get === 'function' && typeof s.set === 'function') ? s : null;
  }

  /** A feature the cache may serve: a real coordinate list, nothing else. */
  function _routeCacheFeatureOk(feature) {
    var c = feature && feature.geometry && feature.geometry.coordinates;
    return !!feature && typeof feature === 'object' && Array.isArray(c) && c.length >= 2;
  }

  /** A key this module wrote: `profile|elevation|lon,lat;lon,lat` (5 dp). */
  function _routeCacheKeyOk(key) {
    return typeof key === 'string'
      && /^[a-z-]+\|[en]\|-?\d+\.\d{5},-?\d+\.\d{5}(;-?\d+\.\d{5},-?\d+\.\d{5})+$/.test(key);
  }

  function _routeCacheWrite() {
    var s = _storage();
    if (!s) return;
    var payload = { v: 1, at: Date.now(), entries: _routeCache };
    var text = '';
    try { text = JSON.stringify(payload); } catch (_) { return; }
    if (!text || text.length > ROUTE_CACHE_BYTES_MAX) {
      try { if (typeof s.remove === 'function') s.remove(ROUTE_CACHE_STORE_KEY); } catch (_) {}
      return;
    }
    try { s.set(ROUTE_CACHE_STORE_KEY, payload); } catch (_) { /* quota: memory only */ }
  }

  function _routeCacheHydrate() {
    if (_routeCacheHydrated) return;
    _routeCacheHydrated = true;
    var s = _storage();
    if (!s) return;
    var stored = null;
    try { stored = s.get(ROUTE_CACHE_STORE_KEY, null); } catch (_) { return; }
    if (!stored || stored.v !== 1 || !stored.entries || typeof stored.entries !== 'object') return;
    var keys = Object.keys(stored.entries);
    for (var i = 0; i < keys.length; i++) {
      if (Object.keys(_routeCache).length >= ROUTE_CACHE_MAX) break;
      var key = keys[i];
      var feature = stored.entries[key];
      // Validate BOTH halves: a payload written by a different build — or by
      // anything else sharing storage — must never become a line on the map.
      if (!_routeCacheKeyOk(key) || !_routeCacheFeatureOk(feature)) continue;
      _routeCache[key] = feature;
    }
  }

  /** Drop every cached/in-flight route request (Reset, account change, tests). */
  function clearRouteCache() {
    _routeCache = {};
    _routeInflight = {};
    // Cleared ON PURPOSE: the next request must hit the network rather than
    // re-hydrate the copy this call was asked to forget.
    _routeCacheHydrated = true;
    var s = _storage();
    if (s && typeof s.remove === 'function') {
      try { s.remove(ROUTE_CACHE_STORE_KEY); } catch (_) { /* private mode */ }
    }
  }

  /**
   * POST /providers/openrouteservice/route through the authenticated
   * server adapter and return the first GeoJSON feature.
   *
   * opts.fresh: skip the cache and replace it for this key (a user asking for
   * a genuinely new calculation, e.g. after changing the profile elsewhere).
   * @returns {Promise<object>} feature (geometry.coordinates, properties)
   */
  function requestRoute(opts) {
    var o = opts || {};
    var coords = Array.isArray(o.coordinates) ? o.coordinates : [];
    if (coords.length < 2) {
      return Promise.reject(_routeError('ROUTE_TOO_FEW_POINTS', 'At least two route points are required.'));
    }
    if (coords.length > MAX_ROUTE_COORDINATES) {
      return Promise.reject(_routeError('ROUTE_TOO_MANY_POINTS',
        'Too many route points (' + coords.length + ' of ' + MAX_ROUTE_COORDINATES + ').'));
    }
    var api = _api();
    if (!api) {
      return Promise.reject(_routeError('ROUTING_UNAVAILABLE', 'Routing is temporarily unavailable.'));
    }
    var key = _routeCacheKey(o, coords);
    if (!o.fresh) {
      _routeCacheHydrate();
      if (_routeCache[key]) return Promise.resolve(_routeCache[key]);
      // A second identical request while the first is still in the air joins
      // it instead of sending a duplicate POST.
      if (_routeInflight[key]) return _routeInflight[key];
    }
    var pending = Promise.resolve(api.apiRequest('/providers/openrouteservice/route', 'POST', {
      profile: profileFor(o.mode, o.activity),
      coordinates: coords,
      elevation: o.elevation !== false
    })).then(function (response) {
      var collection = response && response.route;
      var feat = collection && collection.features && collection.features[0];
      if (!feat) throw _routeError('ROUTE_NOT_FOUND', 'No route returned.');
      _routeCacheStore(key, feat);
      return feat;
    });
    // Settle the in-flight slot on BOTH outcomes: a rejected request is never
    // cached (a failure must not become the answer to the next attempt), and a
    // stale entry would make later attempts reuse a dead promise.
    _routeInflight[key] = pending.then(function (feat) {
      delete _routeInflight[key];
      return feat;
    }, function (err) {
      delete _routeInflight[key];
      throw err;
    });
    return _routeInflight[key];
  }

  /**
   * Per-waypoint elevation (Open-Meteo, keyless) in chunks of
   * MAX_ROUTE_COORDINATES so long tracks stop failing the 50-point
   * server cap. Result stays aligned with the input order; gaps are null.
   */
  function fetchElevations(coordinates) {
    var coords = Array.isArray(coordinates) ? coordinates : [];
    if (coords.length < 1) return Promise.resolve([]);
    var api = _api();
    if (!api) return Promise.resolve([]);
    var chunks = [];
    for (var i = 0; i < coords.length; i += MAX_ROUTE_COORDINATES) {
      chunks.push(coords.slice(i, i + MAX_ROUTE_COORDINATES));
    }
    return Promise.all(chunks.map(function (chunk) {
      return Promise.resolve(api.apiRequest('/providers/elevation', 'POST', { coordinates: chunk }))
        .then(function (res) {
          var elevs = (res && res.elevations) || [];
          return chunk.map(function (_c, idx) {
            var v = elevs[idx];
            return (typeof v === 'number' && isFinite(v)) ? v : null;
          });
        })
        .catch(function () {
          // One failed chunk must not lose the others — treat as gaps.
          return chunk.map(function () { return null; });
        });
    })).then(function (parts) {
      var out = [];
      for (var p = 0; p < parts.length; p++) out = out.concat(parts[p]);
      return out;
    });
  }

  // ── Stale-response guard (audit F23) ──────────────────────────────
  // MapPanel used to paint whatever response arrived last, so a slow
  // earlier request could overwrite a newer route. Both routers now share
  // this counter: bump on send, ignore anything that is not the latest.
  function createGuard() {
    var current = 0;
    return {
      begin: function () { current += 1; return current; },
      isCurrent: function (id) { return id === current; },
      invalidate: function () { current += 1; }
    };
  }

  // ── Error taxonomy (audit F25) ────────────────────────────────────
  // Server codes live in server/api/providers.routes.mjs `providerError`.
  // Codes are authoritative; the message match is back-compat for older
  // adapters that only surfaced the text.
  function classifyError(error) {
    var code = (error && error.code) ? String(error.code) : '';
    var message = (error && error.message) ? String(error.message) : '';
    var hay = code + ' ' + message;
    if (code === 'ROUTE_TOO_MANY_POINTS') {
      return { code: 'TOO_MANY_POINTS', level: 'warn', key: 'panel.map.tooManyPoints',
        fallback: 'Too many route points — the router accepts up to 50 waypoints. Split the route or remove stops.' };
    }
    if (code === 'ROUTE_TOO_FEW_POINTS') {
      return { code: 'TOO_FEW_POINTS', level: 'warn', key: 'panel.map.needWaypoints',
        fallback: 'Add at least 2 waypoints to calculate a route' };
    }
    if (code === 'PROVIDER_KEY_MISSING' || hay.indexOf('PROVIDER_KEY_MISSING') !== -1) {
      return { code: 'KEY_MISSING', level: 'warn', key: 'panel.map.keyMissing',
        fallback: 'No OpenRouteService API key is configured for this account.' };
    }
    if (code === 'PROVIDER_AUTH_FAILED' || hay.indexOf('PROVIDER_AUTH_FAILED') !== -1
        || hay.indexOf('Invalid') !== -1) {
      return { code: 'AUTH_FAILED', level: 'error', key: 'panel.map.badApiKey',
        fallback: 'Invalid ORS API key. Update it in Preferences → API Keys.' };
    }
    if (code === 'PROVIDER_RATE_LIMITED' || hay.indexOf('PROVIDER_RATE_LIMITED') !== -1) {
      return { code: 'RATE_LIMITED', level: 'warn', key: 'panel.map.rateLimited',
        fallback: 'The routing service is rate-limited right now — try again in a moment.' };
    }
    if (code === 'OFFLINE') {
      return { code: 'OFFLINE', level: 'warn', key: 'panel.map.routeOffline',
        fallback: 'You are offline — routing needs a connection.' };
    }
    if (code === 'ROUTING_UNAVAILABLE' || code === 'PROVIDER_UNAVAILABLE'
        || hay.indexOf('PROVIDER_UNAVAILABLE') !== -1) {
      return { code: 'UNAVAILABLE', level: 'warn', key: 'panel.map.serviceUnavailable',
        fallback: 'The routing service is unavailable right now — try again shortly.' };
    }
    return { code: 'UNKNOWN', level: 'warn', key: 'panel.map.routeError',
      fallback: 'Could not calculate route.' };
  }

  // ── Missing-key policy (audit F19/F18) ────────────────────────────
  // ONE behaviour for both routers: keep the visual route preview alive
  // (dashed straight line between the endpoints when a map is available)
  // and explain the key requirement exactly once per session with the
  // SAME copy. Nothing blocks the user and nothing fails silently.

  var _notifiedThisSession = false;

  function missingKeyNotice() {
    return MISSING_KEY_NOTICE;
  }

  /**
   * Dashed straight line between two endpoints. Returns the layer (or
   * null when Leaflet/map/endpoints are unavailable) so callers can fit
   * bounds if they want to.
   */
  function drawStraightLineFallback(mapInstance, origin, destination) {
    try {
      // Resolve Leaflet from the window (never a bare global) so the module
      // stays lint-clean and works in every mount context.
      var L = (typeof window !== 'undefined' && window.L) ? window.L : null;
      if (!mapInstance || !L || typeof L.polyline !== 'function') return null;
      if (!origin || !destination) return null;
      var a = [Number(origin.lat), Number(origin.lon)];
      var b = [Number(destination.lat), Number(destination.lon)];
      if (!isFinite(a[0]) || !isFinite(a[1]) || !isFinite(b[0]) || !isFinite(b[1])) return null;
      return L.polyline([a, b], {
        color: '#888',
        weight: 3,
        opacity: 0.7,
        dashArray: '6, 8',
        interactive: false
      }).addTo(mapInstance);
    } catch (_) {
      return null;
    }
  }

  /**
   * Apply the shared missing-key policy.
   *
   * @param {object} opts
   * @param {object} [opts.map]          Leaflet map instance (optional)
   * @param {object} [opts.origin]       { lat, lon }
   * @param {object} [opts.destination]  { lat, lon }
   * @param {Function} [opts.notify]     (level, key, fallback) → void
   * @param {boolean} [opts.draw]        draw the fallback line (default true)
   * @param {boolean} [opts.quiet]       draw but never notify
   * @returns {{ drew: boolean, notified: boolean, layer: object|null }}
   */
  function applyMissingKeyPolicy(opts) {
    var o = opts || {};
    var layer = null;
    if (o.draw !== false) {
      layer = drawStraightLineFallback(o.map, o.origin, o.destination);
    }
    var drew = !!layer;
    var notified = false;
    if (!o.quiet && !_notifiedThisSession) {
      _notifiedThisSession = true;
      notified = true;
      var notice = MISSING_KEY_NOTICE;
      try {
        if (typeof o.notify === 'function') o.notify('info', notice.key, notice.fallback);
        else if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          var text = notice.fallback;
          if (window.globalT) {
            try { text = window.globalT(notice.key) || notice.fallback; } catch (_) { /* fallback */ }
          }
          window.globalShowToast(text, 'info');
        }
      } catch (_) { /* notification is best-effort */ }
    }
    return { drew: drew, notified: notified, layer: layer };
  }

  /** Test seam: reset the once-per-session notification latch. */
  function _resetNoticeLatch() { _notifiedThisSession = false; }

  var MapRouter = {
    MAX_ROUTE_COORDINATES: MAX_ROUTE_COORDINATES,
    PROFILES: PROFILES,
    hasKey: hasKey,
    activityProfile: activityProfile,
    profileFor: profileFor,
    exceedsCoordinateCap: exceedsCoordinateCap,
    requestRoute: requestRoute,
    clearRouteCache: clearRouteCache,
    fetchElevations: fetchElevations,
    createGuard: createGuard,
    classifyError: classifyError,
    missingKeyNotice: missingKeyNotice,
    drawStraightLineFallback: drawStraightLineFallback,
    applyMissingKeyPolicy: applyMissingKeyPolicy,
    _resetNoticeLatch: _resetNoticeLatch
  };

  if (typeof window !== 'undefined') {
    window.MapRouter = MapRouter;
  }

  // CommonJS export for Node test harnesses (same convention as
  // js/units.mjs and js/pace-engine.mjs).
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MapRouter;
  }
})();
