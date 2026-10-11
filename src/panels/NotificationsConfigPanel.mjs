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
var _PAUSED_SUMMARY_TEXT = 'All notifications paused — master switch is off.';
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
  'tripReady':      { type: 'tripReady',      label: 'Trip ready',                  icon: '🎒', desc: 'When a trip is locked and deployed.', tier: 'pro', defaultOn: true },
  'missionComplete':{ type: 'missionComplete',label: 'Mission complete',            icon: '🏁', desc: 'When a trip is marked complete.', tier: 'pro', defaultOn: true },
  'departure':      { type: 'departure',      label: 'Departure reminder',          icon: '🚀', desc: 'When your trip is deployed and leaving soon.', tier: 'pro', defaultOn: true },
  'return':         { type: 'return',         label: 'Return reminder',             icon: '🏠', desc: 'When your trip is marked complete.', tier: 'pro', defaultOn: true },
  'neoApproach':    { type: 'neoApproach',    label: 'NEO approaches',              icon: '☄️', desc: 'Near-Earth objects passing within 10 lunar distances.', tier: 'pro', defaultOn: false },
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
    'weather':       { id: 'weather',       label: 'Detailed Forecast',     icon: '🌤️' },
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

// ── Build plugin-grouped notification sections ───────────────────────
function _buildGroupedSections() {
  var notifMap = _getNotifMap();
  var pluginMap = _getPluginMap();

  // Collect types by pluginId
  var groups = {};
  for (var typeKey in notifMap) {
    if (!notifMap.hasOwnProperty(typeKey)) continue;
    var def = notifMap[typeKey];
    var pid = def.pluginId || 'notifications';
    if (!groups[pid]) groups[pid] = [];
    groups[pid].push(def);
  }
  // Sort each plugin group's types alphabetically by label (stable UI order).
  for (var gPid in groups) {
    if (groups.hasOwnProperty(gPid)) {
      groups[gPid].sort(function (a, b) {
        return String(a.label || '').localeCompare(String(b.label || ''));
      });
    }
  }

  // Build an ordered list of plugin IDs that have notifications
  var ordered = [];
  for (var pid in groups) {
    if (!groups.hasOwnProperty(pid)) continue;
    // Only include plugins whose corresponding plugin is enabled
    if (!_isPluginEnabled(pid)) continue;
    ordered.push(pid);
  }
  // Sort by render order (unknown plugins go last)
  ordered.sort(function (a, b) {
    var oa = _PLUGIN_RENDER_ORDER[a] !== undefined ? _PLUGIN_RENDER_ORDER[a] : 99;
    var ob = _PLUGIN_RENDER_ORDER[b] !== undefined ? _PLUGIN_RENDER_ORDER[b] : 99;
    return oa - ob;
  });

  return { groups: groups, ordered: ordered, pluginMap: pluginMap };
}

function _notificationsConfigBuildBodyHtml(prefix, quietHours) {
  var prefs = {};
  try {
    if (typeof window.globalGetNotificationPrefs === 'function') {
      prefs = window.globalGetNotificationPrefs() || {};
    }
  } catch (_) {}
  var masterOn = prefs.notificationsEnabled !== false;

  var grouped = _buildGroupedSections();

  // Tally totals for the summary strip — only counts types with a real
  // producer (wired). Not-yet-active catalog types stay visible but are
  // excluded so "N of M alert types enabled" is honest.
  var wiredSet = _wiredTypesSet();
  var isWired = function (type) { return !wiredSet || wiredSet[type] === true; };
  var totalTypes = 0;
  var enabledTypes = 0;
  grouped.ordered.forEach(function (pid) {
    var types = grouped.groups[pid];
    if (!types) return;
    types.forEach(function (def) {
      if (!isWired(def.type)) return;
      totalTypes++;
      var prefKey = 'notif_' + def.type;
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      if (on) enabledTypes++;
    });
  });

  var summaryText = !masterOn
    ? _PAUSED_SUMMARY_TEXT
    : (enabledTypes === 0
      ? 'No alert types enabled yet — flip a switch below to get started.'
      : enabledTypes + ' of ' + totalTypes + ' alert types enabled.');

  // Build HTML for each plugin group
  var sectionsHtml = '';
  grouped.ordered.forEach(function (pid) {
    var types = grouped.groups[pid];
    if (!types || types.length === 0) return;

    var plugin = grouped.pluginMap[pid] || { label: pid, icon: '🔔' };

    // Per-group enabled count — wired types only (see summary strip above).
    var groupTotal = 0;
    var groupOn = 0;
    types.forEach(function (def) {
      if (!isWired(def.type)) return;
      groupTotal++;
      var prefKey = 'notif_' + def.type;
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      if (on) groupOn++;
    });

    var sectionHtml = ''
      + '<div class="notif-cfg-group" data-notif-group="' + pid + '">'      +     '<div class="notif-cfg-plugin-header">'
      +       '<span class="notif-cfg-plugin-icon" aria-hidden="true">' + (plugin.icon || '🔔') + '</span>'
      +       '<span class="notif-cfg-plugin-name">' + (plugin.label || pid) + '</span>'
      +       (groupTotal > 0
          ? '<span class="notif-cfg-group-count">' + groupOn + '/' + groupTotal + ' on</span>'
          : '')
      +     '</div>'
      // User request: per-group bulk toggle — Select all / Unselect all
      // below the plugin header so a whole group can be flipped in one tap.
      // Groups whose only types are not-yet-active (groupTotal 0) get no
      // buttons — there is nothing to flip yet.
      // Right-aligned + icon-led (user request): the pair sits at the far
      // edge of the row under the group header, and each action carries its
      // UL_ICONS glyph (aria-hidden, so the accessible name stays the plain
      // "Select all" / "Unselect all" text) plus its own tint, so the two
      // no longer read as two identical neutral buttons.
      +   (groupTotal > 0 ? '<div class="notif-cfg-group-actions">'
      +     '<button type="button" class="ul-cta ul-cta--sm notif-cfg-group-action notif-cfg-group-action--all" data-notif-group-action="' + pid + '" data-notif-group-value="all">'
      +       _notifIcon('svgCheck') + '<span class="notif-cfg-group-action-lbl">' + _t('notif.group.selectAll', 'Select all') + '</span></button>'
      +     '<button type="button" class="ul-cta ul-cta--secondary ul-cta--sm notif-cfg-group-action notif-cfg-group-action--none" data-notif-group-action="' + pid + '" data-notif-group-value="none">'
      +       _notifIcon('svgX') + '<span class="notif-cfg-group-action-lbl">' + _t('notif.group.unselectAll', 'Unselect all') + '</span></button>'
      +   '</div>' : '')

    types.forEach(function (def) {
      var prefKey = 'notif_' + def.type;
      var soon = !isWired(def.type);
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      // data-search = lowercased label + desc haystack (same convention as
      // GearCloset's cards) so the filter matches name OR description.
      var searchHay = String(def.label + ' ' + (def.desc || '')).toLowerCase().replace(/"/g, '&quot;');
      sectionHtml += ''
        + '<div class="notif-cfg-row' + (soon ? ' notif-cfg-row--soon' : '') + '" data-notif-row="' + prefKey + '" data-search="' + searchHay + '">'
        +   '<span class="notif-cfg-row-icon" aria-hidden="true">' + (def.icon || '🔔') + '</span>'
        +   '<div class="notif-cfg-body">'
        +     '<div class="notif-cfg-title">' + def.label + '</div>'
        +     '<div class="notif-cfg-desc">' + (def.desc || '') + '</div>'
        +   '</div>'
        +   (soon
            ? '<span class="notif-cfg-soon-badge" title="' + def.label + '">⏳ ' + _t('notif.soon.label', 'Not yet active') + '</span>'
            : '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="' + prefKey + '" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + def.label + '"' + (masterOn ? '' : ' disabled') + '></button>')
        + '</div>';
    });

    sectionHtml += '</div>'; // close group
    sectionsHtml += sectionHtml;
  });

  return ''
    + '<div class="notif-cfg">'
    +   (prefix || '')
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<div class="notif-cfg-head">'
    +     '<span class="notif-cfg-head-icon" aria-hidden="true">🔔</span>'
    +     '<div class="notif-cfg-head-copy">'
    +       '<div class="notif-cfg-head-kicker">Alerts &amp; Reminders</div>'
    +       '<div class="notif-cfg-head-title">Notifications</div>'
    +     '</div>'
    +   '</div>'
    +   (quietHours || '')
    +   '<div class="notif-cfg-summary" data-state="' + (!masterOn ? 'paused' : (enabledTypes === 0 ? 'none' : 'ready')) + '" role="status">'
    +     '<span class="notif-cfg-summary-dot" aria-hidden="true"></span>'
    +     '<span class="notif-cfg-summary-text">' + summaryText + '</span>'
    +   '</div>'
    +   '<div class="notif-cfg-intro">Choose which alerts reach you. The master switch turns every notification off at once. Notifications are grouped by the plugin that owns them — disabling a plugin also disables its notifications.</div>'
    +   _notificationsConfigSearchBox()
    +   '<div class="notif-cfg-row notif-cfg-master">'
    +     '<span class="notif-cfg-row-icon" aria-hidden="true">🛎️</span>'
    +     '<div class="notif-cfg-body">'
    +       '<div class="notif-cfg-title">Enable notifications</div>'
    +       '<div class="notif-cfg-desc">Master switch for all browser notifications. Your browser must allow notifications for this to work.</div>'
    +     '</div>'
    +     '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="notificationsEnabled" aria-checked="' + (masterOn ? 'true' : 'false') + '" aria-label="Enable notifications"></button>'
    +   '</div>'
    +   _notificationsConfigPermissionRow()
    +   '<div class="notif-cfg-sub">' + sectionsHtml + '</div>'
    +   '<div class="notif-cfg-search-empty" data-notif-search-empty hidden role="status">' + _t('notif.search.noResults', 'No notifications match your search.') + '</div>'
    + '</div>';
}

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

// PR-TF.19: browser Notification permission status row (granted / denied /
// default / unsupported) + an explicit request button when not decided yet.
function _notificationsConfigPermissionRow() {
  var state = 'unsupported';
  try {
    if (typeof window !== 'undefined' && window.NotificationCenter
        && typeof window.NotificationCenter.permissionState === 'function') {
      state = window.NotificationCenter.permissionState();
    } else if (typeof window !== 'undefined' && 'Notification' in window) {
      state = window.Notification.permission || 'default';
    }
  } catch (_) { state = 'unsupported'; }
  var desc, badge = '', btn = '';
  if (state === 'granted') {
    // "Allowed — browser notifications are on" over-promised: it reads as
    // Web Push, but every notification is displayed by the OPEN tab, so
    // nothing arrives once you close it. The row now says what is actually
    // true, and the test button carries the same limit.
    desc = _t('notif.perm.grantedDesc', 'Allowed — alerts can appear on this device while Trip Dialed is open.');
    badge = '<span class="notif-cfg-perm-badge granted">' + _t('notif.perm.allowed', 'Allowed') + '</span>';
  } else if (state === 'denied') {
    desc = _t('notif.perm.deniedDesc', 'Blocked in your browser — enable notifications for this site in its settings.');
    badge = '<span class="notif-cfg-perm-badge denied">' + _t('notif.perm.blocked', 'Blocked') + '</span>';
  } else if (state === 'default') {
    desc = _t('notif.perm.defaultDesc', 'Not requested yet. Ask now to get alerts on this device while the app is open.');
    btn = '<button type="button" class="ul-cta ul-cta--sm notif-cfg-perm-btn" data-notif-perm-btn>' + _t('notif.perm.request', 'Request permission') + '</button>';
  } else {
    desc = _t('notif.perm.unsupportedDesc', 'Not supported in this browser — alerts still appear in the in-app feed.');
  }
  // The tooltip states the limit, because the button used to read as a passing
  // check of Web Push while it can only exercise the on-device path.
  var testBtn = '<button type="button" class="ul-cta ul-cta--secondary ul-cta--sm notif-cfg-test-btn" data-notif-test-btn'
    + ' style="margin-left: 6px;"'
    + ' title="' + _escAttr(_t('notif.perm.testAlertHint', 'Fires in 10s so you can switch tabs and check it survives.')) + '"'
    + ' aria-label="' + _escAttr(_t('notif.perm.testAlertHint', 'Fires in 10s so you can switch tabs and check it survives.')) + '">'
    + _t('notif.perm.testAlert', 'Test alert') + '</button>';
  return '<div class="notif-cfg-row notif-cfg-perm">'
    + '<span class="notif-cfg-row-icon" aria-hidden="true">🔕</span>'
    + '<div class="notif-cfg-body">'
    +   '<div class="notif-cfg-title">' + _t('notif.perm.title', 'Browser notification permission') + '</div>'
    +   '<div class="notif-cfg-desc" data-notif-perm-desc>' + desc + '</div>'
    + '</div>'
    + '<div class="notif-cfg-perm-actions">' + badge + btn + testBtn + '</div>'
    + '</div>';
}

// PR-TF.19: refresh the permission row in place after a request.
function _notificationsConfigRefreshPermissionRow(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var row = slotEl.querySelector('.notif-cfg-perm');
  if (!row) return;
  var fresh = _notificationsConfigPermissionRow();
  var tmp = document.createElement('div');
  tmp.innerHTML = fresh;
  var freshRow = tmp.querySelector('.notif-cfg-perm');
  if (!freshRow) return;
  row.outerHTML = freshRow.outerHTML;
  _notificationsConfigWirePermission(slotEl);
}

function notificationsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  // Keep notification categories visible even when individual plugin sources
  // vary; this gives users a consistent safety/planning/engagement grouping.
  var categoryStatus = '<div class="notif-category-status" role="status" aria-live="polite">Safety and planning alerts stay available offline when already scheduled.</div>';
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
  var quietHoursHtml = '<div class="notif-quiet-hours" aria-labelledby="notif-quiet-hours-title">'
    + '<div class="notif-quiet-hours-head">'
    +   '<span class="notif-quiet-hours-icon" aria-hidden="true">🌙</span>'
    +   '<label id="notif-quiet-hours-title">Quiet hours</label>'
    + '</div>'
    + '<div class="notif-quiet-hours-controls">'
    +   '<button type="button" role="switch" class="pref-switch notif-cfg-switch notif-quiet-switch" id="notif-quiet-hours-enabled" aria-checked="false" aria-label="Enable quiet hours"></button>'
    +   '<span class="notif-quiet-hours-times"><input type="time" id="notif-quiet-start" value="22:00" aria-label="Quiet hours start"> <span class="notif-quiet-hours-sep">to</span> <input type="time" id="notif-quiet-end" value="07:00" aria-label="Quiet hours end"></span>'
    + '</div>'
    + '<p class="notif-quiet-hours-hint">No alerts are delivered between these hours.</p>'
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

  // Keep the summary strip + per-group chips live after any toggle.
  // Uses the same grouped-counting path as the initial render, so the
  // numbers always agree (enabled plugins only).
  function syncSummaryStrip() {
    var summary = slotEl.querySelector('.notif-cfg-summary');
    if (!summary) return;
    var prefsNow = {};
    try {
      if (typeof window.globalGetNotificationPrefs === 'function') {
        prefsNow = window.globalGetNotificationPrefs() || {};
      }
    } catch (_) {}
    var masterNow = prefsNow.notificationsEnabled !== false;
    var groupedNow = _buildGroupedSections();
    var wiredNow = _wiredTypesSet();
    var isWiredNow = function (type) { return !wiredNow || wiredNow[type] === true; };
    var tot = 0, on = 0;
    groupedNow.ordered.forEach(function (pid) {
      var types = groupedNow.groups[pid];
      if (!types) return;
      types.forEach(function (def) {
        if (!isWiredNow(def.type)) return;
        tot++;
        var prefKey = 'notif_' + def.type;
        if (prefsNow[prefKey] !== undefined ? prefsNow[prefKey] !== false : def.defaultOn !== false) on++;
      });
    });
    var state = !masterNow ? 'paused' : (on === 0 ? 'none' : 'ready');
    summary.setAttribute('data-state', state);
    var text = summary.querySelector('.notif-cfg-summary-text');
    if (text) {
      text.textContent = !masterNow
        ? _PAUSED_SUMMARY_TEXT
        : (on === 0
          ? 'No alert types enabled yet — flip a switch below to get started.'
          : on + ' of ' + tot + ' alert types enabled.');
    }
    // Refresh per-group chips too.
    slotEl.querySelectorAll('.notif-cfg-group').forEach(function (group) {
      var pid = group.getAttribute('data-notif-group');
      var types = pid ? groupedNow.groups[pid] : null;
      if (!types) return;
      var onCnt = 0, totCnt = 0;
      types.forEach(function (def) {
        if (!isWiredNow(def.type)) return;
        totCnt++;
        var prefKey = 'notif_' + def.type;
        if (prefsNow[prefKey] !== undefined ? prefsNow[prefKey] !== false : def.defaultOn !== false) onCnt++;
      });
      var chip = group.querySelector('.notif-cfg-group-count');
      if (chip) chip.textContent = onCnt + '/' + totCnt + ' on';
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
        // PR-TF.19: opting IN with permission undecided → ask right away so
        // the first alert doesn't piggy-back a surprise prompt later.
        if (desired && typeof window !== 'undefined' && window.NotificationCenter
            && typeof window.NotificationCenter.requestPermissionIfNeeded === 'function'
            && window.NotificationCenter.permissionState() === 'default') {
          window.NotificationCenter.requestPermissionIfNeeded().then(function (p) {
            _notificationsConfigRefreshPermissionRow(slotEl);
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast(p === 'granted'
                ? _t('notif.perm.grantedToast', 'Notifications allowed 🎉')
                : _t('notif.perm.deniedToast', 'Notifications blocked — alerts will stay in the in-app feed.'),
                p === 'granted' ? 'success' : 'warning');
            }
          });
        }
      }
    });
  });

  // User request: per-group Select all / Unselect all bulk toggles. Both
  // buttons live inside .notif-cfg-sub, so the master-switch is-disabled
  // gate (pointer-events:none) disables them automatically with the rest.
  slotEl.querySelectorAll('.notif-cfg-group-action').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var pid = btn.getAttribute('data-notif-group-action');
      var value = btn.getAttribute('data-notif-group-value');
      if (!pid || (value !== 'all' && value !== 'none')) return;
      var group = slotEl.querySelector('.notif-cfg-group[data-notif-group="' + pid + '"]');
      if (!group) return;
      var desired = value === 'all';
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
  _notificationsConfigWirePermission(slotEl);
}

// PR-TF.19: wire the explicit "Request permission" button & test alert.
function _notificationsConfigWirePermission(slotEl) {
  if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
  var btn = slotEl.querySelector('[data-notif-perm-btn]');
  if (btn) {
    btn.addEventListener('click', function () {
      if (typeof window === 'undefined' || !window.NotificationCenter
          || typeof window.NotificationCenter.requestPermissionIfNeeded !== 'function') return;
      window.NotificationCenter.requestPermissionIfNeeded().then(function (p) {
        _notificationsConfigRefreshPermissionRow(slotEl);
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(p === 'granted'
            ? _t('notif.perm.grantedToast', 'Notifications allowed 🎉')
            : _t('notif.perm.deniedToast', 'Notifications blocked — alerts will stay in the in-app feed.'),
            p === 'granted' ? 'success' : 'warning');
        }
      });
    });
  }
  // The test alert is DELAYED (user request) so the user can switch tabs and
  // verify the alert survives a backgrounded page — which an instant toast
  // cannot show. The button therefore becomes a countdown + cancel, and a
  // second press cancels rather than stacking a second notification.
  var testBtn = slotEl.querySelector('[data-notif-test-btn]');
  if (testBtn) {
    var testIdleLabel = testBtn.textContent;
    var countdownTimer = null;
    var setTestState = function (pending, secondsLeft) {
      if (!testBtn) return;
      testBtn.textContent = pending
        ? _t('notif.perm.testAlertCancel', 'Cancel ({n}s)', { n: secondsLeft })
        : testIdleLabel;
      // `aria-pressed` is what tells a screen reader the button is now a
      // toggle in its "armed" state, not a second identical action.
      testBtn.setAttribute('aria-pressed', pending ? 'true' : 'false');
      testBtn.classList.toggle('is-armed', pending);
    };
    testBtn.setAttribute('aria-pressed', 'false');

    testBtn.addEventListener('click', function () {
      if (typeof window === 'undefined' || !window.NotificationCenter
          || typeof window.NotificationCenter.testAlert !== 'function') return;
      // A pending one? This press cancels it.
      if (window.NotificationCenter.cancelTestAlert
          && typeof window.NotificationCenter.cancelTestAlert === 'function'
          && window.NotificationCenter.cancelTestAlert()) {
        if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
        setTestState(false, 0);
        return;
      }
      var handle = window.NotificationCenter.testAlert();
      // `false` means "no handle" — NotificationCenter already cancelled, or
      // fired instantly because timers were unavailable. Either way there is
      // no countdown to run, so leave the button in its idle state.
      if (!handle || !handle.delayMs) { setTestState(false, 0); return; }
      var secondsLeft = Math.max(1, Math.round(handle.delayMs / 1000));
      setTestState(true, secondsLeft);
      if (typeof window.globalShowToast === 'function') {
        try {
          window.globalShowToast(
            _t('notif.testAlert.armedTitle', '⏱ Test alert armed'),
            _t('notif.testAlert.armedBody', 'Arrives in {n}s. Switch tabs to check it survives.', { n: secondsLeft }),
            'info', 5000);
        } catch (_) {}
      }
      try {
        countdownTimer = setInterval(function () {
          secondsLeft--;
          if (secondsLeft <= 0) {
            clearInterval(countdownTimer);
            countdownTimer = null;
            setTestState(false, 0);
            return;
          }
          setTestState(true, secondsLeft);
        }, 1000);
      } catch (_) { /* no interval support — the button stays armed */ }
    });
  }
}

// Show a "Saving…" → "Saved ✓" badge inside the panel after each toggle.
function _notificationsConfigFlashSave(scope) {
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
