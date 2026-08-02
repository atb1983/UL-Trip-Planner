import express from 'express';

export function createHealthRouter({ getReadinessState }) {
  if (typeof getReadinessState !== 'function') {
    throw new Error('createHealthRouter requires getReadinessState().');
  }
  const router = express.Router();

  router.get('/', (_req, res) => {
    const state = getReadinessState();
    return res.json({ ok: true, db: state.dependencies.mongoose, ready: state.ready });
  });

  router.get('/live', (_req, res) => res.json({ status: 'ok' }));

  router.get('/ready', (_req, res) => {
    const state = getReadinessState();
    if (state.ready) {
      return res.json({ status: 'ready', dependencies: state.dependencies });
    }
    return res.status(503).json({
      status: 'not_ready',
      dependencies: state.dependencies,
      unreachable: state.unreachable,
    });
  });

  return router;
}
