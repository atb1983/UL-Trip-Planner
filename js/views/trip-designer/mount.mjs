/* mount.mjs — TripDesigner mount/unmount entry + auto-registration.
 * Decomposed from TripDesignerView.mjs. Helpers imported first so their
 * globalThis functions exist before ./state.mjs initializers run.
 */
import { tdGetLocale } from '../../i18n-bridge.mjs';
import './presets.mjs';
import './gate.mjs';
import './layout.mjs';
import './required.mjs';
import './geo.mjs';
import './store.mjs';
import './i18n.mjs';
import './wiring.mjs';
import './tripname.mjs';
import './popover.mjs';
import './environment.mjs';
import './envelope.mjs';
import './misc-utils.mjs';
import './activity.mjs';
import './flash.mjs';
import './conditions.mjs';
import './form.mjs';
import './starting.mjs';
import './when.mjs';
import './map.mjs';
import './offline.mjs';
import './where-route-actions.mjs';
import './location.mjs';
import './weather.mjs';
import './draft.mjs';
import './what.mjs';
import './renderers.mjs';
import './triggers.mjs';
import './inspector.mjs';
import './state.mjs';

// One `td:locale-changed` listener per page, not per mount (see the bind site).
var _tdLocaleListenerBound = false;

globalThis.globalMountTripDesignerView = function globalMountTripDesignerView(canvasEl, props) {
    props = props || {};
    if (!canvasEl) return;

    // Fresh mount: auto-naming is always allowed again (a Reset may have
    // disabled it for the blank-slate pass; the next new trip must not
    // inherit that suppression).
    globalThis.tdAutoNameDisabled = false;
    // Fresh mount: any preview-day selection belongs to a previous trip.
    globalThis._tdEnvPreviewDay = null;
    globalThis._tdEnvPreviewNow = false;
    // Fresh mount: the APPLIED ROUTE belongs to a previous trip too, and it lives
    // on the canvas ELEMENT (`#shell-canvas` is one node for the whole session,
    // so the shell's innerHTML wipe does not clear it). A route loaded in one
    // trip otherwise decorates the next one — the map card, its waypoint pins,
    // the WHERE peek and the offline card's bbox all read that one handle (user
    // report: "I'm still seeing a loaded route in the trip designer when I just
    // created a new trip"). The explicit applies (`props.route`, tdApplyRoute,
    // the Calculate/Save pair) and the resume/inspiration/edit hydrations all run
    // AFTER this, so a route the user actually asked for still lands.
    if (typeof tdResetCanvasRouteState === 'function') {
      try { tdResetCanvasRouteState(canvasEl); } catch (_) { /* best-effort */ }
    }
    // Fresh mount: the named-point placement ledger (tdPlaceNamedTripPoints)
    // is per-mount — a label that could not be placed last time (offline, an
    // unknown name) gets its own attempt on the next mount instead of staying
    // unplaced for the life of the page.
    if (typeof globalThis._tdResetPlaceAttempts === 'function') {
      try { globalThis._tdResetPlaceAttempts(); } catch (_) { /* best-effort */ }
    }

    // Fresh-entry guarantee (user request): a "new trip" must always
    // mount with the compact roadmap — every section collapsed, no
    // leftover values from a previous trip. The ONLY pre-populated entry
    // is the Dashboard "Resume Draft" flow, which sets
    // window.__tdResumePending before flipping to 'designing'. Any other
    // mount (a mode change, or the direct re-mount fallback when the
    // mode is already 'designing') resets leftover state first so a
    // previous trip can never re-expand the roadmap.
    var resumePending = false;
    var inspirationPending = false;
    var editActivePending = false;
    // Saved Routes → "Plan Trip" hands the selected ROUTE over as an explicit
    // mount prop (user request): the panel closes itself, flips to
    // 'designing' and mounts the designer with `{ route }`. Applied at the
    // end of the mount (see below) once the form is wired — a prop, not a
    // window flag, so it can never leak into a later fresh mount.
    var routePending = (props && props.route) || null;
    if (typeof window !== 'undefined') {
      resumePending = !!window.__tdResumePending;
      window.__tdResumePending = false;
      // Pre-seeded draft (the "described trip → designer draft" seam): a host
      // writes a designer draft + sets this flag before flipping to
      // 'designing', and THIS mount hydrates it instead of mounting blank.
      // Writers: the Inspiration widget's "Create plan", and the journal
      // summary's "Plan similar trip" + the trip-detail view's "Start trip"
      // (both through window._sharedPanel.planTripFromRecord) — so the flag
      // means "hydrate the draft I just wrote", not "Inspiration". Consumed
      // here so a later fresh mount never inherits it (same pattern as
      // __tdResumePending).
      // The flag now carries the SEED ITSELF (or `true` from an older caller):
      // a prefill is deliberately never written to the shared trip key, so the
      // hydrator needs the payload, not a pointer to storage (see the
      // created-trip marker contract in draft.mjs). Not coerced to a boolean —
      // `!!seed` would drop exactly what the mount has to hand over.
      inspirationPending = window.__tdInspirationDraft || false;
      window.__tdInspirationDraft = false;
      // Active Trip → "← Trip Designer" edit flow: the AT view sets this
      // before flipping to 'designing'. Consumed here so a later NEW-trip
      // mount never restores an old draft (same pattern as resume).
      editActivePending = !!window.__tdEditActivePending;
      window.__tdEditActivePending = false;
    }
    // A RESUMED created draft is an existing trip, not a new one: the create
    // handler must keep its pack, its identity and its one-time autofill
    // already spent. Treat it like an edit for those guards (an Inspiration
    // prefill is a new-trip handoff and stays a create).
    var resumeExistingDraft = false;
    if (resumePending) {
      try {
        var _resumeExisting = (typeof tdReadCreatedDraft === 'function')
          ? tdReadCreatedDraft() : null;
        resumeExistingDraft = !!(_resumeExisting && _resumeExisting.created);
      } catch (_) { resumeExistingDraft = false; }
    }
    // Remember whether this mount is an edit of an existing trip so the
    // create handler can clear the packed checklist only for fresh creates.
    globalThis.tdEditModeActive = editActivePending || resumeExistingDraft;
    if (!resumePending) {
      try { tdStateStore.reset(); } catch (_) {}
    }

    // Hide the left sidebar rail while the trip designer is active.
    var shellRail = document.getElementById('shell-rail');
    if (shellRail) shellRail.style.display = 'none';

    if (typeof window !== 'undefined') {
        window.__tdIsMounted = false;
        if (window.__tdAutoSaveDraft === undefined) window.__tdAutoSaveDraft = false;
    }

  // Clear dashboard hero from #shell-header (P2.12 split — defined in
  // DashboardView.mjs and exposed on window). Best-effort wrap in case
  // the helper module isn't loaded yet in a partial bootstrap state.
  try { window.globalClearShellHeader(); } catch (_) { /* best-effort */ }

  // Locale for the designer's private globals (`__tripDesignerLocale`, read by
  // tdResolveBadgeText / tdI18nText / tdEnvDayLabel / the clock formatters) and
  // for the template-wide tdApplyI18n pass below. Hosts mount this view WITHOUT a
  // `locale` prop — every production call site passes either nothing or an
  // unrelated prop — so `props.locale || 'en'` pinned every designer string to
  // English and made the Spanish branches unreachable. The persisted locale
  // (localStorage.td_locale, written by the language switcher) is the real
  // source; an explicit prop still wins for hosts that want to force one.
  const locale = props.locale || tdGetLocale();
  // Store locale for tdResolveBadgeText + tdDurationLabel lookups.
  if (typeof window !== 'undefined') {
    window.__tripDesignerLocale = locale;
  }

  // Apply i18n first so the final innerHTML is locale-correct. The shared Trip
  // Map Preview card and the shared journey band (PrepSteps.mjs) are swapped in
  // here — NOT at module-eval time — because both are include-loaded globals
  // that ESM hoisting can define after this module's import graph evaluates
  // (see tdResolveCanvasMapCard / tdResolvePrepSteps in state.mjs). Resolved
  // before i18n so their own data-i18n hooks are localized in the same pass.
  let localized = tdApplyI18n(tdResolvePrepSteps(tdResolveCanvasMapCard(TRIPDESIGNER_TEMPLATE)), locale);
  // Plugin-truthful first paint: the static templates hardcode the
  // 5-field baseline (readiness badge + summary counter). Swap in the live
  // active-required total so a mount with Adventure Team / Activities off
  // never renders a wrong "/5" (tdRefreshCompletion re-syncs thereafter).
  var reqTotal = tdGetActiveRequiredFields().length;
  if (reqTotal !== 5) {
    localized = localized
      // Replace the COUNT TEXT, not the attribute: building an attribute from
      // quoted fragments is exactly what the attr-escaping gate flags, and the
      // count is a number this file computed. Matches both the aria-label and
      // the title because they carry the same sentence.
      .replace(/0 of \d+ required fields complete/g,
        '0 of ' + String(Number(reqTotal) || 0) + ' required fields complete')
      .replace('>0<span class="td-ready-total">/5</span>', '>0<span class="td-ready-total">/' + reqTotal + '</span>')
      .replace('>0<span class="hr-total td-ready-total">/5</span>', '>0<span class="hr-total td-ready-total">/' + reqTotal + '</span>')
      .replace('>0<span class="hr-total">/5</span>', '>0<span class="hr-total">/' + reqTotal + '</span>')
      .replace('>0<span class="td-hero-ring-total">/5</span>', '>0<span class="td-hero-ring-total">/' + reqTotal + '</span>')
      .replace('0/5 required', '0/' + reqTotal + ' required');
  }
  // Entry paint guard (see the [data-td-booting] rule in
  // TripDesignerView.html): suppress the section max-height transition for
  // the first paint + the deferred init below, so the collapsed roadmap is
  // what gets PAINTED instead of animated into. Cleared at the end of the
  // deferred block.
  if (typeof canvasEl.setAttribute === 'function') canvasEl.setAttribute('data-td-booting', '');
  canvasEl.innerHTML = localized;

  // COMPACT CONDITIONS CARD (user request 2026-11-10): the designer states the
  // trip-wide weather and offers nothing to browse — no location chips, no day
  // tabs. The class is added HERE, not in the shared template: Active Trip and
  // the Briefing mount the same markup, keep both switchers, and must not
  // inherit this. `.td-env-compact` hides the two rows (TripDesignerView.html)
  // and the freshness line then names the place itself, because the chip that
  // used to state it is not on screen.
  (function () {
    var envCard = canvasEl.querySelector('#td-canvas-env');
    if (envCard && envCard.classList) envCard.classList.add('td-env-compact');
  })();

  // Navigation transition (user request): entering the Trip Designer slides
  // in from the right moving left, like every view transition.
  try {
    if (typeof window.globalAnimateCanvasEnter === 'function') {
      window.globalAnimateCanvasEnter();
    }
  } catch (_) { /* best-effort */ }

  // Sidebar collapse toggle (shared pattern with Active Trip view).
  (function () {
    var grid = canvasEl.querySelector('.td-canvas-grid');
    var collapseBtn = canvasEl.querySelector('#td-side-collapse-btn');
    var expandTab = canvasEl.querySelector('#td-side-expand-tab');
    if (!grid || !collapseBtn || !expandTab) return;
    var STORAGE_KEY = 'td_designer_side_collapsed';
    // The mount only moves STATE. It deliberately writes NO label: the visible
    // one and the accessible name resolve from the dict hooks on the markup
    // (designer.side.collapse / designer.side.expand), and this pass used to
    // overwrite `title` with a hard-coded English string on every state change,
    // clobbering the translation the i18n walker had just applied. `aria-expanded`
    // is the state channel — the collapse button keeps one stable name
    // ("Collapse sidebar") whether the rail is up or down, and the expand tab is
    // the control that appears once it is down.
    var applyState = function (collapsed) {
      grid.classList.toggle('side-collapsed', collapsed);
      collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      // The expand tab's own aria-expanded stays the static "false" it ships
      // with: whenever it is VISIBLE the panel is down, so its value never
      // needs to move (and it is hidden in the other state).
      expandTab.hidden = !collapsed;
    };
    var stored = null;
    try { stored = localStorage.getItem(STORAGE_KEY); } catch (_) {}
    applyState(stored === 'true');
    collapseBtn.addEventListener('click', function () {
      var nowCollapsed = !grid.classList.contains('side-collapsed');
      applyState(nowCollapsed);
      try { localStorage.setItem(STORAGE_KEY, nowCollapsed ? 'true' : 'false'); } catch (_) {}
    });
    expandTab.addEventListener('click', function () {
      applyState(false);
      try { localStorage.setItem(STORAGE_KEY, 'false'); } catch (_) {}
    });
  })();

  // The inline canonical pickers (Trip Start Date/Time + Duration) are
  // The Start/End range picker is mounted lazily by tdWireRangePicker when
  // the 📐 pill is tapped — nothing to wire at mount time.

  if (typeof window.globalRenderScenarioBanners === 'function') {
    try {
      window.globalRenderScenarioBanners(canvasEl, '.designer-card', 'designing');
    } catch (_) { /* swallow — non-blocking */ }
  }

  // Read form state early so the start-date input can reflect a
  // pre-populated value (P2.10: Resume draft populates state before
  // mount fires).
  const state = tdGetState();

  // Prefill origin if userlocation is available and state.origin is empty
  if (state && !state.origin) {
    var userLoc = tdGetAvailableUserLocation();
    if (userLoc) {
      if (userLoc.lat != null && userLoc.lon != null) {
        // Set metadata BEFORE tdSetField so listeners see complete data.
        // Normalize raw full-precision coords to the canonical short form
        // (e.g. 38.9839, -3.9298) so downstream display sites never echo
        // 38.98396834577458,-3.929847980203057.
        state.originName = userLoc.name || userLoc.locationName;
        state.originObj = userLoc;
        // The pair is the POSITION; tdSetField stores the NAME (the name is set
        // above, and it is what every surface prints) and the numbers in
        // originLat/originLon. Passing a bare pair is still supported — it is
        // what a coordinate-only pick does — but it must not be the shape this
        // path stores when a home base has a name.
        tdSetField(canvasEl, 'origin', userLoc.lat.toFixed(4) + ',' + userLoc.lon.toFixed(4));
      } else if (userLoc.name) {
        state.originName = userLoc.name;
        state.originObj = userLoc;
        tdSetField(canvasEl, 'origin', userLoc.name);
      }
    } else {
      var gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      var hasGeo = typeof navigator !== 'undefined' && navigator.geolocation;
      if (hasGeo || (gpsApi && typeof gpsApi.getFix === 'function')) {
        // Fallback: request GPS position if no stored location
        var _onGeoOk = function (lat, lon) {
          var curState = tdGetState();
          // Only fill if origin is still empty (user may have typed something)
          if (!curState.origin) {
            curState.originName = 'My Location';
            curState.originObj = { lat: lat, lon: lon };
            tdSetField(canvasEl, 'origin', lat.toFixed(4) + ',' + lon.toFixed(4));
            try {
              var locObj = { lat: lat, lon: lon };
              if (typeof window !== 'undefined') window.userlocation = locObj;
              if (typeof localStorage !== 'undefined') {
                localStorage.setItem('userlocation', JSON.stringify(locObj));
              }
            } catch (_) {}
          }
        };
        var _onGeoErr = function () {
          try {
            var gpsState = tdGetState();
            if (gpsState && gpsState.origin) return;
            var denied = tdResolveBadgeText('dashboard.location.toast.errGeneral',
              'Couldn\'t get your location.');
            var manual = tdResolveBadgeText('designer.where.origin.empty', 'Set start point');
            if (manual) denied = denied + ' \u2014 ' + manual;
            if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
              window.globalShowToast(denied, 'warning');
            }
          } catch (_) { /* the note is best-effort; the field still works by hand */ }
        };
        if (gpsApi && typeof gpsApi.getFix === 'function') {
          gpsApi.getFix({ timeout: 5000 }).then(function (fix) { _onGeoOk(fix.lat, fix.lon); }).catch(_onGeoErr);
        } else {
          navigator.geolocation.getCurrentPosition(function (pos) {
            _onGeoOk(pos.coords.latitude, pos.coords.longitude);
          }, _onGeoErr, { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 });
        }
      }
    }
  }

  if (props && props.startDateOverride) {
    state.startSource = '';
    state.startDate = props.startDateOverride;
  }
  if (state && !state.startDate) {
    state.startDate = tdStartISOForSegment('now');
    // Stamp the seed: tdHasFormContent must be able to tell the mount's own
    // "now" from a start the user moved, or a reused state singleton makes a
    // NEW trip look like work to resume (banner collapsed, every section open).
    state.startSeedISO = state.startDate;
    // Highlight the NOW chip visually so the user sees the default selection.
    tdSetStartSegment(canvasEl, 'now');
    // Also highlight the default duration chip (Quick 2-3h).
    tdSetDuration(canvasEl, 0.1);
  }

  // A RESUMED trip keeps its SHAPE, not just its length (user report
  // 2026-12-06). The Dashboard's Resume seed populates the form before this
  // mount (see DashboardView) with the draft's `durationDays` — and an
  // overnight plan's length is the FRACTIONAL distance to the next sunrise, so
  // a shape-less seed graded the night as a day trip: the Conditions card ended
  // it at that evening's sunset ("Dec 7 08:00 → Dec 7 17:26") while the Active
  // Trip, which reads the draft, ended it at the next sunrise ("Dec 7 08:00 →
  // Dec 8 08:35") — for a plan the dialog itself called Overnight. Re-applying
  // the canonical restore here means ANY resume seed (current or future) gets
  // the shape right; it is the same helper the full draft restores use.
  if (resumePending && state && state.startDate) {
    try {
      var _resumeDraft = (typeof tdReadCreatedDraft === 'function') ? tdReadCreatedDraft() : null;
      if (_resumeDraft && typeof tdRestoreDuration === 'function') {
        state.durationDays = tdRestoreDuration(canvasEl, _resumeDraft, state.durationDays);
      }
    } catch (_) { /* an unreadable draft leaves the seed as it is */ }
  }

  // Always-LIVE forecast source — no manual picker. Set on state + refresh UI.
  if (state && !state.forecastSource) {
    state.forecastSource = 'live';
    tdSetWeatherService('live');
  }

  // Plugin-driven section visibility (What hidden when the activities
  // plugin is off, Who when adventureTeam is off) — delegated to the
  // shared re-sync helper so mount and live plugin toggles stay in step.
  // refresh:false — mount runs its own authoritative completion refresh
  // later, after the fresh-trip activity clear below.
  tdSyncPluginSections(canvasEl, state, { refresh: false });
  // The What section always starts FRESH on a new trip (user request): NO
  // activity is pre-selected — neither a previous session's/draft's choice
  // (stale state singleton) nor a forced 'walk' default. The user picks
  // consciously (activity pills, preset chips, Surprise Me, AI) all AFTER
  // mount, so this clear is safe; the preset-first flow then highlights
  // What as a missing required field (A1) until one is chosen. The custom-
  // activity DEFINITION (name + intensity) is a persisted user preference
  // (user request): it survives Reset and new trips — the user can only
  // edit it via the ✏️ Custom pack panel. Restore it so the Custom opt
  // shows the saved name/intensity; only the *selection* starts blank.
  if (state) {
    state.activity = '';
    state.intensity = '';
    var savedCustom = tdLoadCustomActivity();
    state.customActivityName = (savedCustom && savedCustom.name) || '';
    state.customIntensity = (savedCustom && savedCustom.intensity) || '';
  }
  tdRenderCustomActivityOpt(canvasEl);
  // Inspiration "Create plan" prefill (user request): the Inspiration
  // widget wrote a draft + set window.__tdInspirationDraft. Hydrate the
  // full draft — INCLUDING activity/distance/trip name — unlike Resume,
  // which keeps the What section fresh by design. Runs after the
  // What-fresh clear so the restored activity survives the mount.
  if (inspirationPending) {
    try {
      // A NEW trip opens on its START POINT only (see tdStartPointOnlyPrefill
      // in draft.mjs): the hand-off seed may carry the planned trip's
      // destination, waypoints and route, and those belong to that trip. Only
      // the in-memory payload is sanitized — the stored draft is untouched, so
      // a deployed/active trip keeps its route.
      tdHydrateInspirationDraft(canvasEl,
        (typeof globalThis.tdStartPointOnlyPrefill === 'function')
          ? globalThis.tdStartPointOnlyPrefill(inspirationPending)
          : inspirationPending);
    } catch (_) {}
  }
  // Active Trip → "← Trip Designer" edit flow: restore the full deployed
  // draft — INCLUDING the What selection — and swap the deploy CTA to an
  // update action. Runs after the What-fresh clear so the restored
  // activity survives the mount (same pattern as the inspiration prefill).
  if (editActivePending) {
    try { tdHydrateEditDraft(canvasEl); } catch (_) {}
  }
  // No activity-opt aria sync needed here: activity is always blank after
  // the clear, so every option starts aria-checked="false" in the template
  // and the radio state is driven by tdWireWhat clicks / preset applies.
  // (Crew seeding for the hidden Who section happens inside
  // tdSyncPluginSections above.)

  // Subscribe to state changes for auto-refresh. Unsubscribe on unmount.
  var _unsub = tdStateStore.onChange(function () {
    tdScheduleInspectorRefresh(canvasEl);
    tdRefreshCompletion(canvasEl, tdGetState());
    // The When chips are derived read-only from state, so EVERY state
    // mutation (click, slider, preset, draft restore, Reset — current or
    // future write paths) re-syncs them here: each group always keeps
    // exactly one selected chip and can never drift to zero selection.
    tdSyncWhenChips(canvasEl);
    // Offline-map cache readiness (offline-map §12.5): waypoint / route /
    // distance changes alter the needed bbox — reset the dismiss latch and
    // re-check so a NEW trip context can surface the banner again.
    if (typeof tdCacheReadinessReset === 'function') {
      try { tdCacheReadinessReset(); } catch (_) { /* best-effort */ }
    }
    if (typeof tdRefreshCacheReadiness === 'function') {
      try { tdRefreshCacheReadiness(canvasEl); } catch (_) { /* best-effort */ }
    }
    // Stop cap: removing a stop must put the Add-stop button back in service.
    if (typeof tdRefreshAddStopCap === 'function') {
      try { tdRefreshAddStopCap(canvasEl); } catch (_) { /* best-effort */ }
    }
  });
  canvasEl._tdStateUnsub = _unsub;

  // Plugin re-sync while mounted: the required-field count shown by the
  // completion ring / summary counter depends on plugin state, so toggling
  // Adventure Team / Activities (or a per-activity flag) elsewhere in the
  // app must refresh the designer immediately — not on the next form
  // interaction. Two seams: the app calls globalApplyPlugins() after every
  // plugin toggle (same-tab), and other tabs fire a storage event.
  // The wrap intentionally re-syncs on ANY plugin toggle while mounted:
  // it can't see which plugin changed (the storage listener scopes to
  // plugin_*/activity_*), and the refresh is cheap — don't narrow it.
  var _pluginStorageListener = function (e) {
    var k = (e && e.key) || '';
    if (k.indexOf('plugin_') === 0 || k.indexOf('activity_') === 0) {
      tdSyncPluginSections(canvasEl, tdGetState());
    }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', _pluginStorageListener);
  }
  canvasEl._tdPluginStorageListener = _pluginStorageListener;

  // A LANGUAGE FLIP HAS TO RE-BAKE THE COPY THIS VIEW COMPUTES IN JS (user
  // report 2026-11-29: a Spanish designer still read "Darkness left",
  // "Waning Gibbous", "Bright moonlight — carry a headlamp." and
  // "Day 1 · Sun Nov 29", while every [data-i18n] node beside them had already
  // been translated). The shell walker only reaches `[data-i18n]` nodes; the
  // sun/lunar cards, the day chips and their aria-labels are rendered from
  // `tdResolveBadgeText`/`tdI18nText`, which read `__tripDesignerLocale` — the
  // value mount() pinned at the OLD locale. The shell publishes
  // `td:locale-changed` for exactly this, so re-render through the same
  // pipeline that built them (it is also what refreshes them on a new
  // forecast). Bound once for the page, not once per mount.
  if (!_tdLocaleListenerBound && typeof window !== 'undefined'
      && typeof window.addEventListener === 'function') {
    _tdLocaleListenerBound = true;
    window.addEventListener('td:locale-changed', function (evt) {
      var next = (evt && evt.detail && evt.detail.locale) || tdGetLocale();
      if (!next) return;
      window.__tripDesignerLocale = next;
      // Only a mounted designer has a card to repaint; the briefing clone is
      // refreshed by its own host when it renders.
      if (typeof document === 'undefined' || !document.getElementById('td-canvas-env')) return;
      try {
        if (typeof tdRefreshEnvironmentPreview === 'function') tdRefreshEnvironmentPreview(null);
      } catch (_) { /* a card that cannot repaint keeps its last language */ }
    });
  }
  if (typeof window !== 'undefined' && typeof window.globalApplyPlugins === 'function') {
    var _tdOrigApplyPlugins = window.globalApplyPlugins;
    var _tdWrappedApplyPlugins = function () {
      var r = _tdOrigApplyPlugins.apply(window, arguments);
      try { tdSyncPluginSections(canvasEl, tdGetState()); } catch (_) {}
      return r;
    };
    window.globalApplyPlugins = _tdWrappedApplyPlugins;
    canvasEl._tdApplyPluginsWrap = { original: _tdOrigApplyPlugins, wrapped: _tdWrappedApplyPlugins };
  }

  // Wire all interactive controls.
  tdWireHeader(canvasEl);

  tdWireWhere(canvasEl);
  // Offline & freshness card: its Re-check action + the events that change its
  // answer (new forecast, reconnect). The card re-renders on every state change
  // through tdRefreshCacheReadiness above, which delegates to it.
  if (typeof tdWireOfflineReadiness === 'function') {
    try { tdWireOfflineReadiness(canvasEl); } catch (_) { /* best-effort */ }
  }
  // …and re-apply its persisted disclosure state: the card is rebuilt with the
  // canvas on every step switch, so the collapsed flag has to survive a mount
  // (same contract as tdRestorePresetsBannerState below).
  if (typeof tdRestoreOfflineCardState === 'function') {
    try { tdRestoreOfflineCardState(canvasEl); } catch (_) { /* best-effort */ }
  }
  // Paint current measured offline/freshness state on mount so the card and
  // sticky cache hint stay unified from first render.
  if (typeof tdRenderOfflineReadiness === 'function') {
    try { tdRenderOfflineReadiness(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  tdWireWhat(canvasEl);
  tdWireWho(canvasEl);
  tdRenumberSections(canvasEl);
  tdWireWhen(canvasEl);
  tdWireDetails(canvasEl);
  // Wire section header clicks (chevron ▾ toggles collapse/expand).
  tdWireSectionHeaders(canvasEl);
  // Wire Trip Summary row clicks (tap to expand form sections).
  tdWireSummaryRowClicks(canvasEl);


      // shows the compact roadmap (all sections collapsed) or the expanded
      // form for an in-progress draft. The mount auto-seeds defaults
      // (activity blank, crew 'solo', 'now' startDate, auto-generated
      // tripName 'Outing', home-location origin coords) that must NOT count
      // as user work — only explicit choices expand the roadmap.
      // A FINISHED trip's plan is not a draft to resume (see
      // tdDiscardFinishedTripDraft): that blob describes a trip which now lives
      // in Trip History, and adopting it reopened the designer with every
      // section expanded and the previous trip's collapsed Quick Presets banner
      // restored — a NEW trip looked exactly like the one that had just ended
      // (user report). The explicit resume / edit / prefill entries win: each
      // names the trip it means, so only a plain "open the designer" mount is
      // reset here. Asked ONCE, before the roadmap rule below consumes it.
      var finishedDraftDiscarded = false;
      if (!resumePending && !editActivePending && !inspirationPending
          && typeof tdDiscardFinishedTripDraft === 'function') {
        try { finishedDraftDiscarded = tdDiscardFinishedTripDraft(); }
        catch (_) { finishedDraftDiscarded = false; }
      }
      // The roadmap opens expanded only for WORK TO RESUME — and that is the
      // DRAFT's answer, not the state singleton's. The store outlives a trip:
      // the last trip's start, length and crew are still in it when the next
      // mount runs, so `tdHasFormContent(tdGetState())` said "resume" for a
      // trip nobody had started yet. Every section then opened and the previous
      // trip's collapsed presets banner came back (user report, twice: "when
      // creating new trips the presets banner is collapsed and the what, where
      // etc section are expanded. it should be the other way around"). Only an
      // EXPLICIT restore entry (resume / edit / prefill) or a stored draft with
      // real work may expand the roadmap; a new trip opens on the compact one —
      // banner expanded and saying "Not set", Where/What/Who/When collapsed.
      // …and neither may a STORED DRAFT (auto-restore is disabled, pinned in the
      // progressive-disclosure group), nor the leftover SINGLETON on its own: a
      // trip the user has not started yet must not inherit the last one's open
      // form. Only an EXPLICIT restore entry — Resume, the Active Trip edit
      // hand-off, the Inspiration prefill — opens the form, and each of those
      // names the trip it means. `explicitRestore` is read BEFORE the draft is
      // hydrated, so it cannot depend on content that is not in state yet.
      var explicitRestore = !!(resumePending || editActivePending || inspirationPending);
      var resumeWork = !finishedDraftDiscarded && explicitRestore;
      tdSetStartingPoint(canvasEl, resumeWork,
        resumeWork ? { expand: TD_FORM_SECTION_IDS.slice() } : undefined);
      // A new trip carries NO starting-point pick (user decision 2026-11-10,
      // revised): the Custom tile is a CHOICE the reader can make, not a
      // selection the mount makes for them — an auto-pressed "Custom" chip read
      // as a preset they had already chosen. The header states "— Not set"
      // until a real pick lands; the roadmap stays closed either way.
      if (!resumeWork) {
        try { if (typeof tdShowPickedPreset === 'function') tdShowPickedPreset(canvasEl, null); } catch (_) { /* presentation only */ }
      }

  // Mark as mounted synchronously — the DOM is wired and ready.
  if (typeof window !== 'undefined') {
    window.__tdIsMounted = true;
    window.__tdAutoSaveDraft = true;
  }

  // Vertical roadmap spine: stretch the rail to the step-number badge
  // centers, and keep it glued to them as sections expand/collapse or
  // plugins hide/show (a ResizeObserver on the forms host catches every
  // layout change — no manual hook points to maintain).
  tdLayoutSpine(canvasEl);
  // Cap the inspector sidebar to the canvas's real height (JS-measured —
  // see tdSyncSidebarHeight; vh is banned under the shell's zoom trap).
  var tdSideScroller = tdSyncSidebarHeight(canvasEl);
  // Scroll cushion: a viewport-sized bottom pad keeps collapsing sections
  // from clamping the canvas scroll (see tdSyncScrollCushion).
  tdSyncScrollCushion(canvasEl);
  if (typeof ResizeObserver === 'function' && !canvasEl._tdSpineObserver) {
    try {
      var spineFormsHost = canvasEl.querySelector('.td-canvas-forms');
      if (spineFormsHost) {
        // Deferred one frame per burst, never inline: all three calls WRITE
        // sizes into the very elements being observed (the rail's height, the
        // sidebar cap, the form's bottom cushion), so running them inside the
        // delivery re-arms the observer while its own loop is still draining —
        // which is exactly what the browser reports as "ResizeObserver loop
        // completed with undelivered notifications". A frame later the write
        // and the measurement are two separate passes and the loop empties.
        var observer = new ResizeObserver(function () {
          if (canvasEl._tdSpineRaf) return;
          var run = function () {
            canvasEl._tdSpineRaf = 0;
            if (canvasEl._tdSpineObserver !== observer) return;  // torn down
            if (canvasEl.isConnected === false) return;
            tdLayoutSpine(canvasEl);
            tdSyncSidebarHeight(canvasEl);
            tdSyncScrollCushion(canvasEl);
          };
          try {
            canvasEl._tdSpineRaf = (typeof requestAnimationFrame === 'function')
              ? requestAnimationFrame(run) : setTimeout(run, 16);
          } catch (_) { canvasEl._tdSpineRaf = 0; }
        });
        canvasEl._tdSpineObserver = observer;
        observer.observe(spineFormsHost);
        // Watch the canvas scroller too — shell chrome (topbar/header/
        // footer) changing resizes it, which must re-cap the sidebar +
        // re-cushion the form.
        if (tdSideScroller && typeof tdSideScroller.nodeType === 'number' && tdSideScroller.nodeType === 1) {
          observer.observe(tdSideScroller);
        }
      }
    } catch (_) { /* best-effort — a failed observer just leaves the rail
                     at its CSS default (height 0 = hidden) */ }
  }

  // Defer heavy init (localStorage reads, draft restoration, preset loading)
  // so the page renders first without freezing.
  setTimeout(function () {
    // Always exactly one selected chip per When group, derived read-only
    // from state (NOW for a fresh plan; the matching preset or CUSTOM for
    // a restored draft — tdSetStartSegment would clobber a restored
    // startDate, so the chips are synced without mutating state here).
    if (state) {
      tdSyncWhenChips(canvasEl);
      tdRefreshWhenSummary(canvasEl);
    }

    // A DRAFT IS A TRIP ONLY WHEN THE USER PRESSED CREATE TRIP (user rule
    // 2026-11: "if the user didn't press the create trip CTA, that trip is
    // considered a discarded trip. we cannot resume a trip that hasn't been
    // confirmed as created trip").
    //
    // This mount used to HYDRATE the un-created "scratch" blob back into the
    // form — origin, stops, route, distance, crew — so a form the reader had
    // merely typed into came back as a trip on the next visit. There is no
    // resume door for it now: an explicit resume / edit / prefill still owns
    // its own (created-gated) path, and everything else is discarded here, on
    // the same terms as leaving the designer.
    if (!resumeWork && !routePending && state) {
      try {
        // The seam is a global (draft.mjs publishes it on globalThis), so it is
        // resolved from ANY host — the `window.`-only guard skipped it in a
        // context whose global is not the window object.
        var _discardScratch = (typeof tdDiscardUncreatedDraft === 'function')
          ? tdDiscardUncreatedDraft
          : ((typeof window !== 'undefined' && typeof window.tdDiscardUncreatedDraft === 'function')
            ? window.tdDiscardUncreatedDraft : null);
        if (_discardScratch) _discardScratch();
      } catch (_) { /* best-effort discard */ }
    }

    // Recreate extra destination pills from a restored draft.
    if (state && state.destinations && state.destinations.length > 0) {
      var savedDests = state.destinations.slice();
      state.destinations = [];
      for (var di = 0; di < savedDests.length; di++) {
        tdAddExtraDestination(canvasEl);
      }
      // Restore the original values (tdAddExtraDestination pushes empty strings).
      state.destinations = savedDests;
      tdRenderLocationPills(canvasEl, state);
    }

    // Recompute completion state + reflect it in the strip + CREATE button.
    tdRefreshCompletion(canvasEl, state);

    // Populate suggested AI trip chips in the presets banner.
    tdRenderSuggestedPresets(canvasEl);

    // Wire the presets banner collapse/expand toggle.
    var presetToggle = canvasEl.querySelector('#td-presets-toggle');
    if (presetToggle) {
      presetToggle.addEventListener('click', function (e) {
        if (e && e.target && e.target.closest && e.target.closest('#td-presets-config')) return;
        tdTogglePresetsBanner(canvasEl);
      });
      presetToggle.addEventListener('keydown', function (e) {
        if (e && e.target && e.target.closest && e.target.closest('#td-presets-config')) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tdTogglePresetsBanner(canvasEl); }
      });
    }
    var presetConfigBtn = canvasEl.querySelector('#td-presets-config');
    if (presetConfigBtn && !presetConfigBtn.__tdWired) {
      presetConfigBtn.__tdWired = true;
      presetConfigBtn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (typeof tdOpenIdeas === 'function') tdOpenIdeas(canvasEl);
      });
      presetConfigBtn.addEventListener('keydown', function (e) {
        if (e && (e.key === 'Enter' || e.key === ' ')) {
          if (e.stopPropagation) e.stopPropagation();
        }
      });
    }
    // User request: info popover on quick preset chips. Hover/focus any chip
    // carrying [data-preset-info] → show a floating card with destination,
    // km, duration, activity, crew + the trip name it will generate.
    tdWirePresetPopovers(canvasEl);
    // Whole-component toggle (collapsed only): when the banner is collapsed,
    // tapping ANYWHERE on the card — padding and gaps included — re-expands
    // it. Exclusions: the header row (owns its own clicks) and ANY button — a
    // preset-chip click already collapses the banner synchronously in the pick
    // flow, and the bubbled event must not re-expand it.
    var presetBanner = canvasEl.querySelector('#td-presets-banner');
    if (presetBanner) {
      presetBanner.addEventListener('click', function (e) {
        if (!presetBanner.classList.contains('collapsed')) return;
        if (e.target && e.target.closest && e.target.closest('button, #td-presets-toggle')) return;
        tdTogglePresetsBanner(canvasEl);
      });
    }
    // Tapping any dimmed part of the designer (everything except the Quick
    // Presets row) clears the unset dim at once. The listeners do not block
    // the click, so controls still work after the dim lifts.
    function _clearRestDim(e) {
      if (typeof tdDismissPresetDim !== 'function') return;
      var tgt = e && e.target;
      if (tgt && typeof tgt.closest === 'function' && tgt.closest('#td-presets-banner')) return;
      tdDismissPresetDim(canvasEl);
    }
    var wireDimClear = function (el) {
      if (!el || el.__tdRestDimWired) return;
      el.__tdRestDimWired = true;
      el.addEventListener('pointerdown', _clearRestDim);
      el.addEventListener('click', _clearRestDim);
      el.addEventListener('focusin', _clearRestDim);
    };
    wireDimClear(canvasEl);
    wireDimClear(canvasEl.querySelector('#tripdesigner-view'));
    wireDimClear(canvasEl.querySelector('.td-canvas-forms'));
    wireDimClear(canvasEl.querySelector('.td-canvas-side'));
    wireDimClear(canvasEl.querySelector('.canvas-head'));
    wireDimClear(canvasEl.querySelector('#td-sticky-deploy'));
    var presetRow = canvasEl.querySelector('#td-presets');
    if (presetRow && !presetRow.__tdDimWired) {
      presetRow.__tdDimWired = true;
      var clearPresetDim = function () {
        if (typeof tdDismissPresetDim === 'function') tdDismissPresetDim(canvasEl);
      };
      presetRow.addEventListener('pointerdown', clearPresetDim);
      presetRow.addEventListener('click', clearPresetDim);
      presetRow.addEventListener('focusin', clearPresetDim);
    }

    // The banner: a persisted collapsed preference is a RESTORE, so only a
    // mount with work behind it may read it. "Work" here is the explicit
    // restore OR a CREATED trip draft — an un-created blob is discarded scratch
    // (see the discard above), so it is not work and must not suppress the
    // banner's entry pulse. It is NOT a reason to OPEN the sections (that stays `resumeWork`,
    // pinned in the progressive-disclosure group). A new trip has neither and
    // expands the gate, overwriting the preference so the previous trip's
    // collapsed banner cannot greet the next one (user report: "when creating
    // new trips the presets banner is collapsed and the what, where etc section
    // are expanded. it should be the other way around").
    var draftContent = false;
    try {
      // Created only: ask the ONE seam, never storage directly — an un-created
      // blob has just been discarded and must not count as work behind the
      // mount (that is what restored the previous trip's collapsed banner).
      var _readCreated = (typeof tdReadCreatedDraft === 'function')
        ? tdReadCreatedDraft
        : ((typeof window !== 'undefined' && typeof window.tdReadCreatedDraft === 'function')
          ? window.tdReadCreatedDraft : null);
      draftContent = _readCreated ? !!_readCreated() : false;
    } catch (_) {}
    if (resumeWork || draftContent) {
      tdRestorePresetsBannerState(canvasEl);
    } else {
      tdSetPresetsBanner(canvasEl, false);
      // Entry attention: on a fresh plan the Quick Presets banner IS the
      // starting-point gate — pulse it once the expand transition settles
      // so the user's eye lands on the choices. No scroll (fresh mounts at
      // the top; the Reset path keeps its scroll-to-top via the default).
      var flashDelay = (typeof window !== 'undefined' && typeof window.TD_PRESETS_ENTRY_FLASH_DELAY_MS === 'number')
        ? window.TD_PRESETS_ENTRY_FLASH_DELAY_MS
        : (typeof globalThis !== 'undefined' && typeof globalThis.TD_PRESETS_ENTRY_FLASH_DELAY_MS === 'number'
            ? globalThis.TD_PRESETS_ENTRY_FLASH_DELAY_MS
            : (typeof TD_PRESETS_ENTRY_FLASH_DELAY_MS !== 'undefined' ? TD_PRESETS_ENTRY_FLASH_DELAY_MS : 450));
      canvasEl._tdEntryFlashTimer = setTimeout(function () {
        canvasEl._tdEntryFlashTimer = null;
        tdFlashPresetsBanner(canvasEl, { scroll: false });
      }, flashDelay);
      // The '👇 Start here' overlay floats above the banner while the gate
      // is active; auto-dismiss it after a few seconds (Reset re-arms).
      tdArmGateHintDismiss(canvasEl);
    }

    // Last-preset auto-restore removed (user request): the designer always
    // starts blank. Clear the stale key from older sessions so it can't be
    // mistaken for live state.
    try { if (typeof localStorage !== 'undefined') { localStorage.removeItem('td_last_preset'); } } catch (_) {}

    // Preset-first: a fresh plan keeps the compact roadmap — every section
    // stays collapsed until the user picks a starting point (Custom expands
    // all; a preset/Surprise reveals only the still-missing required
    // sections). Drafts already expanded synchronously in tdSetStartingPoint
    // at mount, so nothing re-expands here.

    // Saved Routes → "Plan Trip": apply the handed-over route (props.route)
    // to THIS fresh trip (origin / stops / end point + the applied-route chip
    // + map card + completion ring), then refresh. Runs after the form is
    // wired so every field the apply touches exists (user report: the trip
    // opened with the route missing).
    if (routePending) {
      try {
        var applyRoute = (typeof globalThis !== 'undefined' && typeof globalThis.tdApplyRoute === 'function')
          ? globalThis.tdApplyRoute
          : (typeof window !== 'undefined' ? window.tdApplyRoute : null);
        if (typeof applyRoute === 'function') applyRoute(canvasEl, routePending);
      } catch (_) { /* best-effort — never break the mount */ }
    }

    // Refresh inspector (handles canvas-side map + env preview)
    tdScheduleInspectorRefresh(canvasEl);

    // Entry paint guard ends here: the roadmap has painted (and the gateway
    // state, if any, has been applied), so re-enable the section transition
    // for every user-driven expand/collapse from now on.
    if (typeof canvasEl.removeAttribute === 'function') canvasEl.removeAttribute('data-td-booting');
  }, 0);
};

globalThis.globalUnmountTripDesignerView = function globalUnmountTripDesignerView(canvasEl) {
  if (!canvasEl) return;
  // Stop the departure countdown ticker (browser-only interval).
  tdStopDepartureTicker();
  // Release the canonical location picker instance (rescues the shared map
  // modal) if the drawer is open when the view unmounts.
  if (_tdPickerApi && typeof _tdPickerApi.destroy === 'function') {
    try { _tdPickerApi.destroy(); } catch (_) {}
    globalThis._tdPickerApi = null;
  }
  // Release the canvas-scoped applied route (+ its offline-map controller): this
  // view is the menu of the node the shell REUSES, so a route left on it would
  // decorate whatever mounts next (see tdResetCanvasRouteState).
  if (typeof tdResetCanvasRouteState === 'function') {
    try { tdResetCanvasRouteState(canvasEl); } catch (_) { /* best-effort */ }
  }
  // Release the Offline & freshness card's window listeners (weather + network
  // events) so they can't fire against a torn-down view.
  if (typeof canvasEl._tdOfflineUnwire === 'function') {
    try { canvasEl._tdOfflineUnwire(); } catch (_) {}
    canvasEl._tdOfflineUnwire = null;
  }
  // Release the ✨ Triggers popover's document listeners (outside-click +
  // Escape) — they are document-level, so a torn-down canvas would otherwise
  // keep closing over its nodes.
  if (typeof tdUnwireTriggers === 'function') tdUnwireTriggers();
  // Unsubscribe state change listener.
  if (canvasEl._tdStateUnsub) {
    try { canvasEl._tdStateUnsub(); } catch (_) {}
    canvasEl._tdStateUnsub = null;
  }
  // Release the roadmap-spine ResizeObserver so it can't fire against a
  // torn-down view.
  if (canvasEl._tdSpineObserver) {
    try { canvasEl._tdSpineObserver.disconnect(); } catch (_) {}
    canvasEl._tdSpineObserver = null;
  }
  // Clear the pending entry-attention timer — a stray flash must never
  // fire against a torn-down view (or a different one).
  if (canvasEl._tdEntryFlashTimer) {
    try { clearTimeout(canvasEl._tdEntryFlashTimer); } catch (_) {}
    canvasEl._tdEntryFlashTimer = null;
  }
  // Clear the pending gate-hint auto-dismiss timer — a stray dismissal
  // must never fire against a torn-down view (or a different one).
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
    canvasEl._tdGateHintTimer = null;
  }
  // Release the gate hint's hover/focus pause listeners — they close over the
  // torn-down canvas's nodes (same reason the timer above is cleared).
  if (canvasEl._tdGateHintUnwire) {
    try { canvasEl._tdGateHintUnwire(); } catch (_) {}
    canvasEl._tdGateHintUnwire = null;
  }
  // Clear pending section-toggle settle timers — a stray scroll restore
  // must never fire against a torn-down view (or a different one).
  var toggleSections = canvasEl.querySelectorAll('.td-form-section');
  for (var ts = 0; ts < toggleSections.length; ts++) {
    if (toggleSections[ts] && toggleSections[ts]._tdToggleTimer) {
      try { clearTimeout(toggleSections[ts]._tdToggleTimer); } catch (_) {}
      toggleSections[ts]._tdToggleTimer = null;
    }
  }
  // Release the plugin re-sync hooks (storage listener + globalApplyPlugins
  // wrap) so they can't fire against a torn-down view.
  if (canvasEl._tdPluginStorageListener && typeof window !== 'undefined') {
    try { window.removeEventListener('storage', canvasEl._tdPluginStorageListener); } catch (_) {}
    canvasEl._tdPluginStorageListener = null;
  }
  if (canvasEl._tdApplyPluginsWrap && typeof window !== 'undefined') {
    try {
      if (window.globalApplyPlugins === canvasEl._tdApplyPluginsWrap.wrapped) {
        window.globalApplyPlugins = canvasEl._tdApplyPluginsWrap.original;
      }
    } catch (_) {}
    canvasEl._tdApplyPluginsWrap = null;
  }
  // Release the popover dismissal document listeners.
  tdUnwireRangePicker(canvasEl);
  canvasEl.innerHTML = '';
  // T.8/T.9: destroy Leaflet map instances before clearing DOM.
  try {
    var mapContainers = canvasEl.querySelectorAll(".td-insp-map");
    for (var mi = 0; mi < mapContainers.length; mi++) {
      if (mapContainers[mi]._leafletMap) {
        mapContainers[mi]._leafletMap.remove();
        mapContainers[mi]._leafletMap = null;
        mapContainers[mi]._leafletMarker = null;
      }
    }
    // Loaded-route host map (canvas-side real preview) lives on the host
    // element, not the .td-insp-map container — destroy it too.
    var routeHost = canvasEl.querySelector('#td-canvas-leaflet-host');
    if (routeHost && routeHost._tdLeafletMap) {
      routeHost._tdLeafletMap.remove();
      routeHost._tdLeafletMap = null;
      routeHost._tdLeafletPolyline = null;
      routeHost._tdLeafletMarkers = null;
    }
  } catch (_) {}
  // P3.2: Close the inspector when the view unmounts.
  tdInspectorClose();
  // Restore the left sidebar rail.
  var shellRail = document.getElementById('shell-rail');
  if (shellRail) shellRail.style.display = '';
  // Clear shared state via the store (resets _raw, drops stale Proxy).
  try { tdStateStore.reset(); } catch (_) { /* best-effort */ }
};

if (typeof window !== 'undefined') {
  window.__tdDesignerDraftKey = DESIGNER_DRAFT_KEY;
  // tdDraftKey() — one reader for the draft key (D32).
  // The designer pins the canonical value here; ActiveTripView adopts it.
  // Widget family resolves through this seam, never re-deriving the key.
  window.tdDraftKey = function tdDraftKey() {
    return DESIGNER_DRAFT_KEY;
  };
}

if (typeof window !== 'undefined') {
  window.tdFixPastStart = tdFixPastStart;
}

if (typeof window !== 'undefined') {
  window.tdFormatDuration = tdFormatDuration;
  window.tdFormatLocation = tdFormatLocation;
}

if (typeof window !== 'undefined') {
  // Expose the mount contract on window for the shell bootstrap + tests.
  window.globalMountTripDesignerView = globalMountTripDesignerView;
  window.globalUnmountTripDesignerView = globalUnmountTripDesignerView;
  window.globalApplyTripDesignerI18n = tdApplyI18n;
  window.__tripDesignerReady = true;

  // T.12 — Public API surface for the canvas-header Reset CTA. Other
  // callers (shell menus, settings, journal "start fresh" actions) can
  // invoke window.TripDesignerView.resetDraft(canvasEl) without going
  // through the 2-step confirm UX.
  if (typeof window.TripDesignerView !== 'object' || window.TripDesignerView === null) {
    window.TripDesignerView = {};
  }
  window.TripDesignerView.resetDraft = resetDraft;
  // T.12b — Custom activity definition (user preference): persists across
  // Reset/new trips; only editable via the ✏️ Custom pack panel.
  window.TripDesignerView.renderCustomActivityOpt = tdRenderCustomActivityOpt;
  window.TripDesignerView.applyCustomActivity = tdApplyCustomActivity;
  window.TripDesignerView.deleteCustomActivity = tdDeleteCustomActivity;

  // Environment Preview helpers (v2 Conditions card) — exposed on window
  // so the generated bundle can call them from classic script context.
  window.tdRefreshEnvironmentPreview = tdRefreshEnvironmentPreview;
  window.tdEnvRenderDayStrip = tdEnvRenderDayStrip;
  window.tdEnvRenderBestTimes = tdEnvRenderBestTimes;
  window.tdEnvRenderFreshness = tdEnvRenderFreshness;
  window.tdEnvRenderLocationSelector = tdEnvRenderLocationSelector;
  window.tdEnvRenderRisks = tdEnvRenderRisks;
  window.tdEnvRenderTripScore = tdEnvRenderTripScore;
  window.tdEnvScoreDraft = tdEnvScoreDraft;
  window.tdWireEnvRefresh = tdWireEnvRefresh;
  window.tdEnvComputeBestTimes = tdEnvComputeBestTimes;
  window.tdEnvGradeValue = tdEnvGradeValue;
  window.tdEnvDeriveRisks = tdEnvDeriveRisks;
  window.tdEnvPreviewDate = tdEnvPreviewDate;
  window.tdEnvSelectedLocKey = tdEnvSelectedLocKey;
  window.tdEnvSelectedLocLabel = tdEnvSelectedLocLabel;
  window.tdEnvLocPayload = tdEnvLocPayload;
  window.tdEnvLocOptions = tdEnvLocOptions;
  window.tdEnvHasForecastFor = tdEnvHasForecastFor;
  window.tdEnvLocCacheParams = tdEnvLocCacheParams;
  window.tdEnvLocForecastMissing = tdEnvLocForecastMissing;
  window.tdComputeSunTimes = tdComputeSunTimes;
  window.tdComputeMoonPhase = tdComputeMoonPhase;
  window.tdMoonPhaseGlyph = tdMoonPhaseGlyph;
  window.tdRemainingDaylightMinutes = tdRemainingDaylightMinutes;
  window.tdFormatRemainingDaylight = tdFormatRemainingDaylight;
  window.tdDarknessRemainingMinutes = tdDarknessRemainingMinutes;
  window.tdFormatDarknessRemaining = tdFormatDarknessRemaining;
  window.tdWeatherLive = tdWeatherLive;
  window.tdResolveDemoWeather = tdResolveDemoWeather;
  window.tdI18nText = tdI18nText;
  window.tdRefreshWhenSummary = tdRefreshWhenSummary;
  window.tdFixPastStart = tdFixPastStart;

  // Reusable Conditions Preview component (window bridge): the full
  // designer Conditions Preview card, mounted into any slot. Used by the
  // Briefing panel (replaces its compact Start Conditions card) and by the
  // designer itself. The card is a clone of ENVIRONMENT_PREVIEW_TEMPLATE
  // with surface-unique IDs so a briefing instance never collides with the
  // designer's #td-canvas-env card in the same document. Collapse state
  // persists under the briefing's canonical td_br_conditions_visible key.
  window.ConditionsPreview = {
    BR_CONDITIONS_KEY: 'td_br_conditions_visible',
    /** Read the trip draft the briefing panel uses (same localStorage key). */
    _readDraft: function () {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return null;
        // The canonical draft key (window.tdDraftKey) — never a hardcoded
        // literal, so a caller that repoints the key (and the widgets that
        // read it) cannot resolve a different trip than this card.
        var key = (typeof window.tdDraftKey === 'function')
          ? window.tdDraftKey()
          : 'td_shell_designer_draft';
        var raw = window.localStorage.getItem(key);
        if (!raw) return null;
        var d = JSON.parse(raw);
        return (d && typeof d === 'object') ? d : null;
      } catch (_) { return null; }
    },
    /** Map the briefing draft + stored coords onto the designer state shape
     *  the render pipeline consumes (origin/start/destination + coords). */
    _deriveState: function () {
      // Prefer the live designer state when the designer is mounted (same
      // trip — the briefing and designer share the draft), else derive from
      // the draft + stored coords so the card still renders standalone.
      // COMPLETENESS GATE (user report): the designer's draft auto-save is
      // disabled (tdSaveDraft is a no-op), so the live scratch state and the
      // saved trip draft diverge. A partial scratch state — origin picked
      // but startDate cleared by Reset, or a fresh trip where only the
      // origin was set — must never shadow the saved trip's data, or the
      // briefing claims "Waiting for a start date" while the trip HAS a
      // start date. Only the live state when it is COMPLETE (origin AND
      // startDate); otherwise fall through to the trip draft below.
      if (typeof window !== 'undefined' && typeof window.tdGetState === 'function') {
        try {
          var live = window.tdGetState();
          if (live && live.origin && live.startDate) return live;
        } catch (_) { /* fall through */ }
      }
      var d = this._readDraft() || {};
      // Route distance through its ONE owner (js/trip-distance.mjs): never a
      // hand-rolled alias chain here (audit D26 — the gate fails on a second
      // resolver). Missing distance answers 0 for the score only.
      var distKm = 0;
      try {
        var tdDist = (typeof window !== 'undefined' && window.TripDistance) || null;
        if (tdDist && typeof tdDist.km === 'function') {
          var km = tdDist.km(d, { fallback: 0 });
          if (typeof km === 'number' && isFinite(km)) distKm = km;
        }
      } catch (_) { /* distance is optional */ }
      var st = {
        origin: d.origin || null,
        originName: d.originName || d.origin || null,
        originLat: (typeof d.originLat === 'number') ? d.originLat : null,
        originLon: (typeof d.originLon === 'number') ? d.originLon : null,
        originObj: (d.originObj && typeof d.originObj.lat === 'number') ? d.originObj : null,
        destination: d.destination || null,
        destinationName: d.destinationName || d.destination || null,
        destinationLat: (typeof d.destinationLat === 'number') ? d.destinationLat : null,
        destinationLon: (typeof d.destinationLon === 'number') ? d.destinationLon : null,
        startDate: d.startDate || null,
        durationDays: (typeof d.durationDays === 'number') ? d.durationDays : null,
        // THE TRIP'S SHAPE, which is what the WINDOW is made of. An overnight
        // plan ends at the next day's sunrise; without this the derived state
        // looked like a day trip, and `tdTripEndDate` fell to its 1-day branch
        // (sunset − 30) — so this card read "Dec 12 06:41 → Dec 12 17:24" beside
        // the Active Trip's own "Dec 12 06:41 → Dec 13 08:37" for one trip
        // (user report 2026-12-12: "showing the wrong trip window"). The draft
        // stores the shape as `durationSource`; `tripType` is the spelling a
        // boot patch and a restored record carry.
        durationSource: d.durationSource || d.tripType || '',
        tripType: d.tripType || '',
        // The score inputs the draft owns (user report 2026-10-18: the
        // briefing/AT Conditions card scored differently from the Score
        // widget for one trip). Without these, tdEnvScoreDraft(state) graded
        // the trip as a default hike at the default effort with no route
        // pacing, while the widget graded the draft's real activity/distance.
        activity: d.activity || '',
        intensity: d.intensity || '',
        customActivityName: d.customActivityName || '',
        customIntensity: d.customIntensity || '',
        distance: distKm,
        // Destination labels drive tdEnvSelectedLocLabel for a
        // destination-<n> forecast selection (same as the live state).
        destinations: Array.isArray(d.destinations) ? d.destinations.slice() : [],
        // The plan's SHAPE is part of the trip this card describes. Without it
        // the briefing's Conditions card (which renders from this DERIVED state,
        // not the designer's live store) listed the route without its return leg
        // and named the far point "Destination" — the route list changed the
        // moment the trip started (user report 2026-11-17).
        forecastSource: d.forecastSource || 'live',
        envForecastLoc: d.envForecastLoc || null,
        roundTrip: !!d.roundTrip,
      };
      // Fall back to stored home coords when the draft has no origin coords.
      if ((st.originLat == null || st.originLon == null) && typeof window !== 'undefined' && window.localStorage) {
        try {
          var raw = window.localStorage.getItem('user_location_coords');
          var c = raw ? JSON.parse(raw) : null;
          if (c && typeof c.lat === 'number' && typeof c.lon === 'number' && !st.originLat && !st.originLon) {
            st.originLat = c.lat; st.originLon = c.lon;
          }
        } catch (_) {}
      }
      return st;
    },
    /** Mount (or re-render) the full Conditions Preview into slotEl. */
    mount: function (slotEl, opts) {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return null;
      opts = opts || {};
      var state = opts.state || this._deriveState();
      if (!state || !state.origin) return null;

      var card = null;
      try {
        if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
          var host = document.createElement('div');
          host.innerHTML = ENVIRONMENT_PREVIEW_TEMPLATE;
          card = host.firstElementChild;
        }
      } catch (_) { /* fall through */ }
      if (!card) return null;

      // Surface-unique IDs so a mounted card never collides with the
      // designer's #td-canvas-env (or another surface's card) in the same
      // document. Callers pass opts.uid to disambiguate surfaces; the
      // briefing default keeps existing behavior. (The Forecast Full panel
      // used to mount a card here as 'td-forecast-env' — removed per user
      // request: the deep-dive forecast no longer shows the Conditions card.)
      var uid = opts.uid || 'td-briefing-env';
      card.id = uid;
      var toggleHdr = card.querySelector('#td-env-head-toggle');
      if (toggleHdr) toggleHdr.setAttribute('aria-controls', 'td-env-content');

      var oldCard = slotEl.querySelector('.td-canvas-env-card, #td-canvas-env, [data-conditions-preview]');
      if (oldCard && oldCard.parentNode) oldCard.parentNode.replaceChild(card, oldCard);
      else slotEl.appendChild(card);

      // Standalone sun-path card (user request: the sunrise/sunset/daylight
      // card moved OUT of the Conditions card into its own inspector card).
      // Mount it as the Conditions card's sibling; the render pipeline
      // resolves it via the card's parent (the slot), so both surfaces keep
      // the sun times working. Re-mounts replace the old sun card instead
      // of stacking duplicates.
      var oldSun = slotEl.querySelector('.td-canvas-sun-card, #td-env-sun-card');
      var sunCard = null;
      try {
        if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
          var sunHost = document.createElement('div');
          sunHost.innerHTML = SUN_PREVIEW_TEMPLATE;
          sunCard = sunHost.firstElementChild;
        }
      } catch (_) { /* fall through — card renders without the sun block */ }
      if (sunCard) {
        if (oldSun && oldSun.parentNode) oldSun.parentNode.removeChild(oldSun);
        card.parentNode.insertBefore(sunCard, card.nextSibling);
      }

      // Lunar phase card: keep it beside the Conditions and Skyline cards
      // in the same reusable preview component. The plugin sync controls
      // whether it is visible; the card itself remains mounted so a live
      // plugin toggle can restore it without rebuilding the preview.
      var oldLunar = slotEl.querySelector('.td-canvas-lunar-card, #td-env-lunar-card');
      var lunarCard = null;
      try {
        if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
          var lunarHost = document.createElement('div');
          lunarHost.innerHTML = LUNAR_PREVIEW_TEMPLATE;
          lunarCard = lunarHost.firstElementChild;
        }
      } catch (_) { /* fall through — preview renders without lunar card */ }
      if (lunarCard) {
        if (oldLunar && oldLunar.parentNode) oldLunar.parentNode.removeChild(oldLunar);
        var cardAfterSun = sunCard || card;
        cardAfterSun.parentNode.insertBefore(lunarCard, cardAfterSun.nextSibling);
      }

      // Full render pipeline — the same card-parameterized seam the
      // designer uses; renders sun, weather, freshness, best times, risks.
      var canvasRoot = (typeof document !== 'undefined') ? (document.getElementById('shell-canvas') || document.getElementById('td-canvas') || null) : null;
      tdRefreshEnvironmentPreview(canvasRoot, state, card);
      tdWireEnvRefresh(card);
      // Re-apply i18n to the mounted card and its sibling sun/lunar cards so
      // static data-i18n labels follow the active locale on resume/remount.
      // Preserve dynamic data-bind+data-i18n nodes whose text was set by the
      // render pipeline (e.g. empty-state title/desc variants).
      try {
        if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
          var _i18nKeep = [];
          var _i18nBound = slotEl.querySelectorAll('[data-i18n][data-bind]');
          for (var _ib = 0; _ib < _i18nBound.length; _ib++) {
            _i18nKeep.push({ el: _i18nBound[_ib], text: _i18nBound[_ib].textContent });
          }
          window.globalReapplyI18n(slotEl);
          for (var _ir = 0; _ir < _i18nKeep.length; _ir++) {
            if (_i18nKeep[_ir].el) _i18nKeep[_ir].el.textContent = _i18nKeep[_ir].text;
          }
        }
      } catch (_) { /* best-effort */ }
      // ONE HEIGHT FOR THE SLOT (user report 2026-11): switching locations
      // rebuilt the card at whatever height that location's readings needed, so
      // the panel under the reader's cursor shrank and grew on every change.
      // The card keeps the TALLEST height it has shown in this slot and never
      // shrinks again; a location that needs more room still gets it, a shorter
      // one simply leaves whitespace instead of moving everything below it.
      lockEnvCardHeight(slotEl, card);

      // A restart can mount the briefing after ActiveTripView's eager bridge
      // request has already emitted its one-time update event. Re-enter the
      // existing location-refresh path on a cold mount so the preview does
      // not depend on that event having been observed by the card.
      if (state.forecastSource === 'live' &&
          typeof window !== 'undefined' &&
          (!window.__tdLastWeatherData ||
            (typeof window.tdEnvHasForecastFor === 'function' &&
              !window.tdEnvHasForecastFor(state, window.__tdLastWeatherData))) &&
          typeof window.tdRefreshForecastForLocation === 'function') {
        try { window.tdRefreshForecastForLocation(null, state); } catch (_) {}
      }

      // Persisted collapse state (briefing's canonical key): a previously
      // collapsed card stays collapsed across refreshes.
      var collapsed = false;
      try {
        collapsed = (typeof window !== 'undefined' && window.localStorage &&
          window.localStorage.getItem(this.BR_CONDITIONS_KEY) === '0');
      } catch (_) {}
      if (collapsed && card.classList && !card.classList.contains('collapsed')) tdToggleEnvCard(card);
      else if (!collapsed && card.classList && card.classList.contains('collapsed')) tdToggleEnvCard(card);
      return card;
    },
    /** Re-render an already-mounted card in place (user report: the briefing
     *  Conditions card stayed on "Waiting for a start date" after the user
     *  updated the start date — the mounted card never re-derived state).
     *  Re-derives from the current trip state and runs the SAME render
     *  pipeline as mount() — tdRefreshEnvironmentPreview updates the card's
     *  bindings in place (no element swap), so the collapse state and the
     *  day-strip selection (globalThis._tdEnvPreviewDay) survive. */
    refresh: function (slotEl) {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return null;
      var card = slotEl.querySelector('.td-canvas-env-card, #td-canvas-env, [data-conditions-preview]');
      if (!card) return null;
      var state = this._deriveState();
      if (!state || !state.origin) return null;
      var canvasRoot = (typeof document !== 'undefined') ? (document.getElementById('shell-canvas') || document.getElementById('td-canvas') || null) : null;
      tdRefreshEnvironmentPreview(canvasRoot, state, card);
      try {
        if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
          var _i18nKeepR = [];
          var _i18nBoundR = slotEl.querySelectorAll('[data-i18n][data-bind]');
          for (var _ibR = 0; _ibR < _i18nBoundR.length; _ibR++) {
            _i18nKeepR.push({ el: _i18nBoundR[_ibR], text: _i18nBoundR[_ibR].textContent });
          }
          window.globalReapplyI18n(slotEl);
          for (var _irR = 0; _irR < _i18nKeepR.length; _irR++) {
            if (_i18nKeepR[_irR].el) _i18nKeepR[_irR].el.textContent = _i18nKeepR[_irR].text;
          }
        }
      } catch (_) { /* best-effort */ }
      lockEnvCardHeight(slotEl, card);
      return card;
    },
  };

}

/**
 * Keep a mounted Conditions card at a STABLE height.
 *
 * The card is rebuilt on every location change and its height follows the
 * content: a location with one risk line renders shorter than one with three,
 * and the whole column below it jumped (user report 2026-11: "when changing
 * location the trip conditions' height reduced and increased, very annoying").
 *
 * The rule is GROW-ONLY and per slot: the floor is the tallest height this
 * slot has rendered, so a new location may ask for more room but can never
 * take it away — the card stops resizing downwards. Nothing is clipped: content
 * taller than the floor still expands the card, and the floor is re-measured
 * after the forecast arrives (`ResizeObserver`), not just on the first paint.
 * A COLLAPSED card owns no floor: it must be free to shrink to its summary row.
 */
var _envCardHeights = (typeof WeakMap === 'function') ? new WeakMap() : null;

function lockEnvCardHeight(slotEl, card) {
  if (!slotEl || !card) return;
  var floor = 0;
  try { floor = (_envCardHeights && _envCardHeights.get(slotEl)) || 0; } catch (_) { floor = 0; }
  var apply = function () {
    try {
      if (card.isConnected === false) return;              // this card was replaced
      if (card.classList && card.classList.contains('collapsed')) {
        // A collapsed card is one summary row by design; a floor here would
        // hold open a box with nothing in it.
        card.style.minHeight = '';
        return;
      }
      var h = (card.getBoundingClientRect && card.getBoundingClientRect().height) || 0;
      if (!(h > 0)) return;
      if (h > floor + 0.5) {
        floor = h;
        if (_envCardHeights) _envCardHeights.set(slotEl, floor);
      }
      if (floor > 0 && card.style.minHeight !== floor + 'px') card.style.minHeight = floor + 'px';
    } catch (_) { /* no layout to measure */ }
  };
  apply();
  // The observer WRITES minHeight on the card it observes, so it must never run
  // inside its own delivery: measuring the new height, raising the floor and
  // setting minHeight in one callback re-arms the same observer before the
  // loop drains ("ResizeObserver loop completed with undelivered
  // notifications"). Deferring to the next frame coalesces a burst of
  // notifications into one measure, after the layout the write itself caused.
  var pending = false;
  var scheduleApply = function () {
    if (pending) return;
    pending = true;
    var run = function () { pending = false; apply(); };
    try {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
      else setTimeout(run, 16);
    } catch (_) { pending = false; }
  };
  try {
    if (typeof ResizeObserver === 'function') {
      if (!card.__tdEnvHeightRO) {
        card.__tdEnvHeightRO = new ResizeObserver(function () { scheduleApply(); });
        card.__tdEnvHeightRO.observe(card);
      }
    } else if (typeof setTimeout === 'function') {
      // No observer: re-measure once after the forecast has had a tick to land.
      setTimeout(apply, 300);
    }
  } catch (_) { /* the first measurement stands */ }
}

// ── Shell-mode wiring (module load) ────────────────────────────────────────
// P2.10 PR-N: the Trip Designer mounts into #shell-canvas when the shell
// flips to 'designing' (mirrors ActiveTripView 'deployed'); leaving
// 'designing' clears the canvas/inspector and re-mounts DashboardView.
//
// This subscription MUST be registered at MODULE LOAD. A prior version
// registered it inside globalMountTripDesignerView — which only runs after
// the first direct mount — so the very first dashboard→designing transition
// after page load had NO subscriber: the mode flipped with no view mount,
// and the user had to click "Plan New Trip" a second time (which then hit
// DashboardView's direct-mount fallback).
//
// Load-order retry: this module is imported as a REAL ESM module, and ESM
// imports evaluate BEFORE the inlined shell body that registers
// window.globalShellMode (shellMode.mjs → TripDialed.register). The first
// attempt may therefore see an undefined global; the setTimeout(0) retry
// runs after the shell body completes and wires the subscriber on the SAME
// load. The direct-mount fallback in DashboardView.startNewTrip() stays as
// belt-and-braces for the stale-mode edge.
var _designerModeWired = false;
function _wireDesignerModeMount() {
  if (_designerModeWired || typeof window === 'undefined' ||
      !window.globalShellMode || typeof window.globalShellMode.onChange !== 'function') {
    return;
  }
  _designerModeWired = true;
  try {
    window.globalShellMode.onChange(function (mode) {
      if (mode === 'designing') {
        var canvasEl = (typeof document !== 'undefined') ? document.getElementById('shell-canvas') : null;
        // A designer may ALREADY be mounted: a caller that wants to carry a
        // route (js/route-actions.mjs planTripWithRoute) mounts it with the
        // `route` prop and only then flips the mode. Mounting again here put a
        // second designer into the same canvas (user report: "Plan Trip shows
        // the trip designer twice"). The mount that already happened is the
        // one that knows the route, so this transition has nothing left to do.
        var alreadyMounted = !!(canvasEl && typeof canvasEl.querySelector === 'function'
          && canvasEl.querySelector('#td-crew-members-list, #td-canvas-env'));
        if (canvasEl && !alreadyMounted) globalMountTripDesignerView(canvasEl);
        // …and a designer still on screen must not greet a NEW trip with the
        // previous trip's presentation. Nothing remounts in this transition, so
        // the collapsed banner and the sections a preset left open would stay
        // exactly as they were (user report: "still happening … it is the other
        // way around"). A new trip has no draft, so the gate is restored and
        // every roadmap section closes again.
        if (canvasEl && alreadyMounted) {
          try {
            var hasStateWork = (typeof tdHasFormContent === 'function') && tdHasFormContent(tdGetState());
            if (!hasStateWork) {
              tdSetStartingPoint(canvasEl, false);
              tdSetPresetsBanner(canvasEl, false);
              // A new trip carries no pick (see the fresh mount above): the
              // header states "— Not set" rather than pre-pressing Custom.
              try { if (typeof tdShowPickedPreset === 'function') tdShowPickedPreset(canvasEl, null); } catch (_) { /* presentation only */ }
            }
          } catch (_) { /* best-effort presentation reset */ }
        }
        return;
      }
      // Leaving the designer RESTORES the rail this view hid at mount
      // (`shellRail.style.display = 'none'`, above). That hide is INLINE, so no
      // class change can undo it: the only restore lived in
      // globalUnmountTripDesignerView, which nothing in production calls — the
      // designer's exit is this subscriber. So Back to Dashboard returned to a
      // 56px rail column holding a `display:none` rail: the sidebar was gone for
      // the rest of the session (user report: "when I press PLAN NEW TRIP the
      // sidebar disappears"). Restore on EVERY non-designing transition:
      // dashboard (Back) and deployed (Create Trip) both leave the designer.
      var railEl = (typeof document !== 'undefined') ? document.getElementById('shell-rail') : null;
      if (railEl && railEl.style) railEl.style.display = '';
      // …and give the topbar's navigation slot back. The designer parked its
      // ← Home there (wiring.mjs#tdWireHeader); leaving it behind would leave
      // a dead way out on the dashboard. Only cleared while the slot is still
      // OURS — the Active Trip's own crumbs are not this view's to remove.
      try {
        var crumbSlot = (typeof document !== 'undefined') ? document.getElementById('topbar-crumbs') : null;
        if (crumbSlot && crumbSlot.getAttribute &&
            crumbSlot.getAttribute('data-crumb-owner') === 'trip-designer') {
          while (crumbSlot.firstChild) crumbSlot.removeChild(crumbSlot.firstChild);
          crumbSlot.removeAttribute('data-crumb-owner');
          crumbSlot.hidden = true;
        }
      } catch (_) { /* presentation only */ }
      // Fresh-entry guarantee (user request): leaving the designer
      // resets the in-memory form state so the next visit starts
      // blank — the previous trip's values must not reappear like a
      // restored draft. Deliberate Resume (DashboardView populates
      // the singleton before mount) is unaffected. Draft auto-save
      // is disabled, so nothing is lost by this reset. Runs on EVERY
      // non-designing transition, including 'deployed' (Create Trip).
      try { tdStateStore.reset(); } catch (_) { /* best-effort */ }
      // Leaving DISCARDS an un-created trip (user rule: no CREATE TRIP, no
      // trip). This used to persist the form as scratch so it could be resumed
      // — that is exactly the door the rule closes. A created/deployed draft is
      // never touched here (tdDiscardUncreatedDraft refuses it).
      try {
        var _discardLeave = (typeof tdDiscardUncreatedDraft === 'function')
          ? tdDiscardUncreatedDraft
          : ((typeof window !== 'undefined' && typeof window.tdDiscardUncreatedDraft === 'function')
            ? window.tdDiscardUncreatedDraft : null);
        if (_discardLeave) _discardLeave();
      } catch (_) { /* best-effort */ }
      // 'deployed' is OWNED by ActiveTripView — the designer must never
      // touch the canvas on that transition. This subscriber is registered
      // via the setTimeout(0) retry below (the ESM import evaluates before
      // the module body inlines shellMode.mjs), so it can fire AFTER the
      // AT subscriber has mounted the Active Trip canvas; clearing the
      // canvas here would wipe it and leave a blank workspace on Create
      // Trip (user report). Only 'dashboard' (dismissing the designer)
      // is ours to act on the canvas.
      if (mode !== 'dashboard') return;
      tdInspectorClose();
      var canvasClear = (typeof document !== 'undefined') ? document.getElementById('shell-canvas') : null;
      if (canvasClear) canvasClear.innerHTML = '';
      // P2.10: re-mount DashboardView when transitioning back to
      // dashboard mode. DashboardView only fires via the registry
      // at boot; without this explicit re-mount the canvas stays
      // blank after the Trip Designer is dismissed.
      if (canvasClear && typeof window !== 'undefined' &&
          typeof window.globalMountDashboardView === 'function') {
        try { window.globalMountDashboardView(canvasClear); } catch (_) {}
      }
    });
  } catch (_) { /* best-effort */ }
}

_wireDesignerModeMount();
if (typeof setTimeout === 'function') setTimeout(_wireDesignerModeMount, 0);
