'use strict';

/**
 * Origin and mode configuration for the Trip Dialed desktop shell.
 *
 * Production builds must load the immutable approved HTTPS origin (see
 * docs/desktop-app-plan.md §7). DEFAULT_ORIGIN below is a placeholder:
 * set TD_DESKTOP_ORIGIN (or edit DEFAULT_ORIGIN) to the real production
 * origin before packaging a release. URL overrides are allowed in
 * development/test builds only.
 */

const DEFAULT_ORIGIN = 'https://app.tripdialed.com';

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
