/**
 * gearDialogs.mjs — Shared dialog functions for gear optimizer & gear closet.
 *
 * Extracted from logicTuner/logicTuner.html and GearLogicManagerComponent.mjs
 * to decouple dialog triggers (Add new rule, Add new item, Swap item, etc.)
 * from the gear components.  All closure dependencies that were previously
 * script-scoped in logicTuner.html (var/function at top level of a classic
 * <script>) are accessed via `window.*` so this module works in both the
 * main page context AND the iframe context.
 *
 * Included in:
 *   - src/components/logicTuner/logicTuner.html  (iframe script block)
 *   - src/views/index-shell.html                 (main page <script type="module">)
 *
 * stripEsmKeywords strips `export` at build time; the bridge at the bottom
 * sets each function on `window` for onclick-handler access.
 */

// ═══════════════════════════════════════════════════════════════════════════
// 1. globalOpenSwapDialog — open the "Swap Item" dialog in the Logic Tuner
// ═══════════════════════════════════════════════════════════════════════════
export function globalOpenSwapDialog(logicKey, logicType, currentItem, fullRuleObject, logicSection, event) {
  if (event) event.stopPropagation();
  // Phase 18.3 — safer iframe-aware openLogicTunerModal lookup.
  // Widened to top window so the modal-opener surfaces even when called
  // from a doubly-nested iframe where the immediate parent's tuner is undefined.
  let tunerFn = (window !== window.parent && window.parent.openLogicTunerModal)
    ? window.parent.openLogicTunerModal
    : window.openLogicTunerModal;
  if (!tunerFn) {
    try {
      if (window.top && typeof window.top.openLogicTunerModal === 'function') {
        tunerFn = window.top.openLogicTunerModal;
      }
    } catch (_) {}
  }
  if (tunerFn) {
    const range = (fullRuleObject && (fullRuleObject.temp || fullRuleObject.minTemp || fullRuleObject.tempText)) || "";
    tunerFn(logicKey, logicType, currentItem, fullRuleObject, range, logicSection);
  } else {
    if (window.globalShowToast) {
      window.globalShowToast("Logic Tuner unavailable in this view — open it from the gear grid instead.", "error");
    }
    // Phase 18.3 — downgraded to debug (toast above already informs user; was flooding dev consoles)
    console.debug("[Phase 18.3] openLogicTunerModal not found — modal not loaded in current context");
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. globalAddGearItemToCellPrompt — open the "Add Item" prompt for a cell
// ═══════════════════════════════════════════════════════════════════════════
export function globalAddGearItemToCellPrompt(key, layerKey, isSleep, fullRuleObject, event) {
  if (fullRuleObject && typeof fullRuleObject.preventDefault === 'function') {
    event = fullRuleObject;
    fullRuleObject = null;
  }
  if (event) event.stopPropagation();

  if (!fullRuleObject) {
    let doc = document;
    const iframe = document.querySelector('#modal-body iframe');
    if (iframe && iframe.contentDocument) {
      doc = iframe.contentDocument;
    }
    const row = doc.getElementById(`logic-row-${key}`) || doc.getElementById(`sleep-logic-row-${key}`);
    if (row) {
      fullRuleObject = {
        key: key,
        activity: row.getAttribute('data-activity') || '',
        temp: row.getAttribute('data-temp') || '',
        loadout: row.getAttribute('data-loadout') || ''
      };
    }
  }

  // Phase 18.3 — safer iframe-aware openLogicTunerModal lookup.
  const tunerFn = (window !== window.parent && window.parent.openLogicTunerModal)
    ? window.parent.openLogicTunerModal
    : window.openLogicTunerModal;
  if (tunerFn) {
    const range = (fullRuleObject && (fullRuleObject.temp || fullRuleObject.minTemp || fullRuleObject.tempText)) || "";
    const activity = (fullRuleObject && (fullRuleObject.activity || fullRuleObject.activityText)) || "";
    tunerFn(key, layerKey, "", fullRuleObject || {}, range, isSleep ? 'sleep' : 'clothing', activity, true);
  } else {
    if (window.globalShowToast) {
      window.globalShowToast("Logic Tuner unavailable in this view — open it from the gear grid instead.", "error");
    }
    console.debug("[Phase 18.3] openLogicTunerModal not found — modal not loaded in current context");
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. globalDeleteGearItemFromRule — remove a gear item from a rule cell
// ═══════════════════════════════════════════════════════════════════════════
export function globalDeleteGearItemFromRule(key, layerKey, itemName, event) {
  if (event) event.stopPropagation();

  function _executeDelete() {
    const doc = document;
  const rows = Array.from(doc.querySelectorAll(`#logic-row-${key}, #sleep-logic-row-${key}`));
  if (rows.length === 0) {
    if (typeof window.globalShowToast === 'function') window.globalShowToast("Rule row not found.");
    return;
  }

  const firstRow = rows[0];
  const isSleep = firstRow.id.startsWith('sleep-logic-row-');

  const overrideKeyToColClass = isSleep ? {
    pad: 'pad', tent: 'tent', bag: 'bag', base: 'base',
    accessories: 'sleep-acc', dog: 'sleep-dog'
  } : {
    active: 'active', static: 'static', shell: 'shell', bottom: 'bottom',
    socks: 'socks', shoes: 'shoes', gloves: 'gloves',
    accessories: 'acc', dogActive: 'dog'
  };

  const colClass = overrideKeyToColClass[layerKey];
  const colKeys = Object.keys(overrideKeyToColClass);
  const logisticsColor = (window.APP_CONSTANTS && window.APP_CONSTANTS.GEAR_CATEGORIES && window.APP_CONSTANTS.GEAR_CATEGORIES['logistics'] && window.APP_CONSTANTS.GEAR_CATEGORIES['logistics'].color) || '#ff9f43';

  const getItemText = (el) => {
    const clone = el.cloneNode(true);
    const actionIcons = clone.querySelector('.gear-action-icons');
    if (actionIcons) actionIcons.remove();
    let text = clone.innerText.trim();
    text = text.replace(/^([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])\s*/g, '').trim();
    return text;
  };

  const getCellValueFromDOM = (cEl) => {
    const items = Array.from(cEl.querySelectorAll('.tuneable-gear-item')).map(getItemText);
    return items.length > 0 ? items.join(' + ') : '-';
  };

  const getCellDefaultValueFromDOM = (cEl) => {
    const wrap = cEl.querySelector('.cell-gear-wrap');
    if (wrap && wrap.getAttribute('data-default-val')) {
      return wrap.getAttribute('data-default-val');
    }
    const defaultSpan = cEl.querySelector('span[style*="line-through"]');
    if (defaultSpan) {
      return defaultSpan.innerText.trim();
    }
    return getCellValueFromDOM(cEl);
  };

  // Calculate changes based on the first matched row
  const firstCell = firstRow.querySelector(`.col-${colClass}`);
  if (!firstCell) {
    if (typeof window.globalShowToast === 'function') window.globalShowToast("Layer cell not found.");
    return;
  }

  const defaultVal = getCellDefaultValueFromDOM(firstCell);
  const currentItems = Array.from(firstCell.querySelectorAll('.tuneable-gear-item')).map(getItemText);
  const updatedItems = currentItems.filter(item => item.toLowerCase() !== itemName.toLowerCase());
  const updatedStr = updatedItems.length > 0 ? updatedItems.join(' + ') : '-';
  const cellIsModified = (updatedStr !== defaultVal);

  let parts;
  const plusBtn = `<span class="gear-add-item-btn" onclick="window.globalAddGearItemToCellPrompt('${key}', '${layerKey}', ${isSleep}, event)" title="Add item to this cell" style="cursor:pointer; color:var(--success,#10b981); font-weight:bold; flex-shrink:0;">➕</span>`;

  if (updatedItems.length === 0) {
    parts = `<span class="tuneable-gear-item" onclick="window.globalOpenSwapDialog('${key}', '${layerKey}', '-', {}, '${isSleep ? 'sleep' : 'clothing'}', event)" style="text-decoration:underline; text-decoration-color:var(--accent,#06b6d4); cursor:pointer; display:inline-block;" title="Click to swap item">-</span>`;
  } else {
    parts = updatedItems.map(t => {
      const originalEl = Array.from(firstCell.querySelectorAll('.tuneable-gear-item')).find(el => getItemText(el).toLowerCase() === t.toLowerCase());
      let icon = '';
      if (originalEl) {
        const clone = originalEl.cloneNode(true);
        const actionIcons = clone.querySelector('.gear-action-icons');
        if (actionIcons) actionIcons.remove();
        const text = clone.innerText.trim();
        const match = text.match(/^([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/);
        icon = match ? match[1] : '';
      }
      if (!icon) {
        icon = '👕';
      }
      const name = t.trim();
      const cleanNameText = name.replace(/'/g, "\\'");
      return `<span class="tuneable-gear-item" onclick="window.globalOpenSwapDialog('${key}', '${layerKey}', '${cleanNameText}', {}, '${isSleep ? 'sleep' : 'clothing'}', event)" style="text-decoration:underline; text-decoration-color:var(--accent,#06b6d4); cursor:pointer; display:inline-block;" title="Click to swap item">` +
        `${icon} ${name}` +
        `<span class="gear-action-icons">` +
        `<span class="gear-delete-btn" onclick="window.globalDeleteGearItemFromRule('${key}', '${layerKey}', '${cleanNameText}', event)" role="button" tabindex="0" aria-label="Remove item" title="Remove item">&times;</span>` +
        `</span>` +
        `</span>`;
    }).join('<br>');
  }

  const cellHtml = `<div class="cell-gear-wrap" data-default-val="${defaultVal.replace(/"/g, '&quot;')}" style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:6px;">` +
    `<span style="opacity:${cellIsModified ? '1' : '0.7'}; font-weight:500; font-size:var(--table-font-size, 11px);${cellIsModified ? ' color:' + logisticsColor + ';' : ''}">${parts}</span>` +
    `${plusBtn}` +
    `</div>`;

  // Apply the innerHTML update and modifications to ALL matching rows in the DOM
  let finalRowIsModified = false;
  let cleanedClothingState = {};

  rows.forEach(row => {
    const cellToUpdate = row.querySelector(`.col-${colClass}`);
    if (cellToUpdate) {
      cellToUpdate.innerHTML = cellHtml;
    }

    let rowIsModified = false;
    colKeys.forEach(k => {
      const cClass = overrideKeyToColClass[k];
      const cEl = row.querySelector(`.col-${cClass}`);
      if (cEl) {
        const textEl = cEl.querySelector('span[style*="color"]');
        if (textEl) {
          rowIsModified = true;
        }
      }
    });

    // Phase 14 — data-modified attribute removed.
    if (row === firstRow) {
      finalRowIsModified = rowIsModified;
    }

    let rowBg = '#0b1021';
    const a = (row.getAttribute('data-activity') || '').toLowerCase();
    if (isSleep) {
      const tbody = row.parentNode;
      const index = Array.from(tbody.querySelectorAll('.logic-row')).indexOf(row);
      rowBg = index % 2 === 0 ? '#111526' : '#0b1021';
    } else {
      if (a.includes('walk')) rowBg = '#0c1626';
      else if (a.includes('hik')) rowBg = '#091c14';
      else if (a.includes('run')) rowBg = '#220f12';
      else if (a.includes('bike') || a.includes('cycl')) rowBg = '#1c160c';
      else if (a.includes('trek')) rowBg = '#140c1d';
      else if (a.includes('camp')) rowBg = '#1f1309';
      else if (a.includes('climb')) rowBg = '#15171a';
    }
    row.style.background = rowBg;

    const activityStr = row.getAttribute('data-activity') || '';
    const tempStr = row.getAttribute('data-temp') || '';
    const loadoutStr = row.getAttribute('data-loadout') || '';
    const cellValues = colKeys.map(k => {
      const cClass = overrideKeyToColClass[k];
      const cEl = row.querySelector(`.col-${cClass}`);
      return cEl ? getCellValueFromDOM(cEl) : '';
    }).join(' ');
    row.setAttribute('data-search', `${activityStr} ${tempStr} ${loadoutStr} ${cellValues}`.toLowerCase());
  });

  // Compute final cleaned clothing state for logic override
  colKeys.forEach(k => {
    const cClass = overrideKeyToColClass[k];
    const cEl = firstRow.querySelector(`.col-${cClass}`);
    if (cEl) {
      cleanedClothingState[k] = getCellValueFromDOM(cEl);
    } else {
      cleanedClothingState[k] = '-';
    }
  });

  // Phase 38 PR-N (ghost-row fix). Always persist cleanedClothingState.
  if (window.globalPreferenceManager) {
    const logicOverrides = window.globalPreferenceManager.get(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
    logicOverrides[key] = cleanedClothingState;
    window.globalPreferenceManager.set(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
  } else if (window.parent && window.parent.globalPreferenceManager) {
    const logicOverrides = window.parent.globalPreferenceManager.get(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
    logicOverrides[key] = cleanedClothingState;
    window.parent.globalPreferenceManager.set(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
  } else {
    try {
      const current = JSON.parse(localStorage.getItem('gear_logic_overrides') || '{}');
      current[key] = cleanedClothingState;
      localStorage.setItem('gear_logic_overrides', JSON.stringify(current));
    } catch (e) {
      console.error("Failed to write to localStorage fallback:", e);
    }
  }

  let rootContainer = document.getElementById('logic-manager-root');
  if (!rootContainer) {
    const iframeEl = document.querySelector('#modal-body iframe');
    if (iframeEl) rootContainer = iframeEl.contentDocument.getElementById('logic-manager-root');
  }
  if (rootContainer) {
    // Phase 133 PR-N — use window.cachedLogicHtml since we may be in a module context
    if (typeof window.cachedLogicHtml !== 'undefined') {
      window.cachedLogicHtml = rootContainer.innerHTML;
    } else if (typeof cachedLogicHtml !== 'undefined') {
      cachedLogicHtml = rootContainer.innerHTML;
    }
  }

  const spinner = doc.getElementById('glm-loading-spinner');
  if (spinner) spinner.classList.remove('hidden');

  if (!finalRowIsModified) {
    window.API.rpc('resetGearOverride', isSleep ? 'sleep' : 'clothing', key)
      .then(() => {
        if (spinner) spinner.classList.add('hidden');
        if (typeof window.globalShowToast === 'function') window.globalShowToast(`Removed "${itemName}" successfully.`);
      })
      .catch(err => {
        if (spinner) spinner.classList.add('hidden');
        console.error("Reset override error:", err);
      });
  } else {
    window.API.rpc('updateGearOverride', isSleep ? 'sleep' : 'clothing', key, cleanedClothingState)
      .then(() => {
        if (spinner) spinner.classList.add('hidden');
        if (typeof window.globalShowToast === 'function') window.globalShowToast(`Removed "${itemName}" successfully.`);
      })
      .catch(err => {
        if (spinner) spinner.classList.add('hidden');
        console.error("Update override error:", err);
      });
  }
  } // end _executeDelete

  if (typeof window.globalShowDeleteConfirmModal === 'function') {
    window.globalShowDeleteConfirmModal({
      title: 'Remove item from rule?',
      message: '"' + itemName + '" will be removed from this packing rule.',
      items: [{ name: itemName, emoji: '🗑️' }],
      confirmLabel: 'Remove',
      onConfirm: _executeDelete
    });
  } else if (confirm('Remove "' + itemName + '" from this rule?')) {
    _executeDelete();
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. globalAddNewLogicRulePrompt — prompt to add a new logic rule
// ═══════════════════════════════════════════════════════════════════════════
export function globalAddNewLogicRulePrompt(section, initialActivity, onComplete) {
  if (initialActivity === undefined || typeof initialActivity === 'function') {
    // If initialActivity is actually a function, it's the onComplete callback (v2 signature)
    onComplete = initialActivity;
    initialActivity = null;
  }
  if (onComplete !== undefined && typeof onComplete !== 'function') onComplete = null;
  console.log("[LOGIC TUNER] globalAddNewLogicRulePrompt called | section:", section, "| initialActivity:", initialActivity, "| hasOnComplete:", !!onComplete);
  let doc = document;
  const iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }
  const isSleep = section === 'sleep';
  const initialGear = isSleep
    ? { pad: '-', tent: '-', bag: '-', base: '-', accessories: '-', dog: '-' }
    : { active: '-', static: '-', shell: '-', bottom: '-', socks: '-', shoes: '-', gloves: '-', accessories: '-', dog: '-' };

  // Resolve safeGetPreviewFn — it's defined as a function in logicTuner.html's
  // classic <script>, so it lives on window. Fall back to the local scope
  // (for when this module is inlined into logicTuner.html's own scope).
  var _safeGetPreviewFn = (typeof window.safeGetPreviewFn === 'function' && window.safeGetPreviewFn)
                       || (typeof safeGetPreviewFn === 'function' && safeGetPreviewFn)
                       || null;
  // If not available via window or local, attempt the cross-realm lookup inline
  if (!_safeGetPreviewFn) {
    _safeGetPreviewFn = function() {
      try { if (typeof window.globalShowGearPreview === 'function') return window.globalShowGearPreview; } catch (_) {}
      try { var f = document.querySelector('#modal-body iframe'); if (f && f.contentWindow && typeof f.contentWindow.globalShowGearPreview === 'function') return f.contentWindow.globalShowGearPreview; } catch (_) {}
      try { if (window.parent && typeof window.parent.globalShowGearPreview === 'function') return window.parent.globalShowGearPreview; } catch (_) {}
      try { if (window.top && typeof window.top.globalShowGearPreview === 'function') return window.top.globalShowGearPreview; } catch (_) {}
      return null;
    };
  }

  var previewFn = _safeGetPreviewFn();
  if (typeof previewFn === 'function') {
    previewFn({
      key: 'new_rule',
      isSleep: isSleep,
      activityText: isSleep ? 'All' : (initialActivity || 'All'),
      tempText: 'any',
      gear: initialGear,
      isEditable: true,
      isNew: true,
      loadout: isSleep ? (initialActivity || 'comfort') : 'comfort',
      onSave: function(newGear, newAct, newTemp, newLoadout, savedIsSleep) {
        const checkSleep = (savedIsSleep !== undefined) ? !!savedIsSleep : (newGear.pad !== undefined);
        const activeRules = checkSleep
          ? (window.cachedSleepRules || (window.parent && window.parent.cachedSleepRules) || [])
          : (window.cachedLogicRules || (window.parent && window.parent.cachedLogicRules) || []);

        const isDuplicate = activeRules.some(function(r) {
          const ruleAct = (r.activity || '').toLowerCase().trim();
          const payloadAct = (newAct || '').toLowerCase().trim();
          const ruleTemp = (r.temp || '').toLowerCase().trim();
          const payloadTemp = (newTemp || '').toLowerCase().trim();
          const ruleLoadout = (r.loadout || '').toLowerCase().trim();
          const payloadLoadout = (newLoadout || '').toLowerCase().trim();
          return ruleAct === payloadAct && ruleTemp === payloadTemp && ruleLoadout === payloadLoadout;
        });

        if (isDuplicate) {
          if (typeof window.globalShowToast === 'function') window.globalShowToast('A rule for Activity "' + newAct + '", Temp Range "' + newTemp + '", and Mode/Loadout "' + newLoadout + '" already exists.', 'error');
          return;
        }

        console.log("[LOGIC TUNER] ========== onSave CALLED ==========");
        console.log("[LOGIC TUNER] onSave called. Gear:", JSON.stringify(newGear), "Activity:", newAct, "Temp:", newTemp, "Loadout:", newLoadout, "isSleep:", savedIsSleep);
        const ruleSection = checkSleep ? 'sleep' : 'clothing';
        console.log("[LOGIC TUNER] Saving rule to section:", ruleSection);
        const spinner = doc.getElementById('glm-loading-spinner');
        console.log("[LOGIC TUNER] Spinner found:", !!spinner, "| doc is main document?", doc === document);
        if (spinner) spinner.classList.remove('hidden');

        const rpcPayload = { activity: newAct, temp: newTemp, loadout: newLoadout };
        // Merge newGear properties
        for (var gk in newGear) { if (newGear.hasOwnProperty(gk)) rpcPayload[gk] = newGear[gk]; }
        console.log("[LOGIC TUNER] Calling window.API.rpc('addLogicRule') with payload:", JSON.stringify(rpcPayload));

        // Show the nice modal loading overlay (mirrors the bulk-delete UX).
        if (typeof window.globalShowGlmActionOverlay === 'function') {
          window.globalShowGlmActionOverlay('\u2795 Adding new rule...', 'glm-add-rule-loading-overlay');
        }

        window.API.rpc('addLogicRule', ruleSection, rpcPayload)
          .then(function() {
            console.log("[LOGIC TUNER] ========== addLogicRule RPC SUCCESS ==========");
            if (spinner) spinner.classList.add('hidden');
            if (typeof window.globalHideGlmActionOverlay === 'function') {
              window.globalHideGlmActionOverlay('glm-add-rule-loading-overlay');
            }
            // Invalidate cache — use window.cachedLogicHtml when in module context
            if (typeof window.cachedLogicHtml !== 'undefined') {
              window.cachedLogicHtml = null;
            } else if (typeof cachedLogicHtml !== 'undefined') {
              cachedLogicHtml = null;
            }
            // ── Soft refresh: insert the new row in place instead of
            //    rebuilding the whole modal. Avoids scroll-position loss
            //    and the innerHTML flash. ──
            const isSleepRule = savedIsSleep !== undefined ? !!savedIsSleep : (newGear.pad !== undefined);
            newGear.key = newGear.key || (typeof window.globalBuildRuleKey === 'function' ? window.globalBuildRuleKey(newGear.activity || 'All', newGear.temp || 'any', newGear.loadout || 'comfort') : (newGear.key || null));
            // Soft refresh: try the in-place insert. If the helper is missing
            // OR it returns falsy, degrade to a full reload.
            let softInsertSuccess = false;
            try {
              if (typeof window.globalSoftInsertRuleRow === 'function') {
                softInsertSuccess = window.globalSoftInsertRuleRow(newGear, isSleepRule);
              }
            } catch (e) {
              console.error("[LOGIC TUNER] soft-insert threw — falling back to full reload:", e);
              softInsertSuccess = false;
            }
            if (softInsertSuccess) {
              if (typeof window.globalUpdateGlmStatsAndFilters === 'function') window.globalUpdateGlmStatsAndFilters();
            } else {
              // Try window.loadGearLogicManager first (module context), then bare (classic script context)
              var _loadFn = window.loadGearLogicManager || (typeof loadGearLogicManager === 'function' && loadGearLogicManager);
              if (typeof _loadFn === 'function') {
                console.warn("[LOGIC TUNER] soft-insert missing or returned falsy — falling back to full reload");
                _loadFn();
              } else {
                console.warn("[LOGIC TUNER] No refresh path available after addLogicRule");
              }
            }
            // Append to in-memory cache so subsequent edits/sorts see it
            const targetCacheAdd = isSleepRule
              ? (window.cachedSleepRules || (window.parent && window.parent.cachedSleepRules) || [])
              : (window.cachedLogicRules || (window.parent && window.parent.cachedLogicRules) || []);
            if (Array.isArray(targetCacheAdd)) targetCacheAdd.push(newGear);
            // Persist the array reference back to window so readers find the new rule.
            // If the cache didn't exist yet (|| [] created a temporary array), this
            // assigns the live array to window so _getCachedRules picks it up.
            if (isSleepRule) {
              if (!window.cachedSleepRules && !(window.parent && window.parent.cachedSleepRules)) {
                window.cachedSleepRules = targetCacheAdd;
              }
            } else {
              if (!window.cachedLogicRules && !(window.parent && window.parent.cachedLogicRules)) {
                window.cachedLogicRules = targetCacheAdd;
              }
            }
            if (typeof window.globalShowToast === 'function') window.globalShowToast("✅ New recommendation rule created!");
            if (typeof onComplete === 'function') {
              try { onComplete(); } catch (_) { /* best-effort callback */ }
            }

            // Soft refresh calculations
            try {
              const processMissionFn = (window.parent && typeof window.parent.globalProcessMission === 'function') ? window.parent.globalProcessMission : (typeof window.globalProcessMission === 'function' ? window.globalProcessMission : null);
              if (processMissionFn) {
                console.log("[LOGIC TUNER] Calling globalProcessMission()");
                const activeTab = (window.parent ? window.parent.localStorage.getItem('last_active_tab') : null) || localStorage.getItem('last_active_tab') || 'gear';
                processMissionFn(activeTab, true);
              } else {
                console.log("[LOGIC TUNER] globalProcessMission is not available");
              }
            } catch (e) {
              console.warn("[LOGIC TUNER] Error calling processMissionFn:", e);
            }
            try {
              const softUpdateFn = (window.parent && typeof window.parent.globalSoftUpdate === 'function') ? window.parent.globalSoftUpdate : (typeof window.globalSoftUpdate === 'function' ? window.globalSoftUpdate : null);
              if (softUpdateFn) {
                console.log("[LOGIC TUNER] Calling softUpdateFn()");
                softUpdateFn();
              } else {
                console.log("[LOGIC TUNER] softUpdateFn not found");
              }
            } catch (e) {
              console.warn("[LOGIC TUNER] Error calling softUpdateFn:", e);
            }
            console.log("[LOGIC TUNER] ========== onSave flow COMPLETE ==========");
          })
          .catch(function(err) {
            console.error("[LOGIC TUNER] ========== addLogicRule RPC FAILED ==========");
            console.error("[LOGIC TUNER] addLogicRule RPC failed:", err);
            if (spinner) spinner.classList.add('hidden');
            if (typeof window.globalHideGlmActionOverlay === 'function') {
              window.globalHideGlmActionOverlay('glm-add-rule-loading-overlay');
            }
            if (typeof window.globalShowToast === 'function') window.globalShowToast('Failed to create rule: ' + ((err && err.message) || err), 'error');
          });
      }
    });
  } else {
    console.error("[LOGIC TUNER] globalShowGearPreview is not loaded. Cannot open the new-rule preview.");
    if (typeof window.globalShowToast === 'function') window.globalShowToast("The new-rule preview is unavailable right now. Please reload the app and try again.");
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. globalShowRowPreview — show a row preview / edit dialog
// ═══════════════════════════════════════════════════════════════════════════
export function globalShowRowPreview(key, isSleep, event, isEditable) {
  if (isEditable === undefined) isEditable = true;
  if (event) event.stopPropagation();

  let doc = document;
  const iframe = document.querySelector('#modal-body iframe');
  if (iframe && iframe.contentDocument) {
    doc = iframe.contentDocument;
  }

  let row = null;
  if (event && event.target) {
    row = event.target.closest('tr');
  }
  if (!row) {
    const rowId = isSleep ? 'sleep-logic-row-' + key : 'logic-row-' + key;
    row = doc.getElementById(rowId);
  }
  // Fallback: if no old DOM row exists (e.g. GearOptimizerPanel), read the
  // rule from the in-memory cached arrays. This makes hotspot clicks work
  // in contexts where the old table-based Logic Tuner DOM is absent.
  var _cachedRule = null;
  if (!row) {
    var _rules = isSleep
      ? (window.cachedSleepRules || (window.parent && window.parent.cachedSleepRules))
      : (window.cachedLogicRules || (window.parent && window.parent.cachedLogicRules));
    if (_rules && Array.isArray(_rules)) {
      for (var _ri = 0; _ri < _rules.length; _ri++) {
        if (_rules[_ri].key === key) { _cachedRule = _rules[_ri]; break; }
      }
    }
  }
  if (!row && !_cachedRule) return;

  const tempText = _cachedRule
    ? (_cachedRule.temp || 'any')
    : (row.getAttribute('data-temp') || 'any');
  const tempStyles = _cachedRule
    ? ''
    : (row.querySelector('.badge-temp') ? row.querySelector('.badge-temp').getAttribute('style') || '' : '');

  let activityText = '';
  let activityStyles = '';
  let loadout = 'comfort';

  if (isSleep) {
    loadout = _cachedRule
      ? (_cachedRule.loadout || 'comfort')
      : (row.getAttribute('data-loadout') || 'comfort');
    activityText = loadout;
    activityStyles = _cachedRule
      ? ''
      : (row.querySelector('.badge-activity') ? row.querySelector('.badge-activity').getAttribute('style') || '' : '');
  } else {
    activityText = _cachedRule
      ? (_cachedRule.activity || 'All')
      : (row.getAttribute('data-activity') || 'All');
    activityStyles = _cachedRule
      ? ''
      : (row.querySelector('.badge-activity') ? row.querySelector('.badge-activity').getAttribute('style') || '' : '');
  }

  function getCellCleanValue(cell) {
    if (!cell) return '-';
    const items = Array.from(cell.querySelectorAll('.tuneable-gear-item'));
    if (items.length > 0) {
      return items.map(function(el) {
        const clone = el.cloneNode(true);
        const ai = clone.querySelector('.gear-action-icons');
        if (ai) ai.remove();
        return clone.innerText.trim();
      }).join(' + ');
    }
    return '-';
  }

  let gear = {};
  if (_cachedRule) {
    // Build gear from the cached rule (GearOptimizerPanel path — no DOM rows).
    var _cols = isSleep
      ? ['tent','pad','bag','base','accessories','dog']
      : ['active','static','shell','bottom','socks','shoes','gloves','accessories','dog'];
    for (var _ci = 0; _ci < _cols.length; _ci++) {
      gear[_cols[_ci]] = (_cachedRule[_cols[_ci]] || '-').toString();
    }
  } else if (isSleep) {
    gear = {
      tent: getCellCleanValue(row.querySelector('.col-tent')),
      pad: getCellCleanValue(row.querySelector('.col-pad')),
      bag: getCellCleanValue(row.querySelector('.col-bag')),
      base: getCellCleanValue(row.querySelector('.col-base')),
      accessories: getCellCleanValue(row.querySelector('.col-sleep-acc')),
      dog: getCellCleanValue(row.querySelector('.col-sleep-dog'))
    };
  } else {
    gear = {
      active: getCellCleanValue(row.querySelector('.col-active')),
      static: getCellCleanValue(row.querySelector('.col-static')),
      shell: getCellCleanValue(row.querySelector('.col-shell')),
      bottom: getCellCleanValue(row.querySelector('.col-bottom')),
      socks: getCellCleanValue(row.querySelector('.col-socks')),
      shoes: getCellCleanValue(row.querySelector('.col-shoes')),
      gloves: getCellCleanValue(row.querySelector('.col-gloves')),
      accessories: getCellCleanValue(row.querySelector('.col-acc')),
      dog: getCellCleanValue(row.querySelector('.col-dog'))
    };
  }

  // Resolve safeGetPreviewFn — same pattern as globalAddNewLogicRulePrompt
  var _safeGetPreviewFn = (typeof window.safeGetPreviewFn === 'function' && window.safeGetPreviewFn)
                       || (typeof safeGetPreviewFn === 'function' && safeGetPreviewFn)
                       || null;
  if (!_safeGetPreviewFn) {
    _safeGetPreviewFn = function() {
      try { if (typeof window.globalShowGearPreview === 'function') return window.globalShowGearPreview; } catch (_) {}
      try { var f = document.querySelector('#modal-body iframe'); if (f && f.contentWindow && typeof f.contentWindow.globalShowGearPreview === 'function') return f.contentWindow.globalShowGearPreview; } catch (_) {}
      try { if (window.parent && typeof window.parent.globalShowGearPreview === 'function') return window.parent.globalShowGearPreview; } catch (_) {}
      try { if (window.top && typeof window.top.globalShowGearPreview === 'function') return window.top.globalShowGearPreview; } catch (_) {}
      return null;
    };
  }

  var previewFn = _safeGetPreviewFn();
  if (previewFn) {
    previewFn({
      key: key,
      isSleep: isSleep,
      activityText: activityText,
      tempText: tempText,
      activityStyles: activityStyles,
      tempStyles: tempStyles,
      gear: gear,
      isEditable: isEditable,
      loadout: loadout,
      onSave: function(updatedGear, newAct, newTemp, newLoadout) {
        const spinner = doc.getElementById('glm-loading-spinner');
        if (spinner) spinner.classList.remove('hidden');

        // Save overrides to client localStorage
        if (window.globalPreferenceManager) {
          const logicOverrides = window.globalPreferenceManager.get(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
          logicOverrides[key] = updatedGear;
          window.globalPreferenceManager.set(window.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
        } else if (window.parent && window.parent.globalPreferenceManager) {
          const logicOverrides = window.parent.globalPreferenceManager.get(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, {});
          logicOverrides[key] = updatedGear;
          window.parent.globalPreferenceManager.set(window.parent.globalPreferenceManager.KEYS.LOGIC_OVERRIDES, logicOverrides);
        } else {
          try {
            const current = JSON.parse(localStorage.getItem('gear_logic_overrides') || '{}');
            current[key] = updatedGear;
            localStorage.setItem('gear_logic_overrides', JSON.stringify(current));
          } catch (e) {
            console.error("Failed to write to localStorage fallback:", e);
          }
        }

        window.API.rpc('updateGearOverride', isSleep ? 'sleep' : 'clothing', key, updatedGear)
          .then(function() {
            if (spinner) spinner.classList.add('hidden');
            // Invalidate cache
            if (typeof window.cachedLogicHtml !== 'undefined') {
              window.cachedLogicHtml = null;
            } else if (typeof cachedLogicHtml !== 'undefined') {
              cachedLogicHtml = null;
            }
            var _loadFn = window.loadGearLogicManager || (typeof loadGearLogicManager === 'function' && loadGearLogicManager);
            if (typeof _loadFn === 'function') {
              _loadFn();
            }
            // Update in-memory cached rules so consumers (e.g. GearOptimizerPanel)
            // see the new gear values immediately without a full re-fetch.
            // NOTE: _targetCache is a SHARED array reference (returned by
            // _getCachedRules). Mutating it in-place is safe because all
            // consumers read the same reference. If _getCachedRules ever
            // returns a copy, this mutation must be moved to the source.
            var _targetCache = isSleep
              ? (window.cachedSleepRules || (window.parent && window.parent.cachedSleepRules))
              : (window.cachedLogicRules || (window.parent && window.parent.cachedLogicRules));
            if (_targetCache && Array.isArray(_targetCache)) {
              for (var _ui = 0; _ui < _targetCache.length; _ui++) {
                if (_targetCache[_ui].key === key) {
                  for (var _gk in updatedGear) {
                    if (updatedGear.hasOwnProperty(_gk)) _targetCache[_ui][_gk] = updatedGear[_gk];
                  }
                  if (newAct !== undefined) _targetCache[_ui].activity = newAct;
                  if (newTemp !== undefined) _targetCache[_ui].temp = newTemp;
                  if (newLoadout !== undefined) _targetCache[_ui].loadout = newLoadout;
                  break;
                }
              }
            }
            if (typeof window.globalShowToast === 'function') window.globalShowToast("✅ Recommendation updated successfully!");
            // Trigger GearOptimizerPanel soft-refresh so the user sees updated data
            // immediately without a full page reload.
            if (typeof window._triggerGopRefresh === 'function') {
              try { window._triggerGopRefresh(); } catch (_) {}
            } else if (window.parent && typeof window.parent._triggerGopRefresh === 'function') {
              try { window.parent._triggerGopRefresh(); } catch (_) {}
            }
            // Soft refresh parent calculations
            if (window.parent && typeof window.parent.globalProcessMission === 'function') {
              const activeTab = window.parent.localStorage.getItem('last_active_tab') || 'gear';
              window.parent.globalProcessMission(activeTab, true);
            }
          })
          .catch(function(err) {
            if (spinner) spinner.classList.add('hidden');
            if (typeof window.globalShowToast === 'function') window.globalShowToast('Failed to save changes: ' + ((err && err.message) || err), 'error');
          });
      }
    });
  } else {
    console.error("globalShowGearPreview is not loaded.");
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Bridge: set on window for onclick handlers
// ═══════════════════════════════════════════════════════════════════════════
if (typeof window !== 'undefined') {
  window.globalOpenSwapDialog = globalOpenSwapDialog;
  window.globalAddGearItemToCellPrompt = globalAddGearItemToCellPrompt;
  window.globalDeleteGearItemFromRule = globalDeleteGearItemFromRule;
  window.globalAddNewLogicRulePrompt = globalAddNewLogicRulePrompt;
  window.globalShowRowPreview = globalShowRowPreview;
}
