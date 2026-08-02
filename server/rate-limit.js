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
 * Documented limitation: buckets live in process memory. A multi-instance
 * deployment must replace this with a shared store (Mongo/Redis) so the
 * effective limit holds across instances. Single-instance deployments —
 * the current architecture — are fully covered. See roadmap PR-R0.3.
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

  function middleware(req, res, next) {
    if (typeof opts.skip === 'function' && opts.skip(req, res)) {
      return next();
    }

    const key = opts.keyFn(req);
    const now = Date.now();
    sweep(now);

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    const remaining = Math.max(0, opts.max - bucket.count);

    if (opts.headers) {
      res.setHeader('X-RateLimit-Limit', String(opts.max));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
    }

    if (bucket.count > opts.max) {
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

    next();
  }

  middleware.clear = function clear() {
    buckets.clear();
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
