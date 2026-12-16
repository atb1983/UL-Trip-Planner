import { verifyFieldToken } from '../services/field-auth.service.mjs';

function getBearer(req) {
  const h = String(req.headers?.authorization || '');
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return '';
}

export function createFieldAuthMiddleware(env) {
  const resolveEnv = () => env || process.env;
  function requireFieldAuth(req, res, next) {
    const token = getBearer(req);
    const payload = verifyFieldToken(token, resolveEnv());
    if (!payload) return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    req.fivekField = payload;
    return next();
  }
  function requireAdminFieldAuth(req, res, next) {
    const token = getBearer(req);
    const payload = verifyFieldToken(token, resolveEnv());
    if (!payload || payload.scope !== 'admin') return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    req.fivekField = payload;
    return next();
  }
  return { requireFieldAuth, requireAdminFieldAuth };
}

const defaultAuth = createFieldAuthMiddleware();
export const requireFieldAuth = defaultAuth.requireFieldAuth;
export const requireAdminFieldAuth = defaultAuth.requireAdminFieldAuth;
