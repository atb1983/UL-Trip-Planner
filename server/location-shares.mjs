/**
 * server/location-shares.js — Live location sharing / safety beacon (PR-TF.18).
 * =========================================================================
 * Ephemeral, link-based live-location shares. The owner (authenticated user)
 * creates a share, gets a one-time share URL with a 256-bit random token,
 * and the recipient opens that URL to see the owner's last known location
 * updating live.
 *
 * Security posture (see the privacy/threat-model review in
 * docs/trail-features-completeness-audit.md PR-TF.18):
 *  - Token is 256-bit random (crypto.randomBytes(32).hex) and stored ONLY as
 *    a SHA-256 hash — a DB leak never exposes live links. The raw token is
 *    returned exactly once, at creation, inside the share URL.
 *  - Ownership is enforced on every mutation: update/delete require the
 *    authenticated ownerId to match the share's ownerId.
 *  - Viewer (public GET) responses expose ONLY the owner-chosen label, the
 *    last known location + timestamp, and expiry — never owner identity,
 *    account data, or the token hash. The label is free-text the owner
 *    picks, so owners choose how identifying it is (documented in the UI).
 *  - Bounded lifetime: TTL index on expiresAt (default 72h) auto-cleans
 *    expired shares; expired shares are rejected at read time too.
 *  - No token or coordinate ever enters a log line (AGENTS.md §4.5).
 *  - All mutations are POST/DELETE with CSRF + rate limits; the public GET
 *    is read-only and rate-limited by IP.
 */

import crypto from 'crypto';

export const DEFAULT_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours — long enough for a multi-day trip
export const MAX_LABEL_LENGTH = 60;
export const COLLECTION = 'locationshares';

/** SHA-256 hex of the raw token — the only form persisted. */
export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

/** 256-bit URL-safe-ish token (hex). Unguessable by construction. */
export function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

/** Strip control chars, trim, cap length. Empty when blank. */
export function sanitizeLabel(label) {
  if (label == null) return '';
  return String(label)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, MAX_LABEL_LENGTH);
}

/** Absolute share URL for a raw token. */
export function beaconUrlFor(rawToken, baseUrl) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  return base + '/?beacon=' + encodeURIComponent(String(rawToken));
}

/** Validate a location update body. Returns { ok, value|error }. */
export function validateLocation(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Location payload required.' };
  }
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, error: 'lat must be a number in [-90, 90].' };
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    return { ok: false, error: 'lon must be a number in [-180, 180].' };
  }
  let accuracy = null;
  if (body.accuracy != null) {
    accuracy = Number(body.accuracy);
    if (!Number.isFinite(accuracy) || accuracy < 0) {
      return { ok: false, error: 'accuracy must be a non-negative number.' };
    }
  }
  return {
    ok: true,
    value: { lat, lon, accuracy, at: new Date() },
  };
}

/**
 * Service over the `locationshares` Mongo collection. Injected getDb keeps
 * it unit-testable (fake collection in tests).
 */
export function createLocationShareService({ getDb }) {
  if (typeof getDb !== 'function') {
    throw new Error('createLocationShareService requires getDb().');
  }
  const coll = () => getDb().collection(COLLECTION);

  return {
    async create({ ownerId, label = '', ttlMs = DEFAULT_TTL_MS }) {
      const rawToken = generateToken();
      const now = new Date();
      const ttl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS;
      const doc = {
        tokenHash: hashToken(rawToken),
        ownerId: String(ownerId),
        label: sanitizeLabel(label),
        createdAt: now,
        expiresAt: new Date(now.getTime() + ttl),
        lastLocation: null,
        lastUpdateAt: null,
      };
      await coll().insertOne(doc);
      return { token: rawToken, doc };
    },

    /** Resolve a raw token to its share doc (or null). */
    async findByToken(rawToken) {
      if (!rawToken || typeof rawToken !== 'string') return null;
      return coll().findOne({ tokenHash: hashToken(rawToken) });
    },

    /** Owner-only location update. Returns { ok, updatedAt } or { ok:false }. */
    async updateLocation(rawToken, ownerId, location) {
      const updatedAt = new Date();
      const result = await coll().updateOne(
        {
          tokenHash: hashToken(String(rawToken)),
          ownerId: String(ownerId),
          expiresAt: { $gt: updatedAt },
        },
        { $set: { lastLocation: location, lastUpdateAt: updatedAt } }
      );
      if (!result || result.matchedCount !== 1) return { ok: false };
      return { ok: true, updatedAt };
    },

    /** Owner-only deletion. Returns true when a share was removed. */
    async remove(rawToken, ownerId) {
      const result = await coll().deleteOne({
        tokenHash: hashToken(String(rawToken)),
        ownerId: String(ownerId),
      });
      return !!(result && result.deletedCount === 1);
    },
  };
}
