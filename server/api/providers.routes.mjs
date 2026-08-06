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
});

const verifySchema = z.object({
  key: z.string().trim().min(1, 'An API key is required.').max(500),
});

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
        'https://api.openrouteservice.org/v2/directions/foot-hiking/geojson',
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
      console.error('[PROVIDER] OpenRouteService verification failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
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

      const endpoint = 'https://api.openrouteservice.org/v2/directions/'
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
        }),
        timeoutMs: 15000,
        maxBytes: 2 * 1024 * 1024,
      });

      return res.json({ route: upstream.json() });
    } catch (error) {
      const mapped = providerError(error);
      console.error('[PROVIDER] OpenRouteService request failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  return router;
}

export { coordinatesSchema, routeSchema, verifySchema };
