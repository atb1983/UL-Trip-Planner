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
 *
 * Location logic (reverseGeocode, getIpLocation) was extracted to
 * `LocationCoordinator.mjs` in Phase 25 / PR-W (location_coordinator).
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
};
