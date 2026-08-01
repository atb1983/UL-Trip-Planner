/**
 * NearEventsConfigPanel — inspector-slot config for the Near Events widget.
 * =================================================================================
 *
 * The Near Events widget shows celestial events (sunrise/sunset, golden hour,
 * full & new moon, meteor showers, eclipses, planets, NEOs, seasonal markers).
 * This panel lets the user show/hide each event category, persisted via the
 * SAME localStorage keys (`ne_cat_<key>`) the dashboard widget reads — so no
 * contract changes elsewhere. Mirrors the InspirationConfigPanel pattern
 * (pref-switch toggles + "at least one enabled" rule + save badge).
 *
 * After each toggle the panel calls `window.globalRegenerateNearEvents()`
 * (defined in NearEventsWidget.mjs) so the card re-renders immediately.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var NEAR_EVENTS_CONFIG_PANEL_ID = 'near-events-config';

var _NEAR_EVENTS_CATEGORIES = [
  { key: 'sun',     titleKey: 'widget.nearEvents.cat.sun',     title: 'Sunrise & Sunset',   icon: '🌅', descKey: 'widget.nearEvents.cat.sunDesc',     desc: 'Daily sun rise/set times.' },
  { key: 'golden',  titleKey: 'widget.nearEvents.cat.golden',  title: 'Golden Hour',        icon: '🌇', descKey: 'widget.nearEvents.cat.goldenDesc',  desc: 'Best light windows around dawn and dusk.' },
  { key: 'moon',    titleKey: 'widget.nearEvents.cat.moon',    title: 'Full & New Moon',    icon: '🌕', descKey: 'widget.nearEvents.cat.moonDesc',    desc: 'Full and new moon phases in the week ahead.' },
  { key: 'meteor',  titleKey: 'widget.nearEvents.cat.meteor',  title: 'Meteor Showers',     icon: '🌠', descKey: 'widget.nearEvents.cat.meteorDesc',  desc: 'Peak meteor shower activity.' },
  { key: 'eclipse', titleKey: 'widget.nearEvents.cat.eclipse', title: 'Eclipses',           icon: '🌑', descKey: 'widget.nearEvents.cat.eclipseDesc', desc: 'Solar and lunar eclipses.' },
  { key: 'planet',  titleKey: 'widget.nearEvents.cat.planet',  title: 'Planet Alignments',  icon: '🪐', descKey: 'widget.nearEvents.cat.planetDesc',  desc: 'Oppositions, conjunctions and peak views.' },
  { key: 'neo',     titleKey: 'widget.nearEvents.cat.neo',     title: 'NEO Approaches',     icon: '☄️', descKey: 'widget.nearEvents.cat.neoDesc',     desc: 'Near-Earth object flybys.' },
  { key: 'season',  titleKey: 'widget.nearEvents.cat.season',  title: 'Seasons & Solstices', icon: '🍂', descKey: 'widget.nearEvents.cat.seasonDesc', desc: 'Equinoxes, solstices and seasonal markers.' }
];

function _nearEventsConfigDetectLocale() {
  if (typeof window === 'undefined') return 'en';
  try {
    var s = window.localStorage && window.localStorage.getItem('td_locale');
    if (s === 'en' || s === 'es') return s;
  } catch (_) {}
  if (typeof navigator !== 'undefined' && navigator && navigator.language) {
    var l = String(navigator.language).slice(0, 2).toLowerCase();
    if (l === 'en' || l === 'es') return l;
  }
  return 'en';
}

function _nearEventsConfigT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
      var v = window.i18nDict[key][_nearEventsConfigDetectLocale()] || window.i18nDict[key].en;
      if (v != null && v !== '') return v;
    }
  } catch (_) {}
  return fallback || key;
}

function _nearEventsConfigBuildBodyHtml() {
  var rows = _NEAR_EVENTS_CATEGORIES.map(function (item) {
    var on = localStorage.getItem('ne_cat_' + item.key) !== 'false';
    var title = _nearEventsConfigT(item.titleKey, item.title);
    var desc = _nearEventsConfigT(item.descKey, item.desc);
    return ''
      + '<div class="necfg-row">'
      +   '<button type="button" role="switch" class="pref-switch necfg-switch" data-necat-key="' + item.key + '" aria-checked="' + (on ? 'true' : 'false') + '"></button>'
      +   '<div class="necfg-body">'
      +     '<div class="necfg-title">' + item.icon + ' ' + title + '</div>'
      +     '<div class="necfg-desc">' + desc + '</div>'
      +   '</div>'
      + '</div>';
  }).join('');

  return ''
    + '<div class="necfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="necfg-intro">' + _nearEventsConfigT('widget.nearEvents.config.intro', 'Pick which celestial events the Near Events card shows. At least one category must stay enabled. Changes apply immediately.') + '</div>'
    +   rows
    + '</div>';
}

function nearEventsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _nearEventsConfigBuildBodyHtml();

  slotEl.querySelectorAll('.necfg-switch').forEach(function (cb) {
    cb.addEventListener('click', function () {
      var key = cb.getAttribute('data-necat-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      if (!desired) {
        var stillOn = Array.prototype.filter.call(
          slotEl.querySelectorAll('.necfg-switch'),
          function (el) { return el !== cb && el.getAttribute('aria-checked') === 'true'; }
        ).length;
        if (stillOn === 0) {
          if (typeof globalShowToast === 'function') {
            globalShowToast(_nearEventsConfigT('widget.nearEvents.config.atLeastOne', 'At least one Near Events category must remain enabled.'), 'error');
          }
          return;
        }
      }
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      try { localStorage.setItem('ne_cat_' + key, desired ? 'true' : 'false'); } catch (_) {}
      _nearEventsConfigFlashSave(slotEl);
      // Re-render the dashboard Near Events card so the change shows immediately.
      if (typeof window.globalRegenerateNearEvents === 'function') {
        try { window.globalRegenerateNearEvents(); } catch (_) {}
      }
    });
  });
}

// Show a "Saving…" → "Saved ✓" badge inside the panel after each toggle.
// Mirrors the Inspiration config panel (and the Preferences auto-save chip)
// but is self-contained in the inspector slot.
function _nearEventsConfigFlashSave(scope) {
  var badge = scope && scope.querySelector ? scope.querySelector('[data-cfg-save-badge]') : null;
  if (!badge) return;
  if (badge._cfgSaveTimer) { clearTimeout(badge._cfgSaveTimer); badge._cfgSaveTimer = null; }
  badge.hidden = false;
  badge.setAttribute('data-state', 'saving');
  badge.textContent = '⏳ Saving…';
  badge._cfgSaveTimer = setTimeout(function () {
    badge.setAttribute('data-state', 'saved');
    badge.textContent = '✓ Saved';
    badge._cfgSaveTimer = setTimeout(function () { badge.hidden = true; }, 1400);
  }, 250);
}

function nearEventsConfigPanelUnmount() { /* no-op */ }
function nearEventsConfigPanelRefresh(slotEl) { nearEventsConfigPanelMount(slotEl); }

var NearEventsConfigPanel = {
  mount: nearEventsConfigPanelMount,
  unmount: nearEventsConfigPanelUnmount,
  refresh: nearEventsConfigPanelRefresh,
  getContent: function () { return _nearEventsConfigBuildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.NearEventsConfigPanel = NearEventsConfigPanel;
}
