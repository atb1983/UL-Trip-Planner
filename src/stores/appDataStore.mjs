/**
 * appDataStore.mjs — Shared preload store (Step 1 of data_driven_inversion_plan.md).
 * ================================================================================
 *
 * Minimal initial version: favourites only. Extended in later steps to cover
 * trips, gear library, forecast, and profile (see proposal/data_driven_inversion_plan.md).
 *
 * SINGLETON — one dashboard = one entry screen = one store.
 * No `import` statements — GAS include-pipeline inlines this file, not bundled.
 * Access via `window.appDataStore` (set at the bottom of this file).
 *
 * Pattern mirrors src/panels/FavouritesPanel.mjs (top-level var, window attachment).
 */

var appDataStore = (function () {
  'use strict';

  // ── Private state ────────────────────────────────────────────────────────
  var _favourites = null;   // null = not loaded yet; [] = loaded (empty or populated)
  var _loadPromise = null;  // in-flight promise so concurrent await-ers share one load
  var _subscribers = [];

  // ── Helpers ──────────────────────────────────────────────────────────────

  function _notify() {
    for (var i = 0; i < _subscribers.length; i++) {
      try { _subscribers[i](); } catch (_) { /* subscriber throw shouldn't tank others */ }
    }
  }

  function _readLocalStorageFallback() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem('td_favourite_places');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch (_) { /* defensive */ }
    return [];
  }

  /**
   * Dev-only: seed localStorage with mockup-matching dummy favourites
   * if td_favourite_places is empty. Lets the panel render with real-looking
   * data during development before the MongoDB-backed repo is available.
   * Idempotent — skips if localStorage already has entries.
   */
  function _seedDevFavourites() {
    try {
      if (typeof localStorage === 'undefined') return;
      var existing = localStorage.getItem('td_favourite_places');
      if (existing) {
        var parsed = JSON.parse(existing);
        if (Array.isArray(parsed) && parsed.length > 0) return; // already seeded or user has real data
      }
    } catch (_) { return; }

    var dummy = [
      { id: 'dev-1', name: 'Mt Whitney Trailhead', region: 'Lone Pine', country: 'CA, USA', lat: 36.5786, lon: -118.2923, icon: '⛰️', tags: ['⛰️ Peak', '🏞️ Park'] },
      { id: 'dev-2', name: 'Half Dome · Yosemite', region: 'Yosemite NP', country: 'CA, USA', lat: 37.7459, lon: -119.5332, icon: '🌲', tags: ['🏞️ Park', '🥾 Day hike'] },
      { id: 'dev-3', name: 'Maple Pass Loop', region: 'North Cascades', country: 'WA, USA', lat: 48.4945, lon: -120.7262, icon: '🍂', tags: ['⛰️ Peak', '🍂 Autumn'] },
      { id: 'dev-4', name: 'Enchantments TH', region: 'Wenatchee NF', country: 'WA, USA', lat: 47.4719, lon: -120.7878, icon: '🏕️', tags: ['⛰️ Peak', '🏕️ Permit'] },
      { id: 'dev-5', name: 'Torres del Paine', region: 'Patagonia', country: 'Chile', lat: -51.0152, lon: -73.0915, icon: '🗻', tags: ['🏞️ Park', '🌎 World'] },
      { id: 'dev-6', name: 'Dolomites Alta Via 1', region: 'South Tyrol', country: 'Italy', lat: 46.5383, lon: 12.1374, icon: '⛰️', tags: ['⛰️ Peak', '🇮🇹 Alps'] },
      { id: 'dev-7', name: 'West Coast Trail', region: 'Vancouver Island', country: 'BC, Canada', lat: 48.5833, lon: -124.6500, icon: '🌊', tags: ['🌲 Coastal', '🏕️ Multi-day'] },
      { id: 'dev-8', name: 'Laugavegur Trail', region: 'Highlands', country: 'Iceland', lat: 63.8627, lon: -19.2056, icon: '🌋', tags: ['🌋 Volcanic', '♨️ Hot springs'] },
      { id: 'dev-9', name: 'Zugspitze Summit', region: 'Bavaria', country: 'Germany', lat: 47.4211, lon: 10.9852, icon: '⛰️', tags: ['⛰️ Peak', '🇩🇪 Alps'] },
      { id: 'dev-10', name: 'Overland Track', region: 'Cradle Mountain', country: 'Tasmania, AU', lat: -41.6800, lon: 145.9500, icon: '🦘', tags: ['🏞️ Park', '🦘 Wildlife'] },
      { id: 'dev-11', name: 'GR20 Corsica', region: 'Corsica', country: 'France', lat: 42.1833, lon: 9.0833, icon: '⛰️', tags: ['⛰️ Peak', '🇫🇷 Tough'] },
      { id: 'dev-12', name: 'John Muir Trail', region: 'Sierra Nevada', country: 'CA, USA', lat: 37.2333, lon: -118.6833, icon: '🥾', tags: ['🏞️ Park', '🗺️ Classic'] }
    ];

    try {
      localStorage.setItem('td_favourite_places', JSON.stringify(dummy));
      console.log('[appDataStore] Seeded ' + dummy.length + ' dev favourites into localStorage');
    } catch (_) { /* quota exceeded — no-op */ }
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /**
   * Preload favourites from the canonical repository (async), with a
   * localStorage fallback if the repo isn't available. Idempotent:
   * subsequent calls no-op if data is already loaded OR a load is in-flight.
   * Returns a Promise that resolves when the load completes (or fails).
   *
   * Call this once at boot — before globalMountShell() — so data is warm
   * before the dashboard paints.
   *
   * @returns {Promise<void>}
   */
  async function preloadAppData() {
    if (_favourites !== null) return;       // already loaded
    if (_loadPromise) return _loadPromise;  // load in-flight — return shared promise so concurrent await-ers resolve together

    _loadPromise = (async function () {
      try {
        // Primary: FavoritePlacesRepository singleton (P5.x canonical).
        // getAll() is async (MongoDB-backed); we await it properly instead of
        // calling it synchronously (which always fell through to localStorage).
        var repo = null;
        if (typeof window !== 'undefined') {
          repo = window.FavoritePlacesRepository;
        }
        if (repo && typeof repo.getAll === 'function') {
          var all = await repo.getAll();
          _favourites = Array.isArray(all) ? all : [];
        } else {
          // No repo available — seed dev data into localStorage, then read it back.
          _seedDevFavourites();
          _favourites = _readLocalStorageFallback();
        }
      } catch (e) {
        console.warn('[appDataStore] preloadAppData — repo.getAll failed, falling back to localStorage:', e && e.message ? e.message : e);
        _seedDevFavourites();
        _favourites = _readLocalStorageFallback();
      }

      _notify();
    })();

    // Clear the in-flight reference on settle so a subsequent refresh() can re-load.
    _loadPromise = _loadPromise.then(function () { _loadPromise = null; }, function () { _loadPromise = null; });
    return _loadPromise;
  }

  /**
   * Returns the cached favourites array. If data hasn't been loaded yet,
   * kicks off an async preload (fire-and-forget) and returns []. The next
   * mount after the preload completes will pick up the real data via the
   * subscribe → refresh path.
   *
   * @returns {Array<object>}
   */
  function getFavourites() {
    if (_favourites === null) {
      // Kick off async load (don't await — synchronous getter must return
      // immediately for the HTML builder). Subscribers will fire refresh
      // when the load completes.
      preloadAppData();
      return [];
    }
    return _favourites;
  }

  /**
   * Register a zero-arg callback invoked after preloadAppData() completes
   * or refresh() is called. Typical subscriber: panel.refresh() when the
   * panel is the currently-mounted inspector panel.
   * Returns an unsubscribe function so the panel can clean up on unmount.
   *
   * @param {Function} fn
   * @returns {Function} unsubscribe — call to remove this subscriber
   */
  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    _subscribers.push(fn);
    return function unsubscribe() {
      var idx = _subscribers.indexOf(fn);
      if (idx !== -1) _subscribers.splice(idx, 1);
    };
  }

  /**
   * Re-run preloadAppData() (useful after a user adds/removes a favourite).
   * Invalidates the cache so the next getFavourites() triggers a fresh load.
   *
   * @returns {Promise<void>}
   */
  async function refresh() {
    _favourites = null;  // invalidate
    return preloadAppData();
  }

  // ── Frozen API ───────────────────────────────────────────────────────────

  return {
    preloadAppData: preloadAppData,
    getFavourites: getFavourites,
    subscribe: subscribe,
    refresh: refresh
  };
})();

if (typeof window !== 'undefined') {
  window.appDataStore = appDataStore;
}
