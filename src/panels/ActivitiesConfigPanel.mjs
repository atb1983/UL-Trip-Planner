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
 * intensity) persisted to the same customActivityName / customIntensity keys the
 * Trip Designer stepper reads — so it works end-to-end without opening the
 * designer view.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var ACTIVITIES_CONFIG_PANEL_ID = 'activities-config';

function _activitiesConfigBuildBodyHtml() {
  var activities = (typeof window !== 'undefined' && window.UNIFIED_ACTIVITIES) || [];
  var customName = (typeof localStorage !== 'undefined') ? (localStorage.getItem('customActivityName') || '') : '';
  var customIntensity = (typeof localStorage !== 'undefined') ? (localStorage.getItem('customIntensity') || '') : '';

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
  // rest/easy/moderate/hard/extreme are migrated onto the new scale.
  var INTENSITY_LEGACY_MAP = { rest: 'low', easy: 'low', moderate: 'mod', hard: 'high', extreme: 'high' };
  var intensityValue = INTENSITY_LEGACY_MAP[customIntensity] || customIntensity;
  if (intensityValue !== 'low' && intensityValue !== 'mod' && intensityValue !== 'high') {
    intensityValue = 'mod';
  }
  var intensityOpts = [
    { value: 'low', label: 'LOW', icon: '🐢' },
    { value: 'mod', label: 'MEDIUM', icon: '🚶' },
    { value: 'high', label: 'HIGH', icon: '🏃' }
  ];
  var intensityPills = intensityOpts.map(function (o) {
    var on = o.value === intensityValue;
    return ''
      + '<button type="button" class="act-cfg-int-opt' + (on ? ' active' : '') + '" data-intensity="' + o.value + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">'
      +   '<span class="act-cfg-int-icon" aria-hidden="true">' + o.icon + '</span>'
      +   '<span class="act-cfg-int-label">' + o.label + '</span>'
      + '</button>';
  }).join('');

  return ''
    + '<div class="act-cfg">'
    +   '<div class="act-cfg-intro">Show activity options on the stepper. At least 1 must remain enabled.</div>'
    +   '<div class="act-cfg-grid">' + rows + '</div>'
    +   '<div class="act-cfg-custom">'
    +     '<div class="act-cfg-custom-title">✏️ Custom activity</div>'
    +     '<div class="act-cfg-custom-row">'
    +       '<input type="text" id="actcfg-custom-name" class="act-cfg-input" placeholder="e.g. Kayaking, Paddleboard, Snowshoe" autocomplete="off" spellcheck="false" value="' + customName.replace(/"/g, '&quot;') + '" aria-label="Custom activity name" />'
    +     '</div>'
    +     '<div class="act-cfg-intensity" id="actcfg-custom-intensity" role="radiogroup" aria-label="Custom activity intensity profile">' + intensityPills + '</div>'
    +     '<button type="button" class="act-cfg-save" id="actcfg-custom-save">💾 Save custom activity</button>'
    +     '<div class="act-cfg-custom-hint">Name your activity, pick the closest intensity profile, then save — hydration, energy, and gear calculations use this multiplier.</div>'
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
            globalShowToast('At least one activity must remain enabled.', 'error');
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
        globalShowToast('Enter a name for your custom activity before saving.', 'error');
      }
      if (nameInput) nameInput.focus();
      return;
    }
    try {
      localStorage.setItem('customActivityName', name);
      localStorage.setItem('customIntensity', intensity);
    } catch (_) {}
    if (typeof globalShowToast === 'function') {
      globalShowToast('✅ ' + name + ' saved as a custom activity.', 'success');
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
