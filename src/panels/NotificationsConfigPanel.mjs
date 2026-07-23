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

// ── Fallback type map if the catalog hasn't loaded yet ────────────────
var _FALLBACK_NOTIF_MAP = {
  'severeWeather':  { type: 'severeWeather',  label: 'Severe weather alerts',       icon: '⛈️', desc: 'High wind, heavy rain, or storm warnings during your trip.', tier: 'basic', defaultOn: true },
  'tempExtreme':    { type: 'tempExtreme',    label: 'Temperature extremes',        icon: '🌡️', desc: 'Feels-like temps below freezing or above heat thresholds.', tier: 'basic', defaultOn: true },
  'freezeWatch':    { type: 'freezeWatch',    label: 'Freeze warnings',             icon: '🥶',  desc: 'Overnight low below freezing during your trip.', tier: 'pro', defaultOn: true },
  'precipitation':  { type: 'precipitation',  label: 'Rain/snow likelihood',        icon: '🌧️', desc: 'Precipitation probability > 70% during active mission hours.', tier: 'basic', defaultOn: true },
  'lightningRisk':  { type: 'lightningRisk',  label: 'Lightning risk',              icon: '⚡', desc: 'Thunderstorm probability > 40% near exposed terrain.', tier: 'pro', defaultOn: false },
  'calorieDeficit': { type: 'calorieDeficit', label: 'Calorie deficit risk',        icon: '🍫', desc: 'Packed calories < 80% of estimated burn for trip duration.', tier: 'basic', defaultOn: true },
  'hydrationShort': { type: 'hydrationShort', label: 'Water shortage risk',         icon: '💧', desc: 'Insufficient water sources confirmed for planned itinerary.', tier: 'basic', defaultOn: true },
  'tripDay':        { type: 'tripDay',        label: 'Trip-day reminders',          icon: '📅', desc: '24h reminder before any archived trip date.', tier: 'pro', defaultOn: true },
  'tripReady':      { type: 'tripReady',      label: 'Trip ready',                  icon: '🎒', desc: 'When a trip is locked and deployed.', tier: 'pro', defaultOn: true },
  'missionComplete':{ type: 'missionComplete',label: 'Mission complete',            icon: '🏁', desc: 'When a trip is marked complete.', tier: 'pro', defaultOn: true },
  'neoApproach':    { type: 'neoApproach',    label: 'NEO approaches',              icon: '☄️', desc: 'Near-Earth objects passing within 10 lunar distances.', tier: 'pro', defaultOn: false },
  'meteorShower':   { type: 'meteorShower',   label: 'Meteor shower peaks',         icon: '🌠', desc: 'Peak meteor shower activity during your trip window.', tier: 'pro', defaultOn: false },
  'tacticAdvice':   { type: 'tacticAdvice',   label: 'Safety insights',             icon: '💡', desc: 'Critical safety or tactical advice from the WarningService.', tier: 'basic', defaultOn: true },
  'gearMissingEssential': { type: 'gearMissingEssential', label: 'Missing essential gear', icon: '🎒', desc: 'Trip requires essential item not in your packing list.', tier: 'pro', defaultOn: true },
  'milestone':      { type: 'milestone',      label: 'Trip milestones',             icon: '🏆', desc: 'Cross a milestone (10 trips, 500 km, 50 nights, etc.).', tier: 'pro', defaultOn: true },
  'pitchWind':      { type: 'pitchWind',      label: 'Windy camp alerts',           icon: '💨', desc: 'Wind speeds > 25 km/h at camp time at your campsite elevation.', tier: 'pro', defaultOn: true },
  'pitchCold':      { type: 'pitchCold',      label: 'Cold camp warnings',          icon: '🥶', desc: 'Sunset temperature below your sleep system comfort rating.', tier: 'pro', defaultOn: true },
  'trailClosure':   { type: 'trailClosure',   label: 'Trail closures',              icon: '🚧', desc: 'Trail/area closures near your planned route.', tier: 'pro', defaultOn: true }
};

// ── Grouped plugin order for rendering ───────────────────────────────
var _PLUGIN_RENDER_ORDER = {
  'system':     0,
  'weather':    1,
  'celestial':  2,
  'lunar':      3,
  'map':        4,
  'gearInventory': 5,
  'insights':   6,
  'pitch':      7,
  'nutrition':  8,
  'lifetime':   9,
  'network':    10,
  'notifications': 11
};

// ── Resolve the notification type map (catalog → fallback) ───────────
function _getNotifMap() {
  if (typeof window.NOTIFICATION_TYPE_MAP === 'object' && window.NOTIFICATION_TYPE_MAP !== null) {
    return window.NOTIFICATION_TYPE_MAP;
  }
  return _FALLBACK_NOTIF_MAP;
}

// ── Resolve the plugin list (catalog → built-in fallback) ────────────
function _getPluginMap() {
  if (typeof window.pluginList === 'object' && window.pluginList !== null && typeof window.pluginList.forEach === 'function') {
    var map = {};
    window.pluginList.forEach(function (p) { map[p.id] = p; });
    return map;
  }
  // Minimal fallback for the known plugin IDs
  return {
    'system':        { id: 'system',        label: 'System Core',           icon: '🔧' },
    'weather':       { id: 'weather',       label: 'Detailed Forecast',     icon: '🌤️' },
    'celestial':     { id: 'celestial',     label: 'Celestial Outlook',     icon: '🔭' },
    'lunar':         { id: 'lunar',         label: 'Lunar Forecast',        icon: '🌙' },
    'sky':           { id: 'sky',           label: 'Sky Map',               icon: '🌌' },
    'map':           { id: 'map',           label: 'In-App Map',            icon: '🗺️' },
    'gearInventory': { id: 'gearInventory', label: 'Gear Inventory',        icon: '📦' },
    'insights':      { id: 'insights',      label: 'Trip Insights',         icon: '🛡️' },
    'pitch':         { id: 'pitch',         label: 'Pitch Guide',           icon: '🏕️' },
    'nutrition':     { id: 'nutrition',     label: 'Nutrition & Hydration', icon: '🍎' },
    'lifetime':      { id: 'lifetime',      label: 'Lifetime Metrics',      icon: '📊' },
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

function _notificationsConfigBuildBodyHtml() {
  var prefs = {};
  try {
    if (typeof window.globalGetNotificationPrefs === 'function') {
      prefs = window.globalGetNotificationPrefs() || {};
    }
  } catch (_) {}
  var masterOn = prefs.notificationsEnabled !== false;

  var grouped = _buildGroupedSections();

  // Build HTML for each plugin group
  var sectionsHtml = '';
  grouped.ordered.forEach(function (pid) {
    var types = grouped.groups[pid];
    if (!types || types.length === 0) return;

    var plugin = grouped.pluginMap[pid] || { label: pid, icon: '🔔' };
    var tierBadge = '';
    // Show tier badge for non-system plugins
    var firstDef = types[0];
    if (firstDef && firstDef.tier && firstDef.tier !== 'system') {
      tierBadge = '<span class="notif-cfg-tier">' + (firstDef.tier === 'pro' ? 'PRO' : '') + '</span>';
    }

    var sectionHtml = ''
      + '<div class="notif-cfg-group">'
      +   '<div class="notif-cfg-plugin-header">'
      +     '<span class="notif-cfg-plugin-icon">' + (plugin.icon || '🔔') + '</span>'
      +     '<span class="notif-cfg-plugin-name">' + (plugin.label || pid) + '</span>'
      +     tierBadge
      +   '</div>';

    types.forEach(function (def) {
      var prefKey = 'notif_' + def.type;
      var on = prefs[prefKey] !== undefined ? prefs[prefKey] !== false : def.defaultOn !== false;
      sectionHtml += ''
        + '<div class="notif-cfg-row">'
        +   '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="' + prefKey + '" aria-checked="' + (on ? 'true' : 'false') + '"' + (masterOn ? '' : ' disabled') + '></button>'
        +   '<div class="notif-cfg-body">'
        +     '<div class="notif-cfg-title">' + (def.icon || '🔔') + ' ' + def.label + '</div>'
        +     '<div class="notif-cfg-desc">' + (def.desc || '') + '</div>'
        +   '</div>'
        + '</div>';
    });

    sectionHtml += '</div>'; // close group
    sectionsHtml += sectionHtml;
  });

  return ''
    + '<div class="notif-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<button type="button" class="notif-cfg-feed-link" id="notif-cfg-feed-link">📋 View Notification Feed</button>'
    +   '<div class="notif-cfg-intro">Choose which alerts reach you. The master switch turns every notification off at once. Notifications are grouped by the plugin that owns them — disabling a plugin also disables its notifications.</div>'
    +   '<div class="notif-cfg-row notif-cfg-master">'
    +     '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="notificationsEnabled" aria-checked="' + (masterOn ? 'true' : 'false') + '"></button>'
    +     '<div class="notif-cfg-body">'
    +       '<div class="notif-cfg-title">🔔 Enable notifications</div>'
    +       '<div class="notif-cfg-desc">Master switch for all browser notifications. Your browser must allow notifications for this to work.</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="notif-cfg-sub">' + sectionsHtml + '</div>'
    +   '<style>'
    +     '.notif-cfg { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'
    +     '.cfg-save-badge { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 10px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(245,158,11,0.15); color: #f59e0b; border: 1px solid rgba(245,158,11,0.3); transition: opacity 0.25s; }'
    +     '.cfg-save-badge[data-state="saved"] { background: rgba(16,185,129,0.15); color: #10b981; border-color: rgba(16,185,129,0.3); }'
    +     '.cfg-save-badge[hidden] { display: none; }'
    +     '.notif-cfg-intro { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-bottom: 12px; }'
    +     '.notif-cfg-group { margin-bottom: 14px; }'
    +     '.notif-cfg-plugin-header { display: flex; align-items: center; gap: 8px; padding: 6px 14px 8px; font-family: \'Outfit\', sans-serif; font-size: 12px; font-weight: 800; color: var(--text-secondary, #94a3b8); letter-spacing: 0.01em; }'
    +     '.notif-cfg-plugin-icon { font-size: 15px; line-height: 1; }'
    +     '.notif-cfg-plugin-name { flex: 1; text-transform: uppercase; letter-spacing: 0.06em; }'
    +     '.notif-cfg-tier { font-size: 9px; font-weight: 900; padding: 2px 6px; border-radius: 4px; background: rgba(246,211,101,0.12); color: #f6d365; letter-spacing: 0.08em; }'
    +     '.notif-cfg-row { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; background: linear-gradient(135deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; margin-bottom: 8px; }'
    +     '.notif-cfg-master { background: rgba(6,182,212,0.06); border-color: rgba(6,182,212,0.18); }'
    +     '.notif-cfg-body { flex: 1; min-width: 0; }'
    +     '.notif-cfg-title { font-family: \'Outfit\', sans-serif; font-size: 13px; font-weight: 800; color: var(--text-primary, #f8fafc); }'
    +     '.notif-cfg-desc { font-size: 10.5px; color: var(--text-secondary, #94a3b8); line-height: 1.45; margin-top: 2px; }'
    +     '.notif-cfg-sub { opacity: 1; transition: opacity 0.2s; }'
    +     '.notif-cfg-sub.is-disabled { opacity: 0.4; pointer-events: none; }'
    +     '.notif-cfg-feed-link { display: block; width: 100%; margin-bottom: 10px; padding: 8px 12px; border-radius: 10px; font-size: 11px; font-weight: 700; text-align: center; background: rgba(6,182,212,0.08); border: 1px solid rgba(6,182,212,0.25); color: #67e8f9; cursor: pointer; transition: all 0.18s ease; font-family: inherit; box-sizing: border-box; }'
    +     '.notif-cfg-feed-link:hover { background: rgba(6,182,212,0.15); border-color: rgba(6,182,212,0.4); color: #a5f3fc; }'
    +     '.notif-cfg-feed-link:focus-visible { outline: 2px solid rgba(6,182,212,0.55); outline-offset: 2px; }'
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

function notificationsConfigPanelMount(slotEl) {
  if (!slotEl) return;
  // Plugin-level gate: if the notifications plugin is disabled, show a
  // disabled message instead of the config UI.
  var notificationsPluginEnabled = true;
  try { notificationsPluginEnabled = localStorage.getItem('plugin_notifications') !== 'false'; } catch (_) {}
  if (!notificationsPluginEnabled) {
    slotEl.innerHTML = '<div class="notif-cfg" style="padding: 12px 16px; color: var(--text-secondary, #94a3b8);">'
      + '<div style="font-size: 14px; font-weight: 700; margin-bottom: 8px;">🔒 Notifications Disabled</div>'
      + '<div style="font-size: 11px; line-height: 1.5;">Enable the Notifications plugin in Preferences to configure alerts.</div>'
      + '</div>';
    return;
  }
  slotEl.innerHTML = _notificationsConfigBuildBodyHtml();

  var sub = slotEl.querySelector('.notif-cfg-sub');
  function syncSubDisabled(masterOn) {
    if (!sub) return;
    sub.classList.toggle('is-disabled', !masterOn);
    slotEl.querySelectorAll('.notif-cfg-switch[data-notif-key]:not([data-notif-key="notificationsEnabled"])').forEach(function (cb) {
      if (masterOn) { cb.removeAttribute('disabled'); }
      else { cb.setAttribute('disabled', 'true'); }
    });
  }
  syncSubDisabled((typeof window.globalGetNotificationPrefs === 'function' ? window.globalGetNotificationPrefs().notificationsEnabled : true) !== false);

  // Wire the "View Notification Feed" button
  var feedLink = slotEl.querySelector('#notif-cfg-feed-link');
  if (feedLink) {
    feedLink.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('notification-feed');
        }
      } catch (_) {}
    });
  }

  slotEl.querySelectorAll('.notif-cfg-switch').forEach(function (cb) {
    cb.addEventListener('click', function () {
      var key = cb.getAttribute('data-notif-key');
      var wasOn = cb.getAttribute('aria-checked') === 'true';
      var desired = !wasOn;
      if (typeof window.globalSetNotificationPref === 'function') {
        window.globalSetNotificationPref(key, desired);
      }
      cb.setAttribute('aria-checked', desired ? 'true' : 'false');
      _notificationsConfigFlashSave(slotEl);
      if (key === 'notificationsEnabled') {
        syncSubDisabled(desired);
        if (!desired && typeof window.globalShowToast === 'function') {
          window.globalShowToast('All notifications paused.', 'info');
        }
      }
    });
  });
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
