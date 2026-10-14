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
 *      its documented reader. A second calendar-only copy of "my trips" is how
 *      two surfaces start disagreeing about the same closet-less data.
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
  /** The canonical trip sources — ONE list, shared with Stats / Achievements /
   *  the repositories (see the header). Duplicates are dropped by id below. */
  var TRIP_KEYS = ['trip_dialed_pastLogs_cache', 'mission_history_logs', 'td_trips', 'td_trip_logs', 'td_past_trips'];

  var _view = 'month';        // 'month' | 'agenda'
  var _cursor = null;         // { y, m } — the month on screen (0-based month)
  var _status = 'all';        // 'all' | 'past' | 'current' | 'future'
  var _search = '';           // live search text
  var _selDay = '';           // 'YYYY-MM-DD' the user last picked, '' = none
  var _menuOpen = false;
  var _pickerOpen = false;    // the month/year picker behind the nav label
  var _pickerYear = 0;        // the year the picker browses; synced to the cursor when it opens
  var _events = [];           // normalized, one per trip
  var _wired = false;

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
  function _writeState() {
    var st = _store();
    try {
      if (st && typeof st.set === 'function') {
        st.set(STATE_KEY, {
          view: _view,
          month: _cursor ? (_cursor.y + '-' + _pad2(_cursor.m + 1)) : '',
          status: _status,
        });
      }
    } catch (_) { /* private mode / quota — the panel still renders from memory */ }
  }
  function _restoreState() {
    var s = _readState();
    if (s.view === 'agenda' || s.view === 'month') _view = s.view;
    if (s.status === 'past' || s.status === 'current' || s.status === 'future' || s.status === 'all') _status = s.status;
    var m = /^(\d{4})-(\d{2})$/.exec(String(s.month || ''));
    if (m) _cursor = { y: Number(m[1]), m: Number(m[2]) - 1 };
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
    if (_startOfDayMs(ev.endMs) < todayMs) return 'past';
    if (_startOfDayMs(ev.startMs) <= todayMs) return 'current';
    return 'future';
  }
  function _statusLabel(status) {
    if (status === 'past') return _t('panel.calendar.past', 'Past');
    if (status === 'current') return _t('panel.calendar.current', 'Current');
    if (status === 'future') return _t('panel.calendar.future', 'Upcoming');
    return _t('panel.calendar.all', 'All');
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
    return String(trip && (trip.tripName || trip.title || trip.name) || '') + '@' + _dayKey(ev.startMs);
  }
  /**
   * One normalized EVENT per trip, through the shared event owner. A trip the
   * event owner cannot plan (no usable start date) is DROPPED rather than
   * placed on today: `TripCalendar.canExport` is the same guard the export
   * buttons use, so the grid and the buttons agree about what is plannable.
   */
  function _collectEvents() {
    var TC = (typeof window !== 'undefined' && window.TripCalendar) || null;
    if (!TC || typeof TC.planEvent !== 'function') return [];
    var trips = _readTrips();
    var out = [];
    var seen = {};
    for (var i = 0; i < trips.length; i++) {
      var trip = trips[i];
      var plan = null;
      try { plan = TC.planEvent(trip); } catch (_) { plan = null; }
      if (!plan) continue;
      var startMs = Number(plan.startMs);
      var endMs = Number(plan.endMs);
      if (!isFinite(startMs) || !isFinite(endMs)) continue;
      if (endMs < startMs) endMs = startMs;
      var ev = {
        id: _tripId(trip, { startMs: startMs }),
        trip: trip,
        name: String((TC.tripName ? TC.tripName(trip) : '') || trip.tripName || trip.title || trip.name || _t('panel.calendar.untitled', 'Untitled trip')),
        activity: String((TC.tripActivity ? TC.tripActivity(trip) : '') || trip.activity || ''),
        origin: String((TC.tripOrigin ? TC.tripOrigin(trip) : '') || trip.origin || trip.location || ''),
        destination: String((TC.tripDestination ? TC.tripDestination(trip) : '') || trip.destination || ''),
        startMs: startMs,
        endMs: endMs,
        allDay: !!plan.allDay,
      };
      if (seen[ev.id]) continue;
      seen[ev.id] = true;
      out.push(ev);
    }
    out.sort(function (a, b) { return a.startMs - b.startMs || String(a.name).localeCompare(String(b.name)); });
    return out;
  }
  function _searchHit(ev) {
    if (!_search) return true;
    var hay = (ev.name + ' ' + ev.activity + ' ' + ev.origin + ' ' + ev.destination).toLowerCase();
    return hay.indexOf(_search) !== -1;
  }
  function _visibleEvents() {
    var today = _todayMs();
    var out = [];
    for (var i = 0; i < _events.length; i++) {
      var ev = _events[i];
      if (_status !== 'all' && _classify(ev, today) !== _status) continue;
      if (!_searchHit(ev)) continue;
      out.push(ev);
    }
    return out;
  }
  /** The events covering one day. A multi-day trip paints on every day it
   *  covers — that is the difference between a calendar and a list. */
  function _eventsOnDay(dayMs, list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      var start = new Date(ev.startMs); start.setHours(0, 0, 0, 0);
      var end = new Date(ev.endMs); end.setHours(0, 0, 0, 0);
      if (dayMs >= start.getTime() && dayMs <= end.getTime()) out.push(ev);
    }
    return out;
  }
  function _counts() {
    var today = _todayMs();
    var c = { all: _events.length, past: 0, current: 0, future: 0 };
    for (var i = 0; i < _events.length; i++) c[_classify(_events[i], today)]++;
    return c;
  }
  function _isOffline() {
    try { return typeof navigator !== 'undefined' && navigator && navigator.onLine === false; } catch (_) { return false; }
  }

  // ═══ Rendering ══════════════════════════════════════════════════════════
  function _statusChip(status, count) {
    var on = _status === status;
    return '<button type="button" class="cp-chip' + (on ? ' is-on' : '') + '" data-cp-status="' + status + '"'
      + ' aria-pressed="' + (on ? 'true' : 'false') + '">'
      + _ico(STATUS_ICON[status]) + _esc(_statusLabel(status)) + '<span class="cp-chip-n">' + count + '</span></button>';
  }
  function _menuHtml() {
    return '<div class="cp-menu-wrap">'
      + '<button type="button" class="cp-icon-btn" data-cp-menu aria-haspopup="true" aria-expanded="' + (_menuOpen ? 'true' : 'false') + '"'
      + ' title="' + _escAttr(_t('panel.calendar.more', 'More options')) + '" aria-label="' + _escAttr(_t('panel.calendar.more', 'More options')) + '">&#8943;</button>'
      + (_menuOpen
        ? '<div class="cp-menu" role="menu">'
          + '<button type="button" role="menuitem" data-cp-export>' + _ico('calendar') + _esc(_t('panel.calendar.exportUpcoming', 'Export upcoming trips as .ics')) + '</button>'
          + '<button type="button" role="menuitem" data-cp-today>' + _ico('sun') + _esc(_t('panel.calendar.goToToday', 'Go to today')) + '</button>'
          + '<button type="button" role="menuitem" data-cp-toggle>' + _ico('map') + _esc(_t('panel.calendar.toggleView', 'Toggle view (Month/Agenda)')) + '</button>'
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
        return window.__renderPanelIcon('calendar', '🗓️');
      }
    } catch (_) { /* no catalogue — the emoji still draws */ }
    return '🗓️';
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
  /** The three trip states get the map's own glyphs: 🏁 finished, 🚀 the trip you
   *  are on (the map's "active trip"), ✈️ what is still ahead. */
  var STATUS_ICON = { all: 'calendar', past: 'flag', current: 'rocket', future: 'plane' };
  /** The glyph for a trip's activity, read from the shared activity metadata
   *  (`window.GearKit.actMeta`, the same map the optimizer's chips use) so the
   *  calendar cannot invent a second activity vocabulary. Named `actMeta`, never
   *  a raw literal: an unmapped activity draws nothing rather than a wrong box. */
  function _actIco(activity) {
    if (!activity) return '';
    try {
      var GK = (typeof window !== 'undefined' && window.GearKit) || null;
      var meta = GK && typeof GK.actMeta === 'function' ? GK.actMeta(activity) : null;
      if (meta && meta.icon) return '<span class="cp-act-ico" aria-hidden="true">' + meta.icon + '</span>';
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
      + '<button type="button" class="cp-add" data-cp-add>' + _esc(_t('panel.calendar.addTrip', 'Add Trip')) + '</button>'
      + _menuHtml()
      + '</div>'
      + '</div>'
      + '<div class="cp-hero-bar">'
      + '<div class="cp-chips">'
      + _statusChip('all', c.all) + _statusChip('past', c.past) + _statusChip('current', c.current) + _statusChip('future', c.future)
      + '</div>'
      + '<div class="cp-hero-tools">'
      + '<input type="search" class="cp-search" data-cp-search value="' + _escAttr(_search) + '"'
      + ' placeholder="' + _escAttr(_t('panel.calendar.searchPlaceholder', 'Search trips...')) + '"'
      + ' aria-label="' + _escAttr(_t('panel.calendar.searchPlaceholder', 'Search trips...')) + '" />'
      + '<button type="button" class="cp-icon-btn" data-cp-toggle title="' + _escAttr(_t('panel.calendar.toggleView', 'Toggle view (Month/Agenda)')) + '" aria-label="' + _escAttr(_t('panel.calendar.toggleView', 'Toggle view (Month/Agenda)')) + '">'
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
    return '<div class="cp-picker" data-cp-picker-box role="dialog" aria-label="' + _escAttr(_t('panel.calendar.monthPicker', 'Choose a month')) + '">'
      + '<div class="cp-picker-year">'
      + '<button type="button" class="cp-icon-btn" data-cp-pick-year="-1" aria-label="' + _escAttr(_t('panel.calendar.prevYear', 'Previous year')) + '">&laquo;</button>'
      + '<span class="cp-picker-year-lbl" aria-live="polite">' + _pickerYear + '</span>'
      + '<button type="button" class="cp-icon-btn" data-cp-pick-year="1" aria-label="' + _escAttr(_t('panel.calendar.nextYear', 'Next year')) + '">&raquo;</button>'
      + '</div>'
      + '<div class="cp-picker-grid">' + months + '</div>'
      + '<button type="button" class="cp-picker-today" data-cp-pick-today>' + _ico('sun') + _esc(_t('panel.calendar.todayBtn', 'Today')) + '</button>'
      + '</div>';
  }
  /** The stepper + the label button + Today. `&laquo;`/`&raquo;` are a whole
   *  YEAR, `&lsaquo;`/`&rsaquo;` a month — five targets that cover both "the
   *  next week" and "two summers from now" without a dialog. */
  function _monthNavHtml() {
    return '<div class="cp-nav">'
      + '<div class="cp-nav-step">'
      + '<button type="button" class="cp-icon-btn" data-cp-prev-year aria-label="' + _escAttr(_t('panel.calendar.prevYear', 'Previous year')) + '">&laquo;</button>'
      + '<button type="button" class="cp-icon-btn" data-cp-prev aria-label="' + _escAttr(_t('panel.calendar.prevMonth', 'Previous month')) + '">&lsaquo;</button>'
      + '<button type="button" class="cp-nav-lbl" data-cp-picker aria-haspopup="dialog" aria-expanded="' + (_pickerOpen ? 'true' : 'false') + '"'
      + ' aria-label="' + _escAttr(_t('panel.calendar.chooseMonth', 'Choose month and year')) + ': ' + _escAttr(_monthLabel(_cursor.y, _cursor.m)) + '">'
      + _esc(_monthLabel(_cursor.y, _cursor.m))
      + '<span class="cp-nav-caret" aria-hidden="true">&#9662;</span></button>'
      + '<button type="button" class="cp-icon-btn" data-cp-next aria-label="' + _escAttr(_t('panel.calendar.nextMonth', 'Next month')) + '">&rsaquo;</button>'
      + '<button type="button" class="cp-icon-btn" data-cp-next-year aria-label="' + _escAttr(_t('panel.calendar.nextYear', 'Next year')) + '">&raquo;</button>'
      + '</div>'
      + '<button type="button" class="cp-nav-today" data-cp-today>' + _ico('sun') + _esc(_t('panel.calendar.todayBtn', 'Today')) + '</button>'
      + _pickerHtml()
      + '</div>';
  }
  function _pillHtml(ev) {
    return '<button type="button" class="cp-pill cp-st--' + _classify(ev, _todayMs()) + '" data-cp-trip="' + _escAttr(ev.id) + '"'
      + ' title="' + _escAttr(ev.name + (ev.activity ? ' · ' + ev.activity : '')) + '">'
      + '<span class="cp-pill-dot" aria-hidden="true"></span><span class="cp-pill-nm">' + _esc(ev.name) + '</span></button>';
  }
  function _monthHtml(list) {
    var cells = _monthCells(_cursor.y, _cursor.m);
    var today = _todayMs();
    var dow = [_t('panel.calendar.dowMon', 'Mon'), _t('panel.calendar.dowTue', 'Tue'), _t('panel.calendar.dowWed', 'Wed'),
      _t('panel.calendar.dowThu', 'Thu'), _t('panel.calendar.dowFri', 'Fri'), _t('panel.calendar.dowSat', 'Sat'), _t('panel.calendar.dowSun', 'Sun')];
    var html = '<div class="cp-grid" role="grid" aria-label="' + _escAttr(_monthLabel(_cursor.y, _cursor.m)) + '">'
      + '<div class="cp-dow" role="row">';
    for (var d = 0; d < 7; d++) html += '<span class="cp-dow-c" role="columnheader">' + _esc(dow[d]) + '</span>';
    html += '</div>';
    for (var w = 0; w < 6; w++) {
      html += '<div class="cp-week" role="row">';
      for (var c = 0; c < 7; c++) {
        var cell = cells[w * 7 + c];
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
        html += '<div class="' + cls + '" role="gridcell" data-cp-day="' + cell.key + '">'
          + '<button type="button" class="cp-day-num" data-cp-day-pick="' + cell.key + '"'
          + (isToday ? ' aria-current="date"' : '')
          + ' aria-label="' + _escAttr(dayLabel) + '">'
          + new Date(cell.ms).getDate() + '</button>'
          + '<div class="cp-day-list">';
        var max = 3;
        for (var e = 0; e < dayEvents.length && e < max; e++) html += _pillHtml(dayEvents[e]);
        if (dayEvents.length > max) html += '<span class="cp-more">+' + (dayEvents.length - max) + '</span>';
        html += '</div></div>';
      }
      html += '</div>';
    }
    html += '</div>';
    return _monthNavHtml() + html;
  }
  function _agendaHtml(list) {
    if (!list.length) return _emptyHtml();
    var html = '<ul class="cp-agenda">';
    var lastMonth = '';
    var today = _todayMs();
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      var mk = _monthLabel(new Date(ev.startMs).getFullYear(), new Date(ev.startMs).getMonth());
      if (mk !== lastMonth) {
        lastMonth = mk;
        html += '<li class="cp-agenda-month"><span>' + _esc(mk) + '</span></li>';
      }
      var st = _classify(ev, today);
      var days = Math.max(1, Math.round((ev.endMs - ev.startMs) / 86400000) + 1);
      // Composed first, escaped ONCE — the row's spoken name is that ONE value
      // rather than a sentence assembled inside the attribute.
      var openLabel = ev.name + ' — ' + _dayLabel(ev.startMs) + ' — ' + _statusLabel(st);
      html += '<li class="cp-agenda-row cp-st--' + st + '">'
        + '<button type="button" class="cp-agenda-open" data-cp-open-trip="' + _escAttr(ev.id) + '"'
        + ' aria-label="' + _escAttr(openLabel) + '">'
        + '<span class="cp-agenda-date">' + _actIco(ev.activity) + _esc(_dayLabel(ev.startMs)) + '</span>'
        + '<span class="cp-agenda-main">'
        + '<span class="cp-agenda-nm">' + _esc(ev.name) + '</span>'
        + '<span class="cp-agenda-meta">'
        + (ev.activity ? _esc(ev.activity) + ' · ' : '')
        + days + ' ' + _esc(days === 1 ? _t('panel.calendar.day', 'day') : _t('panel.calendar.days', 'days'))
        + (ev.origin ? ' · ' + _esc(ev.origin) : '')
        + '</span></span>'
        + '<span class="cp-agenda-badge cp-badge--' + st + '">' + _esc(_statusLabel(st)) + '</span>'
        + '</button>'
        + '<button type="button" class="cp-icon-btn cp-agenda-exp" data-cp-export-trip="' + _escAttr(ev.id) + '"'
        + ' title="' + _escAttr(_t('panel.calendar.exportTrip', 'Add to calendar')) + '" aria-label="' + _escAttr(_t('panel.calendar.exportTrip', 'Add to calendar')) + '">&#8599;</button>'
        + '</li>';
    }
    html += '</ul>';
    return html;
  }
  function _emptyHtml() {
    var msg = _events.length
      ? _t('panel.calendar.noMatch', 'No trip matches this filter.')
      : _t('panel.calendar.empty', 'No trips yet — plan one and it appears here.');
    return '<div class="cp-empty"><span class="cp-empty-ico" aria-hidden="true">' + _panelIcon() + '</span><p>' + _esc(msg) + '</p>'
      + '<button type="button" class="cp-add cp-add--ghost" data-cp-add>' + _esc(_t('panel.calendar.addTrip', 'Add Trip')) + '</button></div>';
  }
  /** The day the user picked, listed under the grid. Picking a day is how a
   *  month of pills becomes readable (and how a trip's own export is reached
   *  on a phone, where a pill is one line of text). */
  function _dayPanelHtml(list) {
    if (!_selDay) return '';
    var ms = _dayKeyToMs(_selDay);
    if (ms == null) return '';
    var rows = _eventsOnDay(ms, list);
    var html = '<div class="cp-daypanel"><div class="cp-daypanel-head">' + _esc(_dayLabel(ms)) + '</div>';
    if (!rows.length) {
      html += '<div class="cp-daypanel-none">' + _esc(_t('panel.calendar.noTripsThatDay', 'Nothing planned that day.')) + '</div>';
    } else {
      for (var i = 0; i < rows.length; i++) {
        var ev = rows[i];
        var st = _classify(ev, _todayMs());
        var openLabel = ev.name + ' — ' + _statusLabel(st);
        html += '<div class="cp-daypanel-row">'
          + '<button type="button" class="cp-daypanel-open" data-cp-open-trip="' + _escAttr(ev.id) + '"'
          + ' aria-label="' + _escAttr(openLabel) + '">'
          + _actIco(ev.activity)
          + '<span class="cp-pill-dot cp-st--' + st + '" aria-hidden="true"></span>'
          + '<span class="cp-daypanel-nm">' + _esc(ev.name) + '</span>'
          + (ev.origin ? '<span class="cp-daypanel-loc">' + _esc(ev.origin) + '</span>' : '')
          + '</button>'
          + '<button type="button" class="cp-icon-btn" data-cp-export-trip="' + _escAttr(ev.id) + '"'
          + ' title="' + _escAttr(_t('panel.calendar.exportTrip', 'Add to calendar')) + '" aria-label="' + _escAttr(_t('panel.calendar.exportTrip', 'Add to calendar')) + '">&#8599;</button>'
          + '</div>';
      }
    }
    return html + '</div>';
  }
  function _bodyHtml(list) {
    list = list || _visibleEvents();
    if (!_events.length) return _emptyHtml();
    var wrap = _view === 'month'
      ? _monthHtml(list) + _dayPanelHtml(list)
      : _agendaHtml(list);
    return '<div class="cp-view" data-cp-view="' + _view + '">' + wrap + '</div>';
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
  /** Jump the grid to a month of the browsed year and close the picker. The
   *  picked day is cleared: it belonged to the month the user just left. */
  function _pickMonth(slot, m) {
    if (!(m >= 0 && m <= 11)) return;
    _closePopovers();
    _cursor = { y: _pickerYear, m: m };
    _selDay = '';
    _writeState();
    _paint(slot);
  }
  function _goMonth(slot, delta) {
    var y = _cursor.y, m = _cursor.m + delta;
    while (m < 0) { m += 12; y--; }
    while (m > 11) { m -= 12; y++; }
    _closePopovers();
    _cursor = { y: y, m: m };
    _selDay = '';
    _writeState();
    _paint(slot);
  }
  function _goToday(slot) {
    var now = new Date();
    _closePopovers();
    _cursor = { y: now.getFullYear(), m: now.getMonth() };
    _pickerYear = _cursor.y;
    _selDay = _dayKey(_todayMs());
    _writeState();
    _paint(slot);
  }
  function _toggleView(slot) {
    _closePopovers();
    _view = (_view === 'month') ? 'agenda' : 'month';
    _writeState();
    _paint(slot);
  }
  function _setStatus(slot, status) {
    _closePopovers();
    _status = status;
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
  /** A listed trip opens the ONE shared trip detail — `_sharedPanel.openTripDetail`
   *  (the documented builder plus its Add-to-calendar / Share / Replan actions),
   *  the same surface HistoryPanel's rows open. The panel already holds the trip
   *  record (`ev.trip`), so it hands that over rather than inventing a second
   *  detail view. The read-only journal summary is the last resort, exactly as
   *  it is for HistoryPanel — a row that does nothing is a dead control. */
  function _openTripDetail(ev) {
    if (!ev || !ev.trip) return;
    try {
      if (_S && typeof _S.openTripDetail === 'function' && _S.openTripDetail(ev.trip)) return;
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
    if (hit('[data-cp-pick-today]')) { _goToday(slot); return; }
    if (hit('[data-cp-prev-year]')) { _goMonth(slot, -12); return; }
    if (hit('[data-cp-next-year]')) { _goMonth(slot, 12); return; }
    if ((el = hit('[data-cp-menu]'))) { _menuOpen = !_menuOpen; if (_menuOpen) _pickerOpen = false; _paint(slot); return; }
    if (hit('[data-cp-toggle]')) { _toggleView(slot); return; }
    if (hit('[data-cp-today]')) { _goToday(slot); return; }
    if (hit('[data-cp-export]')) { _menuOpen = false; _exportUpcoming(); _paint(slot); return; }
    if (hit('[data-cp-prev]')) { _goMonth(slot, -1); return; }
    if ((el = hit('[data-cp-next]'))) { _goMonth(slot, 1); return; }
    if ((el = hit('[data-cp-status]'))) { _setStatus(slot, el.getAttribute('data-cp-status')); return; }
    if ((el = hit('[data-cp-day-pick]'))) { _selectDay(slot, el.getAttribute('data-cp-day-pick')); return; }
    if ((el = hit('[data-cp-export-trip]'))) { _exportTrip(el.getAttribute('data-cp-export-trip')); return; }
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
    if ((el = hit('[data-cp-add]'))) {
      _planTrip(_selDay || '');
      return;
    }
  }
  function _onInput(e) {
    var target = (e && e.target) || null;
    if (!target || !target.hasAttribute || !target.hasAttribute('data-cp-search')) return;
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
    if (_cursor) return _cursor;
    var now = new Date();
    _cursor = { y: now.getFullYear(), m: now.getMonth() };
    return _cursor;
  }

  function mount(slot, props) {
    if (!slot) return;
    _restoreState();
    _ensureCursor();
    _events = _collectEvents();
    slot.innerHTML = _shellHtml();
    if (!_wired) {
      if (typeof slot.addEventListener === 'function') {
        slot.addEventListener('click', _onClick);
        slot.addEventListener('input', _onInput);
        slot.addEventListener('keydown', _onKeydown);
      }
      _wired = true;
    }
    _wireOpenFull(slot);
    if (props && props.openAdd) {
      try { _planTrip(_selDay || ''); } catch (_) { /* the designer reports its own failures */ }
    }
  }
  function refresh(slot) {
    if (!slot) return;
    _events = _collectEvents();
    _paint(slot);
  }
  function unmount(slot) {
    if (!slot) return;
    if (slot.removeEventListener) {
      try { slot.removeEventListener('click', _onClick); } catch (_) {}
      try { slot.removeEventListener('input', _onInput); } catch (_) {}
      try { slot.removeEventListener('keydown', _onKeydown); } catch (_) {}
    }
    _wired = false;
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

  /** The trips the digest lists: the one you are on first, then the next starts
   *  in date order. Past trips are what the full view's filter owns. */
  function _digestEvents() {
    var today = _todayMs();
    var up = [];
    for (var i = 0; i < _events.length; i++) {
      if (_classify(_events[i], today) === 'past') continue;
      up.push(_events[i]);
    }
    up.sort(function (a, b) {
      var ac = _classify(a, today) === 'current' ? 0 : 1;
      var bc = _classify(b, today) === 'current' ? 0 : 1;
      if (ac !== bc) return ac - bc;
      return a.startMs - b.startMs;
    });
    return up;
  }

  /** One digest row. The status is stated in WORDS in the meta line, not by the
   *  dot's colour alone (§5.2), and the row is a real keyboard target —
   *  `role="button"` + tabindex here, Enter/Space in `_onKeydown`. */
  function _digestRowHtml(ev) {
    var st = _classify(ev, _todayMs());
    var days = Math.max(1, Math.round((ev.endMs - ev.startMs) / 86400000) + 1);
    var meta = [_esc(_statusLabel(st))];
    if (ev.activity) meta.push(_esc(ev.activity));
    meta.push(_esc(days + ' ' + _t(days === 1 ? 'panel.calendar.day' : 'panel.calendar.days', days === 1 ? 'day' : 'days')));
    return '<div class="panel-featured-item cp-cond-item" role="button" tabindex="0" data-cp-cond-trip="' + _escAttr(ev.id) + '">'
      // The shared 34px icon box draws the state glyph; the meta line still
      // STATES the state in words, so nothing here is glyph- or colour-only.
      + '<div class="panel-featured-ico' + (st === 'current' ? ' cp-cond-ico--now' : '') + '">' + _ico(STATUS_ICON[st]) + '</div>'
      + '<div class="panel-featured-body">'
      + '<div class="panel-featured-name">' + _esc(ev.name) + '</div>'
      + '<div class="panel-featured-cat">' + meta.join(' \u00b7 ') + '</div>'
      + '</div>'
      + '<div class="panel-featured-dist">' + _esc(_dayLabel(ev.startMs)) + '</div>'
      + '</div>';
  }

  function _condensedInnerHtml() {
    var c = _counts();
    var rows = _digestEvents();
    var html = '<div class="sheet-condensed cp-cond">'
      + '<div class="panel-condensed panel-hero-tint--cyan">'
      + '<div class="panel-condensed-header">'
      + '<div class="panel-condensed-emoji">' + _panelIcon() + '</div>'
      + '<div class="panel-condensed-title">' + _esc(_t('panel.calendar.title', 'Calendar')) + '</div>'
      + '<div class="panel-condensed-sub">' + _esc(_t('panel.calendar.desc', 'Past, current, and future trips')) + '</div>'
      + '</div>'
      + '<div class="panel-mini-stats">'
      + '<div class="panel-mini-stat"><div class="v v--accent">' + c.all + '</div><div class="l">' + _esc(_t('panel.calendar.statTrips', 'Trips')) + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v">' + c.future + '</div><div class="l">' + _esc(_t('panel.calendar.future', 'Upcoming')) + '</div></div>'
      + '<div class="panel-mini-stat"><div class="v">' + c.past + '</div><div class="l">' + _esc(_t('panel.calendar.past', 'Past')) + '</div></div>'
      + '</div>'
      + '<div class="panel-featured">'
      + '<div class="panel-featured-title">' + _esc(_t('panel.calendar.nextUp', 'Next up')) + '</div>';
    if (rows.length) {
      for (var i = 0; i < rows.length && i < COND_ROWS; i++) html += _digestRowHtml(rows[i]);
      if (rows.length > COND_ROWS) {
        html += '<div class="cp-cond-more">'
          + _esc(_t('widget.calendar.moreUpcoming', '+{n} more upcoming').replace('{n}', String(rows.length - COND_ROWS)))
          + '</div>';
      }
    } else {
      // "Nothing upcoming" and "nothing at all" are different facts, and the
      // digest ignores the status filter — so a filtered-out list is never the
      // reason a row is missing here.
      html += '<div class="cp-cond-none">' + _esc(_events.length
        ? _t('widget.calendar.noUpcomingRows', 'No upcoming trip.')
        : _t('panel.calendar.empty', 'No trips yet \u2014 plan one and it appears here.')) + '</div>';
    }
    html += '</div>';                // .panel-featured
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
    return '<div class="cp-panel" data-cp-root>' + _condensedHtml() + _fullHtml() + '</div>';
  }

  function getContent() {
    // `getContent` renders the FULL view too (the month grid reads `_cursor`),
    // and it is called before any mount by the inspector/modal fallback — so it
    // must establish the same baseline `mount` does rather than trusting it.
    _restoreState();
    _ensureCursor();
    _events = _collectEvents();
    return _shellHtml();
  }

  /** Expand the enclosing rail sheet. `.rail-sheet-wrapper.fullscreen` is the
   *  class the condensed/full swap keys off, and it is the same reveal the
   *  shared open-full CTA performs. */
  function _revealFull(slot) {
    var wrapper = slot && slot.closest ? slot.closest('.rail-sheet-wrapper') : null;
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
  // and body re-render), so `refresh` must NOT wire again or each paint stacks
  // another listener on the same button.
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
    readEvents: function () { _events = _collectEvents(); return _events; },
    statusOf: function (ev) { return _classify(ev, _todayMs()); },
    // The full widget's per-row "Add to calendar" routes through this, so the
    // export action (and its toast copy) has ONE owner. It reads `_events`,
    // which `readEvents()` above keeps populated.
    exportTrip: _exportTrip,
  };

  if (typeof window !== 'undefined') {
    window.CalendarPanel = CalendarPanel;
  }
})();
