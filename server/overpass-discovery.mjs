/**
 * server/overpass-discovery.mjs — Phase 25 PR-N
 * ─────────────────────────────────────────────────────────────────────────
 * Real OSM Overpass backend for the `fetchNearbyLocations` RPC.
 *
 * Replaces the Phase 6 safety-net stub in server.js (~line 2748) that
 * returned `[]` for every call. The Discovery tab in
 * `src/views/DialogSavedLocation.html` was showing "No unarchived highlights
 * identified" on every scan because the backend had no landmarks.
 *
 * ## Behaviour
 *
 * Query shape:
 *  - Input: (lat, lon, forceRefresh, radius=10000m, categoryFilter='all')
 *  - Output: Array of plain landmark objects shaped for the dialog:
 *      { name, lat, lon, category, details, wiki? }
 *
 * Category mapping:
 *   'all'      → UNION of all tag selectors; returns mixed categories
 *   'nature'   → viewpoints, peaks, waterfalls, caves, springs (badge: 🟢 #2ecc71)
 *   'tourist'  → campgrounds, picnic sites, attractions, monuments (badge: 🟡 #f1c40f)
 *   'historic' → castles, ruins, archaeological sites, museums (badge: 🟣 #9b59b6)
 *
 * The dialog's `#modalCategoryFilter` dropdown drives `categoryFilter`.
 * Default 'all' is the safe-degradation for legacy 4-arg callers (the
 * dialog updates 5th-arg forward in the same PR).
 *
 * ## Caching
 *
 * In-process Map TTL (6 hours, 256 entries, LRU eviction on overflow).
 * Cache key buckets lat/lon to 3 decimal places (~110m) and
 * radius-to-km. A repeat scan within 110m of the origin at the same
 * radius-tier returns cache without re-querying Overpass.
 *
 * ## Resilience
 *
 *  - `forceRefresh=true` bypasses the cache (both reads AND writes-after).
 *  - HTTP non-2xx → returns cached value if present, otherwise `[]`.
 *  - 12s AbortController timeout → returns `[]` (cached not consulted
 *    on the timeout path; the next call after the TTL will retry fresh).
 *  - JSON.parse failure / missing `elements` → returns `[]`.
 *
 * ## Compliance
 *
 *  - User-Agent header per OSM usage policy (browser fetch implicitly
 *    sends navigator.User-Agent; server-side fetch MUST set one
 *    explicitly or OSM may block).
 *  - `https://overpass-api.de/api/interpreter` endpoint (the public main
 *    instance, free, no key — matches the consumer at src/components/MapView.html:766).
 *  - 10,000 queries/day / 1 GB data/day cap on the same instance: bounded
 *    by the in-process cache so a hot reload + re-scan pattern stays well
 *    under the cap.
 *
 * ## Testing
 *
 * The pure helpers (bbox math, category matcher, element mapper) are
 * unit-testable in isolation. The `globalThis.fetch` indirection
 * (instead of bare `fetch`) is deliberate: tests can stub it via
 * `global.fetch = jest.fn(...)` and the implementation still works.
 */

'use strict';

import { WikiService } from '../src/services/WikiService.mjs';

// ── Public API ──────────────────────────────────────────────────────
export async function fetchNearbyLocations(
  lat,
  lon,
  forceRefresh = false,
  radius = 10000,
  categoryFilter = 'all'
) {
  console.log('[Overpass] 📡 fetchNearbyLocations called — lat:', lat, 'lon:', lon, 'radius:', radius, 'category:', categoryFilter, 'forceRefresh:', forceRefresh);
  // Argument validation (defensive — server/rpc-schemas.js currently
  // sets the entry to `permissive` so any caller shape lands here).
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return [];
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return [];
  if (!Number.isFinite(radius) || radius <= 0 || radius > 200000) return [];
  // Cap radius to avoid a 200km scan returning a continent's worth of
  // data (the dialog already lets the user pick 5/10/25/50/100/200 km —
  // 200km is the dialog-defined upper bound).
  const r = Math.min(radius, 200000);
  const safeCategory = ['all', 'nature', 'tourist', 'historic'].includes(categoryFilter)
    ? categoryFilter
    : 'all';

  // Cache lookup. forceRefresh=true bypasses.
  const cacheKey = makeCacheKey(lat, lon, r, safeCategory);
  console.log('[Overpass] 🔑 Cache key:', cacheKey);
  if (!forceRefresh) {
    const cached = _cacheGet(cacheKey);
    if (cached) { console.log('[Overpass] 💾 Cache HIT — returning', cached.length, 'cached results'); return cached; }
    console.log('[Overpass] ❌ Cache MISS — will query Overpass API');
  }

  // Build OSM bbox from lat/lon + radius
  const { bbox } = computeBbox(lat, lon, r);

  // Build the QL. Single Overpass round-trip per scan — fan-out would
  // help latency marginally but adds N independent requests which
  // counts harder against the OSM 10k/day budget. UNION wins on fairness.
  const qSelectors = selectTagsForCategory(safeCategory);
  if (qSelectors.length === 0) return [];
  // Triple-brace so a future tag selector can include literal {{ }} in
  // its value without colliding with the bbox placeholder.
  // `out center 100;` (NOT `out body`) — `out body` returns only
  // node-id references for ways/relations (no resolved geometry, no
  // bounds, no members), which would make our way/relation center
  // resolution drop them silently. `out center` adds a single
  // `el.center = { lat, lon }` to every way + relation automatically,
  // and is identical to `out body` for nodes (which have lat/lon
  // natively). This collapses the element-mapper way/relation
  // branches to a one-liner.
  // Join with ';' BETWEEN selectors, then append a trailing ';' — Overpass QL
  // requires EVERY statement inside a union block to be semicolon-terminated,
  // including the last one. Without it: "parse error: ';' expected - ')' found".
  const qBody = qSelectors.join(';').replace(/\{\{B\}\}/g, bbox) + ';';
    const query = `[out:json][timeout:25];(${qBody});out center 100;`;
    console.log('[Overpass] 🔨 Built query — selectors:', qSelectors.length, '| bbox:', bbox);
    console.log('[Overpass] 📤 Full query:', query);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    // Use globalThis.fetch instead of bare `fetch` so a test that stubs
    // `global.fetch = jest.fn(...)` picks it up uniformly.
    const fetchFn = (typeof globalThis !== 'undefined' && globalThis.fetch) || fetch;
    const resp = await fetchFn('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        // Pure ASCII UA — OSM usage policy bans buy/random user agent
        // strings. Identify the app + a contact URL so a sysadmin can
        // reach us if our queries abuse the instance.
        'User-Agent': 'TripDialed/1.0 (+https://tripdialed.com; server-side discovery)'
      },
      body: 'data=' + encodeURIComponent(query),
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!resp.ok) {
      console.error('[Overpass] ❌ HTTP error — status:', resp.status, 'statusText:', resp.statusText);
      // Log the response body for debugging (Overpass returns helpful
      // error messages like "parse error: ..." in the body on 400).
      try { var errBody = await resp.text(); console.error('[Overpass] ❌ Response body:', errBody); } catch (_) {}
      console.warn(`[Phase 25] fetchNearbyLocations: Overpass HTTP ${resp.status}; returning cached/empty`);
      const cachedOnError = _cacheGet(cacheKey);
      if (cachedOnError) return cachedOnError;
      return [];
    }

    const data = await resp.json();
    console.log('[Overpass] ✅ HTTP 200 — elements count:', data && data.elements ? data.elements.length : 'MISSING', '| data keys:', data ? Object.keys(data).join(',') : 'null');
    if (!data || !Array.isArray(data.elements) || data.elements.length === 0) {
      console.warn('[Overpass] ⚠️ No elements in response — caching empty result and returning []');
      _cachePut(cacheKey, []);  // Cache empty results too — saves a re-fetch on identical re-scan
      return [];
    }

    console.log('[Overpass] 🔄 Mapping', data.elements.length, 'elements to landmarks…');
    var _namedCount = 0, _skippedNoName = 0, _skippedNoCoords = 0;
    const items = [];
    for (const el of data.elements) {
      // When the caller narrowed to a specific category, we already
      // asked Overpass for ONLY that category's tags. Skip the
      // tag-based re-categorization step (which would mis-classify
      // cross-listed tags like `historic=monument` from the tourist
      // QL bucket) and trust the QL bucket. `categorizeElement` is
      // reserved for the 'all' fan-out where per-element classification
      // is actually meaningful.
      const assignedCategory = (safeCategory !== 'all') ? safeCategory : categorizeElement(el);
      const item = mapElementToItem(el, assignedCategory);
      if (item) { items.push(item); _namedCount++; } else if (!el.tags || !(el.tags.name || el.tags.operator || el.tags.ref)) _skippedNoName++; else _skippedNoCoords++;
      // Hard cap 100 results per scan — matches `out center 100;` cap
      // and keeps the dialog render snappy.
      if (items.length >= 100) break;
    }
    console.log('[Overpass] 📊 Mapped — named:', _namedCount, '| skipped (no name):', _skippedNoName, '| skipped (no coords):', _skippedNoCoords, '| final items:', items.length);
    _cachePut(cacheKey, items);
    return items;
  } catch (e) {
    if (e && e.name === 'AbortError') {
      console.error('[Overpass] ⏰ 12s timeout exceeded — AbortController fired');
      console.warn('[Phase 25] fetchNearbyLocations: Overpass 12s timeout exceeded');
    } else {
      console.error('[Overpass] 💥 fetch failed:', e && e.message, '| name:', e && e.name);
      console.warn(`[Phase 25] fetchNearbyLocations: Overpass fetch failed: ${e?.message || e}`);
    }
    const cachedOnErr = _cacheGet(cacheKey);
    if (cachedOnErr) { console.log('[Overpass] 💾 Falling back to cached result (', cachedOnErr.length, 'items)'); return cachedOnErr; }
    console.warn('[Overpass] ⚠️ No cache fallback — returning []');
    return [];
  }
}

// ── Exports (for unit testing) ──────────────────────────────────────
// The next-block helpers are pure & re-exported so tests can import them
// without spinning up the full fetch machinery.
export {
  computeBbox,
  makeCacheKey,
  _cacheGet,
  _cachePut,
  selectTagsForCategory,
  categorizeElement,
  mapElementToItem,
  _resetCacheForTesting,
  _cacheSize
};

// ── Helpers ─────────────────────────────────────────────────────────

/**
 * Convert lat/lon + radius(m) to OSM bbox: [south, west, north, east].
 * Uses the equirectangular approximation (good enough for radii ≤200km):
 *  - 1 degree of latitude ≈ 111.32 km anywhere on Earth
 *  - 1 degree of longitude ≈ 111.32 km × cos(latitude)
 *
 * The `Math.max(cosLat, 1e-6)` floor avoids a div-by-zero near the
 * poles (cos(90°) = 0 → lonDelta would be Infinity).
 */
function computeBbox(lat, lon, radiusMeters) {
  const latDelta = radiusMeters / 111320;
  const cosLat = Math.max(Math.cos((lat * Math.PI) / 180), 1e-6);
  const lonDelta = radiusMeters / (111320 * cosLat);
  // Round to 6 decimal places (~0.1 m) — Overpass rejects queries with
  // excessive floating-point precision (HTTP 400 Bad Request on bbox
  // coords with 14+ decimal digits). 6 dp ≈ 11 cm at the equator, more
  // than enough for POI discovery within a 200 km radius.
  const rd = function (v) { return Math.round(v * 1e6) / 1e6; };
  const s = rd(lat - latDelta);
  const w = rd(lon - lonDelta);
  const n = rd(lat + latDelta);
  const e = rd(lon + lonDelta);
  return {
    south: s, west: w, north: n, east: e,
    bbox: `${s},${w},${n},${e}`
  };
}

/**
 * Cache-key bucketing. Coordinates rounded to 3 decimal places (≈110m
 * on the equator, scales with latitude so always ≤~110m). Radius bucketed
 * to km so a 10.0km vs 10.1km scan share a cache slot — same content
 * from the user's perspective.
 */
function makeCacheKey(lat, lon, radius, category) {
  const latBucket = (Math.round(lat * 1000) / 1000).toFixed(3);
  const lonBucket = (Math.round(lon * 1000) / 1000).toFixed(3);
  const radiusKm = Math.round(radius / 1000);
  return `${latBucket},${lonBucket},${radiusKm}km,${category}`;
}

// In-process LRU cache. Map iterates in insertion order, so the oldest
// key is the first one returned by `keys().next()`. Re-inserting a
// key on hit bumps it to the most-recently-used tail position.
const _discoveryCache = new Map();
const DISCOVERY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;  // 6 hours (matches MAP gas-astro cadence)
const DISCOVERY_CACHE_MAX = 256;

function _cacheGet(key) {
  const entry = _discoveryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > DISCOVERY_CACHE_TTL_MS) {
    _discoveryCache.delete(key);
    return null;
  }
  // LRU touch — re-insert to bump to tail. Cheap on a Map of <=256 entries.
  _discoveryCache.delete(key);
  _discoveryCache.set(key, entry);
  return entry.results;
}

function _cachePut(key, value) {
  if (_discoveryCache.size >= DISCOVERY_CACHE_MAX) {
    // Drop the oldest (first iterated) entry to make room.
    const oldestKey = _discoveryCache.keys().next().value;
    _discoveryCache.delete(oldestKey);
  }
  _discoveryCache.set(key, { results: value, ts: Date.now() });
}

function _resetCacheForTesting() {
  _discoveryCache.clear();
}

function _cacheSize() {
  return _discoveryCache.size;
}

// ── Category + tag selector tables ─────────────────────────────────

/**
 * OSM tag selectors per dialog category. Each entry is an inline-ready
 * `{{B}}` template that get replaced with the bbox string by the caller.
 * Mirrors the dialog's `modalCategoryFilter` dropdown options (line 308
 * of src/views/DialogSavedLocation.html): nature / tourist / historic / all.
 *
 * Multi-tag features are categorized once at map time via
 * `categorizeElement()` — single QL UNION is cheaper than 3 round-trips.
 */
const _categoryTagSelectors = {
  nature: [
    'node["tourism"="viewpoint"]({{B}})',
    'way["tourism"="viewpoint"]({{B}})',
    'node["natural"="peak"]({{B}})',
    'node["waterway"="waterfall"]({{B}})',
    'way["waterway"="waterfall"]({{B}})',
    'node["natural"="cave_entrance"]({{B}})',
    'node["natural"="spring"]({{B}})',
    'node["natural"="waterfall"]({{B}})'
  ],
  tourist: [
    'node["tourism"="camp_site"]({{B}})',
    'way["tourism"="camp_site"]({{B}})',
    'relation["tourism"="camp_site"]({{B}})',
    'node["tourism"="picnic_site"]({{B}})',
    'node["tourism"="attraction"]({{B}})',
    'way["tourism"="attraction"]({{B}})',
    'relation["tourism"="attraction"]({{B}})',
    'node["historic"="monument"]({{B}})',
    'node["historic"="memorial"]({{B}})'
  ],
  historic: [
    'node["historic"="castle"]({{B}})',
    'way["historic"="castle"]({{B}})',
    'relation["historic"="castle"]({{B}})',
    'node["historic"="ruins"]({{B}})',
    'way["historic"="ruins"]({{B}})',
    'node["historic"="archaeological_site"]({{B}})',
    'way["historic"="archaeological_site"]({{B}})',
    'node["tourism"="museum"]({{B}})',
    'way["tourism"="museum"]({{B}})'
  ]
};

/**
 * Returns the tag-selector list for the given category. For 'all', union
 * all three categories so the upstream get all elements in a single
 * round trip; per-element categorization happens later.
 */
function selectTagsForCategory(category) {
  if (!category || category === 'all') {
    return [
      ..._categoryTagSelectors.nature,
      ..._categoryTagSelectors.tourist,
      ..._categoryTagSelectors.historic
    ];
  }
  return _categoryTagSelectors[category] || [];
}

/**
 * Map an Overpass element to one of the dialog categories. Order matters:
 *  nature first (most specific to hiking), historic next (museums are
 *  interchangeably tagged `historic=museum` or `tourism=museum`), tourist
 *  last. A feature with mixed tags (e.g. a `historic=monument` whose
 *  tagger ALSO marked it `tourism=attraction`) gets bumped to the
 *  "highest value" category by ordering.
 */
function categorizeElement(el) {
  const t = el.tags || {};
  // Nature first
  if (t.tourism === 'viewpoint' || t.natural === 'peak' || t.waterway === 'waterfall' ||
      t.natural === 'cave_entrance' || t.natural === 'spring') return 'nature';
  // Historic next (museums go here even if tagged tourism=museum)
  if (t.historic || t.tourism === 'museum') return 'historic';
  // Tourist last
  if (t.tourism === 'camp_site' || t.tourism === 'picnic_site' || t.tourism === 'attraction' ||
      t.historic === 'monument' || t.historic === 'memorial') return 'tourist';
  // Fallback for items that matched a selector but didn't fit any
  // category (extremely rare; defensive).
  return 'landmark';
}

/**
 * Map a single Overpass element to the dialog item shape. Returns null
 * for elements that can't be addressed (no name, no coordinates).
 *
 * Dialog renderer expects:
 *   { name: string, lat: number, lon: number, category: string,
 *     details: string, wiki?: string }
 *
 * Distances are computed client-side via
 * `window.parent.globalCalculateDistance(ref.lat, ref.lon, item.lat, item.lon)`
 * so we don't pre-compute them here (the renderer also runs during
 * filter / sort operations that change the reference).
 */
function mapElementToItem(el, category) {
  if (!el || !el.tags) return null;
  // No name → can't render meaningfully. Skip silently — Overpass
  // returns some legitimately-anonymous features (e.g. anonymous
  // footways tagged `highway=footway` without name=...).
  const name = el.tags.name || el.tags.operator || el.tags.ref;
  if (!name) return null;

  // Resolve coordinates.
  //   • node: lat/lon direct.
  //   • way, relation: `out center 100;` adds `el.center = { lat, lon }`
  //     (a single representative point) for both types automatically.
  //     The previous `out body` variant required manual centroid math
  //     + bbox-midpoint fallback + member-traversal; `out center`
  //     removes ~25 lines of fragile geometry parsing.
  let lat = null, lon = null;
  if (el.type === 'node' && Number.isFinite(el.lat) && Number.isFinite(el.lon)) {
    lat = el.lat;
    lon = el.lon;
  } else if (el.center && Number.isFinite(el.center.lat) && Number.isFinite(el.center.lon)) {
    lat = el.center.lat;
    lon = el.center.lon;
  }

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  // Compose `details` from informative tags. The dialog renders it as
  // a one-line description in the .place-desc slot. We prefer human-
  // readable tag values over OSM internal identifiers (i.e.
  // "Peak · 1,234m" rather than "el=1234").
  const detailBits = [];
  if (el.tags.ele) detailBits.push(`⛰️ ${el.tags.ele}m`);
  if (el.tags.height && !detailBits.some(b => b.startsWith('⛰️'))) detailBits.push(`📏 ${el.tags.height}m`);
  if (el.tags.tourism === 'camp_site') detailBits.push('🏕️ Campground');
  else if (el.tags.tourism === 'viewpoint') detailBits.push('👁️ Viewpoint');
  else if (el.tags.tourism === 'museum') detailBits.push('🏛️ Museum');
  else if (el.tags.tourism === 'picnic_site') detailBits.push('🧺 Picnic site');
  else if (el.tags.tourism === 'attraction') detailBits.push('🎯 Attraction');
  if (el.tags.historic) {
    const t = String(el.tags.historic).replace(/_/g, ' ');
    detailBits.push(`🪨 ${t.charAt(0).toUpperCase()}${t.slice(1)}`);
  } else if (el.tags.natural === 'peak' && !detailBits.some(b => b.startsWith('⛰️'))) {
    detailBits.push('⛰️ Peak');
  } else if (el.tags.waterway === 'waterfall') {
    detailBits.push('💧 Waterfall');
  } else if (el.tags.natural === 'cave_entrance') {
    detailBits.push('🕳️ Cave');
  } else if (el.tags.natural === 'spring') {
    detailBits.push('💧 Spring');
  }
  if (el.tags.wheelchair === 'yes') detailBits.push('♿ Accessible');
  const details = detailBits.join(' · ') || 'Discovery candidate';

  // Compose `wiki` URL from OSM wikipedia tag or wikidata.
  const wiki = WikiService.buildWikiUrl(el.tags.wikipedia, el.tags.wikidata);

  return {
    name: String(name),
    lat: Number(lat),
    lon: Number(lon),
    // Lowercase for the dialog's cat === 'nature' / 'historic' / 'tourist' comparison.
    category: String(category || 'Landmark').toLowerCase(),
    details,
    wiki
  };
}
