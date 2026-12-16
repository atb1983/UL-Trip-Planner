import express from 'express';

export function createAuthRoutes(_deps = {}) {
  const router = express.Router();
  // TODO: validate with Zod, rate limit, Turnstile, CSRF/origin as required.
  router.get('/auth/check-id/:runnerId', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.post('/auth/register', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.post('/auth/login', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.post('/auth/logout', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.post('/auth/forgot-password', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.post('/auth/reset-password', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.get('/me', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.put('/me', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.put('/me/password', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  return router;
}
