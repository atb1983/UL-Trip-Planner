/**
 * CelestialOutlookPanel — P5.3 PR-N — inspector-slot adapter for Celestial Outlook.
 * ==================================================================================
 *
 * Thin wrapper that navigates to the celestial events step via
 * window.globalChangeStep('astro-events') and opens the AstroEventsDialog.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var CELESTIAL_PANEL_ID = 'celestial';

function celestialPanelMount(slotEl, props) {
  // Write a status card to the inspector slot.
  if (slotEl) {
    slotEl.innerHTML = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">🌌</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Celestial Outlook</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Astronomical events and sky conditions.</div>'
      + '</div>';
  }
  if (typeof window !== 'undefined') {
    if (typeof window.globalChangeStep === 'function') {
      try { window.globalChangeStep('astro-events'); } catch (_) { /* best-effort */ }
    }
  }
}

function celestialPanelUnmount() {
  if (typeof window !== 'undefined' && typeof window.globalChangeStep === 'function') {
    try { window.globalChangeStep(0); } catch (_) { /* best-effort */ }
  }
}

function celestialPanelRefresh(slotEl, props) {
  celestialPanelMount(slotEl, props);
}

var CelestialOutlookPanel = {
  mount: celestialPanelMount,
  unmount: celestialPanelUnmount,
  refresh: celestialPanelRefresh
};

if (typeof window !== 'undefined') {
  window.CelestialOutlookPanel = CelestialOutlookPanel;
}
