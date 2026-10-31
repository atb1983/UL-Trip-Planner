'use strict';

/**
 * Resolve + apply the public Cloudflare Turnstile site key to auth HTML.
 *
 * Login.html ships the token __TURNSTILE_SITE_KEY__ in both .cf-turnstile
 * widgets. At serve time we substitute TURNSTILE_SITE_KEY from the
 * environment. Outside production a missing value falls back to Cloudflare's
 * published demo key so local UX still renders; production never gets that
 * fallback — env-contract fails closed on a missing or demo site key, because
 * the demo key paints "For testing only. If seen, report to site owner" on
 * the login form.
 *
 * Site keys are public (they ship in the page). Escape for a double-quoted
 * HTML attribute so a malformed env value cannot break out of data-sitekey.
 */

const DEMO_TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
// Cloudflare's published TEST secret. It is the only secret that accepts a
// token minted by the demo site key, which is why a demo-key page can still
// sign in when the secret is this value and never otherwise.
const TEST_TURNSTILE_SECRET_KEY = '1x0000000000000000000000000000000AA';

function escapeHtmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveTurnstileSiteKey(env = process.env) {
  const configured = typeof env.TURNSTILE_SITE_KEY === 'string' ? env.TURNSTILE_SITE_KEY.trim() : '';
  if (configured) return configured;
  const production = String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
  return production ? '' : DEMO_TURNSTILE_SITE_KEY;
}

/**
 * Will the SERVER actually verify a Turnstile token in this environment?
 *
 * `verifyTurnstileToken` skips verification when TURNSTILE_SECRET_KEY is
 * absent (development only — production fails closed at startup). The login
 * page needs the SAME answer, because it refuses to submit without a token:
 * with no secret the server would accept an empty token while the client
 * demanded one, so a dev box with no Cloudflare keys showed no widget and
 * refused every sign-in with "please complete the human verification check"
 * (user report). One rule, read by both sides.
 */
function resolveTurnstileRequired(env = process.env) {
  const secret = typeof env.TURNSTILE_SECRET_KEY === 'string' ? env.TURNSTILE_SECRET_KEY.trim() : '';
  return !!secret;
}

/**
 * The one Turnstile misconfiguration that guarantees a login failure, detected
 * so it can be said out loud at boot instead of being discovered by a user.
 *
 * A SECRET without a SITE KEY is the bad half-configured pair:
 *   • the server sees `TURNSTILE_SECRET_KEY` and therefore DEMANDS a token
 *     (`resolveTurnstileRequired` → true, page refuses to submit without one),
 *   • the page has no site key, so `resolveTurnstileSiteKey` hands it
 *     Cloudflare's DEMO key,
 *   • a demo token is only accepted by Cloudflare's TEST secret — so
 *     siteverify answers `success: false` and the form reports "captcha
 *     verification failed" on a correctly typed password. Nothing in the
 *     response names the cause, which is what makes this expensive to debug.
 *
 * Production never reaches here: `server/env-contract.js` fails the boot when
 * either value is missing, so this speaks only to local runs.
 *
 * @param {Object} env - Environment variables
 * @returns {string|null} A message to log, or null when the pair is sane
 */
function turnstileConfigWarning(env = process.env) {
  const production = String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
  if (production) return null;
  const secret = typeof env.TURNSTILE_SECRET_KEY === 'string' ? env.TURNSTILE_SECRET_KEY.trim() : '';
  const siteKey = typeof env.TURNSTILE_SITE_KEY === 'string' ? env.TURNSTILE_SITE_KEY.trim() : '';
  if (!secret || siteKey || secret === TEST_TURNSTILE_SECRET_KEY) return null;
  return 'TURNSTILE_SECRET_KEY is set but TURNSTILE_SITE_KEY is not, so the login form falls back to '
    + 'Cloudflare\'s demo site key — and a demo token is ONLY verifiable by the test secret. Every '
    + 'sign-in will fail as "captcha verification failed". Set TURNSTILE_SITE_KEY (public, from the '
    + 'same Cloudflare widget as the secret) or unset TURNSTILE_SECRET_KEY to skip the check locally.';
}

function applyTurnstileSiteKey(html, env = process.env) {
  const key = resolveTurnstileSiteKey(env);
  const required = resolveTurnstileRequired(env) ? '1' : '0';
  return String(html)
    .split('__TURNSTILE_SITE_KEY__').join(escapeHtmlAttr(key))
    // The page's own gate reads this flag: '0' means the server will not check a
    // token, so the form must not require one.
    .split('__TURNSTILE_REQUIRED__').join(required);
}

module.exports = {
  DEMO_TURNSTILE_SITE_KEY,
  TEST_TURNSTILE_SECRET_KEY,
  applyTurnstileSiteKey,
  resolveTurnstileSiteKey,
  resolveTurnstileRequired,
  turnstileConfigWarning,
};
