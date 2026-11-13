/**
 * server/opentripmap-discovery.mjs — PR-N OpenTripMap discovery provider
 * ─────────────────────────────────────────────────────────────────────────
 * Optional richer backend for the `fetchNearbyLocations` RPC. Replaces the
 * Overpass + Wikipedia enrichment two-step with a single provider that
 * already carries photo URLs + descriptions + wikipedia links in its own
 * database (merged from OSM, Wikidata, Wikipedia, and heritage registries).
 *
 * ## Behaviour
 *
 * Input / output contract is IDENTICAL to server/overpass-discovery.mjs so
 * the RPC bridge, rpc-schemas allowlist, and every client consumer
 * (DiscoveryPanel.mjs, DialogSavedLocation.html) work unchanged:
 *
 *   fetchNearbyLocations(lat, lon, forceRefresh, radius, categoryFilter)
 *     → Array of { name, lat, lon, category, details, wiki?, image?, desc? }
 *
 * Category values match the Overpass module ('nature' | 'tourist' |
 * 'historic' | 'landmark') so the client's catMap keeps working.
 *
 * ## Key resolution
 *
 * OpenTripMap requires a user-supplied API key. The key is resolved from
 * the per-request AsyncLocalStorage user context (server/user-context.js
 * `getCurrentUser`, bound by the /api/rpc transport) via the same
 * effective-key merge used by /api/providers routes: user.apiKeys →
 * decrypt → buildEffectiveApiKeys (developer .env keys take priority).
 * The raw key never leaves the server.
 *
 * ## Fallback
 *
 * No key configured, key resolution fails, the provider errors, or a scan
 * returns nothing → delegate to the Overpass backend so the feature keeps
 * working for every user, key or no key.
 *
 * ## Caching
 *
 * Same in-process 6h / 256-entry LRU as Overpass, keyed by the same
 * lat/lon/radius/category bucketing (prefixed `otm:` so the two providers
 * never collide).
 *
 * ## Compliance
 *
 *  - OpenTripMap is ODbL — caching, indexing, and storing results are
 *    explicitly permitted, which our 6h cache and future PDF export rely on.
 *  - All calls go through the unified externalFetch transport (bounded
 *    timeout, response-size cap, redacted logging).
 *  - Diagnostic logs carry redacted data only (counts/flags, never keys).
 */

'use strict';

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { externalFetch } = require('./external-http.js');
const { logOperationalEvent } = require('./operational-log.js');
const { getCurrentUser } = require('./user-context.js');

// ── OpenTripMap endpoints ──────────────────────────────────────────
// 0.1 is the current API version; `en` is the response language
// (OpenTripMap falls back to English / another available language when
// the requested one is missing, so `en` is the safe universal default).
const OTM_BASE = 'https://api.opentripmap.com/0.1/en';
const OTM_TIMEOUT_MS = 15000;
const OTM_MAX_BYTES = 4 * 1024 * 1024;
const OTM_SCAN_LIMIT = 100;   // radius list cap (matches Overpass `out center 100`)
const OTM_DETAIL_LIMIT = 20;  // details enrichments per scan (matches Overpass wiki enrich)

// ── Kind taxonomy → our category map ───────────────────────────────
// OpenTripMap `kinds` values are hierarchical (e.g. "natural,peaks").
// Parent-level kinds work as query filters; the mapper below prefixes
// each feature's full kinds string against the same taxonomy.
import { typeFromKinds } from './discovery-type.mjs';

const KIND_CATEGORY = [
  { prefix: 'natural',   category: 'nature' },
  { prefix: 'historic',  category: 'historic' },
  { prefix: 'tourism',   category: 'tourist' }
];

// categoryFilter ('all'|'nature'|'tourist'|'historic') → kinds query.
// 'all' omits the kinds param entirely (OpenTripMap returns everything).
function kindsForFilter(categoryFilter) {
  if (categoryFilter === 'nature') return 'natural';
  if (categoryFilter === 'tourist') return 'tourism';
  if (categoryFilter === 'historic') return 'historic';
  return '';
}

function categorizeKinds(kinds) {
  if (typeof kinds !== 'string') return 'landmark';
  for (let i = 0; i < KIND_CATEGORY.length; i++) {
    if (kinds.indexOf(KIND_CATEGORY[i].prefix) === 0) return KIND_CATEGORY[i].category;
  }
  return 'landmark';
}

/** Build the one-line `details` string from the kinds taxonomy (e.g.
 *  "natural,peaks" → "⛰️ Peak"). Mirrors the Overpass tag-line builder's
 *  role as the client's compact description. */
function detailsFromKinds(kinds) {
  if (typeof kinds !== 'string' || !kinds) return 'Discovery candidate';
  const segs = kinds.split(',');
  const leaf = String(segs[segs.length - 1] || '').replace(/_/g, ' ');
  const label = leaf ? leaf.charAt(0).toUpperCase() + leaf.slice(1) : '';
  const top = String(segs[0] || '');
  const emoji = top === 'natural' ? '🏞️' : (top === 'historic' ? '🪨' : (top === 'tourism' ? '🎯' : '📍'));
  return label ? emoji + ' ' + label : 'Discovery candidate';
}

// ── In-process cache (same policy as Overpass) ─────────────────────
const _discoveryCache = new Map();
const DISCOVERY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DISCOVERY_CACHE_MAX = 256;

function makeCacheKey(lat, lon, radius, category) {
  const latBucket = (Math.round(lat * 1000) / 1000).toFixed(3);
  const lonBucket = (Math.round(lon * 1000) / 1000).toFixed(3);
  const radiusKm = Math.round(radius / 1000);
  return `otm:${latBucket},${lonBucket},${radiusKm}km,${category}`;
}

function _cacheGet(key) {
  const entry = _discoveryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > DISCOVERY_CACHE_TTL_MS) {
    _discoveryCache.delete(key);
    return null;
  }
  _discoveryCache.delete(key);
  _discoveryCache.set(key, entry);
  return entry.results;
}

function _cachePut(key, results) {
  _discoveryCache.delete(key);
  _discoveryCache.set(key, { ts: Date.now(), results });
  if (_discoveryCache.size > DISCOVERY_CACHE_MAX) {
    const oldest = _discoveryCache.keys().next().value;
    if (oldest) _discoveryCache.delete(oldest);
  }
}

// ── Key resolution ─────────────────────────────────────────────────
// Injectable for tests; production defaults resolve the real user key.
function createKeyResolver(deps = {}) {
  const getUser = deps.getUser || (async (userId) => {
    const mongoose = require('mongoose');
    return mongoose.model('User').findById(userId).select('+apiKeys');
  });
  const apiKeyCrypto = deps.apiKeyCrypto || require('./api-key-crypto.js');
  const apiKeyEncryptionKey = deps.apiKeyEncryptionKey || process.env.API_KEY_ENCRYPTION_KEY;
  const apiKeysUtils = deps.apiKeysUtils || require('./utils/api-keys.js');

  return async function resolveEffectiveOpenTripMapKey() {
    try {
      const currentUser = getCurrentUser();
      const userId = currentUser && (currentUser.id || currentUser._id);
      if (!userId) return '';
      const user = await getUser(userId);
      if (!user) return '';
      const plainKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const devEnvKeys = user.isDeveloper ? apiKeysUtils.getDevEnvKeys() : {};
      const effective = apiKeysUtils.buildEffectiveApiKeys(plainKeys, devEnvKeys);
      return String(effective.opentripmap || '').trim();
    } catch (_) {
      return '';
    }
  };
}

// ── OpenTripMap calls ──────────────────────────────────────────────
/** Radius scan → feature list. GeoJSON response:
 *  { features: [ { properties: { xid, name, kinds, … }, geometry: { coordinates: [lon, lat] } } ] } */
async function fetchRadiusList(lat, lon, radius, kinds, apiKey) {
  const kindsParam = kinds ? '&kinds=' + encodeURIComponent(kinds) : '';
  const url = OTM_BASE + '/places/radius'
    + '?radius=' + radius
    + '&lon=' + lon
    + '&lat=' + lat
    + kindsParam
    + '&limit=' + OTM_SCAN_LIMIT
    + '&format=json'
    + '&apikey=' + encodeURIComponent(apiKey);
  const resp = await externalFetch(url, {
    timeoutMs: OTM_TIMEOUT_MS,
    maxBytes: OTM_MAX_BYTES,
    retryable: true,
  });
  const data = await resp.json();
  return (data && Array.isArray(data.features)) ? data.features : [];
}

/** Feature → landmark item (same DTO shape as Overpass mapElementToItem). */
function mapFeatureToItem(feature, categoryFilter) {
  if (!feature || !feature.properties) return null;
  const props = feature.properties;
  const geom = feature.geometry;
  const coords = geom && Array.isArray(geom.coordinates) ? geom.coordinates : [];
  const lon = coords[0];
  const lat = coords[1];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const name = typeof props.name === 'string' ? props.name.trim() : '';
  if (!name) return null;
  const assigned = categoryFilter !== 'all' ? categoryFilter : categorizeKinds(props.kinds);
  return {
    name: name.slice(0, 120),
    lat: Number(lat),
    lon: Number(lon),
    category: assigned,
    // The place's own type from the provider's `kinds` taxonomy (the leaf says
    // "camp_sites" / "peaks" / "view_points"), mapped to the feed's vocabulary
    // by the same module Overpass uses. Without it the client only ever saw
    // the filter bucket and every specific place collapsed to "Other".
    type: typeFromKinds(props.kinds) || 'Location',
    details: detailsFromKinds(props.kinds),
    wiki: (typeof props.wikipedia === 'string' && props.wikipedia.indexOf('http') === 0) ? props.wikipedia : '',
    // Provenance for the client: real POIs from a keyed provider, not a
    // degraded Wikipedia fallback.
    source: 'opentripmap',
    xid: typeof props.xid === 'string' ? props.xid : ''
  };
}

/** Details enrichment for the first N items (matches the Overpass
 *  Wikipedia enrich cap). The xid endpoint returns image + wikipedia
 *  extracts + wikipedia URL — the "rich info" the UI wants. */
async function enrichWithDetails(items, limit, apiKey) {
  let enriched = 0;
  for (let i = 0; i < items.length && enriched < limit; i++) {
    const item = items[i];
    if (!item.xid) continue;
    try {
      const url = OTM_BASE + '/places/xid/' + encodeURIComponent(item.xid)
        + '?apikey=' + encodeURIComponent(apiKey);
      const resp = await externalFetch(url, {
        timeoutMs: OTM_TIMEOUT_MS,
        maxBytes: 1024 * 1024,
        retryable: true,
      });
      const d = await resp.json();
      if (!d) continue;
      if (typeof d.image === 'string' && d.image.indexOf('http') === 0) item.image = d.image;
      if (d.wikipedia_extracts && typeof d.wikipedia_extracts.text === 'string' && d.wikipedia_extracts.text) {
        item.desc = d.wikipedia_extracts.text.slice(0, 400);
      }
      if (!item.wiki && typeof d.wikipedia === 'string' && d.wikipedia.indexOf('http') === 0) {
        item.wiki = d.wikipedia;
      }
      enriched++;
    } catch (_) { /* best-effort per item */ }
  }
  // Drop the internal xid before returning to the client — it is a
  // provider-internal identifier, not part of the public DTO contract.
  for (let i = 0; i < items.length; i++) delete items[i].xid;
}

// ── Public API ─────────────────────────────────────────────────────
function createDiscoveryProvider(deps = {}) {
  const resolveKey = deps.resolveKey || createKeyResolver(deps);
  const overpassModule = deps.overpassModule || null;

  async function fetchNearbyLocations(
    lat,
    lon,
    forceRefresh = false,
    radius = 10000,
    categoryFilter = 'all'
  ) {
    // Defensive validation — mirrors the Overpass module.
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return [];
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) return [];
    if (!Number.isFinite(radius) || radius <= 0 || radius > 200000) return [];
    const r = Math.min(radius, 200000);
    const safeCategory = ['all', 'nature', 'tourist', 'historic'].includes(categoryFilter)
      ? categoryFilter : 'all';

    // Fallback helper: delegate to the Overpass backend (no key / failure).
    async function overpassFallback() {
      try {
        const overpass = overpassModule || await import('./overpass-discovery.mjs');
        return overpass.fetchNearbyLocations(lat, lon, forceRefresh, radius, categoryFilter);
      } catch (_) {
        return [];
      }
    }

    // Cache lookup (forceRefresh bypasses).
    const cacheKey = makeCacheKey(lat, lon, r, safeCategory);
    if (!forceRefresh) {
      const cached = _cacheGet(cacheKey);
      if (cached) return cached;
    }

    // Key resolution — no key → Overpass (feature stays available to all).
    const apiKey = await resolveKey();
    if (!apiKey) {
      const fallback = await overpassFallback();
      if (fallback && fallback.length) _cachePut(cacheKey, fallback);
      return fallback;
    }

    try {
      const kinds = kindsForFilter(safeCategory);
      const features = await fetchRadiusList(lat, lon, r, kinds, apiKey);
      if (!features.length) {
        // Empty provider result → try Overpass before giving up.
        const fallback = await overpassFallback();
        if (fallback && fallback.length) _cachePut(cacheKey, fallback);
        return fallback;
      }
      let items = features.map((f) => mapFeatureToItem(f, safeCategory)).filter(Boolean);
      items = items.slice(0, OTM_SCAN_LIMIT);
      await enrichWithDetails(items, OTM_DETAIL_LIMIT, apiKey);

      let withImage = 0;
      let withDesc = 0;
      let withWiki = 0;
      for (let i = 0; i < items.length; i++) {
        if (items[i].image) withImage++;
        if (items[i].desc) withDesc++;
        if (items[i].wiki) withWiki++;
      }
      logOperationalEvent({
        event: 'discovery_fetch_ok',
        code: 'OK',
        data: {
          provider: 'opentripmap',
          category: safeCategory,
          radius: r,
          total: items.length,
          withImage,
          withDesc,
          withWiki,
          cached: false
        }
      });

      _cachePut(cacheKey, items);
      return items;
    } catch (error) {
      logOperationalEvent({
        event: 'discovery_provider_failed',
        code: error && error.code ? error.code : 'provider_error',
        data: { provider: 'opentripmap', reason: error && error.message ? String(error.message).slice(0, 120) : 'unknown' }
      });
      const fallback = await overpassFallback();
      if (fallback && fallback.length) _cachePut(cacheKey, fallback);
      return fallback;
    }
  }

  return { fetchNearbyLocations };
}

// Production singleton — server.js eager-loads this module and mirrors
// `fetchNearbyLocations` onto context + globalThis (replacing the Overpass
// binding); the module internally falls back to Overpass when needed.
const defaultProvider = createDiscoveryProvider();
export const fetchNearbyLocations = (...args) => defaultProvider.fetchNearbyLocations(...args);

export {
  createDiscoveryProvider,
  categorizeKinds,
  detailsFromKinds,
  kindsForFilter,
  mapFeatureToItem,
};
