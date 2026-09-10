/**
 * src/services/StarlinkDataService.mjs
 * =====================================================================
 * Browser-side Starlink data provider for the celestial surfaces.
 *
 * Thin client over the server-owned `getStarlinkData` RPC (CelesTrak +
 * SGP4 live on the server; see server/services/StarlinkDataService.js).
 * Responsibilities here:
 *   - Fire the RPC through window.cachedRpc (client TTL + dedup).
 *   - Persist a local snapshot (td_starlink_data_v1) so the celestial
 *     panel can render fleet stats / passes immediately on next visit
 *     before the RPC resolves, and so offline surfaces degrade to the
 *     last known values instead of an empty card.
 *
 * NO `import` statements — GAS include-pipeline gotcha (mirrors
 * cached-rpc.mjs). Attaches the documented window.StarlinkDataService
 * bridge (window-namespace-repo-baseline.json) for classic panel/widget
 * consumers.
 */

(function () {
  'use strict';

  var STORAGE_KEY = 'td_starlink_data_v1';
  var TTL_MS = 12 * 60 * 60 * 1000; // 12h local snapshot TTL

  /** Read the cached local snapshot (never throws). */
  function readSnapshot() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  /** Write the local snapshot (best-effort). */
  function writeSnapshot(data) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (_) { /* storage full / disabled — non-fatal */ }
  }

  /** Round coordinates to the server's cache-grid so cache keys line up. */
  function roundCoord(v) {
    return Math.round((Number(v) || 0) / 0.5) * 0.5;
  }

  /**
   * Fetch Starlink fleet stats / re-entries / passes for a location.
   * @param {Object} opts - { lat, lon, forceRefresh }
   * @returns {Promise<Object>} { fleet, reEntries, passes, lastUpdated }
   */
  function getStarlinkData(opts) {
    opts = opts || {};
    var lat = Number(opts.lat);
    var lon = Number(opts.lon);
    var snapshot = readSnapshot();
    var snapshotFresh = snapshot && snapshot.lastUpdated
      && (Date.now() - snapshot.lastUpdated) < TTL_MS;

    // Return the cached snapshot immediately when fresh; still refresh in
    // the background so the card never blocks on the network.
    var rpcPromise = null;
    if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function'
      && Number.isFinite(lat) && Number.isFinite(lon)) {
      rpcPromise = window.cachedRpc('getStarlinkData', lat, lon, {
        ttl: 43200,
        forceRefresh: opts.forceRefresh === true
      });
    } else if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
      rpcPromise = window.API.rpc('getStarlinkData', lat, lon);
    } else {
      rpcPromise = Promise.reject(new Error('StarlinkDataService: no RPC transport'));
    }

    return rpcPromise
      .then(function (result) {
        if (!result || result.error) throw new Error((result && result.error) || 'Starlink data unavailable');
        writeSnapshot(result);
        return result;
      })
      .catch(function (err) {
        // Degrade to the local snapshot (stale is better than empty).
        if (snapshot) return snapshot;
        throw err;
      });
  }

  /** Best-effort synchronous read for first paint (never throws). */
  function getCached() {
    return readSnapshot();
  }

  var StarlinkDataService = {
    getStarlinkData: getStarlinkData,
    getCached: getCached,
    roundCoord: roundCoord
  };

  if (typeof window !== 'undefined') {
    window.StarlinkDataService = StarlinkDataService;
  }
})();