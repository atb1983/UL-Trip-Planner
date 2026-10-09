/**
 * js/trip-calendar.mjs — trip → calendar event (.ics + Google Calendar URL)
 * =========================================================================
 * ONE owner for turning a trip into a calendar entry, so the trip-detail
 * subpanel and the Active Trip hero ⋯ menu cannot produce two different
 * events for the same trip.
 *
 * Pure + testable: `buildIcs`, `googleCalUrl`, `icsStamp`, `icsSafe`,
 * `planEvent`, `downloadIcs`. The only impure step is `downloadIcs`, which
 * hands the finished blob to the browser and is the one function the callers
 * actually invoke.
 *
 * ── The date-honesty rule (the reason this module exists) ──────────────
 * A trip's `startDate` is EITHER a date alone ("2026-08-23") or a date with a
 * time. They must produce different ICS events:
 *
 *   • Date-only → an ALL-DAY event (`DTSTART;VALUE=DATE` / `DTEND;VALUE=DATE`).
 *     A calendar has no way to say "some time on the 23rd" in a timed field,
 *     and inventing `T00:00:00` would assert the user plans to set off at
 *     midnight — a claim the trip never made. This is the same rule
 *     `atComputeSafetyPenalty` already applies (ActiveTripView.mjs: a
 *     date-only start carries no start TIME, so darkness is unscorable rather
 *     than assumed).
 *   • Date + time → a TIMED event, UTC-stamped.
 *
 * The detection is on the RAW STRING (`/^\d{4}-\d{2}-\d{2}[T ]/`), never on a
 * parsed `Date`: `new Date('2026-08-23')` is midnight UTC and
 * `new Date('2026-08-23T09:00')` is midnight in the viewer's zone — both parse
 * cleanly and both lose the distinction. Reading the string is the only place
 * the difference still exists.
 *
 * ── Duration ──────────────────────────────────────────────────────────
 * `durationDays` is a stored FRACTION (an overnight plan keeps the exact
 * distance to sunrise), so the calendar span is `ceil(durationDays)` — a
 * 6.59-day plan is a 7-day block, and a 0.25-day plan is one day. A missing or
 * non-positive duration is a single day rather than a zero-length event.
 *
 * ── Why not the existing `globalExecuteCalendarAdd`? ──────────────────
 * That seam (SystemController.html) is the canonical Google-Calendar opener
 * and is what weather hazards + the weather timeline already use, so it stays
 * the right door for anything that is genuinely an instant. It has no way to
 * express an all-day event: it takes a date string, and `new Date(dateOnly)`
 * is midnight, then it adds a flat 3600000 ms. Routing a date-only trip through
 * it is exactly the fabrication above. This module therefore builds the event
 * honestly and OPENS Google Calendar itself when the caller wants that,
 * rather than widening a seam every other caller depends on.
 *
 * GAS include-pipeline safe (no ESM statements): attaches `window.TripCalendar`
 * and mirrors the public API for Node tests via the `module.exports` guard.
 */

(function () {
  'use strict';

  // ── Date honesty ────────────────────────────────────────────────────

  /**
   * Does this raw startDate carry a start TIME?
   *
   * A date-only ISO string ("2026-08-23") means the user picked a DAY and
   * never said when. Anything with a `T` or a space separator states a time.
   * Read from the raw string on purpose — see the header.
   */
  function hasStartTime(startDate) {
    if (startDate == null) return false;
    return /^\d{4}-\d{2}-\d{2}[T ]/.test(String(startDate));
  }

  /**
   * The event shape for one trip: { allDay, startMs, endMs, spanDays }.
   *
   * An all-day span is computed in LOCAL calendar days and the end is
   * EXCLUSIVE (`DTEND;VALUE=DATE` is the day AFTER the last one, per RFC 5545)
   * — off-by-one here is how a one-day trip shows up on the user's calendar as
   * two. A timed span uses the real duration in ms.
   *
   * Returns null when the start cannot be read at all — the caller must not
   * invent a date to fill the gap.
   */
  function planEvent(trip) {
    trip = trip || {};
    var raw = trip.startDate != null ? trip.startDate
      : (trip.missionParams && trip.missionParams.startDate);
    if (raw == null || raw === '') return null;

    var startMs;
    try {
      // A date-only string must be read as LOCAL midnight, not UTC midnight:
      // `new Date('2026-08-23')` is UTC, which in any negative-offset zone is
      // the 22nd, and the event would land a day early.
      var m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      startMs = m
        ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
        : new Date(raw).getTime();
    } catch (_) { return null; }
    if (!isFinite(startMs) || isNaN(startMs)) return null;

    var days = Number(trip.durationDays);
    if (trip.durationDays == null && trip.missionParams) days = Number(trip.missionParams.durationDays);
    if (!isFinite(days) || days <= 0) days = 1;
    var spanDays = Math.max(1, Math.ceil(days));

    if (!hasStartTime(raw)) {
      // Exclusive end: start + spanDays, in LOCAL days.
      var s = new Date(startMs);
      var endMs = new Date(s.getFullYear(), s.getMonth(), s.getDate() + spanDays).getTime();
      return { allDay: true, startMs: startMs, endMs: endMs, spanDays: spanDays };
    }
    return { allDay: false, startMs: startMs, endMs: startMs + (days * 86400000), spanDays: spanDays };
  }

  // ── ICS primitives ──────────────────────────────────────────────────

  /**
   * UTC stamp, `YYYYMMDDTHHMMSSZ`.
   *
   * UTC, not local: an ICS written with the author's local offset renders at
   * the wrong instant on every other machine, which is the bug class the
   * celestial-events exporter already fixed by copying this pattern.
   */
  function icsStamp(d) {
    return String(d.getUTCFullYear())
      + String(d.getUTCMonth() + 1).padStart(2, '0')
      + String(d.getUTCDate()).padStart(2, '0')
      + 'T' + String(d.getUTCHours()).padStart(2, '0')
      + String(d.getUTCMinutes()).padStart(2, '0')
      + String(d.getUTCSeconds()).padStart(2, '0')
      + 'Z';
  }

/**
 * `YYYYMMDD` for an all-day DTSTART/DTEND — LOCAL date fields, deliberately.
 *
 * This looks like the UTC-stamp bug it is next to, and it is the opposite
 * rule: an all-day event names a DAY on the user's own calendar, so the day
 * must be read the way the user reads it. `planEvent` already built the span
 * from local midnight, so a UTC read here would move a Spain-based trip back to
 * the 22nd (`new Date(2026,7,23).getUTCDate()` === 22 in any negative-offset
 * zone) — the event lands a day early for exactly the users most likely to
 * plan multi-day trips.
 *
 * `icsStamp` (timed events) stays UTC: there the value IS an instant, and a
 * local stamp would render at the wrong moment on every other machine.
 */
function icsDate(d) {
  return String(d.getFullYear())
    + String(d.getMonth() + 1).padStart(2, '0')
    + String(d.getDate()).padStart(2, '0');
}

  /**
   * Escape an ICS TEXT field (RFC 5545 §3.3.11).
   *
   * A backslash first, then the line breaks flattened to spaces (a raw CRLF
   * would split the property across two lines and truncate the event), then
   * the semicolons and commas that would otherwise parse as field separators.
   * A trip name containing a comma is the common case here — "Ronda, Andalusia".
   */
  function icsSafe(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/[\r\n]+/g, ' ')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  // ── Content ─────────────────────────────────────────────────────────

  function tripName(trip, opts) {
    var n = (trip && (trip.tripName || trip.title || trip.name))
      || (opts && opts.fallbackName) || 'Trip';
    return String(n);
  }

  function tripActivity(trip) {
    return String((trip && (trip.activity || (trip.missionParams && trip.missionParams.activity))) || '');
  }

  function tripOrigin(trip) {
    return String((trip && (trip.origin || trip.locationName
      || (trip.missionParams && trip.missionParams.origin))) || '');
  }

  function tripDestination(trip) {
    return String((trip && (trip.destination
      || (trip.missionParams && trip.missionParams.destination))) || '');
  }

  /**
   * DESCRIPTION: "activity · origin → destination".
   *
   * Assembled from whichever parts the trip actually carries — a trip with no
   * destination must not render a dangling arrow.
   */
  function tripDescription(trip) {
    var parts = [];
    var act = tripActivity(trip);
    if (act) parts.push(act);
    var a = tripOrigin(trip), b = tripDestination(trip);
    if (a && b) parts.push(a + ' → ' + b);
    else if (a) parts.push(a);
    else if (b) parts.push(b);
    return parts.join(' · ');
  }

  /** A stable UID for the same trip, so re-adding updates rather than duplicates. */
  function tripUid(trip, plan) {
    return 'trip-' + plan.startMs + '-' + icsSafe(tripName(trip)).replace(/[^A-Za-z0-9]+/g, '').slice(0, 32)
      + '@ultripplanner';
  }

  /** A filesystem-safe download name. */
  function icsFilename(trip) {
    var base = String(tripName(trip)).replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '');
    return (base || 'trip') + '.ics';
  }

  // ── Public API ──────────────────────────────────────────────────────

  /**
   * The full `.ics` document for one trip, or null when the trip states no
   * readable start (the caller must say so rather than export a guess).
   */
  function buildIcs(trip, opts) {
    opts = opts || {};
    var plan = planEvent(trip);
    if (!plan) return null;
    var name = tripName(trip, opts);
    var desc = tripDescription(trip);
    var loc = tripOrigin(trip);
    var stamp = icsStamp(new Date());

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Trip Dialed//Trip Calendar//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + tripUid(trip, plan),
      'DTSTAMP:' + stamp,
      // All-day events carry VALUE=DATE and a date-only stamp; timed events
      // carry a UTC date-time. The two are different fields, not a formatting
      // preference, which is why the shape comes from the trip's own start.
      plan.allDay
        ? 'DTSTART;VALUE=DATE:' + icsDate(new Date(plan.startMs))
        : 'DTSTART:' + icsStamp(new Date(plan.startMs)),
      // DTEND is EXCLUSIVE in both forms (RFC 5545 §3.6.1).
      plan.allDay
        ? 'DTEND;VALUE=DATE:' + icsDate(new Date(plan.endMs))
        : 'DTEND:' + icsStamp(new Date(plan.endMs)),
      'SUMMARY:' + icsSafe(name),
      'DESCRIPTION:' + icsSafe(desc),
      'LOCATION:' + icsSafe(loc),
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    return lines.join('\r\n') + '\r\n';
  }

  /**
   * A Google Calendar "add event" URL for one trip, or null when the trip
   * states no readable start.
   *
   * Google's `dates` param is `start/end` in `YYYYMMDDTHHMMSSZ` for timed
   * events and `YYYYMMDD/YYYYMMDD` for all-day ones — the same all-day/timed
   * split as the ICS, because Google reads the shapes the same way.
   *
   * Every interpolated part goes through `encodeURIComponent`: a trip named
   * "Ronda & Co" would otherwise truncate the URL at the `&`.
   */
  function googleCalUrl(trip, opts) {
    opts = opts || {};
    var plan = planEvent(trip);
    if (!plan) return null;
    var span = plan.allDay
      ? icsDate(new Date(plan.startMs)) + '/' + icsDate(new Date(plan.endMs))
      : icsStamp(new Date(plan.startMs)) + '/' + icsStamp(new Date(plan.endMs));
    var params = [
      'action=TEMPLATE',
      'text=' + encodeURIComponent(tripName(trip, opts)),
      'dates=' + encodeURIComponent(span),
      'details=' + encodeURIComponent(tripDescription(trip)),
      'location=' + encodeURIComponent(tripOrigin(trip)),
    ];
    return 'https://calendar.google.com/calendar/render?' + params.join('&');
  }

  /**
   * Hand the built `.ics` to the browser as a download.
   *
   * The one impure step. Returns true when the click was dispatched, false on
   * any environment failure (no DOM, blocked Blob) so the caller can fall
   * through to the Google URL rather than reporting a success that never
   * happened.
   */
  function downloadIcs(trip, opts) {
    opts = opts || {};
    try {
      var ics = buildIcs(trip, opts);
      if (!ics) return false;
      if (typeof document === 'undefined' || typeof Blob !== 'function') return false;
      var blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = (opts.filename || icsFilename(trip));
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Revoke on the next tick: revoking synchronously races the download
      // start in some browsers.
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 0);
      return true;
    } catch (_) { return false; }
  }

  /**
   * The whole export in one call: open Google Calendar when the caller wants a
   * live event, download the `.ics` otherwise.
   *
   * `mode: 'ics'` forces the download; `mode: 'google'` opens the page.
   * Returns which one happened, or null when the trip has no readable start.
   */
  function addToCalendar(trip, opts) {
    opts = opts || {};
    if (opts.mode !== 'ics') {
      var url = googleCalUrl(trip, opts);
      if (url && typeof window !== 'undefined' && typeof window.open === 'function') {
        try {
          window.open(url, '_blank', 'noopener');
          return 'google';
        } catch (_) { /* fall through to the download */ }
      }
    }
    return downloadIcs(trip, opts) ? 'ics' : null;
  }

  var API = {
    // Date honesty
    hasStartTime: hasStartTime,
    planEvent: planEvent,
    // ICS
    icsStamp: icsStamp,
    icsDate: icsDate,
    icsSafe: icsSafe,
    buildIcs: buildIcs,
    icsFilename: icsFilename,
    // Google Calendar
    googleCalUrl: googleCalUrl,
    // Actions
    downloadIcs: downloadIcs,
    addToCalendar: addToCalendar,
    // Content readers (exposed so the wiring can label a button honestly)
    tripName: tripName,
    tripDescription: tripDescription,
    // Guard, so a caller can tell "no start" from "export failed"
    canExport: function (trip) { return !!planEvent(trip); },
  };

  if (typeof window !== 'undefined') {
    window.TripCalendar = API;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  }
})();