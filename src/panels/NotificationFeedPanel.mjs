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
 *   { id, type, title, body, icon, timestamp, read, dismissed, source, eventId? }
 *
 * `eventId` is present on reminder confirmations: it links the feed entry
 * back to the durable schedule (NotificationCenter's notif_event_* store) so
 * dismissing the entry cancels the reminder before it fires.
 *
 * Besides the chronological feed, the panel shows an Upcoming Reminders
 * section at the top: every queued one-off reminder (from
 * NotificationCenter.getScheduledEvents()) with its fire time and a
 * per-reminder cancel control.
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
var _nfUpcomingExpanded = false;

// ── Type → icon/label mapping (mirrors NotificationCenter.WIRED_TYPES —
// the types that have a real producer; icons/labels match the catalog's
// NOTIFICATION_TYPE_MAP so feed entries and config toggles agree).
var _TYPE_ICONS = {
  severeWeather: '⛈️',
  tempExtreme: '🌡️',
  freezeWatch: '🥶',
  precipitation: '🌧️',
  lightningRisk: '⚡',
  tripReady: '🎒',
  missionComplete: '🏁',
  departure: '🚀',
  return: '🏠',
  tripDay: '📅',
  eventReminder: '⏰',
  waterApproach: '💧',
  achievementUnlock: '🏅',
  meteorShower: '🌠',
  eclipseEvent: '🌑',
  neoApproach: '☄️',
  planetAlignment: '🪐'
};
var _TYPE_LABELS = {
  severeWeather: 'Severe weather alerts',
  tempExtreme: 'Temperature extremes',
  freezeWatch: 'Freeze warnings',
  precipitation: 'Rain/snow likelihood',
  lightningRisk: 'Lightning risk',
  tripReady: 'Trip ready',
  missionComplete: 'Mission complete',
  departure: 'Departure reminder',
  return: 'Return reminder',
  tripDay: 'Trip-day reminders',
  eventReminder: 'Event reminders',
  waterApproach: 'Water supply ahead',
  achievementUnlock: 'Achievement unlocked',
  meteorShower: 'Meteor shower peaks',
  eclipseEvent: 'Solar/lunar eclipses',
  neoApproach: 'NEO approaches',
  planetAlignment: 'Planetary alignments'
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
function _appendEntry(type, title, body, icon, source, meta) {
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
  // Optional link back to the durable schedule (used by reminder
  // confirmations) so the panel can cancel the reminder on dismiss.
  if (meta && typeof meta.eventId === 'string' && meta.eventId) {
    entry.eventId = meta.eventId.slice(0, 180);
  }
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
    if (feed[i]) {
      feed[i].dismissed = true;
      feed[i].read = true;
    }
  }
  _writeFeed(feed);
}

/** Mark all undismissed entries as read. */
function _markAllRead() {
  var feed = _readFeed();
  var changed = false;
  for (var i = 0; i < feed.length; i++) {
    if (feed[i] && !feed[i].dismissed && !feed[i].read) {
      feed[i].read = true;
      changed = true;
    }
  }
  if (changed) _writeFeed(feed);
  try {
    if (window.NotificationCenter && typeof window.NotificationCenter.dismissAll === 'function') {
      window.NotificationCenter.dismissAll();
    }
  } catch (_) {}
}

/** Completely clear all feed entries from storage. */
function _clearAll() {
  _dismissAll();
  try {
    window.localStorage.removeItem(_FEED_KEY);
  } catch (_) {}
  try {
    if (window.NotificationCenter && typeof window.NotificationCenter.dismissAll === 'function') {
      window.NotificationCenter.dismissAll();
    }
  } catch (_) {}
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

/** Get count of undismissed, unread entries. */
function _unreadCount() {
  var feed = _readFeed();
  var count = 0;
  for (var i = 0; i < feed.length; i++) {
    if (feed[i] && !feed[i].dismissed && !feed[i].read) count++;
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

/**
 * Queued one-off reminders from NotificationCenter, soonest-first, future
 * only. Returns [] when the center is unavailable or nothing is queued.
 */
function _upcomingReminders() {
  try {
    var nc = window.NotificationCenter;
    if (!nc || typeof nc.getScheduledEvents !== 'function') return [];
    var events = nc.getScheduledEvents() || [];
    var now = Date.now();
    var upcoming = [];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || !ev.id || typeof ev.atMs !== 'number' || !isFinite(ev.atMs)) continue;
      if (ev.atMs <= now) continue; // scheduler owns due events
      upcoming.push(ev);
      if (upcoming.length >= 10) break;
    }
    return upcoming;
  } catch (_) { return []; }
}

/** Human fire-time label: Today 14:30 / Tomorrow 09:00 / Fri 18:00 / 12 Sep. */
function _fireTimeLabel(atMs) {
  try {
    var d = new Date(atMs);
    var now = new Date();
    var hhmm = (typeof window !== 'undefined' && window.TimeFormat &&
        typeof window.TimeFormat.formatClock === 'function')
      ? window.TimeFormat.formatClock(d.getTime())
      : ((typeof window !== 'undefined' && window.TripTimeAdvisor &&
          typeof window.TripTimeAdvisor.TimeFormat === 'object' &&
          typeof window.TripTimeAdvisor.TimeFormat.formatClock === 'function')
        ? window.TripTimeAdvisor.TimeFormat.formatClock(d.getTime())
        : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    var startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var startOfFireDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var dayDiff = Math.round((startOfFireDay - startOfToday) / 86400000);
    if (dayDiff === 0) return 'Today · ' + hhmm;
    if (dayDiff === 1) return 'Tomorrow · ' + hhmm;
    if (dayDiff > 1 && dayDiff < 7) {
      return d.toLocaleDateString([], { weekday: 'short' }) + ' · ' + hhmm;
    }
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' · ' + hhmm;
  } catch (_) { return ''; }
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

/** Cancel a reminder + drop feed entries that confirm it (panel action). */
function _cancelReminderSchedule(eventId) {
  if (!eventId) return;
  try {
    var nc = window.NotificationCenter;
    if (nc && typeof nc.cancelScheduledEvent === 'function') {
      nc.cancelScheduledEvent(eventId);
    }
  } catch (_) {}
  // Remove any feed confirmation entries tied to this schedule.
  var feed = _readFeed();
  var changed = false;
  for (var i = 0; i < feed.length; i++) {
    if (feed[i] && feed[i].eventId === eventId && !feed[i].dismissed) {
      feed[i].dismissed = true;
      changed = true;
    }
  }
  if (changed) _writeFeed(feed);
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
  var upcoming = _upcomingReminders();
  var total = undismissed.length;
  var unread = _unreadCount();

  // Header: title + unread badge, then the two actions people reach for.
  // Clear-all lives in the footer only — three clear affordances (header,
  // footer, dismiss-all) read as a bug, not a choice.
  var headerActions = '';
  if (unread > 0) {
    headerActions += '<button type="button" class="notif-feed-btn notif-feed-mark-all" title="' + _nfEscHtml(_nfT('notif.feed.markAllRead', 'Mark all read')) + '" aria-label="' + _nfEscHtml(_nfT('notif.feed.markAllRead', 'Mark all read')) + '">'
      + _nfSvg('check') + '<span class="notif-feed-btn-lbl">' + _nfEscHtml(_nfT('notif.feed.markAllRead', 'Mark all read')) + '</span></button>';
  }
  headerActions += '<button type="button" class="notif-feed-btn notif-feed-settings" title="' + _nfEscHtml(_nfT('notif.feed.settings', 'Notification settings')) + '" aria-label="' + _nfEscHtml(_nfT('notif.feed.settings', 'Notification settings')) + '">' + _nfSvg('gear') + '</button>';

  var headerHtml = ''
    + '<div class="notif-feed-header">'
    +   '<div class="notif-feed-title">'
    +     '<span aria-hidden="true" class="notif-feed-title-ico"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg></span>'
    +     '<span>' + _nfEscHtml(_nfT('notif.feed.title', 'Notifications')) + '</span>'
    +     (unread > 0 ? '<span class="notif-feed-count">' + _nfEscHtml(_nfT('notif.feed.unreadBadge', unread + ' unread', { n: unread })) + '</span>' : '')
    +   '</div>'
    +   '<div class="notif-feed-header-actions">'
    +     headerActions
    +   '</div>'
    + '</div>';

  // Upcoming Reminders: queued one-off reminders with fire times + cancel.
  var upcomingHtml = '';
  if (upcoming.length > 0) {
    var showAllUpcoming = !!_nfUpcomingExpanded;
    var upcomingVisible = showAllUpcoming ? upcoming : upcoming.slice(0, 1);
    var uItems = [];
    for (var u = 0; u < upcomingVisible.length; u++) {
      var ev = upcomingVisible[u];
      var cancelLabel = _nfT('notif.feed.cancelReminder', 'Cancel reminder');
      var detail = String(ev.body || '').trim();
      uItems.push(''
        + '<div class="notif-feed-upcoming-item">'
        +   '<span class="notif-feed-upcoming-ico" aria-hidden="true">' + (ev.icon || '⏰') + '</span>'
        +   '<div class="notif-feed-upcoming-body">'
        +     '<div class="notif-feed-upcoming-title">' + _nfEscHtml(ev.title || 'Reminder') + '</div>'
        +     '<div class="notif-feed-upcoming-time">' + _fireTimeLabel(ev.atMs) + '</div>'
        +     (detail ? '<div class="notif-feed-upcoming-detail">' + _nfEscHtml(detail) + '</div>' : '')
        +   '</div>'
        +   '<button type="button" class="notif-feed-upcoming-cancel" data-cancel-event="' + _nfEscHtml(ev.id) + '" title="' + _nfEscHtml(cancelLabel) + '" aria-label="' + _nfEscHtml(cancelLabel) + ': ' + _nfEscHtml(ev.title || '') + '">' + _nfEscHtml(_nfT('notif.feed.cancel', 'Cancel')) + '</button>'
        + '</div>'
      );
    }
    var upcomingCount = upcoming.length;
    var canToggleUpcoming = upcomingCount > 1;
    var toggleLabel = showAllUpcoming
      ? _nfT('notif.feed.upcomingShowLess', 'Show less')
      : _nfT('notif.feed.upcomingShowMore', 'Show {n} more', { n: Math.max(0, upcomingCount - 1) });
    upcomingHtml = ''
      + '<div class="notif-feed-upcoming">'
      +   (canToggleUpcoming
        ? '<button type="button" class="notif-feed-upcoming-toggle" aria-expanded="' + (showAllUpcoming ? 'true' : 'false') + '">'
          + '<span class="notif-feed-upcoming-label">' + _nfEscHtml(_nfT('notif.feed.upcoming', 'Upcoming reminders')) + ' <span class="notif-feed-upcoming-count">(' + upcomingCount + ')</span></span>'
          + '<span class="notif-feed-upcoming-toggle-meta">' + _nfEscHtml(toggleLabel) + ' <span class="notif-feed-upcoming-chevron" aria-hidden="true">' + (showAllUpcoming ? '▾' : '▸') + '</span></span>'
          + '</button>'
        : '<div class="notif-feed-upcoming-toggle notif-feed-upcoming-toggle--static">'
          + '<span class="notif-feed-upcoming-label">' + _nfEscHtml(_nfT('notif.feed.upcoming', 'Upcoming reminders')) + '</span>'
          + '</div>')
      +   '<div class="notif-feed-upcoming-list"' + (showAllUpcoming ? '' : ' data-collapsed="true"') + '>'
      +     uItems.join('')
      +   '</div>'
      + '</div>';
  }

  // Feed list: chronological entries, or the empty state when there is
  // nothing at all (no feed entries AND no queued reminders).
  var bodyHtml = '';
  if (undismissed.length === 0) {
    if (upcoming.length === 0) {
      bodyHtml = ''
        + '<div class="notif-feed-empty">'
        +   '<span class="notif-feed-empty-icon" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg></span>'
        +   '<div class="notif-feed-empty-title">' + _nfEscHtml(_nfT('notif.feed.emptyTitle', 'All caught up')) + '</div>'
        +   '<div class="notif-feed-empty-sub">' + _nfEscHtml(_nfT('notif.feed.emptyBody', 'Weather alerts, celestial events, and trip reminders land here.')) + '</div>'
        + '</div>';
    }
  } else {
    var items = [];
    for (var i = 0; i < undismissed.length; i++) {
      var e = undismissed[i];
      // Reminder confirmations carry data-event-id so dismissing them cancels
      // the underlying schedule (user request).
      var eventIdAttr = e.eventId ? ' data-event-id="' + _nfEscHtml(e.eventId) + '"' : '';
      // Weather entries repeat the title verbatim in the body. Repeating it
      // doubles the card for no information, so the body only renders when it
      // adds something.
      var bodyText = String(e.body || '').trim();
      if (bodyText && bodyText === String(e.title || '').trim()) bodyText = '';
      var dismissLabel = e.eventId
        ? _nfT('notif.feed.cancelReminder', 'Cancel reminder')
        : _nfT('notif.feed.dismiss', 'Dismiss');
      items.push(''
        + '<div class="notif-feed-item" data-notif-id="' + _nfEscHtml(e.id) + '" data-notif-read="' + (e.read ? 'true' : 'false') + '"' + eventIdAttr + '>'
        +   '<span class="notif-feed-item-icon" aria-hidden="true">' + (e.icon || _TYPE_ICONS[e.type] || '🔔') + '</span>'
        +   '<div class="notif-feed-item-body">'
        +     '<div class="notif-feed-item-top">'
        +       '<span class="notif-feed-item-dot" aria-hidden="true"></span>'
        +       '<div class="notif-feed-item-title">' + _nfEscHtml(e.title || _TYPE_LABELS[e.type] || 'Notification') + '</div>'
        +     '</div>'
        +     (bodyText ? '<div class="notif-feed-item-text">' + _nfEscHtml(bodyText) + '</div>' : '')
        +     '<div class="notif-feed-item-meta">'
        // The source chip names the TRANSPORT, not "the browser". Every
      // 'browser' entry is page-initiated — `registration.showNotification`
      // called by the open tab — so it needs a live tab, and calling it
      // "Browser" reads as Web Push, which this app does not do.
      +       '<span class="notif-feed-item-type">' + (e.source === 'browser' ? _nfSourceChip('notif.feed.source.onDevice', '🔔 On this device') : _nfSourceChip('notif.feed.source.inApp', '📱 In-app only')) + '</span>'
        +       (e.eventId ? '<span class="notif-feed-item-type notif-feed-item-reminder">⏰ ' + _nfEscHtml(_nfT('notif.feed.reminderChip', 'Reminder')) + '</span>' : '')
        +       '<span class="notif-feed-item-time">' + _relTime(e.timestamp) + '</span>'
        +     '</div>'
        +   '</div>'
        +   '<button type="button" class="notif-feed-item-dismiss" title="' + _nfEscHtml(dismissLabel) + '" aria-label="' + _nfEscHtml(dismissLabel) + '">' + _nfSvg('x') + '</button>'
        + '</div>'
      );
    }
    bodyHtml = items.join('');
  }

  var footerText = _nfT('notif.feed.footer', total + ' total · ' + unread + ' unread', { total: total, unread: unread });
  var clearAllLabel = _nfT('notif.feed.clearAll', 'Clear all');
  return ''
    + '<div class="notif-feed">'
    +   headerHtml
    +   upcomingHtml
    +   '<div class="notif-feed-list">' + bodyHtml + '</div>'
    +   (total > 0
        ? '<div class="notif-feed-footer">'
          + '<span>' + _nfEscHtml(footerText) + '</span>'
          + '<button type="button" class="notif-feed-footer-clear notif-feed-clear-all" title="' + _nfEscHtml(clearAllLabel) + '">' + _nfEscHtml(clearAllLabel) + '</button>'
          + '</div>'
        : '')
    + '</div>';
}

// Panel copy through the dict when the bridge is present (EN+ES entries in
// js/i18n-dict.mjs). `{name}` placeholders are substituted after lookup so a
// translated template can move them around. Returns PLAIN TEXT — callers
// escape it at the attribute/text boundary.
function _nfT(key, fallback, vars) {
  var out = fallback;
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (typeof v === 'string' && v && v !== key) out = v;
    }
  } catch (_) { /* keep the literal */ }
  if (vars) {
    for (var k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        out = out.split('{' + k + '}').join(String(vars[k]));
      }
    }
  }
  return out;
}

// 1em stroke icons (currentColor) for the header + dismiss controls, so the
// actions read as icon buttons instead of emoji with different baselines.
function _nfSvg(name) {
  var paths = {
    check: '<path d="m5 12 4 4L19 6"/>',
    x: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.03 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z"/>'
  };
  return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (paths[name] || '') + '</svg>';
}

// Source-chip copy through the dict when the bridge is present, so it is
// translatable like the rest of the panel's chrome. The literal is the
// no-dict fallback this panel has always used.
function _nfSourceChip(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v) return _nfEscHtml(v);
    }
  } catch (_) { /* fall through to the literal */ }
  return _nfEscHtml(fallback);
}

function _nfEscHtml(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Event wiring ─────────────────────────────────────────────────────────

function _wireEvents(slotEl) {
  // Dismiss individual feed item. Reminder confirmation entries carry
  // data-event-id: dismissing one also cancels the underlying schedule.
  slotEl.querySelectorAll('.notif-feed-item-dismiss').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var item = btn.closest('.notif-feed-item');
      if (!item) return;
      var id = item.getAttribute('data-notif-id');
      var eventId = item.getAttribute('data-event-id');
      if (eventId) {
        // Confirmation entry: cancelling the schedule removes the reminder
        // AND this entry (cancelReminderSchedule dismisses linked entries).
        _cancelReminderSchedule(eventId);
      } else if (id) {
        _dismissEntry(id);
      }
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

  // Toggle upcoming reminders collapse/expand.
  var upcomingToggle = slotEl.querySelector('.notif-feed-upcoming-toggle[aria-expanded]');
  if (upcomingToggle) {
    upcomingToggle.addEventListener('click', function () {
      _nfUpcomingExpanded = !_nfUpcomingExpanded;
      _notificationFeedPanelRefreshDelayed(slotEl);
    });
  }

  // Cancel an upcoming reminder (Upcoming Reminders section).
  slotEl.querySelectorAll('.notif-feed-upcoming-cancel').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var eventId = btn.getAttribute('data-cancel-event');
      if (!eventId) return;
      _cancelReminderSchedule(eventId);
      _notificationFeedPanelRefreshDelayed(slotEl);
    });
  });

  // Dismiss / Clear all
  slotEl.querySelectorAll('.notif-feed-clear-all').forEach(function (btn) {
    btn.addEventListener('click', function () {
      _clearAll();
      _notificationFeedPanelRefreshDelayed(slotEl);
    });
  });

  var dismissAllBtn = slotEl.querySelector('.notif-feed-dismiss-all');
  if (dismissAllBtn && !dismissAllBtn.classList.contains('notif-feed-clear-all')) {
    dismissAllBtn.addEventListener('click', function () {
      _clearAll();
      _notificationFeedPanelRefreshDelayed(slotEl);
    });
  }

  // Mark all as read
  var markAllBtn = slotEl.querySelector('.notif-feed-mark-all');
  if (markAllBtn) {
    markAllBtn.addEventListener('click', function () {
      _markAllRead();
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
        var unreadCount = _unreadCount();
        var totalCount = _undismissedEntries().length;
        var unreadSpan = slotEl.querySelector('.notif-feed-footer span');
        if (unreadSpan) {
          unreadSpan.textContent = _nfT('notif.feed.footer', totalCount + ' total · ' + unreadCount + ' unread', { total: totalCount, unread: unreadCount });
        }
        // Keep the header badge honest immediately, without a re-mount.
        var badge = slotEl.querySelector('.notif-feed-count');
        if (badge) {
          if (unreadCount > 0) {
            badge.textContent = _nfT('notif.feed.unreadBadge', unreadCount + ' unread', { n: unreadCount });
          } else {
            badge.remove();
          }
        }
        var markBtn = slotEl.querySelector('.notif-feed-mark-all');
        if (markBtn && unreadCount === 0) {
          markBtn.style.display = 'none';
        }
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
  log: function (type, title, body, icon, source, meta) {
    return _appendEntry(type, title, body, icon, source, meta);
  },

  /** Dismiss a single entry by id. */
  dismiss: function (id) {
    _dismissEntry(id);
  },

  /** Dismiss all entries. */
  dismissAll: function () {
    _dismissAll();
  },

  /** Clear all feed entries from storage. */
  clearAll: function () {
    _clearAll();
  },

  /** Mark all undismissed entries as read. */
  markAllRead: function () {
    _markAllRead();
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
