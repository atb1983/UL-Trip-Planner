/**
 * WeatherConfigPanel — inspector-slot config for the Weather Forecast (
 * weather) extension.
 * =================================================================================
 *
 * Lets the user control:
 *   1. the app's WEATHER SOURCE — OpenWeatherMap ('live') or Google
 *      WeatherNext ('weathernext'). This is the ONE owner of the
 *      `td_weather_source` key and publishes `window.getWeatherSource()`,
 *      which `js/cached-rpc.mjs` reads for every `getCurrentWeather` /
 *      `getWeatherForecast` call that passes the 'auto' sentinel.
 *   2. how fresh weather data must be before the app hits the provider
 *      again. The value is written to a localStorage contract
 *      (`td_weather_cache_ttl`) that WeatherService reads as its cache
 *      lifetime, falling back to APP_CONSTANTS.WEATHER.CACHE_TTL (6 hours).
 *
 * Mirrors the InspirationConfigPanel / ActivitiesConfigPanel pattern
 * (self-contained, GAS include-pipeline safe — NO `import` statements).
 */

var WEATHER_CONFIG_PANEL_ID = 'weather-config';
var WEATHER_CACHE_TTL_KEY = 'td_weather_cache_ttl';
var WEATHER_SOURCE_KEY = 'td_weather_source';
var WEATHER_FEEL_MODE_KEY = 'td_weather_feel_mode';
var WEATHCFG_DEFAULT_TTL = 21600; // 6 hours — matches APP_CONSTANTS.WEATHER.CACHE_TTL
var WEATHCFG_DEFAULT_FEEL_MODE = 'tripdialer'; // Trip Dialer Real Feel enabled by default

// Weather sources offered in the picker. `live` is the OpenWeatherMap
// provider (the user's own key); `weathernext` is the server-configured
// Google BigQuery provider. Availability is probed from the server (see
// _weathcfgFetchSourceAvailability) — never assumed.
var _WEATHCFG_SOURCES = [
  {
    id: 'live',
    labelKey: 'panel.weather.source.live',
    labelFallback: 'OpenWeatherMap'
  },
  {
    id: 'weathernext',
    labelKey: 'panel.weather.source.weathernext',
    labelFallback: 'WeatherNext (Google)'
  }
];

// Refresh intervals offered in the picker (label, seconds). Default is the
// app's current 6h value; the rest give "a few more options" around it.
var _WEATHCFG_OPTIONS = [
  { labelKey: 'panel.weather.ttl.30m', labelFallback: '30 minutes', ttl: 1800 },
  { labelKey: 'panel.weather.ttl.1h', labelFallback: '1 hour', ttl: 3600 },
  { labelKey: 'panel.weather.ttl.3h', labelFallback: '3 hours', ttl: 10800 },
  { labelKey: 'panel.weather.ttl.6h', labelFallback: '6 hours (default)', ttl: 21600 },
  { labelKey: 'panel.weather.ttl.12h', labelFallback: '12 hours', ttl: 43200 },
  { labelKey: 'panel.weather.ttl.24h', labelFallback: '24 hours', ttl: 86400 }
];

function _weathcfgTtlLabel(ttl) {
  var opt = _WEATHCFG_OPTIONS.find(function (o) { return o.ttl === ttl; });
  if (opt) return _weathcfgT(opt.labelKey, opt.labelFallback);
  return String(ttl) + 's';
}

// Resolve an i18n string at CALL time (not at include-evaluation time): the
// dict is published by a deferred module script, so an early capture would
// freeze the panel in English. Falls back to the caller's English string.
function _weathcfgT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) {}
  return fallback || key;
}

function _weathcfgEsc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _weathcfgReadTtl() {
  try {
    var raw = localStorage.getItem(WEATHER_CACHE_TTL_KEY);
    if (raw) { var n = parseInt(raw, 10); if (n > 0) return n; }
  } catch (_) {}
  return WEATHCFG_DEFAULT_TTL;
}

function _weathcfgIsDevUser() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsUserDeveloper === 'function') {
      return !!window.globalIsUserDeveloper();
    }
  } catch (_) {}
  try {
    return !!(typeof window !== 'undefined' && window.__userIdentity && window.__userIdentity.isDeveloper);
  } catch (_) {}
  return false;
}

// The canonical read of the user's weather source. Anything other than the
// explicit 'weathernext' selection falls back to 'live' — an unknown or
// corrupt value must never silently route to a provider that may be disabled.
function _weathcfgReadSource() {
  try {
    var raw = localStorage.getItem(WEATHER_SOURCE_KEY);
    if (raw === 'weathernext') return 'weathernext';
  } catch (_) {}
  return 'live';
}

// Display preference: "tripdialer" = Trip Dialer Real Feel (default), "openweather" = provider feels-like.
function _weathcfgReadFeelMode() {
  try {
    var raw = localStorage.getItem(WEATHER_FEEL_MODE_KEY);
    if (raw === 'openweather') return 'openweather';
  } catch (_) {}
  return WEATHCFG_DEFAULT_FEEL_MODE;
}

// Probe the server for which sources it can actually serve. Resolves with a
// map like { live: true, weathernext: false }, or null when the probe could
// not run (offline / early boot) — in which case the picker keeps its
// optimistic state and never disables anything.
function _weathcfgFetchSourceAvailability(cb) {
  try {
    if (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('getWeatherSources').then(function (res) {
        var map = {};
        var list = (res && res.sources) || [];
        list.forEach(function (s) { if (s && s.id) map[s.id] = s.available === true; });
        cb(map);
      }).catch(function () { cb(null); });
      return;
    }
  } catch (_) {}
  cb(null);
}

function _weathcfgSourceOptionsHtml(current, availability) {
  var dev = _weathcfgIsDevUser();
  var sources = dev ? _WEATHCFG_SOURCES : _WEATHCFG_SOURCES.filter(function (s) { return s.id === 'live'; });
  var effectiveCurrent = (current === 'weathernext' && !dev) ? 'live' : current;
  return sources.map(function (s) {
    var checked = s.id === effectiveCurrent ? ' checked' : '';
    var avail = availability && Object.prototype.hasOwnProperty.call(availability, s.id)
      ? availability[s.id] : null;
    var unavailable = avail === false;
    // Disable an unavailable option ONLY when it is not the current pick: a
    // disabled-yet-checked radio would trap the user with no way to switch
    // away after the server stopped serving that source.
    var disabled = (unavailable && s.id !== effectiveCurrent) ? ' disabled' : '';
    var note = '';
    if (unavailable) {
      note = '<span class="weathcfg-src-note is-bad">' + _weathcfgEsc(_weathcfgT('panel.weather.source.notConfigured', 'Not configured')) + '</span>';
    } else if (avail === true) {
      note = '<span class="weathcfg-src-note is-ok">' + _weathcfgEsc(_weathcfgT('panel.weather.source.available', 'Available')) + '</span>';
    }
    return '<label class="weathcfg-option weathcfg-src-option' + (unavailable ? ' is-unavailable' : '') + '">'
      + '<input type="radio" name="weathcfg-src" value="' + _weathcfgEsc(s.id) + '"' + checked + disabled + '>'
      + '<span class="weathcfg-option-pill weathcfg-src-pill">'
      +   '<span class="weathcfg-src-name">' + _weathcfgEsc(_weathcfgT(s.labelKey, s.labelFallback)) + '</span>'
      +   note
      + '</span>'
      + '</label>';
  }).join('');
}

function _weathcfgFeelOptionsHtml(current) {
  var opts = [
    { id: 'tripdialer', labelKey: 'panel.weather.feel.tripdialer', labelFallback: 'Trip Dialer Real Feel (recommended)' },
    { id: 'openweather', labelKey: 'panel.weather.feel.openweather', labelFallback: 'OpenWeather feels like' }
  ];
  return opts.map(function (o) {
    var checked = o.id === current ? ' checked' : '';
    return '<label class="weathcfg-option">'
      + '<input type="radio" name="weathcfg-feel" value="' + _weathcfgEsc(o.id) + '"' + checked + '>'
      + '<span class="weathcfg-option-pill">' + _weathcfgEsc(_weathcfgT(o.labelKey, o.labelFallback)) + '</span>'
      + '</label>';
  }).join('');
}

function _weathcfgFlashSave(slotEl, message) {
  var badge = slotEl.querySelector('[data-weathcfg-save]');
  if (!badge) return;
  if (badge._weathcfgTimer) { clearTimeout(badge._weathcfgTimer); badge._weathcfgTimer = null; }
  badge.hidden = false;
  badge.textContent = '⏳ ' + _weathcfgT('panel.weather.saving', 'Saving…');
  badge._weathcfgTimer = setTimeout(function () {
    badge.textContent = '✓ ' + (message || _weathcfgT('panel.weather.saved', 'Saved'));
    badge._weathcfgTimer = setTimeout(function () { badge.hidden = true; }, 1400);
  }, 250);
}

function _weathcfgWireSource(slotEl) {
  slotEl.querySelectorAll('input[name="weathcfg-src"]').forEach(function (input) {
    input.addEventListener('change', function () {
      var sourceId = input.value === 'weathernext' ? 'weathernext' : 'live';
      try { localStorage.setItem(WEATHER_SOURCE_KEY, sourceId); } catch (_) {}
      // The client cache is keyed by method + place, NOT by source, so an entry
      // fetched under the previous source would otherwise keep being served for
      // its full TTL after the switch.
      try {
        if (window.AppCache && typeof window.AppCache.invalidateMethod === 'function') {
          window.AppCache.invalidateMethod('getCurrentWeather');
          window.AppCache.invalidateMethod('getWeatherForecast');
        }
      } catch (_) {}
      if (typeof window !== 'undefined' && window.globalAppEventBus
          && typeof window.globalAppEventBus.emit === 'function') {
        try { window.globalAppEventBus.emit('weather:source', { source: sourceId }); } catch (_) {}
      }
      _weathcfgFlashSave(slotEl, _weathcfgT('panel.weather.source.changed', 'Source updated'));
    });
  });
}

function _weathcfgWireTtl(slotEl) {
  slotEl.querySelectorAll('input[name="weathcfg-ttl"]').forEach(function (input) {
    input.addEventListener('change', function () {
      var ttl = parseInt(input.value, 10);
      try { localStorage.setItem(WEATHER_CACHE_TTL_KEY, String(ttl)); } catch (_) {}
      var currentEl = slotEl.querySelector('[data-weathcfg-current]');
      if (currentEl) currentEl.textContent = _weathcfgTtlLabel(ttl);
      // Notify the runtime so any in-flight weather surfaces re-read the TTL.
      if (typeof window !== 'undefined' && window.globalAppEventBus && typeof window.globalAppEventBus.emit === 'function') {
        window.globalAppEventBus.emit('weather:cache-ttl', { ttl: ttl });
      }
      _weathcfgFlashSave(slotEl, _weathcfgT('panel.weather.saved', 'Saved'));
    });
  });
}

function _weathcfgWireFeel(slotEl) {
  slotEl.querySelectorAll('input[name="weathcfg-feel"]').forEach(function (input) {
    input.addEventListener('change', function () {
      var mode = input.value === 'openweather' ? 'openweather' : 'tripdialer';
      try { localStorage.setItem(WEATHER_FEEL_MODE_KEY, mode); } catch (_) {}
      if (typeof window !== 'undefined' && window.globalAppEventBus && typeof window.globalAppEventBus.emit === 'function') {
        try { window.globalAppEventBus.emit('weather:feel-mode', { mode: mode }); } catch (_) {}
      }
      _weathcfgFlashSave(slotEl, _weathcfgT('panel.weather.feel.changed', 'Temperature feel updated'));
    });
  });
}

function weatherConfigPanelMount(slotEl) {
  if (!slotEl) return;
  var currentTtl = _weathcfgReadTtl();
  var currentTtlLabel = _weathcfgTtlLabel(currentTtl);
  var currentSource = _weathcfgReadSource();
  var currentFeel = _weathcfgReadFeelMode();

  var optionsHtml = _WEATHCFG_OPTIONS.map(function (o) {
    var checked = o.ttl === currentTtl ? ' checked' : '';
    return '<label class="weathcfg-option">'
      + '<input type="radio" name="weathcfg-ttl" value="' + o.ttl + '"' + checked + '>'
      + '<span class="weathcfg-option-pill">' + _weathcfgEsc(_weathcfgT(o.labelKey, o.labelFallback)) + '</span>'
      + '</label>';
  }).join('');

  slotEl.innerHTML = ''
    + '<div class="weathcfg">'
    +   '<div class="cfg-save-badge" data-weathcfg-save hidden></div>'
    +   '<div class="weathcfg-head">'
    +     '<span class="weathcfg-head-icon" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCloudSun || '') + '</span>'
    +     '<div class="weathcfg-head-copy">'
    +       '<div class="weathcfg-head-kicker">' + _weathcfgEsc(_weathcfgT('panel.weather.kicker', 'Weather Forecast')) + '</div>'
    +       '<div class="weathcfg-head-title">' + _weathcfgEsc(_weathcfgT('panel.weather.title', 'Weather settings')) + '</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="weathcfg-intro">' + _weathcfgEsc(_weathcfgT('panel.weather.intro', 'Choose where the forecast comes from and how often the app re-checks it. A shorter interval refreshes conditions faster but uses more of your API quota and data.')) + '</div>'
    +   '<div class="weathcfg-card">'
    +     '<div class="weathcfg-card-title">' + _weathcfgEsc(_weathcfgT('panel.weather.source.title', 'Weather source')) + '</div>'
    +     '<div class="weathcfg-card-desc">' + _weathcfgEsc(_weathcfgT('panel.weather.source.desc', 'The service that supplies your forecasts. Options marked “Not configured” are not available on this server.')) + '</div>'
    +     '<div class="weathcfg-options" data-weathcfg-src-options role="radiogroup" data-weathcfg-src-group>'
    +       _weathcfgSourceOptionsHtml(currentSource, null)
    +     '</div>'
    +   '</div>'
    +   '<div class="weathcfg-card" style="margin-top:12px">'
    +     '<div class="weathcfg-card-title">' + _weathcfgEsc(_weathcfgT('panel.weather.feel.title', 'Temperature feel')) + '</div>'
    +     '<div class="weathcfg-card-desc">' + _weathcfgEsc(_weathcfgT('panel.weather.feel.desc', 'Choose whether forecast cards show Trip Dialer Real Feel or OpenWeather feels-like temperature.')) + '</div>'
    +     '<div class="weathcfg-options" role="radiogroup" aria-label="' + _weathcfgEsc(_weathcfgT('panel.weather.feel.group', 'Temperature feel')) + '">'
    +       _weathcfgFeelOptionsHtml(currentFeel)
    +     '</div>'
    +   '</div>'
    +   '<div class="weathcfg-card" style="margin-top:12px">'
    +     '<div class="weathcfg-card-title">' + _weathcfgEsc(_weathcfgT('panel.weather.refresh.title', 'Data refresh interval')) + '</div>'
    +     '<div class="weathcfg-card-desc">' + _weathcfgEsc(_weathcfgT('panel.weather.refresh.current', 'Currently refresh every {label}. Weather for an active trip is always fetched fresh.')).replace('{label}', '<strong data-weathcfg-current>' + _weathcfgEsc(currentTtlLabel) + '</strong>') + '</div>'
    +     '<div class="weathcfg-options" role="radiogroup" aria-label="' + _weathcfgEsc(_weathcfgT('panel.weather.refreshIntervalAria', 'Weather refresh interval')) + '">' + optionsHtml + '</div>'
    +   '</div>'
    + '</div>';

  // Accessible names are set via the DOM (not string-concatenated attributes).
  var srcGroup = slotEl.querySelector('[data-weathcfg-src-group]');
  if (srcGroup) srcGroup.setAttribute('aria-label', _weathcfgT('panel.weather.source.group', 'Weather source'));

  _weathcfgWireTtl(slotEl);
  _weathcfgWireSource(slotEl);
  _weathcfgWireFeel(slotEl);

  // Probe the server, then re-render ONLY the source options so availability
  // notes appear without rebuilding the panel (and without losing focus on
  // the radio group). A null result (offline / early boot) leaves the
  // optimistic state untouched.
  _weathcfgFetchSourceAvailability(function (availability) {
    if (!availability) return;
    if (!slotEl || !slotEl.parentNode) return;
    var container = slotEl.querySelector('[data-weathcfg-src-options]');
    if (!container) return;
    // Re-read the current pick: it may have changed while the probe was in
    // flight, and the disabled-but-checked rule depends on it.
    container.innerHTML = _weathcfgSourceOptionsHtml(_weathcfgReadSource(), availability);
    _weathcfgWireSource(slotEl);
  });
}

function weatherConfigPanelUnmount() { /* no-op */ }
function weatherConfigPanelRefresh(slotEl) { weatherConfigPanelMount(slotEl); }

var WeatherConfigPanel = {
  mount: weatherConfigPanelMount,
  unmount: weatherConfigPanelUnmount,
  refresh: weatherConfigPanelRefresh,
  getContent: weatherConfigPanelMount
};

(function () {
  if (typeof window !== 'undefined') {
    window.WeatherConfigPanel = WeatherConfigPanel;
    window.WeatherConfigPanel.ID = WEATHER_CONFIG_PANEL_ID;
    // Expose the cache-TTL reader for WeatherService + tests.
    window.getWeatherCacheTtl = _weathcfgReadTtl;
    // The canonical weather-source reader. `js/cached-rpc.mjs` reads this for
    // every weather call that passes the 'auto' sentinel; it is the single
    // owner of `td_weather_source`.
    window.getWeatherSource = _weathcfgReadSource;
    // Forecast display preference: Trip Dialer Real Feel vs provider feels-like.
    window.getWeatherFeelMode = _weathcfgReadFeelMode;
  }
})();
