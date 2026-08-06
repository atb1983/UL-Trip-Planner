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
          _favourites = _readLocalStorageFallback();
        }
      } catch (e) {
        console.warn('[appDataStore] preloadAppData — repo.getAll failed, falling back to localStorage:', e && e.message ? e.message : e);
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

  function getGearList() {
    try {
      if (typeof window !== 'undefined') {
        if (Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
        if (raw) {
          var p = JSON.parse(raw);
          if (Array.isArray(p)) {
            window.cachedGearItems = p;
            return p;
          }
        }
      }
    } catch (_) {}
    return [];
  }

  // ── Frozen API ───────────────────────────────────────────────────────────

  return {
    preloadAppData: preloadAppData,
    getFavourites: getFavourites,
    getGearList: getGearList,
    subscribe: subscribe,
    refresh: refresh
  };
})();

if (typeof window !== 'undefined') {
  window.appDataStore = appDataStore;
}
