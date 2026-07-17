/**
 * WidgetPanel — P5.4 PR-N — inspector-slot adapter for Widget Gallery.
 * =====================================================================
 *
 * Thin wrapper that calls window.globalOpenWidgetsPanelInline() (defined in
 * src/components/WidgetsPanel.html). The function navigates to the 'widgets'
 * step and injects the panel body into #widgets-inline-container.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var WIDGET_PANEL_ID = 'widgets';

function widgetPanelMount(slotEl, props) {
  if (slotEl) {
    slotEl.innerHTML = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">🧩</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Widget Gallery</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Dashboard widgets and customisation.</div>'
      + '</div>';
  }
  if (typeof window !== 'undefined' && typeof window.globalOpenWidgetsPanelInline === 'function') {
    try { window.globalOpenWidgetsPanelInline(); } catch (_) { /* best-effort */ }
  }
}

function widgetPanelUnmount() {
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep(0); } catch (_) { /* best-effort */ }
  }
}

function widgetPanelRefresh(slotEl, props) {
  widgetPanelMount(slotEl, props);
}

var WidgetPanel = {
  mount: widgetPanelMount,
  unmount: widgetPanelUnmount,
  refresh: widgetPanelRefresh
};

if (typeof window !== 'undefined') {
  window.WidgetPanel = WidgetPanel;
}
