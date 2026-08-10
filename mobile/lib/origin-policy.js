'use strict';

/**
 * Pure navigation / deep-link policy for the mobile shell.
 *
 * No Capacitor imports — unit-testable with plain Node
 * (tests/origin-policy.tests.js), mirroring desktop/lib/url-policy.js.
 *
 * classify() returns one of:
 *   { decision: 'internal', reason } — safe to load/navigate in the webview
 *   { decision: 'external', reason } — safe to hand to the OS (http/https)
 *   { decision: 'block',    reason } — refuse (unsupported scheme, …)
 *
 * isAllowedDeepLink() validates Universal/App Link targets BEFORE they are
 * handed to the web application. The mobile plan (docs/mobile-app-plan.md
 * §5) requires deep links to be allowlisted, real routes — receiving a
 * link is never proof of ownership; server authorization still applies.
 */

const { apiOrigin, allowedOrigins, isDevelopment } = require('../config');

function originOf(url) {
  return url.origin;
}

function isLoopback(url) {
  const host = url.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

/**
 * Classify a candidate webview-navigation target.
 * @param {string} urlString - candidate URL
 * @param {Object} [opts] - overrides for testability:
 *   { appOrigin, allowedOrigins, development }
 */
function classify(urlString, opts) {
  const cfg = opts || {};
  const origin = cfg.appOrigin || apiOrigin();
  const allowed = cfg.allowedOrigins || allowedOrigins();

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

  // Explicit allowlist (auth provider redirects, etc.).
  if (allowed.some((o) => originOf(parsed) === originOf(new URL(o)))) {
    return { decision: 'internal', reason: 'allowed-origin' };
  }

  // Development-only loopback (local dev backend).
  const development = typeof cfg.development === 'boolean' ? cfg.development : isDevelopment();
  if (development && isLoopback(parsed)) {
    return { decision: 'internal', reason: 'dev-loopback' };
  }

  // Everything else that is http(s) is an external link for the OS browser.
  return { decision: 'external', reason: 'external-http' };
}

/**
 * Normalize a deep-link path for allowlist comparison.
 * Returns null when the input is not a plain absolute path (rejects
 * backslashes, '..' traversal, '//', and scheme-like prefixes).
 * @param {string} raw
 * @returns {string | null} — normalized path starting with '/'
 */
function normalizePath(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const p = raw.charAt(0) === '/' ? raw : '/' + raw;
  if (p.indexOf('\\') !== -1 || p.indexOf('//') !== -1 || p.indexOf(':') !== -1) return null;
  const segments = p.split('/').filter(Boolean);
  if (segments.indexOf('..') !== -1 || segments.indexOf('.') !== -1) return null;
  return p;
}

/** Default allowlist: the app root only. Real routes must be added as
 * separate web features before registering them as mobile links. */
const DEFAULT_DEEP_LINKS = ['/'];

/**
 * Decide whether a candidate deep-link path is allowlisted.
 * @param {string} rawPath - the path extracted from a Universal/App Link
 * @param {Object} [opts] - { deepLinks: string[] } override for tests
 * @returns {boolean}
 */
function isAllowedDeepLink(rawPath, opts) {
  const links = (opts && Array.isArray(opts.deepLinks)) ? opts.deepLinks : DEFAULT_DEEP_LINKS;
  const path = normalizePath(rawPath);
  if (!path) return false;
  return links.some((p) => {
    const prefix = p.charAt(0) === '/' ? p : '/' + p;
    if (path === prefix) return true;
    // Prefix match on a path-segment boundary ('/trip' matches '/trip/123').
    const boundary = prefix.length === 1 ? 1 : prefix.length;
    return path.length > boundary && path.indexOf(prefix) === 0 && path.charAt(boundary) === '/';
  });
}

module.exports = {
  classify,
  originOf,
  isLoopback,
  normalizePath,
  isAllowedDeepLink,
  DEFAULT_DEEP_LINKS,
};
