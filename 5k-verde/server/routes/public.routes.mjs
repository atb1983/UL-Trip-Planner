import express from 'express';

export function createPublicRoutes(_deps = {}) {
  const router = express.Router();
  router.get('/summary', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.get('/course', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.get('/events', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.get('/events/:editionNumber', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.get('/runners/:runnerId', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  router.post('/volunteer', (_req, res) => res.status(501).json({ error: 'NOT_IMPLEMENTED' }));
  return router;
}
