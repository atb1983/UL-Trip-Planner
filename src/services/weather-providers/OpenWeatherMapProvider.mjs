/**
 * OpenWeatherMapProvider — P6.0 PR-N — live weather provider (OWM API).
 * ===================================================================
 *
 * Extracted from src/services/WeatherService.mjs. Now a standalone class
 * with its own imports (getApiKey, httpFetch, createTtlCache) + module-level
 * geocode cache. The provider owns its cache (no shared state with the
 * WeatherInteractor — clean separation for future DI per P6.1).
 *
 * Contract (see IWeatherProvider.mjs):
 *   - fetch(location)        → { current, forecast } | null (null when disabled)
 *   - formatSlot(match, isRealTime) → normalized WeatherSlot
 *   - reverseGeocode(lat, lon) → string
 *
 * OWM-specific extensions (NOT in IWeatherProvider contract):
 *   - apiKey / disabled getters (config-aware via getApiKey)
 *   - getGeocodingSuggestions(query) — Nominatim fallback
 *   - getMoonTimes() — legacy stub (moon times now come from _normalize)
 *
 * Behavior parity with the pre-extraction implementation in WeatherService.mjs:
 *   - Phase 13 short-circuit: `if (this.disabled) return null;`
 *   - Phase 24 sync httpFetch (Utils/Net.mjs) replaces UrlFetchApp.fetch
 *   - Geocode cache via createTtlCache() (6h TTL, lat/lon-3dp key)
 */

import { BaseWeatherProvider } from './BaseWeatherProvider.mjs';

function createTtlCache() {
  const store = new Map();
  return {
    get(k) { const e = store.get(k); if (!e) return null; if (e.expiry && Date.now() > e.expiry) { store.delete(k); return null; } return e.value; },
    put(k, v, ttl = 0) { store.set(k, { value: v, expiry: ttl > 0 ? Date.now() + (ttl * 1000) : 0 }); },
    delete(k) { store.delete(k); },
    clear() { store.clear(); }
  };
}

function getApiKey(name) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.getApiKey === 'function' && globalThis.getApiKey !== getApiKey) {
    return globalThis.getApiKey(name);
  }
  if (typeof process !== 'undefined' && process.env && process.env[name]) return process.env[name];
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage.getItem(name.toLowerCase()) || '';
  return '';
}

function httpFetch(url, options = {}) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.httpFetch === 'function') {
    return globalThis.httpFetch(url, options);
  }
  return { getResponseCode: () => 500, getContentText: () => '' };
}

// Module-level geocode cache (Phase 24 replacement for CacheService.getScriptCache).
// The shim's getScriptCache() returned the same shared instance behind _localCache
// every call, so module-level createTtlCache() instances are behaviorally identical.
// Lives in this provider's file (not WeatherService.mjs) — the provider owns its cache.
const _geocodeCache = createTtlCache();

// Forward-geocode cache — keyed by normalised location name (lowercased,
// trimmed). Nominatim results are stable (place names don't move), so a
// long TTL is safe. Separate instance from _geocodeCache (which stores
// reverse-geocode strings keyed by lat/lon) to avoid type collisions.
const _forwardGeocodeCache = createTtlCache();

/**
 * OpenWeatherMapProvider — concrete IWeatherProvider implementation.
 * Calls the OpenWeatherMap 2.5 API for current + forecast, plus the
 * OWM reverse geocoding endpoint for "city, country" lookups.
 */
export class OpenWeatherMapProvider extends BaseWeatherProvider {
  constructor() {
    super();
  }

  get apiKey() {
    return getApiKey("OPENWEATHER_KEY") || null;
  }

  get disabled() {
    return !getApiKey("OPENWEATHER_KEY");
  }

  getGeocodingSuggestions(query) {
    try {
      // Using Nominatim as a fallback geocoder
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=3`;
      const options = {
        muteHttpExceptions: true,
        headers: {
          'User-Agent': 'UL-Trip-Planner/1.4 (https://github.com/atb1983/UL-Trip-Planner)' // Good practice to set a user agent
        }
      };
      // Phase 24 — sync `httpFetch` (Utils/Net.mjs) replaces
      // UrlFetchApp.fetch. Surface shape ({getResponseCode,
      // getContentText}) is preserved so call sites don't change.
      const response = httpFetch(url, options);
      if (response.getResponseCode() === 200) {
        const suggestions = JSON.parse(response.getContentText());
        // Filter out results that are too generic or don't have a display name
        return suggestions.filter(s => s.display_name && s.importance > 0.4).map(s => s.display_name);
      }
    } catch (e) {
      console.warn("Nominatim suggestion fetch failed:", e.message);
    }
    return [];
  }

  /**
   * geocode(name) — forward geocode a location name to {lat, lon} coordinates.
   * Uses Nominatim (OpenStreetMap) as the geocoding backend. Called by the
   * server-side validateLocation RPC handler to resolve user-typed names.
   * Returns null when no match is found or the network request fails.
   */
  geocode(name) {
    if (!name || typeof name !== 'string' || name.trim().length < 1) {
      return null;
    }
    const trimmed = name.trim();
    // Cache key: normalised name (lowercased + whitespace-collapsed).
    // Nominatim is case-insensitive and tolerant of extra spaces, so
    // "Ciudad Real, ES" and "ciudad real,es" resolve to the same place.
    const cacheKey = 'fwd_' + trimmed.toLowerCase().replace(/\s+/g, ' ');
    const cached = _forwardGeocodeCache.get(cacheKey);
    if (cached) {
      globalThis._Logger?.info('[GEOCODE-OWM] cache hit for "' + cacheKey + '" -> lat=' + cached.lat + ' lon=' + cached.lon);
      return cached;
    }
    globalThis._Logger?.info('[GEOCODE-OWM] cache miss for "' + cacheKey + '", calling Nominatim...');
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&format=json&limit=1`;
      const options = {
        muteHttpExceptions: true,
        headers: {
          'User-Agent': 'UL-Trip-Planner/1.4 (https://github.com/atb1983/UL-Trip-Planner)'
        }
      };
      const response = httpFetch(url, options);
      if (response.getResponseCode() === 200) {
        const results = JSON.parse(response.getContentText());
        if (results && results.length > 0 && results[0].lat && results[0].lon) {
          const lat = parseFloat(results[0].lat);
          const lon = parseFloat(results[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const result = { lat, lon };
            _forwardGeocodeCache.put(cacheKey, result, 21600); // 6-hour TTL — place coords don't change
            globalThis._Logger?.info('[GEOCODE-OWM] Nominatim resolved "' + trimmed + '" -> lat=' + lat + ' lon=' + lon + ' display_name=' + (results[0].display_name || ''));
            return result;
          }
        }
      }
      globalThis._Logger?.info('[GEOCODE-OWM] Nominatim returned no results for "' + trimmed + '"');
    } catch (e) {
      console.warn('[GEOCODE-OWM] Nominatim geocode failed for "' + trimmed + '":', e.message || e);
    }
    return null;
  }

  fetch(locationParams) {
    // Phase 13 — short-circuit when the provider is disabled (no API
    // key configured). Returns null so MissionPlanner.plan() can detect
    // the absence and fall back to manual-mode synthesis without
    // throwing.
    if (this.disabled) return null;
    globalThis._Logger?.info(`> [WEATHER] Fetching live data for: ${locationParams}`);

    const urlQuery = locationParams.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/)
      ? `lat=${locationParams.split(',')[0].trim()}&lon=${locationParams.split(',')[1].trim()}`
      : `q=${encodeURIComponent(locationParams)}`;

    try {
      const currentRes = httpFetch(`https://api.openweathermap.org/data/2.5/weather?${urlQuery}&appid=${this.apiKey}&units=metric`, { muteHttpExceptions: true });
      const current = JSON.parse(currentRes.getContentText());

      if (currentRes.getResponseCode() !== 200) {
        const code = currentRes.getResponseCode();
        const apiMessage = current.message || 'Unknown API error';
        if (code === 401) {
          throw new Error("Invalid OpenWeatherMap API Key. Please check your key in the settings or that the key is active.");
        }
        if (code === 404) {
          const suggestions = this.getGeocodingSuggestions(locationParams);
          let suggestionMessage = "";
          if (suggestions && suggestions.length > 0) {
            suggestionMessage = `\n\nDid you mean: ${suggestions.join(' | ')}?`;
          }
          throw new Error(`Location not found: '${locationParams}'. Please check the location name and try again.${suggestionMessage}`);
        }
        // For other errors, include the original message.
        throw new Error(`API Error (${code}): ${apiMessage}`);
      }

      const forecastRes = httpFetch(`https://api.openweathermap.org/data/2.5/forecast?lat=${current.coord.lat}&lon=${current.coord.lon}&appid=${this.apiKey}&units=metric`, { muteHttpExceptions: true });
      const forecast = JSON.parse(forecastRes.getContentText());
      if (forecastRes.getResponseCode() !== 200) {
        // This error is less critical to be super-specific as the first call would have caught auth issues.
        throw new Error(`OWM Forecast Error: ${forecast.message || "Failed to get forecast data"}`);
      }

      return { current, forecast };
    } catch (e) {
      console.error(`> [WEATHER] OpenWeatherMap API call failed: ${e.message}`);
      // The new error message is more user-friendly and specific.
      throw new Error(`Failed to fetch weather data. (Details: ${e.message})`);
    }
  }

  formatSlot(match, isRealTime = false) {
    if (!match) return { temp: 0, feel: "0°C", wind: 0, rain: 0, humidity: 0, condition: "Unknown", thermalIcon: "" };

    // Reverted to 2.5 data structure
    const tempVal = Math.round(match.main ? match.main.temp : (match.temp || 0));
    const feelVal = Math.round(match.main ? match.main.feels_like : (match.feels_like || tempVal));
    const feel = Math.round(feelVal);

    const speed = Math.round((match.wind ? match.wind.speed : 0) * 3.6);
    const gust = match.wind && match.wind.gust ? Math.round(match.wind.gust * 3.6) : null;

    const slot = {
      dt: match.dt,
      temp: tempVal,
      feel: feel + "°C",
      wind: speed,
      windDeg: (match.wind && match.wind.deg) || 0,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((match.pop || 0) * 100),
      clouds: (match.clouds ? match.clouds.all : 0),
      // OWM 2.5 endpoints (weather + 5-day forecast) NEVER return uvi — only
      // the One Call API does. Fabricating 0 made every consumer show a
      // fake "UV Index 0" (user report). Carry null when the API doesn't
      // provide it so clients render honest '—'/alternate data instead.
      uvi: (typeof match.uvi === 'number') ? match.uvi : null,
      humidity: (match.main ? match.main.humidity : 0),
      condition: (match.weather && match.weather[0] ? match.weather[0].main : "") || "",
      thermalIcon: tempVal > 30 ? "🔥" : (tempVal < 5 ? "🧊" : "🌡️"),
      // Real DAILY min/max for the CURRENT /weather response: OWM puts the
      // day's observed low/high on main.temp_min/temp_max. The 5-day
      // /forecast list only carries blocks from the next 3h step, so it
      // MISSES today's earlier extremes (e.g. the 15:00 peak on a heatwave
      // day) — consumers were inventing ranges from the current temp
      // (user report: "31°–44°C" when today's real max was 40°). Carry the
      // real values so day cards / freshness bars stop fabricating highs.
      tempMin: (isRealTime && match.main && typeof match.main.temp_min === 'number' && isFinite(match.main.temp_min))
        ? Math.round(match.main.temp_min) : null,
      tempMax: (isRealTime && match.main && typeof match.main.temp_max === 'number' && isFinite(match.main.temp_max))
        ? Math.round(match.main.temp_max) : null
    };
    // Decoupled: Severity and Icons are UI/Analysis concerns, handled during normalization or by the Interactor
    return slot;
  }

  getMoonTimes(sunriseRaw, sunsetRaw) {
    // Legacy support: actual moon times are now handled in _normalize via the 'daily' block
    return { moonrise: "N/A", moonset: "N/A" };
  }

  reverseGeocode(lat, lon) {
    if (lat === null || lon === null || typeof lat !== 'number' || typeof lon !== 'number') {
      globalThis._Logger?.info('[REVGEO-OWM] reverseGeocode called with invalid coords, returning "Unknown Location"');
      return "Unknown Location";
    }
    // Phase 13 — short-circuit when the provider is disabled (no API key
    // configured). Skips the OWM geocode call that would otherwise crash
    // because `this.apiKey` is null.
    if (this.disabled) {
      globalThis._Logger?.info('[REVGEO-OWM] provider disabled (no API key), returning "Unknown Location"');
      return "Unknown Location";
    }
    const apiKeyOk = !!this.apiKey;
    globalThis._Logger?.info('[REVGEO-OWM] reverseGeocode: lat=' + lat + ' lon=' + lon + ' apiKeyPresent=' + apiKeyOk + ' apiKeyPreview=' + (apiKeyOk ? this.apiKey.substring(0, 6) + '...' : 'MISSING'));
    // Guard: a name-only location can arrive with null/undefined coords;
    // fall back to the un-geocoded label instead of crashing on toFixed.
    if (typeof lat !== 'number' || !Number.isFinite(lat)
      || typeof lon !== 'number' || !Number.isFinite(lon)) {
      return 'Unknown Location';
    }
    const cacheKey = `geo_${lat.toFixed(3)}_${lon.toFixed(3)}`;
    // Module-level createTtlCache() (Phase 24 replacement for CacheService.getScriptCache).
    const cached = _geocodeCache.get(cacheKey);
    if (cached) {
      globalThis._Logger?.info('[REVGEO-OWM] cache hit for ' + cacheKey + ' -> ' + cached);
      return cached;
    }
    globalThis._Logger?.info('[REVGEO-OWM] cache miss, calling OWM reverse geocode API...');

    try {
      const url = `https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${this.apiKey}`;
      const res = httpFetch(url);
      globalThis._Logger?.info('[REVGEO-OWM] OWM response code:', res.getResponseCode());
      const data = JSON.parse(res.getContentText());
      if (data?.length > 0) {
        const result = `${data[0].name}, ${data[0].country}`;
        globalThis._Logger?.info('[REVGEO-OWM] geocode success:', result);
        _geocodeCache.put(cacheKey, result, 21600); // Cache geocode for 6 hours
        return result;
      }
      globalThis._Logger?.info('[REVGEO-OWM] OWM returned empty array, falling back to coord string');
    } catch (e) {
      globalThis._Logger?.error('[REVGEO-OWM] geocode failed:', e.message || e);
    }
    const fallback = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    globalThis._Logger?.info('[REVGEO-OWM] returning fallback:', fallback);
    return fallback;
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.OpenWeatherMapProvider = OpenWeatherMapProvider;
}