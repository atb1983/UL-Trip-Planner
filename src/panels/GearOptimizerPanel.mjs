/**
 * GearOptimizerPanel — P5.4 PR-N — inspector-slot adapter for Gear Optimizer.
 * ============================================================================
 *
 * Thin wrapper that navigates to the 'gear-optimizer' step via the SMC
 * mapping system. The gear optimizer container is populated by the legacy
 * navigation pipeline (globalChangeStep → ModalsController SMC).
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var GEAR_OPTIMIZER_PANEL_ID = 'gear-optimizer';

function gearOptimizerPanelMount(slotEl, props) {
  if (slotEl) {
    slotEl.innerHTML = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">⚖️</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Gear Optimizer</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Pack weight analysis and optimisation.</div>'
      + '</div>';
  }
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep('gear-optimizer'); } catch (_) { /* best-effort */ }
  }
}

function gearOptimizerPanelUnmount() {
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep(0); } catch (_) { /* best-effort */ }
  }
}

function gearOptimizerPanelRefresh(slotEl, props) {
  gearOptimizerPanelMount(slotEl, props);
}

var GearOptimizerPanel = {
  mount: gearOptimizerPanelMount,
  unmount: gearOptimizerPanelUnmount,
  refresh: gearOptimizerPanelRefresh
};

if (typeof window !== 'undefined') {
  window.GearOptimizerPanel = GearOptimizerPanel;
}
