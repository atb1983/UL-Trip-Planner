/**
 * WeatherMapFullWidget.mjs — Weather Map (full inspector panel).
 * ===============================================================
 *
 * Expanded OpenWeatherMap overlay map opened from the WeatherMapWidget
 * card (globalOpenWidgetFullPanel('WeatherMap')) or the designer
 * WeatherMapPanel. Same server-owned tile proxy as the compact widget;
 * adds a larger interactive map, zoom control, full layer switcher, the
 * active trip's waypoint markers, and Leaflet attribution.
 *
 * Mount contract:
 *   window.mountWeatherMapFull(slotEl, props)
 *   window.unmountWeatherMapFull(slotEl)
 *
 * props:
 *   { center?: {lat, lon, name}, layer?: string }
 *
 * ESM module (PR-R4.5 pattern) with window bridge attachments + registry
 * registration under 'WeatherMapFull'.
 */

'use strict';

import {
  WEATHER_MAP_LAYERS,
  weatherMapTileUrl,
  weatherMapLayerLabel,
  weatherMapAttribution,
  weatherMapDefaultLayer,
} from '/js/weather-map-tiles.mjs';

var TRIP_DRAFT_KEY = 'td_shell_designer_draft';

var WMF_CSS = ''
  + '.weather-map-full-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;gap:10px;}'
  + '.wmf-head{display:flex;align-items:center;gap:8px;padding:2px 2px 0;}'
  + '.wmf-title{font-family:var(--font-display,Sora,sans-serif);font-size:14px;font-weight:850;letter-spacing:0.2px;}'
  + '.wmf-badge{margin-left:auto;font-size:8.5px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);color:#fcd34d;white-space:nowrap;}'
  + '.wmf-badge.ok{background:rgba(16,185,129,0.12);border-color:rgba(16,185,129,0.3);color:#6ee7b7;}'
  + '.wmf-map-host{position:relative;width:100%;height:380px;border-radius:var(--radius-md,10px);overflow:hidden;border:1px solid rgba(255,255,255,0.1);background:#0b0f19;}'
  + '.wmf-map-host .leaflet-container{background:#0b0f19!important;font-family:inherit;}'
  + '.wmf-map-host .leaflet-control-attribution{font-size:8.5px;background:rgba(7,10,19,0.7);color:var(--text-tertiary,#64748b);}'
  + '.wmf-map-host .leaflet-control-attribution a{color:var(--text-secondary,#94a3b8);}'
  + '.wmf-layers{display:flex;gap:6px;flex-wrap:wrap;}'
  + '.wmf-layer{margin:0;width:auto;height:auto;padding:6px 12px;border-radius:999px;font:800 10.5px/1 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.05);border:1px solid var(--border-subtle,rgba(255,255,255,0.12));cursor:pointer;transition:all 0.15s ease;}'
  + '.wmf-layer:hover{background:rgba(255,255,255,0.09);}'
  + '.wmf-layer.active{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.15);border-color:rgba(6,182,212,0.45);}'
  + '.wmf-layer:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  + '.wmf-status{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:9.5px;color:var(--text-tertiary,#64748b);}'
  + '.wmf-status-loc{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:650;color:var(--text-secondary,#94a3b8);}'
  + '.wmf-key-cta{padding:12px 14px;border-radius:var(--radius-md,10px);background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);font-size:11px;line-height:1.5;color:var(--text-secondary,#94a3b8);}'
  + '.wmf-key-cta button{margin:8px 0 0;width:auto;height:auto;padding:7px 13px;border-radius:6px;font:800 10.5px/1 Inter,system-ui,sans-serif;color:#fbbf24;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.45);cursor:pointer;}'
  + '.wmf-key-cta button:focus-visible{outline:2px solid #f59e0b;outline-offset:1px;}'
  + '.wmf-empty{text-align:center;padding:26px 10px;font-size:11px;color:var(--text-secondary,#94a3b8);}'
  + '.wmf-empty .big{font-size:24px;display:block;margin-bottom:8px;}';

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* pre-boot / tests — fallback */ }
  return fallback || key;
}

function _hasWeatherKey() {
  try {
    if (typeof window !== 'undefined' && window.__apiKeyStatus
        && window.__apiKeyStatus.openweather && window.__apiKeyStatus.openweather.configured) return true;
    if (typeof window !== 'undefined' && window.localStorage
        && window.localStorage.getItem('pref_apikey_openweather')) return true;
  } catch (_) { /* storage blocked */ }
  return false;
}

function _openApiKeyConfig() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalOpenWeatherApiKeyConfig === 'function') {
      window.globalOpenWeatherApiKeyConfig();
      return;
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.DemoDataDialog
        && typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
    }
  } catch (_) { /* best-effort */ }
}

function _tripDraftPoints() {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    var raw = window.localStorage.getItem(TRIP_DRAFT_KEY);
    var draft = raw ? JSON.parse(raw) : null;
    if (!draft || typeof draft !== 'object') return [];
    var wps = (draft.route && Array.isArray(draft.route.waypoints)) ? draft.route.waypoints
      : (Array.isArray(draft.waypoints) ? draft.waypoints : []);
    var points = [];
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i] || {};
      var lat = Number(wp.lat);
      var lon = Number(wp.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        points.push({ lat: lat, lon: lon, name: String(wp.name || 'Waypoint ' + (i + 1)) });
      }
    }
    return points;
  } catch (_) { return []; }
}

function _resolveCenter(props) {
  if (props && props.center && typeof props.center.lat === 'number' && typeof props.center.lon === 'number') {
    return { lat: props.center.lat, lon: props.center.lon, name: String(props.center.name || '') };
  }
  var pts = _tripDraftPoints();
  if (pts.length) return pts[0];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('user_location_coords');
      if (raw) {
        var c = JSON.parse(raw);
        var la = Number(c && c.lat);
        var lo = Number(c && c.lon);
        if (Number.isFinite(la) && Number.isFinite(lo)) {
          return { lat: la, lon: lo, name: String(window.localStorage.getItem('user_location_name') || '') };
        }
      }
    }
  } catch (_) { /* best-effort */ }
  return null;
}

function _layerMeta(id) {
  for (var i = 0; i < WEATHER_MAP_LAYERS.length; i++) {
    if (WEATHER_MAP_LAYERS[i].id === id) return WEATHER_MAP_LAYERS[i];
  }
  return WEATHER_MAP_LAYERS[0];
}

function _bootMap(hostEl, center, layerId, hasKey) {
  if (!hostEl || typeof window === 'undefined') return;
  if (!window.mapLeaflet || typeof window.mapLeaflet.ensureLeaflet !== 'function') return;
  try {
    if (hostEl._wmfMap) { hostEl._wmfMap.remove(); hostEl._wmfMap = null; }
  } catch (_) {}
  window.mapLeaflet.ensureLeaflet().then(function (L) {
    if (!hostEl.isConnected) return;
    try {
      var pts = _tripDraftPoints();
      var map = L.map(hostEl, {
        center: [center.lat, center.lon],
        zoom: pts.length > 1 ? 10 : 9,
        zoomControl: true,
        attributionControl: true,
        scrollWheelZoom: true,
        keyboard: true
      });
      var baseUrl = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
      L.tileLayer(baseUrl, {
        maxZoom: 19,
        subdomains: 'abcd',
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> © <a href="https://carto.com/" target="_blank" rel="noopener noreferrer">CARTO</a>'
      }).addTo(map);
      var overlay = null;
      if (hasKey) {
        overlay = L.tileLayer(weatherMapTileUrl(layerId, '{z}', '{x}', '{y}'), {
          maxZoom: 19,
          opacity: _layerMeta(layerId).opacity,
          attribution: weatherMapAttribution()
        }).addTo(map);
      }
      if (pts.length) {
        var ll = pts.map(function (p) { return [p.lat, p.lon]; });
        L.polyline(ll, { color: '#06b6d4', weight: 3, opacity: 0.85 }).addTo(map);
        pts.forEach(function (p) {
          var icon = L.divIcon({
            html: '<div style="width:12px;height:12px;border-radius:50%;background:#0b0f19;border:2.5px solid #06b6d4;box-shadow:0 0 8px rgba(6,182,212,0.7);"></div>',
            className: '', iconSize: [12, 12], iconAnchor: [6, 6]
          });
          L.marker([p.lat, p.lon], { icon: icon }).addTo(map)
            .bindTooltip(_esc(p.name), { direction: 'top', opacity: 0.9 });
        });
      } else {
        var icon = L.divIcon({
          html: '<div style="width:16px;height:16px;border-radius:50%;background:var(--accent,#06b6d4);border:2.5px solid #fff;box-shadow:0 0 0 3px rgba(6,182,212,0.35),0 0 12px rgba(6,182,212,0.9);"></div>',
          className: '', iconSize: [16, 16], iconAnchor: [8, 8]
        });
        L.marker([center.lat, center.lon], { icon: icon, interactive: false }).addTo(map);
      }
      hostEl._wmfMap = map;
      hostEl._wmfOverlay = overlay;
      hostEl._wmfHasKey = !!hasKey;
    } catch (_) { /* Leaflet partial */ }
  }).catch(function () { /* Leaflet failed to load */ });
}

function _applyLayer(hostEl, layerId) {
  if (!hostEl || !hostEl._wmfMap || typeof window === 'undefined' || !window.L) return;
  try {
    if (hostEl._wmfOverlay) hostEl._wmfMap.removeLayer(hostEl._wmfOverlay);
    if (hostEl._wmfHasKey) {
      hostEl._wmfOverlay = window.L.tileLayer(weatherMapTileUrl(layerId, '{z}', '{x}', '{y}'), {
        maxZoom: 19,
        opacity: _layerMeta(layerId).opacity,
        attribution: weatherMapAttribution()
      }).addTo(hostEl._wmfMap);
    } else {
      hostEl._wmfOverlay = null;
    }
  } catch (_) { /* best-effort */ }
}

function mountWeatherMapFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var hasKey = _hasWeatherKey();
  var center = _resolveCenter(props);
  var layerId = props.layer || weatherMapDefaultLayer();

  var html = '<style>' + WMF_CSS + '</style>';
  html += '<div class="weather-map-full-widget" role="region" aria-label="' + _esc(_t('widget.weatherMap.fullAria', 'Weather map')) + '">';

  if (!center) {
    html += '<div class="wmf-head"><span aria-hidden="true">🗺️</span><span class="wmf-title">' + _esc(_t('widget.title.weatherMap', 'Weather Map')) + '</span></div>'
      + '<div class="wmf-empty"><span class="big" aria-hidden="true">📍</span>' + _esc(_t('widget.weatherMap.empty', 'Set a home location or trip start to see the weather map.')) + '</div>';
  } else {
    var pills = WEATHER_MAP_LAYERS.map(function (l) {
      var active = l.id === layerId;
      var disabled = !hasKey ? ' disabled' : '';
      return '<button type="button" class="wmf-layer' + (active ? ' active' : '') + (disabled ? ' disabled' : '') + '" data-wmf-layer="' + l.id
        + '" role="radio" aria-checked="' + (active ? 'true' : 'false') + '"' + (disabled ? ' disabled' : '') + '">'
        + '<span aria-hidden="true">' + l.icon + '</span> ' + _esc(weatherMapLayerLabel(l.id))
        + '</button>';
    }).join('');
    var badge = !hasKey
      ? '<span class="wmf-badge">' + _esc(_t('widget.weatherMap.demo.badge', 'Demo')) + '</span>'
      : '<span class="wmf-badge ok">' + _esc(_t('widget.weatherMap.live', 'Live')) + '</span>';
    var cta = !hasKey
      ? '<div class="wmf-key-cta">' + _esc(_t('widget.weatherMap.demo.full',
          'This map is a preview because no OpenWeather API key is connected. Add your free key to see live precipitation, clouds, temperature and wind overlays.'))
        + '<br><button type="button" id="wmf-key-cta-btn">' + _esc(_t('widget.weatherMap.demo.cta', 'Add key')) + '</button></div>'
      : '';
    html += '<div class="wmf-head"><span aria-hidden="true">🗺️</span><span class="wmf-title">' + _esc(_t('widget.title.weatherMap', 'Weather Map')) + '</span>'
      + badge + '</div>'
      + '<div class="wmf-map-host" id="wmf-map-host" role="img" aria-label="' + _esc(_t('widget.weatherMap.mapAria', 'Weather map at {loc}').replace('{loc}', center.name || '')) + '"></div>'
      + '<div class="wmf-layers" role="radiogroup" aria-label="' + _esc(_t('widget.weatherMap.layersAria', 'Weather overlay layer')) + '">' + pills + '</div>'
      + '<div class="wmf-status"><span class="wmf-status-loc">📍 ' + _esc(center.name || (center.lat.toFixed(3) + ', ' + center.lon.toFixed(3))) + '</span>'
      + '<span>' + _esc(_t('widget.weatherMap.source', 'Weather © OpenWeatherMap')) + '</span></div>'
      + cta;
  }
  html += '</div>';
  slotEl.innerHTML = html;

  var keyBtn = slotEl.querySelector('#wmf-key-cta-btn');
  if (keyBtn) keyBtn.addEventListener('click', function () { _openApiKeyConfig(); });

  var host = slotEl.querySelector('#wmf-map-host');
  if (host && center) _bootMap(host, center, layerId, hasKey);

  slotEl.querySelectorAll('[data-wmf-layer]').forEach(function (btn) {
    if (btn._wmfWired) return;
    btn._wmfWired = true;
    if (btn.disabled) return;
    btn.addEventListener('click', function () {
      var next = btn.getAttribute('data-wmf-layer') || weatherMapDefaultLayer();
      slotEl.querySelectorAll('[data-wmf-layer]').forEach(function (b) {
        var on = b.getAttribute('data-wmf-layer') === next;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      _applyLayer(host, next);
    });
  });
}

function unmountWeatherMapFull(slotEl) {
  if (!slotEl) return;
  try {
    var host = slotEl.querySelector('#wmf-map-host');
    if (host && host._wmfMap) { host._wmfMap.remove(); host._wmfMap = null; host._wmfOverlay = null; }
  } catch (_) {}
  slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.mountWeatherMapFull = mountWeatherMapFull;
  window.unmountWeatherMapFull = unmountWeatherMapFull;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('WeatherMapFull', {
      mount: mountWeatherMapFull,
      unmount: unmountWeatherMapFull
    });
  }
}

export { mountWeatherMapFull, unmountWeatherMapFull };