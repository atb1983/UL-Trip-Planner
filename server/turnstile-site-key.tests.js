'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  DEMO_TURNSTILE_SITE_KEY,
  applyTurnstileSiteKey,
  resolveTurnstileSiteKey,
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

console.log('turnstile-site-key.tests.js: all assertions passed');
