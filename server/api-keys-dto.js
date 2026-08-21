'use strict';

/**
 * server/api-keys-dto.js — PR-R1.1 masked API-key status DTO.
 * ==========================================================
 *
 * The browser only ever receives this masked status shape (plus the
 * `isDeveloper` flag on the legacy /api/auth/api-keys alias). PR-A3 closed
 * the §3.4 raw-key browser-global exception: provider calls now run through
 * server-owned /api/providers/* adapters, and responses that need to say
 * "is this provider configured?" use this DTO instead of raw values:
 *
 *   {
 *     openweather:      { configured: true,  masked: '••••9f3a' },
 *     nasa:             { configured: false, masked: '' },
 *     ipgeolocation:    { configured: true,  masked: '••••4dd2' },
 *     unsplash:         { configured: false, masked: '' },
 *     openrouteservice: { configured: true,  masked: '••••01bc' }
 *   }
 *
 * `masked` never contains more than the last four characters of a key, so
 * a response leak cannot expose a usable credential. Pure function — no
 * I/O, no globals.
 */

const API_KEY_NAMES = ['openweather', 'nasa', 'ipgeolocation', 'unsplash', 'openrouteservice', 'opentripmap'];

/** Mask a key to '••••' + last 4 characters. Empty input → ''. */
function maskKey(value) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) return '';
  if (v.length <= 4) return '••••';
  return '••••' + v.slice(-4);
}

/**
 * Build the status DTO for an apiKeys object (plaintext or the merged
 * effective shape). Guarantees the canonical provider keys are present.
 */
function buildApiKeyStatusDto(apiKeys) {
  const src = apiKeys || {};
  const out = {};
  for (const name of API_KEY_NAMES) {
    const value = typeof src[name] === 'string' ? src[name] : '';
    const trimmed = value.trim();
    out[name] = {
      configured: Boolean(trimmed),
      masked: trimmed ? maskKey(value) : '',
      // True only for NASA's public demo fallback (new accounts are
      // pre-seeded with it). The UI uses this to surface the rate-limit
      // warning + the recommendation to get a personal key — it is a
      // status signal, never a credential.
      demo: name === 'nasa' && trimmed === 'DEMO_KEY',
    };
  }
  return out;
}

module.exports = {
  API_KEY_NAMES,
  buildApiKeyStatusDto,
  maskKey,
};
