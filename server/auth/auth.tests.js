'use strict';

/**
 * PR-R2.2 auth extraction contracts. These tests avoid MongoDB and external
 * providers; they pin the route policy and bounded request schemas.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const schemas = await import('./auth.schemas.mjs');
  const { API_KEY_NAMES } = require('../api-keys-dto');
  const routeSource = fs.readFileSync(path.join(__dirname, 'auth.routes.mjs'), 'utf8');
  const serviceSource = fs.readFileSync(path.join(__dirname, 'auth.service.mjs'), 'utf8');
  const middlewareSource = fs.readFileSync(path.join(__dirname, '..', 'bootstrap', 'middleware.mjs'), 'utf8');

  const validRegister = schemas.registerSchema.safeParse({
    username: 'hiker',
    email: 'hiker@example.com',
    password: 'a-secure-password',
  });
  assert.equal(validRegister.success, true, 'valid registration payload is accepted');
  assert.equal(schemas.registerSchema.safeParse({ username: '', email: 'bad', password: 'x' }).success, false);
  assert.equal(schemas.registerSchema.safeParse({ username: 'hiker', email: 'hiker@example.com', password: 'x'.repeat(129) }).success, false);
  assert.equal(schemas.forgotPasswordSchema.safeParse({ email: 'hiker@example.com' }).success, true);
  assert.equal(schemas.forgotPasswordSchema.safeParse({ email: 'not-an-email' }).success, false);
  assert.equal(schemas.apiKeysSchema.safeParse({ openweather: 'x'.repeat(501) }).success, false);

  // The request schema is only half the contract: the LIVE User model is
  // registered in server/server.js, and Mongoose silently drops any apiKeys
  // path its sub-schema does not declare. A provider missing there saved as
  // success:true with the value discarded (user report: a valid Garmin key
  // verified but never persisted, while the status DTO kept reporting the
  // previously saved providers). Pin the live schema against the canonical
  // provider list so adding a provider to the DTO/schema pair cannot drift.
  const serverEntrySource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const liveApiKeysStart = serverEntrySource.indexOf('const apiKeysSchema = new mongoose.Schema({');
  const liveApiKeysEnd = serverEntrySource.indexOf('}, { _id: false });', liveApiKeysStart);
  assert.ok(liveApiKeysStart >= 0 && liveApiKeysEnd > liveApiKeysStart,
    'server/server.js declares the live User apiKeys sub-schema');
  const liveApiKeysSource = serverEntrySource.slice(liveApiKeysStart, liveApiKeysEnd);
  for (const provider of API_KEY_NAMES) {
    assert.match(liveApiKeysSource, new RegExp('\\n\\s*' + provider + ':\\s*String'),
      `live User apiKeys schema persists "${provider}" (a missing path is silently dropped on save)`);
  }
  assert.match(routeSource, /router\.get\('\/api-key-status', requireAuth/);
  assert.match(routeSource, /res\.json\(\{ status: buildApiKeyStatusDto\(effectiveApiKeys\) \}\)/);
  const statusRouteSource = routeSource.slice(routeSource.indexOf("router.get('/api-key-status'"), routeSource.indexOf("router.get('/api-keys'"));
  const statusResponse = statusRouteSource.match(/(?:return )?res\.json\(\{[^\n]+\}/);
  assert.ok(statusResponse, 'status route has a JSON response');
  assert.doesNotMatch(statusResponse[0], /\b(?:apiKeys|effectiveApiKeys|devEnvKeys)\s*:/,
    'status response does not serialize raw or effective key maps');

  // PR-A3 — the legacy GET /api-keys route was reduced to status + the
  // non-secret developer flag. Raw apiKeys/devEnvKeys/effectiveApiKeys
  // fields must never be serialized to the response (the handler may still
  // compute devEnvKeys/effectiveApiKeys internally for the DTO).
  const legacyKeysRouteSource = routeSource.slice(routeSource.indexOf("router.get('/api-keys'"), routeSource.indexOf("router.post('/api-keys'"));
  const legacyResponse = legacyKeysRouteSource.match(/res\.json\(\{[\s\S]*?\}\);/);
  assert.ok(legacyResponse, 'legacy GET /api-keys route has a JSON response');
  assert.match(legacyResponse[0], /isDeveloper:\s*user\.isDeveloper/,
    'legacy GET /api-keys keeps the non-secret developer flag');
  assert.match(legacyResponse[0], /status: buildApiKeyStatusDto\(effectiveApiKeys\)/,
    'legacy GET /api-keys serializes the masked status DTO');
  assert.doesNotMatch(legacyResponse[0], /\bapiKeys\s*:/,
    'legacy GET /api-keys response does not serialize raw user keys');
  assert.doesNotMatch(legacyResponse[0], /\bdevEnvKeys\s*:/,
    'legacy GET /api-keys response does not serialize developer env keys');
  assert.doesNotMatch(legacyResponse[0], /\beffectiveApiKeys\s*:/,
    'legacy GET /api-keys response does not serialize effective key maps');
  // The callback must NAME the provider fault (passport's outer error has no
  // code; the reason is in `oauthError`), and an expired/replayed authorization
  // code is a fresh attempt to make — not the 502 it used to answer with.
  assert.match(routeSource, /describeOAuthFailure\(err\)/,
    'the Google callback classifies the provider failure');
  assert.match(routeSource, /if \(failure\.retryable\)/,
    'a retryable provider failure gets its own response, distinct from the gateway error');
  assert.match(routeSource, /providerStatus: failure\.status/,
    'the log line carries the provider status the old one dropped');
  // Auth pages are standalone documents, so they declare the icon themselves;
  // otherwise the browser probes /favicon.ico and logs a 404 beside an error
  // the user is already being told about.
  assert.match(routeSource, /link rel="icon" type="image\/svg\+xml" href="\/assets\/favicon\.svg"/,
    'the auth HTML declares the app icon');

  assert.equal(schemas.preferencesSchema.safeParse({ preferences: { theme: 'dark' } }).success, true);
  assert.equal(schemas.preferencesSchema.safeParse({ preferences: 'x' }).success, false);
  assert.equal(schemas.resetPasswordSchema.safeParse({ token: 'token', password: 'a-secure-password' }).success, true);

  // Every auth mutation has an explicit route-level policy. Auth routes are
  // mounted beneath the global /api CSRF middleware; pre-auth mutations also
  // have IP limits, while authenticated mutations have user limits.
  for (const route of [
    "router.post('/register', rateLimits.register",
    "router.post('/login', rateLimits.login",
    "router.post('/logout', rateLimits.logout",
    "router.post('/preferences', requireAuth, rateLimits.preferences, validateBody(preferencesSchema)",
    "router.post('/api-keys', requireAuth, rateLimits.apiKeys",
    "router.post('/forgot-password', rateLimits.forgotPassword",
    "router.post('/reset-password', rateLimits.resetPassword",
    "router.post('/change-password', requireAuth, rateLimits.changePassword",
    "router.post('/delete-account', requireAuth, rateLimits.deleteAccount",
    "router.post('/resend-verification', rateLimits.resendVerification",
    "router.post('/reset', requireAuth, rateLimits.factoryReset",
  ]) {
    assert.ok(routeSource.includes(route), `auth mutation policy present: ${route}`);
  }

  // The service owns password/token/account policy; the route module does not
  // reimplement bcrypt or token generation.
  assert.match(serviceSource, /bcrypt\.hash/);
  assert.match(serviceSource, /crypto\.randomBytes/);
  assert.match(serviceSource, /deleteUserData/);
  assert.doesNotMatch(routeSource, /bcrypt\.|crypto\.randomBytes/);

  // The global middleware is the CSRF boundary for the extracted router.
  // PR-R2.1 formats the mount multi-line (`app.use('/api', createCsrfProtection({\n  env, ...`)),
  // so the assertion matches the object-literal start + first property rather than
  // a single-line form that the extracted source never emits.
  assert.match(middlewareSource, /app\.use\('\/api', createCsrfProtection\(\{\s*env\b/);
  // Hardening pass: the pre-auth skip block that used to live in that mount
  // was DEAD code — the middleware is mounted at '/api', so req.path is
  // relative to the mount and the '/api/auth/...' comparisons never matched.
  // Every state-changing /api request (including pre-auth login/register)
  // stays origin-or-token protected; pin that no such path-skip matcher can
  // be reintroduced.
  assert.doesNotMatch(middlewareSource, /p === '\/api\/auth\//,
    'no dead pre-auth CSRF skip paths remain in the /api mount');
  assert.match(routeSource, /router\.get\('\/verify-email\/:token', rateLimits\.verifyEmail/);
  // Proof of address is enforced at LOGIN (production only): registration
  // sends the link, verifyEmail() sets the flag, and the login route refuses a
  // session until it is set. The policy module owns the rule + its
  // grandfathering so the route cannot drift from it.
  assert.match(routeSource, /isUnverifiedLogin\(user\)/,
    'login route consults the shared unverified-login policy');
  assert.match(routeSource, /EMAIL_UNVERIFIED/,
    'unverified login returns a stable error code');
  // Registration used to call req.logIn unconditionally, which handed an
  // unverified account a session before the login gate could ever see it.
  // The same policy now guards the auto-login, and the response carries the
  // shape the login page renders as "check your email".
  assert.match(routeSource, /isUnverifiedLogin\(user\)\) \{\s*return res\.status\(201\)\.json\(\{\s*success: true,\s*needsVerification: true/,
    'registration does not auto-login an unverified account in production');
  assert.match(serviceSource, /user\.isEmailVerified = true/,
    'verifyEmail marks the account verified');
  assert.match(routeSource, /router\.get\('\/google', rateLimits\.oauth/);
  assert.match(routeSource, /router\.get\('\/google\/callback', rateLimits\.oauth/);
  assert.match(routeSource, /state: createOAuthState/);
  assert.match(routeSource, /consumeOAuthState\(req, req\.query/);
  assert.match(routeSource, /from '\.\/oauth-state\.mjs'/);
  assert.match(routeSource, /Authentication is temporarily unavailable/);

  console.log('auth.tests.js: all assertions passed');
})().catch((error) => {
  console.error('auth.tests.js FAILED:', error);
  process.exitCode = 1;
});
