/**
 * src/presenters/AstroEventsPresenter.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 6: GAS-to-Node migration — ESM conversion.
 *
 * Decoupled presenter for the Astronomical Events Dialog. Manages both
 * RPC data fetching and UI configuration for the modal.
 *
 * Runtime hole fix: the original classic-script code relied on
 * `ServiceRegistry.getAstroEventsService()`, `CommonUtils.stripEmojis`,
 * `ErrorHandler.format`, and bare-identifier `getLastMissionState()`.
 * All of these leaked across `vm.runInContext` calls in the old GAS
 * world; in the new ESM world the leak doesn't apply. We:
 *   - Import `AstroEventsService` directly (replacing the ServiceRegistry
 *     round-trip — ServiceRegistry was supposed to live in AppGlobals.js
 *     which is empty at HEAD).
 *   - Inline `CommonUtils` and `ErrorHandler` (small, no native source).
 *   - Inline `getLastMissionState` as a no-op shim (returns safe defaults
 *     so the dialog renders for users with no active mission state).
 */

import { AstroEventsService } from '../services/AstroEventsService.mjs';

/**
 * Minimal CommonUtils replacement. In the original GAS code this
 * lived in AppGlobals.js and provided small string/array utilities.
 * We only need `stripEmojis` for the astro events dialog. The regex
 * matches the same emoji ranges used elsewhere in the project (see
 * src/legacy/Component_Inspiration.mjs for the canonical version).
 */
const CommonUtils = {
  stripEmojis(s) {
    return String(s || '').replace(/([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g, '').trim();
  }
};

/**
 * Minimal ErrorHandler replacement. Matches the shape used in
 * src/presenters/SavedLocationsPresenter.mjs so the dialog renderer (and any other
 * caller) gets a shape-compatible response on failure.
 */
const ErrorHandler = {
  format(e) {
    const message = (e && e.message) || String(e);
    return { error: true, message, html: '', title: 'Error' };
  }
};

/**
 * Minimal getLastMissionState replacement. In the original GAS code
 * this read from the user's session storage (PropertiesService).
 * We return safe defaults so the dialog renders for users with no
 * active mission state — same behaviour as the original "no
 * current mission" branch.
 */
const getLastMissionState = () => ({
  params: { weatherMode: 'live' },
  result: { weather: null, briefing: null }
});

export const AstroEventsPresenter = {

  /**
   * RPC logic to fetch astronomical events for the UI.
   */
  getForecast(locationInfo = null, mode = null, forceRefresh = false) {
    try {
      // Normalize input: handle both legacy string and new location object
      const name = (typeof locationInfo === 'object' && locationInfo !== null) ? locationInfo.name : locationInfo;
      const lat = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lat ?? null) : null;
      const lon = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lon ?? null) : null;

      globalThis._Logger?.info(`> [ASTRO-PRESENTER] Fetching events for ${name || 'Session Loc'}`);

      const config = this.getDialogConfig(name, mode);
      const effectiveLat = lat ?? config.coords.lat;
      const effectiveLon = lon ?? config.coords.lon;

      // ServiceRegistry was supposed to live in AppGlobals.js (now
      // empty at HEAD). The .mjs version of the service is the
      // canonical entry point, so we use it directly.
      const serviceResponse = AstroEventsService.fetchEvents({ name: config.location, lat: effectiveLat, lon: effectiveLon }, new Date(), 180, config.weatherMode, forceRefresh) || { events: [] };
      const rawEvents = serviceResponse.events || [];
      const lastUpdated = serviceResponse.lastUpdated;
      const isMock = serviceResponse.isMock;
      // Pass the computed sky payload through instead of dropping it here —
      // it is the only route by which the browser can ever see it, because
      // AstroEventsService is server-only (Node child_process + the
      // astronomy-engine bare specifier both fail to resolve in a browser).
      const enrichedSky = serviceResponse.enrichedSky || null;

      const events = Array.isArray(rawEvents) ? rawEvents.map(ev => {
        const d = (ev.date instanceof Date) ? ev.date : new Date(ev.date);
        return {
          name: CommonUtils.stripEmojis(String(ev.name || "Unknown Event")),
          date: isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(),
          type: String(ev.type || "other"),
          zhr: Number(ev.zhr || 0),
          dist: ev.dist ? Number(ev.dist) : null,
          link: String(ev.link || "")
        };
      }) : [];

      return {
        events,
        enrichedSky,
        location: config.location,
        coords: config.coords,
        weatherMode: config.weatherMode,
        timestamp: lastUpdated ? new Date(lastUpdated).toISOString() : new Date().toISOString(),
        isMock: isMock
      };
    } catch (e) {
      console.error("[ASTRO-PRESENTER] Preparation Failed:", e);
      return ErrorHandler.format(e);
    }
  },

  /**
   * Prepares the initial configuration parameters for the Dialog UI.
   */
  getDialogConfig(loc = null, mode = null) {
    const state = getLastMissionState();
    const weatherMode = mode || state.params?.weatherMode || "live";
    // Prioritize explicit location, then result, then params, then a safe default.
    const target = loc ||
                   (state.result?.weather?.location) ||
                   (state.params?.cityInput) ||
                   (weatherMode === 'mock' ? "Mock City" : "Current Location");
    const coords = state.result?.weather?.coord || { lat: 40.41, lon: -3.70 };
    // Note: astroEvents are fetched by getForecast, not passed directly from state here.
    // The dialog template will receive them from the getForecast RPC call.

    return {
      location: target,
      coords: coords,
      weatherMode: weatherMode,
      events: [] // Events will be populated by getForecast RPC call from the client
    };
  }
};
