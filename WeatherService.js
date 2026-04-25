/**
 * BASE WEATHER PROVIDER
 * Defines the interface for all weather service implementations.
 */
class BaseWeatherProvider {
  fetch(location) { throw new Error("Method 'fetch()' must be implemented."); }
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
    let urlQuery = locationParams.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/)
      ? `lat=${locationParams.split(',')[0].trim()}&lon=${locationParams.split(',')[1].trim()}`
      : `q=${encodeURIComponent(locationParams)}`;

    const currentRes = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/weather?${urlQuery}&appid=${this.apiKey}&units=metric`);
    const current = JSON.parse(currentRes.getContentText());
    if (currentRes.getResponseCode() !== 200) throw new Error(`OWM Current Error: ${current.message}`);

    const forecastRes = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/forecast?lat=${current.coord.lat}&lon=${current.coord.lon}&cnt=40&appid=${this.apiKey}&units=metric`);
    const forecast = JSON.parse(forecastRes.getContentText());
    if (forecastRes.getResponseCode() !== 200) throw new Error(`OWM Forecast Error: ${forecast.message}`);

    return { current, forecast };
  }
  formatSlot(match, isRealTime = false) {
    if (!match) return { temp: "--°C", feel: "--°C", wind: "-- km/h", rain: "--%", humidity: "--%", condition: "Unknown", thermalIcon: "" };
    const feel = Math.round(match.main?.feels_like ?? match.main?.temp ?? 0); // Defensive: use temp if feels_like is missing
    const speed = Math.round((match.wind?.speed || 0) * 3.6);
    const gust = match.wind?.gust ? Math.round(match.wind.gust * 3.6) : null;
    const slot = {
      temp: Math.round(match.main?.temp ?? 0),
      feel: feel + "°C",
      wind: speed,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((match.pop || 0) * 100),
      uvi: match.uvi || 0, // UVI is not always present in forecast blocks
      humidity: match.main.humidity,
      condition: (match.weather && match.weather[0] ? match.weather[0].main : "") || ""
    };
    // Decoupled: Severity and Icons are UI/Analysis concerns, handled during normalization or by the Interactor
    return slot;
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
  }

  fetch(loc) {
    const now = Math.floor(Date.now() / 1000);
    const today = new Date(now * 1000);
    today.setHours(0, 0, 0, 0);
    const todayStart = Math.floor(today.getTime() / 1000);

    const list = [];
    // Generate 120 hours (5 days) of hourly data to simulate a true hourly forecast API
    for (let i = 1; i <= 120; i++) {
      const dt = now + (i * 3600);
      const hour = new Date(dt * 1000).getHours();
      
      // Default diurnal cycle simulation
      let temp = 15 + 5 * Math.sin((hour - 6) * Math.PI / 12);
      let pop = 0.1;
      let cond = temp > 15 ? "Clear" : "Clouds";

      // Specific Hazard Scenario for testing: Temperature drop and Rain in next 3 hours
      if (i === 1) { temp = 15; pop = 0.1; cond = "Clear"; }
      if (i === 2) { temp = 10; pop = 0.4; cond = "Mist"; }
      if (i === 3) { temp = 8;  pop = 0.8; cond = "Rain"; }

      list.push({
        dt: dt,
        main: { 
          temp: Math.round(temp), 
          feels_like: Math.round(temp - 2), 
          humidity: Math.round(60 + 10 * Math.sin(hour * Math.PI / 12)) 
        },
        weather: [{ main: cond }],
        pop: pop,
        wind: { speed: 5 + (i % 5) }
      });
    }

    return { 
      current: { 
        main: { temp: 20, feels_like: 19, humidity: 60 }, 
        coord: { lat: 40.41, lon: -3.70 }, 
        id: 9999,
        name: "Mock City", 
        sys: { sunrise: todayStart + (6 * 3600), sunset: todayStart + (20 * 3600) }, // Mock sunrise 6am, sunset 8pm
        weather: [{ main: "Clouds" }], 
        dt: now, 
        uvi: 5, 
        wind: { speed: 5 } 
      }, 
      forecast: { 
        list: list, 
        city: { timezone: 0, sunrise: todayStart + (6 * 3600), sunset: todayStart + (20 * 3600) } 
      } 
    }; 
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
    
    const feel = Math.round(data.main.feels_like);
    const speed = Math.round((data.wind?.speed || 0) * 3.6);
    const gust = data.wind?.gust ? Math.round(data.wind.gust * 3.6) : null;
    
    const slot = {
      temp: Math.round(data.main.temp), // Store as number for logic
      feel: feel + "°C",
      wind: speed,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((data.pop || 0) * 100),
      uvi: data.uvi || 0,
      humidity: data.main.humidity,
      condition: data.weather[0]?.main || "Stable"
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

  getWeatherData(location, forceRefresh = false, weatherMode = 'live', duration = 'day', startIdx = 0, manualTemp = "gt18") {
    const provider = this.getProvider(weatherMode);
    const locKey = location || "Mock City, World";
    const cacheKey = CONFIG.WEATHER.CACHE_VERSION + locKey;
    const cache = CacheService.getScriptCache();
    
    let data;

    if (weatherMode === 'manual') {
      const temp = this.getRepresentativeTempForRange(manualTemp);
      const manualSlot = {
        temp: temp + "°C", feel: temp + "°C", wind: 0, rain: "0%", humidity: "50%",
        uvi: 0, condition: "Stable"
      };
      // Generate 4 identical days to prevent crashes when selecting future start dates in manual mode
      const manualDays = [0, 1, 2, 3].map(() => ({ 
        start: manualSlot, peak: manualSlot, cold: manualSlot, 
        dateLabel: "Manual", hourly: [], startTime: "00:00" 
      }));
      data = {
        location: "Manual Entry",
        current: manualSlot,
        days: manualDays,
        isManual: true
      };
    } else {
      if (!forceRefresh && weatherMode !== 'mock' && (data = cache.get(cacheKey))) {
        data = JSON.parse(data);
      } else {
        const rawData = provider.fetch(locKey);
        data = this._normalize(rawData, provider);
        data.rawOpenWeatherMapData = rawData; // Store raw data for debugging
        if (weatherMode === 'mock') {
          data.recentRain = true;
          data.autoDetectedRain = true;
        }
        if (weatherMode !== 'mock') {
          cache.put(cacheKey, JSON.stringify(data), CONFIG.WEATHER.CACHE_TTL);
        }
      }
    }

    data.missionSlots = this._extractMissionSlots(data, duration, startIdx);
    return data;
  },

  _extractMissionSlots(data, duration, startIdx) {
    const mDay1 = data.days[startIdx];
    if (!mDay1) return [data.current];

    const slots = [];
    if (startIdx === 0) slots.push(data.current); // Always include real-time conditions if starting today

    if (duration === 'quick') {
      if (mDay1.hourly) {
        mDay1.hourly.filter(h => h.delta <= 3).forEach(h => slots.push(h.slot));
      }
      slots.push(mDay1.start, mDay1.peak, mDay1.cold);
    } else {
      slots.push(mDay1.start, mDay1.peak, mDay1.cold);
      if (mDay1.hourly) mDay1.hourly.forEach(h => slots.push(h.slot));

      if (duration === 'overnight' && data.days && data.days[startIdx + 1]) {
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
      const hourlySource = (idx === 0) ? list.filter(b => b.dt > nowSecs).sort((a, b) => a.dt - b.dt) : blocks;
      
      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        peak: provider.formatSlot(peakBlock || current),
        peakTime: peakBlock ? getTime(peakBlock.dt) : "Now",
        cold: provider.formatSlot(coldBlock || current),
        coldTime: coldBlock ? getTime(coldBlock.dt) : "Now",
        start: provider.formatSlot(startSlot || current),
        startTime: startSlot ? getTime(startSlot.dt) : "Now",
        hourly: hourlySource.slice(0, 4).map(b => ({
          slot: provider.formatSlot(b), time: getTime(b.dt), dt: b.dt,
          delta: Math.max(1, Math.round((b.dt - nowSecs) / 3600))
        }))
      };
    }).filter(d => d !== null);

    const sunset = current.sys?.sunset || forecast.city?.sunset || 0;
    const sunrise = current.sys?.sunrise || forecast.city?.sunrise || 0;

    return {
      location: current.name, cityId: current.id, dt: current.dt,
      sunset: getTime(sunset), sunrise: getTime(sunrise), sunriseRaw: sunrise, sunsetRaw: sunset,
      lastUpdated: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), lastUpdatedRaw: Date.now(),
      days, current: provider.formatSlot(current, true)
    };
  },

  getRepresentativeTempForRange(value) {
    const bucket = this.normalizeManualTempValue(value);
    return MANUAL_TEMP_BUCKETS[bucket].temp;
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