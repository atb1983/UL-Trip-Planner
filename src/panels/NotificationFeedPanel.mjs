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
 * per-reminder cancel control. Identical recurrences share ONE row carrying
 * their count instead of ten near-duplicate lines (user request 2026-11-27).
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
/** Queued one-off reminders, soonest first.
 *
 *  The section lists at most ten, but "cancel all" must not inherit that cap:
 *  a bulk action that left the eleventh reminder armed would be a promise the
 *  panel cannot keep, so callers that are about to CANCEL pass `Infinity`
 *  (`_allUpcomingReminders`) and the list passes nothing.
 */
function _upcomingReminders(limit) {
  try {
    var nc = window.NotificationCenter;
    if (!nc || typeof nc.getScheduledEvents !== 'function') return [];
    var max = (typeof limit === 'number' && limit > 0) ? limit : 10;
    var events = nc.getScheduledEvents() || [];
    var now = Date.now();
    var upcoming = [];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || !ev.id || typeof ev.atMs !== 'number' || !isFinite(ev.atMs)) continue;
      if (ev.atMs <= now) continue; // scheduler owns due events
      upcoming.push(ev);
      if (upcoming.length >= max) break;
    }
    return upcoming;
  } catch (_) { return []; }
}

/** Every reminder still queued, uncapped — the set "Cancel all" acts on. */
function _allUpcomingReminders() {
  return _upcomingReminders(Infinity);
}

/** Same alert, same words → same row; time is NOT part of the key, which is
 *  the whole point of grouping a recurrence. */
function _reminderGroupKey(ev) {
  function norm(v) { return String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase(); }
  return norm(ev.type || 'eventReminder') + '\u0000' + norm(ev.title) + '\u0000' + norm(ev.body);
}

/** Collapse identical queued reminders into ONE row each (user request
 *  2026-11-27), soonest-first by next occurrence, carrying every schedule id
 *  so a row's Cancel clears the whole series. */
function _groupUpcomingReminders(events) {
  var rows = [];
  var byKey = {};
  for (var i = 0; i < (events || []).length; i++) {
    var ev = events[i];
    if (!ev || !ev.id) continue;
    var key = _reminderGroupKey(ev);
    var row = byKey[key];
    if (!row) {
      row = { type: ev.type || 'eventReminder', title: ev.title || '', body: ev.body || '',
        ids: [], firstAtMs: ev.atMs };
      byKey[key] = row;
      rows.push(row);
    }
    row.ids.push(ev.id);
    if (ev.atMs < row.firstAtMs) row.firstAtMs = ev.atMs;
  }
  rows.sort(function (a, b) { return a.firstAtMs - b.firstAtMs; });
  return rows;
}

/** Schedule ids a row's Cancel removes: one id, or every grouped occurrence. */
function _cancelIdsForRow(btn) {
  if (!btn || typeof btn.getAttribute !== 'function') return [];
  var grouped = btn.getAttribute('data-cancel-events');
  if (grouped) {
    try {
      var parsed = JSON.parse(grouped);
      if (Array.isArray(parsed)) {
        var ids = [];
        for (var i = 0; i < parsed.length; i++) if (parsed[i]) ids.push(String(parsed[i]));
        if (ids.length) return ids;
      }
    } catch (_) { /* malformed → fall back to the single id */ }
  }
  var one = btn.getAttribute('data-cancel-event');
  return one ? [String(one)] : [];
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
    if (dayDiff === 0) return _nfT('notif.feed.time.today', 'Today') + ' · ' + hhmm;
    if (dayDiff === 1) return _nfT('notif.feed.time.tomorrow', 'Tomorrow') + ' · ' + hhmm;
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
  if (diff < 0) return _nfT('notif.feed.time.justNow', 'just now');
  var sec = Math.floor(diff / 1000);
  if (sec < 60) return _nfT('notif.feed.time.secAgo', '{n}s ago', { n: sec });
  var min = Math.floor(sec / 60);
  if (min < 60) return _nfT('notif.feed.time.minAgo', '{n}m ago', { n: min });
  var hrs = Math.floor(min / 60);
  if (hrs < 24) return _nfT('notif.feed.time.hourAgo', '{n}h ago', { n: hrs });
  var days = Math.floor(hrs / 24);
  return _nfT('notif.feed.time.dayAgo', '{n}d ago', { n: days });
}

/** Cancel a reminder + drop feed entries that confirm it (panel action). */
/** Cancel every queued reminder. Returns how many were cancelled, so the
 *  caller can say it out loud instead of leaving the section blank. */
function _cancelAllReminderSchedules() {
  var events = _allUpcomingReminders();
  for (var i = 0; i < events.length; i++) _cancelReminderSchedule(events[i].id);
  return events.length;
}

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

function _nfLocalizeUpcomingDetail(detail) {
  var raw = String(detail || '').trim();
  if (!raw) return '';
  var parts = raw.split(/\s*·\s*/);
  var typeKeys = {
    trip: ['panel.calendar.typeTrip', 'Trip'],
    business: ['panel.calendar.typeBusiness', 'Business'],
    race: ['panel.calendar.typeRace', 'Race'],
    training: ['panel.calendar.typeTraining', 'Training']
  };
  var remindKeys = {
    'day before': ['panel.calendar.remindDayBefore', 'Day before'],
    'morning of': ['panel.calendar.remindMorningOf', 'Morning of'],
    'morning of day': ['panel.calendar.remindMorningOf', 'Morning of']
  };
  for (var i = 0; i < parts.length; i++) {
    var p = String(parts[i] || '').trim();
    if (!p) continue;
    var low = p.toLowerCase();
    if (remindKeys[low]) {
      parts[i] = _nfT(remindKeys[low][0], remindKeys[low][1]);
      continue;
    }
    if (typeKeys[low]) {
      parts[i] = _nfT(typeKeys[low][0], typeKeys[low][1]);
      continue;
    }
    try {
      var GK = (typeof window !== 'undefined' && window.GearKit) || null;
      var meta = GK && typeof GK.actMeta === 'function' ? GK.actMeta(low) : null;
      if (meta && meta.label) {
        parts[i] = String(meta.label);
        continue;
      }
    } catch (_) {}
  }
  return parts.join(' · ');
}

// ── Build HTML ────────────────────────────────────────────────────────────

function _buildBodyHtml() {
  var undismissed = _undismissedEntries();
  // Read EVERY queued reminder before grouping — a cap applied first would let
  // one recurrence eat the list and hide the other rows behind "Show more".
  var allUpcoming = _upcomingReminders(Infinity);
  var upcomingRows = _groupUpcomingReminders(allUpcoming);
  var total = undismissed.length;
  var unread = _unreadCount();

  // Header: title + unread badge, then the two actions people reach for.
  // Clear-all lives in the footer only — three clear affordances (header,
  // footer, dismiss-all) read as a bug, not a choice.
  //
  // Mark-all is rendered for as long as the list has entries (user request
  // 2026-11-27: "allow me to mark all as read"). It used to disappear with the
  // last unread item, so the panel's only bulk control vanished exactly when
  // nobody was looking — and could only be found again by luck after the next
  // notification arrived. With nothing unread it stays in place, inert and
  // labelled for the state it is in.
  var headerActions = '';
  if (total > 0) {
    var markAllLabel = unread > 0
      ? _nfT('notif.feed.markAllRead', 'Mark all read')
      : _nfT('notif.feed.allRead', 'All read');
    var markAllTitle = unread > 0
      ? markAllLabel
      : _nfT('notif.feed.allReadTitle', 'No unread notifications');
    headerActions += '<button type="button" class="notif-feed-btn notif-feed-mark-all"'
      + (unread > 0 ? '' : ' disabled aria-disabled="true"')
      + ' title="' + _nfEscHtml(markAllTitle) + '" aria-label="' + _nfEscHtml(markAllTitle) + '">'
      + _nfSvg('check') + '<span class="notif-feed-btn-lbl">' + _nfEscHtml(markAllLabel) + '</span></button>';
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

  // Upcoming Reminders: identical recurrences draw as ONE row carrying their
  // count (see _groupUpcomingReminders); its Cancel clears the whole series.
  var upcomingHtml = '';
  if (upcomingRows.length > 0) {
    var showAllUpcoming = !!_nfUpcomingExpanded;
    var upcomingVisible = showAllUpcoming ? upcomingRows : upcomingRows.slice(0, 1);
    var uItems = [];
    for (var u = 0; u < upcomingVisible.length; u++) {
      var row = upcomingVisible[u];
      var rowCount = row.ids.length;
      var cancelLabel = rowCount > 1 ? _nfT('notif.feed.cancelGroupAria', 'Cancel {n} reminders', { n: rowCount }) : _nfT('notif.feed.cancelReminder', 'Cancel reminder');
      var detail = _nfLocalizeUpcomingDetail(String(row.body || '').trim());
      var upTitle = _nfCleanTitle(row.title || _nfT('notif.feed.reminderFallback', 'Reminder'));
      var countLabel = _nfT('notif.feed.repeatCountAria', 'Repeats {n} times', { n: rowCount });
      var countChip = rowCount > 1
        ? '<span class="notif-feed-upcoming-repeat" title="' + _nfEscHtml(countLabel) + '" aria-label="' + _nfEscHtml(countLabel) + '">' + _nfEscHtml(_nfT('notif.feed.repeatCount', '\u00d7{n}', { n: rowCount })) + '</span>'
        : '';
      // One attribute per row — a group carries its JSON id list, a lone
      // reminder its own id; _cancelIdsForRow reads both.
      var cancelAttr = rowCount > 1 ? ' data-cancel-events="' + _nfEscHtml(JSON.stringify(row.ids)) + '"' : ' data-cancel-event="' + _nfEscHtml(row.ids[0]) + '"';
      uItems.push(''
        + '<div class="notif-feed-upcoming-item">'
        +   _nfUpcomingIconHtml(row.type)
        +   '<div class="notif-feed-upcoming-body">'
        +     '<div class="notif-feed-upcoming-title">' + _nfEscHtml(upTitle) + '</div>'
        +     '<div class="notif-feed-upcoming-time">' + _fireTimeLabel(row.firstAtMs) + countChip + '</div>'
        +     (detail ? '<div class="notif-feed-upcoming-detail">' + _nfEscHtml(detail) + '</div>' : '')
        +   '</div>'
        +   '<button type="button" class="notif-feed-upcoming-cancel"' + cancelAttr + ' title="' + _nfEscHtml(cancelLabel) + '" aria-label="' + _nfEscHtml(cancelLabel) + ': ' + _nfEscHtml(upTitle) + '">' + _nfEscHtml(_nfT('notif.feed.cancel', 'Cancel')) + '</button>'
        + '</div>'
      );
    }
    // Head counts REMINDERS (what "Cancel all" acts on); the toggle counts ROWS.
    var upcomingCount = allUpcoming.length;
    var canToggleUpcoming = upcomingRows.length > 1;
    var toggleLabel = showAllUpcoming
      ? _nfT('notif.feed.upcomingShowLess', 'Show less')
      : _nfT('notif.feed.upcomingShowMore', 'Show {n} more', { n: Math.max(0, upcomingRows.length - 1) });
    // One bulk escape hatch beside the list (user request 2026-11-27: "allow
    // me to cancel all"): ten queued reminders meant ten clicks. It sits
    // OUTSIDE the toggle because the toggle is itself a button — nesting one
    // control in another is invalid markup and swallows the inner press. The
    // button cancels every queued reminder, including the ones the collapsed
    // list has not drawn yet (and every occurrence a grouped row stands for).
    var cancelAllHtml = upcomingCount > 1
      ? '<button type="button" class="notif-feed-upcoming-cancel-all" data-cancel-all-upcoming'
        + ' title="' + _nfEscHtml(_nfT('notif.feed.cancelAllAria', 'Cancel all upcoming reminders')) + '"'
        + ' aria-label="' + _nfEscHtml(_nfT('notif.feed.cancelAllAria', 'Cancel all upcoming reminders')) + '">'
        + _nfEscHtml(_nfT('notif.feed.cancelAll', 'Cancel all'))
        + '</button>'
      : '';
    upcomingHtml = ''
      + '<div class="notif-feed-upcoming">'
      +   '<div class="notif-feed-upcoming-head">'
      +     (canToggleUpcoming
        ? '<button type="button" class="notif-feed-upcoming-toggle" aria-expanded="' + (showAllUpcoming ? 'true' : 'false') + '">'
          + '<span class="notif-feed-upcoming-label">' + _nfEscHtml(_nfT('notif.feed.upcoming', 'Upcoming reminders')) + ' <span class="notif-feed-upcoming-count">(' + upcomingCount + ')</span></span>'
          + '<span class="notif-feed-upcoming-toggle-meta">' + _nfEscHtml(toggleLabel) + ' <span class="notif-feed-upcoming-chevron" aria-hidden="true">' + (showAllUpcoming ? '▾' : '▸') + '</span></span>'
          + '</button>'
        : '<div class="notif-feed-upcoming-toggle notif-feed-upcoming-toggle--static">'
          + '<span class="notif-feed-upcoming-label">' + _nfEscHtml(_nfT('notif.feed.upcoming', 'Upcoming reminders')) + '</span>'
          + '</div>')
      +     cancelAllHtml
      +   '</div>'
      +   '<div class="notif-feed-upcoming-list"' + (showAllUpcoming ? '' : ' data-collapsed="true"') + '>'
      +     uItems.join('')
      +   '</div>'
      + '</div>';
  }

  // Feed list: chronological entries, or the empty state when there is
  // nothing at all (no feed entries AND no queued reminders).
  var bodyHtml = '';
  if (undismissed.length === 0) {
    if (allUpcoming.length === 0) {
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
      var typeLabel = _nfT('notif.cfg.type.' + (e.type || '') + '.label', _TYPE_LABELS[e.type] || _nfT('notif.feed.notificationFallback', 'Notification'));
      var itemTitle = _nfCleanTitle(e.title || typeLabel);
      var typeIcon = _nfTypeIcon(e.type);
      var sourceLabel = e.source === 'browser'
        ? _nfT('notif.feed.source.onDevice', 'On this device')
        : _nfT('notif.feed.source.inApp', 'In-app only');
      var reminderLabel = _nfT('notif.feed.reminderChip', 'Reminder');
      items.push(''
        + '<div class="notif-feed-item" data-notif-id="' + _nfEscHtml(e.id) + '" data-notif-read="' + (e.read ? 'true' : 'false') + '"' + eventIdAttr + '>'
        +   '<span class="notif-feed-item-icon is-tint-' + typeIcon.tint + '" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + typeIcon.svg + '</svg></span>'
        +   '<div class="notif-feed-item-body">'
        +     '<div class="notif-feed-item-top">'
        +       '<span class="notif-feed-item-dot" aria-hidden="true"></span>'
        +       '<div class="notif-feed-item-title">' + _nfEscHtml(itemTitle) + '</div>'
        +     '</div>'
        +     (bodyText ? '<div class="notif-feed-item-text">' + _nfEscHtml(bodyText) + '</div>' : '')
        +     '<div class="notif-feed-item-meta">'
        +       '<span class="notif-feed-item-type">' + _nfEscHtml(sourceLabel) + '</span>'
        +       (e.eventId ? '<span class="notif-feed-item-type notif-feed-item-reminder">' + _nfEscHtml(reminderLabel) + '</span>' : '')
        +       '<span class="notif-feed-item-time">' + _relTime(e.timestamp) + '</span>'
        +     '</div>'
        +   '</div>'
        +   '<button type="button" class="notif-feed-item-dismiss" title="' + _nfEscHtml(dismissLabel) + '" aria-label="' + _nfEscHtml(dismissLabel) + '">' + _nfSvg('x') + '</button>'
        + '</div>'
      );
    }
    bodyHtml = items.join('');
  }

  // THE ONE DESTRUCTIVE ACTION, IN THE FOOTER (2026-12-13). The header carries
  // mark-all and settings, the rows carry dismiss — and `clearAll()` had NO
  // control at all: the panel said "Clear-all lives in the footer only" while the
  // footer had been dropped, so the only way to empty the feed was one press per
  // row and `NotificationFeed.clearAll` was dead code. The footer is back, drawn
  // only when there is something to clear.
  var footerHtml = total > 0
    ? '<div class="notif-feed-footer">'
      + '<button type="button" class="notif-feed-btn notif-feed-clear-all notif-feed-footer-clear"'
      + ' title="' + _nfEscHtml(_nfT('notif.feed.clearAll', 'Clear all')) + '"'
      + ' aria-label="' + _nfEscHtml(_nfT('notif.feed.clearAll', 'Clear all')) + '">'
      + _nfSvg('x')
      + '<span class="notif-feed-btn-lbl">' + _nfEscHtml(_nfT('notif.feed.clearAll', 'Clear all')) + '</span>'
      + '</button>'
      + '</div>'
    : '';

  return ''
    + '<div class="notif-feed" tabindex="-1">'
    +   headerHtml
    +   upcomingHtml
    +   '<div class="notif-feed-list">' + bodyHtml + '</div>'
    +   footerHtml
    // Bulk actions change other rows, so the result is announced from here
    // rather than by moving focus into the list.
    +   '<div class="notif-feed-status" role="status" aria-live="polite"></div>'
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
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.03 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path>'
  };
  return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (paths[name] || paths.bell) + '</svg>';
}

function _nfTypeIcon(type) {
  var map = {
    severeWeather: { svg: '<path d="M13 2 4.5 13H11l-1 9 9.5-11H13z"></path>', tint: 'critical' },
    tempExtreme: { svg: '<path d="M14 14.76V5a2 2 0 1 0-4 0v9.76a4 4 0 1 0 4 0z"></path><path d="M10 9h4"></path>', tint: 'warning' },
    freezeWatch: { svg: '<path d="M12 2v20M4.93 4.93l14.14 14.14M2 12h20M4.93 19.07 19.07 4.93"></path>', tint: 'info' },
    precipitation: { svg: '<path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"></path><path d="M8 19v2M12 17v4M16 19v2"></path>', tint: 'info' },
    lightningRisk: { svg: '<path d="M13 2 4.5 13H11l-1 9 9.5-11H13z"></path>', tint: 'warning' },
    departure: { svg: '<path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path>', tint: 'accent' },
    return: { svg: '<path d="M3 11l9-8 9 8v9a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2z"></path>', tint: 'accent' },
    tripDay: { svg: '<rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18"></path>', tint: 'accent' },
    eventReminder: { svg: '<circle cx="12" cy="13" r="7"></circle><path d="M12 10v3l2 2"></path><path d="M5 3 2 6M22 6l-3-3"></path>', tint: 'warning' },
    missionComplete: { svg: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><path d="M4 22v-7"></path>', tint: 'success' },
    achievementUnlock: { svg: '<circle cx="12" cy="8" r="5"></circle><path d="M8.21 13.89 7 23l5-3 5 3-1.21-9.11"></path>', tint: 'warning' },
    meteorShower: { svg: '<path d="M12 2l2.4 4.8L20 8l-4 3.9.9 5.6-4.9-2.6-4.9 2.6.9-5.6-4-3.9 5.6-1.2z"></path>', tint: 'info' },
    eclipseEvent: { svg: '<circle cx="12" cy="12" r="5"></circle><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"></path>', tint: 'warning' },
    planetAlignment: { svg: '<circle cx="12" cy="12" r="8"></circle><ellipse cx="12" cy="12" rx="8" ry="3"></ellipse>', tint: 'info' },
    tripReady: { svg: '<path d="M20 6 9 17l-5-5"></path>', tint: 'success' }
  };
  return map[type] || { svg: map.eventReminder.svg, tint: 'accent' };
}

function _nfTypeIconHtml(type) {
  var info = _nfTypeIcon(type);
  return '<span class="notif-feed-item-icon is-tint-' + info.tint + '" aria-hidden="true">'
    + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + info.svg + '</svg>'
    + '</span>';
}

function _nfUpcomingIconHtml(type) {
  var info = _nfTypeIcon(type || 'eventReminder');
  return '<span class="notif-feed-upcoming-ico is-tint-' + info.tint + '" aria-hidden="true">'
    + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + info.svg + '</svg>'
    + '</span>';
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

function _nfCleanTitle(s) {
  var str = String(s || '').trim();
  // Remove a leading emoji/pictograph prefix so the type SVG icon is the
  // single visual marker (user request: remove duplicated emojis).
  return str.replace(/^(?:[\uFE0F\u200D\s]|\p{Extended_Pictographic})+/u, '').trim() || str;
}

// ── Read-state painting ───────────────────────────────────────────────────

/**
 * Announce a bulk result without moving focus.
 *
 * A live region only speaks a CHANGE, so the text is cleared first: pressing
 * "mark all read" twice has to say something both times.
 */
function _nfAnnounce(slotEl, text) {
  if (!slotEl || !text || typeof slotEl.querySelector !== 'function') return;
  var live = slotEl.querySelector('.notif-feed-status');
  if (!live) return;
  live.textContent = '';
  setTimeout(function () { live.textContent = text; }, 20);
}

/**
 * Paint the feed's read state onto the DOM that is already on screen.
 *
 * "Mark all read" used to write storage and then wait 250ms for a re-mount of
 * the slot it captured when it was wired. If the sheet had re-rendered its body
 * in the meantime, that re-mount landed on a detached node and the press left
 * every visible row (and the "1 sin leer" badge) untouched — the CTA looked
 * broken (user report 2026-11-27). This updates the rows, the badge and the
 * button in the same tick, so the panel cannot disagree with storage; a later
 * refresh of the sheet reads the same, already-read storage.
 */
function _applyReadStateToSlot(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var unread = _unreadCount();

  // Each row is painted from STORAGE, never blanket-marked: one item's press
  // must not dim its unread neighbours.
  var feed = _readFeed();
  var readById = {};
  for (var f = 0; f < feed.length; f++) {
    if (feed[f] && feed[f].id) readById[feed[f].id] = !!feed[f].read;
  }
  var items = slotEl.querySelectorAll('.notif-feed-item');
  for (var i = 0; i < items.length; i++) {
    var itemId = (items[i].getAttribute) ? items[i].getAttribute('data-notif-id') : null;
    if (!itemId) continue;
    if (readById[itemId] && items[i].getAttribute('data-notif-read') === 'false') {
      items[i].setAttribute('data-notif-read', 'true');
    }
  }

  // The badge counts what is STILL unread (a single item's press can leave
  // others), and disappears with the last one.
  var badge = slotEl.querySelector('.notif-feed-count');
  if (badge) {
    if (unread > 0) {
      badge.textContent = _nfT('notif.feed.unreadBadge', unread + ' unread', { n: unread });
    } else if (badge.parentNode) {
      badge.parentNode.removeChild(badge);
    }
  }

  // Nothing left to mark → the control stays VISIBLE and goes inert, labelled
  // for the state it is in (see _buildBodyHtml): a bulk action that vanishes is
  // findable only by accident. Only a disabled, focused button would drop
  // focus to the document, so that one case hands focus to the feed itself
  // (tabindex="-1": reachable, not tabbed).
  var markBtn = slotEl.querySelector('.notif-feed-mark-all');
  if (markBtn && unread === 0) {
    var hadFocus = false;
    try { hadFocus = (typeof document !== 'undefined' && document.activeElement === markBtn); } catch (_) {}
    markBtn.disabled = true;
    if (typeof markBtn.setAttribute === 'function') markBtn.setAttribute('aria-disabled', 'true');
    var doneLabel = _nfT('notif.feed.allRead', 'All read');
    var doneTitle = _nfT('notif.feed.allReadTitle', 'No unread notifications');
    if (typeof markBtn.setAttribute === 'function') {
      markBtn.setAttribute('title', doneTitle);
      markBtn.setAttribute('aria-label', doneTitle);
    }
    var lbl = (typeof markBtn.querySelector === 'function') ? markBtn.querySelector('.notif-feed-btn-lbl') : null;
    if (lbl) lbl.textContent = doneLabel;
    if (hadFocus) {
      var feed = slotEl.querySelector('.notif-feed');
      if (feed && typeof feed.focus === 'function') { try { feed.focus(); } catch (_) {} }
    }
  }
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

  // A grouped row stands for a whole recurrence: its press clears every occurrence.
  slotEl.querySelectorAll('.notif-feed-upcoming-cancel').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var ids = _cancelIdsForRow(btn);
      if (!ids.length) return;
      for (var ci = 0; ci < ids.length; ci++) _cancelReminderSchedule(ids[ci]);
      _notificationFeedPanelRefreshDelayed(slotEl);
    });
  });

  // Cancel ALL upcoming reminders. Destructive and plural, so it asks first —
  // and it says how many it is about to remove, because the collapsed list
  // shows one row and hides the rest.
  var cancelAllBtn = slotEl.querySelector('[data-cancel-all-upcoming]');
  if (cancelAllBtn) {
    cancelAllBtn.addEventListener('click', function () {
      var count = _allUpcomingReminders().length;
      if (count < 1) return;
      var run = function () {
        var removed = _cancelAllReminderSchedules();
        _nfUpcomingExpanded = false;
        _nfAnnounce(slotEl, _nfT('notif.feed.cancelAllDone', 'Upcoming reminders cancelled', { n: removed }));
        _notificationFeedPanelRefreshDelayed(slotEl);
      };
      var confirm = (typeof window !== 'undefined') ? window.globalShowConfirmDialogV2 : null;
      if (typeof confirm === 'function') {
        try {
          confirm({
            title: _nfT('notif.feed.cancelAllTitle', 'Cancel all reminders?'),
            message: count === 1
              ? _nfT('notif.feed.cancelAllBodyOne', 'This reminder will be removed. This cannot be undone.')
              : _nfT('notif.feed.cancelAllBody', 'All {n} upcoming reminders will be removed. This cannot be undone.', { n: count }),
            confirmLabel: _nfT('notif.feed.cancelAllConfirm', 'Cancel all'),
            cancelLabel: _nfT('notif.feed.cancelAllKeep', 'Keep'),
            type: 'warning',
            onConfirm: run
          });
          return;
        } catch (_) { /* fall through to the direct cancel */ }
      }
      run();
    });
  }



  // Clear all: destructive and plural, so it asks first — the same shared
  // confirmation the cancel-all press above uses.
  var clearAllBtn = slotEl.querySelector('.notif-feed-clear-all');
  if (clearAllBtn) {
    clearAllBtn.addEventListener('click', function () {
      var n = _undismissedEntries().length;
      if (n < 1) return;
      var run = function () {
        _clearAll();
        notificationFeedPanelMount(slotEl);
        _nfAnnounce(slotEl, _nfT('notif.feed.clearAllDone', 'All notifications cleared'));
      };
      var confirm = (typeof window !== 'undefined') ? window.globalShowConfirmDialogV2 : null;
      if (typeof confirm === 'function') {
        try {
          confirm({
            title: _nfT('notif.feed.clearAllTitle', 'Clear all notifications?'),
            message: n === 1
              ? _nfT('notif.feed.clearAllBodyOne', 'This notification will be removed. This cannot be undone.')
              : _nfT('notif.feed.clearAllBody', 'All {n} notifications will be removed. This cannot be undone.', { n: n }),
            confirmLabel: _nfT('notif.feed.clearAllConfirm', 'Clear all'),
            cancelLabel: _nfT('notif.feed.clearAllKeep', 'Keep'),
            type: 'warning',
            onConfirm: run
          });
          return;
        } catch (_) { /* fall through to the direct clear */ }
      }
      run();
    });
  }

  // Mark all as read. The press is the user declaring themselves DONE with the
  // list, so it also takes every entry off the feed (user request 2026-11-27:
  // "when we click Mark all read we need to delete (dismiss) the item").
  // Marking alone left a panel that said "All read" over a full list — the
  // entries were still there, only dimmed, and the row's own dismiss control
  // was the only way to clear them.
  //
  // The list is re-mounted rather than repainted: removing rows changes which
  // controls exist (no entries left → no mark-all, maybe the empty state), so
  // the panel is redrawn from the storage it just wrote. "Mark read" stays a
  // plain read-only write on the public API (`NotificationFeed.markAllRead`),
  // because other surfaces use it for the badge without owning the list.
  var markAllBtn = slotEl.querySelector('.notif-feed-mark-all');
  if (markAllBtn) {
    markAllBtn.addEventListener('click', function () {
      var marked = _unreadCount();
      var hadFocus = false;
      try { hadFocus = (typeof document !== 'undefined' && document.activeElement === markAllBtn); } catch (_) {}
      _markAllRead();
      _dismissAll();
      notificationFeedPanelMount(slotEl);
      // The control that had focus is gone with the list, so focus would drop
      // to the document; hand it to the feed itself (tabindex="-1").
      if (hadFocus) {
        var feedEl = (typeof slotEl.querySelector === 'function') ? slotEl.querySelector('.notif-feed') : null;
        if (feedEl && typeof feedEl.focus === 'function') { try { feedEl.focus(); } catch (_) {} }
      }
      if (marked > 0) {
        _nfAnnounce(slotEl, _nfT('notif.feed.markAllDone', 'All notifications marked as read'));
      }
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
        // ONE painter for the rows, the badge and the mark-all control — the
        // same one the bulk action uses, so the two paths cannot drift.
        _applyReadStateToSlot(slotEl);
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
