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
  var _crewMembers = null;  // full crew array cache (Phase 3 full-array sync); null = not loaded
  var _subscribers = [];        // legacy unkeyed subscribers (fire on ANY notify)
  var _keyedSubscribers = {};   // key → [callback] (fire on notify(key) only)

  // ── Helpers ──────────────────────────────────────────────────────────────

  /**
   * Announce a data change (reactive badge system — keyed store).
   * Fires the legacy unkeyed subscribers on ANY notify (backwards compat)
   * and the key-specific subscribers for `key`. Consumers that only care
   * about one domain use subscribe('favourites', fn); consumers that want
   * every change keep using subscribe(fn).
   *
   * @param {string} [key] - optional domain key ('favourites' | 'gear' | ...)
   */
  function notify(key) {
    for (var i = 0; i < _subscribers.length; i++) {
      try { _subscribers[i](); } catch (_) { /* subscriber throw shouldn't tank others */ }
    }
    if (key && _keyedSubscribers[key]) {
      var list = _keyedSubscribers[key].slice();
      for (var j = 0; j < list.length; j++) {
        try { list[j](); } catch (_) { /* subscriber throw shouldn't tank others */ }
      }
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

      notify('favourites');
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
   * Register a callback invoked after preloadAppData() completes or
   * refresh() is called. Overloaded (reactive badge system):
   *
   *   subscribe(fn)          — legacy: fires on ANY notify (backwards compat)
   *   subscribe(key, fn)     — keyed:  fires only on notify(key)
   *
   * Typical subscriber: a panel/widget that refreshes when the data it
   * reads changes. Returns an unsubscribe function so the consumer can
   * clean up on unmount.
   *
   * @param {string|Function} keyOrFn - domain key, or legacy callback
   * @param {Function} [fn] - keyed callback (required when key is a string)
   * @returns {Function} unsubscribe — call to remove this subscriber
   */
  function subscribe(keyOrFn, fn) {
    // Legacy unkeyed signature: subscribe(fn).
    if (typeof keyOrFn === 'function') {
      _subscribers.push(keyOrFn);
      return function unsubscribe() {
        var idx = _subscribers.indexOf(keyOrFn);
        if (idx !== -1) _subscribers.splice(idx, 1);
      };
    }
    // Keyed signature: subscribe('favourites', fn).
    if (typeof keyOrFn !== 'string' || typeof fn !== 'function') return function () {};
    if (!_keyedSubscribers[keyOrFn]) _keyedSubscribers[keyOrFn] = [];
    _keyedSubscribers[keyOrFn].push(fn);
    return function unsubscribe() {
      var list = _keyedSubscribers[keyOrFn];
      if (!list) return;
      var idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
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

  /**
   * Full crew member array (Phase 3 full-array sync — reactive badge
   * system). Lazy-loads the same localStorage lists the Crew panel writes
   * (`crew_explorers_list` + `crew_partners_list`) and caches them.
   * Producers swap the fresh in-memory array in via setCrewMembers() BEFORE
   * notify('crew'), so subscribers re-reading here never see a stale cache.
   *
   * @returns {Array<object>}
   */
  function getCrewMembers() {
    if (Array.isArray(_crewMembers)) return _crewMembers;
    var list = [];
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var rawExp = window.localStorage.getItem('crew_explorers_list');
        if (rawExp) { var e = JSON.parse(rawExp); if (Array.isArray(e)) list = list.concat(e); }
        var rawPrt = window.localStorage.getItem('crew_partners_list');
        if (rawPrt) { var p = JSON.parse(rawPrt); if (Array.isArray(p)) list = list.concat(p); }
      }
    } catch (_) { /* localStorage may be unavailable */ }
    _crewMembers = list;
    return list;
  }

  /**
   * Swap the cached crew array (the array-swap half of the notify pattern).
   * Producers call this with their fresh list BEFORE notify('crew') so
   * subscribers that re-read getCrewMembers() see current data. Defensive:
   * non-array input empties the cache.
   *
   * @param {Array<object>} members
   * @returns {Array<object>} the stored array
   */
  function setCrewMembers(members) {
    _crewMembers = Array.isArray(members) ? members : [];
    return _crewMembers;
  }

  /**
   * Crew member count (Phase 3 — reactive badge system).
   * Delegates to the full-array bucket so the count always reflects the
   * latest swapped-in crew list. Note: before the Crew panel has pushed,
   * this reads the persisted explorer/partner lists; after a push it
   * reflects the panel's in-memory list (which may include the self
   * member) — the same number the rail badge receives via the
   * `crew:changed` bus payload, so the two stay in lockstep.
   *
   * @returns {number}
   */
  function getCrewCount() {
    var members = getCrewMembers();
    return Array.isArray(members) ? members.length : 0;
  }

  /**
   * Gear item count (Phase 3 — reactive badge system).
   * Length of the cached gear list (see getGearList). Count-only getter
   * so keyed 'gear' subscribers have a single source of truth.
   *
   * @returns {number}
   */
  function getGearCount() {
    try {
      var list = getGearList();
      return Array.isArray(list) ? list.length : 0;
    } catch (_) { /* defensive */ }
    return 0;
  }

  // ── Frozen API ───────────────────────────────────────────────────────────

  return {
    preloadAppData: preloadAppData,
    getFavourites: getFavourites,
    getGearList: getGearList,
    getCrewMembers: getCrewMembers,
    setCrewMembers: setCrewMembers,
    getCrewCount: getCrewCount,
    getGearCount: getGearCount,
    subscribe: subscribe,
    notify: notify,
    refresh: refresh
  };
})();

if (typeof window !== 'undefined') {
  window.appDataStore = appDataStore;
}
