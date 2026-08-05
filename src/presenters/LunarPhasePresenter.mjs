/**
 * src/presenters/LunarPhasePresenter.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 6: GAS-to-Node migration — ESM conversion.
 *
 * Decoupled presenter for the Lunar Phase Forecast Dialog. Manages
 * both RPC data fetching and UI configuration for the modal.
 *
 * Runtime hole fix: the original classic-script code relied on
 * `CacheService.getScriptCache()` (GAS shell cache),
 * `Session.getScriptTimeZone()` (GAS session helper),
 * `Utilities.formatDate()` (GAS date utility), `ErrorHandler.format`,
 * and bare-identifier `getLastMissionState()`. All of these leaked
 * across `vm.runInContext` calls in the old GAS world; in the new
 * ESM world the leak doesn't apply. We:
 *   - Import `EnvironmentUtils` directly (the moon-phase / moon-times
 *     helpers live there already).
 *   - Replace `CacheService` with a process-local Map (the shell
 *     cache was a 10-minute TTL; the Map is functionally equivalent
 *     for a single-process Node server).
 *   - Replace `Session.getScriptTimeZone()` with `process.env.TZ` or
 *     'UTC' fallback.
 *   - Replace `Utilities.formatDate(date, tz, 'yyyyMMdd')` with a
 *     minimal native equivalent.
 *   - Inline `ErrorHandler` and `getLastMissionState`.
 *
 * Net effect: this .mjs file references zero GAS globals, so it
 * doesn't depend on `gas-shim.js` for anything. The other 9 .mjs
 * files (from Phase 5 batch 1) still depend on the shim — when
 * those are refactored too, gas-shim.js can shrink to just the
 * HtmlService bridge.
 */

import { EnvironmentUtils } from '../utils/EnvironmentUtils.mjs';
import { createTtlCache } from '../../Utils/Cache.mjs';
import { formatDateYMD } from '../../Utils/Date.mjs';

// ─── Inline replacements for GAS-shim globals ────────────────────────

// Phase 7: in-process memo cache (10-min TTL, matches the original
// GAS shell-cache behaviour for rapid dialog re-opens).
const lunarCache = createTtlCache();

/**
 * Minimal ErrorHandler replacement — matches the shape used in
 * src/presenters/SavedLocationsPresenter.mjs and src/presenters/AstroEventsPresenter.mjs.
 */
const ErrorHandler = {
  format(e) {
    const message = (e && e.message) || String(e);
    return { error: true, message, html: '', title: 'Error' };
  }
};

/**
 * Minimal getLastMissionState replacement — returns safe defaults
 * for users with no active mission state.
 */
const getLastMissionState = () => ({
  params: { weatherMode: 'live' },
  result: { weather: null, briefing: null }
});

// ─── Main export ─────────────────────────────────────────────────────

export const LunarPhasePresenter = {
  // Cache TTL for pre-computed 60-day forecasts. Lunar phase data shifts
  // slowly so a 10-minute shell-cache hit eliminates the in-script 60-day
  // loop on rapid dialog re-opens (pre-population by showLunarPhaseDialog
  // also helps the onload fast-path skip a redundant RPC).
  _CACHE_TTL_S: 600,

  /**
   * RPC logic to generate a detailed 60-day lunar forecast for LunarPhaseDialog.
   * Uses the in-process cache (CacheService shim above) to memoize the heavy
   * 60-day loop keyed on (location, coords, mode, UTC day).
   */
  getLunarForecastData(locationInfo = null, mode = null) {
    try {
      // Normalize input for display consistency
      const name = (typeof locationInfo === 'object' && locationInfo !== null) ? locationInfo.name : locationInfo;

      globalThis._Logger?.info(`> [LUNAR-PRESENTER] Calculating 60-day outlook for ${name || 'Session'} (Dialog 2)`);

      const config = this.getDialogConfig(name, mode);

      // Memo key is stable across rapid dialog re-opens for the same
      // location within the same UTC day. The forecast array is anchored to
      // Date.now() at compute time, so we suffix the key with today's UTC
      // YYYYMMDD — a hit on the next day would otherwise surface yesterday's
      // "Today" highlight (and clip today's index 0 out of the visible
      // window). The cache caps aren't relevant for an in-process Map, but
      // we keep the same key shape for parity with the GAS version.
      const coords = config.coords || {};
      const utcDay = formatDateYMD(new Date(), process.env.TZ || 'UTC', '');
      const memoKey = 'LUNAR_FCST_' + utcDay + '_' + (name || 'default').toString().toLowerCase().replace(/\W+/g, '_')
        + '_' + (coords.lat != null ? Number(coords.lat).toFixed(2) : 'x')
        + '_' + (coords.lon != null ? Number(coords.lon).toFixed(2) : 'x')
        + '_' + (config.weatherMode || 'live');

      try {
        const cached = lunarCache.get(memoKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && Array.isArray(parsed.forecast)) {
            globalThis._Logger?.info(`> [LUNAR-PRESENTER] Cache hit for ${name || 'default'}; skipping 60-day loop`);
            return parsed;
          }
        }
      } catch (e) {
        // Cache lookup is best-effort; fall through to a fresh computation.
        console.warn('[LUNAR-PRESENTER] Memo lookup failed:', e.message);
      }

      const forecast = [];
      const nowTs = Math.floor(Date.now() / 1000);

      for (let i = 0; i < 60; i++) {
        const dt = nowTs + (i * 86400);
        const date = new Date(dt * 1000);
        const phase = EnvironmentUtils.calculateMoonPhase(dt);
        const moonTimes = EnvironmentUtils.getMoonTimes(phase);

        forecast.push({
          date: date.toISOString(),
          day: date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          weekday: date.toLocaleDateString('en-GB', { weekday: 'short' }),
          phase: phase,
          phaseName: EnvironmentUtils.getMoonPhaseName(phase),
          emoji: EnvironmentUtils.getMoonEmoji(phase),
          moonrise: moonTimes.moonrise,
          moonset: moonTimes.moonset,
          isBright: EnvironmentUtils.isHighAmbientLight(phase)
        });
      }

      const result = {
        forecast,
        location: config.location,
        coords: config.coords,
        weatherMode: config.weatherMode,
        timestamp: new Date().toISOString()
      };

      try {
        lunarCache.put(memoKey, JSON.stringify(result), this._CACHE_TTL_S);
      } catch (e) {
        // Caching failure is non-fatal — the caller still gets the fresh result.
        console.warn('[LUNAR-PRESENTER] Memo write failed:', e.message);
      }

      return result;
    } catch (e) {
      console.error("[LUNAR-PRESENTER] Preparation Failed (Dialog 2):", e);
      return ErrorHandler.format(e);
    }
  },

  /**
   * Prepares the initial configuration parameters for the Dialog UI.
   */
  getDialogConfig(loc = null, mode = null) {
    const state = getLastMissionState();
    const weatherMode = mode || state.params?.weatherMode || "live";
    const target = loc ||
                   (state.result?.weather?.location) ||
                   (state.params?.cityInput) ||
                   (weatherMode === 'mock' ? "🧪 Mock City" : "Selected Location");
    const coords = state.result?.weather?.coord || state.result?.briefing?.locationDetails || { lat: 40.41, lon: -3.70 };
    const events = state.result?.weather?.astroEvents || [];

    return {
      location: target,
      coords: coords,
      weatherMode: weatherMode,
      events: events
    };
  }
};
