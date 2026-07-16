/**
 * gearLibraryStore.js — P7.1 PR-N — extracted from Component_AllGearManager.html
 * ============================================================================
 *
 * Owns the Storage.agm persistence layer for the All Gear Manager. Every
 * filter, setting, and preference that AllGearManager reads from or writes
 * to localStorage flows through the Storage?.agm?.X?.() pattern defined here.
 *
 * Also owns the Storage diagnostic (one-time console error when .agm is
 * missing) + the active-document helper used across the gear manager.
 *
 * Conventions:
 *   - Attaches to window (GAS include-pipeline, no import/export)
 *   - IIFE pattern matching sibling extractions
 *   - Idempotent: guards prevent re-definition when AllGearManager.html
 *     also defines these (the HTML file includes come after in index-shell)
 */

(function () {
  'use strict';

  // ── Storage diagnostic (one-time) ───────────────────────────────────

  if (typeof window.globalStorageDiagnostic !== 'function') {
    window.globalStorageDiagnostic = function () {
      if (window.__storageDiagnosticEmitted) return;
      window.__storageDiagnosticEmitted = true;
      var nativeStorageType = typeof Storage;
      var customAgmPresent = (typeof Storage !== 'undefined' && Storage && Storage.agm);
      if (!customAgmPresent) {
        if (typeof window.__bootLog === 'function') {
          window.__bootLog('STORAGE', 'Storage.agm is undefined — gear library preferences will silently fall back to defaults', 'error');
        }
        console.error(
          '[gearLibraryStore] ⚠️ Storage.agm is undefined (native Storage type: ' + nativeStorageType + ').\n' +
          '\n' +
          'The codebase references Storage?.agm?.X?.() as if a canonical Storage class existed. Persisted gear-library state is NOT being read or written.\n' +
          '\n' +
          'To fix: include src/utils/Storage.html (or equivalent Proxy wrapper) in index-shell.html BEFORE this file.'
        );
      }
    };
  }

  // ── Active document helper ──────────────────────────────────────────

  if (typeof window.globalGetActiveDocument !== 'function') {
    window.globalGetActiveDocument = function () {
      if (document.getElementById('all-gear-manager-root')) {
        return document;
      }
      var iframe = document.querySelector('#modal-body iframe');
      if (iframe && iframe.contentDocument) {
        return iframe.contentDocument;
      }
      return document;
    };
  }

  // ── Column visibility helpers ───────────────────────────────────────

  if (typeof window.globalToggleColumnVisibility !== 'function') {
    window.globalToggleColumnVisibility = function (colClass, show) {
      var doc = window.globalGetActiveDocument();
      var elements = doc.querySelectorAll('.' + colClass);
      for (var i = 0; i < elements.length; i++) {
        if (show) elements[i].classList.remove('hidden-column');
        else elements[i].classList.add('hidden-column');
      }
      try { localStorage.setItem('agm-col-visible-' + colClass, show ? 'true' : 'false'); } catch (_) {}
      var checkbox = doc.getElementById('checkbox-vis-' + colClass);
      if (checkbox) checkbox.checked = show;
    };
  }

  if (typeof window.globalApplySavedColumnVisibilities !== 'function') {
    window.globalApplySavedColumnVisibilities = function () {
      var cols = ['col-gear-img', 'col-gear-brand', 'col-gear-category', 'col-gear-weight', 'col-gear-desc', 'col-gear-wtype'];
      for (var i = 0; i < cols.length; i++) {
        var saved;
        try { saved = localStorage.getItem('agm-col-visible-' + cols[i]); } catch (_) { saved = null; }
        var visible = saved === null ? true : (saved === 'true');
        window.globalToggleColumnVisibility(cols[i], visible);
      }
      if (typeof window.globalApplyPackWizardVisibility === 'function') {
        window.globalApplyPackWizardVisibility();
      }
    };
  }

  if (typeof window.globalApplyPackWizardVisibility !== 'function') {
    window.globalApplyPackWizardVisibility = function () {
      var doc = window.globalGetActiveDocument();
      var tier = (typeof window.globalGetUserTier === 'function') ? window.globalGetUserTier() : 'basic';
      var userIsPro = tier === 'pro';
      var pwEnabled = userIsPro && (localStorage.getItem('plugin_packwizard') !== 'false');
      var pwGroup = doc.getElementById('gear-manager-pw-sync-group');
      if (pwGroup) pwGroup.style.display = pwEnabled ? '' : 'none';
      var pwHint = doc.getElementById('agm-empty-pw-hint');
      if (pwHint) pwHint.style.display = pwEnabled ? '' : 'none';
    };
  }

  // ─── Settings panel ─────────────────────────────────────────────────

  if (typeof window.globalToggleAllGearSettingsPanel !== 'function') {
    window.globalToggleAllGearSettingsPanel = function () {
      var doc = window.globalGetActiveDocument();
      var panel = doc.getElementById('agm-settings-column');
      var toggleBtn = doc.querySelector('button[onclick*="globalToggleAllGearSettingsPanel"]');
      if (panel) {
        var isHidden = panel.classList.toggle('agm-settings-hidden');
        try { (Storage && Storage.agm && Storage.agm.setSettingsPanelOpen) ? Storage.agm.setSettingsPanelOpen(isHidden ? 'false' : 'true') : null; } catch (_) {}
        if (toggleBtn) toggleBtn.classList.toggle('settings-closed', isHidden);
      }
    };
  }

  // ─── Font size ──────────────────────────────────────────────────────

  if (typeof window.globalAdjustGearTableFont !== 'function') {
    window.globalAdjustGearTableFont = function (change) {
      var doc = window.globalGetActiveDocument();
      var container = doc.getElementById('all-gear-manager-root');
      if (container) {
        var raw;
        try { raw = (Storage && Storage.agm && Storage.agm.getTableFontSize) ? Storage.agm.getTableFontSize() : '12'; } catch (_) { raw = '12'; }
        var currentSize = parseInt(raw || '12', 10);
        currentSize = Math.max(9, Math.min(18, currentSize + change));
        container.style.setProperty('--table-font-size', currentSize + 'px');
        try { if (Storage && Storage.agm && Storage.agm.setTableFontSize) Storage.agm.setTableFontSize(String(currentSize)); } catch (_) {}
      }
    };
  }

  // ─── Weight unit ────────────────────────────────────────────────────

  if (typeof window.globalSetWeightUnit !== 'function') {
    window.globalSetWeightUnit = function (unit) {
      try { if (Storage && Storage.agm && Storage.agm.setWeightUnit) Storage.agm.setWeightUnit(unit); } catch (_) {}
      var doc = window.globalGetActiveDocument();
      var buttons = doc.querySelectorAll('.agm-weight-unit-btn');
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].classList.toggle('active-unit', buttons[i].getAttribute('data-unit') === unit);
      }
    };
  }

  // Run diagnostic on load.
  window.globalStorageDiagnostic();

})();
