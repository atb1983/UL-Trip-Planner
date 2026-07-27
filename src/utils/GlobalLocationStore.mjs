/**
 * GlobalLocationStore — central state + pub/sub for home location.
 * ================================================================
 *
 * Owns the canonical localStorage keys (`user_location_coords`,
 * `user_location_name`) and broadcasts every mutation through
 * `globalAppEventBus.emit('location:changed', ...)`. Also listens
 * for the native `storage` event so cross-tab writes refresh
 * current-tab subscribers.
 *
 * Pattern: emits on the generic AppEventBus so any consumer can
 * listen without importing this module or knowing about it.
 *
 * Legacy `td_home_location` is READ as fallback (one-way migration)
 * but is NEVER written by this store — writers keep the canonical
 * keys as the source of truth.
 *
 * Tests: none yet (follow-up PR).
 */

const HOME_COORDS_KEY = 'user_location_coords';
const HOME_NAME_KEY = 'user_location_name';
const LEGACY_KEY = 'td_home_location';

let _coords = null;
let _name = '';

function _readStorage() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(HOME_COORDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.lat === 'number' && (typeof parsed.lon === 'number' || typeof parsed.lng === 'number')) {
        _coords = { lat: parsed.lat, lon: parsed.lon || parsed.lng };
      }
    }
    const name = window.localStorage.getItem(HOME_NAME_KEY);
    if (name !== null) _name = String(name);
  } catch (_) { /* best-effort */ }
}

function _readLegacy() {
  if (_coords) return;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(LEGACY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.lat === 'number') {
        _coords = { lat: parsed.lat, lon: parsed.lon || parsed.lng };
        if (!_name) _name = String(parsed.city || parsed.name || '');
      }
    }
  } catch (_) { /* swallow */ }
}

function getHomeLocation() {
  if (!_coords) _readStorage();
  if (!_coords) _readLegacy();
  if (!_coords) return null;
  return { coords: _coords, name: _name };
}

/**
 * getHomeLocationFlat() — canonical three-tier home-location lookup.
 * Returns { lat, lon, name } | null so widget consumers don't each
 * need to inline the same 30-line fallback chain. Shared by PitchWidget,
 * ForecastWidget, MapWidget, DiscoveryRotorWidget, FavouritesRotorWidget,
 * TodayWeatherWidget, and any future widget that needs home coords.
 */
function getHomeLocationFlat() {
  try {
    var loc = getHomeLocation();
    if (loc && loc.coords && typeof loc.coords.lat === 'number') {
      return { lat: loc.coords.lat, lon: loc.coords.lon || loc.coords.lng, name: loc.name || '' };
    }
  } catch (_) {}
  return null;
}

function setHomeLocation(coords, name) {
  if (!coords || typeof coords.lat !== 'number' || typeof coords.lon !== 'number') return;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(HOME_COORDS_KEY, JSON.stringify({ lat: coords.lat, lon: coords.lon }));
      if (name !== undefined && name !== null) {
        window.localStorage.setItem(HOME_NAME_KEY, String(name));
        _name = String(name);
      }
    }
  } catch (_) { /* best-effort */ }
  _coords = { lat: coords.lat, lon: coords.lon };

  if (typeof window !== 'undefined' && window.globalAppEventBus) {
    window.globalAppEventBus.emit('location:changed', { coords: _coords, name: _name });
  }
}

function onChange(callback) {
  if (typeof window !== 'undefined' && window.globalAppEventBus) {
    return window.globalAppEventBus.on('location:changed', callback);
  }
  return function _noop() {};
}

function _setupCrossTabSync() {
  if (typeof window === 'undefined' || !window.addEventListener) return;
  window.addEventListener('storage', function(e) {
    if (!e || !e.key) return;
    if (e.key === HOME_COORDS_KEY || e.key === HOME_NAME_KEY || e.key === LEGACY_KEY) {
      const prevCoords = _coords;
      const prevName = _name;
      _readStorage();
      if (!_coords) _readLegacy();
      if (_coords !== prevCoords || _name !== prevName) {
        if (typeof window !== 'undefined' && window.globalAppEventBus) {
          window.globalAppEventBus.emit('location:changed', { coords: _coords, name: _name, crossTab: true, key: e.key });
        }
      }
    }
  });
}

_readStorage();
_setupCrossTabSync();

export const globalLocationStore = {
  getHomeLocation,
  getHomeLocationFlat,
  setHomeLocation,
  onChange
};

if (typeof window !== 'undefined') {
  window.globalLocationStore = globalLocationStore;
}
