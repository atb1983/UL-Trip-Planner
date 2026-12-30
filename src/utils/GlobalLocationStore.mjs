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
  // Always re-read storage: the canonical keys can be written by surfaces
  // outside this store (Login restore via globalSyncUserPreferences writes
  // localStorage directly and emits location:changed with an empty payload,
  // legacy writers, cross-tab). A stale module-load-time cache would make
  // store consumers (widgets, panels) return the pre-restore value forever.
  // Two getItem calls per read are negligible vs. the staleness bug.
  _readStorage();
  if (!_coords) _readLegacy();
  if (!_coords) return null;
  return { coords: _coords, name: _name };
}

/**
 * getHomeLocationFlat() — canonical three-tier home-location lookup.
 * Returns { lat, lon, name } | null so widget consumers don't each
 * need to inline the same 30-line fallback chain. Shared by PitchWidget,
 * ForecastWidget, MapWidget, and any future widget that needs home coords.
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

/**
 * stripGeocoderFallbackName(name) — drop the internal fallback marker the
 * server stores when reverse-geocoding fails ("(no-server-geocoder) 38.9839,
 * -3.9305") so the wrapped coordinate pair can be shown on its own.
 * That token is internal: it must never reach a user-facing label.
 */
function stripGeocoderFallbackName(name) {
  return String(name == null ? '' : name).trim().replace(/^\(no-server-geocoder\)\s*/i, '').trim();
}

/**
 * isCoordLikeName(name) — true when a location "name" is really just its
 * coordinates ("38.9839, -3.9305"), i.e. no friendly place name was ever
 * resolved. This is the canonical predicate: the topbar location badge
 * (ChromeMounts), the set-location picker, MapPanel and this store must all
 * agree on what counts as a coordinate label — otherwise a surface treats a
 * bare coordinate pair as a place name (the Map widget painted its initial
 * `3` from "38.9838, …" on the dashboard pin).
 */
function isCoordLikeName(name) {
  var s = stripGeocoderFallbackName(name);
  if (!s) return false;
  return /^-?\d{1,3}(?:\.\d+)?\s*[°\s]?\s*[,;]\s*-?\d{1,3}(?:\.\d+)?\s*[°\s]?$/.test(s);
}

/**
 * placeLabel(name) — the location string a surface may show as a place NAME.
 * Returns '' when there is no real name (empty or a coordinate fallback), so
 * callers fall back to their own generic copy ("Current location") or glyph
 * instead of echoing coordinates or a digit as if they named a place.
 */
function placeLabel(name) {
  var s = stripGeocoderFallbackName(name);
  return isCoordLikeName(s) ? '' : s;
}

// The name the home base is CALLED, as opposed to where it is.
//
// Four surfaces were answering this independently and disagreeing: the topbar
// badge and its banner hint returned `loc.name` raw, the dashboard returned
// `loc.name` and otherwise a ROUNDED COORDINATE STRING as if it were a label
// ("38.9, -3.9"), and the trip designer matched a home by coordinate proximity
// and printed "My location" (now "Home base"). A home base whose name was never
// resolved is a
// legitimate stored state (§ isCoordLikeName), so the shared answer is a
// three-step rule every surface now asks for:
//
//   1. NO home base at all → '' — the caller shows its "Set location" CTA.
//      Saying "Home" here would be a claim about nothing; this distinction is
//      load-bearing, because a surface uses an empty label to decide between
//      "you have a home, it is called Home" and "you have not set one".
//   2. a home with a resolved place name → that name.
//   3. a home WITHOUT a name (its stored name is a coordinate pair) → the
//      caller's own localized fallback, e.g. "Home" / "Casa". The store holds
//      no copy, so the word is the surface's to pass.
//   4. never a coordinate string, in any branch.
//
// The i18n key is the caller's to pass, so a surface that wants "Base camp"
// says so rather than inheriting one hardcoded English word.
function homeLabel(opts) {
  opts = opts || {};
  var loc = getHomeLocationFlat();
  if (!loc) return '';
  var name = placeLabel(loc.name);
  if (name) return name;
  return String(opts.fallback || '');
}

// Is this point the home base? The trip designer asked this with its own
// tolerance, and a surface holding a raw coordinate string needs it to label
// that string as the home instead of printing numbers. The tolerance is the
// 2-decimal DISPLAY precision, so a picker-verified home (38.9839, -3.9306)
// still matches a raw "38.9840, -3.9306". One home base, so one comparison.
function isHomeCoords(lat, lon) {
  var loc = getHomeLocationFlat();
  if (!loc || typeof loc.lat !== 'number' || typeof loc.lon !== 'number') return false;
  if (typeof lat !== 'number' || typeof lon !== 'number') return false;
  if (!isFinite(lat) || !isFinite(lon)) return false;
  return Math.abs(loc.lat - lat) < 0.005 && Math.abs(loc.lon - lon) < 0.005;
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

  // Account persistence: the canonical keys are also mirrored to the
  // server's user preferences (best-effort) so a returning user gets their
  // home location back after Login clears owned localStorage keys on boot
  // (Login.html clearLocalStoragePreservingLocale). Restore happens at shell
  // boot through globalSyncUserPreferences (PluginsManager.html), which
  // writes every server-side preference key back into localStorage.
  // Mirrors the tier/plugin-flags pattern: localStorage is the floor, the
  // POST is the ceiling, failures are silent and self-heal on the next save.
  _persistHomeToServer();

  if (typeof window !== 'undefined' && window.globalAppEventBus) {
    window.globalAppEventBus.emit('location:changed', { coords: _coords, name: _name });
  }
}

// Best-effort server-side mirror of the home location through the existing
// /api/auth/preferences seam (rate-limited, per-user, CSRF origin-guarded).
// The keys are stored as the same flat strings the localStorage layer uses,
// so globalSyncUserPreferences' Object.keys write-back restores them 1:1.
function _persistHomeToServer() {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  if (!_coords) return;
  var prefs = {};
  try {
    prefs[HOME_COORDS_KEY] = JSON.stringify({ lat: _coords.lat, lon: _coords.lon });
    if (_name) prefs[HOME_NAME_KEY] = String(_name);
  } catch (_) { return; }
  try {
    window.fetch('/api/auth/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ preferences: prefs })
    }).catch(function () { /* server unreachable — localStorage is the floor */ });
  } catch (_) { /* fetch may not exist / blocked in sandboxed test envs */ }
}

var _homeNameResolveInFlight = false;
function _locT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) {}
  return fallback;
}

function resolveHomeLocationNameInBackground(opts) {
  opts = opts || {};
  if (_homeNameResolveInFlight) return Promise.resolve({ ok: false, reason: 'busy' });
  var loc = getHomeLocationFlat();
  if (!loc || typeof loc.lat !== 'number' || typeof loc.lon !== 'number') {
    return Promise.resolve({ ok: false, reason: 'no-coords' });
  }
  var currentName = String(loc.name || '');
  if (!isCoordLikeName(currentName) && stripGeocoderFallbackName(currentName)) {
    return Promise.resolve({ ok: false, reason: 'already-named' });
  }
  if (typeof window === 'undefined' || !window.API || typeof window.API.rpc !== 'function') {
    return Promise.resolve({ ok: false, reason: 'no-api' });
  }
  _homeNameResolveInFlight = true;
  var progress = (typeof window !== 'undefined' && window.DiscoveryPanel && typeof window.DiscoveryPanel.showBackgroundProgress === 'function')
    ? window.DiscoveryPanel.showBackgroundProgress.bind(window.DiscoveryPanel)
    : null;
  if (progress) {
    try {
      progress(_locT('location.home.resolve.progress', 'Updating home location name…'), {
        sub: _locT('location.home.resolve.sub', 'Using OpenWeather reverse lookup'),
        percent: 20
      });
    } catch (_) {}
  }
  return Promise.resolve(window.API.rpc('reverseGeocode', { lat: loc.lat, lon: loc.lon }))
    .then(function (res) {
      var name = res && typeof res.name === 'string' ? String(res.name).trim() : '';
      var latest = getHomeLocationFlat();
      if (!latest || Math.abs(latest.lat - loc.lat) > 0.0001 || Math.abs(latest.lon - loc.lon) > 0.0001) {
        if (progress) try { progress(_locT('location.home.resolve.moved', 'Home location changed — skipped name update.'), { state: 'error', percent: 100, sub: '' }); } catch (_) {}
        return { ok: false, reason: 'moved' };
      }
      if (!name || isCoordLikeName(name) || /^unknown/i.test(name)) {
        if (progress) try { progress(_locT('location.home.resolve.unresolved', 'Could not resolve home location name yet.'), { state: 'error', percent: 100, sub: _locT('location.home.resolve.manual', 'You can still set it manually.') }); } catch (_) {}
        return { ok: false, reason: 'unresolved' };
      }
      setHomeLocation({ lat: loc.lat, lon: loc.lon }, name);
      if (progress) try { progress(_locT('location.home.resolve.done', 'Home location updated to {name}.').replace('{name}', name), { state: 'success', percent: 100, sub: '' }); } catch (_) {}
      try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new Event('homeLocationChanged'));
        }
      } catch (_) {}
      return { ok: true, name: name };
    })
    .catch(function () {
      if (progress) try { progress(_locT('location.home.resolve.failed', 'Could not resolve home location name.'), { state: 'error', percent: 100, sub: '' }); } catch (_) {}
      return { ok: false, reason: 'error' };
    })
    .finally(function () { _homeNameResolveInFlight = false; });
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
  stripGeocoderFallbackName,
  isCoordLikeName,
  placeLabel,
  homeLabel,
  isHomeCoords,
  setHomeLocation,
  resolveHomeLocationNameInBackground,
  onChange
};

if (typeof window !== 'undefined') {
  window.globalLocationStore = globalLocationStore;
  window.globalResolveHomeLocationNameInBackground = resolveHomeLocationNameInBackground;
}
