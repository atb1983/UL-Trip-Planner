/* form.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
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
    // When-section-only drafts: a duration ≠ the 0.1d seed or a start
    // ≠ the 'now' seed is explicit user work.
    (typeof state.durationDays === 'number' && state.durationDays !== 0.1) ||
    (state.startDate && state.startDate !== tdStartISOForSegment('now')));
};

globalThis.tdFormatDateToISO = function tdFormatDateToISO(date) {
  var pad = function (n) { return String(n).padStart(2, '0'); };
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
};

globalThis.tdFormatDuration = function tdFormatDuration(days) {
  if (typeof days !== 'number' || days <= 0) return '';
  if (days < 1) {
    var hours = Math.round(days * 24);
    return hours + 'h';
  }
  return days + 'd';
};

// Route durations are stored in SECONDS (the td_saved_routes contract — see
// TripRouteWidget "route.duration is stored in SECONDS"), while
// tdFormatDuration above formats a TRIP length in DAYS. They are different
// quantities: feeding route.duration to the days formatter rendered a 90-min
// route as "5400d". This is the route-side formatter — it delegates to the
// shared RouteUiHelpers.fmtDuration (the same source the Saved Routes panel,
// the exporter and the AT Trip Route widget use) with a local fallback so the
// designer stays self-contained before that bridge boots.
globalThis.tdFormatRouteDuration = function tdFormatRouteDuration(totalSec) {
  if (typeof totalSec !== 'number' || !isFinite(totalSec) || totalSec <= 0) return '';
  if (typeof window !== 'undefined' && window.RouteUiHelpers
      && typeof window.RouteUiHelpers.fmtDuration === 'function') {
    return window.RouteUiHelpers.fmtDuration(totalSec);
  }
  var mins = Math.round(totalSec / 60);
  if (mins < 60) return mins + 'm';
  var hrs = Math.floor(mins / 60), rem = mins % 60;
  return rem ? hrs + 'h ' + rem + 'm' : hrs + 'h';
};

// RT-3: route distance (km) + elevation (metres) formatted through the
// canonical Units module, exactly like tdFormatRouteDuration does for time.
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
  // Detect raw lat,lon — shorten to 2 decimal places for display.
  var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) {
      // User request: when the coordinates ARE the user's stored home
      // location ("my location"), say so instead of printing raw coords
      // (e.g. the Where peek / AT hero show "My location" for the home
      // base, not "38.98, -3.93"). Match within ~half a hundredth of a
      // degree (the 2-decimal display precision) so a picker-verified home
      // (38.9839, -3.9306) still matches a raw "38.9840, -3.9306" trip
      // origin. Never a foreign place name — only the home base.
      var home = tdResolveHomeLocation();
      if (home && typeof home.lat === 'number' && typeof home.lon === 'number'
          && Math.abs(home.lat - lat) < 0.005 && Math.abs(home.lon - lon) < 0.005) {
        return tdResolveBadgeText('designer.where.myLocation', 'My location');
      }
      return lat.toFixed(2) + ', ' + lon.toFixed(2);
    }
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

globalThis.tdFormatDateSmart = function tdFormatDateSmart(iso) {
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var now = new Date();
    var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diffDays = Math.round((dStart - dayStart) / 86400000);
    var time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (diffDays === 0) return 'Today ' + time;
    if (diffDays === 1) return 'Tomorrow ' + time;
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
  // Drop stale per-stop name caches so a future extra stop starts unnamed.
  for (var dn = 1; dn <= 5; dn++) {
    if (state && state['destination-' + dn + 'Name']) state['destination-' + dn + 'Name'] = '';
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
