import test from 'node:test';
import assert from 'node:assert/strict';
import { signUserToken, verifyUserToken, publicUser } from './auth.service.mjs';

const env = { FIVEK_VERDE_JWT_SECRET: 'jwt-secret-test-1234567890' };

test('sign/verify user token round trip', () => {
  const token = signUserToken({ sub: 'runner1', runnerId: 'Runner1', exp: Date.now() + 60_000 }, env);
  const payload = verifyUserToken(token, env);
  assert.equal(payload.sub, 'runner1');
  assert.equal(payload.runnerId, 'Runner1');
});

test('verifyUserToken rejects tampered/expired token', () => {
  const token = signUserToken({ sub: 'runner1', runnerId: 'Runner1', exp: Date.now() - 1000 }, env);
  assert.equal(verifyUserToken(token, env), null);
  assert.equal(verifyUserToken('x.y', env), null);
});

test('publicUser masks/shape output', () => {
  const out = publicUser({ runnerId: 'R1', firstName: 'A', lastName: 'B', showFullName: true, passwordHash: 'secret', email: 'a@b.com', totalRuns: 2, pbSeconds: 1200 });
  assert.equal(out.runnerId, 'R1');
  assert.equal(out.displayName, 'A B');
  assert.equal(out.passwordHash, undefined);
});
