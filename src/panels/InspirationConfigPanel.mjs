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

var _INSP_SVG = {
  boot: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 16h16v3H4z"></path><path d="M7 16V9a2 2 0 0 1 2-2h2l1 3 3 2v4"></path></svg>',
  celestial: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3z"></path><path d="M18.5 4.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z"></path></svg>',
  radar: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8"></circle><path d="M12 12l5-5"></path><path d="M12 4a8 8 0 0 1 8 8"></path><circle cx="12" cy="12" r="1.5"></circle></svg>',
  moon: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z"></path></svg>',
  route: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="2"></circle><circle cx="18" cy="18" r="2"></circle><path d="M8 6h4a4 4 0 0 1 0 8h-0a4 4 0 0 0 0 8h4"></path></svg>',
  star: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5l2.9 5.9 6.6 1-4.8 4.6 1.2 6.5L12 18.4 6.1 21.5l1.2-6.5L2.5 10.4l6.6-1L12 3.5z"></path></svg>'
};

var _INSPIRATION_SOURCES = [
  { key: 'activities',  titleKey: 'panel.inspirationConfig.activities.title',  title: 'Activity Ideas',       color: '#10b981', iconSvg: _INSP_SVG.boot,      descKey: 'panel.inspirationConfig.activities.desc',  desc: 'Distance + activity suggestions (walk, hike, cycle, run).' },
  { key: 'celestial',   titleKey: 'panel.inspirationConfig.celestial.title',   title: 'Celestial Windows',    color: '#a78bfa', iconSvg: _INSP_SVG.celestial, descKey: 'panel.inspirationConfig.celestial.desc',   desc: 'Meteor showers, eclipses, planetary alignments.', requiresPlugin: 'celestial' },
  { key: 'discovery',   titleKey: 'panel.inspirationConfig.discovery.title',   title: 'Discovered Landmarks', color: '#22d3ee', iconSvg: _INSP_SVG.radar,     descKey: 'panel.inspirationConfig.discovery.desc',   desc: 'New places the engine found nearby.', requiresPlugin: 'locations' },
  { key: 'moon',        titleKey: 'panel.inspirationConfig.moon.title',        title: 'Moon Phases',          color: '#fbbf24', iconSvg: _INSP_SVG.moon,      descKey: 'panel.inspirationConfig.moon.desc',        desc: 'New & full moon ideas for dark-sky or night hikes.' },
  { key: 'savedRoutes', titleKey: 'panel.inspirationConfig.savedRoutes.title', title: 'Routes',               color: '#60a5fa', iconSvg: _INSP_SVG.route,     descKey: 'panel.inspirationConfig.savedRoutes.desc', desc: 'Revisit routes you drew and saved from the Map panel.', requiresPlugin: 'map' },
  { key: 'favorites',   titleKey: 'panel.inspirationConfig.favorites.title',   title: 'Saved Favorites',      color: '#f59e0b', iconSvg: _INSP_SVG.star,      descKey: 'panel.inspirationConfig.favorites.desc',   desc: 'Trips near spots you starred.', requiresPlugin: 'locations' }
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
    var rowColor = item.color || '#10b981';
    return ''
      + '<div class="insp-cfg-row' + (pluginOk ? '' : ' insp-cfg-row--unavailable') + '" style="--cfg-c:' + rowColor + ';">'
      +   '<div class="insp-cfg-body">'
      +     '<div class="insp-cfg-title"><span class="insp-cfg-ico" aria-hidden="true">' + (item.iconSvg || '') + '</span>' + _cfgT(item.titleKey,item.title) + '</div>'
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
