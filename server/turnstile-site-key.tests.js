'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  DEMO_TURNSTILE_SITE_KEY,
  TEST_TURNSTILE_SECRET_KEY,
  applyTurnstileSiteKey,
  resolveTurnstileSiteKey,
  resolveTurnstileRequired,
  turnstileConfigWarning,
} = require('./turnstile-site-key');

// Login.html ships the token, not the demo key.
const loginHtml = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'auth', 'Login.html'),
  'utf8'
);
assert.equal(
  (loginHtml.match(/data-sitekey="__TURNSTILE_SITE_KEY__"/g) || []).length,
  2,
  'both cf-turnstile widgets carry the serve-time site-key token'
);
assert.ok(
  !loginHtml.includes(`data-sitekey="${DEMO_TURNSTILE_SITE_KEY}"`),
  'Login.html must not hardcode the Cloudflare demo site key'
);

// Configured site key wins in every mode.
assert.equal(
  resolveTurnstileSiteKey({ NODE_ENV: 'production', TURNSTILE_SITE_KEY: '  real-site-key  ' }),
  'real-site-key',
  'configured site key is trimmed and used'
);

// Unset outside production falls back to the demo key (local UX only).
assert.equal(
  resolveTurnstileSiteKey({ NODE_ENV: 'development' }),
  DEMO_TURNSTILE_SITE_KEY,
  'development without a site key falls back to the Cloudflare demo key'
);

// Unset in production falls back to empty — env-contract fails closed first.
assert.equal(
  resolveTurnstileSiteKey({ NODE_ENV: 'production' }),
  '',
  'production without a site key resolves to empty (never the demo key)'
);

// HTML substitution + attribute escaping.
assert.equal(
  applyTurnstileSiteKey('a __TURNSTILE_SITE_KEY__ b', { TURNSTILE_SITE_KEY: 'site-key-1' }),
  'a site-key-1 b',
  'token is replaced with the configured site key'
);
assert.equal(
  applyTurnstileSiteKey('k="__TURNSTILE_SITE_KEY__"', { TURNSTILE_SITE_KEY: 'x"><script>' }),
  'k="x&quot;&gt;&lt;script&gt;"',
  'site key is escaped for a double-quoted HTML attribute'
);
assert.equal(
  applyTurnstileSiteKey('__TURNSTILE_SITE_KEY__/__TURNSTILE_SITE_KEY__', { TURNSTILE_SITE_KEY: 'k' }),
  'k/k',
  'every token occurrence is replaced'
);
assert.equal(
  applyTurnstileSiteKey('k="__TURNSTILE_SITE_KEY__"', { NODE_ENV: 'production' }),
  'k=""',
  'production serve with no env site key emits an empty attribute (contract already failed boot)'
);

// ── Is the check enforced? ONE rule, read by the page and the server ──────
// The login form refuses to submit without a token, so it must ask the same
// question `verifyTurnstileToken` answers — otherwise a dev box with no
// Cloudflare keys shows no widget and refuses every sign-in with "please
// complete the human verification check" (the reported bug).
assert.equal(
  resolveTurnstileRequired({ NODE_ENV: 'development' }),
  false,
  'development without a secret: the server skips verification, so the page must not demand a token'
);
assert.equal(
  resolveTurnstileRequired({ NODE_ENV: 'development', TURNSTILE_SECRET_KEY: '  s3cret  ' }),
  true,
  'a configured secret means the server verifies, so the page requires the check'
);
assert.equal(
  resolveTurnstileRequired({ NODE_ENV: 'production' }),
  false,
  'production without a secret is a boot failure (env-contract), not an open door'
);

// The page carries the flag, and it is substituted alongside the site key.
assert.equal(
  (loginHtml.match(/__TURNSTILE_REQUIRED__/g) || []).length,
  1,
  'Login.html ships exactly one serve-time required-flag token'
);
assert.equal(
  applyTurnstileSiteKey('r=__TURNSTILE_REQUIRED__', { NODE_ENV: 'development' }),
  'r=0',
  'no secret: the page is told the check is off'
);
assert.equal(
  applyTurnstileSiteKey('r=__TURNSTILE_REQUIRED__', { TURNSTILE_SECRET_KEY: 's' }),
  'r=1',
  'a secret: the page is told the check is on'
);
// The client reads the flag and gates both submits on it.
assert.ok(
  /function captchaRequired\(\)/.test(loginHtml)
  && (loginHtml.match(/captchaRequired\(\) && !captchaToken/g) || []).length === 2,
  'both submit handlers require a token ONLY when the server does'
);
assert.ok(
  /applyCaptchaAvailability\(\);/.test(loginHtml),
  'the page hides the widget host and states the check is off when it is not enforced'
);

// ── The half-configured pair ────────────────────────────────────────────────
// A SECRET without a SITE KEY demands a token the page can only mint with the
// demo site key, and a demo token is accepted ONLY by the test secret. The
// server therefore rejects a correct password with "captcha verification
// failed" and nothing in the response names the cause — so boot says it.
const halfConfigured = turnstileConfigWarning({ NODE_ENV: 'development', TURNSTILE_SECRET_KEY: 'real-secret' });
assert.equal(typeof halfConfigured, 'string',
  'a secret with no site key is reported: that pair can never verify a sign-in');
assert.match(halfConfigured, /TURNSTILE_SITE_KEY/, 'the message names the missing variable');
assert.equal(
  turnstileConfigWarning({ NODE_ENV: 'development', TURNSTILE_SECRET_KEY: 'real-secret', TURNSTILE_SITE_KEY: 'real-site-key' }),
  null,
  'a complete pair says nothing'
);
assert.equal(
  turnstileConfigWarning({ NODE_ENV: 'development', TURNSTILE_SITE_KEY: 'real-site-key' }),
  null,
  'a site key alone is fine: the check is simply off, and the server skips it'
);
assert.equal(
  turnstileConfigWarning({ NODE_ENV: 'development', TURNSTILE_SECRET_KEY: TEST_TURNSTILE_SECRET_KEY }),
  null,
  'the Cloudflare TEST secret verifies demo-key tokens, so it is not a trap'
);
assert.equal(
  turnstileConfigWarning({ NODE_ENV: 'production', TURNSTILE_SECRET_KEY: 'real-secret' }),
  null,
  'production never gets here — env-contract fails the boot on either missing value'
);

console.log('turnstile-site-key.tests.js: all assertions passed');
