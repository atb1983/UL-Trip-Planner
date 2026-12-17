// Origin guard used by standalone mode. Production requires APP_BASE_URL.
export function createOriginGuard(env = process.env) {
  const allowedOrigins = new Set(String(env.APP_BASE_URL || '').split(',').map((s) => s.trim()).filter(Boolean));
  return function originGuard(req, res, next) {
    const method = String(req.method || 'GET').toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
    const origin = String(req.headers.origin || '');
    if (allowedOrigins.size > 0) {
      if (origin && allowedOrigins.has(origin)) return next();
      return res.status(403).json({ ok: false, error: 'CSRF_ORIGIN' });
    }
    if (env.NODE_ENV === 'production') return res.status(403).json({ ok: false, error: 'CSRF_ORIGIN' });
    try {
      const host = req.headers.host;
      if (origin && host && new URL(origin).host === host) return next();
    } catch {}
    return res.status(403).json({ ok: false, error: 'CSRF_ORIGIN' });
  };
}
