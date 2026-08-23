/**
 * WeatherDemoState — single source of truth for weather demo mode.
 * =================================================================
 *
 * Before this module, the "is weather in demo mode?" question was
 * duplicated across 8+ widgets (WeatherTimelineWidget, AlpineConditionsWidget,
 * ScoreWidget, PitchWidget, ForecastWidget, InsightsWidget, GearPackCore,
 * ActiveTripFullWidget) and ActiveTripView (`atIsWeatherDemo`). Each had
 * its own `_isDemoMode()` function that called
 * `window.PluginKeyAvailability.computeStatus('weather')` — same logic,
 * copy-pasted. The demo weather scenario was also read from two different
 * localStorage keys (`td_demo_weather_scenario` and `mock_scenario`)
 * depending on the call site.
 *
 * This module consolidates:
 *   1. isWeatherDemo()        — the single isDemo flag (reads PKA)
 *   2. getDemoScenario()       — the current demo weather scenario
 *   3. setDemoScenario(name)  — persist a scenario choice
 *   4. getDemoWeatherData(loc, scenario) — MockWeatherProvider data
 *   5. getDemoBadgeHTML()     — the canonical demo badge markup
 *
 * Consumers should call these instead of reaching into PKA or localStorage
 * directly. The old `_isDemoMode()` functions in widgets can now delegate
 * to `WeatherDemoState.isWeatherDemo()`.
 *
 * This is a plain ESM module (per §8 of AGENTS.md: services do NOT attach
 * to window). It is mirrored to public/js/services/ and consumed via real
 * imports. The module-level state is initialized lazily on first call.
 */

import { MockWeatherProvider } from './weather-providers/MockWeatherProvider.mjs';

// ── Scenario catalog ──────────────────────────────────────────────────

/**
 * The canonical demo weather scenarios, matching MockWeatherProvider's
 * internal aliases. Each entry has the canonical key + a human label.
 */
export const DEMO_SCENARIOS = [
  { key: 'clear',   label: 'Clear',      icon: '☀️',  desc: 'Baseline with passing clouds' },
  { key: 'bad',     label: 'Rainy',      icon: '🚨',  desc: 'Intermittent rain cells' },
  { key: 'cold',    label: 'Cold/Snow',  icon: '❄️',  desc: 'Freezing temps, snow showers' },
  { key: 'windy',   label: 'Windy',      icon: '💨',  desc: 'Strong sustained winds' },
  { key: 'heat',    label: 'Heatwave',   icon: '🔥',  desc: 'Extreme heat (38°C peak)' },
  { key: 'extreme', label: 'Storm',      icon: '⛈️',  desc: 'Severe thunderstorm' },
  { key: 'night',   label: 'Night',      icon: '🌙',  desc: 'Cold + clear, starts at night' },
];

const VALID_KEYS = DEMO_SCENARIOS.map(function (s) { return s.key; });

// ── localStorage keys ──────────────────────────────────────────────────
// `td_demo_weather_scenario` is the canonical weather-specific key.
// `mock_scenario` is the legacy onboarding/sandbox key that was overloaded
// with broader state (no-location, missing-key, etc.) — we read it as a
// fallback for backwards compatibility but always WRITE to the canonical
// weather key so future consumers get a clean signal.

  const LS_CANONICAL = 'td_demo_weather_scenario';
  const LS_LEGACY = 'mock_scenario';
  const LS_TOPBAR = 'td_weather_mock_scenario';

// ── Cached mock provider instance ───────────────────────────────────────
let _mockProvider = null;

function _getMockProvider() {
  if (!_mockProvider) _mockProvider = new MockWeatherProvider();
  return _mockProvider;
}

// ── Internal helpers ────────────────────────────────────────────────────

function _readLS(key) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch (_) { /* localStorage unavailable */ }
  return null;
}

function _writeLS(key, val) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, val);
    }
  } catch (_) { /* localStorage unavailable */ }
}

function _isValidScenario(key) {
  return key && VALID_KEYS.indexOf(key) !== -1;
}

/**
 * Stable deterministic hash from a location key string.
 * Used to pick a consistent default scenario when the user
 * hasn't explicitly chosen one (so the same location always
 * shows the same demo weather — no random reshuffling on refresh).
 */
function _hashLocation(locKey) {
  const str = locKey || 'default';
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0; // 32-bit clamp
  }
  return Math.abs(hash);
}

// ── Public API ──────────────────────────────────────────────────────────

export const WeatherDemoState = {

  /**
   * Is the weather plugin in demo mode?
   *
   * Returns true when the OpenWeather API key is missing or the weather
   * plugin is explicitly in demo/mock mode. This is the SINGLE source of
   * truth — widget `_isDemoMode()` functions should delegate here.
   *
   * Detection path: PluginKeyAvailability.computeStatus('weather')
   * (reads the server status DTO — never raw credentials).
   *
   * @returns {boolean}
   */
  isWeatherDemo() {
    try {
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        return !!(st && (st.available === false || st.demo === true));
      }
    } catch (_) { /* seam unavailable — treat as live */ }
    return false;
  },

  /**
   * Get the currently selected demo weather scenario.
   *
   * Resolution order:
   *   1. Canonical `td_demo_weather_scenario` localStorage key
   *   2. Legacy `mock_scenario` localStorage key (if it maps to a valid
   *      weather scenario — not a broader state like "no-location")
   *   3. Deterministic hash from the location key (stable per-location)
   *   4. 'clear' as the final fallback
   *
   * @param {string} [locKey] — location key for deterministic fallback
   * @returns {string} one of VALID_KEYS
   */
  getDemoScenario(locKey) {
    // 0. Topbar dropdown override (highest priority — selected scenario
    //    is persisted under td_weather_mock_scenario by the mock selector
    //    in ChromeMounts.mjs). 'live' is not a valid weather scenario, so
    //    it falls through to the canonical/legacy keys below.
    var topbar = _readLS(LS_TOPBAR);
    if (_isValidScenario(topbar)) return topbar;

    // 1. Canonical weather key
    var sc = _readLS(LS_CANONICAL);
    if (_isValidScenario(sc)) return sc;

    // 2. Legacy key (only if it's a valid weather scenario, not a state)
    var legacy = _readLS(LS_LEGACY);
    if (_isValidScenario(legacy)) return legacy;

    // 3. Deterministic per-location fallback
    if (locKey) {
      return VALID_KEYS[_hashLocation(locKey) % VALID_KEYS.length];
    }

    // 4. Final fallback
    return 'clear';
  },

  /**
   * True when a demo weather scenario has been explicitly persisted — the
   * canonical key or a legacy key holding a valid weather scenario
   * ('clear' counts as an explicit choice). The load-time bootstrap uses
   * this to avoid re-randomizing over a user's explicit pick.
   *
   * @returns {boolean}
   */
  hasPersistedScenario() {
    return !!(_isValidScenario(_readLS(LS_TOPBAR)) || _isValidScenario(_readLS(LS_CANONICAL)) || _isValidScenario(_readLS(LS_LEGACY)));
  },

  /**
   * Persist a demo weather scenario choice.
   * Writes to the canonical `td_demo_weather_scenario` key only.
   *
   * @param {string} scenario — must be one of DEMO_SCENARIOS keys
   * @returns {boolean} true if the scenario was valid and saved
   */
  setDemoScenario(scenario) {
    if (!_isValidScenario(scenario)) return false;
    _writeLS(LS_CANONICAL, scenario);
    try {
      if (typeof globalThis !== 'undefined' && globalThis.WeatherInteractor && typeof globalThis.WeatherInteractor.clearCache === 'function') {
        globalThis.WeatherInteractor.clearCache();
      }
    } catch (_) {}
    return true;
  },

  /**
   * Get demo weather data from the MockWeatherProvider.
   *
   * This is the single entry point for fetching synthetic weather data
   * when live data is unavailable. The MockWeatherProvider generates a
   * deterministic 120-hour (5-day) hourly forecast for the given scenario.
   *
   * The returned shape is the raw { current, forecast } from the mock
   * provider — it still needs to go through WeatherInteractor._normalize()
   * to become the canonical trip-planner data structure. Consumers that
   * need normalized data should call WeatherService.getWeatherData() with
   * weatherMode='mock' instead (which internally falls back to this path).
   *
   * @param {string} [locKey] — location key for deterministic scenario
   * @param {string} [scenario] — override scenario (defaults to getDemoScenario)
   * @returns {{current: Object, forecast: Object}|null} raw mock data
   */
  getDemoWeatherData(locKey, scenario) {
    var sc = scenario || this.getDemoScenario(locKey);
    return _getMockProvider().fetch(locKey, sc);
  },

  /**
   * Get the MockWeatherProvider instance (for formatSlot etc.).
   * @returns {MockWeatherProvider}
   */
  getMockProvider() {
    return _getMockProvider();
  },

  /**
   * Reset demo state. Clears the canonical localStorage key.
   * Does NOT clear the legacy key (owned by broader sandbox state).
   */
  reset() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(LS_CANONICAL);
      }
    } catch (_) { /* localStorage unavailable */ }
  },

  /**
   * Pick a random demo scenario (excluding 'clear') and persist it as the
   * global override. All surfaces that consume WeatherDemoState will now
   * show the same unified scenario until the user picks a specific one
   * or resets.
   *
   * @returns {string} the chosen scenario key
   */
  setRandomDemoScenario() {
    var keys = VALID_KEYS.filter(function (k) { return k !== 'clear'; });
    var pick = keys[Math.floor(Math.random() * keys.length)];
    this.setDemoScenario(pick);
    return pick;
  },

  /**
   * Get the demo scenario catalog (for UI selectors).
   * @returns {Array<{key: string, label: string, icon: string, desc: string}>}
   */
  getScenarioCatalog() {
    return DEMO_SCENARIOS;
  },

  // ── Constants exposed for consumers ──
  STORAGE_KEY: LS_CANONICAL,
  LEGACY_STORAGE_KEY: LS_LEGACY,
};

export default WeatherDemoState;

// ── Server/global mirror ────────────────────────────────────────────────
if (typeof globalThis !== 'undefined') {
  globalThis.WeatherDemoState = WeatherDemoState;
}
