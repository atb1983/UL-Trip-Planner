'use strict';

/**
 * server/rate-limit.js — PR-R0.3 abuse controls.
 *
 * Minimal in-memory fixed-window rate limiter used by the auth, feedback,
 * RPC, and telemetry routes. Design notes:
 *
 * - Fixed-window (not sliding) with lazy expiry: each key holds
 *   { count, resetAt }; expired buckets are replaced on the next request
 *   and swept opportunistically.
 * - Responses are stable 429 JSON (`RATE_LIMITED`) with `Retry-After` and
 *   `X-RateLimit-*` headers, and never echo request content or account
 *   state.
 * - Rejections are logged as a single structured JSON line including the
 *   request ID, limiter name, and retry-after seconds. No credentials,
 *   tokens, or request bodies are ever logged.
 *
 * Shared store: pass `store` (see server/rate-limit-store.js, enabled with
 * RATE_LIMIT_STORE=mongo) to keep counters across instances. If the store
 * fails, the limiter falls back to its in-memory buckets so traffic is still
 * bounded. Without a store, buckets live in process memory.
 */

const DEFAULT_WINDOW_MS = 60 * 1000;
const DEFAULT_MAX = 100;
const SWEEP_INTERVAL_MS = 60 * 1000;

function defaultKeyFn(req) {
  return 'ip:' + (req.ip || (req.socket && req.socket.remoteAddress) || 'unknown');
}

/** Bucket key for authenticated requests: user ID, falling back to IP. */
function keyByUserFn(req) {
  return (req.user && req.user._id)
    ? 'user:' + String(req.user._id)
    : defaultKeyFn(req);
}

function rejectJson(res, retryAfterSeconds) {
  res.setHeader('Retry-After', String(retryAfterSeconds));
  return res.status(429).json({
    error: 'Too many requests. Please try again later.',
    code: 'RATE_LIMITED',
  });
}

/**
 * Create a rate-limit middleware.
 *
 * @param {Object} options
 * @param {string}  options.name      Stable identifier used in logs/audits.
 * @param {number}  options.windowMs  Bucket window in milliseconds.
 * @param {number}  options.max       Maximum requests per window per key.
 * @param {Function} [options.keyFn]  (req) => string bucket key. Defaults to IP.
 * @param {Function} [options.skip]   (req, res) => boolean; bypass when true.
 * @param {boolean}  [options.headers=true] Emit X-RateLimit-* headers.
 * @param {Function} [options.onReject] (req, res, { retryAfterSeconds }) hook.
 * @param {Object} [options.store] Shared store with increment(key, { windowMs, now }).
 * @param {Function} [options.log] Override the default structured logger
 *   (entry) => void. Tests pass a no-op to keep output clean.
 */
function createRateLimiter(options) {
  const opts = {
    windowMs: DEFAULT_WINDOW_MS,
    max: DEFAULT_MAX,
    headers: true,
    ...options,
    keyFn: options.keyFn || defaultKeyFn,
  };
  const store = opts.store && typeof opts.store.increment === 'function' ? opts.store : null;

  /** @type {Map<string, { count: number, resetAt: number }>} */
  const buckets = new Map();
  let lastSweepAt = Date.now();

  function sweep(now) {
    if (now - lastSweepAt < SWEEP_INTERVAL_MS) return;
    lastSweepAt = now;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  function incrementLocal(key, now, windowMs) {
    sweep(now);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    return bucket;
  }

  function applyResult(req, res, next, bucket, now) {
    const resetAt = Number.isFinite(Number(bucket && bucket.resetAt)) ? Number(bucket.resetAt) : now + opts.windowMs;
    const count = Number.isFinite(Number(bucket && bucket.count)) ? Number(bucket.count) : 1;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    const remaining = Math.max(0, opts.max - count);

    if (opts.headers) {
      res.setHeader('X-RateLimit-Limit', String(opts.max));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
    }

    if (count > opts.max) {
      if (typeof opts.onReject === 'function') {
        opts.onReject(req, res, { retryAfterSeconds });
      }
      const entry = {
        event: 'rate_limit',
        name: opts.name,
        requestId: req.requestId || null,
        retryAfterSeconds,
        ts: new Date().toISOString(),
      };
      if (typeof opts.log === 'function') opts.log(entry);
      else console.warn('[SECURITY] ' + JSON.stringify(entry));
      return rejectJson(res, retryAfterSeconds);
    }

    return next();
  }

  function middleware(req, res, next) {
    if (typeof opts.skip === 'function' && opts.skip(req, res)) {
      return next();
    }

    const key = opts.keyFn(req);
    const now = Date.now();

    if (store) {
      const storeKey = `${opts.name || 'rate'}:${key}`;
      Promise.resolve()
        .then(() => store.increment(storeKey, { windowMs: opts.windowMs, now }))
        .then((bucket) => applyResult(req, res, next, bucket, now))
        .catch(() => applyResult(req, res, next, incrementLocal(key, now, opts.windowMs), now));
      return;
    }

    return applyResult(req, res, next, incrementLocal(key, now, opts.windowMs), now);
  }

  middleware.clear = function clear() {
    buckets.clear();
    if (store && typeof store.reset === 'function') {
      Promise.resolve(store.reset()).catch(() => {});
    }
  };

  // Test/observability hook — do not rely on this in production code.
  middleware.buckets = buckets;

  return middleware;
}

module.exports = {
  createRateLimiter,
  defaultKeyFn,
  keyByUserFn,
};
