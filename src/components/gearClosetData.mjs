/**
 * gearClosetData.mjs — Shared export/import/CSV functions for the Gear Closet.
 *
 * Extracted from src/components/AllGearManager.html to reduce god-file size
 * (was 4,038 lines, 39 globals). These functions handle file selection, CSV
 * parsing, PackWizard sync, default-gear import, and Gear Closet CSV export.
 *
 * Included in:
 *   - src/components/AllGearManager.html (fragment build)
 *
 * stripEsmKeywords strips `export` at build time; the bridge at the bottom
 * sets each function on `window` for onclick-handler access.
 */

function _gcT(key, fallback) {
  try { return (window.globalT && window.globalT(key, fallback)) || fallback || key; } catch (_) { return fallback || key; }
}
function _gcTf(key, fallback, vars) {
  var s = _gcT(key, fallback);
  if (vars) { for (var k in vars) { if (Object.prototype.hasOwnProperty.call(vars, k)) s = String(s).split('{' + k + '}').join(String(vars[k])); } }
  return s;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. globalClickSelectFile — trigger the file selection dialog
// ═══════════════════════════════════════════════════════════════════════════
export function globalClickSelectFile() {
  const openFn = window.globalOpenOnboardingImportDialog ||
    (window.parent && window.parent.globalOpenOnboardingImportDialog) ||
    (window.top && window.top.globalOpenOnboardingImportDialog);
  if (typeof openFn === 'function') {
    openFn({
      expectedType: 'gear',
      onComplete: () => {
        if (typeof window.loadAllGearManager === 'function') {
          window.loadAllGearManager();
        } else {
          location.reload();
        }
      }
    });
  } else {
    const doc = window.globalGetActiveDocument();
    const fileInput = doc.getElementById('settings-pw-file');
    if (fileInput) {
      fileInput.click();
    } else {
      console.error("> [AGM] File input element not found");
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. globalImportDefaultGear — fetch and import the sample Gear Closet
//    options: { clearFirst: boolean, onProgress: fn(percent, msg) } —
//    clearFirst true (default) REPLACES the Master Gear category with the
//    defaults (legacy behavior); false MERGES the defaults into the user's
//    existing gear rows so nothing is deleted. When onProgress is provided
//    (the ImportDialog Load Defaults path) it drives the in-dialog progress
//    bar instead of the toast series, and the function returns the number of
//    items imported for the results summary.
// ═══════════════════════════════════════════════════════════════════════════
export async function globalImportDefaultGear(options = {}) {
  const onProgress = (typeof options.onProgress === 'function') ? options.onProgress : null;
  // Progress drives the host dialog's bar when onProgress is provided;
  // standalone callers (legacy toast-only path) keep the toast series.
  const report = (percent, msg, toastType) => {
    if (onProgress) onProgress(percent, msg);
    else if (typeof globalShowToast === 'function') globalShowToast(msg, toastType || 'info');
  };
  try {
    report(10, "Generating sample Gear Closet...");
    // USER REQUEST (2026-08): sample gear is GENERATED from the canonical
    // GearKit catalog (defined in src/onboarding/Onboarding_Welcome.html) —
    // the old /fixtures/atb1983's Pack.csv fetch is gone. AllGear Manager
    // and the welcome dialog share this one generator source.
    const safeMasterData = (typeof window.globalGenerateSampleGear === 'function')
      ? window.globalGenerateSampleGear()
      : [];
    let seedRows = (typeof window.globalGenerateSampleGearRows === 'function')
      ? window.globalGenerateSampleGearRows()
      : null;
    if (!safeMasterData || !safeMasterData.length || !seedRows || !seedRows.length) {
      throw new Error('Sample gear generator is unavailable. Reload and try again.');
    }

    const clearFirst = options.clearFirst !== false;  // omitted = legacy replace
    if (clearFirst) {
      // Replace mode: drop stale local gear caches FIRST so the freshly
      // imported defaults are exactly what the panel shows (mirrors the Gear
      // Closet overflow-menu checkbox path). The server category is fully
      // replaced by the seed below either way.
      try { window.localStorage.removeItem('td_gear_closet'); } catch (_) {}
      try { window.localStorage.removeItem('trip_dialed_master_gear_cache'); } catch (_) {}
      window.cachedGearItems = undefined;
    } else {
      // Merge mode: keep the user's current gear — fetch the existing Master
      // Gear rows and append the NON-DUPLICATE defaults to them (same
      // column-reorder merge + DB-dup skip the CSV dialog uses), so the seed
      // below REPLACES the category with the combined set instead of wiping
      // the user's items. Also drop stale in-memory/local caches so the
      // refresh chain refetches the MERGED set from the server (the
      // cacheData call below writes the defaults-only object list, mirroring
      // the CSV merge path).
      window.cachedGearItems = undefined;
      try { window.localStorage.removeItem('td_gear_closet'); } catch (_) {}
      try { window.localStorage.removeItem('trip_dialed_master_gear_cache'); } catch (_) {}
      try {
        const existing = await window.API.rpc('getCategoryValuesServer', 'Master Gear');
        if (existing && existing.length > 1) {
          const headers = seedRows[0].map(h => String(h).trim().toLowerCase());
          const nameIdx = headers.indexOf('item') !== -1 ? headers.indexOf('item') : headers.indexOf('name');
          let newRows = seedRows.slice(1);
          if (nameIdx !== -1) {
            const existingKeys = _existingItemKeys(existing);
            if (existingKeys.size) {
              newRows = newRows.filter(row => !existingKeys.has(String(row[nameIdx] || '').toLowerCase().trim()));
            }
          }
          seedRows = _mergeIntoDbRows(existing, seedRows[0], newRows);
        }
      } catch (e) {
        console.warn('Could not fetch existing gear for merge — importing defaults alone:', (e && e.message) || e);
      }
    }

    report(50, "Importing gear items to server...");
    try {
      await window.API.rpc('seedCategoryServer', 'Master Gear', seedRows);
      var _seedOk = true;
    } catch (e) {
      console.error('Failed to sync gear items to server:', (e && e.message) || e);
      _seedOk = false;
      // Dialog mode: surface the failure through the host dialog's error
      // path instead of degrading to a local-only toast + success summary.
      if (onProgress) throw new Error(_gcT('toast.gear.syncFailedLocal','Server sync failed — gear saved locally only. Refresh to retry.'));
      if (typeof globalShowToast === 'function') {
        globalShowToast(_gcT('toast.gear.syncFailedLocal','Server sync failed — gear saved locally only. Refresh to retry.'), 'warning');
      }
    }

    report(80, "Caching gear items locally...");
    await window.GearDataImporter.cacheData('Master Gear', safeMasterData);

    var _gt = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT.bind(window) : function (_k, fb) { return fb; };
    report(100, _seedOk ? _gt('panel.gearCloset.defaultsSuccess', 'Gear Closet successfully imported!') : _gt('panel.gearCloset.defaultsSavedLocally', 'Gear Closet saved locally.'), _seedOk ? "success" : "warning");

    if (typeof window.loadAllGearManager === 'function') {
      window.loadAllGearManager();
    } else if (window.parent && typeof window.parent.loadAllGearManager === 'function') {
      window.parent.loadAllGearManager();
    } else if (typeof window.globalSoftRefreshAllGearManager === 'function') {
      window.globalSoftRefreshAllGearManager();
    } else if (typeof window.invalidateAllGearCache === 'function') {
      window.invalidateAllGearCache();
    }

    return safeMasterData.length;
  } catch (err) {
    console.error(err);
    if (typeof globalShowToast === 'function') globalShowToast(_gcTf('panel.gearCloset.defaultsFailed','Failed to import default gear: {msg}',{msg:err&&err.message||err}), "error");
    if (onProgress) throw err;
    return 0;
  }
}

/** Lowercased item names already present in the DB (from the 'item'/'name'
 *  column) — used to skip defaults rows that would duplicate existing gear,
 *  mirroring the CSV import preview's DB-duplicate skipping. */
function _existingItemKeys(dbRows) {
  const keys = new Set();
  if (!dbRows || dbRows.length < 2) return keys;
  const headers = dbRows[0].map(h => String(h).trim().toLowerCase());
  let nameIdx = headers.indexOf('item');
  if (nameIdx === -1) nameIdx = headers.indexOf('name');
  if (nameIdx === -1) return keys;
  for (let i = 1; i < dbRows.length; i++) {
    const name = String(dbRows[i][nameIdx] || '').toLowerCase().trim();
    if (name) keys.add(name);
  }
  return keys;
}

/** A payload cell: the seed RPC takes strings and numbers, and an ABSENT value
 *  is '' — never null/undefined. A row copied out of the store really can hold
 *  a null column (one the row never had), and JSON turns an undefined element
 *  into null, so passing the store rows through verbatim sent nulls back and
 *  the schema rejected the ENTIRE seed with "Invalid input" (user report).
 *  Coercing here keeps the payload honest: an empty cell, which is what the
 *  server stores for it anyway. */
function _payloadCell(value) {
  return (value === null || value === undefined) ? '' : value;
}

/** Merge new CSV rows into existing DB rows (column reorder by header name),
 *  returning [dbHeaders, ...existingRows, ...reorderedNewRows]. Mirrors the
 *  CSV-import merge in ImportDialog so defaults and CSV share semantics. */
function _mergeIntoDbRows(dbRows, csvHeaders, newRows) {
  if (!dbRows || dbRows.length < 1) return [csvHeaders, ...newRows];
  const dbHeaders = dbRows[0];
  const existingRows = dbRows.slice(1).map(row => (Array.isArray(row) ? row.map(_payloadCell) : row));
  const lowerCsvHeaders = csvHeaders.map(h => String(h).trim().toLowerCase());
  const lowerDbHeaders = dbHeaders.map(h => String(h).trim().toLowerCase());
  const reorderedNewRows = newRows.map(row => {
    const newRow = new Array(lowerDbHeaders.length).fill('');
    lowerCsvHeaders.forEach((csvHeader, csvIndex) => {
      const dbIndex = lowerDbHeaders.indexOf(csvHeader);
      if (dbIndex !== -1) newRow[dbIndex] = _payloadCell(row[csvIndex]);
    });
    return newRow;
  });
  return [dbHeaders, ...existingRows, ...reorderedNewRows];
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. globalParseCSV — RFC 4180 compliant CSV parser
// ═══════════════════════════════════════════════════════════════════════════
export function globalParseCSV(text) {
  const lines = [];
  let row = [""];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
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
      if (c === '\r' && next === '\n') {
        i++;
      }
      lines.push(row);
      row = [''];
    } else {
      row[row.length - 1] += c;
    }
  }
  if (row.length > 1 || row[0] !== '') {
    lines.push(row);
  }
  return lines;
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. globalHandlePackWizardFile — validate and parse a PackWizard file
// ═══════════════════════════════════════════════════════════════════════════
export function globalHandlePackWizardFile(input) {
  const file = input.files[0];
  if (!file) return;
  window._pwFileName = file.name;
  const doc = window.globalGetActiveDocument();
  const status = doc.getElementById('settings-pw-status');
  const syncBtn = doc.getElementById('settings-pw-sync-btn');

  const isJSON = file.name.endsWith('.json');
  const isCSV = file.name.endsWith('.csv');

  if (!isJSON && !isCSV) {
    if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcT('toast.gear.onlyCsvJson','Error: Only CSV and JSON files are supported.'), 'error');
    input.value = '';
    if (status) status.innerText = "No file selected";
    if (syncBtn) syncBtn.disabled = true;
    return;
  }

  const reader = new FileReader();
  reader.onload = function (e) {
    const text = e.target.result;
    if (isCSV) {
      try {
        const parsed = window.globalParseCSV(text);
        if (parsed.length === 0 || parsed[0].length === 0) {
          throw new Error("The selected CSV file is empty.");
        }

        // Normalized header keys (letters + digits only) so 'Image URL' matches
        // 'imageurl'. This check used to REQUIRE listSubtitle/listTitle, which
        // the app's own export never writes — so a file the closet had just
        // produced was rejected as "Invalid CSV format". Only the columns the
        // import genuinely cannot proceed without stay required.
        const headers = parsed[0].map(h => String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, ''));
        const required = ['item', 'weight', 'category'];

        const missing = required.filter(r => !headers.includes(r));
        if (missing.length > 0) {
          throw new Error("Invalid CSV format. Missing columns: " + missing.join(", "));
        }

        const rawRows = parsed.slice(1);
        const nameIdx = headers.indexOf('item');
        const existingNames = new Set(
          Array.from(doc.querySelectorAll('.agm-gear-row'))
            .map(r => (r.getAttribute('data-name') || '').trim().toLowerCase())
        );

        const uniqueRows = [];
        let dbDupCount = 0;
        let fileDupCount = 0;
        const seenInFile = new Set();

        rawRows.forEach(row => {
          const name = (row[nameIdx] || '').trim().toLowerCase();
          if (!name) return; // Skip empty names
          if (existingNames.has(name)) {
            dbDupCount++;
          } else if (seenInFile.has(name)) {
            fileDupCount++;
          } else {
            seenInFile.add(name);
            uniqueRows.push(row);
          }
        });

        window._parsedCSVRows = uniqueRows;
        window._dbDupCount = dbDupCount;
        window._fileDupCount = fileDupCount;
        window._csvHeaders = headers;
        window._isCSVMode = true;

        if (status) {
          status.innerHTML = '<div style="margin-top: 10px; border: 1px dashed rgba(46,204,113,0.3); border-radius: 8px; padding: 10px; background: rgba(46,204,113,0.05); text-align: left; box-sizing: border-box; white-space: normal;">' +
            '<div style="font-weight: 600; color: #2ecc71; margin-bottom: 4px; display: flex; align-items: center; gap: 6px; font-size: 11px;">' +
            '<span>📄</span> <span style="text-overflow: ellipsis; overflow: hidden; white-space: nowrap; flex: 1;">' + file.name + '</span>' +
            '</div>' +
            '<div style="font-size: 10px; color: #ccc; margin-bottom: 6px;">' +
            '✅ Valid entries found: <b>' + uniqueRows.length + '</b>' +
            '</div>' +
            ((dbDupCount > 0 || fileDupCount > 0) ?
              '<div style="font-size: 10px; color: #ff9f43; margin-bottom: 6px;">' +
              '⚠️ Duplicates skipped: <b>' + (dbDupCount + fileDupCount) + '</b>' +
              '</div>' : '') +
            '<div style="font-size: 9px; color: #aaa; line-height: 1.3;">' +
            'Ready to import! Click <b>Sync Gear Closet</b> below to write to the database.' +
            '</div>' +
            '</div>';
        }
        if (syncBtn) syncBtn.disabled = false;

        // Open the Import Dialog immediately with duplicate count information
        window.globalShowImportDialog(file.name, uniqueRows.length, true, dbDupCount, fileDupCount);
      } catch (err) {
        if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcTf('toast.gear.verifyFailed','Verification failed: {msg}',{msg:err&&err.message||''}), 'error');
        input.value = '';
        if (status) status.innerText = "No file selected";
        if (syncBtn) syncBtn.disabled = true;
        window._parsedCSVRows = null;
        window._isCSVMode = false;
      }
    } else {
      window._packWizardFileData = text;
      window._isCSVMode = false;

      let count = 0;
      try {
        const parsedJson = JSON.parse(text);
        count = Array.isArray(parsedJson) ? parsedJson.length : 1;
      } catch (err) {
        count = 1;
      }

      if (status) {
        status.innerHTML = '<div style="margin-top: 10px; border: 1px dashed rgba(46,204,113,0.3); border-radius: 8px; padding: 10px; background: rgba(46,204,113,0.05); text-align: left; box-sizing: border-box; white-space: normal;">' +
          '<div style="font-weight: 600; color: #2ecc71; margin-bottom: 4px; display: flex; align-items: center; gap: 6px; font-size: 11px;">' +
          '<span>📄</span> <span style="text-overflow: ellipsis; overflow: hidden; white-space: nowrap; flex: 1;">' + file.name + '</span>' +
          '</div>' +
          '<div style="font-size: 10px; color: #ccc; margin-bottom: 6px;">' +
          '✅ Valid entries found: <b>' + count + '</b>' +
          '</div>' +
          '<div style="font-size: 9px; color: #aaa; line-height: 1.3;">' +
          'Ready to import! Click <b>Sync Gear Closet</b> below to write to the database.' +
          '</div>' +
          '</div>';
      }
      if (syncBtn) syncBtn.disabled = false;

      // Open the Import Dialog immediately
      window.globalShowImportDialog(file.name, count, false);
    }
  };
  reader.readAsText(file);
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. globalRunPackWizardSync — manually trigger the import dialog
// ═══════════════════════════════════════════════════════════════════════════
export function globalRunPackWizardSync() {
  if (window._isCSVMode) {
    const rows = window._parsedCSVRows;
    if (!rows || rows.length === 0) { if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcT('toast.gear.selectValidCsv','Please select a valid CSV file first.'), 'error'); return; }
    window.globalShowImportDialog(window._pwFileName, rows.length, true, window._dbDupCount || 0, window._fileDupCount || 0);
  } else {
    const inputData = (window._packWizardFileData || '').trim();
    if (!inputData) { if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcT('toast.gear.selectFile','Please select a file first.'), 'error'); return; }
    let count = 0;
    try {
      const parsedJson = JSON.parse(inputData);
      count = Array.isArray(parsedJson) ? parsedJson.length : 1;
    } catch (err) {
      count = 1;
    }
    window.globalShowImportDialog(window._pwFileName, count, false);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. globalExportGearLibraryToCsv — export the Gear Closet as CSV download
//    itemsOverride: optional array of gear items — when provided (the gear
//    exporter dialog already holds the list), export exactly those instead of
//    re-fetching the whole library from the server (also fixes the legacy
//    single-item/selected export callers whose argument was being ignored).
// ═══════════════════════════════════════════════════════════════════════════
export function globalExportGearLibraryToCsv(itemsOverride) {
  const doc = window.globalGetActiveDocument();
  const spinner = doc.getElementById('agm-loading-spinner');
  if (spinner) spinner.classList.remove('hidden');

  const itemsPromise = (Array.isArray(itemsOverride) && itemsOverride.length)
    ? Promise.resolve(itemsOverride)
    : window.API.rpc('getGearLibraryFull');

  itemsPromise
    .then(items => {
      if (spinner) spinner.classList.add('hidden');
      if (!items || items.length === 0) {
        if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcT('toast.gear.noItemsExport','No gear items found to export.'), 'warning');
        return;
      }

      // Backpack-as-gear: isBackpack / capacityL / comfortWeightG survive a
      // CSV round-trip (docs/backpack-gear-feature.md §5.2) — the master
      // sheet stores flat objects and the save path writes the whole item.
      const headers = ['Item', 'Brand', 'Category', 'Subcategory', 'Weight', 'Quantity', 'Unit', 'Price', 'Description', 'Image URL', 'URL', 'Best For Temp', 'Best For Activity', 'markedAsWeightType', 'isBackpack', 'capacityL', 'comfortWeightG', 'tags'];
      const csvRows = [headers.join(',')];

      items.forEach(item => {
        const tagsStr = Array.isArray(item.tags) ? item.tags.join(';') : '';
        const subcatStr = Array.isArray(item.subcategory) ? item.subcategory.join(';') : (item.subcategory || '');
        const values = [
          item.name || '',
          item.brand || '',
          item.category || '',
          subcatStr,
          item.weight !== undefined ? item.weight : '',
          item.quantity !== undefined && item.quantity !== null ? item.quantity : 1,
          item.unit || 'g',
          item.price !== undefined ? item.price : '',
          item.description || item.desc || '',
          item.imageUrl || item.imgUrl || '',
          item.url || '',
          item.bestForTemp || '',
          item.bestForActivity || '',
          item.markedAsWeightType !== undefined ? item.markedAsWeightType : '',
          item.isBackpack === true ? '1' : '',
          item.capacityL !== undefined ? item.capacityL : '',
          item.comfortWeightG !== undefined ? item.comfortWeightG : '',
          tagsStr
        ];

        const escapedValues = values.map(val => {
          let str = val.toString();
          if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
            str = '"' + str.replace(/"/g, '""') + '"';
          }
          return str;
        });

        csvRows.push(escapedValues.join(','));
      });

      const csvContent = csvRows.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', 'master_gear_library.csv');
      link.style.visibility = 'hidden';
      doc.body.appendChild(link);
      link.click();
      doc.body.removeChild(link);
    })
    .catch(function (err) {
      if (spinner) spinner.classList.add('hidden');
      if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcTf('toast.gear.retrieveFailed','Failed to retrieve Gear Closet: {msg}',{msg:(err&&err.message)||err||''}), 'error');
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. globalSetGearWeightType — update a gear item's weight type via RPC
// ═══════════════════════════════════════════════════════════════════════════
export function globalSetGearWeightType(itemName, weightType, btnEl, event) {
  if (event) event.stopPropagation();
  const controlEl = btnEl.closest('.agm-segment-control');
  const originalVal = parseInt(controlEl ? (controlEl.getAttribute('data-original-val') || '0') : '0', 10);

  if (controlEl) {
    controlEl.querySelectorAll('.agm-segment-btn').forEach(function (btn) { btn.classList.remove('active'); });
    btnEl.classList.add('active');
  }

  window.API.rpc('setGearWeightTypeServer', itemName, weightType)
    .then(function () {
      globalThis._Logger?.info('Weight type updated for ' + itemName + ' to ' + weightType);
      if (controlEl) {
        controlEl.setAttribute('data-original-val', weightType);
        const row = controlEl.closest('.agm-gear-row');
        if (row) {
          row.setAttribute('data-weight-type', weightType);
          const selectEl = row.querySelector('.agm-weight-type-select-inline');
          if (selectEl) {
            selectEl.value = weightType;
            selectEl.setAttribute('data-original-val', weightType);
          }
        }
      }
      window.invalidateAllGearCache();
    })
    .catch(function (err) {
      console.error('Failed to update weight type for ' + itemName + ': ' + ((err && err.message) || err));
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_gcT('toast.gear.weightTypeSyncFailed','Failed to update weight type — server sync error.'), 'error');
      }
      if (controlEl) {
        controlEl.querySelectorAll('.agm-segment-btn').forEach(function (btn) { btn.classList.remove('active'); });
        const originalBtn = controlEl.querySelectorAll('.agm-segment-btn')[originalVal];
        if (originalBtn) originalBtn.classList.add('active');
      }
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// 8. globalSetGearWeightTypeInline — update weight type from inline select
// ═══════════════════════════════════════════════════════════════════════════
export function globalSetGearWeightTypeInline(itemName, selectEl, event) {
  if (event) event.stopPropagation();
  const weightType = parseInt(selectEl.value, 10);
  const originalVal = parseInt(selectEl.getAttribute('data-original-val') || '0', 10);

  window.API.rpc('setGearWeightTypeServer', itemName, weightType)
    .then(function () {
      globalThis._Logger?.info('Weight type updated for ' + itemName + ' to ' + weightType);
      selectEl.setAttribute('data-original-val', weightType);
      const row = selectEl.closest('.agm-gear-row');
      if (row) {
        row.setAttribute('data-weight-type', weightType);
        const inlineControl = row.querySelector('.inline-segment-control');
        if (inlineControl) {
          inlineControl.setAttribute('data-original-val', weightType);
          inlineControl.querySelectorAll('.agm-segment-btn').forEach(function (btn, idx) {
            btn.classList.toggle('active', idx === weightType);
          });
        }
      }
      window.invalidateAllGearCache();
    })
    .catch(function (err) {
      console.error('Failed to update weight type for ' + itemName + ': ' + ((err && err.message) || err));
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_gcT('toast.gear.weightTypeSyncFailed','Failed to update weight type — server sync error.'), 'error');
      }
      selectEl.value = originalVal;
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// 9. globalBulkWeightTypeAction — bulk-update weight type for selected items
// ═══════════════════════════════════════════════════════════════════════════
export function globalBulkWeightTypeAction(weightType) {
  const doc = window.globalGetActiveDocument();
  const checkboxes = Array.from(doc.querySelectorAll('.agm-row-select')).filter(function (cb) { return cb.checked; });
  if (checkboxes.length === 0) return;

  const itemNames = checkboxes.map(function (cb) { return cb.getAttribute('data-name'); });
  const spinner = doc.getElementById('agm-loading-spinner');
  if (spinner) spinner.classList.remove('hidden');

  if (typeof FloatingBulkActionsBar !== 'undefined') {
    FloatingBulkActionsBar.setDisabled(true, 'agm-bulk-actions-bar');
  }

  window.API.rpc('bulkModifyGearLibraryCsvServer', itemNames, 'setWeightType:' + weightType)
    .then(function () {
      if (spinner) spinner.classList.add('hidden');
      if (typeof FloatingBulkActionsBar !== 'undefined') {
        FloatingBulkActionsBar.setDisabled(false, 'agm-bulk-actions-bar');
      }
      window.invalidateAllGearCache();
      window.globalSoftRefreshAllGearManager();
    })
    .catch(function (err) {
      if (spinner) spinner.classList.add('hidden');
      if (typeof FloatingBulkActionsBar !== 'undefined') {
        FloatingBulkActionsBar.setDisabled(false, 'agm-bulk-actions-bar');
      }
      if (typeof window.globalShowToast === 'function') window.globalShowToast(_gcTf('toast.gear.bulkFailed','Bulk action failed: {msg}',{msg:(err&&err.message)||err||''}), 'error');
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// 10. globalSelectModalSegment — toggle segment control button state
// ═══════════════════════════════════════════════════════════════════════════
export function globalSelectModalSegment(val, btnEl) {
  const parent = btnEl.closest('.agm-segment-control');
  if (!parent) return;
  parent.setAttribute('data-val', val);
  parent.querySelectorAll('.agm-segment-btn').forEach(function (btn) { btn.classList.remove('active'); });
  btnEl.classList.add('active');
}

// ═══════════════════════════════════════════════════════════════════════════
// 11. globalSelectModalWeightType — update modal weight type selector
// ═══════════════════════════════════════════════════════════════════════════
export function globalSelectModalWeightType(val, btnEl) {
  const parent = btnEl.closest('.edit-segment-control-wrapper');
  if (!parent) return;
  const hiddenIn = parent.querySelector('#edit-gear-weight-type');
  if (hiddenIn) hiddenIn.value = val;

  parent.querySelectorAll('.opt-logic-btn').forEach(function (btn) {
    btn.classList.remove('active');
    btn.style.background = 'rgba(255,255,255,0.02)';
    btn.style.borderColor = 'rgba(255,255,255,0.08)';
  });

  btnEl.classList.add('active');
  if (val === 0) {
    btnEl.style.background = 'rgba(52, 152, 219, 0.15)';
    btnEl.style.borderColor = '#3498db';
  } else if (val === 1) {
    btnEl.style.background = 'rgba(46, 204, 113, 0.15)';
    btnEl.style.borderColor = '#2ecc71';
  } else if (val === 2) {
    btnEl.style.background = 'rgba(230, 126, 34, 0.15)';
    btnEl.style.borderColor = '#e67e22';
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 12. globalSetWeightUnit — switch between g/oz/lb/kg and update all displays
// ═══════════════════════════════════════════════════════════════════════════
export function globalSetWeightUnit(unit) {
  window.currentWeightUnit = unit;
  Storage?.agm?.setWeightUnit?.(unit);

  const doc = window.globalGetActiveDocument();
  const btnG = doc.getElementById('agm-unit-g');
  const btnOz = doc.getElementById('agm-unit-oz');
  if (btnG) btnG.classList.toggle('active-unit', unit === 'g');
  if (btnOz) btnOz.classList.toggle('active-unit', unit === 'oz');

  const sBtnG = doc.getElementById('agm-settings-unit-g');
  const sBtnOz = doc.getElementById('agm-settings-unit-oz');
  if (sBtnG) sBtnG.classList.toggle('active-unit', unit === 'g');
  if (sBtnOz) sBtnOz.classList.toggle('active-unit', unit === 'oz');

  const rows = doc.querySelectorAll('.agm-gear-row');
  rows.forEach(function (row) {
    const weightG = parseFloat(row.getAttribute('data-weight')) || 0;
    const badge = row.querySelector('.badge-weight');
    if (badge) {
      if (unit === 'oz') {
        const weightOz = (weightG * 0.035274).toFixed(1);
        badge.textContent = weightOz + 'oz';
      } else {
        badge.textContent = weightG + 'g';
      }
    }

    const weightInput = row.querySelector('.agm-input-weight');
    const unitLabel = row.querySelector('.agm-weight-unit-label');
    if (weightInput) {
      if (unit === 'oz') {
        weightInput.value = (weightG * 0.035274).toFixed(2);
      } else {
        weightInput.value = weightG;
      }
    }
    if (unitLabel) {
      unitLabel.textContent = unit;
    }
  });

  var newBaseWt = 0;
  var newWornWt = 0;
  var newConsumableWt = 0;
  var newBaseCount = 0;
  var newWornCount = 0;
  var newConsumableCount = 0;

  rows.forEach(function (row) {
    if (row.style.display === 'none') return;
    const weightG = parseFloat(row.getAttribute('data-weight')) || 0;
    const type = parseInt(row.getAttribute('data-weight-type')) || 0;
    if (type === 1) {
      newWornWt += weightG;
      newWornCount++;
    } else if (type === 2) {
      newConsumableWt += weightG;
      newConsumableCount++;
    } else {
      newBaseWt += weightG;
      newBaseCount++;
    }
  });

  var newTotalWt = newBaseWt + newWornWt + newConsumableWt;
  var newTotalCount = newBaseCount + newWornCount + newConsumableCount;

  function formatWeightJS(wG) {
    if (unit === 'oz') {
      var totalOz = wG * 0.035274;
      if (totalOz >= 16) {
        return (totalOz / 16).toFixed(2) + ' lb';
      }
      return totalOz.toFixed(1) + 'oz';
    } else {
      if (wG >= 1000) {
        return (wG / 1000).toFixed(2) + 'kg';
      }
      return wG + 'g';
    }
  }

  var baseValEl = doc.getElementById('gc-sum-base-val');
  var wornValEl = doc.getElementById('gc-sum-worn-val');
  var consumableValEl = doc.getElementById('gc-sum-consumable-val');
  var totalValEl = doc.getElementById('gc-sum-total-val');

  var baseCountEl = doc.getElementById('gc-sum-base-count');
  var wornCountEl = doc.getElementById('gc-sum-worn-count');
  var consumableCountEl = doc.getElementById('gc-sum-consumable-count');
  var totalCountEl = doc.getElementById('gc-sum-total-count');

  if (baseValEl) baseValEl.textContent = formatWeightJS(newBaseWt);
  if (wornValEl) wornValEl.textContent = formatWeightJS(newWornWt);
  if (consumableValEl) consumableValEl.textContent = formatWeightJS(newConsumableWt);
  if (totalValEl) totalValEl.textContent = formatWeightJS(newTotalWt);

  if (baseCountEl) baseCountEl.textContent = newBaseCount + ' items';
  if (wornCountEl) wornCountEl.textContent = newWornCount + ' items';
  if (consumableCountEl) consumableCountEl.textContent = newConsumableCount + ' items';
  if (totalCountEl) totalCountEl.textContent = newTotalCount + ' items';

  var headBaseEl = doc.getElementById('gc-head-base-wt');
  var headTotalEl = doc.getElementById('gc-head-total-wt');
  var headCountEl = doc.getElementById('gc-head-total-count');
  if (headBaseEl) headBaseEl.textContent = formatWeightJS(newBaseWt) + ' base';
  if (headTotalEl) headTotalEl.textContent = formatWeightJS(newTotalWt) + ' total';
  if (headCountEl) headCountEl.textContent = newTotalCount;

  window.invalidateAllGearCache();
}

// ═══════════════════════════════════════════════════════════════════════════
// Bridge: set on window for onclick handlers + || guard for re-execution
// ═══════════════════════════════════════════════════════════════════════════
if (typeof window !== 'undefined') {
  window.globalClickSelectFile = window.globalClickSelectFile || globalClickSelectFile;
  window.globalImportDefaultGear = window.globalImportDefaultGear || globalImportDefaultGear;
  window.globalParseCSV = window.globalParseCSV || globalParseCSV;
  window.globalHandlePackWizardFile = window.globalHandlePackWizardFile || globalHandlePackWizardFile;
  window.globalRunPackWizardSync = globalRunPackWizardSync;
  window.globalExportGearLibraryToCsv = globalExportGearLibraryToCsv;
  window.globalSetGearWeightType = window.globalSetGearWeightType || globalSetGearWeightType;
  window.globalSetGearWeightTypeInline = window.globalSetGearWeightTypeInline || globalSetGearWeightTypeInline;
  window.globalBulkWeightTypeAction = window.globalBulkWeightTypeAction || globalBulkWeightTypeAction;
  window.globalSelectModalSegment = window.globalSelectModalSegment || globalSelectModalSegment;
  window.globalSelectModalWeightType = window.globalSelectModalWeightType || globalSelectModalWeightType;
  window.globalSetWeightUnit = window.globalSetWeightUnit || globalSetWeightUnit;
}
