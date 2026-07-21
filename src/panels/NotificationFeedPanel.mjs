/**
 * NotificationFeedPanel — inspector-slot panel listing all sent notifications.
 * ============================================================================
 *
 * Full in-app notification feed/center. Displays a chronological list of all
 * notifications sent by the NotificationCenter (weather, celestial, trip
 * reminders, etc.), with type icons, relative timestamps, and per-item dismiss.
 *
 * Reads from localStorage key `td_notification_feed` — a JSON array of feed
 * entries, each with shape:
 *   { id, type, title, body, icon, timestamp, read, dismissed, source }
 *
 * The NotificationCenter calls window.NotificationFeed.log() to append entries.
 * This panel reads, filters, and displays them.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

var NOTIFICATION_FEED_PANEL_ID = 'notification-feed';
var _FEED_KEY = 'td_notification_feed';
var _MAX_ENTRIES = 50;
var _FEED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// ── Type → icon mapping (mirrors NotificationCenter's _send calls) ────────
var _TYPE_ICONS = {
  weather: '⛈️',
  celestial: '🔭',
  tripReady: '🎒',
  missionComplete: '🏁',
  tripDay: '📅'
};
var _TYPE_LABELS = {
  weather: 'Weather Alert',
  celestial: 'Celestial Event',
  tripReady: 'Trip Ready',
  missionComplete: 'Mission Complete',
  tripDay: 'Trip Reminder'
};

// ── Storage helpers ───────────────────────────────────────────────────────

/** Read feed from localStorage (defensive). */
function _readFeed() {
  try {
    var raw = window.localStorage.getItem(_FEED_KEY);
    if (!raw) return [];
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) { return []; }
}

/** Write feed to localStorage (defensive, enforces limit). */
function _writeFeed(feed) {
  try {
    // Sort: newest first
    feed.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
    // Enforce max + retention
    var cutoff = Date.now() - _FEED_RETENTION_MS;
    var filtered = [];
    for (var i = 0; i < feed.length; i++) {
      var e = feed[i];
      if (!e) continue;
      if (e.timestamp && e.timestamp < cutoff && e.dismissed) continue;
      filtered.push(e);
    }
    // Keep only the newest _MAX_ENTRIES
    if (filtered.length > _MAX_ENTRIES) {
      filtered = filtered.slice(0, _MAX_ENTRIES);
    }
    window.localStorage.setItem(_FEED_KEY, JSON.stringify(filtered));
    return filtered;
  } catch (_) { return feed; }
}

/** Append a new entry to the feed. Returns the entry id. */
function _appendEntry(type, title, body, icon, source) {
  var feed = _readFeed();
  var entry = {
    id: 'notif_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    type: type,
    title: title || '',
    body: body || '',
    icon: icon || _TYPE_ICONS[type] || '🔔',
    timestamp: Date.now(),
    read: false,
    dismissed: false,
    source: source || 'in-app'
  };
  feed.unshift(entry);
  _writeFeed(feed);
  return entry.id;
}

/** Mark a single entry as dismissed. */
function _dismissEntry(id) {
  var feed = _readFeed();
  for (var i = 0; i < feed.length; i++) {
    if (feed[i].id === id) {
      feed[i].dismissed = true;
      break;
    }
  }
  _writeFeed(feed);
}

/** Mark all entries as dismissed. */
function _dismissAll() {
  var feed = _readFeed();
  for (var i = 0; i < feed.length; i++) {
    if (feed[i]) feed[i].dismissed = true;
  }
  _writeFeed(feed);
}

/** Mark a single entry as read. */
function _markRead(id) {
  var feed = _readFeed();
  for (var i = 0; i < feed.length; i++) {
    if (feed[i].id === id) {
      feed[i].read = true;
      break;
    }
  }
  _writeFeed(feed);
}

/** Get count of undismissed entries. */
function _unreadCount() {
  var feed = _readFeed();
  var count = 0;
  for (var i = 0; i < feed.length; i++) {
    if (feed[i] && !feed[i].dismissed) count++;
  }
  return count;
}

/** Get the most recent undismissed entries (for mini preview). */
function _recentEntries(limit) {
  limit = limit || 5;
  var feed = _readFeed();
  var result = [];
  for (var i = 0; i < feed.length && result.length < limit; i++) {
    if (feed[i] && !feed[i].dismissed) result.push(feed[i]);
  }
  return result;
}

/** Get all undismissed entries. */
function _undismissedEntries() {
  var feed = _readFeed();
  var result = [];
  for (var i = 0; i < feed.length; i++) {
    if (feed[i] && !feed[i].dismissed) result.push(feed[i]);
  }
  return result;
}

/** Format a relative timestamp. */
function _relTime(ts) {
  if (!ts) return '';
  var diff = Date.now() - ts;
  if (diff < 0) return 'just now';
  var sec = Math.floor(diff / 1000);
  if (sec < 60) return sec + 's ago';
  var min = Math.floor(sec / 60);
  if (min < 60) return min + 'm ago';
  var hrs = Math.floor(min / 60);
  if (hrs < 24) return hrs + 'h ago';
  var days = Math.floor(hrs / 24);
  return days + 'd ago';
}

// ── Panel lifecycle ───────────────────────────────────────────────────────

function notificationFeedPanelMount(slotEl) {
  if (!slotEl) return;
  slotEl.innerHTML = _buildBodyHtml();
  _wireEvents(slotEl);
}

function notificationFeedPanelUnmount() { /* no-op */ }

function notificationFeedPanelRefresh(slotEl) {
  notificationFeedPanelMount(slotEl);
}

// ── Build HTML ────────────────────────────────────────────────────────────

function _buildBodyHtml() {
  var undismissed = _undismissedEntries();
  var total = _readFeed().length;
  var unread = _unreadCount();

  // Header bar
  var headerHtml = ''
    + '<div class="notif-feed-header">'
    +   '<div class="notif-feed-title">🔔 Notification Feed</div>'
    +   '<div class="notif-feed-header-actions">'
    +     (undismissed.length > 0
        ? '<button type="button" class="notif-feed-btn notif-feed-dismiss-all" title="Dismiss all">✓ Dismiss all</button>'
        : '')
    +     '<button type="button" class="notif-feed-btn notif-feed-settings" title="Notification settings" aria-label="Notification settings">⚙️</button>'
    +   '</div>'
    + '</div>';

  // Body: list or empty state
  var bodyHtml = '';
  if (undismissed.length === 0) {
    bodyHtml = ''
      + '<div class="notif-feed-empty">'
      +   '<div class="notif-feed-empty-icon">🔔</div>'
      +   '<div class="notif-feed-empty-title">All caught up!</div>'
      +   '<div class="notif-feed-empty-sub">You\'ll see notifications here when weather alerts, celestial events, or trip reminders arrive.</div>'
      + '</div>';
  } else {
    var items = [];
    for (var i = 0; i < undismissed.length; i++) {
      var e = undismissed[i];
      items.push(''
        + '<div class="notif-feed-item" data-notif-id="' + e.id + '" data-notif-read="' + (e.read ? 'true' : 'false') + '">'
        +   '<div class="notif-feed-item-icon">' + (e.icon || _TYPE_ICONS[e.type] || '🔔') + '</div>'
        +   '<div class="notif-feed-item-body">'
        +     '<div class="notif-feed-item-title">' + _escHtml(e.title || _TYPE_LABELS[e.type] || 'Notification') + '</div>'
        +     '<div class="notif-feed-item-text">' + _escHtml(e.body || '') + '</div>'
        +     '<div class="notif-feed-item-meta">'
        +       '<span class="notif-feed-item-type">' + (e.source === 'browser' ? '🌐 Browser' : '📱 In-app') + '</span>'
        +       '<span class="notif-feed-item-time">' + _relTime(e.timestamp) + '</span>'
        +     '</div>'
        +   '</div>'
        +   '<button type="button" class="notif-feed-item-dismiss" title="Dismiss" aria-label="Dismiss notification">✕</button>'
        + '</div>'
      );
    }
    bodyHtml = items.join('');
  }

  return ''
    + '<div class="notif-feed">'
    +   headerHtml
    +   '<div class="notif-feed-list">' + bodyHtml + '</div>'
    +   (total > 0 ? '<div class="notif-feed-footer">' + total + ' total · ' + unread + ' unread</div>' : '')
    +   '<style>'
    +     '.notif-feed { padding: 4px 2px 8px; color: var(--text-primary, #f8fafc); }'

    // Header
    +     '.notif-feed-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 4px 10px; border-bottom: 1px solid rgba(255,255,255,0.06); }'
    +     '.notif-feed-title { font-family: \\'Outfit\\', sans-serif; font-size: 13px; font-weight: 800; }'
    +     '.notif-feed-header-actions { display: flex; align-items: center; gap: 6px; }'
    +     '.notif-feed-btn { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 8px; font-size: 10px; font-weight: 700; line-height: 1; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); color: var(--text-secondary, #94a3b8); cursor: pointer; transition: all 0.15s ease; font-family: inherit; }'
    +     '.notif-feed-btn:hover { background: rgba(255,255,255,0.1); color: var(--text-primary, #f8fafc); border-color: rgba(255,255,255,0.18); }'
    +     '.notif-feed-btn:focus-visible { outline: 2px solid rgba(6,182,212,0.55); outline-offset: 2px; }'
    +     '.notif-feed-dismiss-all { color: #10b981; border-color: rgba(16,185,129,0.3); }'
    +     '.notif-feed-dismiss-all:hover { background: rgba(16,185,129,0.12); color: #6ee7b7; border-color: rgba(16,185,129,0.5); }'

    // List
    +     '.notif-feed-list { max-height: 420px; overflow-y: auto; padding: 4px 0; }'

    // Empty state
    +     '.notif-feed-empty { text-align: center; padding: 40px 16px; }'
    +     '.notif-feed-empty-icon { font-size: 32px; margin-bottom: 10px; opacity: 0.6; }'
    +     '.notif-feed-empty-title { font-family: \\'Outfit\\', sans-serif; font-size: 14px; font-weight: 800; color: var(--text-primary, #f8fafc); margin-bottom: 6px; }'
    +     '.notif-feed-empty-sub { font-size: 11px; color: var(--text-secondary, #94a3b8); line-height: 1.5; max-width: 240px; margin: 0 auto; }'

    // Item
    +     '.notif-feed-item { display: flex; align-items: flex-start; gap: 10px; padding: 10px 8px; border-radius: 10px; transition: background 0.15s ease; }'
    +     '.notif-feed-item:hover { background: rgba(255,255,255,0.03); }'
    +     '.notif-feed-item[data-notif-read="false"] { background: rgba(6,182,212,0.04); }'
    +     '.notif-feed-item-icon { font-size: 16px; line-height: 1.4; flex-shrink: 0; margin-top: 1px; }'
    +     '.notif-feed-item-body { flex: 1; min-width: 0; }'
    +     '.notif-feed-item-title { font-family: \\'Outfit\\', sans-serif; font-size: 11.5px; font-weight: 800; color: var(--text-primary, #f8fafc); line-height: 1.3; }'
    +     '.notif-feed-item-text { font-size: 10.5px; color: var(--text-secondary, #94a3b8); line-height: 1.4; margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }'
    +     '.notif-feed-item-meta { display: flex; align-items: center; gap: 8px; margin-top: 4px; font-size: 9px; color: var(--text-tertiary, #64748b); font-weight: 600; }'
    +     '.notif-feed-item-type { opacity: 0.7; }'
    +     '.notif-feed-item-time { font-weight: 700; }'
    +     '.notif-feed-item-dismiss { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; border: none; background: transparent; color: var(--text-tertiary, #64748b); font-size: 10px; cursor: pointer; flex-shrink: 0; margin-top: 2px; transition: all 0.15s ease; }'
    +     '.notif-feed-item-dismiss:hover { background: rgba(239,68,68,0.15); color: #ef4444; }'
    +     '.notif-feed-item-dismiss:focus-visible { outline: 2px solid rgba(6,182,212,0.55); outline-offset: 2px; }'

    // Footer
    +     '.notif-feed-footer { font-size: 9px; color: var(--text-tertiary, #64748b); padding: 8px 4px 2px; border-top: 1px solid rgba(255,255,255,0.04); font-weight: 600; }'
    +   '</style>'
    + '</div>';
}

function _escHtml(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Event wiring ─────────────────────────────────────────────────────────

function _wireEvents(slotEl) {
  // Dismiss individual item
  slotEl.querySelectorAll('.notif-feed-item-dismiss').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var item = btn.closest('.notif-feed-item');
      if (!item) return;
      var id = item.getAttribute('data-notif-id');
      if (id) _dismissEntry(id);
      // Animate out
      item.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      item.style.opacity = '0';
      item.style.transform = 'translateX(-12px)';
      var _this = this;
      setTimeout(function () {
        // Re-mount the panel to refresh the list
        if (typeof _notificationFeedPanelRefreshDelayed === 'function') {
          _notificationFeedPanelRefreshDelayed(slotEl);
        }
      }, 220);
    });
  });

  // Dismiss all
  var dismissAllBtn = slotEl.querySelector('.notif-feed-dismiss-all');
  if (dismissAllBtn) {
    dismissAllBtn.addEventListener('click', function () {
      _dismissAll();
      // Also call NotificationCenter.dismissAll() to sync the badge counter
      try {
        if (window.NotificationCenter && typeof window.NotificationCenter.dismissAll === 'function') {
          window.NotificationCenter.dismissAll();
        }
      } catch (_) {}
      _notificationFeedPanelRefreshDelayed(slotEl);
    });
  }

  // Settings gear → opens notifications-config panel
  var settingsBtn = slotEl.querySelector('.notif-feed-settings');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('notifications-config');
        }
      } catch (_) {}
    });
  }

  // Mark items as read on click
  slotEl.querySelectorAll('.notif-feed-item').forEach(function (item) {
    item.addEventListener('click', function (ev) {
      // Don't mark as read if clicking the dismiss button
      if (ev.target.closest('.notif-feed-item-dismiss')) return;
      var id = item.getAttribute('data-notif-id');
      if (id) {
        _markRead(id);
        item.setAttribute('data-notif-read', 'true');
      }
    });
  });
}

// Small delay to allow dismiss animation to play before re-mounting
var _notificationFeedPanelRefreshDelayed = function (slotEl) {
  setTimeout(function () {
    notificationFeedPanelMount(slotEl);
  }, 250);
};

// ── Public API for NotificationCenter ─────────────────────────────────────

var NotificationFeed = {
  /** Log a new notification to the feed. Returns entry id. */
  log: function (type, title, body, icon, source) {
    return _appendEntry(type, title, body, icon, source);
  },

  /** Dismiss a single entry by id. */
  dismiss: function (id) {
    _dismissEntry(id);
  },

  /** Dismiss all entries. */
  dismissAll: function () {
    _dismissAll();
  },

  /** Get count of undismissed entries. */
  unreadCount: function () {
    return _unreadCount();
  },

  /** Get recent undismissed entries (for preview). */
  recent: function (limit) {
    return _recentEntries(limit);
  },

  /** Get all entries. */
  getAll: function () {
    return _readFeed();
  },

  /** Mark an entry as read. */
  markRead: function (id) {
    _markRead(id);
  }
};

var NotificationFeedPanel = {
  mount: notificationFeedPanelMount,
  unmount: notificationFeedPanelUnmount,
  refresh: notificationFeedPanelRefresh,
  getContent: function () { return _buildBodyHtml(); }
};

if (typeof window !== 'undefined') {
  window.NotificationFeedPanel = NotificationFeedPanel;
  window.NotificationFeed = NotificationFeed;
}
