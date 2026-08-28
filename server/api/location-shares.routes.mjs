/**
 * server/api/location-shares.routes.mjs — Safety-beacon API (PR-TF.18).
 *
 * Endpoints:
 *   POST   /api/location-shares                owner creates a share (auth+CSRF)
 *   GET    /api/location-shares/:token         PUBLIC viewer status (rate-limited by IP)
 *   POST   /api/location-shares/:token/location owner updates live location (auth+CSRF)
 *   DELETE /api/location-shares/:token         owner stops sharing (auth+CSRF)
 *
 * The POST/DELETE routes sit behind the global CSRF protection (mounted at
 * /api in bootstrap/middleware.mjs) plus per-user rate limits; the public
 * GET is read-only and rate-limited by IP. Viewer responses never include
 * owner identity or the token hash (see server/location-shares.js header).
 */

import express from 'express';

import {
  createLocationShareService,
  beaconUrlFor,
  validateLocation,
} from '../location-shares.mjs';

export function createLocationSharesRouter({ getDb, ensureAuthenticated, rateLimits, getBaseUrl }) {
  const rateLimit = rateLimits || {};
  if (typeof getDb !== 'function') {
    throw new Error('createLocationSharesRouter requires getDb().');
  }
  const service = createLocationShareService({ getDb });

  const router = express.Router();

  function ownerIdOf(req) {
    const id = req.user && (req.user._id || req.user.id);
    return id ? String(id) : null;
  }

  function isExpired(doc) {
    return !doc || !doc.expiresAt || new Date(doc.expiresAt).getTime() <= Date.now();
  }

  // ── Create (owner) ──────────────────────────────────────────────────
  router.post('/', ensureAuthenticated, rateLimit.locationSharesCreate || rateLimit.create, async (req, res) => {
    try {
      const ownerId = ownerIdOf(req);
      if (!ownerId) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
      }
      const label = req.body && typeof req.body.label === 'string' ? req.body.label : '';
      const { token, doc } = await service.create({ ownerId, label });
      const baseUrl = typeof getBaseUrl === 'function' ? getBaseUrl() : '';
      const url = beaconUrlFor(token, baseUrl);
      return res.status(201).json({
        token,
        url,
        label: doc.label,
        createdAt: doc.createdAt.toISOString(),
        expiresAt: doc.expiresAt.toISOString(),
      });
    } catch (error) {
      console.error('[LOCATION-SHARES] create failed:', error && error.message ? error.message : String(error));
      return res.status(500).json({ error: 'Internal server error', code: 'SHARE_ERROR' });
    }
  });

  // ── Viewer status (public, read-only) ───────────────────────────────
  router.get('/:token', rateLimit.locationShareView || rateLimit.view, async (req, res) => {
    try {
      const doc = await service.findByToken(req.params.token);
      if (isExpired(doc)) {
        // Expired shares are indistinguishable from missing ones (no oracle).
        return res.status(404).json({ error: 'Share not found or expired.', code: 'SHARE_NOT_FOUND' });
      }
      return res.json({
        active: true,
        label: doc.label || '',
        createdAt: new Date(doc.createdAt).toISOString(),
        expiresAt: new Date(doc.expiresAt).toISOString(),
        lastLocation: doc.lastLocation || null,
        lastUpdateAt: doc.lastUpdateAt ? new Date(doc.lastUpdateAt).toISOString() : null,
      });
    } catch (error) {
      console.error('[LOCATION-SHARES] view failed:', error && error.message ? error.message : String(error));
      return res.status(500).json({ error: 'Internal server error', code: 'SHARE_ERROR' });
    }
  });

  // ── Update location (owner) ─────────────────────────────────────────
  router.post('/:token/location', ensureAuthenticated, rateLimit.locationShareUpdate || rateLimit.update, async (req, res) => {
    try {
      const ownerId = ownerIdOf(req);
      if (!ownerId) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
      }
      const check = validateLocation(req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error, code: 'INVALID_LOCATION' });
      }
      const result = await service.updateLocation(req.params.token, ownerId, check.value);
      if (!result.ok) {
        return res.status(404).json({ error: 'Share not found, expired, or not owned by you.', code: 'SHARE_NOT_FOUND' });
      }
      return res.json({ ok: true, updatedAt: result.updatedAt.toISOString() });
    } catch (error) {
      console.error('[LOCATION-SHARES] update failed:', error && error.message ? error.message : String(error));
      return res.status(500).json({ error: 'Internal server error', code: 'SHARE_ERROR' });
    }
  });

  // ── Stop sharing (owner) ────────────────────────────────────────────
  router.delete('/:token', ensureAuthenticated, rateLimit.locationSharesCreate || rateLimit.delete, async (req, res) => {
    try {
      const ownerId = ownerIdOf(req);
      if (!ownerId) {
        return res.status(401).json({ error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' });
      }
      const removed = await service.remove(req.params.token, ownerId);
      if (!removed) {
        return res.status(404).json({ error: 'Share not found or not owned by you.', code: 'SHARE_NOT_FOUND' });
      }
      return res.json({ ok: true });
    } catch (error) {
      console.error('[LOCATION-SHARES] delete failed:', error && error.message ? error.message : String(error));
      return res.status(500).json({ error: 'Internal server error', code: 'SHARE_ERROR' });
    }
  });

  return router;
}
