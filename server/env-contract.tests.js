'use strict';

const assert = require('node:assert/strict');
const {
  getRuntimeConfig,
  getSessionSecret,
  isPlaceholder,
  validateEnvironment,
} = require('./env-contract');

const base = {
  NODE_ENV: 'development',
  MONGO_URI: 'mongodb://127.0.0.1:27017/trip-planner',
};

assert.equal(validateEnvironment(base).ok, true, 'development only requires the database URI');
assert.equal(validateEnvironment({ NODE_ENV: 'production', MONGO_URI: base.MONGO_URI }).ok, false,
  'production rejects a missing session secret');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'replace-with-a-random-local-secret',
}).ok, false, 'production rejects the documented placeholder secret');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  APP_BASE_URL: 'https://tripdialed.app',
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, true, 'production accepts an explicit non-placeholder session secret');
assert.equal(validateEnvironment({
  NODE_ENV: 'development',
  MONGO_URI: base.MONGO_URI,
  GOOGLE_AUTH_CLIENT_ID: 'client-id',
}).ok, false, 'optional Google OAuth values must be configured together');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  RESEND_API_KEY: 'resend-key',
}).ok, false, 'production email links require an explicit application base URL');
assert.equal(validateEnvironment({
  ...base,
  APP_BASE_URL: 'javascript:alert(1)',
}).ok, false, 'APP_BASE_URL rejects non-http(s) schemes (email link injection guard)');
assert.equal(validateEnvironment({
  ...base,
  APP_BASE_URL: 'not a url',
}).ok, false, 'APP_BASE_URL rejects values that do not parse as an absolute URL');
assert.equal(validateEnvironment({
  ...base,
  APP_BASE_URL: 'https://tripdialed.app',
}).ok, true, 'APP_BASE_URL accepts a valid https URL');
const prodWithoutEmail = validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
});
assert.equal(prodWithoutEmail.ok, true, 'production without RESEND_API_KEY still boots');
assert.ok(
  prodWithoutEmail.warnings.some((w) => w.includes('RESEND_API_KEY') && w.includes('simulated')),
  'production without RESEND_API_KEY warns that email will be simulated (no silent drop)'
);
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
}).ok, false, 'production requires API_KEY_ENCRYPTION_KEY (PR-R1.1 at-rest encryption)');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  API_KEY_ENCRYPTION_KEY: 'replace-with-a-random-local-secret',
}).ok, false, 'production rejects a placeholder API_KEY_ENCRYPTION_KEY');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  API_KEY_ENCRYPTION_KEY: 'short',
}).ok, false, 'production rejects an API_KEY_ENCRYPTION_KEY under 32 characters');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  API_KEY_ENCRYPTION_KEY: 'b'.repeat(48),
}).ok, true, 'production accepts a strong API_KEY_ENCRYPTION_KEY');
assert.equal(getRuntimeConfig({
  ...base,
  API_KEY_ENCRYPTION_KEY: 'b'.repeat(48),
}).apiKeyEncryptionKey, 'b'.repeat(48), 'runtime config exposes the normalized encryption key');
assert.equal(getRuntimeConfig(base).apiKeyEncryptionKey, '', 'development without the key exposes empty (plaintext passthrough)');

let randomCalls = 0;
const generated = getSessionSecret(base, (size) => {
  randomCalls += 1;
  assert.equal(size, 32);
  return Buffer.alloc(size, 7);
});
assert.equal(generated, Buffer.alloc(32, 7).toString('hex'), 'development secret is ephemeral and generated');
assert.equal(randomCalls, 1, 'development fallback generates exactly one secret');
assert.throws(
  () => getSessionSecret({ NODE_ENV: 'production' }, () => Buffer.alloc(32)),
  /explicitly configured in production/
);
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, false, 'production requires the Turnstile secret used by authentication');
assert.equal(getRuntimeConfig({ ...base, PORT: '4310' }).port, 4310, 'port is normalized from the environment');
assert.equal(isPlaceholder('example-secret'), true);
assert.equal(isPlaceholder('a'.repeat(64)), false);

console.log('env-contract.tests.js: all assertions passed');
