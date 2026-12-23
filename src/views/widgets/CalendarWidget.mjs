/**
 * CalendarWidget.mjs — dashboard Calendar widget (Pro `calendar` plugin).
 * ======================================================================
 *
 * The compact view of the trip calendar: what TODAY holds (the trip you are on,
 * with its day-of-trip progress), then the next trips. Every row — including
 * the today line — opens the panel, where the full month grid, the agenda, the
 * search and the `.ics` export live. There is no footer CTA: it repeated a tap
 * the rows already offer (user request 2026-10).
 *
 * WHERE THE DATA COMES FROM — the panel, on purpose. This widget does not
 * re-read the five trip keys and re-plan the events; it asks
 * `window.CalendarPanel.readEvents()`, the same reader the panel's own grid
 * uses, and `CalendarPanel.statusOf(ev)` for past / current / upcoming. Two
 * readers over the same five keys is how a dashboard card and its panel start
 * disagreeing about what is "next" (AGENTS.md §4.3, one owner per question).
 * The widget degrades to its empty state when the panel is not loaded yet —
 * it never invents a second reading of the trips.
 *
 * CREATION IS THE PANEL'S. The empty state's "Add Trip" opens the panel with
 * `{ openAdd: true }`, so the shared `globalConfirmTripCreation` gate and the
 * designer mount seam stay in ONE place instead of being duplicated here.
 *
 * Mount contract:
 *   window.mountCalendarWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountCalendarWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - Real ESM module: explicit `export`s; window bridge kept for legacy callers.
 *   - `data-panel-name="calendar"` on the root — the inspector-mount contract.
 *   - Icon: the plugin's brand SVG (`assets/svg/plugins/calendar.svg`), never
 *     the 📅 glyph, which prints a "17" day number in Apple's emoji font.
 *   - Strings: `data-i18n` keys on static labels (the reapply walker
 *     translates them on a locale flip) + `_t()` for the values composed at
 *     render time. Reused panel keys are shared on purpose — same words, one
 *     entry (AGENTS.md §9.7).
 */

'use strict';

// ═══ i18n ═════════════════════════════════════════════════════════════════
// Prefer the shell bridge; fall back to the English literal so the widget
// still renders in a sandbox (unit tests, pre-boot).
//
// `v !== key` is a missing-key guard, not a formality. `window.globalT` is
// `lookupKey(key, dict, locale)`, and lookupKey ECHOES the key for an entry the
// dictionary does not declare (`js/i18n-bridge.mjs`) — so without the guard an
// undeclared key renders as itself and the card printed
// `widget.calendar.startsToday` where "starts today" belonged. Treating the
// echoed key as "no translation" keeps the English literal instead. Same guard
// as TripHistoryWidget, `_sharedPanel.t()`, and the `[data-i18n]` walker.
function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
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

// The plugin's brand SVG. `fixtures/plugin-surfaces.json5` declares the glyph
// fallback (🗓️) for the catalogue; this is the mark the card itself paints,
// and it is the same path the rail tab, the Widget Gallery and the panel hero
// use, so all four show one icon. The 📅 glyph it replaces rendered a printed
// day number ("17") on Apple's emoji font — the wrong fact for a card whose
// header states the dates it actually found (user request 2026-10).
var BRAND_ICON = 'assets/svg/plugins/calendar.svg';
function _iconHtml(cls) {
  return '<img class="' + cls + '" src="' + BRAND_ICON + '" alt="" aria-hidden="true" draggable="false">';
}

/** The active locale, from the same key the shell writes (`td_locale`). The
 *  widget composes dates at render time, so it cannot rely on the walker. */
function _locale() {
  try {
    var saved = (typeof localStorage !== 'undefined' && localStorage.getItem('td_locale')) || '';
    if (saved === 'es' || saved === 'en') return saved;
  } catch (_) { /* no storage — try the navigator below */ }
  try {
    var nav = (typeof navigator !== 'undefined' && navigator && navigator.language) || '';
    if (/^es/i.test(nav)) return 'es';
  } catch (_) { /* the fallback is English */ }
  return 'en';
}

/** Short date — locale-aware through `toLocaleDateString`, with the fixed
 *  English table as the pre-Intl fallback. The card states real dates (a trip
 *  range, a trip's start), so "Oct 20" must not appear in a Spanish card. */
function _fmtDate(ms) {
  var d = new Date(ms);
  try {
    var out = d.toLocaleDateString(_locale() === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' });
    if (out) return out;
  } catch (_) { /* fall through to the table */ }
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[d.getMonth()] + ' ' + d.getDate();
}

function _isRaceEvent(ev) {
  return !!(ev && String(ev.type || '').toLowerCase() === 'race');
}
function _raceOverlayHtml() {
  return '<span class="cp-race-overlay" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg></span>';
}
/** The trip's activity glyph, read from the SHARED activity metadata
 *  (`window.GearKit.actMeta(...).icon` — the same map the Gear Optimizer's chips
 *  and pills read), so the card cannot invent a second activity vocabulary. No
 *  map on this surface → nothing drawn, never a wrong glyph. */
function _actGlyph(activity, ev) {
  if (!activity) return '';
  try {
    var GK = (typeof window !== 'undefined' && window.GearKit) || null;
    var meta = GK && typeof GK.actMeta === 'function' ? GK.actMeta(activity) : null;
    if (meta && meta.icon) return '<span class="wc-ico" aria-hidden="true">' + meta.icon + (_isRaceEvent(ev) ? _raceOverlayHtml() : '') + '</span>';
  } catch (_) { /* no activity map — the row's own words still say it */ }
  return '';
}

/** Short weekday from the SHARED panel vocabulary (`panel.calendar.dowMon`…):
 *  the card and the panel spell the days the same way, in both locales, from
 *  one set of entries (AGENTS.md §9.7). Indexed by `getDay()` (0 = Sunday). */
var DOW_KEYS = ['panel.calendar.dowSun', 'panel.calendar.dowMon', 'panel.calendar.dowTue',
  'panel.calendar.dowWed', 'panel.calendar.dowThu', 'panel.calendar.dowFri', 'panel.calendar.dowSat'];
var DOW_FALLBACK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function _dow(ms) {
  var d = new Date(ms);
  return _t(DOW_KEYS[d.getDay()], DOW_FALLBACK[d.getDay()]);
}

function _startOfDay(ms) {
  var d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function _daysBetween(fromMs, toMs) {
  return Math.round((_startOfDay(toMs) - _startOfDay(fromMs)) / 86400000);
}

/** "starts today" / "starts tomorrow" / "in 5 days" — the widget's own
 *  vocabulary, so the day count is a word rather than a bare number. */
function _relative(ev, todayMs) {
  var d = _daysBetween(todayMs, ev.startMs);
  if (d === 0) return _t('widget.calendar.startsToday', 'starts today');
  if (d < 0) return _t('widget.calendar.startedDaysAgo', 'started {n} days ago').replace('{n}', String(Math.abs(d)));
  if (d === 1) return _t('widget.calendar.startsTomorrow', 'starts tomorrow');
  return _t('widget.calendar.startsInDays', 'in {n} days').replace('{n}', String(d));
}

function _endsIn(ev, todayMs) {
  // The end is EXCLUSIVE, so the trip ends on the day BEFORE it — "ends in 2
  // days" for a trip whose last day is two days out, not three.
  var d = _daysBetween(todayMs, _lastDay(ev));
  if (d <= 0) return _t('widget.calendar.endsToday', 'ends today');
  if (d === 1) return _t('widget.calendar.endsTomorrow', 'ends tomorrow');
  return _t('widget.calendar.endsInDays', 'ends in {n} days').replace('{n}', String(d));
}

/** The last day the trip covers, as local midnight — `endMs` is exclusive. */
function _lastDay(ev) {
  var p = _panel();
  if (p && typeof p.lastDayOf === 'function') {
    try { return Number(p.lastDayOf(ev)); } catch (_) { /* fall through */ }
  }
  var e = new Date(ev.endMs);
  return new Date(e.getFullYear(), e.getMonth(), e.getDate() - 1).getTime();
}

/** How many days the trip covers — the divisor of "Day n of t". Asked of the
 *  panel (the ONE owner of the event shape) so this card cannot state a
 *  different length than the grid; the derivation is the fallback for a panel
 *  that does not answer. */
function _spanDays(ev) {
  var p = _panel();
  if (p && typeof p.spanOf === 'function') {
    try {
      var n = Number(p.spanOf(ev));
      if (isFinite(n) && n > 0) return Math.round(n);
    } catch (_) { /* fall through */ }
  }
  var days = Math.round((_startOfDay(ev.endMs) - _startOfDay(ev.startMs)) / 86400000);
  return days > 0 ? days : 1;
}

/** Which day of the trip TODAY is (1-based), clamped into the span so a trip
 *  with a stale end date still reads "Day 5 of 5" rather than "Day 9 of 5". */
function _dayIndex(ev, todayMs) {
  var total = _spanDays(ev);
  var i = _daysBetween(ev.startMs, todayMs) + 1;
  if (i < 1) i = 1;
  if (i > total) i = total;
  return i;
}

/** "Day 3 of 5" — the progress a bare date range cannot state. A single-day
 *  trip has no meaningful fraction, so it says so instead of "Day 1 of 1". */
function _progress(ev, todayMs) {
  var total = _spanDays(ev);
  if (total <= 1) return _t('widget.calendar.oneDay', 'One day');
  return _t('widget.calendar.dayOf', 'Day {n} of {t}')
    .replace('{n}', String(_dayIndex(ev, todayMs)))
    .replace('{t}', String(total));
}

function _panel() {
  try { return (typeof window !== 'undefined' && window.CalendarPanel) || null; } catch (_) { return null; }
}

function _events() {
  var p = _panel();
  if (!p || typeof p.readEvents !== 'function') return [];
  try { return p.readEvents() || []; } catch (_) { return []; }
}

/**
 * The events a DATED card can place: a finite, plausible start day.
 *
 * The panel keeps undated and corrupt records so its agenda can still surface
 * them (under "Undated" and in search) — that is the right call for a list of
 * everything. This card's every line is a date ("Thu, Jan 1 · starts today"),
 * so a null/epoch/placeholder start can only produce a phantom trip with a
 * made-up day beside "Nothing planned today" (user report). Filtering here,
 * at the single read seam, is what keeps the badge, the week strip, the today
 * line and the rows all counting the SAME set — a filter applied to the rows
 * alone leaves a badge claiming "1 upcoming" for a row that was dropped.
 */
function _datedEvents(list) {
  var out = [];
  if (!list || !list.length) return out;
  for (var i = 0; i < list.length; i++) {
    var ev = list[i];
    if (!ev || ev.undated) continue;
    var ms = Number(ev.startMs);
    if (!isFinite(ms) || ms === 0) continue;
    if (new Date(ms).getFullYear() < 2000) continue;
    out.push(ev);
  }
  return out;
}

function _status(ev) {
  var p = _panel();
  if (p && typeof p.statusOf === 'function') {
    try { return p.statusOf(ev); } catch (_) { /* fall through */ }
  }
  var today = _startOfDay(Date.now());
  // Compare by DAY, not timestamp: a timed start later today must still be
  // "current", not "future" (otherwise a trip starting today can render as an
  // upcoming row with "starts today" while "Today" says nothing planned).
  var startDay = _startOfDay(ev.startMs);
  // `_lastDay(ev)`, not `endMs`: the event end is EXCLUSIVE (RFC 5545 DTEND).
  if (_lastDay(ev) < today) return 'past';
  if (startDay <= today) return 'current';
  return 'future';
}

function _isOffline() {
  try { return typeof navigator !== 'undefined' && navigator && navigator.onLine === false; } catch (_) { return false; }
}

function _openPanel(props) {
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('calendar', props || undefined);
    }
  } catch (_) { /* the inspector reports its own failures */ }
}

/** The upcoming set, current trip first, then the next starts in date order. */
function _upcoming(list) {
  var out = [];
  for (var i = 0; i < list.length; i++) {
    if (_status(list[i]) === 'past') continue;
    out.push(list[i]);
  }
  // ONE rule for how many trips that is: the panel's own collapse. A repeating
  // plan is expanded into one event per occurrence for the grid, and this card
  // counted every one of them — a weekly commute read "187 upcoming" beside the
  // panel's Upcoming 2 (user report 2026-11-22). The badge, the `+N more` line
  // and the rows all read this set, so they cannot disagree about one plan.
  var p = _panel();
  if (p && typeof p.collapseSeries === 'function') {
    try { out = p.collapseSeries(out) || out; } catch (_) { /* keep the raw set */ }
  }
  out.sort(function (a, b) {
    var ac = _status(a) === 'current' ? 0 : 1;
    var bc = _status(b) === 'current' ? 0 : 1;
    if (ac !== bc) return ac - bc;
    return a.startMs - b.startMs;
  });
  return out;
}

/** Seven day cells for the week containing today, Monday first (ISO — the
 *  order the Spanish half of the catalogue reads in). A trip's dates are a
 *  RANGE, and a range does not say "the trail is tomorrow": the strip is the
 *  glanceable form of the same events the rows below list, read from the SAME
 *  `_upcoming` set, never a second reader of the trip keys (AGENTS.md §4.3).
 *  Decorative emphasis only — every fact it hints at is stated in text by the
 *  today block or the rows, so the cells are not the sole carrier of it. */
function _weekStripHtml(list, todayMs) {
  var dow = new Date(todayMs).getDay();                     // 0 = Sunday
  var weekStart = todayMs - ((dow + 6) % 7) * 86400000;     // back to Monday
  var cells = '';
  for (var i = 0; i < 7; i++) {
    var dayMs = weekStart + i * 86400000;
    var dayNum = new Date(dayMs).getDate();
    // Hoisted: the value is escaped below, but keeping the `+` out of the
    // attribute expression is what `audit:attr-escaping` can verify statically.
    var dayTitle = _dow(dayMs) + ' ' + dayNum;
    var isToday = dayMs === todayMs;
    var onTrip = false;
    for (var k = 0; k < list.length; k++) {
      if (dayMs >= _startOfDay(list[k].startMs) && dayMs <= _lastDay(list[k])) { onTrip = true; break; }
    }
    cells += '<span class="wc-day' + (isToday ? ' is-today' : '') + (onTrip ? ' is-trip' : '') + '"'
      + ' title="' + _esc(dayTitle) + '">'
      + '<span class="wc-day-k">' + _esc(_dow(dayMs)) + '</span>'
      + '<span class="wc-day-n">' + _esc(String(dayNum)) + '</span>'
      + (onTrip ? '<span class="wc-day-dot" aria-hidden="true"></span>' : '')
      + '</span>';
  }
  return '<div class="wc-week" role="group" aria-label="'
    + _esc(_t('widget.calendar.weekAria', 'This week')) + '">' + cells + '</div>';
}

function buildWidgetHtml(props) {
  void props;
  var all = _events();
  var list = _datedEvents(all);
  var todayMs = _startOfDay(Date.now());
  var up = _upcoming(list);

  // The upcoming set, split ONCE: the current trip leads, the rest are rows.
  // The collapsed preview reads the same first fact the expanded card states.
  var current = null;
  var currentStarted = false;
  var rows = [];
  for (var i = 0; i < up.length; i++) {
    var ev = up[i];
    var st = _status(ev);
    // The panel distinguishes 'today' (covers today by date, not actively
    // in-progress) from 'current' (explicitly inProgress/live-matched). Both
    // mean the trip is on today — the "Today" block must show either, never
    // "Nothing planned today" while a same-day trip is pushed to rows.
    var started = (st === 'current');
    if (st === 'today') st = 'current';
    // Defensive: a trip whose start falls today must be treated as current so
    // we never render "Nothing planned today" alongside a "starts today" row.
    if (st === 'future' && _daysBetween(ev.startMs, todayMs) === 0) st = 'current';
    if (st === 'current') { if (!current) { current = ev; currentStarted = started; } continue; }
    // Upcoming rows show future trips only. A past-started event that is not
    // current is stale and should not read as "started X days ago".
    if (_startOfDay(ev.startMs) < todayMs) continue;
    rows.push(ev);
  }

  // ── Canonical widget chrome (the BaseWidget contract) ──────────────────
  // The root carries the shared `.widget` card class — background, border,
  // radius, padding, shadow and the `data-widget-tint` skin all live on it —
  // the header is `.w-h` / `.w-emoji` / `.w-title` / `.w-meta`, and a
  // `.widget-mini-preview` row is a DIRECT child. WidgetRegistry collapses a
  // card by hiding every direct child except `.w-h` and
  // `.widget-mini-preview`, and BaseWidget.installHeaderCollapse only matches
  // a tap inside `.widget .w-h`. A panel-shaped `.wc-head` under a bare
  // `.widget-calendar` root got neither, so the card painted with no chrome
  // and went blank when collapsed.
  var head = '<div class="w-h">'
    + '<span class="w-emoji" aria-hidden="true">' + _iconHtml('w-emoji-img') + '</span>'
    + '<span class="w-title" id="wc-title" data-i18n="panel.calendar.title">Calendar</span>'
    + '<span class="w-meta">' + _esc(_t('widget.calendar.badgeUpcoming', '{n} upcoming').replace('{n}', String(rows.length))) + '</span>'
    + '</div>';

  // The collapsed reading: the trip you are on, else the next one, else the
  // empty line — the same first fact the expanded card leads with.
  var miniTxt;
  if (current) miniTxt = current.name + ' · ' + _endsIn(current, todayMs);
  else if (rows.length) miniTxt = rows[0].name + ' · ' + _relative(rows[0], todayMs);
  // Same honesty rule as the body: only a user with NO trips gets "No trips
  // yet". One whose trips are all undated has trips — the card just has no
  // date to state, so the collapsed row must not deny them either.
  else if (all.length) miniTxt = _t('widget.calendar.noUpcomingTitle', 'No upcoming trips');
  else miniTxt = _t('panel.calendar.empty', 'No trips yet — plan one and it appears here.');
  var mini = '<div class="widget-mini-preview wc-mini">'
    + '<span class="mp-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4"></path><path d="M8 2v4"></path><path d="M3 10h18"></path></svg></span>'
    + '<span class="wc-mini-txt">' + _esc(miniTxt) + '</span>'
    + '</div>';

  var body;
  // Empty states lead with the card's own art and a title, then the action:
  // a lone sentence beside a button read as a broken list rather than the
  // invitation a new user needs. ONE builder, so both empty branches cannot
  // drift apart (no trips / every trip already past).
  var emptyCta = '<button type="button" class="wc-cta" data-wc-action="add" data-i18n="panel.calendar.addTrip">'
    + _esc(_t('panel.calendar.addTrip', 'Add Trip')) + '</button>';
  function _wcEmpty(titleKey, titleFallback) {
    return '<div class="wc-empty">'
      + '<span class="wc-empty-art" aria-hidden="true">' + _iconHtml('wc-empty-img') + '</span>'
      + '<p class="wc-empty-title" data-i18n="' + titleKey + '">' + _esc(_t(titleKey, titleFallback)) + '</p>'
      + '<p class="wc-empty-txt" data-i18n="panel.calendar.emptyHint">' + _esc(_t('panel.calendar.emptyHint', 'Plan one and it appears here with its dates.')) + '</p>'
      + emptyCta
      + '</div>';
  }
  // `all`, not `list`: a user whose only trips are undated HAS trips, and the
  // empty copy must not tell them they have none.
  if (!all.length) {
    body = _wcEmpty('panel.calendar.emptyTitle', 'No trips yet');
  } else if (!up.length) {
    body = _wcEmpty('widget.calendar.noUpcomingTitle', 'No upcoming trips');
  } else {
    // ── Today, then what is next ─────────────────────────────────────────
    // The trip you are on IS today's answer, so it is stated ONCE here: the
    // card used to render a separate "Current" block whose name and dates this
    // line now carries, plus the progress a date range alone cannot state
    // ("Day 3 of 5" — user request 2026-10). The line is a button: with the
    // retired footer CTA it is one of the card's two routes into the panel.
    body = _weekStripHtml(up, todayMs);
    if (current) {
      // Today info + start/resume are one combined card. The info opens the
      // panel; the action returns to the trip. "Resume" when actively started,
      // "Start trip" when covering today but not yet started.
      var tripActionKey = currentStarted ? 'widget.calendar.resumeTrip' : 'widget.calendar.startTrip';
      var tripActionLabel = currentStarted ? _t('widget.calendar.resumeTrip', 'Resume trip') : _t('widget.calendar.startTrip', 'Start trip');
      // The two labels are two different DESTINATIONS: a started trip resumes
      // (Active Trip), an unstarted one still has to be planned — it opens the
      // Trip Designer (user request 2026-11-26). The event id rides the button
      // so the handler reads the very event this card painted instead of
      // re-deriving which trip is current.
      var tripActionAction = currentStarted ? 'resume' : 'start';
      var tripActionId = (current && current.id) ? _esc(String(current.id)) : '';
      body += '<div class="wc-today wc-today--active">'
        + '<button type="button" class="wc-today-open" data-wc-action="open">'
        + '<span class="wc-today-top">'
        + '<span class="wc-today-k">' + _esc(_t('widget.calendar.today', 'Today')) + '</span>'
        + '<span class="wc-today-dates">' + _esc(_fmtDate(current.startMs) + ' \u2013 ' + _fmtDate(current.endMs)) + '</span>'
        + '</span>'
        + '<span class="wc-today-name">' + _actGlyph(current.activity, current) + _esc(current.name) + '</span>'
        + '<span class="wc-today-when">' + _esc(_progress(current, todayMs) + ' \u00b7 ' + _endsIn(current, todayMs)) + '</span>'
        + '</button>'
        + '<button type="button" class="wc-resume" data-wc-action="' + tripActionAction + '"'
        + (tripActionId ? ' data-wc-trip="' + tripActionId + '"' : '') + '>'
        + '<svg class="wc-resume-ico" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>'
        + '<span data-i18n="' + tripActionKey + '">' + _esc(tripActionLabel) + '</span>'
        + '</button>'
        + '</div>';
    } else {
      body += '<div class="wc-today wc-today--none">'
        + '<span class="wc-today-top"><span class="wc-today-k">' + _esc(_t('widget.calendar.today', 'Today')) + '</span></span>'
        + '<span class="wc-today-name">' + _esc(_t('widget.calendar.nothingToday', 'Nothing planned today')) + '</span>'
        + '</div>';
    }
    if (rows.length) {
      body += '<div class="wc-rows">';
      for (var r = 0; r < rows.length && r < 3; r++) {
        // The weekday leads the row: it is the fact a person plans around, and
        // it is what makes "Oct 20" mean something at a glance.
        body += '<button type="button" class="wc-row" data-wc-action="open">'
          + '<span class="wc-row-name">' + _actGlyph(rows[r].activity, rows[r]) + _esc(rows[r].name) + '</span>'
          + '<span class="wc-row-when">' + _esc(_dow(rows[r].startMs) + ', ' + _fmtDate(rows[r].startMs) + ' \u00b7 ' + _relative(rows[r], todayMs)) + '</span>'
          + '</button>';
      }
      body += '</div>';
      if (rows.length > 3) {
        body += '<div class="wc-more">' + _esc(_t('widget.calendar.moreUpcoming', '+{n} more upcoming').replace('{n}', String(rows.length - 3))) + '</div>';
      }
    }
  }

  var offline = _isOffline()
    ? '<div class="wc-offline" role="status">' + _esc(_t('panel.calendar.offline', 'Offline \u2014 showing trips saved on this device.')) + '</div>'
    : '';

  return '<div class="widget widget-calendar" data-panel-name="calendar" role="region" aria-labelledby="wc-title">'
    + head + mini + '<div class="wc-body">' + body + '</div>' + offline
    + '</div>';
}

function mountCalendarWidget(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = buildWidgetHtml(props);
  // ONE delegated listener on the slot: rows, the CTA and the empty state's
  // Add Trip all route through it, so a re-render cannot leave a stale
  // handler behind (the slot outlives the markup).
  if (!slotEl._wcWired && typeof slotEl.addEventListener === 'function') {
    slotEl._wcWired = true;
    slotEl._wcOnClick = function (e) {
      var target = (e && e.target) || null;
      if (!target || typeof target.closest !== 'function') return;
      var el = target.closest('[data-wc-action]');
      if (!el) return;
      var action = el.getAttribute('data-wc-action');
      // 'add' runs the panel's own add flow (the create gate + the designer
      // seam live there); 'start' opens the Trip Designer pre-filled with the
      // planned trip; 'resume' hands the shell back to the running trip;
      // 'open' just opens the panel.
      if (action === 'start') {
        var tripId = (typeof el.getAttribute === 'function') ? el.getAttribute('data-wc-trip') : null;
        _startCurrentTrip(tripId);
        return;
      }
      if (action === 'resume') { _resumeCurrentTrip(); return; }
      _openPanel(action === 'add' ? { openAdd: true } : undefined);
    };
    slotEl.addEventListener('click', slotEl._wcOnClick);
  }
}

/** The event this card's action button was rendered for. The id rides the
 *  button, so the handler reads the SAME event the card painted instead of
 *  re-deriving "which trip is current" — that question has one owner (the
 *  panel's `readEvents`/`statusOf`, which this reads through the same seam). */
function _eventById(id) {
  if (!id) return null;
  var list = _events();
  for (var i = 0; i < list.length; i++) {
    if (list[i] && String(list[i].id) === String(id)) return list[i];
  }
  return null;
}

/**
 * "Start trip" — open the TRIP DESIGNER pre-filled with the trip, not the
 * Active Trip (user request 2026-11-26). A trip that covers today but has not
 * been started is still a PLAN: the designer is where a plan is reviewed and
 * created, and jumping to Active Trip skipped that review. "Resume trip"
 * (already started) keeps its destination.
 *
 * The handoff is `_sharedPanel.planTripFromRecord` — the ONE seam every
 * "start / plan this trip" entry uses (trip detail, journal), so the create-trip
 * gate, the designer prefill and the planned-trip linkage stay in one place.
 */
function _startCurrentTrip(eventId) {
  var ev = _eventById(eventId);
  // The panel's events carry the trip record they were planned from, and the
  // seed reads THAT (origin / destination / activity / duration), never the
  // event's calendar fields.
  var record = (ev && ev.trip) ? ev.trip : ev;
  var shared = null;
  try { shared = (typeof window !== 'undefined' && window._sharedPanel) || null; } catch (_) { shared = null; }
  if (record && shared && typeof shared.planTripFromRecord === 'function') {
    try {
      shared.planTripFromRecord(record, {
        mountCanvas: true,
        // The event owns the DATE, the clock owns the TIME — the same rule the
        // trip detail's "Start trip" follows.
        startAtNow: true,
        toast: _t('widget.calendar.startTripToast', 'Trip opened in the designer \u2014 review it, then create the trip.')
      });
      return;
    } catch (_) { /* the mode flip below is the fallback */ }
  }
  // No handoff on this host (sandbox / partial mount): the designer's own mode
  // seam, so the button is never a dead tap.
  try {
    if (typeof window !== 'undefined' && window.globalShellMode &&
        typeof window.globalShellMode.set === 'function' && window.globalShellMode.set('designing')) {
      return;
    }
  } catch (_) { /* fall through to the panel */ }
  _openPanel();
}

/**
 * Go back to the trip that is running: flipping the shell to 'deployed' is the
 * SAME transition the dashboard hero's Resume and the designer's CREATE TRIP
 * use, so the Active Trip canvas mounts through one owner rather than a
 * private mount here. No shell on the page (unit sandbox) → open the panel,
 * which is the card's ordinary route and never a dead tap.
 */
function _resumeCurrentTrip() {
  try {
    if (typeof window !== 'undefined' && window.globalShellMode &&
        typeof window.globalShellMode.set === 'function') {
      window.globalShellMode.set('deployed');
      return;
    }
  } catch (_) { /* fall through to the panel */ }
  _openPanel();
}

function unmountCalendarWidget(slotEl) {
  if (!slotEl) return;
  if (slotEl._wcOnClick && typeof slotEl.removeEventListener === 'function') {
    try { slotEl.removeEventListener('click', slotEl._wcOnClick); } catch (_) { /* best-effort */ }
  }
  slotEl._wcWired = false;
  slotEl._wcOnClick = null;
  slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.mountCalendarWidget = mountCalendarWidget;
  window.unmountCalendarWidget = unmountCalendarWidget;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('Calendar', {
      mount: mountCalendarWidget,
      unmount: unmountCalendarWidget
    });
  }
}

// Real ESM module: the exports are the canonical API; the window assignments
// above are the compatibility bridge for legacy consumers.
export { buildWidgetHtml, mountCalendarWidget, unmountCalendarWidget };
