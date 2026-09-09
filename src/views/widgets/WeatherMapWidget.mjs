/**
 * WeatherMapWidget.mjs — Weather Map (compact dashboard / designer card).
 * ======================================================================
 *
 * Live OpenWeatherMap tile overlays (precipitation / clouds / temperature /
 * wind / pressure) on a dark base map. Tiles are fetched through the
 * server-owned proxy (/api/providers/weather-map/tile/...) so the raw OWM
 * key never reaches the browser.
 *
 * Surfaces:
 *   - Dashboard grid slot `slot-weather-map` (data-widget="WeatherMap")
 *   - Trip-designer right-inspector card (mounted into #td-insp-weathermap-host)
 *   - Clicking the card body opens the WeatherMapFull panel via
 *     globalOpenWidgetFullPanel('WeatherMap').
 *
 * Mount contract:
 *   window.mountWeatherMapWidget(slotEl, props)
 *   window.unmountWeatherMapWidget(slotEl)
 *   window.refreshWeatherMapWidget(slotEl, props)
 *
 * props:
 *   { center?: {lat, lon, name}, height?: number, surface?: 'dashboard'|'designer' }
 * When center is absent the widget resolves it from the ACTIVE TRIP draft
 * (destination → first waypoint → origin), then the home location
 * (user_location_coords). No key → API-key CTA (same demo strategy as the
 * Forecast widget). No coordinates → "set a location" empty state.
 *
 * ESM module (PR-R4.5 pattern) with window bridge attachments + registry
 * registration.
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

var WM_CSS = ''
  + '.weather-map-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
  + '.wm-map-host{position:relative;width:100%;border-radius:var(--radius-md,10px);overflow:hidden;border:1px solid rgba(255,255,255,0.1);background:#0b0f19;min-height:120px;}'
  + '.wm-map-host .leaflet-container{background:#0b0f19!important;font-family:inherit;}'
  + '.wm-map-host .leaflet-control-attribution{font-size:8px;background:rgba(7,10,19,0.6);color:var(--text-tertiary,#64748b);}'
  + '.wm-map-host .leaflet-control-attribution a{color:var(--text-secondary,#94a3b8);}'
  + '.wm-map-host .leaflet-control-zoom{display:none;}'
  + '.wm-map-pin{width:14px;height:14px;border-radius:50%;background:var(--accent,#06b6d4);border:2px solid #fff;box-shadow:0 0 0 3px rgba(6,182,212,0.3),0 0 10px rgba(6,182,212,0.8);}'
  + '.wm-layers{display:flex;gap:5px;flex-wrap:wrap;margin-top:8px;}'
  + '.wm-layer{margin:0;width:auto;height:auto;padding:4px 9px;border-radius:999px;font:750 10px/1 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.04);border:1px solid var(--border-subtle,rgba(255,255,255,0.10));cursor:pointer;transition:all 0.15s ease;}'
  + '.wm-layer:hover{background:rgba(255,255,255,0.08);}'
  + '.wm-layer.active{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.14);border-color:rgba(6,182,212,0.4);}'
  + '.wm-layer:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
  + '.wm-empty{text-align:center;padding:16px 8px;font-size:10.5px;color:var(--text-secondary,#94a3b8);}'
  + '.wm-empty-ico{font-size:20px;display:block;margin-bottom:6px;}'
  + '.wm-key-cta{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;border-radius:var(--radius-sm,8px);background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);}'
  + '.wm-key-cta-txt{font-size:10px;line-height:1.4;color:var(--text-secondary,#94a3b8);}'
  + '.wm-key-cta-btn{margin:0;width:auto;height:auto;padding:6px 11px;border-radius:6px;font:800 10px/1 Inter,system-ui,sans-serif;color:#fbbf24;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.45);cursor:pointer;flex-shrink:0;}'
  + '.wm-key-cta-btn:hover{background:rgba(245,158,11,0.25);}'
  + '.wm-key-cta-btn:focus-visible{outline:2px solid #f59e0b;outline-offset:1px;}'
  + '[data-wm-surface="designer"] .widget-mini-preview{display:none!important;}'
  + '.wm-status{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;font-size:9px;color:var(--text-tertiary,#64748b);}'
  + '.wm-status-loc{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:650;}'
  + '.wm-open{color:var(--accent,#06b6d4);font-weight:800;cursor:pointer;background:none;border:none;padding:2px 4px;margin:0;font-size:9.5px;font-family:inherit;flex-shrink:0;}'
  + '.wm-open:hover{text-decoration:underline;}'
  + '.wm-open:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;border-radius:4px;}';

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
  } catch (_) { /* pre-boot / tests — keep fallback */ }
  return fallback || key;
}

// Same key seam as ChromeMounts (window.__apiKeyStatus) + the legacy
// pref_apikey_openweather flag. No key → demo CTA.
function _hasWeatherKey() {
  try {
    if (typeof window !== 'undefined' && window.__apiKeyStatus
        && window.__apiKeyStatus.openweather && window.__apiKeyStatus.openweather.configured) {
      return true;
    }
    if (typeof window !== 'undefined' && window.localStorage
        && window.localStorage.getItem('pref_apikey_openweather')) {
      return true;
    }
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

// ── Center resolution ─────────────────────────────────────────────
// Priority: explicit props.center → active trip draft (destination →
// first waypoint → origin) → home location. Never fabricates coordinates.
function _tripDraftCenter() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem(TRIP_DRAFT_KEY);
    var draft = raw ? JSON.parse(raw) : null;
    if (!draft || typeof draft !== 'object') return null;
    var pick = function (lat, lon, name) {
      var la = Number(lat);
      var lo = Number(lon);
      if (Number.isFinite(la) && Number.isFinite(lo)) {
        return { lat: la, lon: lo, name: String(name || '') };
      }
      return null;
    };
    // Route waypoints win when a route is loaded (the map should show where
    // the trip actually goes); then destination, then origin.
    var wps = (draft.route && Array.isArray(draft.route.waypoints)) ? draft.route.waypoints
      : (Array.isArray(draft.waypoints) ? draft.waypoints : null);
    if (wps && wps.length) {
      var wp = wps[0] || {};
      var w = pick(wp.lat, wp.lon, wp.name);
      if (w) return w;
    }
    var dest = pick(draft.destinationLat, draft.destinationLon, draft.destinationName || draft.destination);
    if (dest) return dest;
    var origin = pick(draft.originLat, draft.originLon, draft.originName || draft.origin);
    if (origin) return origin;
  } catch (_) { /* malformed draft — fall through to home */ }
  return null;
}

function _homeCenter() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    var lat = Number(c && c.lat);
    var lon = Number(c && c.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { lat: lat, lon: lon, name: String(window.localStorage.getItem('user_location_name') || '') };
  } catch (_) { return null; }
}

function _resolveCenter(props) {
  if (props && props.center && typeof props.center.lat === 'number' && typeof props.center.lon === 'number') {
    return { lat: props.center.lat, lon: props.center.lon, name: String(props.center.name || '') };
  }
  return _tripDraftCenter() || _homeCenter() || null;
}

function _layerMeta(id) {
  for (var i = 0; i < WEATHER_MAP_LAYERS.length; i++) {
    if (WEATHER_MAP_LAYERS[i].id === id) return WEATHER_MAP_LAYERS[i];
  }
  return WEATHER_MAP_LAYERS[0];
}

// ── Render helpers ─────────────────────────────────────────────────
function _renderHeader(center) {
  var meta = center && center.name
    ? '<span class="w-meta">' + _esc(center.name) + '</span>'
    : '';
  if (typeof window !== 'undefined' && window.BaseWidget && typeof window.BaseWidget.header === 'function') {
    return window.BaseWidget.header('🗺️', 'Weather Map', meta, {
      titleId: 'weather-map-title',
      i18nKey: 'widget.title.weatherMap'
    });
  }
  return '<div class="w-h"><span class="w-emoji" aria-hidden="true">🗺️</span>'
    + '<span class="w-title" id="weather-map-title">Weather Map</span>' + meta + '</div>';
}

function _renderMiniPreview(center, layerId) {
  var layer = _layerMeta(layerId);
  var txt = (center && center.name ? center.name : '')
    + (layer ? ' · ' + layer.icon + ' ' + weatherMapLayerLabel(layer.id) : '');
  return '<div class="widget-mini-preview" aria-hidden="true">'
    + '<span style="font-size:16px;">🗺️</span>'
    + '<span style="font-size:10.5px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'
    + _esc(txt) + '</span></div>';
}

function _renderKeyCta() {
  return '<div class="wm-key-cta">'
    + '<span class="wm-key-cta-txt">' + _esc(_t('widget.weatherMap.demo.apiKey',
        'Add an OpenWeather API key to unlock live weather overlays.')) + '</span>'
    + '<button type="button" class="wm-key-cta-btn" id="wm-key-cta-btn">'
    + _esc(_t('widget.weatherMap.demo.cta', 'Add key')) + '</button>'
    + '</div>';
}

function _renderEmpty() {
  return '<div class="wm-empty">'
    + '<span class="wm-empty-ico" aria-hidden="true">📍</span>'
    + _esc(_t('widget.weatherMap.empty', 'Set a home location or trip start to see the weather map.'))
    + '</div>';
}

function _renderBody(props, center, layerId, hasKey) {
  var inner;
  if (!center) {
    inner = _renderEmpty();
  } else {
    var pills = WEATHER_MAP_LAYERS.map(function (l) {
      var active = l.id === layerId;
      var disabled = !hasKey ? ' disabled' : '';
      return '<button type="button" class="wm-layer' + (active ? ' active' : '') + (disabled ? ' disabled' : '') + '" data-wm-layer="' + l.id
        + '" role="radio" aria-checked="' + (active ? 'true' : 'false') + '"' + (disabled ? ' disabled' : '') + ' title="' + _esc(weatherMapLayerLabel(l.id)) + '">'
        + '<span aria-hidden="true">' + l.icon + '</span> ' + _esc(weatherMapLayerLabel(l.id))
        + '</button>';
    }).join('');
    var badge = !hasKey
      ? '<span class="wmf-badge" style="background:rgba(245,158,11,0.14);border-color:rgba(245,158,11,0.35);color:#fcd34d;">' + _esc(_t('widget.weatherMap.demo.badge', 'Demo')) + '</span>'
      : '<span class="wmf-badge ok">' + _esc(_t('widget.weatherMap.live', 'Live')) + '</span>';
    var cta = !hasKey
      ? '<div class="wm-key-cta" style="margin-top:8px;"><span class="wm-key-cta-txt">' + _esc(_t('widget.weatherMap.demo.apiKey', 'Add an OpenWeather API key to unlock live weather overlays.')) + '</span>'
        + '<button type="button" class="wm-key-cta-btn" id="wm-key-cta-btn">' + _esc(_t('widget.weatherMap.demo.cta', 'Add key')) + '</button></div>'
      : '';
    inner = '<div class="wm-map-host" id="wm-map-host" role="img"'
      + ' aria-label="' + _esc(_t('widget.weatherMap.mapAria', 'Weather map at {loc}').replace('{loc}', center.name || '')) + '"></div>'
      + '<div class="wm-layers" role="radiogroup" aria-label="' + _esc(_t('widget.weatherMap.layersAria', 'Weather overlay layer')) + '">' + pills + '</div>'
      + '<div class="wm-status">'
      + '<span class="wm-status-loc">' + (center.name ? '📍 ' + _esc(center.name) : (center.lat.toFixed(3) + ', ' + center.lon.toFixed(3))) + '</span>'
      + badge
      + '<button type="button" class="wm-open" id="wm-open-full">' + _esc(_t('widget.weatherMap.openFull', 'Open full map →')) + '</button>'
      + '</div>'
      + cta;
  }
  return '<div class="wr-body wm-body">' + inner + '</div>';
}

// ── Map boot ──────────────────────────────────────────────────────
function _bootMap(hostEl, center, layerId, hasKey) {
  if (!hostEl || typeof window === 'undefined') return;
  if (!window.mapLeaflet || typeof window.mapLeaflet.ensureLeaflet !== 'function') return;
  try {
    if (hostEl._wmMap) { hostEl._wmMap.remove(); hostEl._wmMap = null; }
  } catch (_) {}
  window.mapLeaflet.ensureLeaflet().then(function (L) {
    if (!hostEl.isConnected) return;
    try {
      var map = L.map(hostEl, {
        center: [center.lat, center.lon],
        zoom: 9,
        zoomControl: false,
        attributionControl: true,
        dragging: true,
        scrollWheelZoom: false,
        doubleClickZoom: true,
        touchZoom: true,
        keyboard: false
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
      var icon = L.divIcon({ html: '<div class="wm-map-pin"></div>', className: '', iconSize: [14, 14], iconAnchor: [7, 7] });
      L.marker([center.lat, center.lon], { icon: icon, interactive: false }).addTo(map);
      hostEl._wmMap = map;
      hostEl._wmOverlay = overlay;
      hostEl._wmHasKey = !!hasKey;
    } catch (_) { /* Leaflet partial — leave dark background */ }
  }).catch(function () { /* Leaflet failed to load */ });
}

function _applyLayer(hostEl, layerId) {
  if (!hostEl || !hostEl._wmMap || typeof window === 'undefined' || !window.L) return;
  try {
    if (hostEl._wmOverlay) hostEl._wmMap.removeLayer(hostEl._wmOverlay);
    if (hostEl._wmHasKey) {
      var overlay = window.L.tileLayer(weatherMapTileUrl(layerId, '{z}', '{x}', '{y}'), {
        maxZoom: 19,
        opacity: _layerMeta(layerId).opacity,
        attribution: weatherMapAttribution()
      }).addTo(hostEl._wmMap);
      hostEl._wmOverlay = overlay;
    } else {
      hostEl._wmOverlay = null;
    }
  } catch (_) { /* best-effort */ }
}

// ── Wiring ────────────────────────────────────────────────────────
function _wire(slotEl, props, center, hasKey, layerId) {
  var keyBtn = slotEl.querySelector('#wm-key-cta-btn');
  if (keyBtn) {
    keyBtn.addEventListener('click', function () { _openApiKeyConfig(); });
  }
  var openBtn = slotEl.querySelector('#wm-open-full');
  if (openBtn) {
    openBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      _openFullPanel();
    });
  }
  var host = slotEl.querySelector('#wm-map-host');
  if (host && center && !host._wmBooted) {
    host._wmBooted = true;
    _bootMap(host, center, layerId, hasKey);
  }
  slotEl.querySelectorAll('[data-wm-layer]').forEach(function (btn) {
    if (btn._wmWired) return;
    btn._wmWired = true;
    if (btn.disabled) return;
    btn.addEventListener('click', function () {
      var next = btn.getAttribute('data-wm-layer') || weatherMapDefaultLayer();
      slotEl.setAttribute('data-wm-layer', next);
      // Re-render the pills' active state + swap the overlay without
      // rebuilding the whole map.
      slotEl.querySelectorAll('[data-wm-layer]').forEach(function (b) {
        var on = b.getAttribute('data-wm-layer') === next;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      _applyLayer(host, next);
    });
  });
}

function _openFullPanel() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      window.globalOpenWidgetFullPanel('WeatherMap');
    }
  } catch (_) { /* best-effort */ }
}

// ── Mount ─────────────────────────────────────────────────────────
function mountWeatherMapWidget(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var hasKey = _hasWeatherKey();
  var center = _resolveCenter(props);
  var layerId = props.layer || slotEl.getAttribute('data-wm-layer') || weatherMapDefaultLayer();
  var height = Number(props.height) || (props.surface === 'designer' ? 210 : 160);
  // Designer card: the mini preview row is redundant (the card has no
  // collapsed state) — hide it there via a class so the map gets the space.
  if (props.surface === 'designer') slotEl.setAttribute('data-wm-surface', 'designer');

  var fullHtml = '<style>' + WM_CSS + '</style>';
  if (typeof window !== 'undefined' && window.BaseWidget && typeof window.BaseWidget.container === 'function') {
    fullHtml += window.BaseWidget.container(
      _renderHeader(center) + _renderMiniPreview(center, layerId) + _renderBody(props, center, layerId, hasKey),
      'weather-map-widget', { labelledBy: 'weather-map-title' }
    );
  } else {
    fullHtml += '<div class="widget weather-map-widget" role="region" aria-labelledby="weather-map-title">'
      + _renderHeader(center) + _renderMiniPreview(center, layerId) + _renderBody(props, center, layerId, hasKey)
      + '</div>';
  }
  slotEl.innerHTML = fullHtml;

  var host = slotEl.querySelector('#wm-map-host');
  if (host && height) host.style.height = height + 'px';
  _wire(slotEl, props, center, hasKey, layerId);
}

function unmountWeatherMapWidget(slotEl) {
  if (!slotEl) return;
  try {
    var host = slotEl.querySelector('#wm-map-host');
    if (host && host._wmMap) { host._wmMap.remove(); host._wmMap = null; host._wmOverlay = null; }
  } catch (_) {}
  slotEl.innerHTML = '';
}

function refreshWeatherMapWidget(slotEl, props) {
  if (!slotEl) return;
  unmountWeatherMapWidget(slotEl);
  mountWeatherMapWidget(slotEl, props || {});
}

if (typeof window !== 'undefined') {
  window.mountWeatherMapWidget = mountWeatherMapWidget;
  window.unmountWeatherMapWidget = unmountWeatherMapWidget;
  window.refreshWeatherMapWidget = refreshWeatherMapWidget;

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('WeatherMap', {
      mount: mountWeatherMapWidget,
      unmount: unmountWeatherMapWidget,
      refresh: refreshWeatherMapWidget
    });
  }
}

export {
  mountWeatherMapWidget,
  unmountWeatherMapWidget,
  refreshWeatherMapWidget
};