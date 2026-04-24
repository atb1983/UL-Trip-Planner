/**
 * BASE WEATHER PROVIDER
 * Defines the interface for all weather service implementations.
 */
class BaseWeatherProvider {
  fetch(location) { throw new Error("Method 'fetch()' must be implemented."); }
  normalize(data) { throw new Error("Method 'normalize()' must be implemented."); }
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

    const forecastRes = UrlFetchApp.fetch(`https://api.openweathermap.org/data/2.5/forecast?lat=${current.coord.lat}&lon=${current.coord.lon}&appid=${this.apiKey}&units=metric`);
    const forecast = JSON.parse(forecastRes.getContentText());
    if (forecastRes.getResponseCode() !== 200) throw new Error(`OWM Forecast Error: ${forecast.message}`);

    return { current, forecast };
  }

  normalize(data) {
    const { current, forecast } = data;
    const list = forecast.list || [];
    const tzOffset = forecast.city.timezone || 0;

    const getLocalDate = (dt) => { // Helper function for date formatting
      const d = new Date((dt + tzOffset) * 1000);
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    };
    const getTime = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return String(d.getUTCHours()).padStart(2, '0') + ":" + String(d.getUTCMinutes()).padStart(2, '0');
    };

    const dateList = [0, 1, 2, 3].map(offset => getLocalDate(current.dt + offset * 86400));

    const days = dateList.map((dateStr, idx) => {
      const blocks = list.filter(item => getLocalDate(item.dt) === dateStr); // Filter forecast blocks for this specific day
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
      
      // Extract next forecast slots for "Quick Out" hourly pivot
      // Filter against actual real-time to ensure we only show future blocks
      const nowSecs = Math.floor(Date.now() / 1000);
      const hourlySource = (idx === 0) ? list.filter(b => b.dt > nowSecs).sort((a, b) => a.dt - b.dt) : blocks;
      
      const hourly = hourlySource.slice(0, 4).map(b => ({
        slot: this.formatSlot(b),
        time: getTime(b.dt),
        dt: b.dt,
        delta: Math.max(1, Math.round((b.dt - nowSecs) / 3600))
      }));

      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        peak: this.formatSlot(peakBlock || current),
        peakTime: peakBlock ? getTime(peakBlock.dt) : "Now",
        cold: this.formatSlot(coldBlock || current),
        coldTime: coldBlock ? getTime(coldBlock.dt) : "Now",
        start: this.formatSlot(startSlot || current),
        startTime: startSlot ? getTime(startSlot.dt) : "Now",
        hourly: hourly
      };
    }).filter(d => d !== null);
    
    const sunset = (current.sys?.sunset) || (forecast.city?.sunset);
    const sunrise = (current.sys?.sunrise) || (forecast.city?.sunrise);
    const daylightSecs = sunset - sunrise;

    return {
      location: current.name,
      cityId: current.id,
      sunset: getTime(sunset), // Formatted sunset time
      sunrise: getTime(sunrise), // Formatted sunrise time
      sunriseRaw: sunrise,
      sunsetRaw: sunset,
      dt: current.dt,
      daylight: `${Math.floor(daylightSecs / 3600)}h ${Math.floor((daylightSecs % 3600) / 60)}m`,
      lastUpdated: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      lastUpdatedRaw: Date.now(),
      days: days,
      current: this.formatSlot(current, true)
    };
  }

  formatSlot(match, isRealTime = false) {
    if (!match) return { temp: "--°C", feel: "--°C", wind: "-- km/h", rain: "--%", humidity: "--%", condition: "Unknown", thermalIcon: "" };
    const feel = Math.round(match.main.feels_like);
    const speed = Math.round(match.wind.speed * 3.6);
    const gust = match.wind.gust ? Math.round(match.wind.gust * 3.6) : null;
    return {
      temp: Math.round(match.main.temp),
      feel: feel + "°C",
      wind: speed + " km/h",
      gust: gust,
      rain: isRealTime ? "0%" : (Math.round((match.pop || 0) * 100) + "%"),
      uvi: match.uvi || 0, // UVI is not always present in forecast blocks
      humidity: match.main.humidity + "%",
      condition: (match.weather && match.weather[0] ? match.weather[0].main : "") || "",
      thermalIcon: WeatherInteractor.getThermalIcon(feel)
    };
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

    return { 
      current: { 
        main: { temp: 20, feels_like: 19, humidity: 60 }, 
        coord: { lat: 40.41, lon: -3.70 }, 
        name: "Mock City", 
        sys: { sunrise: todayStart + (6 * 3600), sunset: todayStart + (20 * 3600) }, // Mock sunrise 6am, sunset 8pm
        weather: [{ main: "Clouds" }], 
        dt: now, 
        uvi: 5, 
        wind: { speed: 5 } 
      }, 
      forecast: { 
        list: [
          // Day 0 (Today) - 3-hour blocks
          { dt: todayStart + (9 * 3600), main: { temp: 22, feels_like: 21, humidity: 55 }, weather: [{ main: "Clear" }], pop: 0, wind: { speed: 6 } },
          { dt: todayStart + (12 * 3600), main: { temp: 25, feels_like: 24, humidity: 50 }, weather: [{ main: "Clear" }], pop: 0, wind: { speed: 7 } },
          { dt: todayStart + (15 * 3600), main: { temp: 23, feels_like: 22, humidity: 58 }, weather: [{ main: "Clouds" }], pop: 0.1, wind: { speed: 4 } },
          { dt: todayStart + (18 * 3600), main: { temp: 18, feels_like: 17, humidity: 70 }, weather: [{ main: "Clouds" }], pop: 0.2, wind: { speed: 3 } },
          { dt: todayStart + (21 * 3600), main: { temp: 15, feels_like: 14, humidity: 75 }, weather: [{ main: "Clear" }], pop: 0, wind: { speed: 2 } },
          
          // Day 1 (Tomorrow)
          { dt: todayStart + (24 * 3600) + (3 * 3600), main: { temp: 10, feels_like: 8, humidity: 90 }, weather: [{ main: "Mist" }], pop: 0.4, wind: { speed: 5 } },
          { dt: todayStart + (24 * 3600) + (6 * 3600), main: { temp: 12, feels_like: 10, humidity: 85 }, weather: [{ main: "Rain" }], pop: 0.8, wind: { speed: 12 } },
          { dt: todayStart + (24 * 3600) + (9 * 3600), main: { temp: 14, feels_like: 12, humidity: 80 }, weather: [{ main: "Rain" }], pop: 0.7, wind: { speed: 10 } },
          { dt: todayStart + (24 * 3600) + (12 * 3600), main: { temp: 16, feels_like: 15, humidity: 75 }, weather: [{ main: "Clouds" }], pop: 0.5, wind: { speed: 8 } },
          { dt: todayStart + (24 * 3600) + (15 * 3600), main: { temp: 18, feels_like: 17, humidity: 70 }, weather: [{ main: "Clear" }], pop: 0.3, wind: { speed: 6 } },

          // Day 2 (Day After Tomorrow)
          { dt: todayStart + (48 * 3600) + (6 * 3600), main: { temp: 5, feels_like: 2, humidity: 95 }, weather: [{ main: "Snow" }], pop: 1.0, wind: { speed: 20 } },
          { dt: todayStart + (48 * 3600) + (12 * 3600), main: { temp: 8, feels_like: 5, humidity: 90 }, weather: [{ main: "Snow" }], pop: 0.9, wind: { speed: 18 } },
          { dt: todayStart + (48 * 3600) + (18 * 3600), main: { temp: 3, feels_like: 0, humidity: 80 }, weather: [{ main: "Clear" }], pop: 0.2, wind: { speed: 10 } }
        ], 
        city: { timezone: 0, sunrise: todayStart + (6 * 3600), sunset: todayStart + (20 * 3600) } 
      } 
    }; 
  }

  normalize(data) {
    const { current, forecast } = data;
    const list = forecast.list || [];
    const tzOffset = forecast.city?.timezone || 0;

    const getLocalDate = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    };
    const getTime = (dt) => {
      const d = new Date((dt + tzOffset) * 1000);
      return String(d.getUTCHours()).padStart(2, '0') + ":" + String(d.getUTCMinutes()).padStart(2, '0');
    };

    const dateList = [0, 1, 2, 3].map(offset => getLocalDate(current.dt + offset * 86400));

    const days = dateList.map((dateStr, idx) => {
      const blocks = list.filter(item => getLocalDate(item.dt) === dateStr);
      
      const peak = blocks.length > 0 ? blocks.reduce((prev, curr) => (prev.main.temp > curr.main.temp) ? prev : curr) : current;
      const cold = blocks.length > 0 ? blocks.reduce((prev, curr) => (prev.main.temp < curr.main.temp) ? prev : curr) : current;
      const start = blocks.length > 0 ? blocks[0] : current;

      // Standardize filtering against current time for mock data as well
      const nowSecs = Math.floor(Date.now() / 1000);
      const hourlySource = (idx === 0) ? list.filter(b => b.dt > nowSecs).sort((a, b) => a.dt - b.dt) : blocks;
      
      const hourly = hourlySource.slice(0, 4).map(b => ({
        slot: this.formatSlot(b),
        time: getTime(b.dt),
        dt: b.dt,
        delta: Math.max(1, Math.round((b.dt - nowSecs) / 3600))
      }));

      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        peak: this.formatSlot(peak),
        peakTime: blocks.length > 0 ? getTime(peak.dt) : "Now",
        cold: this.formatSlot(cold),
        coldTime: blocks.length > 0 ? getTime(cold.dt) : "Now",
        start: this.formatSlot(start),
        startTime: blocks.length > 0 ? getTime(start.dt) : "Now",
        hourly: hourly
      };
    });

    const sunset = current.sys?.sunset || 0;
    const sunrise = current.sys?.sunrise || 0;
    const daylightSecs = sunset - sunrise;
    
    return {
      location: current.name || "Mock City",
      cityId: 9999, 
      sunset: getTime(sunset),
      sunrise: getTime(sunrise),
      sunriseRaw: sunrise,
      sunsetRaw: sunset,
      dt: current.dt,
      daylight: `${Math.floor(daylightSecs / 3600)}h ${Math.floor((daylightSecs % 3600) / 60)}m`,
      lastUpdated: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      lastUpdatedRaw: Date.now(),
      days: days,
      current: this.formatSlot(current, true),
      recentRain: true, // Always true for mock data to simulate muddy conditions
      autoDetectedRain: true // Indicate it's auto-detected by the mock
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
    
    return {
      temp: Math.round(data.main.temp), // Store as number for logic
      feel: feel + "°C",
      wind: speed,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((data.pop || 0) * 100),
      uvi: data.uvi || 0,
      humidity: data.main.humidity,
      condition: data.weather[0]?.main || "Stable",
      thermalIcon: WeatherInteractor.getThermalIcon(feel)
    };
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
    const locKey = location || "Ciudad Real, ES";
    const cacheKey = CONFIG.WEATHER.CACHE_VERSION + locKey;
    const cache = CacheService.getScriptCache();
    
    let data;

    if (weatherMode === 'manual') {
      const temp = this.getRepresentativeTempForRange(manualTemp);
      const manualSlot = {
        temp: temp + "°C", feel: temp + "°C", wind: 0, rain: "0%", humidity: "50%",
        uvi: 0, condition: "Stable", thermalIcon: this.getThermalIcon(temp)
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
        data = provider.normalize(rawData);
        data.rawOpenWeatherMapData = rawData; // Store raw data for debugging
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
        mDay1.hourly.filter(h => h.delta <= 6).forEach(h => slots.push(h.slot));
      }
      if (slots.length === 1 && mDay1.start) slots.push(mDay1.start);
    } else {
      // For Full Day or Overnight, scan all hourly blocks to ensure worst-case scenario is captured
      if (mDay1.hourly && mDay1.hourly.length > 0) {
        mDay1.hourly.forEach(h => slots.push(h.slot));
      } else {
        slots.push(mDay1.start, mDay1.peak, mDay1.cold);
      }

      if (duration === 'overnight' && data.days && data.days[startIdx + 1]) {
        const mDay2 = data.days[startIdx + 1];
        if (mDay2.hourly && mDay2.hourly.length > 0) {
          mDay2.hourly.forEach(h => slots.push(h.slot));
        } else {
          slots.push(mDay2.peak, mDay2.cold);
        }
      }
    }
    return slots.filter(s => !!s);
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

  getWeatherSeverity(slot, isHighIntensity) {
    if (!slot) return { severity: 0, reason: "", color: "" };
    const t = parseInt(slot.temp);
    const f = parseInt(slot.feel);
    const w = parseInt(slot.wind);
    const g = slot.gust ? parseInt(slot.gust) : 0;
    const r = parseInt(slot.rain);

    if (w >= 30 || g >= 40 || r > 70 || t >= 35 || t < 0 || f < -2) {
      let reason = g >= 40 ? ` (🚩 Gusts: ${g}km/h)` : (w >= 30 ? ` (🚩 Wind: ${w}km/h)` : (r > 70 ? ` (⛈️ Heavy Rain: ${r}%)` : (t >= 35 ? ` (🥵 Heat: ${t}°C)` : (t < 0 ? ` (🧊 Freezing: ${t}°C)` : ` (🥶 Wind Chill: ${f}°C)`))));
      return { severity: 2, reason, color: '#ff7675' };
    }
    if (w >= 15 || r > 40 || t < 10 || f < 7 || (isHighIntensity ? t >= 25 : t >= 30)) {
      let reason = r > 40 ? ` (🌧️ Rain: ${r}%)` : (w >= 15 ? ` (💨 Breezy: ${w}km/h)` : (f < 7 ? ` (🥶 Wind Chill: ${f}°C)` : (t < 10 ? ` (❄️ Cold: ${t}°C)` : ` (🔥 Heat: ${t}°C)`)));
      return { severity: 1, reason, color: '#f1c40f' };
    }
    return { severity: 0, reason: "", color: "" };
  },

  getEmoji(c, isNight = false) {
    if (!c) return isNight ? '🌙' : '🌡️';
    const cond = c.toLowerCase();
    if (cond.includes('rain') || cond.includes('drizzle')) return '🌧️';
    if (cond.includes('cloud')) return '☁️';
    if (cond.includes('clear') || cond.includes('sun')) return isNight ? '🌙' : '☀️';
    if (cond.includes('mist') || cond.includes('fog') || cond.includes('haze')) return '🌫️';
    return isNight ? '🌙' : '🌡️';
  },

  getRainIcon(rain, condition) {
    const r = parseInt(rain) || 0;
    const isCloudy = (condition || "").toLowerCase().includes("cloud");
    return r > 40 ? "🌧️" : (r > 0 ? "🌦️" : (isCloudy ? "☁️" : "☀️"));
  },

  getThermalIcon(feelTemp) {
    const feel = parseInt(feelTemp);
    if (isNaN(feel)) return "";
    let icon = "", tip = "", sevClass = "";
    if (feel < 0) { icon = "🧊"; tip = `Freezing (${feel}°C): Sub-zero perceived temperature.`; sevClass = "tooltip-red"; }
    else if (feel < 10) { icon = "❄️"; tip = `Cold (${feel}°C): Feels below 10°C. Insulation required.`; sevClass = "tooltip-yellow"; }
    else if (feel >= 35) { icon = "🥵"; tip = `Extreme Heat (${feel}°C): Risk of heat stroke.`; sevClass = "tooltip-red"; }
    else if (feel >= 30) { icon = "🔥"; tip = `High Heat (${feel}°C): Significant thermal stress.`; sevClass = "tooltip-yellow"; }
    else if (feel >= 25) { icon = "☀️"; tip = "Warm: Pleasant summer conditions."; }
    return icon ? `<span class="has-tooltip" onclick="toggleCustomTooltip(event, this)" style="cursor: help; margin-left: 2px;">${icon}<div class="custom-tooltip ${sevClass}">${tip}</div></span>` : "";
  },

  reverseGeocode(lat, lon) {
    // Geocoding defaults to OWM unless explicit mock is needed
    return new OpenWeatherMapProvider().reverseGeocode(lat, lon);
  }
};

/**
 * HELPER: Returns UV risk levels, icons, and narrative strings.
 */
WeatherInteractor.getUVNarrative = function(uvi) {
  const val = parseInt(uvi) || 0;
  const risk = val >= 11 ? "extreme" : (val >= 8 ? "very high" : (val >= 6 ? "high" : (val >= 3 ? "moderate" : "low")));
  const icon = val >= 6 ? "⚠️ ☀️" : "☀️";
  const color = val >= 8 ? "#ff4d4d" : (val >= 6 ? "#e67e22" : (val >= 3 ? "#f1c40f" : "#4ade80"));
  const spf = val >= 11 ? "50+" : (val >= 8 ? "50" : (val >= 6 ? "30-50" : "30"));
  const line = val >= 3 ? `, with <b>${risk} UV exposure</b> ${icon}` : "";
  
  return { val, risk, icon, color, spf, line };
};


/**
 * HELPER: Returns rain icons, colors, and descriptors to ensure UI consistency.
 */
WeatherInteractor.getRainNarrative = function(rainProb) {
  const r = parseInt(rainProb) || 0;
  if (r >= 70) return { icon: "⛈️", desc: "Storms/Torrents", color: "#ff7675" };
  if (r >= 40) return { icon: "🌧️", desc: "Very Rainy", color: "#ff7675" };
  if (r > 15) return { icon: "☁️", desc: "Rainy", color: "#3498db" };
  return { icon: null, desc: "", color: "#eee" };
};

/**
 * LEGACY WRAPPER for UI calls
 */
function reverseGeocode(lat, lon) {
  return WeatherInteractor.reverseGeocode(lat, lon);
}