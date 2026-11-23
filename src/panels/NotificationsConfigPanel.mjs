/**
 * NotificationsConfigPanel — inspector-slot config for the Notifications
 * extension.
 * =================================================================================
 *
 * Notifications used to be a flat inline section in the Preferences dialog
 * (switches for celestial / weather / trip-day + a master toggle). Per the
 * contextual-settings redesign (the same move the Inspiration source toggles
 * made into InspirationConfigPanel), the toggles now live in a dedicated
 * right-side config panel opened from the Notifications tile's "Configure"
 * button.
 *
 * Reads from the catalogs's NOTIFICATION_TYPE_MAP (compiled from
 * plugin-surfaces.json5) so new notification types added to any plugin
 * entry automatically appear here without code changes. Types are grouped
 * by their owning plugin, showing the plugin's icon + label as a section
 * header.
 *
 * Writes the SAME localStorage contract the rest of the app reads via
 * window.globalGetNotificationPrefs() / globalSetNotificationPref() — so no
 * callers elsewhere need to change. The master switch (notificationsEnabled)
 * gates all sub-toggles, mirroring the legacy footer behaviour.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var NOTIFICATIONS_CONFIG_PANEL_ID = 'notifications-config';
var _QUIET_HOURS_KEY = 'td_notifications_quiet_hours';

// PR-TF.19: resolve an i18n key through the dict with a hardcoded fallback
// (matches the panel's existing hardcoded-EN convention while new strings
// carry EN+ES entries).
// Declared as `var _t = function _t(...)` (NOT a bare `function _t`) — the
// panels are inlined into ONE module-scoped script, where a top-level
// `function` declaration is a lexical binding and would collide with the
// other panels' `var _t` (redeclaration error). A `var` assignment
// redeclares safely across the inlined files (see panel-content.tests.js).
var _t = function _t(key, fallback, vars) {
  var out = fallback || key;
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    var viaGlobal = window.globalT(key);
    if (typeof viaGlobal === 'string' && viaGlobal && viaGlobal !== key) {
      out = viaGlobal;
    }
  }
  if (vars && typeof out === 'string') {
    for (var vk in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, vk)) {
        out = out.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
  }
  return out;
};

// Leading UL_ICONS glyph for the bulk-toggle buttons. Two reasons it is not a
// bare emoji: the emoji-presentation audit forbids a pictograph alone in an
// icon position (a text-default codepoint falls through the whole font chain
// and renders as the OS last-resort box), and UL_ICONS glyphs inherit
// `currentColor`, so each button's tint tints its own icon for free.
// Same `var _x = function _x(...)` shape as `_t` — these panels are inlined
// into ONE module-scoped script, where a bare `function` declaration would
// collide with another panel's binding of the same name. A missing UL_ICONS
// degrades to an empty (invisible) icon rather than throwing inside a render
// loop; the label text is what names the control either way.
var _notifIcon = function _notifIcon(name) {
  if (typeof window === 'undefined' || !window.UL_ICONS) return '';
  return window.globalIconSpan
    ? window.globalIconSpan(name, 'notif-cfg-group-action-ico')
    : '<span class="ul-ico notif-cfg-group-action-ico" aria-hidden="true">' + (window.UL_ICONS[name] || '') + '</span>';
}

// Attribute-value escaper for the row markup below. A TEXT attribute is TEXT,
// never markup (AGENTS.md §3.6): interpolating an HTML fragment into `title=`
// terminates the attribute at its first inner quote. Declared as a `var`
// assignment, not a bare `function`, because every panel is inlined into ONE
// module-scoped script where a top-level `function` binding would collide.
var _escAttr = function _escAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

// ── Fallback type map if the catalog hasn't loaded yet ────────────────
var _FALLBACK_NOTIF_MAP = {
  'severeWeather':  { type: 'severeWeather',  label: 'Severe weather alerts',       icon: '⛈️', desc: 'High wind, heavy rain, or storm warnings during your trip.', tier: 'basic', defaultOn: true },
  'tempExtreme':    { type: 'tempExtreme',    label: 'Temperature extremes',        icon: '🌡️', desc: 'Feels-like temps below freezing or above heat thresholds.', tier: 'basic', defaultOn: true },
  'freezeWatch':    { type: 'freezeWatch',    label: 'Freeze warnings',             icon: '🥶',  desc: 'Overnight low below freezing during your trip.', tier: 'pro', defaultOn: true },
  'precipitation':  { type: 'precipitation',  label: 'Rain/snow likelihood',        icon: '🌧️', desc: 'Precipitation probability > 70% during active mission hours.', tier: 'basic', defaultOn: true },
  'lightningRisk':  { type: 'lightningRisk',  label: 'Lightning risk',              icon: '⚡', desc: 'Thunderstorm probability > 40% near exposed terrain.', tier: 'pro', defaultOn: false },
  'tripDay':        { type: 'tripDay',        label: 'Trip-day reminders',          icon: '📅', desc: '24h reminder before any archived trip date.', tier: 'pro', defaultOn: true },
  'eventReminder':  { type: 'eventReminder',  label: 'Event reminders',             icon: '⏰', desc: 'One-off reminders for scheduled events in your timeline.', tier: 'pro', defaultOn: true },
  'missionComplete':{ type: 'missionComplete',label: 'Mission complete',            icon: '🏁', desc: 'When a trip is marked complete.', tier: 'pro', defaultOn: true },
  'departure':      { type: 'departure',      label: 'Departure reminder',          icon: '🚀', desc: 'When your trip is deployed and leaving soon.', tier: 'pro', defaultOn: true },
  'meteorShower':   { type: 'meteorShower',   label: 'Meteor shower peaks',         icon: '🌠', desc: 'Peak meteor shower activity during your trip window.', tier: 'pro', defaultOn: false },
};

// ── Grouped plugin order for rendering ───────────────────────────────
var _PLUGIN_RENDER_ORDER = {
  'system':     0,
  'weather':    1,
  // Pitch Guide is its own Pro plugin (2026-08 restore): its
  // pitchWind/pitchCold notifications render under the pitch group.
  'pitch':      7,
  'celestial':  2,
  'lunar':      3,
  'map':        4,
  'gearManager': 5,
  'insights':   6,
  'nutrition':  8,
  'lifetime':   9,
  'achievements': 10,
  'network':    11,
  'notifications': 12
};

// ── Resolve the notification type map (catalog → fallback) ───────────
function _getNotifMap() {
  if (typeof window.NOTIFICATION_TYPE_MAP === 'object' && window.NOTIFICATION_TYPE_MAP !== null) {
    return window.NOTIFICATION_TYPE_MAP;
  }
  return _FALLBACK_NOTIF_MAP;
}

// ── Wired types registry (catalog → NotificationCenter.WIRED_TYPES) ──
// NotificationCenter declares which notification types have a REAL producer
// behind them today (exposed as NotificationCenter.WIRED_TYPES). Types that
// exist in the catalog but are NOT wired are marked "Not yet active" in
// this panel — the toggle would do nothing today. When the center hasn't
// loaded (pre-boot / test harness), null disables the marking so the panel
// never hides rows it can't judge.
function _wiredTypesSet() {
  try {
    if (typeof window !== 'undefined' && window.NotificationCenter
        && Array.isArray(window.NotificationCenter.WIRED_TYPES)) {
      var set = {};
      window.NotificationCenter.WIRED_TYPES.forEach(function (t) { set[t] = true; });
      return set;
    }
  } catch (_) { /* fall through */ }
  return null;
}

// ── Resolve the plugin list (catalog → built-in fallback) ────────────
function _getPluginMap() {
  if (typeof window.pluginList === 'object' && window.pluginList !== null && typeof window.pluginList.forEach === 'function') {
    var map = {};
    window.pluginList.forEach(function (p) { map[p.id] = p; });
    return map;
  }    // Minimal fallback for the known plugin IDs. Pitch Guide is its own
  // Pro plugin (2026-08 restore); pitchWind/pitchCold notifications render
  // under the pitch group via NOTIFICATION_TYPE_MAP.
  return {
    'system':        { id: 'system',        label: 'System Core',           icon: '🔧' },
    'weather':       { id: 'weather',       label: 'Weather Forecast',      icon: '🌤️' },
    'pitch':         { id: 'pitch',         label: 'Pitch Guide',           icon: '⛺' },
    'celestial':     { id: 'celestial',     label: 'Celestial Outlook',     icon: '🔭' },
    'lunar':         { id: 'lunar',         label: 'Lunar Forecast',        icon: '🌙' },
    'sky':           { id: 'sky',           label: 'Sky Map',               icon: '🌌' },
    'map':           { id: 'map',           label: 'In-App Map',            icon: '🌍' },
    'gearManager':  { id: 'gearManager',  label: 'Gear Manager',           icon: '🎒' },
    'insights':      { id: 'insights',      label: 'Trip Insights',         icon: '🛡️' },
    'nutrition':     { id: 'nutrition',     label: 'Nutrition & Hydration', icon: '🍎' },
    'lifetime':      { id: 'lifetime',      label: 'Lifetime Stats',        icon: '📊' },
    'achievements':  { id: 'achievements',  label: 'Achievements',          icon: '🏆' },
    'network':       { id: 'network',       label: 'Network Control',       icon: '📡' },
    'notifications': { id: 'notifications', label: 'Notifications',         icon: '🔔' }
  };
}

// ── Check if a plugin is enabled (reads localStorage plugin_* flag) ──
function _isPluginEnabled(pid) {
  // The notifications plugin owns this panel — always show its config
  if (pid === 'notifications') return true;
  try {
    return localStorage.getItem('plugin_' + pid) !== 'false';
  } catch (_) { return true; }
}

// ── Build notification sections grouped by category ───────────────────
// We group by user-facing category (not owning plugin) so related alerts
// stay together. Only wired/supported notification types are shown when a
// wired-types registry is available.
var _NOTIF_CATEGORY_META = {
  trip:      { id: 'trip',      label: 'Trip & reminders',      icon: '🚀', order: 1 },
  weather:   { id: 'weather',   label: 'Weather & conditions',  icon: '🌤️', order: 2 },
  celestial: { id: 'celestial', label: 'Sky & celestial',       icon: '🌌', order: 3 },
  progress:  { id: 'progress',  label: 'Progress & milestones', icon: '🏁', order: 4 },
  other:     { id: 'other',     label: 'Other alerts',          icon: '🔔', order: 5 }
};

var _NOTIF_TYPE_CATEGORY = {
  departure: 'trip',
  tripDay: 'trip',
  eventReminder: 'trip',
  missionComplete: 'progress',
  severeWeather: 'weather',
  tempExtreme: 'weather',
  freezeWatch: 'weather',
  precipitation: 'weather',
  lightningRisk: 'weather',
  meteorShower: 'celestial',
  eclipseEvent: 'celestial',
  planetAlignment: 'celestial',
  waterApproach: 'trip',
  achievementUnlock: 'progress'
};

function _notifCategoryFor(def) {
  var type = def && def.type ? String(def.type) : '';
  if (_NOTIF_TYPE_CATEGORY[type]) return _NOTIF_TYPE_CATEGORY[type];
  var pid = String((def && def.pluginId) || '');
  if (pid === 'weather') return 'weather';
  if (pid === 'celestial' || pid === 'lunar' || pid === 'sky') return 'celestial';
  if (pid === 'notifications') return 'trip';
  return 'other';
}

function _buildGroupedSections() {
  var notifMap = _getNotifMap();
  var wiredSet = _wiredTypesSet();

  // Collect supported types by display category.
  var groups = {};
  for (var typeKey in notifMap) {
    if (!notifMap.hasOwnProperty(typeKey)) continue;
    var def = notifMap[typeKey];
    if (!def || !def.type) continue;
    if (wiredSet && wiredSet[def.type] !== true) continue;
    var pid = def.pluginId || 'notifications';
    if (!_isPluginEnabled(pid)) continue;
    var cid = _notifCategoryFor(def);
    if (!groups[cid]) groups[cid] = [];
    groups[cid].push(def);
  }

  for (var gCid in groups) {
    if (!groups.hasOwnProperty(gCid)) continue;
    groups[gCid].sort(function (a, b) {
      return String(a.label || '').localeCompare(String(b.label || ''));
    });
  }

  var ordered = [];
  for (var cid in groups) {
    if (!groups.hasOwnProperty(cid)) continue;
    if (groups[cid] && groups[cid].length) ordered.push(cid);
  }
  ordered.sort(function (a, b) {
    var ma = (_NOTIF_CATEGORY_META[a] && _NOTIF_CATEGORY_META[a].order) || 99;
    var mb = (_NOTIF_CATEGORY_META[b] && _NOTIF_CATEGORY_META[b].order) || 99;
    if (ma !== mb) return ma - mb;
    var la = String((_NOTIF_CATEGORY_META[a] && _NOTIF_CATEGORY_META[a].label) || a);
    var lb = String((_NOTIF_CATEGORY_META[b] && _NOTIF_CATEGORY_META[b].label) || b);
    return la.localeCompare(lb);
  });

  var categoryMap = {};
  ordered.forEach(function (id) {
    categoryMap[id] = _NOTIF_CATEGORY_META[id] || { id: id, label: id, icon: '🔔' };
  });

  return { groups: groups, ordered: ordered, pluginMap: categoryMap };
}

// The master card states the state in words. A raw "7/10 on" chip made the
// reader do the arithmetic; "All on" / "7 of 10 on" / "Paused" says whether
// alerts are actually reaching them.
function _notifMasterStatus(masterOn, enabled, total) {
  if (!masterOn) return _t('notif.master.paused', 'Paused');
  if (enabled === 0) return _t('notif.master.allOff', 'All off');
  if (total > 0 && enabled >= total) return _t('notif.master.allOn', 'All on');
  return _t('notif.master.partial', '{on} of {total} on', { on: enabled, total: total });
}

function _notificationsConfigBuildBodyHtml(note, quietHours) {
  var prefs = {};
  try {
    if (typeof window.globalGetNotificationPrefs === 'function') {
      prefs = window.globalGetNotificationPrefs() || {};
    }
  } catch (_) {}
  var masterOn = prefs.notificationsEnabled !== false;

  var grouped = _buildGroupedSections();

  // Tally totals for the summary strip — supported/wired alert types only.
  var totalTypes = 0;
  var enabledTypes = 0;
  grouped.ordered.forEach(function (cid) {
    var types = grouped.groups[cid];
    if (!types) return;
    types.forEach(function (def) {
      totalTypes++;
      var prefKey = 'notif_' + def.type;
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      if (on) enabledTypes++;
    });
  });

  var masterStatus = _notifMasterStatus(masterOn, enabledTypes, totalTypes);

  // Build HTML for each category group.
  var sectionsHtml = '';
  grouped.ordered.forEach(function (cid) {
    var types = grouped.groups[cid];
    if (!types || types.length === 0) return;

    var cat = grouped.pluginMap[cid] || { label: cid, icon: '🔔' };

    var groupTotal = types.length;
    var groupOn = 0;
    types.forEach(function (def) {
      var prefKey = 'notif_' + def.type;
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      if (on) groupOn++;
    });
    // ONE group action, not an Enable all + Disable all pair under every
    // heading: the button states what pressing it will do and flips the group.
    var groupAllOn = groupTotal > 0 && groupOn >= groupTotal;
    var groupActionLabel = groupAllOn
      ? _t('notif.group.turnOff', 'Turn all off')
      : _t('notif.group.turnOn', 'Turn all on');

    var sectionHtml = ''
      + '<div class="notif-cfg-group" data-notif-group="' + cid + '">'
      + '<div class="notif-cfg-plugin-header">'
      +   '<span class="notif-cfg-plugin-icon" aria-hidden="true">' + (cat.icon || '🔔') + '</span>'
      +   '<span class="notif-cfg-plugin-name">' + _escAttr(cat.label || cid) + '</span>'
      +   '<span class="notif-cfg-group-count">' + groupOn + '/' + groupTotal + '</span>'
      + '</div>'
      + (groupTotal > 0 ? '<div class="notif-cfg-group-actions">'
      +   '<button type="button" class="ul-cta ul-cta--secondary ul-cta--sm notif-cfg-group-action notif-cfg-group-action--toggle" data-notif-group-action="' + cid + '" data-notif-group-value="toggle" aria-label="' + _escAttr(groupActionLabel) + '">'
      +     _notifIcon(groupAllOn ? 'svgX' : 'svgCheck') + '<span class="notif-cfg-group-action-lbl">' + _escAttr(groupActionLabel) + '</span></button>'
      + '</div>' : '');

    types.forEach(function (def) {
      var prefKey = 'notif_' + def.type;
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      // data-search = lowercased label + desc haystack (same convention as
      // GearCloset's cards) so the filter matches name OR description.
      var searchHay = String(def.label + ' ' + (def.desc || '')).toLowerCase().replace(/"/g, '&quot;');
      sectionHtml += ''
        + '<div class="notif-cfg-row" data-notif-row="' + prefKey + '" data-search="' + searchHay + '">'
        +   '<span class="notif-cfg-row-icon" aria-hidden="true">' + (def.icon || '🔔') + '</span>'
        +   '<div class="notif-cfg-body">'
        +     '<div class="notif-cfg-title">' + _escAttr(def.label || '') + '</div>'
        +     '<div class="notif-cfg-desc">' + _escAttr(def.desc || '') + '</div>'
        +   '</div>'
        +   '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="' + prefKey + '" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + _escAttr(def.label || '') + '"' + (masterOn ? '' : ' disabled') + '></button>'
        + '</div>';
    });

    sectionHtml += '</div>'; // close group
    sectionsHtml += sectionHtml;
  });

  return ''
    + '<div class="notif-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="notif-cfg-head notif-cfg-master-card">'
    +     '<span class="notif-cfg-head-icon" aria-hidden="true">🔔</span>'
    +   '<div class="notif-cfg-head-copy">'
    +       '<div class="notif-cfg-head-title">Notifications</div>'
    +       '<div class="notif-cfg-head-desc">' + _t('notif.cfg.masterDesc', 'In-app feed and toasts work without browser permission.') + '</div>'
    +     '</div>'
    +     '<div class="notif-cfg-head-actions">'
    +       '<span class="notif-cfg-group-count notif-cfg-head-count">' + masterStatus + '</span>'
    +       '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="notificationsEnabled" aria-checked="' + (masterOn ? 'true' : 'false') + '" aria-label="' + _t('notifications.config.enable', 'Enable notifications') + '"></button>'
    +     '</div>'
    +   '</div>'
    +   (quietHours || '')
    +   _notificationsConfigSearchBox()
    +   '<div class="notif-cfg-sub">' + sectionsHtml + '</div>'
    +   '<div class="notif-cfg-search-empty" data-notif-search-empty hidden role="status">' + _t('notif.search.noResults', 'No notifications match your search.') + '</div>'
    // Footnote, not a banner: the panel's own title leads, and the offline
    // guidance reads last, under the list it applies to.
    +   (note || '')
    + '</div>';
}

// Show a "Saving…" → "Saved ✓" badge inside the panel after each toggle.
var _notificationsConfigFlashSave = function _notificationsConfigFlashSave(scope) {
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
};

// User request: search/filter box above the notification type list.
// Filters the per-type rows live; the empty state sits below the list so
// it only appears when the filter excludes everything.
function _notificationsConfigSearchBox() {
  return '<div class="notif-cfg-search">'
    + '<span class="notif-cfg-search-icon" aria-hidden="true">🔍</span>'
    + '<input type="search" class="notif-cfg-search-input" data-notif-search placeholder="' + _t('notif.search.placeholder', 'Search notifications…') + '" aria-label="' + _t('notif.search.label', 'Search notifications') + '" autocomplete="off">'
    + '<button type="button" class="notif-cfg-search-clear" data-notif-search-clear hidden aria-label="' + _t('notif.search.clear', 'Clear search') + '">×</button>'
    + '</div>';
}

function notificationsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  // Keep notification categories visible even when individual plugin sources
  // vary; this gives users a consistent safety/planning/engagement grouping.
  var categoryStatus = '<div class="notif-category-status">Safety and planning alerts stay available offline when already scheduled.</div>';
  // Plugin-level gate: if the notifications plugin is disabled, show a
  // disabled message instead of the config UI.
  var notificationsPluginEnabled = true;
  try { notificationsPluginEnabled = localStorage.getItem('plugin_notifications') !== 'false'; } catch (_) {}
  if (!notificationsPluginEnabled) {
    slotEl.innerHTML = '<div class="notif-cfg notif-cfg-locked">'
      + '<div class="notif-cfg-locked-icon" aria-hidden="true">🔒</div>'
      + '<div class="notif-cfg-locked-title">Notifications Disabled</div>'
      + '<div class="notif-cfg-locked-desc">Enable the Notifications plugin in Preferences to configure alerts.</div>'
      + '</div>';
    return;
  }
  // Both blocks render INSIDE the .notif-cfg padded wrapper so the whole
  // panel shares the same gutter: the category status sits at the top,
  // quiet hours directly below the panel head (user request).
  // Quiet hours is a compact card, not a second form: label + hint share a
  // line with the switch, and the two times only become editable when the
  // toggle is on (a disabled-looking input that still accepts a value is a
  // trap).
  var quietHoursHtml = '<div class="notif-quiet-hours" aria-labelledby="notif-quiet-hours-title">'
    + '<div class="notif-quiet-hours-head">'
    +   '<span class="notif-quiet-hours-icon" aria-hidden="true">🌙</span>'
    +   '<div class="notif-quiet-hours-copy">'
    +     '<label id="notif-quiet-hours-title">' + _t('notif.quiet.title', 'Quiet hours') + '</label>'
    +     '<p class="notif-quiet-hours-hint">' + _t('notif.quiet.hint', 'No alerts are delivered between these hours.') + '</p>'
    +   '</div>'
    +   '<button type="button" role="switch" class="pref-switch notif-cfg-switch notif-quiet-switch" id="notif-quiet-hours-enabled" aria-checked="false" aria-label="' + _t('notif.quiet.enable', 'Enable quiet hours') + '"></button>'
    + '</div>'
    + '<div class="notif-quiet-hours-controls" hidden>'
    +   '<span class="notif-quiet-hours-times"><input type="time" id="notif-quiet-start" value="22:00" aria-label="' + _t('notif.quiet.start', 'Quiet hours start') + '"> <span class="notif-quiet-hours-sep">' + _t('notif.quiet.to', 'to') + '</span> <input type="time" id="notif-quiet-end" value="07:00" aria-label="' + _t('notif.quiet.end', 'Quiet hours end') + '"></span>'
    + '</div>'
    + '</div>';
  slotEl.innerHTML = _notificationsConfigBuildBodyHtml(categoryStatus, quietHoursHtml);
  try {
    var quiet = JSON.parse(localStorage.getItem(_QUIET_HOURS_KEY) || '{}');
    var quietEnabled = document.getElementById('notif-quiet-hours-enabled');
    var quietStart = document.getElementById('notif-quiet-start');
    var quietEnd = document.getElementById('notif-quiet-end');
    // The quiet-hours toggle is a canonical pref-switch button (aria-checked
    // drives the visual), not a checkbox — restore via aria-checked.
    if (quietEnabled) quietEnabled.setAttribute('aria-checked', quiet.enabled === true ? 'true' : 'false');
    if (quietStart && quiet.start) quietStart.value = quiet.start;
    if (quietEnd && quiet.end) quietEnd.value = quiet.end;
    // Times are only editable while quiet hours are on.
    var syncQuietTimes = function () {
      var on = !!quietEnabled && quietEnabled.getAttribute('aria-checked') === 'true';
      [quietStart, quietEnd].forEach(function (el) { if (el) el.disabled = !on; });
      // No dead time pickers: when quiet hours are off the whole control row
      // stands down, so the card is label + switch rather than three dimmed
      // controls the user cannot use.
      var controls = slotEl.querySelector('.notif-quiet-hours-controls');
      if (controls) controls.hidden = !on;
    };
    syncQuietTimes();
    var quietPersist = function () {
      try {
        localStorage.setItem(_QUIET_HOURS_KEY, JSON.stringify({
          enabled: quietEnabled.getAttribute('aria-checked') === 'true',
          start: quietStart.value,
          end: quietEnd.value
        }));
      } catch (_) {}
    };
    if (quietEnabled) quietEnabled.addEventListener('click', function () {
      var nowOn = quietEnabled.getAttribute('aria-checked') === 'true';
      quietEnabled.setAttribute('aria-checked', nowOn ? 'false' : 'true');
      syncQuietTimes();
      quietPersist();
      _notificationsConfigFlashSave(slotEl);
    });
    [quietStart, quietEnd].forEach(function (el) { if (el) el.addEventListener('change', quietPersist); });
  } catch (_) {}

  var sub = slotEl.querySelector('.notif-cfg-sub');
  function syncSubDisabled(masterOn) {
    if (!sub) return;
    sub.classList.toggle('is-disabled', !masterOn);
    slotEl.querySelectorAll('.notif-cfg-switch[data-notif-key]:not([data-notif-key="notificationsEnabled"])').forEach(function (cb) {
      if (masterOn) { cb.removeAttribute('disabled'); }
      else { cb.setAttribute('disabled', 'true'); }
    });
  }

  // Keep the overall count in the head live after any toggle.
  function syncSummaryStrip() {
    var prefsNow = {};
    try {
      if (typeof window.globalGetNotificationPrefs === 'function') {
        prefsNow = window.globalGetNotificationPrefs() || {};
      }
    } catch (_) {}
    var groupedNow = _buildGroupedSections();
    var tot = 0, on = 0;
    groupedNow.ordered.forEach(function (cid) {
      var types = groupedNow.groups[cid];
      if (!types) return;
      types.forEach(function (def) {
        tot++;
        var prefKey = 'notif_' + def.type;
        if (prefsNow[prefKey] !== undefined ? prefsNow[prefKey] !== false : def.defaultOn !== false) on++;
      });
    });
    var masterCb = slotEl.querySelector('.notif-cfg-switch[data-notif-key="notificationsEnabled"]');
    var masterNow = masterCb
      ? masterCb.getAttribute('aria-checked') === 'true'
      : prefsNow.notificationsEnabled !== false;
    var headChip = slotEl.querySelector('.notif-cfg-head .notif-cfg-head-count');
    if (headChip) headChip.textContent = _notifMasterStatus(masterNow, on, tot);
    syncGroupActions();
  }
  // Keep each group's count chip and single toggle aligned with its switches
  // after any individual or bulk toggle — no stale "Turn all off" label.
  function syncGroupActions() {
    slotEl.querySelectorAll('.notif-cfg-group[data-notif-group]').forEach(function (group) {
      var allOn = true;
      var groupTotal = 0;
      var groupOn = 0;
      group.querySelectorAll('.notif-cfg-switch[data-notif-key]').forEach(function (cb) {
        groupTotal++;
        if (cb.getAttribute('aria-checked') === 'true') groupOn++;
        else allOn = false;
      });
      var count = group.querySelector('.notif-cfg-group-count');
      if (count) count.textContent = groupOn + '/' + groupTotal;
      var btn = group.querySelector('.notif-cfg-group-action');
      if (!btn || groupTotal === 0) return;
      var label = allOn
        ? _t('notif.group.turnOff', 'Turn all off')
        : _t('notif.group.turnOn', 'Turn all on');
      btn.setAttribute('aria-label', label);
      btn.innerHTML = _notifIcon(allOn ? 'svgX' : 'svgCheck')
        + '<span class="notif-cfg-group-action-lbl">' + _escAttr(label) + '</span>';
    });
  }
  syncSummaryStrip();

  slotEl.querySelectorAll('.notif-cfg-switch').forEach(function (cb) {
    // The quiet-hours toggle is a pref-switch but NOT a notification-pref
    // switch: it has no data-notif-key and is wired (with its own storage
    // + save-flash) by the quiet-hours block above. Skip it here so the
    // generic handler never calls globalSetNotificationPref(null, …).
    if (!cb.hasAttribute('data-notif-key')) return;
    cb.addEventListener('click', function () {
      var key = cb.getAttribute('data-notif-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      if (typeof window.globalSetNotificationPref === 'function') {
        window.globalSetNotificationPref(key, desired);
      }
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      _notificationsConfigFlashSave(slotEl);
      syncSummaryStrip();
      if (key === 'notificationsEnabled') {
        syncSubDisabled(desired);
        if (!desired && typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('notif.perm.pausedToast', 'All notifications paused.'), 'info');
        }
      }
    });
  });

  // One per-group toggle flips every switch in the group. It lives inside
  // .notif-cfg-sub, so the master-switch is-disabled gate (pointer-events:none)
  // disables it automatically with the rows.
  slotEl.querySelectorAll('.notif-cfg-group-action').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var pid = btn.getAttribute('data-notif-group-action');
      var value = btn.getAttribute('data-notif-group-value');
      if (!pid || value !== 'toggle') return;
      var group = slotEl.querySelector('.notif-cfg-group[data-notif-group="' + pid + '"]');
      if (!group) return;
      // Flip the whole group: if every switch is on, the action turns them
      // all off; otherwise it turns the partial/empty group all on.
      var allOn = true;
      group.querySelectorAll('.notif-cfg-switch[data-notif-key]').forEach(function (cb) {
        if (cb.getAttribute('aria-checked') !== 'true') allOn = false;
      });
      var desired = !allOn;
      var changed = false;
      group.querySelectorAll('.notif-cfg-switch[data-notif-key]').forEach(function (cb) {
        var key = cb.getAttribute('data-notif-key');
        var wasOn = cb.getAttribute('aria-checked') === 'true';
        if (wasOn === desired) return;
        cb.setAttribute('aria-checked', desired ? 'true' : 'false');
        if (typeof window.globalSetNotificationPref === 'function') {
          window.globalSetNotificationPref(key, desired);
        }
        changed = true;
      });
      if (changed) {
        _notificationsConfigFlashSave(slotEl);
        syncSummaryStrip();
      }
    });
  });
  // User request: search/filter over the notification type list. Filters
  // the per-type rows live; groups with no matches collapse; the empty
  // state shows only when the filter excludes everything.
  var searchInput = slotEl.querySelector('[data-notif-search]');
  var searchClear = slotEl.querySelector('[data-notif-search-clear]');
  var searchEmpty = slotEl.querySelector('[data-notif-search-empty]');
  function applySearchFilter() {
    if (!searchInput) return;
    var q = (searchInput.value || '').trim().toLowerCase();
    var anyVisible = false;
    slotEl.querySelectorAll('.notif-cfg-row[data-notif-row]').forEach(function (row) {
      // Haystack = the stamped data-search (label + desc) — same contract as
      // GearCloset cards; textContent/aria-label are fallbacks.
      var hay = String(row.getAttribute('data-search') || row.textContent || '').toLowerCase();
      var show = q === '' || hay.indexOf(q) !== -1;
      row.hidden = !show;
      if (show) anyVisible = true;
    });
    slotEl.querySelectorAll('.notif-cfg-group').forEach(function (group) {
      var visible = false;
      group.querySelectorAll('.notif-cfg-row[data-notif-row]').forEach(function (row) {
        if (!row.hidden) visible = true;
      });
      group.hidden = !visible;
    });
    if (searchEmpty) searchEmpty.hidden = q === '' || anyVisible;
    if (searchClear) searchClear.hidden = q === '';
  }
if (searchInput) {
    searchInput.addEventListener('input', applySearchFilter);
    if (searchClear) {
      searchClear.addEventListener('click', function () {
        searchInput.value = '';
        applySearchFilter();
        searchInput.focus();
      });
    }
  }
}

function notificationsConfigPanelUnmount() { /* no-op */ }
function notificationsConfigPanelRefresh(slotEl) { notificationsConfigPanelMount(slotEl); }

var NotificationsConfigPanel = {
  mount: notificationsConfigPanelMount,
  unmount: notificationsConfigPanelUnmount,
  refresh: notificationsConfigPanelRefresh,
  getContent: function () { return _notificationsConfigBuildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.NotificationsConfigPanel = NotificationsConfigPanel;
}
