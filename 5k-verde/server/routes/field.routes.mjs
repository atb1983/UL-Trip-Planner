import express from 'express';

export function createFieldRoutes(_deps = {}) {
  const router = express.Router();
  // TODO: volunteer/admin token auth, rate limit, idempotent sync, audit log.
  router.post('/volunteer-auth/verify', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.get('/field/runners', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.post('/field/events/sync', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.put('/admin/events/:editionNumber', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  return router;
}
