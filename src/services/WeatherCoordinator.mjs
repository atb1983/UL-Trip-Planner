/**
 * WeatherCoordinator: Orchestrates weather, astronomical, and geocoding services for RPC calls.
 *
 * Phase 24 — fully migrated off server/gas-shim.js. PropertiesService
 * + UrlFetchApp reads now route through getter-style helpers in
 * `Utils/EnvKey.mjs` and `Utils/Net.mjs`. Sync API surface preserved
 * (Utils/Net.mjs#httpFetch shells out to curl via execFileSync), so
 * the /api/rpc call sites don't cascade async refactors.
 *
 * `ErrorHandler.format`, `SituationReportView`, and `WeatherInteractor`
 * below are bare-global reads — those exports are mirrored onto
 * `globalThis` by server.js's MIGRATED_FILES loop during boot, so they
 * resolve correctly without any shim attachment.
 */
import { getApiKey } from '../../Utils/EnvKey.mjs';
import { httpFetch } from '../../Utils/Net.mjs';

export const WeatherCoordinator = {
  verifyOpenWeatherKey() {
    const key = getApiKey('OPENWEATHER_KEY');
    if (!key) return "Missing Key";
    try {
      const response = httpFetch(`https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}`, { muteHttpExceptions: true });
      return response.getResponseCode() === 200 ? "Valid Key" : "Invalid Key";
    } catch (e) { return ErrorHandler.format(e); }
  },

  renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain) {
    return SituationReportView.renderPitchAssistantContent(moonPhase, windDeg, isOvernight, windSpeed, temp, humidity, month, moonrise, moonset, rain, recentRain);
  },

  /**
   * Fetches approximate location data based on the caller's IP.
   */
  getIpLocation() {
    const key = getApiKey('IPGEOLOCATION_KEY');
    if (!key) return null;
    try {
      const response = httpFetch(`https://api.ipgeolocation.io/ipgeo?apiKey=${key}`, {
        muteHttpExceptions: true,
        timeout: 5000 // Ensure we don't hang the entire app if the API is slow
      });
      if (response.getResponseCode() === 200) return JSON.parse(response.getContentText());
    } catch (e) { console.warn("IP Geolocation failed:", e.message); }
    return null;
  },

  reverseGeocode(latOrInfo, lon = null, query = null, weatherService) {
    // Handle both legacy positional arguments and the new location object
    const isObject = (typeof latOrInfo === 'object' && latOrInfo !== null);
    const lat = isObject ? (latOrInfo.lat ?? null) : latOrInfo;
    const effectiveLon = isObject ? (latOrInfo.lon ?? null) : lon;
    const effectiveQuery = isObject ? (latOrInfo.name ?? null) : query;

    console.log(`[REVGEO-COORD] reverseGeocode called: lat=${lat}, lon=${effectiveLon}, query=${effectiveQuery}, isObject=${isObject}`);

    // If a query (string) is provided instead of coordinates, we use the provider's fetch to verify it
    if (effectiveQuery && (lat === null || lat === undefined) && (effectiveLon === null || effectiveLon === undefined)) {
      console.log('[REVGEO-COORD] name-only query, fetching via provider...');
      try {
        // P6.2 — prefer injected service provider > window seam > legacy singleton.
        const _ws = weatherService
          || (typeof window !== 'undefined' && window.__tdWeatherService);
        const provider = (_ws && _ws.getProvider) ? _ws.getProvider()
          : WeatherInteractor.getProvider('live');
        const data = provider.fetch(effectiveQuery);
        if (data && data.current) {
          const result = {
            success: true,
            name: `${data.current.name}, ${data.current.sys.country}`,
            lat: data.current.coord.lat,
            lon: data.current.coord.lon
          };
          console.log('[REVGEO-COORD] name query result:', JSON.stringify(result));
          return result;
        }
        console.log('[REVGEO-COORD] name query returned no data');
      } catch (e) {
        console.error('[REVGEO-COORD] name query threw:', e.message);
        return null;
      }
    }
    // P6.2 — prefer injected service's provider for reverse geocode.
    const _rws = (typeof window !== 'undefined' && window.__tdWeatherService);
    const _rprov = (_rws && typeof _rws.getProvider === 'function') ? _rws.getProvider() : null;
    console.log('[REVGEO-COORD] delegating to reverseGeocode(' + lat + ', ' + effectiveLon + ')');
    const name = (_rprov && typeof _rprov.reverseGeocode === 'function')
      ? _rprov.reverseGeocode(lat, effectiveLon)
      : WeatherInteractor.reverseGeocode(lat, effectiveLon);
    const result = { success: true, name: name, lat: lat, lon: effectiveLon };
    console.log('[REVGEO-COORD] final result name:', name);
    return result;
  }
};
