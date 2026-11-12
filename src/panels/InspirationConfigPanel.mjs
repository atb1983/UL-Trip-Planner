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

function _cfgT(key, fallback) {
  try { if (typeof window !== 'undefined' && window.globalT) { var v = window.globalT(key); if (v && v !== key) return v; } } catch (_) {}
  return fallback;
}

var _INSPIRATION_SOURCES = [
  { key: 'activities', titleKey: 'panel.inspirationConfig.activities.title', title: 'Activity Ideas',       icon: '🥾', descKey: 'panel.inspirationConfig.activities.desc', desc: 'Distance + activity suggestions (walk, hike, cycle, run).' },
  { key: 'celestial',  titleKey: 'panel.inspirationConfig.celestial.title', title: 'Celestial Windows',    icon: '🌌', descKey: 'panel.inspirationConfig.celestial.desc', desc: 'Meteor showers, eclipses, planetary alignments.', requiresPlugin: 'celestial' },
  { key: 'discovery',  titleKey: 'panel.inspirationConfig.discovery.title', title: 'Discovered Landmarks', icon: '🛰️', descKey: 'panel.inspirationConfig.discovery.desc', desc: 'New places the engine found nearby.', requiresPlugin: 'locations' },
  { key: 'moon',       titleKey: 'panel.inspirationConfig.moon.title', title: 'Moon Phases',          icon: '🌙', descKey: 'panel.inspirationConfig.moon.desc', desc: 'New & full moon ideas for dark-sky or night hikes.' },
  { key: 'savedRoutes', titleKey: 'panel.inspirationConfig.savedRoutes.title', title: 'Routes',        icon: '🗺️', descKey: 'panel.inspirationConfig.savedRoutes.desc', desc: 'Revisit routes you drew and saved from the Map panel.', requiresPlugin: 'map' },
  { key: 'favorites',  titleKey: 'panel.inspirationConfig.favorites.title', title: 'Saved Favorites',      icon: '⭐', descKey: 'panel.inspirationConfig.favorites.desc', desc: 'Trips near spots you starred.', requiresPlugin: 'locations' }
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
    var disabledHint = pluginOk ? '' : '<div class="insp-cfg-hint">' + _cfgT('panel.inspirationConfig.pluginRequired','Enable the {plugin} plugin to use this source.').replace('{plugin}', (item.requiresPlugin || '')) + '</div>';
    return ''
      + '<div class="insp-cfg-row' + (pluginOk ? '' : ' insp-cfg-row--unavailable') + '">'
      +   '<div class="insp-cfg-body">'
      +     '<div class="insp-cfg-title"><span class="insp-cfg-ico" aria-hidden="true">' + item.icon + '</span>' + _cfgT(item.titleKey,item.title) + '</div>'
      +     '<div class="insp-cfg-desc">' + _cfgT(item.descKey,item.desc) + '</div>'
      +     disabledHint
      +   '</div>'
      +   '<button type="button" role="switch" class="pref-switch insp-cfg-switch" data-insp-key="' + item.key + '" aria-checked="' + (on && pluginOk ? 'true' : 'false') + '"' + disabledAttr + '></button>'
      + '</div>';
  }).join('');

  return ''
    + '<div class="insp-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="insp-cfg-intro">' + _cfgT('panel.inspirationConfig.intro','Personalize your adventure discovery engine. At least one source must stay enabled. Changes apply on the next refresh of the Inspiration card.') + '</div>'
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
            globalShowToast(_cfgT('panel.inspirationConfig.minOne','At least one inspiration source must remain enabled.'), 'error');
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
  badge.textContent = _cfgT('common.saving','⏳ Saving…');
  // localStorage write is synchronous; flip to "Saved" on the next tick so
  // the user perceives the save round-trip.
  badge._cfgSaveTimer = setTimeout(function () {
    badge.setAttribute('data-state', 'saved');
    badge.textContent = _cfgT('common.saved','✓ Saved');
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
