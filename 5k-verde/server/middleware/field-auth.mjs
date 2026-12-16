// TODO: verify volunteer/admin field token (scope, expiry). No PINs in URLs.
export function requireFieldAuth(_req, res, _next) {
  return res.status(501).json({ error: 'NOT_IMPLEMENTED' });
}
export function requireAdminFieldAuth(_req, res, _next) {
  return res.status(501).json({ error: 'NOT_IMPLEMENTED' });
}
