#!/usr/bin/env node
/**
 * scripts/verify-garmin-key.mjs — live check of the Garmin activity-sync path.
 * ==========================================================================
 *
 * The unit suites stub Garmin, so they prove the ADAPTER contract but never that
 * a real key is accepted or that the real activity-list payload maps through.
 * This script exercises the REAL route handler (`createProvidersRouter`) with the
 * real `externalFetch`, against `personal.connectapi.garmin.com`, and reports
 * what came back.
 *
 * WHY A SCRIPT AND NOT A TEST: a live check needs the user's own credential.
 * The key is read from `GARMIN_PERSONAL_KEY` in `.env` and is never printed,
 * logged, committed, or accepted as a CLI argument — a key on a command line
 * lands in the shell history, which is the one place it must not be. Run it
 * yourself, on your machine:
 *
 *     node scripts/verify-garmin-key.mjs
 *
 * Exit codes:
 *   0  Garmin accepted the key and returned an activities array
 *   1  Garmin or the route rejected the request (status/code printed)
 *   2  GARMIN_PERSONAL_KEY is not configured — nothing was sent
 *
 * The route is mounted with a stub session (a developer user) on purpose: this
 * is a check of the adapter + network path, not of your app login. The same
 * handler, the same key resolution (`getDevEnvKeys` → `buildEffectiveApiKeys`)
 * and the same `externalFetch` run as in production.
 */

import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const express = require('express');
const { config: loadEnv } = require('dotenv');
const { createProvidersRouter } = require('../server/api/providers.routes.mjs');
const { externalFetch } = require('../server/external-http.js');

loadEnv();

const key = (process.env.GARMIN_PERSONAL_KEY || '').trim();
if (!key) {
  console.error('GARMIN_PERSONAL_KEY is not set.');
  console.error('Add it to .env (do not paste it into chat, a commit, or a command line), then re-run:');
  console.error('  node scripts/verify-garmin-key.mjs');
  process.exit(2);
}

const LIMIT = 5;
const router = createProvidersRouter({
  ensureAuthenticated: (req, _res, next) => { req.user = { id: 'garmin-verify', isDeveloper: true }; next(); },
  rateLimit: (_req, _res, next) => next(),
  getUser: async () => ({ _id: 'garmin-verify', isDeveloper: true, apiKeys: {} }),
  // Identity transforms: this script never touches the DB, so there is no
  // stored ciphertext to open. The key still reaches the adapter only.
  apiKeyCrypto: { decryptApiKeys: (keys) => keys },
  apiKeyEncryptionKey: '',
  getDevEnvKeys: () => ({ garmin: key }),
  buildEffectiveApiKeys: (_userKeys, devKeys) => ({ garmin: (devKeys && devKeys.garmin) || '' }),
  externalFetch,
});

const app = express();
app.use('/api/providers', router);
const server = http.createServer(app);

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const started = Date.now();
  const req = http.get(
    { host: '127.0.0.1', port, path: `/api/providers/garmin/activities?limit=${LIMIT}` },
    (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch (_) { /* the report below says so */ }
        const ms = Date.now() - started;
        const activities = parsed && Array.isArray(parsed.activities) ? parsed.activities : null;
        console.log('endpoint: GET /api/providers/garmin/activities?limit=' + LIMIT);
        console.log('status: ' + res.statusCode + ' | code: ' + ((parsed && parsed.code) || '-') + ' | ' + ms + ' ms');
        if (res.statusCode !== 200 || !activities) {
          console.error('error: ' + ((parsed && (parsed.error || parsed.code)) || 'no JSON body'));
          if (parsed && parsed.code === 'PROVIDER_AUTH_FAILED') {
            console.error('Garmin rejected the key: it is expired, revoked, or not a Personal API key.');
          }
          // A credential must never be echoed back, not even on an error path.
          if (body.includes(key)) console.error('SECURITY: the response contained the API key.');
          server.close(() => process.exit(1));
          return;
        }
        console.log('activities: ' + activities.length);
        const newest = activities.slice().sort((a, b) =>
          String((b && b.startTimeLocal) || '').localeCompare(String((a && a.startTimeLocal) || '')))[0];
        if (newest) {
          const type = newest.activityType && (newest.activityType.typeKey || newest.activityType.typeName);
          console.log('newest: ' + String(newest.startTimeLocal || '?').slice(0, 10)
            + ' · ' + (type || 'unknown type')
            + (newest.distance != null ? ' · ' + newest.distance + ' m' : ''));
        }
        console.log('redaction: response contains the key: ' + body.includes(key));
        console.log('redaction: response contains an authorization header: ' + /bearer\s/i.test(body));
        server.close(() => process.exit(0));
      });
    },
  );
  req.on('error', (err) => {
    console.error('request failed: ' + err.message);
    server.close(() => process.exit(1));
  });
  req.setTimeout(30000, () => req.destroy(new Error('timed out after 30s')));
});
