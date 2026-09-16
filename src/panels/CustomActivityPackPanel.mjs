/** Shared custom activity pack inspector panel. */
// Persistence contract shared across the Trip Designer + ActivitiesConfigPanel:
// a custom activity is stored under customActivityName + customIntensity.
var CUSTOM_PACK_NAME_KEY = 'customActivityName';
var CUSTOM_PACK_INTENSITY_KEY = 'customIntensity';

var CUSTOM_PACK_INTENSITY_META = {
  low: { label: 'LOW', flavor: '🐢 Gentle' },
  mod: { label: 'MEDIUM', flavor: '🚶 Balanced' },
  high: { label: 'HIGH', flavor: '🏃 Hard' }
};

function _packGet(key) {
  try { return window.localStorage.getItem(key) || ''; } catch (_) { return ''; }
}
function _packSet(key, val) {
  try { window.localStorage.setItem(key, String(val)); } catch (_) { /* private mode */ }
}
function _packRemove(key) {
  try { window.localStorage.removeItem(key); } catch (_) { /* private mode */ }
}

// Normalize a stored intensity onto the low|mod|high scale.
function _packNormalizeIntensity(val) {
  var map = { rest: 'low', easy: 'low', moderate: 'mod', hard: 'high', extreme: 'high' };
  var s = (map[val] || val || '').trim();
  if (s !== 'low' && s !== 'mod' && s !== 'high') s = 'mod';
  return s;
}

// Escape the user-controlled name for safe HTML output at the boundary.
function _packEscapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
      '<button type="button" class="act-cfg-custom-pill-edit" id="actpack-begin-edit" aria-label="Edit custom activity" title="Edit custom activity">✏️</button>' +
      '<button type="button" class="act-cfg-custom-pill-del" id="actpack-remove-btn" aria-label="Remove custom activity" title="Remove custom activity">' + ((window.UL_ICONS || {}).svgTrash || '') + '</button>' +
    '</div>';
}

/** The create/edit form (hidden when a saved pill is active). */
function _packBuildForm(nameValue, intensityValue, hasCustom) {
  return '' +
    '<div class="act-cfg-custom-form td-custom-pack-form" id="actpack-form"' + (hasCustom ? ' hidden' : '') + '>' +
      '<div class="act-cfg-custom-row">' +
        '<span class="td-custom-input-icon" aria-hidden="true">🎯</span>' +
        '<input type="text" id="actpack-name-input" class="act-cfg-input td-custom-name-input" placeholder="e.g. Kayaking, Paddleboard, Snowshoe" autocomplete="off" spellcheck="false" value="' + _packEscapeHtml(nameValue) + '" aria-label="Custom activity name" />' +
        '<button type="button" class="td-custom-input-clear" id="actpack-clear-btn" aria-label="Clear activity name" title="Clear activity name">✕</button>' +
      '</div>' +
      '<div class="act-cfg-custom-row">' +
        '<label class="td-field-label" for="actpack-intensity">Target Intensity</label>' +
        '<div class="td-intensity-panel" id="actpack-intensity" role="radiogroup" aria-label="Custom activity intensity profile">' +
          _packIntensityPills(intensityValue) +
        '</div>' +
      '</div>' +
      '<div class="td-custom-pack-buttons">' +
        '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm" id="actpack-save-btn">💾 Save custom activity</button>' +
        '<button type="button" class="ul-cta ul-cta--secondary ul-cta--sm" id="actpack-remove-btn2">🗑️ Remove</button>' +
      '</div>' +
      '<div class="act-cfg-custom-hint">Name your activity, pick the closest intensity profile, then save — hydration, energy, and gear calculations use this multiplier.</div>' +
    '</div>';
}

function _packIntensityPills(active) {
  var values = ['low', 'mod', 'high'];
  return values.map(function (v) {
    var on = v === active;
    var meta = CUSTOM_PACK_INTENSITY_META[v];
    return '' +
      '<button type="button" class="td-int-opt' + (on ? ' td-active' : '') + '" data-intensity="' + v + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' +
        '<span class="td-int-icon" aria-hidden="true">' + meta.flavor.split(' ')[0] + '</span>' +
        '<span class="td-int-label">' + meta.label + '</span>' +
      '</button>';
  }).join('');
}

/** Current saved custom activity, or null when none exists. */
function _packCurrent() {
  var name = _packGet(CUSTOM_PACK_NAME_KEY).trim();
  if (!name) return null;
  return { name: name, intensity: _packNormalizeIntensity(_packGet(CUSTOM_PACK_INTENSITY_KEY)) };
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
  var nameValue = current ? current.name : _packGet(CUSTOM_PACK_NAME_KEY);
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

  // Save → persist to customActivityName / customIntensity.
  function commitSave() {
    var name = nameInput ? nameInput.value.trim() : '';
    if (!name) {
      _packToast('Enter a name for your custom activity before saving.', 'error');
      if (nameInput) nameInput.focus();
      return;
    }
    var activeOpt = intensityGroup ? intensityGroup.querySelector('.td-int-opt.td-active') : null;
    var intensityVal = activeOpt ? activeOpt.getAttribute('data-intensity') : 'mod';
    _packSet(CUSTOM_PACK_NAME_KEY, name);
    _packSet(CUSTOM_PACK_INTENSITY_KEY, intensityVal);
    _packToast('✅ ' + name + ' saved as a custom activity.', 'success');
    // Collapse into the saved pill view.
    CustomActivityPackPanelMount(slotEl);
  }

  function doRemove() {
    _packRemove(CUSTOM_PACK_NAME_KEY);
    _packRemove(CUSTOM_PACK_INTENSITY_KEY);
    _packToast('Custom activity removed.', 'success');
    CustomActivityPackPanelMount(slotEl);
  }

  function requestRemove() {
    var label = (nameInput && nameInput.value && nameInput.value.trim()) || (current && current.name) || 'this custom activity';
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: 'Remove custom activity?',
        // The dialog escStr()'s `message` (no messageHtml), so pass plain
        // text — no pre-escaping (would double-escape).
        message: 'Remove \u201C' + label + '\u201D? Hydration, energy, and gear calculations will fall back to the standard activity profiles.',
        confirmLabel: 'Remove',
        cancelLabel: 'Cancel',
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