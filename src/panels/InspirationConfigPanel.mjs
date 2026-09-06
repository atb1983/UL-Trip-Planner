/**
 * InspirationConfigPanel — inspector-slot config for the Inspiration extension.
 * =================================================================================
 *
 * The Inspiration extension's settings used to live as a flat toggle list inside
 * the Preferences panel. Per the contextual-settings redesign, each Pro extension
 * now gets its own right-side config panel opened from the extension's tile
 * "Configure" button. This panel is the Inspiration half: it renders the same
 * source switches (celestial / moon / favorites / discovery / activities /
 * routes) and writes the SAME localStorage keys (insp_<key>) the dashboard
 * inspiration widget already reads — so no contract changes elsewhere.
 *
 * Enforces the "at least one source must remain enabled" rule (mirrors the
 * legacy Preferences handler). Uses the shared .pref-switch control language.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var INSPIRATION_CONFIG_PANEL_ID = 'inspiration-config';

var _INSPIRATION_SOURCES = [
  { key: 'celestial',  title: 'Celestial Windows',    icon: '🌌', desc: 'Meteor showers, eclipses, planetary alignments.', requiresPlugin: 'celestial' },
  { key: 'moon',       title: 'Moon Phases',          icon: '🌙', desc: 'New & full moon ideas for dark-sky or night hikes.' },
  { key: 'favorites',  title: 'Saved Favorites',      icon: '⭐', desc: 'Trips near spots you starred.', requiresPlugin: 'locations' },
  { key: 'discovery',  title: 'Discovered Landmarks', icon: '🛰️', desc: 'New places the engine found nearby.', requiresPlugin: 'locations' },
  { key: 'activities', title: 'Activity Ideas',       icon: '🥾', desc: 'Distance + activity suggestions (walk, hike, cycle, run).' },
  { key: 'savedRoutes', title: 'Routes',        icon: '🗺️', desc: 'Revisit routes you drew and saved from the Map panel.', requiresPlugin: 'map' }
  // Phase-155b PR-N: 'tips' (Mission Tips) removed from the config list — the
  // dedicated FloatingMissionTips widget manages its own toggle; it was never
  // part of inspSettings either (it checked localStorage.insp_tips directly).
];

function _inspirationConfigPluginEnabled(pluginId) {
  if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
    try { return !!window.globalIsPluginEnabled(pluginId); } catch (_) { return false; }
  }
  return typeof localStorage !== 'undefined' && localStorage.getItem('plugin_' + pluginId) !== 'false';
}

function _inspirationConfigBuildBodyHtml() {
  var rows = _INSPIRATION_SOURCES.map(function (item) {
    var on = localStorage.getItem('insp_' + item.key) !== 'false';
    var pluginOk = !item.requiresPlugin || _inspirationConfigPluginEnabled(item.requiresPlugin);
    var disabledAttr = pluginOk ? '' : ' disabled';
    var disabledHint = pluginOk ? '' : '<div class="insp-cfg-hint">Enable the ' + (item.requiresPlugin || '') + ' plugin to use this source.</div>';
    return ''
      + '<div class="insp-cfg-row' + (pluginOk ? '' : ' insp-cfg-row--unavailable') + '">'
      +   '<div class="insp-cfg-body">'
      +     '<div class="insp-cfg-title">' + item.icon + ' ' + item.title + '</div>'
      +     '<div class="insp-cfg-desc">' + item.desc + '</div>'
      +     disabledHint
      +   '</div>'
      +   '<button type="button" role="switch" class="pref-switch insp-cfg-switch" data-insp-key="' + item.key + '" aria-checked="' + (on && pluginOk ? 'true' : 'false') + '"' + disabledAttr + '></button>'
      + '</div>';
  }).join('');

  return ''
    + '<div class="insp-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="insp-cfg-intro">Personalize your adventure discovery engine. At least one source must stay enabled. Changes apply on the next refresh of the Inspiration card.</div>'
    +   rows
  
    + '</div>';
}

function inspirationConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _inspirationConfigBuildBodyHtml();

  slotEl.querySelectorAll('.insp-cfg-switch').forEach(function (cb) {
    cb.addEventListener('click', function () {
      if (cb.disabled) return;
      var key = cb.getAttribute('data-insp-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      if (!desired) {
        var stillOn = Array.prototype.filter.call(
          slotEl.querySelectorAll('.insp-cfg-switch'),
          function (el) { return el !== cb && el.getAttribute('aria-checked') === 'true'; }
        ).length;
        if (stillOn === 0) {
          if (typeof globalShowToast === 'function') {
            globalShowToast('At least one inspiration source must remain enabled.', 'error');
          }
          return;
        }
      }
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      try { localStorage.setItem('insp_' + key, desired ? 'true' : 'false'); } catch (_) {}
      _inspirationConfigFlashSave(slotEl);
      // Re-roll the dashboard inspiration card so the change shows immediately.
      if (typeof window.globalRegenerateInspiration === 'function') {
        try { window.globalRegenerateInspiration(); } catch (_) {}
      }
    });
  });
}

// Show a "Saving…" → "Saved ✓" badge inside the panel after each toggle.
// Mirrors the Preferences auto-save chip but is self-contained in the
// inspector slot (no [data-pref-root] ancestor to anchor to).
function _inspirationConfigFlashSave(scope) {
  var badge = scope && scope.querySelector ? scope.querySelector('[data-cfg-save-badge]') : null;
  if (!badge) return;
  if (badge._cfgSaveTimer) { clearTimeout(badge._cfgSaveTimer); badge._cfgSaveTimer = null; }
  badge.hidden = false;
  badge.setAttribute('data-state', 'saving');
  badge.textContent = '⏳ Saving…';
  // localStorage write is synchronous; flip to "Saved" on the next tick so
  // the user perceives the save round-trip.
  badge._cfgSaveTimer = setTimeout(function () {
    badge.setAttribute('data-state', 'saved');
    badge.textContent = '✓ Saved';
    badge._cfgSaveTimer = setTimeout(function () { badge.hidden = true; }, 1400);
  }, 250);
}

function inspirationConfigPanelUnmount() { /* no-op */ }
function inspirationConfigPanelRefresh(slotEl) { inspirationConfigPanelMount(slotEl); }

var InspirationConfigPanel = {
  mount: inspirationConfigPanelMount,
  unmount: inspirationConfigPanelUnmount,
  refresh: inspirationConfigPanelRefresh,
  getContent: function () { return _inspirationConfigBuildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.InspirationConfigPanel = InspirationConfigPanel;
}
