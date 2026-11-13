'use strict';

/**
 * server/overpass-wiki-enrichment.tests.js
 * ─────────────────────────────────────────────────────────────────────
 * Focused tests for the language-aware Wikipedia enrichment added to
 * server/overpass-discovery.mjs (2026-08): _wikiLangFromUrl,
 * _wikiTitleFromUrl (language-matching sitelink) and _searchWikipediaTitle
 * (lang.wikipedia.org opensearch). Regression guard: enrichment must NOT
 * be hardcoded to en.wikipedia.org.
 */

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

async function run() {
  const previousFetch = global.fetch;
  const previousWindow = global.window;
  global.window = undefined;

  try {
    const moduleUrl = pathToFileURL(path.resolve(__dirname, 'overpass-discovery.mjs')).href + '?enrich=' + Date.now();
    const mod = await import(moduleUrl);

    // ── _wikiLangFromUrl ────────────────────────────────────────────
    assert.strictEqual(mod._wikiLangFromUrl('https://en.wikipedia.org/wiki/Foo'), 'en', 'en URL → en');
    assert.strictEqual(mod._wikiLangFromUrl('https://es.wikipedia.org/wiki/Foo'), 'es', 'es URL → es');
    assert.strictEqual(mod._wikiLangFromUrl('https://de.wikipedia.org/wiki/Foo'), 'de', 'de URL → de');
    assert.strictEqual(mod._wikiLangFromUrl('https://fr.wikipedia.org/wiki/Foo'), 'fr', 'fr URL → fr');
    assert.strictEqual(mod._wikiLangFromUrl('https://www.wikidata.org/wiki/Q1'), null, 'wikidata URL → null');
    assert.strictEqual(mod._wikiLangFromUrl(null), null, 'null URL → null');

    // ── _regionLangFor (coordinate → language hint) ──────────────────
    assert.strictEqual(mod._regionLangFor(39.12, -3.69), 'es', 'La Mancha (Spain) → es');
    assert.strictEqual(mod._regionLangFor(44.83, -0.57), 'fr', 'Bordeaux (France) → fr');
    assert.strictEqual(mod._regionLangFor(47.55, 7.59), 'de', 'Basel (CH) → de');
    assert.strictEqual(mod._regionLangFor(46.78, 8.04), 'de', 'Bernese Alps (CH) → de');
    assert.strictEqual(mod._regionLangFor(42.50, 12.50), 'it', 'Umbria (Italy) → it');
    assert.strictEqual(mod._regionLangFor(41.39, -8.13), 'pt', 'Porto (Portugal) → pt');
    assert.strictEqual(mod._regionLangFor(52.52, 13.40), 'de', 'Berlin (Germany) → de');
    assert.strictEqual(mod._regionLangFor(55.95, -3.19), null, 'Edinburgh → null (en default)');
    assert.strictEqual(mod._regionLangFor(null, null), null, 'no coords → null');

    // ── _searchWikipediaTitle language routing (mocked fetch) ───────
    let searchedUrls = [];
    global.fetch = function (url) {
      searchedUrls.push(String(url));
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve(['q', ['Lagunas_de_Ruidera'], ['d'], ['u']]); }
      });
    };
    const title = await mod._searchWikipediaTitle('Laguna de Ruidera', 'es');
    assert.strictEqual(title, 'Lagunas_de_Ruidera', 'es search returns first title');
    assert.ok(searchedUrls[0].indexOf('https://es.wikipedia.org/w/api.php') === 0,
      'es search hits es.wikipedia.org (got: ' + searchedUrls[0] + ')');

    searchedUrls = [];
    await mod._searchWikipediaTitle('Everest', 'en');
    assert.ok(searchedUrls[0].indexOf('https://en.wikipedia.org/w/api.php') === 0,
      'en search hits en.wikipedia.org');

    // ── _enrichWithWikipedia: region language used for non-wiki items ──
    let apiUrls = [];
    global.fetch = function (u) {
      apiUrls.push(String(u));
      if (String(u).indexOf('w/api.php') !== -1) {
        return Promise.resolve({ ok: true, json() { return Promise.resolve(['q', ['Lagunas_de_Ruidera'], [], []]); } });
      }
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve({ extract: 'Parque natural de las Lagunas de Ruidera.', thumbnail: { source: 'https://upload.wikimedia.org/es-thumb.jpg' }, content_urls: { desktop: { page: 'https://es.wikipedia.org/wiki/Lagunas_de_Ruidera' } } }); }
      });
    };
    const items = [{ name: 'Laguna de Ruidera', lat: 38.9, lon: -2.5, category: 'nature', details: '💧 Spring' }];
    await mod._enrichWithWikipedia(items, 20, 39.12, -3.69); // scan center: Spain
    assert.strictEqual(items[0].image, 'https://upload.wikimedia.org/es-thumb.jpg', 'region-enriched item gets image');
    assert.ok(items[0].desc.indexOf('Parque natural') !== -1, 'region-enriched item gets description');
    assert.ok(apiUrls.some(function (u) { return u.indexOf('https://es.wikipedia.org/w/api.php') === 0; }),
      'es-region scan searches es.wikipedia.org');

    // ── _wikiTitleFromUrl: plain + Wikidata with lang-aware sitelink ──
    assert.strictEqual(
      await mod._wikiTitleFromUrl('https://es.wikipedia.org/wiki/Lagunas_de_Ruidera'),
      'Lagunas_de_Ruidera',
      'plain wiki URL title extracted');

    // Wikidata Q-id: mocked sitelinks prefer the URL's language (eswiki).
    global.fetch = function () {
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve({
          entities: { Q999: { sitelinks: { eswiki: { title: 'Lagunas de Ruidera (es)' }, enwiki: { title: 'Ruidera Lakes (en)' } } } }
        }); }
      });
    };
    const defaultWikiTitle = await mod._wikiTitleFromUrl('https://www.wikidata.org/wiki/Q999');
    assert.strictEqual(defaultWikiTitle, 'Ruidera_Lakes_(en)', 'wikidata URL (no lang) falls back to enwiki');

    const esWikiTitleViaEs = await mod._wikiTitleFromUrl('https://es.wikipedia.org/wiki/Q999');
    assert.strictEqual(esWikiTitleViaEs, 'Lagunas_de_Ruidera_(es)',
      'wikidata es URL prefers eswiki sitelink (got: ' + esWikiTitleViaEs + ')');

    // ── fetchNearbyLocations end-to-end (regression: log-line ReferenceError) ──
    // A valid Overpass response with elements must NOT be swallowed by the
    // endpoint-failure path. Previously the success-path log referenced an
    // out-of-scope `category` variable → ReferenceError inside the try block
    // → routed to "all endpoints failed" → returned [] to the Discovery tab
    // even for well-populated areas ("server returned nothing").
    mod._resetCacheForTesting();
    let overpassBodies = [];
    global.fetch = function (url, opts) {
      if (String(url).indexOf('wikipedia.org/w/api.php') !== -1) {
        // Wiki opensearch — return nothing so enrichment stays quiet.
        return Promise.resolve({ ok: true, json() { return Promise.resolve(['q', [], [], []]); } });
      }
      if (String(url).indexOf('overpass') !== -1) {
        overpassBodies.push(String((opts && opts.body) || ''));
        // external-http.js reads the body via text() (readBodyWithLimit),
        // then the caller parses it — the stub must return the raw JSON text.
        const overpassPayload = JSON.stringify({
          elements: [
            { type: 'node', id: 1, lat: 38.99, lon: -3.93, tags: { name: 'Castillo de Peñarroya', historic: 'castle' } },
            { type: 'node', id: 2, lat: 38.98, lon: -3.92, tags: { name: 'Alto de la Sierra', natural: 'peak' } }
          ]
        });
        return Promise.resolve({
          ok: true,
          status: 200,
          text() { return Promise.resolve(overpassPayload); }
        });
      }
      // Wikidata / summary fallback.
      return Promise.resolve({ ok: true, json() { return Promise.resolve({}); } });
    };
    const landmarks = await mod.fetchNearbyLocations(38.98395992500555, -3.930625244282731, true, 50000, 'all');
    assert.ok(Array.isArray(landmarks) && landmarks.length === 2,
      'valid Overpass response returns its landmarks (got ' + (landmarks ? landmarks.length : 'null') + ' — success-path ReferenceError regression)');
    const castle = landmarks.find(function (l) { return l.name === 'Castillo de Peñarroya'; });
    assert.ok(castle && castle.category === 'historic',
      'mapped landmark carries its category (historic castle)');
    assert.ok(overpassBodies.length >= 1 && overpassBodies[0].indexOf('data=') === 0,
      'Overpass POST body sent form-urlencoded');
    assert.ok(landmarks[0].lat === 38.99 && landmarks[0].lon === -3.93,
      'landmark coordinates pass through');

    // ── Fallback covers the WHOLE scan radius ────────────────────────
    // Production report: "never more than 10 elements and never further than
    // 10 km, always the same kinds of places". Overpass was answering 502, so
    // this fallback was the scan: the generator query clamped every radius to
    // 10 km and geo-tagged only ten of its pages. The list API + sampled
    // centres must now answer a wide scan with results across that radius.
    mod._resetCacheForTesting();
    const geoUrls = [];
    global.fetch = function (url) {
      const href = String(url);
      if (href.indexOf('list=geosearch') !== -1) {
        geoUrls.push(href);
        const coord = decodeURIComponent((href.match(/gscoord=([^&]+)/) || [])[1] || '');
        const lat = Number(coord.split('|')[0]);
        const lon = Number(coord.split('|')[1]);
        return Promise.resolve({
          ok: true,
          json() {
            return Promise.resolve({ query: { geosearch: [
              { pageid: Math.round(lat * 1e5) * 1000 + 1, title: 'Lugar ' + lat.toFixed(2), lat: lat, lon: lon, dist: 0 }
            ] } });
          }
        });
      }
      if (href.indexOf('overpass') !== -1) {
        return Promise.resolve({
          ok: false, status: 502,
          text() { return Promise.resolve('# 502 Gateway Timeout'); }
        });
      }
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve({}); },
        text() { return Promise.resolve('{}'); }
      });
    };
    const wide = await mod.fetchNearbyLocations(38.9848, -3.9291, true, 50000, 'all');
    assert.ok(geoUrls.length > 1,
      'a 50 km scan samples more than one geosearch centre (got ' + geoUrls.length + ')');
    assert.ok(geoUrls.every(function (u) { return u.indexOf('gsradius=10000') !== -1; }),
      'every request clamps its own radius to the API maximum');
    assert.ok(wide.length > 1, 'the merged fallback list is not capped at one 10 km disc');
    const far = wide.filter(function (item) {
      return mod._distanceKm(38.9848, -3.9291, item.lat, item.lon) > 10;
    });
    assert.ok(far.length > 0, 'the fallback returns places beyond 10 km (got ' + far.length + ')');
    assert.ok(wide.every(function (item) { return item.pageid === undefined; }),
      'the provider-internal pageid never reaches the client DTO');
    assert.ok(wide.every(function (item) { return item.source === 'wikipedia'; }),
      'the fallback tags its provenance, so the panel can say the scan is degraded');

    console.log('overpass wiki enrichment tests passed');
  } finally {
    global.fetch = previousFetch;
    global.window = previousWindow;
  }
}

run().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
