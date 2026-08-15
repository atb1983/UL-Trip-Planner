/**
 * server/opentripmap-discovery.tests.js — PR-N OpenTripMap discovery tests.
 *
 * Covers the adapter's contract end-to-end with stubbed fetch + injected
 * key resolution (no network, no DB):
 *
 *  1. Radius list → items mapped to the Overpass-compatible DTO shape
 *     (name/lat/lon/category/details/wiki) plus image/desc enrichment.
 *  2. No API key → delegates to the Overpass fallback module.
 *  3. Provider failure (non-2xx) → Overpass fallback.
 *  4. Category filtering narrows the kinds query.
 *  5. Kind taxonomy → category mapping is stable.
 */

'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function loadModule() {
  const moduleUrl = pathToFileURL(path.resolve(__dirname, 'opentripmap-discovery.mjs')).href + '?t=' + Date.now();
  return import(moduleUrl);
}

/** Stub the overpass module the adapter falls back to. */
function stubOverpass(impl) {
  return {
    fetchNearbyLocations: impl || (async () => [{ name: 'Overpass Place', category: 'nature' }]),
  };
}

/** Build a valid OpenTripMap radius response (externalFetch reads via text()). */
function otmRadiusResponse(features) {
  return {
    status: 200,
    ok: true,
    text: async () => JSON.stringify({ features }),
  };
}

/** Build an OpenTripMap xid details response (externalFetch reads via text()). */
function otmDetailsResponse(overrides) {
  return {
    status: 200,
    ok: true,
    text: async () => JSON.stringify(Object.assign({
      xid: 'xid-1',
      name: 'Cerro del Cubilete',
      kinds: 'natural,peaks',
      image: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/44/peak.jpg',
      wikipedia_extracts: { title: 'Cerro del Cubilete', text: 'A prominent peak in Castilla-La Mancha.' },
      wikipedia: 'https://en.wikipedia.org/wiki/Cerro_del_Cubilete',
    }, overrides || {})),
  };
}

function feature(props, lon, lat) {
  return {
    properties: Object.assign({ xid: 'xid-1', name: 'Cerro del Cubilete', kinds: 'natural,peaks' }, props || {}),
    geometry: { type: 'Point', coordinates: [lon, lat] },
  };
}

// ── Kind taxonomy → category ───────────────────────────────────────
(async function run() {
  const mod = await loadModule();

  assert.equal(mod.categorizeKinds('natural,peaks'), 'nature', 'natural kinds → nature');
  assert.equal(mod.categorizeKinds('historic,castles'), 'historic', 'historic kinds → historic');
  assert.equal(mod.categorizeKinds('tourism,viewpoints'), 'tourist', 'tourism kinds → tourist');
  assert.equal(mod.categorizeKinds('amenity,bench'), 'landmark', 'unknown kinds → landmark');
  assert.equal(mod.categorizeKinds(''), 'landmark', 'empty kinds → landmark');

  assert.equal(mod.kindsForFilter('nature'), 'natural', 'nature filter → natural kinds');
  assert.equal(mod.kindsForFilter('tourist'), 'tourism', 'tourist filter → tourism kinds');
  assert.equal(mod.kindsForFilter('historic'), 'historic', 'historic filter → historic kinds');
  assert.equal(mod.kindsForFilter('all'), '', 'all filter → no kinds param (full scan)');
  assert.equal(mod.kindsForFilter('bogus'), '', 'unknown filter → no kinds param');

  // ── No API key → Overpass fallback ─────────────────────────────────
  const fallbackLog = [];
  let provider = mod.createDiscoveryProvider({
    resolveKey: async () => '',
    overpassModule: stubOverpass(async () => {
      fallbackLog.push('called');
      return [{ name: 'Overpass Place', category: 'nature' }];
    }),
  });
  const noKey = await provider.fetchNearbyLocations(38.98, -3.93, true, 50000, 'all');
  assert.equal(fallbackLog.length, 1, 'no key delegates to Overpass exactly once');
  assert.equal(noKey.length, 1, 'fallback returns one item');
  assert.equal(noKey[0].name, 'Overpass Place', 'fallback result passes through');

  // ── Provider failure → Overpass fallback ───────────────────────────
  const captured = [];
  provider = mod.createDiscoveryProvider({
    resolveKey: async () => 'otm-key-1234',
    overpassModule: stubOverpass(async () => [{ name: 'Fallback Peak', category: 'nature' }]),
  });
  global.fetch = async () => {
    captured.push('fetch');
    throw Object.assign(new Error('upstream down'), { code: 'HTTP_5XX', status: 503 });
  };
  const failed = await provider.fetchNearbyLocations(38.98, -3.93, true, 50000, 'all');
  assert.ok(captured.length >= 1, 'provider attempted (retries allowed) before fallback');
  assert.equal(failed[0].name, 'Fallback Peak', 'provider failure falls back to Overpass');
  delete global.fetch;

  // ── Happy path: radius + details → rich DTO ───────────────────────
  const urls = [];
  provider = mod.createDiscoveryProvider({
    resolveKey: async () => 'otm-key-1234',
    overpassModule: stubOverpass(async () => { throw new Error('should not fall back'); }),
  });
  global.fetch = async (url) => {
    urls.push(String(url));
    if (String(url).indexOf('/places/radius') !== -1) {
      return otmRadiusResponse([
        feature({ xid: 'xid-1', name: 'Cerro del Cubilete', kinds: 'natural,peaks' }, -3.93, 38.98),
        feature({ xid: 'xid-2', name: 'Castillo de Salvatierra', kinds: 'historic,castles' }, -3.94, 38.99),
        feature({ name: 'Anonymous' }, null, null), // no coords → dropped
      ]);
    }
    if (String(url).indexOf('/places/xid/') !== -1) {
      return otmDetailsResponse();
    }
    return { status: 404, ok: false, text: async () => '' };
  };
  const items = await provider.fetchNearbyLocations(38.98, -3.93, true, 50000, 'all');
  delete global.fetch;

  assert.equal(items.length, 2, 'two valid features mapped (anonymous dropped)');
  const peak = items[0];
  assert.equal(peak.name, 'Cerro del Cubilete', 'name passes through');
  assert.equal(peak.category, 'nature', 'natural kinds → nature category');
  assert.equal(peak.lat, 38.98, 'lat passes through');
  assert.equal(peak.lon, -3.93, 'lon passes through');
  assert.equal(peak.image, 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/44/peak.jpg', 'details enrichment attaches the image URL');
  assert.ok(peak.desc && peak.desc.indexOf('prominent peak') !== -1, 'details enrichment attaches the wikipedia extract');
  assert.equal(peak.wiki, 'https://en.wikipedia.org/wiki/Cerro_del_Cubilete', 'details enrichment attaches the wikipedia link');
  assert.equal(peak.xid, undefined, 'internal xid is stripped from the public DTO');
  const castle = items[1];
  assert.equal(castle.category, 'historic', 'historic kinds → historic category');
  assert.ok(castle.details.indexOf('Castle') !== -1, 'details string built from kinds leaf');

  // Radius query carries the lat/lon/radius + key (never leaked raw to logs).
  const radiusUrl = urls.find((u) => u.indexOf('/places/radius') !== -1);
  assert.ok(radiusUrl, 'radius endpoint was called');
  assert.ok(radiusUrl.indexOf('radius=50000') !== -1, 'radius param present');
  assert.ok(radiusUrl.indexOf('lat=38.98') !== -1, 'lat param present');
  assert.ok(radiusUrl.indexOf('lon=-3.93') !== -1, 'lon param present');
  assert.ok(radiusUrl.indexOf('apikey=otm-key-1234') !== -1, 'apikey param present');
  const detailUrl = urls.find((u) => u.indexOf('/places/xid/') !== -1);
  assert.ok(detailUrl && detailUrl.indexOf('xid-1') !== -1, 'details endpoint resolves the xid');

  // ── Category filter narrows the kinds query ────────────────────────
  const natureUrls = [];
  provider = mod.createDiscoveryProvider({
    resolveKey: async () => 'otm-key-1234',
    overpassModule: stubOverpass(async () => []),
  });
  global.fetch = async (url) => {
    natureUrls.push(String(url));
    return otmRadiusResponse([]);
  };
  await provider.fetchNearbyLocations(38.98, -3.93, true, 50000, 'nature');
  delete global.fetch;
  const natureUrl = natureUrls.find((u) => u.indexOf('/places/radius') !== -1) || '';
  assert.ok(natureUrl.indexOf('kinds=natural') !== -1, 'nature filter sends kinds=natural');

  // ── Caching: second non-force call hits cache, no provider fetch ───
  const cacheUrls = [];
  provider = mod.createDiscoveryProvider({
    resolveKey: async () => 'otm-key-1234',
    overpassModule: stubOverpass(async () => []),
  });
  global.fetch = async (url) => {
    cacheUrls.push(String(url));
    return otmRadiusResponse([feature({ xid: 'xid-1', name: 'Cached Peak', kinds: 'natural,peaks' }, -3.93, 38.98)]);
  };
  await provider.fetchNearbyLocations(42.5, -1.5, false, 50000, 'all');
  const firstCount = cacheUrls.length;
  const second = await provider.fetchNearbyLocations(42.5, -1.5, false, 50000, 'all');
  delete global.fetch;
  assert.equal(cacheUrls.length, firstCount, 'repeat non-force scan is served from cache');
  assert.equal(second[0].name, 'Cached Peak', 'cached result shape is stable');

  console.log('opentripmap-discovery.tests.js: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
