/**
 * server/api/push-notifications.service.mjs
 *
 * Stores per-user FCM device tokens and sends notifications via FCM HTTP v1.
 * Uses a service account JSON file (GOOGLE_APPLICATION_CREDENTIALS /
 * FIREBASE_SERVICE_ACCOUNT_JSON / FCM_SERVICE_ACCOUNT_JSON). Never log or
 * return tokens/credentials.
 */

import fs from 'node:fs';
import crypto from 'node:crypto';
import { externalFetch } from '../external-http.js';

const TOKEN_MAX = 4096;
const TITLE_MAX = 120;
const BODY_MAX = 1000;
const DATA_MAX_KEYS = 20;
const DATA_VALUE_MAX = 500;
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function cleanString(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function cleanData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out = {};
  for (const [key, value] of Object.entries(data).slice(0, DATA_MAX_KEYS)) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(key)) continue;
    if (value == null) continue;
    out[key] = String(value).slice(0, DATA_VALUE_MAX);
  }
  return out;
}

function readServiceAccount(env) {
  const path = env.FIREBASE_SERVICE_ACCOUNT_JSON || env.FCM_SERVICE_ACCOUNT_JSON || env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!path) return null;
  try {
    const json = JSON.parse(fs.readFileSync(path, 'utf8'));
    if (!json || !json.client_email || !json.private_key || !json.project_id) return null;
    return json;
  } catch (_err) {
    return null;
  }
}

function createJwtAssertion(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
    scope: FCM_SCOPE,
  }));
  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = base64url(signer.sign(serviceAccount.private_key));
  return `${unsigned}.${signature}`;
}

export function createPushNotificationsService({ getDb, env = process.env, logger = console }) {
  if (typeof getDb !== 'function') throw new Error('createPushNotificationsService requires getDb().');

  let cachedToken = null;
  let cachedTokenExp = 0;

  async function getAccessToken() {
    const serviceAccount = readServiceAccount(env);
    if (!serviceAccount) {
      const err = new Error('Push notifications are not configured on the server.');
      err.status = 503;
      err.code = 'PUSH_NOT_CONFIGURED';
      throw err;
    }
    if (cachedToken && Date.now() < cachedTokenExp - 60000) return { token: cachedToken, projectId: serviceAccount.project_id };

    const assertion = createJwtAssertion(serviceAccount);
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString();
    const res = await externalFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      timeoutMs: 10000,
      maxBytes: 64 * 1024,
      retries: 0,
      logger,
    });
    if (!res.ok) {
      const err = new Error('Failed to obtain FCM access token.');
      err.status = 502;
      err.code = 'PUSH_AUTH_FAILED';
      throw err;
    }
    const json = res.json();
    if (!json || typeof json.access_token !== 'string') {
      const err = new Error('Invalid FCM token response.');
      err.status = 502;
      err.code = 'PUSH_AUTH_FAILED';
      throw err;
    }
    cachedToken = json.access_token;
    cachedTokenExp = Date.now() + (Number(json.expires_in || 3600) * 1000);
    return { token: cachedToken, projectId: serviceAccount.project_id };
  }

  function isInvalidTokenResponse(status, json) {
    if (status === 404 || status === 410) return true;
    const details = Array.isArray(json?.error?.details) ? json.error.details : [];
    return details.some((d) => d && (d.errorCode === 'UNREGISTERED' || d.errorCode === 'INVALID_ARGUMENT'));
  }

  return {
    isConfigured() {
      return !!readServiceAccount(env);
    },

    async registerToken({ userId, token, platform, deviceId }) {
      if (!userId) throw Object.assign(new Error('Authentication required.'), { status: 401 });
      const cleanToken = cleanString(token, TOKEN_MAX);
      if (!cleanToken) throw Object.assign(new Error('Push token is required.'), { status: 400, code: 'VALIDATION_ERROR' });
      const db = getDb();
      if (!db) throw Object.assign(new Error('Database unavailable.'), { status: 503 });
      const now = new Date();
      const doc = {
        userId: String(userId),
        token: cleanToken,
        platform: cleanString(platform, 20) || 'unknown',
        deviceId: cleanString(deviceId, 120) || null,
        enabled: true,
        updatedAt: now,
      };
      await db.collection('push_tokens').updateOne(
        { userId: String(userId), token: cleanToken },
        { $set: doc, $setOnInsert: { createdAt: now } },
        { upsert: true }
      );
      return { ok: true };
    },

    async unregisterToken({ userId, token, deviceId }) {
      if (!userId) throw Object.assign(new Error('Authentication required.'), { status: 401 });
      const db = getDb();
      if (!db) throw Object.assign(new Error('Database unavailable.'), { status: 503 });
      const filter = { userId: String(userId) };
      const cleanToken = cleanString(token, TOKEN_MAX);
      const cleanDevice = cleanString(deviceId, 120);
      if (cleanToken) filter.token = cleanToken;
      else if (cleanDevice) filter.deviceId = cleanDevice;
      else filter.enabled = false; // no-op filter guard avoided; disable all only via explicit route? keep safe
      const result = cleanToken || cleanDevice
        ? await db.collection('push_tokens').deleteMany(filter)
        : { deletedCount: 0 };
      return { ok: true, removed: result.deletedCount || 0 };
    },

    async disableAllTokens({ userId }) {
      if (!userId) throw Object.assign(new Error('Authentication required.'), { status: 401 });
      const db = getDb();
      if (!db) throw Object.assign(new Error('Database unavailable.'), { status: 503 });
      const result = await db.collection('push_tokens').updateMany({ userId: String(userId), enabled: { $ne: false } }, { $set: { enabled: false, updatedAt: new Date() } });
      return { ok: true, disabled: result.modifiedCount || 0 };
    },

    async sendToUser({ userId, title, body, data, dryRun = false }) {
      if (!userId) throw Object.assign(new Error('Authentication required.'), { status: 401 });
      const db = getDb();
      if (!db) throw Object.assign(new Error('Database unavailable.'), { status: 503 });
      const tokens = await db.collection('push_tokens').find({ userId: String(userId), enabled: { $ne: false } }, { projection: { token: 1 } }).limit(50).toArray();
      if (!tokens.length) return { ok: true, sent: 0, failed: 0, reason: 'no_tokens' };
      if (dryRun) return { ok: true, sent: 0, failed: 0, reason: 'dry_run', tokens: tokens.length };
      const { token: accessToken, projectId } = await getAccessToken();

      let sent = 0;
      let failed = 0;
      const stale = [];
      for (const row of tokens) {
        const registrationToken = cleanString(row.token, TOKEN_MAX);
        if (!registrationToken) continue;
        const message = {
          message: {
            token: registrationToken,
            notification: {
              title: cleanString(title, TITLE_MAX) || 'Trip Dialed',
              body: cleanString(body, BODY_MAX) || '',
            },
            data: cleanData(data),
            android: { priority: 'HIGH' },
          },
        };
        try {
          const res = await externalFetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(message),
            timeoutMs: 10000,
            maxBytes: 64 * 1024,
            retries: 0,
            logger,
          });
          if (res.ok) { sent += 1; continue; }
          failed += 1;
          let json = null;
          try { json = res.json(); } catch (_e) {}
          if (isInvalidTokenResponse(res.status, json)) stale.push(registrationToken);
        } catch (_err) {
          failed += 1;
        }
      }
      if (stale.length) {
        await db.collection('push_tokens').deleteMany({ userId: String(userId), token: { $in: stale } }).catch(() => {});
      }
      return { ok: true, sent, failed, removed: stale.length };
    },
  };
}
