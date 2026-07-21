/**
 * gearLogicActions.mjs — Shared gear logic UI actions (selection, settings, overlay).
 *
 * Extracted from:
 *   - src/components/GearLogicManagerComponent.mjs (lines 2644–2783)
 *   - src/components/logicTuner/logicTuner.html (scattered locations)
 *
 * These 5 functions were duplicated identically or near-identically between
 * both god files.  The bulk-delete, bulk-copy, and rule-row operations were
 * intentionally LEFT in the source files because their implementations differ
 * between the main-page context (GearLogicManagerComponent.mjs, which uses
 * local glmRpc/glmTriggerRefresh helpers) and the iframe context
 * (logicTuner.html, which uses direct window.API.rpc + loadGearLogicManager).
 *
 * Included in:
 *   - src/components/GearLogicManagerComponent.mjs
 *   - src/components/logicTuner/logicTuner.html  (fragment build)
 *
 * stripEsmKeywords strips `export` at build time; the bridge at the bottom
 * sets each function on `window` for onclick-handler access.
 */

// ═══════════════════════════════════════════════════════════════════════════
// 1. glmHideLoadingOverlay — remove the loading overlay from the DOM
// ═══════════════════════════════════════════════════════════════════════════
export function glmHideLoadingOverlay() {
  const ov = document.getElementById('glm-op-overlay');
  if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. globalToggleSelectAllRows — select/deselect all checkboxes in a section
//    (iframe-aware: resolves doc from #modal-body iframe when present)
// ═══════════════════════════════════════════════════════════════════════════
export function globalToggleSelectAllRows(section, checked) {
  let doc = document;
  const iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }
  const checkboxes = doc.querySelectorAll('input.glm-row-checkbox[data-section="' + section + '"]');
  checkboxes.forEach(function (cb) {
    const row = cb.closest('tr');
    if (row && !row.classList.contains('row-locked') && row.style.display !== 'none') {
      cb.checked = checked;
    }
  });
  window.globalUpdateSelectAllState();
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. globalUpdateSelectAllState — update bulk bar and select-all checkboxes
//    (iframe-aware + active-tab detection + per-table select-all sync)
// ═══════════════════════════════════════════════════════════════════════════
export function globalUpdateSelectAllState() {
  let doc = document;
  const iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }

  const activeTabBtn = doc.querySelector('.glm-tab-btn.active');
  const activeSection = activeTabBtn ? activeTabBtn.getAttribute('data-tab') : 'clothing';

  const checkboxes = Array.from(doc.querySelectorAll('input.glm-row-checkbox[data-section="' + activeSection + '"]'));
  const totalCount = checkboxes.filter(function (cb) {
    const row = cb.closest('tr');
    return row && !row.classList.contains('row-locked') && row.style.display !== 'none';
  }).length;

  const checkedCount = checkboxes.filter(function (cb) {
    return cb.checked && cb.closest('tr').style.display !== 'none';
  }).length;

  // Update select-all checkboxes for each group/table
  const selectAllCbs = doc.querySelectorAll('input.glm-select-all-checkbox');
  selectAllCbs.forEach(function (headerCb) {
    const table = headerCb.closest('table');
    if (table) {
      const rowCbs = Array.from(table.querySelectorAll('input.glm-row-checkbox'));
      const total = rowCbs.filter(function (cb) {
        const row = cb.closest('tr');
        return row && !row.classList.contains('row-locked') && row.style.display !== 'none';
      }).length;
      const checked = rowCbs.filter(function (cb) {
        return cb.checked && cb.closest('tr').style.display !== 'none';
      }).length;
      headerCb.checked = total > 0 && checked === total;
    }
  });

  // Toggle visibility of bulk action bar via reusable component.
  // Resolve across frames (#bulk-bar-show) because src/components/BulkActionsBar.html
  // loads in the parent/top window, not the row iframe.
  var barApi = (typeof FloatingBulkActionsBar !== 'undefined' && FloatingBulkActionsBar)
             || (window.parent && typeof window.parent.FloatingBulkActionsBar === 'function' && window.parent.FloatingBulkActionsBar)
             || (window.top && typeof window.top.FloatingBulkActionsBar === 'function' && window.top.FloatingBulkActionsBar);
  if (barApi) {
    if (checkedCount > 0) {
      barApi.show(checkedCount, 'glm-bulk-actions-bar');
      // Hide preview button when multiple rows selected
      var barEl = ((window.parent && window.parent.document) || document).getElementById('glm-bulk-actions-bar');
      if (barEl) {
        var previewBtn = barEl.querySelector('.bulk-preview');
        if (previewBtn) {
          previewBtn.style.display = checkedCount > 1 ? 'none' : '';
        }
      }
    } else {
      barApi.hide('glm-bulk-actions-bar');
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. globalClearBulkSelection — deselect all checkboxes and hide bulk bar
//    (iframe-aware: resolves doc from #modal-body iframe when present)
// ═══════════════════════════════════════════════════════════════════════════
export function globalClearBulkSelection() {
  let doc = document;
  const iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }
  const checkboxes = doc.querySelectorAll('input.glm-row-checkbox, input.glm-select-all-checkbox');
  checkboxes.forEach(function (cb) { cb.checked = false; });
  if (typeof FloatingBulkActionsBar !== 'undefined') {
    FloatingBulkActionsBar.hide('glm-bulk-actions-bar');
  }
  window.globalUpdateSelectAllState();
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. globalToggleLogicTunerSettingsPanel — toggle settings column visibility
//    (iframe-aware: resolves panel + toggle button across parent/iframe)
// ═══════════════════════════════════════════════════════════════════════════
export function globalToggleLogicTunerSettingsPanel() {
  let doc = document;
  const iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }
  let panel = doc.getElementById('glm-settings-column');
  if (!panel && window.parent && window.parent.document) {
    const parentIframe = window.parent.document.querySelector('#modal-body iframe');
    if (parentIframe && parentIframe.contentDocument) {
      panel = parentIframe.contentDocument.getElementById('glm-settings-column');
    }
  }
  if (panel) {
    const isHidden = panel.classList.toggle('glm-settings-hidden');
    Storage?.glm?.setSettingsPanelOpen?.(isHidden ? 'false' : 'true');
    // The toggle button can be rendered in the iframe OR in the parent doc
    // (openLogicTunerModal injects into the parent). Mirror the panel's lookup.
    var settingsBtn = doc.querySelector('.glm-settings-toggle-btn');
    if (!settingsBtn && window.parent && window.parent.document) {
      var parentIframe2 = window.parent.document.querySelector('#modal-body iframe');
      if (parentIframe2 && parentIframe2.contentDocument) {
        settingsBtn = parentIframe2.contentDocument.querySelector('.glm-settings-toggle-btn');
      }
    }
    if (settingsBtn) {
      settingsBtn.classList.toggle('active', !isHidden);
      settingsBtn.setAttribute('aria-pressed', String(!isHidden));
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Bridge: set on window for onclick handlers + || guard for re-execution
// ═══════════════════════════════════════════════════════════════════════════
if (typeof window !== 'undefined') {
  window.glmHideLoadingOverlay = window.glmHideLoadingOverlay || glmHideLoadingOverlay;
  window.globalToggleSelectAllRows = window.globalToggleSelectAllRows || globalToggleSelectAllRows;
  window.globalUpdateSelectAllState = window.globalUpdateSelectAllState || globalUpdateSelectAllState;
  window.globalClearBulkSelection = window.globalClearBulkSelection || globalClearBulkSelection;
  window.globalToggleLogicTunerSettingsPanel = window.globalToggleLogicTunerSettingsPanel || globalToggleLogicTunerSettingsPanel;
}
