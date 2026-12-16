import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import csrfModule from '../../server/csrf.js';
import { createFiveKVerdeApiRouter } from './index.mjs';

const { createCsrfProtection } = csrfModule;

async function withMountedServer(run) {
  const app = express();
  app.use(express.json());
  app.use('/api', createCsrfProtection({ env: { NODE_ENV: 'test' }, log: () => {} }));
  app.use('/api/5k-verde', createFiveKVerdeApiRouter({ env: { NODE_ENV: 'test' } }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('5K API mount applies global CSRF/origin protection and allows public GET', async () => {
  await withMountedServer(async (base) => {
    const config = await fetch(`${base}/api/5k-verde/config`);
    assert.equal(config.status, 200);
    assert.equal((await config.json()).config.eventName, '5K La Vuelta Verde');

    const crossOrigin = await fetch(`${base}/api/5k-verde/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: '{}',
    });
    assert.equal(crossOrigin.status, 403);
    assert.equal((await crossOrigin.json()).code, 'CSRF_ORIGIN_MISMATCH');

    const noOriginNoToken = await fetch(`${base}/api/5k-verde/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(noOriginNoToken.status, 403);
    assert.equal((await noOriginNoToken.json()).code, 'CSRF_TOKEN_INVALID');

    const sameOrigin = await fetch(`${base}/api/5k-verde/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: '{}',
    });
    assert.equal(sameOrigin.status, 400);
    assert.equal((await sameOrigin.json()).error, 'INVALID_BODY');
  });
});
