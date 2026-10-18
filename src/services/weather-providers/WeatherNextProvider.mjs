/**
 * WeatherNextProvider — Google WeatherNext (BigQuery) live weather provider.
 * ========================================================================
 *
 * Queries the WeatherNext 3 dataset hosted on BigQuery for point-based
 * forecast data. Uses the 0.1° gridded table (weathernext_3_0_0_0p1deg)
 * which provides 19 surface variables at hourly lead times up to 360 hours.
 *
 * Authentication:
 *   - Server-side: a Bearer token is obtained via
 *     `globalThis.getWeatherNextAccessToken` (installed by server.js from
 *     the GOOGLE_APPLICATION_CREDENTIALS service account).
 *   - Browser-side: globalThis.getWeatherNextAccessToken is absent, so the
 *     provider is disabled and fetch() returns null.
 *
 * Configuration (APP_CONSTANTS.WEATHER_NEXT):
 *   - PROJECT_ID    — GCP project hosting the BigQuery dataset
 *   - DATASET_ID    — BigQuery dataset name (e.g. 'weathernext_data')
 *   - TABLE         — Table name (default: 'weathernext_3_0_0_0p1deg')
 *   - MAX_HOURS     — Forecast horizon in hours (default: 120 = 5 days)
 *
 * Those four values are populated from the environment by
 * `src/utils/Config.mjs` (`WEATHER_NEXT_PROJECT_ID` / `_DATASET_ID` / `_TABLE` /
 * `_MAX_HOURS`) on the server, and stay empty in the browser — which is why the
 * provider is disabled there. See `.env.example`.
 *
 * Contract (see IWeatherProvider.mjs):
 *   - fetch(location) → { current, forecast } | null (null when disabled)
 *   - formatSlot(match, isRealTime) → WeatherSlot
 *   - reverseGeocode(lat, lon) → string
 *
 * Normalization:
 *   BigQuery rows are reshaped into the OWM-compatible { current, forecast }
 *   envelope so the existing WeatherInteractor._normalize path works without
 *   changes. The forecast.list items carry the fields _processForecastDays
 *   reads (main.temp, main.feels_like, wind.speed, pop, clouds, uvi, etc.).
 */

import { BaseWeatherProvider } from './BaseWeatherProvider.mjs';

function _readConfig() {
  try {
    if (typeof APP_CONSTANTS !== 'undefined' && APP_CONSTANTS.WEATHER_NEXT) {
      return APP_CONSTANTS.WEATHER_NEXT;
    }
  } catch (_) { /* fallback */ }
  return {};
}

function _getAccessToken() {
  try {
    if (typeof globalThis !== 'undefined' && typeof globalThis.getWeatherNextAccessToken === 'function') {
      return globalThis.getWeatherNextAccessToken();
    }
  } catch (_) { /* fallback */ }
  return null;
}

function _httpFetch(url, options = {}) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.httpFetch === 'function') {
    return globalThis.httpFetch(url, options);
  }
  return { getResponseCode: () => 500, getContentText: () => '' };
}

function _buildBboxWkt(lat, lon, halfDeg = 0.05) {
  const la = parseFloat(lat.toFixed(4));
  const lo = parseFloat(lon.toFixed(4));
  const h = parseFloat(halfDeg.toFixed(4));
  const minLat = la - h;
  const maxLat = la + h;
  const minLon = lo - h;
  const maxLon = lo + h;
  return 'POLYGON((' +
    minLon + ' ' + minLat + ',' +
    maxLon + ' ' + minLat + ',' +
    maxLon + ' ' + maxLat + ',' +
    minLon + ' ' + maxLat + ',' +
    minLon + ' ' + minLat +
    '))';
}

function _kToC(k) {
  if (typeof k !== 'number' || !Number.isFinite(k)) return null;
  return parseFloat((k - 273.15).toFixed(2));
}

function _mpsToKph(mps) {
  if (typeof mps !== 'number' || !Number.isFinite(mps)) return 0;
  return Math.round(mps * 3.6);
}

function _deriveCondition(tempC, precipMmHr, windKph) {
  // Phase first, then rate: `total_precipitation` carries no rain/snow split,
  // so a sub-zero block IS snow whatever its rate — classifying it before the
  // rain tiers is what stops a cold 6 mm/hr downpour reading "Heavy Rain" on
  // a mountain pass. The returned names stay inside the vocabulary the rest of
  // the app switches on ('Snow', not a new 'Heavy Snow').
  if (tempC !== null && tempC < 1.5 && precipMmHr > 0) return 'Snow';
  if (precipMmHr >= 5.0) return 'Heavy Rain';
  if (precipMmHr >= 1.0) return 'Rain';
  if (precipMmHr >= 0.2) return 'Drizzle';
  if (windKph >= 60) return 'Storm';
  if (windKph >= 35) return 'Wind';
  if (tempC !== null && tempC >= 30) return 'Clear';
  return 'Clouds';
}

export class WeatherNextProvider extends BaseWeatherProvider {
  constructor() {
    super();
  }

  get disabled() {
    const cfg = _readConfig();
    const hasProject = !!(cfg && cfg.PROJECT_ID);
    const hasDataset = !!(cfg && cfg.DATASET_ID);
    return !(hasProject && hasDataset && !!_getAccessToken());
  }

  get apiKey() {
    return this.disabled ? null : 'weathernext';
  }

  fetch(locationParams) {
    if (this.disabled) return null;

    const isObj = (typeof locationParams === 'object' && locationParams !== null);
    const name = isObj ? locationParams.name : String(locationParams || '');
    const lat = isObj ? (locationParams.lat ?? null) : null;
    const lon = isObj ? (locationParams.lon ?? null) : null;

    if (typeof lat !== 'number' || !Number.isFinite(lat) ||
        typeof lon !== 'number' || !Number.isFinite(lon)) {
      globalThis._Logger?.warn('[WXN] fetch skipped: invalid coordinates', { lat, lon });
      return null;
    }

    const cfg = _readConfig();
    const projectId = cfg.PROJECT_ID;
    const datasetId = cfg.DATASET_ID;
    const table = cfg.TABLE || 'weathernext_3_0_0_0p1deg';
    const maxHours = (typeof cfg.MAX_HOURS === 'number' && cfg.MAX_HOURS > 0) ? cfg.MAX_HOURS : 120;

    if (!projectId || !datasetId) {
      globalThis._Logger?.warn('[WXN] fetch skipped: PROJECT_ID or DATASET_ID not configured');
      return null;
    }

    const accessToken = _getAccessToken();
    if (!accessToken) {
      globalThis._Logger?.warn('[WXN] fetch skipped: no access token');
      return null;
    }

    const bboxWkt = _buildBboxWkt(lat, lon);
    const sql = [
      'SELECT',
      '  UNIX_SECONDS(f.time) AS forecast_time,',
      '  f.hours AS forecast_hour,',
      // The dataset's temperature columns are KELVIN. The SQL is a raw
      // projection; the ONE conversion to °C is `_kToC` below. Subtracting
      // 273.15 in both places (which this did) double-converts to ~-261 °C.
      '  f.temperature_2m_mean AS temp_k,',
      '  f.temperature_2m_p50 AS temp_p50_k,',
      '  f.temperature_2m_p10 AS temp_p10_k,',
      '  f.temperature_2m_p90 AS temp_p90_k,',
      '  f.wind_speed_10m_mean AS wind_mps,',
      '  f.total_precipitation_1hr_mean * 1000 AS precip_mm_hr,',
      '  f.relative_humidity_2m_mean AS rel_humidity_pct,',
      '  f.cape_mean AS cape_jkg',
      'FROM',
      '  `' + projectId + '.' + datasetId + '.' + table + '` AS t,',
      '  t.forecast AS f',
      'WHERE',
      "  t.init_time = (",
      '    SELECT MAX(init_time)',
      '    FROM `' + projectId + '.' + datasetId + '.' + table + '`',
      '    WHERE init_time <= CURRENT_TIMESTAMP()',
      '  )',
      '  AND ST_INTERSECTS(',
      '    t.geography_polygon,',
      "    ST_GEOGFROMTEXT('" + bboxWkt + "')",
      '  )',
      '  AND f.hours <= ' + maxHours,
      'ORDER BY f.time ASC',
    ].join('\n');

    const queryUrl = 'https://bigquery.googleapis.com/bigquery/v2/projects/' + encodeURIComponent(projectId) + '/queries';
    const body = {
      query: sql,
      useLegacySql: false,
      timeoutMs: 30000,
      maxResults: 500,
    };

    try {
      globalThis._Logger?.info('[WXN] querying BigQuery for: ' + (name || lat + ',' + lon));

      const response = _httpFetch(queryUrl, {
        muteHttpExceptions: true,
        headers: {
          'Authorization': 'Bearer ' + accessToken,
          'Content-Type': 'application/json',
        },
        payload: JSON.stringify(body),
        method: 'POST',
      });

      const code = response.getResponseCode();
      const raw = response.getContentText();

      if (code !== 200) {
        globalThis._Logger?.error('[WXN] BigQuery query failed: ' + code + ' — ' + (raw || '').slice(0, 200));
        return null;
      }

      const result = JSON.parse(raw);
      const rows = (result && result.rows) ? result.rows : [];

      if (rows.length === 0) {
        globalThis._Logger?.warn('[WXN] BigQuery returned 0 rows for ' + (name || lat + ',' + lon));
        return null;
      }

      const schema = (result && result.schema && result.schema.fields) ? result.schema.fields : [];
      const colIdx = {};
      schema.forEach((f, i) => { colIdx[f.name] = i; });

      const forecastList = rows.map(row => {
        const v = row.f || row.v || [];
        const get = (key) => {
          const idx = colIdx[key];
          if (idx === undefined || !v[idx]) return null;
          return v[idx].v !== null ? parseFloat(v[idx].v) : null;
        };

        const tempC = _kToC(get('temp_k'));
        const precipMmHr = get('precip_mm_hr') || 0;
        const windMps = get('wind_mps') || 0;
        const windKph = _mpsToKph(windMps);
        const humidity = get('rel_humidity_pct');
        // `??`, not `||`: a legitimate 0 °C feels-like must not fall back to temp.
        const feelsLikeC = _kToC(get('temp_p50_k')) ?? tempC;

        const forecastTime = get('forecast_time');
        const dt = forecastTime ? Math.floor(forecastTime) : Math.floor(Date.now() / 1000);
        // The dataset states mm PER HOUR (the SQL already ×1000s the metre
        // total), so it is scaled to the 3h block the slot's `precipMm`
        // contract speaks — the same unit OWM's rain{"3h"} arrives in.
        const precipMm = Math.round(precipMmHr * 3 * 10) / 10;
        const isSnow = tempC !== null && tempC < 1.5 && precipMmHr > 0;

        return {
          dt: dt,
          main: {
            temp: tempC !== null ? Math.round(tempC) : 0,
            feels_like: feelsLikeC !== null ? Math.round(feelsLikeC) : (tempC !== null ? Math.round(tempC) : 0),
            humidity: humidity !== null ? Math.round(humidity) : 0,
          },
          weather: [{ main: _deriveCondition(tempC, precipMmHr, windKph) }],
          wind: { speed: windKph, deg: 0 },
          clouds: { all: precipMmHr > 0.2 ? 80 : 20 },
          pop: precipMmHr > 0.5 ? Math.min(100, Math.round(precipMmHr * 20)) : 0,
          uvi: null,
          rain: precipMmHr > 0 ? Math.round(precipMmHr * 10) : 0,
          // Amount per 3h block, and the snow half of it when the block is
          // sub-zero (the source has no phase split — this is the same
          // temperature rule _deriveCondition applies, stated once here).
          precipMm: precipMmHr > 0 ? precipMm : 0,
          snowMm: isSnow ? precipMm : null,
          visibility: null,
          tempMin: tempC !== null ? Math.round(tempC - 2) : null,
          tempMax: tempC !== null ? Math.round(tempC + 2) : null,
        };
      });

      if (forecastList.length === 0) return null;

      // `current` is the forecast step NEAREST to now, not simply the first
      // row: the query's lead time begins at the next hourly step, so
      // `forecastList[0]` is already in the future, and with a sparse grid the
      // first row can be hours ahead of the reading it is standing in for.
      const nowSec = Math.floor(Date.now() / 1000);
      const currentSlot = forecastList.reduce(
        (best, slot) => (Math.abs(slot.dt - nowSec) < Math.abs(best.dt - nowSec) ? slot : best),
        forecastList[0]
      );
      const current = {
        name: name || (lat + ', ' + lon),
        id: 0,
        dt: currentSlot.dt,
        coord: { lat: lat, lon: lon },
        sys: {
          sunrise: currentSlot.dt - 3600 * 6,
          sunset: currentSlot.dt + 3600 * 18,
        },
        main: currentSlot.main,
        weather: currentSlot.weather,
        wind: currentSlot.wind,
        clouds: currentSlot.clouds,
        uvi: currentSlot.uvi,
        rain: currentSlot.rain ? { '1h': currentSlot.rain / 10 } : undefined,
        // Carried so the CURRENT reading states an amount too: formatSlot's
        // `isRealTime` path has no block to derive one from otherwise.
        precipMm: currentSlot.precipMm,
        snowMm: currentSlot.snowMm,
        visibility: currentSlot.visibility,
      };

      const forecast = {
        list: forecastList,
        city: {
          name: name || '',
          timezone: 0,
          sunrise: current.sys.sunrise,
          sunset: current.sys.sunset,
        },
      };

      return { current, forecast };
    } catch (e) {
      globalThis._Logger?.error('[WXN] fetch failed:', e && e.message);
      return null;
    }
  }

  formatSlot(match, isRealTime = false) {
    if (!match) {
      return { dt: 0, temp: 0, feel: '0°C', wind: 0, windDeg: 0, gust: null, rain: 0, precipMm: null, snowMm: null, visibility: null, clouds: 0, uvi: null, humidity: 0, condition: 'Unknown', thermalIcon: '' };
    }

    const tempVal = typeof match.main !== 'undefined' ? (match.main.temp || 0) : (match.temp || 0);
    const feelVal = typeof match.main !== 'undefined' ? (match.main.feels_like || tempVal) : (match.feels_like || tempVal);

    const windObj = match.wind != null ? match.wind : {};
    const windSpeed = typeof windObj.speed === 'number' ? windObj.speed : (match.wind || 0);
    const windDeg = typeof windObj.deg === 'number' ? windObj.deg : 0;

    const rainVal = isRealTime ? 0 : (typeof match.rain === 'number' ? match.rain : (typeof match.pop === 'number' ? Math.round(match.pop * 100) : 0));
    const cloudsVal = (match.clouds && typeof match.clouds.all === 'number') ? match.clouds.all : 0;
    const uviVal = (typeof match.uvi === 'number') ? match.uvi : null;
    const humidityVal = (typeof match.main !== 'undefined' && typeof match.main.humidity === 'number') ? match.main.humidity : (match.humidity || 0);
    const conditionVal = (match.weather && match.weather[0]) ? (match.weather[0].main || '') : (match.condition || '');
    // Precipitation amount per 3h block. `fetch` already states it on every
    // step (mm/hr × 3); a caller handing in only the legacy `rain` number has
    // no amount to read, and null says exactly that rather than 0 mm.
    const precipMm = (typeof match.precipMm === 'number' && isFinite(match.precipMm)) ? match.precipMm : null;
    const snowMm = (typeof match.snowMm === 'number' && isFinite(match.snowMm)) ? match.snowMm : null;
    const visibility = (typeof match.visibility === 'number' && isFinite(match.visibility)) ? match.visibility : null;

    return {
      dt: match.dt || 0,
      temp: Math.round(tempVal),
      feel: Math.round(feelVal) + '°C',
      wind: Math.round(windSpeed),
      windDeg: windDeg,
      gust: null,
      rain: Math.round(rainVal),
      precipMm: precipMm,
      snowMm: snowMm,
      visibility: visibility,
      clouds: cloudsVal,
      uvi: uviVal,
      humidity: humidityVal,
      condition: conditionVal,
      thermalIcon: tempVal > 30 ? '🔥' : (tempVal < 5 ? '🧊' : '🌡️'),
      // Every WeatherNext step carries its own derived band, so emit it for
      // forecast slots too — gating these on `isRealTime` (as OWM's does, where
      // only the current reading has a min/max) silently dropped them.
      tempMin: (typeof match.tempMin === 'number') ? match.tempMin : null,
      tempMax: (typeof match.tempMax === 'number') ? match.tempMax : null,
    };
  }

  reverseGeocode(lat, lon) {
    if (typeof lat !== 'number' || !Number.isFinite(lat) ||
        typeof lon !== 'number' || !Number.isFinite(lon)) {
      return 'Unknown Location';
    }
    return lat.toFixed(4) + ', ' + lon.toFixed(4);
  }
}

// No `globalThis.WeatherNextProvider` self-publish here: the class is consumed
// through its ESM export by `WeatherService.mjs` (which owns the single legacy
// `globalThis` mirror for every provider), and a second writer of the same
// global is exactly the split ownership `npm run audit:global-ownership` exists
// to stop. OpenWeatherMapProvider/MockWeatherProvider are the same shape.
