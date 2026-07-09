/**
 * API Service - Replaces google.script.run with fetch() calls
 * Communicates with the Node.js backend server
 */

// `process` is a Node global and is undefined in the browser. Guard the
// lookup so this file can be loaded as a `<script src>` in the bundled
// `public/index.html` (loaded from `Global_Core.html`). Without the
// guard, the browser would throw a ReferenceError on first parse and
// the whole `window.API` registration at the bottom of this file
// would never run — taking the migrated `await API.rpc(...)` call
// sites down with it.
const API_BASE_URL = (typeof process !== 'undefined' && process.env && process.env.API_URL) || 'http://localhost:3000/api';

/**
 * Generic API request handler
 */
async function apiRequest(endpoint, method = 'GET', data = null) {
  const url = `${API_BASE_URL}${endpoint}`;
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
    },
  };

  if (data) {
    options.body = JSON.stringify(data);
  }

  try {
    const response = await fetch(url, options);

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
 * `google.script.run` polyfill in `Global_Core.html`. Migrated call sites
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
async function rpc(method, ...args) {
  if (typeof method !== 'string' || method.length === 0) {
    throw new Error('API.rpc: method name must be a non-empty string');
  }

  let response;
  try {
    response = await fetch('/api/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ method, args })
    });
  } catch (err) {
    // Network failure (offline, DNS, blocked by browser, etc).
    // The polyfill routes this through `.withFailureHandler(err)`.
    console.error(`[API.rpc] network failure for ${method}:`, err);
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
const FavoritePlacesAPI = {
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
const TripLogsAPI = {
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
const ImportAPI = {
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
  },

  /**
   * Check import status
   */
  async checkStatus() {
    return apiRequest('/import/status', 'GET');
  }
};

/**
 * Health check
 */
async function checkHealth() {
  return apiRequest('/health', 'GET');
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FavoritePlacesAPI,
    TripLogsAPI,
    rpc,
    checkHealth,
    API_BASE_URL
  };
}

// Make available globally for browser use
if (typeof window !== 'undefined') {
  window.API = {
    FavoritePlacesAPI,
    TripLogsAPI,
    ImportAPI,
    rpc,
    checkHealth,
    API_BASE_URL
  };
}
