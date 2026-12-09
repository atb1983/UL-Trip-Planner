'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const {
  SESSION_MAX_AGE_MS,
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  applyCspHeaders,
  getSessionClearCookieOptions,
  getSessionCookieOptions,
  isProduction,
} = require('./security-baseline');

function responseStub() {
  const headers = new Map();
  return {
    headers,
    setHeader(name, value) {
      headers.set(name, value);
    },
  };
}

const developmentCookie = getSessionCookieOptions({ NODE_ENV: 'development' });
assert.deepEqual(developmentCookie, {
  httpOnly: true,
  secure: false,
  sameSite: 'lax',
  maxAge: SESSION_MAX_AGE_MS,
});

const clearCookie = getSessionClearCookieOptions({ NODE_ENV: 'production' });
assert.deepEqual(clearCookie, {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
});

const productionCookie = getSessionCookieOptions({ NODE_ENV: 'production' });
assert.equal(productionCookie.httpOnly, true);
assert.equal(productionCookie.secure, true);
assert.equal(productionCookie.sameSite, 'lax');
assert.equal(productionCookie.maxAge, SESSION_MAX_AGE_MS);

const privateResponse = responseStub();
assert.equal(applyPrivateCacheHeaders(privateResponse), privateResponse);
assert.equal(privateResponse.headers.get('Cache-Control'), 'no-store, no-cache, must-revalidate, private');
assert.equal(privateResponse.headers.get('Pragma'), 'no-cache');
assert.equal(privateResponse.headers.get('Expires'), '0');
assert.equal(privateResponse.headers.get('Vary'), 'Cookie');

const developmentResponse = responseStub();
applySecurityHeaders(developmentResponse, { NODE_ENV: 'development' });
assert.equal(developmentResponse.headers.get('X-Content-Type-Options'), 'nosniff');
assert.equal(developmentResponse.headers.get('X-Frame-Options'), 'SAMEORIGIN');
assert.equal(developmentResponse.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
assert.equal(developmentResponse.headers.get('Permissions-Policy'), 'camera=(), microphone=(), geolocation=(self)');
assert.equal(developmentResponse.headers.has('Strict-Transport-Security'), false);

const productionResponse = responseStub();
applySecurityHeaders(productionResponse, { NODE_ENV: 'production' });
assert.equal(productionResponse.headers.get('Strict-Transport-Security'), 'max-age=31536000; includeSubDomains');

// ── The env parameter is the contract ────────────────────────────────────────
// This file declared every helper TWICE, and JavaScript lets the trailing
// declaration win. Those copies read `process.env` while accepting an `env`
// argument, so a caller that passed an explicit environment was overruled by
// whatever the process happened to be running as. `csrf.js` does exactly that
// (`secure: isProduction(env)`), so the regression reached a real security
// decision: ask for a production cookie in a test and get `secure: false`.
//
// These assertions therefore PIN THE PARAMETER, not just the value: they pass
// an env that is deliberately the OPPOSITE of `process.env` (this suite runs
// under NODE_ENV=test, so 'production' can only come from the argument).
assert.equal(isProduction({ NODE_ENV: 'production' }), true,
  'isProduction reads its ARGUMENT');
assert.equal(isProduction({ NODE_ENV: 'PRODUCTION' }), true,
  'and matches case-insensitively');
assert.equal(isProduction({ NODE_ENV: '  production  ' }), true,
  'and tolerates surrounding whitespace');
assert.equal(isProduction({ NODE_ENV: 'development' }), false);
assert.equal(isProduction({}), false,
  'an env with no NODE_ENV is not production');

assert.equal(getSessionCookieOptions({ NODE_ENV: 'production' }).secure, true,
  'getSessionCookieOptions honours the passed env, not process.env');
assert.equal(getSessionCookieOptions({ NODE_ENV: 'production' }).maxAge, SESSION_MAX_AGE_MS,
  'and the max-age is the exported constant rather than a second literal');
assert.equal(getSessionCookieOptions({ NODE_ENV: 'development' }).secure, false);
assert.equal(getSessionClearCookieOptions({ NODE_ENV: 'production' }).secure, true,
  'getSessionClearCookieOptions honours the passed env too');
assert.equal(getSessionClearCookieOptions({ NODE_ENV: 'development' }).secure, false);

const envProduction = responseStub();
applySecurityHeaders(envProduction, { NODE_ENV: 'production' });
assert.equal(envProduction.headers.get('Strict-Transport-Security'), 'max-age=31536000; includeSubDomains',
  'HSTS is emitted when the PASSED env is production');
assert.match(envProduction.headers.get('Content-Security-Policy'), /upgrade-insecure-requests/);

const envDevelopment = responseStub();
applySecurityHeaders(envDevelopment, { NODE_ENV: 'development' });
assert.equal(envDevelopment.headers.has('Strict-Transport-Security'), false,
  'and is absent when the PASSED env is development');
assert.equal(envDevelopment.headers.get('Content-Security-Policy').includes('upgrade-insecure-requests'), false,
  'upgrade-insecure-requests is production-only (it would break the local dev server)');

// ── The policy itself ────────────────────────────────────────────────────────
// Read per-environment off applyCspHeaders rather than parsing a response that
// went through applySecurityHeaders, so a change to one cannot quietly change
// the other.
function cspFor(nodeEnv, options) {
  const res = responseStub();
  applyCspHeaders(res, { NODE_ENV: nodeEnv }, options);
  return res.headers.get('Content-Security-Policy');
}

function directives(csp) {
  return String(csp).split(';').map((d) => d.trim()).filter(Boolean);
}

function directive(csp, name) {
  return directives(csp).find((d) => d.split(' ')[0] === name);
}

/** The source list of one directive, without its name. */
function sources(csp, name) {
  const line = directive(csp, name);
  return line === undefined ? undefined : line.split(' ').slice(1);
}

const prod = cspFor('production');
const dev = cspFor('development');

// The regression that broke the app. A nonce in a source list makes the
// browser IGNORE 'unsafe-inline' in that same list, and this app inlines 93
// script blocks that carry no nonce — so the nonce did not harden anything, it
// switched the inline allowance OFF and took the app's scripts with it.
assert.equal(prod.includes('nonce-'), false,
  'production CSP carries NO nonce: nothing stamps one, and a nonce disables '
    + "'unsafe-inline' in its own directive");
assert.equal(dev.includes('nonce-'), false, 'development CSP carries no nonce either');

for (const [label, csp] of [['production', prod], ['development', dev]]) {
  assert.match(directive(csp, 'script-src'), /'unsafe-inline'/,
    label + ": inline scripts run — the GAS include pipeline inlines them by architecture");
  assert.match(directive(csp, 'style-src'), /'unsafe-inline'/,
    label + ': inline styles run');
  assert.equal(sources(csp, 'style-src-attr').join(' '), "'unsafe-inline'",
    label + ': style ATTRIBUTES are stated explicitly rather than left to fall back');
  assert.equal(sources(csp, 'object-src').join(' '), "'none'", label + ': no plugins/objects');
  assert.equal(sources(csp, 'base-uri').join(' '), "'self'", label + ': base URI is pinned');
  assert.equal(sources(csp, 'form-action').join(' '), "'self'", label + ': forms post same-origin only');
  assert.equal(sources(csp, 'frame-ancestors').join(' '), "'none'", label + ': cannot be framed');
  assert.equal(sources(csp, 'default-src').join(' '), "'self'", label + ': default is same-origin');
  // `'self'` only would block the Turnstile challenge iframe, and the login
  // form then refuses every submit with nothing visible in the widget host.
  assert.equal(sources(csp, 'frame-src').join(' '),
    "'self' https://challenges.cloudflare.com",
    label + ': same-origin frames plus the Cloudflare Turnstile challenge iframe');
  assert.ok(sources(csp, 'script-src').includes('https://challenges.cloudflare.com'),
    label + ': the Turnstile api.js loader is allowed, or the widget never draws');
  assert.ok(sources(csp, 'connect-src').includes('https://challenges.cloudflare.com'),
    label + ': the widget can post its token back to Cloudflare');

  // Every source-list directive must carry 'self' WITH ITS QUOTES. A bare
  // `self` is not a host-source at all: the browser reads it as a hostname,
  // matches nothing, and the whole allowance silently evaporates. This one
  // shipped once already — the served header read `script-src self
  // 'unsafe-inline'`, so the app could not load a single same-origin script —
  // and no assertion here noticed until the header was read off a live server.
  for (const name of ['script-src', 'style-src', 'font-src', 'connect-src', 'img-src']) {
    assert.ok(sources(csp, name).includes("'self'"),
      label + ": " + name + " allows 'self' (quoted) — got " + JSON.stringify(sources(csp, name).slice(0, 2)));
    assert.equal(sources(csp, name).includes('self'), false,
      label + ': ' + name + ' has no UNQUOTED self, which matches no origin at all');
  }
}

// Production drops 'unsafe-eval': no eval( or new Function( exists in the
// browser sources, so nothing in the shipped app needs it.
assert.equal(directive(prod, 'script-src').includes("'unsafe-eval'"), false,
  "production does NOT ship 'unsafe-eval' (the Vite dev client needs it, the app does not)");
assert.equal(directive(dev, 'script-src').includes("'unsafe-eval'"), true,
  'development keeps it for the dev server');
assert.match(directive(dev, 'connect-src'), /http:\/\/localhost:\*/,
  'development may reach the loopback dev server');
// connect-src governs WebSockets too. Vite's HMR client opens ws://localhost:
// <hmr-port> and the header listed only http://, so every dev page logged a
// blocked HMR connection.
assert.match(directive(dev, 'connect-src'), /ws:\/\/127\.0\.0\.1:\*/,
  'development may open the Vite HMR WebSocket');
assert.equal(directive(prod, 'connect-src').includes('localhost'), false,
  'production does not');
assert.equal(directive(prod, 'connect-src').includes('ws://'), false,
  'production carries no ws:// origin, and no loopback one either');

// The obsolete directive is GONE, not merely unreferenced: browsers log
// "Ignoring block-all-mixed-content because mixed content display upgrading
// makes it obsolete" on every page when it is present, and
// `upgrade-insecure-requests` is the modern replacement.
assert.equal(prod.includes('block-all-mixed-content'), false,
  'production does not ship the obsolete block-all-mixed-content directive');
assert.match(prod, /upgrade-insecure-requests/,
  'production still upgrades insecure subresources to https');
assert.equal(dev.includes('block-all-mixed-content'), false,
  'development does not ship it either');

// Every host appears exactly once per directive. The list this replaced carried
// api.mapbox.com three times and two whole font-src lines, which is how an edit
// lands in one copy and silently does nothing.
for (const name of ['connect-src', 'font-src', 'script-src', 'style-src']) {
  const sources = directive(prod, name).split(' ').slice(1);
  const dupes = sources.filter((s, i) => sources.indexOf(s) !== i);
  assert.deepEqual(dupes, [], name + ' has no duplicated source: ' + JSON.stringify(dupes));
}

assert.deepEqual(
  directives(prod).filter((d) => d.split(' ')[0] === 'font-src'),
  [directive(prod, 'font-src')],
  'exactly ONE font-src line (the old policy emitted two, the second overriding the first)'
);

// ── The worker's photo policy ───────────────────────────────────────────────
// A gear item's picture comes from a retailer CDN the app cannot enumerate
// (`contents.mediadecathlon.com`, `cdn.barrabes.com`, `cdn.blazimg.com`, …), and
// the worker caches it by FETCHING it — a fetch governed by the /sw.js
// response's own connect-src, not by the page's `img-src https:`. With the page
// list alone every product photo was answered `504 Offline (photo not cached)`
// in 0 ms on a machine that was online (user report 2026-12-09).
const workerProd = cspFor('production', { workerPhotoFetch: true });
const workerDev = cspFor('development', { workerPhotoFetch: true });
assert.ok(sources(workerProd, 'connect-src').includes('https:'),
  'the /sw.js policy lets the worker fetch a photo from any https host'
    + ' — retailer CDNs cannot be enumerated');
assert.ok(sources(workerDev, 'connect-src').includes('https:'),
  'and the dev worker policy has it too, or photos break only in development');
assert.ok(!sources(prod, 'connect-src').includes('https:'),
  'the PAGE keeps its enumerated connect-src: the widening is the worker response only');
assert.ok(!sources(dev, 'connect-src').includes('https:'),
  'and development\u2019s page policy is unchanged');
const workerResponse = responseStub();
applySecurityHeaders(workerResponse, { NODE_ENV: 'production' }, { workerPhotoFetch: true });
assert.ok(workerResponse.headers.get('Content-Security-Policy').includes('https:'),
  'applySecurityHeaders forwards the option, so the /sw.js route sets the same policy');
assert.ok(workerResponse.headers.get('Content-Security-Policy')
  .includes("default-src 'self'"),
  '…and the rest of the baseline is untouched');

// ── The tile-host mirror ────────────────────────────────────────────────────
// `connect-src` is what lets the service worker FETCH a map tile.
// /sw.js is served with this policy, a service worker inherits the CSP of its
// own script response, and its tile fetches are cross-origin — so an omitted
// basemap host does not "degrade"; the worker's `fetch` throws before a socket
// is opened, its handler falls through to the cache miss, and every tile comes
// back as `504 Offline (tile not cached)` on a machine that is perfectly
// online, in 0 ms. That is exactly what the Esri satellite layer reported
// (user report: "we are getting … server.arcgisonline.com/… error"), and the
// list below is the half that has to stay in step with it.
//
// The comparison is against the CACHE allowlist (TILE_HOST_PATTERNS in
// js/offline-cache.mjs), which is the reviewed list of hosts the worker may
// cache: a host the worker is allowed to store but not to fetch is a tile that
// can never be cached, and a host it can fetch but not store is a tile that
// works online and dies offline. Same list, both directions.
function tileHostsFromWorkerPolicy() {
  const source = readFileSync(path.join(__dirname, '..', 'js', 'offline-cache.mjs'), 'utf8');
  const start = source.indexOf('var TILE_HOST_PATTERNS = [');
  assert.notEqual(start, -1, 'js/offline-cache.mjs still declares TILE_HOST_PATTERNS');
  const block = source.slice(start, source.indexOf('];', start));
  const literals = block.split('\n')
    .map((line) => line.trim().replace(/,$/, ''))
    .filter((line) => line.startsWith('/'))
    // `/(^|\.)host\.tld$/i` → `(^|\.)host\.tld$` (drop the closing slash
    // and any flags)…
    .map((line) => line.replace(/\/[a-z]*$/, '').replace(/^\//, ''));
  return literals.map((literal) => literal
    // …then `(^|\.)` is the host-or-subdomain anchor and `^` the
    // exact-match one; both are dropped so what remains is the bare host.
    .replace(/^\(\^\|\\\.\)/, '')
    .replace(/^\^/, '')
    .replace(/\$$/, '')
    .replace(/\\\./g, '.'))
    .filter(Boolean);
}

/** Does a CSP host-source (`https://a.b` or `https://*.a.b`) allow `host`? */
function cspSourceAllows(source, host) {
  const match = /^https:\/\/(.+)$/.exec(source);
  if (!match) return false;
  const allowed = match[1];
  if (allowed === host) return true;
  if (!allowed.startsWith('*.')) return false;
  const base = allowed.slice(2);
  return host === base || host.endsWith('.' + base);
}

const tileHosts = tileHostsFromWorkerPolicy();
assert.ok(tileHosts.length >= 4,
  'the tile allowlist was read out of the worker policy (got ' + JSON.stringify(tileHosts) + ')');

for (const [label, csp] of [['production', prod], ['development', dev]]) {
  const allowed = sources(csp, 'connect-src');
  for (const host of tileHosts) {
    assert.ok(allowed.some((source) => cspSourceAllows(source, host)),
      label + ': connect-src allows the tile host ' + host
        + ' — without it the service worker\'s tile fetch is refused and every'
        + ' tile is answered "504 Offline (tile not cached)" while online');
  }
}

console.log('security-baseline.tests.js: all assertions passed');
