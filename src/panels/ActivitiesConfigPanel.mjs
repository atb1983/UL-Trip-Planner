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
    +   '<style>'
    +     '.act-cfg { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'
    +     '.act-cfg-intro { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-bottom: 12px; }'
    +     '.act-cfg-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }'
    +     '.act-cfg-row { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 10px 12px; background: linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; }'
    +     '.act-cfg-label { font-size: 12px; font-weight: 600; color: #eee; cursor: pointer; user-select: none; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }'
    +     '.act-cfg-custom { margin-top: 14px; padding: 14px; background: rgba(6,182,212,0.05); border: 1px solid rgba(6,182,212,0.18); border-radius: 12px; }'
    +     '.act-cfg-custom-title { font-size: 12px; font-weight: 800; color: #67e8f9; margin-bottom: 8px; }'
    +     '.act-cfg-custom-row { display: flex; gap: 8px; flex-wrap: wrap; }'
    +     '.act-cfg-input { flex: 1 1 160px; min-width: 0; padding: 8px 10px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; color: #fff; font-size: 12px; outline: none; box-sizing: border-box; }'
    +     '.act-cfg-input:focus { border-color: rgba(6,182,212,0.55); box-shadow: 0 0 0 3px rgba(6,182,212,0.15); }'
    +     '.act-cfg-select { flex: 0 0 auto; padding: 8px 10px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; color: #fff; font-size: 12px; outline: none; }'
    +     '.act-cfg-custom-hint { font-size: 10px; color: #94a3b8; line-height: 1.45; margin-top: 8px; }'
    +     '.pref-switch { position: relative; display: inline-block; width: 44px; height: 24px; border-radius: 999px; padding: 0; margin: 0; flex-shrink: 0; background: rgba(255,255,255,0.06); border: 1px solid var(--border-strong, rgba(255,255,255,0.12)); cursor: pointer; outline: none; vertical-align: middle; transition: background-color 0.25s, border-color 0.25s, opacity 0.2s, filter 0.2s; }'
    +     '.pref-switch:hover { border-color: rgba(255,255,255,0.22); }'
    +     '.pref-switch::after { content: \'\'; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #94a3b8; transition: transform 0.25s cubic-bezier(0.4,0,0.2,1), background-color 0.25s, box-shadow 0.25s; pointer-events: none; }'
    +     '.pref-switch[aria-checked="true"] { background: rgba(16,185,129,0.18); border-color: rgba(16,185,129,0.6); }'
    +     '.pref-switch[aria-checked="true"]::after { background: #10b981; transform: translateX(20px); box-shadow: 0 0 8px rgba(16,185,129,0.5); }'
    +     '.pref-switch[aria-checked="true"]::after { content: \'✓\'; color: #0f1225; font-size: 13px; font-weight: 900; line-height: 18px; text-align: center; display: flex; align-items: center; justify-content: center; }'
    +     '.pref-switch:focus-visible { outline: 2px solid rgba(6,182,212,0.55); outline-offset: 2px; }'
    +   '</style>'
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
