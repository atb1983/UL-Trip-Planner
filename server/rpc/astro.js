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
 *
 * The dialog HTML render bridges (showAstroEventsDialog /
 * showLunarPhaseDialog) are claimed by server/rpc/render.js — the render
 * handler owns dialog markup; this handler owns data shaping.
 */

const ASTRO_METHODS = new Set([
  'getLunarForecastData',
  'getAstroEventsData',
]);

const DEFAULT_COORDS = { lat: 40.41, lon: -3.70 };

function createAstroHandler({ getLunarPresenter, getAstroPresenter, logger = console }) {
  if (typeof getLunarPresenter !== 'function') {
    throw new Error('createAstroHandler requires getLunarPresenter().');
  }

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