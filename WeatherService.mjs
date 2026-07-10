/**
 * Phase 24 — bare-global reads of PropertiesService / UrlFetchApp /
 * CacheService migrated to direct utility imports. The shim's globals
 * no longer exist on globalThis post-trim, so these explicit imports
 * are REQUIRED — the file would otherwise crash on first
 * `await import('../WeatherService.mjs')` in server.js's MIGRATED_FILES
 * loop with `ReferenceError: getApiKey is not defined`.
 */
import { getApiKey } from './Utils/EnvKey.mjs';
import { httpFetch } from './Utils/Net.mjs';
import { createTtlCache } from './Utils/Cache.mjs';

/**
 * BASE WEATHER PROVIDER
 * Defines the interface for all weather service implementations.
 */
export class BaseWeatherProvider {
  fetch(location) { throw new Error("Method 'fetch()' must be implemented."); }
  formatSlot(match, isRealTime) { throw new Error("Method 'formatSlot()' must be implemented."); }
  reverseGeocode(lat, lon) { return `${lat.toFixed(4)}, ${lon.toFixed(4)}`; }
}

/**
 * OPENWEATHERMAP PROVIDER
 */
export class OpenWeatherMapProvider extends BaseWeatherProvider {
  constructor() {
    super();
    // Phase 24 — read OPENWEATHER_KEY via the per-user-aware
    // Utils/EnvKey.mjs#getApiKey helper. Returns '' when the user has
    // no key configured (mirrors the shim's "missing-key signal" so
    // the Phase 13 graceful-no-op below still triggers).
    this.apiKey = getApiKey("OPENWEATHER_KEY");
    if (!this.apiKey) {
      // Phase 13 — graceful no-op. Earlier revisions threw here, which
      // surfaced to the client as a red `🚨 SERVER ERROR /
      // Communication Failure / OPENWEATHER_KEY is missing from Script
      // Properties` overlay (via Global_Core.html → globalHandleGlobalError
      // → AppGlobals.js getGearData's `return ErrorHandler.format(e)` path
      // → server RPC wrapper → client globalDraw's `if (r.error)` branch).
      //
      // Marking the provider as `.disabled` short-circuits fetch() +
      // reverseGeocode() to safe no-ops. MissionPlanner.plan() detects
      // the null return from WeatherInteractor.getWeatherData and falls
      // back to manual-mode synthesis so briefing generation still
      // produces a valid result (gear/nutrition/advice work fine). The
      // client-side PluginKeyAvailability helper paints the weather card
      // in its grayed-out degraded state from r.weather.synthesized.
      this.disabled = true;
      this.apiKey = null;
      return;
    }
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

  fetch(locationParams) {
    // Phase 13 — short-circuit when the provider is disabled (no API
    // key configured). Returns null so MissionPlanner.plan() can detect
    // the absence and fall back to manual-mode synthesis without
    // throwing.
    if (this.disabled) return null;
    console.log(`> [WEATHER] Fetching live data for: ${locationParams}`);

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
      uvi: match.uvi || 0,
      humidity: (match.main ? match.main.humidity : 0),
      condition: (match.weather && match.weather[0] ? match.weather[0].main : "") || "",
      thermalIcon: tempVal > 30 ? "🔥" : (tempVal < 5 ? "🧊" : "🌡️")
    };
    // Decoupled: Severity and Icons are UI/Analysis concerns, handled during normalization or by the Interactor
    return slot;
  }

  getMoonTimes(sunriseRaw, sunsetRaw) {
    // Legacy support: actual moon times are now handled in _normalize via the 'daily' block
    return { moonrise: "N/A", moonset: "N/A" };
  }

  reverseGeocode(lat, lon) {
    if (lat === null || lon === null || typeof lat !== 'number' || typeof lon !== 'number') return "Unknown Location";
    // Phase 13 — short-circuit when the provider is disabled (no API key
    // configured). Skips the OWM geocode call that would otherwise crash
    // because `this.apiKey` is null.
    if (this.disabled) return "Unknown Location";
    const cacheKey = `geo_${lat.toFixed(3)}_${lon.toFixed(3)}`;
    // Phase 24 — module-level createTtlCache() replaces
    // CacheService.getScriptCache(). Behavior identical (the shim's
    // getScriptCache was also a single shared instance behind the
    // _localCache object, so cross-instance reads had the same scope).
    const cached = _geocodeCache.get(cacheKey);
    if (cached) return cached;

    try {
      const res = httpFetch(`https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${this.apiKey}`);
      const data = JSON.parse(res.getContentText());
      if (data?.length > 0) {
        const result = `${data[0].name}, ${data[0].country}`;
        _geocodeCache.put(cacheKey, result, 21600); // Cache geocode for 6 hours
        return result;
      }
    } catch (e) { console.error("Geocode failed", e); }
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }
};

export class MockWeatherProvider extends BaseWeatherProvider {
  constructor() {
    super();
  }

  fetch(loc, scenario = "clear") {
    const isNightScenario = scenario === 'night';
    const now = Math.floor(Date.now() / 1000);
    const today = new Date(now * 1000);
    today.setHours(0, 0, 0, 0);
    const todayStart = Math.floor(today.getTime() / 1000);

    const getTime = (dt) => new Date(dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // For Night scenario, we offset the start time to 10 PM
    // For Night scenario, we offset the start time to midnight (00:00 of the next day)
    const mockNow = isNightScenario ? (todayStart + (24 * 3600)) : now;

    // Adjust sunrise/sunset to be for the day of mockNow
    const mockDayStart = todayStart + (isNightScenario ? (24 * 3600) : 0);
    const mockSunrise = mockDayStart + (6 * 3600); // 6 AM
    const mockSunset = mockDayStart + (20 * 3600); // 8 PM

    const mockMoonrise = getTime(mockSunrise - (2 * 3600));
    const mockMoonset = getTime(mockSunset + (2 * 3600));

    const list = [];
    // Generate 120 hours (5 days) of hourly data to simulate a true hourly forecast API
    for (let i = 1; i <= 120; i++) {
      const dt = mockNow + (i * 3600);
      const hour = new Date(dt * 1000).getHours();

      // Default diurnal cycle simulation
      let temp = 18 + 4 * Math.sin((hour - 6) * Math.PI / 12);
      let pop = 0.0;
      let cond = "Clear";
      let windSpeed = 5 + (i % 5);
      let humidity = Math.round(60 + 10 * Math.sin(hour * Math.PI / 12));
      let clouds = 0;

      // "CLEAR" scenario: Baseline is clear, but let's add some passing clouds for variety
      if (scenario === 'clear') {
        const cyclePos = i % 12;
        if (cyclePos >= 4 && cyclePos <= 6) {
          cond = "Clouds";
          clouds = 75; // Heavy clouds/Overcast
          pop = 0.05;
        } else if (cyclePos >= 9 && cyclePos <= 10) {
          cond = "Clouds";
          clouds = 35; // Partly Cloudy
        }
      }

      // "BAD" scenario: Intermittent "Yellow" warnings (Mix of rain cells and clearer windows)
      if (scenario === 'bad') {
        // Alternate between 4-hour blocks of bad weather and 4-hour blocks of clearing
        const isBadCell = (Math.floor(i / 4) % 2 === 0);
        if (isBadCell) {
          temp = 7 + 2 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 0.6;
          cond = "Rain";
          clouds = 95;
          windSpeed = 24 + (i % 5);
          humidity = 95;
        } else {
          temp = 13 + 3 * Math.sin((hour - 6) * Math.PI / 12);
          pop = 0.15;
          cond = "Clouds";
          clouds = 45; // Partly Cloudy clearing
          windSpeed = 12;
          humidity = 75;
        }
      }

      // "EXTREME" scenario: Intermittent survival conditions (Storm cells + brief windows)
      if (scenario === 'extreme') {
        const isExtremeCell = (Math.floor(i / 3) % 2 === 0);
        if (isExtremeCell) {
          temp = -8 + 3 * Math.sin((hour - 6) * Math.PI / 12); // -11°C to -5°C
          pop = 1.0;
          cond = "Thunderstorm";
          clouds = 100;
          windSpeed = 65 + (i % 20); // Storm force: 65-85 km/h
          humidity = 100;
        } else {
          temp = 2 + 2 * Math.sin((hour - 6) * Math.PI / 12); // 0°C to 4°C
          pop = 0.4;
          cond = "Snow";
          clouds = 40; // Partly Cloudy clearing
          windSpeed = 25;
          humidity = 85;
        }
      }

      // "NIGHT" scenario: Cold and clear, starts at night
      if (scenario === 'night') {
        temp = 6 + 2 * Math.sin((hour - 6) * Math.PI / 12);
        pop = 0.0;
        cond = "Clear";
        windSpeed = 10;
      }

      // "HEAT" is the extreme heatwave scenario for testing
      if (scenario === 'heat') {
        temp = 32 + 6 * Math.sin((hour - 6) * Math.PI / 12); // Varied peak around 38C
        pop = 0.0;
        cond = "Clear";
        windSpeed = 8 + (i % 3);
        humidity = 72;
      }

      list.push({
        dt: dt,
        main: {
          temp: Math.round(temp),
          feels_like: Math.round(temp - (windSpeed * 0.2)),
          humidity: humidity
        },
        weather: [{ main: cond }],
        clouds: { all: clouds },
        pop: pop,
        wind: { speed: windSpeed, deg: Math.floor(Math.random() * 360) }
      });
    }

    const isHeat = scenario === 'heat';
    const isBad = scenario === 'bad';
    const isExtreme = scenario === 'extreme';
    const isNight = scenario === 'night';

    return {
      current: {
        main: {
          temp: isHeat ? 36 : (isExtreme ? -8 : (isBad ? 9 : (isNight ? 5 : 20))),
          feels_like: isHeat ? 35 : (isExtreme ? -23 : (isBad ? 6 : (isNight ? 3 : 19))),
          humidity: isHeat ? 75 : (isBad ? 90 : (isExtreme ? 100 : 60))
        },
        coord: { lat: 40.41, lon: -3.70 },
        id: 9999,
        name: "Mock City",
        sys: { sunrise: mockSunrise, sunset: mockSunset }, // Mock sunrise 6am, sunset 8pm
        moonrise: mockMoonrise, moonset: mockMoonset,
        weather: [{ main: isNight ? "Clear" : (isBad ? "Rain" : (isExtreme ? "Thunderstorm" : "Clear")) }],
        clouds: { all: (isBad || isExtreme) ? 100 : 0 },
        dt: mockNow,
        uvi: (isNight || isBad || isExtreme) ? 0 : (isHeat ? 10 : 2),
        wind: { speed: 5, deg: Math.floor(Math.random() * 360) }
      },
      forecast: {
        list: list,
        city: { timezone: 0, sunrise: mockSunrise, sunset: mockSunset }
      },
      // Ensure moonrise/moonset are also in the top-level data for _normalize
      moonrise: mockMoonrise,
      moonset: mockMoonset,
      sys: { sunrise: mockSunrise, sunset: mockSunset }, // For _normalize to pick up
      moonPhase: Math.random()
    };
  }

  formatSlot(match, isRealTime = false) {
    // Defensive Default Object to prevent "undefined" errors
    const defaultSlot = {
      dt: Math.floor(Date.now() / 1000),
      main: { temp: 0, feels_like: 0, humidity: 0 },
      wind: { speed: 0, gust: 0 },
      weather: [{ main: "Stable" }],
      pop: 0,
      uvi: 0
    };
    const data = match || defaultSlot;

    const tempVal = Math.round(data.main?.temp ?? 0);
    const feel = Math.round(data.main?.feels_like ?? tempVal);
    const speed = Math.round((data.wind?.speed ?? 0));
    const gust = Math.round((data.wind?.gust ?? 0));
    const slot = {
      dt: data.dt,
      temp: tempVal,
      feel: feel + "°C",
      wind: speed,
      windDeg: data.wind?.deg ?? 0,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((data.pop || 0) * 100),
      clouds: (data.clouds?.all ?? 0),
      uvi: data.uvi || 0,
      humidity: data.main?.humidity ?? 0,
      condition: data.weather?.[0]?.main || "Stable",
      thermalIcon: tempVal > 30 ? "🔥" : (tempVal < 5 ? "🧊" : "🌡️")
    };
    return slot;
  }

  reverseGeocode(lat, lon) { return "Mock City, MC"; }
}

/**
 * INTERNAL WEATHER CONSTANTS
 */
export const MANUAL_TEMP_BUCKETS = {
  gt18: { label: ">18º", temp: 21 },
  range15_18: { label: "15–18°C", temp: 16 },
  range12_15: { label: "12–15°C", temp: 13 },
  range8_12: { label: "8–12°C", temp: 10 },
  range5_8: { label: "5–8°C", temp: 6 },
  range2_5: { label: "2–5°C", temp: 3 },
  range0_2: { label: "0–2°C", temp: 1 },
  lt0: { label: "<0°C", temp: -1 }
};

// ── module-level caches (Phase 24) ─────────────────────────────
// Replaces the inline `CacheService.getScriptCache()` returns. The
// shim's getScriptCache() returned the same shared instance behind
// _localCache every call, so module-level createTtlCache() instances
// are behaviorally identical.
const _geocodeCache = createTtlCache();
const _weatherDataCache = createTtlCache();

/**
 * WEATHER INTERACTOR
 * Acts as a Factory and Manager for weather providers.
 */
export const WeatherInteractor = {
  _providers: {},

  getProvider(mode) {
    const type = (mode === 'mock' || mode === 'manual') ? 'mock' : 'live';
    if (!this._providers[type]) {
      this._providers[type] = (type === 'mock') ? new MockWeatherProvider() : new OpenWeatherMapProvider();
    }
    return this._providers[type];
  },

  getWeatherData(locationInfo, forceRefresh = false, weatherMode = 'live', duration = 'day', startIdx = 0, manualTemp = "gt18", mockScenario = "clear", missionWindow = null) {
    const provider = this.getProvider(weatherMode);

    // Ensure coordinates and name are correctly extracted before any logic executes
    const isObj = (typeof locationInfo === 'object' && locationInfo !== null);
    const name = isObj ? locationInfo.name : locationInfo;
    const lat = isObj ? (locationInfo.lat ?? null) : null;
    const lon = isObj ? (locationInfo.lon ?? null) : null;

    console.log("> [WeATHER] Requested for:", { name, lat, lon, weatherMode, duration, startIdx, isCustom: missionWindow?.isCustom, manualTemp, mockScenario });
    let data;
    if (weatherMode === 'manual') {
      const manualBaseTemp = MANUAL_TEMP_BUCKETS[this.normalizeManualTempValue(manualTemp)].temp;
      const now = Math.floor(Date.now() / 1000); // Uses APP_CONSTANTS
      const startOfDay = new Date(now * 1000);
      startOfDay.setHours(0, 0, 0, 0);
      const todayStart = Math.floor(startOfDay.getTime() / 1000);
      const mockMoonPhase = 0.5; // Full moon for generic manual
      const moonTimes = EnvironmentUtils.getMoonTimes(mockMoonPhase);

      // Generate 72 hours (3 days) to support "Day After" selection in manual mode
      const hourly72 = [];
      for(let i=0; i<72; i++) {
        const hrDt = todayStart + (i * 3600);
        const hrVal = new Date(hrDt * 1000).getHours();
        const temp = manualBaseTemp + 4 * Math.sin((hrVal - 14) * Math.PI / 12);
        hourly72.push({
          dt: hrDt,
          slot: {
            temp: Math.round(temp), feel: Math.round(temp) + "°C",
            wind: 5, windDeg: 0, rain: 0, clouds: 10, uvi: 0, humidity: 70, condition: "Clear"
          },
          time: new Date(hrDt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          delta: i
        });
      }

      const createDay = (offset) => {
        const dDt = todayStart + (offset * 86400);
        const dayHours = hourly72.slice(offset * 24, (offset + 1) * 24);
        const sunriseRaw = dDt + (6 * 3600);
        const sunsetRaw = dDt + (20 * 3600);
        const dayMoonPhase = EnvironmentUtils.calculateMoonPhase(dDt);
        const dayMoonTimes = EnvironmentUtils.getMoonTimes(dayMoonPhase);
        return {
          dateLabel: new Date(dDt * 1000).toLocaleDateString(),
          weekday: new Date(dDt * 1000).toLocaleDateString('en-US', { weekday: 'short' }),
          dt: dDt,
          peak: dayHours[14].slot, cold: dayHours[4].slot, start: dayHours[0].slot,
          hourly: dayHours,
          sunrise: new Date(sunriseRaw * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          sunset: new Date(sunsetRaw * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          sunriseRaw: sunriseRaw, sunsetRaw: sunsetRaw,
          moonrise: dayMoonTimes.moonrise, moonset: dayMoonTimes.moonset, moonPhase: dayMoonPhase
        };
      };

      data = {
        location: "Manual Location",
        cityId: 0,
        dt: now,
        recentRain: false,
        moonPhase: mockMoonPhase,
        moonrise: moonTimes.moonrise,
        moonset: moonTimes.moonset,
        sunset: new Date((todayStart + 20 * 3600) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sunrise: new Date((todayStart + 6 * 3600) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sunriseRaw: todayStart + 6 * 3600,
        sunsetRaw: todayStart + 20 * 3600,
        lastUpdated: "N/A",
        lastUpdatedRaw: now * 1000,
        days: [createDay(0), createDay(1), createDay(2)],
        current: { ...hourly72[0].slot, dt: now },
        astroEvents: []
      };
      data.tzOffset = 0; // Manual mode uses script default TZ
    } else {
      const type = (weatherMode === 'mock' || weatherMode === 'manual') ? 'mock' : 'live';

      // Prioritize coordinates over city name for accurate forecasting
      const searchSource = (lat !== null && lon !== null) ? `${lat},${lon}` : name;
      const locKey = this._normalizeLocationKey(searchSource);

      // Include provider type in cache key to prevent collision between live and simulation results
      const cacheKey = APP_CONSTANTS.WEATHER.CACHE_VERSION + "_" + type + "_" + locKey;
      // Phase 24 — module-level createTtlCache() replaces
      // CacheService.getScriptCache() (see top-of-file for rationale).

      if (!forceRefresh && type !== 'mock' && (data = _weatherDataCache.get(cacheKey))) {
        data = JSON.parse(data);
      } else {
        const rawData = provider.fetch(locKey, mockScenario);
        // Phase 13.1 — guard against the OpenWeatherMapProvider's
        // `if (this.disabled) return null;` short-circuit (added in
        // Phase 13 to suppress the old `🚨 SERVER ERROR /
        // Communication Failure / OPENWEATHER_KEY is missing from
        // Script Properties` overlay for non-dev users without a key).
        // MissionPlanner.plan() relies on a null return to detect the
        // missing-key state and fall back to manual-mode synthesis. If
        // we hand null to _normalize, it crashes inside `const {
        // current, forecast } = data;`, which ends up propagating
        // through getGearData's planner orchestration and surfaces
        // client-side as `Cannot destructure property 'current' of
        // 'data' as it is null` — the regression the user just hit.
        if (!rawData) return null;
        data = this._normalize(rawData, provider);
        data.rawOpenWeatherMapData = rawData; // Store raw data for debugging
        if (weatherMode === 'mock') {
          data.recentRain = (mockScenario === 'bad' || mockScenario === 'extreme');
          data.autoDetectedRain = data.recentRain;
        }
        if (type !== 'mock') { // Uses APP_CONSTANTS
          _weatherDataCache.put(cacheKey, JSON.stringify(data), APP_CONSTANTS.WEATHER.CACHE_TTL);
        }
      }
    }

    data.missionSlots = this._extractMissionSlots(data, duration, startIdx);
    return data;
  },

  _normalizeLocationKey(location) {
    let locKey = (location || "Mock City, World").toLowerCase().trim();
    const coordMatch = locKey.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]).toFixed(3);
      const lon = parseFloat(coordMatch[2]).toFixed(3);
      locKey = `${lat},${lon}`;
    }
    return locKey;
  },

  _extractMissionSlots(data, durationHours, startIdx) {
    const startTime = MissionWindowService.getStartTime(startIdx);
    const endTime = startTime + (durationHours * 3600);

    console.log(`> [WEATHER] Window Calculation: Duration=${durationHours}h | Start=${new Date(startTime * 1000).toLocaleString()} | End=${new Date(endTime * 1000).toLocaleString()}`);

    const slots = [];

    // Add current slot if starting now
    if (startIdx === 0 && data.current.dt >= startTime && data.current.dt <= endTime) slots.push(data.current);

    data.days.forEach(day => {
      const dayEnd = day.dt + 86400;
      if (day.dt > endTime || dayEnd < startTime) return;

      // Add Hourly data within range
      if (day.hourly) {
        day.hourly.forEach(h => {
          if (h.dt >= startTime && h.dt <= endTime) {
            // CRITICAL: Attach dt to the slot object for sorting and night detection
            slots.push({ ...h.slot, dt: h.dt });
          }
        });
      }

      // Add critical thermal slots ONLY if they fall specifically within the temporal window
      if (day.peak && day.peak.dt >= startTime && day.peak.dt <= endTime) {
        slots.push(day.peak);
      }
      if (day.cold && day.cold.dt >= startTime && day.cold.dt <= endTime) {
        slots.push(day.cold);
      }
    });

    console.log(`> [WEATHER] Raw slots collected for filtering: ${slots.length}`);

    // Robust Deduplicate and Sort
    const unique = [];
    const seen = new Set();
    slots.filter(s => !!s && s.dt).forEach(s => {
      if (!seen.has(s.dt)) {
        seen.add(s.dt);
        unique.push(s);
      }
    });
    return unique.sort((a, b) => a.dt - b.dt);
  },

  /**
   * CORE DOMAIN LOGIC: Normalizes raw weather data into trip-planner days.
   * Returns null when `data` is null (Phase 13's disabled-provider path);
   * without this guard `const { current, forecast } = data;` throws and
   * surfaces on the client as a red Communication Failure overlay.
   */
  _normalize(data, provider) {
    if (!data) return null;
    const { current, forecast } = data;
    const tzOffset = (data.timezone_offset !== undefined) ? data.timezone_offset : (forecast.city && forecast.city.timezone !== undefined ? forecast.city.timezone : 0);

    const astro = this._calculateAstroData(current, forecast, tzOffset);
    const days = this._processForecastDays(current, forecast, provider, tzOffset, astro);
    const moonPhase = EnvironmentUtils.calculateMoonPhase(current.dt);
    const moonTimes = EnvironmentUtils.getMoonTimes(moonPhase);

    return {
      location: current.name, cityId: current.id, dt: current.dt,
      moonPhase,
      isNight: (current.dt < astro.sunriseRaw || current.dt > astro.sunsetRaw),
      moonrise: moonTimes.moonrise,
      moonset: moonTimes.moonset,
      tzOffset: tzOffset,
      sunset: astro.sunset, sunrise: astro.sunrise, sunriseRaw: astro.sunriseRaw, sunsetRaw: astro.sunsetRaw,
      lastUpdated: this._getFormattedTime(current.dt, tzOffset), lastUpdatedRaw: current.dt * 1000,
      days, current: { ...provider.formatSlot(current, true), dt: current.dt }
    };
  },

  _calculateAstroData(current, forecast, tzOffset) {
    const sunsetRaw = current.sys ? current.sys.sunset : (forecast.city ? forecast.city.sunset : 0);
    const sunriseRaw = current.sys ? current.sys.sunrise : (forecast.city ? forecast.city.sunrise : 0);
    return {
      sunriseRaw, sunsetRaw,
      sunrise: this._getFormattedTime(sunriseRaw, tzOffset),
      sunset: this._getFormattedTime(sunsetRaw, tzOffset)
    };
  },

  _processForecastDays(current, forecast, provider, tzOffset, astro) {
    const list = forecast.list || [];
    const dateList = [0, 1, 2, 3, 4].map(offset => this._getLocalDateString(current.dt + offset * 86400, tzOffset));

    return dateList.map((dateStr, idx) => {
      const blocks = list.filter(item => this._getLocalDateString(item.dt, tzOffset) === dateStr);
      if (blocks.length === 0 && idx > 0) return null;

      const getFeel = (b) => (b.main ? b.main.feels_like : (b.feels_like || (b.main ? b.main.temp : 0)));
      let peakBlock = blocks[0], coldBlock = blocks[0];
      let maxFeel = blocks[0] ? getFeel(blocks[0]) : (current.main ? current.main.feels_like : 0);
      let minFeel = blocks[0] ? getFeel(blocks[0]) : (current.main ? current.main.feels_like : 0);

      blocks.forEach(b => {
        const f = getFeel(b);
        if (f > maxFeel) { maxFeel = f; peakBlock = b; }
        if (f < minFeel) { minFeel = f; coldBlock = b; }
      });

      // Anchor the startSlot to the earliest available block of the day.
      const peakWithDt = peakBlock ? { ...provider.formatSlot(peakBlock), dt: peakBlock.dt } : provider.formatSlot(current, true);
      const coldWithDt = coldBlock ? { ...provider.formatSlot(coldBlock), dt: coldBlock.dt } : provider.formatSlot(current, true);

      // This ensures the Weather Briefing grid "START" column aligns with the beginning of the mission window.
      const startSlot = (blocks && blocks.length > 0) ? blocks[0] : null;
      const rawDaySunrise = astro.sunriseRaw + (idx * 86400);
      const rawDaySunset = astro.sunsetRaw + (idx * 86400);
      const baseDt = (idx === 0) ? current.dt : (startSlot?.dt || 0);
      const dayMoonPhase = EnvironmentUtils.calculateMoonPhase(idx === 0 ? current.dt : (startSlot?.dt || 0));
      const dayMoonTimes = EnvironmentUtils.getMoonTimes(dayMoonPhase);

      // For Today (idx 0), we only want future blocks. For future days, we want the full calendar day's cycle.
      const hourlySource = (idx === 0)
        ? blocks.filter(b => b.dt > baseDt).sort((a, b) => a.dt - b.dt)
        : blocks.sort((a, b) => a.dt - b.dt);

      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        weekday: new Date((current.dt + (idx * 86400)) * 1000).toLocaleDateString('en-US', { weekday: 'short' }),
        dt: current.dt + (idx * 86400), // Unix timestamp for the start of the day
        peak: peakWithDt,
        peakTime: peakBlock ? this._getFormattedTime(peakBlock.dt, tzOffset) : "Now",
        cold: coldWithDt,
        coldTime: coldBlock ? this._getFormattedTime(coldBlock.dt, tzOffset) : "Now",
        start: provider.formatSlot(startSlot || current),
        startTime: startSlot ? this._getFormattedTime(startSlot.dt, tzOffset) : "Now",
        hourly: hourlySource.slice(0, 24).map(b => ({
          slot: provider.formatSlot(b), time: this._getFormattedTime(b.dt, tzOffset), dt: b.dt,
          delta: Math.max(1, Math.round((b.dt - baseDt) / 3600))
        })),
        sunrise: this._getFormattedTime(rawDaySunrise, tzOffset),
        sunset: this._getFormattedTime(rawDaySunset, tzOffset),
        sunriseRaw: rawDaySunrise,
        sunsetRaw: rawDaySunset,
        moonrise: dayMoonTimes.moonrise,
        moonset: dayMoonTimes.moonset,
        moonPhase: dayMoonPhase
      };
    }).filter(d => d !== null);
  },

  _detectRecentPrecipitation(current) {
    const rain1h = current.rain ? (current.rain['1h'] || 0) : 0;
    const rain3h = current.rain ? (current.rain['3h'] || 0) : 0;
    const snow1h = current.snow ? (current.snow['1h'] || current.snow['3h'] || 0) : 0;
    return (rain1h > 0.5 || rain3h > 1.2 || snow1h > 0.5);
  },

  _getLocalDateString(dt, offset) {
    const d = new Date((dt + offset) * 1000);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  },

  _getFormattedTime(dt, offset) {
    const d = new Date((dt + offset) * 1000);
    return String(d.getUTCHours()).padStart(2, '0') + ":" + String(d.getUTCMinutes()).padStart(2, '0');
  },

  getRepresentativeTempForRange(value) {
    const bucket = this.normalizeManualTempValue(value);
    return MANUAL_TEMP_BUCKETS[bucket].temp;
  },

  getLabelForRange(value) {
    const bucket = this.normalizeManualTempValue(value);
    return MANUAL_TEMP_BUCKETS[bucket].label;
  },

  normalizeManualTempValue(value) {
    if (typeof value !== 'string') return "gt18";
    const cleanValue = value.replace('º', '').replace('\u00ba', '').replace('\u2013', '-');
    if (Object.prototype.hasOwnProperty.call(MANUAL_TEMP_BUCKETS, cleanValue)) return cleanValue;
    for (const key in MANUAL_TEMP_BUCKETS) {
      if (MANUAL_TEMP_BUCKETS[key].label.replace('º', '').replace('\u2013', '-') === cleanValue) return key;
    }
    return "gt18";
  },

  reverseGeocode(lat, lon) {
    // Policy: User context is provided via RPC params, not server properties.
    return new OpenWeatherMapProvider().reverseGeocode(lat, lon);
  }
};
