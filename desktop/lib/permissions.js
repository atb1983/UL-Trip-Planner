'use strict';

/**
 * Permission policy for the desktop shell. Deny by default; allow only the
 * documented flows when the requesting origin is the approved app origin.
 *
 * No Electron imports — unit-testable with plain Node
 * (tests/permissions.tests.js).
 */

const { appOrigin } = require('../config');

/** Electron permission types we may allow on the approved origin. */
const ALLOWED_ON_ORIGIN = new Set([
  'geolocation',
  'notifications',
  'clipboard-sanitized-write',
  'fullscreen',
]);

/**
 * Decide whether to grant `permission` for `requestingUrl`/`requestingOrigin`.
 *
 * @param {string} permission - Electron permission type
 * @param {string} requestingUrl - origin that asks (URL string or origin string)
 * @param {Object} [opts] - overrides for testability: { appOrigin, allowLocalBundle }
 */
function decide(permission, requestingUrl, opts) {
  const cfg = opts || {};
  const origin = cfg.appOrigin || appOrigin();

  if (!ALLOWED_ON_ORIGIN.has(permission)) return false;

  // Offline/local desktop bundle runs from file://. Only allow when the main
  // process explicitly enabled local-bundle mode.
  if (cfg.allowLocalBundle && typeof requestingUrl === 'string' && requestingUrl.indexOf('file:') === 0) {
    return true;
  }

  let parsed;
  try {
    // Accept both full URLs and bare origins ("https://app.tripdialed.com").
    parsed = new URL(
      /^https?:\/\//i.test(requestingUrl) ? requestingUrl : 'https://' + requestingUrl
    );
  } catch (_) {
    return false;
  }

  return parsed.origin === new URL(origin).origin;
}

module.exports = { decide, ALLOWED_ON_ORIGIN };
