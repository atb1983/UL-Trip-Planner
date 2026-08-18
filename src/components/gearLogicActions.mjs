/**
 * gearLogicActions.mjs — Shared gear logic UI actions (selection, settings, overlay, rule CRUD).
 *
 * Extracted from:
 *   - src/components/GearLogicManagerComponent.mjs (lines 2644–2783)
 *   - src/components/logicTuner/logicTuner.html (scattered locations)
 *
 * Contains 14 functions:
 *   5 selection/settings/overlay helpers (originally duplicated between GLM + LT)
 *   9 rule CRUD functions (edit, copy, delete, insert, clone, bulk-delete, reset, import)
 *
 * The rule CRUD functions use iframe-aware document resolution (resolves doc
 * from #modal-body iframe when present), so they work in both the main-page
 * context (GearLogicManagerComponent.mjs) and the iframe context
 * (logicTuner.html).
 *
 * Included in:
 *   - src/components/GearLogicManagerComponent.mjs
 *   - src/components/logicTuner/logicTuner.html  (fragment build)
 *
 * stripEsmKeywords strips `export` at build time; the bridge at the bottom
 * sets each function on `window` for onclick-handler access.
 */

// ── PR-A11 output-boundary helpers ───────────────────────────────────────
// Gear cell values are user-editable and reach BOTH an HTML text context
// (displayed gear name) and a JS-string-inside-onclick-attribute context
// (globalDeleteGearItemFromRule('key', 'layer', 'NAME', event)). Escape
// order matters: JS-string escapes (`\`, `'`) first, then HTML-attribute
// escapes (`&`, `"`) so the browser's entity decode can't re-open the
// attribute or the string (AGENTS.md §3.6).
export function _escHtmlText(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
export function _escJsAttr(str) {
  return String(str == null ? '' : str)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');
}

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
    // The toggle button can be rendered in the iframe OR in the parent doc.
    // Mirror the panel's lookup.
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
// 6. globalEditLogicRule — open the row preview for a logic rule
//    (iframe-aware: resolves isSleep from active tab in iframe when present)
// ═══════════════════════════════════════════════════════════════════════════
export function globalEditLogicRule(key, layerKey, event) {
  let doc = document;
  const iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }
  const activeTabBtn = doc.querySelector('.glm-tab-btn.active');
  const isSleep = activeTabBtn ? (activeTabBtn.getAttribute('data-tab') === 'sleep') : false;
  window.globalShowRowPreview(key, isSleep, event, true);
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. globalCopyLogicRule — copy a rule's layer details to clipboard
//    (iframe-aware: resolves row from iframe when not found in main doc)
// ═══════════════════════════════════════════════════════════════════════════
export function globalCopyLogicRule(key) {
  let row = document.getElementById('logic-row-' + key);
  if (!row) {
    const iframe = document.querySelector('#modal-body iframe');
    if (iframe && iframe.contentDocument) {
      row = iframe.contentDocument.getElementById('logic-row-' + key);
    }
  }
  let copyText = key;
  if (row) {
    const active = (row.querySelector('.col-active span:last-child') || {}).innerText || '-';
    const staticVal = (row.querySelector('.col-static span:last-child') || {}).innerText || '-';
    const shell = (row.querySelector('.col-shell span:last-child') || {}).innerText || '-';
    const bottom = (row.querySelector('.col-bottom span:last-child') || {}).innerText || '-';
    const socks = (row.querySelector('.col-socks span:last-child') || {}).innerText || '-';
    const shoes = (row.querySelector('.col-shoes span:last-child') || {}).innerText || '-';
    const gloves = (row.querySelector('.col-gloves span:last-child') || {}).innerText || '-';
    const acc = (row.querySelector('.col-acc span:last-child') || {}).innerText || '-';
    const dog = (row.querySelector('.col-dog span:last-child') || {}).innerText || '-';
    copyText = 'Rule context: ' + key.toUpperCase() + '\n------------------------\n\uD83C\uDFC3 Active Layer: ' + active + '\n\u26FA Carry Layer:  ' + staticVal + '\n\uD83D\uDEE1\uFE0F Shell:        ' + shell + '\n\uD83D\uDC56 Bottoms:      ' + bottom + '\n\uD83E\uDDE6 Socks:        ' + socks + '\n\uD83D\uDC5F Shoes:        ' + shoes + '\n\uD83E\uDDE4 Gloves:       ' + gloves + '\n\uD83C\uDF92 Accessories:  ' + acc + '\n\uD83D\uDC15 Dog Gear:     ' + dog;
  }

  const copyFn = window.globalCopyToClipboard || (window.parent && window.parent.globalCopyToClipboard);
  if (copyFn) {
    copyFn(copyText, '\uD83D\uDCCB Rule details copied to clipboard!');
  } else {
    const textArea = document.createElement('textarea');
    textArea.value = copyText;
    document.body.appendChild(textArea);
    textArea.select();
    document.execCommand('copy');
    document.body.removeChild(textArea);
    if (window.globalShowToast) window.globalShowToast('\uD83D\uDCCB Rule details copied to clipboard!');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 8. globalDeleteLogicRuleRow — delete a logic rule row
//    (iframe-aware LT version: uses globalShowDeleteConfirmModal, API.rpc,
//     DOM cleanup, tombstoning via PreferenceManager, soft-update refresh)
// ═══════════════════════════════════════════════════════════════════════════
export function globalDeleteLogicRuleRow(section, key, onComplete) {
  // Normalise: onComplete can be passed as the second arg (v2 signature).
  if (typeof onComplete !== 'function') onComplete = null;

  if (typeof window.globalShowDeleteConfirmModal === 'function') {
    window.globalShowDeleteConfirmModal({
      title: 'Delete Recommendation Rule',
      message: 'Are you sure you want to delete this rule? This cannot be undone.',
      confirmLabel: 'Delete Rule',
      onConfirm: function () {
        _executeDelete();
      }
    });
  }

  function _executeDelete() {
    let doc = document;
    const iframe = document.querySelector('#modal-body iframe');
    if (iframe && iframe.contentDocument) {
      doc = iframe.contentDocument;
    }
    const spinner = doc.getElementById('glm-loading-spinner');
    if (spinner) spinner.classList.remove('hidden');

    window.API.rpc('deleteLogicRule', section, key)
      .then(function () {
        if (spinner) spinner.classList.add('hidden');
        // Soft update: remove the row from DOM immediately
        var rows = doc.querySelectorAll('[data-key="' + key + '"]');
        rows.forEach(function (r) { if (r.parentNode) r.parentNode.removeChild(r); });
        // Tombstone in localStorage to prevent re-import
        try {
          var pm = (typeof window.globalPreferenceManager !== 'undefined' && window.globalPreferenceManager)
                || (window.parent && typeof window.parent.globalPreferenceManager !== 'undefined' && window.parent.globalPreferenceManager);
          if (pm && pm.get && pm.set && pm.KEYS && pm.KEYS.LOGIC_OVERRIDES) {
            var overrides = pm.get(pm.KEYS.LOGIC_OVERRIDES) || {};
            overrides[key] = { __deleted: true, __deletedAt: 'PHASE38' };
            pm.set(pm.KEYS.LOGIC_OVERRIDES, overrides);
          } else {
            var raw = localStorage.getItem('gear_logic_overrides');
            var obj = raw ? JSON.parse(raw) : {};
            obj[key] = { __deleted: true, __deletedAt: 'PHASE38' };
            localStorage.setItem('gear_logic_overrides', JSON.stringify(obj));
          }
        } catch (e) { /* non-critical */ }
        if (typeof globalShowToast === 'function') globalShowToast('Rule deleted successfully.');
        var softUpdate = (window.parent && typeof window.parent.globalSoftUpdate === 'function') ? window.parent.globalSoftUpdate : (typeof window.globalSoftUpdate === 'function' ? window.globalSoftUpdate : null);
        if (softUpdate) {
          softUpdate();
        } else if (window.parent && typeof window.parent.globalProcessMission === 'function') {
          var activeTab = window.parent.localStorage.getItem('last_active_tab') || 'gear';
          window.parent.globalProcessMission(activeTab, true);
        }
        if (typeof window.globalUpdateSelectAllState === 'function') window.globalUpdateSelectAllState();
        if (typeof window.globalUpdateGlmStatsAndFilters === 'function') window.globalUpdateGlmStatsAndFilters();
        window.cachedLogicHtml = null;
        if (typeof onComplete === 'function') {
          try { onComplete(); } catch (_) { /* best-effort callback */ }
        }
      })
      .catch(function (err) {
        if (spinner) spinner.classList.add('hidden');
        if (typeof window.globalShowToast === 'function') window.globalShowToast('Failed to delete rule: ' + ((err && err.message) || err), 'error');
        if (typeof onComplete === 'function') {
          try { onComplete(); } catch (_) {}
        }
      });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 9. globalCopyLogicRuleRow — duplicate a logic rule row via RPC
//    (iframe-aware LT version: uses confirm(), API.rpc('copyLogicRule'),
//     soft-update + stats/filter refresh)
// ═══════════════════════════════════════════════════════════════════════════
export function globalCopyLogicRuleRow(section, key, onComplete) {
  if (typeof onComplete !== 'function') onComplete = null;

  function _executeCopy() {
    const doc = window.globalGetActiveDocument ? window.globalGetActiveDocument() : document;
    const spinner = doc.getElementById('glm-loading-spinner');
    if (spinner) spinner.classList.remove('hidden');

    window.API.rpc('copyLogicRule', section, key)
      .then(function () {
        if (spinner) spinner.classList.add('hidden');
        cachedLogicHtml = null;
        // Invalidate cached rules arrays so the consumer re-fetches fresh data.
        window.cachedLogicRules = undefined;
        window.cachedSleepRules = undefined;
        if (typeof onComplete === 'function') {
          try { onComplete(); } catch (_) {}
        }
        if (typeof window.globalUpdateGlmStatsAndFilters === 'function') {
          window.globalUpdateGlmStatsAndFilters();
        }
        if (typeof globalShowToast === 'function') globalShowToast('Rule duplicated successfully.');
        var softUpdateFn = (window.parent && typeof window.parent.globalSoftUpdate === 'function') ? window.parent.globalSoftUpdate : (typeof window.globalSoftUpdate === 'function' ? window.globalSoftUpdate : null);
        if (softUpdateFn) {
          softUpdateFn();
        } else if (window.parent && typeof window.parent.globalProcessMission === 'function') {
          var activeTab = window.parent.localStorage.getItem('last_active_tab') || 'gear';
          window.parent.globalProcessMission(activeTab, true);
        }
      })
      .catch(function (err) {
        if (spinner) spinner.classList.add('hidden');
        if (typeof window.globalShowToast === 'function') window.globalShowToast('Failed to duplicate rule: ' + ((err && err.message) || err), 'error');
      });
  }

  if (typeof window.globalShowDeleteConfirmModal === 'function') {
    window.globalShowDeleteConfirmModal({
      title: 'Duplicate Rule',
      message: 'Are you sure you want to duplicate this recommendation rule?',
      confirmLabel: 'Duplicate',
      onConfirm: _executeCopy
    });
    return;
  }
  _executeCopy();
}

// ═══════════════════════════════════════════════════════════════════════════
// 10. globalImportDefaultRules — import default rules for a section
// ═══════════════════════════════════════════════════════════════════════════
export function globalImportDefaultRules(section, onComplete) {
  if (typeof onComplete !== 'function') onComplete = null;

  const doc = window.globalGetActiveDocument ? window.globalGetActiveDocument() : document;
  const spinner = doc.getElementById('glm-loading-spinner');
  if (spinner) spinner.classList.remove('hidden');

  window.API.rpc('importDefaultRules', section)
    .then(function () {
      if (spinner) spinner.classList.add('hidden');
      cachedLogicHtml = null;
      // Invalidate cached rules arrays so the consumer re-fetches fresh data.
      // The old path called loadGearLogicManager() which no longer works
      // (logic-manager-root doesn't exist in the new panel architecture).
      window.cachedLogicRules = undefined;
      window.cachedSleepRules = undefined;
      if (typeof onComplete === 'function') {
        try { onComplete(); } catch (_) {}
      }
      if (typeof window.globalUpdateGlmStatsAndFilters === 'function') {
        window.globalUpdateGlmStatsAndFilters();
      }
      if (typeof globalShowToast === 'function') globalShowToast('Default rules imported successfully.');
      if (window.parent && typeof window.parent.globalProcessMission === 'function') {
        var activeTab = window.parent.localStorage.getItem('last_active_tab') || 'gear';
        window.parent.globalProcessMission(activeTab, true);
      }
    })
    .catch(function (err) {
      if (spinner) spinner.classList.add('hidden');
      if (typeof window.globalShowToast === 'function') window.globalShowToast('Failed to import default rules: ' + ((err && err.message) || err), 'error');
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// 11. globalResetCellFromRule — reset a layer cell in a rule row to its default value.
//    (iframe-aware: full cell reconstruction with gear icons + action buttons,
//     data-modified tracking. Extracted faithfully from LT at lines 1598-1718.)
// ═══════════════════════════════════════════════════════════════════════════
export function globalResetCellFromRule(key, layerKey, event) {
  if (event) event.stopPropagation();

  // PR-R4.2: Replace native confirm() with shared confirmation modal.
  // The reset logic below is wrapped in _executeReset so it can be called
  // from both the modal callback and the direct-call fallback.
  function _executeReset() {

  var doc = document;
  var iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }

  var row = doc.getElementById('logic-row-' + key);
  var isSleep = false;
  if (!row) {
    row = doc.getElementById('sleep-logic-row-' + key);
    if (row) isSleep = true;
  }
  if (!row) {
    if (typeof globalShowToast === 'function') globalShowToast('Rule row not found.');
    return;
  }

  var overrideKeyToColClass = isSleep ? {
    pad: 'pad', tent: 'tent', bag: 'bag', base: 'base',
    accessories: 'sleep-acc', dog: 'sleep-dog'
  } : {
    active: 'active', static: 'static', shell: 'shell', bottom: 'bottom',
    socks: 'socks', shoes: 'shoes', gloves: 'gloves',
    accessories: 'acc', dogActive: 'dog'
  };

  var colClass = overrideKeyToColClass[layerKey];
  if (!colClass) {
    if (typeof globalShowToast === 'function') globalShowToast('Unknown layer: ' + layerKey);
    return;
  }

  var cell = row.querySelector('.col-' + colClass);
  if (!cell) {
    if (typeof globalShowToast === 'function') globalShowToast('Layer cell not found.');
    return;
  }

  // ── local helpers ─────────────────────────────────────────────────
  function getGearIcon(val, catKey) {
    return typeof window.globalGetGearIcon === 'function'
      ? window.globalGetGearIcon(val, catKey) : '';
  }

  function getItemText(el) {
    var clone = el.cloneNode(true);
    var actionIcons = clone.querySelector('.gear-action-icons');
    if (actionIcons) actionIcons.remove();
    var text = clone.innerText.trim();
    text = text.replace(/^([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])\s*/g, '').trim();
    return text;
  }

  function getCellValueFromDOM(cEl) {
    var items = Array.from(cEl.querySelectorAll('.tuneable-gear-item')).map(getItemText);
    return items.length > 0 ? items.join(' + ') : '-';
  }

  function getCellDefaultValueFromDOM(cEl) {
    var defaultSpan = cEl.querySelector('span[style*="line-through"]');
    if (defaultSpan) {
      return defaultSpan.innerText.trim();
    }
    return getCellValueFromDOM(cEl);
  }
  // ───────────────────────────────────────────────────────────────────

  var defaultVal = getCellDefaultValueFromDOM(cell);
  var tokens = defaultVal.split(/(?:\s*\+\s*|\s*,\s*|\s+or\s+)/).filter(Boolean);

  var parts;
  if (tokens.length === 0 || defaultVal === '-') {
    parts = '<span class="tuneable-gear-item" onclick="window.globalEditLogicRule(\'' + _escJsAttr(key) + '\', \'' + _escJsAttr(layerKey) + '\')" style="text-decoration:underline; text-decoration-color:rgba(255,255,255,0.2); text-decoration-style:dashed; cursor:pointer; display:inline-block;" title="Click to tune layer">-</span>';
  } else {
    parts = tokens.map(function (t) {
      var icon = getGearIcon(t, layerKey);
      var name = t.trim();
      var nameHtml = _escHtmlText(name);
      var nameJs = _escJsAttr(name);
      return '<span class="tuneable-gear-item" onclick="window.globalEditLogicRule(\'' + _escJsAttr(key) + '\', \'' + _escJsAttr(layerKey) + '\')" style="text-decoration:underline; text-decoration-color:rgba(255,255,255,0.2); text-decoration-style:dashed; cursor:pointer; display:inline-block;" title="Click to tune layer">'
        + icon + ' ' + nameHtml
        + '<span class="gear-action-icons">'
        + '<span class="gear-edit-indicator" title="Tune layer">\u2699\uFE0F</span>'
        + '<span class="gear-delete-btn" onclick="window.globalDeleteGearItemFromRule(\'' + _escJsAttr(key) + '\', \'' + _escJsAttr(layerKey) + '\', \'' + nameJs + '\', event)" title="Remove item">&times;</span>'
        + '</span>'
        + '</span>';
    }).join('<br>');
  }

  cell.innerHTML = '<div class="cell-gear-wrap">'
    + '<span style="opacity:0.7; font-weight:500; font-size:var(--table-font-size, 11px);">' + parts + '</span>'
    + '</div>';

  // Update data-modified attribute
  var rowIsModified = false;
  var colKeys = Object.keys(overrideKeyToColClass);
  colKeys.forEach(function (k) {
    var cClass = overrideKeyToColClass[k];
    var cEl = row.querySelector('.col-' + cClass);
    if (cEl) {
      var hasLineThrough = !!cEl.querySelector('span[style*="line-through"]');
      if (hasLineThrough) {
        rowIsModified = true;
      }
    }
  });
  row.setAttribute('data-modified', rowIsModified ? 'true' : 'false');
  } // close _executeReset

  // PR-R4.2: Use shared confirmation modal instead of native confirm().
  // Falls back to direct execution when the modal isn't available.
  if (typeof window.globalShowDeleteConfirmModal === 'function') {
    window.globalShowDeleteConfirmModal({
      title: 'Reset Layer',
      message: 'Reset this layer to default?',
      confirmLabel: 'Reset',
      onConfirm: _executeReset
    });
    return;
  }
  _executeReset();
}

// ═══════════════════════════════════════════════════════════════════════════
// 12. globalSoftInsertRuleRow — dynamically insert a rule row into the table
//     (iframe-aware: resolves GearLogicManagerComponent + tables across frames)
// ═══════════════════════════════════════════════════════════════════════════
export function globalSoftInsertRuleRow(rule, isSleep) {
  // GLM removed during god-file decomposition. Soft-insert is deferred;
  // always falls through to full reload (loadGearLogicManager).
  if (typeof console !== 'undefined' && console.warn) {
    console.warn('[LOGIC TUNER] Soft-insert deferred — GLM removed. Falling back to full reload.');
  }
  if (typeof window !== 'undefined' && typeof window.loadGearLogicManager === 'function') {
    window.loadGearLogicManager();
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 13. globalSoftCloneRuleRow — clone a rule row with a new target key
// ═══════════════════════════════════════════════════════════════════════════
export function globalSoftCloneRuleRow(sourceKey, targetKey) {
  var doc = document;
  var iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) doc = iframe.contentDocument;

  var sourceRow = doc.getElementById('logic-row-' + sourceKey) || doc.getElementById('sleep-logic-row-' + sourceKey);
  if (!sourceRow) return;

  var clone = sourceRow.cloneNode(true);
  clone.setAttribute('data-key', targetKey);
  clone.id = 'logic-row-' + targetKey;
  // NotFoundError hardening: the reference (nextSibling) must still be a
  // child of the parent — a re-render between query and insert would
  // otherwise throw "Child to insert before is not a child of this node".
  var next = sourceRow.nextSibling;
  if (next && next.parentNode === sourceRow.parentNode) {
    sourceRow.parentNode.insertBefore(clone, next);
  } else {
    sourceRow.parentNode.appendChild(clone);
  }

  if (typeof window.globalUpdateSelectAllState === 'function') window.globalUpdateSelectAllState();
}

// ═══════════════════════════════════════════════════════════════════════════
// 14. globalSoftDeleteBulk — bulk-delete rule rows from DOM + override storage
// ═══════════════════════════════════════════════════════════════════════════
export function globalSoftDeleteBulk(selectedCbs, activeSection) {
  var doc = document;
  var iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) doc = iframe.contentDocument;

  var keysToDelete = [];
  selectedCbs.forEach(function (cb) {
    var row = cb.closest('tr');
    if (row) {
      var key = row.getAttribute('data-key');
      if (key) keysToDelete.push(key);
    }
  });

  // Remove rows from DOM
  keysToDelete.forEach(function (key) {
    var rows = doc.querySelectorAll('[data-key="' + key + '"]');
    rows.forEach(function (r) { if (r.parentNode) r.parentNode.removeChild(r); });
  });

  // Remove from preference overrides
  try {
    var pm = (typeof window.globalPreferenceManager !== 'undefined' && window.globalPreferenceManager)
          || (window.parent && typeof window.parent.globalPreferenceManager !== 'undefined' && window.parent.globalPreferenceManager);
    if (pm && pm.get && pm.set && pm.KEYS && pm.KEYS.LOGIC_OVERRIDES) {
      var overrides = pm.get(pm.KEYS.LOGIC_OVERRIDES) || {};
      keysToDelete.forEach(function (k) { delete overrides[k]; });
      pm.set(pm.KEYS.LOGIC_OVERRIDES, overrides);
    } else {
      var raw = localStorage.getItem('gear_logic_overrides');
      var obj = raw ? JSON.parse(raw) : {};
      keysToDelete.forEach(function (k) { delete obj[k]; });
      localStorage.setItem('gear_logic_overrides', JSON.stringify(obj));
    }
  } catch (e) { /* non-critical */ }

  // Remove from cached rules arrays
  if (window.cachedLogicRules && Array.isArray(window.cachedLogicRules)) {
    window.cachedLogicRules = window.cachedLogicRules.filter(function (r) {
      return keysToDelete.indexOf(r.key) === -1;
    });
  }
  if (window.cachedSleepRules && Array.isArray(window.cachedSleepRules)) {
    window.cachedSleepRules = window.cachedSleepRules.filter(function (r) {
      return keysToDelete.indexOf(r.key) === -1;
    });
  }

  if (typeof window.globalUpdateSelectAllState === 'function') window.globalUpdateSelectAllState();
  if (typeof window.globalUpdateGlmStatsAndFilters === 'function') window.globalUpdateGlmStatsAndFilters();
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
  // Rule CRUD (Phase 134 PR-N)
  window.globalEditLogicRule = window.globalEditLogicRule || globalEditLogicRule;
  window.globalCopyLogicRule = window.globalCopyLogicRule || globalCopyLogicRule;
  window.globalDeleteLogicRuleRow = window.globalDeleteLogicRuleRow || globalDeleteLogicRuleRow;
  window.globalCopyLogicRuleRow = window.globalCopyLogicRuleRow || globalCopyLogicRuleRow;
  window.globalImportDefaultRules = window.globalImportDefaultRules || globalImportDefaultRules;
  window.globalResetCellFromRule = window.globalResetCellFromRule || globalResetCellFromRule;
  window.globalSoftInsertRuleRow = window.globalSoftInsertRuleRow || globalSoftInsertRuleRow;
  window.globalSoftCloneRuleRow = window.globalSoftCloneRuleRow || globalSoftCloneRuleRow;
  window.globalSoftDeleteBulk = window.globalSoftDeleteBulk || globalSoftDeleteBulk;
}
