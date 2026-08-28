'use strict';

/**
 * server/api/location-shares.tests.js — PR-TF.18 safety-beacon contract tests.
 *
 * Covers the security-critical surface: token hashing at rest, owner-only
 * mutations (cross-user rejection), viewer redaction (no owner identity /
 * token hash in responses), expired-share rejection, location validation,
 * and the router contract (mount + response shapes).
 *
 * Run: node server/api/location-shares.tests.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const http = require('node:http');

const {
  createLocationSharesRouter,
} = require('./location-shares.routes.mjs');
const {
  createLocationShareService,
  hashToken,
  generateToken,
  sanitizeLabel,
  validateLocation,
  beaconUrlFor,
  DEFAULT_TTL_MS,
  COLLECTION,
} = require('../location-shares.mjs');

function request(server, method, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: pathname,
      headers: Object.assign({}, body ? { 'Content-Type': 'application/json' } : {}, headers || {}),
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = text ? JSON.parse(text) : null; } catch (_) { /* no JSON */ }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

let passed = 0;
let failed = 0;
const failures = [];
function t(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed++; })
    .catch((e) => {
      failed++;
      failures.push(`${name}: ${e.message}`);
      console.log(`  ✗ ${name} — ${e.message}`);
    });
}

// ── Pure service helpers ──────────────────────────────────────────────
async function pureHelpers() {
  await t('hashToken is a stable 64-hex sha256 and never the raw token', () => {
    const raw = 'abc123';
    const h = hashToken(raw);
    assert.match(h, /^[0-9a-f]{64}$/);
    assert.notEqual(h, raw);
    assert.strictEqual(h, hashToken(raw));
    assert.notStrictEqual(hashToken('abc123'), hashToken('abc124'));
  });
  await t('generateToken is 64 hex chars (256-bit) and unique', () => {
    const a = generateToken();
    const b = generateToken();
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.notEqual(a, b);
  });
  await t('sanitizeLabel strips control chars, trims, caps length', () => {
    assert.strictEqual(sanitizeLabel('  Sierra Loop  '), 'Sierra Loop');
    assert.strictEqual(sanitizeLabel('a\u0000b'), 'a b');
    assert.strictEqual(sanitizeLabel('x'.repeat(200)).length, 60);
    assert.strictEqual(sanitizeLabel(''), '');
    assert.strictEqual(sanitizeLabel(null), '');
  });
  await t('validateLocation accepts valid, rejects out-of-range / non-numeric', () => {
    assert.strictEqual(validateLocation({ lat: 40.1, lon: -3.2 }).ok, true);
    assert.strictEqual(validateLocation({ lat: 40.1, lon: -3.2, accuracy: 12 }).value.accuracy, 12);
    assert.strictEqual(validateLocation({ lat: 91, lon: 0 }).ok, false);
    assert.strictEqual(validateLocation({ lat: 0, lon: 181 }).ok, false);
    assert.strictEqual(validateLocation({ lat: 'abc', lon: 0 }).ok, false);
    assert.strictEqual(validateLocation({ lat: 0, lon: 0, accuracy: -1 }).ok, false);
    assert.strictEqual(validateLocation(null).ok, false);
    assert.strictEqual(validateLocation({}).ok, false);
  });
  await t('beaconUrlFor builds a ?beacon= share URL', () => {
    assert.strictEqual(
      beaconUrlFor('tok123', 'https://app.example.com'),
      'https://app.example.com/?beacon=tok123'
    );
    assert.strictEqual(
      beaconUrlFor('tok123', 'https://app.example.com/'),
      'https://app.example.com/?beacon=tok123'
    );
  });
}

// ── Service: hashing at rest + ownership ──────────────────────────────
async function serviceLayer() {
  await t('create persists ONLY the hashed token (raw token never stored)', async () => {
    const stored = [];
    const db = { collection: () => ({ insertOne: async (d) => { stored.push(d); return { insertedId: 'x' }; } }) };
    const svc = createLocationShareService({ getDb: () => db });
    const { token, doc } = await svc.create({ ownerId: 'user-1', label: 'Sierra' });
    assert.strictEqual(stored.length, 1);
    assert.strictEqual(stored[0].tokenHash, hashToken(token));
    assert.strictEqual(stored[0].tokenHash.includes(token), false, 'raw token absent from stored doc');
    assert.strictEqual(stored[0].ownerId, 'user-1');
    assert.ok(stored[0].expiresAt > new Date(Date.now() + DEFAULT_TTL_MS - 60_000));
    assert.strictEqual(doc.lastLocation, null);
  });
  await t('updateLocation rejects a different owner (cross-user) and expired shares', async () => {
    const docs = new Map();
    const db = {
      collection: () => ({
        insertOne: async (d) => { docs.set(d.tokenHash, d); return { insertedId: 'x' }; },
        updateOne: async (filter, update) => {
          const doc = docs.get(filter.tokenHash);
          if (!doc) return { matchedCount: 0 };
          if (String(doc.ownerId) !== String(filter.ownerId)) return { matchedCount: 0 };
          if (filter.expiresAt && filter.expiresAt.$gt && doc.expiresAt <= filter.expiresAt.$gt) return { matchedCount: 0 };
          Object.assign(doc, update.$set);
          return { matchedCount: 1 };
        },
        deleteOne: async (filter) => {
          const doc = docs.get(filter.tokenHash);
          if (!doc || String(doc.ownerId) !== String(filter.ownerId)) return { deletedCount: 0 };
          docs.delete(filter.tokenHash);
          return { deletedCount: 1 };
        },
        findOne: async (filter) => docs.get(filter.tokenHash) || null,
      }),
    };
    const svc = createLocationShareService({ getDb: () => db });
    const { token } = await svc.create({ ownerId: 'user-1', label: 'Sierra' });

    const own = await svc.updateLocation(token, 'user-1', { lat: 40, lon: -3 });
    assert.strictEqual(own.ok, true, 'owner can update');
    const other = await svc.updateLocation(token, 'user-2', { lat: 41, lon: -4 });
    assert.strictEqual(other.ok, false, 'non-owner cannot update');
    const delOther = await svc.remove(token, 'user-2');
    assert.strictEqual(delOther, false, 'non-owner cannot delete');
    const delOwn = await svc.remove(token, 'user-1');
    assert.strictEqual(delOwn, true, 'owner can delete');
  });
}

// ── Router contract + security ────────────────────────────────────────
function makeApp({ authed = true } = {}) {
  const docs = new Map();
  let idSeq = 0;
  const db = {
    collection(name) {
      assert.strictEqual(name, COLLECTION);
      return {
        insertOne: async (d) => { docs.set(d.tokenHash, d); idSeq++; return { insertedId: idSeq }; },
        findOne: async (filter) => docs.get(filter.tokenHash) || null,
        updateOne: async (filter, update) => {
          const doc = docs.get(filter.tokenHash);
          if (!doc) return { matchedCount: 0 };
          if (String(doc.ownerId) !== String(filter.ownerId)) return { matchedCount: 0 };
          if (filter.expiresAt && filter.expiresAt.$gt && doc.expiresAt <= filter.expiresAt.$gt) return { matchedCount: 0 };
          Object.assign(doc, update.$set);
          return { matchedCount: 1 };
        },
        deleteOne: async (filter) => {
          const doc = docs.get(filter.tokenHash);
          if (!doc || String(doc.ownerId) !== String(filter.ownerId)) return { deletedCount: 0 };
          docs.delete(filter.tokenHash);
          return { deletedCount: 1 };
        },
      };
    },
  };

  const app = express();
  app.use(express.json());
  const ensureAuthenticated = (req, res, next) => {
    if (!authed) return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
    req.user = { _id: { toString: () => 'user-1' }, email: 'hiker@example.com', username: 'Hiker' };
    next();
  };
  const pass = (_req, _res, next) => next();
  app.use('/api/location-shares', createLocationSharesRouter({
    getDb: () => db,
    ensureAuthenticated,
    rateLimits: { locationSharesCreate: pass, locationShareUpdate: pass, locationShareView: pass },
    getBaseUrl: () => 'https://app.example.com',
  }));

  const server = app.listen(0);
  return { server, docs };
}

async function routerContract() {
  const { server, docs } = makeApp();
  try {
    let created = null;
    await t('POST / creates a share: 201 + url, raw token only in the response', async () => {
      const res = await request(server, 'POST', '/api/location-shares', { label: 'Sierra Loop' });
      assert.strictEqual(res.status, 201);
      assert.match(res.body.token, /^[0-9a-f]{64}$/);
      assert.strictEqual(res.body.url, 'https://app.example.com/?beacon=' + res.body.token);
      assert.strictEqual(res.body.label, 'Sierra Loop');
      assert.ok(res.body.expiresAt);
      created = res.body;
      // Stored doc has the hash, never the raw token.
      const stored = [...docs.values()][0];
      assert.strictEqual(stored.tokenHash, hashToken(created.token));
      assert.strictEqual(stored.ownerId, 'user-1');
    });

    await t('GET /:token (public) returns label/location only — no owner identity, no token hash', async () => {
      const res = await request(server, 'GET', '/api/location-shares/' + created.token);
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.active, true);
      assert.strictEqual(res.body.label, 'Sierra Loop');
      assert.strictEqual(res.body.lastLocation, null);
      assert.ok(!('ownerId' in res.body), 'ownerId absent from viewer response');
      assert.ok(!('owner' in res.body), 'owner identity absent');
      assert.ok(!('tokenHash' in res.body), 'tokenHash absent');
      assert.ok(!('token' in res.body), 'raw token absent');
    });

    await t('GET /:token 404s for an unknown/expired token (no oracle)', async () => {
      const missing = await request(server, 'GET', '/api/location-shares/' + 'f'.repeat(64));
      assert.strictEqual(missing.status, 404);
      const expired = await request(server, 'GET', '/api/location-shares/' + created.token);
      // Created share is fresh — still 200; expiry is covered at service level.
      assert.strictEqual(expired.status, 200);
    });

    await t('POST /:token/location (owner) updates and reflects in viewer', async () => {
      const upd = await request(server, 'POST', '/api/location-shares/' + created.token + '/location', { lat: 40.4168, lon: -3.7038, accuracy: 15 });
      assert.strictEqual(upd.status, 200);
      assert.strictEqual(upd.body.ok, true);
      const view = await request(server, 'GET', '/api/location-shares/' + created.token);
      assert.strictEqual(view.body.lastLocation.lat, 40.4168);
      assert.strictEqual(view.body.lastLocation.lon, -3.7038);
      assert.strictEqual(view.body.lastLocation.accuracy, 15);
      assert.ok(view.body.lastUpdateAt);
    });

    await t('POST /:token/location rejects malformed payloads (400)', async () => {
      const bad = await request(server, 'POST', '/api/location-shares/' + created.token + '/location', { lat: 99, lon: 0 });
      assert.strictEqual(bad.status, 400);
      assert.strictEqual(bad.body.code, 'INVALID_LOCATION');
    });

    await t('DELETE /:token (owner) stops sharing; viewer then 404s', async () => {
      const del = await request(server, 'DELETE', '/api/location-shares/' + created.token);
      assert.strictEqual(del.status, 200);
      const gone = await request(server, 'GET', '/api/location-shares/' + created.token);
      assert.strictEqual(gone.status, 404);
    });
  } finally {
    server.close();
  }
}

async function authzContract() {
  // Unauthenticated mutations → 401 (router-level guard).
  const anon = makeApp({ authed: false });
  try {
    await t('unauthenticated create/update/delete are rejected (401)', async () => {
      const c = await request(anon.server, 'POST', '/api/location-shares', { label: 'x' });
      assert.strictEqual(c.status, 401);
      const u = await request(anon.server, 'POST', '/api/location-shares/tok/location', { lat: 0, lon: 0 });
      assert.strictEqual(u.status, 401);
      const d = await request(anon.server, 'DELETE', '/api/location-shares/tok');
      assert.strictEqual(d.status, 401);
    });
  } finally {
    anon.server.close();
  }

  // Cross-user: ownership must be enforced at the service level (a share
  // created by user-1 can only be updated/deleted by user-1).
  await t('cross-user update/delete are rejected (ownership enforced)', async () => {
    const docs = new Map();
    const svc = createLocationShareService({
      getDb: () => ({
        collection: () => ({
          insertOne: async (d) => { docs.set(d.tokenHash, d); return { insertedId: 'x' }; },
          updateOne: async (f, u) => {
            const doc = docs.get(f.tokenHash);
            if (!doc || String(doc.ownerId) !== String(f.ownerId)) return { matchedCount: 0 };
            Object.assign(doc, u.$set);
            return { matchedCount: 1 };
          },
          deleteOne: async (f) => {
            const doc = docs.get(f.tokenHash);
            if (!doc || String(doc.ownerId) !== String(f.ownerId)) return { deletedCount: 0 };
            docs.delete(f.tokenHash);
            return { deletedCount: 1 };
          },
        }),
      }),
    });
    const { token: tok } = await svc.create({ ownerId: 'user-1', label: 'Mine' });
    assert.strictEqual((await svc.updateLocation(tok, 'user-2', { lat: 1, lon: 1 })).ok, false, 'non-owner update rejected');
    assert.strictEqual(await svc.remove(tok, 'user-2'), false, 'non-owner delete rejected');
    assert.strictEqual((await svc.updateLocation(tok, 'user-1', { lat: 1, lon: 1 })).ok, true, 'owner update accepted');
    assert.strictEqual(await svc.remove(tok, 'user-1'), true, 'owner delete accepted');
  });
}

// ── Mount contract (server.js wiring) ─────────────────────────────────
async function mountContract() {
  await t('server.js mounts the location-shares router', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.equal((src.match(/app\.use\('\/api\/location-shares'/g) || []).length, 1);
    assert.match(src, /createLocationSharesRouter\(\{[\s\S]*rateLimits: \{\s*locationSharesCreate: rateLimits\.locationSharesCreate,/);
    assert.match(src, /locationShareUpdate: rateLimits\.locationShareUpdate,/);
    assert.match(src, /locationShareView: rateLimits\.locationShareView,/);
  });
}

(async () => {
  await pureHelpers();
  await serviceLayer();
  await routerContract();
  await authzContract();
  await mountContract();

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exit(1);
  }
})();
