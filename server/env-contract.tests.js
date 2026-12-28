'use strict';

const assert = require('node:assert/strict');
const {
  describeConfigFailure,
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
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, true, 'production accepts an explicit non-placeholder session secret');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  GOOGLE_AUTH_CLIENT_ID: 'client-id',
  GOOGLE_AUTH_CLIENT_SECRET: 'client-secret',
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, false, 'production Google OAuth requires the public application base URL');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  APP_BASE_URL: 'http://tripdialed.app',
  GOOGLE_AUTH_CLIENT_ID: 'client-id',
  GOOGLE_AUTH_CLIENT_SECRET: 'client-secret',
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, false, 'production Google OAuth rejects an insecure HTTP callback origin');
assert.equal(validateEnvironment({
  NODE_ENV: 'development',
  MONGO_URI: base.MONGO_URI,
  GOOGLE_AUTH_CLIENT_ID: 'client-id',
}).ok, false, 'optional Google OAuth values must be configured together');
// WeatherNext is optional, but its project/dataset PAIR must move together —
// a half-configured provider reports itself disabled with no other signal.
assert.equal(validateEnvironment({
  NODE_ENV: 'development',
  MONGO_URI: base.MONGO_URI,
  WEATHER_NEXT_PROJECT_ID: 'my-project',
}).ok, false, 'WeatherNext project and dataset must be configured together');
assert.equal(validateEnvironment({
  NODE_ENV: 'development',
  MONGO_URI: base.MONGO_URI,
  WEATHER_NEXT_PROJECT_ID: 'my-project',
  WEATHER_NEXT_DATASET_ID: 'weathernext_data',
}).ok, true, 'a complete WeatherNext pair passes with no other configuration');
assert.equal(validateEnvironment({
  NODE_ENV: 'development',
  MONGO_URI: base.MONGO_URI,
  WEATHER_NEXT_MAX_HOURS: '0',
}).ok, false, 'WEATHER_NEXT_MAX_HOURS rejects a non-positive horizon');
assert.equal(validateEnvironment({
  NODE_ENV: 'development',
  MONGO_URI: base.MONGO_URI,
  WEATHER_NEXT_MAX_HOURS: '240',
}).ok, true, 'WEATHER_NEXT_MAX_HOURS accepts a positive integer');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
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
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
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
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
}).ok, false, 'production requires API_KEY_ENCRYPTION_KEY (PR-R1.1 at-rest encryption)');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
  API_KEY_ENCRYPTION_KEY: 'replace-with-a-random-local-secret',
}).ok, false, 'production rejects a placeholder API_KEY_ENCRYPTION_KEY');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
  API_KEY_ENCRYPTION_KEY: 'short',
}).ok, false, 'production rejects an API_KEY_ENCRYPTION_KEY under 32 characters');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
  API_KEY_ENCRYPTION_KEY: 'b'.repeat(48),
}).ok, true, 'production accepts a strong API_KEY_ENCRYPTION_KEY');
assert.equal(getRuntimeConfig({
  ...base,
  API_KEY_ENCRYPTION_KEY: 'b'.repeat(48),
}).apiKeyEncryptionKey, 'b'.repeat(48), 'runtime config exposes the normalized encryption key');
assert.equal(getRuntimeConfig({ ...base, MONGO_URI: 'mongodb://127.0.0.1:27017/from-uri' }).mongoDb, 'from-uri',
  'runtime config derives the database name from MONGO_URI when MONGO_DB is omitted');
assert.equal(getRuntimeConfig({ ...base, MONGO_DB: 'explicit-db' }).mongoDb, 'explicit-db',
  'explicit MONGO_DB remains the canonical database override');
assert.equal(getRuntimeConfig(base).apiKeyEncryptionKey, '', 'development without the key exposes empty (plaintext passthrough)');
assert.equal(getRuntimeConfig({ ...base, APP_BASE_URL: 'https://tripdialed.app/' }).appBaseUrl, 'https://tripdialed.app', 'runtime config normalizes the public application base URL');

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
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, false, 'production requires the public Turnstile site key for the login form');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  TURNSTILE_HOSTNAMES: 'tripdialed.example',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, false, 'production rejects the Cloudflare demo site key (renders "For testing only…")');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, false, 'production requires TURNSTILE_HOSTNAMES for siteverify');
assert.equal(validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: 'a'.repeat(64),
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
  TURNSTILE_HOSTNAMES: 'tripdialed.example,localhost,127.0.0.1',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
}).ok, false, 'production rejects loopback hostnames in TURNSTILE_HOSTNAMES');
assert.equal(getRuntimeConfig({ ...base, PORT: '4310' }).port, 4310, 'port is normalized from the environment');
assert.equal(isPlaceholder('example-secret'), true);

// ── Actionable boot failures ───────────────────────────────────────────────
// A deployment that exits on the contract must be able to read WHAT to add from
// the log. Every failure therefore names the variable(s) it is about, deduped
// and in check order (APP_BASE_URL is required by two rules and was listed
// twice), and the hint lines say how to produce a valid value — names only,
// never a value.
const deployMissing = validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  GOOGLE_AUTH_CLIENT_ID: 'client-id',
  GOOGLE_AUTH_CLIENT_SECRET: 'client-secret',
  RESEND_API_KEY: 'resend-key',
});
assert.equal(deployMissing.ok, false);
assert.deepEqual(deployMissing.variables, [
  'SESSION_SECRET',
  'APP_BASE_URL',
  'TURNSTILE_SECRET_KEY',
  'TURNSTILE_SITE_KEY',
  'TURNSTILE_HOSTNAMES',
  'API_KEY_ENCRYPTION_KEY',
], 'a failed contract names each implicated variable once, in check order');
assert.equal(
  deployMissing.variables.filter((name) => name === 'APP_BASE_URL').length,
  1,
  'APP_BASE_URL is listed once even though two separate rules require it'
);
assert.deepEqual(validateEnvironment(base).variables, [], 'a passing contract names no variables');
assert.deepEqual(
  validateEnvironment({
    NODE_ENV: 'production',
    MONGO_URI: base.MONGO_URI,
    SESSION_SECRET: 'a'.repeat(64),
    APP_BASE_URL: 'not a url',
    TURNSTILE_SECRET_KEY: 'turnstile-secret',
    TURNSTILE_SITE_KEY: '0x4AAAAAAAproductionSiteKey',
    TURNSTILE_HOSTNAMES: 'tripdialed.example',
    API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
  }).variables,
  ['APP_BASE_URL'],
  'a malformed value is named too (not only a missing one)'
);

let contractError = null;
try {
  getRuntimeConfig({ NODE_ENV: 'production', MONGO_URI: base.MONGO_URI });
} catch (error) {
  contractError = error;
}
assert.ok(contractError, 'a bad contract throws instead of booting');
assert.deepEqual(contractError.variables, [
  'SESSION_SECRET',
  'TURNSTILE_SECRET_KEY',
  'TURNSTILE_SITE_KEY',
  'TURNSTILE_HOSTNAMES',
  'API_KEY_ENCRYPTION_KEY',
], 'the thrown error carries the variable names for the boot log');
assert.equal(
  (contractError.message.match(/Invalid environment configuration/g) || []).length,
  1,
  'the phrase appears once in the thrown message (the boot log used to prefix it a second time)'
);

const hints = describeConfigFailure(contractError.variables);
assert.ok(
  hints.some((line) => line.includes('Missing or invalid: SESSION_SECRET')),
  'the hint lists the variables a deployment must add'
);
assert.ok(
  hints.some((line) => line.includes('openssl rand -hex 32')),
  'the hint says how to generate a secret value'
);
assert.ok(
  hints.some((line) => line.includes('docs/runbooks/production-deploy.md')),
  'the hint points at the deployment runbook'
);
assert.ok(
  !hints.some((line) => line.includes('APP_BASE_URL is the absolute')),
  'a variable that is not implicated gets no dedicated hint'
);
assert.ok(
  describeConfigFailure(['WEATHER_NEXT_PROJECT_ID', 'WEATHER_NEXT_DATASET_ID'])
    .some((line) => line.includes('WeatherNext')),
  'a WeatherNext pairing failure gets an actionable hint'
);
assert.deepEqual(describeConfigFailure([]), [], 'a passing contract prints no hints');

const placeholderSecret = 'change-me-openssl-rand-hex-32';
const placeholderFailure = validateEnvironment({
  NODE_ENV: 'production',
  MONGO_URI: base.MONGO_URI,
  SESSION_SECRET: placeholderSecret,
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  API_KEY_ENCRYPTION_KEY: 'c'.repeat(48),
});
assert.ok(placeholderFailure.variables.includes('SESSION_SECRET'),
  'a placeholder secret is reported as an invalid variable, not a valid one');
assert.ok(
  !describeConfigFailure(placeholderFailure.variables).some((line) => line.includes(placeholderSecret)),
  'no hint line echoes a configured value (only names)'
);
assert.equal(isPlaceholder('a'.repeat(64)), false);

// ── PR-S2 drift gate ──────────────────────────────────────────────────────
// Every process.env.* name read by server runtime code must appear in
// .env.example so a new deployment variable cannot ship undocumented.
const fs = require('node:fs');
const path = require('node:path');

const templatePath = path.join(__dirname, '..', '.env.example');
const template = fs.readFileSync(templatePath, 'utf8');

const RUNTIME_FILE_RE = /\.(js|mjs|cjs)$/;
const TEST_FILE_RE = /\.tests\.js$/;
const ENV_NAME_RE = /process\.env\.([A-Z_][A-Z_0-9]*)/g;

function collectRuntimeFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) collectRuntimeFiles(abs, out);
    else if (entry.isFile() && RUNTIME_FILE_RE.test(entry.name) && !TEST_FILE_RE.test(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

const usedEnvNames = new Set();
for (const file of collectRuntimeFiles(__dirname)) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(ENV_NAME_RE)) usedEnvNames.add(match[1]);
}

const missingFromTemplate = [...usedEnvNames].filter((name) => !template.includes(name)).sort();
assert.deepEqual(
  missingFromTemplate,
  [],
  `variables read by server code but missing from .env.example: ${missingFromTemplate.join(', ')}`
);
assert.ok(!/#\s*SESSION_SECRET=/m.test(template), '.env.example must not ship SESSION_SECRET commented out (it is the primary production secret)');
assert.ok(/^[^#\n]*MONGO_URI=mongodb:/m.test(template), '.env.example must provide a working local MONGO_URI default');

console.log('env-contract.tests.js: all assertions passed');
console.log(`env-contract.tests.js: .env.example drift gate covers ${usedEnvNames.size} environment variables`);
