'use strict';

const assert = require('assert');
const path = require('path');

async function run() {
  const previousWindow = global.window;
  const previousFetch = global.fetch;
  const cacheStore = new Map();
  let fetchCalls = 0;
  let resolveFetch;

  global.window = {
    createTtlCache() {
      return {
        get(key) {
          const entry = cacheStore.get(key);
          if (!entry || Date.now() > entry.expiresAt) {
            if (entry) cacheStore.delete(key);
            return null;
          }
          return entry.value;
        },
        put(key, value, ttlSeconds) {
          cacheStore.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
        },
        clear() { cacheStore.clear(); }
      };
    }
  };
  global.fetch = function () {
    fetchCalls += 1;
    return new Promise(function (resolve) { resolveFetch = resolve; });
  };

  try {
    const moduleUrl = 'file://' + path.resolve(__dirname, 'WikiService.mjs') + '?test=' + Date.now();
    const { WikiService } = await import(moduleUrl);

    // Concurrent callers for the same title share one network request.
    const first = WikiService.getSummary('NEO: 2020 BK13');
    const second = WikiService.getSummary('neo: 2020 bk13');
    await Promise.resolve();
    assert.strictEqual(fetchCalls, 1, 'concurrent summary calls coalesce');
    resolveFetch({
      ok: false,
      status: 404,
      json() { return Promise.resolve({}); }
    });
    assert.deepStrictEqual(await Promise.all([first, second]), [null, null], 'coalesced 404 calls resolve to null');

    // A known miss is cached and does not trigger another request.
    assert.strictEqual(await WikiService.getSummary('NEO: 2020 BK13'), null, 'negative cache returns null');
    assert.strictEqual(fetchCalls, 1, 'negative cache prevents repeated 404 requests');

    // Language-aware summary: getSummary(title, 'es') must hit the Spanish
    // REST API (and cache under a lang-scoped key, not the en key).
    let lastUrl = null;
    global.fetch = function (url) {
      fetchCalls += 1;
      lastUrl = String(url);
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve({ extract: 'Resumen de prueba', thumbnail: { source: 'https://upload.wikimedia.org/es-thumb.jpg' }, content_urls: { desktop: { page: 'https://es.wikipedia.org/wiki/Prueba' } } }); }
      });
    };
    const es = await WikiService.getSummary('Prueba', 'es');
    assert.ok(lastUrl.indexOf('https://es.wikipedia.org/api/rest_v1/page/summary/') === 0,
      'lang summary targets es.wikipedia.org (got: ' + lastUrl + ')');
    assert.strictEqual(es.summary, 'Resumen de prueba', 'es summary extract returned');
    assert.ok(es.thumbnail.indexOf('es-thumb') !== -1, 'es thumbnail returned');

    // Same title, English default → separate cache entry (2nd request).
    const en = await WikiService.getSummary('Prueba');
    assert.ok(lastUrl.indexOf('https://en.wikipedia.org/api/rest_v1/page/summary/') === 0,
      'default lang summary targets en.wikipedia.org (got: ' + lastUrl + ')');
    assert.strictEqual(en.summary, 'Resumen de prueba', 'en summary extract returned (shared mock body)');

    // Invalid lang falls back to en.
    await WikiService.getSummary('Prueba', 'xx-invalid!');
    assert.ok(lastUrl.indexOf('https://en.wikipedia.org/api/rest_v1/') === 0,
      'invalid lang falls back to en.wikipedia.org');

    // Browser path (window.location present): the summary must route
    // through the SAME-ORIGIN server proxy — Wikipedia's REST API rejects
    // a browser preflight that carries a custom User-Agent (CORS: header
    // 'user-agent' is not allowed), so the client never fetches Wikipedia
    // directly in a browser.
    global.window.location = { origin: 'http://127.0.0.1:3000' };
    let proxyUrl = null;
    global.fetch = function (url) {
      fetchCalls += 1;
      proxyUrl = String(url);
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve({ summary: 'Madrid is the capital of Spain.', thumbnail: 'https://upload.wikimedia.org/madrid-thumb.jpg', url: 'https://en.wikipedia.org/wiki/Madrid' }); },
      });
    };
    const proxied = await WikiService.getSummary('madrid');
    assert.ok(proxyUrl.indexOf('http://127.0.0.1:3000/api/providers/wikipedia/summary?title=madrid&lang=en') === 0,
      'browser fetch targets the same-origin server proxy (got: ' + proxyUrl + ')');
    assert.ok(proxyUrl.indexOf('wikipedia.org') === -1,
      'browser fetch never hits Wikipedia directly (CORS User-Agent block)');
    assert.strictEqual(proxied.summary, 'Madrid is the capital of Spain.', 'proxy summary returned');
    delete global.window.location;

    // A coordinate pair is not a Wikipedia title. This service is the ONE
    // funnel every summary caller shares, so the guard belongs here rather
    // than in each surface. isCoordLikeName is loaded from the REAL module on
    // purpose: a stub returning true would prove only that the guard can be
    // switched on, not that the shipped predicate classifies the label that
    // actually reaches us.
    const storeUrl = 'file://' + path.resolve(__dirname, '..', 'utils', 'GlobalLocationStore.mjs') + '?test=' + Date.now();
    await import(storeUrl);
    assert.strictEqual(typeof global.window.globalLocationStore.isCoordLikeName, 'function',
      'the canonical coordinate-label predicate is on the bridge WikiService reads');

    global.window.location = { origin: 'http://127.0.0.1:3000' };
    for (const coordTitle of ['38.9840, -3.9298', '(no-server-geocoder) 38.9839, -3.9305', '38.9840,-3.9298']) {
      const before = fetchCalls;
      const coordResult = await WikiService.getSummary(coordTitle);
      assert.strictEqual(coordResult, null, 'a coordinate label yields no summary: ' + JSON.stringify(coordTitle));
      assert.strictEqual(fetchCalls, before,
        'a coordinate label issues NO request at all: ' + JSON.stringify(coordTitle));
    }

    // Not a blanket refusal, and not a 'contains a digit' rule: a real place
    // name that happens to carry digits is still requested, so the guard can
    // never grow into a silent refusal of legitimate titles.
    const digitsBefore = fetchCalls;
    global.fetch = function () {
      fetchCalls += 1;
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve({ summary: 'Route 66 is a highway.', thumbnail: '', url: 'https://en.wikipedia.org/wiki/Route_66' }); },
      });
    };
    const digitTitle = await WikiService.getSummary('Route 66');
    assert.ok(fetchCalls === digitsBefore + 1, 'a place name with digits is still requested');
    assert.strictEqual(digitTitle && digitTitle.summary, 'Route 66 is a highway.', 'and it still resolves');
    delete global.window.location;

    // Fail-OPEN, not fail-crash: with the store bridge absent the service must
    // behave exactly as before rather than throwing. Node is the real case --
    // the overpass enricher runs there and feeds OSM name tags, never
    // coordinates; the server route is the enforced boundary on that path.
    const savedStore = global.window.globalLocationStore;
    delete global.window.globalLocationStore;
    try {
      const noBridge = await WikiService.getSummary('Puerta del Sol');
      assert.ok(noBridge === null || (noBridge && typeof noBridge.summary === 'string'),
        'an absent location-store bridge does not break the lookup');
    } finally {
      global.window.globalLocationStore = savedStore;
    }

    // Persistence: the summary must survive a RELOAD. The in-memory TTL cache
    // died with the page, so a place reopened after a refresh re-asked
    // Wikipedia and showed an empty block until the answer landed.
    const lsBacking = new Map();
    global.window.localStorage = {
      getItem(k) { return lsBacking.has(k) ? lsBacking.get(k) : null; },
      setItem(k, v) { lsBacking.set(k, String(v)); },
      removeItem(k) { lsBacking.delete(k); },
    };
    try {
      global.fetch = function () {
        fetchCalls += 1;
        return Promise.resolve({
          ok: true,
          json() {
            return Promise.resolve({
              extract: 'Cached on disk',
              thumbnail: { source: 'https://upload.wikimedia.org/persisted-thumb.jpg' },
              content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Persisted_Place' } },
            });
          },
        });
      };
      const persisted = await WikiService.getSummary('Persisted Place');
      assert.strictEqual(persisted.summary, 'Cached on disk', 'the first lookup resolves normally');
      assert.ok(lsBacking.has('td_wiki_summary_v1'), 'the summary is mirrored to td_wiki_summary_v1');

      // A fresh module instance IS a reload: no memory cache, same storage.
      const reloadUrl = 'file://' + path.resolve(__dirname, 'WikiService.mjs') + '?reload=' + Date.now();
      const fresh = (await import(reloadUrl)).WikiService;
      const syncHit = fresh.getCachedSummary('Persisted Place');
      assert.ok(syncHit && syncHit.summary === 'Cached on disk',
        'getCachedSummary answers synchronously from the persisted mirror');
      const callsBefore = fetchCalls;
      const afterReload = await fresh.getSummary('Persisted Place');
      assert.strictEqual(afterReload.summary, 'Cached on disk', 'a reload still resolves the summary');
      assert.strictEqual(fetchCalls, callsBefore,
        'a reload reads the persisted summary WITHOUT another Wikipedia request');

      // Clearing really clears both layers.
      fresh.clearCache();
      assert.strictEqual(lsBacking.has('td_wiki_summary_v1'), false, 'clearCache removes the persisted mirror');
    } finally {
      delete global.window.localStorage;
    }

    console.log('WikiService tests passed');
  } finally {
    global.window = previousWindow;
    global.fetch = previousFetch;
  }
}

run().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
