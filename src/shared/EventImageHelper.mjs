/**
 * EventImageHelper.mjs — shared "resolve an event thumbnail" chain.
 * =================================================================
 * Single source of truth for the event→image lookup used by BOTH the
 * Celestial Outlook panel (detail subpanel) and the Near Events widget
 * (event-card tiles), so we never maintain two divergent chains.
 *
 * Chain (in order):
 *   1. Cached hit  — in-memory `window.__celUnsplashCache` hydrated from
 *      localStorage (`cel_img_cache_v1`, bounded to 60 entries, quota-safe).
 *   2. Wikipedia   — `WikiService.getSummary(name)` — the free REST API,
 *      NO API key required (same key-less source MapWidget uses).
 *   3. Unsplash    — `window.cachedRpc('searchUnsplash', query)` when a key
 *      IS configured (1h RPC TTL keeps the 50 req/h free tier in check).
 *   4. null        — every miss/failure resolves to `null` (never throws),
 *      so callers can fall back to an emoji/placeholder gracefully.
 *
 * API:
 *   window.EventImageHelper.resolveEventImage(name, query) → Promise<string|null>
 *     - name:  lookup key for the Wikipedia summary (e.g. event name)
 *     - query: full search string for the Unsplash fallback + cache key
 *
 * NO `import`/`export` statements — GAS include-pipeline gotcha.
 * Window-attached (window.EventImageHelper), loaded before the panels and
 * widgets that consume it (index-shell.html).
 */

(function () {
  'use strict';

  /** localStorage key for the bounded event-image URL cache. */
  var _CACHE_KEY = 'cel_img_cache_v1';
  /** Maximum entries persisted to localStorage (bounded to avoid quota). */
  var _CACHE_MAX = 60;

  /** Load the persisted event-image URL cache (never throws). */
  function _cacheLoad() {
    try {
      var raw = window.localStorage.getItem(_CACHE_KEY);
      if (raw) {
        var obj = JSON.parse(raw);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
      }
    } catch (_) { /* corrupt / unavailable — start fresh */ }
    return {};
  }

  /**
   * Persist the in-memory event-image cache to localStorage, pruning to the
   * most recent _CACHE_MAX entries (object key insertion order preserves
   * recency). Never throws (quota / private-mode safe).
   */
  function _cachePersist(cache) {
    try {
      if (!cache) return;
      var keys = Object.keys(cache);
      if (keys.length > _CACHE_MAX) {
        var excess = keys.length - _CACHE_MAX;
        for (var i = 0; i < excess; i++) delete cache[keys[i]];
      }
      window.localStorage.setItem(_CACHE_KEY, JSON.stringify(cache));
    } catch (_) { /* quota / unavailable — in-memory cache still works */ }
  }

  /**
   * Resolve an image URL for an event via the shared chain:
   * cache → Wikipedia thumbnail (key-less) → Unsplash → null.
   * Results are cached in-memory + persisted so repeat lookups are instant.
   * Never rejects — resolves to `null` on any failure.
   *
   * @param {string} name  — lookup key for the Wikipedia summary
   * @param {string} query — full search string (Unsplash fallback + cache key)
   * @returns {Promise<string|null>}
   */
  function resolveEventImage(name, query) {
    var q = String(query || name || '').trim();
    if (!q) return Promise.resolve(null);

    // Hydrate the in-memory cache once (persisted via _cachePersist below).
    window.__celUnsplashCache = window.__celUnsplashCache || _cacheLoad();
    var cache = window.__celUnsplashCache;

    var key = 'cel_img_' + q.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase().slice(0, 60);
    var cached = cache[key];
    if (cached && typeof cached === 'string') return Promise.resolve(cached);

    var tryUnsplash = function () {
      if (typeof window.cachedRpc !== 'function') return Promise.resolve(null);
      return Promise.resolve(window.cachedRpc('searchUnsplash', q))
        .then(function (imgUrl) {
          if (imgUrl && typeof imgUrl === 'string') {
            cache[key] = imgUrl;
            _cachePersist(cache);
            return imgUrl;
          }
          return null;
        })
        .catch(function () { return null; });
    };

    if (name && window.WikiService && typeof window.WikiService.getSummary === 'function') {
      // Key-less path — the free Wikipedia REST API needs no API key.
      return Promise.resolve(window.WikiService.getSummary(name))
        .then(function (wiki) {
          if (wiki && wiki.thumbnail) {
            cache[key] = wiki.thumbnail;
            _cachePersist(cache);
            return wiki.thumbnail;
          }
          return tryUnsplash();
        })
        .catch(function () { return tryUnsplash(); });
    }
    return tryUnsplash();
  }

  if (typeof window !== 'undefined') {
    window.EventImageHelper = {
      resolveEventImage: resolveEventImage
    };
  }
})();
