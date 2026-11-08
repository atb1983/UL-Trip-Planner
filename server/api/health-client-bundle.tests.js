'use strict';

const assert = require('node:assert/strict');

(async () => {
  const express = (await import('express')).default;
  const { createHealthRouter } = await import('./health.routes.mjs');

  const readiness = () => ({ ready: true, dependencies: { mongoose: 'connected' }, unreachable: [] });
  const listen = (app) => new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });

  // A production service without its generated bundle is NOT healthy: the
  // platform must fail the deploy instead of showing a green instance that
  // serves only the maintenance page.
  {
    const app = express();
    app.use('/api/health', createHealthRouter({
      getReadinessState: readiness,
      getClientBundleState: () => ({ required: true, present: false }),
    }));
    const server = await listen(app);
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.ok, false);
    assert.equal(body.reason, 'client_bundle_missing');
    const ready = await fetch(`http://127.0.0.1:${port}/api/health/ready`);
    assert.equal(ready.status, 503);
    assert.equal((await ready.json()).reason, 'client_bundle_missing');
    server.close();
  }

  // With the bundle present the same router stays 200 and reports it.
  {
    const app = express();
    app.use('/api/health', createHealthRouter({
      getReadinessState: readiness,
      getClientBundleState: () => ({ required: true, present: true }),
    }));
    const server = await listen(app);
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.clientBundle, true);
    server.close();
  }

  // Callers that never opt in keep the old contract (no bundle gate).
  {
    const app = express();
    app.use('/api/health', createHealthRouter({ getReadinessState: readiness }));
    const server = await listen(app);
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).clientBundle, undefined);
    server.close();
  }

  console.log('health-client-bundle.tests.js: all assertions passed');
})().catch((error) => {
  console.error('health-client-bundle.tests.js FAILED:', error);
  process.exitCode = 1;
});
