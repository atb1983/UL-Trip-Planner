/** Shared custom activity pack inspector panel. */
// Persistence contract shared across the Trip Designer + ActivitiesConfigPanel:
// the custom activity is ONE store with ONE writer — js/custom-activity.mjs, reached
// through its frozen `window.CustomActivity` bridge. This panel neither reads nor
// writes any key itself; the legacy flat pair it used to own belongs to that module,
// which also owns the one-way migration off them.

var CUSTOM_PACK_INTENSITY_META = {
  low:     { label: 'LOW',      flavor: '🐢 Gentle' },
  mod:     { label: 'MEDIUM',   flavor: '🚶 Balanced' },
  high:    { label: 'HIGH',     flavor: '🏃 Hard' },
  veryHigh: { label: 'VERY HIGH', flavor: '🏃‍➡️ Very hard' }
};

// The ONE reader (js/custom-activity.mjs), through its frozen bridge — this panel is
// an INLINED include and cannot `import` (PR-SEP-91). Resolved AT CALL TIME.
//
// This used to read the two flat keys directly, which after the migration is not a
// shortcut but a bug: the writer clears the flat pair, so a panel still reading it
// would report "no custom activity" immediately after a successful save.
function _packCurrent() {
  if (typeof window === 'undefined' || !window.CustomActivity
      || typeof window.CustomActivity.read !== 'function') return null;
  return window.CustomActivity.read();
}
// `_packSet` / `_packRemove` are DELETED, not merely unused. They were the second
// writer D20 describes, and they survived the migration as dead code — which is the
// more dangerous form, because the next editor sees a ready-made storage helper in
// this file and the duplicate writer is one line away from coming back. The only
// writer of this fact is `window.CustomActivity.save` (js/custom-activity.mjs).

// Escape the user-controlled name for safe HTML output at the boundary.
function _packEscapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _capT(key, fb) {
  try { if (typeof window !== 'undefined' && window.globalT) { var v = window.globalT(key, fb); if (v != null && v !== key) return v; } } catch (_) {}
  return fb || key;
}
function _capTf(key, fb, vars) {
  var s = _capT(key, fb);
  if (vars) for (var k in vars) if (Object.prototype.hasOwnProperty.call(vars, k)) s = String(s).split('{' + k + '}').join(String(vars[k]));
  return s;
}

/** Saved active pill shown above the create form. */
function _packBuildSaved(hasCustom, name, intensity) {
  if (!hasCustom) return '';
  var meta = CUSTOM_PACK_INTENSITY_META[intensity] || CUSTOM_PACK_INTENSITY_META.mod;
  return '' +
    '<div class="act-cfg-custom-pill" id="actpack-saved-pill">' +
      '<span class="act-cfg-custom-pill-ico" aria-hidden="true">✏️</span>' +
      '<span class="act-cfg-custom-pill-name" id="actpack-saved-name">' + _packEscapeHtml(name) + '</span>' +
      '<span class="act-cfg-custom-pill-int act-cfg-custom-pill-int--' + intensity + '">' + meta.label + '</span>' +
      '<button type="button" class="act-cfg-custom-pill-edit" id="actpack-begin-edit" aria-label="' + _packEscapeHtml(_capT('panel.customActivityPack.editAria', 'Edit custom activity')) + '" title="' + _packEscapeHtml(_capT('panel.customActivityPack.editAria', 'Edit custom activity')) + '">✏️</button>' +
      '<button type="button" class="act-cfg-custom-pill-del" id="actpack-remove-btn" aria-label="' + _packEscapeHtml(_capT('panel.customActivityPack.removeAria', 'Remove custom activity')) + '" title="' + _packEscapeHtml(_capT('panel.customActivityPack.removeAria', 'Remove custom activity')) + '">' + ((window.UL_ICONS || {}).svgTrash || '') + '</button>' +
    '</div>';
}

/** The create/edit form (hidden when a saved pill is active). */
function _packBuildForm(nameValue, intensityValue, hasCustom) {
  return '' +
    '<div class="act-cfg-custom-form td-custom-pack-form" id="actpack-form"' + (hasCustom ? ' hidden' : '') + '>' +
      '<div class="act-cfg-custom-row">' +
        '<span class="td-custom-input-icon" aria-hidden="true">🎯</span>' +
        '<input type="text" id="actpack-name-input" class="act-cfg-input td-custom-name-input" placeholder="' + _packEscapeHtml(_capT('panel.activitiesConfig.customNamePlaceholder', 'e.g. Kayaking, Paddleboard, Snowshoe')) + '" autocomplete="off" spellcheck="false" value="' + _packEscapeHtml(nameValue) + '" aria-label="' + _packEscapeHtml(_capT('panel.activitiesConfig.customNameAria', 'Custom activity name')) + '" />' +
        '<button type="button" class="td-custom-input-clear" id="actpack-clear-btn" aria-label="' + _packEscapeHtml(_capT('panel.customActivityPack.clearAria', 'Clear activity name')) + '" title="' + _packEscapeHtml(_capT('panel.customActivityPack.clearAria', 'Clear activity name')) + '">✕</button>' +
      '</div>' +
      '<div class="act-cfg-custom-row">' +
        '<label class="td-field-label" for="actpack-intensity">' + _packEscapeHtml(_capT('panel.customActivityPack.intensityLabel', 'Target Intensity')) + '</label>' +
        '<div class="td-intensity-panel" id="actpack-intensity" role="radiogroup" aria-label="' + _packEscapeHtml(_capT('panel.activitiesConfig.intensityAria', 'Custom activity intensity profile')) + '">' +
          _packIntensityPills(intensityValue) +
        '</div>' +
      '</div>' +
      '<div class="td-custom-pack-buttons">' +
        '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm" id="actpack-save-btn">💾 ' + _packEscapeHtml(_capT('panel.customActivityPack.save', 'Save custom activity')) + '</button>' +
        '<button type="button" class="ul-cta ul-cta--secondary ul-cta--sm" id="actpack-remove-btn2">🗑️ ' + _packEscapeHtml(_capT('panel.customActivityPack.remove', 'Remove')) + '</button>' +
      '</div>' +
      '<div class="act-cfg-custom-hint">' + _packEscapeHtml(_capT('panel.customActivityPack.hint', 'Name your activity, pick the closest intensity profile, then save — hydration, energy, and gear calculations use this multiplier.')) + '</div>' +
    '</div>';
}

function _packIntensityPills(active) {
  // Render from the canonical scale so a fourth level is one edit in
  // EffortGrade, not another private copy of the list here. If EffortGrade is
  // unavailable (partial boot) we fall back to the three legacy levels.
  var EG = (typeof window !== 'undefined') ? window.EffortGrade : null;
  var levels = (EG && Array.isArray(EG.EFFORT_LEVELS)) ? EG.EFFORT_LEVELS : ['low', 'mod', 'high'];
  return levels.map(function (v) {
    var on = v === active;
    var meta = CUSTOM_PACK_INTENSITY_META[v] || { label: v.toUpperCase(), flavor: '⚡' };
    return '' +
      '<button type="button" class="td-int-opt' + (on ? ' td-active' : '') + '" data-intensity="' + v + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' +
        '<span class="td-int-icon" aria-hidden="true">' + (meta.flavor || meta.label).split(' ')[0] + '</span>' +
        '<span class="td-int-label">' + meta.label + '</span>' +
      '</button>';
  }).join('');
}



/** Toast via the canonical surface helper when available. */
function _packToast(msg, type) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.globalShowToast === 'function') {
    globalThis.globalShowToast(msg, type || 'success');
  }
}

function CustomActivityPackPanelMount(slotEl) {
  if (!slotEl) return;
  var current = _packCurrent();
  var hasCustom = !!current;
  var nameValue = current ? current.name : '';
  var intensity = current ? current.intensity : 'mod';

  slotEl.innerHTML =
    '<div class="td-custom-pack-body td-custom-pack-panel-body">' +
      '<div class="td-custom-pack-card">' +
        _packBuildSaved(hasCustom, nameValue, intensity) +
        _packBuildForm(nameValue, intensity, hasCustom) +
      '</div>' +
    '</div>';

  var form = slotEl.querySelector('#actpack-form');
  var nameInput = slotEl.querySelector('#actpack-name-input');
  var clearBtn = slotEl.querySelector('#actpack-clear-btn');
  var savedPill = slotEl.querySelector('#actpack-saved-pill');
  var intensityGroup = slotEl.querySelector('#actpack-intensity');
  var saveBtn = slotEl.querySelector('#actpack-save-btn');

  // Clear button visibility is coupled to the input having text.
  function syncClearVisibility() {
    if (clearBtn) {
      var hasText = !!(nameInput && nameInput.value && nameInput.value.trim());
      if (hasText) clearBtn.removeAttribute('hidden');
      else clearBtn.setAttribute('hidden', '');
    }
  }
  syncClearVisibility();
  if (nameInput) {
    nameInput.addEventListener('input', syncClearVisibility);
    nameInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); commitSave(); }
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      if (nameInput) { nameInput.value = ''; nameInput.focus(); }
      syncClearVisibility();
    });
  }

  // Intensity pills — visual selection committed on save.
  if (intensityGroup) {
    intensityGroup.querySelectorAll('.td-int-opt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        intensityGroup.querySelectorAll('.td-int-opt').forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('td-active', on);
          b.setAttribute('aria-checked', on ? 'true' : 'false');
        });
      });
    });
  }

  // Save → the ONE writer. There is deliberately no local key write: this panel and
  // ActivitiesConfigPanel both offered to save a custom activity, and each writing its
  // own copy is how a rename from one became invisible to the other (D20).
  function commitSave() {
    var name = nameInput ? nameInput.value.trim() : '';
    if (!name) {
      _packToast(_capT('panel.customActivityPack.nameRequired', 'Enter a name for your custom activity before saving.'), 'error');
      if (nameInput) nameInput.focus();
      return;
    }
    var activeOpt = intensityGroup ? intensityGroup.querySelector('.td-int-opt.td-active') : null;
    var intensityVal = activeOpt ? activeOpt.getAttribute('data-intensity') : 'mod';
    // The ONE writer (js/custom-activity.mjs). This panel used to write the same two
    // flat keys as ActivitiesConfigPanel, so the duplicate writer D20 describes was
    // this line and the other. Resolved AT CALL TIME: an INLINED include cannot
    // `import` (PR-SEP-91), so it goes through the frozen bridge.
    if (typeof window !== 'undefined' && window.CustomActivity
        && typeof window.CustomActivity.save === 'function') {
      window.CustomActivity.save(name, intensityVal);
    }
    _packToast('✅ ' + _capTf('panel.customActivityPack.saved', '{name} saved as a custom activity.', { name: name }), 'success');
    // Collapse into the saved pill view.
    CustomActivityPackPanelMount(slotEl);
  }

  function doRemove() {
    // Clearing goes through the ONE writer, so the legacy flat pair goes with the
    // canonical document. Removing only the document would leave a legacy reader
    // still reporting the activity the user just removed.
    if (typeof window !== 'undefined' && window.CustomActivity
        && typeof window.CustomActivity.save === 'function') {
      window.CustomActivity.save(null);
    }
    _packToast(_capT('panel.customActivityPack.removed', 'Custom activity removed.'), 'success');
    CustomActivityPackPanelMount(slotEl);
  }

  function requestRemove() {
    var label = (nameInput && nameInput.value && nameInput.value.trim()) || (current && current.name) || _capT('panel.activitiesConfig.customTitle', 'Custom activity');
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: _capT('panel.customActivityPack.removeTitle', 'Remove custom activity?'),
        // The dialog escStr()'s `message` (no messageHtml), so pass plain
        // text — no pre-escaping (would double-escape).
        message: _capTf('panel.customActivityPack.removeMessage', 'Remove “{name}”? Hydration, energy, and gear calculations will fall back to the standard activity profiles.', { name: label }),
        confirmLabel: _capT('panel.customActivityPack.removeConfirm', 'Remove'),
        cancelLabel: _capT('common.cancel', 'Cancel'),
        type: 'danger',
        onConfirm: doRemove
      });
    } else {
      doRemove();
    }
  }

  if (saveBtn) saveBtn.addEventListener('click', commitSave);

  var editBtn = slotEl.querySelector('#actpack-begin-edit');
  if (editBtn && form && savedPill) {
    editBtn.addEventListener('click', function () {
      savedPill.setAttribute('hidden', '');
      form.removeAttribute('hidden');
      syncClearVisibility();
      if (nameInput) nameInput.focus();
    });
  }
  var removeBtn1 = slotEl.querySelector('#actpack-remove-btn');
  if (removeBtn1) removeBtn1.addEventListener('click', requestRemove);
  var removeBtn2 = slotEl.querySelector('#actpack-remove-btn2');
  if (removeBtn2) removeBtn2.addEventListener('click', requestRemove);
}

var CustomActivityPackPanel = {
  mount: function (slotEl) {
    CustomActivityPackPanelMount(slotEl);
  },
  refresh: function (slotEl) { this.mount(slotEl); },
  unmount: function () {}
};

if (typeof window !== 'undefined') { window['CustomActivityPackPanel'] = CustomActivityPackPanel; }

export { CustomActivityPackPanel };