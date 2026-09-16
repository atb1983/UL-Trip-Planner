/**
 * WeatherConfigPanel — inspector-slot config for the Detailed Forecast (
 * weather) extension.
 * =================================================================================
 *
 * Lets the user control how fresh weather data must be before the app hits
 * the provider again. The value is written to a localStorage contract
 * (`td_weather_cache_ttl`) that WeatherService reads as its cache lifetime,
 * falling back to APP_CONSTANTS.WEATHER.CACHE_TTL (6 hours) when unset.
 *
 * Mirrors the InspirationConfigPanel / ActivitiesConfigPanel pattern
 * (self-contained, GAS include-pipeline safe — NO `import` statements).
 */

var WEATHER_CONFIG_PANEL_ID = 'weather-config';
var WEATHER_CACHE_TTL_KEY = 'td_weather_cache_ttl';
var WEATHCFG_DEFAULT_TTL = 21600; // 6 hours — matches APP_CONSTANTS.WEATHER.CACHE_TTL

var _weathcfgT = typeof window !== 'undefined' && typeof window.globalT === 'function'
  ? function (k, fb) { return window.globalT(k) || fb || k; }
  : function (k, fb) { return fb || k; };

// Refresh intervals offered in the picker (label, seconds). Default is the
// app's current 6h value; the rest give "a few more options" around it.
var _WEATHCFG_OPTIONS = [
  { label: '30 minutes', ttl: 1800 },
  { label: '1 hour', ttl: 3600 },
  { label: '3 hours', ttl: 10800 },
  { label: '6 hours (default)', ttl: 21600 },
  { label: '12 hours', ttl: 43200 },
  { label: '24 hours', ttl: 86400 }
];

function _weathcfgReadTtl() {
  try {
    var raw = localStorage.getItem(WEATHER_CACHE_TTL_KEY);
    if (raw) { var n = parseInt(raw, 10); if (n > 0) return n; }
  } catch (_) {}
  return WEATHCFG_DEFAULT_TTL;
}

function weatherConfigPanelMount(slotEl) {
  if (!slotEl) return;
  var current = _weathcfgReadTtl();
  var currentLabel = (_WEATHCFG_OPTIONS.find(function (o) { return o.ttl === current; }) || {}).label || (current + ' seconds');

  var optionsHtml = _WEATHCFG_OPTIONS.map(function (o) {
    var checked = o.ttl === current ? ' checked' : '';
    return '<label class="weathcfg-option">'
      + '<input type="radio" name="weathcfg-ttl" value="' + o.ttl + '"' + checked + '>'
      + '<span class="weathcfg-option-pill">' + o.label + '</span>'
      + '</label>';
  }).join('');

  slotEl.innerHTML = ''
    + '<div class="weathcfg">'
    +   '<div class="cfg-save-badge" data-weathcfg-save hidden></div>'
    +   '<div class="weathcfg-head">'
    +     '<span class="weathcfg-head-icon" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCloudSun || '') + '️</span>'
    +     '<div class="weathcfg-head-copy">'
    +       '<div class="weathcfg-head-kicker">Detailed Forecast</div>'
    +       '<div class="weathcfg-head-title">Weather settings</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="weathcfg-intro">Choose how often the app re-checks the weather provider. A shorter interval refreshes conditions faster but uses more of your API quota and data.</div>'
    +   '<div class="weathcfg-card">'
    +     '<div class="weathcfg-card-title">Data refresh interval</div>'
    +     '<div class="weathcfg-card-desc">Currently refresh every <strong data-weathcfg-current>' + currentLabel + '</strong>. Weather for an active trip is always fetched fresh.</div>'
    +     '<div class="weathcfg-options" role="radiogroup" aria-label="Weather refresh interval">' + optionsHtml + '</div>'
    +   '</div>'
    + '</div>';

  var flashSave = function () {
    var badge = slotEl.querySelector('[data-weathcfg-save]');
    if (!badge) return;
    if (badge._weathcfgTimer) { clearTimeout(badge._weathcfgTimer); badge._weathcfgTimer = null; }
    badge.hidden = false;
    badge.textContent = '⏳ Saving…';
    badge._weathcfgTimer = setTimeout(function () {
      badge.textContent = '✓ Saved';
      badge._weathcfgTimer = setTimeout(function () { badge.hidden = true; }, 1400);
    }, 250);
  };

  slotEl.querySelectorAll('input[name="weathcfg-ttl"]').forEach(function (input) {
    input.addEventListener('change', function () {
      var ttl = parseInt(input.value, 10);
      try { localStorage.setItem(WEATHER_CACHE_TTL_KEY, String(ttl)); } catch (_) {}
      var currentEl = slotEl.querySelector('[data-weathcfg-current]');
      var sel = (_WEATHCFG_OPTIONS.find(function (o) { return o.ttl === ttl; }) || {});
      if (currentEl) currentEl.textContent = sel.label || (ttl + ' seconds');
      // Notify the runtime so any in-flight weather surfaces re-read the TTL.
      if (typeof window !== 'undefined' && window.globalAppEventBus && typeof window.globalAppEventBus.emit === 'function') {
        window.globalAppEventBus.emit('weather:cache-ttl', { ttl: ttl });
      }
      flashSave();
    });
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
  }
})();