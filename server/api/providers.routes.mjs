import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';

const coordinatesSchema = z.array(
  z.tuple([
    z.number().finite().min(-180).max(180),
    z.number().finite().min(-90).max(90),
  ])
).min(2, 'At least two route points are required.').max(50, 'Too many route points.');

const routeSchema = z.object({
  profile: z.enum(['foot-hiking', 'cycling-regular', 'driving-car']).default('foot-hiking'),
  coordinates: coordinatesSchema,
  elevation: z.boolean().optional().default(true),
  // QUICKEST, not prettiest. ORS's own default for the directions endpoint is
  // `recommended`, which trades time for scenic/trail ways, so a route the app
  // printed a distance and ETA for was not the fastest walkable line. The
  // preference is explicit now. There is no "no roads" switch to set with it:
  // `avoid_features` offers `highways` for driving-* only, and foot-* accepts
  // just ferries/fords/steps. What keeps a walking route off roads is the
  // foot profile's own waytype table, where trunk/primary/secondary/tertiary
  // are the "better avoided (but still allowed)" class and footway/path/
  // steps/pedestrian/track are the safe class — so `fastest` on foot-hiking is
  // the quickest PATH line, not the quickest asphalt line.
  preference: z.enum(['fastest', 'shortest', 'recommended']).default('fastest'),
});

// Per-waypoint elevation lookup (Open-Meteo, keyless). The MapPanel draws a
// real elevation profile as soon as the user drops waypoints — without
// waiting for a full ORS route calculation. Coordinates are [lon, lat] like
// every other map provider call.
//
// One coordinate is a VALID elevation question ("how high is this point?")
// and Open-Meteo answers it, so elevation deliberately has its own minimum of
// 1 rather than borrowing the route schema's 2. The MapPanel's incremental
// fetch sends only the waypoints that still lack elevation, and that set is
// routinely a single point (the third waypoint of a route drawn one at a
// time) — the route minimum used to reject it with the route-shaped message
// "At least two route points are required.", which silently left those
// waypoints without elevation. The 50 cap stays: it bounds upstream work per
// request exactly as it does for /openrouteservice/route.
const elevationCoordinatesSchema = z.array(
  z.tuple([
    z.number().finite().min(-180).max(180),
    z.number().finite().min(-90).max(90),
  ])
).min(1, 'At least one coordinate is required.').max(50, 'Too many route points.');

const elevationSchema = z.object({
  coordinates: elevationCoordinatesSchema,
});

const verifySchema = z.object({
  // 2000, not 500: a Garmin personal API key is a long opaque token (often a
  // 1k+ char JWT) and the save schema already accepts up to 2000 chars. The
  // tighter cap 400'd the probe for a key the server had already saved, which
  // then flipped the panel's verified CTA back to "Verify key" (user report).
  key: z.string().trim().min(1, 'An API key is required.').max(2000),
});

const imageSearchSchema = z.object({
  q: z.string().trim().min(1, 'A search query is required.').max(120, 'Search query is too long.'),
});

// A Wikipedia page title is a NAME, not a number. The REST summary endpoint
// has no article for a bare coordinate pair, so the upstream answers 404 and
// `providerError` maps that to a 502 PROVIDER_UNAVAILABLE — a home base whose
// label is still its coordinates (reverse-geocoding never resolved a name)
// reported a PROVIDER OUTAGE to the browser, burnt a rate-limit token and wrote
// a red [PROVIDER] log line for a request that could never succeed. Requiring
// one Unicode letter rejects that whole numeric class at the boundary — a
// coordinate pair, "N/A", a timestamp — before any upstream call, and states
// the actual requirement (a title names a page) instead of re-deriving what a
// coordinate string looks like. `p{L}` keeps non-Latin titles valid
// (Greek, Cyrillic, CJK, Arabic), and real articles that start with a digit
// ("1990s in Spain", "4K television") still carry letters.
// The store's internal reverse-geocoder fallback marker
// ("(no-server-geocoder) 38.9839, -3.9305") is plumbing, never a page title,
// so it is removed before the shape check -- the same token
// `GlobalLocationStore.stripGeocoderFallbackName` strips on the client.
// Written out rather than imported: the server shares no module with the
// browser store, and this is a single token, not a coordinate parser
// (nothing here re-derives what a coordinate pair looks like).
const WIKIPEDIA_INTERNAL_MARKER = /^\(no-server-geocoder\)\s*/i;

const wikipediaSummarySchema = z.object({
  title: z.string().trim().min(1, 'A title is required.').max(200, 'Title is too long.')
    .refine(
      (value) => /[\p{L}]/u.test(value.replace(WIKIPEDIA_INTERNAL_MARKER, '')),
      'A Wikipedia title must name a page, not a coordinate pair or a number.',
    ),
  lang: z.string().trim().regex(/^[a-z]{2,3}(-[a-z]{2,4})?$/i, 'Invalid language code.').max(10).optional().default('en'),
});

const garminActivitiesSchema = z.object({
  start: z.coerce.number().int().min(0).max(10000).optional().default(0),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

// Provider-key verification endpoints (PR-A3): every verify flow runs
// through a server-owned adapter so the browser never talks to a provider
// with a raw key. The upstream call uses the user-typed key directly (the
// caller just pasted it in the API-keys panel); the response carries only
// `{ valid }` / stable error codes, never the credential.
//
// NOTE: defined INSIDE createProvidersRouter so it closes over the injected
// externalFetch dependency (a module-level helper would bind to an undefined
// global and every verify request would 502).

/**
 * A ROUTING failure, named for what actually happened.
 *
 * OpenRouteService answers 400/404/422 for a request it cannot route — a
 * waypoint off the network, a stretch with no foot path, a profile the line
 * cannot use — 401/403 for a rejected key, and 429 for the free-tier limit.
 * Burying all of those under "temporarily unavailable" told the user to wait
 * for an outage when the fix was in their own trip (user report 2026-12-05: a
 * failed calculation that said only "The routing provider is temporarily
 * unavailable"). The 4xx it can actually help with is now its own answer;
 * outages, timeouts and unreadable bodies keep the retry message.
 */
function routeProviderError(error) {
  if (error && error.code === 'HTTP_429') {
    return { status: 429, body: { error: 'The routing provider rate limit was reached.', code: 'PROVIDER_RATE_LIMITED' } };
  }
  if (error && error.code === 'HTTP_ERROR' && (error.status === 401 || error.status === 403)) {
    return { status: 502, body: { error: 'The routing provider rejected the configured key.', code: 'PROVIDER_AUTH_FAILED' } };
  }
  // A 4xx WITHOUT a provider code is not the router refusing this geometry: a
  // routing failure always carries OpenRouteService's own code in the body
  // (2010 "could not find a routable point", 2009, …). A bare 404 is what a
  // wrong or retired endpoint answers, and blaming the user's waypoints for a
  // URL the app got wrong is the misdiagnosis this branch exists to prevent.
  if (error && error.code === 'HTTP_ERROR' && error.status === 404 && !error.providerCode) {
    return providerError(error);
  }
  if (error && error.code === 'HTTP_ERROR' && error.status >= 400 && error.status < 500) {
    return {
      status: 422,
      body: {
        error: 'The routing provider could not route between these points. Move a waypoint or pick another way of travelling.',
        code: 'PROVIDER_ROUTE_UNROUTABLE',
      },
    };
  }
  return providerError(error);
}

function providerError(error) {
  if (error && error.code === 'HTTP_ERROR' && (error.status === 401 || error.status === 403)) {
    return { status: 502, body: { error: 'The routing provider rejected the configured key.', code: 'PROVIDER_AUTH_FAILED' } };
  }
  if (error && error.code === 'HTTP_429') {
    return { status: 429, body: { error: 'The routing provider rate limit was reached.', code: 'PROVIDER_RATE_LIMITED' } };
  }
  return { status: 502, body: { error: 'The routing provider is temporarily unavailable.', code: 'PROVIDER_UNAVAILABLE' } };
}

/**
 * Authenticated provider routes. Raw credentials are consumed only inside
 * this server-side adapter; the response contains provider route data only.
 */
export function createProvidersRouter({
  ensureAuthenticated,
  rateLimit,
  getUser = (userId) => mongoose.model('User').findById(userId).select('+apiKeys'),
  apiKeyCrypto,
  apiKeyEncryptionKey,
  getDevEnvKeys,
  buildEffectiveApiKeys,
  externalFetch,
}) {
  if (typeof ensureAuthenticated !== 'function') throw new Error('createProvidersRouter requires ensureAuthenticated().');
  if (typeof rateLimit !== 'function') throw new Error('createProvidersRouter requires rateLimit().');
  if (!apiKeyCrypto || typeof apiKeyCrypto.decryptApiKeys !== 'function') throw new Error('createProvidersRouter requires API-key crypto.');
  if (typeof externalFetch !== 'function') throw new Error('createProvidersRouter requires externalFetch().');

  const router = express.Router();

  function createVerifyHandler({ buildUrl, invalidStatuses = [401, 403] }) {
    return async (req, res) => {
      const parsed = verifySchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid API-key verification request.',
          code: 'PROVIDER_VALIDATION_ERROR',
        });
      }

      try {
        const upstream = await externalFetch(buildUrl(encodeURIComponent(parsed.data.key)), {
          timeoutMs: 10000,
          maxBytes: 512 * 1024,
          retries: 0,
        });
        return res.json({ valid: upstream.status >= 200 && upstream.status < 300 });
      } catch (error) {
        if (error && error.code === 'HTTP_ERROR' && invalidStatuses.includes(error.status)) {
          return res.status(200).json({ valid: false, code: 'PROVIDER_AUTH_FAILED' });
        }
        const mapped = providerError(error);
        console.error('[PROVIDER] API-key verification failed:', error && error.code ? error.code : 'unknown');
        return res.status(mapped.status).json(mapped.body);
      }
    };
  }

  // OpenWeather — the fixed Stockholm probe mirrors the legacy browser-side
  // check (lat=59.3293&lon=18.0686) so a 200 with a valid key is comparable.
  router.post('/openweather/verify', ensureAuthenticated, rateLimit, createVerifyHandler({
    buildUrl: (key) => `https://api.openweathermap.org/data/2.5/weather?lat=59.3293&lon=18.0686&appid=${key}`,
  }));

  // NASA — APOD is the lightest endpoint; NASA returns 400/403 for bad keys.
  router.post('/nasa/verify', ensureAuthenticated, rateLimit, createVerifyHandler({
    buildUrl: (key) => `https://api.nasa.gov/planetary/apod?api_key=${key}`,
    invalidStatuses: [400, 403],
  }));

  // OpenTripMap — a radius probe with a tiny radius (1 m at 0,0) is the
  // lightest verification: OpenTripMap returns 401/403 for invalid keys.
  router.post('/opentripmap/verify', ensureAuthenticated, rateLimit, createVerifyHandler({
    buildUrl: (key) => `https://api.opentripmap.com/0.1/en/places/radius?radius=1&lon=0&lat=0&limit=1&format=json&apikey=${key}`,
  }));

  router.post('/openrouteservice/verify', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = verifySchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid API-key verification request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const upstream = await externalFetch(
        // Every HeiGIT service lives under its own prefix: the directions API is
        // https://api.heigit.org/openrouteservice/v2/directions/<profile>. The
        // path WITHOUT /openrouteservice is an nginx 404, which a key probe can
        // only read as a failed verification.
        'https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson',
        {
          method: 'POST',
          headers: {
            Authorization: parsed.data.key,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            coordinates: [[8.682127, 49.412188], [8.687872, 49.420318]],
          }),
          timeoutMs: 10000,
          maxBytes: 512 * 1024,
          retries: 0,
        }
      );
      return res.json({ valid: upstream.status >= 200 && upstream.status < 300 });
    } catch (error) {
      if (error && error.code === 'HTTP_ERROR' && (error.status === 401 || error.status === 403)) {
        return res.status(200).json({ valid: false, code: 'PROVIDER_AUTH_FAILED' });
      }
      const mapped = providerError(error);
      const safeDetail = [error && error.code, error && error.status].filter(Boolean).join(':') || 'unknown';
      console.error('[PROVIDER] OpenRouteService verification failed:', safeDetail);
      return res.status(mapped.status).json(mapped.body);
    }
  });

  // Gear-item photo Auto-Fill (user request): the client no longer invents
  // a Google Images SEARCH link — the server-owned adapter fetches the
  // ACTUAL first match's direct image URL from Openverse (keyless,
  // CC-licensed, returns direct image URLs) so the dialog can store + show
  // the real photo. Bounded like every other external call (externalFetch
  // policy in server/external-http.js); the response carries only the image
  // URL — never upstream data. GET = read-only, no state change.
  router.get('/image-search', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = imageSearchSchema.safeParse(req.query || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid image-search request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const endpoint = 'https://api.openverse.org/v1/images/?q='
        + encodeURIComponent(parsed.data.q) + '&page_size=1';
      const upstream = await externalFetch(endpoint, {
        timeoutMs: 10000,
        maxBytes: 512 * 1024,
        retries: 0,
      });
      const data = upstream.json();
      const first = data && Array.isArray(data.results) && data.results[0];
      const imageUrl = (first && typeof first.url === 'string') ? first.url.trim() : '';
      // Only direct https images are safe to render in <img>; anything else
      // (http mixed content, non-image pages) is treated as "no match".
      return res.json({ imageUrl: /^https:\/\//i.test(imageUrl) ? imageUrl : '' });
    } catch (error) {
      const mapped = providerError(error);
      console.error('[PROVIDER] image search failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  // Wikipedia page summary (keyless public REST API) — the browser's
  // WikiService.getSummary used to fetch Wikipedia DIRECTLY with a custom
  // User-Agent, which Wikipedia's CORS config rejects at preflight (header
  // 'user-agent' is not allowed). This proxy keeps the fetch server-side
  // (proper UA per Wikimedia policy, via externalFetch) and returns only
  // the { summary, thumbnail, url } fields the UI needs.
  router.get('/wikipedia/summary', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = wikipediaSummarySchema.safeParse(req.query || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid Wikipedia summary request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const lang = parsed.data.lang.toLowerCase();
      const encoded = encodeURIComponent(String(parsed.data.title).replace(/\s+/g, '_'));
      const endpoint = 'https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' + encoded;
      const upstream = await externalFetch(endpoint, {
        timeoutMs: 10000,
        maxBytes: 512 * 1024,
        retries: 0,
        headers: {
          'User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)',
          'Accept': 'application/json',
        },
      });
      const data = upstream.json();
      if (!data || typeof data !== 'object' || data.type === 'disambiguation' || !data.extract) {
        return res.json({ summary: '', thumbnail: '', url: '' });
      }
      return res.json({
        summary: data.extract || '',
        thumbnail: (data.thumbnail && typeof data.thumbnail.source === 'string') ? data.thumbnail.source : '',
        url: (data.content_urls && data.content_urls.desktop && typeof data.content_urls.desktop.page === 'string')
          ? data.content_urls.desktop.page : '',
      });
    } catch (error) {
      // Summary is optional enrichment: an upstream miss/outage should not
      // surface as a 502 to the UI. Return an empty summary and log.
      console.error('[PROVIDER] Wikipedia summary failed:', error && error.code ? error.code : 'unknown');
      return res.json({ summary: '', thumbnail: '', url: '' });
    }
  });


  router.post('/openrouteservice/route', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = routeSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid route request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const user = await getUser(req.user.id || req.user._id);
      if (!user) return res.status(404).json({ error: 'User not found.', code: 'USER_NOT_FOUND' });
      const userKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const effectiveKeys = buildEffectiveApiKeys(
        userKeys,
        user.isDeveloper ? getDevEnvKeys() : {}
      );
      const key = (effectiveKeys.openrouteservice || '').trim();
      if (!key) {
        return res.status(409).json({
          error: 'Configure an OpenRouteService API key before requesting a route.',
          code: 'PROVIDER_KEY_MISSING',
        });
      }

      // `/openrouteservice/` is part of the address, not decoration: HeiGIT
      // moved all APIs to api.heigit.org/<service>/<version>/ (2026). The old
      // api.openrouteservice.org path translated 1:1 minus the host, which is
      // not true for the new host — https://api.heigit.org/v2/directions/…
      // answers nginx's HTML 404, and a 4xx without a provider code is what the
      // old mapping called "these points are unroutable" (user report
      // 2026-12-06: every route calculation failed with "move a waypoint").
      const endpoint = 'https://api.heigit.org/openrouteservice/v2/directions/'
        + parsed.data.profile + '/geojson';
      const upstream = await externalFetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          coordinates: parsed.data.coordinates,
          elevation: parsed.data.elevation,
          // The profile decides which ways are walkable; the preference decides
          // whether the answer is the quickest of them or a scenic detour.
          preference: parsed.data.preference,
          // Paved vs unpaved is what decides whether a leg is rideable as
          // planned; the map panel paints the unpaved ranges as a dotted trace.
          // Asking for it here keeps the provider call server-owned. A profile
          // that does not model surface simply answers without `extras`.
          extra_info: ['surface'],
        }),
        timeoutMs: 15000,
        maxBytes: 2 * 1024 * 1024,
      });

      return res.json({ route: upstream.json() });
    } catch (error) {
      const mapped = routeProviderError(error);
      // The provider's own code travels into the log (never the body, never the
      // key), so an "unroutable" report names the exact reason upstream gave.
      const safeDetail = [error && error.code, error && error.status, error && error.providerCode]
        .filter(Boolean).join(':') || 'unknown';
      console.error('[PROVIDER] OpenRouteService request failed:', safeDetail);
      return res.status(mapped.status).json(mapped.body);
    }
  });

  async function _resolveUserGarminKey(req) {
    const user = await getUser(req.user.id || req.user._id);
    if (!user) return { error: { status: 404, body: { error: 'User not found.', code: 'USER_NOT_FOUND' } } };
    const userKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
    const effectiveKeys = buildEffectiveApiKeys(
      userKeys,
      user.isDeveloper ? getDevEnvKeys() : {}
    );
    const key = (effectiveKeys.garmin || '').trim();
    if (!key) {
      return {
        error: {
          status: 409,
          body: { error: 'Configure a Garmin Personal API key before syncing activities.', code: 'PROVIDER_KEY_MISSING' }
        }
      };
    }
    return { key, user };
  }

  async function _garminExchangeToken(personalKey) {
    const attempts = [
      {
        url: 'https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token',
        headers: { Authorization: 'ApiKey ' + personalKey },
      },
      {
        url: 'https://apis.garmin.com/personalapitoken-service/personal-api/personal-api-key/token',
        headers: { Authorization: 'ApiKey ' + personalKey },
      },
    ];
    let lastError = null;
    for (const attempt of attempts) {
      try {
        const upstream = await externalFetch(attempt.url, {
          method: 'POST',
          headers: attempt.headers,
          timeoutMs: 15000,
          maxBytes: 512 * 1024,
          retries: 0,
        });
        let token = '';
        try {
          const data = upstream.json();
          if (typeof data === 'string') token = data.trim();
          else if (data && typeof data === 'object') {
            token = String(
              data.access_token || data.accessToken || data.token || data.bearerToken || data.personalApiToken || data.oauth_token || ''
            ).trim();
          }
        } catch (_) {
          token = '';
        }
        if (!token) {
          try {
            const txt = String(upstream.text() || '').trim();
            if (txt && txt.length < 4096) token = txt.replace(/^"|"$/g, '').trim();
          } catch (_) {}
        }
        if (token) return token;
      } catch (error) {
        lastError = error;
        if (!(error && error.code === 'HTTP_ERROR' && [404, 405].includes(error.status))) {
          throw error;
        }
      }
    }
    if (lastError) throw lastError;
    return '';
  }

  function _isValidGarminKeyFormat(value) {
    const key = String(value == null ? '' : value).trim();
    return key.length >= 16 && /^[A-Za-z0-9_\-\.=:+/]+$/.test(key);
  }

  router.post('/garmin/verify', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = verifySchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid API-key verification request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }
    // Local format validation only (no Garmin API call). Actual key acceptance
    // and expiration are determined when syncing activities.
    const valid = _isValidGarminKeyFormat(parsed.data.key);
    if (!valid) {
      return res.status(200).json({ valid: false, code: 'PROVIDER_AUTH_FAILED', error: 'Garmin key format is invalid.' });
    }
    return res.status(200).json({ valid: true, mode: 'format' });
  });

  router.get('/garmin/activities', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = garminActivitiesSchema.safeParse(req.query || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid Garmin activities request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }
    try {
      const resolved = await _resolveUserGarminKey(req);
      if (resolved.error) return res.status(resolved.error.status).json(resolved.error.body);
      const token = await _garminExchangeToken(resolved.key);
      if (!token) {
        return res.status(502).json({ error: 'Garmin did not return an access token. The key may be expired or invalid.', code: 'PROVIDER_AUTH_FAILED' });
      }
      const params = new URLSearchParams();
      params.set('start', String(parsed.data.start));
      params.set('limit', String(parsed.data.limit));
      if (parsed.data.startDate) params.set('startDate', parsed.data.startDate);
      if (parsed.data.endDate) params.set('endDate', parsed.data.endDate);
      const endpoint = 'https://personal.connectapi.garmin.com/activitylist-service/activities/search/activities?' + params.toString();
      const upstream = await externalFetch(endpoint, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        timeoutMs: 20000,
        maxBytes: 2 * 1024 * 1024,
        retries: 0,
      });
      const data = upstream.json();
      const activities = Array.isArray(data) ? data : (data && Array.isArray(data.activities) ? data.activities : []);
      return res.json({ activities });
    } catch (error) {
      if (error && error.code === 'HTTP_ERROR' && [401, 403].includes(error.status)) {
        return res.status(502).json({ error: 'The Garmin key is expired, revoked, or invalid.', code: 'PROVIDER_AUTH_FAILED' });
      }
      const mapped = providerError(error);
      const safeDetail = [error && error.code, error && error.status].filter(Boolean).join(':') || 'unknown';
      console.error('[PROVIDER] Garmin activities request failed:', safeDetail);
      return res.status(mapped.status).json(mapped.body);
    }
  });

  router.post('/elevation', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = elevationSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid elevation request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      // Open-Meteo elevation API: comma-separated lat/lon query params.
      const lats = parsed.data.coordinates.map((c) => c[1].toFixed(6));
      const lons = parsed.data.coordinates.map((c) => c[0].toFixed(6));
      const endpoint = 'https://api.open-meteo.com/v1/elevation'
        + '?latitude=' + encodeURIComponent(lats.join(','))
        + '&longitude=' + encodeURIComponent(lons.join(','));
      const upstream = await externalFetch(endpoint, {
        method: 'GET',
        timeoutMs: 15000,
        maxBytes: 512 * 1024,
      });
      const data = upstream.json() || {};
      const elevations = Array.isArray(data.elevation)
        ? data.elevation.map((e) => (typeof e === 'number' && Number.isFinite(e) ? Math.round(e) : null))
        : [];
      return res.json({ elevations });
    } catch (error) {
      const mapped = providerError(error);
      console.error('[PROVIDER] Elevation request failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  return router;
}

export { coordinatesSchema, elevationCoordinatesSchema, elevationSchema, imageSearchSchema, routeSchema, verifySchema };
