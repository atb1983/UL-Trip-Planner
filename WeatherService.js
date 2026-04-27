/**
 * BASE WEATHER PROVIDER
 * Defines the interface for all weather service implementations.
 */
class BaseWeatherProvider {
  fetch(location) { throw new Error("Method 'fetch()' must be implemented."); }
  getElevation(lat, lon) { throw new Error("Method 'getElevation()' must be implemented."); }
  formatSlot(match, isRealTime) { throw new Error("Method 'formatSlot()' must be implemented."); }
  reverseGeocode(lat, lon) { return `${lat.toFixed(4)}, ${lon.toFixed(4)}`; }
}

/**
 * OPENWEATHERMAP PROVIDER
 */
class OpenWeatherMapProvider extends BaseWeatherProvider {
  constructor() {
    super();
    this.apiKey = PropertiesService.getScriptProperties().getProperty("OPENWEATHER_KEY");
    if (!this.apiKey) throw new Error("OPENWEATHER_KEY is missing from Script Properties.");
  }

  fetch(locationParams) {
    const getTime = (dt) => new Date(dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    let urlQuery = locationParams.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/)
      ? `lat=${locationParams.split(',')[0].trim()}&lon=${locationParams.split(',')[1].trim()}`
      : `q=${encodeURIComponent(locationParams)}`;

    const currentRes = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?${urlQuery}&appid=${this.apiKey}&units=metric`);
    const current = JSON.parse(currentRes.getContentText());
    if (currentRes.getResponseCode() !== 200) throw new Error(`OWM Current Error: ${current.message}`);

    const forecastRes = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/forecast?lat=${current.coord.lat}&lon=${current.coord.lon}&cnt=40&appid=${this.apiKey}&units=metric`);
    const forecast = JSON.parse(forecastRes.getContentText());
    if (forecastRes.getResponseCode() !== 200) throw new Error(`OWM Forecast Error: ${forecast.message}`);

    // Mock moonrise/moonset as OWM 2.5 doesn't provide it directly
    const moonrise = getTime(current.sys.sunrise - (2 * 3600)); // Mock 2 hours before sunrise
    const moonset = getTime(current.sys.sunset + (2 * 3600));   // Mock 2 hours after sunset

    // Fetch elevation separately (real implementation would use a dedicated Elevation API)
    const elevation = this.getElevation(current.coord.lat, current.coord.lon);

    return { current, forecast, elevation };
  }
  formatSlot(match, isRealTime = false) {
    if (!match) return { temp: "--°C", feel: "--°C", wind: "-- km/h", rain: "--%", humidity: "--%", condition: "Unknown", thermalIcon: "" };
    const tempVal = Math.round(match.main?.temp ?? 0);
    const feel = Math.round(match.main?.feels_like ?? tempVal); // Defensive: use temp if feels_like is missing
    const speed = Math.round((match.wind?.speed || 0) * 3.6);
    const gust = match.wind?.gust ? Math.round(match.wind.gust * 3.6) : null;
    const slot = {
      temp: tempVal,
      feel: feel + "°C",
      wind: speed,
      windDeg: match.wind?.deg ?? 0,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((match.pop || 0) * 100),
      uvi: match.uvi || 0, // UVI is not always present in forecast blocks
      humidity: match.main?.humidity ?? 0,
      condition: (match.weather && match.weather[0] ? match.weather[0].main : "") || "",
      thermalIcon: tempVal > 30 ? "🔥" : (tempVal < 5 ? "🧊" : "🌡️")
    };
    // Decoupled: Severity and Icons are UI/Analysis concerns, handled during normalization or by the Interactor
    return slot;
  }
  
  getElevation(lat, lon) {
    // Placeholder: A real implementation would call a dedicated Elevation API (e.g., Google Maps Elevation API)
    return Math.floor(Math.random() * 300) + 500; // Narrower mock range (500m-800m) for testing
  }

  getMoonTimes(sunriseRaw, sunsetRaw) {
    const getTime = (dt) => new Date(dt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return { moonrise: getTime(sunriseRaw - (2 * 3600)), moonset: getTime(sunsetRaw + (2 * 3600)) };
  }

  reverseGeocode(lat, lon) {
    try {
      const res = UrlFetchApp.fetch(`https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${this.apiKey}`);
      const data = JSON.parse(res.getContentText());
      if (data?.length > 0) return `${data[0].name}, ${data[0].country}`;
    } catch (e) { console.error("Geocode failed", e); }
    return `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  }
};

class MockWeatherProvider extends BaseWeatherProvider {
  constructor() {
    super();
    this.mockElevation = 648; // Realistic plateau elevation for consistent testing (e.g., near Ciudad Real)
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

      // "BAD" scenario: Consistent "Yellow" warnings (Advisory thresholds for Chill, Breezy, and Rain)
      if (scenario === 'bad') {
        temp = 8 + 3 * Math.sin((hour - 6) * Math.PI / 12); // Fluctuates between 5°C and 11°C
        pop = 0.35;
        cond = "Rain";
        windSpeed = 20 + (i % 8); // Breezy: 20-28 km/h
        humidity = 90; // Force high humidity for condensation test
      }

      // "EXTREME" scenario: survival conditions (Red warnings: Freezing, Gale, Heavy Rain)
      if (scenario === 'extreme') {
        temp = -4 + 2 * Math.sin((hour - 6) * Math.PI / 12); // Sub-zero: -6°C to -2°C
        pop = 1.0;
        cond = "Thunderstorm";
        windSpeed = 45 + (i % 15); // Gale Force: 45-60 km/h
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
          temp: isHeat ? 36 : (isExtreme ? -2 : (isBad ? 9 : (isNight ? 5 : 20))), 
          feels_like: isHeat ? 35 : (isExtreme ? -12 : (isBad ? 6 : (isNight ? 3 : 19))), 
          humidity: isHeat ? 75 : (isBad ? 90 : 60) // Set humidity to 90 for 'bad' scenario
        }, 
        coord: { lat: 40.41, lon: -3.70 }, 
        id: 9999,
        name: "Mock City", 
        sys: { sunrise: mockSunrise, sunset: mockSunset }, // Mock sunrise 6am, sunset 8pm
        moonrise: mockMoonrise, moonset: mockMoonset,
        weather: [{ main: isNight ? "Clear" : "Clouds" }], 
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
      moonPhase: Math.random(), // Random moon phase for mocks
      elevation: this.mockElevation // Add mock elevation
    }; 
  }

  getElevation(lat, lon) {
    return this.mockElevation; // Return consistent mock elevation
  }

  formatSlot(match, isRealTime = false) {
    // Defensive Default Object to prevent "undefined" errors
    const defaultSlot = {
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
      temp: tempVal,
      feel: feel + "°C",
      wind: speed,
      windDeg: data.wind?.deg ?? 0,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((data.pop || 0) * 100),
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
const MANUAL_TEMP_BUCKETS = {
  gt18: { label: ">18º", temp: 21 },
  range15_18: { label: "15–18°C", temp: 16 },
  range12_15: { label: "12–15°C", temp: 13 },
  range8_12: { label: "8–12°C", temp: 10 },
  range5_8: { label: "5–8°C", temp: 6 },
  range2_5: { label: "2–5°C", temp: 3 },
  range0_2: { label: "0–2°C", temp: 1 },
  lt0: { label: "<0°C", temp: -1 }
};

/**
 * WEATHER INTERACTOR
 * Acts as a Factory and Manager for weather providers.
 */
const WeatherInteractor = {
  getProvider(mode) {
    if (mode === 'mock') return new MockWeatherProvider();
    return new OpenWeatherMapProvider();
  },

  getWeatherData(location, forceRefresh = false, weatherMode = 'live', duration = 'day', startIdx = 0, manualTemp = "gt18", mockScenario = "clear") {
    const provider = this.getProvider(weatherMode);
    const locKey = location || "Mock City, World";
    const cacheKey = CONFIG.WEATHER.CACHE_VERSION + locKey;
    const cache = CacheService.getScriptCache();
    
    let data;
    if (!forceRefresh && weatherMode !== 'mock' && (data = cache.get(cacheKey))) {
      data = JSON.parse(data);
    } else {
      const rawData = provider.fetch(locKey, mockScenario);
      data = this._normalize(rawData, provider);
      data.rawOpenWeatherMapData = rawData; // Store raw data for debugging
      if (weatherMode === 'mock') {
        data.recentRain = (mockScenario === 'bad' || mockScenario === 'extreme');
        data.autoDetectedRain = data.recentRain;
      }
      if (weatherMode !== 'mock') {
        cache.put(cacheKey, JSON.stringify(data), CONFIG.WEATHER.CACHE_TTL);
      }
    }

    data.missionSlots = this._extractMissionSlots(data, duration, startIdx);
    return data;
  },

  _extractMissionSlots(data, duration, startIdx) {
    const mDay1 = data.days[startIdx];
    if (!mDay1) return [data.current];

    const slots = [];
    const startSlot = (startIdx === 0) ? data.current : mDay1.start;
    slots.push(startSlot);

    if (duration === 'quick') {
      if (mDay1.hourly) {
        mDay1.hourly.filter(h => h.delta <= 4).forEach(h => slots.push(h.slot));
      }
    } else {
      slots.push(mDay1.peak);
      if (mDay1.hourly) mDay1.hourly.forEach(h => slots.push(h.slot));

      if (duration === 'overnight' && data.days && data.days[startIdx + 1]) {
        slots.push(mDay1.cold); // Add night low for overnight trips
        const mDay2 = data.days[startIdx + 1];
        slots.push(mDay2.start, mDay2.peak, mDay2.cold);
        if (mDay2.hourly) mDay2.hourly.forEach(h => slots.push(h.slot));
      }
    }
    return slots.filter(s => !!s);
  },

  /**
   * CORE DOMAIN LOGIC: Normalizes raw weather data into trip-planner days.
   */
  _normalize(data, provider) {
    const { current, forecast } = data;
    const list = forecast.list || [];
    const tzOffset = forecast.city?.timezone || 0;
    const nowSecs = Math.floor(Date.now() / 1000);

    const getLocalDate = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    };

    const getTime = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return String(d.getUTCHours()).padStart(2, '0') + ":" + String(d.getUTCMinutes()).padStart(2, '0');
    };

    const sunsetRaw = current.sys?.sunset || forecast.city?.sunset || 0;
    const sunriseRaw = current.sys?.sunrise || forecast.city?.sunrise || 0;

    const dateList = [0, 1, 2, 3, 4].map(offset => getLocalDate(current.dt + offset * 86400));

    const days = dateList.map((dateStr, idx) => {
      const blocks = list.filter(item => getLocalDate(item.dt) === dateStr);
      if (blocks.length === 0 && idx > 0) return null;

      let peakBlock = blocks[0], coldBlock = blocks[0], middayBlock = blocks[0];
      let maxFeel = blocks[0]?.main.feels_like ?? current.main.feels_like;
      let minFeel = blocks[0]?.main.feels_like ?? current.main.feels_like;

      blocks.forEach(b => {
        if (b.main.feels_like > maxFeel) { maxFeel = b.main.feels_like; peakBlock = b; } 
        if (b.main.feels_like < minFeel) { minFeel = b.main.feels_like; coldBlock = b; }
        if (idx > 0) {
          const bHour = new Date((b.dt + tzOffset) * 1000).getUTCHours();
          const mHour = middayBlock ? new Date((middayBlock.dt + tzOffset) * 1000).getUTCHours() : 99;
          if (Math.abs(bHour - 12) < Math.abs(mHour - 12)) middayBlock = b;
        }
      });

      const startSlot = (idx === 0) ? (blocks[0] || null) : middayBlock;
      
      // Hourly source should follow the start point, even across date boundaries
      const baseDt = (idx === 0) ? current.dt : (startSlot?.dt || 0);
      const hourlySource = list.filter(b => b.dt > baseDt).sort((a, b) => a.dt - b.dt);
      
      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        weekday: new Date((current.dt + (idx * 86400)) * 1000).toLocaleDateString('en-US', { weekday: 'short' }),
        peak: provider.formatSlot(peakBlock || current),
        peakTime: peakBlock ? getTime(peakBlock.dt) : "Now",
        cold: provider.formatSlot(coldBlock || current),
        coldTime: coldBlock ? getTime(coldBlock.dt) : "Now",
        start: provider.formatSlot(startSlot || current),
        startTime: startSlot ? getTime(startSlot.dt) : "Now",
        hourly: hourlySource.slice(0, 4).map(b => ({
          slot: provider.formatSlot(b), time: getTime(b.dt), dt: b.dt,
          delta: Math.max(1, Math.round((b.dt - baseDt) / 3600))
        })),
        sunrise: getTime(sunriseRaw),
        sunset: getTime(sunsetRaw)
      };
    }).filter(d => d !== null);

    // Detect significant rain or snow in the last 1-3 hours from the current payload
    const rain1h = current.rain ? (current.rain['1h'] || 0) : 0;
    const rain3h = current.rain ? (current.rain['3h'] || 0) : 0;
    const snow1h = current.snow ? (current.snow['1h'] || 0) : 0;
    const hasRecentPrecipitation = (rain1h > 0.5 || rain3h > 1.2 || snow1h > 0.5);

    // Get moonrise/moonset (mocked for OWM 2.5)
    let moonrise, moonset; // Declare moonrise and moonset here
    if (data.moonrise !== undefined && data.moonset !== undefined) { // Check if already provided by raw data
        // Moonrise/moonset already provided by the raw data (e.g., MockWeatherProvider)
        moonrise = data.moonrise;
        moonset = data.moonset;
    } else if (typeof provider.getMoonTimes === 'function') { // Otherwise, try to get from provider
        const moonTimes = provider.getMoonTimes(sunriseRaw, sunsetRaw);
        moonrise = moonTimes.moonrise;
        moonset = moonTimes.moonset;
    } else { // Default if no moon times are available
        moonrise = "N/A";
        moonset = "N/A";
    }

    // Mock Moon Phase (0-1): Standard OWM scale where 0.5 is Full Moon
    // For Mock mode, we use the scenario to vary it, for Live we use a date-based estimator
    const moonPhase = (data.moonPhase !== undefined) ? data.moonPhase : (data.current.dt % 2551443) / 2551443; 

    return {
      location: current.name, cityId: current.id, dt: current.dt,
      recentRain: hasRecentPrecipitation,
      moonPhase: moonPhase,
      moonrise: moonrise,
      moonset: moonset,
      sunset: getTime(sunsetRaw), sunrise: getTime(sunriseRaw), sunriseRaw: sunriseRaw, sunsetRaw: sunsetRaw,
      lastUpdated: getTime(current.dt), lastUpdatedRaw: current.dt * 1000,
      days, current: provider.formatSlot(current, true),
      elevation: data.elevation // Pass elevation from rawData
    };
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
    // Geocoding defaults to OWM unless explicit mock is needed
    return new OpenWeatherMapProvider().reverseGeocode(lat, lon);
  }
};

/**
 * LEGACY WRAPPER for UI calls
 */
function reverseGeocode(lat, lon) {
  return WeatherInteractor.reverseGeocode(lat, lon);
}