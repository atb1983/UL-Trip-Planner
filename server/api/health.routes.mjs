import express from 'express';

/**
 * Liveness/readiness for the platform and for whoever is debugging a deploy.
 *
 * `clientBundle` is part of readiness in production. public/ is generated at
 * build time and never committed, so a service that skipped its build can serve
 * nothing but the maintenance page. Reporting that as healthy leaves the deploy
 * green while every user reads "the app is updating" — a failure nobody sees.
 * A 503 here fails the platform health check instead.
 *
 * @param {Object} opts
 * @param {Function} opts.getReadinessState
 * @param {Function} [opts.getClientBundleState] returns { required, present }
 */
export function createHealthRouter({ getReadinessState, getClientBundleState }) {
  if (typeof getReadinessState !== 'function') {
    throw new Error('createHealthRouter requires getReadinessState().');
  }
  const router = express.Router();

  const bundleState = () => (typeof getClientBundleState === 'function' ? getClientBundleState() : null);
  const bundleMissing = (bundle) => !!(bundle && bundle.required && !bundle.present);

  router.get('/', (_req, res) => {
    const state = getReadinessState();
    const bundle = bundleState();
    if (bundleMissing(bundle)) {
      return res.status(503).json({
        ok: false,
        reason: 'client_bundle_missing',
        db: state.dependencies.mongoose,
        ready: state.ready,
        clientBundle: false,
      });
    }
    return res.json({
      ok: true,
      db: state.dependencies.mongoose,
      ready: state.ready,
      clientBundle: bundle ? !!bundle.present : undefined,
    });
  });

  router.get('/live', (_req, res) => res.json({ status: 'ok' }));

  router.get('/ready', (_req, res) => {
    const state = getReadinessState();
    const bundle = bundleState();
    if (bundleMissing(bundle)) {
      return res.status(503).json({
        status: 'not_ready',
        reason: 'client_bundle_missing',
        dependencies: state.dependencies,
        unreachable: state.unreachable,
      });
    }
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
