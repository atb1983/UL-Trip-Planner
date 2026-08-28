/**
 * server/api/export.routes.mjs — PR-TF.22 full data export / backup.
 *
 * One-click "export all my data" as a JSON bundle. Complements the existing
 * account-deletion flow (server/account-deletion.js) by READING every
 * user-owned Mongo collection instead of deleting it, then returning a
 * redacted archive for a client-side download.
 *
 * Security posture:
 *  - `ensureAuthenticated` (the Express session guard, exactly like trips /
 *    feedback) + a per-user rate limit so downloading archives can't be
 *    abused to scrape data.
 *  - Data is scoped to `req.user._id.toString()` — the same filter the
 *    account-deletion manifest applies — so no cross-user leakage.
 *  - The `users` document is serialized through `toPublicUser()` (an explicit
 *    allowlist) so password hashes, reset/verify tokens, and encrypted API
 *    keys never leave the server. Every collection document also passes
 *    through `redactUserObject()` defensively.
 *  - The response is size-bounded: if the serialized bundle exceeds the
 *    limit (default 16 MB) it fails closed with a 413 rather than silently
 *    truncating the user's data.
 */

import express from 'express';

import { USER_OWNED_COLLECTIONS } from '../account-deletion.js';
import { redactUserObject, toPublicUser } from '../user-dto.js';

const DEFAULT_MAX_BYTES = 16 * 1024 * 1024; // 16 MB bundle ceiling

/**
 * Collect every user-owned document into a flat bundle keyed by collection
 * name, plus a redacted profile manifest. All filters are the same
 * string-typed userId used by the account-deletion manifest.
 *
 * @param {import('mongodb').Db} db
 * @param {string} userId
 * @param {object} [options]
 * @param {number} [options.maxBytes] Bundle byte ceiling (default 16 MB).
 * @param {object} [options.profile] Public profile manifest to embed.
 * @returns {Promise<{ok: boolean, bundle: object}>}
 */
async function buildExportBundle(db, userId, options = {}) {
  const maxBytes = options.maxBytes || DEFAULT_MAX_BYTES;
  const bundle = {
    exportedAt: new Date().toISOString(),
    format: 'ul-trip-planner-export-v1',
    profile: options.profile || null,
    collections: {},
  };

  for (const entry of USER_OWNED_COLLECTIONS) {
    try {
      const filter = entry.filter(userId);
      const docs = await db.collection(entry.name).find(filter).toArray();
      // Never ship secrets from any collection (defensive redaction).
      bundle.collections[entry.name] = docs.map(redactUserObject);
    } catch (err) {
      bundle.collections[entry.name] = {
        error: err && err.message ? err.message : String(err),
      };
    }
  }

  const payload = JSON.stringify(bundle);
  if (Buffer.byteLength(payload, 'utf8') > maxBytes) {
    throw Object.assign(new Error('Export exceeds the size limit.'), {
      status: 413,
      code: 'EXPORT_TOO_LARGE',
    });
  }

  return { ok: true, bundle, payload };
}

export function createExportRouter({
  getDb,
  ensureAuthenticated,
  rateLimit,
  exportService = null,
}) {
  if (typeof getDb !== 'function' && !exportService) {
    throw new Error('createExportRouter requires getDb() or an exportService.');
  }

  const router = express.Router();

  router.get('/', ensureAuthenticated, rateLimit, async (req, res) => {
    try {
      const userId = String(req.user && (req.user._id || req.user.id));
      if (!userId) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
      }

      const db = exportService ? await exportService.getDb() : getDb();
      if (!db) {
        return res.status(503).json({ error: 'Database is temporarily unavailable.', code: 'DB_UNAVAILABLE' });
      }

      const { payload } = await buildExportBundle(db, userId, {
        // The profile manifest is the authenticated user (allowlisted via
        // toPublicUser), not a fresh DB read — the session object is already
        // trusted and schema-safe, and secrets are impossible by construction.
        profile: toPublicUser(req.user) || {},
      });

      const filename = `ul-trip-planner-export-${new Date().toISOString().slice(0, 10)}.json`;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(payload);
    } catch (error) {
      if (error.status && error.status < 500) {
        return res.status(error.status).json({ error: error.message, code: error.code || 'EXPORT_ERROR' });
      }
      console.error('[EXPORT] failed:', error.message);
      return res.status(500).json({ error: 'Internal server error', code: 'EXPORT_ERROR' });
    }
  });

  return router;
}

export { buildExportBundle, DEFAULT_MAX_BYTES };