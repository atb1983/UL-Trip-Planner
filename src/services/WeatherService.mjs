/**
 * Phase 24 — bare-global reads of PropertiesService / UrlFetchApp /
 * CacheService migrated to direct utility imports. The shim's globals
 * no longer exist on globalThis post-trim, so these explicit imports
 * are REQUIRED.
 *
 * P6.0 PR-N: providers extracted into src/services/weather-providers/
 * for the Dependency Inversion SOLID principle (per
 * proposal/implementation_roadmap.md §P6.0). Re-imported here so
 * WeatherInteractor (below) can use them in local scope, AND
 * re-exported so the 11 existing consumer files that import these
 * names from WeatherService.mjs continue to work without changes.
 *
 * Public surface preserved (no migration of import sites required):
 *   import { BaseWeatherProvider, OpenWeatherMapProvider, MockWeatherProvider } from '../services/WeatherService.mjs';
 *
 * P6.1 will introduce true DI via constructor injection — at that
 * point WeatherService.mjs will become a thin shell that receives a
 * provider via `new WeatherService(provider)` and the re-exports here
 * will move to the new DI container.
 */
export function createTtlCache() {
  const store = new Map();
  return {
    get(k) { const e = store.get(k); if (!e) return null; if (e.expiry && Date.now() > e.expiry) { store.delete(k); return null; } return e.value; },
    put(k, v, ttl = 0) { store.set(k, { value: v, expiry: ttl > 0 ? Date.now() + (ttl * 1000) : 0 }); },
    delete(k) { store.delete(k); },
    clear() { store.clear(); },
    // Serialisable snapshot for restart-persistent caches (server only,
    // opt-in via attachWeatherCachePersistence). Entries are
    // [key, value, remainingTtlSeconds] rows so a reload can restore them
    // with their original remaining lifetime.
    dump() {
      const out = [];
      store.forEach((e, k) => {
        const remaining = e.expiry ? Math.max(0, Math.round((e.expiry - Date.now()) / 1000)) : 0;
        out.push([k, e.value, remaining]);
      });
      return out;
    },
    load(entries) {
      if (!Array.isArray(entries)) return;
      for (let i = 0; i < entries.length; i++) {
        const row = entries[i];
        if (!Array.isArray(row) || row.length < 2) continue;
        const ttl = (typeof row[2] === 'number' && row[2] > 0) ? row[2] : 0;
        store.set(String(row[0]), { value: row[1], expiry: ttl > 0 ? Date.now() + (ttl * 1000) : 0 });
      }
    }
  };
}

/**
 * Opt-in restart-persistent cache (server only). The server's WeatherService
 * instance cache is in-memory, so a server restart cold-caches every forecast
 * (user report: after restarting the server the active trip showed no
 * forecast). This wires a TTL cache to a caller-provided { read, write }
 * adapter (the caller owns the fs surface — this shared module never imports
 * fs, so the browser path is unchanged). Writes are coalesced by the caller's
 * adapter if desired; the default here writes on every put.
 *
 * Privacy: cached payloads can embed raw coordinates — persistence is ONLY
 * active when the caller opts in (server env WEATHER_CACHE_FILE).
 */
export function attachWeatherCachePersistence(cache, { read, write }) {
  if (!cache || typeof cache.dump !== 'function' || typeof cache.load !== 'function') return false;
  if (typeof read !== 'function' || typeof write !== 'function') return false;
  try {
    const raw = read();
    if (raw) {
      const parsed = JSON.parse(raw);
      cache.load(parsed);
    }
    const origPut = cache.put.bind(cache);
    cache.put = function (k, v, ttl) {
      origPut(k, v, ttl);
      try { write(JSON.stringify(cache.dump())); } catch (_) { /* persistence is best-effort */ }
    };
    return true;
  } catch (_) {
    return false;
  }
}

// Weather data refresh interval (seconds) — user-configurable in the Weather
// settings config panel (WeatherConfigPanel). The panel publishes
// window.getWeatherCacheTtl() from `td_weather_cache_ttl`; fall back to the
// APP_CONSTANTS default (6 hours).
function _weatherCacheTtl() {
  try {
    if (typeof window !== 'undefined' && typeof window.getWeatherCacheTtl === 'function') {
      const ttl = window.getWeatherCacheTtl();
      if (typeof ttl === 'number' && ttl > 0) return ttl;
    }
  } catch (_) {}
  return (typeof APP_CONSTANTS !== 'undefined' && APP_CONSTANTS.WEATHER && APP_CONSTANTS.WEATHER.CACHE_TTL) || 900;
}

// Format a Date or timestamp for weather display. Routes through the
// app's TimeFormat preference so the whole UI follows the user's 12h/24h
// toggle; falls back to explicit 24h (en-GB) when unavailable (e.g. SSR/early boot).
function _wxTime(ms) {
  try {
    if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatClock === 'function') {
      return window.TimeFormat.formatClock(ms);
    }
  } catch (_) { /* fallback */ }
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor &&
        typeof window.TripTimeAdvisor.TimeFormat === 'object' &&
        typeof window.TripTimeAdvisor.TimeFormat.formatClock === 'function') {
      return window.TripTimeAdvisor.TimeFormat.formatClock(ms);
    }
  } catch (_) { /* fallback */ }
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

// P6.0: providers now live in standalone files. Import locally so
// WeatherInteractor can reference them in scope, AND re-export so
// existing consumers keep working (no import-site migration yet).
import { BaseWeatherProvider } from './weather-providers/BaseWeatherProvider.mjs';
import { OpenWeatherMapProvider } from './weather-providers/OpenWeatherMapProvider.mjs';
import { MockWeatherProvider } from './weather-providers/MockWeatherProvider.mjs';
import { WeatherNextProvider } from './weather-providers/WeatherNextProvider.mjs';
import { LogisticsEvaluator } from './LogisticsEvaluator.mjs';
import { MissionWindowService } from './MissionWindowService.mjs';
import { WeatherDemoState } from './WeatherDemoState.mjs';
// The ONE owner of "what does this air feel like on a body in motion".
// Attached additively to the slots below as `effectiveC`; the provider's own
// `feel` keeps its meaning, so every existing consumer is unaffected.
import { effectiveForSlot } from '../../js/effective-temperature.mjs';
import { recentMean as climateMean14, recordDailyMean as recordClimateMean } from '../../js/climate-history.mjs';

export const EnvironmentUtils = {
  calculateMoonPhase(dt) {
    if (typeof window !== 'undefined' && window.LunarUtils && window.LunarUtils.lunarFrac) {
      return window.LunarUtils.lunarFrac(dt * 1000);
    }
    return (dt % 2551443) / 2551443;
  },
  getMoonTimes(phase) {
    if (typeof window !== 'undefined' && window.LunarUtils && window.LunarUtils.lunarRiseSet) {
      return window.LunarUtils.lunarRiseSet(phase);
    }
    const riseHour = (6 + (phase * 24)) % 24;
    const setHour = (riseHour + 12) % 24;
    const format = (h) => {
      const hh = Math.floor(h);
      const mm = Math.round((h - hh) * 60);
      return `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
    };
    return { moonrise: format(riseHour), moonset: format(setHour) };
  }
};

export { BaseWeatherProvider, OpenWeatherMapProvider, MockWeatherProvider, WeatherNextProvider, LogisticsEvaluator, WeatherDemoState };

/**
 * INTERNAL WEATHER CONSTANTS
 */
export const MANUAL_TEMP_BUCKETS = {
  gt18: { label: "21°C+", temp: 22 },
  range15_18: { label: "17–20°C", temp: 18 },
  range12_15: { label: "13–16°C", temp: 14 },
  range8_12: { label: "9–12°C", temp: 10 },
  range5_8: { label: "5–8°C", temp: 6 },
  range2_5: { label: "1–4°C", temp: 2 },
  range0_2: { label: "−4–0°C", temp: -2 },
  lt0: { label: "≤−5°C", temp: -1 },
};

// ── module-level weather-data cache (Phase 24) ─────────────────────────────
// P6.0: the geocode cache (`_geocodeCache`) moved with the
// OpenWeatherMapProvider into weather-providers/OpenWeatherMapProvider.mjs
// (the provider owns its cache). Only the weather-DATA cache stays here,
// used by WeatherInteractor.getWeatherData for non-mock providers.
const _weatherDataCache = createTtlCache();

/**
 * WEATHER INTERACTOR
 * Acts as a Factory and Manager for weather providers.
 *
 * P6.0 note: WeatherInteractor is NOT modified. The provider classes it
 * instantiates (`new MockWeatherProvider()` / `new OpenWeatherMapProvider()`)
 * now come from the re-exported imports at the top of this file (which
 * resolve to the new standalone provider files). Behavior is byte-identical
 * to the pre-extraction version.
 */
export const WeatherInteractor = {
  _providers: {},

  getProvider(mode) {
    const normalized = (mode === 'mock' || mode === 'manual') ? 'mock'
      : (mode === 'weathernext') ? 'weathernext'
      : 'live';
    if (!this._providers[normalized]) {
      this._providers[normalized] = (normalized === 'mock')
        ? new MockWeatherProvider()
        : (normalized === 'weathernext')
          ? new WeatherNextProvider()
          : new OpenWeatherMapProvider();
    }
    return this._providers[normalized];
  },

  getWeatherData(locationInfo, forceRefresh = false, weatherMode = 'live', duration = 'day', startIdx = 0, manualTemp = "gt18", mockScenario = "clear", missionWindow = null) {
    const provider = this.getProvider(weatherMode);

    // Ensure coordinates and name are correctly extracted before any logic executes
    const isObj = (typeof locationInfo === 'object' && locationInfo !== null);
    const name = isObj ? locationInfo.name : locationInfo;
    const lat = isObj ? (locationInfo.lat ?? null) : null;
    const lon = isObj ? (locationInfo.lon ?? null) : null;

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
          time: _wxTime(hrDt * 1000),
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
          sunrise: _wxTime(sunriseRaw * 1000),
          sunset: _wxTime(sunsetRaw * 1000),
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
        sunset: _wxTime((todayStart + 20 * 3600) * 1000),
        sunrise: _wxTime((todayStart + 6 * 3600) * 1000),
        sunriseRaw: todayStart + 6 * 3600,
        sunsetRaw: todayStart + 20 * 3600,
        lastUpdated: "N/A",
        lastUpdatedRaw: now * 1000,
        fetchedAt: Date.now(),
        days: [createDay(0), createDay(1), createDay(2)],
        current: { ...hourly72[0].slot, dt: now },
        astroEvents: []
      };
      data.tzOffset = 0; // Manual mode uses script default TZ
      globalThis._Logger?.debug("> [WeATHER] manual synthesis for:", { name, manualTemp });
    } else {
      const type = (weatherMode === 'mock' || weatherMode === 'manual') ? 'mock'
        : (weatherMode === 'weathernext') ? 'weathernext'
        : 'live';

      // Prioritize coordinates over city name for accurate forecasting
      const searchSource = (lat !== null && lon !== null) ? `${lat},${lon}` : name;
      const locKey = this._normalizeLocationKey(searchSource);

      // Resolve the effective demo scenario eagerly so the cache key is
      // stable AND scenario-specific. This stops a 'clear' result leaking
      // into an 'extreme' surface and — critically — lets demo/mock results
      // be cached (previously they were never cached, so every identical
      // demo request re-fetched the provider and re-logged "Requested for").
      // For a real (enabled) provider the scenario is irrelevant, so it is
      // omitted from the key.
      let effectiveScenario = mockScenario;
      if (provider.disabled && weatherMode !== 'mock') {
        effectiveScenario = WeatherDemoState.getDemoScenario(locKey);
      }
      const scenarioSuffix = (weatherMode === 'mock' || provider.disabled) ? '_' + effectiveScenario : '';
      const cacheKey = APP_CONSTANTS.WEATHER.CACHE_VERSION + '_' + type + '_' + locKey + scenarioSuffix;

      if (!forceRefresh && (data = _weatherDataCache.get(cacheKey))) {
        data = JSON.parse(data);
        globalThis._Logger?.debug('> [WeATHER] cache HIT for:', { name, weatherMode, mockScenario: effectiveScenario });
      } else {
        globalThis._Logger?.info('> [WeATHER] Requested for:', { name, lat, lon, weatherMode, duration, startIdx, isCustom: missionWindow?.isCustom, manualTemp, mockScenario: effectiveScenario });
        let actualProvider = provider;
        let rawData = provider.fetch(locKey, mockScenario);
        if (!rawData && provider.disabled) {
          // Demo fallback when API key is missing: delegate to the single
          // source of truth (WeatherDemoState) for scenario resolution +
          // mock data generation. This replaces the inline scenario
          // hashing + localStorage reads that were duplicated here.
          actualProvider = WeatherDemoState.getMockProvider();
          rawData = actualProvider.fetch(locKey, effectiveScenario);
        }
        if (!rawData) return null;
        data = this._normalize(rawData, actualProvider);
        data.rawOpenWeatherMapData = rawData; // Store raw data for debugging
        data.isDemo = !provider || provider.disabled || weatherMode === 'mock';
        data.demoScenario = effectiveScenario;
        if (weatherMode === 'mock' || (provider && provider.disabled)) {
          data.recentRain = (effectiveScenario === 'bad' || effectiveScenario === 'extreme' || effectiveScenario === 'rainy' || effectiveScenario === 'storm');
          data.autoDetectedRain = data.recentRain;
        }
        // Cache ALL results (live, demo, and mock) so identical requests
        // during a render storm collapse into a single provider fetch.
        _weatherDataCache.put(cacheKey, JSON.stringify(data), _weatherCacheTtl());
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
    if (typeof durationHours !== 'number' || isNaN(durationHours)) {
      durationHours = MissionWindowService.getDurationHours(startIdx, durationHours);
    }
    const numHours = (typeof durationHours === 'number' && !isNaN(durationHours)) ? durationHours : 24;
    const startTime = MissionWindowService.getStartTime(startIdx);
    const endTime = startTime + (numHours * 3600);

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

    const payload = {
      location: current.name, cityId: current.id, dt: current.dt,
      moonPhase,
      isNight: (current.dt < astro.sunriseRaw || current.dt > astro.sunsetRaw),
      moonrise: moonTimes.moonrise,
      moonset: moonTimes.moonset,
      tzOffset: tzOffset,
      sunset: astro.sunset, sunrise: astro.sunrise, sunriseRaw: astro.sunriseRaw, sunsetRaw: astro.sunsetRaw,
      lastUpdated: this._getFormattedTime(current.dt, tzOffset), lastUpdatedRaw: current.dt * 1000,
      // When THIS process fetched the payload — not the provider's observation
      // time above. Set only on a real fetch, so a cache hit keeps the original
      // stamp while a forced refresh advances it. "Updated HH:MM" badges read
      // this: an observation time can legitimately sit still through a refresh
      // (same 3-hour block), which makes a working refresh look like a dead one.
      fetchedAt: Date.now(),
      days, current: { ...provider.formatSlot(current, true), dt: current.dt }
    };
    this._attachEffectiveTemps(payload, astro, current.coord || null, !!data.isDemo);
    return payload;
  },

  /**
   * Attach `effectiveC` to the current reading and to each day's start / peak /
   * cold slots, computed by the ONE engine in js/effective-temperature.mjs.
   *
   * Additive by contract: `feel` keeps stating the provider's apparent
   * temperature, and only consumers that ask for the better reading read
   * `effectiveC`. The engine reports every term it could NOT compute, so a
   * payload with no UV index (OpenWeather 2.5) simply carries no solar gain
   * instead of a fabricated clear sky.
   *
   * Trajectory is the next CHRONOLOGICAL reading inside the payload: a cold
   * slot is nudged by the day's first hourly block (the warming that follows
   * dawn), a peak slot by the next day's first block (the cooling that follows
   * the afternoon). Ground memory is the day's own mean, which is the only
   * surface-history statement this payload makes.
   */
  _attachEffectiveTemps(payload, astro, coord, isDemo) {
    if (!payload) return payload;
    // 14-day acclimatization: the engine biases toward feeling colder after a
    // cold fortnight. `recentMean` answers null until the app's own history has
    // enough distinct days, so a fresh install simply has no term.
    let climate = null;
    try {
      if (typeof climateMean14 === 'function') climate = climateMean14();
    } catch (_) { climate = null; }
    const mean14 = climate && climate.meanC != null ? climate.meanC : null;
    const latDeg = coord && isFinite(Number(coord.lat)) ? Number(coord.lat) : null;
    const lonDeg = coord && isFinite(Number(coord.lon)) ? Number(coord.lon) : null;
    const nightAt = (dt) => {
      const t = Number(dt);
      const sunrise = Number(astro && astro.sunriseRaw) || 0;
      const sunset = Number(astro && astro.sunsetRaw) || 0;
      if (!isFinite(t) || !sunrise || !sunset) return false;
      return t < sunrise || t > sunset;
    };
    const days = Array.isArray(payload.days) ? payload.days : [];
    // Day means, used as the surface memory proxy. Computed BEFORE the attach
    // loop so a day can look back at its own predecessors.
    const means = days.map((day) => {
      if (!day) return null;
      const hi = Number(day.actualHigh);
      const lo = Number(day.actualLow);
      if (isFinite(hi) && isFinite(lo)) return (hi + lo) / 2;
      const peak = day.peak ? Number(day.peak.temp) : NaN;
      const cold = day.cold ? Number(day.cold.temp) : NaN;
      return (isFinite(peak) && isFinite(cold)) ? ((peak + cold) / 2) : null;
    });
    // Remember today's mean from a LIVE payload only. Demo/mock weather must
    // never become the user's climate record: the term would then be built on
    // invented readings and reported as measured.
    if (!isDemo && payload.dt != null && means[0] != null) {
      try {
        if (typeof recordClimateMean === 'function') {
          recordClimateMean(new Date(Number(payload.dt) * 1000).toISOString().slice(0, 10), means[0], 'weather');
        }
      } catch (_) { /* climate history is best-effort */ }
    }
    const dayStats = days.map((day, i) => {
      if (!day) return null;
      const hi = Number(day.actualHigh);
      const lo = Number(day.actualLow);
      const peakTemp = day.peak ? Number(day.peak.temp) : NaN;
      const coldTemp = day.cold ? Number(day.cold.temp) : NaN;
      const mean = (isFinite(hi) && isFinite(lo)) ? ((hi + lo) / 2)
        : ((isFinite(peakTemp) && isFinite(coldTemp)) ? ((peakTemp + coldTemp) / 2) : null);
      // 48-hour surface memory: the two PRIOR days' means when the payload has
      // them, else today's own mean (a weaker proxy, reported as `groundSource:
      // 'day'`). Never a fabricated history.
      const prior = [means[i - 1], means[i - 2]].filter((v) => v != null);
      const mean48 = prior.length ? (prior.reduce((a, b) => a + b, 0) / prior.length) : mean;
      return { mean, mean48 };
    });
    const slotTempC = (slot) => {
      if (!slot || typeof slot !== 'object') return null;
      const t = Number(slot.temp);
      return isFinite(t) ? t : null;
    };
    // ONE effective reading per chronological moment. The same observation is
    // copied across current / day.start / day.cold / day.peak / hourly rows;
    // computing it independently per copy let trajectory and ground context
    // differ between copies (the banner, Trip rules and hazards quoted three
    // different Real Feel values for one trip). Register every copy by its
    // own timestamp, compute each timestamp ONCE from the same day context,
    // then write that one reading back to every copy.
    const copies = [];
    const byMoment = new Map();
    const register = (slot, dayIdx, priority, dtOverride) => {
      if (!slot || typeof slot !== 'object') return;
      let dt = (slot.dt != null && isFinite(Number(slot.dt)) && Number(slot.dt) > 0)
        ? Number(slot.dt) : NaN;
      if ((!isFinite(dt) || dt <= 0) && dtOverride != null && isFinite(Number(dtOverride)) && Number(dtOverride) > 0) {
        dt = Number(dtOverride);
      }
      if (!isFinite(dt) || dt <= 0) dt = Number(payload.dt);
      if (!isFinite(dt) || dt <= 0) return;
      const key = String(Math.round(dt));
      const copy = { slot, key, dayIdx };
      copies.push(copy);
      const prev = byMoment.get(key);
      if (!prev || priority > prev.priority) {
        byMoment.set(key, { key, dt, slot, dayIdx, priority });
      }
    };
    register(payload.current, 0, 3, payload.dt);
    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      if (!day) continue;
      register(day.start, i, 2, day.dt);
      register(day.cold, i, 2, day.dt);
      register(day.peak, i, 2, day.dt);
      if (Array.isArray(day.hourly)) {
        for (let h = 0; h < day.hourly.length; h++) {
          const row = day.hourly[h];
          if (!row) continue;
          const slot = (row.slot && typeof row.slot === 'object') ? row.slot : row;
          register(slot, i, 1, row.dt);
        }
      }
    }
    const moments = Array.from(byMoment.values()).sort((a, b) => a.dt - b.dt);
    const results = new Map();
    for (let m = 0; m < moments.length; m++) {
      const moment = moments[m];
      const stats = dayStats[moment.dayIdx] || dayStats[0] || null;
      const mean = stats && stats.mean != null ? stats.mean : null;
      const mean48 = stats && stats.mean48 != null ? stats.mean48 : mean;
      // Trajectory is the next chronological reading in the payload, not a
      // per-copy guess (a day row and its hourly twin must see the same one).
      let nextTemp = null;
      for (let j = m + 1; j < moments.length; j++) {
        const nt = slotTempC(moments[j].slot);
        if (nt != null) { nextTemp = nt; break; }
      }
      const eff = effectiveForSlot(
        { ...moment.slot, meanTempC: mean },
        nextTemp != null ? { temp: nextTemp } : null,
        {
          isNight: nightAt(moment.dt),
          mean48hTempC: mean48 != null ? mean48 : null,
          mean14dTempC: mean14,
          dateMs: isFinite(moment.dt) ? moment.dt * 1000 : null,
          latDeg,
          lonDeg,
        },
      );
      if (eff && eff.ok && eff.effectiveC != null) {
        results.set(moment.key, {
          effectiveC: eff.effectiveC,
          // The explanation rides along so a surface can show WHY this reading
          // differs from the provider's, without re-running the engine.
          effectiveMeta: {
            band: eff.band,
            deltas: eff.deltas,
            solarSource: eff.solarSource,
            groundSource: eff.groundSource,
            // How many of the user's own days the acclimatization term stands
            // on (0 when the term is dormant).
            acclimationSamples: (eff.available && eff.available.acclimation && climate) ? climate.samples : 0,
          },
        });
      }
    }
    for (let c = 0; c < copies.length; c++) {
      const out = results.get(copies[c].key);
      if (!out) continue;
      copies[c].slot.effectiveC = out.effectiveC;
      copies[c].slot.effectiveMeta = out.effectiveMeta;
    }
    return payload;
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

      const blockHigh = blocks.length > 0 ? Math.max(...blocks.map(b => b.main ? b.main.temp : (b.temp || 0))) : null;
      const blockLow = blocks.length > 0 ? Math.min(...blocks.map(b => b.main ? b.main.temp : (b.temp || 0))) : null;

      // ── A DAY's hi/lo is the range of the readings THIS PAYLOAD states for
      // that local calendar day, and for today that includes the reading
      // itself ("now" is part of today; it can only widen a range the blocks
      // already state).
      //
      // It is NOT the current slot's momentary band. OWM's /weather
      // main.temp_min/max are "temperature at the moment" in the provider's
      // own words — the reading's instantaneous fluctuation, which on a
      // current reading of 19° arrives as 19/19 — so preferring them here
      // printed a 0°-wide range wearing a hi/lo label on a day whose own
      // blocks run to 34° (user report: "it is not showing the correct high
      // and low for the day"). The premise this replaced — that /weather
      // carries the day's observed min/max, so a late-day read would recover
      // the past peak — is what made today collapse instead of widen: the
      // /forecast list starts at the next 3h step, so the blocks are the best
      // statement of the day available in this payload. Nothing is invented:
      // with no block for the day the range stays null and surfaces paint
      // '--' rather than a single reading dressed as two.
      const nowTemp = (idx === 0 && current.main && typeof current.main.temp === 'number' && isFinite(current.main.temp))
        ? current.main.temp : null;
      const dayHigh = (blockHigh == null) ? null : (nowTemp == null ? blockHigh : Math.max(blockHigh, nowTemp));
      const dayLow = (blockLow == null) ? null : (nowTemp == null ? blockLow : Math.min(blockLow, nowTemp));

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
        actualHigh: dayHigh,
        actualLow: dayLow,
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
    // Guard: name-only locations can carry null coords — the provider now
    // tolerates them, and we never pass garbage through.
    if (typeof lat !== 'number' || typeof lon !== 'number') {
      return Promise.reject(new Error('reverseGeocode: lat/lon must be numbers'));
    }
    return new OpenWeatherMapProvider().reverseGeocode(lat, lon);
  },

  clearCache() {
    try {
      _weatherDataCache.clear();
    } catch (_) { /* best-effort */ }
  }
};

// ─── P6.1 PR-N: WeatherService — DI (constructor-injected provider) ─────────
//
// WeatherService wraps a single weather provider and delegates getWeatherData
// to it. TripDesignerView creates `new WeatherService(provider)` when the
// user selects a forecast source, and stores the instance on `window` so
// ActiveTripView can call `.getWeatherData()` with real provider routing.
//
// WeatherInteractor (above) is the backwards-compat singleton — all existing
// call sites continue to use it unchanged. P6.1 only introduces the DI seam;
// a full migration to the new class is deferred to P6.2+.
//
// API:
//   new WeatherService(provider)    — provider must implement IWeatherProvider
//   .getWeatherData(loc, refresh, mode, dur, idx, manualT, scenario, win)
//     → same signature as WeatherInteractor.getWeatherData, but routes
//       through the injected provider instead of getProvider(mode)

export class WeatherService {
  constructor(provider) {
    if (!provider || typeof provider.fetch !== 'function') {
      throw new TypeError('WeatherService: provider must implement fetch(location, scenario)');
    }
    this._provider = provider;
    // Per-instance TTL cache (same shape as the module-level _weatherDataCache).
    this._cache = createTtlCache();
  }

  /**
   * Fetch and normalize weather data through the injected provider.
   * Signature matches WeatherInteractor.getWeatherData exactly so consumers
   * can swap one for the other without changing their call sites.
   */
  getWeatherData(locationInfo, forceRefresh = false, weatherMode = 'live', duration = 'day', startIdx = 0, manualTemp = 'gt18', mockScenario = 'clear', missionWindow = null) {
    const isObj = (typeof locationInfo === 'object' && locationInfo !== null);
    const name = isObj ? locationInfo.name : locationInfo;
    const lat = isObj ? (locationInfo.lat ?? null) : null;
    const lon = isObj ? (locationInfo.lon ?? null) : null;

    // For 'manual' mode we fall through to the WeatherInteractor (which has
    // the full manual-temp synthesis path). DI'd providers don't duplicate that.
    if (weatherMode === 'manual') {
      return WeatherInteractor.getWeatherData(locationInfo, forceRefresh, weatherMode, duration, startIdx, manualTemp, mockScenario, missionWindow);
    }

    const searchSource = (lat !== null && lon !== null) ? `${lat},${lon}` : name;
    // The DEMO scenario is resolved per label (unchanged): it is a presentation
    // choice, and `_hashLocation` already gives an unnamed place the same
    // deterministic answer it always had.
    const locKey = name ? name.toLowerCase().trim() : 'unknown';

    // Single source of truth: when the provider is disabled (no API key) use
    // WeatherDemoState for scenario resolution. When the caller explicitly
    // requests mock mode with a scenario (e.g. topbar dropdown), honor the
    // passed mockScenario instead of overwriting it.
    if (this._provider.disabled) {
      mockScenario = WeatherDemoState.getDemoScenario(locKey);
    }

    // The cache key is the PLACE, never its label.
    //
    // This cache is one instance per server process, shared by every user and
    // every surface, and the provider is asked with COORDINATES — so keying on
    // `name` served the wrong place's weather in two shapes, both measured on
    // this class:
    //   • an UNNAMED payload (the Conditions envelope fetches one forecast per
    //     route cell as `{ lat, lon }`) took `locKey = 'unknown'`, so four
    //     different coordinates produced ONE provider fetch and four identical
    //     answers — the trip's whole-route coldest/warmest (and the hazards
    //     and gear derived from it) was one place repeated;
    //   • a SHARED label collapsed unrelated places: Madrid and Tokyo both
    //     named 'My Location' (or 'Current Location', or a home sentinel)
    //     returned Madrid's forecast for both, for the whole TTL.
    // 3-decimal coordinates (~110 m) are the precision the provider's own
    // geocode / air / daily-16 caches already round to, so a place reached
    // from two surfaces at two precisions now shares ONE entry instead of
    // missing on formatting alone.
    const placeKey = (lat !== null && lon !== null)
      ? (Number(lat).toFixed(3) + ',' + Number(lon).toFixed(3))
      : (name ? String(name).toLowerCase().trim() : '');
    // No label and no coordinates is not a place: never read or write a shared
    // entry for it (that key WAS the collision above).
    const scenarioSuffix = (weatherMode === 'mock' || this._provider.disabled) ? '_' + mockScenario : '';
    const cacheKey = placeKey ? ('ws_' + placeKey + scenarioSuffix) : null;

    let data;
    if (cacheKey && !forceRefresh && (data = this._cache.get(cacheKey))) {
      data = JSON.parse(data);
    } else {
      let rawData = this._provider.fetch(searchSource, mockScenario);
      if (!rawData && (this._provider.disabled || weatherMode === 'mock')) {
        return WeatherInteractor.getWeatherData(locationInfo, forceRefresh, weatherMode, duration, startIdx, manualTemp, mockScenario, missionWindow);
      }
      if (!rawData) return null; // disabled provider (no API key)
      data = WeatherInteractor._normalize(rawData, this._provider);
      // Parity with the interactor: flag demo data + the resolved scenario
      // so consumers (demo badges / _demoReason) read the same fields.
      data.isDemo = !!(this._provider.disabled || weatherMode === 'mock');
      data.demoScenario = mockScenario;
      if (cacheKey && weatherMode !== 'mock') {
        this._cache.put(cacheKey, JSON.stringify(data), _weatherCacheTtl());
      }
    }

    data.missionSlots = WeatherInteractor._extractMissionSlots(data, duration, startIdx);
    return data;
  }

  /** Expose the wrapped provider so consumers can query its type. */
  getProvider() {
    return this._provider;
  }

  /**
   * OWM Air Pollution API passthrough. Returns the provider's
   * { aqi, category, dt, components } payload, or null when the provider
   * doesn't implement it / the upstream call fails.
   */
  airPollution(lat, lon) {
    if (this._provider && typeof this._provider.airPollution === 'function') {
      return this._provider.airPollution(lat, lon);
    }
    return null;
  }

  /**
   * OWM 16-day daily forecast passthrough. Returns the provider's
   * { list, city } payload, or null when unsupported / the call fails.
   */
  dailyForecast16(lat, lon) {
    if (this._provider && typeof this._provider.dailyForecast16 === 'function') {
      return this._provider.dailyForecast16(lat, lon);
    }
    return null;
  }
}

// ─── Server-side mirror (MIGRATED_FILES exports already land on
// globalThis via server.js — this block is the legacy explicit mirror).
if (typeof globalThis !== 'undefined') {
  globalThis.WeatherService = WeatherService;
  globalThis.WeatherInteractor = WeatherInteractor;
  globalThis.OpenWeatherMapProvider = OpenWeatherMapProvider;
  globalThis.MockWeatherProvider = MockWeatherProvider;
  globalThis.WeatherNextProvider = WeatherNextProvider;
  globalThis.EnvironmentUtils = EnvironmentUtils;
  globalThis.LogisticsEvaluator = LogisticsEvaluator;
  globalThis.WeatherDemoState = WeatherDemoState;
  if (!globalThis.__tdWeatherService) {
    globalThis.__tdWeatherService = WeatherInteractor;
  }
}

// ─── Bootstrap: if demo mode is active and NO scenario has been persisted
// yet, pick a random one so every surface shows unified mock data from the
// first render. A persisted choice is never clobbered — the user's scenario
// (including an explicit 'clear' pick) survives page reloads.
try {
  if (typeof globalThis.WeatherDemoState !== 'undefined' &&
      typeof globalThis.WeatherDemoState.isWeatherDemo === 'function' &&
      typeof globalThis.WeatherDemoState.hasPersistedScenario === 'function' &&
      typeof globalThis.WeatherDemoState.setRandomDemoScenario === 'function' &&
      globalThis.WeatherDemoState.isWeatherDemo() &&
      !globalThis.WeatherDemoState.hasPersistedScenario()) {
    globalThis.WeatherDemoState.setRandomDemoScenario();
  }
} catch (_) { /* non-fatal — surfaces will still use deterministic per-location fallback */ }
