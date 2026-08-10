'use strict';

/**
 * Origin and mode configuration for the Trip Dialed desktop shell.
 *
 * Production builds must load the immutable approved HTTPS origin (see
 * docs/desktop-app-plan.md §7). The current hosted deployment is Render
 * (https://trip-dialed-app.onrender.com); verify it serves the app before
 * treating it as production-ready. URL overrides are allowed in
 * development/test builds only.
 */

const DEFAULT_ORIGIN = 'https://trip-dialed-app.onrender.com';

/** App mode: 'production' | 'staging' | 'development'. Defaults to production. */
function mode() {
  const m = String(process.env.TD_DESKTOP_MODE || 'production').toLowerCase();
  return ['production', 'staging', 'development'].indexOf(m) !== -1 ? m : 'production';
}

/** The HTTPS origin the shell loads. Env override for dev/staging. */
function appOrigin() {
  const override = process.env.TD_DESKTOP_ORIGIN;
  if (override && override.trim()) {
    return String(override).trim().replace(/\/+$/, '');
  }
  return DEFAULT_ORIGIN;
}

/**
 * Additional origins that may be navigated in-window.
 * Auth providers cover the local Google sign-in flow, which redirects the
 * window through accounts.google.com. A future hardening step can move
 * OAuth initiation fully to the system browser.
 */
function authOrigins() {
  return ['https://accounts.google.com'];
}

function isDevelopment() {
  return mode() === 'development';
}

function isStaging() {
  return mode() === 'staging';
}

module.exports = {
  DEFAULT_ORIGIN,
  mode,
  appOrigin,
  authOrigins,
  isDevelopment,
  isStaging,
};
