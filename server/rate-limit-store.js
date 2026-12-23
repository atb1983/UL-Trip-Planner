'use strict';

/**
 * server/rate-limit-store.js — optional shared (MongoDB) store for
 * server/rate-limit.js.
 *
 * In-memory buckets are per process, so a multi-instance deployment can be
 * bypassed by hitting another instance. Set RATE_LIMIT_STORE=mongo to keep
 * the fixed-window counters in the app database (`rate_limits` collection,
 * TTL on `resetAt`). When the database is unavailable the limiter falls back
 * to its in-memory buckets so traffic is still bounded.
 *
 * Collection keys are prefixed with the limiter name by server/rate-limit.js
 * so different limiters sharing the same store never collide.
 */

const ENSURE_INDEX_INTERVAL_MS = 5 * 60 * 1000;

function createMongoRateLimitStore({
  getCollection,
  now = () => Date.now(),
} = {}) {
  if (typeof getCollection !== 'function') {
    throw new Error('createMongoRateLimitStore requires getCollection()');
  }

  let lastIndexAttempt = 0;
  let indexReady = false;

  async function ensureTtlIndex(collection) {
    if (indexReady) return;
    const current = now();
    if (lastIndexAttempt && current - lastIndexAttempt < ENSURE_INDEX_INTERVAL_MS) return;
    lastIndexAttempt = current;
    try {
      await collection.createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 });
      indexReady = true;
    } catch (_) {
      // Best effort — the counter still works without the TTL cleanup index.
    }
  }

  return {
    async increment(key, { windowMs = 60_000, now: at = now() } = {}) {
      const collection = getCollection();
      if (!collection) throw new Error('RATE_LIMIT_STORE_UNAVAILABLE');
      await ensureTtlIndex(collection);
      const current = new Date(at);
      const resetAt = new Date(at + windowMs);
      const doc = await collection.findOneAndUpdate(
        { _id: key },
        [
          {
            $set: {
              count: {
                $cond: [
                  { $gt: ['$resetAt', current] },
                  { $add: [{ $ifNull: ['$count', 0] }, 1] },
                  1,
                ],
              },
              resetAt: {
                $cond: [
                  { $gt: ['$resetAt', current] },
                  '$resetAt',
                  resetAt,
                ],
              },
            },
          },
        ],
        { upsert: true, returnDocument: 'after' }
      );
      return {
        count: Number(doc && doc.count ? doc.count : 1),
        resetAt: doc && doc.resetAt ? new Date(doc.resetAt).getTime() : resetAt.getTime(),
      };
    },

    async reset() {
      const collection = getCollection();
      if (!collection) throw new Error('RATE_LIMIT_STORE_UNAVAILABLE');
      return collection.deleteMany({});
    },
  };
}

function defaultGetCollection() {
  // Lazy require so importing this module never opens a database connection.
  const mongoose = require('mongoose');
  if (mongoose.connection && mongoose.connection.readyState === 1 && mongoose.connection.db) {
    return mongoose.connection.db.collection('rate_limits');
  }
  return null;
}

/** Return a shared store only when RATE_LIMIT_STORE=mongo, else null. */
function createRateLimitStore(env = {}, options = {}) {
  const mode = String((env && env.RATE_LIMIT_STORE) || '').trim().toLowerCase();
  if (mode !== 'mongo') return null;
  const getCollection = options.getCollection || defaultGetCollection;
  return createMongoRateLimitStore({
    getCollection: () => {
      const collection = getCollection();
      if (!collection) throw new Error('RATE_LIMIT_STORE_UNAVAILABLE');
      return collection;
    },
    now: options.now,
  });
}

module.exports = {
  createMongoRateLimitStore,
  createRateLimitStore,
};
