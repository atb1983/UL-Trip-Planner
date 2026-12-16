import { verifyFieldToken } from '../services/field-auth.service.mjs';

function getBearer(req) {
  const h = String(req.headers?.authorization || '');
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return '';
}

export function requireFieldAuth(req, res, next) {
  const token = getBearer(req);
  const payload = verifyFieldToken(token, process.env);
  if (!payload) return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
  req.fivekField = payload;
  return next();
}

export function requireAdminFieldAuth(req, res, next) {
  const token = getBearer(req);
  const payload = verifyFieldToken(token, process.env);
  if (!payload || payload.scope !== 'admin') return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
  req.fivekField = payload;
  return next();
}
