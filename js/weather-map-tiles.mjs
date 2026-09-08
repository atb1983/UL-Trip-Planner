/**
 * js/weather-map-tiles.mjs — shared Weather Map tile catalogue.
 * ===================================================================
 *
 * Single source of truth for the OWM weather-map layers rendered by the
 * Weather Map surfaces (WeatherMapWidget / WeatherMapFullWidget / the
 * designer WeatherMapPanel). Tiles are ALWAYS fetched through the
 * server-owned proxy (/api/providers/weather-map/tile/...) so the raw
 * OpenWeather key never reaches the browser (AGENTS.md §3.4).
 *
 * Exports:
 *   - WEATHER_MAP_LAYERS   — ordered layer catalogue (id, icon, i18n key,
 *                            fallback label, overlay opacity)
 *   - weatherMapTileUrl()  — build the proxied tile URL
 *   - weatherMapLayerLabel() — localized label for a layer id
 *   - weatherMapAttribution() — Leaflet attribution string (EN+ES aware)
 *   - isWeatherMapLayerId()   — allowlist check for the layer switchers
 *
 * Mirrored to public/js/weather-map-tiles.mjs by the build (js/ → public/js/).
 */

'use strict';

export const WEATHER_MAP_LAYERS = [
  { id: 'precipitation_new', icon: '🌧️', i18n: 'widget.weatherMap.layer.precip', fallback: 'Precipitation', opacity: 0.65 },
  { id: 'clouds_new',        icon: '☁️', i18n: 'widget.weatherMap.layer.clouds',  fallback: 'Clouds',        opacity: 0.7 },
  { id: 'temp_new',          icon: '🌡️', i18n: 'widget.weatherMap.layer.temp',    fallback: 'Temperature',    opacity: 0.6 },
  { id: 'wind_new',          icon: '💨', i18n: 'widget.weatherMap.layer.wind',    fallback: 'Wind',           opacity: 0.7 },
  { id: 'pressure_new',      icon: '🌀', i18n: 'widget.weatherMap.layer.pressure', fallback: 'Pressure',      opacity: 0.65 }
];

export function isWeatherMapLayerId(id) {
  return WEATHER_MAP_LAYERS.some(function (l) { return l.id === id; });
}

/** Localized label for a layer id (globalT seam first, fallback second). */
export function weatherMapLayerLabel(id) {
  var meta = null;
  for (var i = 0; i < WEATHER_MAP_LAYERS.length; i++) {
    if (WEATHER_MAP_LAYERS[i].id === id) { meta = WEATHER_MAP_LAYERS[i]; break; }
  }
  if (!meta) return id || '';
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(meta.i18n);
      if (v && v !== meta.i18n) return v;
    }
  } catch (_) { /* pre-boot / tests — fallback */ }
  return meta.fallback;
}

/**
 * Proxied tile URL. Coordinates are validated here as well as server-side so
 * a buggy caller can never produce a nonsense path.
 */
export function weatherMapTileUrl(layer, z, x, y) {
  if (!isWeatherMapLayerId(layer)) return '';
  if (!Number.isInteger(z) || z < 0 || z > 19) return '';
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return '';
  var max = Math.pow(2, z);
  if (x >= max || y >= max) return '';
  return '/api/providers/weather-map/tile/' + encodeURIComponent(layer) + '/' + z + '/' + x + '/' + y + '.png';
}

/** Leaflet attribution string — always credits OpenWeatherMap (safe link). */
export function weatherMapAttribution() {
  return 'Weather © <a href="https://openweathermap.org/" target="_blank" rel="noopener noreferrer">OpenWeatherMap</a>';
}

/** Default active layer for the map surfaces (precipitation first). */
export function weatherMapDefaultLayer() {
  return WEATHER_MAP_LAYERS[0].id;
}