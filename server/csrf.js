'use strict';

const crypto = require('crypto');
const { isProduction } = require('./security-baseline');

/**
 * server/csrf.js — PR-R0.4 CSRF and origin protection.
 *
 * Strategy (documented contract):
 *
 * 1. Session-bound synchronizer token. Every browser surface first calls
 *    GET /api/auth/csrf, which generates (once) a random token stored on
 *    the session and returns it. The token is also mirrored into a
 *    non-HttpOnly `td_csrf_token` cookie so fetch() callers can echo it as
 *    the `X-CSRF-Token` header AND so sendBeacon telemetry (which cannot
 *    set custom headers) presents the cookie automatically.
 * 2. Same-origin Origin/Referer validation as the primary defense for
 *    modern browsers. The session cookie is SameSite=Lax, so cross-site
 *    requests already do not carry it; the Origin check is defense in
 *    depth against subdomain/old-browser vectors and mirrors the
 *    OWASP-recommended pattern.
 * 3. Token path for clients that send neither Origin nor Referer
 *    (non-browser API clients, curl, server-to-server): the
 *    `X-CSRF-Token` header (or the mirrored cookie) must match the
 *    session token using a timing-safe comparison. Such clients must
 *    obtain a token by calling GET /api/auth/csrf with their session
 *    cookie first.
 *
 * All state-changing browser mutations fail closed with a stable 403 code
 * when the origin is foreign or the token is missing/invalid. GET, HEAD,
 * and OPTIONS are read-only and pass through. Login initiation and the
 * Google OAuth callback remain GET flows and are intentionally excluded
 * (safe methods), matching the documented legacy exception policy in
 * AGENTS.md §3.3. Pre-auth POST mutations (/api/auth/login, /register,
 * password flows) are NOT exempt: browsers pass the same-origin check and
 * non-browser pre-auth clients obtain a token via GET /api/auth/csrf —
 * see server/bootstrap/middleware.mjs for the mount contract.
 */

const CSRF_COOKIE_NAME = 'td_csrf_token';
const CSRF_HEADER_NAME = 'x-csrf-token';
const CSRF_TOKEN_LENGTH = 32; // bytes
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function timingSafeEqualString(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function parseCookieHeader(header, name) {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch (_) {
      return undefined;
    }
  }
  return undefined;
}

function sameOrigin(candidate, expected) {
  try {
    const a = new URL(candidate);
    const b = new URL(expected);
    if (a.protocol !== b.protocol) return false;
    // Normalize localhost/127.0.0.1 equivalence in development — both
    // are commonly used to access the same local server.
    if (_isLocalhost(a.hostname) && _isLocalhost(b.hostname)) {
      return a.port === b.port;
    }
    return a.host === b.host;
  } catch (_) {
    return false;
  }
}

function _isLocalhost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

/**
 * Compute the expected application origin for a request. APP_BASE_URL is
 * authoritative when configured (production); otherwise derive it from the
 * request so local development and test hosts resolve naturally.
 */
function getExpectedOrigin(req, env = process.env) {
  if (env && env.APP_BASE_URL) {
    try {
      return new URL(env.APP_BASE_URL).origin;
    } catch (_) {
      // Fall through to the request-derived origin below.
    }
  }
  // req.protocol is proxy-aware via Express's `trust proxy` setting;
  // reading the raw X-Forwarded-Proto header directly would bypass that
  // normalization, so prefer req.protocol.
  const protocol = req.protocol || 'http';
  const host = (req.get && req.get('host')) || (req.headers && req.headers.host) || 'localhost';
  return `${protocol}://${host}`;
}

/**
 * Return the existing session-bound token, generating one when absent.
 * Mutates req.session when a token is created (which persists it via the
 * session store).
 */
function getOrCreateCsrfToken(req, randomBytes = crypto.randomBytes) {
  if (req.session && typeof req.session.csrfToken === 'string'
    && req.session.csrfToken.length >= CSRF_TOKEN_LENGTH) {
    return req.session.csrfToken;
  }
  const token = randomBytes(CSRF_TOKEN_LENGTH).toString('hex');
  if (req.session) {
    req.session.csrfToken = token;
  }
  return token;
}

/**
 * Express handler for GET /api/auth/csrf.
 * Returns { token } and mirrors the token into a non-HttpOnly cookie so
 * both fetch() callers and sendBeacon can present it.
 */
function createCsrfTokenHandler(env = process.env) {
  return function csrfTokenHandler(req, res) {
    const token = getOrCreateCsrfToken(req);
    res.cookie(CSRF_COOKIE_NAME, token, {
      httpOnly: false,
      secure: isProduction(env),
      sameSite: 'lax',
      path: '/',
    });
    return res.json({ token });
  };
}

/**
 * Middleware factory enforcing CSRF/origin protection for state-changing
 * requests. Mount it on the API router AFTER the session middleware.
 *
 * @param {Object} [options]
 * @param {Object} [options.env] Process env override (tests).
 * @param {Function} [options.skip] (req, res) => boolean; bypass entirely.
 * @param {Function} [options.log] Override the default structured logger
 *   (entry) => void. Tests pass a no-op to keep output clean.
 */
function createCsrfProtection(options = {}) {
  const env = options.env || process.env;
  const log = (entry) => {
    if (typeof options.log === 'function') options.log(entry);
    else console.warn('[SECURITY] ' + JSON.stringify(entry));
  };

  return function csrfProtection(req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next();
    if (typeof options.skip === 'function' && options.skip(req, res)) return next();

    const expectedOrigin = getExpectedOrigin(req, env);

    // Primary browser defense: Origin header must be same-origin.
    const origin = req.headers && req.headers.origin;
    if (origin) {
      if (sameOrigin(origin, expectedOrigin)) return next();
      log({
        event: 'csrf_origin_mismatch',
        requestId: req.requestId || null,
        method: req.method,
        path: req.path,
        ts: new Date().toISOString(),
      });
      return res.status(403).json({
        error: 'Cross-origin request rejected.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
    }

    // Older-browser fallback: validate the Referer origin instead.
    const referer = req.headers && req.headers.referer;
    if (referer) {
      if (sameOrigin(referer, expectedOrigin)) return next();
      log({
        event: 'csrf_referer_mismatch',
        requestId: req.requestId || null,
        method: req.method,
        path: req.path,
        ts: new Date().toISOString(),
      });
      return res.status(403).json({
        error: 'Cross-origin request rejected.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
    }

    // Non-browser clients (no Origin/Referer): require the session token
    // via the X-CSRF-Token header or the mirrored cookie.
    const sessionToken = req.session && req.session.csrfToken;
    const cookieToken = parseCookieHeader(req.headers && req.headers.cookie, CSRF_COOKIE_NAME);
    const headerToken = req.headers && req.headers[CSRF_HEADER_NAME];
    const presented = (typeof headerToken === 'string' && headerToken)
      || (typeof cookieToken === 'string' && cookieToken);

    if (typeof sessionToken === 'string' && presented
      && timingSafeEqualString(presented, sessionToken)) {
      return next();
    }

    log({
      event: 'csrf_token_invalid',
      requestId: req.requestId || null,
      method: req.method,
      path: req.path,
      ts: new Date().toISOString(),
    });
    return res.status(403).json({
      error: 'Missing or invalid CSRF token.',
      code: 'CSRF_TOKEN_INVALID',
    });
  };
}

module.exports = {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  createCsrfProtection,
  createCsrfTokenHandler,
  getExpectedOrigin,
  getOrCreateCsrfToken,
  sameOrigin,
};
