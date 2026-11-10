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
  // These are tiny inline SVGs. They make the Near Events widget and
  // Celestial Outlook panel work offline for the most common event
  // categories, and remove the Wikipedia/Unsplash dependency for types that
  // don't need a photograph.
  //
  // The `celestial/` set is the richer one (lunar vs solar eclipse, the three
  // moon phases, golden hour, the Starlink train, the year wheel) and was
  // SHIPPED but never referenced: the map below matched only the four root
  // files, so every other category fell through the whole chain —
  // Wikipedia `getSummary("Golden Hour (evening)")` is a guaranteed 404, and
  // Unsplash answers '' without an `UNSPLASH_KEY` — and landed on the
  // "No image available" placeholder.
  var _LOCAL_SVG_MAP = {
    eclipse:  '/assets/svg/eclipse.svg',
    meteor:   '/assets/svg/celestial/meteor-shower.svg',
    planet:   '/assets/svg/planet.svg',
    neo:      '/assets/svg/neo.svg',
    // celestial/ — the shipped-but-unwired set, plus golden-hour / satellite /
    // season, which had no asset at all and are the three the placeholder was
    // actually being shown for.
    goldenHour:  '/assets/svg/celestial/golden-hour.svg',
    satellite:   '/assets/svg/celestial/satellite.svg',
    season:      '/assets/svg/celestial/season.svg',
    aurora:      '/assets/svg/celestial/aurora.svg',
    constellation: '/assets/svg/celestial/constellation.svg',
    milkyWay:    '/assets/svg/celestial/milky-way.svg',
    telescope:   '/assets/svg/celestial/telescope.svg',
    newMoon:     '/assets/svg/celestial/new-moon.svg',
    crescentMoon:'/assets/svg/celestial/crescent-moon.svg',
    fullMoon:    '/assets/svg/celestial/full-moon.svg',
    solarEclipse:'/assets/svg/celestial/solar-eclipse.svg',
    lunarEclipse:'/assets/svg/celestial/lunar-eclipse.svg',
    sunrise:     '/assets/svg/celestial/sunrise.svg',
    sunset:      '/assets/svg/celestial/sunset.svg'
  };

  // ORDER IS THE CONTRACT. The first four entries are the app's original,
  // pinned resolutions and keep their existing precedence. After them the
  // matchers run most-specific-first, because several of these categories
  // overlap in an event's own text:
  //   • "Golden Hour (evening)" names a time of day, and the widget pushes a
  //     real `Sunset` event in the same list — golden must win, or the golden
  //     window's detail shows the sunset art and the sunset's own detail shows
  //     something else.
  //   • "New Moon" / "Crescent Moon" / "Full Moon" must be matched by their
  //     phase before any generic moon reading.
  //   • A lunar/solar eclipse still resolves to the pinned generic `eclipse`
  //     asset, because that mapping is established behaviour with tests behind
  //     it; the two specific assets are matched only by their own full names.
  var _LOCAL_SVG_RULES = [
    // The original four, unchanged and in their original order.
    ['eclipse',  /eclipse/],
    ['meteor',   /meteor|shower|perseid|leonid|quadrantid|lyrid|gemini|ursid|orionid|aquariid/],
    ['planet',   /planet|alignment|opposition|conjunction|jupiter|saturn|mars|venus|mercury/],
    ['neo',      /neo|near.earth|asteroid|flyby|2020|2021|2022|2023|2024|2025/],
    // Most specific first.
    ['lunarEclipse', /lunar[ -]?eclipse/],
    ['solarEclipse', /solar[ -]?eclipse/],
    ['goldenHour',   /golden[ -]?hour|\bmagic hour\b/],
    ['newMoon',      /new[ -]?moon|dark moon/],
    ['crescentMoon', /crescent[ -]?moon/],
    ['fullMoon',     /full[ -]?moon/],
    ['milkyWay',     /milky way|galactic core/],
    ['constellation',/constellation/],
    ['aurora',       /aurora|northern lights|southern lights| boreal/],
    ['satellite',    /starlink|satellite|re-?entry|\bpass(es)?\b/],
    ['season',       /solstice|equinox|\bseason(s)?\b/],
    ['sunrise',      /sunrise|dawn/],
    ['sunset',       /sunset|dusk/],
    ['telescope',    /telescope|deep[ -]?sky|nebula|galaxy|cluster/]
  ];

  function _resolveLocalAsset(name, query) {
    var q = String(query || name || '').toLowerCase();
    for (var i = 0; i < _LOCAL_SVG_RULES.length; i++) {
      var key = _LOCAL_SVG_RULES[i][0];
      if (_LOCAL_SVG_MAP[key] && _LOCAL_SVG_RULES[i][1].test(q)) return _LOCAL_SVG_MAP[key];
    }
    return null;
  }

  /**
   * Resolve an image URL for an event via the shared chain:
   * local SVG → cache → optional Wikipedia thumbnail → Unsplash → null.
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
