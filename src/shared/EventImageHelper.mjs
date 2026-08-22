/**
 * EventImageHelper.mjs — shared "resolve an event thumbnail" chain.
 * =================================================================
 * Single source of truth for the event→image lookup used by BOTH the
 * Celestial Outlook panel (detail subpanel) and the Near Events widget
 * (event-card tiles), so we never maintain two divergent chains.
 *
 * Chain (in order):
 *   1. Local SVG asset — self-hosted data URIs for common astronomy
 *      event types (eclipse, meteor, planet, NEO). Zero network cost,
 *      works offline, instant resolve.
 *   2. Cached hit  — in-memory `window.__celUnsplashCache` hydrated from
 *      localStorage (`cel_img_cache_v1`, bounded to 60 entries, quota-safe).
 *   3. Wikipedia   — `WikiService.getSummary(name)` — the free REST API,
 *      NO API key required (same key-less source MapWidget uses). NEO
 *      catalog designations skip this step because they are not page titles.
 *   4. Unsplash    — `window.cachedRpc('searchUnsplash', query)` when a key
 *      IS configured (1h RPC TTL keeps the 50 req/h free tier in check).
 *   5. null        — every miss/failure resolves to `null` (never throws),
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
  /** Persisted marker for a known miss (prevents repeated 404 lookups). */
  var _MISS = '__cel_img_miss_v1__';
  /** Coalesce concurrent requests for the same normalized image key. */
  var _inFlight = Object.create(null);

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

  function _isUsableUrl(value) {
    if (typeof value !== 'string') return false;
    var trimmed = value.trim();
    return trimmed !== '' && trimmed !== 'null' && trimmed !== 'undefined';
  }

  function _isNeoName(name) {
    return /^\s*(?:NEO\b|Near[- ]Earth Object\b)/i.test(String(name || ''));
  }

  // ── Self-hosted SVG assets for common astronomy event types ─────────
  // These are tiny inline SVGs (all < 1 KB). They make the Near Events
  // widget and Celestial Outlook panel work offline for the most common
  // event categories, and remove the Wikipedia/Unsplash dependency for
  // types that don't need a photograph.
  var _ECLIPSE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0f172a"/><circle cx="256" cy="256" r="90" fill="#fbbf24"/><circle cx="295" cy="256" r="85" fill="#0f172a"/><g stroke="#fbbf24" stroke-width="3" opacity="0.5"><line x1="256" y1="100" x2="256" y2="140"/><line x1="256" y1="372" x2="256" y2="412"/><line x1="100" y1="256" x2="140" y2="256"/><line x1="372" y1="256" x2="412" y2="256"/></g></svg>';
  var _METEOR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0f172a"/><circle cx="370" cy="130" r="10" fill="#fbbf24"/><path d="M370 130 Q300 230 150 370" stroke="#fbbf24" stroke-width="4" fill="none" stroke-linecap="round"/></svg>';
  var _PLANET_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0f172a"/><ellipse cx="256" cy="185" rx="160" ry="28" fill="none" stroke="#94a3b8" stroke-width="14" transform="rotate(-20 256 185)"/><circle cx="256" cy="256" r="80" fill="#3b82f6"/></svg>';
  var _NEO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0f172a"/><path d="M256 140 Q310 120 340 180 Q380 220 350 280 Q310 340 250 330 Q180 320 160 260 Q130 200 180 160 Q210 130 256 140Z" fill="#78716c"/></svg>';

  var _LOCAL_SVG_MAP = {
    eclipse:  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(_ECLIPSE_SVG),
    meteor:   'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(_METEOR_SVG),
    planet:   'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(_PLANET_SVG),
    neo:      'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(_NEO_SVG)
  };

  function _resolveLocalAsset(name, query) {
    var q = String(query || name || '').toLowerCase();
    if (_LOCAL_SVG_MAP.eclipse && /eclipse/.test(q))  return _LOCAL_SVG_MAP.eclipse;
    if (_LOCAL_SVG_MAP.meteor && /meteor|shower|perseid|leonid|quadrantid|lyrid|gemini/.test(q)) return _LOCAL_SVG_MAP.meteor;
    if (_LOCAL_SVG_MAP.planet && /planet|alignment|opposition|conjunction|jupiter|saturn|mars|venus|mercury/.test(q)) return _LOCAL_SVG_MAP.planet;
    if (_LOCAL_SVG_MAP.neo && /neo|near.earth|asteroid|flyby|2020|2021|2022|2023|2024|2025/.test(q)) return _LOCAL_SVG_MAP.neo;
    return null;
  }

  /**
   * Resolve an image URL for an event via the shared chain:
   * local SVG → cache → Wikipedia thumbnail (key-less) → Unsplash → null.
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

    // 1) Local SVG asset — instant, offline-capable, zero network cost.
    var localUrl = _resolveLocalAsset(name, q);
    if (localUrl) return Promise.resolve(localUrl);

    // Hydrate the in-memory cache once (persisted via _cachePersist below).
    window.__celUnsplashCache = window.__celUnsplashCache || _cacheLoad();
    var cache = window.__celUnsplashCache;
    var key = 'cel_img_' + q.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase().slice(0, 60);
    var cached = cache[key];
    if (cached === _MISS) return Promise.resolve(null);
    if (_isUsableUrl(cached)) return Promise.resolve(cached);
    if (_inFlight[key]) return _inFlight[key];

    var finish = function (value) {
      var result = _isUsableUrl(value) ? value : null;
      cache[key] = result || _MISS;
      _cachePersist(cache);
      return result;
    };

    var tryUnsplash = function () {
      if (typeof window.cachedRpc !== 'function') return Promise.resolve(null);
      return Promise.resolve(window.cachedRpc('searchUnsplash', q))
        .then(function (imgUrl) { return _isUsableUrl(imgUrl) ? imgUrl : null; })
        .catch(function () { return null; });
    };

    var resolve = Promise.resolve(null);
    // NEO designations are transient catalog identifiers, not Wikipedia page
    // titles. Skip the REST summary entirely to avoid guaranteed 404s such as
    // /page/summary/NEO:_2020_BK13, then use the image-search fallback.
    if (!_isNeoName(name) && name && WikiService && typeof WikiService.getSummary === 'function') {
      resolve = Promise.resolve(WikiService.getSummary(name))
        .then(function (wiki) {
          return wiki && _isUsableUrl(wiki.thumbnail) ? wiki.thumbnail : tryUnsplash();
        })
        .catch(function () { return tryUnsplash(); });
    } else {
      resolve = tryUnsplash();
    }

    _inFlight[key] = resolve.then(finish).catch(function () { return finish(null); });
    return _inFlight[key].then(function (value) {
      delete _inFlight[key];
      return value;
    }, function (err) {
      delete _inFlight[key];
      throw err;
    });
  }

  if (typeof window !== 'undefined') {
    window.EventImageHelper = {
      resolveEventImage: resolveEventImage
    };
  }
})();
