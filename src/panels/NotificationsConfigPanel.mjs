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
 * Writes the SAME localStorage contract the rest of the app reads via
 * window.globalGetNotificationPrefs() / globalSetNotificationPref() — so no
 * callers elsewhere need to change. The master switch (notificationsEnabled)
 * gates the three sub-toggles, mirroring the legacy footer behaviour.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/shell/shell.tests.js
 */

var NOTIFICATIONS_CONFIG_PANEL_ID = 'notifications-config';

var _NOTIFICATIONS_SOURCES = [
  { key: 'celestialNearby', icon: '🔭', title: 'Celestial events', desc: 'Highlight when a notable event lines up with a Favourite Location within ±7 days.' },
  { key: 'weatherAdvisory', icon: '⛈️', title: 'Weather advisories', desc: "Critical advisories for the locations you're actively planning to." },
  { key: 'savedDayWindow',  icon: '📅', title: 'Trip-day reminders', desc: 'Send a 24h reminder before any archived trip date.' }
];

function _notificationsConfigBuildBodyHtml() {
  var prefs = (typeof window.globalGetNotificationPrefs === 'function')
    ? window.globalGetNotificationPrefs()
    : { notificationsEnabled: true, celestialNearby: true, weatherAdvisory: true, savedDayWindow: true };
  var masterOn = prefs.notificationsEnabled !== false;

  var rows = _NOTIFICATIONS_SOURCES.map(function (item) {
    var on = prefs[item.key] !== false;
    return ''
      + '<div class="notif-cfg-row">'
      +   '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="' + item.key + '" aria-checked="' + (on ? 'true' : 'false') + '"' + (masterOn ? '' : ' disabled') + '></button>'
      +   '<div class="notif-cfg-body">'
      +     '<div class="notif-cfg-title">' + item.icon + ' ' + item.title + '</div>'
      +     '<div class="notif-cfg-desc">' + item.desc + '</div>'
      +   '</div>'
      + '</div>';
  }).join('');

  return ''
    + '<div class="notif-cfg">'
    +   '<div class="cfg-save-badge" data-cfg-save-badge hidden></div>'
    +   '<button type="button" class="notif-cfg-feed-link" id="notif-cfg-feed-link">📋 View Notification Feed</button>'
    +   '<div class="notif-cfg-intro">Choose which alerts reach you. The master switch turns every notification off at once.</div>'
    +   '<div class="notif-cfg-row notif-cfg-master">'
    +     '<button type="button" role="switch" class="pref-switch notif-cfg-switch" data-notif-key="notificationsEnabled" aria-checked="' + (masterOn ? 'true' : 'false') + '"></button>'
    +     '<div class="notif-cfg-body">'
    +       '<div class="notif-cfg-title">🔔 Enable notifications</div>'
    +       '<div class="notif-cfg-desc">Master switch for all browser notifications. Your browser must allow notifications for this to work.</div>'
    +     '</div>'
    +   '</div>'
    +   '<div class="notif-cfg-sub">' + rows + '</div>'
    +   '<style>'
    +     '.notif-cfg { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'
    +     '.cfg-save-badge { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 10px; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(245,158,11,0.15); color: #f59e0b; border: 1px solid rgba(245,158,11,0.3); transition: opacity 0.25s; }'
    +     '.cfg-save-badge[data-state="saved"] { background: rgba(16,185,129,0.15); color: #10b981; border-color: rgba(16,185,129,0.3); }'
    +     '.cfg-save-badge[hidden] { display: none; }'
    +     '.notif-cfg-intro { font-size: 11px; color: #94a3b8; line-height: 1.5; margin-bottom: 12px; }'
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
