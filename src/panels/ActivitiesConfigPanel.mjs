/**
 * ActivitiesConfigPanel — inspector-slot config for the Activities Customisation
 * extension.
 * =================================================================================
 *
 * The Setup Activities card used to live inside the Preferences panel as a flat
 * toggle list. Per the contextual-settings redesign, each Pro extension gets its
 * own right-side config panel opened from the extension tile's "Configure" button.
 * This panel is the Activities half: it renders the same activity switches
 * (derived from window.UNIFIED_ACTIVITIES) and writes the SAME localStorage keys
 * (activity_<label>) the Trip Designer stepper already reads.
 *
 * Enforces the "at least one activity must remain enabled" rule (mirrors the
 * legacy Preferences handler). Also surfaces the Custom activity entry (name +
 * intensity) held by the ONE owner (js/custom-activity.mjs) that the Trip Designer
 * stepper reads too — so it works end-to-end without opening the designer view. It
 * used to persist to its own flat keys while the designer persisted to a JSON
 * document, so a save here was invisible there (D20).
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var ACTIVITIES_CONFIG_PANEL_ID = 'activities-config';

var _actT = (typeof window !== 'undefined' && window._sharedPanel && typeof window._sharedPanel.t === 'function')
  ? window._sharedPanel.t.bind(window._sharedPanel)
  : function (_k, fb) { try { return (window.globalT && window.globalT(_k, fb)) || fb || _k; } catch (_) { return fb || _k; } };
function _actTf(key, fb, vars) {
  var s = _actT(key, fb);
  if (vars) { for (var k in vars) { if (Object.prototype.hasOwnProperty.call(vars, k)) s = String(s).split('{' + k + '}').join(String(vars[k])); } }
  return s;
}
function _actEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function _activitiesConfigBuildBodyHtml() {
  var activities = (typeof window !== 'undefined' && window.UNIFIED_ACTIVITIES) || [];
  // The saved definition, through the ONE owner (js/custom-activity.mjs) via its
  // frozen bridge — this panel is an INLINED include and cannot `import`
  // (PR-SEP-91), and it is also the owner-adjacent writer, so reading the raw legacy
  // pair here meant the panel could render a definition it had just cleared.
  var _custom = (typeof window !== 'undefined' && window.CustomActivity
    && typeof window.CustomActivity.read === 'function') ? window.CustomActivity.read() : null;
  var customName = _custom ? String(_custom.name || '') : '';
  var customIntensity = _custom ? String(_custom.intensity || '') : '';

  var rows = activities.map(function (act) {
    var checked = localStorage.getItem('activity_' + act.label) !== 'false';
    var actId = 'actcfg-' + act.label.toLowerCase().replace(/[^a-z0-9]/g, '-');
    return ''
      + '<div class="act-cfg-row">'
      +   '<button type="button" role="switch" id="' + actId + '" class="pref-switch act-cfg-switch" data-activity-key="' + act.label + '" aria-checked="' + (checked ? 'true' : 'false') + '"></button>'
      +   '<label for="' + actId + '" class="act-cfg-label" title="' + act.icon + ' ' + act.label + '">' + act.icon + ' ' + act.label + '</label>'
      + '</div>';
  }).join('');

  // Custom intensity — 3-pill segmented control. Values are the SAME
  // low|mod|high tokens the Trip Designer's add-custom pack uses
  // (tdIntensityFor + the data-intensity match in TripDesignerView), so a
  // selection here is honored end-to-end. Legacy <select> values stored as
  // rest/easy/moderate/hard/extreme are migrated onto the new scale — by the
  // ONE shared table (js/services/EffortGrade.mjs GRADE_ALIASES), not a copy
  // here, so a new spelling lands in every reader at once. `normalizeGrade`
  // answers '' for an unknown/blank value, which is the default-mod case.
  var EG = (typeof window !== 'undefined') ? window.EffortGrade : null;
  var intensityValue = (EG && typeof EG.normalizeGrade === 'function')
    ? EG.normalizeGrade(customIntensity)
    // A partial boot that never loaded the service: an ALREADY-canonical value
    // is read verbatim (the identity case, not a second alias table), so a
    // stored 'high' (or 'veryHigh') can never be shown — and then re-saved — as
    // mod. The set below is the canonical-token check for the partial-boot path
    // only; the normal path uses normalizeGrade + the pill list above.
    : ((customIntensity === 'low' || customIntensity === 'mod' || customIntensity === 'high' || customIntensity === 'veryHigh') ? customIntensity : '');
  if (intensityValue !== 'low' && intensityValue !== 'mod' && intensityValue !== 'high' && intensityValue !== 'veryHigh') {
    intensityValue = (EG && EG.DEFAULT_EFFORT) || 'mod';
  }
  // Render the visible pills from the canonical scale so a new level is one edit
  // in EffortGrade, not a fourth copy of the list here. Icons/labels are the
  // presentation layer for this panel and may differ from the designer's picker.
  var EG = (typeof window !== 'undefined') ? window.EffortGrade : null;
  var levels = (EG && Array.isArray(EG.EFFORT_LEVELS)) ? EG.EFFORT_LEVELS : ['low', 'mod', 'high'];
  var INTENSITY_PILL_META = {
    low:     { label: 'LOW',     icon: '🐢' },
    mod:     { label: 'MEDIUM',  icon: '🚶' },
    high:    { label: 'HIGH',    icon: '🏃' },
    veryHigh: { label: 'VERY HIGH', icon: '🏃‍➡️' }
  };
  var intensityOpts = levels.map(function (v) {
    var m = INTENSITY_PILL_META[v] || { label: v.toUpperCase(), icon: '⚡' };
    return Object.assign({ value: v }, m);
  });
  var intensityPills = intensityOpts.map(function (o) {
    var on = o.value === intensityValue;
    return ''
      +   '<button type="button" class="act-cfg-int-opt' + (on ? ' active' : '') + '" data-intensity="' + o.value + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">'
      +     '<span class="act-cfg-int-icon" aria-hidden="true">' + o.icon + '</span>'
      +     '<span class="act-cfg-int-label">' + o.label + '</span>'
      + '</button>';
  }).join('');

  // Intensity badge on the saved pill (same tokens + scale as the
  // designer's custom-activity badge: low/mod/high).
  var INTENSITY_BADGE_META = { low: { label: 'LOW', cls: 'low' }, mod: { label: 'MOD', cls: 'mod' }, high: { label: 'HIGH', cls: 'high' } };
  var intMeta = INTENSITY_BADGE_META[intensityValue] || INTENSITY_BADGE_META.mod;

  // Saved custom activity → show a pill (name + intensity badge + pencil
  // edit button) instead of the raw form, mirroring the Trip Designer's
  // ✏️ Custom activity opt. The form stays in the DOM (hidden) so editing
  // just reveals it, pre-filled with the saved values.
  var hasCustom = !!customName;
  var customEmoji = '✏️';
  if (hasCustom) {
    var em = String(customName).match(/^([\u{1F000}-\u{1FFFF}\u{2300}-\u{27BF}]+)/u);
    customEmoji = (em && em[1]) ? em[1] : '✏️';
  }
  var customPill = hasCustom
    ? ''
      + '<div class="act-cfg-custom-pill" id="actcfg-custom-pill">'
      +   '<span class="act-cfg-custom-pill-ico" aria-hidden="true">' + customEmoji + '</span>'
      +   '<span class="act-cfg-custom-pill-name" id="actcfg-custom-pill-name">' + customName.replace(/"/g, '&quot;') + '</span>'
      +   '<span class="act-cfg-custom-pill-int act-cfg-custom-pill-int--' + intMeta.cls + '">' + intMeta.label + '</span>'
      +   '<button type="button" class="act-cfg-custom-pill-edit" id="actcfg-custom-edit" aria-label="' + _actEsc(_actT('panel.activitiesConfig.editCustom', 'Edit custom activity')) + '" title="' + _actEsc(_actT('panel.activitiesConfig.editCustom', 'Edit custom activity')) + '">✏️</button>'
      // Chrome icon as inline SVG (UL_ICONS.svgTrash): an emoji bin is drawn by
      // whatever font the OS carries and shows as a box when it has none.
      +   '<button type="button" class="act-cfg-custom-pill-del" id="actcfg-custom-del" aria-label="' + _actEsc(_actT('panel.activitiesConfig.deleteCustom', 'Delete custom activity')) + '" title="' + _actEsc(_actT('panel.activitiesConfig.deleteCustom', 'Delete custom activity')) + '">' + ((window.UL_ICONS || {}).svgTrash || '') + '</button>'
      + '</div>'
    : '';
  var customForm = ''
    + '<div class="act-cfg-preview" id="actcfg-custom-preview" aria-live="polite">' + _actEsc(_actT('panel.activitiesConfig.preview', 'Preview: hydration, energy, and gear calculations use the selected intensity.')) + '</div>'
    + '<div class="act-cfg-custom-form" id="actcfg-custom-form"' + (hasCustom ? ' hidden' : '') + '>'
    +   '<div class="act-cfg-custom-row">'
    +     '<input type="text" id="actcfg-custom-name" class="act-cfg-input" placeholder="' + _actEsc(_actT('panel.activitiesConfig.customNamePlaceholder', 'e.g. Kayaking, Paddleboard, Snowshoe')) + '" autocomplete="off" spellcheck="false" value="' + customName.replace(/"/g, '&quot;') + '" aria-label="' + _actEsc(_actT('panel.activitiesConfig.customNameAria', 'Custom activity name')) + '" />'
    +   '</div>'
    +   '<div class="act-cfg-intensity" id="actcfg-custom-intensity" role="radiogroup" aria-label="' + _actEsc(_actT('panel.activitiesConfig.intensityAria', 'Custom activity intensity profile')) + '">' + intensityPills + '</div>'
    +   '<button type="button" class="act-cfg-save" id="actcfg-custom-save">💾 ' + _actEsc(_actT('panel.activitiesConfig.saveCustom', 'Save custom activity')) + '</button>'
    +   '<div class="act-cfg-custom-hint">' + _actEsc(_actT('panel.activitiesConfig.customHint', 'Name your activity, pick the closest intensity profile, then save — hydration, energy, and gear calculations use this multiplier.')) + '</div>'
    + '</div>';

  return ''
    + '<div class="act-cfg">'
    +   '<div class="act-cfg-intro">' + _actEsc(_actT('panel.activitiesConfig.intro', 'Show activity options on the stepper. At least 1 must remain enabled.')) + '</div>'
    +   '<div class="act-cfg-grid">' + rows + '</div>'
    +   '<div class="act-cfg-custom">'
    +     '<div class="act-cfg-custom-title">✏️ ' + _actEsc(_actT('panel.activitiesConfig.customTitle', 'Custom activity')) + '</div>'
    +     customPill
    +     customForm
    +   '</div>'
    + '</div>';
}

function activitiesConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _activitiesConfigBuildBodyHtml();

  slotEl.querySelectorAll('.act-cfg-switch').forEach(function (cb) {
    cb.addEventListener('click', function () {
      var label = cb.getAttribute('data-activity-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      if (!desired) {
        var stillOn = Array.prototype.filter.call(
          slotEl.querySelectorAll('.act-cfg-switch'),
          function (el) { return el !== cb && el.getAttribute('aria-checked') === 'true'; }
        ).length;
        if (stillOn === 0) {
          if (typeof globalShowToast === 'function') {
            globalShowToast(_actT('panel.activitiesConfig.needOne', 'At least one activity must remain enabled.'), 'error');
          }
          return;
        }
      }
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      try { localStorage.setItem('activity_' + label, desired ? 'true' : 'false'); } catch (_) {}
    });
  });

  var nameInput = slotEl.querySelector('#actcfg-custom-name');
  var intensityGroup = slotEl.querySelector('#actcfg-custom-intensity');
  var saveBtn = slotEl.querySelector('#actcfg-custom-save');
  var customPill = slotEl.querySelector('#actcfg-custom-pill');
  var customForm = slotEl.querySelector('#actcfg-custom-form');
  var customEditBtn = slotEl.querySelector('#actcfg-custom-edit');
  // Pencil on the saved pill → reveal the pre-filled edit form (same
  // affordance as the Trip Designer's ✏️ Custom activity opt).
  if (customEditBtn && customForm && customPill) {
    customEditBtn.addEventListener('click', function () {
      customPill.setAttribute('hidden', '');
      customForm.removeAttribute('hidden');
      if (nameInput) nameInput.focus();
    });
  }
  // 🗑️ Delete on the saved pill → confirm via the canonical
  // globalShowConfirmDialogV2 (danger), then clear the persisted custom
  // activity and fall back to the empty create form.
  // AGENTS §5.3 mandates the shared confirmation dialog.
  var customDelBtn = slotEl.querySelector('#actcfg-custom-del');
  var customPillName = slotEl.querySelector('#actcfg-custom-pill-name');
  if (customDelBtn && customForm && customPill) {
    customDelBtn.addEventListener('click', function () {
      var doDelete = function () {
        // The ONE writer (js/custom-activity.mjs). Clearing through it is what
        // removes the legacy flat pair as well — removing only the canonical
        // document would leave a legacy reader still reporting the activity the
        // user just deleted. Resolved AT CALL TIME: this panel is an INLINED
        // include and cannot `import` (PR-SEP-91), so it goes through the bridge.
        if (typeof window !== 'undefined' && window.CustomActivity
            && typeof window.CustomActivity.save === 'function') {
          window.CustomActivity.save(null);
        }
        if (typeof globalShowToast === 'function') {
          globalShowToast(_actT('panel.activitiesConfig.customDeleted', 'Custom activity deleted.'), 'success');
        }
        customPill.setAttribute('hidden', '');
        customForm.removeAttribute('hidden');
        if (nameInput) {
          nameInput.value = '';
          nameInput.focus();
        }
        // Reset the intensity selection to the default (mod) so the fresh
        // create form starts clean instead of keeping the deleted choice.
        if (intensityGroup) {
          var modBtn = intensityGroup.querySelector('.act-cfg-int-opt[data-intensity="mod"]');
          intensityGroup.querySelectorAll('.act-cfg-int-opt').forEach(function (b) {
            var on = b === modBtn;
            b.classList.toggle('active', on);
            b.setAttribute('aria-checked', on ? 'true' : 'false');
          });
        }
      };
      var savedName = (customPillName && customPillName.textContent) ? customPillName.textContent : _actT('panel.activitiesConfig.customTitle', 'Custom activity');
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: _actT('panel.activitiesConfig.deleteTitle', 'Delete custom activity?'),
          message: _actTf('panel.activitiesConfig.deleteMessage', 'Remove “{name}”? Hydration, energy, and gear calculations will fall back to the standard activity profiles.', { name: savedName }),
          confirmLabel: _actT('panel.activitiesConfig.deleteConfirm', 'Delete'),
          cancelLabel: _actT('panel.activitiesConfig.cancel', 'Cancel'),
          type: 'danger',
          onConfirm: doDelete
        });
      } else {
        doDelete();
      }
    });
  }
  // Stable original label + flash timer captured once at mount so rapid
  // re-saves can't capture the transient '✓ Saved' text as the restore value
  // (double-click previously left the button stuck showing '✓ Saved').
  var saveFlashLabel = saveBtn ? saveBtn.textContent : '';
  var saveFlashTimer = null;
  if (intensityGroup) {
    // Pills are a visual-only selection — nothing persists until Save, so the
    // user gets an explicit confirm step instead of silent per-click writes.
    intensityGroup.querySelectorAll('.act-cfg-int-opt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        intensityGroup.querySelectorAll('.act-cfg-int-opt').forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('active', on);
          b.setAttribute('aria-checked', on ? 'true' : 'false');
        });
      });
    });
  }

  function actCfgCommitCustom() {
    var name = nameInput ? nameInput.value.trim() : '';
    var activeOpt = intensityGroup ? intensityGroup.querySelector('.act-cfg-int-opt.active') : null;
    var intensity = activeOpt ? activeOpt.getAttribute('data-intensity') : 'mod';
    if (!name) {
      if (typeof globalShowToast === 'function') {
        globalShowToast(_actT('panel.activitiesConfig.customNameRequired', 'Enter a name for your custom activity before saving.'), 'error');
      }
      if (nameInput) nameInput.focus();
      return;
    }
    // The ONE writer (js/custom-activity.mjs) — the other panel and the trip
    // designer call the same function, so a save from any of them is the same fact.
    if (typeof window !== 'undefined' && window.CustomActivity
        && typeof window.CustomActivity.save === 'function') {
      window.CustomActivity.save(name, intensity);
    }
    if (typeof globalShowToast === 'function') {
      globalShowToast(_actTf('panel.activitiesConfig.customSaved', '✅ {n} saved as a custom activity.', { n: name }), 'success');
    }
    // After saving, collapse back to the pill view so the saved definition
    // is visible at a glance (edit stays one pencil-tap away).
    if (customForm && customPill) {
      customForm.setAttribute('hidden', '');
      customPill.removeAttribute('hidden');
      var pillName = slotEl.querySelector('#actcfg-custom-pill-name');
      if (pillName) pillName.textContent = name;
      // Keep the pill's intensity badge in sync with the saved choice.
      var badgeMeta = { low: ['LOW', 'low'], mod: ['MOD', 'mod'], high: ['HIGH', 'high'] }[intensity] || ['MOD', 'mod'];
      var pillInt = slotEl.querySelector('#actcfg-custom-pill-int');
      if (pillInt) {
        pillInt.textContent = badgeMeta[0];
        pillInt.className = 'act-cfg-custom-pill-int act-cfg-custom-pill-int--' + badgeMeta[1];
      }
    }
    if (saveBtn) {
      if (saveFlashTimer) clearTimeout(saveFlashTimer);
      saveBtn.textContent = '✓ Saved';
      saveBtn.classList.add('is-saved');
      saveFlashTimer = setTimeout(function () {
        saveBtn.textContent = saveFlashLabel;
        saveBtn.classList.remove('is-saved');
        saveFlashTimer = null;
      }, 1600);
    }
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', actCfgCommitCustom);
  }
  if (nameInput) {
    nameInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        actCfgCommitCustom();
      }
    });
  }
}

function activitiesConfigPanelUnmount() { /* no-op */ }
function activitiesConfigPanelRefresh(slotEl) { activitiesConfigPanelMount(slotEl); }

var ActivitiesConfigPanel = {
  mount: activitiesConfigPanelMount,
  unmount: activitiesConfigPanelUnmount,
  refresh: activitiesConfigPanelRefresh,
  getContent: function () { return _activitiesConfigBuildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.ActivitiesConfigPanel = ActivitiesConfigPanel;
}
