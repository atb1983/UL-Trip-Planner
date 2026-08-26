/**
 * API Service - Replaces google.script.run with fetch() calls
 * Communicates with the Node.js backend server
 *
 * ── Phase 1C: ESM migration ─────────────────────────────────────────
 * This file is the second .js → .mjs migration. Previously it was
 * `js/api.service.js` (classic-script, loaded via `<script src>` in
 * src/utils/GlobalCore.html + 3 dialog HTMLs). The Node VM `loadScripts()` loop
 * does NOT load it — the file is browser-only — so there were no
 * Node-side consumers to migrate. The test file
 * `js/api.service.tests.js` used `require()` to import `rpc` +
 * `API_BASE_URL` for mocking; it now uses `await import()` of this
 * `.mjs` file (Node 14+ supports `import()` from CJS).
 *
 * The file is renamed `.mjs` so the test runner can `await import()`
 * it from a CJS test without a sub-`package.json`. The 4 root .html
 * files that load it (`<script src="js/api.service.js">`) are updated
 * to `<script type="module" src="js/api.service.mjs">` — `.mjs` files
 * MUST be loaded with `type="module"` per the ESM spec.
 *
 * Browser consumers still get `window.API` via the side-effect block
 * at the bottom — the 180+ `window.API.rpc(...)` call sites across
 * the project are unchanged. The new named exports (`export const
 * rpc`, etc.) are for ESM consumers (the test runner) that prefer
 * real imports over globals.
 *
 * The dual-mode pattern (`export const` for ESM + `window.API` for
 * the classic-script global) is intentional: it's the minimum-cost
 * migration that keeps the existing 180 call sites working while
 * enabling Node-side ESM imports for tests. A future "Phase 1F"
 * (replace `window.API.rpc` with `import { rpc } from './api.service.mjs'`)
 * will be a separate sweep.
 */

// PR-R1.10 task 2: the offline-aware fetch wrapper supplies the unified
// resilience policy (OFFLINE short-circuit, degraded-read retry, stable
// OFFLINE/DEGRADED/TIMEOUT/NETWORK codes). apiRequest() and rpc() route
// their fetch through it; when no ConnectionMonitor is present the wrapper
// is an exact passthrough, so Node tests and non-shell consumers are
// unaffected.
import offlineAwareFetch, { getMonitorStatus, OFFLINE_CODES } from './offline-aware-fetch.mjs';

// `process` is a Node global and is undefined in the browser. Guard the
// lookup so this file can be loaded as a `<script type="module" src>` in
// the bundled `public/index.html` (loaded from `src/utils/GlobalCore.html`).
// Without the guard, the browser would throw a ReferenceError on first
// parse and the whole `window.API` registration at the bottom of this
// file would never run — taking the migrated `await API.rpc(...)` call
// sites down with it.
/**
 * PR-R1.6: API-origin resolution is explicit and fail-closed. The app is
 * same-origin by design — the server's CSRF/origin protection rejects
 * cross-origin mutations, so a separate API origin is not a supported
 * topology. In a browser the API root is therefore derived from the page
 * origin (never a guessed host); the API_URL env override applies only in
 * Node/test contexts, with the documented localhost dev default as the
 * last resort.
 */
export function resolveApiBaseUrl() {
  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    return window.location.origin + '/api';
  }
  return (typeof process !== 'undefined' && process.env && process.env.API_URL) || 'http://localhost:3000/api';
}

export const API_BASE_URL = resolveApiBaseUrl();

// ── PR-R0.4 — CSRF token ────────────────────────────────────────────────
// The server issues a session-bound synchronizer token at GET /api/auth/csrf
// and mirrors it into a non-HttpOnly cookie. Browser requests are already
// protected by the server's same-origin Origin/Referer validation, so this
// header is defense in depth — and it is the documented contract for
// non-browser/API clients. The token is fetched once per page load and
// cached; a failed fetch degrades gracefully (no header) rather than
// breaking the request.
let csrfTokenPromise = null;

export function getCsrfToken() {
  if (!csrfTokenPromise) {
    csrfTokenPromise = fetch('/api/auth/csrf', { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error(`CSRF token fetch failed (HTTP ${response.status})`);
        return response.json();
      })
      .then((data) => (data && data.token) || null)
      .catch((err) => {
        csrfTokenPromise = null;
        throw err;
      });
  }
  return csrfTokenPromise;
}

async function csrfHeaders() {
  // Only browser contexts attach the token; Node tests/exports skip it.
  if (typeof window === 'undefined') return {};
  try {
    const token = await getCsrfToken();
    return token ? { 'X-CSRF-Token': token } : {};
  } catch (_) {
    return {};
  }
}

// Deleted-user / expired-session detection (user request: "if the user was
// deleted from MongoDB the app needs to detect this situation and sign
// out"). The SERVER already flags it — passport's deserializeUser resolves
// `false` when the session's user no longer exists, so every protected
// endpoint 401s with AUTHENTICATION_REQUIRED. When such a 401 arrives
// while the client still believes it is signed in, the session is dead:
// hand off to the shell's silent sign-out
// (ModalsController.globalHandleSessionInvalidated) so the stale identity
// + local user data are cleared and the user lands on the signed-out
// experience instead of a half-broken "signed in" UI. Anonymous 401s (no
// identity) are normal and never trigger it.
function _maybeSessionInvalidated(status, code) {
  if (status !== 401) return;
  if (typeof window === 'undefined') return;
  let believedSignedIn = false;
  try {
    const id = window.__userIdentity;
    // Canonical identity only (PR-A4: the retired window.currentUser mirror
    // is never read by browser code — nothing writes it anymore).
    believedSignedIn = !!(id && (id.email || id.username || id.displayName));
  } catch (_) { return; }
  if (!believedSignedIn) return;
  try {
    if (typeof window.globalHandleSessionInvalidated === 'function') {
      window.globalHandleSessionInvalidated({ code: code || 'AUTHENTICATION_REQUIRED' });
    }
  } catch (_) { /* best-effort */ }
}

/**
 * Generic API request handler
 */
export async function apiRequest(endpoint, method = 'GET', data = null) {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
  };
  const options = {
    method,
    headers,
  };

  if (method !== 'GET' && method !== 'HEAD' && typeof window !== 'undefined') {
    Object.assign(headers, await csrfHeaders());
  }

  if (data) {
    options.body = JSON.stringify(data);
  }

  try {
    // PR-R1.10: route through the offline-aware wrapper — OFFLINE short-circuit,
    // degraded GET/HEAD retry with bounded backoff, stable error codes.
    const response = await offlineAwareFetch(url, options);

    // Deleted-user / expired-session detection fires on ANY 401 (even a
    // non-JSON error body, before parsing) — see _maybeSessionInvalidated.
    _maybeSessionInvalidated(response.status, 'AUTHENTICATION_REQUIRED');

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || error.message || 'API request failed');
    }

    return await response.json();
  } catch (error) {
    console.error(`[API] ${method} ${endpoint} failed:`, error);
    throw error;
  }
}

/**
 * Generic RPC client — the modern async/await replacement for the
 * `google.script.run` polyfill in `src/utils/GlobalCore.html`. Migrated call sites
 * can `await API.rpc('method', arg1, arg2)` instead of building
 * `.withSuccessHandler().withFailureHandler()` chains. The polyfill stays
 * in place until every call site is migrated, so existing code is
 * unaffected.
 *
 * Semantics intentionally match the polyfill so migrated sites can
 * drop-in replace the old pattern:
 *   - Resolves with `data.result` on success.
 *   - Throws `new Error(data.error)` when the server returns a 200-OK
 *     body of `{ error: "..." }` (the RPC catch block in server/server.js
 *     uses `res.json({ error: err.message })` without a 4xx/5xx status,
 *     so a naive `fetch().then(r => r.json())` would silently hand the
 *     caller a `{ error }` object instead of a rejection).
 *   - Throws on `!response.ok` (e.g. 404 when the method is not found).
 *   - Throws on fetch network failures (offline, CORS, etc).
 *   - Throws on non-JSON responses (HTML error page from a proxy, 502
 *     without a body, etc).
 *   - Sends the session cookie via `credentials: 'same-origin'` so
 *     calls initiated from inside a same-origin iframe (e.g. the
 *     AllGearManager or LogicTuner dialogs rendered into
 *     `<iframe srcdoc>` by `globalShowWebAppModal`) still authenticate
 *     against the express-session middleware.
 */
export async function rpc(method, ...args) {
  if (typeof method !== 'string' || method.length === 0) {
    throw new Error('API.rpc: method name must be a non-empty string');
  }

  // PR-R1.10: OFFLINE short-circuit before any network attempt.
  if (getMonitorStatus() === 'offline') {
    const err = new Error('You are offline. Check your connection and try again.');
    err.code = OFFLINE_CODES.OFFLINE;
    throw err;
  }

  const requestTimeout = 60000; // 60s timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(function () {
    controller.abort();
  }, requestTimeout);

  const headers = { 'Content-Type': 'application/json' };
  Object.assign(headers, await csrfHeaders());

  let response;
  try {
    response = await offlineAwareFetch('/api/rpc', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify({ method, args }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    // Deleted-user / expired-session detection fires on ANY 401 (even a
    // non-JSON error body, before parsing) — see _maybeSessionInvalidated.
    _maybeSessionInvalidated(response.status, 'AUTHENTICATION_REQUIRED');
  } catch (err) {
    clearTimeout(timeoutId);
    // Network failure (offline, DNS, blocked by browser, etc).
    // The polyfill routes this through `.withFailureHandler(err)`.
    if (err.code === OFFLINE_CODES.TIMEOUT || err.name === 'AbortError') {
      console.warn(`[API.rpc] request timed out after ${requestTimeout}ms for ${method}`);
      const timeoutErr = new Error(`API.rpc: ${method} timed out after ${requestTimeout}ms`);
      timeoutErr.code = OFFLINE_CODES.TIMEOUT;
      throw timeoutErr;
    }
    if (err.code === OFFLINE_CODES.OFFLINE) throw err;
    console.warn(`[API.rpc] network failure for ${method}:`, err);
    throw err;
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    console.error(`[API.rpc] non-JSON response from ${method} (status ${response.status}):`, err);
    throw err;
  }

  if (!response.ok || data.error) {
    const errorMessage = data.error || `API.rpc: ${method} failed with HTTP ${response.status}`;
    const errObj = new Error(errorMessage);
    // Attach structured error metadata from /api/rpc so `.catch()`
    // handlers can branch on `err.code` (e.g. 'METHOD_NOT_ALLOWED',
    // 'VALIDATION_ERROR', 'RPC_EXECUTION_ERROR') without breaking
    // existing consumers that only read `err.message`.
    if (data.code) errObj.code = data.code;
    if (data.issues) errObj.issues = data.issues;
    throw errObj;
  }
  return data.result;
}

/**
 * Favorite Places API
 */
export const FavoritePlacesAPI = {
  /**
   * Get all favorite places
   */
  async getAll(lat = null, lon = null) {
    const params = new URLSearchParams();
    if (lat !== null) params.append('lat', lat);
    if (lon !== null) params.append('lon', lon);

    const queryString = params.toString();
    const endpoint = `/favorite-places${queryString ? '?' + queryString : ''}`;

    return apiRequest(endpoint, 'GET');
  },

  /**
   * Add a new favorite place
   */
  async add(place) {
    return apiRequest('/favorite-places', 'POST', place);
  },

  /**
   * Update a favorite place by name
   */
  async update(name, updates) {
    return apiRequest(`/favorite-places/${encodeURIComponent(name)}`, 'PUT', updates);
  },

  /**
   * Delete a favorite place by name
   */
  async delete(name) {
    return apiRequest(`/favorite-places/${encodeURIComponent(name)}`, 'DELETE');
  },

  /**
   * Add multiple favorite places at once
   */
  async addMany(places) {
    return apiRequest('/favorite-places/batch', 'POST', { places });
  }
};

/**
 * Trip Logs API
 */
export const TripLogsAPI = {
  /**
   * Get all trip logs
   */
  async getAll() {
    return apiRequest('/trip-logs', 'GET');
  },

  /**
   * Save a new trip log
   */
  async save(logEntry) {
    return apiRequest('/trip-logs', 'POST', logEntry);
  },

  /**
   * Delete a trip log by ID
   */
  async delete(id) {
    return apiRequest(`/trip-logs/${id}`, 'DELETE');
  }
};

/**
 * Import API
 */
export const ImportAPI = {
  /**
   * Import CSV data
   */
  async importCSV(category, rows) {
    return apiRequest('/import/csv', 'POST', { category, rows });
  },

  /**
   * Load demo data
   */
  async loadDemo() {
    return apiRequest('/import/demo', 'POST');
  }
};

/**
 * Health check
 */
export async function checkHealth() {
  return apiRequest('/health', 'GET');
}

// Make available globally for browser use. The dual-mode pattern
// (named exports for ESM consumers + window.API for the existing 180+
// classic-script call sites) is the minimum-cost migration. ESM
// modules can freely assign to `window` — this is the standard
// pattern for "side-effect-only" ESM modules that exist to publish
// globals (lodash, jQuery, etc. all do this).
if (typeof window !== 'undefined') {
  window.API = {
    FavoritePlacesAPI,
    TripLogsAPI,
    ImportAPI,
    rpc,
    apiRequest,
    checkHealth,
    getCsrfToken,
    API_BASE_URL
  };

  // PR-R0.4 — warm the session-bound CSRF token at boot so the td_csrf_token
  // cookie exists before the first telemetry beacon. sendBeacon cannot set
  // custom headers, so the cookie (compared against the session token) is
  // the only token path available to it in browsers that omit Origin on
  // same-origin beacons. Best-effort and cached: the first rpc()/apiRequest()
  // reuses this promise instead of issuing a second request.
  getCsrfToken().catch(function () { /* non-fatal — Origin still protects browsers */ });
}
