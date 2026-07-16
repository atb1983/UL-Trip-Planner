/**
 * filterEngine.js — P7.2 PR-N — extracted from Component_AllGearManager.html
 * ========================================================================
 *
 * Owns the filter, sort, and search logic for the All Gear Manager table.
 * Extracted from AllGearManager.html as part of P7.2 (god-file decomposition
 * target: < 2,000 LOC after extraction of this + gearImporter).
 *
 * Conventions:
 *   - Attaches to window (GAS include-pipeline, no import/export)
 *   - Idempotent guards
 */

(function () {
  'use strict';

  // ── Sort state ──────────────────────────────────────────────────────
  // NOTE: globalSortGearTable() in AllGearManager.html uses the closure
  // variable `gearSortDirection` (not window._gearSortDirection). Until
  // that function is properly extracted (it depends on closure state),
  // this property is unused. Kept for forward compatibility.

  // ── Table sort ──────────────────────────────────────────────────────

  if (typeof window.globalSortGearTable !== 'function') {
    window.globalSortGearTable = function (colClass, event) {
      if (event) event.stopPropagation();

      var doc = (typeof window.globalGetActiveDocument === 'function')
        ? window.globalGetActiveDocument()
        : document;
      var tbody = doc.querySelector('.gear-table tbody');
      if (!tbody) return;

      var rows = Array.prototype.slice.call(tbody.querySelectorAll('.agm-gear-row'));
      var isAsc = !window._gearSortDirection[colClass];
      window._gearSortDirection[colClass] = isAsc;

      // Update header classes
      var headers = doc.querySelectorAll('.gear-table th');
      for (var h = 0; h < headers.length; h++) {
        headers[h].classList.remove('sorted-asc', 'sorted-desc');
      }
      if (event && event.currentTarget) {
        event.currentTarget.classList.add(isAsc ? 'sorted-asc' : 'sorted-desc');
      }

      // Sort rows by data attribute
      rows.sort(function (a, b) {
        var aVal = String(a.getAttribute('data-' + colClass) || '').toLowerCase();
        var bVal = String(b.getAttribute('data-' + colClass) || '').toLowerCase();
        // Numeric columns
        if (!isNaN(parseFloat(aVal)) && !isNaN(parseFloat(bVal))) {
          return isAsc ? parseFloat(aVal) - parseFloat(bVal) : parseFloat(bVal) - parseFloat(aVal);
        }
        // Text columns
        if (isAsc) return aVal.localeCompare(bVal);
        return bVal.localeCompare(aVal);
      });

      // Re-append in sorted order
      for (var i = 0; i < rows.length; i++) {
        tbody.appendChild(rows[i]);
      }
    };
  }

  // ── Filter reset ────────────────────────────────────────────────────

  if (typeof window.globalClearAllGearFilters !== 'function') {
    window.globalClearAllGearFilters = function () {
      var doc = (typeof window.globalGetActiveDocument === 'function')
        ? window.globalGetActiveDocument()
        : document;

      var inputs = [
        'agm-gear-search',
        'header-filter-brand', 'header-filter-name', 'header-filter-category',
        'header-filter-weight-min', 'header-filter-weight-max',
        'header-filter-desc', 'header-filter-price-min', 'header-filter-price-max',
        'header-filter-wtype'
      ];
      for (var i = 0; i < inputs.length; i++) {
        var el = doc.getElementById(inputs[i]);
        if (el) el.value = '';
      }

      if (typeof window.globalFilterGearTable === 'function') {
        window.globalFilterGearTable();
      }
    };
  }

})();
