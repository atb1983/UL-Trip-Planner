/**
 * CalendarFullWidget.mjs — the expanded Calendar surface (Pro `calendar`).
 * =====================================================================
 *
 * The inspector's own calendar chrome: the same trips the dashboard widget
 * and the panel show, as upcoming + past lists with a per-trip
 * "Add to calendar" action. It exists for the panels/rail that want the
 * calendar CONTENT inside the inspector chrome rather than a month grid —
 * the month/agenda views with search and the status filter stay in
 * `CalendarPanel` (the rail tab + the dashboard widget's CTA both open it).
 *
 * ONE READER, ONE EXPORT ACTION. It asks `window.CalendarPanel.readEvents()`
 * for the trips and `window.CalendarPanel.exportTrip(id)` for the `.ics` /
 * provider handoff — the panel is the single owner of both, so the row here
 * and the row there cannot export different dates (AGENTS.md §4.3; the event
 * shape itself belongs to `js/trip-calendar.mjs`).
 *
 * Mount contract:
 *   window.mountCalendarFull(slotEl, props) → fills slot.innerHTML
 *   window.unmountCalendarFull(slotEl) → clears slot
 *
 * Conventions:
 *   - Real ESM module: explicit `export`s; window bridge for legacy callers.
 *   - `data-panel-name="calendar"` + `at-insp-panel` chrome — the FullWidget
 *     inspector-mount contract (AGENTS.md §9.3).
 */

'use strict';

var TEMPLATE =
  '<div class="at-insp-panel" data-panel-name="calendar" id="at-insp-calendar" role="region" aria-labelledby="at-insp-calendar-title">' +
    '<div class="at-insp-panel-head">' +
      // The plugin's brand SVG, not the 📅 glyph (which prints a "17" day
      // number on Apple's emoji font). `.panel-icon-img` is the shared 26px
      // box defined in src/styles/styles/_panel-primitives.css.
      '<span class="at-insp-panel-icon" aria-hidden="true">' +
        '<img class="panel-icon-img" src="assets/svg/plugins/calendar.svg" alt="" draggable="false">' +
      '</span>' +
      '<span class="at-insp-panel-title" id="at-insp-calendar-title" data-i18n="panel.calendar.title">Calendar</span>' +
      '<span class="at-insp-panel-badge" data-bind="at-insp-calendar-badge">--</span>' +
    '</div>' +
    '<div class="at-insp-calendar-current" data-bind="at-insp-calendar-current"></div>' +
    '<div class="at-insp-calendar-list" data-bind="at-insp-calendar-upcoming"></div>' +
    '<div class="at-insp-calendar-list" data-bind="at-insp-calendar-past"></div>' +
'</div>' +
  // The sheet's one primary action. It is a SIBLING of the panel content,
  // inside `.rail-sheet-body`, so the shell's fullscreen toggle owns the
  // sheet chrome and this button only asks for it — the same contract as
  // GearCloset's `#gc-open-full` and the other panels'
  // `panel-open-full-btn`. It is rendered in the digest (not the full pane):
  // the full pane is already the expanded sheet, so a CTA there would be a
  // button that does the thing that is already done. Distinct id from the
  // panel's own `#cp-open-full` (the two surfaces never share a sheet, but
  // two same-named controls in one document is invalid markup).
  '<button type="button" class="panel-open-full-btn" id="cf-open-full">'
    + '<span aria-hidden="true">⛶</span> ' + _esc(_t('panel.calendar.openFull', 'Open calendar')) + '</button>';

function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      // `v !== key`: lookupKey echoes an undeclared key rather than returning
      // undefined (`js/i18n-bridge.mjs`), so an unguarded lookup paints the key
      // itself into the badge/list. Fall through to the English literal
      // instead — the same guard the card widget and `_sharedPanel.t()` use.
      if (v && v !== key) return v;
    }
  } catch (_) { /* fall through to the literal */ }
  return fallback || key;
}

function _esc(s) {
  if (typeof s !== 'string') return String(s == null ? '' : s);
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function _fmtDate(ms) {
  var d = new Date(ms);
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[d.getMonth()] + ' ' + d.getDate();
}

function _panel() {
  try { return (typeof window !== 'undefined' && window.CalendarPanel) || null; } catch (_) { return null; }
}

function _events() {
  var p = _panel();
  if (!p || typeof p.readEvents !== 'function') return [];
  var list = [];
  try { list = p.readEvents() || []; } catch (_) { return []; }
  // ONE rule for how many trips that is: the panel's own collapse. A repeating
  // plan is expanded into one event per occurrence for the grid, and this view
  // counted every one — "187 upcoming" beside the panel's Upcoming 2 (user
  // report 2026-11-22). Collapsing at the read seam keeps the hero badge and
  // all three lists on the same set, so one plan is one trip everywhere.
  if (typeof p.collapseSeries === 'function') {
    try { list = p.collapseSeries(list) || list; } catch (_) { /* keep the raw set */ }
  }
  return list;
}

function _status(ev) {
  var p = _panel();
  if (p && typeof p.statusOf === 'function') {
    try {
      var st = p.statusOf(ev);
      // The panel distinguishes 'today' (covers today by date) from 'current'
      // (actively in-progress). Both mean the trip is on today — this surface
      // has one "current" slot, so treat them the same.
      if (st === 'today') return 'current';
      return st;
    } catch (_) { /* fall through */ }
  }
  var d = new Date();
  var today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // `_lastDay(ev)`, not `endMs`: the event end is EXCLUSIVE, so a trip is past
  // once its last COVERED day is behind us.
  if (_lastDay(ev) < today) return 'past';
  if (ev.startMs <= today) return 'current';
  return 'future';
}

/** The last day the trip covers, as local midnight. `TripCalendar.planEvent`
 *  ends an event where the next one begins (RFC 5545 DTEND), so a 1-day trip on
 *  the 31st has `endMs` = Nov 1 — printing that as "the day it ends" reads a
 *  1-day trip as 2. Asked of the panel, which owns the event shape; derived here
 *  only if the panel does not answer. */
function _lastDay(ev) {
  var p = _panel();
  if (p && typeof p.lastDayOf === 'function') {
    try { return Number(p.lastDayOf(ev)); } catch (_) { /* fall through */ }
  }
  var e = new Date(ev.endMs);
  return new Date(e.getFullYear(), e.getMonth(), e.getDate() - 1).getTime();
}

/** "Oct 31" or, when the trip covers more than one day, the range it covers. */
function _when(ev) {
  var start = _fmtDate(ev.startMs);
  var end = _lastDay(ev);
  // Same local day as the start → a one-day trip states one date, not a range
  // whose two ends are the same day.
  if (end <= ev.startMs) return start;
  return start + ' \u2013 ' + _fmtDate(end);
}

function _setBind(slotEl, key, value) {
  if (!slotEl || !key || value == null) return;
  try {
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = String(value);
  } catch (_) { /* no slot yet — the render below is the fallback */ }
}

function _rowHtml(ev, status) {
  var when = _when(ev);
  return '<div class="cal-row" data-cal-row="' + _esc(ev.id) + '">'
    + '<span class="cal-row-dot cal-row-dot--' + _esc(status) + '" aria-hidden="true"></span>'
    + '<span class="cal-row-main">'
    + '<span class="cal-row-name">' + _esc(ev.name) + '</span>'
    + '<span class="cal-row-when">' + _esc(when) + (ev.origin ? ' \u00b7 ' + _esc(ev.origin) : '') + '</span>'
    + '</span>'
    + '<button type="button" class="cal-row-export" data-cal-export="' + _esc(ev.id) + '"'
    + ' data-i18n="panel.calendar.exportTrip">' + _esc(_t('panel.calendar.exportTrip', 'Add to calendar')) + '</button>'
    + '</div>';
}

/** The three regions, built separately so each host keeps its own scroll
 *  region; `buildFullHtml()` is the same markup concatenated, which is what
 *  the tests read. */
function _currentHtml(list) {
  for (var i = 0; i < list.length; i++) {
    var ev = list[i];
    if (_status(ev) !== 'current') continue;
    return '<div class="cal-current">'
      + '<span class="cal-current-pill">' + _esc(_t('panel.calendar.current', 'Current')) + '</span>'
      + '<span class="cal-current-name">' + _esc(ev.name) + '</span>'
      + '<span class="cal-current-when">' + _esc(_when(ev)) + '</span>'
      + '</div>';
  }
  return '';
}

function _upcomingHtml(list) {
  var rows = [];
  for (var i = 0; i < list.length; i++) {
    var st = _status(list[i]);
    if (st === 'past' || st === 'current') continue;
    rows.push(list[i]);
  }
  rows.sort(function (a, b) { return a.startMs - b.startMs; });
  var html = '<h3 class="cal-list-title" data-i18n="widget.calendar.upcoming">' + _esc(_t('widget.calendar.upcoming', 'Upcoming')) + '</h3>';
  if (!rows.length) {
    return html + '<p class="cal-empty" data-i18n="widget.calendar.noUpcomingRows">' + _esc(_t('widget.calendar.noUpcomingRows', 'No upcoming trip.')) + '</p>';
  }
  for (var r = 0; r < rows.length; r++) html += _rowHtml(rows[r], _status(rows[r]));
  return html;
}

function _pastHtml(list) {
  var rows = [];
  for (var i = 0; i < list.length; i++) if (_status(list[i]) === 'past') rows.push(list[i]);
  // Past reads backward: the most recent trip is the one a reader wants first.
  rows.sort(function (a, b) { return b.startMs - a.startMs; });
  var html = '<h3 class="cal-list-title" data-i18n="panel.calendar.past">' + _esc(_t('panel.calendar.past', 'Past')) + '</h3>';
  if (!rows.length) {
    return html + '<p class="cal-empty" data-i18n="widget.calendar.noPastRows">' + _esc(_t('widget.calendar.noPastRows', 'No past trip yet.')) + '</p>';
  }
  for (var p = 0; p < rows.length; p++) html += _rowHtml(rows[p], 'past');
  return html;
}

function buildFullHtml() {
  var list = _events();
  return _currentHtml(list) + _upcomingHtml(list) + _pastHtml(list);
}

function renderCalendarFull(slotEl) {
  if (!slotEl) return;
  var list = _events();
  var upcomingCount = 0;
  for (var i = 0; i < list.length; i++) if (_status(list[i]) !== 'past') upcomingCount++;
  _setBind(slotEl, 'at-insp-calendar-badge', _t('widget.calendar.badgeUpcoming', '{n} upcoming').replace('{n}', String(upcomingCount)));
  try {
    var cur = slotEl.querySelector('[data-bind="at-insp-calendar-current"]');
    var up = slotEl.querySelector('[data-bind="at-insp-calendar-upcoming"]');
    var past = slotEl.querySelector('[data-bind="at-insp-calendar-past"]');
    if (cur) cur.innerHTML = _currentHtml(list);
    if (up) up.innerHTML = _upcomingHtml(list);
    if (past) past.innerHTML = _pastHtml(list);
  } catch (_) { /* an unqueryable slot leaves the template in place */ }
}

function mountCalendarFull(slotEl, props) {
  void props;
  if (!slotEl) return;
  slotEl.innerHTML = TEMPLATE;
  renderCalendarFull(slotEl);
  if (!slotEl._calWired && typeof slotEl.addEventListener === 'function') {
    slotEl._calWired = true;
    slotEl._calOnClick = function (e) {
      var target = (e && e.target) || null;
      if (!target || typeof target.closest !== 'function') return;
      var btn = target.closest('[data-cal-export]');
      if (!btn) return;
      var id = btn.getAttribute('data-cal-export');
      var p = _panel();
      // The panel owns the export action (and its toast copy); a missing
      // panel means there is nothing to hand the trip to.
      if (p && typeof p.exportTrip === 'function') {
        try { p.exportTrip(id); } catch (_) { /* the panel reports its own failures */ }
      }
    };
    slotEl.addEventListener('click', slotEl._calOnClick);
    // The open-full CTA asks the SHELL to expand — it never mounts anything
    // itself, so it is wired here rather than left to a global (the same
    // contract GearCloset's #gc-open-full uses: find the wrapper, toggle
    // fullscreen). A CTA with no handler is a dead button.
    var openFull = slotEl.querySelector('#cf-open-full');
    if (openFull && typeof openFull.addEventListener === 'function') {
      openFull.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }
  }
}

function unmountCalendarFull(slotEl) {
  if (!slotEl) return;
  if (slotEl._calOnClick && typeof slotEl.removeEventListener === 'function') {
    try { slotEl.removeEventListener('click', slotEl._calOnClick); } catch (_) { /* best-effort */ }
  }
  slotEl._calWired = false;
  slotEl._calOnClick = null;
  slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.CalendarFullTemplate = TEMPLATE;
  window.mountCalendarFull = mountCalendarFull;
  window.unmountCalendarFull = unmountCalendarFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('CalendarFull', {
      mount: mountCalendarFull,
      unmount: unmountCalendarFull
    });
  }
}

export { TEMPLATE, buildFullHtml, renderCalendarFull, mountCalendarFull, unmountCalendarFull };
