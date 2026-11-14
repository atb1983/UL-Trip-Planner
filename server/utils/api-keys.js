/**
 * server/utils/api-keys.js
 * ─────────────────────────────────────────────────────────────────────────
 * Helpers for the /api/auth/api-keys endpoint. The merge is server-side
 * so every consumer reads a single pre-merged shape (`effectiveApiKeys`)
 * instead of doing its own dev-env-or-user fallback. Dev env keys take
 * priority; user.apiKeys act as a floor. This guards against:
 *
 *   1. Silent template drift — every consumer would otherwise re-implement
 *      the `isDeveloper || userKey` plus/or devEnvKey dance. Today there
 *      are 3+ client consumers reading /api/auth/api-keys; without a
 *      canonical helper, every new plugin would have to know the rule.
 *   2. Forgetting the .env-leak gate: consumers that read `devEnvKeys`
 *      directly must check `isDeveloper` first. Centralizing at the edge
 *      keeps the security boundary in one server-side spot.
 *   3. Edge-case ambiguity: a whitespace-only OPENWEATHER_KEY (export
 *      OPENWEATHER_KEY="   ") should not leak through as if the variable
 *      were set. The normalizeEnv() trim() step below catches this so it
 *      doesn't mask a valid user.apiKeys.openweather at runtime.
 *
 * Pure functions only — no I/O, no globals — so the unit test suite can
 * exercise them without spinning up Express + Mongo.
 */

const DEV_ENV_NAMES = {
  openrouteservice: 'OPEN_ROUTE_KEY',
  openweather: 'OPENWEATHER_KEY',
  nasa: 'NASA_API_KEY',
  unsplash: 'UNSPLASH_KEY',
  opentripmap: 'OPENTRIPMAP_KEY',
  garmin: 'GARMIN_PERSONAL_KEY'
};

// Mirrors server.js's previous inline `unquoteEnv()` used in the GET
// handler. Trim → strip trailing semicolon → strip matching surrounding
// quotes. A whitespace-only value normalizes to '' so buildEffectiveApiKeys
// can fall through to the user.apiKeys floor.
function normalizeEnv(raw) {
  let val = (raw == null ? '' : String(raw));
  val = val.trim();
  if (val.endsWith(';')) val = val.slice(0, -1).trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  return val.trim();
}

/**
 * Read all server .env keys, normalize them, and return the canonical
 * `{ openrouteservice, openweather, nasa, unsplash, opentripmap, garmin }` shape. Callers
 * MUST gate on `user.isDeveloper === true` before persisting this on the
 * response — the security gate lives at the call site (or in
 * buildEffectiveApiKeys when the gate is folded in). Empty strings are
 * emitted for unset keys so the slot shape stays stable for downstream
 * consumers (Component_MapView reads devEnvKeys.openrouteservice and
 * expects '' not undefined).
 */
function getDevEnvKeys() {
  return {
    openrouteservice: normalizeEnv(process.env.OPEN_ROUTE_KEY),
    openweather:      normalizeEnv(process.env.OPENWEATHER_KEY),
    nasa:             normalizeEnv(process.env.NASA_API_KEY),
    unsplash:         normalizeEnv(process.env.UNSPLASH_KEY),
    opentripmap:      normalizeEnv(process.env.OPENTRIPMAP_KEY),
    garmin:           normalizeEnv(process.env.GARMIN_PERSONAL_KEY)
  };
}

/**
 * Merge user.apiKeys + devEnvKeys into a single canonical object with all
 * 4 canonical names present (using '' for missing). Precedence: devEnvKeys
 * wins if non-empty after trim; user.apiKeys is the floor.
 *
 * Both inputs default to {} so the helper is safe to call before the
 * user/session has loaded. The result shape is guaranteed even if both
 * inputs are empty — callers can rely on `effectiveApiKeys.openweather`
 * being a string (possibly '') rather than potentially `undefined`.
 *
 * Note: this helper does NOT gate on isDeveloper. The caller is
 * responsible for passing `devEnvKeys = {}` (NOT the real getDevEnvKeys
 * output) when the user is not a developer — the security gate is "what
 * you pass in", not "what we read here". This keeps the helper pure for
 * testing and prevents accidentally leaking .env values if a future
 * caller forgets the gate.
 */
function buildEffectiveApiKeys(userApiKeys = {}, devEnvKeys = {}) {
  const u = userApiKeys || {};
  const d = devEnvKeys || {};
  const out = {};
  for (const shortName of Object.keys(DEV_ENV_NAMES)) {
    const devVal = (d[shortName] || '').trim();
    const userVal = (u[shortName] || '').trim();
    out[shortName] = devVal || userVal || '';
  }
  return out;
}

module.exports = {
  DEV_ENV_NAMES,
  normalizeEnv,
  getDevEnvKeys,
  buildEffectiveApiKeys
};
