'use strict';

/**
 * PR-A8 — astro RPC domain handler.
 *
 * Owns the celestial-events DATA RPC surface. The transport owns
 * allowlisting, Zod validation, authentication, and response mapping; this
 * module owns the presenter delegation and result shaping.
 *
 * Methods:
 *   - getLunarForecastData: lunar data via LunarPhasePresenter
 *   - getAstroEventsData: celestial-events data via AstroEventsPresenter
 *   - getStarlinkData: Starlink fleet stats / re-entries / passes via
 *     server/services/StarlinkDataService.js (CelesTrak + SGP4)
 *   - getTrackedSatellites: pass predictions for selected tracked satellites
 *
 * The dialog HTML render bridge (showLunarPhaseDialog)
 * is claimed by server/rpc/render.js — the render
 * handler owns dialog markup; this handler owns data shaping.
 */

const ASTRO_METHODS = new Set([
  'getLunarForecastData',
  'getAstroEventsData',
  'getStarlinkData',
  'getTrackedSatellites',
]);

const DEFAULT_COORDS = { lat: 40.41, lon: -3.70 };

function createAstroHandler({ getLunarPresenter, getAstroPresenter, getStarlinkService, getTrackedSatellitesService, logger = console }) {
  if (typeof getLunarPresenter !== 'function') {
    throw new Error('createAstroHandler requires getLunarPresenter().');
  }

  const starlinkService = () => (typeof getStarlinkService === 'function' ? getStarlinkService() : null);
  const trackedSatellitesService = () => (typeof getTrackedSatellitesService === 'function' ? getTrackedSatellitesService() : null);

  const lunarPresenter = () => getLunarPresenter();
  const astroPresenter = () => (typeof getAstroPresenter === 'function' ? getAstroPresenter() : null);

  return {
    canHandle(method) {
      return ASTRO_METHODS.has(method);
    },

    async execute(method, args, _userId) {
      if (!ASTRO_METHODS.has(method)) {
        throw new Error(`Unsupported astro RPC method: ${method}`);
      }

      if (method === 'getLunarForecastData') {
        const presenter = lunarPresenter();
        if (!presenter || typeof presenter.getLunarForecastData !== 'function') {
          throw Object.assign(
            new Error("RPC Method 'getLunarForecastData' not available on the server runtime"),
            { code: 'METHOD_NOT_REGISTERED' }
          );
        }
        const [locationInfo, mode] = args;
        const result = presenter.getLunarForecastData(locationInfo, mode);
        return (result && typeof result === 'object' && !result.error) ? result : { forecast: [], error: 'lunar-forecast-unavailable' };
      }

      if (method === 'getStarlinkData') {
        const [lat = null, lon = null] = args;
        const service = starlinkService();
        if (!service || typeof service.getStarlinkData !== 'function') {
          throw Object.assign(
            new Error("RPC Method 'getStarlinkData' not available on the server runtime"),
            { code: 'METHOD_NOT_REGISTERED' }
          );
        }
        try {
          return await service.getStarlinkData({ lat, lon });
        } catch (e) {
          logger.warn('[astro] getStarlinkData failed:', e && e.message);
          return { error: 'Could not load Starlink data.' };
        }
      }

      if (method === 'getTrackedSatellites') {
        const [lat = null, lon = null] = args;
        const service = trackedSatellitesService();
        if (!service || typeof service.getTrackedSatellites !== 'function') {
          throw Object.assign(
            new Error("RPC Method 'getTrackedSatellites' not available on the server runtime"),
            { code: 'METHOD_NOT_REGISTERED' }
          );
        }
        try {
          return await service.getTrackedSatellites({ lat, lon });
        } catch (e) {
          logger.warn('[astro] getTrackedSatellites failed:', e && e.message);
          return { error: 'Could not load tracked satellite data.' };
        }
      }

      if (method === 'getAstroEventsData') {
        const [locationInfo = null, mode = null, forceRefresh = false] = args;
        try {
          const presenter = astroPresenter();
          if (!presenter || typeof presenter.getForecast !== 'function') {
            throw new Error('AstroEventsPresenter not available');
          }
          const forecast = presenter.getForecast(locationInfo, mode, forceRefresh) || { events: [] };
          return {
            events: Array.isArray(forecast.events) ? forecast.events : [],
            // The computed sky payload (sun/moon positions, twilight and
            // golden/blue-hour windows, moon phase + illumination). Dates arrive
            // as ISO strings. This is the ONLY delivery path to the browser —
            // AstroEventsService is server-only — so keep it in the projection.
            enrichedSky: forecast.enrichedSky || null,
            location: forecast.location || 'Current Location',
            coords: forecast.coords || DEFAULT_COORDS,
            lastUpdated: forecast.lastUpdated || Date.now()
          };
        } catch (e) {
          logger.warn('[astro] getAstroEventsData failed:', e && e.message);
          return { error: 'Could not load celestial events.' };
        }
      }

      throw new Error(`Unsupported astro RPC method: ${method}`);
    },
  };
}

module.exports = {
  ASTRO_METHODS,
  createAstroHandler,
};