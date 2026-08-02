'use strict';

const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function isProduction(env = process.env) {
  return String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
}

function getSessionCookieOptions(env = process.env) {
  const production = isProduction(env);
  return {
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_MS,
  };
}

function getSessionClearCookieOptions(env = process.env) {
  return {
    httpOnly: true,
    secure: isProduction(env),
    sameSite: 'lax',
    path: '/',
  };
}

function applyPrivateCacheHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Vary', 'Cookie');
  return res;
}

function applySecurityHeaders(res, env = process.env) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');

  if (isProduction(env)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  return res;
}

module.exports = {
  SESSION_MAX_AGE_MS,
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  getSessionClearCookieOptions,
  getSessionCookieOptions,
  isProduction,
};
