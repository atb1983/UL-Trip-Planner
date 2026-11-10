/**
 * src/services/WikiService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Single owner for all Wikipedia API interactions.
 *
 * Provides:
 *   - search(query)            → opensearch API (server-side sync via httpFetch)
 *   - getSummary(title)        → REST page/summary (client-side async fetch)
 *   - buildWikiUrl(tag, wdTag) → URL construction from OSM tags (pure fn)
 *
 * Cache: 24h in-process TTL via createTtlCache. Wikipedia content
 * changes slowly, so 24h is appropriate and prevents redundant calls
 * to the rate-limited public APIs.
 *
 * Replaces:
 *   - JournalService.searchWikipedia()  → WikiService.search()
 *   - MapWidget._fetchWikipedia() → WikiService.getSummary()
 *   - overpass-discovery inline wiki URL formatting → WikiService.buildWikiUrl()
 *
 * Phase 24 — httpFetch (Utils/Net.mjs) used for server-side opensearch.
 * Native fetch used for client-side REST summary (CORS-enabled).
 */

// ES module imports are NOT used here — the GAS include-pipeline
// concatenates files into a single <script type="module"> in
// index-shell.html, and import paths would resolve at runtime
// relative to the HTML URL, not the source file location.
// Instead we resolve createTtlCache from the window global (set by
// Utils/Cache.mjs's included IIFE). httpFetch is only used on the
// server side (Node.js) and is guarded by typeof checks.
var _createTtlCache = (typeof window !== 'undefined' && window.createTtlCache) || null;

var WIKI_CACHE_TTL_S = 86400; // 24 hours
var WIKI_SUMMARY_MISS = '__wiki_summary_miss_v1__';
var wikiCache = _createTtlCache ? _createTtlCache() : {
  get() { return null; },
  put() {},
  clear() {}
};
var wikiSummaryInFlight = Object.create(null);
var wikiThumbInFlight = Object.create(null);

// ── Persistence: the summary cache outlives the page ────────────────────
// `createTtlCache` is memory-only, so every reload asked Wikipedia again for
// the same place — a sheet reopened (or the app refreshed) showed an empty
// Wikipedia block until the lookup landed, even though the answer had been
// fetched minutes earlier. Summaries change slowly, so each result is mirrored
// to one namespaced localStorage key and read back before any request.
//
// Key/owner/shape (AGENTS §4.3): `td_wiki_summary_v1`, owned by this service,
// shape `{ [cacheKey]: { t: epochMs, v: {summary,thumbnail,url} | MISS } }`,
// 24h TTL, oldest entries evicted past WIKI_LS_MAX. `thumbnail` may be a remote
// URL or an inlined data URL so the image works offline once cached. A server
// runtime has no localStorage and simply skips the mirror; the memory cache
// still works.
var WIKI_LS_KEY = 'td_wiki_summary_v1';
var WIKI_LS_MAX = 80;
var _lsStore = null;

function _lsRead() {
  if (_lsStore) return _lsStore;
  _lsStore = {};
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(WIKI_LS_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) _lsStore = parsed;
      }
    }
  } catch (_) { _lsStore = {}; }
  return _lsStore;
}

function _lsWrite(store) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    var keys = Object.keys(store);
    if (keys.length > WIKI_LS_MAX) {
      keys.sort(function (a, b) { return (store[a].t || 0) - (store[b].t || 0); });
      for (var i = 0; i < keys.length - WIKI_LS_MAX; i++) delete store[keys[i]];
    }
    window.localStorage.setItem(WIKI_LS_KEY, JSON.stringify(store));
  } catch (_) { /* private mode / quota — the memory cache still serves */ }
}

function _lsGet(key) {
  var store = _lsRead();
  var entry = store[key];
  if (!entry || typeof entry !== 'object') return null;
  var age = Date.now() - (Number(entry.t) || 0);
  if (!(age >= 0) || age > WIKI_CACHE_TTL_S * 1000) {
    delete store[key];
    _lsWrite(store);
    return null;
  }
  return entry.v == null ? null : entry.v;
}

function _lsPut(key, value) {
  var store = _lsRead();
  store[key] = { t: Date.now(), v: value };
  _lsWrite(store);
}

/**
 * True when `title` is a bare coordinate pair rather than a name.
 *
 * A Wikipedia article is a NAME, and this service is the ONE funnel every
 * caller shares (MapWidget's home/active-trip card, SetLocationPicker's info
 * card, LocationCoordinator's reverse-geocoded label, EventImageHelper,
 * Discovery/Favourites). Several of those labels are coordinates when
 * reverse-geocoding never resolved a real name: GlobalLocationStore stores
 * "(no-server-geocoder) 38.9839, -3.9305", and `_stripName` leaves the pair
 * behind. The browser then asked the server proxy for
 * `?title=38.9840,%20-3.9298`, Wikimedia answered 404, and `providerError`
 * surfaced it as a 502 PROVIDER_UNAVAILABLE — a provider OUTAGE on every
 * render of a perfectly healthy home base. The request can never succeed, so
 * it must not be made.
 *
 * The predicate is NOT re-implemented here. "Is this label coordinates?" has
 * one canonical answer, `GlobalLocationStore.isCoordLikeName` (AGENTS §4.1),
 * reached through the sanctioned `window.globalLocationStore` bridge — the
 * same owner the topbar badge, the picker and MapPanel already consult, so
 * this cannot become a second, disagreeing copy.
 *
 * Fail-open when the bridge is absent: on Node (the overpass enricher, which
 * feeds OSM `name` tags and parsed wiki titles) there is no `window` and no
 * coordinate label, and on the server path the route's own title-shape
 * validation is the enforced boundary.
 */
function _isCoordinateTitle(title) {
  if (typeof window === 'undefined') return false;
  var store = window.globalLocationStore;
  if (!store || typeof store.isCoordLikeName !== 'function') return false;
  try { return store.isCoordLikeName(title) === true; } catch (_) { return false; }
}

function _cacheKeySearch(query, lang) {
  return 'wiki:search:' + String(lang || 'en') + ':' + String(query).toLowerCase().trim();
}

function _cacheKeySummary(title, lang) {
  return 'wiki:summary:' + String(lang || 'en') + ':' + String(title).toLowerCase().trim();
}

export const WikiService = {
  /**
   * Search Wikipedia via opensearch API.
   * Server-side: uses httpFetch (sync, curl-based).
   * Returns the first result URL string, or empty string on miss/failure.
   *
   * @param {string} query
   * @param {string} [lang='en'] - Wikipedia language code; the opensearch
   *   API is queried against lang.wikipedia.org.
   * @returns {string}
   */
  search(query, lang) {
    const language = (lang && typeof lang === 'string' && /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(lang)) ? lang.toLowerCase() : 'en';
    if (!query || typeof query !== 'string') return '';
    const cacheKey = _cacheKeySearch(query, language);
    const cached = wikiCache.get(cacheKey);
    if (cached !== null) return cached;

    const encodedQuery = encodeURIComponent(query);
    const url = 'https://' + language + '.wikipedia.org/w/api.php?action=opensearch&search='
      + encodedQuery + '&limit=1&format=json';

    try {
      // httpFetch is only available on the server (Node.js) where
      // window.httpFetch may be set. Import was removed because ES
      // module imports fail when the file is included in a browser
      // <script type="module"> (relative URL resolution issue).
      if (typeof window === 'undefined' || typeof window.httpFetch !== 'function') return '';
      const response = window.httpFetch(url, { muteHttpExceptions: true });
      const data = JSON.parse(response.getContentText());
      if (data && Array.isArray(data[3]) && data[3].length > 0) {
        const result = data[3][0];
        wikiCache.put(cacheKey, result, WIKI_CACHE_TTL_S);
        return result;
      }
    } catch (e) {
      console.error('> [WIKI] search failed:', e.message);
    }
    return '';
  },

  /**
   * Get Wikipedia page summary via REST API.
   * Client-side: native fetch (CORS-enabled).
   * Server-side: httpFetch fallback.
   * Returns { summary, thumbnail, url } or null on miss/failure.
   *
   * @param {string} title
   * @param {string} [lang='en'] - Wikipedia language code (e.g. 'es'). The
   *   summary + thumbnail are fetched from lang.wikipedia.org; cache keys
   *   include the language so en/es summaries never collide.
   * @returns {Promise<{summary: string, thumbnail: string, url: string}|null>}
   */
  getSummary(title, lang) {
    const language = (lang && typeof lang === 'string' && /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(lang)) ? lang.toLowerCase() : 'en';
    if (!title || typeof title !== 'string') return Promise.resolve(null);
    // Fail closed on a coordinate label: there is no article for it, so issue
    // no request at all. Deliberately NOT cached — the answer is a local
    // string check, so a repeat call costs nothing and a later fix to the
    // name needs no cache purge.
    if (_isCoordinateTitle(title)) return Promise.resolve(null);
    const cacheKey = _cacheKeySummary(title, language);
    const cached = wikiCache.get(cacheKey);
    if (cached === WIKI_SUMMARY_MISS) return Promise.resolve(null);
    if (cached !== null) return Promise.resolve(cached);
    // A summary persisted by an earlier page load is a HIT: no request, and no
    // empty Wikipedia block while a lookup the device already has travels.
    const stored = _lsGet(cacheKey);
    if (stored === WIKI_SUMMARY_MISS) {
      wikiCache.put(cacheKey, WIKI_SUMMARY_MISS, WIKI_CACHE_TTL_S);
      return Promise.resolve(null);
    }
    if (stored !== null) {
      wikiCache.put(cacheKey, stored, WIKI_CACHE_TTL_S);
      return Promise.resolve(stored);
    }
    if (wikiSummaryInFlight[cacheKey]) return wikiSummaryInFlight[cacheKey];

    const encoded = encodeURIComponent(title.replace(/\s+/g, '_'));
    const url = 'https://' + language + '.wikipedia.org/api/rest_v1/page/summary/' + encoded;

    const doFetch = () => {
      // httpFetch server-side path (guarded — import was removed
      // for browser compatibility).
      if (typeof window !== 'undefined' && typeof window.httpFetch === 'function') {
        try {
          const response = window.httpFetch(url, { muteHttpExceptions: true });
          if (response.getResponseCode() !== 200) return null;
          const data = JSON.parse(response.getContentText());
          return _parseSummary(data);
        } catch (e) {
          console.error('> [WIKI] getSummary failed:', e.message);
          return null;
        }
      }
      // Browser path: Wikipedia's REST API rejects a browser preflight that
      // carries a custom User-Agent (CORS: header 'user-agent' is not
      // allowed). Route through the server-owned proxy so the fetch is
      // server-side (proper UA per Wikimedia policy) and the client only
      // ever talks to its own origin.
      if (typeof window !== 'undefined' && window.location &&
          typeof window.location.origin === 'string' && window.location.origin) {
        return fetch(window.location.origin + '/api/providers/wikipedia/summary?title='
            + encodeURIComponent(title) + '&lang=' + encodeURIComponent(language), {
          headers: { 'Accept': 'application/json' },
          credentials: 'same-origin',
        })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (data) {
            if (!data || !data.summary) return null;
            return { summary: data.summary, thumbnail: data.thumbnail || '', url: data.url || '' };
          })
          .catch(function () { return null; });
      }
      // Server-side fetch path (Node): Wikimedia requires a descriptive
      // User-Agent, which only a non-browser runtime may set.
      return fetch(url, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)',
          'Api-User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)'
        }
      })
        .then(function(res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(_parseSummary)
        .catch(function() { return null; });
    };

    // Cache both hits and misses. A 404 is a valid, known outcome—not a
    // reason to retry the same page on every widget render.
    const sharedRequest = Promise.resolve()
      .then(doFetch)
      .then(_inlineSummaryThumbnail)
      .then(function(result) {
        wikiCache.put(cacheKey, result || WIKI_SUMMARY_MISS, WIKI_CACHE_TTL_S);
        _lsPut(cacheKey, result || WIKI_SUMMARY_MISS);
        return result;
      })
      .catch(function() {
        wikiCache.put(cacheKey, WIKI_SUMMARY_MISS, WIKI_CACHE_TTL_S);
        _lsPut(cacheKey, WIKI_SUMMARY_MISS);
        return null;
      });
    wikiSummaryInFlight[cacheKey] = sharedRequest;
    return sharedRequest.then(function(result) {
      if (wikiSummaryInFlight[cacheKey] === sharedRequest) delete wikiSummaryInFlight[cacheKey];
      return result;
    });
  },

  /**
   * The summary this device ALREADY holds, synchronously — or null.
   *
   * A surface that renders a place can ask this before painting so a cached
   * extract appears on the first frame instead of after a request (the
   * place-details sheet, opened a second time, used to show nothing until the
   * lookup landed). Memory first, then the persisted mirror.
   *
   * @param {string} title
   * @param {string} [lang='en']
   * @returns {{summary: string, thumbnail: string, url: string}|null}
   */
  getCachedSummary(title, lang) {
    const language = (lang && typeof lang === 'string' && /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(lang)) ? lang.toLowerCase() : 'en';
    if (!title || typeof title !== 'string') return null;
    if (_isCoordinateTitle(title)) return null;
    const cacheKey = _cacheKeySummary(title, language);
    let cached = wikiCache.get(cacheKey);
    if (cached === null) cached = _lsGet(cacheKey);
    if (cached === null || cached === WIKI_SUMMARY_MISS || !cached) return null;
    return cached;
  },

  /**
   * Build a Wikipedia URL from OSM wikipedia=lang:Title tag or wikidata Q-id.
   * Pure function — no network, no side effects.
   *
   * @param {string} [osmWikiTag] - e.g. "en:Yosemite_Valley"
   * @param {string} [wikidataTag] - e.g. "Q12345"
   * @returns {string|null}
   */
  buildWikiUrl(osmWikiTag, wikidataTag) {
    if (osmWikiTag && typeof osmWikiTag === 'string') {
      const idx = osmWikiTag.indexOf(':');
      const lang = (idx > 0 ? osmWikiTag.substring(0, idx) : 'en').toLowerCase();
      const title = (idx > 0 ? osmWikiTag.substring(idx + 1) : osmWikiTag)
        .replace(/ /g, '_');
      return 'https://' + lang + '.wikipedia.org/wiki/'
        + encodeURIComponent(title);
    }
    if (wikidataTag && /^Q\d+$/i.test(wikidataTag)) {
      return 'https://www.wikidata.org/wiki/' + wikidataTag;
    }
    return null;
  },

  /**
   * Clear the Wikipedia cache. Useful for force-refresh scenarios.
   */
  clearCache() {
    wikiCache.clear && wikiCache.clear ? wikiCache.clear() : null;
    _lsStore = {};
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(WIKI_LS_KEY);
      }
    } catch (_) { /* storage unavailable — nothing persisted to clear */ }
  }
};

function _parseSummary(data) {
  if (!data || data.type === 'disambiguation' || !data.extract) return null;
  return {
    summary: data.extract || '',
    thumbnail: (data.thumbnail && data.thumbnail.source) || '',
    url: (data.content_urls && data.content_urls.desktop && data.content_urls.desktop.page) || ''
  };
}

function _inlineSummaryThumbnail(result) {
  if (!result || !result.thumbnail || typeof result.thumbnail !== 'string') return result;
  var src = result.thumbnail;
  if (src.indexOf('data:') === 0) return result;
  // Offline/cached reuse: keep the remote URL rather than failing the summary.
  if (typeof fetch !== 'function' || typeof FileReader === 'undefined' || typeof Blob === 'undefined') return result;
  if (wikiThumbInFlight[src]) return wikiThumbInFlight[src].then(function (dataUrl) {
    if (!dataUrl) return result;
    return { summary: result.summary || '', thumbnail: dataUrl, url: result.url || '' };
  }).catch(function () { return result; });
  wikiThumbInFlight[src] = Promise.resolve().then(function () {
    return fetch(src, { mode: 'cors', credentials: 'omit' });
  }).then(function (res) {
    if (!res || !res.ok) throw new Error('thumb ' + (res && res.status));
    return res.blob();
  }).then(function (blob) {
    if (!blob || !blob.size || blob.size > 300000) return null;
    return new Promise(function (resolve) {
      try {
        var fr = new FileReader();
        fr.onload = function () { resolve(typeof fr.result === 'string' ? fr.result : null); };
        fr.onerror = function () { resolve(null); };
        fr.readAsDataURL(blob);
      } catch (_) { resolve(null); }
    });
  }).catch(function () { return null; }).then(function (dataUrl) {
    try { delete wikiThumbInFlight[src]; } catch (_) {}
    return dataUrl || null;
  });
  return wikiThumbInFlight[src].then(function (dataUrl) {
    if (!dataUrl) return result;
    return { summary: result.summary || '', thumbnail: dataUrl, url: result.url || '' };
  }).catch(function () { return result; });
}
