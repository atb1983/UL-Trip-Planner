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
    // THE LIVE IMPLEMENTATION of this global — this classic include runs first
    // (src/views/index-shell.html:652) and its `if` guard means whoever claims
    // the name first OWNS it. So this copy, not the one in the un-built
    // gearClosetData.mjs, is what the ImportDialog's "Load Default recommended
    // Data" actually calls, and it has to keep the whole contract:
    //
    //   options { clearFirst?: boolean, onProgress?: fn(percent, msg) }
    //   returns the number of items imported — the results sentence
    //     ("ready with <b>N</b> starter gear items") and `window._successCount`
    //     READ that return value. It used to fall off the end and resolve to
    //     `undefined`, which the caller coerced to 0, so a successful import of
    //     the whole starter closet reported "0 starter gear items" beside a
    //     breakdown of chips that correctly counted 84. A global that computes
    //     a count and cannot report it is not a smaller bug than one that
    //     computes it wrong.
    window.globalImportDefaultGear = async function (options) {
      options = options || {};
      var onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
      var _t = function (k, fb) {
        try {
          if (typeof window !== 'undefined' && typeof window.globalT === 'function') return window.globalT(k, fb) || fb || k;
        } catch (_) {}
        return fb || k;
      };
      var _tf = function (k, fb, vars) {
        var s = _t(k, fb);
        if (vars) { for (var vk in vars) { if (Object.prototype.hasOwnProperty.call(vars, vk)) s = String(s).split('{' + vk + '}').join(String(vars[vk])); } }
        return s;
      };
      var report = function (percent, msg, meta) {
        // meta: toast type ('info'/'success'/'warning'/'error') when no progress
        // callback, or an item name for the dialog's per-item feed.
        var toastTypes = { info: 1, success: 1, warning: 1, error: 1 };
        var isToast = meta && toastTypes[meta];
        if (onProgress) onProgress(percent, msg, isToast ? undefined : meta);
        else if (typeof globalShowToast === 'function') globalShowToast(msg, isToast ? meta : 'info');
      };
      var yieldToPaint = function () {
        return new Promise(function (r) {
          if (typeof setTimeout === 'function') setTimeout(r, 0);
          else r();
        });
      };
      try {
        // USER REQUEST (2026-08): sample gear is GENERATED from the canonical
        // GearKit catalog (defined in src/onboarding/Onboarding_Welcome.html)
        // — the old /fixtures/atb1983's Pack.csv fetch is gone.
        report(2, _t('panel.gearCloset.defaultsGenerating', 'Generating starter gear…'), 'info');
        var safeMasterData = (typeof window.globalGenerateSampleGear === 'function')
          ? window.globalGenerateSampleGear()
          : [];
        var seedRows = (typeof window.globalGenerateSampleGearRows === 'function')
          ? window.globalGenerateSampleGearRows()
          : null;
        if (!safeMasterData || !safeMasterData.length || !seedRows || !seedRows.length) {
          throw new Error('Sample gear generator is unavailable. Reload and try again.');
        }

        // Per-item feed so the user sees activity (not a frozen bar). Small
        // chunks + yield keep the UI painting without adding real delay.
        var totalItems = safeMasterData.length;
        var chunk = 8;
        for (var i = 0; i < totalItems; i += chunk) {
          var end = Math.min(i + chunk, totalItems);
          var name = '';
          var it = safeMasterData[end - 1];
          if (it) name = it.name || it.item || it.displayName || '';
          var pct = 5 + Math.round((end / totalItems) * 40); // 5% → 45%
          report(pct, _tf('panel.gearCloset.defaultsAdding', 'Adding gear ({n}/{total})…', { n: end, total: totalItems }), name);
          await yieldToPaint();
        }

        // LOCAL FIRST (user report: "I'm not able to load defaults (gear
        // closet)", with a bare `NetworkError` in the console). The starter
        // closet is GENERATED on this device — the server mirror is a copy, not
        // the source — so a failed RPC must not throw away an import that
        // already has every row it needs. Cache first, then try the server, and
        // say plainly when the cloud copy is pending. Only an unavailable
        // generator is a real failure.
        report(50, _t('panel.gearCloset.defaultsSavingDevice', 'Saving gear on this device…'), 'info');
        await window.GearDataImporter.cacheData('Master Gear', safeMasterData);
        // …and into the closet every reader actually resolves through, via its
        // ONE owner. Seeding only the server + IndexedDB left `td_gear_closet`
        // empty, so each gear widget/panel that mounted afterwards read
        // `getGearLibraryFull` from the server again (a raw, uncached request
        // apiece) — the same amplification the welcome importer documents.
        try {
          if (window.gearClosetStore && typeof window.gearClosetStore.write === 'function') {
            window.gearClosetStore.write(safeMasterData);
          }
        } catch (_) { /* no store on this host — the seed below still lands */ }
        // An import WRITES these names back on purpose, so it is the statement
        // that they are not deleted: release any tombstone still owed for one
        // of them. Without this a user who deleted the closet and then loaded
        // the defaults would be shown an empty closet for the tombstone's
        // 7-day TTL — the paint filter (and every count) drops owed names.
        try {
          var nk = window.GearNameKey;
          var closetStore = window.gearClosetStore;
          if (nk && typeof nk.normGearName === 'function'
              && closetStore && typeof closetStore.clearTombstones === 'function') {
            var importedKeys = safeMasterData.map(function (it) {
              return nk.normGearName((it && (it.name || it.item || it.displayName)) || '');
            }).filter(Boolean);
            if (importedKeys.length) closetStore.clearTombstones(importedKeys);
          }
        } catch (_) { /* bookkeeping must never fail the import */ }

        var seedErr = null;
        report(60, _tf('panel.gearCloset.defaultsSyncing', 'Syncing {n} items to your workspace…', { n: totalItems }), 'info');
        try {
          if (window.API && typeof window.API.rpc === 'function') {
            await window.API.rpc('seedCategoryServer', 'Master Gear', seedRows);
          }
        } catch (e) {
          // Kept, not swallowed: the closet below still shows these rows, and
          // the toast states the half that did not happen.
          seedErr = e;
          console.warn('[gear] default-gear seed failed:', (e && e.message) || e);
          if (typeof globalShowToast === 'function') {
            globalShowToast(_t('panel.gearCloset.defaultsSyncPending', 'Gear saved on this device — the cloud copy will sync when you’re back online.'), 'warning');
          }
        }

        // The library changed: invalidate the declared offline copy so no
        // reader can be served the pre-import answer from `AppCache`.
        try {
          if (window.AppCache && typeof window.AppCache.invalidateMethod === 'function') {
            window.AppCache.invalidateMethod('getGearLibraryFull');
          }
        } catch (_) { /* the cache must never break the import */ }

        report(96, _t('panel.gearCloset.defaultsFinishing', 'Finishing up…'));
        // The full closet repaint is BEHIND the dialog and used to be awaited
        // here, before the caller could paint 100%: that second reload is what
        // parked the progress bar in the high nineties for seconds after the
        // import itself had finished. The rows are already durable on device
        // and seeded on the server by this point, so schedule the repaint and
        // let the caller report completion now (user report 2026-11).
        var _refreshTheCloset = function () {
          try {
            if (typeof window.loadAllGearManager === 'function') {
              window.loadAllGearManager();
            } else if (window.parent && typeof window.parent.loadAllGearManager === 'function') {
              window.parent.loadAllGearManager();
            } else if (typeof window.invalidateAllGearCache === 'function') {
              window.invalidateAllGearCache();
            }
          } catch (_) { /* the caller repaints on completion too */ }
        };
        if (typeof setTimeout === 'function') setTimeout(_refreshTheCloset, 0);
        else _refreshTheCloset();

        report(100, _t('panel.gearCloset.defaultsSuccess', 'Gear Closet successfully imported!'), 'success');
        return safeMasterData.length;
      } catch (err) {
        console.error(err);
        if (typeof globalShowToast === 'function') globalShowToast(_tf('panel.gearCloset.defaultsFailed', 'Failed to import default gear: {msg}', { msg: (err && err.message) || '' }), 'error');
        // Rethrow so the caller's own failure path runs. Swallowing it left the
        // dialog painting a SUCCESS results view ("Import Completed", "0 items")
        // for an import that never happened — the failure was reported by a
        // toast that a second error could immediately scroll away.
        throw err;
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
