import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createFiveKVerdeApiRouter } from './index.mjs';

async function withServer(run) {
  const app = express();
  app.use(express.json());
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

test('5K Verde router validates bad payloads without DB', async () => {
  await withServer(async (base) => {
    const reg = await fetch(`${base}/api/5k-verde/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(reg.status, 400);

    const login = await fetch(`${base}/api/5k-verde/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(login.status, 400);

    const pin = await fetch(`${base}/api/5k-verde/volunteer-auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(pin.status, 400);

    const unconfiguredPin = await fetch(`${base}/api/5k-verde/volunteer-auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: '1234' }) });
    assert.equal(unconfiguredPin.status, 503);
    assert.equal((await unconfiguredPin.json()).error, 'FIELD_AUTH_NOT_CONFIGURED');

    const vol = await fetch(`${base}/api/5k-verde/volunteer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(vol.status, 400);

    const sync = await fetch(`${base}/api/5k-verde/field/events/sync`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(sync.status, 401); // missing field auth

    const me = await fetch(`${base}/api/5k-verde/me`);
    assert.equal(me.status, 401);

    const wallet = await fetch(`${base}/api/5k-verde/me/wallet`);
    assert.equal(wallet.status, 401);

    const applePass = await fetch(`${base}/api/5k-verde/me/wallet/apple.pkpass`);
    assert.equal(applePass.status, 401);

    const audit = await fetch(`${base}/api/5k-verde/admin/audit-logs`);
    assert.equal(audit.status, 401);
  });
});
