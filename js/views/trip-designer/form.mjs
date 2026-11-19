/* form.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 *
 * i18n: the smart date formatter's day words ("Today 06:54") resolve through
 * the shared runtime resolver in js/i18n-bridge.mjs, which reads the app's
 * persisted locale. NOT `window.__tripDesignerLocale`: that is written only
 * while the designer is mounted, and the formatter also runs from surfaces
 * outside it (the Trip Dialer's "start now?" compare dialog), where the
 * Spanish branch would be unreachable.
 */
import { resolveText } from '../../i18n-bridge.mjs';

/**
 * Is this startDate the mount's OWN "now" seed rather than a choice?
 *
 * The seed is written once (state.startDate empty) as now + TD_SOON_MINUTES, to
 * the MINUTE. A designer reopened an hour later recomputes a different "now",
 * so an exact comparison read a trip's stale seed as user work — a NEW trip
 * then opened with every section expanded and the previous trip's collapsed
 * Quick Presets banner restored (user report). The mount stamps the value it
 * wrote (startSeedISO) and that answers exactly; the window covers state
 * carrying no stamp (an older draft). Anything the user moved — SOON is 30 min
 * out, TODAY 90 — sits outside it.
 */
var TD_START_SEED_WINDOW_MS = 20 * 60 * 1000;
function tdStartIsSeedValue(state) {
  var start = state && state.startDate;
  if (!start) return true;
  if (state.startSeedISO && start === state.startSeedISO) return true;
  var a = Date.parse(start);
  var b = Date.parse(tdStartISOForSegment('now'));
  if (isNaN(a) || isNaN(b)) return false;
  return Math.abs(a - b) <= TD_START_SEED_WINDOW_MS;
}

globalThis.tdHasFormContent = function tdHasFormContent(state) {
  if (!state) return false;
  // The mount auto-prefills origin from the home location (coords or a
  // named place) — that auto-fill must NOT count as user work.
  var homeName = null;
  var userLoc = tdGetAvailableUserLocation();
  if (userLoc) homeName = userLoc.name || userLoc.locationName || null;
  // The mount also auto-seeds crew with the first saved explorer — that
  // seed (and the solo/alex legacy seeds) must NOT count as user work.
  var seedCrew = tdMountCrewSeed();
  return !!(state.destination ||
    state.notes ||
    (typeof state.distance === 'number' && state.distance > 0) ||
    (state.destinations && state.destinations.length) ||
    (state.activity) ||
    (state.tripName && state.tripName !== 'Outing' && state.tripName !== tdAutoTripName) ||
    (state.crew && state.crew !== 'solo' && state.crew !== 'alex' && state.crew !== seedCrew) ||
    (state.origin && state.origin !== 'My Location' &&
      !tdLooksLikeCoords(state.origin) &&
      (!homeName || state.origin !== homeName)) ||
    // When-section-only drafts: a duration ≠ the 0.1d seed or a start that
    // is not the mount's own seed is explicit user work (see
    // tdStartIsSeedValue — an exact comparison counted a STALE seed as work).
    (typeof state.durationDays === 'number' && state.durationDays !== 0.1) ||
    !tdStartIsSeedValue(state));
};



globalThis.tdFormatDateToISO = function tdFormatDateToISO(date) {
  var pad = function (n) { return String(n).padStart(2, '0'); };
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
};

/**
 * A TRIP's length as display copy — the designer's door to the ONE vocabulary
 * (user request: "do not say 1.06d … we need a better format"). Hours below a
 * day, whole days above it: an overnight plan whose sunrise is 25h out printed
 * "1.06d", and the pill/summary carried the raw stored fraction rather than a
 * length a person reads.
 *
 * The rule itself lives on the canonical chip component
 * (TripSummaryChips.formatDuration) — the shell include loads it BEFORE this
 * view, and the summary row, the When pill and the trip-preview sentence have
 * to agree with the chips — and the body below is the documented partial-boot
 * fallback with the SAME rule (EN only, like every other pre-bridge fallback).
 */
globalThis.tdFormatDuration = function tdFormatDuration(days) {
  var tsc = (typeof window !== 'undefined') ? window.TripSummaryChips : null;
  if (tsc && typeof tsc.formatDuration === 'function') {
    try { return tsc.formatDuration(days); } catch (_) { /* fall through */ }
  }
  if (typeof days !== 'number' || !isFinite(days) || days <= 0) return '';
  if (days < 1) return Math.round(days * 24) + 'h';
  var whole = Math.round(days);
  return whole === 1 ? '1 day' : whole + ' days';
};

// Route DURATIONS are formatted by tdRouteDurationText (js/views/trip-designer/
// map.mjs): a route's `duration` is SECONDS (the td_saved_routes contract — see
// TripRouteWidget "route.duration is stored in SECONDS"), while tdFormatDuration
// above formats a TRIP length in DAYS. They are different quantities — feeding
// route.duration to the days formatter rendered a 90-min route as "5400d" — so
// the route-side formatter lives beside the surfaces that render it.

// RT-3: route distance (km) + elevation (metres) formatted through the
// canonical Units module, exactly like tdRouteDurationText does for time.
// The designer's route row, applied-route chip and route preview card used to
// hardcode `.toFixed(1) + ' km'` / `+' m'`, so a user on the imperial unit
// preference saw kilometres beside a feet-based elevation profile in the very
// same card. Falls back to the metric literal when Units isn't loaded yet.
globalThis.tdFormatRouteDist = function tdFormatRouteDist(km) {
  if (typeof km !== 'number' || !isFinite(km)) return '—';
  if (typeof window !== 'undefined' && window.RouteUiHelpers
      && typeof window.RouteUiHelpers.fmtRouteDist === 'function') {
    try { return window.RouteUiHelpers.fmtRouteDist(km); } catch (_) { /* fall through */ }
  }
  return km.toFixed(1) + ' km';
};

/**
 * The trip's OWN distance, as a display label — the ONE answer to "what
 * distance does this trip have?" for every surface that states it.
 *
 * The Trip Summary row and the Details pill are the two that do, and they used
 * to answer it with two separate implementations: the summary re-parsed the
 * origin/destination coordinates itself (originLat/destinationLat → originObj →
 * destinationObj → raw "lat,lon" strings → `destinations`), while the pill went
 * through RouteUiHelpers. Two readings of one fact is how they end up quoting
 * different kilometres for the same trip.
 *
 * Order: the trip's own `state.distance` first — the Details picker, the
 * manual pick in the Details popover (`distanceSource === 'manual'`) and an
 * applied saved route (`routeId`) own the number — then the CHAIN measured from
 * the located points, which outranks a STALE estimate: a preset's "15 km" used
 * to outlive the destination that made the trip 160 km, so the Summary row read
 * 15,0 km beside a map overlay reading 160.3 km (user report 2026-11-10). The
 * chain is measured through `RouteUiHelpers.orderedTripPoints` (the same
 * resolver the map card and the offline area use, so this cannot disagree with
 * the map about which points the trip declares), and both paths format through
 * `tdFormatRouteDist`, so the unit preference applies to a manual trip too.
 * Returns '' when the trip has no distance at all — the caller decides which
 * empty-state copy fits ("Optional" in the summary, "No distance set" on the
 * pill).
 */
function _tdTripDistanceKm(state) {
  if (!state) return 0;
  var own = (typeof state.distance === 'number' && isFinite(state.distance) && state.distance > 0)
    ? state.distance : 0;
  // A number the user typed, or one a route actually measured, is an answer —
  // not an estimate — so it wins even when the chain could be measured too.
  // A route-owned figure is the ONE-WAY line, so the shape adds the way back —
  // the same doubling the strip prints. A typed manual figure is already the
  // trip's total, so it is never doubled.
  if (own > 0 && (state.distanceSource === 'manual' || state.routeId)) {
    return (state.routeId && state.roundTrip) ? own * 2 : own;
  }
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (RU && typeof RU.orderedTripPoints === 'function'
      && typeof RU.haversineKm === 'function') {
    var pts = [];
    try { pts = RU.orderedTripPoints(state) || []; } catch (_) { pts = []; }
    pts = pts.filter(function (p) {
      return p && typeof p.lat === 'number' && typeof p.lon === 'number'
        && isFinite(p.lat) && isFinite(p.lon);
    });
    if (pts.length >= 2) {
      var totalKm = 0;
      for (var i = 1; i < pts.length; i++) {
        totalKm += RU.haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
      }
      // A ROUND TRIP INCLUDES THE WAY BACK. The WHERE strip already measured
      // it ("≈ 13 km round trip"), but this reading stopped at the furthest
      // point — so the Details pill and the Summary row quoted 6.6 km for the
      // same 13 km loop (user report 2026-11). The return leg is the last
      // point back to the start, the same closure the strip draws.
      if (state.roundTrip) {
        var lastPt = pts[pts.length - 1];
        var backKm = RU.haversineKm(lastPt.lat, lastPt.lon, pts[0].lat, pts[0].lon);
        if (isFinite(backKm) && backKm > 0) totalKm += backKm;
      }
      // A chain of coincident points measures 0 km, which is no answer at all:
      // fall through to the trip's own number instead of printing "0 km".
      if (totalKm > 0) return totalKm;
    }
  }
  // A PLANNED distance nobody measured is the ONE-WAY length the preset / idea
  // wrote, so the shape decides whether the way back is included — the same way
  // the measured chain above adds its closing leg. Without this, picking Round
  // trip relabelled the strip ("≈ 26 km planned round trip") while leaving the
  // number at 26, so the row and the shape contradicted each other (user report
  // 2026-11-18: "26km 1 way. and round trip says the same 26km"). A manual or
  // route-owned figure already IS the trip's distance and is returned above
  // untouched.
  if (!(own > 0)) return 0;
  return (state && state.roundTrip) ? own * 2 : own;
}

globalThis.tdTripDistanceLabel = function tdTripDistanceLabel(state) {
  var km = _tdTripDistanceKm(state);
  if (!(km > 0)) return '';
  return (typeof tdFormatRouteDist === 'function')
    ? tdFormatRouteDist(km)
    : (Number(km).toFixed(1) + ' km');
};
// The NUMERIC companion the Details field prefills with (and the manual commit
// compares against). It rides the label function instead of introducing a new
// window name: the global surface is gated, and this is one fact with one
// owner — the same rule that formats the row.
globalThis.tdTripDistanceLabel.km = _tdTripDistanceKm;

/**
 * The elevation-gain pill's ONE reading (user request: an optional ascent
 * picker in the Details section).
 *
 * There is deliberately NO manual chain here, unlike the distance label above.
 * A typed gain and a routed gain write the SAME `ascent` key (metres), so the
 * key is already the single answer — there is no second source to fall back
 * to, and a fallback would be a second number that could disagree with it.
 *
 * 0 m is a real answer (a genuinely flat walk), so it renders as "0 m" rather
 * than the empty state: treating it as "not set" would make a deliberate flat
 * trip indistinguishable from a trip nobody filled in.
 */
globalThis.tdTripAscentLabel = function tdTripAscentLabel(state) {
  if (!state) return '';
  var m = state.ascent;
  // Zero is an ANSWER here, not an empty field. The spurious "0 m" a user saw
  // on a trip with no elevation profile (report 2026-11) was never produced by
  // this label: the DEPLOYED draft defaults `ascent` to 0 for a field nobody
  // answered, and the restore used to read that fabricated zero back into
  // state. `draft.mjs` now restores a bare 0 only when the draft marks it as
  // the user's answer (`ascentSet`), so a 0 in STATE always means "flat" and
  // belongs on the pill. A negative or unreadable value is the only thing that
  // falls through to the empty state.
  if (typeof m !== 'number' || !isFinite(m) || m < 0) return '';
  var fmt = (typeof window !== 'undefined' && typeof window._tripElevationFormat === 'function')
    ? window._tripElevationFormat
    : function (v) { return Math.round(v) + ' m'; };
  return fmt(m);
};

globalThis.tdFormatRouteElev = function tdFormatRouteElev(metres) {
  if (typeof metres !== 'number' || !isFinite(metres)) return '—';
  if (typeof window !== 'undefined' && window.RouteUiHelpers
      && typeof window.RouteUiHelpers.fmtRouteElev === 'function') {
    try { return window.RouteUiHelpers.fmtRouteElev(metres); } catch (_) { /* fall through */ }
  }
  return Math.round(metres) + ' m';
};

globalThis.tdFormatLocation = function tdFormatLocation(value, fallback) {
  if (!value) return fallback || '';
  var s = String(value).trim();
  if (!s) return fallback || '';
  // A raw lat,lon — shorten to 2 decimal places for display.
  //
  // The PARSE is the owner's (RouteUiHelpers.coordinatePair, AGENTS §4.1). This
  // used to carry a private `/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/`,
  // which capped LATITUDE at two digits — so a pair like "38.9839, -3.9306"
  // parsed, but a legitimate three-digit latitude ("-123.45, 67.89") did not,
  // and the same string could be read as a name by one surface and as
  // coordinates by another. One parser, one answer.
  var RU2 = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  var pair = RU2 && typeof RU2.coordinatePair === 'function'
    ? RU2.coordinatePair(s) : null;
  if (pair) {
    // Is this point the user's own home base? Then NAME it — the shared seam
    // answers name → "Home", so a trip leaving from home reads "Madrid" when
    // the home has a name and never "38.98, -3.93". The home comparison is the
    // store's too (isHomeCoords), so this surface and the badge agree on what
    // counts as home rather than each carrying its own tolerance.
    var store = (typeof window !== 'undefined') ? window.globalLocationStore : null;
    if (store && typeof store.isHomeCoords === 'function' && store.isHomeCoords(pair.lat, pair.lon)) {
      var homeText = typeof store.homeLabel === 'function'
        ? store.homeLabel({ fallback: tdResolveBadgeText('location.homeBase', 'Home base') })
        : '';
      if (homeText) return homeText;
    }
    return pair.lat.toFixed(2) + ', ' + pair.lon.toFixed(2);
  }
  // Named location — return as-is.
  return s;
};

globalThis.tdFormatDurationHours = function tdFormatDurationHours(days) {
  return tdFormatDuration(days);
};

globalThis.tdToggleFormSection = function tdToggleFormSection(canvasEl, section) {
  if (!canvasEl || !section || !section.classList) return;
  var scroller = tdFindScrollParent(section);
  var getOffset = function () {
    if (scroller && typeof scroller.scrollTop === 'number') return scroller.scrollTop;
    if (typeof window !== 'undefined' && typeof window.pageYOffset === 'number') return window.pageYOffset;
    return 0;
  };
  var before = getOffset();
  var rect0 = (typeof section.getBoundingClientRect === 'function') ? section.getBoundingClientRect() : null;
  var h0 = rect0 ? rect0.height : 0;
  // Token: a rapid second toggle supersedes the first settle-restore.
  var token = (section._tdToggleSeq || 0) + 1;
  section._tdToggleSeq = token;
  section.classList.toggle('collapsed');
  // Keep aria-expanded in sync on the focusable header (a11y: the header
  // is a role=button with tabindex=0, so its state must match the card).
  var hdr = section.querySelector ? section.querySelector('.sec-h') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', section.classList.contains('collapsed') ? 'false' : 'true');
  }
  tdRenumberSections(canvasEl);
  // The collapse transition is max-height 0.4s (+ 0.3s gap/opacity) —
  // wait for the layout to settle, then undo an anchoring jump. The timer
  // is stored on the section so unmount can clear it (no stray restore).
  clearTimeout(section._tdToggleTimer);
  section._tdToggleTimer = setTimeout(function () {
    section._tdToggleTimer = null;
    if (section._tdToggleSeq !== token) return; // superseded by a newer toggle
    var rect1 = (typeof section.getBoundingClientRect === 'function') ? section.getBoundingClientRect() : null;
    var h1 = rect1 ? rect1.height : h0;
    var after = getOffset();
    if (!tdIsAnchoringJump(before, after, h1 - h0)) return;
    if (scroller) scroller.scrollTop = before;
    else if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try { window.scrollTo(0, before); } catch (_) {}
    }
  }, 460);
};

globalThis.tdFormatDate = function tdFormatDate(iso) {
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[d.getMonth()] + ' ' + d.getDate() + ', ' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  } catch (_) { return iso; }
};

/** One localized day word for the date formatter above. `typeof` guarded so a
 *  harness that runs this file without the i18n bridge still answers the
 *  English literal instead of throwing into the caller's catch (which would
 *  print the long date where "Today 06:54" belongs). */
function tdDayWord(key, fallback) {
  try {
    if (typeof resolveText === 'function') return resolveText(key, fallback);
  } catch (_) { /* fall through to the English literal */ }
  return fallback;
}

globalThis.tdFormatDateSmart = function tdFormatDateSmart(iso) {
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var now = new Date();
    var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diffDays = Math.round((dStart - dayStart) / 86400000);
    var time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    // The day word leads the time, in one locale-aware vocabulary: every
    // surface that states when something happens (the When pill, the compare
    // dialog's rows, the recommended-start chip) reads the same two words, so
    // two rows can never disagree about which day they name.
    if (diffDays === 0) return tdDayWord('designer.date.today', 'Today') + ' ' + time;
    if (diffDays === 1) return tdDayWord('designer.date.tomorrow', 'Tomorrow') + ' ' + time;
    if (diffDays > 1 && diffDays <= 6) {
      var wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
      return wd + ' ' + time;
    }
    return tdFormatDate(iso);
  } catch (_) { return tdFormatDate(iso); }
};

globalThis.tdFormatRemainingDaylight = function tdFormatRemainingDaylight(sun, startDate) {
  var mins = tdRemainingDaylightMinutes(sun, startDate);
  if (mins === null) return '\u2014';
  var hrs = Math.floor(mins / 60);
  var m = mins % 60;
  var base = hrs + 'h ' + m + 'm';
  return mins === 0
    ? base + ' \u00b7 ' + tdResolveBadgeText('designer.env.afterSunset', 'after sunset')
    : base;
};

globalThis.tdFormatDarknessRemaining = function tdFormatDarknessRemaining(sun, startDate) {
  var mins = tdDarknessRemainingMinutes(sun, startDate);
  if (mins === null || mins <= 0) return '\u2014';
  var hrs = Math.floor(mins / 60);
  var m = mins % 60;
  return hrs + 'h ' + m + 'm \u00b7 '
    + tdResolveBadgeText('designer.env.untilSunrise', 'until sunrise');
};

globalThis.tdClearForm = function tdClearForm(canvasEl) {
  // Reset = TRULY blank slate (user request): every field zeroed — no
  // duration '4d' prefill, no home-origin prefill, no auto-generated trip
  // name. Suppress auto-naming so the reset refresh pass cannot re-fill a
  // generated name into the blank Details section.
  globalThis.tdAutoNameDisabled = true;
  // A cleared form invalidates any preview-day selection (the new trip has
  // its own days); the Conditions Preview follows the new start date.
  globalThis._tdEnvPreviewDay = null;
  globalThis._tdEnvPreviewNow = false;
  // Reset state.
  const state = tdGetState();
  state.origin = '';
  state.originName = '';
  state.originObj = null;
  state.destination = '';
  state.destinationName = '';
  state.destinations = [];
  state.activity = '';
  state.intensity = '';
  // Custom activity DEFINITION persists across Reset (user request): only
  // editable via the ✏️ Custom pack panel. Reload the saved definition.
  var savedCustom = tdLoadCustomActivity();
  state.customActivityName = (savedCustom && savedCustom.name) || '';
  state.customIntensity = (savedCustom && savedCustom.intensity) || '';
  state.crew = '';
  state.startDate = '';
  state.startSource = '';
  state.durationDays = '';
  state.durationSource = '';
  state.tripName = '';
  state.distance = 0;
  state.distanceSource = '';
  state.packWeight = 0;
  state.notes = '';
  state.forecastSource = '';

  // Reset origin/destination inputs.
  const originInput = canvasEl.querySelector('#td-origin');
  if (originInput) originInput.value = '';
  const destInput = canvasEl.querySelector('#td-dest');
  if (destInput) destInput.value = '';

  // Reset location pills back to their empty placeholders (origin, dest,
  // and any extra destination pills all clear). tdRenderLocationPills only
  // updates pills that exist in state.destinations — it does NOT remove
  // already-appended extra pill DOM nodes, so blank the container directly.
  const extraDestContainer = canvasEl.querySelector('#td-extra-dests');
  if (extraDestContainer) extraDestContainer.innerHTML = '';
  // Drop stale per-stop name + coordinate caches so a future extra stop starts
  // unnamed and unpinned. The coords are keyed by stop slot, so a leftover
  // pair would otherwise be read as belonging to whatever stop lands in that
  // slot next (wrong legs on the route-distance strip).
  //
  // EVERY slot is swept, not the first five: the trip's stop ceiling is
  // TD_STOP_HARD_CAP (15), so a trip using more than five stops kept slots
  // 6..15 — and the next trip's stop 6 was read back with the previous trip's
  // name and coordinates. Sweep the keys that actually exist (a stop also
  // carries `destination-<n>PointType` and a `destination-<n>` value), rather
  // than a hand-written range that a future cap change would silently miss.
  for (var key in state) {
    if (!Object.prototype.hasOwnProperty.call(state, key)) continue;
    if (!/^destination-\d+/.test(key)) continue;
    if (typeof state[key] === 'string') state[key] = '';
    else delete state[key];
  }
  if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, state);

  // Reset activity radio + custom intensity options.
  const activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (let i = 0; i < activityOpts.length; i++) activityOpts[i].setAttribute('aria-checked', 'false');
  const intOpts = canvasEl.querySelectorAll('.td-int-opt');
  for (let i = 0; i < intOpts.length; i++) {
    intOpts[i].setAttribute('aria-checked', 'false');
    intOpts[i].classList.remove('active');
  }
  // Re-render the ✏️ Custom opt from the persisted definition (unchanged
  // by Reset — it is a user preference, not trip state).
  tdRenderCustomActivityOpt(canvasEl);

  // Reset crew — re-render with NOTHING selected (blank Who) and forget the
  // session-persisted selection (user request: persistence survives until
  // the user clicks reset).
  if (typeof _tdClearPersistedCrew === 'function') _tdClearPersistedCrew();
  // Reset is the user asking for a blank plan, so it also forgets the activity
  // remembered for the NEXT plan (same rule as the crew memory above).
  if (typeof tdClearPersistedActivitySelection === 'function') tdClearPersistedActivitySelection();
  if (typeof tdRenderCrewMembers === 'function') {
    tdRenderCrewMembers(canvasEl, { noAutoSeed: true });
  }

  // Reset When: no duration display, no start-date display. The old timing-
  // panel inputs are gone with the right-side drawer; the When summary bar
  // is re-rendered by tdRefreshWhenSummary (via tdSetStartingPoint →
  // tdRefreshCompletion) and shows '—' for both when state is empty.
  const valEl = canvasEl.querySelector('#td-duration-val');
  if (valEl) valEl.textContent = '';
  const lblEl = canvasEl.querySelector('[data-bind="td-duration-lbl"]');
  if (lblEl) lblEl.textContent = '';

  // Reset Details: trip name, distance picker, notes.
  // (⚖️ Pack Weight UI was removed from the Details section — state.packWeight
  // is still zeroed with the rest of the state above; the canonical
  // TripWeightPicker remains available for the gear/pack surface.)
  const nameInput = canvasEl.querySelector('#td-trip-name');
  if (nameInput) nameInput.value = '';
  tdSetDistanceValue(canvasEl, 0);
  // Elevation gain rides the same clear: it is an optional Details field like
  // the distance, so a fresh trip must not inherit the last one's climb. The
  // RENDERED value goes to 0 (the picker's floor) while the state is dropped,
  // so the pill falls back to its empty state rather than reading "0 m" on a
  // trip nobody filled in.
  if (typeof tdSetAscentValue === 'function') tdSetAscentValue(canvasEl, 0);
  const notesInput = canvasEl.querySelector('#td-notes');
  if (notesInput) notesInput.value = '';

  // Forecast source is always LIVE — reset state + provider to live.
  state.forecastSource = 'live';
  tdSetWeatherService('live');

  // Reset presets — deselect all. Preset-first: no chip is default-active;
  // the starting-point gate asks the user to choose one again.
  const presets = canvasEl.querySelectorAll('#td-presets .td-preset');
  for (let i = 0; i < presets.length; i++) {
    presets[i].setAttribute('aria-pressed', 'false');
    presets[i].classList.remove('active');
  }

  // Re-derive the When chips from the reset state (startDate '' → NOW;
  // durationDays '' matches no preset → CUSTOM) so the Reset never leaves
  // a group unselected.
  if (typeof tdSyncWhenChips === 'function') tdSyncWhenChips(canvasEl);

  // Refresh completion UI. Suppress the amber "recent change" flash for
  // this pass — Reset is a deliberate wipe, not a user edit; pulsing every
  // section amber as it empties would read as an error state.
  globalThis.tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, state);
  globalThis.tdSuppressFlash = false;
  // P3.2: debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
};
