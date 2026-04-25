/**
 * BASE WEATHER PROVIDER
 * Defines the interface for all weather service implementations.
 */
class BaseWeatherProvider {
  fetch(location) { throw new Error("Method 'fetch()' must be implemented."); }
  formatSlot(match, isRealTime) { throw new Error("Method 'formatSlot()' must be implemented."); }
  reverseGeocode(lat, lon) { return `${lat.toFixed(4)}, ${lon.toFixed(4)}`; }

  /**
   * Shared normalization logic for all weather providers.
   */
  normalize(data) {
    const { current, forecast } = data;
    const list = forecast.list || [];
    const tzOffset = forecast.city?.timezone || 0;
    const nowSecs = Math.floor(Date.now() / 1000);

    const dateList = [0, 1, 2, 3, 4].map(offset => this._getLocalDate(current.dt + offset * 86400, tzOffset));

    const days = dateList.map((dateStr, idx) => {
      const blocks = list.filter(item => this._getLocalDate(item.dt, tzOffset) === dateStr);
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
      
      const hourly = hourlySource.slice(0, 4).map(b => ({
        slot: this.formatSlot(b),
        time: this._getTime(b.dt, tzOffset),
        dt: b.dt,
        delta: Math.max(1, Math.round((b.dt - nowSecs) / 3600))
      }));

      return {
        dateLabel: dateStr.split("-")[2] + "/" + dateStr.split("-")[1],
        peak: this.formatSlot(peakBlock || current),
        peakTime: peakBlock ? this._getTime(peakBlock.dt, tzOffset) : "Now",
        cold: this.formatSlot(coldBlock || current),
        coldTime: coldBlock ? this._getTime(coldBlock.dt, tzOffset) : "Now",
        start: this.formatSlot(startSlot || current),
        startTime: startSlot ? this._getTime(startSlot.dt, tzOffset) : "Now",
        hourly: hourly
      };
    }).filter(d => d !== null);
    
    const sunset = current.sys?.sunset || forecast.city?.sunset || 0;
    const sunrise = current.sys?.sunrise || forecast.city?.sunrise || 0;
    const daylightSecs = sunset - sunrise;

    return {
      location: current.name,
      cityId: current.id,
      sunset: this._getTime(sunset, tzOffset),
      sunrise: this._getTime(sunrise, tzOffset),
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

  _getLocalDate(dt, tzOffset) {
    const d = new Date((dt + tzOffset) * 1000);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  _getTime(dt, tzOffset) {
    const d = new Date((dt + tzOffset) * 1000);
    return String(d.getUTCHours()).padStart(2, '0') + ":" + String(d.getUTCMinutes()).padStart(2, '0');
  }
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
    const feel = Math.round(match.main.feels_like);
    const speed = Math.round(match.wind.speed * 3.6);
    const gust = match.wind.gust ? Math.round(match.wind.gust * 3.6) : null;
    const slot = {
      temp: Math.round(match.main.temp),
      feel: feel + "°C",
      wind: speed,
      gust: gust,
      rain: isRealTime ? 0 : Math.round((match.pop || 0) * 100),
      uvi: match.uvi || 0, // UVI is not always present in forecast blocks
      humidity: match.main.humidity,
      condition: (match.weather && match.weather[0] ? match.weather[0].main : "") || "",
      thermalIcon: WeatherInteractor.getThermalIcon(feel)
    };
    slot.severity = WeatherInteractor.getWeatherSeverity(slot);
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

  normalize(data) {
    const baseResult = super.normalize(data);
    return {
      ...baseResult,
      recentRain: true,
      autoDetectedRain: true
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
      condition: data.weather[0]?.main || "Stable",
      thermalIcon: WeatherInteractor.getThermalIcon(feel)
    };
    slot.severity = WeatherInteractor.getWeatherSeverity(slot);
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

    if (w >= 30 || g >= 40 || r >= 40 || t >= 35 || t < 0 || f < -2) {
      let reason = (r >= 40 ? `(⛈️ Heavy Rain (${r}%))` : (g >= 40 ? `🚩 Gusts (${g} km/h)` : (w >= 30 ? `🚩 Wind (${w} km/h)` : (t >= 35 ? `🥵 Heat (${t}º)` : (t < 0 ? `🧊 Freezing (${t}º)` : `🥶 Wind Chill (${f}º)`)))));
      return { severity: 2, reason, color: '#ff7675' };
    }
    if (w >= 15 || r >= 20 || t < 10 || f < 7 || (isHighIntensity ? t >= 25 : t >= 30)) {
      let reason = (r >= 20 ? `(🌧️ Rain (${r}%))` : (w >= 15 ? `💨 Breezy (${w} km/h)` : (f < 7 ? `🥶 Wind Chill (${f}º)` : (t < 10 ? `❄️ Cold (${t}º)` : `🔥 Heat (${t}º)`))));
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