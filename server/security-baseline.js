'use strict';

/**
 * server/security-baseline.js — the response security baseline.
 *
 * One owner for four things: the Content-Security-Policy, the transport/privacy
 * headers that sit beside it, the private-cache headers for user-specific
 * responses, and the session cookie shape.
 *
 * ── Why there is no nonce ────────────────────────────────────────────────────
 *
 * This file previously generated a CSP nonce per response and published it as
 * `res.locals.cspNonce` — and NOTHING ever stamped it onto an element. That is
 * worse than not having it, because of a CSP rule that is easy to miss:
 *
 *     If a source list contains a nonce or a hash, 'unsafe-inline' is IGNORED.
 *
 * So `script-src 'self' 'nonce-X' 'unsafe-eval'` with zero nonces in the
 * document does not fall back to 'unsafe-inline' — it blocks all inline script.
 * Measured on the served app: 93 inline `<script>` blocks in the built
 * `public/index.html`, zero carrying a `nonce` attribute, and the browser
 * refused to execute them ("blocked an inline script (script-src-elem)"), which
 * took the app's script half down with it. Styles broke the same way.
 *
 * Real nonces need the nonce threaded into every emitted `<script>`/`<style>`
 * tag by the template layer. That is a build/template change, deliberately out
 * of scope here. Until that exists, `'unsafe-inline'` is the honest directive
 * and it actually works.
 *
 * ── The 'unsafe-inline' exception (AGENTS.md §1.3 / §3.6) ───────────────────
 *
 * `'unsafe-inline'` on `script-src` and `style-src` is a DOCUMENTED, BOUNDED
 * exception, not an oversight:
 *
 *   • AGENTS.md §1.3: the GAS-style include pipeline INLINES `.html`/`.mjs`
 *     sources into the served document — `server/build-legacy-pipeline.js`
 *     resolves `<?!= include('...') ?>` at build time. Those blocks are inline by
 *     architecture, so a policy without `'unsafe-inline'` cannot serve this app
 *     without the nonce work described above.
 *   • AGENTS.md §1.3 is explicit that this is a legacy exception and that new
 *     code must NOT add inline blocks. `npm run audit:gas-style` gates growth.
 *   • AGENTS.md §3.6 still governs what may be IN those blocks: escape at the
 *     output boundary, prefer `textContent`/DOM construction over `innerHTML`,
 *     and never interpolate user data into an inline event handler. The CSP
 *     does not weaken that — it is the last line, not the first.
 *
 * What the policy DOES buy, and is worth having: `object-src 'none'`,
 * `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, an explicit
 * `connect-src` allow-list, and no `'unsafe-eval'` outside development.
 *
 * ── 'unsafe-eval' ───────────────────────────────────────────────────────────
 *
 * Development only, for the Vite dev server's HMR client. Production omits it:
 * no `eval(` or `new Function(` call exists anywhere in the browser sources
 * (`src/**`, `js/**`), so nothing in the shipped app needs it.
 *
 * ── X-Frame-Options vs frame-ancestors ──────────────────────────────────────
 *
 * Both are emitted. They disagree on purpose-free legacy reasons
 * (`SAMEORIGIN` here, `frame-ancestors 'none'` in the CSP), and a modern browser
 * honours the CSP and ignores the header — which is the stricter of the two. See
 * the note in docs/runbooks/production-deploy.md about the documented `DENY`.
 */

// ── Policy inputs ────────────────────────────────────────────────────────────
// Declared once and de-duplicated. The list this replaces carried the same
// hosts two and three times over (`api.mapbox.com` three times,
// `api.weather.gov` twice, and a whole duplicate `font-src` line), which makes a
// real edit easy to get wrong: adding a host to one copy and not the others
// looks done and changes nothing.

// ── Cloudflare Turnstile ────────────────────────────────────────────────────
// The human check on /login.html. It needs THREE allowances, not one, and
// omitting any of them is why the login page refused to submit with an empty
// gap where the widget should be (user report: "I don't see the captcha"):
//
//   • script-src — `turnstile/v0/api.js` is loaded cross-origin. Without it the
//     browser logs "blocked a script (script-src-elem) at
//     https://challenges.cloudflare.com/…" and draws nothing.
//   • frame-src  — the challenge itself is rendered by the VENDOR inside an
//     iframe that `api.js` creates; a bare `frame-src 'self'` blocks it just as
//     effectively, with no console line that mentions the login form.
//   • connect-src — the widget posts its token/telemetry from the browser.
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

// fetch/XHR/WebSocket. Every host the app calls out to; `telemetry` and
// `report-uri` are intentionally absent — this policy sends nothing to a
// third-party collector.
const CONNECT_HOSTS = [
  TURNSTILE_ORIGIN,
  'https://api.mapbox.com',
  'https://api.open-meteo.com',
  'https://api.openstreetmap.org',
  'https://api.heigit.org',
  'https://api.openweathermap.org',
  // Overpass: the map's water-point import asks these directly (the ladder in
  // `src/panels/MapPanel.mjs`), so every mirror has to be reachable — a missing
  // host is not a warning, it is a "busy" answer the user never sent. The
  // canonical instance answers 502 "at capacity" on its own queue, which is
  // exactly why the fallbacks exist.
  'https://overpass-api.de',
  'https://lz4.overpass-api.de',
  'https://overpass.kumi.systems',
  'https://api.resend.com',
  'https://api.unsplash.com',
  'https://api.weather.gov',
  'https://api.weatherapi.com',
  'https://earthquake.usgs.gov',
  'https://maps.googleapis.com',
  'https://nominatim.openstreetmap.org',
  // OSRM: the join line's keyless router fallback (the FOSSGIS instances behind
  // openstreetmap.org's own router). Asked only when the ways the app already
  // downloaded cannot route a leg — the normal case while the Overpass mirrors
  // answer 502 — so it is the hole-filler, not a second routing path.
  'https://routing.openstreetmap.de',
  'https://www.google.com',
  'https://www.gstatic.com',
  'https://www.openstreetmap.org',
  // ── Raster basemaps ──
  // These are here for the SERVICE WORKER as much as for the page. /sw.js is
  // served WITH this policy, and a service worker inherits the CSP of its own
  // script response — so `connect-src` governs the widget's tile fetch, not the
  // page's `img-src`. Missing hosts produced no warning at all: the worker's
  // `fetch` threw, its handler fell through to a cache miss, and every tile
  // came back as "504 Offline (tile not cached)" on a machine that was online
  // (user report).
  //
  // `{s}` basemaps expand to a/b/c.tile…, hence the leading wildcard. Keep this
  // list in step with TILE_HOST_PATTERNS in js/offline-cache.mjs, which is what
  // the worker is allowed to CACHE — this is what it is allowed to FETCH.
  //
  // AND BUMP CACHE_VERSION (js/offline-cache.mjs) WHEN YOU EDIT THIS LIST. A
  // response header is re-read on every navigation, but an INSTALLED worker
  // keeps the policy of the /sw.js response it installed with — and the browser
  // only installs a new script when its bytes change. So a host added here fixes
  // the page and leaves every existing worker unable to fetch that host: its
  // tile request throws before a socket opens and the map reports
  // `504 Offline (tile not cached)` in 0 ms for a URL that answers 200. sw.js
  // imports CACHE_VERSION, so bumping it is what changes the bytes.
  'https://*.tile.openstreetmap.org',
  'https://*.tile.opentopomap.org',
  'https://*.tile-cyclosm.openstreetmap.fr',
  'https://server.arcgisonline.com',
  // The reference overlays (place labels, roads) are served from services.*,
  // the basemap imagery from server.* — the worker warm path fetches both.
  'https://services.arcgisonline.com',
  // Waymarked Trails raster overlays (Hiking / Cycling / MTB routes).
  'https://tile.waymarkedtrails.org',
  'https://openmeteo.s3.amazonaws.com',
  'https://*.tilecache.rainviewer.com',
  // Wikipedia thumbnails: WikiService fetches them client-side to inline as
  // data URLs for offline/cache reuse (connect-src; <img> is covered by
  // img-src https:). Thumbnails are served from upload/thumb wikimedia hosts.
  'https://*.wikimedia.org',
];

// Scripts loaded cross-origin. Google's script hosts, Mapbox's API and the
// Turnstile widget loader are the only ones; everything else the app serves is
// same-origin.
const SCRIPT_HOSTS = [
  TURNSTILE_ORIGIN,
  'https://api.mapbox.com',
  'https://apis.google.com',
  'https://maps.googleapis.com',
  'https://www.google.com',
  'https://www.gstatic.com',
];

// Stylesheets: Google Fonts' CSS endpoint.
const STYLE_HOSTS = ['https://fonts.googleapis.com'];

// Font files. `fonts.googleapis.com` is a CSS endpoint, not a file host, so it
// is not strictly needed here — it is kept because the previous policy allowed
// it and dropping it is a behaviour change, not a cleanup.
const FONT_HOSTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Check if running in production environment.
 * @param {Object} env - Environment variables
 * @returns {boolean}
 */
function isProduction(env = process.env) {
  return String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
}

/**
 * The directive list for one environment.
 *
 * Split out from the setter so the POLICY is testable on its own: a test can
 * read the directives for a given `env` without stubbing a response object, and
 * so that prod and dev cannot drift by being written in two places.
 *
 * @param {boolean} production
 * @param {Object} [options] - `workerPhotoFetch`: the WORKER-scoped variant (see /sw.js)
 * @returns {string[]}
 */
function buildCspDirectives(production, options) {
  const connect = ["'self'"].concat(CONNECT_HOSTS);
  // ── The worker's photo cache needs `https:` ──
  // A gear item's picture can live on ANY retailer CDN (`contents.mediadecathlon.com`,
  // `cdn.barrabes.com`, `cdn.blazimg.com`, …), and the worker caches a photo by
  // fetching it itself: that fetch is governed by THIS worker's `connect-src`,
  // not by the page's `img-src https:`. With the page list alone every product
  // photo was answered `504 Offline (photo not cached)` in 0 ms on a machine that
  // was online — the exact shape of the tile-host bug above, and the
  // `photoCachingUsable` fallback only stopped the bleeding after the first
  // batch had already failed (user report 2026-12-09). Retailer hosts cannot be
  // enumerated — the URL is the user's — so the worker is allowed to fetch an
  // https image. This is scoped to the /sw.js response (`workerPhotoFetch`);
  // the page's own policy is unchanged.
  if (options && options.workerPhotoFetch) connect.push('https:');
  const script = ["'self'", "'unsafe-inline'"].concat(SCRIPT_HOSTS);
  const style = ["'self'", "'unsafe-inline'"].concat(STYLE_HOSTS);
  const font = ["'self'", 'data:'].concat(FONT_HOSTS);

  if (!production) {
    // The dev server serves the app from the loopback interface and Vite's HMR
    // client evaluates code, so development alone needs 'unsafe-eval' and the
    // localhost origins. Neither belongs in a production header.
    // BOTH http:// and ws://: Vite's HMR client opens a WebSocket, and
    // `connect-src` governs WebSocket too. Listing only `http://` left the
    // socket refused ("blocked the loading of a resource (connect-src) at
    // ws://127.0.0.1:…"), so every dev edit logged a failed HMR connection
    // while the page itself looked fine.
    connect.push('http://localhost:*', 'http://127.0.0.1:*', 'ws://localhost:*', 'ws://127.0.0.1:*');
    script.push('ws://localhost:*', 'ws://127.0.0.1:*', "'unsafe-eval'");
    return [
      "default-src 'self'",
      'script-src ' + script.join(' '),
      'style-src ' + style.join(' '),
      // Explicit, because `style-src` carries 'unsafe-inline' today and a reader
      // should not have to know that style ATTRIBUTES fall back to it. The app
      // sets widths/heights through `style="..."` in many places.
      "style-src-attr 'unsafe-inline'",
      'font-src ' + font.join(' '),
      "img-src 'self' data: https: blob:",
      'connect-src ' + connect.join(' '),
      // The one third-party frame the app allows: the Turnstile challenge.
      "frame-src 'self' " + TURNSTILE_ORIGIN,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ];
  }

  return [
    "default-src 'self'",
    'script-src ' + script.join(' '),
    'style-src ' + style.join(' '),
    "style-src-attr 'unsafe-inline'",
    'font-src ' + font.join(' '),
    "img-src 'self' data: https: blob:",
    'connect-src ' + connect.join(' '),
    // Every frame this app CREATES is a same-origin `srcdoc`/`about:blank`
    // document (shared-modal, the journal and export print views). The one
    // third party is the Turnstile challenge iframe on the login page, which
    // `api.js` injects — without it the human check cannot render.
    "frame-src 'self' " + TURNSTILE_ORIGIN,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // The strictest framing answer available, and it outranks the
    // `X-Frame-Options: SAMEORIGIN` header set below.
    "frame-ancestors 'none'",
    // `block-all-mixed-content` is deliberately absent: browsers now report it
    // as obsolete (mixed content display upgrading replaced it), and shipping a
    // directive the browser reads and warns about on every page is noise. The
    // directive below is the modern half and does the upgrading.
    //
    // Production is served over HTTPS; this is what upgrades any http:// asset
    // a stale cached document still references. It is absent in development
    // because upgrading localhost to https breaks the dev server.
    'upgrade-insecure-requests',
  ];
}

/**
 * Apply the Content-Security-Policy header for one environment.
 * @param {Object} res - Express response object
 * @param {Object} env - Environment variables
 * @param {Object} [options] - `workerPhotoFetch`: the /sw.js variant (see buildCspDirectives)
 * @returns {Object} The response, with the header set
 */
function applyCspHeaders(res, env = process.env, options) {
  const csp = buildCspDirectives(isProduction(env), options).join('; ');
  return res.setHeader('Content-Security-Policy', csp);
}

/**
 * The session cookie options for one environment.
 *
 * @param {Object} env - Environment variables
 * @returns {{httpOnly: boolean, secure: boolean, sameSite: string, maxAge: number}}
 */
function getSessionCookieOptions(env = process.env) {
  const production = isProduction(env);
  return {
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_MS,
  };
}

/**
 * The options for CLEARING the session cookie. `secure` must match the cookie
 * it deletes or the browser keeps the original alongside it.
 *
 * @param {Object} env - Environment variables
 * @returns {{httpOnly: boolean, secure: boolean, sameSite: string, path: string}}
 */
function getSessionClearCookieOptions(env = process.env) {
  return {
    httpOnly: true,
    secure: isProduction(env),
    sameSite: 'lax',
    path: '/',
  };
}

/**
 * Headers for a response that must not be cached by a shared or browser cache.
 * @param {Object} res - Express response object
 * @returns {Object} The response, with the headers set
 */
function applyPrivateCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Vary', 'Cookie');
  return res;
}

/**
 * Apply the full response security baseline.
 *
 * Every branch reads the `env` ARGUMENT. The previous copy of this file
 * declared each helper twice and let the trailing declaration win, and those
 * copies read `process.env` instead of `env` — so a caller that passed an
 * explicit environment (as `csrf.js` does) was silently overruled by the real
 * process environment.
 *
 * @param {Object} res - Express response object
 * @param {Object} env - Environment variables
 * @param {Object} [options] - passed through to applyCspHeaders
 * @returns {Object} The response, with the headers set
 */
function applySecurityHeaders(res, env = process.env, options) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');

  if (isProduction(env)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  applyCspHeaders(res, env, options);

  return res;
}

module.exports = {
  SESSION_MAX_AGE_MS,
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  applyCspHeaders,
  getSessionClearCookieOptions,
  getSessionCookieOptions,
  isProduction,
};