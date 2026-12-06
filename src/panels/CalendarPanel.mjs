/**
 * CalendarPanel.mjs — the Calendar plugin's inspector panel (Pro).
 * ==========================================================================
 *
 * Past, current and future trips on a MONTH grid or an AGENDA list, with the
 * status filter, search, and calendar export the plugin promises.
 *
 * THREE OWNERSHIP RULES, and this panel is a READER in all three:
 *
 *   1. THE TRIPS. This panel does not own a trip store. It reads the SAME key
 *      list the Stats panel, the Achievements panel and both repositories read
 *      (`trip_dialed_pastLogs_cache`, `mission_history_logs`, `td_trips`,
 *      `td_trip_logs`, `td_past_trips`) plus the live designer draft through
 *      its documented reader, plus the FUTURE trips through their own store
 *      (`js/planned-trips.mjs` → `window.PlannedTrips`). A second calendar-only
 *      copy of "my trips" is how two surfaces start disagreeing about the same
 *      closet-less data.
 *
 *      The "Add Future Trip" control below is the ONE surface that CREATES a trip
 *      record — this panel used to offer a second "Add Trip" button beside it
 *      that only mounted the Trip Designer, and two buttons whose names both
 *      read as "create something" is one too many. It still owns nothing:
 *      `PlannedTrips.save/remove` is the
 *      writer, `planned_trips` is the server's collection, and this panel asks
 *      the store. It exists because those other sources are trips that HAPPENED
 *      (or the single draft being edited) — so "Upcoming" could only ever hold
 *      the one trip in the designer, and a user planning two trips had nowhere
 *      to put the second.
 *
 *   2. THE EVENT SHAPE. `js/trip-calendar.mjs` (window.TripCalendar) is the ONE
 *      owner of "what dates does this trip cover": start, span, all-day vs
 *      timed, the ICS body and the Google URL. This panel asks `planEvent` and
 *      never re-derives a date itself, so the calendar cannot show a different
 *      week than the .ics it hands over.
 *
 *   3. THE VIEW STATE. `td_calendar_*` bare keys do not exist here: the panel
 *      persists through `js/trip-dialed-storage.mjs` (TripDialedStorage,
 *      `tripdialed.storage.v1.*`) like every other new surface (AGENTS.md
 *      §4.3), so a versioned reset can clear it.
 *
 * THE PANEL IS NOT THE OWNER OF A TRIP EITHER. "Plan a trip" runs the shared
 * create gate (`globalConfirmTripCreation` — it asks before replacing a draft
 * you already have) and then mounts the Trip Designer on the day you clicked
 * (`globalMountTripDesignerView(canvas, { startDateOverride })`, the same seam
 * the Lunar panel uses). It deliberately does NOT write the designer draft to
 * pre-fill a name: the draft has ONE writer (AGENTS.md §9.1 — the Gear Closet's
 * non-owner write was retired for exactly this), and the designer takes no
 * name/activity prop yet. That gap is recorded in the plugin doc rather than
 * papered over with a write this surface has no business making.
 *
 * The future-trip record itself (fields, storage key, RPC surface, offline replay,
 * removal plan) is documented in `docs/02-plugins/CALENDAR_FUTURE_TRIPS.md` — this
 * file is the surface, `js/planned-trips.mjs` + `server/rpc/planned-trips.js` are
 * the owners.
 *
 * NO `import` statements — GAS include-pipeline gotcha (classic <script>).
 */

(function () {
  'use strict';

  // ═══ i18n ═══════════════════════════════════════════════════════════════
  // The established classic-include pattern: the shared panel bridge wraps
  // globalT against the EN+ES dict with an English fallback, and absent the
  // bridge (early boot, a unit sandbox) the fallback renders. Every string
  // below therefore exists in js/i18n-dict.mjs twice.
  var _S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (k, f) { return f || k; } };
  function _t(key, fallback) {
    if (_S && typeof _S.t === 'function') return _S.t(key, fallback || key);
    return fallback || key;
  }

  // ═══ Escaping ═══════════════════════════════════════════════════════════
  // Trip names, origins and activities are USER DATA. They reach the DOM at an
  // output boundary, so every one of them is escaped here — text through
  // `_esc`, attribute values through `_escAttr` (which also covers the quote
  // that would otherwise terminate the attribute).
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ═══ State ══════════════════════════════════════════════════════════════
  var STATE_KEY = 'calendar.state';
  var GARMIN_CACHE_KEY = 'td_calendar_garmin';
  var GARMIN_SYNC_STALE_MS = 24 * 60 * 60 * 1000; // ~daily background refresh window (opportunistic on open)
  /** The canonical trip sources — ONE list, shared with Stats / Achievements /
   *  the repositories (see the header). Duplicates are dropped by id below. */
  var TRIP_KEYS = ['trip_dialed_pastLogs_cache', 'mission_history_logs', 'td_trips', 'td_trip_logs', 'td_past_trips'];

  var _view = 'month';        // 'month' | 'week' | 'agenda'
  var _cursor = null;         // { y, m } — the month on screen (0-based month)
  /** The WEEK cursor: the Monday of the week on screen. Its own anchor rather
   *  than a day squeezed out of `_cursor`, because a week is the unit the week
   *  view steps and a month is not a whole number of weeks. Always a Monday. */
  var _cursorDay = null;
  var _status = ['all'];      // ['all'] or subset of ['past','current','future'] (multi-select)
  var _sourceFilter = 'all';  // 'all' | 'garmin' | 'trips'
  var _search = '';           // live search text
  /** Search scope: 'all' = every matching trip, 'thisMonth' = only trips whose
   *  start falls inside the cursor month, 'undated' = only trips without a
   *  readable start date. Scope is independent of the status filter. */
  var _searchScope = 'all';   // scope controls removed; always show all dates
  var _selDay = '';           // 'YYYY-MM-DD' the user last picked, '' = none
  var _menuOpen = false;
  var _pickerOpen = false;    // the month/year picker behind the nav label
  var _pickerYear = 0;        // the year the picker browses; synced to the cursor when it opens
  var _events = [];           // normalized, one per trip
  var _eventsLoaded = false;  // whether `_events` has been collected at least once
  var _eventsSig = null;      // signature of the sources `_events` was collected from
  // The element the delegated listeners are currently bound to — NOT a boolean.
  // A boolean said "wired" while the listeners lived on ONE element, so a second
  // mount into a DIFFERENT container (a re-opened inspector, the Active Trip
  // side panel, the widget's own slot) rendered the calendar and then ignored
  // every click, keystroke and search. Keying it on the element re-wires exactly
  // when the element changes, and still never stacks a second listener on the
  // same one (the reason the guard exists).
  var _wiredSlot = null;
  // ── The future-trip form ────────────────────────────────────────────────
  // A plan is edited in the SHARED MODAL, not in the sheet body: the form owns
  // focused text, so it needs the one surface that brings a focus trap, Escape,
  // backdrop dismissal policy and focus restoration with it (§5.2). The modal is
  // NOT where the form's state lives — `_formDraft` is, and the body re-renders
  // from it on every repaint, so nothing typed is lost by re-rendering.
  var _formOpen = false;
  var _formId = '';           // '' = a new trip, else the planned id being edited
  var _formDetails = false;   // the optional real fields are revealed
  var _formError = '';        // i18n KEY of the validation failure, '' = none
  var _formDraft = {};        // what the user has typed, as typed
  var _formOverlay = null;    // the live shared-modal overlay hosting the form
  var _formObserver = null;   // watches that overlay for its own dismissal
  var _formMetricPicker = null; // { key, prefix, api } for calendar form metric pickers
  var _plannedUnsub = null;   // the store subscription this mount owns
  var _garminSyncing = false; // in-flight Garmin sync guard
  var _garminAutoSyncAttempt = 0; // session throttle for background sync
  var _slotRef = null;        // the mounted slot, for focus restoration after a repaint

  // ═══ Persistence ════════════════════════════════════════════════════════
  function _store() {
    try { return (typeof window !== 'undefined' && window.TripDialedStorage) || null; } catch (_) { return null; }
  }
  function _readState() {
    var st = _store();
    var out = null;
    try { if (st && typeof st.get === 'function') out = st.get(STATE_KEY, null); } catch (_) { out = null; }
    return (out && typeof out === 'object') ? out : {};
  }
  /** How many multi-day bars one row will draw before the rest become "+N".
   *  Two is what a month row can afford at a phone's height; the week view has
   *  a whole pane and passes the same cap so both read the same way. */
  var SPAN_LANES = 2;
  function _writeState() {
    var st = _store();
    try {
      if (st && typeof st.set === 'function') {
        st.set(STATE_KEY, {
          view: _view,
          month: _cursor ? (_cursor.y + '-' + _pad2(_cursor.m + 1)) : '',
          // The week cursor's own key, so reopening the panel lands on the week
          // the user was reading rather than snapping back to today.
          week: _view === 'week' ? _dayKey(_weekStartMs(_cursorDay)) : '',
          status: _status,
          source: _sourceFilter,
          scope: _searchScope,
        });
      }
    } catch (_) { /* private mode / quota — the panel still renders from memory */ }
  }
  function _normalizeStatus(raw) {
    if (Array.isArray(raw)) {
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var v = raw[i];
        if (v === 'past' || v === 'current' || v === 'future') { if (out.indexOf(v) === -1) out.push(v); }
      }
      return out.length ? out : ['all'];
    }
    if (raw === 'past' || raw === 'current' || raw === 'future') return [raw];
    return ['all'];
  }
  function _statusIsAll() {
    return !_status || _status.length === 0 || (_status.length === 1 && _status[0] === 'all');
  }
  function _statusHas(status) {
    return !_statusIsAll() && _status.indexOf(status) !== -1;
  }
  function _restoreState() {
    var s = _readState();
    if (s.view === 'agenda' || s.view === 'month' || s.view === 'week') _view = s.view;
    _status = _normalizeStatus(s.status);
    _sourceFilter = (s.source === 'garmin' || s.source === 'trips') ? s.source : 'all';
    if (_sourceFilter === 'garmin' && !_isDevUser()) _sourceFilter = 'all';
    _searchScope = 'all';
    var m = /^(\d{4})-(\d{2})$/.exec(String(s.month || ''));
    if (m) _cursor = { y: Number(m[1]), m: Number(m[2]) - 1 };
    var wk = _dayKeyToMs(s.week);
    if (wk !== null) _cursorDay = _weekStartMs(wk);
  }

  // ═══ Date helpers (pure — the tests drive these through the rendered HTML) ═
  function _pad2(n) { return (n < 10 ? '0' : '') + n; }
  function _todayMs() {
    var d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  function _dayKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + _pad2(d.getMonth() + 1) + '-' + _pad2(d.getDate());
  }
  function _dayKeyToMs(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  }
  function _monthLabel(y, m) {
    try {
      return new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    } catch (_) { return y + '-' + _pad2(m + 1); }
  }
  function _dayLabel(ms) {
    try {
      return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch (_) { return _dayKey(ms); }
  }
  /** The 42-cell (6 × 7) window of a month, Monday-first, so a month always
   *  renders the same number of rows and the grid does not jump when a month
   *  starts on a Sunday. */
  function _monthCells(y, m) {
    var first = new Date(y, m, 1);
    var startDow = (first.getDay() + 6) % 7;   // Monday = 0
    var start = new Date(y, m, 1 - startDow);
    var out = [];
    for (var i = 0; i < 42; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      out.push({ key: _dayKey(d.getTime()), ms: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), inMonth: d.getMonth() === m });
    }
    return out;
  }
  /** Local midnight of a timestamp — the DAY a cell, a chip and a badge all
   *  compare against. `setHours(0,0,0,0)` keeps the local day; the UTC day is a
   *  different day east of Greenwich for part of every night. */
  function _startOfDayMs(ms) {
    var d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  // ── The EXCLUSIVE end ──────────────────────────────────────────────────
  //
  // `TripCalendar.planEvent` ends an event where the NEXT one starts: `endMs` is
  // the day AFTER the last day the trip covers, because that is what RFC 5545
  // requires of an all-day `DTEND`, and the .ics this panel exports has to be
  // right on the user's own calendar. So for a 1-day trip on the 31st:
  //
  //     startMs = Oct 31 00:00     endMs = Nov  1 00:00
  //     covers   = Oct 31           (ONE day — not two)
  //
  // Every reader below therefore answers "which days does this cover" through
  // these TWO helpers. They exist because reading `endMs` as if it were the last
  // covered day is an off-by-one that reports a 1-day trip as 2, paints it on the
  // day after it ended, and keeps it "Current" for a second day. Deriving the
  // count as `days + 1` (the old formula) is that bug, not a rounding.
  //
  // The last day covered, as local midnight. Subtracting a LOCAL calendar day
  // (rather than 86400000 ms) keeps the answer on the right day across a DST
  // boundary, where a fixed ms offset lands at 23:00 or 01:00.
  function _lastDayMs(ev) {
    if (!ev || ev.startMs == null) return NaN;
    var eMs = (ev.endMs == null || !isFinite(ev.endMs)) ? ev.startMs : ev.endMs;
    var e = new Date(eMs);
    var last = new Date(e.getFullYear(), e.getMonth(), e.getDate() - 1).getTime();
    var startDay = _startOfDayMs(ev.startMs);
    // Defensive: degenerate/non-exclusive end must still cover at least start day.
    return (isFinite(last) && last >= startDay) ? last : startDay;
  }
  /** How many calendar days a trip covers — the ONE answer for the panel and
   *  both widget surfaces. `planEvent` already answers it (`spanDays`); the
   *  derivation is the fallback for an event owner that does not report one, and
   *  it subtracts nothing because `endMs` is already exclusive. */
  function _spanDays(ev) {
    // Undated trips have no span.
    if (ev.undated || ev.startMs == null || ev.endMs == null) return 0;
    var own = Number(ev.spanDays);
    if (isFinite(own) && own > 0) return Math.round(own);
    var days = Math.round((_startOfDayMs(ev.endMs) - _startOfDayMs(ev.startMs)) / 86400000);
    return days > 0 ? days : 1;
  }
  /** A trip is PAST / CURRENT / FUTURE against the DAYS it covers — a trip that
   *  started yesterday and ends tomorrow is CURRENT, not past, which is the
   *  whole reason a calendar needs the plan's end date.
   *
   *  The comparison is by DAY, not by timestamp, because the grid paints by day:
   *  a trip drawn on today's cell must not be filed under "Upcoming" beside it.
   *  Timestamps disagreed exactly there — a date-only start is parsed at UTC
   *  midnight, which is a couple of HOURS after local midnight east of
   *  Greenwich, so a trip whose first day is today used to read 'future' while
   *  the same trip was painted on today.
   */
  function _classify(ev, todayMs) {
    // An EXPLICIT status on the record overrides date classification — a
    // cancelled trip never shows as upcoming even if its start date is ahead.
    // History sources never carry this field, so date classification is the fallback.
    if (ev.status === 'cancelled') return 'cancelled';
    if (ev.status === 'completed') return 'completed';
    // A trip explicitly in progress is the actively running/current trip.
    // For planned calendar records, require a live matching deployed trip so
    // discarded/stale status does not keep showing as active.
    if (ev.status === 'inProgress' || ev.status === 'active') {
      if (ev && ev.planned) {
        try { if (_liveActiveTripMatchesEvent(ev)) return 'current'; } catch (_) {}
        // fall through to date-based classification
      } else {
        return 'current';
      }
    }
    // Undated trips have no date to classify against.
    if (ev.undated || ev.startMs == null) return 'undated';
    // `_lastDayMs(ev)`, not `ev.endMs`: the end is exclusive, so a 1-day trip
    // must stop being "today/current" the moment its ONE day is over rather than
    // staying through the day after it.
    if (_lastDayMs(ev) < todayMs) {
      // Past planned event/occurrence with no linked log is unresolved (missed).
      if (ev.planned && !_plannedResolvedLogged(ev.trip, ev.occurrenceKey || ev.occurrenceDate)) return 'missed';
      return 'past';
    }
    // Date range includes today: scheduled for today, but not an actively
    // running trip unless explicitly marked inProgress/active above.
    if (_startOfDayMs(ev.startMs) <= todayMs) return 'today';
    return 'future';
  }
  function _statusLabel(status) {
    if (status === 'past') return _t('panel.calendar.past', 'Past');
    if (status === 'missed') return _t('panel.calendar.missed', 'Not logged');
    if (status === 'current') return _t('panel.calendar.current', 'Current');
    if (status === 'today') return _t('panel.calendar.today', 'Today');
    if (status === 'future') return _t('panel.calendar.future', 'Upcoming');
    if (status === 'completed') return _t('panel.calendar.statusCompleted', 'Completed');
    if (status === 'cancelled') return _t('panel.calendar.statusCancelled', 'Cancelled');
    return _t('panel.calendar.all', 'All');
  }
  function _tripExplicitStartTime(ev) {
    var trip = ev && ev.trip;
    if (!trip || typeof trip !== 'object') return '';
    var candidates = [trip.startTime, trip.start_time, trip.time, trip.departureTime, trip.startDateTime, trip.startDatetime];
    for (var i = 0; i < candidates.length; i++) {
      var s = String(candidates[i] == null ? '' : candidates[i]).trim();
      if (!s) continue;
      var m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
      if (m) return String(m[1]).padStart(2, '0') + ':' + m[2];
      m = s.match(/T(\d{1,2}):(\d{2})/);
      if (m) return String(m[1]).padStart(2, '0') + ':' + m[2];
    }
    return '';
  }
  function _eventTimeLabel(ev) {
    if (!ev || ev.undated || ev.allDay) return '';
    var explicit = _tripExplicitStartTime(ev);
    if (explicit) return explicit;
    var ms = (typeof ev.startMs === 'number' && isFinite(ev.startMs)) ? ev.startMs : null;
    if (ms == null) return '';
    try {
      var d = new Date(ms);
      // All-day/date-only events start at midnight; avoid showing a meaningless 00:00.
      if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) return '';
      var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
      if (tf && typeof tf.formatClock === 'function') return tf.formatClock(ms) || '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_) { return ''; }
  }
  /** A reminder badge on a row. Delivery is the shell's business — this only
   *  surfaces the user's stored choice as text (never a colour-only claim). */
  function _repeatLabel(ev) {
    var rec = ev && ev.recurrence;
    var freq = (rec && typeof rec === 'object') ? String(rec.freq || '').trim() : String(rec || '').trim();
    if (!freq) return '';
    if (freq === 'daily') return _t('panel.calendar.repeat.daily', _t('panel.calendar.recurrenceDaily', 'Daily'));
    if (freq === 'everyOtherDay') return _t('panel.calendar.repeat.everyOtherDay', _t('panel.calendar.recurrenceEveryOtherDay', 'Every other day'));
    if (freq === 'weekly') return _t('panel.calendar.repeat.weekly', _t('panel.calendar.recurrenceWeekly', 'Weekly'));
    if (freq === 'monthly') return _t('panel.calendar.repeat.monthly', _t('panel.calendar.recurrenceMonthly', 'Monthly'));
    return freq;
  }

  function _notificationsPluginEnabled() {
    try { return !(typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('plugin_notifications') === 'false'); }
    catch (_) { return true; }
  }
  function _remindBadge(ev) {
    if (!_notificationsPluginEnabled() || !ev || !ev.remind) return '';
    var label = ev.remind === 'dayBefore' ? _t('panel.calendar.remindDayBefore', 'Day before')
      : ev.remind === 'morningOf' ? _t('panel.calendar.remindMorningOf', 'Morning of')
      : _t('panel.calendar.remindSet', 'Reminder set');
    var aria = _t('panel.calendar.remindSet', 'Reminder set') + ': ' + label;
    return '<span class="cp-agenda-badge cp-badge--remind" aria-label="' + _escAttr(aria) + '" title="' + _escAttr(aria) + '">⏰ ' + _esc(label) + '</span>';
  }

  // ═══ Calendar reminders ═════════════════════════════════════════════════
  // The remind field is stored on the planned trip record; delivery is owned by
  // NotificationCenter.scheduleEvent (durable, localStorage-backed). The panel
  // bridges the two: on save/delete it schedules/cancels explicitly, and on
  // reload it syncs missing reminders so existing reminded trips actually fire.
  function _remindScheduleId(ev) {
    var id = ev && (ev.id || ev.baseId);
    return id ? 'cal-remind:' + String(id) : '';
  }

  function _remindAtMs(ev) {
    if (!ev || !ev.remind || ev.undated || ev.startMs == null) return null;
    var d = new Date(Number(ev.startMs));
    if (!isFinite(d.getTime())) return null;
    if (ev.remind === 'dayBefore') d.setDate(d.getDate() - 1);
    // morningOf and dayBefore both fire at 08:00 local; dayBefore is the
    // previous calendar day. 08:00 is a practical default for trip planning.
    d.setHours(8, 0, 0, 0);
    return d.getTime();
  }

  function _cancelCalendarReminder(ev) {
    try {
      var nc = (typeof window !== 'undefined' && window.NotificationCenter) || null;
      var id = _remindScheduleId(ev);
      if (nc && id && typeof nc.cancelScheduledEvent === 'function') nc.cancelScheduledEvent(id);
    } catch (_) { /* reminder cancel is best-effort */ }
  }

  function _cancelCalendarRemindersForBase(baseId) {
    try {
      var nc = (typeof window !== 'undefined' && window.NotificationCenter) || null;
      if (!nc || typeof nc.getScheduledEvents !== 'function' || typeof nc.cancelScheduledEvent !== 'function') return;
      var prefix = 'cal-remind:' + String(baseId || '');
      if (!baseId) return;
      var queued = nc.getScheduledEvents() || [];
      for (var i = 0; i < queued.length; i++) {
        var id = String((queued[i] && queued[i].id) || '');
        if (id === prefix || id.indexOf(prefix + '@occ@') === 0) nc.cancelScheduledEvent(id);
      }
    } catch (_) { /* best-effort */ }
  }

  function _scheduleCalendarReminder(ev, opts) {
    try {
      var nc = (typeof window !== 'undefined' && window.NotificationCenter) || null;
      if (!nc || typeof nc.scheduleEvent !== 'function') return false;
      if (!ev || !ev.remind || ev.undated) return false;
      var atMs = _remindAtMs(ev);
      var id = _remindScheduleId(ev);
      if (!id || atMs == null || atMs <= Date.now()) return false;
      var name = ev.name ? String(ev.name) : _t('panel.calendar.untitled', 'Untitled trip');
      var when = ev.remind === 'dayBefore'
        ? _t('panel.calendar.remindDayBefore', 'Day before')
        : _t('panel.calendar.remindMorningOf', 'Morning of');
      var details = [];
      if (ev.activity) {
        var _actMeta = null;
        try {
          var _GK = (typeof window !== 'undefined' && window.GearKit) || null;
          _actMeta = _GK && typeof _GK.actMeta === 'function' ? _GK.actMeta(ev.activity) : null;
        } catch (_) { _actMeta = null; }
        details.push(String((_actMeta && _actMeta.label) || ev.activity));
      }
      if (ev.type && String(ev.type).toLowerCase() !== String(ev.activity || '').toLowerCase()) {
        details.push(String((typeof _typeLabel === 'function' ? _typeLabel(ev.type) : ev.type) || ev.type));
      }
      if (ev.origin) details.push(String(ev.origin));
      if (ev.spanDays > 1) details.push(ev.spanDays + ' ' + _t('panel.calendar.days', 'days'));
      else if (ev.spanDays === 1) details.push('1 ' + _t('panel.calendar.day', 'day'));
      var body = when + (details.length ? ' · ' + details.join(' · ') : '');
      return !!nc.scheduleEvent({
        id: id,
        title: '⏰ ' + name,
        body: body,
        atMs: atMs,
        icon: '⏰'
      }, opts || {});
    } catch (_) { return false; }
  }

  /**
   * The series an event's reminder belongs to.
   *
   * A recurring plan is ONE promise to the walker, so it gets ONE queued
   * reminder — the next occurrence (user request 2026-11-26: "a recurrent trip
   * should only create the next's reminder, do not create all"). The old sync
   * looped every expanded occurrence, so an every-other-day plan filled the
   * feed with nine identical "⏰ Training" rows through mid-December. The
   * recurrence expander stamps `baseId`/`seriesId` and `id = baseId@occ@key`,
   * so the series is the part before `@occ@`.
   */
  function _remindSeriesKey(ev) {
    var raw = String((ev && (ev.baseId || ev.seriesId || ev.id)) || '').trim();
    return String(raw.split('@occ@')[0] || '').trim();
  }

  /** Drop queued reminders for a series that the latest sync did not choose, so
   *  a previously queued later occurrence cannot survive beside the next one. */
  function _pruneSeriesReminders(seriesKey, keepId) {
    try {
      var nc = (typeof window !== 'undefined' && window.NotificationCenter) || null;
      if (!nc || !seriesKey || typeof nc.getScheduledEvents !== 'function'
        || typeof nc.cancelScheduledEvent !== 'function') return;
      var prefix = 'cal-remind:' + String(seriesKey);
      var queued = nc.getScheduledEvents() || [];
      for (var i = 0; i < queued.length; i++) {
        var id = String((queued[i] && queued[i].id) || '');
        if (!id || id === keepId) continue;
        if (id === prefix || id.indexOf(prefix + '@occ@') === 0) nc.cancelScheduledEvent(id);
      }
    } catch (_) { /* reminder pruning is best-effort */ }
  }

  function _syncCalendarReminders(events, opts) {
    if (!Array.isArray(events) || !events.length) return;
    var now = Date.now();
    var chosen = {};
    var series = [];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || !ev.planned || !ev.remind) continue;
      var key = _remindSeriesKey(ev);
      if (!key) { _scheduleCalendarReminder(ev, opts); continue; }
      if (series.indexOf(key) === -1) series.push(key);
      // The NEXT reminder only: an occurrence whose reminder already fired is
      // history, and choosing it would suppress the one still ahead.
      var at = _remindAtMs(ev);
      if (at == null || at <= now) continue;
      var cur = chosen[key];
      if (!cur || at < cur.at) chosen[key] = { ev: ev, at: at };
    }
    for (var s = 0; s < series.length; s++) {
      var pick = chosen[series[s]];
      if (pick) {
        _scheduleCalendarReminder(pick.ev, opts);
        _pruneSeriesReminders(series[s], _remindScheduleId(pick.ev));
      } else {
        // No reminder is ahead for this series: nothing should stay queued.
        _pruneSeriesReminders(series[s], '');
      }
    }
  }

  // ═══ Reading the trips ══════════════════════════════════════════════════
  function _parseList(raw) {
    if (raw == null) return [];
    var v = raw;
    if (typeof v === 'string') {
      try { v = JSON.parse(v); } catch (_) { return []; }
    }
    if (Array.isArray(v)) return v;
    // A cache object keyed by id (the past-logs cache shape) still yields trips.
    if (v && typeof v === 'object') {
      var out = [];
      for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) {
        var row = v[k];
        if (row && typeof row === 'object') out.push(row);
      }
      return out;
    }
    return [];
  }
  /** The user's FUTURE trips, from their ONE store. Resolved at CALL time: the
   *  panel is an INLINED include and the store is a module script, so no include
   *  order exists between them (the same reason every other bridge here is read
   *  late). No store → no rows, and the control that would write one says so
   *  rather than falling back to a second local key (AGENTS.md §4.3: the store is
   *  the only writer, and a reimplementation is the bug that rule exists for). */
  function _planned() {
    try { return (typeof window !== 'undefined' && window.PlannedTrips) || null; } catch (_) { return null; }
  }
  function _plannedAvailable() {
    var PT = _planned();
    return !!(PT && typeof PT.save === 'function' && typeof PT.list === 'function');
  }
  function _plannedRecords() {
    var PT = _planned();
    if (!PT || typeof PT.list !== 'function') return [];
    try {
      var rows = PT.list();
      return Array.isArray(rows) ? rows : [];
    } catch (_) { return []; }
  }
  function _readTrips() {
    var trips = [];
    var ls = null;
    try { ls = (typeof window !== 'undefined' && window.localStorage) || null; } catch (_) { ls = null; }
    if (ls) {
      for (var i = 0; i < TRIP_KEYS.length; i++) {
        var rows = [];
        try { rows = _parseList(ls.getItem(TRIP_KEYS[i])); } catch (_) { rows = []; }
        for (var r = 0; r < rows.length; r++) if (rows[r] && typeof rows[r] === 'object') trips.push(rows[r]);
      }
    }
    // The live draft — read through its OWN reader when the designer is loaded
    // (the single reader for the draft key, AGENTS.md §9.1), so this panel never
    // hardcodes the key.
    try {
      var draft = null;
      if (typeof window.atReadTripDraft === 'function') draft = window.atReadTripDraft();
      else if (typeof window.globalGetDesignerDraft === 'function') draft = window.globalGetDesignerDraft();
      if (draft && typeof draft === 'object') trips.push(draft);
    } catch (_) { /* no draft reader — the stored trips are the answer */ }
    return trips;
  }
  function _tripId(trip, ev) {
    var id = (trip && (trip.id || trip.tripId || trip._id)) || '';
    if (id) return String(id);
    return String(trip && (trip.tripName || trip.title || trip.name) || '') + '@' + (ev.startMs ? _dayKey(ev.startMs) : 'undated');
  }
  function _logIdExists(logId, existingLogIds) {
    if (!logId) return false;
    if (!existingLogIds || typeof existingLogIds !== 'object') return true; // unknown context: don't assume deleted
    return !!existingLogIds[String(logId).trim()];
  }
  function _plannedOccurrenceLinked(trip, occDateKey, existingLogIds) {
    if (!trip || !occDateKey) return false;
    var links = trip.occurrenceLinks || trip.completedOccurrences;
    if (!Array.isArray(links)) return false;
    for (var i = 0; i < links.length; i++) {
      var it = links[i];
      if (!it) continue;
      var d = String(it.date || it.occurrenceKey || '');
      if (d !== occDateKey) continue;
      var lid = String(it.logId || it.archiveId || '').trim();
      if (lid) return _logIdExists(lid, existingLogIds);
      if (it.status === 'completed') return true;
    }
    return false;
  }
  function _plannedResolvedLogged(trip, occDateKey, existingLogIds) {
    if (!trip || typeof trip !== 'object') return false;
    if (trip.recurrence && trip.recurrence.freq) {
      if (occDateKey) return _plannedOccurrenceLinked(trip, occDateKey, existingLogIds);
      // A series is never hidden as a whole by one occurrence's status.
      return trip.linkedLogId ? _logIdExists(trip.linkedLogId, existingLogIds) : false;
    }
    // A plan the user has STARTED or FINISHED is no longer an upcoming event:
    // the live draft row or the logged row is its representation now. Counting
    // it as "Planned" too painted one trip twice — a Logged row on the day it
    // ran and an "Upcoming · Planned" row on the date it was originally written
    // for (user report 2026-11-12: "both are the same trip"). This does not
    // depend on the link resolving: the status IS the answer.
    var st = String(trip.status || '').trim();
    if (st === 'completed') return true;
    // "inProgress" alone is not proof the trip is still on screen: an abandoned
    // run leaves the flag behind, and erasing the event would be worse than the
    // duplicate this fixes. It stands down only while a trip is actually live.
    if ((st === 'inProgress' || st === 'active') && _readActiveTripIdentity().active) return true;
    if (trip.linkedLogId) return _logIdExists(trip.linkedLogId, existingLogIds);
    return false;
  }
  function _addRecurrenceStepMs(ms, freq, step) {
    var d = new Date(ms);
    if (freq === 'daily') d.setDate(d.getDate() + step);
    else if (freq === 'everyOtherDay') d.setDate(d.getDate() + (step * 2));
    else if (freq === 'weekly') d.setDate(d.getDate() + (step * 7));
    else if (freq === 'monthly') d.setMonth(d.getMonth() + step);
    else return null;
    var t = d.getTime();
    return isFinite(t) ? t : null;
  }
  function _parseIsoDateMsLocal(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return null;
    var p = String(iso).split('-');
    var t = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getTime();
    return isFinite(t) ? t : null;
  }
  /** Virtual occurrences for a recurring planned trip (read-time expansion). */
  function _plannedOccurrences(trip, baseEv) {
    var rec = trip && trip.recurrence;
    var freq = rec && rec.freq ? String(rec.freq) : '';
    if (!freq || !baseEv || baseEv.undated || baseEv.startMs == null || baseEv.endMs == null) return null;
    var maxCount = (rec && typeof rec.count === 'number' && isFinite(rec.count)) ? Math.max(1, Math.min(365, Math.floor(rec.count))) : null;
    var untilMs = rec && rec.until ? _parseIsoDateMsLocal(rec.until) : null;
    if (untilMs != null) { var ue = new Date(untilMs); ue.setHours(23,59,59,999); untilMs = ue.getTime(); }
    var today = _todayMs();
    var horizonEnd = new Date(today); horizonEnd.setDate(horizonEnd.getDate() + 366); horizonEnd.setHours(23,59,59,999);
    var limitMs = horizonEnd.getTime();
    try {
      var cursorEnd = new Date(_cursor.y, _cursor.m + 2, 0); cursorEnd.setHours(23,59,59,999);
      if (isFinite(cursorEnd.getTime())) limitMs = Math.max(limitMs, cursorEnd.getTime());
    } catch (_) {}
    var hardCap = today + 730 * 86400000;
    if (limitMs > hardCap) limitMs = hardCap;
    if (untilMs != null) limitMs = Math.min(limitMs, untilMs);
    var start0 = _startOfDayMs(baseEv.startMs);
    var end0 = _startOfDayMs(baseEv.endMs);
    var span = Math.max(1, Math.round((end0 - start0) / 86400000));
    var baseId = baseEv.baseId || baseEv.id;
    var out = [];
    for (var step = 0, produced = 0; step < 800; step++) {
      if (maxCount != null && produced >= maxCount) break;
      var s = step === 0 ? start0 : _addRecurrenceStepMs(start0, freq, step);
      if (s == null) break;
      if (s > limitMs) break;
      if (untilMs != null && s > untilMs) break;
      var occ = {};
      for (var k in baseEv) { if (Object.prototype.hasOwnProperty.call(baseEv, k)) occ[k] = baseEv[k]; }
      occ.startMs = s;
      occ.endMs = s + span * 86400000;
      occ.baseId = baseId;
      occ.seriesId = baseId;
      occ.occurrenceIndex = produced;
      occ.occurrenceKey = _dayKey(s);
      occ.id = baseId + '@occ@' + occ.occurrenceKey;
      out.push(occ);
      produced++;
    }
    return out.length ? out : null;
  }
  /**
   * One normalized EVENT per trip, through the shared event owner. A trip the
   * event owner cannot plan (no usable start date) is kept as UNDATED rather
   * than dropped: it has no day to paint on the grid, but it still surfaces in
   * the agenda under an "Undated" section and in search scope `undated`.
   *
   * `planned` marks a row the user still intends to TAKE (the future-trip store),
   * which is what decides whether the row's second control edits it or exports it.
   */
  function _planRecord(trip, planned, TC, out, seen, existingLogIds) {
    var plan = null;
    try { plan = TC.planEvent(trip); } catch (_) { plan = null; }
    var startMs = null;
    var endMs = null;
    var spanDays = 0;
    var allDay = false;
    var undated = false;
    if (plan) {
      startMs = Number(plan.startMs);
      endMs = Number(plan.endMs);
      if (!isFinite(startMs) || !isFinite(endMs)) { startMs = null; endMs = null; undated = true; }
      else { if (endMs < startMs) endMs = startMs; spanDays = Number(plan.spanDays) > 0 ? Number(plan.spanDays) : 0; allDay = !!plan.allDay; }
    } else {
      undated = true;
    }
    // Drop clearly bogus dated events (e.g. epoch/placeholder records) so a
    // bad draft or corrupt trip cannot render as a phantom "Thu, Jan 1" trip.
    if (!undated && (startMs === 0 || (isFinite(startMs) && new Date(startMs).getFullYear() < 2000))) {
      return;
    }
    var baseId = _tripId(trip, { startMs: startMs || 0 });
    var ev = {
      id: baseId,
      baseId: baseId,
      trip: trip,
      planned: !!planned,
      undated: undated,
      type: String(trip.type || 'trip').trim(),
      endDate: String(trip.endDate || '').trim(),
      color: String(trip.color || '').trim(),
      remind: String(trip.remind || '').trim(),
      status: String(trip.status || '').trim(),
      recurrence: trip.recurrence || null,
      name: String((TC.tripName ? TC.tripName(trip) : '') || trip.tripName || trip.title || trip.name || _t('panel.calendar.untitled', 'Untitled trip')),
      activity: String((TC.tripActivity ? TC.tripActivity(trip) : '') || trip.activity || ''),
      origin: String((TC.tripOrigin ? TC.tripOrigin(trip) : '') || trip.origin || trip.location || ''),
      destination: String((TC.tripDestination ? TC.tripDestination(trip) : '') || trip.destination || ''),
      startMs: startMs,
      endMs: endMs,
      spanDays: spanDays,
      allDay: allDay,
    };
    if (planned && !undated && ev.recurrence && ev.recurrence.freq) {
      var occs = _plannedOccurrences(trip, ev);
      if (occs && occs.length) {
        for (var oi = 0; oi < occs.length; oi++) {
          var oev = occs[oi];
          if (_plannedOccurrenceLinked(trip, oev.occurrenceKey, existingLogIds)) continue;
          if (seen[oev.id]) continue;
          seen[oev.id] = true;
          out.push(oev);
        }
        return;
      }
    }
    if (planned && _plannedResolvedLogged(trip, null, existingLogIds)) return;
    if (seen[ev.id]) return;
    seen[ev.id] = true;
    out.push(ev);
  }
  // ═══ Garmin Connect (read-only, server-owned key) ════════════════════════
  function _garminCacheRead() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return { activities: [], syncedAt: 0 };
      var raw = window.localStorage.getItem(GARMIN_CACHE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== 'object') return { activities: [], syncedAt: 0 };
      return {
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        syncedAt: Number(parsed.syncedAt) || 0,
        lastSummary: parsed.lastSummary && typeof parsed.lastSummary === 'object' ? parsed.lastSummary : null
      };
    } catch (_) { return { activities: [], syncedAt: 0, lastSummary: null }; }
  }
  function _garminCacheWrite(activities, meta) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var prev = _garminCacheRead();
      var payload = { activities: Array.isArray(activities) ? activities : [], syncedAt: Date.now() };
      if (meta && typeof meta === 'object') payload.lastSummary = meta;
      else if (prev && prev.lastSummary) payload.lastSummary = prev.lastSummary;
      window.localStorage.setItem(GARMIN_CACHE_KEY, JSON.stringify(payload));
    } catch (_) { /* quota/private */ }
  }
  function _garminActivityId(a) {
    if (!a || typeof a !== 'object') return '';
    var id = a.activityId != null ? a.activityId : (a.activityUUID != null ? a.activityUUID : (a.id != null ? a.id : ''));
    id = String(id == null ? '' : id).trim();
    return id;
  }
  function _garminActivityStartMs(a) {
    if (!a || typeof a !== 'object') return null;
    var candidates = [a.startTimeLocal, a.startTimeGMT, a.startTime, a.beginTimestamp, a.startTimestampGMT, a.startTimestampLocal];
    for (var i = 0; i < candidates.length; i++) {
      var v = candidates[i];
      if (v == null || v === '') continue;
      if (typeof v === 'number' && isFinite(v)) return v > 1e12 ? v : v * 1000;
      var n = Number(v);
      if (isFinite(n) && String(v).trim() === String(n)) return n > 1e12 ? n : n * 1000;
      var ms = Date.parse(String(v));
      if (isFinite(ms)) return ms;
    }
    return null;
  }
  function _garminActivityTypeLabel(a) {
    var t = a && a.activityType;
    if (!t) return '';
    if (typeof t === 'string') return t;
    return String(t.typeKey || t.typeName || t.name || '').replace(/_/g, ' ').trim();
  }
  function _garminToEvent(a) {
    var startMs = _garminActivityStartMs(a);
    if (startMs == null) return null;
    var idKey = _garminActivityId(a) || String(startMs);
    var id = 'garmin:' + idKey;
    var durSec = Number(a && (a.duration || a.movingDuration || a.elapsedDuration)) || 0;
    var endMs = durSec > 0 ? startMs + Math.round(durSec * 1000) : startMs;
    var startDay = new Date(startMs); startDay.setHours(0, 0, 0, 0);
    var endDay = new Date(endMs); endDay.setHours(0, 0, 0, 0);
    if (endDay.getTime() <= startDay.getTime()) endDay = new Date(startDay.getTime() + 86400000);
    var spanDays = Math.max(1, Math.round((endDay.getTime() - startDay.getTime()) / 86400000));
    var name = String((a && (a.activityName || a.name)) || '').trim() || _garminActivityTypeLabel(a) || _t('panel.calendar.garminActivity', 'Garmin activity');
    var activity = _garminActivityTypeLabel(a);
    var distM = Number(a && (a.distance || a.distanceInMeters));
    var origin = (isFinite(distM) && distM > 0) ? ((distM >= 1000 ? (distM / 1000).toFixed(1) + ' km' : Math.round(distM) + ' m')) : '';
    return {
      id: id, baseId: id, trip: a || {}, planned: false, garmin: true, undated: false,
      type: 'garmin', endDate: '', color: '', remind: '', status: 'completed', recurrence: null,
      name: name, activity: activity, origin: origin, destination: '',
      startMs: startDay.getTime(), endMs: endDay.getTime(), spanDays: spanDays, allDay: false,
    };
  }
  function _garminEvents() {
    if (!_isDevUser()) return [];
    var cache = _garminCacheRead();
    var list = Array.isArray(cache.activities) ? cache.activities : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var ev = _garminToEvent(list[i]);
      if (ev) out.push(ev);
    }
    return out;
  }
  function _garminKeyConfigured() {
    try {
      var st = (typeof window !== 'undefined' && window.__apiKeyStatus) || null;
      if (!st || !st.garmin) return null; // unknown
      return !!(st.garmin.configured || st.garmin.demo);
    } catch (_) { return null; }
  }
  function _garminCacheIsStale() {
    try {
      var cache = _garminCacheRead();
      if (!cache || !Array.isArray(cache.activities) || !cache.activities.length) return true;
      var age = Date.now() - (Number(cache.syncedAt) || 0);
      return !isFinite(age) || age >= GARMIN_SYNC_STALE_MS;
    } catch (_) { return true; }
  }
  function _reportGarminBgProgress(text, opts) {
    try {
      if (typeof window !== 'undefined' && window.DiscoveryPanel && typeof window.DiscoveryPanel.showBackgroundProgress === 'function') {
        window.DiscoveryPanel.showBackgroundProgress(text, opts || {});
      }
    } catch (_) {}
  }
  function _hideGarminBgProgress(delayMs) {
    try {
      if (typeof window !== 'undefined' && window.DiscoveryPanel && typeof window.DiscoveryPanel.hideBackgroundProgress === 'function') {
        window.DiscoveryPanel.hideBackgroundProgress(delayMs);
      }
    } catch (_) {}
  }
  function _garminMergeActivities(existing, incoming) {
    existing = Array.isArray(existing) ? existing : [];
    incoming = Array.isArray(incoming) ? incoming : [];
    var byId = Object.create(null);
    var order = [];
    function put(a, preferIncoming) {
      var id = _garminActivityId(a);
      var key = id || ('__anon__' + order.length + '_' + Math.random().toString(36).slice(2));
      if (id && Object.prototype.hasOwnProperty.call(byId, id)) {
        if (preferIncoming) byId[id] = a;
        return;
      }
      if (id) byId[id] = a; else byId[key] = a;
      order.push(id || key);
    }
    for (var i = 0; i < existing.length; i++) put(existing[i], false);
    var before = 0;
    for (var k in byId) if (Object.prototype.hasOwnProperty.call(byId, k)) before++;
    var added = 0;
    for (var j = 0; j < incoming.length; j++) {
      var idj = _garminActivityId(incoming[j]);
      if (idj && Object.prototype.hasOwnProperty.call(byId, idj)) {
        byId[idj] = incoming[j]; // refresh with latest payload
      } else {
        added++;
        put(incoming[j], true);
      }
    }
    var merged = [];
    for (var o = 0; o < order.length; o++) {
      var kk = order[o];
      if (Object.prototype.hasOwnProperty.call(byId, kk)) merged.push(byId[kk]);
    }
    // include any incoming with ids that collided via anonymous path (rare)
    for (var m = 0; m < incoming.length; m++) {
      var idm = _garminActivityId(incoming[m]);
      if (!idm) merged.push(incoming[m]);
    }
    // dedupe merged by id while preserving first occurrence order approximation
    var seen = Object.create(null), uniq = [];
    for (var u = 0; u < merged.length; u++) {
      var idu = _garminActivityId(merged[u]);
      if (idu) {
        if (seen[idu]) {
          // replace with latest seen occurrence
          for (var r = 0; r < uniq.length; r++) { if (_garminActivityId(uniq[r]) === idu) { uniq[r] = merged[u]; break; } }
          continue;
        }
        seen[idu] = true;
      }
      uniq.push(merged[u]);
    }
    uniq.sort(function (a, b) { return (_garminActivityStartMs(b) || 0) - (_garminActivityStartMs(a) || 0); });
    return { activities: uniq, added: added, total: uniq.length, previous: existing.length };
  }
  function _garminDateSpan(activities) {
    var min = null, max = null;
    var list = Array.isArray(activities) ? activities : [];
    for (var i = 0; i < list.length; i++) {
      var ms = _garminActivityStartMs(list[i]);
      if (ms == null) continue;
      if (min == null || ms < min) min = ms;
      if (max == null || ms > max) max = ms;
    }
    return { oldestMs: min, newestMs: max };
  }
  function _fmtGarminDate(ms) {
    if (ms == null || !isFinite(ms)) return '';
    try { return new Date(ms).toLocaleDateString(); } catch (_) { return ''; }
  }
  function _showGarminSyncSummary(result) {
    try {
      if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return;
      var r = result || {};
      var span = _garminDateSpan(r.activitiesSample || []);
      // Prefer span from full cache if available
      try { var cache = _garminCacheRead(); span = _garminDateSpan(cache.activities || []); } catch (_) {}
      var lines = [];
      lines.push('<div style="font-size:13px;line-height:1.55;color:var(--text-secondary,#94a3b8);">Garmin activities synced with your calendar and trip history.</div>');
      lines.push('<ul style="margin:10px 0 0 18px;padding:0;font-size:13px;line-height:1.6;color:var(--text-primary,#f8fafc);">');
      lines.push('<li><strong>' + _esc(String(r.fetched != null ? r.fetched : 0)) + '</strong> fetched this sync' + (r.pages ? ' (' + _esc(String(r.pages)) + ' page' + (r.pages === 1 ? '' : 's') + ')' : '') + '</li>');
      lines.push('<li><strong>' + _esc(String(r.added != null ? r.added : 0)) + '</strong> new · <strong>' + _esc(String(r.total != null ? r.total : 0)) + '</strong> total cached</li>');
      if (span.oldestMs != null || span.newestMs != null) {
        lines.push('<li>Date range: ' + _esc(_fmtGarminDate(span.oldestMs) || '?') + ' – ' + _esc(_fmtGarminDate(span.newestMs) || '?') + '</li>');
      }
      if (r.capped) lines.push('<li>Stopped at safety cap to avoid long/risky sync. Run Backfill again to continue if needed.</li>');
      if (r.partialError) lines.push('<li>Some pages could not be fetched; cached results were kept. ' + _esc(String(r.partialError)) + '</li>');
      lines.push('</ul>');
      lines.push('<div style="margin-top:10px;font-size:12px;color:var(--text-tertiary,#64748b);">Auto-sync checks for new activities about once per day when you open the app (and you can sync manually anytime).</div>');
      window.globalShowSharedModal({
        id: 'garmin-sync-summary',
        title: 'Garmin sync complete',
        bodyHtml: lines.join(''),
        size: 'sm',
        dismissible: true
      });
    } catch (_) { /* non-critical */ }
  }

  function _syncGarmin(slot, opts) {
    opts = opts || {};
    if (!_isDevUser()) return Promise.resolve({ ok: false, reason: 'dev-only' });
    if (_garminSyncing) return Promise.resolve({ ok: false, reason: 'busy' });
    var auto = !!opts.auto;
    var backfill = !!opts.backfill;
    var configured = _garminKeyConfigured();
    if (auto && configured === false) return Promise.resolve({ ok: false, reason: 'not-configured' });
    _garminSyncing = true;
    if (auto) _garminAutoSyncAttempt = Date.now();
    if (slot) _paint(slot);
    var showToast = function (msg, type) {
      try { if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') window.globalShowToast(msg, type || 'info'); } catch (_) {}
    };
    var reportProgress = !auto && !opts.silent;
    var pageLimit = backfill ? 100 : 50;
    var maxPages = backfill ? 20 : 1; // safety cap (~2000 activities) to avoid long/risky sync
    if (reportProgress) {
      _reportGarminBgProgress(_t('panel.calendar.garminSyncing', 'Syncing Garmin activities…'), {
        sub: backfill
          ? 'Backfilling Garmin activities (older history may take a moment)…'
          : _t('panel.calendar.garminSyncSub', 'Syncing Garmin activities with your calendar and trip history'),
        state: 'loading'
      });
    }
    if (!auto && !(opts && opts.silent)) {
      showToast(backfill ? 'Backfilling Garmin activities…' : _t('panel.calendar.garminSyncing', 'Syncing Garmin activities…'), 'info');
    }

    var fetchedAll = [];
    var pages = 0;
    var start = 0;
    var capped = false;
    var partialError = '';

    function fetchPage() {
      if (pages >= maxPages) { capped = backfill; return Promise.resolve(); }
      pages++;
      if (reportProgress) {
        _reportGarminBgProgress(_t('panel.calendar.garminSyncing', 'Syncing Garmin activities…'), {
          sub: (backfill ? ('Backfilling') : ('Syncing')) + ' Garmin activities… page ' + pages + (fetchedAll.length ? (' · ' + fetchedAll.length + ' fetched') : ''),
          state: 'loading'
        });
      }
      return fetch('/api/providers/garmin/activities?start=' + start + '&limit=' + pageLimit, { credentials: 'same-origin' })
        .then(function (res) {
          return res.json().then(function (data) { return { ok: res.ok, status: res.status, data: data || {} }; }).catch(function () { return { ok: res.ok, status: res.status, data: {} }; });
        })
        .then(function (r) {
          if (!r.ok) {
            var code = r.data && r.data.code;
            if (fetchedAll.length > 0) {
              partialError = (code === 'PROVIDER_AUTH_FAILED')
                ? 'Garmin key is expired, revoked, or invalid.'
                : 'A later page could not be fetched.';
              return;
            }
            var err = new Error(code || 'error');
            err._garminCode = code || 'error';
            throw err;
          }
          var activities = Array.isArray(r.data.activities) ? r.data.activities : [];
          for (var i = 0; i < activities.length; i++) fetchedAll.push(activities[i]);
          if (activities.length < pageLimit) return; // last page
          start += pageLimit;
          return fetchPage();
        });
    }

    return fetchPage().then(function () {
      _garminSyncing = false;
      if (!fetchedAll.length && partialError) {
        var msgErr = _t('panel.calendar.garminSyncFailed', 'Could not sync Garmin activities right now.');
        if (!auto) showToast(msgErr, 'warn');
        if (reportProgress) _reportGarminBgProgress(msgErr, { state: 'error' });
        if (reportProgress) _hideGarminBgProgress(2600);
        if (slot) _paint(slot);
        return { ok: false, code: 'error' };
      }
      var cache = _garminCacheRead();
      // Recent sync merges with existing cache so backfilled history is preserved.
      // Backfill also merges (id-deduped) so repeated runs are safe/idempotent.
      var merged = _garminMergeActivities(cache.activities || [], fetchedAll);
      var summary = {
        fetched: fetchedAll.length,
        added: merged.added,
        total: merged.total,
        pages: pages,
        backfill: !!backfill,
        capped: !!capped,
        partialError: partialError || '',
        syncedAt: Date.now()
      };
      _garminCacheWrite(merged.activities, summary);
      _reloadEvents();
      if (slot) _paint(slot);
      var doneMsg = _t('panel.calendar.garminSynced', 'Synced {n} Garmin activities.').replace('{n}', String(fetchedAll.length));
      if (backfill) doneMsg = 'Garmin backfill complete: ' + fetchedAll.length + ' fetched, ' + merged.added + ' new.';
      if (partialError) doneMsg += ' Some older pages could not be fetched.';
      showToast(doneMsg, partialError ? 'warn' : 'success');
      if (reportProgress) _reportGarminBgProgress(doneMsg, { state: partialError ? 'error' : 'success' });
      if (reportProgress) _hideGarminBgProgress(2400);
      if (!auto && !opts.silent && !opts.skipSummary && typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
        _showGarminSyncSummary({ fetched: fetchedAll.length, added: merged.added, total: merged.total, pages: pages, capped: !!capped, partialError: partialError || '' });
      }
      try {
        if (typeof window !== 'undefined' && window.globalAppEventBus && typeof window.globalAppEventBus.emit === 'function') {
          window.globalAppEventBus.emit('garmin:activities-synced', { count: merged.total, fetched: fetchedAll.length, added: merged.added, backfill: !!backfill, syncedAt: Date.now() });
        }
      } catch (_) {}
      return { ok: true, count: merged.total, fetched: fetchedAll.length, added: merged.added, pages: pages, backfill: !!backfill, capped: !!capped, partialError: partialError || '' };
    }).catch(function (err) {
      _garminSyncing = false;
      var code = err && err._garminCode;
      var msg = _t('panel.calendar.garminSyncFailed', 'Could not sync Garmin activities right now.');
      if (code === 'PROVIDER_KEY_MISSING') {
        msg = _t('panel.calendar.garminKeyMissing', 'Add a Garmin Personal API key in Preferences → API Keys to sync activities.');
      } else if (code === 'PROVIDER_AUTH_FAILED') {
        msg = _t('panel.calendar.garminAuthFailed', 'Garmin key is expired, revoked, or invalid. Update it in Preferences → API Keys.');
      }
      if (!auto || code === 'PROVIDER_AUTH_FAILED') showToast(msg, 'warn');
      if (reportProgress) _reportGarminBgProgress(msg, { state: 'error' });
      if (reportProgress) _hideGarminBgProgress(2600);
      if (slot) _paint(slot);
      return { ok: false, code: code || 'error' };
    });
  }

  // Expose Garmin sync for other surfaces (API keys/preferences, etc.).
  try {
    if (typeof window !== 'undefined') {
      window.globalSyncGarminActivities = function (opts) { return _syncGarmin(null, opts || {}); };
      window.globalGetGarminSyncState = function () {
        try {
          var cache = _garminCacheRead();
          return {
            syncing: !!_garminSyncing,
            syncedAt: Number(cache.syncedAt) || 0,
            count: Array.isArray(cache.activities) ? cache.activities.length : 0,
            lastSummary: cache.lastSummary || null
          };
        } catch (_) { return { syncing: !!_garminSyncing, syncedAt: 0, count: 0, lastSummary: null }; }
      };
      window.globalShowGarminSyncSummary = function () {
        try {
          var st = window.globalGetGarminSyncState ? window.globalGetGarminSyncState() : {};
          if (st && st.lastSummary) _showGarminSyncSummary(st.lastSummary);
          else if (typeof window.globalShowToast === 'function') window.globalShowToast(((typeof window !== 'undefined' && window.globalT && window.globalT('panel.garmin.noSyncSummary', 'No Garmin sync summary yet. Run Sync now or Backfill first.')) || 'No Garmin sync summary yet. Run Sync now or Backfill first.'), 'info');
        } catch (_) {}
      };
    }
  } catch (_) {}
  function _maybeAutoSyncGarmin(slot) {
    try {
      if (!_isDevUser()) return;
      if (_garminSyncing) return;
      var configured = _garminKeyConfigured();
      if (configured === false) return;
      if (!_garminCacheIsStale()) return;
      if (_garminAutoSyncAttempt && (Date.now() - _garminAutoSyncAttempt) < (5 * 60 * 1000)) return;
      _syncGarmin(slot, { auto: true, silent: true });
    } catch (_) { /* background sync is best-effort */ }
  }


  function _collectEvents() {
    var TC = (typeof window !== 'undefined' && window.TripCalendar) || null;
    if (!TC || typeof TC.planEvent !== 'function') return [];
    var out = [];
    var seen = {};
    // Two sources, ONE planner: the trips that happened (plus the live draft),
    // then the future trips the user wrote down. Planning both through
    // `TripCalendar.planEvent` is what keeps a planned trip's span on the grid
    // identical to the span in its .ics.
    var trips = _readTrips();
    var existingLogIds = {};
    try {
      for (var ti = 0; ti < trips.length; ti++) {
        var tr = trips[ti];
        if (!tr || typeof tr !== 'object') continue;
        var lid = String(tr.id || tr.tripId || tr._id || '').trim();
        if (lid) existingLogIds[lid] = true;
      }
    } catch (_) {}
    for (var i = 0; i < trips.length; i++) {
      var rowStart = out.length;
      _planRecord(trips[i], false, TC, out, seen, existingLogIds);
      // Register the identity each ROW carries — including the fallback
      // "name@day" id a history record without its own id gets. A planned
      // record's `linkedLogId` is written from the archive entry, and the row
      // id is what the calendar has to match it against; collecting only
      // `id`/`tripId`/`_id` left such a record's link unresolvable, so the
      // planned row survived beside the logged one (user report 2026-11-12).
      for (var ri = rowStart; ri < out.length; ri++) {
        if (!out[ri]) continue;
        if (out[ri].id) existingLogIds[String(out[ri].id)] = true;
        if (out[ri].baseId) existingLogIds[String(out[ri].baseId)] = true;
      }
    }
    var future = _plannedRecords();
    for (var f = 0; f < future.length; f++) _planRecord(future[f], true, TC, out, seen, existingLogIds);

    try {
      var garmin = _garminEvents();
      for (var gi = 0; gi < garmin.length; gi++) {
        var gev = garmin[gi];
        if (!gev || seen[gev.id]) continue;
        seen[gev.id] = true;
        out.push(gev);
      }
    } catch (_) { /* Garmin cache unavailable */ }

    // Dedupe linked planned/logged/active representations of the same trip.
    // A trip started from a planned event/occurrence carries sourcePlannedTripId
    // and (for recurring occurrences) sourceOccurrenceDate on the running/logged
    // record; the planned occurrence itself may also be present. Collapse all
    // linked representations into one, preferring the actively running/current
    // one, then logged, then planned.
    try {
      var todayD = _todayMs();
      function normName(s) {
        return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      }
      function evLinkKeys(ev) {
        var keys = [];
        if (!ev) return keys;
        var tr = ev.trip || {};
        var srcId = String(tr.sourcePlannedTripId || tr.plannedTripId || ev.sourcePlannedTripId || '').split('@occ@')[0].trim();
        var occDate = String(tr.sourceOccurrenceDate || tr.occurrenceKey || tr.occurrenceDate || ev.sourceOccurrenceDate || ev.occurrenceKey || ev.occurrenceDate || '').trim();
        if (!occDate && ev.id && String(ev.id).indexOf('@occ@') !== -1) {
          var parts = String(ev.id).split('@occ@');
          if (!srcId) srcId = String(parts[0] || '').trim();
          occDate = String(parts[1] || '').trim();
        }
        if (!occDate && ev.planned && ev.occurrenceKey) occDate = String(ev.occurrenceKey).trim();
        if (srcId && occDate) keys.push('occ:' + srcId + '@' + occDate);
        else if (srcId) keys.push('plan:' + srcId);
        if (ev.planned && ev.baseId && ev.occurrenceKey) keys.push('occ:' + String(ev.baseId).split('@occ@')[0] + '@' + String(ev.occurrenceKey));
        if (ev.planned && tr && tr.linkedLogId) keys.push('log:' + String(tr.linkedLogId));
        if (!ev.planned) {
          var lid = String(tr.id || tr.tripId || tr._id || ev.id || '').trim();
          if (lid) keys.push('log:' + lid);
        }
        return keys;
      }
      function evRank(ev) {
        var st = _classify(ev, todayD);
        var active = (st === 'current' || String(ev.status || '') === 'inProgress' || String(ev.status || '') === 'active') ? 1 : 0;
        var logged = (!ev.planned && st !== 'future' && st !== 'undated') ? 1 : 0;
        var score = active ? 300 : (logged ? 200 : 100);
        if (st === 'today') score += 10;
        if (st === 'future') score += 5;
        return score;
      }
      function mergeLinked(keep, other) {
        if (!keep || !other || keep === other) return;
        var kt = keep.trip || (keep.trip = {});
        var ot = other.trip || {};
        if (!kt.sourcePlannedTripId && (ot.sourcePlannedTripId || ot.plannedTripId)) kt.sourcePlannedTripId = String(ot.sourcePlannedTripId || ot.plannedTripId);
        if (!kt.sourceOccurrenceDate && (ot.sourceOccurrenceDate || ot.occurrenceKey || ot.occurrenceDate)) kt.sourceOccurrenceDate = String(ot.sourceOccurrenceDate || ot.occurrenceKey || ot.occurrenceDate);
        if (!keep.sourcePlannedTripId && (other.sourcePlannedTripId || kt.sourcePlannedTripId)) keep.sourcePlannedTripId = String(other.sourcePlannedTripId || kt.sourcePlannedTripId || '');
        if (!keep.sourceOccurrenceDate && (other.sourceOccurrenceDate || kt.sourceOccurrenceDate)) keep.sourceOccurrenceDate = String(other.sourceOccurrenceDate || kt.sourceOccurrenceDate || '');
        if (keep.planned && !other.planned && ot && (ot.id || ot.tripId || ot._id)) {
          if (!kt.linkedLogId) kt.linkedLogId = String(ot.id || ot.tripId || ot._id);
        }
        if (!keep.endDate && other.endDate) keep.endDate = other.endDate;
        if (!keep.color && other.color) keep.color = other.color;
      }
      var bestByKey = {};
      var keyListByIdx = [];
      for (var ei = 0; ei < out.length; ei++) {
        var ev = out[ei];
        var keys = evLinkKeys(ev);
        keyListByIdx[ei] = keys;
        for (var ki = 0; ki < keys.length; ki++) {
          var key = keys[ki];
          var prev = bestByKey[key];
          if (!prev) { bestByKey[key] = { idx: ei, ev: ev, rank: evRank(ev) }; continue; }
          var r = evRank(ev);
          if (r > prev.rank) { mergeLinked(ev, prev.ev); bestByKey[key] = { idx: ei, ev: ev, rank: r }; }
          else { mergeLinked(prev.ev, ev); }
        }
      }
      var filtered = [];
      for (var fi = 0; fi < out.length; fi++) {
        var keys = keyListByIdx[fi] || [];
        if (!keys.length) { filtered.push(out[fi]); continue; }
        var keep = true;
        for (var kj = 0; kj < keys.length; kj++) {
          var best = bestByKey[keys[kj]];
          if (best && best.idx !== fi) { keep = false; break; }
        }
        if (keep) filtered.push(out[fi]);
      }
      out = filtered;

      // Heuristic fallback: collapse a non-planned (logged/active) trip with a
      // planned occurrence on the same day and same name when explicit linkage
      // fields are missing. Never merge planned-only items with each other.
      try {
        var dropIdx = {};
        function dn(ev) {
          try {
            if (!ev || ev.startMs == null || !isFinite(ev.startMs)) return '';
            return _dayKey(_startOfDayMs(ev.startMs)) + '|' + normName(ev.name);
          } catch (_) { return ''; }
        }
        for (var ai = 0; ai < out.length; ai++) {
          var a = out[ai];
          if (!a || a.planned) continue;
          var ka = dn(a);
          if (!ka) continue;
          for (var bi = 0; bi < out.length; bi++) {
            if (ai === bi || dropIdx[ai] || dropIdx[bi]) continue;
            var b = out[bi];
            if (!b || !b.planned) continue;
            if (dn(b) !== ka) continue;
            var ra = evRank(a), rb = evRank(b);
            if (rb > ra) {
              dropIdx[ai] = true;
              mergeLinked(b, a);
            } else {
              // Prefer the better/active representation; ties prefer non-planned over planned occurrence.
              dropIdx[bi] = true;
              mergeLinked(a, b);
            }
          }
        }
        if (Object.keys(dropIdx).length) {
          var filtered2 = [];
          for (var di = 0; di < out.length; di++) if (!dropIdx[di]) filtered2.push(out[di]);
          out = filtered2;
        }
      } catch (_) {}
    } catch (_) {}

    function _hasSpecificTime(ev) {
      if (!ev || ev.undated || ev.allDay) return false;
      var t = (typeof ev.startMs === 'number' && isFinite(ev.startMs)) ? ev.startMs : null;
      if (t == null) return false;
      var d = new Date(t);
      return !(d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0);
    }
    out.sort(function (a, b) {
      // Undated trips (null startMs) sort after dated trips.
      if (a.startMs == null && b.startMs == null) return 0;
      if (a.startMs == null) return 1;
      if (b.startMs == null) return -1;
      var da = new Date(a.startMs), db = new Date(b.startMs);
      var ka = da.getFullYear() + '-' + da.getMonth() + '-' + da.getDate();
      var kb = db.getFullYear() + '-' + db.getMonth() + '-' + db.getDate();
      if (ka === kb) {
        var ta = _hasSpecificTime(a) ? 0 : 1;
        var tb = _hasSpecificTime(b) ? 0 : 1;
        if (ta !== tb) return ta - tb;
      }
      return a.startMs - b.startMs || String(a.name).localeCompare(String(b.name));
    });
    return out;
  }
  /**
   * Re-collect `_events` and mark it loaded. EVERY path that changes what the
   * events are goes through here, so `readEvents()` (the widget's read seam) can
   * hand out this one array instead of re-reading storage per call — the widget
   * and the panel's own grid then cannot disagree, which is the whole point of
   * the seam.
   */
  function _reloadEvents() {
    _events = _collectEvents();
    _eventsLoaded = true;
    _eventsSig = _eventsSignature();
    // Bridge stored remind intent -> durable NotificationCenter schedules.
    // Silent sync: no feed confirmation spam on reload.
    _syncCalendarReminders(_events, { confirmInFeed: false });
    return _events;
  }
  /**
   * A cheap signature of everything `_collectEvents()` reads: the raw trip keys,
   * the planned-trip store, and the live draft's identity fields.
   *
   * `readEvents()` uses it to answer "has anything that changes the events
   * happened?" without doing a full collect — which is what lets the reader keep
   * ONE array identity between calls while still picking up a trip written to
   * storage elsewhere. Both halves are asserted: identical reference when nothing
   * changed, refreshed contents when something did.
   */
  function _eventsSignature() {
    var parts = [];
    try {
      var ls = (typeof window !== 'undefined' && window.localStorage) || null;
      if (ls) for (var i = 0; i < TRIP_KEYS.length; i++) parts.push(String(ls.getItem(TRIP_KEYS[i])));
    } catch (_) { parts.push(''); }
    try {
      var PT = _planned();
      parts.push(PT && typeof PT.list === 'function' ? JSON.stringify(PT.list()) : '');
    } catch (_) { parts.push(''); }
    try {
      var draft = null;
      if (typeof window.atReadTripDraft === 'function') draft = window.atReadTripDraft();
      else if (typeof window.globalGetDesignerDraft === 'function') draft = window.globalGetDesignerDraft();
      parts.push(draft && typeof draft === 'object'
        ? [draft.id || draft.tripId || '', draft.startDate, draft.durationDays,
           draft.tripName || draft.title || draft.name || ''].join('|')
        : '');
    } catch (_) { parts.push(''); }
    try { parts.push(String((typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem(GARMIN_CACHE_KEY)) || '')); } catch (_) { parts.push(''); }
    return parts.join('\u0000');
  }
  function _searchHit(ev) {
    if (!_search) return true;
    var hay = (ev.name + ' ' + ev.activity + ' ' + ev.origin + ' ' + ev.destination).toLowerCase();
    return hay.indexOf(_search) !== -1;
  }
  /** In-cursor-month check: the trip's start day falls inside the month shown
   *  by the cursor. Undated trips never match a month scope. */
  function _inCursorMonth(ev) {
    if (ev.undated || ev.startMs == null) return false;
    var d = new Date(ev.startMs);
    return d.getFullYear() === _cursor.y && d.getMonth() === _cursor.m;
  }
  /** Any day the trip covers falls inside the cursor month (so a multi-day trip
   *  that started earlier but still spans into this month is included). */
  function _touchesCursorMonth(ev) {
    if (ev.undated || ev.startMs == null || ev.endMs == null) return false;
    var monthStart = new Date(_cursor.y, _cursor.m, 1).getTime();
    var monthEnd = new Date(_cursor.y, _cursor.m + 1, 0); monthEnd.setHours(23, 59, 59, 999);
    return _lastDayMs(ev) >= monthStart && _startOfDayMs(ev.startMs) <= monthEnd.getTime();
  }
  function _visibleEvents() {
    var today = _todayMs();
    var out = [];
    for (var i = 0; i < _events.length; i++) {
      var ev = _events[i];
      // Status filter: 'past' includes missed/completed/cancelled planned states.
      // 'current' includes actively running trips and events scheduled today.
      // Multi-select: show events matching ANY selected status bucket.
      var st = _classify(ev, today);
      if (!_statusIsAll()) {
        var ok = false;
        if (_statusHas('past') && (st === 'past' || st === 'missed' || st === 'completed' || st === 'cancelled')) ok = true;
        if (_statusHas('current') && (st === 'current' || st === 'today')) ok = true;
        if (_statusHas('future') && st === 'future') ok = true;
        if (!ok) continue;
      }
      if (_sourceFilter === 'garmin' && (!_isDevUser() || !ev.garmin)) continue;
      if (_sourceFilter === 'trips' && ev.garmin) continue;
      // Date-scope chips removed; show all dates.
      if (!_searchHit(ev)) continue;
      out.push(ev);
    }
    return out;
  }
  /** The events covering one day. A multi-day trip paints on every day it
   *  covers — that is the difference between a calendar and a list. Undated
   *  trips have no day to paint on. */
  function _eventsOnDay(dayMs, list) {
    var out = [];
    var dayKey = _dayKey(dayMs);
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      if (ev.undated || ev.startMs == null) continue;
      var start = new Date(ev.startMs); start.setHours(0, 0, 0, 0);
      var end = ev.endMs == null ? new Date(ev.startMs) : new Date(ev.endMs);
      end.setHours(0, 0, 0, 0);
      // `endMs` is EXCLUSIVE (last covered day + 1). But some sources can
      // produce a degenerate/non-exclusive end (same day as start or before it),
      // which would hide a 1-day trip from the grid while agenda still lists it.
      // Ensure at least 1 day of coverage.
      if (end.getTime() <= start.getTime()) {
        end = new Date(start.getTime());
        end.setDate(end.getDate() + 1);
      }
      // Primary range check (local-midnight timestamps).
      if (dayMs >= start.getTime() && dayMs < end.getTime()) { out.push(ev); continue; }
      var matched = false;
      // Fallback: compare local day keys to be resilient to DST/timestamp edge cases.
      try {
        var startKey = _dayKey(start.getTime());
        var lastMs = _lastDayMs(ev);
        if (!isFinite(lastMs)) lastMs = start.getTime();
        var lastKey = _dayKey(lastMs);
        if (startKey && lastKey && dayKey >= startKey && dayKey <= lastKey) matched = true;
      } catch (_) {}
      // Final fallback: always show an event on its own start day when dated,
      // so bad endMs/span data cannot hide a trip from its start date in grid.
      if (!matched) {
        try {
          var evStartKey = _dayKey(_startOfDayMs(ev.startMs));
          if (evStartKey && evStartKey === dayKey) matched = true;
        } catch (_) {}
      }
      if (matched) out.push(ev);
    }
    return out;
  }
  function _counts() {
    var today = _todayMs();
    var c = { all: 0, past: 0, current: 0, today: 0, future: 0, undated: 0, thisMonth: 0, garmin: 0 };
    var seenSeries = {};
    function seriesId(ev) {
      return (ev && ev.planned && ev.recurrence && ev.recurrence.freq && (ev.seriesId || ev.baseId))
        ? String(ev.seriesId || ev.baseId) : '';
    }
    function rank(st) {
      if (st === 'current') return 0;
      if (st === 'today') return 1;
      if (st === 'future') return 2;
      if (st === 'undated') return 3;
      return 4; // past/missed/completed/cancelled
    }
    for (var i = 0; i < _events.length; i++) {
      var ev = _events[i];
      var sid = seriesId(ev);
      if (sid) {
        if (seenSeries[sid]) continue;
        seenSeries[sid] = true;
        // Count the recurring series once using its best/next representative.
        var best = ev, bestSt = _classify(ev, today);
        for (var j = i + 1; j < _events.length; j++) {
          var cand = _events[j];
          if (seriesId(cand) !== sid) continue;
          var cst = _classify(cand, today);
          var br = rank(bestSt), cr = rank(cst);
          if (cr < br) { best = cand; bestSt = cst; }
          else if (cr === br && cand.startMs != null && best.startMs != null && cand.startMs !== best.startMs) {
            if (cr === 2 || cr === 4) { if (cand.startMs > best.startMs) { best = cand; bestSt = cst; } }
            else { if (cand.startMs < best.startMs) { best = cand; bestSt = cst; } }
          }
        }
        ev = best;
      }
      c.all++;
      if (ev && ev.garmin) c.garmin++;
      var st = _classify(ev, today);
      if (st === 'missed' || st === 'completed' || st === 'cancelled') c.past++;
      else if (st === 'past' || st === 'current' || st === 'today' || st === 'future' || st === 'undated') c[st]++;
      if (_inCursorMonth(ev)) c.thisMonth++;
    }
    return c;
  }
  function _isOffline() {
    try { return typeof navigator !== 'undefined' && navigator && navigator.onLine === false; } catch (_) { return false; }
  }

  function _isDevUser() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsUserDeveloper === 'function' && window.globalIsUserDeveloper()) return true;
      if (typeof window !== 'undefined' && window.__userIdentity && window.__userIdentity.isDeveloper) return true;
    } catch (_) {}
    return false;
  }

  // ═══ Rendering ══════════════════════════════════════════════════════════
  var STATUS_SVG = {
    all: function () { try { return (window.UL_ICONS && window.UL_ICONS.svgLayers) || (window.UL_ICONS && window.UL_ICONS.svgCalendar) || ''; } catch (_) { return ''; } },
    past: function () { try { return (window.UL_ICONS && window.UL_ICONS.svgFlag) || ''; } catch (_) { return ''; } },
    current: function () { try { return (window.UL_ICONS && window.UL_ICONS.svgRocket) || ''; } catch (_) { return ''; } },
    future: function () {
      try { if (window.UL_ICONS && window.UL_ICONS.svgCompass) return window.UL_ICONS.svgCompass; } catch (_) {}
      return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg>';
    }
  };
  function _statusIco(status) {
    var svg = STATUS_SVG[status] ? STATUS_SVG[status]() : '';
    return svg ? '<span class="ul-ico" aria-hidden="true">' + svg + '</span>' : '';
  }
  function _statusChip(status, count) {
    var on = (status === 'all') ? _statusIsAll() : _statusHas(status);
    return '<button type="button" class="cp-chip cp-chip--' + status + (on ? ' is-on' : '') + '" data-cp-status="' + status + '"'
      + ' aria-pressed="' + (on ? 'true' : 'false') + '">'
      + _statusIco(status) + _esc(_statusLabel(status)) + '<span class="cp-chip-n">' + count + '</span></button>';
  }
  function _menuHtml() {
    return '<div class="cp-menu-wrap">'
      + '<button type="button" class="cp-icon-btn" data-cp-menu aria-haspopup="true" aria-expanded="' + (_menuOpen ? 'true' : 'false') + '"'
      + ' title="' + _escAttr(_t('panel.calendar.more', 'More options')) + '" aria-label="' + _escAttr(_t('panel.calendar.more', 'More options')) + '">&#8943;</button>'
      + (_menuOpen
        ? '<div class="cp-menu" role="menu">'
          + (_isDevUser() ? '<button type="button" role="menuitem" data-cp-sync-garmin>' + _ico('svgActivity') + _esc(_t('panel.calendar.syncGarmin', 'Sync Garmin')) + '</button>' : '')
          + '<button type="button" role="menuitem" data-cp-export"><span class="ul-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="M7 10l5 5 5-5"></path><path d="M12 15V3"></path></svg></span>' + _esc(_t('panel.calendar.exportUpcoming', 'Export upcoming trips as .ics')) + '</button>'
          + '<button type="button" role="menuitem" data-cp-print">' + _ico('svgPrint') + _esc(_t('panel.calendar.printView', 'Print calendar')) + '</button>'
          + '<button type="button" role="menuitem" data-cp-toggle"><span class="ul-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect></svg></span>' + _esc(_t('panel.calendar.toggleView', 'Toggle view (Month/Week/Agenda)')) + '</button>'
          + '</div>'
        : '')
      + '</div>';
  }
  /** The panel's icon, through the ONE seam every other panel uses
   *  (`window.__renderPanelIcon`, src/widgets/widget-catalogue.mjs): it returns
   *  the brand SVG `<img>` when the id has a match, else the emoji fallback.
   *  📅 is deliberately NOT the fallback — it prints a "17" day number in
   *  Apple's emoji font, which is the wrong fact for this panel. */
  function _panelIcon() {
    try {
      if (typeof window !== 'undefined' && typeof window.__renderPanelIcon === 'function') {
        return window.__renderPanelIcon('calendar', _ico('calendar') || '🗓️');
      }
    } catch (_) { /* no catalogue — the emoji still draws */ }
    return _ico('calendar') || '🗓️';
  }

  /** A canonical glyph from the shared icon map (`src/utils/UiKit.html`) through
   *  `window.globalIconSpan` — the ONE owner of these pictographs. The panel
   *  never hand-inlines a glyph the map already carries (that is the icon-drift
   *  audit's whole point), and the span it builds is `aria-hidden`, so every
   *  label keeps the accessible name it already had. No map → '' (never a box). */
  function _ico(name) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIconSpan === 'function') return window.globalIconSpan(name);
    } catch (_) { /* no icon map — the label alone still reads */ }
    return '';
  }
  // STATUS_ICON removed: status chips render stroke SVGs via _statusIco.
  /** A trip's color key maps to a CSS class. The palette is fixed (the store
   *  publishes it as `window.PlannedTrips.palette`) — colour is never the only
   *  meaning. This map is the panel's own mirror of those keys, and the
   *  form's fallback list when the bridge does not carry the palette yet. */
  var COLOR_CLASS = {
    accent: 'cp-color--accent',
    success: 'cp-color--success',
    warning: 'cp-color--warning',
    critical: 'cp-color--critical',
    indigo: 'cp-color--indigo',
    purple: 'cp-color--purple',
  };
  function _colorClass(ev) {
    var key = _effectiveColor(ev);
    return key && COLOR_CLASS[key] ? COLOR_CLASS[key] : '';
  }
  /** The palette the colour select offers, read from the STORE at call time.
   *
   *  The list is the store's vocabulary — it validates a record's `color`
   *  against the same keys — and it has to cross the `window.PlannedTrips`
   *  bridge because this panel is an inlined classic include that cannot
   *  `import` it. A bare `COLOR_PALETTE` looked like it worked: the sandbox
   *  evaluates panel and store in ONE scope, so the identifier resolved in
   *  every unit test while the browser threw `ReferenceError` inside the
   *  form's mount, which surfaced as "Future trips are unavailable" with no
   *  reason anywhere. The class map's own keys answer when the bridge is
   *  older than this build — the select still renders instead of taking the
   *  whole form down with it. */
  function _paletteKeys() {
    try {
      var p = _planned() && _planned().palette;
      if (Array.isArray(p) && p.length) return p;
    } catch (_) { /* no store bridge — the panel's own mirror answers below */ }
    return Object.keys(COLOR_CLASS);
  }
  /** The color swatch options for the future-trip form — one `<option>` per
   *  palette key, none selected by default (the trip keeps its state color). */
  function _colorOptionsHtml(selected) {
    var out = '';
    var palette = _paletteKeys();
    for (var k = 0; k < palette.length; k++) {
      var key = palette[k];
      out += '<option value="' + _escAttr(key) + '"' + (selected === key ? ' selected' : '') + '>'
        + _esc(_colorLabel(key)) + '</option>';
    }
    return out;
  }
  function _colorLabel(key) {
    if (key === 'accent') return _t('panel.calendar.colorAccent', 'Cyan');
    if (key === 'success') return _t('panel.calendar.colorSuccess', 'Green');
    if (key === 'warning') return _t('panel.calendar.colorWarning', 'Amber');
    if (key === 'critical') return _t('panel.calendar.colorCritical', 'Red');
    if (key === 'indigo') return _t('panel.calendar.colorIndigo', 'Indigo');
    if (key === 'purple') return _t('panel.calendar.colorPurple', 'Purple');
    return key;
  }
  /** The glyph for a trip's activity, read from the shared activity metadata
   *  (`window.GearKit.actMeta`, the same map the optimizer's chips use) so the
   *  calendar cannot invent a second activity vocabulary. Named `actMeta`, never
   *  a raw literal: an unmapped activity draws nothing rather than a wrong box. */
  function _isRaceEvent(ev) {
    return !!(ev && String(ev.type || '').toLowerCase() === 'race');
  }
  function _raceOverlayHtml() {
    return '<span class="cp-race-overlay" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg></span>';
  }
  function _actIco(activity, ev) {
    if (!activity) return '';
    try {
      var GK = (typeof window !== 'undefined' && window.GearKit) || null;
      var meta = GK && typeof GK.actMeta === 'function' ? GK.actMeta(activity) : null;
      if (meta && meta.icon) return '<span class="cp-act-ico" aria-hidden="true">' + meta.icon + (_isRaceEvent(ev) ? _raceOverlayHtml() : '') + '</span>';
    } catch (_) { /* no activity map — the row's words still say it */ }
    return '';
  }
  function _heroHtml() {
    var c = _counts();
    return '<div class="cp-hero">'
      + '<div class="cp-hero-main">'
      + '<span class="cp-hero-ico" aria-hidden="true">' + _panelIcon() + '</span>'
      + '<div class="cp-hero-txt">'
      + '<div class="cp-hero-title">' + _esc(_t('panel.calendar.title', 'Calendar')) + '</div>'
      + '<div class="cp-hero-sub">' + _esc(_t('panel.calendar.desc', 'Past, current, and future trips')) + '</div>'
      + '</div>'
      + '<div class="cp-hero-acts">'
      + _futureBtnHtml('')
      + _menuHtml()
      + '</div>'
      + '</div>'
      + '<div class="cp-hero-bar">'
      + '<div class="cp-chips">'
      // Two independent axes, each its own labelled group: without the group
      // label a screen reader reads five chips with no idea which filter a
      // value belongs to, and the (formerly duplicated) "All" was ambiguous.
      + '<div class="cp-chip-group" role="group" aria-label="' + _escAttr(_t('panel.calendar.filterStatus', 'Filter by trip status')) + '">'
      + _statusChip('all', c.all) + _statusChip('past', c.past) + _statusChip('current', c.current + c.today) + _statusChip('future', c.future)
      + '</div>'
      + (_isDevUser() ? ('<div class="cp-chip-group" role="group" aria-label="' + _esc(_t('panel.calendar.filterBySource', 'Filter by source')) + '">'
      + '<button type="button" class="cp-chip cp-chip--garmin' + (_sourceFilter === 'garmin' ? ' is-on' : '') + '" data-cp-source="garmin" title="Show Garmin Connect activities" data-i18n-title="panel.calendar.showGarmin">' + _esc(_t('panel.calendar.garmin', 'Garmin')) + '<span class="cp-chip-n">' + (c.garmin || 0) + '</span></button>'
      + '</div>') : '')
      + '</div>'
      + '<div class="cp-hero-tools">'
      + '<input type="search" class="cp-search" data-cp-search value="' + _escAttr(_search) + '"'
      + ' placeholder="' + _escAttr(_t('panel.calendar.searchPlaceholder', 'Search trips...')) + '"'
      + ' aria-label="' + _escAttr(_t('panel.calendar.searchPlaceholder', 'Search trips...')) + '" />'
      + '<button type="button" class="cp-icon-btn" data-cp-toggle title="' + _escAttr(_t('panel.calendar.toggleView', 'Toggle view (Month/Week/Agenda)')) + '" aria-label="' + _escAttr(_t('panel.calendar.toggleView', 'Toggle view (Month/Week/Agenda)')) + '">'
      + (_view === 'month' ? '&#128203;' : '&#128467;&#65039;') + '</button>'
      + '</div>'
      + '</div>'
      + (_isOffline() ? '<div class="cp-offline" role="status">' + _esc(_t('panel.calendar.offline', 'Offline — showing trips saved on this device.')) + '</div>' : '')
      + '</div>';
  }
  /** A month's own name, or the short form: locale-driven like `_monthLabel`,
   *  never a hardcoded English list (§5.5). `new Date(y, m, 1)` keeps it off
   *  the ICU short/narrow month tables' timezone edges. */
  function _monthName(m, style) {
    try { return new Date(2000, m, 1).toLocaleDateString(undefined, { month: style || 'long' }); }
    catch (_) { return String(m + 1); }
  }
  /** The month/year picker. Reaching a month 18 clicks away (or a year that is
   *  not adjacent) used to mean stepping one month at a time, and the label was
   *  a dead `<span>` — so the sheet could not answer "where does this trip
   *  sit?" without a long walk. The label is now the button that opens this,
   *  kept in the full pane like the rest of the grid. */
  function _pickerHtml() {
    if (!_pickerOpen) return '';
    var months = '';
    for (var m = 0; m < 12; m++) {
      var on = (m === _cursor.m && _pickerYear === _cursor.y);
      // Composed first, escaped ONCE (the same shape the day button uses): an
      // attribute value is a plain string, so the whole name passes through one
      // `_escAttr` boundary rather than being concatenated inside it.
      var mLabel = _monthName(m) + ' ' + _pickerYear;
      months += '<button type="button" class="cp-pick-m' + (on ? ' is-on' : '') + '" data-cp-pick-month="' + m + '"'
        + ' aria-label="' + _escAttr(mLabel) + '"'
        + (on ? ' aria-current="true"' : '') + '>' + _esc(_monthName(m, 'short')) + '</button>';
    }
    // The year steps live HERE now (the nav row kept only the month arrows), so
    // these two carry the same `title` the nav's arrows do: a pointer user must
    // be able to read which unit each control steps without opening anything.
    var prevY = _t('panel.calendar.prevYear', 'Previous year');
    var nextY = _t('panel.calendar.nextYear', 'Next year');
    var todayLbl = _t('panel.calendar.todayBtn', 'Today');
    return '<div class="cp-picker" data-cp-picker-box role="dialog" aria-label="' + _escAttr(_t('panel.calendar.monthPicker', 'Choose a month')) + '">'
      + '<div class="cp-picker-year">'
      + '<button type="button" class="cp-icon-btn" data-cp-pick-year="-1" aria-label="' + _escAttr(prevY) + '" title="' + _escAttr(prevY) + '">&laquo;</button>'
      + '<span class="cp-picker-year-lbl" aria-live="polite">' + _pickerYear + '</span>'
      + '<button type="button" class="cp-icon-btn" data-cp-pick-year="1" aria-label="' + _escAttr(nextY) + '" title="' + _escAttr(nextY) + '">&raquo;</button>'
      + '</div>'
      + '<div class="cp-picker-grid">' + months + '</div>'
      + '<button type="button" class="cp-picker-today" data-cp-pick-today title="' + _escAttr(todayLbl) + '">' + _ico('sun') + _esc(todayLbl) + '</button>'
      + '</div>';
  }
  /** The stepper + the label button + Today: THREE step targets, not five.
   *  The year jumps live inside the picker the label opens (`data-cp-pick-year`
   *  steps a whole year there), so a distant month stays two presses away while
   *  the nav row keeps room for 44px thumb targets on a 320px phone — with the
   *  old `&laquo;`/`&lsaquo;` pair the row could not fit them, and the two
   *  guillemets were also the pair users mis-hit (both read as "previous").
   *  The arrows carry a `title` as well as an `aria-label`: on a pointer device
   *  the glyph alone does not say which unit it steps. */
  function _monthNavHtml() {
    var todayLbl = _t('panel.calendar.todayBtn', 'Today');
    var prevLbl = _view === 'week' ? _t('panel.calendar.prevWeek', 'Previous week') : _t('panel.calendar.prevMonth', 'Previous month');
    var nextLbl = _view === 'week' ? _t('panel.calendar.nextWeek', 'Next week') : _t('panel.calendar.nextMonth', 'Next month');
    // The arrows step whatever the view steps, so their names follow the view:
    // "Previous month" on a control that moves a week is the same lie as a label
    // that does not say which unit it moves.
    var navGroup = _view === 'week' ? _t('panel.calendar.navGroupWeek', 'Week navigation') : _t('panel.calendar.navGroup', 'Month navigation');
    // The week view KEEPS the month picker rather than inventing a second one:
    // picking a month lands on the week containing its first day.
    var label = _view === 'week' ? _weekLabel() : _monthLabel(_cursor.y, _cursor.m);
    var chooseLbl = _view === 'week' ? _t('panel.calendar.chooseWeek', 'Choose a week') : _t('panel.calendar.chooseMonth', 'Choose month and year');
    // Composed FIRST, then escaped once: concatenating inside `_escAttr` hides
    // the value from `audit:attr-escaping`'s one-helper check (§3.6).
    var navLabel = chooseLbl + ': ' + label;
    return '<div class="cp-nav">'
      + '<div class="cp-nav-step" role="group" aria-label="' + _escAttr(navGroup) + '">'
      + '<button type="button" class="cp-icon-btn" data-cp-prev aria-label="' + _escAttr(prevLbl) + '" title="' + _escAttr(prevLbl) + '">&lsaquo;</button>'
      + '<button type="button" class="cp-nav-lbl" data-cp-picker aria-haspopup="dialog" aria-expanded="' + (_pickerOpen ? 'true' : 'false') + '"'
      + ' aria-label="' + _escAttr(navLabel) + '"'
      + ' title="' + _escAttr(chooseLbl) + '">'
      + _esc(label)
      + '<span class="cp-nav-caret" aria-hidden="true">&#9662;</span></button>'
      + '<button type="button" class="cp-icon-btn" data-cp-next aria-label="' + _escAttr(nextLbl) + '" title="' + _escAttr(nextLbl) + '">&rsaquo;</button>'
      + '</div>'
      // TODAY IS NOT PART OF THE STEPPER. The step group is prev / label / next
      // (the label opens the month-year picker, which owns the year steps), and
      // its role="group" + aria-label describe exactly those three controls.
      // It sat INSIDE the group, which made it a fourth step target for a
      // screen reader — and on a coarse pointer, where every control grows to
      // the 44px floor, the extra body pushed the row past a 375px sheet and it
      // wrapped to two rows (measured: 2 rows where the layout allows 1).
      + '<span class="cp-nav-sep" aria-hidden="true"></span>'
      + '<button type="button" class="cp-nav-today" data-cp-today title="' + _escAttr(todayLbl) + '">' + _ico('sun') + _esc(todayLbl) + '</button>'
      + _pickerHtml()
      + '</div>';
  }
  function _pillHtml(ev) {
    var st = _classify(ev, _todayMs());
    var isActive = (st === 'current') || _isActiveTripEvent(ev);
    var stClass = (st === 'completed' || st === 'cancelled') ? 'past' : (isActive ? 'current' : st);
    var isLogged = !ev.planned;
    var isRepeat = !!(ev.recurrence && ev.recurrence.freq);
    var marks = '';
    var playSvg = ''; try { playSvg = (window.UL_ICONS && window.UL_ICONS.svgPlay) || ''; } catch (_) {}
    var checkSvg = ''; try { checkSvg = (window.UL_ICONS && window.UL_ICONS.svgCheck) || ''; } catch (_) {}
    var repeatSvg = ''; try { repeatSvg = (window.UL_ICONS && window.UL_ICONS.svgRepeat) || ''; } catch (_) {}
    if (isActive) marks += '<span class="cp-pill-mark cp-pill-mark--active" aria-hidden="true">' + (playSvg || '▶') + '</span>';
    else if (isLogged) marks += '<span class="cp-pill-mark cp-pill-mark--logged" aria-hidden="true">' + (checkSvg || '✓') + '</span>';
    if (isRepeat) marks += '<span class="cp-pill-mark cp-pill-mark--repeat" aria-hidden="true">' + (repeatSvg || '↻') + '</span>';
    var label = (isActive ? (_t('panel.calendar.activeTrip', _t('panel.calendar.current', 'Active')) + ': ') : (isLogged ? (_t('panel.calendar.logged', 'Logged') + ': ') : ''))
      + ev.name + (ev.activity ? ' · ' + ev.activity : '') + (isRepeat ? ' · ' + (_repeatLabel(ev) || _t('panel.calendar.repeat', 'Repeats')) : '');
    return '<button type="button" class="cp-pill cp-st--' + stClass + ' ' + _colorClass(ev) + (isLogged ? ' cp-pill--logged' : '') + (isRepeat ? ' cp-pill--repeat' : '') + (isActive ? ' cp-pill--active' : '') + '" data-cp-trip="' + _escAttr(ev.id) + '"'
      + ' title="' + _escAttr(label) + '" aria-label="' + _escAttr(label) + '">'
      + '<span class="cp-pill-dot" aria-hidden="true"></span>' + marks + '<span class="cp-pill-nm">' + _esc(ev.name) + '</span></button>';
  }
  /** The 7 cells of the week that CONTAINS `ms`, Monday-first — the same
   *  Monday-first rule `_monthCells` uses, so a week view and a month row are
   *  the same seven columns and a trip that crosses the boundary lines up in
   *  both. */
  function _weekCells(ms) {
    var d = new Date(ms);
    var startDow = (d.getDay() + 6) % 7;   // Monday = 0
    var start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - startDow);
    var out = [];
    for (var i = 0; i < 7; i++) {
      var c = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      out.push({
        key: _dayKey(c.getTime()),
        ms: new Date(c.getFullYear(), c.getMonth(), c.getDate()).getTime(),
        inMonth: true,
      });
    }
    return out;
  }
  /** Monday of the week containing `ms` — the WEEK CURSOR. The month cursor is
   *  `{y, m}` because a month is the unit you browse; a week needs a day, so it
   *  keeps its own anchor rather than trying to squeeze a week into a month. */
  function _weekStartMs(ms) {
    var cells = _weekCells(ms);
    return cells.length ? cells[0].ms : _todayMs();
  }
  /** The multi-day trips touching these 7 days, with the day index range each
   *  covers and which of its ends are CONTINUATIONS (the trip began before this
   *  row / ends after it).
   *
   *  A single-day trip is deliberately NOT here — it stays a pill in its cell,
   *  which is the whole point of the bar: one bar instead of five pills.
   *
   *  `Math.round` on the day offsets, not `Math.floor`: the gap between two
   *  local midnights is 23 or 25 real hours twice a year, and flooring puts a
   *  bar one day short on one side of a DST boundary.
   */
  function _weekSpans(cells, list) {
    if (!cells || !cells.length || !list || !list.length) return [];
    var first = cells[0].ms;
    var last = cells[cells.length - 1].ms;
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      if (_spanDays(ev) < 2) continue;
      var s = _startOfDayMs(ev.startMs);
      var e = _lastDayMs(ev);            // INCLUSIVE last covered day
      if (e < first || s > last) continue;
      var from = s <= first ? 0 : Math.round((s - first) / 86400000);
      var to = e >= last ? cells.length - 1 : Math.round((e - first) / 86400000);
      if (from < 0) from = 0;
      if (to > cells.length - 1) to = cells.length - 1;
      if (to < from) continue;
      out.push({ ev: ev, from: from, to: to, contL: s < first, contR: e > last });
    }
    return out;
  }
  /** Pack the bars into lanes so two trips covering the same day do not draw on
   *  top of each other. First-fit: each bar takes the lowest lane free across
   *  its whole range. Bars past the lane cap are the overflow the band counts. */
  function _packLanes(spans, cap) {
    var lanes = [];
    var overflow = 0;
    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      var lane = -1;
      for (var l = 0; l < lanes.length; l++) {
        var free = true;
        for (var j = 0; j < lanes[l].length; j++) {
          var o = lanes[l][j];
          if (sp.from <= o.to && o.from <= sp.to) { free = false; break; }
        }
        if (free) { lane = l; break; }
      }
      if (lane === -1) {
        if (lanes.length >= cap) { overflow++; sp.lane = -1; continue; }
        lane = lanes.length;
        lanes.push([]);
      }
      sp.lane = lane;
      lanes[lane].push(sp);
    }
    return { lanes: lanes, overflow: overflow };
  }
  /** One row of the grid: the span band, then the seven day cells. Extracted
   *  so the month grid and the week view are the SAME seven columns and cannot
   *  drift apart — the week view is this function called once, not a second
   *  grid implementation. */
  function _weekRowHtml(cells, list, today, tall) {
    var spans = _weekSpans(cells, list);
    var packed = spans.length ? _packLanes(spans, SPAN_LANES) : { lanes: [], overflow: 0 };
    var html = '<div class="cp-week-cells' + (tall ? ' cp-week-cells--tall' : '') + '">';
    for (var c = 0; c < 7; c++) {
      var cell = cells[c];
      var dayEvents = _eventsOnDay(cell.ms, list);
      var isToday = cell.ms === today;
      var cls = 'cp-day' + (cell.inMonth ? '' : ' is-out') + (isToday ? ' is-today' : '')
        + (c >= 5 ? ' is-weekend' : '')
        + (_selDay && _selDay === cell.key ? ' is-sel' : '')
        + (dayEvents.length ? ' has-trips' : '') + (dayEvents.length > 1 ? ' is-dense' : '');
      // The day button's accessible name is composed first, then escaped ONCE
      // (`_escAttr(dayLabel)`) — the count and the translated noun are inside
      // that one boundary rather than interpolated next to it.
      var dayLabel = _dayLabel(cell.ms) + ' — ' + dayEvents.length + ' '
        + _t(dayEvents.length === 1 ? 'panel.calendar.tripLower' : 'panel.calendar.tripsLower',
          dayEvents.length === 1 ? 'trip' : 'trips');
      html += '<div class="' + cls + '" role="gridcell" data-cp-day="' + cell.key + '" data-cp-day-pick="' + cell.key + '">'
        + '<button type="button" class="cp-day-num" data-cp-day-pick="' + cell.key + '"'
        + (isToday ? ' aria-current="date"' : '')
        + ' aria-label="' + _escAttr(dayLabel) + '">'
        + new Date(cell.ms).getDate() + '</button>';

      // Multi-day span segments integrated into the cell (one continuous bar
      // across the week, rendered per covered day). aria-hidden: the day
      // panel/list already exposes these trips accessibly.
      if (packed.lanes.length) {
        html += '<div class="cp-cell-spans" aria-hidden="true">';
        for (var l = 0; l < packed.lanes.length; l++) {
          var segs = '';
          for (var s = 0; s < packed.lanes[l].length; s++) {
            var sp = packed.lanes[l][s];
            if (c < sp.from || c > sp.to) continue;
            var segCls = 'cp-span';
            if (c === sp.from) segCls += ' is-start';
            if (c === sp.to) segCls += ' is-end';
            // Bridge the grid gap only where the trip actually continues.
            if (c > sp.from) segCls += ' joins-l';
            if (c < sp.to) segCls += ' joins-r';
            if (sp.contL && c === sp.from) segCls += ' is-cut-l';
            if (sp.contR && c === sp.to) segCls += ' is-cut-r';
            var spSt = _classify(sp.ev, _todayMs());
            var spActive = (spSt === 'current') || _isActiveTripEvent(sp.ev);
            var spStClass = (spSt === 'completed' || spSt === 'cancelled') ? 'past' : (spActive ? 'current' : spSt);
            var spLogged = !sp.ev.planned;
            var spRepeat = !!(sp.ev.recurrence && sp.ev.recurrence.freq);
            var spMarks = '';
            if (c === sp.from) {
              var _pSvg = ''; try { _pSvg = (window.UL_ICONS && window.UL_ICONS.svgPlay) || ''; } catch (_) {}
              var _cSvg = ''; try { _cSvg = (window.UL_ICONS && window.UL_ICONS.svgCheck) || ''; } catch (_) {}
              var _rSvg = ''; try { _rSvg = (window.UL_ICONS && window.UL_ICONS.svgRepeat) || ''; } catch (_) {}
              if (spActive) spMarks += '<span class="cp-span-mark" aria-hidden="true">' + (_pSvg || '▶') + '</span>';
              else if (spLogged) spMarks += '<span class="cp-span-mark" aria-hidden="true">' + (_cSvg || '✓') + '</span>';
              if (spRepeat) spMarks += '<span class="cp-span-mark" aria-hidden="true">' + (_rSvg || '↻') + '</span>';
            }
            segs += '<span class="' + segCls + ' ' + _colorClass(sp.ev) + ' cp-st--' + spStClass + (spLogged ? ' cp-pill--logged' : '') + (spRepeat ? ' cp-pill--repeat' : '') + (spActive ? ' cp-pill--active' : '') + '">'
              + spMarks + '<span class="cp-span-nm">' + _esc(sp.ev.name) + '</span></span>';
          }
          html += '<div class="cp-cell-span-lane' + (tall ? ' cp-cell-span-lane--tall' : '') + '">' + segs + '</div>';
        }
        if (packed.overflow && c === cells.length - 1) {
          html += '<div class="cp-spans-more">+' + _esc(String(packed.overflow)) + '</div>';
        }
        html += '</div>';
      }

      html += '<div class="cp-day-list">';
      var max = 3;
      // Pills are for SINGLE-day trips only. A multi-day trip is already drawn
      // as a bar across the days it covers; painting it here too is exactly the
      // repetition the bar replaced — five identical pills for one trip. The day
      // still COUNTS every trip it holds (`has-trips` and the accessible name),
      // so a day a bar crosses is not mistaken for an empty one.
      var single = [];
      for (var e = 0; e < dayEvents.length; e++) {
        if (_spanDays(dayEvents[e]) < 2) single.push(dayEvents[e]);
      }
      for (var p = 0; p < single.length && p < max; p++) html += _pillHtml(single[p]);
      if (single.length > max) html += '<span class="cp-more">+' + (single.length - max) + '</span>';
      html += '</div></div>';
    }
    html += '</div>';
    return html;
  }
  function _monthHtml(list) {
    var cells = _monthCells(_cursor.y, _cursor.m);
    var today = _todayMs();
    var html = '<div class="cp-grid" role="grid" aria-label="' + _escAttr(_monthLabel(_cursor.y, _cursor.m)) + '">'
      + _dowRowHtml();
    for (var w = 0; w < 6; w++) {
      var row = cells.slice(w * 7, w * 7 + 7);
      html += '<div class="cp-week" role="row">'
        + _weekRowHtml(row, list, today, false)
        + '</div>';
    }
    html += '</div>';
    return _monthNavHtml() + html;
  }
  /** The week view: the SAME row renderer, once, for the week the cursor is on.
   *  A day is a COLUMN here, so a trip reads left-to-right across the days it
   *  covers — which is the same reading as the month's bars, one row taller. */
  function _weekHtml(list) {
    var cells = _weekCells(_cursorDay);
    var today = _todayMs();
    var html = '<div class="cp-grid cp-grid--week" role="grid" aria-label="' + _escAttr(_weekLabel()) + '">'
      + _dowRowHtml()
      + '<div class="cp-week cp-week--tall" role="row">'
      + _weekRowHtml(cells, list, today, true)
      + '</div></div>';
    return _monthNavHtml() + html;
  }
  /** The Monday-first day-of-week header, shared by both grid views. */
  function _dowRowHtml() {
    var dow = [_t('panel.calendar.dowMon', 'Mon'), _t('panel.calendar.dowTue', 'Tue'), _t('panel.calendar.dowWed', 'Wed'),
      _t('panel.calendar.dowThu', 'Thu'), _t('panel.calendar.dowFri', 'Fri'), _t('panel.calendar.dowSat', 'Sat'), _t('panel.calendar.dowSun', 'Sun')];
    var html = '<div class="cp-dow" role="row">';
    for (var d = 0; d < 7; d++) html += '<span class="cp-dow-c" role="columnheader">' + _esc(dow[d]) + '</span>';
    return html + '</div>';
  }
  /** "Oct 26 – Nov 1, 2026". The year is stated once at the end and omitted
   *  when it is the cursor's own year, so a week inside one month does not read
   *  "Oct 26 – Nov 1, 2026 · 2026". A DATE RANGE, composed from localized month
   *  names — not a sentence, so no word order is broken by the join. */
  function _weekLabel() {
    var cells = _weekCells(_cursorDay);
    if (!cells.length) return '';
    var a = new Date(cells[0].ms), b = new Date(cells[cells.length - 1].ms);
    var sameMonth = a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
    var left = sameMonth ? String(a.getDate())
      : _monthName(a.getMonth(), 'short') + ' ' + a.getDate();
    var right = _monthName(b.getMonth(), 'short') + ' ' + b.getDate();
    return left + ' \u2013 ' + right + ', ' + b.getFullYear();
  }
  function _agendaHtml(list) {
    // The month bar is in BOTH views. Here the list is one run of month
    // sections rather than a grid, so a month step is a JUMP between those
    // sections (`_jumpAgendaToCursor`) and never a filter: no trip the step
    // passed leaves the list. A filtered-to-nothing list keeps the bar as well
    // — the month grid keeps it in exactly that case.
    var nav = _events.length ? _monthNavHtml() : '';
    if (!list.length) return nav + _emptyHtml();
    // Recurring planned series: show only the next relevant occurrence in agenda
    // (current if happening, else next upcoming/past-nearest) to avoid flooding.
    var collapsed = [];
    var seenSeries = {};
    var today = _todayMs();
    for (var si = 0; si < list.length; si++) {
      var sev = list[si];
      var sid = (sev && sev.planned && sev.recurrence && sev.recurrence.freq && (sev.seriesId || sev.baseId)) ? String(sev.seriesId || sev.baseId) : '';
      if (!sid) { collapsed.push(sev); continue; }
      if (seenSeries[sid]) continue;
      var best = null;
      for (var sj = 0; sj < list.length; sj++) {
        var cand = list[sj];
        if (!cand || String(cand.seriesId || cand.baseId || '') !== sid) continue;
        if (!best) { best = cand; continue; }
        var cst = _classify(cand, today), bst = _classify(best, today);
        var crank = cst === 'current' ? 0 : (cst === 'today' ? 1 : (cst === 'future' ? 2 : 3));
        var brank = bst === 'current' ? 0 : (bst === 'today' ? 1 : (bst === 'future' ? 2 : 3));
        if (crank !== brank) { if (crank < brank) best = cand; }
        else if (cand.startMs != null && best.startMs != null && cand.startMs !== best.startMs) {
          if (crank === 2) { if (cand.startMs > best.startMs) best = cand; }
          else { if (cand.startMs < best.startMs) best = cand; }
        }
      }
      if (best) { collapsed.push(best); seenSeries[sid] = true; }
    }
    collapsed.sort(function (a, b) {
      if (a.startMs == null && b.startMs == null) return 0;
      if (a.startMs == null) return 1;
      if (b.startMs == null) return -1;
      var da = new Date(a.startMs), db = new Date(b.startMs);
      var ka = da.getFullYear() + '-' + da.getMonth() + '-' + da.getDate();
      var kb = db.getFullYear() + '-' + db.getMonth() + '-' + db.getDate();
      if (ka === kb) {
        function timed(ev){ return !!(ev && !ev.undated && !ev.allDay && (function(){ var d=new Date(ev.startMs); return !(d.getHours()===0&&d.getMinutes()===0&&d.getSeconds()===0); })()); }
        var ta = timed(a) ? 0 : 1, tb = timed(b) ? 0 : 1;
        if (ta !== tb) return ta - tb;
      }
      return a.startMs - b.startMs || String(a.name).localeCompare(String(b.name));
    });
    list = collapsed;
    // Split dated vs undated: undated trips have no start date, so they can't
    // paint in a month section. They surface in their own "Undated" section.
    var dated = [];
    var undated = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].undated || list[i].startMs == null) undated.push(list[i]);
      else dated.push(list[i]);
    }
    var html = '<ul class="cp-agenda">';
    var lastMonth = '';
    var today = _todayMs();
    for (var i = 0; i < dated.length; i++) {
      var ev = dated[i];
      var em = new Date(ev.startMs);
      var mk = _monthLabel(em.getFullYear(), em.getMonth());
      if (mk !== lastMonth) {
        lastMonth = mk;
        html += '<li class="cp-agenda-month" data-cp-agenda-month="' + em.getFullYear() + '-' + _pad2(em.getMonth() + 1) + '"><span>' + _esc(mk) + '</span></li>';
      }
      var st = _classify(ev, today);
      var stClass = (st === 'completed' || st === 'cancelled') ? 'past' : st;
      var isActive = _isActiveTripEvent(ev);
      var isLogged = !ev.planned;
      var displaySt = isActive ? 'current' : st;
      var days = _spanDays(ev);
      var openLabel = ev.name + ' — ' + _dayLabel(ev.startMs) + ' — ' + _statusLabel(displaySt);
      var typeLabel = (ev.type && typeof _typeLabel === 'function') ? _typeLabel(ev.type) : String(ev.type || '').trim();
      var repeatLabel = _repeatLabel(ev);
      var timeLabel = _eventTimeLabel(ev);
      var metaParts = [];
      if (timeLabel) metaParts.push(_ico('svgClock') + _esc(timeLabel));
      if (ev.activity) metaParts.push(_esc(ev.activity));
      if (days > 0) metaParts.push(days + ' ' + _esc(days === 1 ? _t('panel.calendar.day', 'day') : _t('panel.calendar.days', 'days')));
      if (ev.origin) metaParts.push(_esc(ev.origin));
      if (repeatLabel) metaParts.push(_ico('svgRepeat') + _esc(repeatLabel));
      var prefixBadges = '';
      if (isActive) {
        prefixBadges += '<span class="cp-agenda-badge cp-badge--active">' + _esc(_t('panel.calendar.activeTrip', _t('panel.calendar.current', 'Active'))) + '</span>';
      } else {
        if (ev && ev.garmin) prefixBadges += '<span class="cp-agenda-badge cp-badge--garmin">' + _esc(_t('panel.calendar.garmin', 'Garmin')) + '</span>';
        if (typeLabel && !(ev && ev.garmin) && _cleanTypeKey(ev.type) !== 'trip') prefixBadges += '<span class="cp-agenda-badge cp-badge--type">' + _esc(typeLabel) + '</span>';
        if (isLogged && !(ev && ev.garmin)) prefixBadges += '<span class="cp-agenda-badge cp-badge--logged">' + _esc(_t('panel.calendar.logged', 'Logged')) + '</span>';
        else if (ev.planned) prefixBadges += '<span class="cp-agenda-badge cp-badge--planned">' + _esc(_t('panel.calendar.planned', 'Planned')) + '</span>';
      }
      html += '<li class="cp-agenda-row cp-st--' + stClass + ' ' + _colorClass(ev) + (isLogged ? ' cp-trip--logged' : '') + (isActive ? ' cp-trip--active' : '') + '">'
        + '<button type="button" class="cp-agenda-open" data-cp-open-trip="' + _escAttr(ev.id) + '"'
        + ' aria-label="' + _escAttr(openLabel) + '">'
        + '<span class="cp-agenda-date">' + _actIco(ev.activity, ev) + _esc(_dayLabel(ev.startMs)) + '</span>'
        + '<span class="cp-agenda-main">'
        + '<span class="cp-agenda-nm">' + _esc(ev.name) + '</span>'
        + '<span class="cp-agenda-meta">' + metaParts.join(' · ') + '</span></span>'
        + '<span class="cp-agenda-badge cp-badge--' + stClass + (isLogged && stClass === 'past' ? ' cp-trip--logged' : '') + '">' + _esc(_statusLabel(displaySt)) + '</span>'
        + prefixBadges
        + _remindBadge(ev)
        + '</button>'
        + _rowActionHtml(ev, 'cp-agenda-exp')
        + '</li>';
    }
    // Undated section at the end.
    if (undated.length) {
      html += '<li class="cp-agenda-month"><span>' + _esc(_t('panel.calendar.undated', 'Undated')) + '</span></li>';
      for (var u = 0; u < undated.length; u++) {
        var ev = undated[u];
        var isActive = _isActiveTripEvent(ev);
        var isLogged = !ev.planned;
        var openLabel = ev.name + ' — ' + _t('panel.calendar.undated', 'Undated');
        var typeLabel = (ev.type && typeof _typeLabel === 'function') ? _typeLabel(ev.type) : String(ev.type || '').trim();
        var repeatLabel = _repeatLabel(ev);
        var metaParts = [];
        if (ev.activity) metaParts.push(_esc(ev.activity));
        metaParts.push(_esc(_t('panel.calendar.noDate', 'No date set')));
        if (repeatLabel) metaParts.push(_ico('svgRepeat') + _esc(repeatLabel));
        var prefixBadges = '';
        if (isActive) {
          prefixBadges += '<span class="cp-agenda-badge cp-badge--active">' + _esc(_t('panel.calendar.activeTrip', _t('panel.calendar.current', 'Active'))) + '</span>';
        } else {
          if (typeLabel && _cleanTypeKey(ev.type) !== 'trip') prefixBadges += '<span class="cp-agenda-badge cp-badge--type">' + _esc(typeLabel) + '</span>';
          if (isLogged) prefixBadges += '<span class="cp-agenda-badge cp-badge--logged">' + _esc(_t('panel.calendar.logged', 'Logged')) + '</span>';
          else if (ev.planned) prefixBadges += '<span class="cp-agenda-badge cp-badge--planned">' + _esc(_t('panel.calendar.planned', 'Planned')) + '</span>';
        }
        html += '<li class="cp-agenda-row cp-st--all' + (isLogged ? ' cp-trip--logged' : '') + (isActive ? ' cp-trip--active' : '') + '">'
          + '<button type="button" class="cp-agenda-open" data-cp-open-trip="' + _escAttr(ev.id) + '"'
          + ' aria-label="' + _escAttr(openLabel) + '">'
          + '<span class="cp-agenda-date">' + _actIco(ev.activity, ev) + _esc(_t('panel.calendar.noDate', 'No date set')) + '</span>'
          + '<span class="cp-agenda-main">'
          + '<span class="cp-agenda-nm">' + _esc(ev.name) + '</span>'
          + '<span class="cp-agenda-meta">' + metaParts.join(' · ') + '</span></span>'
          + '<span class="cp-agenda-badge cp-badge--all">' + _esc(_t('panel.calendar.undated', 'Undated')) + '</span>'
          + prefixBadges
          + _remindBadge(ev)
          + '</button>'
          + _rowActionHtml(ev, 'cp-agenda-exp')
          + '</li>';
      }
    }
    html += '</ul>';
    return nav + html;
  }
  // What the browser knows about the ONE trip that is running, as a set of ids
  // rather than a single field. The old check read `draft.sourcePlannedTripId`
  // and the draft's own id only, so it could not recognise a trip started from
  // a LOGGED record (linked by sourceLoggedTripId / linkedLogId), and it
  // required the shell to be in 'deployed' — which is false while the user is
  // reading the calendar, i.e. exactly when the row has to offer "Resume".
  // A running trip is now identified by the persisted confirmation state plus
  // the draft, whichever ids either carries.
  // The live draft, read through every seam the app publishes.
  //
  // `atReadTripDraft` is ActiveTripView's global: it does not exist until that
  // module loads, and it REJECTS a draft missing origin/activity/startDate (a
  // coords-only origin, a cleared activity). Neither means "no trip is
  // running", so the canonical key — resolved through `tdDraftKey()`, the seam
  // every other trip reader uses — is the last resort. This is exactly what
  // the page was missing: while the user reads the calendar, the strict global
  // may not be loaded yet, and the confirm state persists no trip id.
  var LIVE_DRAFT_KEY = 'td_shell_designer_draft';
  function _readLiveDraft() {
    try {
      if (typeof window === 'undefined') return null;
      var readers = ['atReadRawTripDraft', 'atReadTripDraft', 'globalGetDesignerDraft'];
      for (var i = 0; i < readers.length; i++) {
        var fn = window[readers[i]];
        if (typeof fn !== 'function') continue;
        var d = null;
        try { d = fn(); } catch (_) { d = null; }
        if (d && typeof d === 'object') return d;
      }
      var key = LIVE_DRAFT_KEY;
      try {
        if (typeof window.tdDraftKey === 'function') key = String(window.tdDraftKey() || key);
      } catch (_) { key = LIVE_DRAFT_KEY; }
      var raw = window.localStorage && window.localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : null;
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_) { return null; }
  }

  function _normTripName(s) {
    return String(s == null ? '' : s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  function _startDayKey(value) {
    if (value == null || value === '') return '';
    var ms = (typeof value === 'number') ? value : new Date(value).getTime();
    return isFinite(ms) ? _dayKey(ms) : '';
  }

  function _readActiveTripIdentity() {
    var out = { ids: {}, names: {}, startDays: {}, occ: '', linkId: '', active: false };
    try {
      if (typeof window === 'undefined') return out;
      var cs = null;
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
        if (raw) cs = JSON.parse(raw);
      } catch (_) { cs = null; }
      if (cs && (cs.tripState === 'active' || cs.tripState === 'pre-deploy')) out.active = true;
      var draft = _readLiveDraft();
      var mode = window.globalShellMode;
      var deployed = !!(mode && typeof mode.get === 'function' && mode.get() === 'deployed');
      var complete = !!(cs && cs.tripState === 'complete');
      if (!complete) {
        if (cs && (cs.tripState === 'active' || cs.tripState === 'pre-deploy')) out.active = true;
        if (deployed && draft && typeof draft === 'object') out.active = true;
        // A reload loses the in-memory mode mirror but the deploy stamp and
        // the draft are persisted. Only consult it when there is no confirm
        // state at all: a completed trip clears both keys at teardown.
        if (!out.active && draft && !cs) {
          var deployStamp = null;
          try { deployStamp = window.localStorage && window.localStorage.getItem('mission_deployed_at'); } catch (_) { deployStamp = null; }
          if (deployStamp) out.active = true;
        }
      }
      var addIds = function (obj) {
        if (!obj || typeof obj !== 'object') return;
        for (var k in obj) {
          if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
          if (!/id$/i.test(k)) continue;
          var v = obj[k];
          if (typeof v !== 'string' && typeof v !== 'number') continue;
          var base = String(v).split('@occ@')[0].trim();
          if (base) out.ids[base] = true;
        }
      };
      addIds(cs);
      addIds(draft);
      if (draft && typeof draft === 'object') {
        addIds(draft.trip);
        addIds(draft.source);
        addIds(draft.missionParams);
      }
      var occ = '';
      var objs = [draft, cs, draft && draft.trip, draft && draft.source, draft && draft.missionParams];
      for (var i = 0; i < objs.length && !occ; i++) {
        var o = objs[i];
        if (!o || typeof o !== 'object') continue;
        occ = String(o.sourceOccurrenceDate || o.occurrenceKey || o.occurrenceDate || '').trim();
      }
      out.occ = occ;
      // Identity that survives when no id link was persisted: a trip started
      // from a history/log record gets a draft seeded from that record's facts
      // (`tripDesignerSeed` copies the plan, not the log id), so the name plus
      // the start day are the two facts that still tie the draft to its row.
      var addName = function (v) {
        var n = _normTripName(v);
        if (n && n !== 'untitled' && n !== 'untitledtrip') out.names[n] = true;
      };
      if (draft && typeof draft === 'object') {
        addName(draft.tripName);
        addName(draft.name);
        addName(draft.title);
        var addDay = function (v) {
          var d = _startDayKey(v);
          if (d) out.startDays[d] = true;
        };
        addDay(draft.startDate);
        if (draft.trip) addDay(draft.trip.startDate);
        if (draft.missionParams) addDay(draft.missionParams.startDate);
        out.linkId = String(draft.sourcePlannedTripId || draft.plannedTripId
          || draft.sourceLoggedTripId || draft.loggedTripId || draft.linkedLogId || '').trim();
      }
      return out;
    } catch (_) { return { ids: {}, occ: '', active: false }; }
  }

  function _liveActiveTripMatchesEvent(ev) {
    try {
      if (!ev) return false;
      var st = _readActiveTripIdentity();
      var tr = ev.trip || {};
      var cands = [ev.id, ev.baseId, ev.sourcePlannedTripId, ev.sourceLoggedTripId,
        ev.loggedTripId, ev.plannedTripId,
        tr.id, tr.tripId, tr._id, tr.linkedLogId, tr.sourcePlannedTripId,
        tr.plannedTripId, tr.sourceLoggedTripId, tr.loggedTripId];
      var matched = false;
      for (var i = 0; i < cands.length; i++) {
        var base = String(cands[i] == null ? '' : cands[i]).split('@occ@')[0].trim();
        if (base && st.ids[base]) { matched = true; break; }
      }
      // A recurring occurrence is only the running one when the dates agree.
      var evOcc = String(ev.occurrenceKey || ev.occurrenceDate || ev.sourceOccurrenceDate || '').trim();
      if (!evOcc && String(ev.id || '').indexOf('@occ@') !== -1) {
        evOcc = String(String(ev.id).split('@occ@')[1] || '').trim();
      }
      if (matched) {
        if (st.occ && evOcc && st.occ !== evOcc) return false;
        return st.active;
      }
      // No id link matched. A draft seeded from a history/log record carries no
      // log id, so fall back to the facts the seed does carry — but only when
      // no link id contradicts it, and only for an actually running trip.
      if (!st.active || st.linkId) return false;
      var evName = _normTripName(ev.name || tr.tripName || tr.name || tr.title);
      if (!evName || !st.names[evName]) return false;
      if (ev.undated || ev.startMs == null) return false;
      var evDay = _startDayKey(ev.startMs);
      if (!evDay || !st.startDays[evDay]) return false;
      if (st.occ && evOcc && st.occ !== evOcc) return false;
      return true;
    } catch (_) { return false; }
  }
  function _isActiveTripEvent(ev) {
    if (!ev) return false;
    // A LIVE running trip outranks the date classification. A scheduled item
    // for today is classed 'today' (not 'current'), and a trip started from a
    // logged record is classed 'past' — so the old status-only check left the
    // row reading "Planned" with an Edit action while that very trip was
    // running, and the user could not resume it from the calendar (report:
    // "it is currently the active trip ... not detecting it").
    if (_liveActiveTripMatchesEvent(ev)) return true;
    var st = _classify(ev, _todayMs());
    if (st === 'current') {
      // For planned records, "current" via explicit inProgress/active status
      // must correspond to an actual running/deployed trip; discarded runs
      // may leave stale status on the planned event.
      var statusActive = (ev.status === 'inProgress' || ev.status === 'active');
      if (ev.planned && statusActive) return _liveActiveTripMatchesEvent(ev);
      return true;
    }
    // Non-current but explicitly active status: trust only with live match for planned events.
    if (ev.status === 'inProgress' || ev.status === 'active') {
      if (ev.planned) return _liveActiveTripMatchesEvent(ev);
      return true;
    }
    return false;
  }
  /**
   * A row's second control. WHICH action depends on what the row IS:
   *
   *   • an actively running trip can be RESUMED;
   *   • a planned/editable trip can be EDITED (future-event form);
   *   • a logged/history trip gets a shortcut to its trip details/history view;
   *     export is still available from the trip detail actions.
   */
  function _rowActionHtml(ev, extraClass) {
    var cls = 'cp-icon-btn' + (extraClass ? ' ' + extraClass : '');
    if (_isActiveTripEvent(ev)) {
      var resume = _t('panel.history.resumeTrip', 'Resume trip');
      return '<button type="button" class="' + cls + ' cp-action--resume" data-cp-resume-trip="' + _escAttr(ev.id) + '"'
        + ' title="' + _escAttr(resume) + '" aria-label="' + _escAttr(resume) + '">▶</button>';
    }
    if (ev.planned) {
      var edit = _t('panel.calendar.futureTripEdit', 'Edit future event');
      return '<button type="button" class="' + cls + '" data-cp-edit-trip="' + _escAttr(ev.id) + '"'
        + ' title="' + _escAttr(edit) + '" aria-label="' + _escAttr(edit) + '">&#9998;</button>';
    }
    if (ev.garmin) return '';
    var details = _t('panel.calendar.viewTripDetails', 'View trip details');
    return '<button type="button" class="' + cls + '" data-cp-view-history-trip="' + _escAttr(ev.id) + '"'
      + ' title="' + _escAttr(details) + '" aria-label="' + _escAttr(details) + '">' + _ico('svgBook') + '</button>';
  }
  function _emptyHtml() {
    var msg = _events.length
      ? _t('panel.calendar.noMatch', 'No trip matches this filter.')
      : _t('panel.calendar.empty', 'No trips yet — plan one and it appears here.');
    return '<div class="cp-empty"><span class="cp-empty-ico" aria-hidden="true">' + _panelIcon() + '</span><p>' + _esc(msg) + '</p>'
      // ONE road out of the empty state, and it is the same control the hero
      // offers: write the trip down here. The designer is reached from the
      // dashboard's own "Add Trip" and from the widget's empty-state CTA, not
      // from a second button beside this one.
      + _futureBtnHtml('cp-add--ghost')
      + '</div>';
  }
  /** The ONE create control on this panel — the future-trip form. It is DISABLED
   *  (with the reason in its title) when the store bridge is absent rather than
   *  opening a form that could not save — a control must not be able to lie
   *  about what it did. */
  function _futureBtnHtml(extraClass) {
    var label = _t('panel.calendar.addFutureTrip', 'Add Future Event');
    var ok = _plannedAvailable();
    return '<button type="button" class="cp-add' + (extraClass ? ' ' + extraClass : '') + '" data-cp-future'
      + (ok ? '' : ' disabled aria-disabled="true"')
      + ' title="' + _escAttr(ok ? label : _t('panel.calendar.futureTripUnavailable', 'Future trips are unavailable right now \u2014 reopen the app and try again.')) + '"'
      + ' aria-label="' + _escAttr(label) + '">' + _esc(label) + '</button>';
  }
  /** The day the user picked, listed under the grid. Picking a day is how a
   *  month of pills becomes readable (and how a trip's own export is reached
   *  on a phone, where a pill is one line of text). */
  function _dayPanelHtml(list) {
    if (!_selDay) return '';
    var ms = _dayKeyToMs(_selDay);
    if (ms == null) return '';
    var rows = _eventsOnDay(ms, list).slice();
    rows.sort(function (a, b) {
      function timeKey(ev) {
        if (!ev || ev.undated || ev.allDay) return null;
        var t = (typeof ev.startMs === 'number' && isFinite(ev.startMs)) ? ev.startMs : null;
        if (t == null) return null;
        var d = new Date(t);
        if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) return null;
        return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
      }
      var at = timeKey(a), bt = timeKey(b);
      if (at == null && bt == null) return String(a && a.name || '').localeCompare(String(b && b.name || ''));
      if (at == null) return 1;
      if (bt == null) return -1;
      if (at !== bt) return at - bt;
      return String(a && a.name || '').localeCompare(String(b && b.name || ''));
    });
    var html = '<div class="cp-daypanel"><div class="cp-daypanel-head">' + _esc(_dayLabel(ms)) + '</div>';
    if (!rows.length) {
      html += '<div class="cp-daypanel-none">' + _esc(_t('panel.calendar.noTripsThatDay', 'Nothing planned that day.')) + '</div>';
    } else {
      for (var i = 0; i < rows.length; i++) {
        var ev = rows[i];
        var st = _classify(ev, _todayMs());
        var stClass = (st === 'completed' || st === 'cancelled') ? 'past' : st;
        var isActive = _isActiveTripEvent(ev);
        var isLogged = !ev.planned;
        var displaySt = isActive ? 'current' : st;
        var openLabel = ev.name + ' — ' + _statusLabel(displaySt);
        var typeLabel = (ev.type && typeof _typeLabel === 'function') ? _typeLabel(ev.type) : String(ev.type || '').trim();
        var repeatLabel = _repeatLabel(ev);
        var timeLabel = _eventTimeLabel(ev);
        var metaParts = [];
        if (timeLabel) metaParts.push(_ico('svgClock') + _esc(timeLabel));
        if (ev.activity) metaParts.push(_esc(ev.activity));
        if (ev.origin) metaParts.push(_esc(ev.origin));
        if (repeatLabel) metaParts.push(_ico('svgRepeat') + _esc(repeatLabel));
        var prefixBadges = '';
        if (isActive) {
          prefixBadges += '<span class="cp-agenda-badge cp-badge--active">' + _esc(_t('panel.calendar.activeTrip', _t('panel.calendar.current', 'Active'))) + '</span>';
        } else {
          if (typeLabel && _cleanTypeKey(ev.type) !== 'trip') prefixBadges += '<span class="cp-agenda-badge cp-badge--type">' + _esc(typeLabel) + '</span>';
          if (isLogged) prefixBadges += '<span class="cp-agenda-badge cp-badge--logged">' + _esc(_t('panel.calendar.logged', 'Logged')) + '</span>';
          else if (ev.planned) prefixBadges += '<span class="cp-agenda-badge cp-badge--planned">' + _esc(_t('panel.calendar.planned', 'Planned')) + '</span>';
        }
        html += '<div class="cp-daypanel-row cp-st--' + stClass + (isLogged ? ' cp-trip--logged' : '') + (isActive ? ' cp-trip--active' : '') + '">'
          + '<button type="button" class="cp-daypanel-open" data-cp-open-trip="' + _escAttr(ev.id) + '"'
          + ' aria-label="' + _escAttr(openLabel) + '">'
          + _actIco(ev.activity, ev)
          + '<span class="cp-pill-dot cp-st--' + (isActive ? 'current' : stClass) + ' ' + _colorClass(ev) + (isLogged ? ' cp-trip--logged' : '') + '" aria-hidden="true"></span>'
          + '<span class="cp-daypanel-main">'
          +   '<span class="cp-daypanel-nm">' + _esc(ev.name) + '</span>'
          +   (metaParts.length ? '<span class="cp-daypanel-meta">' + metaParts.join(' · ') + '</span>' : '')
          + '</span>'
          + prefixBadges
          + _remindBadge(ev)
          + '</button>'
          + _rowActionHtml(ev, '')
          + '</div>';
      }
    }
    return html + '</div>';
  }
  function _bodyHtml(list) {
    list = list || _visibleEvents();
    if (!_events.length) return _emptyHtml();
    if (_view === 'agenda' && _searchScope !== 'undated') {
      var monthList = [];
      for (var i = 0; i < list.length; i++) if (_touchesCursorMonth(list[i])) monthList.push(list[i]);
      list = monthList;
    }
    var wrap = _view === 'month'
      ? _monthHtml(list) + _dayPanelHtml(list)
      : (_view === 'week'
        ? _weekHtml(list) + _dayPanelHtml(list)
        : _agendaHtml(list));
    return '<div class="cp-view" data-cp-view="' + _view + '">' + wrap + '</div>';
  }

  // ═══ The future-trip form ═══════════════════════════════════════════════
  /** Planned event types: stable keys with default emoji + palette color. The
   *  form shows them as primary intent; `color` in details is an explicit
   *  override that wins over the type's default presentation. */
  var TYPE_META = {
    trip:     { emoji: '\u{1F9ED}', color: 'accent',   labelKey: 'panel.calendar.typeTrip',     fallback: 'Trip' },
    business: { emoji: '\u{1F4BC}', color: 'indigo',   labelKey: 'panel.calendar.typeBusiness', fallback: 'Business' },
    race:     { emoji: '\u{1F3C1}', color: 'critical', labelKey: 'panel.calendar.typeRace',     fallback: 'Race' },
    training: { emoji: '\u{1F3CB}\uFE0F', color: 'success', labelKey: 'panel.calendar.typeTraining', fallback: 'Training' },
  };
  function _cleanTypeKey(v) {
    var k = String(v == null ? '' : v).trim();
    return TYPE_META[k] ? k : 'trip';
  }
  function _typeLabel(key) {
    var m = TYPE_META[_cleanTypeKey(key)];
    return _t(m.labelKey, m.fallback);
  }
  function _typeEmoji(key) { return TYPE_META[_cleanTypeKey(key)].emoji; }
  function _typeDefaultColor(key) { return TYPE_META[_cleanTypeKey(key)].color; }
  /** Effective color for presentation: explicit override wins, else type default. */
  function _effectiveColor(evOrDraft) {
    var explicit = evOrDraft && evOrDraft.color ? String(evOrDraft.color).trim() : '';
    if (explicit && COLOR_CLASS[explicit]) return explicit;
    var t = evOrDraft && evOrDraft.type ? _cleanTypeKey(evOrDraft.type) : 'trip';
    return _typeDefaultColor(t);
  }

  function _parseIsoMs(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  }
  function _isoFromMs(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + _pad2(d.getMonth() + 1) + '-' + _pad2(d.getDate());
  }
  function _daysInclusive(startIso, endIso) {
    var s = _parseIsoMs(startIso), e = _parseIsoMs(endIso);
    if (s == null || e == null || e < s) return null;
    return Math.round((e - s) / 86400000) + 1;
  }
  function _endFromStartDays(startIso, days) {
    var s = _parseIsoMs(startIso);
    var n = Number(days);
    if (s == null || !isFinite(n) || n <= 0) return '';
    var span = Math.max(1, Math.ceil(n));
    var d = new Date(s);
    d.setDate(d.getDate() + span - 1);
    return _isoFromMs(d.getTime());
  }
  function _normalizeDraftDates() {
    var start = String(_fieldValue('startDate')).trim();
    var end = String(_fieldValue('endDate')).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) {
        // No end-date control in the form: keep end/duration consistent with
        // the existing draft (or default to a 1-day event).
        end = _endFromStartDays(start, _fieldValue('durationDays')) || start;
        _formDraft.endDate = end;
      }
      var days = _daysInclusive(start, end);
      if (days != null) _formDraft.durationDays = String(days);
    }
  }
  function _typeOptionsHtml(selected) {
    var keys = ['trip', 'business', 'race', 'training'];
    var out = '';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var label = _typeEmoji(k) + ' ' + _typeLabel(k);
      out += '<option value="' + _escAttr(k) + '"' + (selected === k ? ' selected' : '') + '>' + _esc(label) + '</option>';
    }
    return out;
  }

  /** The canonical activities, from the shared vocabulary (`GearKit.ACT_ID_LABELS`)
   *  rather than a list of this panel's own: an activity the gear engine cannot
   *  resolve reaches the catalog as itself, so a hand-typed one is a silent
   *  vocabulary drift. No engine loaded → only the "not sure yet" option, which
   *  invents nothing and still saves a valid trip. */
  function _activityOptionsHtml(selected) {
    var opts = '<option value=""' + (selected ? '' : ' selected') + '>'
      + _esc(_t('panel.calendar.activityNone', 'Not sure yet')) + '</option>';
    try {
      var GK = (typeof window !== 'undefined' && window.GearKit) || null;
      var labels = GK && GK.ACT_ID_LABELS;
      if (labels && typeof labels === 'object') {
        for (var id in labels) {
          if (!Object.prototype.hasOwnProperty.call(labels, id)) continue;
          var meta = (typeof GK.actMeta === 'function') ? GK.actMeta(id) : null;
          var label = (meta && meta.label) || labels[id] || id;
          // The canonical glyph leads the option, the way the calendar's own
          // rows lead with it (`_actIco`). A native <select> cannot hold an
          // aria-hidden span per option, so the glyph is part of the option's
          // TEXT — the control stays a real select (keyboard, mobile picker,
          // type-ahead) instead of a hand-built listbox. No GearKit → no glyph,
          // never an invented one.
          var glyph = (meta && meta.icon) ? meta.icon + ' ' : '';
          opts += '<option value="' + _escAttr(id) + '"' + (selected === id ? ' selected' : '') + '>'
            + _esc(glyph + label) + '</option>';
        }
      }
    } catch (_) { /* no vocabulary loaded — the empty option alone is honest */ }
    return opts;
  }
  function _fieldValue(key) {
    var v = _formDraft[key];
    return v == null ? '' : String(v);
  }
  /**
   * The leading glyph on each form label.
   *
   * CHROME, not copy — every one is rendered inside `<span class="cp-field-ico"
   * aria-hidden="true">`, so it is invisible to assistive tech and never lands in
   * an accessible name. They are decoration, which is why they are NOT in the
   * i18n dictionary: a glyph a translator has to keep in step with the copy is a
   * glyph that will drift.
   *
   * These are UL_ICONS KEYS, not glyphs. A mark standing alone between `>` and
   * `<` is an ICON POSITION, and an icon position must not depend on a font:
   * the field emoji drew the platform's last-resort boxed hex code on a machine
   * with no emoji font (user report 2026-11: "still see some wrong emojis it
   * didn't happen before"). `scripts/audit-emoji-presentation.mjs` states the
   * same rule, and the trip range's calendar/flag marks already follow it.
   */
  var FIELD_ICO = {
    name: 'svgTarget',        // what this trip is
    type: 'svgTag',           // category / intent
    activity: 'svgActivity',  // what the body does
    startDate: 'svgCalendar', // the calendar day
    distanceKm: 'svgRuler',   // the measured distance
    elevationGain: 'svgMountain', // the climb
    description: 'svgPencil', // the note
    remind: 'svgClock',       // when to be reminded
    recurrence: 'svgRepeat',  // how often
  };
  /** The leading mark of a field, as inline SVG from the shared icon set. One
   *  builder, so a field can never fall back to a font glyph: an unknown name
   *  renders an empty span rather than a boxed codepoint. */
  function _fieldIco(name) {
    var svg = '';
    try { svg = (window.UL_ICONS && window.UL_ICONS[name]) || ''; } catch (_) { svg = ''; }
    return '<span class="cp-field-ico" aria-hidden="true">' + svg + '</span>';
  }
  /** One labelled field. The label is a real `<label for>` with visible text
   *  — never a placeholder standing in for a name (§5.2). Numbers are typed
   *  here; their stepped control is the metric pill's ▾ picker
   *  (`_metricPillField`), not a second inline range track. */
  function _fieldHtml(key, labelKey, fallback, opts) {
    opts = opts || {};
    var id = 'cp-f-' + key;
    var label = _t(labelKey, fallback);
    // The leading glyph is CHROME, not copy: it is `aria-hidden`, so the text
    // input's name (from the wrapping <label for>) never carries a glyph a
    // screen reader would announce.
    var ico = opts.ico ? _fieldIco(opts.ico) : '';
    var input = '<input class="cp-input" id="' + id + '" name="' + id + '" type="' + (opts.type || 'text') + '"'
      + ' data-cp-field="' + key + '" value="' + _escAttr(_fieldValue(key)) + '"'
      + (opts.inputmode ? ' inputmode="' + opts.inputmode + '"' : '')
      + (opts.maxlength ? ' maxlength="' + opts.maxlength + '"' : '')
      + (opts.placeholder ? ' placeholder="' + _escAttr(opts.placeholder) + '"' : '')
      + (opts.min ? ' min="' + _escAttr(opts.min) + '"' : '')
      + (opts.max ? ' max="' + _escAttr(opts.max) + '"' : '')
      + (opts.required ? ' required aria-required="true"' : '')
      + ' />';
    return '<label class="cp-field' + (opts.wide ? ' cp-field--wide' : '') + '" for="' + id + '">'
      + '<span class="cp-field-l">' + ico + _esc(label) + '</span>' + input + '</label>';
  }
  /**
   * Compact pill-style metric field (distance/elevation) for the details row.
   * Keeps the real numeric input (`data-cp-field`) so draft/save/binding logic
   * is unchanged, but presents it in a compact pill beside Activity (TODO 772:
   * upgrade toward designer pills and place beside activity).
   *
   * ONE stepped control: the ▾ trigger opens the shared metric picker
   * (`cp-metric-picker-pop`). The inline range track that used to sit under the
   * pill was the same value with a second thumb — it is retired, so the exact
   * field is authoritative and the picker covers the coarse drag.
   */
  function _metricPillField(key, i18nKey, fallback, opts) {
    opts = opts || {};
    var id = 'cp-f-' + key;
    var label = _t(i18nKey, fallback);
    var ico = opts.ico ? _fieldIco(opts.ico) : '';
    var val = _fieldValue(key);
    var pickerKey = (key === 'distanceKm' || key === 'elevationGain') ? key : '';
    // NO placeholder: the unit chip below ALREADY states "km", so an empty
    // field printed the unit twice a few pixels apart (user report: "don't
    // show the duplication of km"). One unit, one place — and when the value
    // is present the chip keeps saying which unit the number is in.
    var input = '<input class="cp-input cp-metric-pill-input" id="' + id + '" name="' + id + '" type="' + (opts.type || 'text') + '"'
      + ' data-cp-field="' + key + '" value="' + _escAttr(val) + '"'
      + (opts.inputmode ? ' inputmode="' + opts.inputmode + '"' : '')
      + (opts.maxlength ? ' maxlength="' + opts.maxlength + '"' : '')
      + ' aria-label="' + _escAttr(label) + '" />';
    var pickerBtn = pickerKey
      ? '<button type="button" class="cp-metric-pill-pick" data-cp-metric-picker="' + _escAttr(pickerKey) + '" aria-label="' + _escAttr(label) + '" title="' + _escAttr(label) + '">▾</button>'
      : '';
    return '<div class="cp-metric-pill-field" data-cp-metric="' + _escAttr(key) + '">'
      + '<span class="cp-field-l cp-metric-pill-l">' + ico + _esc(label) + '</span>'
      + '<label class="cp-metric-pill" for="' + id + '">'
      + '<span class="cp-metric-pill-main">' + input + (opts.unit ? '<span class="cp-metric-pill-unit" aria-hidden="true">' + _esc(opts.unit) + '</span>' : '') + '</span>'
      + pickerBtn
      + '</label>'
      + '<div class="cp-metric-picker-pop" data-cp-metric-picker-host="' + _escAttr(key) + '" hidden></div>'
      + '</div>';
  }

  /** The dialog's own title: the modal header carries the icon and the title, so
   *  the form body does not repeat them (§5.1 — one surface, one voice). */
  function _formTitle() {
    return _formId
      ? _t('panel.calendar.futureTripEditTitle', 'Edit future event')
      : _t('panel.calendar.futureTripTitle', 'Plan a future event');
  }
  /** The form BODY. Its title/icon live in the modal header (`_formTitle`), so
   *  this is the fields, the disclosure, the error and the actions — and the
   *  label the header points its `aria-labelledby` at. The label is `.sr-only`:
   *  the dialog header already SHOWS the title, and printing it twice inside the
   *  card was a duplicate title, not a heading. */
  function _formHtml() {
    if (!_formOpen) return '';
    var editing = !!_formId;
    var type = _cleanTypeKey(_fieldValue('type'));
    var detailsId = 'cp-f-details';
    var html = '<form class="cp-form" data-cp-form novalidate aria-labelledby="cp-form-title">'
      + '<span class="cp-form-title sr-only" id="cp-form-title">' + _esc(_formTitle()) + '</span>'
      + '<p class="cp-form-hint">' + _esc(_t('panel.calendar.futureTripHint', 'Name, dates, and type — enough to put it on your calendar.')) + '</p>'
      + '<div class="cp-form-grid cp-form-grid--primary">'
      + _fieldHtml('name', 'panel.calendar.fieldName', 'Trip name', { maxlength: 200, required: true, ico: FIELD_ICO.name })
      + '<label class="cp-field" for="cp-f-type">'
      + '<span class="cp-field-l">' + _fieldIco(FIELD_ICO.type) + _esc(_t('panel.calendar.fieldType', 'Type')) + '</span>'
      + '<select class="cp-input" id="cp-f-type" name="cp-f-type" data-cp-field="type">'
      + _typeOptionsHtml(type) + '</select></label>'
      + _fieldHtml('startDate', 'panel.calendar.fieldDate', 'Start date', { type: 'date', required: true, ico: FIELD_ICO.startDate })
      + '</div>';

    // Optional details: everything beyond the primary planning facts.
    // `location` still round-trips on draft/save so editing a legacy record
    // cannot silently drop a stored place.
    html += '<button type="button" class="cp-form-more" data-cp-form-more aria-expanded="'
      + (_formDetails ? 'true' : 'false') + '" aria-controls="' + detailsId + '">'
      + (_formDetails ? '\u2212 ' : '+ ') + _esc(_t('panel.calendar.futureTripDetails', 'Add details')) + '</button>';
    if (_formDetails) {
      html += '<div class="cp-form-grid cp-form-grid--more" id="' + detailsId + '">'
        + '<div class="cp-trip-metrics-row">'
        + '<label class="cp-field cp-field--activity" for="cp-f-activity">'
        + '<span class="cp-field-l">' + _fieldIco(FIELD_ICO.activity) + _esc(_t('panel.calendar.fieldActivity', 'Activity')) + '</span>'
        + '<select class="cp-input" id="cp-f-activity" name="cp-f-activity" data-cp-field="activity">'
        + _activityOptionsHtml(_fieldValue('activity')) + '</select></label>'
        + _metricPillField('distanceKm', 'panel.calendar.fieldDistance', 'Distance (km)', { inputmode: 'decimal', maxlength: 8, ico: FIELD_ICO.distanceKm, unit: 'km' })
        + _metricPillField('elevationGain', 'panel.calendar.fieldElevation', 'Elevation gain (m)', { inputmode: 'numeric', maxlength: 7, ico: FIELD_ICO.elevationGain, unit: 'm' })
        + '</div>'
        + _fieldHtml('description', 'panel.calendar.fieldDescription', 'Description', { maxlength: 2000, ico: FIELD_ICO.description, wide: true })
        + (_notificationsPluginEnabled()
          ? '<label class="cp-field" for="cp-f-remind">'
            + '<span class="cp-field-l">' + _fieldIco(FIELD_ICO.remind) + _esc(_t('panel.calendar.fieldRemind', 'Remind me')) + '</span>'
            + '<select class="cp-input" id="cp-f-remind" name="cp-f-remind" data-cp-field="remind">'
            + '<option value=""' + (_fieldValue('remind') ? '' : ' selected') + '>' + _esc(_t('panel.calendar.remindNone', 'None')) + '</option>'
            + '<option value="dayBefore"' + (_fieldValue('remind') === 'dayBefore' ? ' selected' : '') + '>' + _esc(_t('panel.calendar.remindDayBefore', 'Day before')) + '</option>'
            + '<option value="morningOf"' + (_fieldValue('remind') === 'morningOf' ? ' selected' : '') + '>' + _esc(_t('panel.calendar.remindMorningOf', 'Morning of')) + '</option>'
            + '</select></label>'
          : '')
        + '<label class="cp-field" for="cp-f-recurrence">'
        + '<span class="cp-field-l">' + _fieldIco(FIELD_ICO.recurrence) + _esc(_t('panel.calendar.fieldRecurrence', 'Repeat')) + '</span>'
        + '<select class="cp-input" id="cp-f-recurrence" name="cp-f-recurrence" data-cp-field="recurrence">'
        + '<option value=""' + (_fieldValue('recurrence') ? '' : ' selected') + '>' + _esc(_t('panel.calendar.recurrenceNone', 'Never')) + '</option>'
        + '<option value="daily"' + (_fieldValue('recurrence') === 'daily' ? ' selected' : '') + '>' + _esc(_t('panel.calendar.recurrenceDaily', 'Daily')) + '</option>'
        + '<option value="everyOtherDay"' + (_fieldValue('recurrence') === 'everyOtherDay' ? ' selected' : '') + '>' + _esc(_t('panel.calendar.recurrenceEveryOtherDay', 'Every other day')) + '</option>'
        + '<option value="weekly"' + (_fieldValue('recurrence') === 'weekly' ? ' selected' : '') + '>' + _esc(_t('panel.calendar.recurrenceWeekly', 'Weekly')) + '</option>'
        + '<option value="monthly"' + (_fieldValue('recurrence') === 'monthly' ? ' selected' : '') + '>' + _esc(_t('panel.calendar.recurrenceMonthly', 'Monthly')) + '</option>'
        + '</select></label>'
        + '</div>';
    }

    if (_formError) {
      // `role="alert"` so the failure is announced the moment it appears — a
      // submit that silently does nothing is the worst version of this form.
      html += '<p class="cp-form-err" role="alert" data-cp-form-err>'
        + _esc(_t(_formError, FORM_ERRORS[_formError] || '')) + '</p>';
    }
    // ORDER IS THE LAYOUT. `.cp-form-acts` is a plain wrapping flex row
    // (`CalendarPanel.css`), so DOM order IS visual order — there is no
    // `order:`/`row-reverse` anywhere to override this. Save is LAST so it lands
    // at the far RIGHT of the row, which is also what puts the destructive
    // Delete furthest from the primary action instead of between it and Cancel.
    html += '<div class="cp-form-acts">'
      + '<button type="button" class="cp-form-btn" data-cp-form-cancel>' + _esc(_t('panel.calendar.futureTripCancel', 'Cancel')) + '</button>'
      + (editing
        ? '<button type="button" class="cp-form-btn cp-form-btn--danger" data-cp-form-delete>'
          + _esc(_t('panel.calendar.futureTripDelete', 'Delete trip')) + '</button>'
        : '')
      // The action names what it does in the mode it is in: an edit saves changes,
      // it does not create a second plan.
      + '<button type="submit" class="cp-add" data-cp-form-save>'
      + _esc(editing
        ? _t('panel.calendar.futureTripSaveChanges', 'Save changes')
        : _t('panel.calendar.futureTripSave', 'Create Event'))
      + '</button>'
      + '</div>'
      + '</form>';
    return html;
  }
  function _blankDraft() {
    var start = _selDay || _dayKey(_todayMs());
    return {
      name: '',
      type: 'trip',
      activity: '',
      // Start from the selected/today context, but do not assume duration.
      startDate: start,
      endDate: '',
      durationDays: '',
      distanceKm: '', elevationGain: '', location: '', description: '',
      // Explicit colour override; empty means "use the type's default colour".
      color: '', remind: '', status: 'planned', recurrence: '',
    };
  }
  function _draftFromRecord(rec) {
    var draft = _blankDraft();
    if (!rec) return draft;
    draft.name = String(rec.name || '');
    draft.type = _cleanTypeKey(rec.type);
    draft.activity = String(rec.activity || '');
    draft.startDate = String(rec.startDate || draft.startDate);
    draft.color = String(rec.color || '');
    draft.remind = String(rec.remind || '');
    draft.status = String(rec.status || '');
    draft.recurrence = (rec.recurrence && rec.recurrence.freq) ? String(rec.recurrence.freq) : '';
    var nums = ['durationDays', 'distanceKm', 'elevationGain'];
    for (var i = 0; i < nums.length; i++) {
      if (typeof rec[nums[i]] === 'number') draft[nums[i]] = String(rec[nums[i]]);
    }
    // `location` has NO input on this form any more (see the details block above),
    // but it still round-trips through the draft: `save()` REPLACES the stored
    // record, so a record that stops carrying the value here would lose the
    // place the user already stored the first time they edited the name. Do not
    // "clean this up" — a new trip simply never sets it.
    draft.location = String(rec.location || '');
    draft.description = String((rec.description != null ? rec.description : rec.notes) || '');
    // `durationDays` is what the calendar actually PAINTS (`js/trip-calendar.mjs`
    // spans by it), so it wins over `endDate`. A record whose two disagree —
    // written while the form still had a Days field, where typing a start set
    // endDate to that same day — must open with the span the user sees, not
    // with a stale end that would silently shrink it to one day.
    var storedDays = Number(rec.durationDays);
    if (isFinite(storedDays) && storedDays > 0) {
      draft.endDate = _endFromStartDays(draft.startDate, storedDays) || draft.startDate;
    } else if (rec.endDate && /^\d{4}-\d{2}-\d{2}$/.test(String(rec.endDate))) {
      draft.endDate = String(rec.endDate);
    } else {
      draft.endDate = draft.startDate;
    }
    var days = _daysInclusive(draft.startDate, draft.endDate);
    if (days != null) draft.durationDays = String(days);
    return draft;
  }
  /** The English fallback for each validation key. The key alone is NOT a usable
   *  fallback: absent the dict bridge (`_t` answers the fallback) the form would
   *  print `panel.calendar.futureTripNameRequired` at the user, which is how a
   *  missing i18n entry reaches production as gibberish. */
  var FORM_ERRORS = {
    'panel.calendar.futureTripNameRequired': 'Give the trip a name.',
    'panel.calendar.futureTripDateRequired': 'Pick a start date (YYYY-MM-DD).',
    'panel.calendar.futureTripDaysInvalid': 'Days must be a number greater than 0.',
    'panel.calendar.futureTripDistanceInvalid': 'Distance must be a number 0 or greater.',
    'panel.calendar.futureTripElevationInvalid': 'Elevation gain must be a number 0 or greater.',
  };
  /** Read the typed numbers. `null` = left blank (stay unstated), `false` = typed
   *  but unusable (the form says so rather than quietly dropping it). */
  /** Which number each metric field holds: `decimal` accepts digits and ONE
   *  decimal separator (a comma is normalised to '.', because a Spanish
   *  keyboard's decimal key types ','), `digits` accepts digits only. */
  var NUMBER_FIELD_KINDS = { distanceKm: 'decimal', elevationGain: 'digits' };
  function _sanitizeNumberInput(kind, raw) {
    var s = String(raw == null ? '' : raw);
    if (kind === 'digits') return s.replace(/[^0-9]/g, '');
    s = s.replace(/,/g, '.').replace(/[^0-9.]/g, '');
    var dot = s.indexOf('.');
    // ONE separator: a second one would make the value unparsable ("4.1.5" →
    // "4.15" rather than a number the save step has to reject).
    if (dot === -1) return s;
    return s.slice(0, dot).replace(/\./g, '') + '.' + s.slice(dot + 1).replace(/\./g, '');
  }
  function _num(key, min, positive) {
    var raw = String(_fieldValue(key)).trim();
    if (!raw) return null;
    var n = Number(raw);
    if (!isFinite(n) || (positive ? n <= min : n < min)) return false;
    return n;
  }
  /** The form's own listener surface. The body is re-rendered on every state
   *  change, so the listeners live on the OVERLAY (which outlives a repaint)
   *  and delegate — never on the form element itself, which would die with the
   *  innerHTML that created it. */
  var CP_FORM_MODAL_ID = 'cp-future-trip-form';
  function _modalAvailable() {
    try {
      return typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function';
    } catch (_) { return false; }
  }
  function _formHost() {
    if (!_formOverlay || !_formOverlay.querySelector) return null;
    try { return _formOverlay.querySelector('.smc-body'); } catch (_) { return null; }
  }
  /** Re-render the form inside the LIVE modal from `_formDraft`. Returns false
   *  when there is no modal to re-render into (the caller then says so rather
   *  than pretending a repaint happened). */
  function _repaintForm() {
    _destroyFormMetricPicker();
    var host = _formHost();
    if (!host) return false;
    host.innerHTML = _formHtml();
    return true;
  }

  function _openFormMetricPicker(key) {
    if (!_formOpen || !_formOverlay) return;
    if (key !== 'distanceKm' && key !== 'elevationGain') return;
    if (_formMetricPicker && _formMetricPicker.key === key) { _destroyFormMetricPicker(); return; }
    _destroyFormMetricPicker();
    var host = _formOverlay.querySelector ? _formOverlay.querySelector('[data-cp-metric-picker-host="' + key + '"]') : null;
    if (!host) return;
    var prefix = 'cpmp-' + (key === 'distanceKm' ? 'dist' : 'elev') + '-' + Date.now();
    var current = 0;
    try {
      var raw = _fieldValue(key);
      var n = Number(String(raw == null ? '' : raw).replace(',', '.'));
      if (isFinite(n)) current = n;
    } catch (_) { current = 0; }
    var html = '';
    var initFn = null;
    var destroyFnName = '';
    var opts = {};
    if (key === 'distanceKm') {
      if (typeof window.globalGetTripDistancePickerHtml === 'function') {
        html = window.globalGetTripDistancePickerHtml({ prefix: prefix, label: _t('panel.calendar.fieldDistance', 'Distance (km)'), value: current, unit: 'km' });
      }
      initFn = window.globalInitTripDistancePicker;
      destroyFnName = 'globalDestroyTripDistancePicker';
      opts = { initial: current, value: current, unit: 'km' };
    } else {
      if (typeof window.globalGetTripElevationPickerHtml === 'function') {
        html = window.globalGetTripElevationPickerHtml({ prefix: prefix, label: _t('panel.calendar.fieldElevation', 'Elevation gain (m)'), value: current, unit: 'm' });
      }
      initFn = window.globalInitTripElevationPicker;
      destroyFnName = 'globalDestroyTripElevationPicker';
      opts = { initial: current, value: current, unit: 'm' };
    }
    if (!html || typeof initFn !== 'function') {
      try {
        var input = _formOverlay.querySelector('#cp-f-' + key);
        if (input && typeof input.focus === 'function') input.focus();
      } catch (_) {}
      return;
    }
    host.hidden = false;
    host.innerHTML = '<div class="cp-metric-picker-inner">' + html + '</div>';
    var api = null;
    try {
      api = initFn(prefix, {
        onChange: function (val) {
          var v = (val == null ? '' : String(val));
          _formDraft[key] = v;
          _setFormField(key, v);
        },
        onConfirm: function (val) {
          var v = (val == null ? '' : String(val));
          _formDraft[key] = v;
          _setFormField(key, v);
          _destroyFormMetricPicker();
        },
        onCancel: function () { _destroyFormMetricPicker(); }
      }, opts) || null;
    } catch (_) { api = null; }
    _formMetricPicker = { key: key, prefix: prefix, api: api, destroyFnName: destroyFnName };
  }
  function _focusIn(root, sel) {
    var el = root && root.querySelector ? root.querySelector(sel) : null;
    try { if (el && typeof el.focus === 'function') el.focus(); } catch (_) { /* best-effort */ }
  }
  function _destroyFormMetricPicker() {
    var mp = _formMetricPicker;
    _formMetricPicker = null;
    if (!mp) return;
    try {
      if (mp.key === 'distanceKm' && typeof window.globalDestroyTripDistancePicker === 'function') {
        window.globalDestroyTripDistancePicker(mp.prefix);
      } else if (mp.key === 'elevationGain' && typeof window.globalDestroyTripElevationPicker === 'function') {
        window.globalDestroyTripElevationPicker(mp.prefix);
      } else if (mp.api && typeof mp.api.destroy === 'function') {
        mp.api.destroy();
      }
    } catch (_) {}
    try {
      if (_formOverlay && _formOverlay.querySelector) {
        var host = _formOverlay.querySelector('[data-cp-metric-picker-host="' + mp.key + '"]');
        if (host) { host.innerHTML = ''; host.hidden = true; }
      }
    } catch (_) {}
  }
  /** Release the overlay references WITHOUT touching the shared-modal stack —
   *  used when the modal is already closing, and on unmount. */
  function _dropFormOverlay() {
    _destroyFormMetricPicker();
    if (_formObserver) {
      try { _formObserver.disconnect(); } catch (_) {}
      _formObserver = null;
    }
    if (_formOverlay) {
      try {
        _formOverlay.removeEventListener('click', _onFormClick);
        _formOverlay.removeEventListener('input', _onFormInput);
        _formOverlay.removeEventListener('change', _onFormInput);
        _formOverlay.removeEventListener('submit', _onFormSubmit);
      } catch (_) {}
    }
    _formOverlay = null;
  }
  /** The overlay closed WITHOUT going through `_closeForm` — the modal's own
   *  ✕, Escape or backdrop. The shared-modal stack sets `data-open="false"` on
   *  its way out, and that is the signal to drop this panel's form state, so
   *  the next open starts from a clean draft instead of resurrecting the last
   *  one. Idempotent with `_closeForm`, which resets the same state first. */
  function _formDismissed() {
    _formOpen = false;
    _formId = '';
    _formError = '';
    _formDraft = {};
    _dropFormOverlay();
  }
  /** Open (or re-open) the shared modal that hosts the form. Fails soft: a
   *  build without the shared-modal seam gets a toast, not a dead control. */
  function _mountFormModal() {
    if (!_modalAvailable()) {
      _toast(_t('panel.calendar.futureTripUnavailable', 'Future trips are unavailable right now — reopen the app and try again.'), 'warn');
      return false;
    }
    _dropFormOverlay();
    var overlay = null;
    try {
      overlay = window.globalShowSharedModal({
        id: CP_FORM_MODAL_ID,
        icon: '✈️',
        title: _formTitle(),
        localMount: true,
        // A half-written plan is worth keeping, so the backdrop does not
        // dismiss: a stray click outside the card cannot silently throw it
        // away. ✕, Escape and Cancel still close it.
        noBackdropClose: true,
        bodyHtml: _formHtml(),
      });
    } catch (err) {
      // The reason must not vanish: this catch is what turned a `ReferenceError`
      // in the form's body builder into a toast that told the user nothing (and
      // sent them to reboot the app). console.warn is a sanctioned seam
      // (AGENTS.md §4.5); the toast still tells the user the truth about state.
      try { console.warn('[CalendarPanel] future-trip form could not mount:', err); } catch (_) { /* no console */ }
      overlay = null;
    }
    if (!overlay) {
      _toast(_t('panel.calendar.futureTripUnavailable', 'Future trips are unavailable right now — reopen the app and try again.'), 'warn');
      return false;
    }
    _formOverlay = overlay;
    try {
      overlay.addEventListener('click', _onFormClick);
      overlay.addEventListener('input', _onFormInput);
      // `change` too: a <select> and a date input both fire `input` in modern
      // browsers but `change` is the one every engine guarantees, and the draft
      // must not lose a field the user picked from a list.
      overlay.addEventListener('change', _onFormInput);
      // `submit` bubbles from the <form> up to the overlay, so binding it here
      // covers every re-render of the body without rebinding per paint.
      overlay.addEventListener('submit', _onFormSubmit);
    } catch (_) { /* a stub overlay without listeners still renders the form */ }
    // Any way the modal closes that is not ours: resync this panel's state.
    if (typeof MutationObserver === 'function') {
      try {
        _formObserver = new MutationObserver(function () {
          if (!_formOverlay) return;
          try {
            if (_formOverlay.getAttribute && _formOverlay.getAttribute('data-open') === 'false') _formDismissed();
          } catch (_) { /* the node is gone */ }
        });
        _formObserver.observe(overlay, { attributes: true, attributeFilter: ['data-open'] });
      } catch (_) { /* no observer in this environment */ }
    }
    return true;
  }
  function _basePlannedId(ref) {
    if (!ref) return '';
    if (typeof ref === 'object') {
      if (ref.baseId) return String(ref.baseId);
      if (ref.trip && (ref.trip.id || ref.trip.tripId || ref.trip._id)) return String(ref.trip.id || ref.trip.tripId || ref.trip._id);
      if (ref.id) return String(ref.id).split('@occ@')[0];
      return '';
    }
    return String(ref).split('@occ@')[0];
  }
  function _openForm(slot, id) {
    if (!slot) return;
    if (!_plannedAvailable()) {
      // No store bridge means no writer. Saying so is the whole point: a form
      // that collected a trip and then had nowhere to put it would be worse than
      // a control that refuses.
      _toast(_t('panel.calendar.futureTripUnavailable', 'Future trips are unavailable right now \u2014 reopen the app and try again.'), 'warn');
      return;
    }
    _closePopovers();
    _formId = _basePlannedId(id);
    var existing = _formId ? _planned().get(_formId) : null;
    // An unknown id (deleted on another device between the paint and the tap)
    // opens an empty NEW trip rather than an editor for nothing.
    if (_formId && !existing) _formId = '';
    _formDraft = existing ? _draftFromRecord(existing) : _blankDraft();
    // Editing opens with the optional fields already revealed — otherwise the
    // values the user stored would look like they had vanished.
    _formDetails = !!existing;
    _formError = '';
    _formOpen = true;
    // The modal owns the form's chrome, focus trap and Escape; the panel keeps
    // the state and simply stops painting a form into the sheet body.
    if (!_mountFormModal()) {
      // No modal seam: refuse honestly rather than opening a form the user
      // could not reach or dismiss.
      _formOpen = false;
      _formId = '';
      _formDraft = {};
      return;
    }
    _paint(slot);
    // The shared modal autofocuses the first field after its open animation;
    // this is the fallback for a build where that seam did not fire.
    _focusIn(_formOverlay, '#cp-f-name');
  }
  function _closeForm(slot) {
    var wasOpen = _formOpen;
    _formOpen = false;
    _formId = '';
    _formError = '';
    _formDraft = {};
    _dropFormOverlay();
    try {
      if (typeof window !== 'undefined' && typeof window.globalCloseSharedModal === 'function') {
        window.globalCloseSharedModal(CP_FORM_MODAL_ID);
      }
    } catch (_) { /* the overlay is already gone */ }
    if (!wasOpen) return;
    _paint(slot);
    // Focus returns to the control that opened the form, so the keyboard is not
    // stranded on a button that no longer exists (§5.2 focus restoration). The
    // shared modal restores its own trigger too; naming the control keeps that
    // promise even when the modal closed programmatically.
    var back = _find(_slotRef || slot, '[data-cp-future]');
    try { if (back && typeof back.focus === 'function') back.focus(); } catch (_) { /* best-effort */ }
  }
  function _toggleFormDetails() {
    _formDetails = !_formDetails;
    _repaintForm();
    _focusIn(_formOverlay, '[data-cp-form-more]');
  }
  /** Build the record from the typed draft, or set `_formError` and return null.
   *  Validation lives HERE (client feedback, §5.3) as well as in the server's Zod
   *  schema (security) — the two are not alternatives. */
  function _draftRecord() {
    _normalizeDraftDates();
    var name = String(_fieldValue('name')).trim();
    if (!name) { _formError = 'panel.calendar.futureTripNameRequired'; return null; }
    var startDate = String(_fieldValue('startDate')).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) { _formError = 'panel.calendar.futureTripDateRequired'; return null; }
    var endDate = String(_fieldValue('endDate')).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) endDate = startDate;
    var days = _daysInclusive(startDate, endDate);
    if (days == null || days <= 0) days = 1;
    var km = _num('distanceKm', 0, false);
    if (km === false) { _formError = 'panel.calendar.futureTripDistanceInvalid'; return null; }
    var elev = _num('elevationGain', 0, false);
    if (elev === false) { _formError = 'panel.calendar.futureTripElevationInvalid'; return null; }

    var record = {
      name: name,
      type: _cleanTypeKey(_fieldValue('type')),
      activity: String(_fieldValue('activity')).trim(),
      startDate: startDate,
      endDate: endDate,
      durationDays: days,
    };
    if (_formId) record.id = _formId;
    if (km !== null) record.distanceKm = km;
    if (elev !== null) record.elevationGain = elev;
    // Explicit colour override. Empty means "no override" — presentation falls
    // back to the type's default colour.
    var color = String(_fieldValue('color')).trim();
    if (color) record.color = color;
    var remind = String(_fieldValue('remind')).trim();
    if (remind) record.remind = remind;
    var status = String(_fieldValue('status')).trim() || 'planned';
    if (status) record.status = status;
    var freq = String(_fieldValue('recurrence')).trim();
    if (freq) record.recurrence = { freq: freq };
    // Carried from the record, not typed: the form has no Place input, and
    // `save()` overwrites the stored record — so this is what keeps an
    // already-stored place from being erased by an unrelated edit. A NEW trip
    // pre-fills it as '' and so never writes the key.
    var place = String(_fieldValue('location')).trim();
    if (place) record.location = place;
    var description = String(_fieldValue('description')).trim();
    if (description) record.description = description;
    return record;
  }
  function _saveForm(slot) {
    if (!_plannedAvailable()) return;
    var record = _draftRecord();
    if (!record) {
      // Repaint the MODAL's body (not the sheet's) so the alert lands next to the
      // field that is wrong, and move focus onto it — a submit that silently
      // does nothing is the worst version of this form.
      if (!_repaintForm()) return;
      _focusIn(_formOverlay, '[data-cp-form-err]');
      return;
    }
    // Close BEFORE the write: the store announces the change synchronously, and
    // that announcement repaints the panel. Closing first means that paint is
    // already the finished state, so the user never sees the form flash back.
    _formOpen = false;
    _formId = '';
    _formError = '';
    _formDraft = {};
    _dropFormOverlay();
    var stored = null;
    try {
      if (typeof window !== 'undefined' && typeof window.globalCloseSharedModal === 'function') {
        window.globalCloseSharedModal(CP_FORM_MODAL_ID);
      }
      stored = _planned().save(record);
    } catch (_) { stored = null; }
    if (!stored) {
      // The store refused it (it could not normalise a name/date the form had
      // accepted — a contract break, not a user error): say so rather than
      // reporting a save that did not happen.
      _toast(_t('panel.calendar.futureTripUnavailable', 'Future trips are unavailable right now — reopen the app and try again.'), 'warn');
      return;
    }
    _reloadEvents();
    // Re-sync reminders for this trip explicitly: cancel stale schedules for the
    // base (remind removed/changed/occurrences moved), then schedule current ones
    // with feed confirmation so an explicit save confirms the reminder.
    var _savedBaseId = String((stored && (stored.id || stored.tripId)) || record.id || '');
    if (_savedBaseId) {
      _cancelCalendarRemindersForBase(_savedBaseId);
      var _savedEvents = [];
      for (var _sei = 0; _sei < _events.length; _sei++) {
        var _sev = _events[_sei];
        if (_sev && _sev.planned && String(_sev.baseId || _sev.id || '') === _savedBaseId) _savedEvents.push(_sev);
      }
      _syncCalendarReminders(_savedEvents, { confirmInFeed: true });
    }
    _paint(slot);
    _toast(_t('panel.calendar.futureTripSaved', 'Future trip saved to your calendar.'), 'success');
  }
  function _deleteForm(slot) {
    if (!_plannedAvailable() || !_formId) return;
    var id = _formId;
    _formOpen = false;
    _formId = '';
    _formError = '';
    _formDraft = {};
    _dropFormOverlay();
    try {
      if (typeof window !== 'undefined' && typeof window.globalCloseSharedModal === 'function') {
        window.globalCloseSharedModal(CP_FORM_MODAL_ID);
      }
      _cancelCalendarRemindersForBase(id);
      _planned().remove(id);
    } catch (_) { /* the store reports its own failures */ }
    _reloadEvents();
    _paint(slot);
    _toast(_t('panel.calendar.futureTripDeleted', 'Future trip deleted.'), 'info');
  }

  // ═══ Wire ═══════════════════════════════════════════════════════════════
  function _find(slot, sel) {
    try { return slot && slot.querySelector ? slot.querySelector(sel) : null; } catch (_) { return null; }
  }
  /** Repaint the FULL sheet only (body + hero). Used by paths that must not
   *  disturb the digest — a digest row tap keeps its focus this way. */
  function _paintFull(slot) {
    var body = _find(slot, '[data-cp-body]');
    if (body) body.innerHTML = _bodyHtml();
    // The hero's own numbers + chips follow the same events the body shows.
    // Re-marking it here does not disturb the search field: `_onInput` calls
    // `_paintBodyOnly`, so typing never rebuilds the hero it lives in.
    var hero = _find(slot, '[data-cp-hero]');
    if (hero) hero.innerHTML = _heroHtml();
  }

  function _paint(slot) {
    if (!slot) return;
    var cond = _find(slot, '[data-cp-cond]');
    if (cond) cond.innerHTML = _condensedInnerHtml();
    if (_find(slot, '[data-cp-body]')) { _paintFull(slot); _syncDocCloser(slot); return; }
    var host = _find(slot, '[data-cp-root]');
    if (host) host.innerHTML = _shellHtml();
    _syncDocCloser(slot);
  }
  function _paintBodyOnly(slot) {
    var body = _find(slot, '[data-cp-body]');
    if (body) body.innerHTML = _bodyHtml();
  }
  function _selectDay(slot, key) {
    _closePopovers();
    _selDay = (_selDay === key) ? '' : key;   // tapping the picked day clears it
    _paintBodyOnly(slot);
    var body = _find(slot, '[data-cp-body]');
    if (body) body.innerHTML = _bodyHtml();
  }
  /** Shut both popovers (the ⋯ menu and the month/year picker). ONE closer, so
   *  a new popover cannot forget to dismiss the other. */
  function _closePopovers() { _menuOpen = false; _pickerOpen = false; }

  // Outside-click. Registered only while a popover is open and removed the
  // moment both are shut: a document listener that outlives its popover is a
  // leak, and `unmount` drops it as a last resort.
  var _docCloser = null;
  function _syncDocCloser(slot) {
    var open = !!(_menuOpen || _pickerOpen);
    if (open && !_docCloser) {
      _docCloser = function (e) {
        var t = e && e.target;
        try {
          if (t && typeof t.closest === 'function'
            && (t.closest('.cp-menu') || t.closest('.cp-picker')
              || t.closest('[data-cp-menu]') || t.closest('[data-cp-picker]'))) return;
        } catch (_) { /* a target without closest cannot be inside the popover */ }
        _closePopovers();
        _paint(slot);
      };
      try { document.addEventListener('click', _docCloser); } catch (_) { /* no document */ }
    } else if (!open && _docCloser) {
      try { document.removeEventListener('click', _docCloser); } catch (_) {}
      _docCloser = null;
    }
  }
  function _dropDocCloser() {
    if (!_docCloser) return;
    try { document.removeEventListener('click', _docCloser); } catch (_) {}
    _docCloser = null;
  }
  /** The picker's own state: open/closed and the year it browses. It opens on
   *  the month already on screen (the user's context), not on today. */
  function _togglePicker(slot) {
    _pickerOpen = !_pickerOpen;
    if (_pickerOpen) { _menuOpen = false; _pickerYear = _cursor.y; }
    _paint(slot);
    if (_pickerOpen) _focusPicker(slot);
  }
  /** Focus the month the grid is already on (the user's context) rather than
   *  the first cell: opening a picker must not move the keyboard to January.
   *  Falls back to the first cell, then to the dialog itself. */
  function _focusPicker(slot) {
    var box = _find(slot, '[data-cp-picker-box]');
    var pick = null;
    try {
      pick = box && box.querySelector ? (box.querySelector('[data-cp-pick-month].is-on') || box.querySelector('[data-cp-pick-month]')) : null;
    } catch (_) { pick = null; }
    try {
      if (pick && typeof pick.focus === 'function') pick.focus();
      else if (box && typeof box.focus === 'function') box.focus();
    } catch (_) { /* focus is best-effort */ }
  }
  /** Hand focus back to the control that asked for a repaint. Every action below
   *  rebuilds `[data-cp-body]`, which REPLACES the buttons that live in it — so a
   *  keyboard user who pressed `›` was dropped on `<body>` with the month
   *  changed and their place lost (and the new label was never announced). Each
   *  action names the control it wants back and the freshly painted copy takes
   *  focus; a caller with no control to return to passes nothing, and the
   *  repaint is the only thing that changes. */
  function _refocusNav(slot, selector) {
    if (!selector) return;
    var el = _find(slot, selector);
    try { if (el && typeof el.focus === 'function') el.focus(); } catch (_) { /* focus is best-effort */ }
  }
  /** Bring the cursor's own month section of the AGENDA into view. In this view
   *  the trips are one long run of month sections, so a step is a jump between
   *  them: the list keeps every trip. The cursor month can hold no trip at all —
   *  the jump then lands on the next section ahead of it, or on the last one
   *  when every trip is behind the cursor, so the step always moves somewhere. */
  function _jumpAgendaToCursor(slot) {
    if (_view !== 'agenda') return;
    var sections = null;
    try { sections = (slot && slot.querySelectorAll) ? slot.querySelectorAll('[data-cp-agenda-month]') : null; } catch (_) { sections = null; }
    if (!sections || !sections.length) return;
    var key = _cursor.y + '-' + _pad2(_cursor.m + 1);
    var target = null;
    for (var i = 0; i < sections.length; i++) {
      // Zero-padded `YYYY-MM` keys compare as strings, which is also the order
      // the list is already painted in (soonest first).
      if ((sections[i].getAttribute('data-cp-agenda-month') || '') >= key) { target = sections[i]; break; }
    }
    if (!target) target = sections[sections.length - 1];
    try { target.scrollIntoView({ block: 'start', inline: 'nearest' }); }
    catch (_) { try { target.scrollIntoView(); } catch (_) { /* no scrolling available */ } }
  }
  /** Everything a nav action owes the user once the repaint is done: the control
   *  they pressed keeps focus, and in agenda mode the month they moved to comes
   *  into view. ONE seam, so a new nav action cannot remember one and forget the
   *  other. */
  function _settleNav(slot, refocus) {
    _refocusNav(slot, refocus);
    _jumpAgendaToCursor(slot);
  }
  /** Jump the grid to a month of the browsed year and close the picker. The
   *  picked day is cleared: it belonged to the month the user just left. */
  function _pickMonth(slot, m) {
    if (!(m >= 0 && m <= 11)) return;
    _closePopovers();
    _cursor = { y: _pickerYear, m: m };
    // The week cursor follows the pick, so a month chosen from the WEEK view
    // lands on the week containing that month's first day rather than leaving
    // the week view showing a month it no longer agrees with.
    _cursorDay = _weekStartMs(new Date(_cursor.y, _cursor.m, 1).getTime());
    _selDay = '';
    _writeState();
    _paint(slot);
    // The picker's cell is gone with the dialog: focus returns to the button
    // that opened it, the same control Escape hands back.
    _settleNav(slot, '[data-cp-picker]');
  }
  function _goMonth(slot, delta, refocus) {
    // In the week view the arrows step a WEEK, not a month. The control is the
    // same two buttons and the unit follows the view — which is why their
    // `title`/`aria-label` are resolved per view in `_monthNavHtml`.
    if (_view === 'week') { _goWeek(slot, delta, refocus); return; }
    var y = _cursor.y, m = _cursor.m + delta;
    while (m < 0) { m += 12; y--; }
    while (m > 11) { m -= 12; y++; }
    _closePopovers();
    _cursor = { y: y, m: m };
    _selDay = '';
    _writeState();
    _paint(slot);
    _settleNav(slot, refocus);
  }
  function _goToday(slot, refocus) {
    var now = new Date();
    _closePopovers();
    _cursor = { y: now.getFullYear(), m: now.getMonth() };
    _cursorDay = _weekStartMs(_todayMs());
    _pickerYear = _cursor.y;
    _selDay = _dayKey(_todayMs());
    _writeState();
    _paint(slot);
    _settleNav(slot, refocus);
  }
  /** Step the week cursor by whole weeks. Local calendar arithmetic
   *  (`new Date(y, m, d + 7n)`) rather than `+ 7 * 86400000`: adding a fixed 24h
   *  to a local midnight lands on 23:00/01:00 across a DST boundary, and the
   *  cursor would then drift a day a week. */
  function _goWeek(slot, delta, refocus) {
    var d = new Date(_cursorDay);
    var next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta * 7);
    _closePopovers();
    _cursorDay = new Date(next.getFullYear(), next.getMonth(), next.getDate()).getTime();
    // The MONTH cursor follows the week, or the two would disagree: switching to
    // the month view from a week in November would otherwise open October.
    _cursor = { y: new Date(_cursorDay).getFullYear(), m: new Date(_cursorDay).getMonth() };
    _pickerYear = _cursor.y;
    _selDay = '';
    _writeState();
    _paint(slot);
    _settleNav(slot, refocus);
  }
  /** Cycle month → week → agenda → month. A third view makes a two-state flip
   *  the wrong control: with three destinations a toggle cannot name what the
   *  next press does, so the label lists them in the order they cycle. */
  function _toggleView(slot) {
    _closePopovers();
    _view = (_view === 'month') ? 'week' : (_view === 'week' ? 'agenda' : 'month');
    // Entering the week view from the month: start on the week the cursor month
    // is in, not on today — otherwise stepping months then switching views
    // throws the read away.
    if (_view === 'week') {
      var c = new Date(_cursorDay);
      var cm = _cursor;
      if (c.getFullYear() !== cm.y || c.getMonth() !== cm.m) {
        _cursorDay = _weekStartMs(new Date(cm.y, cm.m, 1).getTime());
      }
    }
    _writeState();
    _paint(slot);
    // Switching INTO the agenda lands on the month the grid was showing, rather
    // than at the top of a list that may start years earlier.
    _jumpAgendaToCursor(slot);
  }
  function _setStatus(slot, status) {
    _closePopovers();
    if (status === 'all') {
      _status = ['all'];
      _sourceFilter = 'all';
      _searchScope = 'all';
    } else if (status === 'past' || status === 'current' || status === 'future') {
      // Multi-select: toggle the chosen status bucket. "All" is cleared when any
      // specific status is selected; clearing the last specific status restores "All".
      var next = _statusIsAll() ? [] : _status.slice();
      var idx = next.indexOf(status);
      if (idx === -1) next.push(status); else next.splice(idx, 1);
      _status = next.length ? next : ['all'];
      if (_searchScope === 'undated') _searchScope = 'all';
    }
    _writeState();
    _paint(slot);
  }
  function _setSourceFilter(slot, source) {
    _closePopovers();
    _sourceFilter = (_sourceFilter === source) ? 'all' : source;
    _writeState();
    _paint(slot);
  }
  function _setScope(slot, scope) {
    _closePopovers();
    _searchScope = scope;
    // Undated trips carry no status, so they cannot be Past/Current/Upcoming.
    // Asking for Undated is asking to see them, so clear the status filter
    // rather than answering with an empty calendar.
    if (scope === 'undated') _status = 'all';
    // Clearing the search text when switching to a scope keeps the result set
    // predictable: scope + leftover search text could otherwise show nothing.
    _search = '';
    _writeState();
    _paint(slot);
  }
  function _eventById(id) {
    for (var i = 0; i < _events.length; i++) if (_events[i].id === id) return _events[i];
    return null;
  }
  function _toast(msg, kind) {
    try { if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind || 'info'); } catch (_) {}
  }
  function _viewEventInTripHistory(ev) {
    if (!ev || !ev.trip) return;
    var trip = ev.trip;
    try {
      var inspector = window.globalRightInspector;
      // Close this panel's surface context if needed, then open Trip History
      // in the inspector rail (fullscreen) and open this trip's journal detail.
      // Avoid globalShowPanel('history'): it opens Trip History as a modal.
      try { if (inspector && typeof inspector.closeSubPanel === 'function') inspector.closeSubPanel(); } catch (_) {}
      try {
        var CP = window.CalendarPanel;
        if (CP && typeof CP.unmount === 'function' && _slotRef) {
          // no-op for view; keep panel mounted
        }
      } catch (_) {}
      var openedHistory = false;
      if (inspector) {
        try { if (typeof inspector.open === 'function') inspector.open(); } catch (_) {}
        if (typeof inspector.mountPanel === 'function') {
          try { openedHistory = !!inspector.mountPanel('trip-history', null, { fullscreen: true }); } catch (_) { openedHistory = false; }
        }
      }
      var openJournalDetail = function () {
        try {
          var wrapper = null;
          if (typeof document !== 'undefined') {
            wrapper = document.querySelector('#sheet-trip-history.rail-sheet-wrapper')
              || (inspector && inspector.container && inspector.container.closest
                ? inspector.container.closest('.rail-sheet-wrapper')
                : null)
              || document.querySelector('.rail-sheet-wrapper');
          }
          if (wrapper && wrapper.classList) wrapper.classList.add('fullscreen');
        } catch (_) {}
        try {
          var insp = window.globalRightInspector;
          var opened = false;
          if (insp && typeof insp.openSubPanel === 'function') {
            try {
              opened = !!insp.openSubPanel('journal', {
                title: _t('widget.trip.detailsTitle', 'Trip Details'),
                icon: (typeof window !== 'undefined' && window.globalIconSpan ? window.globalIconSpan('svgBook') : '📓'),
                props: { mode: 'summary', readOnly: true, trip: trip }
              });
            } catch (_) { opened = false; }
          }
          if (!opened) _openTripDetail(ev);
        } catch (_) { _openTripDetail(ev); }
      };
      setTimeout(openJournalDetail, openedHistory ? 120 : 180);
    } catch (_) { _openTripDetail(ev); }
  }
  function _resumeEvent(ev) {
    if (!ev) return;
    var goDeployed = function () {
      try {
        // Resume the actively running trip in the app's Active Trip mode.
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('deployed');
          return true;
        }
      } catch (_) {}
      return false;
    };
    if (goDeployed()) {
      // Close the calendar surface (especially full panel) so the active trip view is visible.
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
          window.globalRightInspector.closeSubPanel();
        }
      } catch (_) {}
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
      } catch (_) {}
      return;
    }
    _openTripDetail(ev);
  }
  /** A listed trip opens the ONE shared trip detail — `_sharedPanel.openTripDetail`
   *  (the documented builder plus its Add-to-calendar / Share / Replan actions),
   *  the same surface HistoryPanel's rows open. The panel already holds the trip
   *  record (`ev.trip`), so it hands that over rather than inventing a second
   *  detail view. The read-only journal summary is the last resort, exactly as
   *  it is for HistoryPanel — a row that does nothing is a dead control. */
  function _openTripDetail(ev) {
    if (!ev || !ev.trip) return;
    var opts = {};
    try {
      var cls = _classify(ev, _todayMs());
      var evIsActive = _isActiveTripEvent(ev);
      opts.isLogged = !ev.planned;
      opts.isActive = !!evIsActive;
      if (evIsActive) opts.isLogged = false; // active/running trip: prioritize resume/current UX over logged-history classification
      if (ev.planned) {
        opts.sourcePlannedTripId = String(ev.baseId || (ev.trip && (ev.trip.id || ev.trip.tripId || ev.trip._id)) || '').split('@occ@')[0];
        if (ev.occurrenceKey) opts.sourceOccurrenceDate = String(ev.occurrenceKey);
      }
      // Planned store events remain editable/deletable even if their date has passed (e.g. to reschedule/correct),
      // but a trip currently in progress (actively running) should be resumed rather than edited here.
      // Logged/history items are never editable here.
      var canEdit = !!(ev.planned && !evIsActive && ((cls === 'future' || cls === 'today' || cls === 'past' || cls === 'missed') && cls !== 'current'));
      if (canEdit) {
        opts.canEdit = true;
        opts.onEdit = function () {
          try {
            var insp = (typeof window !== 'undefined' && window.globalRightInspector) || null;
            if (insp && typeof insp.closeSubPanel === 'function') insp.closeSubPanel();
          } catch (_) {}
          _openForm(_slotRef, ev, 'edit');
        };
      }
      if (ev.planned) {
        opts.canDelete = true;
        opts.onDelete = function (trip) {
          try {
            var id = String((trip && (trip.id || trip.tripId || trip._id)) || (ev && (ev.baseId || ev.id || ev.trip && (ev.trip.id || ev.trip.tripId || ev.trip._id))) || '').split('@occ@')[0];
            var PT = _planned();
            if (id && PT && typeof PT.remove === 'function') PT.remove(id);
            var insp = (typeof window !== 'undefined' && window.globalRightInspector) || null;
            if (insp && typeof insp.closeSubPanel === 'function') insp.closeSubPanel();
            _reloadEvents();
            _paint(_slotRef);
            _toast(_t('panel.calendar.futureTripDeleted', 'Future trip deleted.'), 'info');
          } catch (_) { /* best-effort */ }
        };
      }
    } catch (_) { opts = {}; }
    try {
      if (_S && typeof _S.openTripDetail === 'function' && _S.openTripDetail(ev.trip, opts)) return;
    } catch (_) { /* the detail view reports its own failures */ }
    try {
      var insp = (typeof window !== 'undefined' && window.globalRightInspector) || null;
      if (insp && typeof insp.openSubPanel === 'function') {
        insp.openSubPanel('journal', {
          title: _t('widget.trip.detailsTitle', 'Trip Details'),
          icon: '\uD83D\uDCD3',
          props: { mode: 'summary', readOnly: true, trip: ev.trip },
        });
      }
    } catch (_) { /* no detail surface on this host — the row still lists the trip */ }
  }
  function _exportTrip(id) {
    var ev = _eventById(id);
    var TC = (typeof window !== 'undefined' && window.TripCalendar) || null;
    if (!ev || !TC || typeof TC.addToCalendar !== 'function') return;
    var how = null;
    try { how = TC.addToCalendar(ev.trip); } catch (_) { how = null; }
    if (!how) _toast(_t('panel.calendar.exportFailed', 'This trip has no usable start date to export.'), 'warn');
  }
  function _exportUpcoming() {
    var TC = (typeof window !== 'undefined' && window.TripCalendar) || null;
    if (!TC || typeof TC.downloadIcs !== 'function') return;
    var today = _todayMs();
    var n = 0;
    for (var i = 0; i < _events.length; i++) {
      if (_classify(_events[i], today) === 'past') continue;
      try { if (TC.downloadIcs(_events[i].trip)) n++; } catch (_) { /* one bad trip must not stop the rest */ }
    }
    _toast(n
      ? _t('panel.calendar.exported', 'Exported {n} upcoming trip(s) as .ics.').replace('{n}', String(n))
      : _t('panel.calendar.exportNothing', 'No upcoming trip to export.'), n ? 'success' : 'info');
  }
  /** The panel's OWN layout rules, read from the inlined `#cp-css` block.
   *
   *  The print document is a NEW window: it inherits nothing from the app. This
   *  panel's layout — `.cp-grid`, `.cp-week-cells`, `.cp-day` … — lives in
   *  CalendarPanel.css, which index-shell.html inlines as `<style id="cp-css">`.
   *  A popup written with only a handful of print overrides therefore stacked
   *  every day as a block instead of drawing the seven-column grid — the
   *  "print calendar looks broken" report. Reading the sheet the app is already
   *  using keeps screen and PDF in step. A host without it (a bare test
   *  sandbox) gets the two declarations the grid actually needs. */
  function _panelCss() {
    try {
      var doc = (typeof window !== 'undefined' && window.document) || null;
      var el = doc && typeof doc.getElementById === 'function' ? doc.getElementById('cp-css') : null;
      if (el && typeof el.textContent === 'string' && el.textContent.trim()) return el.textContent;
    } catch (_) { /* no host sheet — the fallback below still lays out the grid */ }
    return [
      '.cp-grid { display: flex; flex-direction: column; gap: 2px; }',
      '.cp-dow, .cp-week-cells { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; }',
    ].join('\n');
  }
  /** A standalone print document carrying ONLY the calendar panel (no shell
   *  chrome). The old `window.print()` printed the whole app page — header,
   *  nav, sidebars — which squeezed the calendar into nothing and produced a
   *  blank-looking PDF. */
  function _printHtml() {
    var panel = _shellHtml();
    var monthLabel = _cursor ? _monthLabel(_cursor.y, _cursor.m) : '';
    // The document title becomes the default "Save as PDF" filename, so it
    // names the month being printed instead of every export being "Calendar".
    var title = _t('panel.calendar.title', 'Calendar') + (monthLabel ? ' — ' + monthLabel : '');
    var lang = 'en';
    try {
      var doc = (typeof window !== 'undefined' && window.document) || null;
      var rootLang = doc && doc.documentElement && doc.documentElement.lang;
      if (rootLang) lang = rootLang;
    } catch (_) { /* keep the English fallback */ }
    var css = [
      _panelCss(),
      // The popup's screen view IS the sheet of paper about to be saved, so the
      // print palette is applied here rather than waiting for @media print.
      'html, body { background: #fff; }',
      // The print document is a bare popup: no tokens, no @font-face list of
      // its own, so it names the ONE shipped face and lets the platform generic
      // cover the rest. "Segoe UI" / Roboto are installed on some machines and
      // absent on others — the sheet would change shape by OS (font gate).
      'body { margin: 0; font-family: "Inter", system-ui, -apple-system, sans-serif; font-size: 12px; }',
      '.cp-panel { background: #fff; color: #000; }',
      '.cp-panel * { color: #000 !important; border-color: #000 !important; }',
      // The shell renders BOTH the condensed digest and the full view; on
      // screen the sheet's `.fullscreen` class swaps them. A printout has no
      // wrapper to add that class to, so it chose nothing and printed the
      // digest above the calendar. Pick the full view explicitly.
      '.cp-panel [data-cp-cond] { display: none !important; }',
      '.cp-panel .sheet-full-only { display: block !important; }',
      '.cp-hero-acts, .cp-hero-tools, .cp-chips, .cp-offline, .cp-menu-wrap, .cp-daypanel,',
      '.cp-form, .cp-nav, .cp-picker, .cp-view-toggle, .cp-search { display: none !important; }',
      '.cp-hero { background: none !important; border: none !important; margin: 0 0 10px 0 !important; padding: 0 !important; }',
      '.cp-hero-title { font-size: 18px; font-weight: bold; }',
      '.cp-hero-sub { font-size: 12px; }',
      '.cp-body { padding: 4px 0 0 0 !important; }',
      '.cp-grid { gap: 2px; }',
      '.cp-dow, .cp-week-cells { gap: 2px; }',
      '.cp-day { min-height: 70px; padding: 3px; border: 1px solid #000; background: #fff; page-break-inside: avoid; }',
      '.cp-day-num { color: #000 !important; font-size: 12px; font-weight: bold; }',
      '.cp-day.is-today { border: 2px solid #000; }',
      '.cp-day.is-out { opacity: 0.3; }',
      '.cp-pill { display: inline-block !important; border: 1px solid #000 !important; background: #fff !important; color: #000 !important; font-size: 10px; padding: 1px 4px; margin: 1px; }',
      '.cp-pill-dot { display: none !important; }',
      '.cp-span { display: inline-block !important; border: 1px solid #000 !important; background: #fff !important; color: #000 !important; font-size: 10px; padding: 1px 2px; }',
      '.cp-span-nm { color: #000 !important; }',
      '.cp-week { gap: 2px; }',
      '.cp-week-cells--tall .cp-day { min-height: 150px; }',
      '.cp-grid--week .cp-week-cells--tall .cp-day { min-height: 180px; }',
      // Agenda rows are the view in agenda mode; the old print sheet hid them
      // unconditionally, so "Print calendar" from the agenda printed a title
      // and nothing else.
      '.cp-agenda { display: block !important; }',
    ].join('\n');
    return '<!DOCTYPE html><html lang="' + _escAttr(lang) + '"><head><meta charset="utf-8"><title>'
      + _esc(title) + '</title>'
      + '<style>' + css + '</style>'
      + '</head><body>' + panel + '</body></html>';
  }
  /** Hand the document to the app's ONE print owner (`PrintExport`,
   *  js/print-export.mjs): it waits for the popup's assets to settle before
   *  firing `print()` (early firing is what produced blank PDFs) and falls
   *  back to a hidden same-tab iframe when pop-ups are blocked. A failure is
   *  reported through a toast instead of the old silent no-op. */
  function _openPrintPopup() {
    var PE = (typeof window !== 'undefined') ? window.PrintExport : null;
    if (!PE || typeof PE.openCalendarPdf !== 'function') {
      _toast(_t('panel.calendar.printUnavailable', 'Printing is unavailable in this build.'), 'warn');
      return;
    }
    var opened = false;
    try { opened = PE.openCalendarPdf(_printHtml()) === true; } catch (_) { opened = false; }
    if (!opened) {
      _toast(_t('panel.calendar.printBlocked', 'Your browser blocked the print window. Allow pop-ups for this site, then try again.'), 'warn');
    }
  }
  /** The shared create gate + the designer's own mount seam (see the header):
   *  the calendar opens the designer ON THE DAY THE USER CLICKED and writes no
   *  draft of its own. */
  function _planTrip(dayKey) {
    var run = function () {
      try {
        if (typeof window !== 'undefined' && window.globalShellMode && typeof window.globalShellMode.set === 'function') {
          window.globalShellMode.set('designing');
        }
      } catch (_) { /* no shell bridge — the mount below is still attempted */ }
      var go = function () {
        try {
          var canvas = document.getElementById('shell-canvas');
          if (canvas && typeof window.globalMountTripDesignerView === 'function') {
            window.globalMountTripDesignerView(canvas, dayKey ? { startDateOverride: dayKey } : {});
          }
        } catch (_) { /* the designer reports its own failures */ }
      };
      try { setTimeout(go, 50); } catch (_) { go(); }
    };
    if (typeof window !== 'undefined' && typeof window.globalConfirmTripCreation === 'function') {
      window.globalConfirmTripCreation(run);
    } else {
      run();
    }
  }
  function _onClick(e) {
    var target = (e && e.target) || null;
    if (!target || typeof target.closest !== 'function') return;
    var slot = this;
    var hit = function (sel) { return target.closest(sel); };
    var el;
    if ((el = hit('[data-cp-cond-trip]'))) { _openCondTrip(slot, el.getAttribute('data-cp-cond-trip')); return; }
    // In production the shared wiring (`_S.wireOpenFullBtn`, `_wireOpenFull`)
    // owns this CTA; this branch is the honest fallback for a sandbox or a
    // build without that helper, so the button is never a dead control.
    if (hit('#cp-open-full')) { _revealFull(slot); return; }
    // The nav's own controls: the label opens the month/year picker, the
    // guillemets step a YEAR, the chevrons a month, and Today is always one tap
    // away rather than buried in the ⋯ menu.
    if (hit('[data-cp-picker]')) { _togglePicker(slot); return; }
    if ((el = hit('[data-cp-pick-month]'))) { _pickMonth(slot, Number(el.getAttribute('data-cp-pick-month'))); return; }
    if ((el = hit('[data-cp-pick-year]'))) {
      _pickerYear += Number(el.getAttribute('data-cp-pick-year')) || 0;
      _paint(slot);
      _focusPicker(slot);
      return;
    }
    if (hit('[data-cp-pick-today]')) { _goToday(slot, '[data-cp-picker]'); return; }
    if ((el = hit('[data-cp-menu]'))) { _menuOpen = !_menuOpen; if (_menuOpen) _pickerOpen = false; _paint(slot); return; }
    if (hit('[data-cp-toggle]')) { _toggleView(slot); return; }
    if (hit('[data-cp-today]')) { _goToday(slot, '[data-cp-today]'); return; }
    if (hit('[data-cp-sync-garmin]')) { _menuOpen = false; _syncGarmin(slot, { auto: false }); return; }
    if (hit('[data-cp-export]')) { _menuOpen = false; _exportUpcoming(); _paint(slot); return; }
    if (hit('[data-cp-print]')) { _menuOpen = false; _paint(slot); _openPrintPopup(); return; }
    if (hit('[data-cp-prev]')) { _goMonth(slot, -1, '[data-cp-prev]'); return; }
    if ((el = hit('[data-cp-next]'))) { _goMonth(slot, 1, '[data-cp-next]'); return; }
    if ((el = hit('[data-cp-status]'))) { _setStatus(slot, el.getAttribute('data-cp-status')); return; }
    if ((el = hit('[data-cp-source]'))) { _setSourceFilter(slot, el.getAttribute('data-cp-source')); return; }
    if ((el = hit('[data-cp-day-pick]'))) {
      // Quick-add: tapping an EMPTY day cell (no visible trips that day) opens
      // the future-trip form pre-filled with the tapped date. A cell that holds
      // trips still selects the day so the day panel lists them.
      var dayKey = el.getAttribute('data-cp-day-pick');
      var dayMs = _dayKeyToMs(dayKey);
      if (_plannedAvailable() && _eventsOnDay(dayMs, _visibleEvents()).length === 0) {
        _selDay = dayKey;
        _openForm(slot, '');
        return;
      }
      _selectDay(slot, dayKey);
      return;
    }
    if ((el = hit('[data-cp-export-trip]'))) { _exportTrip(el.getAttribute('data-cp-export-trip')); return; }
    if ((el = hit('[data-cp-resume-trip]'))) { _resumeEvent(_eventById(el.getAttribute('data-cp-resume-trip'))); return; }
    if ((el = hit('[data-cp-view-history-trip]'))) { _viewEventInTripHistory(_eventById(el.getAttribute('data-cp-view-history-trip'))); return; }
    // A listed trip (agenda row, day-panel row) opens the SHARED trip detail.
    if ((el = hit('[data-cp-open-trip]'))) { _openTripDetail(_eventById(el.getAttribute('data-cp-open-trip'))); return; }
    if ((el = hit('[data-cp-trip]'))) {
      // A pill inside a day cell picks that day: the pill is one line of text in
      // a 7-column grid, so the day it belongs to is the honest target — and the
      // day panel's own row is where that trip's detail is one press away.
      var cell = el.closest('[data-cp-day]');
      if (cell) _selectDay(slot, cell.getAttribute('data-cp-day'));
      return;
    }
    // NOTE: there is no `[data-cp-add]` target any more — the hero and the empty
    // state offer ONE create control (the future-trip form). The designer is
    // still reachable through `props.openAdd` below, which is how the widget's
    // "Add Trip" CTA mounts this panel with the add flow already running.
    // The future-trip form: open it (new or editing), toggle its optional
    // fields, close it, or delete the plan it is showing.
    if (hit('[data-cp-future]')) { _openForm(slot, ''); return; }
    if ((el = hit('[data-cp-edit-trip]'))) { _openForm(slot, el.getAttribute('data-cp-edit-trip')); return; }
  }
  /** The form's OWN delegated handlers, bound to the modal overlay rather than
   *  the panel slot: the form lives in a body-level dialog, so a listener on the
   *  sheet would never see its clicks. Same match order as `_onClick`, narrowed
   *  to the three controls that only exist inside the dialog. */
  function _onFormClick(e) {
    var target = (e && e.target) || null;
    if (!target || typeof target.closest !== 'function') return;
    var pickBtn = target.closest('[data-cp-metric-picker]');
    if (pickBtn) {
      try { e.preventDefault(); } catch (_) {}
      _openFormMetricPicker(String(pickBtn.getAttribute('data-cp-metric-picker') || ''));
      return;
    }
    if (target.closest('[data-cp-form-more]')) { _toggleFormDetails(); return; }
    if (target.closest('[data-cp-form-cancel]')) { _closeForm(_slotRef); return; }
    if (target.closest('[data-cp-form-delete]')) { _deleteForm(_slotRef); return; }
  }
  function _onFormInput(e) {
    var target = (e && e.target) || null;
    if (!target || typeof target.hasAttribute !== 'function') return;
    // ONE source: the number is typed into a `data-cp-field` input. The old
    // `data-cp-range` tracks are retired (the ▾ picker is the stepped control),
    // so there is no second control left to keep in step.
    if (!target.hasAttribute('data-cp-field')) return;
    var key = target.getAttribute('data-cp-field');
    if (!key) return;
    var raw = String(target.value == null ? '' : target.value);
    // Distance and Elevation gain are plain TEXT inputs (a number input's
    // spinners fight the pill, and its value is read back as '' for a
    // just-typed "4."), so the keyboard can still deliver letters. They are
    // numbers: clean the value here so the field never shows one, and put the
    // caret back on the same side of what is left.
    var numericKind = NUMBER_FIELD_KINDS[key];
    if (numericKind) {
      var cleaned = _sanitizeNumberInput(numericKind, raw);
      if (cleaned !== raw) {
        var caret = (typeof target.selectionStart === 'number') ? target.selectionStart : raw.length;
        var keptBefore = _sanitizeNumberInput(numericKind, raw.slice(0, caret)).length;
        try {
          target.value = cleaned;
          if (typeof target.setSelectionRange === 'function') target.setSelectionRange(keptBefore, keptBefore);
        } catch (_) { /* a stub field ignores it */ }
        raw = cleaned;
      }
    }
    // The value this field held BEFORE the edit. Moving a start date has to
    // move the span the record already had, which needs the old start.
    var previousValue = String(_formDraft[key] == null ? '' : _formDraft[key]);
    // Keep the value in the draft, and do NOT repaint: the repaint is what would
    // drop the caret mid-word; the draft is what makes the next repaint (a
    // toggle, a save error) lossless.
    _formDraft[key] = raw;
    // Keep end date >= start date and durationDays in sync for compatibility.
    if (key === 'startDate') {
      var end = String(_fieldValue('endDate')).trim();
      var hadEnd = /^\d{4}-\d{2}-\d{2}$/.test(end);
      // The span the record HAD before this keystroke. Keeping the old end date
      // when the start moves turned a 2-day trip into "tomorrow → next week"
      // (user report): a moved start MOVES the span, it does not stretch it.
      var span = hadEnd ? _daysInclusive(previousValue, end) : null;
      if (raw && hadEnd && span && span > 0 && /^\d{4}-\d{2}-\d{2}$/.test(previousValue)) {
        _formDraft.endDate = _endFromStartDays(raw, span) || end;
        _setFormField('endDate', _formDraft.endDate);
      } else if (raw && (!hadEnd || end < raw)) {
        // No end yet (a new plan) or the first end that makes sense: one day.
        _formDraft.endDate = raw;
        _setFormField('endDate', raw);
      }
      var days = _daysInclusive(_formDraft.startDate, _formDraft.endDate);
      if (days != null) _formDraft.durationDays = String(days);
    } else if (key === 'endDate') {
      var start = String(_fieldValue('startDate')).trim();
      if (raw && /^\d{4}-\d{2}-\d{2}$/.test(start) && raw < start) {
        _formDraft.startDate = raw;
        _setFormField('startDate', raw);
      }
      var days2 = _daysInclusive(_formDraft.startDate, _formDraft.endDate);
      if (days2 != null) _formDraft.durationDays = String(days2);
    }
    // The colour preview follows the select without a repaint: a repaint would
    // rebuild the very control the user just changed.
    if (key === 'color' || key === 'type') _syncColorPreview(_fieldValue('color') || _typeDefaultColor(_fieldValue('type')));
  }
  /** Point the colour field's swatch at the value in the select. Decorative:
   *  the option text is what names the colour. */
  function _syncColorPreview(raw) {
    var dot = _find(_formOverlay, '[data-cp-color-preview]');
    if (!dot) return;
    try { dot.className = 'cp-color-dot ' + (_colorClass({ color: raw }) || 'cp-color-dot--none'); } catch (_) { /* a stub element ignores it */ }
  }
  /** Write the draft's value into the field's TEXT control (the slider was used). */
  function _setFormField(key, raw) {
    var field = _find(_formOverlay, '[data-cp-field="' + key + '"]');
    try { if (field) field.value = raw; } catch (_) { /* a stub field ignores it */ }
  }
  /** The form is a real `<form>`, so the save is a `submit` — which is what gives
   *  Enter in any field the same meaning as pressing Save, rather than the
   *  browser's default (a page GET that would reload the shell). */
  function _onFormSubmit(e) {
    var target = (e && e.target) || null;
    if (!target || typeof target.hasAttribute !== 'function' || !target.hasAttribute('data-cp-form')) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    _saveForm(_slotRef);
  }
  /** The sheet's only field is the calendar's own search box; the trip form
   *  answers to `_onFormInput` inside its dialog. */
  function _onInput(e) {
    var target = (e && e.target) || null;
    if (!target || !target.hasAttribute) return;
    if (!target.hasAttribute('data-cp-search')) return;
    _search = String(target.value || '').trim().toLowerCase();
    _paintBodyOnly(this);
  }
  /** Enter/Space on a digest row. The rows are `role="button"` + tabindex, so
   *  they must answer the keyboard the way the click handler answers the
   *  pointer (§5.2) — a div that only responds to taps is not a button. */
  function _onKeydown(e) {
    var target = (e && e.target) || null;
    if (!target || typeof target.closest !== 'function') return;
    var key = e && e.key;
    // Escape closes whichever popover is open and hands focus back to the
    // control that opened it — a dialog must not strand the keyboard (§5.2).
    if (key === 'Escape' || key === 'Esc') {
      // The form closes FIRST: it is the surface that holds typed input, and it
      // deliberately does not close on an outside click (that would discard a
      // half-written plan) — so Escape is its documented way out. (The modal's
      // own Escape handler covers the same key once focus is inside the dialog;
      // this branch is what closes it from the sheet behind.)
      if (_formOpen) { _closeForm(this); return; }
      if (!_menuOpen && !_pickerOpen) return;
      var wasPicker = _pickerOpen;
      _closePopovers();
      _paint(this);
      var back = _find(this, wasPicker ? '[data-cp-picker]' : '[data-cp-menu]');
      try { if (back && typeof back.focus === 'function') back.focus(); } catch (_) { /* best-effort */ }
      return;
    }
    if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
    var el = target.closest('[data-cp-cond-trip]');
    if (!el) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    _openCondTrip(this, el.getAttribute('data-cp-cond-trip'));
  }

  // ═══ Panel contract ═════════════════════════════════════════════════════
  /**
   * @param {Element} slot
   * @param {object} [props] — `{ openAdd: true }` runs the add flow right after
   *   the first render. The dashboard widget's empty state asks for exactly
   *   that ("plan one"), and routing it through THIS panel is what keeps one
   *   creation path: the same `globalConfirmTripCreation` gate and the same
   *   designer mount seam, not a widget-local second one.
   */
  /** The month on screen, defaulted to the current one. `mount` used to be the
   *  only place that filled this in, so `getContent()` — the shared-modal and
   *  inspector fallback — threw on a month view before any mount
   *  (`_monthCells(_cursor.y …)` with `_cursor === null`). Both entry points
   *  call this instead. */
  function _ensureCursor() {
    // The WEEK cursor is filled the same way and for the same reason: `_weekHtml`
    // reads `_cursorDay`, and `getContent()` runs before any mount.
    if (_cursorDay === null) _cursorDay = _weekStartMs(_todayMs());
    if (_cursor) return _cursor;
    var now = new Date();
    _cursor = { y: now.getFullYear(), m: now.getMonth() };
    return _cursor;
  }

  /** Detach the four delegated listeners from one element. Safe on null, and
   *  safe when the element never had them (the sandbox mocks have no removal). */
  function _unwireSlotListeners(target) {
    if (!target || !target.removeEventListener) return;
    try { target.removeEventListener('click', _onClick); } catch (_) {}
    try { target.removeEventListener('input', _onInput); } catch (_) {}
    try { target.removeEventListener('change', _onInput); } catch (_) {}
    try { target.removeEventListener('keydown', _onKeydown); } catch (_) {}
  }

  function mount(slot, props) {
    if (!slot) return;
    _slotRef = slot;
    _restoreState();
    _ensureCursor();
    if (!_selDay) _selDay = _dayKey(_todayMs());
    _reloadEvents();
    slot.innerHTML = _shellHtml();
    if (slot !== _wiredSlot) {
      // Moving the wiring off the previous element: the panel's state is
      // module-global, so it can only ever serve one container at a time.
      _unwireSlotListeners(_wiredSlot);
      _wiredSlot = slot;
      if (typeof slot.addEventListener === 'function') {
        slot.addEventListener('click', _onClick);
        slot.addEventListener('input', _onInput);
        // `change` too: a <select> and a date input both fire `input` in modern
        // browsers but `change` is the one every engine guarantees, and the draft
        // must not lose a field the user picked from a list.
        slot.addEventListener('change', _onInput);
        slot.addEventListener('keydown', _onKeydown);
      }
    }
    _subscribePlanned(slot);
    _syncPlanned();
    _wireOpenFull(slot);
    _maybeAutoSyncGarmin(slot);
    // The widget's ⛶ asks for this widget's FULL view, and for the calendar
    // that is the month grid, not the digest — the opener says so with
    // `expand`. The rail tab and the dashboard CTA pass no such prop and keep
    // the condensed default, which is what fits a narrow sheet.
    if (props && props.expand) _revealFull(slot);
    if (props && props.openAdd) {
      // The dashboard CTA says "Add Trip" on the CALENDAR, so it must land on
      // the calendar's own creation path: open this panel, then the future-trip
      // form over it. It used to call _planTrip(), which switched the shell to
      // "designing" and mounted the trip designer — a different surface, so the
      // tap appeared to ignore the calendar entirely (user report 2026-11).
      try { _openForm(slot, ''); } catch (_) { /* the form reports its own failures */ }
    }
  }
  /**
   * Follow the future-trip store.
   *
   * Subscribed ONCE per mount and torn down in `unmount`: the store announces a
   * change from a save this panel made AND from one another surface made, so the
   * panel repaints the same list either way instead of showing a stale agenda.
   * The list is re-collected (not patched) because the store is the owner of what
   * the list IS — a panel that merged the change itself would be a second reader
   * with its own idea of the merge.
   */
  function _subscribePlanned(slot) {
    if (_plannedUnsub) return;
    var PT = _planned();
    if (!PT || typeof PT.subscribe !== 'function') return;
    _plannedUnsub = PT.subscribe(function (type, payload) {
      if (type === 'sync-failed') {
        // The trip IS on this device (the write was optimistic) but the server
        // has not taken it. Saying nothing would be the lie this path exists to
        // prevent.
        _toast(_t('panel.calendar.futureTripSyncFailed', 'Saved on this device, but syncing failed \u2014 it will retry.'), 'warn');
        return;
      }
      _reloadEvents();
      _paint(slot);
    });
  }
  /** Ask the store for the server's list. Server-authoritative, local fallback
   *  (§9.4): the panel has already painted from the device copy, so this only
   *  refreshes it — and the store announces the result through the subscription
   *  above, which is what repaints. */
  function _syncPlanned() {
    var PT = _planned();
    if (!PT || typeof PT.refresh !== 'function') return;
    try {
      var p = PT.refresh();
      if (p && typeof p.catch === 'function') p.catch(function () { /* the device copy is the answer */ });
    } catch (_) { /* the device copy is the answer */ }
  }
  function refresh(slot) {
    if (!slot) return;
    _slotRef = slot;
    _subscribePlanned(slot);
    _reloadEvents();
    _paint(slot);
    _syncPlanned();
  }
  function unmount(slot) {
    if (!slot) return;
    // Unwire the element that is actually bound — not necessarily the one passed
    // (a mount that moved the wiring to a newer container leaves this one clean).
    _unwireSlotListeners(_wiredSlot || slot);
    if (_plannedUnsub) {
      try { _plannedUnsub(); } catch (_) { /* best-effort */ }
      _plannedUnsub = null;
    }
    _wiredSlot = null;
    _formOpen = false;
    _formId = '';
    _formError = '';
    _formDraft = {};
    // The form's dialog is a body-level node, so it OUTLIVES this slot: close it
    // here or it would sit on screen above the app with no panel behind it.
    try {
      if (typeof window !== 'undefined' && typeof window.globalCloseSharedModal === 'function') {
        window.globalCloseSharedModal(CP_FORM_MODAL_ID);
      }
    } catch (_) { /* nothing to close */ }
    _dropFormOverlay();
    _slotRef = null;
    _closePopovers();
    _dropDocCloser();
    slot.innerHTML = '';
  }
  // ═══ The two sheets ══════════════════════════════════════════════════════
  // ONE builder pair for both `mount` and `getContent`, so the shared-modal
  // fallback renders the same sheet the rail tab does.
  //
  // CONDENSED (`.sheet-condensed`) — the digest a narrow rail sheet shows, built
  // from the canonical primitives in src/styles/styles/_panel-primitives.css
  // (header + `.panel-mini-stats` + `.panel-featured` + the shared open-full
  // CTA): the same skeleton GearClosetPanel and CelestialOutlookPanel build.
  // Until now the panel rendered its WHOLE agenda — chips, search, month grid —
  // inside the narrow sheet, where a digest is what fits (user request 2026-10).
  //
  // FULL (`.sheet-full-only`) — everything, swapped in by CalendarPanel.css
  // once the enclosing sheet carries `.fullscreen` (the same swap HistoryPanel
  // and CrewPanel use).
  var COND_ROWS = 3;

  /**
   * The trips a recurring plan occupies, as TRIPS rather than occurrences.
   *
   * A repeating plan is expanded into one event per occurrence when the calendar
   * is built (`_recurrenceEvents`), which is right for the grid and the agenda —
   * every date has to hold something — and wrong for every count: a weekly
   * commute of 187 occurrences is ONE upcoming trip, not 187. The digest, the
   * condensed stat and the dashboard card's badge all count through this ONE
   * function, so the card cannot read "187 upcoming" beside the panel's
   * Upcoming 2 (user report 2026-11-22). It is published as
   * `CalendarPanel.collapseSeries` for the widget surfaces, and `_digestEvents`
   * uses it for the panel's own stats.
   *
   * The representative of a series is the most "now" occurrence it has: the
   * running one, else today's, else the earliest — so a series that started last
   * week still reads as current while one of its occurrences covers today.
   */
  function _collapseSeries(list, today) {
    var collapsed = [];
    var seenSeries = {};
    for (var ui = 0; ui < list.length; ui++) {
      var ev = list[ui];
      var sid = (ev && ev.planned && ev.recurrence && ev.recurrence.freq && (ev.seriesId || ev.baseId)) ? String(ev.seriesId || ev.baseId) : '';
      if (!sid) { collapsed.push(ev); continue; }
      if (seenSeries[sid]) continue;
      var best = ev;
      for (var uj = ui + 1; uj < list.length; uj++) {
        var cand = list[uj];
        if (!cand || String(cand.seriesId || cand.baseId || '') !== sid) continue;
        var cst = _classify(cand, today), bst = _classify(best, today);
        var crank = (cst === 'current') ? 0 : (cst === 'today' ? 1 : 2);
        var brank = (bst === 'current') ? 0 : (bst === 'today' ? 1 : 2);
        if (crank !== brank) { if (crank < brank) best = cand; }
        else if (cand.startMs != null && best.startMs != null && cand.startMs < best.startMs) best = cand;
      }
      collapsed.push(best);
      seenSeries[sid] = true;
    }
    return collapsed;
  }

  /** The trips the digest lists: the one you are on first, then the next starts
   *  in date order. Past trips are what the full view's filter owns. */
  function _digestEvents() {
    var today = _todayMs();
    var up = [];
    for (var i = 0; i < _events.length; i++) {
      var st = _classify(_events[i], today);
      if (st === 'past' || st === 'missed' || st === 'completed' || st === 'cancelled') continue;
      // An UNDATED trip has no start to be "next" (user report: "we don't
      // have a next trip but it is still showing a row as if I have", beside
      // a card whose own stats read Upcoming 0). The digest answers "what is
      // coming up", so a trip with no date is not a row here — the full
      // view's Undated section is where it is listed and edited.
      if (st === 'undated') continue;
      up.push(_events[i]);
    }
    // ONE rule for "how many trips is that": the series collapse below. A
    // recurring plan is one trip however many occurrences it has.
    var collapsed = _collapseSeries(up, today);
    collapsed.sort(function (a, b) {
      function r(ev){ var s=_classify(ev,today); return s==='current'?0:(s==='today'?1:2); }
      var ac = r(a), bc = r(b);
      if (ac !== bc) return ac - bc;
      if (a.startMs == null && b.startMs == null) return 0;
      if (a.startMs == null) return 1;
      if (b.startMs == null) return -1;
      var da = new Date(a.startMs), db = new Date(b.startMs);
      var ka = da.getFullYear() + '-' + da.getMonth() + '-' + da.getDate();
      var kb = db.getFullYear() + '-' + db.getMonth() + '-' + db.getDate();
      if (ka === kb) {
        function timed(ev){ return !!(ev && !ev.undated && !ev.allDay && (function(){ var d=new Date(ev.startMs); return !(d.getHours()===0&&d.getMinutes()===0&&d.getSeconds()===0); })()); }
        var ta = timed(a) ? 0 : 1, tb = timed(b) ? 0 : 1;
        if (ta !== tb) return ta - tb;
      }
      return a.startMs - b.startMs || String(a.name||'').localeCompare(String(b.name||''));
    });
    return collapsed;
  }

  /** One digest row. The status is stated in WORDS in the meta line, not by the
   *  dot's colour alone (§5.2), and the row is a real keyboard target —
   *  `role="button"` + tabindex here, Enter/Space in `_onKeydown`. */
  function _digestRowHtml(ev) {
    var st = _classify(ev, _todayMs());
    var isActive = _isActiveTripEvent(ev);
    var displaySt = isActive ? 'current' : st;
    var days = _spanDays(ev);
    var meta = [_esc(_statusLabel(displaySt))];
    // The TYPE is the plan's intent (Trip / Business / Race / Training) and the
    // activity is what the body does — two different words the user chose, so
    // the row states both instead of leaving the type to the icon's colour.
    meta.push(_esc(_typeLabel(ev.type)));
    if (ev.activity) meta.push(_esc(ev.activity));
    meta.push(_esc(days + ' ' + _t(days === 1 ? 'panel.calendar.day' : 'panel.calendar.days', days === 1 ? 'day' : 'days')));
    // Undated trips have no start date to show.
    var dist = ev.undated ? _esc(_t('panel.calendar.noDate', 'No date set')) : _esc(_dayLabel(ev.startMs));
    var badge = isActive
      ? '<span class="cp-agenda-badge cp-badge--active cp-cond-badge">' + _esc(_t('panel.calendar.activeTrip', _t('panel.calendar.current', 'Active'))) + '</span>'
      : '';
    return '<div class="panel-featured-item cp-cond-item' + (isActive ? ' cp-cond-item--active' : '') + '" role="button" tabindex="0" data-cp-cond-trip="' + _escAttr(ev.id) + '">'
      // The shared 34px icon box draws the state glyph; the meta line still
      // STATES the state in words, so nothing here is glyph- or colour-only.
      + '<div class="panel-featured-ico' + ((st === 'current' || st === 'today') ? ' cp-cond-ico--now' : '') + ' ' + _colorClass(ev) + '">' + (_actIco(ev.activity, ev) || _statusIco((displaySt === 'past' || displaySt === 'missed' || displaySt === 'completed' || displaySt === 'cancelled') ? 'past' : ((displaySt === 'current' || displaySt === 'today') ? 'current' : 'future'))) + '</div>'
      + '<div class="panel-featured-body">'
      + '<div class="panel-featured-name"><span class="panel-featured-name-text">' + _esc(ev.name) + '</span></div>'
      + '<div class="panel-featured-cat">' + meta.join(' \u00b7 ') + '</div>'
      + '</div>'
      + (badge ? '<div class="cp-cond-badge-wrap">' + badge + '</div>' : '')
      + '<div class="panel-featured-dist">' + dist + '</div>'
      + '</div>';
  }

  function _condensedInnerHtml() {
    var rows = _digestEvents(); // today + active current + future, recurring series collapsed to 1
    var today = _todayMs();
    var activeRows = [];
    var todayRows = [];
    var upcomingRows = [];
    for (var i = 0; i < rows.length; i++) {
      var rst = _classify(rows[i], today);
      if (rst === 'current') activeRows.push(rows[i]);
      else if (rst === 'today') todayRows.push(rows[i]);
      else if (rst === 'future') upcomingRows.push(rows[i]);
    }
    var currentRows = activeRows.concat(todayRows);
    var tripsCount = rows.length; // today + active + future, without counting repeated occurrences
    var todayActiveCount = activeRows.length + todayRows.length;
    var upcomingCount = upcomingRows.length;
    var secondLabel = activeRows.length ? _statusLabel('current') : _statusLabel('today');
    var html = '<div class="sheet-condensed cp-cond">'
      + '<div class="panel-condensed panel-hero-tint--cyan">'
      + '<div class="panel-condensed-header">'
      + '<div class="panel-condensed-emoji">' + _panelIcon() + '</div>'
      + '<div class="panel-condensed-header-body">'
      + '<div class="panel-condensed-title">' + _esc(_t('panel.calendar.title', 'Calendar')) + '</div>'
      + '<div class="panel-condensed-sub">' + _esc(_t('panel.calendar.desc', 'Past, current, and future trips')) + '</div>'
      + '</div>'
      + '</div>'
      + '<div class="panel-mini-stats">'
      + '<div class="panel-mini-stat"><div class="v v--accent">' + tripsCount + '</div><div class="l">' + _esc(_t('panel.calendar.statTrips', 'Trips')) + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v' + (todayActiveCount ? ' v--accent' : '') + '">' + todayActiveCount + '</div><div class="l">' + _esc(secondLabel) + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v">' + upcomingCount + '</div><div class="l">' + _esc(_t('panel.calendar.future', 'Upcoming')) + '</div></div>'
      + '</div>';

    if (!rows.length) {
      html += '<div class="panel-featured">'
        + '<div class="cp-cond-none">' + _esc(_events.length
          ? _t('widget.calendar.noUpcomingRows', 'No upcoming trip.')
          : _t('panel.calendar.empty', 'No trips yet \u2014 plan one and it appears here.')) + '</div>'
        + '</div>';
    } else {
      if (activeRows.length || todayRows.length) {
        var curGroupLabel = activeRows.length ? _statusLabel('current') : _statusLabel('today');
        html += '<div class="panel-featured">'
          + '<div class="panel-featured-title">' + _esc(curGroupLabel) + '</div>';
        for (var ai = 0; ai < activeRows.length; ai++) html += _digestRowHtml(activeRows[ai]);
        for (var ti = 0; ti < todayRows.length; ti++) html += _digestRowHtml(todayRows[ti]);
        html += '</div>';
      }
      html += '<div class="panel-featured">'
        + '<div class="panel-featured-title">' + _esc(_t('panel.calendar.future', 'Upcoming')) + '</div>';
      if (upcomingRows.length) {
        for (var ui = 0; ui < upcomingRows.length; ui++) html += _digestRowHtml(upcomingRows[ui]);
      } else {
        html += '<div class="cp-cond-none">' + _esc(_t('widget.calendar.noUpcomingRows', 'No upcoming trip.')) + '</div>';
      }
      html += '</div>';
    }

    html += _openFullBtnHtml();
    html += '</div></div>';          // .panel-condensed + .sheet-condensed
    return html;
  }

  function _condensedHtml() {
    return '<div data-cp-cond>' + _condensedInnerHtml() + '</div>';
  }

  function _fullHtml() {
    return '<div class="sheet-full-only cp-full">'
      + '<div data-cp-hero>' + _heroHtml() + '</div>'
      + '<div class="cp-body" data-cp-body>' + _bodyHtml() + '</div>'
      + '</div>';
  }

  function _shellHtml() {
    return '<div class="cp-panel" data-cp-root>'
      + _condensedHtml() + _fullHtml() + '</div>';
  }

  function getContent() {
    // `getContent` renders the FULL view too (the month grid reads `_cursor`),
    // and it is called before any mount by the inspector/modal fallback — so it
    // must establish the same baseline `mount` does rather than trusting it.
    _restoreState();
    _ensureCursor();
    if (!_selDay) _selDay = _dayKey(_todayMs());
    _reloadEvents();
    return _shellHtml();
  }

  /** Expand the enclosing rail sheet. `.rail-sheet-wrapper.fullscreen` is the
   *  class the condensed/full swap keys off, and it is the same reveal the
   *  shared open-full CTA performs. */
  function _revealFull(slot) {
    var wrapper = slot && slot.closest ? slot.closest('.rail-sheet-wrapper') : null;
    // Fallback: a panel mounted outside `.rail-sheet-body` (a pre-rendered or
    // modal context) has no wrapper above its slot, and the reveal would then
    // silently do nothing. The shared `wireOpenFullBtn` answers the same miss
    // the same way — the one active sheet on the page.
    if (!wrapper && typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      wrapper = document.querySelector('.rail-sheet-wrapper');
    }
    if (wrapper && wrapper.classList) wrapper.classList.add('fullscreen');
  }

  /** A digest row: point the FULL view at that trip's own day, then expand. The
   *  month grid opens with the trip already selected, so the tap lands where
   *  the row pointed rather than on today. The digest is left alone — a
   *  keyboard user keeps focus on the row they pressed. */
  function _openCondTrip(slot, id) {
    var ev = _eventById(id);
    if (ev) {
      var d = new Date(ev.startMs);
      _cursor = { y: d.getFullYear(), m: d.getMonth() };
      _selDay = _dayKey(ev.startMs);
      _status = 'all';       // never land on a filter that hides the tapped trip
      _writeState();
      _paintFull(slot);
    }
    _revealFull(slot);
  }

  // The open-full CTA. The markup comes from the shared bridge so the calendar
  // speaks the same CTA grammar as Stats / Map / Celestial / Achievements.
  function _openFullBtnHtml() {
    var label = _t('panel.calendar.openFull', 'Open calendar');
    if (typeof _S !== 'undefined' && typeof _S.buildOpenFullBtn === 'function') {
      return _S.buildOpenFullBtn('cp-open-full', label, '⛶');
    }
    return '<button type="button" class="panel-open-full-btn" id="cp-open-full"><span aria-hidden="true">⛶</span> ' + _esc(label) + '</button>';
  }

  // The reveal is the shared seam too: it expands the enclosing
  // `.rail-sheet-wrapper`, which is exactly what every other condensed panel
  // does. Wired once per mount — the footer survives `_paint` (only the hero
  // and body re-render), and the seam delegates from the slot, so a repainted
  // button keeps working and repeated wiring cannot stack listeners.
  function _wireOpenFull(slot) {
    if (!slot || typeof _S === 'undefined' || typeof _S.wireOpenFullBtn !== 'function') return;
    _S.wireOpenFullBtn(slot, 'cp-open-full');
  }

  var CalendarPanel = {
    id: 'calendar',
    mount: mount,
    refresh: refresh,
    unmount: unmount,
    getContent: getContent,
    // ── Read seam for the widget surfaces ────────────────────────────────
    // The dashboard widget and the expanded widget render the SAME trips this
    // panel does. Handing them this reader (rather than letting each widget
    // re-read the five trip keys and re-plan the events) is what keeps the
    // widget and the panel from disagreeing about what is upcoming — the same
    // "one owner per question" rule the rest of this file follows.
    // Returns the SAME array until something that changes the events runs (every
    // such path calls `_reloadEvents()` above). Re-collecting here instead would
    // hand the widget a fresher array than the grid the user is looking at — the
    // two disagreeing is exactly what this seam exists to prevent.
    readEvents: function () {
      var sig = _eventsSignature();
      if (!_eventsLoaded || sig !== _eventsSig) _reloadEvents();
      return _events;
    },
    statusOf: function (ev) { return _classify(ev, _todayMs()); },
    // ONE rule for the counts (the dashboard card's "{n} upcoming" badge reads
    // this): a recurring plan is ONE upcoming trip, not one per occurrence.
    collapseSeries: function (list) { return _collapseSeries(Array.isArray(list) ? list : [], _todayMs()); },
    // The event owner's `endMs` is EXCLUSIVE (RFC 5545 DTEND — see the helpers
    // above), so "how many days does this trip cover" and "what day does it end
    // on" are questions the widgets would otherwise each answer with their own
    // off-by-one. They ask here instead, for the same reason `statusOf` exists:
    // one owner per question, so the card cannot contradict the grid.
    spanOf: function (ev) { return _spanDays(ev); },
    lastDayOf: function (ev) { return _lastDayMs(ev); },
    // The full widget's per-row "Add to calendar" routes through this, so the
    // export action (and its toast copy) has ONE owner. It reads `_events`,
    // which `readEvents()` above keeps populated.
    exportTrip: _exportTrip,
  };

  if (typeof window !== 'undefined') {
    window.CalendarPanel = CalendarPanel;
  }
})();
