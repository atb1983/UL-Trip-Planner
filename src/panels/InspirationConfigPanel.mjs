/**
 * InspirationConfigPanel — inspector-slot config for the Inspiration extension.
 * =================================================================================
 *
 * The Inspiration extension's settings used to live as a flat toggle list inside
 * the Preferences panel. Per the contextual-settings redesign, each Pro extension
 * now gets its own right-side config panel opened from the extension's tile
 * "Configure" button. This panel is the Inspiration half: it renders the same
 * source switches (celestial / moon / favorites / discovery / activities / tips)
 * and writes the SAME localStorage keys (insp_<key>) the dashboard inspiration
 * widget already reads — so no contract changes elsewhere.
 *
 * Enforces the "at least one source must remain enabled" rule (mirrors the
 * legacy Preferences handler). Uses the shared .pref-switch control language.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var INSPIRATION_CONFIG_PANEL_ID = 'inspiration-config';

var _INSPIRATION_SOURCES = [
  { key: 'celestial',  title: 'Celestial Windows',    icon: '🌌', desc: 'Meteor showers, eclipses, planetary alignments.' },
  { key: 'moon',       title: 'Moon Phases',          icon: '🌙', desc: 'New & full moon ideas for dark-sky or night hikes.' },
  { key: 'favorites',  title: 'Saved Favorites',      icon: '⭐', desc: 'Trips near spots you starred.' },
  { key: 'discovery',  title: 'Discovered Landmarks', icon: '🛰️', desc: 'New places the engine found nearby.' },
  { key: 'activities', title: 'Activity Ideas',       icon: '🥾', desc: 'Distance + activity suggestions (walk, hike, cycle, run).' },
  { key: 'tips',       title: 'Mission Tips',         icon: '💡', desc: 'Ultralight wisdom cards with no specific location.' }
];

function _inspirationConfigBuildBodyHtml() {
  var rows = _INSPIRATION_SOURCES.map(function (item) {
    var on = localStorage.getItem('insp_' + item.key) !== 'false';
    return ''
      + '<div class="insp-cfg-row">'
      +   '<button type="button" role="switch" class="pref-switch insp-cfg-switch" data-insp-key="' + item.key + '" aria-checked="' + (on ? 'true' : 'false') + '"></button>'
      +   '<div class="insp-cfg-body">'
      +     '<div class="insp-cfg-title">' + item.icon + ' ' + item.title + '</div>'
      +     '<div class="insp-cfg-desc">' + item.desc + '</div>'
      +   '</div>'
      + '</div>';
  }).join('');

  return ''
    + '<div class="insp-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="insp-cfg-intro">Personalize your adventure discovery engine. At least one source must stay enabled. Changes apply on the next refresh of the Inspiration card.</div>'
    +   rows
    +   '<style>'
    +     '.insp-cfg { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'
    +     '.insp-cfg-intro { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-bottom: 12px; }'
    +     '.cfg-save-badge { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 10px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(245,158,11,0.15); color: #f59e0b; border: 1px solid rgba(245,158,11,0.3); transition: opacity 0.25s; }'
    +     '.cfg-save-badge[data-state="saved"] { background: rgba(16,185,129,0.15); color: #10b981; border-color: rgba(16,185,129,0.3); }'
    +     '.cfg-save-badge[hidden] { display: none; }'
    +     '.insp-cfg-row { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; background: linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; margin-bottom: 8px; }'
    +     '.insp-cfg-body { flex: 1; min-width: 0; }'
    +     '.insp-cfg-title { font-family: \'Outfit\', sans-serif; font-size: 13px; font-weight: 800; color: var(--text-primary, #f8fafc); }'
    +     '.insp-cfg-desc { font-size: 10.5px; color: var(--text-secondary, #94a3b8); line-height: 1.45; margin-top: 2px; }'
    +     '.pref-switch { position: relative; display: inline-block; width: 44px; height: 24px; border-radius: 999px; padding: 0; margin: 0; flex-shrink: 0; background: rgba(255,255,255,0.06); border: 1px solid var(--border-strong, rgba(255,255,255,0.12)); cursor: pointer; outline: none; vertical-align: middle; transition: background-color 0.25s, border-color 0.25s, opacity 0.2s, filter 0.2s; margin-top: 2px; }'
    +     '.pref-switch:hover { border-color: rgba(255,255,255,0.22); }'
    +     '.pref-switch::after { content: \'\'; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #94a3b8; transition: transform 0.25s cubic-bezier(0.4,0,0.2,1), background-color 0.25s, box-shadow 0.25s; pointer-events: none; }'
    +     '.pref-switch[aria-checked="true"] { background: rgba(16,185,129,0.18); border-color: rgba(16,185,129,0.6); }'
    +     '.pref-switch[aria-checked="true"]::after { background: #10b981; transform: translateX(20px); box-shadow: 0 0 8px rgba(16,185,129,0.5); }'
    +     '.pref-switch[aria-checked="true"]::after { content: \'✓\'; color: #0f1225; font-size: 13px; font-weight: 900; line-height: 18px; text-align: center; display: flex; align-items: center; justify-content: center; }'
    +     '.pref-switch:focus-visible { outline: 2px solid rgba(6,182,212,0.55); outline-offset: 2px; }'
    +   '</style>'
    + '</div>';
}

function inspirationConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _inspirationConfigBuildBodyHtml();

  slotEl.querySelectorAll('.insp-cfg-switch').forEach(function (cb) {
    cb.addEventListener('click', function () {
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
