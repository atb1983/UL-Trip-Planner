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
 *  - A scan wider than OVERPASS_TILE_RADIUS_M is split into a disjoint grid of
 *    bboxes queried in small waves (one mirror per tile); the merged result is
 *    deduped, filtered to the requested circle and ranked by distance.
 *  - `forceRefresh=true` bypasses the cache (both reads AND writes-after).
 *  - HTTP non-2xx → tries next endpoint, returns cached value if all fail, then `[]`.
 *  - 20s AbortController timeout per endpoint attempt.
 *  - Two public Overpass endpoints (kumi.systems primary — faster; overpass-api.de fallback).
 *  - JSON.parse failure / missing `elements` → returns `[]`.
 *
 * ## Compliance
 *
 *  - User-Agent header per OSM usage policy (browser fetch implicitly
 *    sends navigator.User-Agent; server-side fetch MUST set one
 *    explicitly or OSM may block).
 *  - Primary: `https://overpass.kumi.systems/api/interpreter`
 *    Fallback: `https://overpass-api.de/api/interpreter`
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

import { createRequire } from 'node:module';
import { WikiService } from '../src/services/WikiService.mjs';

// PR-R1.6: the unified external-provider transport lives in the CJS module
// server/external-http.js (bounded timeout, response-size cap, jittered
// retries, redacted logging, stable error codes). This ESM module loads it
// via createRequire so the whole server shares one transport policy.
const require = createRequire(import.meta.url);
const { externalFetch } = require('./external-http.js');
const { logOperationalEvent } = require('./operational-log.js');
const OVERPASS_MAX_BYTES = 10 * 1024 * 1024; // Overpass area scans can be large

// ── Overpass endpoints ──────────────────────────────────────────────
// Primary: official Overpass API server. Fallbacks: lz4 instance & Swiss mirror.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];
// `overpass.osm.ch` is deliberately absent: it is a Switzerland-only extract,
// and it answers a Spanish bbox with HTTP 200 and zero elements. That looked
// like a successful scan and ended every search with "no landmarks".
//
// Each mirror gets its own short cap and they run in parallel, so the whole
// provider phase is bounded by one timeout instead of 4 x (timeout + retry).
// The RPC client gives up after 60 s (js/api.service.mjs); the old sequential
// fan-out could spend 120 s here and guarantee that timeout.
const OVERPASS_TIMEOUT_MS = 7000;

// ── Mirror cooldown (the budget, not the clock) ───────────────────────
// The public Overpass instances rate-limit per IP, and answering that with
// another three parallel requests on the NEXT scan is how a throttled client
// stays throttled (the reported "Limited scan — the map provider is
// unavailable" toast). A mirror that REFUSED us is benched instead of being
// asked again: the remaining mirrors take the scan, and a single healthy mirror
// means a single request instead of a full fan-out. Only a throttle/outage is
// benched — a 400 is our query's fault and a network blip is the route's, and
// cooling those would take a working mirror out of service.
const OVERPASS_COOLDOWN_MS = 5 * 60 * 1000;
const OVERPASS_THROTTLE_COOLDOWN_MS = 15 * 60 * 1000;
const _mirrorCooldownUntil = new Map();

/** Why this attempt should bench the mirror for a while, or '' for "do not". */
function _mirrorCooldownReason(err) {
  const code = String((err && (err.code || err.name)) || '');
  const status = Number(err && err.status) || 0;
  if (status === 429 || code === 'HTTP_429') return 'throttled';
  if (code === 'HTTP_5XX' || status >= 500) return 'outage';
  if (code === 'TIMEOUT' || code === 'TOO_LARGE') return 'outage';
  return '';
}

/** Bench a mirror after a refused attempt (no-op for our own bad queries). */
function _noteMirrorFailure(endpoint, err) {
  const reason = _mirrorCooldownReason(err);
  if (!reason) return '';
  const ms = reason === 'throttled' ? OVERPASS_THROTTLE_COOLDOWN_MS : OVERPASS_COOLDOWN_MS;
  const until = Date.now() + ms;
  const was = _mirrorCooldownUntil.get(endpoint) || 0;
  if (until > was) _mirrorCooldownUntil.set(endpoint, until);
  return reason;
}

/** A mirror that answered is healthy again — clear its bench at once. */
function _noteMirrorSuccess(endpoint) {
  if (_mirrorCooldownUntil.delete(endpoint)) return true;
  return false;
}

/**
 * The mirrors this scan may ask. Every one of them while all are healthy; the
 * healthy subset while some are benched; ALL of them when nothing is (a scan
 * with no provider would be worse than one extra request — the bench is a
 * budget hint, not a hard gate).
 */
function _healthyEndpoints(now) {
  const at = Number(now) || Date.now();
  const ok = OVERPASS_ENDPOINTS.filter(function (endpoint) {
    return (_mirrorCooldownUntil.get(endpoint) || 0) <= at;
  });
  return ok.length ? ok : OVERPASS_ENDPOINTS.slice();
}

// Wide scans are TILED. One query over a ~200 km square does not come back
// inside the provider cap, which is why the 100 km radius option used to spin
// until the 60 s RPC client gave up and then answered nothing (measured: a
// 10 km scan answered in ~50 s, 100 km never answered). Above this radius the
// square is split into a grid whose cells are small enough for one mirror to
// answer, and the pieces are merged back into one ranked list. Below it, one
// query still wins: fewer requests is better for the public API's budget.
const OVERPASS_TILE_RADIUS_M = 30000;
const OVERPASS_MAX_GRID = 4;          // 4×4 = 16 tiles at the 100 km top tier
const OVERPASS_TILE_CONCURRENCY = 4;  // 4 waves × 7 s stays inside 60 s

// ── Public API ──────────────────────────────────────────────────────
export async function fetchNearbyLocations(
  lat,
  lon,
  forceRefresh = false,
  radius = 10000,
  categoryFilter = 'all'
) {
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
  if (!forceRefresh) {
    const cached = _cacheGet(cacheKey);
    if (cached) return cached;
  }

  const qSelectors = selectTagsForCategory(safeCategory);
  if (qSelectors.length === 0) return [];

  const startedAt = Date.now();
  // ONE round-trip while the box is small; a wide box is tiled (see
  // OVERPASS_TILE_RADIUS_M). The two paths share the query builder, so a
  // selector added to one is sent by both.
  const wide = r > OVERPASS_TILE_RADIUS_M;
  const scan = wide
    ? await _fetchTiledElements(lat, lon, r, qSelectors)
    : await _fetchSingleElements(qSelectors, computeBbox(lat, lon, r).bbox);
  var lastError = scan.error || null;
  var rawElements = (Array.isArray(scan.elements) && scan.elements.length) ? scan.elements : null;

  if (rawElements) {
    var items = [];
    var seenItems = {};
    for (var ei = 0; ei < rawElements.length; ei++) {
      var el = rawElements[ei];
      var assignedCategory = (safeCategory !== "all") ? safeCategory : categorizeElement(el);
      var item = mapElementToItem(el, assignedCategory);
      if (!item) continue;
      // Tiles share borders, and OSM often carries one feature as a node AND
      // the way around it: dedupe on identity, not on element id alone.
      var itemKey = item.name + '@' + item.lat.toFixed(5) + ',' + item.lon.toFixed(5);
      if (seenItems[itemKey]) continue;
      seenItems[itemKey] = true;
      items.push(item);
    }
    if (items.length) {
      // BOTH paths rank now. A bbox's corners and Overpass's own element order
      // are not a distance order, so the old "first 100 elements" was an
      // arbitrary 100 — which is why a city scan looked like it never changed.
      items = _rankAndLimit(items, lat, lon, r);
    }

    if (items.length) {
      // Wikipedia lookups are the slow tail (they rate-limit aggressively).
      // Enrich the first few within a 10 s budget instead of touring every
      // item and blowing the client timeout with nothing to show.
      await _enrichWithWikipedia(items, 8, lat, lon, Date.now() + 10000);

      var wikiTagged = 0, withImage = 0, withDesc = 0;
      for (var di = 0; di < items.length; di++) {
        if (items[di].wiki) wikiTagged++;
        if (items[di].image) withImage++;
        if (items[di].desc) withDesc++;
      }
      logOperationalEvent({
        event: "discovery_fetch_ok",
        code: "OK",
        data: {
          category: categoryFilter,
          radius: radius,
          tiles: scan.tileCount,
          total: items.length,
          wikiTagged: wikiTagged,
          withImage: withImage,
          withDesc: withDesc,
          cached: false,
          elapsedMs: Date.now() - startedAt
        }
      });

      _cachePut(cacheKey, items);
      return items;
    }
  }

  // Overpass had nothing usable — try a different provider before giving up.
  // The fallback has its own 12 s cap: it used to be reachable only after
  // both Overpass phases, which the client never waited for. A wide scan
  // samples the circle with several geosearch requests (the API caps each at
  // 10 km), so the budget has to cover a few waves — still far inside the
  // 60 s RPC client timeout.
  try {
    var geoFallbacks = await Promise.race([
      _fetchWikipediaGeosearch(lat, lon, r, _regionLangFor(lat, lon), Date.now() + 11000),
      new Promise(function (resolve) { setTimeout(function () { resolve([]); }, 12000); })
    ]);
    if (geoFallbacks && geoFallbacks.length) {
      _cachePut(cacheKey, geoFallbacks);
      return geoFallbacks;
    }
  } catch (_) { /* fall through to cached/empty */ }

  logOperationalEvent({
    event: "discovery_provider_failed",
    code: lastError || "PROVIDER_ERROR",
    data: { endpointCount: OVERPASS_ENDPOINTS.length, cacheFallback: _cacheGet(cacheKey) !== null, elapsedMs: Date.now() - startedAt },
  });
  var cachedOnErr = _cacheGet(cacheKey);
  if (cachedOnErr) return cachedOnErr;
  return [];
  }

// ── Exports (for unit testing) ──────────────────────────────────────
// The next-block helpers are pure & re-exported so tests can import them
// without spinning up the full fetch machinery.
export {
  computeBbox,
  computeTiles,
  _distanceKm,
  _rankAndLimit,
  _spreadByBand,
  OVERPASS_TILE_RADIUS_M,
  makeCacheKey,
  _cacheGet,
  _cachePut,
  selectTagsForCategory,
  categorizeElement,
  mapElementToItem,
  _regionLangFor,
  _geosearchCenters,
  _wikiLangFromUrl,
  _wikiTitleFromUrl,
  _searchWikipediaTitle,
  _enrichWithWikipedia,
  _resetCacheForTesting,
  _cacheSize,
  OVERPASS_COOLDOWN_MS,
  OVERPASS_THROTTLE_COOLDOWN_MS,
  _mirrorCooldownUntil,
  _mirrorCooldownReason,
  _noteMirrorFailure,
  _noteMirrorSuccess,
  _healthyEndpoints
};

// ── Helpers ─────────────────────────────────────────────────────────

/**
 * The QL for one bbox. In ONE place because both scan paths must send the same
 * selectors and the same output clause.
 *
 * Triple-brace so a future tag selector can include literal {{ }} in
 * its value without colliding with the bbox placeholder.
 *
 * `out center 100;` (NOT `out body`) — `out body` returns only
 * node-id references for ways/relations (no resolved geometry, no
 * bounds, no members), which would make our way/relation center
 * resolution drop them silently. `out center` adds a single
 * `el.center = { lat, lon }` to every way + relation automatically,
 * and is identical to `out body` for nodes (which have lat/lon
 * natively). This collapses the element-mapper way/relation
 * branches to a one-liner.
 *
 * Join with ';' BETWEEN selectors, then append a trailing ';' — Overpass QL
 * requires EVERY statement inside a union block to be semicolon-terminated,
 * including the last one. Without it: "parse error: ';' expected - ')' found".
 */
function _buildQuery(qSelectors, bbox) {
  const qBody = qSelectors.join(';').replace(/\{\{B\}\}/g, bbox) + ';';
  return `[out:json][timeout:25];(${qBody});out center 100;`;
}

/**
 * One query for the WHOLE square: every mirror is asked at once and the first
 * non-empty answer wins. An empty 200 is NOT a successful scan (see the
 * endpoint list above), so it is skipped rather than cached as "nothing
 * nearby".
 */
async function _fetchSingleElements(qSelectors, bbox) {
  const query = _buildQuery(qSelectors, bbox);
  // ONLY THE MIRRORS THAT ARE STILL ANSWERING US (see the cooldown block): the
  // fan-out is one request per mirror, so a bench is a request not spent against
  // a provider that already refused this client.
  const attempts = await Promise.allSettled(
    _healthyEndpoints().map(function (endpoint) {
      return _fetchOverpassQuery(endpoint, query).then(function (elements) {
        _noteMirrorSuccess(endpoint);
        return elements;
      }, function (err) {
        _noteMirrorFailure(endpoint, err);
        throw err;
      });
    })
  );
  const picked = _firstNonEmptyResult(attempts);
  return { elements: picked.elements, error: picked.error, tileCount: 1 };
}

/** First non-empty mirror result, plus the last provider error seen. */
function _firstNonEmptyResult(attempts) {
  var lastError = null;
  var elements = null;
  for (var ai = 0; ai < attempts.length; ai++) {
    var attempt = attempts[ai];
    if (attempt.status === "rejected") {
      lastError = (attempt.reason && (attempt.reason.code || attempt.reason.name)) || "provider_error";
      continue;
    }
    if (Array.isArray(attempt.value) && attempt.value.length > 0) {
      elements = attempt.value;
      break;
    }
  }
  return { elements: elements, error: lastError };
}

/**
 * Wide-radius scan. The square is split into disjoint tiles and queried in
 * small waves, ONE mirror per tile — a 16-tile scan must not become 48
 * requests against the public API. A failed tile loses that tile, never the
 * whole scan: the remaining tiles still describe the area.
 */
async function _fetchTiledElements(lat, lon, radius, qSelectors) {
  const tiles = computeTiles(lat, lon, radius, OVERPASS_TILE_RADIUS_M);
  var merged = [];
  var seen = new Set();
  var lastError = null;
  var answeredTiles = 0;
  for (var i = 0; i < tiles.length; i += OVERPASS_TILE_CONCURRENCY) {
    var wave = tiles.slice(i, i + OVERPASS_TILE_CONCURRENCY);
    // One mirror per tile, drawn from the mirrors still answering (see the
    // cooldown block) — a 16-tile scan must not become 48 requests, and a
    // throttled mirror must not be handed the next wave.
    var endpointsNow = _healthyEndpoints();
    var results = await Promise.allSettled(wave.map(function (tile, k) {
      var endpoint = endpointsNow[(i + k) % endpointsNow.length];
      return _fetchOverpassQuery(endpoint, _buildQuery(qSelectors, tile.bbox))
        .then(function (elements) {
          _noteMirrorSuccess(endpoint);
          return { elements: elements || [] };
        }, function (err) {
          _noteMirrorFailure(endpoint, err);
          throw err;
        });
    }));
    for (var wi = 0; wi < results.length; wi++) {
      var result = results[wi];
      if (result.status === "rejected") {
        lastError = (result.reason && (result.reason.code || result.reason.name)) || "provider_error";
        continue;
      }
      var elements = result.value.elements || [];
      if (elements.length) answeredTiles++;
      for (var ei = 0; ei < elements.length; ei++) {
        var el = elements[ei];
        // Tiles share borders, so the same OSM object can arrive twice.
        var key = (el && el.id != null) ? String(el.type || '') + ':' + String(el.id) : '';
        if (key) {
          if (seen.has(key)) continue;
          seen.add(key);
        }
        merged.push(el);
      }
    }
  }
  return { elements: merged, error: lastError, tileCount: tiles.length, answeredTiles: answeredTiles };
}

/**
 * One Overpass attempt. Resolves with the element array (possibly empty) and
 * throws on transport/parse failure so `Promise.allSettled` can pick another
 * mirror. No retries: retrying a 7 s timeout only doubles the user's wait.
 */
async function _fetchOverpassQuery(endpoint, query) {
  const resp = await externalFetch(endpoint, {
    method: 'POST',
    retryable: false,
    timeoutMs: OVERPASS_TIMEOUT_MS,
    maxBytes: OVERPASS_MAX_BYTES,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'TripDialed/1.0 (+https://tripdialed.com; server-side discovery)'
    },
    body: 'data=' + encodeURIComponent(query)
  });
  const data = await resp.json();
  if (!data || !Array.isArray(data.elements)) return [];
  return data.elements;
}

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
 * Split the square bbox for a scan into an n×n grid of DISJOINT tiles, each
 * small enough for one mirror to answer inside OVERPASS_TIMEOUT_MS. n grows
 * with the radius and is capped at OVERPASS_MAX_GRID, so a 200 km scan cannot
 * turn into an unbounded fan-out against a public API.
 */
function computeTiles(lat, lon, radiusMeters, tileRadiusMeters) {
  const tile = (Number.isFinite(tileRadiusMeters) && tileRadiusMeters > 0)
    ? tileRadiusMeters
    : OVERPASS_TILE_RADIUS_M;
  const n = Math.max(1, Math.min(OVERPASS_MAX_GRID, Math.ceil(radiusMeters / tile)));
  const { south, west, north, east } = computeBbox(lat, lon, radiusMeters);
  const rd = function (v) { return Math.round(v * 1e6) / 1e6; };
  const tiles = [];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const tSouth = rd(south + ((north - south) * row) / n);
      const tNorth = rd(south + ((north - south) * (row + 1)) / n);
      const tWest = rd(west + ((east - west) * col) / n);
      const tEast = rd(west + ((east - west) * (col + 1)) / n);
      tiles.push({ bbox: `${tSouth},${tWest},${tNorth},${tEast}` });
    }
  }
  return tiles;
}

/**
 * Distance-band spread over an already-sorted ranked list.
 *
 * The list used to be "the closest 100", which in a city is 100 pins inside a
 * few kilometres: a 50 km scan looked exactly like a 10 km one because the cap
 * never let a farther place in. This caps each 10 km band (a quarter of the
 * budget) and then fills any remainder from the nearest leftovers, so a dense
 * centre cannot crowd out the ring the user widened the scan to see.
 *
 * @param {Array<{item: object, d: number}>} ranked sorted nearest-first
 * @param {number} limit
 */
function _spreadByBand(ranked, limit) {
  if (!Array.isArray(ranked) || !ranked.length) return [];
  var bandKm = 10;
  var perBand = Math.max(8, Math.ceil(limit / 4));
  var bands = {};
  var bandKeys = [];
  for (var i = 0; i < ranked.length; i++) {
    var band = Math.floor(ranked[i].d / bandKm);
    if (!bands[band]) { bands[band] = []; bandKeys.push(band); }
    bands[band].push(ranked[i]);
  }
  bandKeys.sort(function (a, b) { return a - b; });
  var out = [];
  for (var k = 0; k < bandKeys.length && out.length < limit; k++) {
    var bucket = bands[bandKeys[k]];
    for (var b = 0; b < bucket.length && b < perBand && out.length < limit; b++) out.push(bucket[b]);
  }
  if (out.length < limit) {
    var chosen = {};
    for (var c = 0; c < out.length; c++) chosen[_rankKey(out[c])] = true;
    for (var r2 = 0; r2 < ranked.length && out.length < limit; r2++) {
      var id = _rankKey(ranked[r2]);
      if (chosen[id]) continue;
      chosen[id] = true;
      out.push(ranked[r2]);
    }
    out.sort(function (a, b) { return a.d - b.d; });
  }
  return out;
}

function _rankKey(entry) {
  return entry.item.name + '@' + entry.item.lat.toFixed(5) + ',' + entry.item.lon.toFixed(5);
}

/** Keep the circle the user asked for, rank what remains by real distance and
 *  spread the 100 slots across distance bands. Shared by the single-query and
 *  tiled paths so a 10 km scan and a 100 km one behave the same way. */
function _rankAndLimit(items, lat, lon, radiusM) {
  var ranked = [];
  for (var i = 0; i < items.length; i++) {
    var d = _distanceKm(lat, lon, items[i].lat, items[i].lon);
    if (d <= radiusM / 1000) ranked.push({ item: items[i], d: d });
  }
  ranked.sort(function (a, b) { return a.d - b.d; });
  return _spreadByBand(ranked, 100).map(function (entry) { return entry.item; });
}

/** Great-circle distance in km (haversine). Ranks a scan by distance. */
function _distanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const toRad = function (d) { return (d * Math.PI) / 180; };
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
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
  // LRU touch — re-insert to bump to tail. Cheap on a Map of at most 256 entries.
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
    'node["natural"="waterfall"]({{B}})',
    // Huts and shelters: the places a hike actually ends at, and the classes
    // the old palette never asked for.
    'node["tourism"="alpine_hut"]({{B}})',
    'node["tourism"="wilderness_hut"]({{B}})',
    'way["tourism"="alpine_hut"]({{B}})'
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
    'node["historic"="memorial"]({{B}})',
    // Variety the palette was missing: galleries, zoos and theme parks are
    // "somewhere to go" the same way a viewpoint is, and their absence made
    // every result list read as viewpoints + castles.
    'node["tourism"="gallery"]({{B}})',
    'way["tourism"="gallery"]({{B}})',
    'node["tourism"="zoo"]({{B}})',
    'way["tourism"="zoo"]({{B}})',
    'node["tourism"="theme_park"]({{B}})',
    'way["tourism"="theme_park"]({{B}})'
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
    'way["tourism"="museum"]({{B}})',
    // Monasteries, windmills, lighthouses and dams: the heritage/landmark
    // classes a rural 50 km scan is full of and the palette ignored.
    'node["historic"="monastery"]({{B}})',
    'way["historic"="monastery"]({{B}})',
    'node["man_made"="windmill"]({{B}})',
    'way["man_made"="windmill"]({{B}})',
    'node["man_made"="lighthouse"]({{B}})',
    'way["man_made"="lighthouse"]({{B}})',
    'node["waterway"="dam"]({{B}})',
    'way["waterway"="dam"]({{B}})'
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
import { typeFromTags } from './discovery-type.mjs';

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
/**
 * Enrich up to `limit` items with Wikipedia thumbnail + extract.
 * For items WITH a `wiki` URL and no existing `image`: calls getSummary().
 * For items WITHOUT a `wiki` URL: searches Wikipedia by location name.
 * Uses WikiService which has a 24h in-process cache.
 *
 * LANGUAGE-AWARE (2026-08 fix): every lookup resolves against the item's
 * language Wikipedia — the wiki URL's lang when present (en.wikipedia.org,
 * es.wikipedia.org, …), 'en' otherwise. Before this fix the search was
 * hardcoded to en.wikipedia.org, so non-English POIs (e.g. Spanish molinos
 * / lagunas) silently got NO image + NO description.
 */
/**
 * @param {number} [deadline] epoch ms after which enrichment stops early
 */
async function _enrichWithWikipedia(items, limit, scanLat, scanLon, deadline) {
  if (!items || !items.length) return;
  // Region hint: when an item has no wiki URL we still know the scan
  // center, so infer the likely language from the country (no extra
  // network call). Non-English regions were previously searched only on
  // en.wikipedia.org and silently produced NO image + NO description.
  var regionLang = _regionLangFor(scanLat, scanLon) || 'en';
  var enriched = 0;
  for (var i = 0; i < items.length && enriched < limit; i++) {
    if (deadline && Date.now() > deadline) break;
    var item = items[i];
    if (item.image) continue;
    try {
      var lang = regionLang;
      var title = null;
      if (item.wiki) {
        title = await _wikiTitleFromUrl(item.wiki);
        lang = _wikiLangFromUrl(item.wiki) || lang;
      }
      // No wiki tag → try searching Wikipedia by the location name in the
      // region's language (the name comes from OSM data in the local tongue).
      if (!title && item.name) {
        title = await _searchWikipediaTitle(item.name, lang);
        // Cheap coverage fallback: a region-language miss retries English
        // before giving up (e.g. an English-named trail in Spain).
        if (!title && lang !== 'en') {
          title = await _searchWikipediaTitle(item.name, 'en');
        }
      }
      if (!title) continue;
      var summary = await WikiService.getSummary(title, lang);
      if (summary) {
        if (summary.thumbnail) item.image = summary.thumbnail;
        if (summary.summary) item.desc = summary.summary;
        enriched++;
      }
    } catch (_) { /* best-effort per item */ }
    // Wikipedia rate-limits the public APIs aggressively (verified live:
    // "You are making too many requests to the API"). Space the calls out
    // PER ATTEMPT (each attempt can issue 2–3 sequential requests:
    // opensearch + summary, + a Wikidata fetch for Q-id wiki URLs).
    if ((i + 1) % 3 === 0) {
      await _sleep(600);
    }
  }
}

/**
 * Coarse country → language guess from coordinates (bounding boxes, no
 * network). Only covers the most common hiking destinations so a wrong
 * guess can't be harmful — English remains the global fallback.
 */
function _regionLangFor(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  // Switzerland first — it overlaps France/Germany/Italy boxes below.
  if (lat >= 46.3 && lat <= 48.8 && lon >= 6.2 && lon <= 10.5) return 'de';
  // Portugal before Spain (Spain's box starts at -6.9 so Porto/Galicia
  // don't fall into it).
  if (lat >= 36.9 && lat <= 42.2 && lon >= -9.5 && lon <= -6.9) return 'pt';
  if (lat >= 36 && lat <= 43.8 && lon >= -6.9 && lon <= 3.3) return 'es';   // Spain
  if (lat >= 41.3 && lat <= 51.1 && lon >= -5.1 && lon <= 8.2) return 'fr';  // France
  if (lat >= 47.2 && lat <= 55.1 && lon >= 5.8 && lon <= 15.1) return 'de';  // Germany
  if (lat >= 36.6 && lat <= 47.1 && lon >= 6.6 && lon <= 18.5) return 'it';  // Italy
  return null;
}

function _sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/** Extracts the language code from a Wikipedia URL (en.wikipedia.org → 'en'). */
function _wikiLangFromUrl(url) {
  if (!url || typeof url !== 'string') return null;
  var m = url.match(/^https?:\/\/([a-z]{2,3}(?:-[a-z]{2,4})?)\.wikipedia\.org\//i);
  return m ? m[1].toLowerCase() : null;
}

const WIKI_HEADERS = {
  'User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)',
  'Api-User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)'
};

/** Searches Wikipedia (lang.wikipedia.org) by name → best-matching title. */
async function _searchWikipediaTitle(name, lang) {
  try {
    var language = (lang && /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(lang)) ? lang.toLowerCase() : 'en';
    var encoded = encodeURIComponent(name);
    var url = 'https://' + language + '.wikipedia.org/w/api.php?action=opensearch&search=' + encoded + '&limit=1&format=json&origin=*';
    var fetchFn = (typeof globalThis !== 'undefined' && globalThis.fetch) || fetch;
    var resp = await fetchFn(url, { headers: WIKI_HEADERS });
    if (!resp.ok) return null;
    var data = await resp.json();
    // opensearch returns [query, [titles], [descriptions], [urls]]
    if (Array.isArray(data) && data.length >= 2 && Array.isArray(data[1]) && data[1].length > 0) {
      return data[1][0].replace(/ /g, '_');
    }
  } catch (_) {}
  return null;
}

/** Extracts the Wikipedia page title from a wiki URL. Handles:
 *  - Wikipedia URLs (en.wikipedia.org/wiki/Mount_Everest → "Mount_Everest")
 *  - Wikidata URLs (www.wikidata.org/wiki/Q513 → resolves to en title)} */
async function _wikiTitleFromUrl(url) {
  if (!url || typeof url !== 'string') return null;
  var m = url.match(/\/wiki\/(.+?)(?:[?#]|$)/);
  if (!m) return null;
  var raw = decodeURIComponent(m[1]);
  // If it's a Wikidata Q-ID (e.g. Q513), resolve to English Wikipedia title
  if (/^Q\d+$/i.test(raw)) {
    try {
      var wdUrl = 'https://www.wikidata.org/wiki/Special:EntityData/' + raw + '.json';
      var resp = await ((typeof globalThis !== 'undefined' && globalThis.fetch) || fetch)(wdUrl, { headers: WIKI_HEADERS });
      if (resp.ok) {
        var data = await resp.json();
        var entity = data && data.entities && data.entities[raw];
        if (entity && entity.sitelinks) {
          // Prefer the language-matching sitelink; fall back to enwiki.
          var lang = _wikiLangFromUrl(url);
          var key = (lang && lang !== 'en') ? lang + 'wiki' : 'enwiki';
          var link = entity.sitelinks[key] || entity.sitelinks.enwiki;
          if (link) return link.title.replace(/ /g, '_');
        }
      }
    } catch (_) { /* fall through */ }
    return null;
  }
  return raw;
}

/**
 * Fallback / supplementary discovery using Wikipedia's GeoSearch LIST API.
 *
 * Two hard limits of the public API shape this code, and together they were
 * the "discovery stops at 10 km with ten results" report:
 *  - `gsradius` is capped at 10 000 m, so ONE request can never describe a
 *    50 km scan. The old generator query clamped to 10 km, so a 50 km search
 *    silently answered with the centre's 10 km disc.
 *  - `generator=geosearch` geo-tags only ~10 of the pages it returns (measured:
 *    57 pages, 10 with coordinates), which is where the ten-item ceiling came
 *    from. `list=geosearch` carries lat/lon for EVERY hit.
 *
 * A wide scan therefore samples the circle with a ring of centres, merges the
 * hits, dedupes by page id, keeps the requested circle and ranks by distance.
 */
const WIKI_GEOSEARCH_MAX_M = 10000;    // gsradius hard cap on the public API
const WIKI_GEOSEARCH_LIMIT = 100;      // matches the Overpass scan cap
const WIKI_GEOSEARCH_PER_REQUEST = 500;
const WIKI_GEOSEARCH_CONCURRENCY = 9;

/** Sample centres covering a circle of `radiusM`: the centre itself, plus two
 *  8-point rings once the radius outgrows one 10 km geosearch disc. A ring's
 *  chord stays under the 2 × 10 km disc diameter, so neighbouring samples
 *  overlap instead of leaving holes between them. */
function _geosearchCenters(lat, lon, radiusM) {
  var centers = [{ lat: lat, lon: lon }];
  if (!(radiusM > WIKI_GEOSEARCH_MAX_M)) return centers;
  var ringFractions = [0.45, 0.85];
  var radiusKm = radiusM / 1000;
  var cosLat = Math.max(Math.cos((lat * Math.PI) / 180), 1e-6);
  for (var r = 0; r < ringFractions.length; r++) {
    var ringKm = radiusKm * ringFractions[r];
    for (var i = 0; i < 8; i++) {
      var bearing = (Math.PI / 4) * i;
      centers.push({
        lat: lat + (ringKm * Math.cos(bearing)) / 111.32,
        lon: lon + (ringKm * Math.sin(bearing)) / (111.32 * cosLat)
      });
    }
  }
  return centers;
}

/** One `list=geosearch` request. Every hit carries lat/lon (unlike the
 *  generator variant), which is why this API is used. Its own radius is
 *  clamped to the API maximum no matter how wide the user's scan is. */
async function _wikiGeosearchHits(language, center, radiusM) {
  var url = 'https://' + language + '.wikipedia.org/w/api.php?action=query&list=geosearch'
    + '&gscoord=' + center.lat + '|' + center.lon
    + '&gsradius=' + Math.min(Math.round(radiusM), WIKI_GEOSEARCH_MAX_M)
    + '&gslimit=' + WIKI_GEOSEARCH_PER_REQUEST
    + '&gsnamespace=0&format=json';
  var fetchFn = (typeof globalThis !== 'undefined' && globalThis.fetch) || fetch;
  var resp = await fetchFn(url, { headers: WIKI_HEADERS });
  if (!resp.ok) return [];
  var data = await resp.json();
  var list = data && data.query && data.query.geosearch;
  return Array.isArray(list) ? list : [];
}

/** Batched image/extract enrichment for the pages that survived the distance
 *  cut. MediaWiki caps `exlimit` at 20 per request, so this walks the ids in
 *  chunks and leaves anything unanswered plain rather than failing the scan. */
async function _enrichGeosearchHits(items, language) {
  var byId = {};
  for (var i = 0; i < items.length; i++) byId[String(items[i].pageid)] = items[i];
  // 20 is also the first-page worth of cards the panel shows before scrolling;
  // enriching beyond it costs a second round trip for nothing visible.
  var ids = Object.keys(byId).slice(0, 20);
  for (var start = 0; start < ids.length; start += 20) {
    var chunk = ids.slice(start, start + 20);
    try {
      var url = 'https://' + language + '.wikipedia.org/w/api.php?action=query&pageids=' + chunk.join('|')
        + '&prop=pageimages|extracts|info&inprop=url&exintro=1&explaintext=1&exchars=300&pithumbsize=600'
        + '&exlimit=max&format=json';
      var fetchFn = (typeof globalThis !== 'undefined' && globalThis.fetch) || fetch;
      var resp = await fetchFn(url, { headers: WIKI_HEADERS });
      if (!resp.ok) continue;
      var data = await resp.json();
      var pages = data && data.query && data.query.pages;
      if (!pages) continue;
      var list = Array.isArray(pages) ? pages : Object.values(pages);
      for (var p = 0; p < list.length; p++) {
        var item = byId[String(list[p].pageid)];
        if (!item) continue;
        if (list[p].thumbnail && list[p].thumbnail.source) item.image = list[p].thumbnail.source;
        if (typeof list[p].extract === 'string' && list[p].extract) item.desc = list[p].extract;
        if (list[p].fullurl) item.wiki = list[p].fullurl;
      }
    } catch (_) { /* enrichment is best-effort */ }
  }
}

/** @param {number} [deadline] epoch ms after which sampling stops early */
async function _fetchWikipediaGeosearch(lat, lon, radius, lang, deadline) {
  try {
    var language = (lang && /^[a-z]{2,3}(-[a-z]{2,4})?$/i.test(lang)) ? lang.toLowerCase() : 'en';
    var centers = _geosearchCenters(lat, lon, radius);
    var seen = {};
    var hits = [];
    for (var i = 0; i < centers.length; i += WIKI_GEOSEARCH_CONCURRENCY) {
      if (deadline && Date.now() > deadline) break;
      var wave = centers.slice(i, i + WIKI_GEOSEARCH_CONCURRENCY);
      var results = await Promise.allSettled(wave.map(function (center) {
        return _wikiGeosearchHits(language, center, radius);
      }));
      for (var wi = 0; wi < results.length; wi++) {
        if (results[wi].status !== 'fulfilled') continue;
        var list = results[wi].value || [];
        for (var li = 0; li < list.length; li++) {
          var hit = list[li];
          if (!hit || !Number.isFinite(hit.lat) || !Number.isFinite(hit.lon)) continue;
          var key = hit.pageid != null
            ? 'p' + hit.pageid
            : String(hit.title) + '@' + hit.lat.toFixed(4) + ',' + hit.lon.toFixed(4);
          if (seen[key]) continue;
          seen[key] = true;
          hits.push(hit);
        }
      }
    }
    var ranked = [];
    for (var hi = 0; hi < hits.length; hi++) {
      var d = _distanceKm(lat, lon, hits[hi].lat, hits[hi].lon);
      if (d <= radius / 1000) ranked.push({ hit: hits[hi], d: d });
    }
    ranked.sort(function (a, b) { return a.d - b.d; });
    ranked = ranked.slice(0, WIKI_GEOSEARCH_LIMIT);
    if (!ranked.length) return [];
    var items = ranked.map(function (entry) {
      var hit = entry.hit;
      return {
        name: hit.title || 'Landmark',
        lat: hit.lat,
        lon: hit.lon,
        category: 'landmark',
        // A Wikipedia geosearch hit is an ARTICLE near here, not a classified
        // POI: the fallback knows a page exists, not that it is a landmark
        // (user report: every fallback row read "Wikipedia landmark").
        type: 'Location',
        details: '📖 Wikipedia article',
        // The fallback is a different provider with a different answer (articles
        // in a 10 km disc, no POIs). The client says so rather than letting a
        // degraded scan pass for a normal one.
        source: 'wikipedia',
        desc: '',
        image: '',
        wiki: 'https://' + language + '.wikipedia.org/wiki/'
          + encodeURIComponent(String(hit.title || '').replace(/ /g, '_')),
        pageid: hit.pageid
      };
    });
    if (!deadline || Date.now() < deadline) await _enrichGeosearchHits(items, language);
    for (var ri = 0; ri < items.length; ri++) delete items[ri].pageid;
    return items;
  } catch (_) {
    return [];
  }
}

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
    // THE PLACE'S OWN TYPE, from the tags that describe it (camp_site → Camp,
    // natural=peak → Peak, historic=castle → Landmark …). `category` above is
    // the FILTER bucket; this is what the spot IS, so the feed stops painting
    // every campsite and monument as "Other" (user report 2026-11-13).
    // `Location` is the honest bucket for tags that classify nothing.
    type: typeFromTags(el.tags) || 'Location',
    details,
    wiki,
    // Provenance, so a surface can tell a real POI scan from a degraded one
    // instead of presenting Wikipedia articles as the neighbourhood.
    source: 'overpass'
  };
}
