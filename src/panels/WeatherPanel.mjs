/**
 * WeatherPanel — P5.6 PR-N — inspector-slot adapter for TodayWeatherFullWidget.
 * =========================================================================
 * Thin wrapper around TodayWeatherFullWidget's mount/unmount so it can be
 * registered with globalRightInspector.registerPanel('weather', ...).
 * The weather detail view renders the TodayWeatherFull widget which shows
 * current conditions (hero temp, humidity, wind, UV, visibility, pressure,
 * sunset, hourly forecast, and weather alerts) — this is the wired
 * conditions panel, not the WeatherFullWidget.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function mount(slotEl, props) {
    if (!slotEl) return;
    if (typeof window.mountTodayWeatherFull === 'function') {
      window.mountTodayWeatherFull(slotEl, props);
    } else {
      slotEl.innerHTML = '<div style="padding:20px;color:var(--text-secondary,#94a3b8);font-size:13px;">Current conditions loading…</div>';
    }
  }

  function unmount(slotEl) {
    if (typeof window.unmountTodayWeatherFull === 'function') {
      window.unmountTodayWeatherFull(slotEl);
    } else if (slotEl) {
      slotEl.innerHTML = '';
    }
  }

  function refresh(slotEl, props) {
    unmount(slotEl);
    mount(slotEl, props);
  }

  var WeatherPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh
  };

  if (typeof window !== 'undefined') {
    window.WeatherPanel = WeatherPanel;
  }
})();
