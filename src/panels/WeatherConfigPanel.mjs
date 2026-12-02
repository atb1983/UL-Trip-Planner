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
// The mock source's scenario. This is the same key `WeatherDemoState` reads
// FIRST (its topbar override), so the choice reaches every weather surface —
// dashboard card, forecast widget, trip score — not only this panel.
var WEATHER_MOCK_SCENARIO_KEY = 'td_weather_mock_scenario';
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
  },
  // The synthetic provider, offered to DEVELOPER accounts only (user request
  // 2026-12-02: "add the MOCK weather source for DEV users only"). `devOnly`
  // hides it from the picker; the server refuses `mock` from a non-developer
  // regardless (server/rpc/weather.js `resolveMock`).
  {
    id: 'mock',
    labelKey: 'panel.weather.source.mock',
    labelFallback: 'Mock (developer)',
    devOnly: true
  }
];

// Fallback catalogue only: `WeatherDemoState.getScenarioCatalog()` (the mock
// provider's own list) is the owner whenever it is loaded.
var _WEATHCFG_SCENARIOS = [
  { key: 'clear',    label: 'Clear',            icon: '☀️', desc: 'Baseline with passing clouds' },
  { key: 'bad',      label: 'Rainy',            icon: '🚨', desc: 'Intermittent rain cells' },
  { key: 'cold',     label: 'Cold / snow',      icon: '❄️', desc: 'Freezing temps, snow showers' },
  { key: 'verycold', label: 'Very cold (−10 °C)', icon: '🥶', desc: '−13…−7 °C, light snow and wind' },
  { key: 'windy',    label: 'Windy',            icon: '💨', desc: 'Strong sustained winds' },
  { key: 'heat',     label: 'Heatwave',         icon: '🔥', desc: 'Extreme heat (38 °C peak)' },
  { key: 'extreme',  label: 'Storm',            icon: '⛈️', desc: 'Severe thunderstorm' },
  { key: 'night',    label: 'Night',            icon: '🌙', desc: 'Cold and clear, starts at night' }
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
    // `mock` is a DEVELOPER source, so the value is honored only for a dev
    // account: a pick left behind by a dev session on a shared browser must
    // not route a normal user to synthetic weather.
    if (raw === 'mock' && _weathcfgIsDevUser()) return 'mock';
  } catch (_) {}
  return 'live';
}

// ── Mock scenario (developer source) ─────────────────────────────────────

function _weathcfgScenarioCatalog() {
  try {
    var DS = (typeof window !== 'undefined') ? window.WeatherDemoState : null;
    var list = DS && typeof DS.getScenarioCatalog === 'function' ? DS.getScenarioCatalog() : null;
    if (list && list.length) return list;
  } catch (_) {}
  return _WEATHCFG_SCENARIOS;
}

function _weathcfgScenarioKey() {
  var catalog = _weathcfgScenarioCatalog();
  try {
    var raw = localStorage.getItem(WEATHER_MOCK_SCENARIO_KEY);
    if (raw) {
      for (var i = 0; i < catalog.length; i++) if (catalog[i].key === raw) return raw;
    }
  } catch (_) {}
  return catalog[0] ? catalog[0].key : 'clear';
}

function _weathcfgWriteScenario(key) {
  var catalog = _weathcfgScenarioCatalog();
  var valid = false;
  for (var i = 0; i < catalog.length; i++) if (catalog[i].key === key) valid = true;
  if (!valid) return false;
  try { localStorage.setItem(WEATHER_MOCK_SCENARIO_KEY, key); } catch (_) {}
  // The demo store keeps its own canonical copy; writing both keeps the
  // surfaces that read either key in agreement.
  try {
    if (window.WeatherDemoState && typeof window.WeatherDemoState.setDemoScenario === 'function') {
      window.WeatherDemoState.setDemoScenario(key);
    }
  } catch (_) {}
  try {
    if (window.AppCache && typeof window.AppCache.invalidateMethod === 'function') {
      window.AppCache.invalidateMethod('getCurrentWeather');
      window.AppCache.invalidateMethod('getWeatherForecast');
    }
  } catch (_) {}
  try {
    if (window.globalAppEventBus && typeof window.globalAppEventBus.emit === 'function') {
      window.globalAppEventBus.emit('weather:mock-scenario', { scenario: key });
    }
  } catch (_) {}
  // …and the surfaces already on screen repaint now (2026-12-02). Invalidating
  // the cache is not enough: a mounted widget has already painted and only
  // re-fetches when something asks it to, so the pick read as "nothing happened"
  // until a reload. `globalRefreshWeatherSurfaces` is the shell's one refresh
  // seam for the weather widgets, the topbar pill and the same cache.
  _weathcfgRepaintWeatherSurfaces();
  return true;
}

/** Ask every open weather surface to re-read the forecast (best-effort). */
function _weathcfgRepaintWeatherSurfaces() {
  try {
    if (typeof window !== 'undefined' && typeof window.globalRefreshWeatherSurfaces === 'function') {
      window.globalRefreshWeatherSurfaces();
      return true;
    }
  } catch (_) { /* a surface that throws must not block the panel */ }
  return false;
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
  var sources = _WEATHCFG_SOURCES.filter(function (s) { return dev ? true : s.id === 'live'; });
  var effectiveCurrent = ((current === 'weathernext' || current === 'mock') && !dev) ? 'live' : current;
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

/** The mock scenario pill + its popover. One control, rendered only for the
 *  developer source: which synthetic forecast the whole app should rehearse. */
function _weathcfgScenarioHtml() {
  var catalog = _weathcfgScenarioCatalog();
  var current = _weathcfgScenarioKey();
  var pick = catalog[0];
  for (var i = 0; i < catalog.length; i++) if (catalog[i].key === current) pick = catalog[i];
  var opts = catalog.map(function (s) {
    var on = s.key === pick.key;
    return '<button type="button" class="weathcfg-scenario-opt' + (on ? ' is-active' : '') + '"'
      + ' role="menuitemradio" aria-checked="' + (on ? 'true' : 'false') + '"'
      + ' data-weathcfg-scenario="' + _weathcfgEsc(s.key) + '">'
      + '<span class="weathcfg-scenario-ico" aria-hidden="true">' + _weathcfgEsc(s.icon || '') + '</span>'
      + '<span class="weathcfg-scenario-main">'
      +   '<span class="weathcfg-scenario-name">' + _weathcfgEsc(_weathcfgT('panel.weather.mock.scenario.' + s.key, s.label)) + '</span>'
      +   '<span class="weathcfg-scenario-desc">' + _weathcfgEsc(_weathcfgT('panel.weather.mock.scenario.' + s.key + '.desc', s.desc || '')) + '</span>'
      + '</span>'
      + '</button>';
  }).join('');
  return '<div class="weathcfg-scenario" data-weathcfg-scenario-wrap>'
    + '<div class="weathcfg-scenario-head">'
    +   '<span class="weathcfg-scenario-label">' + _weathcfgEsc(_weathcfgT('panel.weather.mock.title', 'Mock scenario')) + '</span>'
    +   '<span class="weathcfg-scenario-hint">' + _weathcfgEsc(_weathcfgT('panel.weather.mock.desc', 'Developer tool — rehearses a synthetic forecast with no provider call.')) + '</span>'
    + '</div>'
    + '<button type="button" class="weathcfg-scenario-pill" data-weathcfg-scenario-btn'
    +   ' aria-haspopup="menu" aria-expanded="false"'
    +   ' aria-label="' + _weathcfgEsc(_weathcfgT('panel.weather.mock.open', 'Choose mock scenario')) + '">'
    +   '<span class="weathcfg-scenario-ico" aria-hidden="true">' + _weathcfgEsc(pick.icon || '') + '</span>'
    +   '<span class="weathcfg-scenario-pill-label" data-weathcfg-scenario-current>' + _weathcfgEsc(_weathcfgT('panel.weather.mock.scenario.' + pick.key, pick.label)) + '</span>'
    +   '<span class="weathcfg-scenario-caret" aria-hidden="true">▾</span>'
    + '</button>'
    + '<div class="weathcfg-scenario-pop" data-weathcfg-scenario-pop role="menu" hidden>'
    +   '<div class="weathcfg-scenario-pop-title">' + _weathcfgEsc(_weathcfgT('panel.weather.mock.title', 'Mock scenario')) + '</div>'
    +   opts
    + '</div>'
    + '</div>';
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
      var sourceId = input.value === 'weathernext' ? 'weathernext'
        : (input.value === 'mock' ? 'mock' : 'live');
      var wasMock = _weathcfgReadSource() === 'mock';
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
      // The OPEN surfaces follow the new source in this tick too — the cache is
      // cleared above, but a mounted card holds a painted answer and would keep
      // showing the previous provider's weather until it happened to re-fetch.
      _weathcfgRepaintWeatherSurfaces();
      // The scenario pill belongs to the mock source; re-render so it appears
      // (or goes away) in the same tick, without a reload.
      var isMock = _weathcfgReadSource() === 'mock';
      if (wasMock !== isMock) weatherConfigPanelMount(slotEl);
      _weathcfgFlashSave(slotEl, _weathcfgT('panel.weather.source.changed', 'Source updated'));
    });
  });
}

// Wire the mock scenario pill: click to open the popover, pick a scenario to
// persist it everywhere, Escape / outside click to close (focus returns to the
// pill). Native buttons, so Enter and Space already work.
function _weathcfgWireScenario(slotEl) {
  var wrap = slotEl.querySelector('[data-weathcfg-scenario-wrap]');
  if (!wrap) return;
  var btn = wrap.querySelector('[data-weathcfg-scenario-btn]');
  var pop = wrap.querySelector('[data-weathcfg-scenario-pop]');
  if (!btn || !pop) return;
  var doc = (typeof document !== 'undefined') ? document : null;

  function teardown() {
    if (!doc) return;
    if (wrap._weathcfgDocClick) { doc.removeEventListener('click', wrap._weathcfgDocClick, true); wrap._weathcfgDocClick = null; }
    if (wrap._weathcfgDocKey) { doc.removeEventListener('keydown', wrap._weathcfgDocKey); wrap._weathcfgDocKey = null; }
  }
  function close(refocus) {
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    teardown();
    if (refocus) { try { btn.focus(); } catch (_) {} }
  }
  function open() {
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (!doc) return;
    wrap._weathcfgDocClick = function (ev) {
      var t = ev && ev.target;
      if (t && typeof wrap.contains === 'function' && wrap.contains(t)) return;
      close(false);
    };
    wrap._weathcfgDocKey = function (ev) {
      if (ev && ev.key === 'Escape') { close(true); }
    };
    doc.addEventListener('click', wrap._weathcfgDocClick, true);
    doc.addEventListener('keydown', wrap._weathcfgDocKey);
  }

  btn.addEventListener('click', function (ev) {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (pop.hidden) open(); else close(false);
  });

  var opts = wrap.querySelectorAll('[data-weathcfg-scenario]');
  opts.forEach(function (opt) {
    if (!opt || typeof opt.getAttribute !== 'function') return;
    opt.addEventListener('click', function () {
      var key = opt.getAttribute('data-weathcfg-scenario');
      if (!_weathcfgWriteScenario(key)) return;
      var catalog = _weathcfgScenarioCatalog();
      var pick = catalog[0];
      for (var i = 0; i < catalog.length; i++) if (catalog[i].key === key) pick = catalog[i];
      opts.forEach(function (other) {
        var on = other === opt;
        if (other.classList) other.classList.toggle('is-active', on);
        other.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      var cur = wrap.querySelector('[data-weathcfg-scenario-current]');
      if (cur) cur.textContent = _weathcfgT('panel.weather.mock.scenario.' + pick.key, pick.label);
      close(true);
      _weathcfgFlashSave(slotEl, _weathcfgT('panel.weather.mock.changed', 'Mock scenario updated'));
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
    +     (_weathcfgIsDevUser() && currentSource === 'mock' ? _weathcfgScenarioHtml() : '')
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
  _weathcfgWireScenario(slotEl);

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
  getContent: weatherConfigPanelMount,
  // The mock scenario the developer source rehearses. It is persisted under
  // `td_weather_mock_scenario` — the key WeatherDemoState reads FIRST — so the
  // choice reaches every weather surface, not only this panel. Kept on the
  // panel's own object rather than as a new `window.*` global (AGENTS §4.6).
  getMockScenario: _weathcfgScenarioKey,
  setMockScenario: function (key) { return _weathcfgWriteScenario(key); }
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
