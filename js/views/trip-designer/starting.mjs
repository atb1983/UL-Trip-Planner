/* starting.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdSetStartingPoint = function tdSetStartingPoint(canvasEl, chosen, opts) {
  if (!canvasEl) return;
  globalThis.tdStartingPointChosen = !!chosen;
  // Attention highlighting only makes sense after a preset/Surprise pick
  // (opts.attention): the reveal flow expands + highlights the sections
  // whose required fields are still missing. Custom / fresh roadmap /
  // Reset pass attention:false (or omit it).
  globalThis.tdAttentionEnabled = !!(opts && opts.attention);
  // With the Trip Ideas engine OFF there is no presets banner, no ideas row
  // and no suggested trip to guide a reader through a collapsed roadmap, so
  // the form opens fully EXPANDED instead (user request). Read here because
  // this function is the ONE seam that collapses the roadmap — mount entry and
  // Reset both pass through it, so the two can never disagree.
  var ideasOff = false;
  try {
    ideasOff = (typeof tdIsPluginEnabled === 'function') && tdIsPluginEnabled('discovery') === false;
  } catch (_) { ideasOff = false; }
  for (var i = 0; i < TD_FORM_SECTION_IDS.length; i++) {
    var sec = canvasEl.querySelector(TD_FORM_SECTION_IDS[i]);
    if (!sec) continue;
    if (!tdStartingPointChosen) {
      // Compact roadmap: no starting point chosen yet — collapse every
      // section body so the form reads as a numbered overview. Without the
      // Trip Ideas plugin the roadmap has nothing to point at, so it opens.
      sec.classList.toggle('collapsed', !ideasOff);
    } else if (opts && opts.expand && opts.expand.indexOf(TD_FORM_SECTION_IDS[i]) !== -1) {
      // Reveal exactly the sections the chosen starting point filled.
      sec.classList.remove('collapsed');
    }
    // aria-expanded mirrors the class here too: the headers are wired BEFORE
    // this runs on mount, so a state applied only here would leave the
    // disclosure saying the opposite of what is on screen.
    var secHdr = sec.querySelector('.sec-h');
    if (secHdr && secHdr.setAttribute) {
      secHdr.setAttribute('aria-expanded', sec.classList.contains('collapsed') ? 'false' : 'true');
    }
  }
  // Fresh roadmap / Reset (no starting point) dismisses every open inline
  // picker popover (range pill + Details pills) — they live inside the
  // collapsed sections.
  if (!tdStartingPointChosen) {
    tdCloseAllInlinePopovers(canvasEl);
  }
  // Roadmap pulse gate: the section number badges only breathe while the
  // form is still a collapsed roadmap (no starting point chosen). Once a
  // starting point is picked the pulse stops — sections that were filled
  // by the preset stay collapsed, and their badges must NOT keep glowing.
  var formsHost = canvasEl.querySelector('.td-canvas-forms');
  if (formsHost && formsHost.classList) {
    // `ideasOff` also releases the gate: the pulse/attention treatment belongs
    // to the collapsed roadmap, and with every section open there is no roadmap
    // left to point at.
    formsHost.classList.toggle('td-start-chosen', !!tdStartingPointChosen || ideasOff);
  }
  // Keep the When summary bar in step with the seeded values (mount with a
  // draft, preset fills, Reset) — no timing-panel input exists to mirror.
  tdRefreshWhenSummary(canvasEl);
  // tdRefreshCompletion re-syncs the attention classes at its top, so no
  // separate call is needed here.
  // Keep the sticky deploy-bar hint honest about the starting-point state.
  // Suppress the amber flash: every starting-point flow (preset pick,
  // Surprise fill, suggestion, mount/draft, Reset) prefills state
  // programmatically — the flash is reserved for manual edits only.
  globalThis.tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, tdGetState());
  globalThis.tdSuppressFlash = false;
};

// Every string that has meant "the user's own home base" in this app, in any
// locale the UI has shipped. Persisted drafts, archived trips and saved routes
// carry whatever the label was WHEN THEY WERE SAVED, so a rename must widen the
// match, never replace it: a start point labelled "My location" by last year's
// build is still the user's home, and treating it as a geocodable place name is
// what made the Conditions card read "No forecast for this location yet".
// Comparison is case- and accent-insensitive so the Spanish spellings match.
globalThis.tdIsHomeLabel = function tdIsHomeLabel(value) {
  var v = String(value == null ? '' : value).trim().toLowerCase();
  if (!v) return false;
  if (typeof v.normalize === 'function') {
    try { v = v.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* keep the raw form */ }
  }
  return v === 'my location'
    || v === 'mylocation'
    || v === 'home base'
    || v === 'homebase'
    || v === 'mi ubicacion'
    || v === 'base'
    || v === 'base de inicio';
}

// The home base's NAME, or '' when it was never resolved to one. Asks the store
// (the owner) with NO fallback: the caller's localized word is the fallback, and
// the store holds no copy it could answer in English with.
function tdHomeBaseName() {
  try {
    var store = (typeof window !== 'undefined') ? window.globalLocationStore : null;
    if (store && typeof store.homeLabel === 'function') return String(store.homeLabel() || '').trim();
  } catch (_) { /* no store yet */ }
  return '';
}

globalThis.tdOriginLabel = function tdOriginLabel(state) {
  if (!state) return '';
  // The home base answers with its NAME when the store has one, and with the
  // localized "Home base" when it does not — never with coordinates. Asked
  // lazily so a normal (named) start point never pays for the read.
  var homeText = null;
  var home = function () {
    if (homeText === null) homeText = tdHomeBaseName() || tdResolveBadgeText('location.homeBase', 'Home base');
    return homeText;
  };
  var val = state.origin || '';
  // The coordinate pair is read ONCE (a second copy of this regex is what
  // audit:coordinate-pair-ownership blocks) and both answers come from it.
  var lat = NaN;
  var lon = NaN;
  if (tdLooksLikeCoords(val)) {
    var m = String(val).trim().match(/^(-?\d{1,2}\.?\d*)\s*[,;\s]\s*(-?\d{1,3}\.?\d*)$/);
    if (m) {
      lat = parseFloat(m[1]);
      lon = parseFloat(m[2]);
      if (!isNaN(lat) && !isNaN(lon) && tdIsHomeCoords(lat, lon)) return home();
    }
  }
  if (state.originName && !tdLooksLikeCoords(state.originName)) return state.originName;
  if (val && !tdLooksLikeCoords(val)) return val;
  // Coordinates that are NOT the home base keep their honest label: the pill
  // shows the raw pair rather than claiming a place the user never set. (It used
  // to say "My Location" for ANY coordinate start, so a foreign waypoint was
  // labelled as the user's home.)
  if (val) return val;
  return '';
};

globalThis.tdResolveHomeMatch = function tdResolveHomeMatch(state) {
  if (!state || !state.origin) return null;
  var home = tdResolveHomeLocation();
  if (!home) return null;

  // Home-label match (user report 2026-09): a name-only origin set to the
  // literal home label (home chip / auto-detect paths that only know the label,
  // not coords) must resolve to home coords so the env fetch RPC gets real
  // coordinates. Geocoding the bare label fails, so the Conditions card read
  // "No forecast for this location yet" while the Forecast widget (which reads
  // user_location_coords) showed live data for the same place. A literal home
  // label always means the user's own home — never a geocodable place.
  //
  // The label FAMILY is matched, not one string: the app called this place
  // "My Location" / "My location" / "Mi ubicación" before the rename, and those
  // values are PERSISTED in saved drafts, so a draft written before the rename
  // must still resolve to home. `tdIsHomeLabel` is the one list.
  var oRaw = String(state.origin || '').trim().toLowerCase();
  if (tdIsHomeLabel(oRaw)) return home;

  // Name match — exact, case-insensitive.
  var hName = String(home.name || '').trim().toLowerCase();
  var oName = String(state.originName || '').trim().toLowerCase();
  if (oName && hName && oName === hName) return home;

  // Coords match — within ~1 km counts as the same place.
  var coords = tdResolveOriginCoords(state);
  if (coords && tdComputeHaversineDistance(coords.lat, coords.lon, home.lat, home.lon) <= 1) return home;
  return null;
};

globalThis.tdDefaultStartISO = function tdDefaultStartISO() {
  try {
    const now = new Date();
    const day = now.getDay(); // 0 Sun .. 6 Sat
    let add = (5 - day + 7) % 7; // days until Friday
    if (add === 0) add = 7;     // always at least 1 week out
    const friday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, 6, 0, 0, 0);
    const pad = function (n) { return String(n).padStart(2, '0'); };
    return friday.getFullYear() + '-' + pad(friday.getMonth() + 1) + '-' + pad(friday.getDate()) +
      'T' + pad(friday.getHours()) + ':' + pad(friday.getMinutes());
  } catch (_) {
    return '2026-08-14T06:00';
  }
};

globalThis.tdAutoDetectOrigin = function tdAutoDetectOrigin(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();
  if (state.origin) return;
  var userLocName = (typeof window !== 'undefined' && window.__userLastLocationName) || '';
  if (!userLocName && typeof window !== 'undefined' && window.userLocationName) userLocName = window.userLocationName;
  if (!userLocName && typeof localStorage !== 'undefined') {
    try { userLocName = localStorage.getItem('ul_user_location_name') || ''; } catch (_) {}
  }
  var userLocCoords = '';
  if (!userLocName && typeof localStorage !== 'undefined') {
    try { userLocCoords = localStorage.getItem('ul_user_location') || ''; } catch (_) {}
  }
  var userLoc = userLocName || userLocCoords;
  if (userLoc) {
    tdSetField(canvasEl, 'origin', userLoc);
  }
};

// The ⚡ SOON start's offset: how far out "right about now" sits (user
// request: "soon … currently it set time now + 5mins lets change it to
// +10mins"). Deliberately its own number rather than the clamp floor below:
// the floor answers "the earliest start the app will accept" (a trip can't
// begin in the past) and is shared by the range picker, the presets and the
// save-time guard, so tuning how soon SOON feels must not move all of them.
var TD_SOON_MINUTES = 10;

globalThis.tdStartISOForSegment = function tdStartISOForSegment(segment) {
  var now = new Date();
  // Floor for every segment: an accepted start is never in the past. SOON is
  // deliberately later than this (TD_SOON_MINUTES), so clamps and the SOON
  // value can't be read as the same rule.
  var minDate = new Date(now.getTime() + 5 * 60 * 1000);
  var y = now.getFullYear(), m = now.getMonth(), d = now.getDate();

  /** Clamp a Date to minDate if it's in the past. */
  function _clampPast(date) {
    return date < minDate ? minDate : date;
  }

  switch (segment) {
    case 'now':
      return tdFormatDateToISO(_clampPast(new Date(now.getTime() + TD_SOON_MINUTES * 60 * 1000)));
    case 'today':
      // TODAY = a trip you're leaving within the next couple of hours:
      // now + 90 minutes (user request: "TODAY ≈ 1-2 hours from now", vs
      // SOON, which is minutes out). NOT "today at 08:00" — once 08:00
      // passed that clamped to the SOON value, so the chip did nothing.
      return tdFormatDateToISO(_clampPast(new Date(now.getTime() + 90 * 60 * 1000)));
    case 'tomorrow':
      return tdFormatDateToISO(_clampPast(new Date(y, m, d + 1, 8, 0, 0)));
    case '+2':
      return tdFormatDateToISO(_clampPast(new Date(y, m, d + 2, 8, 0, 0)));
    default:
      return '';
  }
};

globalThis.tdSetStartSegment = function tdSetStartSegment(canvasEl, segment) {
  if (!canvasEl) return;
  var state = tdGetState();

  var buttons = canvasEl.querySelectorAll('.td-when-chip[data-start-segment]');
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].setAttribute('aria-pressed',
      buttons[i].getAttribute('data-start-segment') === segment ? 'true' : 'false');
  }

  // Start chips are now quick presets only (🛡️ Recommended / NOW/TODAY/
  // TOMORROW/+2d); the precise Start & End control lives in the canonical
  // TripRangePicker pill (td-range-pill). Any chip tap applies + dismisses
  // the range picker popover if it is open.
  tdCloseInlineRangePicker(canvasEl);
  // Intent flag: 🛡️ Recommended stays pressed even when its departure ISO
  // lands next to the SOON value (daytime: both sit on the "now" floor).
  // ☀️ TODAY also
  // records intent: its value is now+90min and drifts every minute, so an
  // ISO exact-match can never keep it pressed — the chip must re-derive
  // from the explicit choice (see tdSyncWhenChips). The other quick chips
  // stay value-derived: SOON is covered by the ±45min window and
  // TOMORROW/+2 carry stable canonical times. Any other concrete pick
  // (range pill, preset, AI) clears intent.
  state.startSource = (segment === 'recommended' || segment === 'today')
    ? segment
    : '';
  // 🛡️ Recommended — safest departure (sunrise-aware, weather-aware).
  state.startDate = (segment === 'recommended')
    ? tdRecommendedStartInfo(state).iso
    : tdStartISOForSegment(segment);
  tdApplyStartISO(canvasEl, null);
};

globalThis.tdApplyStartISO = function tdApplyStartISO(canvasEl, iso) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var state = tdGetState();
  if (iso) {
    state.startDate = iso;
    state.startSource = '';
  }
  // An OVERNIGHT plan's stored length IS its window: the fractional distance to
  // the NEXT day's sunrise (tdOvernightDays), because every length-driven
  // surface (hero countdown, envelope, gear advice) reads a number. Moving the
  // start moves that sunrise, so the fraction has to be re-measured with it —
  // the pill and the Conditions card read the sunrise RULE and stayed right,
  // while the countdown went on measuring the old start's morning (measured in
  // the served app: a start moved 06:00 → 08:00 kept 1.09d, ~2h too long).
  var remeasuredOvernight = false;
  if (state.durationSource === 'overnight'
      && typeof tdOvernightDays === 'function' && typeof tdSetDuration === 'function') {
    tdSetDuration(canvasEl, tdOvernightDays(state), 'overnight');
    remeasuredOvernight = true;
  }
  tdCloseInlineRangePicker(canvasEl);
  tdHideRecommendedTip(canvasEl);
  tdRefreshWhenSummary(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  // The Conditions card STATES the trip's own window: its range line, its
  // recommended start/return pills, its day strip, its hazards and its score are
  // all derived from `startDate` — so the card is a readout of the very value
  // this seam just changed.
  //
  // It was refreshed only through `tdScheduleInspectorRefresh`, which is
  // debounced (250ms) and re-armed by every other caller, so the pass could be
  // pushed out indefinitely. The user was left looking at the card that had
  // just told them to apply the new time while it still described the old one:
  // the compare dialog named the new departure and the range line right above it
  // still read the previous evening (user report: "check the start time and
  // date it says here … but this is my real active trip window range").
  //
  // An apply is a deliberate whole-value change, not a keystroke — the debounce
  // exists to withhold this cost from typing, so it is exactly the case that
  // should skip it. The debounced pass still runs afterwards and still owns the
  // things it owns (forecast re-fetch, trip summary sentence, map), so nothing
  // it does is skipped, only this card's own window moves now.
  if (typeof tdRefreshEnvironmentPreview === 'function') {
    try { tdRefreshEnvironmentPreview(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  tdScheduleInspectorRefresh(canvasEl);
  // THIS is the choke point every start-window change goes through — the WHEN
  // chips (SOON / TODAY / TOMORROW / +2d / 🛡️ Recommended), the range-picker
  // pill, and the Conditions card's recommended start/return pills — so it is
  // where the DEPLOYED trip has to learn about the move.
  //
  // It used not to. The form, the hero and the confirm dialog all re-rendered
  // from the live state store, so the apply looked complete and even toasted
  // success — but the deployed draft blob kept the old `startDate`, and the
  // Active Trip reads that blob (its score ring, Trip Insight, hazard envelope,
  // deploy footer and the Trip Dialer's departure clock all derive from it).
  // Moving the start then did nothing to the trip the user was actually looking
  // at (user report: "I confirm the apply, I get a successfully message, but the
  // active trip is still acting as if the start date and time is the old one").
  //
  // The patch names ONLY what this apply changed. A seam that re-wrote the
  // whole window from the live state would also publish the fields a deploy
  // deliberately leaves at their defaults (`startTime: ''` — consumers test it
  // for truthiness and fall back to their own clock), so the deployed draft
  // would drift out of the deployed contract on an in-place edit. The
  // re-measured overnight length IS part of the move (its sunrise moved), so
  // those three fields travel with it — `tripType` is the alias the app-wide
  // overnight readers switch on, and patching `durationDays` alone would leave
  // them filing the re-measured trip as a quick evening loop.
  //
  // Announced through `tdPatchDeployedDraft`, so the same-tab readers (Trip
  // Dialer, Trip Prep card, Active Trip canvas) rehydrate instead of waiting for
  // a `storage` event that never fires here. Undeployed trip → the seam writes
  // nothing and the next deploy carries the new window in full.
  if (iso && typeof tdPatchDeployedDraft === 'function') {
    var patch = { startDate: iso, startSource: '' };
    if (remeasuredOvernight) {
      patch.durationDays = state.durationDays;
      patch.durationSource = state.durationSource;
      patch.tripType = (state.durationSource === 'overnight') ? 'overnight' : '';
    }
    tdPatchDeployedDraft(patch, { source: 'designer-start-window', startDate: iso });
  }
};

// The ONE announcement for "the deployed trip draft was written on THIS tab".
//
// Why an explicit event at all: `localStorage` fires `storage` only in OTHER
// tabs, so a same-tab draft write is invisible to every reader on this tab.
// The Trip Dialer widget and the Trip Prep companion card (BriefingPanel +
// the Active Trip companion host) already subscribe to `at:draft_saved`;
// nothing dispatched it, so every in-place start-time editor — this file's
// tdFixPastStart, the Trip Dialer widget's Set-now / Shift-start actions, the
// Trip Dialer FULL banner, and the Weather Timeline's depart/return apply —
// left those surfaces showing the OLD departure (user report: changing the
// start trip time did not update the Trip Dialer or the companion card).
//
// Owner: js/views/trip-designer/starting.mjs, loaded through mount.mjs which
// the shell imports at boot, so the seam exists on every surface. Callers must
// stay guarded (`typeof window.tdAnnounceDraftSaved === 'function'`).
// Removal target: delete once the deployed draft has one observable store and
// its readers subscribe to that instead of to a DOM event.
globalThis.tdAnnounceDraftSaved = function tdAnnounceDraftSaved(detail) {
  try {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    window.dispatchEvent(new window.CustomEvent('at:draft_saved', { detail: detail || null }));
  } catch (_) { /* never let the announcement break the write it describes */ }
};

globalThis.tdFixPastStart = function tdFixPastStart(canvasEl) {
  var now = new Date(Date.now() + 5 * 60 * 1000);
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var nowIso = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes());
  var timeStr = pad(now.getHours()) + ':' + pad(now.getMinutes());
  // The compare dialog's "Now" row states the DAY, through the SAME formatter
  // that renders the "Your start" row above it (user request: "we need to
  // mention TODAY in both"). Comparing "Today 06:54" against a bare "06:59"
  // left the reader to infer that the second row is today too — and past
  // midnight it would silently be a different day. `timeStr` stays the bare
  // clock: it is what gets stored as startTime and named in the toast.
  var nowDisplay = (typeof tdFormatDateSmart === 'function') ? tdFormatDateSmart(nowIso) : timeStr;

  var applyNow = function () {
    // Update the canonical state store FIRST (the legacy tdSetState seam
    // never existed — without this the store kept the past start and every
    // refresh below re-rendered the 'In the past' state). batch() emits one
    // 'change' so the mounted onChange listener also refreshes completion /
    // summary / chips.
    if (typeof tdStateStore !== 'undefined' && typeof tdStateStore.batch === 'function') {
      tdStateStore.batch({ startDate: nowIso, startTime: timeStr, startSource: 'now' });
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        // Direct blob write (bypasses wiring.mjs save): the "Now" action updates
        // the deployed draft's startTime/startSource. This is a non-owner write
        // to the shared blob — the field contract in wiring.mjs emits these fields
        // so the save path stays in sync. D32: resolve through the tdDraftKey seam.
        var draftKey = (typeof window.tdDraftKey === 'function')
          ? window.tdDraftKey()
          : (window.AT_DRAFT_KEY || 'td_shell_designer_draft');
        var r = window.localStorage.getItem(draftKey);
        // NO blob → NO write (the created-trip marker contract, draft.mjs):
        // "Now" corrects the start window of a trip that exists, and minting a
        // stub here created a trip the user never created — a blob with only a
        // startDate, which every reader then treated as a live trip.
        if (r) {
          var dObj = JSON.parse(r);
          dObj.startDate = nowIso;
          dObj.startTime = timeStr;
          dObj.startSource = 'now';
          window.localStorage.setItem(draftKey, JSON.stringify(dObj));
        }
      } catch (_) {}
    }
    var cEl = canvasEl || (typeof document !== 'undefined' ? document.getElementById('shell-canvas') : null);
    if (cEl) {
      if (typeof tdRefreshWhenSummary === 'function') tdRefreshWhenSummary(cEl);
      if (typeof tdRefreshRangePillLabel === 'function') tdRefreshRangePillLabel(cEl);
      if (typeof tdSyncWhenChips === 'function') tdSyncWhenChips(cEl);
      if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(cEl);
    }
    // The start changed on this tab — tell the surfaces that render it.
    if (typeof tdAnnounceDraftSaved === 'function') {
      tdAnnounceDraftSaved({ source: 'fix-start', startDate: nowIso, startTime: timeStr });
    }
    if (typeof window !== 'undefined') {
      var toastFn = (typeof window.globalShowToast === 'function')
        ? window.globalShowToast
        : (typeof window.showToast === 'function' ? window.showToast : null);
      if (toastFn) toastFn((typeof tdI18nFmt === 'function' ? tdI18nFmt('designer.start.setTo', 'Start time set to {time}', { time: timeStr }) : ('Start time set to ' + timeStr)), 'success');
    }
  };

  // Same shared compare dialog as the conditions-sidebar apply pills
  // (user request): every Fix / adjust-times action shows the identical
  // "Your start vs Now" information before the trip start changes.
  if (typeof window !== 'undefined' && typeof window.tdShowTimeChangeConfirm === 'function') {
    var state = tdGetState();
    var curStart = (state && state.startDate)
      ? ((typeof tdFormatDateSmart === 'function') ? tdFormatDateSmart(state.startDate) : state.startDate)
      : '';
    window.tdShowTimeChangeConfirm({
      title: tdResolveBadgeText('designer.env.confirmFixNowTitle', 'Start trip now?'),
      rows: [
        { label: tdResolveBadgeText('designer.env.compareYourStart', 'Your start'), value: curStart },
        { label: tdResolveBadgeText('designer.env.compareNow', 'Now'), value: nowDisplay, rec: true }
      ],
      tip: tdResolveBadgeText('designer.env.fixNowTip', 'Your planned start is in the past — starting now keeps the countdown and conditions accurate.'),
      confirmLabel: tdResolveBadgeText('designer.env.confirmApplyNow', 'Start now'),
      cancelLabel: tdResolveBadgeText('designer.env.cancel', 'Cancel'),
      onConfirm: applyNow
    });
  } else {
    applyNow();
  }
};

globalThis.tdRelativeStart = function tdRelativeStart(startDate) {
  if (!startDate) return '\u2014';
  var now = new Date();
  var start = new Date(startDate);
  if (isNaN(start.getTime())) return '\u2014';

  var diffMs = start.getTime() - now.getTime();
  var diffDays = Math.round(diffMs / 86400000);
  var diffHours = Math.round(diffMs / 3600000);

  // User request: departure-relative "now" reads SOON (the ⚡ chip + the
  // ⏳ rel chip both use this vocabulary).
  if (diffHours < 0) return 'started ' + Math.abs(diffHours) + 'h ago';
  if (diffHours === 0) return 'starts soon';
  if (diffHours < 24) return 'starts in ' + diffHours + 'h';
  if (diffDays === 0) return 'starts today';
  if (diffDays === 1) return 'starts tomorrow';
  if (diffDays <= 7) return 'starts in ' + diffDays + ' days';
  return 'starts in ' + diffDays + ' days';
};

globalThis.tdRelativeStartCompact = function tdRelativeStartCompact(startDate) {
  var rel = tdRelativeStart(startDate);
  if (!rel || rel === '\u2014') return '';
  return rel.replace(/^starts /, '');
};

globalThis.tdHeroStartParts = function tdHeroStartParts(iso) {
  if (!iso) return null;
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var h = d.getHours();
    var mins = String(d.getMinutes()).padStart(2, '0');
    var time = String(h).padStart(2, '0') + ':' + mins;
    var rel = (typeof tdRelativeStart === 'function') ? tdRelativeStart(iso) : '';
    var day = '';
    if (rel === 'starts today' || rel === 'starts soon' || (rel && rel.indexOf('starts in ') === 0 && Date.parse(iso) - Date.now() < 86400000)) {
      day = (typeof tdI18nText === 'function') ? tdI18nText('designer.date.today', 'Today') : 'Today';
    } else if (rel === 'starts tomorrow') {
      day = (typeof tdI18nText === 'function') ? tdI18nText('designer.date.tomorrow', 'Tomorrow') : 'Tomorrow';
    } else {
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      try {
        var raw = (typeof tdI18nText === 'function') ? tdI18nText('designer.when.weekdaysShort', '') : '';
        if (raw && raw !== 'designer.when.weekdaysShort') days = String(raw).split(',');
      } catch (_) {}
      day = days[d.getDay()];
    }
    return { day: day, time: time };
  } catch (_) { return null; }
};
