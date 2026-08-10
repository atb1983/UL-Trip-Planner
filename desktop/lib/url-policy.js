'use strict';

/**
 * Pure navigation/URL policy for the desktop shell.
 *
 * No Electron imports — unit-testable with plain Node (tests/url-policy.tests.js).
 *
 * classify() returns one of:
 *   { decision: 'internal', reason } — safe to navigate in-window
 *   { decision: 'external', reason } — safe to hand to the OS browser (http/https)
 *   { decision: 'block',    reason } — refuse (unsupported scheme, unparsable, …)
 */

const { appOrigin, authOrigins, isDevelopment } = require('../config');

function originOf(url) {
  // Normalized origin (drops default ports, lowercases host) — must stay
  // consistent with the comparison used in lib/permissions.js.
  return url.origin;
}

function isLoopback(url) {
  const host = url.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * Classify a candidate navigation/external-link target.
 *
 * @param {string} urlString - candidate URL
 * @param {Object} [opts] - overrides for testability:
 *   { appOrigin, authOrigins, development }
 */
function classify(urlString, opts) {
  const cfg = opts || {};
  const origin = cfg.appOrigin || appOrigin();
  const auth = cfg.authOrigins || authOrigins();
  const development = typeof cfg.development === 'boolean'
    ? cfg.development
    : isDevelopment();

  let parsed;
  try {
    parsed = new URL(urlString);
  } catch (_) {
    return { decision: 'block', reason: 'unparsable' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { decision: 'block', reason: 'unsupported-scheme' };
  }

  // Approved application origin (exact protocol + host — never a subdomain).
  if (originOf(parsed) === originOf(new URL(origin))) {
    return { decision: 'internal', reason: 'app-origin' };
  }

  // Authentication provider redirects (Google sign-in flow).
  if (auth.some((o) => originOf(parsed) === originOf(new URL(o)))) {
    return { decision: 'internal', reason: 'auth-provider' };
  }

  // Development-only loopback OAuth callbacks (e.g. local dev server).
  if (development && isLoopback(parsed)) {
    return { decision: 'internal', reason: 'dev-loopback' };
  }

  // Everything else that is http(s) is an external link for the OS browser.
  return { decision: 'external', reason: 'external-http' };
}

module.exports = { classify, originOf, isLoopback };
