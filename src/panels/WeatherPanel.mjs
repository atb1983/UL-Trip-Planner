/**
 * WeatherPanel — P5.6 PR-N — inspector-slot adapter for ConditionsFullWidget.
 * =========================================================================
 * Thin wrapper around ConditionsFullWidget's mount/unmount so it can be
 * registered with globalRightInspector.registerPanel('weather', ...).
 * The weather detail view renders the ConditionsFull widget which shows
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
    if (typeof window.mountConditionsFull === 'function') {
      window.mountConditionsFull(slotEl, props);
    } else {
      slotEl.innerHTML = '<div style="padding:20px;color:var(--text-secondary,#94a3b8);font-size:13px;">Current conditions loading…</div>';
    }
  }

  function unmount(slotEl) {
    if (typeof window.unmountConditionsFull === 'function') {
      window.unmountConditionsFull(slotEl);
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
