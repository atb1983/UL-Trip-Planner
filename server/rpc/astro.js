'use strict';

/**
 * PR-A8 — astro RPC domain handler.
 *
 * Owns the lunar-forecast RPC surface. The transport owns allowlisting,
 * Zod validation, authentication, and response mapping; this module owns
 * the presenter delegation and result shaping.
 *
 * Migration note: `getLunarForecastData` was previously inventoried in the
 * legacy VM-context bridge (server/rpc/legacy.js) with status `missing` —
 * only the `LunarPhasePresenter` OBJECT is mirrored onto context/globalThis
 * by the boot MIGRATED_FILES loop, never a bare `context.getLunarForecastData`
 * function, so the legacy dispatcher failed closed with
 * METHOD_NOT_REGISTERED on every call (a live bug: LunarForecastPanel and
 * LunarPhaseDialog both call this RPC). The presenter is synchronous
 * (memo cache is an in-process Map), so the handler returns its result
 * directly with no await needed.
 */

const ASTRO_METHODS = new Set([
  'getLunarForecastData',
]);

function createAstroHandler({ getLunarPresenter }) {
  if (typeof getLunarPresenter !== 'function') {
    throw new Error('createAstroHandler requires getLunarPresenter().');
  }

  return {
    canHandle(method) {
      return ASTRO_METHODS.has(method);
    },

    async execute(method, args, _userId) {
      if (!ASTRO_METHODS.has(method)) {
        throw new Error(`Unsupported astro RPC method: ${method}`);
      }

      if (method === 'getLunarForecastData') {
        const presenter = getLunarPresenter();
        if (!presenter || typeof presenter.getLunarForecastData !== 'function') {
          throw Object.assign(
            new Error("RPC Method 'getLunarForecastData' not available on the server runtime"),
            { code: 'METHOD_NOT_REGISTERED' }
          );
        }
        // (locationInfo, mode) — both optional; the presenter resolves its
        // own fallbacks (mission state / Madrid defaults) exactly as the
        // showLunarPhaseDialog render bridge does. Same call shape the
        // client sends: (locInfoObject, 'live') or (locationString, mode).
        const [locationInfo, mode] = args;
        const result = presenter.getLunarForecastData(locationInfo, mode);
        return (result && typeof result === 'object' && !result.error) ? result : { forecast: [], error: 'lunar-forecast-unavailable' };
      }

      throw new Error(`Unsupported astro RPC method: ${method}`);
    },
  };
}

module.exports = {
  ASTRO_METHODS,
  createAstroHandler,
};
