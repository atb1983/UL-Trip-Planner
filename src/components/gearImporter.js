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

  // Built-in sample CSVs contain a few embedded base64 image data URIs.
  // They are useful locally but too large for the bounded RPC cell contract
  // and would unnecessarily bloat the user's server-side gear records. Only
  // oversized image data URIs are removed; ordinary long text remains intact
  // and user-uploaded CSVs still go through the strict RPC validation path.
  function _prepareDefaultGearCell(cell) {
    if (typeof cell !== 'string' || cell.length <= 5000) return cell;
    return /^data:image\/[a-z0-9.+-]+(?:;[^;,\s=]+(?:=[^;,]*)?)*;base64,/i.test(cell.trim()) ? '' : cell;
  }

  function prepareDefaultGearRows(rows) {
    if (!Array.isArray(rows)) return rows;
    return rows.map(function (row) {
      if (Array.isArray(row)) return row.map(_prepareDefaultGearCell);
      if (row && typeof row === 'object') {
        var copy = {};
        Object.keys(row).forEach(function (key) {
          copy[key] = _prepareDefaultGearCell(row[key]);
        });
        return copy;
      }
      return row;
    });
  }
  window.globalPrepareDefaultGearRows = window.globalPrepareDefaultGearRows || prepareDefaultGearRows;

  if (typeof window.globalImportDefaultGear !== 'function') {
    window.globalImportDefaultGear = async function () {
      try {
        // USER REQUEST (2026-08): sample gear is GENERATED from the canonical
        // GearKit catalog (defined in src/onboarding/Onboarding_Welcome.html)
        // — the old /fixtures/atb1983's Pack.csv fetch is gone.
        if (typeof globalShowToast === 'function') globalShowToast('Generating sample Gear Closet...', 'info');
        var safeMasterData = (typeof window.globalGenerateSampleGear === 'function')
          ? window.globalGenerateSampleGear()
          : [];
        var seedRows = (typeof window.globalGenerateSampleGearRows === 'function')
          ? window.globalGenerateSampleGearRows()
          : null;
        if (!safeMasterData || !safeMasterData.length || !seedRows || !seedRows.length) {
          throw new Error('Sample gear generator is unavailable. Reload and try again.');
        }

        if (typeof globalShowToast === 'function') globalShowToast('Importing gear items to server...', 'info');
        await window.API.rpc('seedCategoryServer', 'Master Gear', seedRows);

        if (typeof globalShowToast === 'function') globalShowToast('Caching gear items locally...', 'info');
        await window.GearDataImporter.cacheData('Master Gear', safeMasterData);

        if (typeof globalShowToast === 'function') globalShowToast('Gear Closet successfully imported!', 'success');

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
