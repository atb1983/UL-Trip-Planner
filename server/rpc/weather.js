'use strict';

/**
 * PR-A8 slice 7 — weather RPC domain handler.
 *
 * Migrated `getCurrentWeather` + `getWeatherForecast` out of the legacy
 * VM-context bridge (server/server.js Phase 141 guarded blocks) into a real
 * domain handler. Implementation is transcribed verbatim from the live
 * server.js bridges so behavior is preserved exactly:
 *
 *   - Both read through the boot-time WeatherService
 *     (context.ServiceRegistry.getWeatherService()).
 *   - `getCurrentWeather` returns the flattened current-day shape the
 *     dashboard widgets consume (null when the live provider is disabled so
 *     the client can render the API-key CTA).
 *   - `getWeatherForecast` returns the full normalized payload (data || null).
 */

const WEATHER_METHODS = new Set([
  'getCurrentWeather',
  'getWeatherForecast',
  // OpenWeather capability expansion (user request): air-quality readings
  // (data/2.5/air_pollution) and the 16-day daily forecast
  // (data/2.5/forecast/daily?cnt=16) are served through the same
  // WeatherService → provider seam, so the browser never sees the key.
  'getAirPollution',
  'getDailyForecast16',
  // Which weather SOURCES this server can actually serve. The Weather
  // settings panel (src/panels/WeatherConfigPanel.mjs) calls this before
  // offering 'weathernext', so a user cannot select a source that would
  // silently answer with the demo payload.
  'getWeatherSources',
]);

function createWeatherHandler({ getWeatherService, getWeatherNextProvider, logger = console }) {
  if (typeof getWeatherService !== 'function') {
    throw new Error('createWeatherHandler requires getWeatherService().');
  }

  function getCurrentWeather(locationInfo, mode, forceRefresh) {
    try {
      const effectiveMode = mode || 'live';
      const refresh = forceRefresh === true;
      const weatherService = getWeatherService();
      const data = weatherService.getWeatherData(
        locationInfo, refresh, effectiveMode, 'day', 0
      );
      if (!data) return null;
      const current = data.current || {};
      const firstDay = (data.days && data.days[0]) || {};
      return {
        location: data.location || (typeof locationInfo === 'object' ? locationInfo.name : locationInfo) || 'Current Location',
        dt: current.dt || data.dt,
        temp: current.temp,
        feel: current.feel,
        wind: current.wind,
        windDeg: current.windDeg,
        humidity: current.humidity,
        rain: current.rain != null ? current.rain : 0,
        uvi: current.uvi,
        condition: current.condition,
        clouds: current.clouds,
        thermalIcon: current.thermalIcon,
        sunrise: data.sunrise || firstDay.sunrise,
        sunset: data.sunset || firstDay.sunset,
        moonrise: data.moonrise || firstDay.moonrise,
        moonset: data.moonset || firstDay.moonset,
        isNight: !!data.isNight,
        // The Conditions Preview must know mock vs live — the weather
        // service marks demo payloads (missing key / mock mode) so the
        // client can show the Demo badge instead of "Live".
        isDemo: !!data.isDemo,
        lastUpdatedRaw: data.lastUpdatedRaw || (current.dt ? current.dt * 1000 : Date.now()),
        lastUpdated: data.lastUpdated || 'N/A'
      };
    } catch (e) {
      logger.warn('[weather] getCurrentWeather failed:', e && e.message);
      return null;
    }
  }

  function getWeatherForecast(locationInfo, mode, forceRefresh) {
    try {
      const effectiveMode = mode || 'live';
      const refresh = forceRefresh === true;
      const weatherService = getWeatherService();
      const mockScenario = (locationInfo && typeof locationInfo.mockScenario === 'string') ? locationInfo.mockScenario : 'clear';
      const data = weatherService.getWeatherData(
        locationInfo, refresh, effectiveMode, 'day', 0, 'gt18', mockScenario
      );
      return data || null;
    } catch (e) {
      logger.warn('[weather] getWeatherForecast failed:', e && e.message);
      return null;
    }
  }

  function getAirPollution(lat, lon) {
    try {
      const weatherService = getWeatherService();
      if (!weatherService || typeof weatherService.airPollution !== 'function') return null;
      return weatherService.airPollution(lat, lon) || null;
    } catch (e) {
      logger.warn('[weather] getAirPollution failed:', e && e.message);
      return null;
    }
  }

  function getDailyForecast16(lat, lon) {
    try {
      const weatherService = getWeatherService();
      if (!weatherService || typeof weatherService.dailyForecast16 !== 'function') return null;
      return weatherService.dailyForecast16(lat, lon) || null;
    } catch (e) {
      logger.warn('[weather] getDailyForecast16 failed:', e && e.message);
      return null;
    }
  }

  /**
   * Availability of each weather source on THIS server. `live` is the
   * boot WeatherService's provider (OpenWeatherMap; unavailable when the
   * user key is missing). `weathernext` is the Google BigQuery provider,
   * which is disabled until PROJECT_ID + DATASET_ID are set and a service
   * account token can be minted (server-side only — see server.js).
   *
   * Only a BOOLEAN leaves the process: project ids, dataset names and the
   * service-account path are never exposed to the client (AGENTS §3.1/§3.4).
   * The browser cannot answer this itself — APP_CONSTANTS.WEATHER_NEXT is
   * empty there by design. Fails closed: an unresolvable source reports
   * `available: false`.
   */
  function getWeatherSources() {
    let live = false;
    try {
      const weatherService = getWeatherService();
      const provider = (weatherService && typeof weatherService.getProvider === 'function')
        ? weatherService.getProvider() : null;
      live = !!provider && provider.disabled !== true;
    } catch (_) { live = false; }

    let weathernext = false;
    try {
      const Provider = (typeof getWeatherNextProvider === 'function') ? getWeatherNextProvider() : null;
      if (typeof Provider === 'function') weathernext = !(new Provider()).disabled;
    } catch (_) { weathernext = false; }

    return {
      sources: [
        { id: 'live', available: live },
        { id: 'weathernext', available: weathernext },
      ],
    };
  }

  return {
    canHandle(method) {
      return WEATHER_METHODS.has(method);
    },

    async execute(method, args, _userId) {
      if (!WEATHER_METHODS.has(method)) {
        throw new Error(`Unsupported weather RPC method: ${method}`);
      }
      const [locationInfo, mode, forceRefresh] = args;
      if (method === 'getCurrentWeather') {
        return getCurrentWeather(locationInfo, mode, forceRefresh);
      }
      if (method === 'getWeatherForecast') {
        return getWeatherForecast(locationInfo, mode, forceRefresh);
      }
      if (method === 'getAirPollution') {
        return getAirPollution(args[0], args[1]);
      }
      if (method === 'getDailyForecast16') {
        return getDailyForecast16(args[0], args[1]);
      }
      if (method === 'getWeatherSources') {
        return getWeatherSources();
      }
      throw new Error(`Unsupported weather RPC method: ${method}`);
    },
  };
}

module.exports = {
  WEATHER_METHODS,
  createWeatherHandler,
};