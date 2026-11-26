/* draft.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
/**
 * Restore ONE place (origin / destination) from a saved draft, in ONE order.
 *
 * `tdSetField` treats a known name as authoritative and STORES it — that is the
 * fix for "the start point field kept a coordinate label" — so the name must be
 * in place BEFORE the field write, and must be CLEARED when the draft carries
 * none. In the other order, or with the name left alone, the field adopts
 * whatever the mount prefill happened to leave behind: edit a second trip and
 * its start point gets labelled with the first trip's home base.
 *
 * Every restore path (resume, hydrate-edit, Active Trip → edit round-trip) goes
 * through this one function, so that ordering cannot be re-broken site by site.
 */
globalThis.tdRestorePlaceLabel = function tdRestorePlaceLabel(canvasEl, st, draft, role) {
  if (!st) return;
  var key = (role === 'destination') ? 'destination' : 'origin';
  var label = String((draft && draft[key]) || '');
  if (!label) {
    // Nothing in the draft: do not let a stale name survive either.
    st[key] = '';
    st[key + 'Name'] = '';
    return;
  }
  // The draft's own name, or — for a draft written before names were stored —
  // never a coordinate pair posing as one.
  var name = String(draft[key + 'Name'] || '').trim();
  var pairRe = /^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/;
  var labelIsAPair = pairRe.test(label);
  // One owner for the final name: the draft's own when it has a usable one,
  // otherwise the label (a plain typed value IS its own name), otherwise
  // nothing (a coordinate pair has no name, and the geocode resolves one).
  var displayName = (name && !pairRe.test(name)) ? name : (labelIsAPair ? '' : label);
  st[key] = label;
  // BEFORE the write: the coordinate branch of tdSetField STORES the name it
  // finds, which is what keeps a coordinate draft's field from holding a pair.
  st[key + 'Name'] = displayName;
  tdSetField(canvasEl, key, label);
  // AFTER the write: for a plain value tdSetField sets `<key>Name` to that
  // value, which would discard a more specific stored display name ("Madrid"
  // typed, "Madrid, Spain" saved). Re-assert the name this restore resolved.
  st[key + 'Name'] = displayName;
};

function _tdBuildScratchDraft(state) {
  if (!state || typeof state !== 'object') return null;
  var draft = {
    origin: state.origin || '',
    originName: state.originName || '',
    originLat: (typeof state.originLat === 'number') ? state.originLat : null,
    originLon: (typeof state.originLon === 'number') ? state.originLon : null,
    destination: state.destination || '',
    destinationName: state.destinationName || '',
    destinationLat: (typeof state.destinationLat === 'number') ? state.destinationLat : null,
    destinationLon: (typeof state.destinationLon === 'number') ? state.destinationLon : null,
    destinations: Array.isArray(state.destinations) ? state.destinations.slice() : [],
    roundTrip: !!state.roundTrip,
    activity: state.activity || '',
    intensity: state.intensity || '',
    customActivityName: state.customActivityName || '',
    customIntensity: state.customIntensity || '',
    crew: state.crew || '',
    startDate: state.startDate || '',
    startSource: state.startSource || '',
    durationDays: (typeof state.durationDays === 'number') ? state.durationDays : 0.1,
    durationSource: state.durationSource || '',
    tripName: state.tripName || '',
    tripNameAuto: state.tripNameAuto === true,
    notes: state.notes || '',
    desc: state.notes || '',
    distance: (typeof state.distance === 'number') ? state.distance : 0,
    distanceSource: state.distanceSource || '',
    ascent: (typeof state.ascent === 'number') ? state.ascent : 0,
    ascentSet: state.ascentSet === true,
    routeId: state.routeId || '',
    routeName: state.routeName || '',
    route: (state.route && typeof state.route === 'object') ? state.route : null,
    sourcePlannedTripId: state.sourcePlannedTripId || '',
    sourceOccurrenceDate: state.sourceOccurrenceDate || '',
    sourceLoggedTripId: state.sourceLoggedTripId || '',
    itinerarySchedule: (state.itinerarySchedule && typeof state.itinerarySchedule === 'object') ? state.itinerarySchedule : null
  };
  var stops = draft.destinations;
  for (var i = 0; i < stops.length; i++) {
    var sk = 'destination-' + (i + 1);
    draft[sk + 'Lat'] = (typeof state[sk + 'Lat'] === 'number') ? state[sk + 'Lat'] : null;
    draft[sk + 'Lon'] = (typeof state[sk + 'Lon'] === 'number') ? state[sk + 'Lon'] : null;
    draft[sk + 'Name'] = state[sk + 'Name'] || '';
    draft[sk + 'PointType'] = state[sk + 'PointType'] || '';
  }
  return draft;
}

/**
 * The trip's SHAPE, announced when a save changes it (user request 2026-11-20:
 * "emit a trip-shape event from the designer's draft save so the pack
 * reconciles the moment dates change").
 *
 * A date or duration edit never touches the gear checklist, so plan rows the
 * old shape authorised (a day hike's leftover quilt, an overnight's shelter)
 * have nothing to remove them until a surface re-reads the trip. The pack's
 * mount always reconciles; this event is what lets it reconcile on the SAVE,
 * with no remount and no polling.
 *
 * It fires ONLY when the shape fields moved — start date, duration (and the
 * fractional length that encodes an overnight window), the shape alias, or the
 * itinerary schedule. `startDate`/`durationDays` are in the signature because a
 * window edit that keeps the same tripType still moves sunrise: the pack's rows
 * are chosen from the shape AND that window.
 *
 * Detail: `{ before, after, prevShape, shape }`. Answers true when it dispatched.
 */
globalThis.tdEmitTripShapeChanged = function tdEmitTripShapeChanged(prev, next) {
  try {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return false;
    var sig = function (d) {
      if (!d || typeof d !== 'object') return '';
      // A document that names no window is not a shape: publishing "everything
      // changed to nothing" would wake every surface on a save that only
      // cleared unrelated fields.
      if (!d.startDate && (d.durationDays == null || d.durationDays === '')) return '';
      var shape = (d.durationSource === 'overnight' || d.tripType === 'overnight') ? 'overnight' : '';
      return [
        shape,
        String(d.startDate || ''),
        String(d.durationDays == null ? '' : d.durationDays),
        String(d.tripType || ''),
        String(d.itinerarySchedule ? 'scheduled' : '')
      ].join('|');
    };
    var before = sig(prev);
    var shape = sig(next);
    if (!shape || shape === before) return false;
    var detail = { before: prev || null, after: next || null, prevShape: before, shape: shape };
    var ev = null;
    try { ev = (typeof CustomEvent === 'function') ? new CustomEvent('td:trip-shape-changed', { detail: detail }) : null; } catch (_) { ev = null; }
    window.dispatchEvent(ev || { type: 'td:trip-shape-changed', detail: detail });
    return true;
  } catch (_) { return false; }
};

globalThis.tdSaveDraft = function tdSaveDraft(state, keyChanged, valChanged) {
  // Persist in-progress designer selections as an UNCREATED scratch draft so
  // options survive navigation/reload until the user clicks Reset. This must
  // never stamp `created`/`savedAt` (those mark a deployed trip).
  if (!state || typeof window === 'undefined' || !window.localStorage) return;
  try {
    var key = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : DESIGNER_DRAFT_KEY;
    if (!key) return;
    var existingRaw = null;
    var existingDoc = null;
    try { existingRaw = window.localStorage.getItem(key); } catch (_) { existingRaw = null; }
    if (existingRaw) {
      try {
        var existing = JSON.parse(existingRaw);
        existingDoc = existing;
        // Never overwrite a created/deployed trip draft with scratch autosave.
        if (tdDraftIsCreated(existing)) return;
      } catch (_) { /* corrupt/unreadable scratch will be replaced */ }
    }
    var draft = _tdBuildScratchDraft(state);
    if (!draft) return;
    // Only persist if there's something meaningful to restore.
    var hasContent = !!(draft.origin || draft.destination || (draft.destinations && draft.destinations.length)
      || draft.activity || draft.crew || draft.startDate || draft.tripName || draft.notes
      || (typeof draft.distance === 'number' && draft.distance > 0) || draft.routeId
      || (draft.route && typeof draft.route === 'object') || draft.roundTrip);
    if (!hasContent) {
      try { window.localStorage.removeItem(key); } catch (_) {}
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(draft));
    // Shape edits are announced HERE, at the one autosave writer, so every
    // surface that re-reads the trip (the pack's shape reconcile above all)
    // hears about a date change the moment it lands.
    try { globalThis.tdEmitTripShapeChanged(existingDoc, draft); } catch (_) { /* no-op without a document */ }
  } catch (_) { /* best-effort */ }
};

/* ══ The created-trip marker ═══════════════════════════════════════════════
 * A draft on disk is a TRIP only when the user pressed CREATE TRIP.
 *
 * User report: a draft that was never created still read as a trip everywhere —
 * the dashboard's ⋯ menu offered "Resume draft", the designer could come back
 * prefilled, and panels derived targets/gear/meal plans for a trip that did not
 * exist. Nothing in the blob said WHICH kind of draft it was, so each reader
 * guessed from its own key ("has a startDate" = "has a trip"), and the guesses
 * disagreed.
 *
 * Contract:
 *   - WRITER: `wiring.mjs` createHandler — the one place that builds the
 *     deployed blob — stamps `created: true` (+ `createdAt`). No other writer
 *     may set it, and no writer sets it speculatively: the prefill hand-offs
 *     (`__tdInspirationDraft`) never touch this key at all, and the "set start
 *     to now" corrections only patch a blob that already exists.
 *   - READERS that ask "is there a trip?" test `tdDraftIsCreated`. An
 *     un-created draft is treated exactly like an absent one: ignored, and
 *     discarded when the user leaves the designer.
 *   - MIGRATION: blobs written before the marker existed carry no `created`.
 *     The deployed writer is the only one that ever wrote `savedAt` (its own
 *     save timestamp) while a prefill seed carries WHERE/WHAT/WHEN only — so a
 *     legacy blob WITH a `savedAt` string is a created trip, and a legacy seed
 *     is not. Nothing is rewritten on read; the next CREATE TRIP stamps it.
 */
globalThis.tdDraftIsCreated = function tdDraftIsCreated(draft) {
  if (!draft || typeof draft !== 'object') return false;
  if (draft.created === true) return true;
  return draft.created === undefined && typeof draft.savedAt === 'string';
};

/**
 * This tab's CREATED trip draft, or null. The one read seam for "is there a
 * trip?": absent, malformed and un-created all answer null, so a caller can
 * never mistake scratch state for a trip by reading storage itself.
 */
globalThis.tdReadCreatedDraft = function tdReadCreatedDraft() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var key = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : DESIGNER_DRAFT_KEY;
    var raw = key && window.localStorage.getItem(key);
    if (!raw) return null;
    var draft = JSON.parse(raw);
    return tdDraftIsCreated(draft) ? draft : null;
  } catch (_) { return null; }
};

/**
 * Drop an un-created draft — the "looked at the designer, never pressed CREATE
 * TRIP" scratch state. Called when the designer is left. Returns true when
 * something was removed. NEVER touches a created trip: that blob is the
 * deployed trip every other surface reads.
 */
// One cleanup for every DISCARD door, so a discard clears what a CREATE
// clears (wiring.mjs): the abandoned attempt's pack ticks, confirmations,
// journal, pitch marker and route-scoped on-trail records must not be
// inherited by the next trip (user request 2026-11: "take into account if the
// trip is discarded too").
//
// The key list has ONE home — ActiveTripView.mjs, which declares it and
// publishes it as AT_ACTIVE_TRIP_KEYS on every shell page. This file keeps NO
// copy: two copies drifted (the dashboard's had 11 of the owner's 32 keys), so
// a discard names only what the owner publishes. Before that module has
// evaluated there is nothing to name, and the draft itself is still removed by
// the caller — a second list here would be the drift this removed.
function _tdClearTripScopedState() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (typeof window.atClearActiveTripState === 'function') {
      // The canonical teardown — same key list, same in-memory nulling, same
      // "history survives" rule (the archive keys are deliberately absent).
      window.atClearActiveTripState(false);
      return;
    }
    var keys = Array.isArray(window.AT_ACTIVE_TRIP_KEYS) ? window.AT_ACTIVE_TRIP_KEYS : [];
    for (var i = 0; i < keys.length; i++) {
      try { window.localStorage.removeItem(keys[i]); } catch (_) {}
    }
  } catch (_) {}
}

globalThis.tdDiscardUncreatedDraft = function tdDiscardUncreatedDraft() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    var key = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : DESIGNER_DRAFT_KEY;
    var raw = key && window.localStorage.getItem(key);
    if (!raw) return false;
    var draft = null;
    try { draft = JSON.parse(raw); } catch (_) { draft = null; }
    // Unparsable bytes are scratch too — nothing can read them as a trip.
    if (draft && tdDraftIsCreated(draft)) return false;
    window.localStorage.removeItem(key);
    // A scratch draft is the ONLY draft a discard may remove, so the trip state
    // it wrote while the reader tried the trip goes with it.
    _tdClearTripScopedState();
    return true;
  } catch (_) { return false; }
};

/**
 * Drop the draft a FINISHED trip left behind. Answers true when it removed one.
 *
 * A created draft IS the deployed trip's plan (see the marker contract above),
 * so once that trip is over the blob describes something that now lives in Trip
 * History — it is not a plan to resume. Leaving it there made the designer treat
 * the finished trip as in-progress work: every section expanded and the
 * persisted collapsed Quick Presets banner came back with it, so a NEW trip
 * opened looking exactly like the one that had just ended (user report, twice —
 * the previous fix only discounted the mount's auto-seeds, which cannot help
 * once CREATE TRIP has written a real route into the blob).
 *
 * "Finished" is read from the trip lifecycle's OWN persisted facts — the
 * completed flag, its timestamp, and the confirm state's `tripState` — because
 * the finish flow writes all three and older builds wrote only some of them.
 * While the completed flag is set no NEW trip can own a created draft yet (a
 * created draft is stamped by CREATE TRIP, which deploys the trip and clears the
 * flag), so there is nothing legitimate to lose here.
 *
 * The designer asks this at mount and mounts blank when it answers true; the
 * explicit resume / edit / prefill entries never call it, because they name the
 * trip they mean.
 */
globalThis.tdDiscardFinishedTripDraft = function tdDiscardFinishedTripDraft() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    var ls = window.localStorage;
    var finished = ls.getItem('is_mission_completed') === 'true'
      || !!ls.getItem('mission_completed_at');
    if (!finished) {
      var csRaw = ls.getItem('td_active_trip_confirm_state');
      if (csRaw) {
        var cs = null;
        try { cs = JSON.parse(csRaw); } catch (_) { cs = null; }
        finished = !!(cs && cs.tripState === 'complete');
      }
    }
    if (!finished) return false;
    var key = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : DESIGNER_DRAFT_KEY;
    if (!key || ls.getItem(key) === null) return false;
    ls.removeItem(key);
    // The finished trip's plan is being dropped, and its leftovers are the same
    // set a create clears: the wrap hub's ✓ flags and the review record must
    // not greet the next trip as if they described it.
    _tdClearTripScopedState();
    return true;
  } catch (_) { return false; }
};

/**
 * Read the stored draft for a path that restores a TRIP (resume, edit of a
 * deployed trip): the parsed blob only when it is a created trip. `onCorrupt`
 * runs for unparsable bytes so the corrupt-draft message stays reachable; an
 * un-created draft answers like an absent one.
 */
function _tdReadTripDraft(onCorrupt) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var key = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : DESIGNER_DRAFT_KEY;
    var raw = key && window.localStorage.getItem(key);
    if (!raw) return null;
    var draft = JSON.parse(raw);
    return tdDraftIsCreated(draft) ? draft : null;
  } catch (_) {
    if (typeof onCorrupt === 'function') { try { onCorrupt(); } catch (_) {} }
    return null;
  }
}

/**
 * The trip's SHAPE as a restored draft states it (user report: an overnight
 * plan reopened for editing came back as a same-day trip — its Conditions
 * range read 07:46 → 19:47 instead of the next morning's sunrise). The saved
 * payload carries the designer's own `durationSource` plus the app-wide
 * `tripType` alias; the restore paths called `tdSetDuration(days)` with no
 * source, which reset the shape to '' — and an overnight plan's stored length
 * is the FRACTIONAL distance to sunrise, so the length-based ladder then
 * re-read it as a day trip. Drafts saved before the shape existed carry
 * neither value → '' (the length ladder, unchanged).
 */
globalThis.tdDraftDurationSource = function tdDraftDurationSource(draft) {
  if (!draft || typeof draft !== 'object') return '';
  return (draft.durationSource === 'overnight' || draft.tripType === 'overnight')
    ? 'overnight' : '';
};

/**
 * Re-apply a restored trip's duration AND its shape. For a shape that is not
 * derived from the stored length (overnight = the distance from the trip's
 * start to that start's sunrise), the length is RE-MEASURED from the restored
 * start, so the fraction always measures the window the When pill and the
 * Conditions card state — a stale draft whose start moved must not leave a
 * length belonging to the old one.
 *
 * Returns the applied length (the caller's toast/state reads it back).
 */
/**
 * Restore a trip's NAME and its provenance flag together (user report: a
 * reopened trip came back renamed).
 *
 * `tripNameAuto` is not decoration: it says whether the name is a placeholder
 * the autofill derived ("Outing in Toledo") or a name the user — or a loaded
 * route — owns. A restore that writes `st.tripName` alone leaves whatever the
 * MOUNT's own autofill pass wrote, which is `true` for a fresh mount, so the
 * restored name is then read as a placeholder. The consequences are visible:
 * a later autofill pass re-derives over it, and on the EDIT path `tdApplyRoute`
 * runs AFTER the name is restored and sees "this trip has no name" — so a trip
 * loaded with a route ("Ridge Loop") came back under the route's name instead
 * of the user's. Both halves travel together at every restore site, like the
 * duration's shape does (`tdRestoreDuration`).
 */
globalThis.tdRestoreTripName = function tdRestoreTripName(canvasEl, draft) {
  if (!draft || !draft.tripName) return '';
  var st = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (st) {
    st.tripName = draft.tripName;
    // A draft saved before the flag existed, carrying a name, is the user's
    // (the autofill always writes the flag with its placeholder).
    st.tripNameAuto = draft.tripNameAuto === true;
  }
  var nameInput = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-trip-name') : null;
  if (nameInput) nameInput.value = draft.tripName;
  return draft.tripName;
};

globalThis.tdRestoreDuration = function tdRestoreDuration(canvasEl, draft, days) {
  var source = tdDraftDurationSource(draft);
  var len = days;
  if (source === 'overnight' && typeof tdOvernightDays === 'function') {
    var st = (typeof tdGetState === 'function') ? tdGetState() : null;
    if (st && st.startDate) len = tdOvernightDays(st);
  }
  tdSetDuration(canvasEl, len, source);
  return len;
};

// ── Corrupt-draft handler (TD-D2) ──────────────────────────────────────────
// One shared handler for when a draft read surfaces corrupt/malformed data.
// Used by all three read sites: tdLoadMostRecentDraft, tdHydrateInspirationDraft,
// and tdHydrateEditDraft. Shows an honest error toast and lets the user Reset
// to start fresh — never silently mounts a blank form that looks like a fresh
// trip when the user had a real draft they expected to see.
function _tdHandleCorruptDraft(canvasEl, context) {
  var msg = (typeof tdResolveBadgeText === 'function')
    ? tdResolveBadgeText('designer.draft.corrupt', 'Failed to load draft (it may be corrupt).')
    : 'Failed to load draft (it may be corrupt).';
  var sub = (typeof tdResolveBadgeText === 'function')
    ? tdResolveBadgeText('designer.draft.corruptSub', 'Tap Reset to start fresh.')
    : 'Tap Reset to start fresh.';
  if (typeof window !== 'undefined' && window.globalShowToast &&
      typeof window.globalShowToast === 'function') {
    try {
      window.globalShowToast(msg, context + ' — ' + sub, { variant: 'error', duration: 6000 });
    } catch (_) {}
  }
}

globalThis.resetDraft = function resetDraft(canvasEl) {
  if (!canvasEl) return;
  if (typeof window !== 'undefined') window.__tdIsMounted = false;
  // Reset is a blank slate — the loaded route (if any) clears too: chip,
  // details card, map route layer, and route state all reset, and the
  // pills chain + Load trigger come back.
  if (typeof tdClearRoute === 'function') tdClearRoute(canvasEl);
  tdClearForm(canvasEl);
  try { localStorage.removeItem(DESIGNER_DRAFT_KEY); } catch (err) { console.warn('[TripDesignerView.resetDraft] localStorage.removeItem threw:', err); }
  // New trip in demo mode → pick a fresh random weather scenario so this
  // trip doesn't inherit the previous trip's mock conditions.
  try {
    if (typeof window !== 'undefined' && window.WeatherDemoState &&
        typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
        window.WeatherDemoState.isWeatherDemo() &&
        typeof window.WeatherDemoState.setRandomDemoScenario === 'function') {
      window.WeatherDemoState.setRandomDemoScenario();
    }
  } catch (_) {}
  if (typeof tdGetState === 'function') {
    var state = tdGetState();
    if (state && typeof state === 'object') state.activePreset = null;
  }
  // Preset-first: reset returns to the starting-point gate (A) — every
  // section collapses again and the Quick Presets banner re-opens so the
  // user picks a starting point (preset / custom / surprise me) afresh.
  tdSetStartingPoint(canvasEl, false);
  tdSetPresetsBanner(canvasEl, false);
  // User request: reset also clears the highlighted preset chip(s) — both
  // the main #td-presets buttons (.active / aria-pressed) and the suggested
  // chips (.td-active). Without this the previous pick stays highlighted
  // after a blank-slate reset.
  var allPresets = canvasEl.querySelectorAll('#td-presets .td-preset');
  for (var pi = 0; pi < allPresets.length; pi++) {
    var p = allPresets[pi];
    if (p.classList) p.classList.remove('active', 'td-active');
    if (p.setAttribute) {
      p.setAttribute('aria-pressed', 'false');
      p.removeAttribute('data-suggested-picked');
    }
  }
  // Reset leaves NO starting-point pick (user decision 2026-11-10, revised):
  // the chips stay unpressed and the header states "— Not set", so a blank plan
  // never wears a preset the user did not choose.
  try { if (typeof tdShowPickedPreset === 'function') tdShowPickedPreset(canvasEl, null); } catch (_) { /* presentation only */ }
  // Blank-slate reset lands back at the top of the designer with the
  // Quick Presets banner pulsing so the user sees the next action.
  tdFlashPresetsBanner(canvasEl);
  // Re-show + re-arm the '👇 Start here' overlay — Reset returns to the
  // starting-point gate (A), so the hint re-explains where to begin.
  tdArmGateHintDismiss(canvasEl);
  var st = typeof tdGetState === 'function' ? tdGetState() : null;
  if (st && typeof tdRefreshCompletion === 'function') tdRefreshCompletion(canvasEl, st);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
  if (typeof tdApplyI18n === 'function') tdApplyI18n(canvasEl);
  if (typeof window !== 'undefined') {
    window.__tdIsMounted = true;
  }
};

/* The trip's OWN route, read for a point's missing coordinates.
 *
 * Resolved through the SAME seam every route surface uses
 * (`RouteUiHelpers.resolveActiveRoute`), so both shapes answer: an inline
 * record the save built from the chain, and the library route the trip
 * SELECTED (`routeId`) — each carrying the waypoints' coordinates.
 *
 * A NAME match wins (the point's own label against the record's waypoints), so
 * a renamed or reordered point can never take another point's position. Without
 * one, position decides: the origin is the chain's first waypoint, the
 * destination its last — and the destination ONLY when the record holds two
 * located waypoints, so a start-only record can never hand its one point to the
 * destination. Nothing is invented: a waypoint with no coordinates answers
 * nothing, and a trip with no route answers nothing.
 */
function _tdPointFromTripRoute(draft, field) {
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (!RU || typeof RU.resolveActiveRoute !== 'function') return null;
  var wps = null;
  try {
    var resolved = RU.resolveActiveRoute(draft, { synthesize: false });
    wps = (resolved && Array.isArray(resolved.waypoints)) ? resolved.waypoints : null;
  } catch (_) { return null; }
  if (!wps || !wps.length) return null;
  var located = [];
  for (var i = 0; i < wps.length; i++) {
    var w = wps[i];
    if (w && typeof w.lat === 'number' && isFinite(w.lat)
        && typeof w.lon === 'number' && isFinite(w.lon)) located.push(w);
  }
  if (!located.length) return null;
  var label = String(draft[field + 'Name'] || draft[field] || '').trim().toLowerCase();
  if (label) {
    for (var j = 0; j < located.length; j++) {
      if (String(located[j].name || '').trim().toLowerCase() === label) return located[j];
    }
  }
  if (field === 'origin') return located[0];
  if (field === 'destination') return located.length >= 2 ? located[located.length - 1] : null;
  return null;
}

/* Restore a WHERE point's COORDINATES alongside its label, on every prefill
 * path that restores that label.
 *
 * `tdSetField` derives lat/lon ONLY when the value it is handed is a
 * coordinate STRING, so every restore path brought a NAMED point back as a
 * label with no position:
 *   • the trip's chain collapsed to its first point — `RouteUiHelpers
 *     .orderedTripPoints` drops a point with no coordinates — so the Trip Map
 *     Preview drew a single origin pin (the legacy origin thumbnail, no line),
 *     the distance strip and Offline & freshness had nothing to measure, and
 *     the Calculate/Save bar stayed empty;
 *   • the origin kept whatever coordinates the MOUNT had already seeded (the
 *     home-location prefill), so a Madrid trip came back pinned in London —
 *     the restored draft's numbers were never read (measured in the served
 *     app: originLat 51.5074 for a draft that says 40.4168);
 *   • the next save then wrote a route whose points had no coordinates.
 *
 * The flat keys read here are exactly the ones the designer's save writes and
 * the location picker writes, so the restored state is the state that was
 * saved. Nothing is invented: a draft without a coordinate restores none, and
 * a point that is not set gets nothing.
 *
 * When the draft carries NO coordinate for a point the trip names, the trip's
 * OWN route is read instead (_tdPointFromTripRoute): that record is the
 * durable copy of WHERE the trip goes — CREATE TRIP writes one for every trip
 * — so a draft whose numbers were never persisted (older drafts, a point that
 * was only ever a label) still comes back with a chain the map can draw
 * instead of collapsing to its first point.
 */
globalThis.tdRestorePointCoords = function tdRestorePointCoords(state, draft, field) {
  if (!state || !draft || !field) return false;
  if (!draft[field] && !state[field]) return false;   // no point, no position
  var lat = draft[field + 'Lat'];
  var lon = draft[field + 'Lon'];
  if (typeof lat !== 'number' || !isFinite(lat) || typeof lon !== 'number' || !isFinite(lon)) {
    var fromRoute = _tdPointFromTripRoute(draft, field);
    if (!fromRoute) return false;
    lat = fromRoute.lat;
    lon = fromRoute.lon;
  }
  state[field + 'Lat'] = lat;
  state[field + 'Lon'] = lon;
  return true;
};

/* The intent this trip was started FROM, restored on every load path.
 *
 * `planTripFromRecord` has always put the planned/logged source id on the
 * prefill seed, but the store had no field for it and the create writer never
 * persisted it — so the created draft carried no link back to the row the user
 * started from, and the calendar could only guess its identity from the trip's
 * name. Restoring it here (and writing it in wiring.mjs) keeps the link across
 * create, resume and edit round trips.
 */
function _tdRestoreTripSource(st, draft) {
  if (!st || !draft || typeof draft !== 'object') return;
  if (draft.sourcePlannedTripId) st.sourcePlannedTripId = String(draft.sourcePlannedTripId);
  if (draft.sourceOccurrenceDate) st.sourceOccurrenceDate = String(draft.sourceOccurrenceDate);
  if (draft.sourceLoggedTripId) st.sourceLoggedTripId = String(draft.sourceLoggedTripId);
}

/* Explicit timed-stop / overnight-camp itinerary (additive, optional).
 * See docs/trip-itinerary-schedule-contract.md. Preserved on restore so
 * schedule data survives resume/edit/hydrate round-trips. */
function _tdRestoreItinerarySchedule(st, draft) {
  if (!st || !draft || typeof draft !== 'object') return;
  st.itinerarySchedule = (draft.itinerarySchedule && typeof draft.itinerarySchedule === 'object')
    ? draft.itinerarySchedule
    : null;
}

globalThis.tdLoadMostRecentDraft = function tdLoadMostRecentDraft(canvasEl) {
  if (!canvasEl || typeof window === 'undefined') return;
  try {
    // A CREATED trip or nothing (the marker contract above): "load draft" must
    // never adopt a form the user merely looked at, and the corrupt-draft
    // message stays reachable for bytes nothing can parse.
    var draft = _tdReadTripDraft(function () { _tdHandleCorruptDraft(canvasEl, 'Failed to load draft'); });
    if (!draft) {
      // No CREATED local draft — try server fetch (PR-SEP-17) before giving up.
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getTripDraft', 'active').then(function (serverDraft) {
          var data = serverDraft && serverDraft.data;
          // The server copy must itself be a CREATED trip: the call below
          // re-enters THIS function, so caching a payload the gate refuses
          // would loop for ever, re-fetching and re-caching the same blob.
          if (data && typeof data === 'object' && tdDraftIsCreated(data)
              && data.origin && data.activity && data.startDate) {
            try {
              window.localStorage.setItem(DESIGNER_DRAFT_KEY, JSON.stringify(data));
            } catch (_) { /* quota — best-effort */ }
            tdLoadMostRecentDraft(canvasEl);
          }
        }).catch(function (_) { /* offline/no session — fall through to toast */ });
      }
      if (typeof window.globalShowToast === 'function') {
        var _msg = (typeof tdI18nFmt === 'function')
          ? tdI18nFmt('designer.draft.noSaved', 'No saved draft found. Fill out the form to create one!')
          : 'No saved draft found. Fill out the form to create one!';
        window.globalShowToast(_msg, 'info');
      }
      return;
    }
    var st = tdGetState();
    _tdRestoreTripSource(st, draft);
    _tdRestoreItinerarySchedule(st, draft);
    st.origin = draft.origin || '';
    st.originName = draft.originName || '';
    st.destination = draft.destination || '';
    st.destinationName = draft.destinationName || '';
    // …with their positions (tdRestorePointCoords): the labels alone leave a
    // named point at whatever coordinates the mount seeded, and a chain with
    // one located point is not the trip that was saved.
    tdRestorePointCoords(st, draft, 'origin');
    tdRestorePointCoords(st, draft, 'destination');
    // The What section always starts fresh (user request) — activity and
    // intensity are intentionally NOT restored from the draft; the mount
    // seeded a blank activity instead of a forced 'walk' default.
    st.crew = draft.crew || '';
    st.startDate = draft.startDate || '';
    st.durationDays = typeof draft.durationDays === 'number' ? draft.durationDays : 4;
    st.forecastSource = 'live';

    // Update individual form elements without a full re-mount.
    // Reuse existing helpers to avoid duplication. ONE order for name + field
    // (tdRestorePlaceLabel) — see the note there.
    if (st.origin) tdRestorePlaceLabel(canvasEl, st, draft, 'origin');
    if (st.destination) tdRestorePlaceLabel(canvasEl, st, draft, 'destination');
    tdSyncActivityGrid(canvasEl, st.activity);
    tdHydrateCustomPack(canvasEl, st);
    tdRenderCrewMembers(canvasEl);
    // Duration — reuse tdSetDuration (P5.0 dedup: was inline dup) and keep the
    // trip's SHAPE (tdRestoreDuration). The inline canonical pickers re-seed
    // themselves on open. st.startDate is already restored above.
    st.durationDays = tdRestoreDuration(canvasEl, draft, st.durationDays);
    // Always-LIVE weather service.
    tdSetWeatherService('live');
    // Completion refresh. Suppress the amber flash — a restored draft is
    // prefilling, not a manual edit.
    globalThis.tdSuppressFlash = true;
    tdRefreshCompletion(canvasEl, st);
    globalThis.tdSuppressFlash = false;
    // A point that is still a LABEL after the restore is placed here (same
    // seam as the Active Trip round trip): the resumed trip must be a trip
    // whose chain the map can draw and whose route record has endpoints.
    if (typeof tdPlaceNamedTripPoints === 'function') {
      try { tdPlaceNamedTripPoints(canvasEl, st); } catch (_) { /* best-effort */ }
    }
    tdScheduleInspectorRefresh(canvasEl);
    // Preset-first: a resumed draft is in-progress work — expand the
    // roadmap sections so the form is visible (no fill path may leave
    // the form collapsed on a draft resume).
    tdSetStartingPoint(canvasEl, true, { expand: TD_FORM_SECTION_IDS.slice() });
    // A resumed draft records no preset, so the banner's only honest answer is
    // Custom — same rule as the edit restore (user request 2026-11).
    try { tdSelectCustomPreset(canvasEl); } catch (_) { /* presentation only */ }

    if (typeof window.globalShowToast === 'function') {
      var _unnamed = (typeof tdI18nFmt === 'function') ? tdI18nFmt('designer.draft.unnamedTrip', 'Unnamed trip') : 'Unnamed trip';
      var _origin = st.origin || _unnamed;
      var _msg = (typeof tdI18nFmt === 'function')
        ? tdI18nFmt('designer.draft.loaded', 'Draft loaded: {origin} ({days}d)', { origin: _origin, days: st.durationDays })
        : ('Draft loaded: ' + _origin + ' (' + st.durationDays + 'd)');
      window.globalShowToast(_msg, 'success');
    }
  } catch (_) {
    _tdHandleCorruptDraft(canvasEl, 'Failed to load draft');
  }
};

// A NEW trip is prefilled with its START POINT only. Destination, waypoints,
// the saved-route reference and the itinerary schedule belong to the trip that
// was planned, and carrying them made a brand-new trip open already routed to
// the previous trip's end (user request 2026-11: "don't persist destinations or
// waypoints anymore, just the start point should be persisted").
//
// This strips the IN-MEMORY prefill payload only — the one the mount hands to
// tdHydrateInspirationDraft. Storage is never touched, so a deployed/active
// trip keeps its route: the Active Trip edit path hydrates the stored draft and
// this function is not on it. The caller's object is copied, never mutated,
// because a writer may reuse the seed it built.
var TD_PREFILL_START_ONLY_DROP = [
  'destination', 'destinationName', 'destinationLat', 'destinationLon',
  'destinations', 'route', 'routeId', 'routeName', 'routeFeature',
  'waypoints', 'waypointNames', 'stops', 'roundTrip', 'itinerarySchedule'
];
// The start point is the HOME BASE (user decision 2026-11: "the start point
// is always the home base location"). It is therefore NOT carried as a copy of
// the previous trip's origin — that copy could be a trailhead or a
// reverse-geocoded town — but resolved from the one home-base owner at prefill
// time. A reader with no home base set keeps the seed's start point: there is
// nothing to derive it from, and the mount's own seeding / "Set start point"
// CTA still applies.
function _tdHomeBaseStartForPrefill() {
  try {
    if (typeof window === 'undefined') return null;
    var store = window.globalLocationStore || window.GlobalLocationStore || null;
    var loc = (store && typeof store.getHomeLocationFlat === 'function')
      ? store.getHomeLocationFlat() : null;
    if (!loc && window.localStorage) {
      var raw = window.localStorage.getItem('user_location_coords');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') {
          loc = { lat: parsed.lat, lon: parsed.lon };
        }
      }
    }
    if (!loc || typeof loc.lat !== 'number' || typeof loc.lon !== 'number') return null;
    if (!isFinite(loc.lat) || !isFinite(loc.lon)) return null;
    var word = (typeof tdResolveBadgeText === 'function')
      ? tdResolveBadgeText('location.homeBase', 'Home base') : 'Home base';
    var label = (store && typeof store.homeLabel === 'function')
      ? String(store.homeLabel({ fallback: word }) || '').trim() : '';
    if (!label && window.localStorage) {
      label = String(window.localStorage.getItem('user_location_name') || '').trim();
    }
    return { lat: loc.lat, lon: loc.lon, label: label || word };
  } catch (_) { return null; }
}

globalThis.tdStartPointOnlyPrefill = function tdStartPointOnlyPrefill(seed) {
  if (!seed || typeof seed !== 'object') return seed;
  var out = {};
  for (var k in seed) {
    if (Object.prototype.hasOwnProperty.call(seed, k)) out[k] = seed[k];
  }
  for (var i = 0; i < TD_PREFILL_START_ONLY_DROP.length; i++) {
    delete out[TD_PREFILL_START_ONLY_DROP[i]];
  }
  var home = _tdHomeBaseStartForPrefill();
  if (home) {
    out.origin = home.label;
    out.originName = home.label;
    out.originLat = home.lat;
    out.originLon = home.lon;
    out.originObj = { lat: home.lat, lon: home.lon, name: home.label, locationName: home.label };
  }
  return out;
};

globalThis.tdHydrateInspirationDraft = function tdHydrateInspirationDraft(canvasEl, seed) {
  if (!canvasEl || typeof window === 'undefined') return;
  // The seed ARRIVES IN MEMORY (a hand-off object from `planTripFromRecord` /
  // the Inspiration widget): the prefill is deliberately never written to the
  // shared trip key, because a blob there is read as a created trip by every
  // other surface (see the marker contract above). The payload is therefore
  // the only source here — there is no storage fallback that could resurrect
  // an unrelated draft. `true` is still accepted for a caller using the older
  // boolean flag form and means "use the stored draft".
  var draft;
  if (seed && typeof seed === 'object') {
    draft = seed;
  } else if (seed === true) {
    var raw = (typeof window.localStorage !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem(DESIGNER_DRAFT_KEY) : null;
    if (!raw) return;
    try { draft = JSON.parse(raw); } catch (_) {
      _tdHandleCorruptDraft(canvasEl, 'Failed to load inspiration draft');
      return;
    }
    // The legacy boolean form reads STORAGE, so it obeys the marker contract:
    // only a CREATED trip can be adopted. An un-created blob is discarded
    // state — hydrating it would resume a trip nobody confirmed (user rule
    // 2026-11: no CREATE TRIP, no trip).
    if (typeof tdDraftIsCreated === 'function' && !tdDraftIsCreated(draft)) return;
  } else {
    return;
  }
  if (!draft || typeof draft !== 'object') return;
  var st = tdGetState();
  _tdRestoreTripSource(st, draft);
  _tdRestoreItinerarySchedule(st, draft);

  // Where — origin/destination pills (same helper and same order as the resume).
  if (draft.origin) tdRestorePlaceLabel(canvasEl, st, draft, 'origin');
  if (draft.destination) tdRestorePlaceLabel(canvasEl, st, draft, 'destination');
  // Positions ride with the labels (tdRestorePointCoords) — see the helper.
  tdRestorePointCoords(st, draft, 'origin');
  tdRestorePointCoords(st, draft, 'destination');

  // What — map the display-name activity to a canonical designer id.
  // Intensity is DERIVED from the canonical activity (walk→low, hike→mod,
  // cycle→high, run→veryHigh) so the restored selection matches the app's model —
  // the widget's generic 'mod' default is not authoritative.
  var actId = tdMapInspirationActivity(draft.activity);
  if (actId) {
    st.activity = actId;
    st.intensity = tdIntensityFor(actId);
    tdSyncActivityGrid(canvasEl, st.activity);
    tdHydrateCustomPack(canvasEl, st);
  }

  // When — start date first when provided (before duration/shape restore).
  if (draft.startDate) {
    st.startDate = String(draft.startDate);
    try {
      var sdInput = canvasEl.querySelector('#td-start-date, [data-td-start-date], input[name="startDate"]');
      if (sdInput) sdInput.value = st.startDate;
    } catch (_) {}
  }
  // Duration + shape (chips + state via the canonical setter).
  if (typeof draft.durationDays === 'number') {
    tdRestoreDuration(canvasEl, draft, draft.durationDays);
  } else if (draft.startDate && draft.endDate && /^\d{4}-\d{2}-\d{2}$/.test(String(draft.startDate)) && /^\d{4}-\d{2}-\d{2}$/.test(String(draft.endDate))) {
    try {
      var sMs = Date.parse(String(draft.startDate) + 'T00:00:00');
      var eMs = Date.parse(String(draft.endDate) + 'T00:00:00');
      if (isFinite(sMs) && isFinite(eMs) && eMs >= sMs) {
        var days = Math.max(1, Math.round((eMs - sMs) / 86400000) + 1);
        tdRestoreDuration(canvasEl, draft, days);
      }
    } catch (_) {}
  }

  // Details — distance + trip name + notes/description.
  if (typeof draft.estimatedDistance === 'number' && draft.estimatedDistance > 0) {
    st.distance = draft.estimatedDistance;
    tdSetDistanceValue(canvasEl, st.distance);
  }
  // Name + its provenance flag, together (tdRestoreTripName). The flag is what
  // stops the designer's autofill for this trip: a carried name restores as
  // user-owned (`tripNameAuto` false), and tdAutoGenerateTripName refuses to
  // re-derive over one (user request: starting from a calendar event, "the trip
  // designer shouldn't auto generate the name in this scenario").
  if (typeof tdRestoreTripName === 'function') tdRestoreTripName(canvasEl, draft);
  if (draft.notes) {
    st.notes = String(draft.notes);
    try {
      var notesInput = canvasEl.querySelector('#td-notes, [data-td-notes], textarea[name="notes"]');
      if (notesInput) notesInput.value = st.notes;
    } catch (_) {}
  }

  // Completion refresh. Suppress the amber flash — a prefill is not a
  // manual edit (same as the draft resume path).
  globalThis.tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, st);
  globalThis.tdSuppressFlash = false;
  tdScheduleInspectorRefresh(canvasEl);
  // Preset-first: a prefilled trip is in-progress work — expand the
  // roadmap sections so the form is visible.
  tdSetStartingPoint(canvasEl, true, { expand: TD_FORM_SECTION_IDS.slice() });
  // Every prefill path leaves the banner with no recorded pick (Inspiration,
  // Resume, weather-window handoff), so Custom is selected here too — the chip
  // row must never show every option unpressed beside a filled form.
  try { tdSelectCustomPreset(canvasEl); } catch (_) { /* presentation only */ }
};

globalThis.tdHydrateEditDraft = function tdHydrateEditDraft(canvasEl) {
  if (!canvasEl || typeof window === 'undefined' || !window.localStorage) return;
  // Editing a trip restores a CREATED one (the marker contract above).
  var draft = _tdReadTripDraft(function () { _tdHandleCorruptDraft(canvasEl, 'Failed to load trip for editing'); });
  if (!draft) {
    // No CREATED local draft — try server fetch (PR-SEP-17) before giving up.
    if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getTripDraft', 'active').then(function (serverDraft) {
          var data = serverDraft && serverDraft.data;
          // CREATED, or not adopted: this call re-enters the function, so an
          // un-marked server payload would re-fetch and re-cache for ever (same
          // reason as tdLoadMostRecentDraft above).
          if (data && typeof data === 'object' && tdDraftIsCreated(data)
              && data.origin && data.activity && data.startDate) {
            try {
              window.localStorage.setItem(DESIGNER_DRAFT_KEY, JSON.stringify(data));
            } catch (_) { /* quota — best-effort */ }
            // Re-enter to hydrate the newly cached draft
            tdHydrateEditDraft(canvasEl);
          }
        }).catch(function (_) { /* offline/no session — fall through to toast */ });
      }
    if (typeof window.globalShowToast === 'function') {
      var _msg = (typeof tdI18nFmt === 'function')
        ? tdI18nFmt('designer.draft.noActiveTrip', 'No active trip found. Create a new trip to begin!')
        : 'No active trip found. Create a new trip to begin!';
      window.globalShowToast(_msg, 'info');
    }
    return;
  }
  var st = tdGetState();
  _tdRestoreTripSource(st, draft);
  _tdRestoreItinerarySchedule(st, draft);

  // Where — origin/destination pills (same helper and same order as the resume).
  // This path used to write the field FIRST and patch originName afterwards,
  // with a comment explaining that tdSetField clobbers the name; now that a
  // known name is what the field STORES, that order would adopt the previous
  // trip's prefill name instead of this draft's.
  if (draft.origin) tdRestorePlaceLabel(canvasEl, st, draft, 'origin');
  if (draft.destination) tdRestorePlaceLabel(canvasEl, st, draft, 'destination');
  // POINTS, not just labels (tdRestorePointCoords): the Active Trip round trip
  // restored the two WHERE names and then drew a single origin pin, because a
  // point with no coordinates is a point the chain resolver drops — and the
  // origin kept the mount's home-location numbers instead of the trip's.
  tdRestorePointCoords(st, draft, 'origin');
  tdRestorePointCoords(st, draft, 'destination');
  // Loaded-route reference rides along so a re-save preserves it and the
  // active-trip map attribution survives an edit round-trip.
  st.destinations = draft.destinations || [];
  st.routeId = draft.routeId || '';
  st.routeName = draft.routeName || '';
  // The trip's OWN route (user requirement 2026-09): a manual trip's record —
  // the chain record the save built, or the route the user calculated — rides
  // back in so the reopened designer shows the route the trip actually has and
  // the next save UPDATES this record instead of creating another. The state
  // slot is restored HERE (the stop-coordinate fallback below reads it); the
  // route is PUBLISHED to the surfaces at the end of this restore, applied
  // exactly like a loaded route (see the apply block below).
  st.route = (draft.route && typeof draft.route === 'object') ? draft.route : null;
  st.roundTrip = !!draft.roundTrip;
  // …and each intermediate stop keeps its coordinates, which `destinations`
  // (labels only) does not carry. Older drafts saved before the stop keys were
  // persisted fall back to the route record's waypoints, matched BY NAME —
  // never by position, so a renamed or removed stop cannot shift another
  // stop's coordinates onto itself.
  for (var si = 0; si < st.destinations.length; si++) {
    var sk = 'destination-' + (si + 1);
    if (typeof draft[sk + 'Lat'] === 'number') st[sk + 'Lat'] = draft[sk + 'Lat'];
    if (typeof draft[sk + 'Lon'] === 'number') st[sk + 'Lon'] = draft[sk + 'Lon'];
    if (draft[sk + 'Name']) st[sk + 'Name'] = draft[sk + 'Name'];
    if (draft[sk + 'PointType']) st[sk + 'PointType'] = draft[sk + 'PointType'];
    if (typeof st[sk + 'Lat'] !== 'number' && st.route && Array.isArray(st.route.waypoints)) {
      var label = String(st.destinations[si] == null ? '' : st.destinations[si]).trim();
      for (var wi = 0; label && wi < st.route.waypoints.length; wi++) {
        var w = st.route.waypoints[wi];
        if (w && w.name === label && typeof w.lat === 'number' && typeof w.lon === 'number') {
          st[sk + 'Lat'] = w.lat; st[sk + 'Lon'] = w.lon;
          break;
        }
      }
    }
  }

  // What — the deployed draft stores CANONICAL designer activity ids (the
  // designer's own createHandler writes state.activity), so restore directly.
  // The effort grade is DERIVED from the restored activity, never read back
  // from the draft: `intensity` is a written-through mirror, and trusting it
  // meant a stale value round-tripped into the form and re-graded the trip on
  // the way out (a deleted custom activity's 'high' beside a walk — audit
  // 2026-09-20). The sidecar fields are restored FIRST so a custom activity is
  // graded by its own choice, not by its fallback.
  if (draft.activity) {
    st.activity = draft.activity;
    st.customActivityName = draft.customActivityName || '';
    st.customIntensity = draft.customIntensity || '';
    st.intensity = tdIntensityFor(st);
    tdSyncActivityGrid(canvasEl, st.activity);
    tdHydrateCustomPack(canvasEl, st);
  }

  // Who — crew sidecar.
  st.crew = draft.crew || '';
  tdRenderCrewMembers(canvasEl);

  // When — start FIRST, then duration + shape (canonical pickers re-seed on
  // open): an overnight restore re-measures its length from the restored
  // start, so the start has to be in state before the shape is applied.
  st.startDate = draft.startDate || '';
  if (typeof draft.durationDays === 'number') {
    tdRestoreDuration(canvasEl, draft, draft.durationDays);
  }

  // Details — distance + elevation gain + trip name + notes.
  if (typeof draft.distance === 'number' && draft.distance > 0) {
    st.distance = draft.distance;
    tdSetDistanceValue(canvasEl, st.distance);
  }
  // Elevation gain (user request): restored from the SAME `ascent` key a
  // routed trip fills, so an edited trip keeps one climb rather than a typed
  // copy sitting beside the routed one. `>= 0` rather than `> 0` because 0 m is
  // a real answer for a flat walk — but a bare 0 is only an answer when
  // `ascentSet` says so: the deployed draft defaults `ascent` to 0 for a field
  // nobody answered, so restoring that 0 re-answered a question the user never
  // answered (user report 2026-11: the ⛰️ pill read "0 m" on a trip with no
  // elevation data). Drafts written before the flag keep that honest skip.
  if (typeof draft.ascent === 'number' && isFinite(draft.ascent) && draft.ascent >= 0
      && (draft.ascent > 0 || draft.ascentSet === true)) {
    st.ascent = draft.ascent;
    if (typeof tdSetAscentValue === 'function') tdSetAscentValue(canvasEl, draft.ascent);
  }
  // Name + its provenance flag, together (tdRestoreTripName) — a restored
  // USER name must not be read as an autofill placeholder, or the route this
  // edit re-applies below would take the trip's name.
  if (typeof tdRestoreTripName === 'function') tdRestoreTripName(canvasEl, draft);
  if (draft.notes) {
    st.notes = draft.notes;
    var notesInput = canvasEl.querySelector('#td-notes');
    if (notesInput) notesInput.value = draft.notes;
  }

  // Weather — always LIVE.
  st.forecastSource = 'live';
  tdSetWeatherService('live');

  // The trip's route comes back LOADED (user request 2026-09: "trip designer →
  // start point → create trip → go back: we should see the route loaded in the
  // where section"). Both shapes of route — the library ASSOCIATION and the
  // trip's own inline RECORD — resolve here and apply through the ONE seam
  // (`tdApplyRoute`), so a restore paints exactly what loading that route
  // would: the applied chip owns the WHERE section, the pills chain stands
  // down, and the map card, the offline card and the section peek all read the
  // same handle. (The report this replaces complained the OPPOSITE way — the
  // map drew a route while WHERE showed the manual chain and still offered to
  // load one; applying through the shared seam is what makes every surface
  // state the same thing.)
  //
  // Fail-soft, never a WRONG route: an association whose library entry is gone
  // or no longer describes the trip (`staleRouteAssociation`), and a record
  // that no longer matches its chain (`staleInlineRoute`), are NOT applied —
  // the section stays on the manual chain with nothing published, and the
  // next save still reads state.route/state.routeId so the association rides
  // along untouched. `canvasEl._tdRoute` IS "a route is loaded": the mount's
  // fresh-entry reset cleared it before this hydrate ran, so nothing crosses
  // mounts — this can only publish THIS trip's own route.
  st.routeId = draft.routeId || '';
  st.routeName = draft.routeName || '';
  st.route = (draft.route && typeof draft.route === 'object') ? draft.route : null;
  st.roundTrip = !!draft.roundTrip;
  var _tripRoute = null;
  var _RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (st.routeId && _RU && typeof _RU.findSavedRoute === 'function') {
    var _saved = null;
    try { _saved = _RU.findSavedRoute(st.routeId); } catch (_) { _saved = null; }
    var _assocStale = false;
    try {
      if (typeof _RU.staleRouteAssociation === 'function') {
        var _assocVerdict = _RU.staleRouteAssociation(draft);
        _assocStale = !!(_assocVerdict && _assocVerdict.stale);
      }
    } catch (_) { _assocStale = false; }
    if (_saved && !_assocStale) _tripRoute = _saved;
  }
  if (!_tripRoute && st.route) {
    var _recStale = false;
    try {
      if (typeof _RU.staleInlineRoute === 'function') {
        var _recVerdict = _RU.staleInlineRoute(draft);
        _recStale = !!(_recVerdict && _recVerdict.stale);
      }
    } catch (_) { _recStale = false; }
    if (!_recStale) _tripRoute = st.route;
  }
  if (_tripRoute && typeof tdApplyRoute === 'function') {
    try { tdApplyRoute(canvasEl, _tripRoute); } catch (_) { canvasEl._tdRoute = null; }
  } else {
    canvasEl._tdRoute = null;
  }

  // Deploy CTA becomes an update action for an existing trip.
  var deployBtn = canvasEl.querySelector('#td-btn-deploy-sticky');
  if (deployBtn) {
    deployBtn.textContent = tdResolveBadgeText('designer.action.updateAndContinue',
      'Update and continue');
    deployBtn.setAttribute('data-i18n', 'designer.action.updateAndContinue');
  }

  // Completion refresh. Suppress the amber flash — an edit prefill is not
  // a manual edit (same as the draft resume path).
  globalThis.tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, st);
  globalThis.tdSuppressFlash = false;
  // A point that is still a LABEL after the restore — a draft written before
  // coordinates were persisted, or a destination that was only ever a name
  // (a preset's, a typed place) — is placed through the canonical seam, so the
  // returned trip is a trip the map can draw and the route it saves can carry
  // its endpoint.
  if (typeof tdPlaceNamedTripPoints === 'function') {
    try { tdPlaceNamedTripPoints(canvasEl, st); } catch (_) { /* best-effort */ }
  }
  tdScheduleInspectorRefresh(canvasEl);
  // Preset-first: an edited trip is in-progress work — expand the roadmap
  // sections so the form is visible.
  tdSetStartingPoint(canvasEl, true, { expand: TD_FORM_SECTION_IDS.slice() });
  // A restored trip carries no preset RECORD (a pick is a starting point, not
  // a persisted field), so the banner said "— Not set" beside a fully filled
  // form while every chip stayed aria-pressed="false" (user report 2026-11).
  // Custom is exactly this state: a trip the user set themselves. It lives
  // INSIDE the restore because this function re-enters itself after a
  // server-only fetch — a caller-side mark would miss that restore.
  try { tdSelectCustomPreset(canvasEl); } catch (_) { /* presentation only */ }

  if (typeof window.globalShowToast === 'function') {
    var _yourTrip = (typeof tdI18nFmt === 'function') ? tdI18nFmt('designer.draft.yourTrip', 'your trip') : 'your trip';
    var editName = draft.tripName || draft.originName || draft.origin || _yourTrip;
    var _msg = (typeof tdI18nFmt === 'function')
      ? tdI18nFmt('designer.draft.editing', 'Editing: {name} — update and continue', { name: editName })
      : ('Editing: ' + editName + ' — update and continue');
    window.globalShowToast(_msg, 'success');
  }
};
