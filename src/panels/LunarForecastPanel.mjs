/**
 * LunarForecastPanel — P5.4 PR-N — inspector-slot adapter for Lunar Forecast.
 * ============================================================================
 *
 * Thin wrapper that calls window.globalOpenLunarForecastInline() (defined in
 * src/controllers/ModalsController.html). The function navigates to the
 * 'lunar-phase' step and injects the panel body into #lunar-phase-inline-container.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var LUNAR_FORECAST_PANEL_ID = 'lunar';

function lunarForecastPanelMount(slotEl, props) {
  if (slotEl) {
    slotEl.innerHTML = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">🌙</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Lunar Forecast</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Moon phases and lunar events.</div>'
      + '</div>';
  }
  if (typeof window !== 'undefined' && typeof window.globalOpenLunarForecastInline === 'function') {
    try { window.globalOpenLunarForecastInline(); } catch (_) { /* best-effort */ }
  }
}

function lunarForecastPanelUnmount() {
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep(0); } catch (_) { /* best-effort */ }
  }
}

function lunarForecastPanelRefresh(slotEl, props) {
  lunarForecastPanelMount(slotEl, props);
}

var LunarForecastPanel = {
  mount: lunarForecastPanelMount,
  unmount: lunarForecastPanelUnmount,
  refresh: lunarForecastPanelRefresh
};

if (typeof window !== 'undefined') {
  window.LunarForecastPanel = LunarForecastPanel;
}
