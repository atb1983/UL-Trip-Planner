/**
 * gearImporter.js — P7.2 PR-N — extracted from Component_AllGearManager.html
 * ========================================================================
 *
 * Owns the gear import flow: CSV file handling, import dialog, batch
 * upload, and default-gear seeding. Extracted from AllGearManager.html
 * as part of P7.2 (god-file decomposition target: < 2,000 LOC).
 *
 * Conventions:
 *   - Attaches to window (GAS include-pipeline, no import/export)
 *   - Idempotent guards
 *   - Dependencies: GearDataImporter (globalParseCSV, parseCSVTo2DArray)
 */

(function () {
  'use strict';

  // ── File selection trigger ──────────────────────────────────────────

  if (typeof window.globalClickSelectFile !== 'function') {
    window.globalClickSelectFile = function () {
      var openFn = window.globalOpenOnboardingImportDialog ||
        (window.parent && window.parent.globalOpenOnboardingImportDialog) ||
        (window.top && window.top.globalOpenOnboardingImportDialog);
      if (typeof openFn === 'function') {
        openFn({
          expectedType: 'gear',
          onComplete: function () {
            if (typeof window.loadAllGearManager === 'function') {
              window.loadAllGearManager();
            } else {
              location.reload();
            }
          }
        });
      } else {
        var doc = (typeof window.globalGetActiveDocument === 'function')
          ? window.globalGetActiveDocument()
          : document;
        var fileInput = doc.getElementById('settings-pw-file');
        if (fileInput) fileInput.click();
      }
    };
  }

  // ── Default gear import ─────────────────────────────────────────────

  if (typeof window.globalImportDefaultGear !== 'function') {
    window.globalImportDefaultGear = async function () {
      try {
        if (typeof globalShowToast === 'function') globalShowToast('Fetching sample gear library...', 'info');
        var res = await fetch('/fixtures/atb1983%27s%20Pack.csv');
        if (!res.ok) throw new Error('Failed to fetch sample gear CSV file.');
        var masterCsvText = await res.text();

        var masterData = window.GearDataImporter.parseCSV(masterCsvText);
        var master2D = window.GearDataImporter.parseCSVTo2DArray(masterCsvText);

        if (typeof globalShowToast === 'function') globalShowToast('Importing gear items to server...', 'info');
        await window.API.rpc('seedCategoryServer', 'Master Gear', master2D);

        if (typeof globalShowToast === 'function') globalShowToast('Caching gear items locally...', 'info');
        await window.GearDataImporter.cacheData('Master Gear', masterData);

        if (typeof globalShowToast === 'function') globalShowToast('Gear library successfully imported!', 'success');

        if (typeof window.loadAllGearManager === 'function') {
          window.loadAllGearManager();
        } else if (window.parent && typeof window.parent.loadAllGearManager === 'function') {
          window.parent.loadAllGearManager();
        } else if (typeof window.invalidateAllGearCache === 'function') {
          window.invalidateAllGearCache();
        }
      } catch (err) {
        console.error(err);
        if (typeof globalShowToast === 'function') globalShowToast('Failed to import default gear: ' + (err && err.message), 'error');
      }
    };
  }

  // ── Import dialog close ─────────────────────────────────────────────

  if (typeof window.globalCloseImportDialog !== 'function') {
    window.globalCloseImportDialog = function () {
      var topDoc = (window.parent && window.parent.document) || document;
      var overlay = topDoc.getElementById('gear-import-modal-overlay');
      if (overlay) {
        overlay.style.opacity = '0';
        setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 300);
      }
    };
  }

  if (typeof window.globalCloseImportDialogAndReload !== 'function') {
    window.globalCloseImportDialogAndReload = function () {
      window.globalCloseImportDialog();
      if (typeof window.invalidateAllGearCache === 'function') window.invalidateAllGearCache();
      if (typeof window.loadAllGearManager === 'function') window.loadAllGearManager();
    };
  }

  // ── Cache invalidation ──────────────────────────────────────────────

  if (typeof window.invalidateAllGearCache !== 'function') {
    // NOTE: the closure variable `cachedAllGearHtml` lives in
    // AllGearManager.html's script scope. This function cannot reset it
    // from here; AllGearManager.html's own definition handles that.
    window.invalidateAllGearCache = function () {
      // AllGearManager.html overrides this with its own closure-aware
      // version. This stub exists so other callers don't throw.
    };
  }

})();
