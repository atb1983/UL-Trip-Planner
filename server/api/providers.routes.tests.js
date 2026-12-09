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
        const text = buf.toString('utf8');
        // A 404 from the app's HTML fallback is not JSON — keep the raw text so
        // status-only assertions on removed routes still work.
        let body = null;
        try { body = text ? JSON.parse(text) : null; } catch { body = text; }
        resolve({ status: res.statusCode, body });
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
  const calls = [];
  // Garmin Personal API: the key is exchanged for a short-lived JWT (plain
  // text, not JSON) and the activity list is then read with that token. The
  // key is mutable so the same server can exercise the missing-key and
  // rejected-key paths without a second router.
  const GARMIN_TOKEN = 'garmin-access-token-abc';
  let garminKey = 'user-garmin-personal-key-1234';
  // A failure the routing provider answers with, toggled per case below.
  let routeFailure = null;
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
        openweather: 'user-owm-key',
        garmin: garminKey,
      }),
    },
    apiKeyEncryptionKey: 'test-key',
    getDevEnvKeys: () => ({ openrouteservice: 'developer-secret-route-key' }),
    buildEffectiveApiKeys: (userKeys, devKeys) => ({
      openrouteservice: devKeys.openrouteservice || userKeys.openrouteservice,
      openweather: (devKeys && devKeys.openweather) || userKeys.openweather || '',
      garmin: (devKeys && devKeys.garmin) || userKeys.garmin || '',
    }),
    externalFetch: async (url, options) => {
      calls.push({ url, options });
      if (routeFailure && url.includes('/openrouteservice/v2/directions')) {
        throw Object.assign(new Error(routeFailure.message || 'route failed'), routeFailure);
      }
      if (url.includes('personalapitoken-service')) {
        if (garminKey.startsWith('BAD_')) {
          throw Object.assign(new Error('upstream rejected key'), { code: 'HTTP_ERROR', status: 401 });
        }
        // The real endpoint answers with the bare JWT as text/plain, so a
        // JSON-only reader would lose every token.
        return { status: 200, text: () => GARMIN_TOKEN, json: () => { throw new SyntaxError('not json'); } };
      }
      if (url.includes('activitylist-service')) {
        return { status: 200, json: () => ([{
          activityId: 991,
          activityName: 'Morning Run',
          activityType: { typeKey: 'running' },
          startTimeLocal: '2026-11-01T07:12:00.0',
          distance: 5200,
          duration: 1900,
        }]) };
      }
      // Simulate provider auth failures for a specific bad key so the
      // generic 200 fixture stays valid for the success assertions.
      if (url.includes('BAD_KEY')) {
        throw Object.assign(new Error('upstream rejected key'), { code: 'HTTP_ERROR', status: 401 });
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
    // The URL is the contract with the provider. HeiGIT serves every API under
    // its own prefix, and the directions path WITHOUT /openrouteservice is an
    // nginx HTML 404 — which the failure mapping used to report as "these
    // points are unroutable" while the trip was perfectly fine (2026-12-06).
    // Pinning the exact endpoint is what makes a base-URL edit fail here
    // instead of in the user's route calculation.
    assert.equal(calls[0].url, 'https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson');
    assert.equal(calls[1].url, 'https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson');
    assert.deepEqual(JSON.parse(calls[1].options.body || '{}').extra_info, ['surface'],
      'the route request asks ORS for the surface extra info the map paints');
    // ORS defaults to `recommended` (scenic), so a route the app states a
    // distance and ETA for was not the quickest walkable line unless the
    // preference is sent. Pinned here because the request body is the contract.
    assert.equal(JSON.parse(calls[1].options.body || '{}').preference, 'fastest',
      'the route asks for the quickest walkable line, not the provider default');
    assert.ok(!JSON.stringify(valid.body).includes('user-secret-route-key'));
    assert.ok(!JSON.stringify(verification.body).includes('user-secret-route-key'));

    const invalidVerification = await request(port, { path: '/api/providers/openrouteservice/verify' }, { key: '' });
    assert.equal(invalidVerification.status, 400);
    assert.equal(calls.length, 2);

    // A ROUTING failure says what happened (user report 2026-12-05: a failed
    // calculation reported only "The routing provider is temporarily
    // unavailable"). ORS answers 4xx for a request it cannot route, and that is
    // the user's trip to fix, not an outage to wait out.
    const callsBeforeFailures = calls.length;
    const routeBody = { profile: 'foot-hiking', coordinates: [[8.68, 49.41], [8.69, 49.42]] };
    routeFailure = { code: 'HTTP_ERROR', status: 404, providerCode: '2010' };
    const unroutable = await request(port, { path: '/api/providers/openrouteservice/route' }, routeBody);
    assert.equal(unroutable.status, 422, 'an unroutable request is not a provider outage');
    assert.equal(unroutable.body.code, 'PROVIDER_ROUTE_UNROUTABLE');
    assert.match(unroutable.body.error, /could not route between these points/);
    assert.ok(!JSON.stringify(unroutable.body).includes('user-secret-route-key'),
      'and nothing about the key travels with it');

    // A bare 404 (no provider code) is a wrong/retired endpoint, not a trip the
    // router cannot walk: it must read as an outage, never as "move a waypoint".
    routeFailure = { code: 'HTTP_ERROR', status: 404 };
    const endpointGone = await request(port, { path: '/api/providers/openrouteservice/route' }, routeBody);
    assert.equal(endpointGone.status, 502, 'an endpoint 404 is not blamed on the user\u2019s waypoints');
    assert.equal(endpointGone.body.code, 'PROVIDER_UNAVAILABLE');

    routeFailure = { code: 'HTTP_ERROR', status: 401 };
    const rejectedKey = await request(port, { path: '/api/providers/openrouteservice/route' }, routeBody);
    assert.equal(rejectedKey.status, 502);
    assert.equal(rejectedKey.body.code, 'PROVIDER_AUTH_FAILED');

    routeFailure = { code: 'HTTP_429', status: 429 };
    const limited = await request(port, { path: '/api/providers/openrouteservice/route' }, routeBody);
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'PROVIDER_RATE_LIMITED');

    routeFailure = { code: 'HTTP_5XX', status: 503 };
    const outage = await request(port, { path: '/api/providers/openrouteservice/route' }, routeBody);
    assert.equal(outage.status, 502);
    assert.equal(outage.body.code, 'PROVIDER_UNAVAILABLE', 'a real outage keeps the retry message');

    routeFailure = { code: 'TIMEOUT' };
    const timedOut = await request(port, { path: '/api/providers/openrouteservice/route' }, routeBody);
    assert.equal(timedOut.status, 502);
    assert.equal(timedOut.body.code, 'PROVIDER_UNAVAILABLE');

    routeFailure = null;
    // The failures above were probes, not part of the library the later
    // assertions count upstream calls against.
    calls.length = callsBeforeFailures;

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

    const otmVerify = await request(port, { path: '/api/providers/opentripmap/verify' }, { key: 'otm-key-1234567890' });
    assert.equal(otmVerify.status, 200);
    assert.equal(otmVerify.body.valid, true);
    assert.ok(calls.some(c => c.url.includes('api.opentripmap.com/0.1/en/places/radius') && c.url.includes('apikey=otm-key-1234567890')));
    assert.ok(!JSON.stringify(otmVerify.body).includes('otm-key-1234567890'));

    // Garmin personal API keys are long opaque tokens, and the SAVE schema
    // already accepts up to 2000 chars. The verify schema used to stop at 500,
    // so a saved key's probe 400'd and the panel re-enabled its CTA even
    // though the key was configured (user report: verified + saved still read
    // "Verify key").
    const longGarminKey = 'A'.repeat(1200);
    const garminVerify = await request(port, { path: '/api/providers/garmin/verify' }, { key: longGarminKey });
    assert.equal(garminVerify.status, 200, 'a long Garmin personal key verifies');
    assert.equal(garminVerify.body.valid, true);
    assert.ok(!JSON.stringify(garminVerify.body).includes(longGarminKey),
      'Garmin verify never echoes the key');

    // Garmin activity sync: the key is exchanged for a JWT inside the adapter
    // and the activities come back without either credential.
    const garminCallsBefore = calls.length;
    const garminSync = await request(port, { method: 'GET', path: '/api/providers/garmin/activities?limit=50' }, {});
    assert.equal(garminSync.status, 200, 'Garmin activity sync succeeds');
    assert.ok(Array.isArray(garminSync.body.activities), 'the response carries an activities array');
    assert.equal(garminSync.body.activities.length, 1, 'every returned activity is forwarded');
    assert.equal(garminSync.body.activities[0].activityName, 'Morning Run');
    const garminCalls = calls.slice(garminCallsBefore);
    const tokenCall = garminCalls.find((c) => c.url.includes('personalapitoken-service'));
    const listCall = garminCalls.find((c) => c.url.includes('activitylist-service'));
    assert.ok(tokenCall, 'the Personal API key is exchanged for a token');
    assert.equal(tokenCall.options.method, 'POST');
    assert.equal(tokenCall.options.headers.Authorization, 'ApiKey ' + garminKey);
    assert.ok(listCall, 'the activity list is fetched with the token');
    assert.equal(listCall.options.headers.Authorization, 'Bearer ' + GARMIN_TOKEN);
    assert.ok(!JSON.stringify(garminSync.body).includes(garminKey), 'the key never reaches the browser');
    assert.ok(!JSON.stringify(garminSync.body).includes(GARMIN_TOKEN), 'the token never reaches the browser');

    // Backfill paging: the offset reaches Garmin verbatim, and an offset past
    // the safety range fails before the provider is called.
    const backfillCallsBefore = calls.length;
    const garminPage = await request(port, { method: 'GET', path: '/api/providers/garmin/activities?start=100&limit=100' }, {});
    assert.equal(garminPage.status, 200, 'a backfill page is served');
    const pageCall = calls.slice(backfillCallsBefore).find((c) => c.url.includes('activitylist-service'));
    assert.ok(pageCall, 'the backfill page is fetched from Garmin');
    assert.ok(/[?&]start=100(&|$)/.test(pageCall.url), 'the offset reaches Garmin (' + pageCall.url + ')');
    assert.ok(/[?&]limit=100(&|$)/.test(pageCall.url), 'the page size reaches Garmin (' + pageCall.url + ')');
    const garminBeforeBadOffset = calls.length;
    const garminBadOffset = await request(port, { method: 'GET', path: '/api/providers/garmin/activities?start=10001' }, {});
    assert.equal(garminBadOffset.status, 400);
    assert.equal(calls.length, garminBeforeBadOffset, 'an out-of-range offset never reaches Garmin');

    // Query bounds are enforced before any upstream call.
    const garminBeforeBadQuery = calls.length;
    const garminBadLimit = await request(port, { method: 'GET', path: '/api/providers/garmin/activities?limit=101' }, {});
    assert.equal(garminBadLimit.status, 400);
    const garminBadDate = await request(port, { method: 'GET', path: '/api/providers/garmin/activities?startDate=11%2F01%2F2026' }, {});
    assert.equal(garminBadDate.status, 400);
    assert.equal(calls.length, garminBeforeBadQuery, 'invalid Garmin queries never reach the provider');

    // No key → fail closed before the provider is called.
    garminKey = '';
    const garminNoKeyBefore = calls.length;
    const garminNoKey = await request(port, { method: 'GET', path: '/api/providers/garmin/activities' }, {});
    assert.equal(garminNoKey.status, 409);
    assert.equal(garminNoKey.body.code, 'PROVIDER_KEY_MISSING');
    assert.equal(calls.length, garminNoKeyBefore, 'a missing key never reaches Garmin');

    // A rejected/expired key is a stable auth code, not a generic 500.
    garminKey = 'BAD_GARMIN_PERSONAL_KEY';
    const garminExpired = await request(port, { method: 'GET', path: '/api/providers/garmin/activities' }, {});
    assert.equal(garminExpired.status, 502);
    assert.equal(garminExpired.body.code, 'PROVIDER_AUTH_FAILED');
    garminKey = 'user-garmin-personal-key-1234';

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

    // A title that names nothing (the bare coordinate pair a location keeps
    // when reverse-geocoding never resolved a name) is rejected the same way.
    // Upstream answers 404 for it, and the provider error mapping turned that
    // into a 502 PROVIDER_UNAVAILABLE -- i.e. a healthy home base reported a
    // provider outage, burnt a rate-limit token and wrote a [PROVIDER] log
    // line for a request that could never succeed. The browser asked for
    // ?title=38.9840,%20-3.9298; the boundary now answers 400 instead.
    for (const badTitle of ['38.9840, -3.9298', '(no-server-geocoder) 38.9839, -3.9305', '38.9840,-3.9298', '1990']) {
      const beforeBad = calls.length;
      const badWiki = await request(port, {
        method: 'GET',
        path: '/api/providers/wikipedia/summary?title=' + encodeURIComponent(badTitle) + '&lang=en',
      }, {});
      assert.equal(badWiki.status, 400, 'a non-name title is a validation error, not a provider outage: ' + JSON.stringify(badTitle));
      assert.equal(badWiki.body.code, 'PROVIDER_VALIDATION_ERROR', 'stable code for a non-name title: ' + JSON.stringify(badTitle));
      assert.equal(calls.length, beforeBad, 'a non-name title never reaches Wikipedia: ' + JSON.stringify(badTitle));
    }

    // The rule is 'a title names a page', not 'no digits': real articles that
    // start with a number, and titles in any script, are still served.
    for (const goodTitle of ['1990s in Spain', '4K television', 'Route 66', 'Peña de Francia']) {
      const goodWiki = await request(port, {
        method: 'GET',
        path: '/api/providers/wikipedia/summary?title=' + encodeURIComponent(goodTitle) + '&lang=en',
      }, {});
      assert.equal(goodWiki.status, 200, 'a real article title is still proxied: ' + JSON.stringify(goodTitle));
    }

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

    const unauthorizedGarmin = await request(port, { method: 'GET', path: '/api/providers/garmin/activities' }, {});
    assert.equal(unauthorizedGarmin.status, 401, 'Garmin activity sync requires authentication');

    // The weather-map tile proxy is gone (widget removed): the path must no
    // longer be served at all, authenticated or not.
    const goneTiles = await request(port, { method: 'GET', path: '/api/providers/weather-map/tile/precipitation_new/5/10/8.png' }, {});
    assert.equal(goneTiles.status, 404, 'the weather-map tile proxy is no longer mounted');

    console.log('providers.routes.tests.js: all assertions passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error('providers.routes.tests.js FAILED:', error);
  process.exitCode = 1;
});
