/**
 * src/services/TrackedSatellitesService.mjs
 * Browser client for selected tracked satellites (ISS, etc.).
 * Mirrors StarlinkDataService.mjs pattern.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'td_tracked_satellites_v1';
  var TTL_MS = 30 * 60 * 1000;

  function readSnapshot() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_) { return null; }
  }

  function writeSnapshot(data) {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (_) {}
  }

  function getTrackedSatellites(opts) {
    opts = opts || {};
    var lat = Number(opts.lat);
    var lon = Number(opts.lon);
    var snapshot = readSnapshot();
    var rpcPromise = null;
    if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function'
      && Number.isFinite(lat) && Number.isFinite(lon)) {
      rpcPromise = window.cachedRpc('getTrackedSatellites', lat, lon, { ttl: 1800, forceRefresh: opts.forceRefresh === true });
    } else if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
      rpcPromise = window.API.rpc('getTrackedSatellites', lat, lon);
    } else {
      rpcPromise = Promise.reject(new Error('TrackedSatellitesService: no RPC transport'));
    }
    return rpcPromise.then(function (result) {
      if (!result || result.error) throw new Error((result && result.error) || 'Tracked satellite data unavailable');
      writeSnapshot(result);
      return result;
    }).catch(function (err) {
      if (snapshot) return snapshot;
      throw err;
    });
  }

  function getCached() { return readSnapshot(); }

  var TrackedSatellitesService = { getTrackedSatellites: getTrackedSatellites, getCached: getCached };
  if (typeof window !== 'undefined') window.TrackedSatellitesService = TrackedSatellitesService;
})();
