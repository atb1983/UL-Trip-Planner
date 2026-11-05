/**
 * TripSummaryWidget.mjs — the finished trip's Trip Summary CARD.
 * ==============================================================
 *
 * The recap of a finished trip is a statement about the trip on screen, not
 * the journaling tool: the card must render even when the Journal plugin is
 * OFF (user request 2026-10, restated 2026-11). It therefore cannot be
 * registered as the `Journal` widget, whose catalogue pluginId is 'journal' —
 * the registry would clear the slot the moment the plugin is switched off.
 *
 * OWNERSHIP
 *   widget name .................. TripSummary
 *   catalogue pluginId ........... 'system' (core; src/views/widgets/WidgetCatalogue.mjs)
 *   Active Trip slot ............. #slot-summary-at (data-widget="TripSummary")
 *   persisted visibility key ..... td_widget_visibility['slot-summary-at']
 *   renderer ..................... window.mountJournalFull({ mode: 'summary' })
 *
 * The renderer still lives in JournalFullWidget.mjs: the summary card and the
 * journal editor share the trip-record readers, the per-day sections and the
 * one write-back seam, so splitting the body out is a decomposition of that
 * module (docs/god-file-decomposition-plan.md), not a change of ownership.
 * What this module owns is the SURFACE — when the recap mounts, which trip it
 * describes, and the registry entry that no plugin flag can gate.
 *
 * Every mount resolves the trip the same way the Active Trip layout does:
 * the request's own trip first (HistoryPanel, finish preview), then the
 * trip's archived record, then the live draft's summary projection. The
 * archived entry wins over the draft because the finished trip IS its record:
 * the live draft has been reset for the next trip.
 */

'use strict';

var _TRIP_SUMMARY_MOUNT_RETIRED = false;

function _tripSummaryResolveTrip(props) {
  props = props || {};
  var trip = props.trip || props.tripObj || null;
  if (trip) return trip;
  try {
    if (typeof window !== 'undefined' && typeof window.atReadLatestArchivedTrip === 'function') {
      var rec = window.atReadLatestArchivedTrip();
      if (rec) return rec;
    }
  } catch (_) { /* no archive seam — fall through to the draft */ }
  try {
    if (typeof window !== 'undefined' && typeof window.atResolveTripSummaryDraft === 'function') {
      var draft = window.atResolveTripSummaryDraft();
      if (draft) return draft;
    }
  } catch (_) { /* no draft seam — the renderer falls back to whatever it has */ }
  return {};
}

/**
 * Mount the recap into `slotEl`. Returns true when a renderer accepted it.
 * Props are normalized here so every caller states the same thing: this is the
 * read-only summary, not the journal editor.
 */
function mountTripSummary(slotEl, props) {
  if (!slotEl || _TRIP_SUMMARY_MOUNT_RETIRED) return false;
  props = props || {};
  var mountProps = {
    mode: 'summary',
    readOnly: true,
    summary: true,
    trip: _tripSummaryResolveTrip(props)
  };
  // Caller-supplied view state (active day, tab, briefDay) survives — those are
  // the summary's own re-mount props, and dropping them would reset the reader's
  // day selection on every repaint.
  for (var k in props) {
    if (!Object.prototype.hasOwnProperty.call(props, k)) continue;
    if (k === 'trip' || k === 'tripObj' || k === 'mode' || k === 'readOnly' || k === 'summary') continue;
    mountProps[k] = props[k];
  }
  try {
    if (typeof window !== 'undefined' && typeof window.mountJournalFull === 'function') {
      window.mountJournalFull(slotEl, mountProps);
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.mountJournalFullWidget === 'function') {
      window.mountJournalFullWidget(slotEl, mountProps);
      return true;
    }
  } catch (_) { return false; }
  return false;
}

function unmountTripSummary(slotEl) {
  if (!slotEl) return;
  try {
    if (typeof window !== 'undefined' && typeof window.unmountJournalFull === 'function') {
      window.unmountJournalFull(slotEl);
      return;
    }
  } catch (_) { /* fall through to the plain clear */ }
  try { slotEl.innerHTML = ''; } catch (_) {}
}

if (typeof window !== 'undefined') {
  window.mountTripSummary = mountTripSummary;
  window.unmountTripSummary = unmountTripSummary;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('TripSummary', {
      name: 'Trip Summary',
      category: 'trips',
      icon: '🗂️',
      mount: mountTripSummary,
      unmount: unmountTripSummary
    });
  }
}
