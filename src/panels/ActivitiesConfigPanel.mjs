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

  var intensityOpts = ['', 'rest', 'easy', 'moderate', 'hard', 'extreme'];
  var intensityLabels = { '': 'Select intensity…', rest: 'Rest', easy: 'Easy', moderate: 'Moderate', hard: 'Hard', extreme: 'Extreme' };
  var intensitySel = intensityOpts.map(function (v) {
    return '<option value="' + v + '"' + (v === customIntensity ? ' selected' : '') + '>' + intensityLabels[v] + '</option>';
  }).join('');

  return ''
    + '<div class="act-cfg">'
    +   '<div class="act-cfg-intro">Show activity options on the stepper. At least 1 must remain enabled.</div>'
    +   '<div class="act-cfg-grid">' + rows + '</div>'
    +   '<div class="act-cfg-custom">'
    +     '<div class="act-cfg-custom-title">✏️ Custom activity</div>'
    +     '<div class="act-cfg-custom-row">'
    +       '<input type="text" id="actcfg-custom-name" class="act-cfg-input" placeholder="e.g. Kayaking, Paddleboard, Snowshoe" autocomplete="off" spellcheck="false" value="' + customName.replace(/"/g, '&quot;') + '" aria-label="Custom activity name" />'
    +       '<select id="actcfg-custom-intensity" class="act-cfg-select" aria-label="Custom activity intensity profile">' + intensitySel + '</select>'
    +     '</div>'
    +     '<div class="act-cfg-custom-hint">Name your activity and pick the closest intensity profile — hydration, energy, and gear calculations use this multiplier.</div>'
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
  var intensitySel = slotEl.querySelector('#actcfg-custom-intensity');
  if (nameInput) {
    nameInput.addEventListener('input', function () {
      try { localStorage.setItem('customActivityName', nameInput.value); } catch (_) {}
    });
  }
  if (intensitySel) {
    intensitySel.addEventListener('change', function () {
      try { localStorage.setItem('customIntensity', intensitySel.value); } catch (_) {}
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
