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

function createWeatherHandler({
  getWeatherService,
  getWeatherNextProvider,
  getMockWeatherService,
  isDeveloperUser,
  logger = console,
}) {
  if (typeof getWeatherService !== 'function') {
    throw new Error('createWeatherHandler requires getWeatherService().');
  }

  /** Developer identity, from the account the session names. Only a boolean
   *  leaves this resolver, and every failure reads as "not a developer". */
  async function isDeveloper(userId) {
    if (typeof isDeveloperUser !== 'function' || !userId) return false;
    try { return (await isDeveloperUser(userId)) === true; } catch (_) { return false; }
  }

  /**
   * Which service answers this call — and it is a DECISION, not a passthrough.
   *
   * `mock` is a DEVELOPER tool: the Weather settings panel offers it to dev
   * accounts so a scenario (rain, −10 °C, wind…) can be rehearsed without a
   * provider. Fails CLOSED in three ways — no resolver, no mock service, or a
   * non-developer — because the value arrives from the browser: a non-dev must
   * simply get the live forecast, never synthetic data reported as real.
   */
  async function resolveMock(mode, userId) {
    if (mode !== 'mock') return { mode: mode || 'live', service: null };
    if (!(await isDeveloper(userId))) return { mode: 'live', service: null };
    let service = null;
    try {
      service = (typeof getMockWeatherService === 'function') ? getMockWeatherService() : null;
    } catch (_) { service = null; }
    return service ? { mode: 'mock', service } : { mode: 'live', service: null };
  }

  function getCurrentWeather(locationInfo, mode, forceRefresh, service) {
    try {
      const effectiveMode = mode || 'live';
      const refresh = forceRefresh === true;
      const weatherService = service || getWeatherService();
      // The scenario is a presentation choice the mock provider needs; the
      // live provider ignores it. Passed for the CURRENT card too, or the
      // dashboard's conditions and the forecast card would rehearse two
      // different scenarios.
      const mockScenario = (locationInfo && typeof locationInfo.mockScenario === 'string') ? locationInfo.mockScenario : 'clear';
      const data = weatherService.getWeatherData(
        locationInfo, refresh, effectiveMode, 'day', 0, 'gt18', mockScenario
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

  function getWeatherForecast(locationInfo, mode, forceRefresh, service) {
    try {
      const effectiveMode = mode || 'live';
      const refresh = forceRefresh === true;
      const weatherService = service || getWeatherService();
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
  async function getWeatherSources(userId) {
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

    // MOCK IS DEV-ONLY, and the panel is told so by the same probe that tells
    // it about the providers: a non-developer never sees the option, and the
    // server-side decision in `resolveMock` is what actually enforces it.
    const mock = await isDeveloper(userId);

    return {
      sources: [
        { id: 'live', available: live },
        { id: 'weathernext', available: weathernext },
        { id: 'mock', available: mock },
      ],
    };
  }

  return {
    canHandle(method) {
      return WEATHER_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!WEATHER_METHODS.has(method)) {
        throw new Error(`Unsupported weather RPC method: ${method}`);
      }
      const [locationInfo, mode, forceRefresh] = args;
      if (method === 'getCurrentWeather' || method === 'getWeatherForecast') {
        const resolved = await resolveMock(mode, userId);
        return (method === 'getCurrentWeather')
          ? getCurrentWeather(locationInfo, resolved.mode, forceRefresh, resolved.service)
          : getWeatherForecast(locationInfo, resolved.mode, forceRefresh, resolved.service);
      }
      if (method === 'getAirPollution') {
        return getAirPollution(args[0], args[1]);
      }
      if (method === 'getDailyForecast16') {
        return getDailyForecast16(args[0], args[1]);
      }
      if (method === 'getWeatherSources') {
        return getWeatherSources(userId);
      }
      throw new Error(`Unsupported weather RPC method: ${method}`);
    },
  };
}

module.exports = {
  WEATHER_METHODS,
  createWeatherHandler,
};