'use strict';

const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const { createProvidersRouter } = require('./providers.routes.mjs');

function request(port, options, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: options.method || 'POST',
      path: options.path,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => { chunks.push(chunk); });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        // Raw mode for binary responses (weather-map tiles) — no JSON parse.
        if (options.raw) return resolve({ status: res.statusCode, headers: res.headers, raw: buf });
        const text = buf.toString('utf8');
        resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null });
      });
    });
    req.on('error', reject);
    // GET/HEAD carry no body (the async image-search handler would otherwise
    // respond before the body is consumed and Node's HTTP server 400s).
    req.end(options.method === 'GET' || options.method === 'HEAD' ? undefined : JSON.stringify(body));
  });
}

(async () => {
  const app = express();
  app.use(express.json());
  let authenticated = true;
  let keysIncludeWeather = true;
  const calls = [];
  const router = createProvidersRouter({
    ensureAuthenticated: (req, res, next) => {
      if (!authenticated) return res.status(401).json({ error: 'Authentication required.' });
      req.user = { id: 'user-1', isDeveloper: false };
      return next();
    },
    rateLimit: (_req, _res, next) => next(),
    getUser: async () => ({
      id: 'user-1',
      isDeveloper: false,
      apiKeys: { openrouteservice: 'encrypted-placeholder', openweather: 'encrypted-owm' },
    }),
    apiKeyCrypto: {
      decryptApiKeys: () => ({
        openrouteservice: 'user-secret-route-key',
        openweather: keysIncludeWeather ? 'user-owm-tile-key' : '',
      }),
    },
    apiKeyEncryptionKey: 'test-key',
    getDevEnvKeys: () => ({ openrouteservice: 'developer-secret-route-key' }),
    buildEffectiveApiKeys: (userKeys, devKeys) => ({
      openrouteservice: devKeys.openrouteservice || userKeys.openrouteservice,
      openweather: (devKeys && devKeys.openweather) || userKeys.openweather || '',
    }),
    externalFetch: async (url, options) => {
      calls.push({ url, options });
      // Simulate provider auth failures for a specific bad key so the
      // generic 200 fixture stays valid for the success assertions.
      if (url.includes('BAD_KEY')) {
        throw Object.assign(new Error('upstream rejected key'), { code: 'HTTP_ERROR', status: 401 });
      }
      if (url.includes('tile.openweathermap.org') && url.includes('/temp_new/')) {
        // Simulate an OWM subscription with no weather-maps entitlement.
        throw Object.assign(new Error('no tile entitlement'), { code: 'HTTP_ERROR', status: 403 });
      }
      if (url.includes('tile.openweathermap.org')) {
        return { status: 200, buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xaa, 0xbb]), bytes: 10 };
      }
      if (url.includes('api.openverse.org')) {
        return { status: 200, json: () => ({ results: [{ url: 'https://images.example.com/pants.jpg' }] }) };
      }
      if (url.includes('wikipedia.org/api/rest_v1/page/summary/')) {
        return { status: 200, json: () => ({
          extract: 'Madrid is the capital of Spain.',
          thumbnail: { source: 'https://upload.wikimedia.org/madrid-thumb.jpg' },
          content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Madrid' } },
        }) };
      }
      if (url.includes('api.open-meteo.com/v1/elevation')) {
        // Open-Meteo answers with exactly one elevation per requested point —
        // mirror that so a single-coordinate lookup is testable.
        const latList = (url.match(/latitude=([^&]*)/) || [])[1];
        const count = latList ? decodeURIComponent(latList).split(',').length : 0;
        const canonical = [300.4, 410.8, 379.9];
        const elevation = Array.from({ length: count }, (_, i) => (
          canonical[i] !== undefined ? canonical[i] : 250.5
        ));
        return { status: 200, json: () => ({ elevation }) };
      }
      return {
        status: 200,
        json: () => ({ type: 'FeatureCollection', features: [{ type: 'Feature' }] }),
      };
    },
  });
  app.use('/api/providers', router);

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const port = server.address().port;
  try {
    const invalid = await request(port, { path: '/api/providers/openrouteservice/route' }, { profile: 'bad', coordinates: [[1, 2]] });
    assert.equal(invalid.status, 400);
    assert.equal(calls.length, 0);

    const verification = await request(port, { path: '/api/providers/openrouteservice/verify' }, { key: 'user-secret-route-key' });
    assert.equal(verification.status, 200);
    assert.equal(verification.body.valid, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.headers.Authorization, 'user-secret-route-key');

    const valid = await request(port, { path: '/api/providers/openrouteservice/route' }, {
      profile: 'foot-hiking',
      coordinates: [[8.68, 49.41], [8.69, 49.42]],
    });
    assert.equal(valid.status, 200);
    assert.equal(valid.body.route.type, 'FeatureCollection');
    assert.equal(calls.length, 2);
    assert.equal(calls[1].options.headers.Authorization, 'user-secret-route-key');
    assert.ok(!JSON.stringify(valid.body).includes('user-secret-route-key'));
    assert.ok(!JSON.stringify(verification.body).includes('user-secret-route-key'));

    const invalidVerification = await request(port, { path: '/api/providers/openrouteservice/verify' }, { key: '' });
    assert.equal(invalidVerification.status, 400);
    assert.equal(calls.length, 2);

    // PR-A3 — server-owned verify adapters for the remaining providers.
    // Each probes the upstream with the user-typed key and returns only
    // { valid } / stable codes — never the credential.
    const owmVerify = await request(port, { path: '/api/providers/openweather/verify' }, { key: 'owm-key-1234567890' });
    assert.equal(owmVerify.status, 200);
    assert.equal(owmVerify.body.valid, true);
    assert.ok(calls.some(c => c.url.includes('api.openweathermap.org') && c.url.includes('appid=owm-key-1234567890')));
    assert.ok(!JSON.stringify(owmVerify.body).includes('owm-key-1234567890'));

    const nasaVerify = await request(port, { path: '/api/providers/nasa/verify' }, { key: 'nasa-demo-key' });
    assert.equal(nasaVerify.status, 200);
    assert.equal(nasaVerify.body.valid, true);
    assert.ok(calls.some(c => c.url.includes('api.nasa.gov') && c.url.includes('api_key=nasa-demo-key')));
    assert.ok(!JSON.stringify(nasaVerify.body).includes('nasa-demo-key'));

    const ipgVerify = await request(port, { path: '/api/providers/ipgeolocation/verify' }, { key: 'ipg-key-1234567890abcdef' });
    assert.equal(ipgVerify.status, 200);
    assert.equal(ipgVerify.body.valid, true);
    assert.ok(calls.some(c => c.url.includes('api.ipgeolocation.io') && c.url.includes('apiKey=ipg-key-1234567890abcdef')));
    assert.ok(!JSON.stringify(ipgVerify.body).includes('ipg-key-1234567890abcdef'));

    const otmVerify = await request(port, { path: '/api/providers/opentripmap/verify' }, { key: 'otm-key-1234567890' });
    assert.equal(otmVerify.status, 200);
    assert.equal(otmVerify.body.valid, true);
    assert.ok(calls.some(c => c.url.includes('api.opentripmap.com/0.1/en/places/radius') && c.url.includes('apikey=otm-key-1234567890')));
    assert.ok(!JSON.stringify(otmVerify.body).includes('otm-key-1234567890'));

    // Invalid key → PROVIDER_AUTH_FAILED, still HTTP 200 with valid:false
    // (same contract as the ORS verify flow).
    const badVerify = await request(port, { path: '/api/providers/openweather/verify' }, { key: 'BAD_KEY' });
    assert.equal(badVerify.status, 200);
    assert.equal(badVerify.body.valid, false);
    assert.equal(badVerify.body.code, 'PROVIDER_AUTH_FAILED');

    // Empty key is rejected by the schema before any upstream call.
    const emptyVerify = await request(port, { path: '/api/providers/nasa/verify' }, { key: '   ' });
    assert.equal(emptyVerify.status, 400);

    // Gear photo Auto-Fill (user request): /image-search fetches the ACTUAL
    // first match's direct image URL from Openverse (keyless) so the dialog
    // never stores a Google Images SEARCH link. The response carries only
    // the image URL.
    const imgSearch = await request(port, { method: 'GET', path: '/api/providers/image-search?q=pants' }, {});
    assert.equal(imgSearch.status, 200);
    assert.equal(imgSearch.body.imageUrl, 'https://images.example.com/pants.jpg', 'image-search returns the first direct image URL');
    assert.ok(calls.some(c => c.url.includes('api.openverse.org/v1/images/?q=pants&page_size=1')), 'image-search queries Openverse with the cleaned term');

    // Missing/empty query is rejected by the schema before any upstream call.
    const emptyImgSearch = await request(port, { method: 'GET', path: '/api/providers/image-search?q=' }, {});
    assert.equal(emptyImgSearch.status, 400);
    assert.ok(!JSON.stringify(imgSearch.body).includes('user-secret-route-key'));

    // Wikipedia summary proxy (client WikiService.getSummary now routes
    // through this endpoint — Wikipedia rejects the browser preflight that
    // carries a custom User-Agent). Returns only { summary, thumbnail, url }.
    const wiki = await request(port, { method: 'GET', path: '/api/providers/wikipedia/summary?title=madrid&lang=en' }, {});
    assert.equal(wiki.status, 200);
    assert.equal(wiki.body.summary, 'Madrid is the capital of Spain.', 'summary extract returned');
    assert.equal(wiki.body.thumbnail, 'https://upload.wikimedia.org/madrid-thumb.jpg', 'thumbnail URL returned');
    assert.equal(wiki.body.url, 'https://en.wikipedia.org/wiki/Madrid', 'article URL returned');
    assert.ok(calls.some(c => c.url.includes('en.wikipedia.org/api/rest_v1/page/summary/madrid')),
      'proxy queries the language-correct Wikipedia REST summary');

    // Missing title is rejected by the schema before any upstream call.
    const beforeEmpty = calls.length;
    const emptyWiki = await request(port, { method: 'GET', path: '/api/providers/wikipedia/summary?title=&lang=en' }, {});
    assert.equal(emptyWiki.status, 400);
    assert.equal(calls.length, beforeEmpty, 'empty title never reaches Wikipedia');

    // Per-waypoint elevation (keyless Open-Meteo proxy): the MapPanel draws a
    // real profile for freshly-dropped waypoints without a full ORS route.
    const elev = await request(port, { path: '/api/providers/elevation' }, {
      coordinates: [[8.68, 49.41], [8.69, 49.42], [8.70, 49.43]],
    });
    assert.equal(elev.status, 200);
    assert.deepEqual(elev.body.elevations, [300, 411, 380], 'elevations rounded + returned in waypoint order');
    assert.ok(calls.some(c => c.url.includes('api.open-meteo.com/v1/elevation')
      && c.url.includes('latitude=49.410000%2C49.420000%2C49.430000')
      && c.url.includes('longitude=8.680000%2C8.690000%2C8.700000')),
      'elevation proxy queries Open-Meteo with lat/lon in order');
    assert.ok(!JSON.stringify(elev.body).includes('openrouteservice'), 'elevation response never touches ORS keys');

    // A SINGLE coordinate is a valid elevation question: the MapPanel's
    // incremental fetch asks only for the waypoints still missing elevation,
    // and that set is often one point. It must reach Open-Meteo, not bounce
    // off the route schema's two-point minimum.
    const singleElev = await request(port, { path: '/api/providers/elevation' }, { coordinates: [[8.68, 49.41]] });
    assert.equal(singleElev.status, 200, 'single-coordinate elevation lookup is accepted');
    assert.ok(Array.isArray(singleElev.body.elevations) && singleElev.body.elevations.length === 1,
      'single-coordinate lookup returns one elevation');

    // An EMPTY coordinate list is still rejected before any upstream call.
    const beforeElev = calls.length;
    const invalidElev = await request(port, { path: '/api/providers/elevation' }, { coordinates: [] });
    assert.equal(invalidElev.status, 400);
    assert.equal(calls.length, beforeElev, 'empty elevation request never reaches Open-Meteo');

    // Over the 50-coordinate cap: rejected before any upstream call (the cap
    // bounds upstream work per request, same as the route adapter).
    const beforeElevCap = calls.length;
    const overCapElev = await request(port, { path: '/api/providers/elevation' }, {
      coordinates: Array.from({ length: 51 }, (_, i) => [8 + i / 1000, 49]),
    });
    assert.equal(overCapElev.status, 400);
    assert.equal(calls.length, beforeElevCap, 'over-cap elevation request never reaches Open-Meteo');

    // Weather-map tile proxy (user request 2026-09): server-owned fetch of
    // OWM tiles with the resolved key — the browser never sees the key, and
    // the raw PNG bytes stream back unchanged.
    const tileBefore = calls.length;
    const tile = await request(port, {
      method: 'GET',
      path: '/api/providers/weather-map/tile/precipitation_new/5/10/8.png',
      raw: true,
    }, {});
    assert.equal(tile.status, 200);
    assert.equal(tile.headers['content-type'], 'image/png', 'tile responds as image/png');
    assert.equal(tile.headers['x-weather-map-cache'], 'miss', 'first fetch is a cache miss');
    assert.deepEqual([...tile.raw], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xaa, 0xbb], 'tile bytes pass through unchanged');
    assert.ok(calls.some(c => c.url === 'https://tile.openweathermap.org/map/precipitation_new/5/10/8.png?appid=user-owm-tile-key'),
      'upstream uses the resolved OWM key');
    assert.ok(calls.some(c => c.options && c.options.binary === true), 'tile fetched in binary mode');
    assert.equal(calls.length, tileBefore + 1, 'tile fetch hits upstream exactly once');

    // Second request for the same tile is served from the in-memory cache
    // (no upstream call, no key resolution).
    const cachedTile = await request(port, {
      method: 'GET',
      path: '/api/providers/weather-map/tile/precipitation_new/5/10/8.png',
      raw: true,
    }, {});
    assert.equal(cachedTile.status, 200);
    assert.equal(cachedTile.headers['x-weather-map-cache'], 'hit', 'second fetch is a cache hit');
    assert.equal(calls.length, tileBefore + 1, 'cached tile never reaches upstream');

    // A 403 from the tile host (valid key, no map-tiles entitlement) maps to
    // PROVIDER_AUTH_FAILED with a distinct message — the client can render
    // the graceful plan-limitation notice instead of a generic error.
    const noTiles = await request(port, { method: 'GET', path: '/api/providers/weather-map/tile/temp_new/3/4/2.png' }, {});
    assert.equal(noTiles.status, 502);
    assert.equal(noTiles.body.code, 'PROVIDER_AUTH_FAILED');
    assert.ok(!JSON.stringify(noTiles.body).includes('user-owm-tile-key'), 'error never leaks the key');

    // Missing OWM key → 409 PROVIDER_KEY_MISSING (client shows the key CTA).
    keysIncludeWeather = false;
    const noKeyTile = await request(port, { method: 'GET', path: '/api/providers/weather-map/tile/wind_new/4/6/3.png' }, {});
    assert.equal(noKeyTile.status, 409);
    assert.equal(noKeyTile.body.code, 'PROVIDER_KEY_MISSING');
    keysIncludeWeather = true;

    // Invalid coordinates / unknown layer are rejected before any upstream
    // call (no key resolution, no external fetch).
    const beforeBad = calls.length;
    const badLayer = await request(port, { method: 'GET', path: '/api/providers/weather-map/tile/hail_new/5/10/8.png' }, {});
    assert.equal(badLayer.status, 400);
    const badCoords = await request(port, { method: 'GET', path: '/api/providers/weather-map/tile/precipitation_new/5/32/8.png' }, {});
    assert.equal(badCoords.status, 400);
    const badZoom = await request(port, { method: 'GET', path: '/api/providers/weather-map/tile/precipitation_new/22/1/1.png' }, {});
    assert.equal(badZoom.status, 400);
    assert.equal(calls.length, beforeBad, 'invalid tiles never reach upstream');

    authenticated = false;
    const unauthorized = await request(port, { path: '/api/providers/openrouteservice/route' }, {
      coordinates: [[8.68, 49.41], [8.69, 49.42]],
    });
    assert.equal(unauthorized.status, 401);

    const unauthorizedImg = await request(port, { method: 'GET', path: '/api/providers/image-search?q=pants' }, {});
    assert.equal(unauthorizedImg.status, 401, 'image-search requires authentication');

    const unauthorizedWiki = await request(port, { method: 'GET', path: '/api/providers/wikipedia/summary?title=madrid' }, {});
    assert.equal(unauthorizedWiki.status, 401, 'wikipedia summary requires authentication');

    const unauthorizedElev = await request(port, { path: '/api/providers/elevation' }, {
      coordinates: [[8.68, 49.41], [8.69, 49.42]],
    });
    assert.equal(unauthorizedElev.status, 401, 'elevation requires authentication');

    const unauthorizedTile = await request(port, { method: 'GET', path: '/api/providers/weather-map/tile/precipitation_new/5/10/8.png' }, {});
    assert.equal(unauthorizedTile.status, 401, 'weather-map tiles require authentication');

    console.log('providers.routes.tests.js: all assertions passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error('providers.routes.tests.js FAILED:', error);
  process.exitCode = 1;
});
