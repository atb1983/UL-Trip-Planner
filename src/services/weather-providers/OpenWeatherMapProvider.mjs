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

// OWM Geocoding API (geo/1.0/direct) cache — same key shape as the
// Nominatim forward cache; separate instance so the two backends never
// collide on value shape (OWM returns {lat, lon, name, country}).
const _owmGeocodeCache = createTtlCache();

// Air Pollution API (data/2.5/air_pollution) cache — keyed by rounded
// lat/lon, short TTL (air quality shifts through the day).
const _airPollutionCache = createTtlCache();

// 16-day daily forecast cache — keyed by rounded lat/lon; forecasts
// refresh several times a day upstream, so a modest TTL is safe.
const _daily16Cache = createTtlCache();

// OWM Air Pollution API uses the 1-5 European Air Quality Index scale:
// 1 Good · 2 Fair · 3 Moderate · 4 Poor · 5 Very Poor.
const AIR_QUALITY_CATEGORIES = {
  1: 'Good',
  2: 'Fair',
  3: 'Moderate',
  4: 'Poor',
  5: 'Very Poor',
};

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
   * geocodeDirect(name) — forward geocode a location name to coordinates
   * using OWM's Geocoding API (geo/1.0/direct). This is the OWM-native
   * replacement for the Nominatim fallback: when the user has configured
   * an OpenWeather key, geocode() prefers this endpoint (same provider,
   * no third-party rate limits). Returns null when disabled, unmatched,
   * or the network request fails.
   */
  geocodeDirect(name) {
    if (!name || typeof name !== 'string' || name.trim().length < 1) {
      return null;
    }
    const trimmed = name.trim();
    if (this.disabled) {
      globalThis._Logger?.info('[GEOCODE-OWM] geocodeDirect skipped (no API key)');
      return null;
    }
    const cacheKey = 'owm_' + trimmed.toLowerCase().replace(/\s+/g, ' ');
    const cached = _owmGeocodeCache.get(cacheKey);
    if (cached) {
      globalThis._Logger?.info('[GEOCODE-OWM] direct cache hit for "' + trimmed + '" -> lat=' + cached.lat + ' lon=' + cached.lon);
      return cached;
    }
    globalThis._Logger?.info('[GEOCODE-OWM] direct cache miss for "' + trimmed + '", calling geo/1.0/direct...');
    try {
      const url = `https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(trimmed)}&limit=1&appid=${this.apiKey}`;
      const response = httpFetch(url, { muteHttpExceptions: true });
      if (response.getResponseCode() === 200) {
        const results = JSON.parse(response.getContentText());
        if (Array.isArray(results) && results.length > 0) {
          const first = results[0];
          const lat = parseFloat(first.lat);
          const lon = parseFloat(first.lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const result = {
              lat,
              lon,
              name: typeof first.name === 'string' ? first.name : '',
              country: typeof first.country === 'string' ? first.country : '',
            };
            _owmGeocodeCache.put(cacheKey, result, 21600); // 6-hour TTL — place coords don't change
            globalThis._Logger?.info('[GEOCODE-OWM] direct resolved "' + trimmed + '" -> lat=' + lat + ' lon=' + lon + ' (' + result.name + ', ' + result.country + ')');
            return result;
          }
        }
      }
      globalThis._Logger?.info('[GEOCODE-OWM] direct returned no results for "' + trimmed + '"');
    } catch (e) {
      console.warn('[GEOCODE-OWM] geocodeDirect failed for "' + trimmed + '":', e.message || e);
    }
    return null;
  }

  /**
   * airPollution(lat, lon) — OWM Air Pollution API (data/2.5/air_pollution).
   * Returns { aqi, category, dt, components } with aqi 1-5 (OWM/EAQI scale)
   * and the component parts-per-billion/µg/m³ readings, or null when
   * disabled / the upstream call fails. Cached 30 minutes.
   */
  airPollution(lat, lon) {
    if (this.disabled) {
      globalThis._Logger?.info('[AIRPOLL-OWM] skipped (no API key)');
      return null;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const cacheKey = 'air_' + lat.toFixed(3) + '_' + lon.toFixed(3);
    const cached = _airPollutionCache.get(cacheKey);
    if (cached) return cached;
    try {
      const url = `https://api.openweathermap.org/data/2.5/air_pollution?lat=${lat}&lon=${lon}&appid=${this.apiKey}`;
      const response = httpFetch(url, { muteHttpExceptions: true });
      if (response.getResponseCode() === 200) {
        const data = JSON.parse(response.getContentText());
        const entry = data && Array.isArray(data.list) && data.list[0];
        const main = entry && entry.main;
        const aqi = main && typeof main.aqi === 'number' ? Math.round(main.aqi) : null;
        if (aqi !== null && aqi >= 1 && aqi <= 5) {
          const result = {
            aqi,
            category: AIR_QUALITY_CATEGORIES[aqi] || 'Unknown',
            dt: entry.dt || null,
            components: (entry && entry.components && typeof entry.components === 'object')
              ? { ...entry.components } : {},
          };
          _airPollutionCache.put(cacheKey, result, 1800); // 30-min TTL
          globalThis._Logger?.info('[AIRPOLL-OWM] aqi=' + aqi + ' (' + result.category + ') @ ' + lat.toFixed(3) + ',' + lon.toFixed(3));
          return result;
        }
      }
      globalThis._Logger?.info('[AIRPOLL-OWM] no air-quality data for ' + lat.toFixed(3) + ',' + lon.toFixed(3));
    } catch (e) {
      console.warn('[AIRPOLL-OWM] air pollution fetch failed:', e.message || e);
    }
    return null;
  }

  /**
   * dailyForecast16(lat, lon) — OWM Daily Forecast 16 days
   * (data/2.5/forecast/daily?cnt=16). Returns
   * { list: [{ dt, tempMin, tempMax, condition, pop, uvi, wind }], city }
   * or null when disabled / the upstream call fails. Cached 1 hour.
   */
  dailyForecast16(lat, lon) {
    if (this.disabled) {
      globalThis._Logger?.info('[DAILY16-OWM] skipped (no API key)');
      return null;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const cacheKey = 'd16_' + lat.toFixed(3) + '_' + lon.toFixed(3);
    const cached = _daily16Cache.get(cacheKey);
    if (cached) return cached;
    try {
      const url = `https://api.openweathermap.org/data/2.5/forecast/daily?lat=${lat}&lon=${lon}&cnt=16&appid=${this.apiKey}&units=metric`;
      const response = httpFetch(url, { muteHttpExceptions: true });
      if (response.getResponseCode() === 200) {
        const data = JSON.parse(response.getContentText());
        const rawList = data && Array.isArray(data.list) ? data.list : [];
        const list = rawList
          .filter((d) => d && typeof d.dt === 'number')
          .map((d) => ({
            dt: d.dt,
            tempMin: d.temp && typeof d.temp.min === 'number' ? Math.round(d.temp.min) : null,
            tempMax: d.temp && typeof d.temp.max === 'number' ? Math.round(d.temp.max) : null,
            condition: d.weather && d.weather[0] ? (d.weather[0].main || '') : '',
            pop: typeof d.pop === 'number' ? Math.round(d.pop * 100) : 0,
            // Amount, not probability (same split as WeatherSlot): the daily
            // endpoint states rain/snow as mm PER DAY, so it is carried as
            // stated and never rescaled into a 3h block the payload never
            // described. Absent → null (nothing measured), never 0.
            precipMm: (d.rain != null && isFinite(Number(d.rain))) ? Math.round(Number(d.rain) * 10) / 10 : null,
            snowMm: (d.snow != null && isFinite(Number(d.snow))) ? Math.round(Number(d.snow) * 10) / 10 : null,
            uvi: typeof d.uvi === 'number' ? d.uvi : null,
            wind: d.speed != null ? Math.round(d.speed * 3.6) : null,
          }));
        const result = {
          list,
          city: (data.city && typeof data.city.name === 'string')
            ? (data.city.country ? data.city.name + ', ' + data.city.country : data.city.name)
            : '',
        };
        _daily16Cache.put(cacheKey, result, 3600); // 1-hour TTL
        globalThis._Logger?.info('[DAILY16-OWM] ' + list.length + ' days @ ' + lat.toFixed(3) + ',' + lon.toFixed(3));
        return result;
      }
      globalThis._Logger?.info('[DAILY16-OWM] no daily data for ' + lat.toFixed(3) + ',' + lon.toFixed(3));
    } catch (e) {
      console.warn('[DAILY16-OWM] daily forecast fetch failed:', e.message || e);
    }
    return null;
  }

  /**
   * geocode(name) — forward geocode a location name to {lat, lon} coordinates.
   * Prefers OWM's Geocoding API (geo/1.0/direct) when an OpenWeather key is
   * configured, falling back to Nominatim (OpenStreetMap) for keyless
   * operation. Called by the server-side validateLocation RPC handler to
   * resolve user-typed names. Returns null when no match is found or the
   * network request fails.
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

    // OWM-native forward geocoding first (same provider as the weather
    // fetch, no Nominatim rate-limit dependency). Only the {lat, lon} pair
    // is returned so callers keep the pre-existing contract.
    const direct = this.geocodeDirect(trimmed);
    if (direct && Number.isFinite(direct.lat) && Number.isFinite(direct.lon)) {
      const result = { lat: direct.lat, lon: direct.lon };
      _forwardGeocodeCache.put(cacheKey, result, 21600);
      return result;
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
    if (!match) return { temp: 0, feel: "0°C", wind: 0, rain: 0, precipMm: null, snowMm: null, visibility: null, humidity: 0, condition: "Unknown", thermalIcon: "" };

    // Reverted to 2.5 data structure
    const tempVal = Math.round(match.main ? match.main.temp : (match.temp || 0));
    const feelVal = Math.round(match.main ? match.main.feels_like : (match.feels_like || tempVal));
    const feel = Math.round(feelVal);

    const speed = Math.round((match.wind ? match.wind.speed : 0) * 3.6);
    const gust = match.wind && match.wind.gust ? Math.round(match.wind.gust * 3.6) : null;

    // Precipitation AMOUNT per 3h block (mm), the half `rain` cannot state:
    // `rain` is a probability, so "12 mm" and "12%" were indistinguishable.
    // OWM's 5-day forecast states rain{"3h"}/snow{"3h"} (the block it covers);
    // the /weather reading states the last hour, so a 1h amount is scaled ×3 to
    // land in the SAME unit every consumer compares. A value the payload does
    // not carry stays null — "no measurement", never "no precipitation".
    function blockMm(obj) {
      if (!obj || typeof obj !== 'object') return null;
      if (obj['3h'] != null && isFinite(Number(obj['3h']))) return Math.round(Number(obj['3h']) * 10) / 10;
      if (obj['1h'] != null && isFinite(Number(obj['1h']))) return Math.round(Number(obj['1h']) * 3 * 10) / 10;
      return null;
    }

    const slot = {
      dt: match.dt,
      temp: tempVal,
      feel: feel + "°C",
      wind: speed,
      windDeg: (match.wind && match.wind.deg) || 0,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((match.pop || 0) * 100),
      precipMm: blockMm(match.rain),
      snowMm: blockMm(match.snow),
      // Metres, as OWM states it (max 10000). Only /weather carries it; a
      // forecast block has no visibility field at all, which is why this is
      // null there rather than a copy of the current reading.
      visibility: (typeof match.visibility === 'number' && isFinite(match.visibility)) ? match.visibility : null,
      clouds: (match.clouds ? match.clouds.all : 0),
      // OWM 2.5 endpoints (weather + 5-day forecast) NEVER return uvi — only
      // the One Call API does. Fabricating 0 made every consumer show a
      // fake "UV Index 0" (user report). Carry null when the API doesn't
      // provide it so clients render honest '—'/alternate data instead.
      uvi: (typeof match.uvi === 'number') ? match.uvi : null,
      humidity: (match.main ? match.main.humidity : 0),
      condition: (match.weather && match.weather[0] ? match.weather[0].main : "") || "",
      thermalIcon: tempVal > 30 ? "🔥" : (tempVal < 5 ? "🧊" : "🌡️"),
      // OWM's "/weather" main.temp_min/temp_max are the reading's OWN
      // instantaneous band ("temperature at the moment" in their wording) —
      // NOT the day's observed low/high, which is what this shape used to
      // claim. They are carried for context only (`atTodayHiLo`'s last
      // resort) and are never the day's range: the ONE owner of that is
      // WeatherService._processForecastDays, which unions the day's own
      // /forecast blocks with today's reading (a current reading of 19° used
      // to be published as a 19/19 "day range" beside blocks running to 34°).
      // 5-day payload, no /weather pair.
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