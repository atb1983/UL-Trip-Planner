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
var _NOTIF_GROUPS_COLLAPSED_KEY = 'td_notif_cfg_collapsed_groups';

function _notifReadCollapsedGroups() {
  try {
    var raw = localStorage.getItem(_NOTIF_GROUPS_COLLAPSED_KEY);
    var parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch (_) {}
  return {};
}

function _notifWriteCollapsedGroups(map) {
  try { localStorage.setItem(_NOTIF_GROUPS_COLLAPSED_KEY, JSON.stringify(map || {})); } catch (_) {}
}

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
};

var _notifCfgSvg = function _notifCfgSvg(name, size) {
  var s = size || 18;
  var paths = {
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path>',
    search: '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 1 1 8 0v3"></path>',
    trip: '<path d="M3 12h18"></path><path d="M12 3l9 9-9 9-9-9 9-9z"></path>',
    weather: '<path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"></path>',
    celestial: '<path d="M12 2l2.4 4.8L20 8l-4 3.9.9 5.6-4.9-2.6-4.9 2.6.9-5.6-4-3.9 5.6-1.2z"></path>',
    achievements: '<path d="M8 21h8"></path><path d="M12 17v4"></path><path d="M7 4h10v4a5 5 0 0 1-10 0z"></path><path d="M17 5h3v2a3 3 0 0 1-3 3"></path><path d="M7 5H4v2a3 3 0 0 0 3 3"></path>',
    progress: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><path d="M4 22v-7"></path>'
  };
  return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (paths[name] || paths.bell) + '</svg>';
};

var _notifCfgTypeIcon = function _notifCfgTypeIcon(type, size) {
  var map = {
    severeWeather: { svg: '<path d="M13 2 4.5 13H11l-1 9 9.5-11H13z"></path>', tint: 'critical' },
    tempExtreme: { svg: '<path d="M14 14.76V5a2 2 0 1 0-4 0v9.76a4 4 0 1 0 4 0z"></path><path d="M10 9h4"></path>', tint: 'warning' },
    freezeWatch: { svg: '<path d="M12 2v20M4.93 4.93l14.14 14.14M2 12h20M4.93 19.07 19.07 4.93"></path>', tint: 'info' },
    precipitation: { svg: '<path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"></path><path d="M8 19v2M12 17v4M16 19v2"></path>', tint: 'info' },
    lightningRisk: { svg: '<path d="M13 2 4.5 13H11l-1 9 9.5-11H13z"></path>', tint: 'warning' },
    departure: { svg: '<path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path>', tint: 'accent' },
    tripDay: { svg: '<rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18"></path>', tint: 'accent' },
    eventReminder: { svg: '<circle cx="12" cy="13" r="7"></circle><path d="M12 10v3l2 2"></path><path d="M5 3 2 6M22 6l-3-3"></path>', tint: 'warning' },
    missionComplete: { svg: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><path d="M4 22v-7"></path>', tint: 'success' },
    meteorShower: { svg: '<path d="M12 2l2.4 4.8L20 8l-4 3.9.9 5.6-4.9-2.6-4.9 2.6.9-5.6-4-3.9 5.6-1.2z"></path>', tint: 'info' },
    waterApproach: { svg: '<path d="M12 2C8 7 5 10.5 5 14a7 7 0 1 0 14 0c0-3.5-3-7-7-12z"></path>', tint: 'info' },
    achievementUnlock: { svg: '<circle cx="12" cy="8" r="5"></circle><path d="M8.21 13.89 7 23l5-3 5 3-1.21-9.11"></path>', tint: 'warning' }
  };
  var info = map[type] || { svg: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path>', tint: 'accent' };
  var s = size || 18;
  return { tint: info.tint, html: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + info.svg + '</svg>' };
};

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
  'severeWeather':  { type: 'severeWeather',  label: 'Severe weather alerts',  labelKey: 'notif.cfg.type.severeWeather.label',  desc: 'High wind, heavy rain, or storm warnings during your trip.', descKey: 'notif.cfg.type.severeWeather.desc', tier: 'basic', defaultOn: true },
  'tempExtreme':    { type: 'tempExtreme',    label: 'Temperature extremes',   labelKey: 'notif.cfg.type.tempExtreme.label',    desc: 'Feels-like temps below freezing or above heat thresholds.', descKey: 'notif.cfg.type.tempExtreme.desc', tier: 'basic', defaultOn: true },
  'freezeWatch':    { type: 'freezeWatch',    label: 'Freeze warnings',        labelKey: 'notif.cfg.type.freezeWatch.label',    desc: 'Overnight low below freezing during your trip.', descKey: 'notif.cfg.type.freezeWatch.desc', tier: 'pro', defaultOn: true },
  'precipitation':  { type: 'precipitation',  label: 'Rain/snow likelihood',   labelKey: 'notif.cfg.type.precipitation.label',  desc: 'Precipitation probability > 70% during active mission hours.', descKey: 'notif.cfg.type.precipitation.desc', tier: 'basic', defaultOn: true },
  'lightningRisk':  { type: 'lightningRisk',  label: 'Lightning risk',         labelKey: 'notif.cfg.type.lightningRisk.label',  desc: 'Thunderstorm probability > 40% near exposed terrain.', descKey: 'notif.cfg.type.lightningRisk.desc', tier: 'pro', defaultOn: false },
  'tripDay':        { type: 'tripDay',        label: 'Trip-day reminders',     labelKey: 'notif.cfg.type.tripDay.label',        desc: '24h reminder before any archived trip date.', descKey: 'notif.cfg.type.tripDay.desc', tier: 'pro', defaultOn: true },
  'eventReminder':  { type: 'eventReminder',  label: 'Event reminders',        labelKey: 'notif.cfg.type.eventReminder.label',  desc: 'One-off reminders for scheduled events in your timeline.', descKey: 'notif.cfg.type.eventReminder.desc', tier: 'pro', defaultOn: true },
  'missionComplete':{ type: 'missionComplete',label: 'Mission complete',       labelKey: 'notif.cfg.type.missionComplete.label',desc: 'When a trip is marked complete.', descKey: 'notif.cfg.type.missionComplete.desc', tier: 'pro', defaultOn: true },
  'departure':      { type: 'departure',      label: 'Departure reminder',     labelKey: 'notif.cfg.type.departure.label',      desc: 'When your trip is deployed and leaving soon.', descKey: 'notif.cfg.type.departure.desc', tier: 'pro', defaultOn: true },
  'meteorShower':   { type: 'meteorShower',   label: 'Meteor shower peaks',    labelKey: 'notif.cfg.type.meteorShower.label',   desc: 'Peak meteor shower activity during your trip window.', descKey: 'notif.cfg.type.meteorShower.desc', tier: 'pro', defaultOn: false },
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
  trip:         { id: 'trip',         labelKey: 'notif.cfg.category.trip',         label: 'Trip & reminders',      iconName: 'trip',         tint: 'accent',  order: 1 },
  weather:      { id: 'weather',      labelKey: 'notif.cfg.category.weather',      label: 'Weather & conditions',  iconName: 'weather',      tint: 'info',    order: 2 },
  celestial:    { id: 'celestial',    labelKey: 'notif.cfg.category.celestial',    label: 'Sky & celestial',       iconName: 'celestial',    tint: 'info',    order: 3 },
  achievements: { id: 'achievements', labelKey: 'notif.cfg.category.achievements', label: 'Achievements',          iconName: 'achievements', tint: 'warning', order: 4 },
  progress:     { id: 'progress',     labelKey: 'notif.cfg.category.progress',     label: 'Progress & milestones', iconName: 'progress',     tint: 'success', order: 5 },
  other:        { id: 'other',        labelKey: 'notif.cfg.category.other',        label: 'Other alerts',          iconName: 'bell',         tint: 'accent',  order: 6 }
};

var _NOTIF_TYPE_CATEGORY = {
  departure: 'trip',
  tripDay: 'trip',
  eventReminder: 'trip',
  missionComplete: 'achievements',
  severeWeather: 'weather',
  tempExtreme: 'weather',
  freezeWatch: 'weather',
  precipitation: 'weather',
  lightningRisk: 'weather',
  meteorShower: 'celestial',
  eclipseEvent: 'celestial',
  planetAlignment: 'celestial',
  waterApproach: 'trip',
  achievementUnlock: 'achievements'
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
    categoryMap[id] = _NOTIF_CATEGORY_META[id] || { id: id, labelKey: '', label: id, iconName: 'bell', tint: 'accent' };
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
  var collapsedMap = _notifReadCollapsedGroups();
  grouped.ordered.forEach(function (cid) {
    var types = grouped.groups[cid];
    if (!types || types.length === 0) return;

    var cat = grouped.pluginMap[cid] || { labelKey: '', label: cid, iconName: 'bell', tint: 'accent' };
    var catLabel = cat.labelKey ? _t(cat.labelKey, cat.label || cid) : (cat.label || cid);
    var catIcon = _notifCfgSvg(cat.iconName || 'bell', 16);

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
    var collapsed = !!collapsedMap[cid];

    var sectionHtml = ''
      + '<div class="notif-cfg-group" data-notif-group="' + cid + '"' + (collapsed ? ' data-collapsed="true"' : '') + '>'
      + '<button type="button" class="notif-cfg-plugin-header" data-notif-group-toggle="' + _escAttr(cid) + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-label="' + _escAttr(catLabel) + '">'
      +   '<span class="notif-cfg-plugin-icon is-tint-' + _escAttr(cat.tint || 'accent') + '" aria-hidden="true">' + catIcon + '</span>'
      +   '<span class="notif-cfg-plugin-name">' + _escAttr(catLabel) + '</span>'
      +   '<span class="notif-cfg-group-count">' + groupOn + '/' + groupTotal + '</span>'
      +   '<span class="notif-cfg-group-chevron" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="m6 9 6 6 6-6"></path></svg></span>'
      + '</button>'
      + (groupTotal > 0 ? '<div class="notif-cfg-group-actions"' + (collapsed ? ' hidden' : '') + '>'
      +   '<button type="button" class="ul-cta ul-cta--secondary ul-cta--sm notif-cfg-group-action notif-cfg-group-action--toggle" data-notif-group-action="' + cid + '" data-notif-group-value="toggle" aria-label="' + _escAttr(groupActionLabel) + '">'
      +     _notifIcon(groupAllOn ? 'svgX' : 'svgCheck') + '<span class="notif-cfg-group-action-lbl">' + _escAttr(groupActionLabel) + '</span></button>'
      + '</div>' : '');

    types.forEach(function (def) {
      var prefKey = 'notif_' + def.type;
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      var typeLabel = _t(def.labelKey || ('notif.cfg.type.' + def.type + '.label'), def.label || def.type || '');
      var typeDesc = _t(def.descKey || ('notif.cfg.type.' + def.type + '.desc'), def.desc || '');
      // data-search = lowercased label + desc haystack (same convention as
      // GearCloset's cards) so the filter matches name OR description.
      var searchHay = String(typeLabel + ' ' + typeDesc).toLowerCase().replace(/"/g, '&quot;');
      var typeIcon = _notifCfgTypeIcon(def.type, 18);
      sectionHtml += ''
        + '<div class="notif-cfg-row" data-notif-row="' + prefKey + '" data-search="' + searchHay + '"' + (collapsed ? ' hidden' : '') + '>'
        +   '<span class="notif-cfg-row-icon is-tint-' + _escAttr(typeIcon.tint) + '" aria-hidden="true">' + typeIcon.html + '</span>'
        +   '<div class="notif-cfg-body">'
        +     '<div class="notif-cfg-title">' + _escAttr(typeLabel) + '</div>'
        +     '<div class="notif-cfg-desc">' + _escAttr(typeDesc) + '</div>'
        +   '</div>'
        +   '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="' + prefKey + '" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + _escAttr(typeLabel) + '"' + (masterOn ? '' : ' disabled') + '></button>'
        + '</div>';
    });

    sectionHtml += '</div>'; // close group
    sectionsHtml += sectionHtml;
  });

  return ''
    + '<div class="notif-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="notif-cfg-head notif-cfg-master-card">'
    +     '<span class="notif-cfg-head-icon is-tint-accent" aria-hidden="true">' + _notifCfgSvg('bell', 20) + '</span>'
    +     '<div class="notif-cfg-head-copy">'
    +       '<div class="notif-cfg-head-title">' + _escAttr(_t('notif.cfg.title', 'Notifications')) + '</div>'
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
  badge.innerHTML = '<span class="cfg-save-badge-ico" aria-hidden="true">' + _notifCfgSvg('bell', 12) + '</span><span>' + _escAttr(_t('notif.cfg.saving', 'Saving…')) + '</span>';
  badge._cfgSaveTimer = setTimeout(function () {
    badge.setAttribute('data-state', 'saved');
    badge.innerHTML = '<span class="cfg-save-badge-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"></path></svg></span><span>' + _escAttr(_t('notif.cfg.saved', 'Saved')) + '</span>';
    badge._cfgSaveTimer = setTimeout(function () { badge.hidden = true; }, 1400);
  }, 250);
};

// User request: search/filter box above the notification type list.
// Filters the per-type rows live; the empty state sits below the list so
// it only appears when the filter excludes everything.
function _notificationsConfigSearchBox() {
  return '<div class="notif-cfg-search">'
    + '<span class="notif-cfg-search-icon" aria-hidden="true">' + _notifCfgSvg('search', 16) + '</span>'
    + '<input type="search" class="notif-cfg-search-input" data-notif-search placeholder="' + _t('notif.search.placeholder', 'Search notifications…') + '" aria-label="' + _t('notif.search.label', 'Search notifications') + '" autocomplete="off">'
    + '<button type="button" class="notif-cfg-search-clear" data-notif-search-clear hidden aria-label="' + _t('notif.search.clear', 'Clear search') + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12"></path><path d="M18 6 6 18"></path></svg></button>'
    + '</div>';
}

function notificationsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  // Keep notification categories visible even when individual plugin sources
  // vary; this gives users a consistent safety/planning/engagement grouping.
  var categoryStatus = '<div class="notif-category-status">' + _escAttr(_t('notif.cfg.categoryStatus', 'Safety and planning alerts stay available offline when already scheduled.')) + '</div>';
  // Plugin-level gate: if the notifications plugin is disabled, show a
  // disabled message instead of the config UI.
  var notificationsPluginEnabled = true;
  try { notificationsPluginEnabled = localStorage.getItem('plugin_notifications') !== 'false'; } catch (_) {}
  if (!notificationsPluginEnabled) {
    slotEl.innerHTML = '<div class="notif-cfg notif-cfg-locked">'
      + '<div class="notif-cfg-locked-icon is-tint-warning" aria-hidden="true">' + _notifCfgSvg('lock', 28) + '</div>'
      + '<div class="notif-cfg-locked-title">' + _escAttr(_t('notif.cfg.lockedTitle', 'Notifications disabled')) + '</div>'
      + '<div class="notif-cfg-locked-desc">' + _escAttr(_t('notif.cfg.lockedDesc', 'Enable the Notifications plugin in Preferences to configure alerts.')) + '</div>'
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
    +   '<span class="notif-quiet-hours-icon is-tint-info" aria-hidden="true">' + _notifCfgSvg('moon', 18) + '</span>'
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
  // Collapse/expand groups, persisted.
  slotEl.querySelectorAll('[data-notif-group-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var cid = btn.getAttribute('data-notif-group-toggle');
      if (!cid) return;
      var group = slotEl.querySelector('.notif-cfg-group[data-notif-group="' + cid + '"]');
      if (!group) return;
      var collapsed = group.getAttribute('data-collapsed') === 'true';
      var next = !collapsed;
      group.setAttribute('data-collapsed', next ? 'true' : 'false');
      btn.setAttribute('aria-expanded', next ? 'false' : 'true');
      var actions = group.querySelector('.notif-cfg-group-actions');
      if (actions) actions.hidden = next;
      group.querySelectorAll('.notif-cfg-row[data-notif-row]').forEach(function (row) {
        row.hidden = next;
      });
      var map = _notifReadCollapsedGroups();
      if (next) map[cid] = true; else delete map[cid];
      _notifWriteCollapsedGroups(map);
      // If a search is active, re-apply it so matches remain visible.
      if (searchInput && String(searchInput.value || '').trim()) applySearchFilter();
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
    var collapsedMap = _notifReadCollapsedGroups();
    slotEl.querySelectorAll('.notif-cfg-group').forEach(function (group) {
      var cid = group.getAttribute('data-notif-group') || '';
      var groupCollapsed = !q && !!collapsedMap[cid];
      var groupVisible = false;
      group.querySelectorAll('.notif-cfg-row[data-notif-row]').forEach(function (row) {
        var hay = String(row.getAttribute('data-search') || row.textContent || '').toLowerCase();
        var matches = q === '' || hay.indexOf(q) !== -1;
        var show = matches && !groupCollapsed;
        row.hidden = !show;
        if (matches) groupVisible = true;
        if (show) anyVisible = true;
      });
      group.hidden = q ? !groupVisible : false;
      var actions = group.querySelector('.notif-cfg-group-actions');
      if (actions) actions.hidden = q ? !groupVisible : groupCollapsed;
      var toggle = group.querySelector('[data-notif-group-toggle]');
      if (toggle) toggle.setAttribute('aria-expanded', groupCollapsed ? 'false' : 'true');
      group.setAttribute('data-collapsed', groupCollapsed ? 'true' : 'false');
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
