/**
 * WeatherPanel — P5.6 PR-N — inspector-slot adapter for WeatherFullWidget.
 * =========================================================================
 * Thin wrapper around WeatherFullWidget's mount/unmount so it can be
 * registered with globalRightInspector.registerPanel('weather', ...).
 * The weather detail view renders the same content as the Active Trip
 * View's weather inspector pane — live forecast, 4-day outlook, wind,
 * rain, UV, and warnings.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function mount(slotEl, props) {
    if (!slotEl) return;
    if (typeof window.mountWeatherFull === 'function') {
      window.mountWeatherFull(slotEl, props);
    } else {
      slotEl.innerHTML = '<div style="padding:20px;color:var(--text-secondary,#94a3b8);font-size:13px;">Weather detail loading…</div>';
    }
  }

  function unmount(slotEl) {
    if (typeof window.unmountWeatherFull === 'function') {
      window.unmountWeatherFull(slotEl);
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
