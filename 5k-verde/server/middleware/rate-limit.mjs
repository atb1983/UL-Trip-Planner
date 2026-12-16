const buckets = new Map();
let lastPrune = 0;
const PRUNE_INTERVAL_MS = 60_000;

function pruneExpired(now) {
  if (now - lastPrune < PRUNE_INTERVAL_MS) return;
  lastPrune = now;
  for (const [key, entry] of buckets) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
}

export function resetSimpleRateLimits() {
  buckets.clear();
  lastPrune = 0;
}

export function createSimpleRateLimit({ windowMs = 60_000, max = 30, keyPrefix = 'rl' } = {}) {
  return function rateLimit(req, res, next) {
    const now = Date.now();
    pruneExpired(now);
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const key = `${keyPrefix}:${ip}`;
    const entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      return res.status(429).json({ ok: false, error: 'RATE_LIMITED' });
    }
    return next();
  };
}
