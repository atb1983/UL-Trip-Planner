'use strict';

/**
 * Origin and mode configuration for the Trip Dialed mobile shell.
 *
 * The mobile app bundles the web frontend (see capacitor.config.json →
 * webDir) and talks to the HOSTED backend over HTTPS. The API origin is
 * therefore an explicit configuration seam — it is the feasibility
 * question the mobile plan (docs/mobile-app-plan.md §4) requires to be
 * settled on physical devices before store packaging:
 *
 *   - the cookie-backed session model must survive the bundled Capacitor
 *     origin (iOS/Android WebView cookie + SameSite behavior);
 *   - CSRF, CORS, and origin policy must be preserved, never disabled;
 *   - if the cookie model fails the go/no-go gate, a scoped mobile
 *     token/session adapter is the fallback (NOT remote-URL mode).
 *
 * No credentials, provider keys, or session secrets live in this module.
 * The default below matches the documented hosted deployment (same
 * origin the desktop shell uses); VERIFY it serves the API before a
 * release build and override via TD_MOBILE_API_ORIGIN for dev/staging.
 */

const DEFAULT_API_ORIGIN = 'https://trip-dialed-app.onrender.com';

/** App mode: 'production' | 'staging' | 'development'. Defaults to production. */
function mode() {
  const m = String(process.env.TD_MOBILE_MODE || 'production').toLowerCase();
  return ['production', 'staging', 'development'].indexOf(m) !== -1 ? m : 'production';
}

/** The hosted HTTPS API origin the bundled frontend talks to. */
function apiOrigin() {
  const override = process.env.TD_MOBILE_API_ORIGIN;
  if (override && override.trim()) {
    return String(override).trim().replace(/\/+$/, '');
  }
  return DEFAULT_API_ORIGIN;
}

/** Origins the webview may load/navigate (strict allowlist). */
function allowedOrigins() {
  return [apiOrigin()];
}

function isDevelopment() {
  return mode() === 'development';
}

function isStaging() {
  return mode() === 'staging';
}

module.exports = {
  DEFAULT_API_ORIGIN,
  mode,
  apiOrigin,
  allowedOrigins,
  isDevelopment,
  isStaging,
};
