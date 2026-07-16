/**
 * gearValidator.js — P7.1 PR-N — extracted from Component_AllGearManager.html
 * ==========================================================================
 *
 * Owns the RFC 4180 CSV parser + gear data validation. Extracted as a
 * proof-of-pattern for god-file decomposition (P7.1 per the roadmap).
 *
 * Conventions:
 *   - Attaches to window (GAS include-pipeline, no import/export)
 *   - Idempotent guards
 */

(function () {
  'use strict';

  // ── RFC 4180 CSV parser ─────────────────────────────────────────────

  if (typeof window.globalParseCSV !== 'function') {
    /**
     * RFC 4180 compliant CSV parser. Handles quoted fields, embedded
     * commas, and CRLF line endings.
     *
     * @param {string} text — raw CSV content
     * @returns {Array<Array<string>>} — 2D array of parsed values
     */
    window.globalParseCSV = function (text) {
      var lines = [];
      var row = [''];
      var inQuotes = false;
      for (var i = 0; i < text.length; i++) {
        var c = text[i];
        var next = text[i + 1];
        if (c === '"') {
          if (inQuotes && next === '"') {
            row[row.length - 1] += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (c === ',' && !inQuotes) {
          row.push('');
        } else if ((c === '\r' || c === '\n') && !inQuotes) {
          if (c === '\r' && next === '\n') i++;
          lines.push(row);
          row = [''];
        } else {
          row[row.length - 1] += c;
        }
      }
      if (row.length > 1 || row[0] !== '') lines.push(row);
      return lines;
    };
  }

  // ── CSV header validation ───────────────────────────────────────────

  if (typeof window.globalValidateGearCSVHeaders !== 'function') {
    /**
     * Validates that a parsed CSV has the required gear columns.
     *
     * @param {Array<Array<string>>} parsed — output of globalParseCSV
     * @returns {{ valid: boolean, missing: Array<string>, headers: Array<string> }}
     */
    window.globalValidateGearCSVHeaders = function (parsed) {
      if (!Array.isArray(parsed) || parsed.length === 0 || !Array.isArray(parsed[0])) {
        return { valid: false, missing: ['(empty file)'], headers: [] };
      }

      var headers = parsed[0].map(function (h) { return (h || '').trim().toLowerCase(); });
      var required = [
        'brand', 'category', 'description', 'imageurl', 'item',
        'listsubtitle', 'listtitle', 'markedasweighttype', 'price',
        'quantity', 'unit', 'url', 'weight'
      ];

      var missing = [];
      for (var i = 0; i < required.length; i++) {
        if (headers.indexOf(required[i]) === -1) missing.push(required[i]);
      }

      return { valid: missing.length === 0, missing: missing, headers: headers };
    };
  }

  // ── Duplicate detection ─────────────────────────────────────────────

  if (typeof window.globalDetectGearDuplicates !== 'function') {
    /**
     * Detects duplicates in a set of CSV rows against existing gear names.
     *
     * @param {Array<Array<string>>} rows — parsed CSV rows (excluding header)
     * @param {number} nameIdx — index of the 'item' column in the header
     * @param {Array<string>} existingNames — names already in the gear table
     * @returns {{ uniqueRows: Array, dbDupCount: number, fileDupCount: number }}
     */
    window.globalDetectGearDuplicates = function (rows, nameIdx, existingNames) {
      var existingSet = {};
      if (Array.isArray(existingNames)) {
        for (var i = 0; i < existingNames.length; i++) {
          existingSet[String(existingNames[i] || '').trim().toLowerCase()] = true;
        }
      }

      var uniqueRows = [];
      var dbDupCount = 0;
      var fileDupCount = 0;
      var seenInFile = {};

      for (var j = 0; j < rows.length; j++) {
        var name = String((rows[j][nameIdx] || '')).trim().toLowerCase();
        if (!name) continue;
        if (existingSet[name]) {
          dbDupCount++;
        } else if (seenInFile[name]) {
          fileDupCount++;
        } else {
          seenInFile[name] = true;
          uniqueRows.push(rows[j]);
        }
      }

      return { uniqueRows: uniqueRows, dbDupCount: dbDupCount, fileDupCount: fileDupCount };
    };
  }

})();
