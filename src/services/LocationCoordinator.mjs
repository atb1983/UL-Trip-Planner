/**
 * LocationCoordinator.mjs — Centralized location logic.
 * =============================================
 *
 * Extracts location concerns from WeatherCoordinator.mjs,
 * DashboardController, ModalsController, and scattered
 * call sites into a single coordinator with validation,
 * caching, display normalization, and enrichment.
 *
 * Conventions:
 * - ES module (import/export allowed — service .mjs, not an inlined panel).
 * - Wraps GlobalLocationStore for backwards compatibility (one release cycle).
 * - Uses createTtlCache for internal caches (reverseGeocode, enrich).
 *
 * Tests: src/services/LocationCoordinator.tests.js (to be added)
 */

import { createTtlCache } from '../../Utils/Cache.mjs';
import { globalLocationStore } from '../utils/GlobalLocationStore.mjs';

const REVGEO_TTL = 21600;
const ENRICH_TTL = 21600;

function _esc(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _isValidCoord(val, lo, hi) {
  return typeof val === 'number' && Number.isFinite(val) && val >= lo && val <= hi;
}

/** Resolve any input shape to { lat, lon, name? }. Async because name-only input requires geocoding. */
async function resolve(input) {
  if (input == null) return null;
  if (typeof input === 'object' && !Array.isArray(input)) {
    const lat = typeof input.lat === 'number' && Number.isFinite(input.lat) ? input.lat : null;
    const lon = typeof input.lon === 'number' && Number.isFinite(input.lon) ? input.lon : null;
    const name = (typeof input.name === 'string' && input.name.trim()) ? input.name.trim() : null;
    if (lat != null && lon != null) return { lat, lon, name };
    if (typeof input.name === 'string' && input.name.trim()) {
      const resolved = await _geocodeString(input.name.trim());
      if (resolved) return resolved;
    }
  }
  if (typeof input === 'string' && input.trim()) {
    const resolved = await _geocodeString(input.trim());
    if (resolved) return resolved;
  }
  return null;
}

function _geocodeString(name) {
  try {
    const fn = (typeof window !== 'undefined' && typeof window.API === 'object' && typeof window.API.rpc === 'function')
      ? window.API.rpc.bind(window.API)
      : null;
    if (!fn) return null;
    return fn('geocode', name).then(function (result) {
      if (!result || typeof result !== 'object') return null;
      if (typeof result.lat === 'number' && typeof result.lon === 'number') {
        return { lat: result.lat, lon: result.lon, name: result.name || name };
      }
      return null;
    }).catch(function () { return null; });
  } catch (_) { return null; }
}

function validateCoords(lat, lon) {
  const latOk = _isValidCoord(lat, -90, 90);
  const lonOk = _isValidCoord(lon, -180, 180);
  return {
    valid: latOk && lonOk,
    lat: latOk ? lat : null,
    lon: lonOk ? lon : null,
    error: !latOk ? 'latitude out of range (-90..90)' : (!lonOk ? 'longitude out of range (-180..180)' : null)
  };
}

function formatLocation(coords) {
  if (!coords || typeof coords !== 'object') return '';
  const parts = [];
  if (typeof coords.name === 'string' && coords.name.trim()) parts.push(coords.name.trim());
  if (typeof coords.city === 'string' && coords.city.trim()) parts.push(coords.city.trim());
  if (typeof coords.country === 'string' && coords.country.trim()) parts.push(coords.country.trim());
  if (parts.length > 0) return parts.join(', ');
  if (typeof coords.title === 'string' && coords.title.trim()) {
    const label = coords.title.trim();
    if (typeof coords.country === 'string' && coords.country.trim()) {
      return label + ' (' + coords.country.trim() + ')';
    }
    return label;
  }
  if (typeof coords.lon === 'number' && Number.isFinite(coords.lon) && typeof coords.lat === 'number' && Number.isFinite(coords.lat)) {
    return coords.lat.toFixed(4) + ', ' + coords.lon.toFixed(4);
  }
  return '';
}

async function enrichLocation(lat, lon) {
  const cacheKey = 'enrich:' + lat.toFixed(6) + ':' + lon.toFixed(6);
  const cached = _enrichCache.get(cacheKey);
  if (cached) return cached;
  try {
    const revResult = await reverseGeocode(lat, lon);
    const result = { lat, lon };
    if (revResult && revResult.name) {
      result.name = revResult.name;
      try {
        const summary = await _fetchWikiSummary(revResult.name);
        if (summary) {
          result.title = summary.title || null;
          result.summary = summary.summary || null;
          result.photos = summary.photos || [];
          result.type = summary.type || null;
        }
      } catch (_) { /* enrichment is best-effort */ }
    }
    _enrichCache.put(cacheKey, result, ENRICH_TTL);
    return result;
  } catch (_) {
    return { lat, lon };
  }
}

async function _fetchWikiSummary(query) {
  try {
    if (typeof window === 'undefined' || typeof window.WikiService !== 'object' || typeof window.WikiService.getSummary !== 'function') {
      return null;
    }
    return await window.WikiService.getSummary(query);
  } catch (_) { return null; }
}

const _revgeocode = createTtlCache();
const _enrichCache = createTtlCache();

/** Reverse geocode with 6h TTL caching. */
async function reverseGeocode(lat, lon) {
  if (!_isValidCoord(lat, -90, 90) || !_isValidCoord(lon, -180, 180)) return null;
  const key = lat.toFixed(6) + ':' + lon.toFixed(6);
  const cached = _revgeocode.get(key);
  if (cached) return cached;
  let result = null;
  try {
    const rpcName = 'reverseGeocode';
    const rpcFn = (typeof window !== 'undefined' && typeof window.API === 'object' && typeof window.API.rpc === 'function')
      ? window.API.rpc.bind(window.API) : null;
    if (rpcFn) {
      result = await rpcFn(rpcName, { lat, lon });
    }
    if (!result || typeof result !== 'object') {
      result = _fallbackReverseGeocode(lat, lon);
    }
  } catch (_) {
    result = _fallbackReverseGeocode(lat, lon);
  }
  if (result && result.name) {
    _revgeocode.put(key, result, REVGEO_TTL);
  }
  return result;
}

function _fallbackReverseGeocode(lat, lon) {
  // Guard: name-only locations can arrive with null coords — the provider
  // now tolerates them, so return the passthrough shape instead of crashing.
  if (typeof lat !== 'number' || !Number.isFinite(lat)
    || typeof lon !== 'number' || !Number.isFinite(lon)) {
    return { lat: lat == null ? null : lat, lon: lon == null ? null : lon, name: null };
  }
  const ws = (typeof window !== 'undefined' && window.__tdWeatherService) || null;
  const provider = (ws && typeof ws.getProvider === 'function') ? ws.getProvider() : null;
  if (provider && typeof provider.reverseGeocode === 'function') {
    return provider.reverseGeocode(lat, lon);
  }
  return { lat, lon, name: null };
}

function getIpLocation() {
  try {
    const ws = (typeof window !== 'undefined' && window.__tdWeatherService) || null;
    if (ws && typeof ws.getIpLocation === 'function') return ws.getIpLocation();
    if (typeof window !== 'undefined' && typeof window.WeatherCoordinator === 'object' && typeof window.WeatherCoordinator.getIpLocation === 'function') {
      return window.WeatherCoordinator.getIpLocation();
    }
  } catch (_) { /* best-effort */ }
  return null;
}

function getHomeLocation() {
  return globalLocationStore.getHomeLocation();
}

function setHomeLocation(coords, name) {
  globalLocationStore.setHomeLocation(coords, name);
}

function clearHome() {
  globalLocationStore.clearHome();
}

function onHomeLocationChange(callback) {
  return globalLocationStore.onChange(callback);
}

function getDestination() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem('td_dest_location');
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}

function setDestination(coords, name) {
  const validated = validateCoords(coords.lat, coords.lon);
  if (!validated.valid) throw new Error('Invalid destination coordinates: ' + (validated.error || ''));
  const entry = { lat: validated.lat, lon: validated.lon, name: name || null, updatedAt: Date.now() };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('td_dest_location', JSON.stringify(entry));
    }
  } catch (_) { /* best-effort */ }
  _emit('destination:changed', entry);
  return entry;
}

function clearDestination() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('td_dest_location');
    }
  } catch (_) { /* best-effort */ }
  _emit('destination:changed', null);
}

function onDestinationChange(callback) {
  return _onEvent('destination:changed', callback);
}

function _emit(event, payload) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalAppEventBus === 'object' && typeof window.globalAppEventBus.emit === 'function') {
      window.globalAppEventBus.emit(event, payload);
    }
  } catch (_) { /* best-effort */ }
}

function _onEvent(event, callback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalAppEventBus === 'object' && typeof window.globalAppEventBus.on === 'function') {
      return window.globalAppEventBus.on(event, callback);
    }
  } catch (_) { /* no-op */ }
  return function () {};
}

async function captureGps(options) {
  const opts = options || {};
  const gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
  if (gpsApi && typeof gpsApi.getFix === 'function') {
    try {
      const fix = await gpsApi.getFix({ timeout: opts.timeout || 10000 });
      return { lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy };
    } catch (err) {
      const msg = err && err.message ? err.message : 'Geolocation error';
      if (msg === 'blocked') throw new Error('User denied geolocation permission');
      if (msg === 'unavailable') throw new Error('Position unavailable');
      if (msg === 'timeout') throw new Error('Geolocation timed out');
      throw err;
    }
  }
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || typeof navigator.geolocation !== 'object') {
    throw new Error('Geolocation API unavailable');
  }
  return new Promise(function (resolve, reject) {
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy });
      },
      function (err) {
        const messages = {
          1: 'User denied geolocation permission',
          2: 'Position unavailable',
          3: 'Geolocation timed out'
        };
        reject(new Error(messages[err.code] || 'Geolocation error: ' + err.message));
      },
      { enableHighAccuracy: opts.enableHighAccuracy !== false, timeout: opts.timeout || 10000, maximumAge: opts.maximumAge || 0 }
    );
  });
}

const LocationCoordinator = {
  resolve,
  validateCoords,
  formatLocation,
  enrichLocation,
  reverseGeocode,
  getIpLocation,
  getHomeLocation,
  setHomeLocation,
  clearHome,
  onHomeLocationChange,
  getDestination,
  setDestination,
  clearDestination,
  onDestinationChange,
  captureGps,
};

export { LocationCoordinator };
