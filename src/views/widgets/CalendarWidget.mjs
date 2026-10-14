/**
 * CalendarWidget.mjs — dashboard Calendar widget (Pro `calendar` plugin).
 * ======================================================================
 *
 * The compact view of the trip calendar: the trip you are on (if any), the
 * next trips, and one CTA into the panel where the full month grid, the
 * agenda, the search and the `.ics` export live.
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

/** Two-digit day, locale-independent (the row is a compact summary; the panel
 *  owns the localized month name). */
function _fmtDate(ms) {
  var d = new Date(ms);
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[d.getMonth()] + ' ' + d.getDate();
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
  if (d <= 0) return _t('widget.calendar.startsToday', 'starts today');
  if (d === 1) return _t('widget.calendar.startsTomorrow', 'starts tomorrow');
  return _t('widget.calendar.startsInDays', 'in {n} days').replace('{n}', String(d));
}

function _endsIn(ev, todayMs) {
  var d = _daysBetween(todayMs, ev.endMs);
  if (d <= 0) return _t('widget.calendar.endsToday', 'ends today');
  if (d === 1) return _t('widget.calendar.endsTomorrow', 'ends tomorrow');
  return _t('widget.calendar.endsInDays', 'ends in {n} days').replace('{n}', String(d));
}

function _panel() {
  try { return (typeof window !== 'undefined' && window.CalendarPanel) || null; } catch (_) { return null; }
}

function _events() {
  var p = _panel();
  if (!p || typeof p.readEvents !== 'function') return [];
  try { return p.readEvents() || []; } catch (_) { return []; }
}

function _status(ev) {
  var p = _panel();
  if (p && typeof p.statusOf === 'function') {
    try { return p.statusOf(ev); } catch (_) { /* fall through */ }
  }
  var today = _startOfDay(Date.now());
  if (ev.endMs < today) return 'past';
  if (ev.startMs <= today) return 'current';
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
  out.sort(function (a, b) {
    var ac = _status(a) === 'current' ? 0 : 1;
    var bc = _status(b) === 'current' ? 0 : 1;
    if (ac !== bc) return ac - bc;
    return a.startMs - b.startMs;
  });
  return out;
}

function buildWidgetHtml(props) {
  void props;
  var list = _events();
  var todayMs = _startOfDay(Date.now());
  var up = _upcoming(list);

  // The upcoming set, split ONCE: the current trip leads, the rest are rows.
  // The collapsed preview reads the same first fact the expanded card states.
  var current = null;
  var rows = [];
  for (var i = 0; i < up.length; i++) {
    if (_status(up[i]) === 'current') { current = up[i]; continue; }
    rows.push(up[i]);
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
    + '<span class="w-emoji" aria-hidden="true">📅</span>'
    + '<span class="w-title" id="wc-title" data-i18n="panel.calendar.title">Calendar</span>'
    + '<span class="w-meta">' + _esc(_t('widget.calendar.badgeUpcoming', '{n} upcoming').replace('{n}', String(up.length))) + '</span>'
    + '</div>';

  // The collapsed reading: the trip you are on, else the next one, else the
  // empty line — the same first fact the expanded card leads with.
  var miniTxt;
  if (current) miniTxt = current.name + ' · ' + _endsIn(current, todayMs);
  else if (rows.length) miniTxt = rows[0].name + ' · ' + _relative(rows[0], todayMs);
  else miniTxt = _t('panel.calendar.empty', 'No trips yet — plan one and it appears here.');
  var mini = '<div class="widget-mini-preview wc-mini">'
    + '<span class="mp-ico" aria-hidden="true">📅</span>'
    + '<span class="wc-mini-txt">' + _esc(miniTxt) + '</span>'
    + '</div>';

  var body;
  if (!list.length) {
    body = '<div class="wc-empty">'
      + '<p class="wc-empty-txt" data-i18n="panel.calendar.empty">' + _esc(_t('panel.calendar.empty', 'No trips yet \u2014 plan one and it appears here.')) + '</p>'
      + '<button type="button" class="wc-cta" data-wc-action="add" data-i18n="panel.calendar.addTrip">' + _esc(_t('panel.calendar.addTrip', 'Add Trip')) + '</button>'
      + '</div>';
  } else if (!up.length) {
    body = '<div class="wc-empty">'
      + '<p class="wc-empty-txt" data-i18n="widget.calendar.noUpcoming">' + _esc(_t('widget.calendar.noUpcoming', 'No upcoming trip \u2014 every trip in the calendar is past.')) + '</p>'
      + '<button type="button" class="wc-cta" data-wc-action="add" data-i18n="panel.calendar.addTrip">' + _esc(_t('panel.calendar.addTrip', 'Add Trip')) + '</button>'
      + '</div>';
  } else {
    body = '';
    if (current) {
      body += '<div class="wc-current">'
        + '<span class="wc-pill">' + _esc(_t('panel.calendar.current', 'Current')) + '</span>'
        + '<span class="wc-current-name">' + _esc(current.name) + '</span>'
        + '<span class="wc-current-when">' + _esc(_fmtDate(current.startMs) + ' \u2013 ' + _fmtDate(current.endMs) + ' \u00b7 ' + _endsIn(current, todayMs)) + '</span>'
        + '</div>';
    }
    if (rows.length) {
      body += '<div class="wc-rows">';
      for (var r = 0; r < rows.length && r < 3; r++) {
        body += '<button type="button" class="wc-row" data-wc-action="open">'
          + '<span class="wc-row-name">' + _esc(rows[r].name) + '</span>'
          + '<span class="wc-row-when">' + _esc(_fmtDate(rows[r].startMs) + ' \u00b7 ' + _relative(rows[r], todayMs)) + '</span>'
          + '</button>';
      }
      body += '</div>';
      if (rows.length > 3) {
        body += '<div class="wc-more">' + _esc(_t('widget.calendar.moreUpcoming', '+{n} more upcoming').replace('{n}', String(rows.length - 3))) + '</div>';
      }
    }
  }

  var foot = '<div class="wc-foot">'
    + '<button type="button" class="wc-open" data-wc-action="open" data-i18n="widget.calendar.open">'
    + _esc(_t('widget.calendar.open', 'Open calendar')) + '</button>'
    + '</div>';

  var offline = _isOffline()
    ? '<div class="wc-offline" role="status">' + _esc(_t('panel.calendar.offline', 'Offline \u2014 showing trips saved on this device.')) + '</div>'
    : '';

  return '<div class="widget widget-calendar" data-panel-name="calendar" role="region" aria-labelledby="wc-title">'
    + head + mini + '<div class="wc-body">' + body + '</div>' + offline + foot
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
      // seam live there); 'open' just opens the panel.
      _openPanel(action === 'add' ? { openAdd: true } : undefined);
    };
    slotEl.addEventListener('click', slotEl._wcOnClick);
  }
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
