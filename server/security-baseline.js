'use strict';

const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CSP_NONCE_BYTES = 16;

/**
 * Generate a CSP nonce and attach it to the response for use in templates.
 * @param {Object} res - Express response object
 * @returns {string} The generated nonce
 */
function generateCspNonce(res) {
  const bytes = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  const nonce = bytes.toString('base64');
  res.locals = res.locals || {};
  res.locals.cspNonce = nonce;
  return nonce;
}

/**
 * Check if running in production environment.
 * @param {Object} env - Environment variables
 * @returns {boolean}
 */
function isProduction(env = process.env) {
  return String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
}

/**
 * Generate a CSP nonce and attach it to the response for use in templates.
 * @param {Object} res - Express response object
 * @returns {string} The generated nonce
 */
function generateCspNonce(res) {
  const bytes = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  const nonce = bytes.toString('base64');
  res.locals = res.locals || {};
  res.locals.cspNonce = nonce;
  return nonce;
}

/**
 * Apply Content Security Policy headers.
 * Uses nonce-based policy for scripts/styles to support the GAS include pipeline.
 * @param {Object} res - Express response object
 * @param {Object} env - Environment variables
 * @returns {Object} Response object with CSP headers set
 */
function applyCspHeaders(res, env = process.env) {
  const nonce = generateCspNonce(res);
  const isProd = isProduction(process.env);

  const prodDirectives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'unsafe-eval' https://apis.google.com https://www.google.com https://www.gstatic.com https://maps.googleapis.com https://api.mapbox.com`,
    `style-src 'self' 'nonce-${nonce}' 'unsafe-inline' https://fonts.googleapis.com`,
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: https: blob:",
    "connect-src 'self' https://api.mapbox.com https://api.mapbox.com https://api.openweathermap.org https://api.openweathermap.org https://nominatim.openstreetmap.org https://api.openrouteservice.org https://api.openstreetmap.org https://nominatim.openstreetmap.org https://api.unsplash.com https://api.resend.com https://api.open-meteo.com https://api.weather.gov https://www.openstreetmap.org https://maps.googleapis.com https://www.google.com https://www.gstatic.com https://api.mapbox.com https://api.weatherapi.com https://api.weather.gov https://earthquake.usgs.gov",
    "font-src 'self' data: https://fonts.gstatic.com https://fonts.googleapis.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "block-all-mixed-content",
    "upgrade-insecure-requests",
  ];

  if (!isProduction(process.env)) {
    // In development, allow unsafe-eval for Vite HMR and allow localhost connections
    const devDirectives = [
      "default-src 'self'",
      `script-src 'self' 'nonce-${res.locals.cspNonce}' 'unsafe-eval' http://localhost:* http://127.0.0.1:* https://apis.google.com https://www.google.com https://www.gstatic.com https://maps.googleapis.com https://api.mapbox.com`,
      `style-src 'self' 'nonce-${res.locals.cspNonce}' 'unsafe-inline' https://fonts.googleapis.com`,
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: https: blob:",
      "connect-src 'self' http://localhost:* http://127.0.0.1:* https://api.mapbox.com https://api.openweathermap.org https://api.openweathermap.org https://nominatim.openstreetmap.org https://api.openrouteservice.org https://api.openstreetmap.org https://nominatim.openstreetmap.org https://api.unsplash.com https://api.resend.com https://api.open-meteo.com https://api.weather.gov https://www.openstreetmap.org https://maps.googleapis.com https://www.google.com https://www.gstatic.com https://api.mapbox.com https://api.weatherapi.com https://api.weather.gov https://earthquake.usgs.gov",
      "font-src 'self' data: https://fonts.gstatic.com https://fonts.googleapis.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ];

    const csp = devDirectives.join('; ');
    return res.setHeader('Content-Security-Policy', csp);
  }

  const csp = prodDirectives.join('; ');
  res.setHeader('Content-Security-Policy', csp);
  return res;
}

function isProduction(env = process.env) {
  return String((env && env.NODE_ENV) || '').trim().toLowerCase() === 'production';
}

function getSessionCookieOptions(env = process.env) {
  const production = isProduction(env);
  return {
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000,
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

  if (isProduction(process.env)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Apply CSP headers
  applyCspHeaders(res, process.env);

  return res;
}

function getSessionCookieOptions(env = process.env) {
  const production = isProduction(process.env);
  return {
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  };
}

function getSessionClearCookieOptions(env = process.env) {
  return {
    httpOnly: true,
    secure: isProduction(process.env),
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

  if (isProduction(process.env)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Apply CSP headers
  applyCspHeaders(res, process.env);

  return res;
}

module.exports = {
  SESSION_MAX_AGE_MS: 30 * 24 * 60 * 60 * 1000,
  applyPrivateCacheHeaders,
  applySecurityHeaders,
  getSessionClearCookieOptions,
  getSessionCookieOptions,
  isProduction,
  generateCspNonce,
  applyCspHeaders,
};