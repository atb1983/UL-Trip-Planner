/**
 * CelestialOutlookConfigPanel — inspector-slot config for the Celestial Outlook widget.
 * =================================================================================
 *
 * The Celestial Outlook widget shows celestial events (sunrise/sunset, golden hour,
 * full & new moon, meteor showers, eclipses, planets, NEOs, seasonal markers,
 * Starlink passes / re-entries).
 *
 * Grouped options (user request, 2026-09): nine flat toggles was too many, so
 * the categories are grouped into three master switches — **Major Solar System**
 * (which is what puts the Sun and the Moon in the group), **Events & Watches**
 * and **Satellites** — with the individual categories available inside each
 * group's disclosure. The master switch writes the SAME `ne_cat_<key>`
 * localStorage keys the dashboard widget reads, so there is no persistence
 * contract change and no second adapter.
 *
 * Note there is deliberately no "Deep sky" group: the Celestial Outlook card does not
 * render deep-sky objects (that is the Celestial Outlook / Visible Tonight
 * surface), so offering a deep-sky toggle here would be a dead option.
 *
 * After each change the panel calls `window.globalRegenerateCelestialOutlook()`
 * (defined in CelestialOutlookWidget.mjs) so the card re-renders immediately.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var CELESTIAL_OUTLOOK_CONFIG_PANEL_ID = 'celestial-outlook-config';

/**
 * Canonical category metadata. `group` maps each category to its master switch.
 * Order here is the render order inside a group.
 */
var _NEAR_EVENTS_CATEGORIES = [
  { key: 'sun',     group: 'major',      titleKey: 'widget.celestialOutlook.cat.sun',     title: 'Sunrise & Sunset',   icon: '🌅', descKey: 'widget.celestialOutlook.cat.sunDesc',     desc: 'Daily sun rise/set times.' },
  { key: 'golden',  group: 'major',      titleKey: 'widget.celestialOutlook.cat.golden',  title: 'Golden Hour',        icon: '🌇', descKey: 'widget.celestialOutlook.cat.goldenDesc',  desc: 'Best light windows around dawn and dusk.' },
  { key: 'moon',    group: 'major',      titleKey: 'widget.celestialOutlook.cat.moon',    title: 'Full & New Moon',    icon: '🌕', descKey: 'widget.celestialOutlook.cat.moonDesc',    desc: 'Full and new moon phases in the week ahead.' },
  { key: 'planet',  group: 'major',      titleKey: 'widget.celestialOutlook.cat.planet',  title: 'Planets',            icon: '🪐', descKey: 'widget.celestialOutlook.cat.planetDesc',  desc: 'Planet positions and visibility.' },
  { key: 'meteor',  group: 'events',     titleKey: 'widget.celestialOutlook.cat.meteor',  title: 'Meteor Showers',     icon: '🌠', descKey: 'widget.celestialOutlook.cat.meteorDesc',  desc: 'Peak meteor shower activity.' },
  { key: 'eclipse', group: 'events',     titleKey: 'widget.celestialOutlook.cat.eclipse', title: 'Eclipses',           icon: '🌑', descKey: 'widget.celestialOutlook.cat.eclipseDesc', desc: 'Solar and lunar eclipses.' },
  { key: 'neo',     group: 'events',     titleKey: 'widget.celestialOutlook.cat.neo',     title: 'NEO Approaches',     icon: '☄️', descKey: 'widget.celestialOutlook.cat.neoDesc',     desc: 'Near-Earth object flybys.' },
  { key: 'season',  group: 'events',     titleKey: 'widget.celestialOutlook.cat.season',  title: 'Seasons & Solstices', icon: '🍂', descKey: 'widget.celestialOutlook.cat.seasonDesc', desc: 'Equinoxes, solstices and seasonal markers.' },
  { key: 'satellite', group: 'satellites', titleKey: 'widget.celestialOutlook.cat.satellite', title: 'Starlink passes & re-entries', icon: '🛰️', descKey: 'widget.celestialOutlook.cat.satelliteDesc', desc: 'Starlink passes and re-entry fireballs for your location.' }
];

/**
 * The master switches. Keys are the `ne_cat_*` category keys each group owns —
 * a group toggle turns all of them on or off at once.
 */
var _NEAR_EVENTS_GROUPS = [
  { key: 'major',      icon: '🪐', titleKey: 'widget.celestialOutlook.config.group.major',      title: 'Major Solar System', descKey: 'widget.celestialOutlook.config.group.majorDesc',      desc: 'The Sun, the Moon, the golden hours and the planets.' },
  { key: 'events',     icon: '🌠', titleKey: 'widget.celestialOutlook.config.group.events',     title: 'Events & Watches',   descKey: 'widget.celestialOutlook.config.group.eventsDesc',     desc: 'Meteor showers, eclipses, near-Earth objects and seasonal markers.' },
  { key: 'satellites', icon: '🛰️', titleKey: 'widget.celestialOutlook.config.group.satellites', title: 'Satellites',         descKey: 'widget.celestialOutlook.config.group.satellitesDesc', desc: 'Starlink passes and re-entry fireballs.' }
];

/** Category keys belonging to a group, in render order. */
function _nearEventsConfigGroupKeys(groupKey) {
  var keys = [];
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    if (_NEAR_EVENTS_CATEGORIES[i].group === groupKey) keys.push(_NEAR_EVENTS_CATEGORIES[i].key);
  }
  return keys;
}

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

/** Read one category flag (default on, mirroring the widget). */
function _nearEventsConfigIsOn(key) {
  try {
    return localStorage.getItem('ne_cat_' + key) !== 'false';
  } catch (_) { return true; }
}

/** Write one category flag — the ONLY persistence contract (`ne_cat_<key>`). */
function _nearEventsConfigSetOn(key, on) {
  try { localStorage.setItem('ne_cat_' + key, on ? 'true' : 'false'); } catch (_) {}
}

/** Aggregate state of a group's member categories. */
function _nearEventsConfigGroupState(groupKey) {
  var keys = _nearEventsConfigGroupKeys(groupKey);
  var on = 0;
  for (var i = 0; i < keys.length; i++) if (_nearEventsConfigIsOn(keys[i])) on++;
  return { on: on, total: keys.length, all: keys.length > 0 && on === keys.length, none: on === 0 };
}

/** How many categories are enabled across every group. */
function _nearEventsConfigTotalOn() {
  var on = 0;
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    if (_nearEventsConfigIsOn(_NEAR_EVENTS_CATEGORIES[i].key)) on++;
  }
  return on;
}

/**
 * Read the home location, or null when none is set. Deliberately does NOT fall
 * back to a hardcoded city — a wrong "best viewing times" strip for a location
 * the user is not at is worse than showing nothing (2026-09 audit).
 */
function _nearEventsConfigGetLocation() {
  try {
    if (typeof window !== 'undefined' && window.appDataStore && window.appDataStore.getHomeLocation) {
      var loc = window.appDataStore.getHomeLocation();
      if (loc && loc.lat != null && loc.lon != null) return loc;
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('user_location_coords');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') return parsed;
      }
    }
  } catch (_) {}
  return null;
}

function _nearEventsConfigFetchBestTimes() {
  var bestTimes = null;
  try {
    // AstroSkyPayload owns the persisted sky payload; the old
    // window.AstroEventsService read was always undefined (server-only), and it
    // also read a `data.sun.*` shape the payload never had — sunrise/sunset are
    // top-level fields.
    if (typeof window !== 'undefined' && window.AstroSkyPayload &&
        typeof window.AstroSkyPayload.read === 'function') {
      var loc = _nearEventsConfigGetLocation();
      if (!loc) return null;
      var data = window.AstroSkyPayload.read();
      if (data && data.sunrise && data.sunset) {
        var sunrise = data.sunrise;
        var sunset = data.sunset;
        var morningGolden = null;
        var eveningGolden = null;
        if (sunrise) {
          var sd = new Date(sunrise);
          sd.setMinutes(sd.getMinutes() - 30);
          morningGolden = sd;
        }
        if (sunset) {
          var ed = new Date(sunset);
          ed.setMinutes(ed.getMinutes() + 30);
          eveningGolden = ed;
        }
        bestTimes = {
          sunrise: sunrise,
          sunset: sunset,
          morningGolden: morningGolden,
          eveningGolden: eveningGolden
        };
      }
    }
  } catch (_) {}
  return bestTimes;
}

function _nearEventsConfigFormatTime(ts) {
  if (!ts) return '';
  try {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    // Locale-aware 24h/12h formatting instead of a hand-rolled AM/PM clock.
    return new Intl.DateTimeFormat(_nearEventsConfigDetectLocale(), { hour: '2-digit', minute: '2-digit' }).format(d);
  } catch (_) { return ''; }
}

function _nearEventsConfigBuildBestTimesHtml() {
  var bt = _nearEventsConfigFetchBestTimes();
  if (!bt) return '';
  var html = '<div class="necfg-best-times">' +
    '<div class="necfg-best-title">' + _nearEventsConfigT('widget.celestialOutlook.config.bestTimes', 'Best viewing times today') + '</div>' +
    '<div class="necfg-best-grid">';
  if (bt.morningGolden) {
    html += '<div class="necfg-best-item">' +
      '<span class="necfg-best-ico">🌅</span>' +
      '<span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.morningGolden', 'Morning golden hour') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.morningGolden) + ' – ' + _nearEventsConfigFormatTime(bt.sunrise) + '</span>' +
    '</div>';
  }
  if (bt.sunrise) {
    html += '<div class="necfg-best-item">' +
      '<span class="necfg-best-ico">☀️</span>' +
      '<span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.sunrise', 'Sunrise') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.sunrise) + '</span>' +
    '</div>';
  }
  if (bt.sunset) {
    html += '<div class="necfg-best-item">' +
      '<span class="necfg-best-ico">🌇</span>' +
      '<span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.sunset', 'Sunset') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.sunset) + '</span>' +
    '</div>';
  }
  if (bt.eveningGolden) {
    html += '<div class="necfg-best-item">' +
      '<span class="necfg-best-ico">🌆</span>' +
      '<span class="necfg-best-label">' + _nearEventsConfigT('widget.celestialOutlook.config.eveningGolden', 'Evening golden hour') + '</span>' +
      '<span class="necfg-best-time">' + _nearEventsConfigFormatTime(bt.sunset) + ' – ' + _nearEventsConfigFormatTime(bt.eveningGolden) + '</span>' +
    '</div>';
  }
  html += '</div></div>';
  return html;
}

function _nearEventsConfigCategoryRow(item) {
  var on = _nearEventsConfigIsOn(item.key);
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
}

function _nearEventsConfigGroupHtml(group) {
  var keys = _nearEventsConfigGroupKeys(group.key);
  var state = _nearEventsConfigGroupState(group.key);
  var checked = state.all ? 'true' : (state.none ? 'false' : 'mixed');
  var countLabel = _nearEventsConfigT('widget.celestialOutlook.config.groupCount', '{n} of {m} on')
    .replace('{n}', state.on).replace('{m}', state.total);
  var rows = '';
  for (var i = 0; i < _NEAR_EVENTS_CATEGORIES.length; i++) {
    var item = _NEAR_EVENTS_CATEGORIES[i];
    if (item.group !== group.key) continue;
    rows += _nearEventsConfigCategoryRow(item);
  }
  return ''
    + '<section class="necfg-group" data-neg-key="' + group.key + '">'
    +   '<div class="necfg-row necfg-ghead">'
    +     '<button type="button" role="switch" class="pref-switch necfg-gswitch" data-neg-key="' + group.key + '"'
    +       ' aria-checked="' + checked + '"'
    +       ' aria-label="' + _nearEventsConfigT('widget.celestialOutlook.config.toggleGroup', 'Toggle all {group} events').replace('{group}', group.title) + '"></button>'
    +     '<div class="necfg-body">'
    +       '<div class="necfg-title">' + group.icon + ' ' + _nearEventsConfigT(group.titleKey, group.title) + '</div>'
    +       '<div class="necfg-desc">' + _nearEventsConfigT(group.descKey, group.desc) + '</div>'
    +       '<div class="necfg-gsub" data-neg-count="' + group.key + '">' + countLabel + '</div>'
    +     '</div>'
    +     '<button type="button" class="necfg-gexpand" data-neg-expand="' + group.key + '"'
    +       ' aria-expanded="false" aria-controls="necfg-items-' + group.key + '"'
    +       ' aria-label="' + _nearEventsConfigT('widget.celestialOutlook.config.showCats', 'Show categories') + '"'
    +       ' title="' + _nearEventsConfigT('widget.celestialOutlook.config.showCats', 'Show categories') + '">'
    +       '<span aria-hidden="true">⌄</span>'
    +     '</button>'
    +   '</div>'
    +   '<div class="necfg-group-items" id="necfg-items-' + group.key + '" hidden>' + rows + '</div>'
    + '</section>';
}

function _nearEventsConfigBuildBodyHtml() {
  var groups = _NEAR_EVENTS_GROUPS.map(_nearEventsConfigGroupHtml).join('');

  return ''
    + '<div class="necfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="necfg-intro">' + _nearEventsConfigT('widget.celestialOutlook.config.intro', 'Pick which celestial events the Celestial Outlook card shows. Switch a whole group on or off, or open a group to fine-tune each category. At least one category must stay enabled. Changes apply immediately.') + '</div>'
    +   _nearEventsConfigBuildBestTimesHtml()
    +   groups
    + '</div>';
}

/** Keep a group's master switch + "n of m on" label in sync with its members. */
function _nearEventsConfigSyncGroup(slotEl, groupKey) {
  var state = _nearEventsConfigGroupState(groupKey);
  var checked = state.all ? 'true' : (state.none ? 'false' : 'mixed');
  var master = slotEl.querySelector('.necfg-gswitch[data-neg-key="' + groupKey + '"]');
  if (master) master.setAttribute('aria-checked', checked);
  var countEl = slotEl.querySelector('[data-neg-count="' + groupKey + '"]');
  if (countEl) {
    countEl.textContent = _nearEventsConfigT('widget.celestialOutlook.config.groupCount', '{n} of {m} on')
      .replace('{n}', state.on).replace('{m}', state.total);
  }
}

function nearEventsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _nearEventsConfigBuildBodyHtml();

  function regenerate() {
    if (typeof window.globalRegenerateCelestialOutlook === 'function') {
      try { window.globalRegenerateCelestialOutlook(); } catch (_) {}
    }
  }

  // ── Group master switches: turn every member category on / off at once ──
  slotEl.querySelectorAll('.necfg-gswitch').forEach(function (master) {
    master.addEventListener('click', function () {
      var groupKey = master.getAttribute('data-neg-key');
      var keys = _nearEventsConfigGroupKeys(groupKey);
      var state = _nearEventsConfigGroupState(groupKey);
      var desired = !state.all; // mixed or all-on → turn off; all-off → turn on
      if (!desired) {
        var keeps = _nearEventsConfigTotalOn() - state.on;
        if (keeps === 0) {
          if (typeof globalShowToast === 'function') {
            globalShowToast(_nearEventsConfigT('widget.celestialOutlook.config.atLeastOne', 'At least one Celestial Outlook category must remain enabled.'), 'error');
          }
          return;
        }
      }
      for (var i = 0; i < keys.length; i++) _nearEventsConfigSetOn(keys[i], desired);
      var rows = slotEl.querySelectorAll('.necfg-switch[data-necat-key]');
      for (var r = 0; r < rows.length; r++) {
        var k = rows[r].getAttribute('data-necat-key');
        if (keys.indexOf(k) !== -1) rows[r].setAttribute('aria-checked', desired ? 'true' : 'false');
      }
      _nearEventsConfigSyncGroup(slotEl, groupKey);
      _nearEventsConfigFlashSave(slotEl);
      regenerate();
    });
  });

  // ── Group disclosures: reveal the individual categories on demand ──
  slotEl.querySelectorAll('.necfg-gexpand').forEach(function (toggle) {
    toggle.addEventListener('click', function () {
      var groupKey = toggle.getAttribute('data-neg-expand');
      var items = slotEl.querySelector('#necfg-items-' + groupKey);
      if (!items) return;
      var expanded = toggle.getAttribute('aria-expanded') === 'true';
      items.hidden = expanded;
      toggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      var label = _nearEventsConfigT(expanded ? 'widget.celestialOutlook.config.showCats' : 'widget.celestialOutlook.config.hideCats',
        expanded ? 'Show categories' : 'Hide categories');
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('title', label);
      toggle.classList.toggle('is-open', !expanded);
    });
  });

  slotEl.querySelectorAll('.necfg-switch[data-necat-key]').forEach(function (cb) {
    cb.addEventListener('click', function () {
      var key = cb.getAttribute('data-necat-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      if (!desired && _nearEventsConfigTotalOn() <= 1) {
        if (typeof globalShowToast === 'function') {
          globalShowToast(_nearEventsConfigT('widget.celestialOutlook.config.atLeastOne', 'At least one Celestial Outlook category must remain enabled.'), 'error');
        }
        return;
      }
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      _nearEventsConfigSetOn(key, desired);
      // Keep the owning group's master switch + count label honest.
      var owner = null;
      for (var gi = 0; gi < _NEAR_EVENTS_GROUPS.length; gi++) {
        if (_nearEventsConfigGroupKeys(_NEAR_EVENTS_GROUPS[gi].key).indexOf(key) !== -1) {
          owner = _NEAR_EVENTS_GROUPS[gi].key;
          break;
        }
      }
      if (owner) _nearEventsConfigSyncGroup(slotEl, owner);
      _nearEventsConfigFlashSave(slotEl);
      regenerate();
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

var CelestialOutlookConfigPanel = {
  mount: nearEventsConfigPanelMount,
  unmount: nearEventsConfigPanelUnmount,
  refresh: nearEventsConfigPanelRefresh,
  getContent: function () { return _nearEventsConfigBuildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.CelestialOutlookConfigPanel = CelestialOutlookConfigPanel;
}
