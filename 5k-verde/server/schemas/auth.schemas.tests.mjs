import test from 'node:test';
import assert from 'node:assert/strict';
import { registerSchema, runnerIdSchema } from './auth.schemas.mjs';

test('registerSchema accepts valid data without a Turnstile token', () => {
  const parsed = registerSchema.safeParse({
    runnerId: 'A1002966',
    password: 'password123',
    acceptTerms: true,
    turnstileToken: '',
  });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.turnstileToken, '');
  assert.equal(registerSchema.safeParse({ runnerId: 'A1002966', password: 'password123', acceptTerms: true }).success, true);
});

test('registerSchema rejects invalid runner ids, passwords and missing terms', () => {
  assert.equal(registerSchema.safeParse({ runnerId: 'ab', password: 'password123', acceptTerms: true }).success, false);
  assert.equal(registerSchema.safeParse({ runnerId: 'bad id', password: 'password123', acceptTerms: true }).success, false);
  assert.equal(registerSchema.safeParse({ runnerId: 'A1002966', password: 'short', acceptTerms: true }).success, false);
  assert.equal(registerSchema.safeParse({ runnerId: 'A1002966', password: 'password123', acceptTerms: false }).success, false);
  assert.equal(runnerIdSchema.safeParse('runner_1-test').success, true);
});
