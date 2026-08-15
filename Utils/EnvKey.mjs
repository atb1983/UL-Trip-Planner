/**
 * Utils/EnvKey.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Drop-in replacement for server/gas-shim.js's
 * `PropertiesService.getScriptProperties().getProperty(key)` — the GAS-
 * shaped API that Phase 22 left behind in three .mjs holdouts
 * (src/services/WeatherService.mjs, src/services/WeatherCoordinator.mjs, src/services/JournalService.mjs).
 *
 * Mirrors the same per-user priority order the shim used, so call sites
 * don't change behavior:
 *
 *   1. If the active request carries a non-developer user with a key
 *      stored in `user.apiKeys[userKeyMap[key]]`, return that key.
 *   2. Else if the active user is a developer, return the env-var
 *      value (after normalizeEnv trim/strip-semicolon/unquote).
 *   3. Else return '' for the user-keyable names (OPENWEATHER_KEY,
 *      NASA_API_KEY, IPGEOLOCATION_KEY, UNSPLASH_KEY, OPEN_ROUTE_KEY)
 *      — i.e. the shim's "missing
 *      key" signal that the OL WeatherProvider ctor keys off via its
 *      `this.disabled = true` Phase 13 graceful-no-op.
 *   4. For all other env-var names, return the post-normalize env-var
 *      value (no user-key override applied).
 *
 * Usage:
 *   import { getApiKey } from './Utils/EnvKey.mjs';
 *   const key = getApiKey('OPENWEATHER_KEY');
 *
 * PR-R1.8: the per-user read no longer touches `globalThis.currentUser`
 * directly; it reads through Utils/UserContext.mjs, which prefers the
 * AsyncLocalStorage request context (server/user-context.js bridge) and
 * falls back to the legacy mirror. Same per-user priority order, no
 * cross-request mutation hazard.
 */
import { getCurrentUser } from './UserContext.mjs';
const USER_KEY_MAP = {
  'OPENWEATHER_KEY': 'openweather',
  'NASA_API_KEY': 'nasa',
  'IPGEOLOCATION_KEY': 'ipgeolocation',
  'UNSPLASH_KEY': 'unsplash',
  'OPEN_ROUTE_KEY': 'openrouteservice',
  'OPENTRIPMAP_KEY': 'opentripmap'
};

function normalizeEnv(raw) {
  // Mirror server/gas-shim.js's normalizeEnv() exactly so the migrated
  // .mjs files and any future surface that still touches process.env
  // (via a different route) agree on the post-trim value.
  let val = (raw == null ? '' : String(raw));
  val = val.trim();
  if (val.endsWith(';')) val = val.slice(0, -1).trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  return val;
}

export function getApiKey(name) {
  const user = getCurrentUser();

  if (Object.prototype.hasOwnProperty.call(USER_KEY_MAP, name)) {
    const keyName = USER_KEY_MAP[name];
    if (user && user.isDeveloper) {
      const val = normalizeEnv(process.env[name]);
      if (val) return val;
      if (user.apiKeys && user.apiKeys[keyName]) {
        return user.apiKeys[keyName];
      }
    }
    if (user && user.apiKeys && user.apiKeys[keyName]) {
      return user.apiKeys[keyName];
    }
    return '';
  }

  return normalizeEnv(process.env[name]);
}
