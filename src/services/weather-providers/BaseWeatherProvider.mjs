/**
 * BaseWeatherProvider — P6.0 PR-N — abstract base for all weather providers.
 * =========================================================================
 *
 * Extracted from src/services/WeatherService.mjs (was Phase 24+ in the
 * same file as the concrete implementations). Now a standalone class
 * that future providers can extend without importing WeatherService.mjs
 * (which keeps the WeatherInteractor orchestration logic isolated).
 *
 * The base class throws on unimplemented methods so subclasses MUST
 * provide their own implementations. The static source check in
 * weather-providers.tests.js verifies this contract by attempting to
 * instantiate + call the methods and asserting the loud-failure.
 *
 * Contract (mirrors IWeatherProvider.mjs):
 *   - fetch(location)        — throws (subclass implements)
 *   - formatSlot(match, isRealTime) — throws (subclass implements)
 *   - reverseGeocode(lat, lon) — default fallback returns formatted
 *     "lat, lon" string. Subclasses can override for real geocoding.
 */

export class BaseWeatherProvider {
  /**
   * Fetch raw weather data for a location.
   * @param {string|Object} location - City name or {name, lat, lon} object
   * @returns {{current: Object, forecast: Object}|null} null when disabled
   */
  fetch(location) {
    throw new Error("Method 'fetch()' must be implemented.");
  }

  /**
   * Normalize a raw forecast block to the canonical WeatherSlot shape.
   * @param {Object} match - Raw OWM-shaped forecast block (or mock equivalent)
   * @param {boolean} [isRealTime=false] - True for current-conditions blocks
   * @returns {import('./IWeatherProvider.mjs').WeatherSlot}
   */
  formatSlot(match, isRealTime) {
    throw new Error("Method 'formatSlot()' must be implemented.");
  }

  /**
   * Reverse geocode lat/lon to a human-readable location name.
   * Default fallback returns the formatted "lat, lon" string when no
   * real geocoding is available.
   *
   * @param {number} lat
   * @param {number} lon
   * @returns {string}
   */
  reverseGeocode(lat, lon) {
    // Guard: callers can pass a name-only location whose coords are null
    // (e.g. a stored home with lat: null). Never crash on `lat.toFixed`.
    if (typeof lat !== 'number' || !Number.isFinite(lat)
      || typeof lon !== 'number' || !Number.isFinite(lon)) {
      return 'Unknown Location';
    }
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.BaseWeatherProvider = BaseWeatherProvider;
}