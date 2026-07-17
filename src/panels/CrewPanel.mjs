/**
 * CrewPanel — P5.3 PR-N — inspector-slot adapter for Crew editor.
 * ================================================================
 *
 * Thin wrapper that calls the existing window.globalOpenCrewQuickEditor()
 * function (defined in src/components/CrewQuickEditor.html). The function
 * opens a floating crew editor panel with member management.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var CREW_PANEL_ID = 'crew';

function crewPanelMount(slotEl, props) {
  // Write a status card to the inspector slot.
  if (slotEl) {
    slotEl.innerHTML = '<div style="padding:20px;text-align:center;">'
      + '<div style="font-size:28px;margin-bottom:8px;">👥</div>'
      + '<div style="font-size:13px;font-weight:700;color:#fff;margin-bottom:4px;">Crew</div>'
      + '<div style="font-size:11px;color:#94a3b8;">Crew editor panel opened.</div>'
      + '</div>';
  }
  if (typeof window !== 'undefined' && typeof window.globalOpenCrewQuickEditor === 'function') {
    try { window.globalOpenCrewQuickEditor(); } catch (_) { /* best-effort */ }
  }
}

function crewPanelUnmount() {
  // No-op — the crew editor is a floating panel that self-closes.
}

function crewPanelRefresh(slotEl, props) {
  crewPanelMount(slotEl, props);
}

var CrewPanel = {
  mount: crewPanelMount,
  unmount: crewPanelUnmount,
  refresh: crewPanelRefresh
};

if (typeof window !== 'undefined') {
  window.CrewPanel = CrewPanel;
}
