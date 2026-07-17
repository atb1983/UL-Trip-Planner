/**
 * HistoryPanel — P5.4 PR-N — inspector-slot adapter for Trip History.
 * ===================================================================
 *
 * Thin wrapper that navigates to the 'trip-logs' step via the SMC
 * mapping system. The trip logs container is populated by the legacy
 * navigation pipeline (globalChangeStep → ModalsController SMC).
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var HISTORY_PANEL_ID = 'history';

function historyPanelMount(slotEl, props) {
  if (slotEl) {
    slotEl.innerHTML = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">📜</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Trip History</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Past trips and archived logs.</div>'
      + '</div>';
  }
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep('trip-logs'); } catch (_) { /* best-effort */ }
  }
}

function historyPanelUnmount() {
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep(0); } catch (_) { /* best-effort */ }
  }
}

function historyPanelRefresh(slotEl, props) {
  historyPanelMount(slotEl, props);
}

var HistoryPanel = {
  mount: historyPanelMount,
  unmount: historyPanelUnmount,
  refresh: historyPanelRefresh
};

if (typeof window !== 'undefined') {
  window.HistoryPanel = HistoryPanel;
}
