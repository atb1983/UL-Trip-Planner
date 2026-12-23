/* wiring.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

/* The trip's route record for the deployed handoff — a trip ALWAYS has a route
 * (user requirement 2026-09: "the trip always has a route, even if it's just 1
 * waypoint (start)"). Resolution order:
 *   1. a loaded library route — `routeId` IS the association, and minting a
 *      record for it would SHADOW the library entry in resolveActiveRoute
 *      (its inline branch is read before the saved-route branch), so there is
 *      deliberately no record in that case;
 *   2. the trip's current inline route when it carries real routed geometry
 *      (the Calculate result: ORS routeFeature + a literal GPX) — kept
 *      verbatim, because a straight chain can never replace a routed track;
 *   3. otherwise a record BUILT from the manual chain through the shared
 *      RouteUiHelpers.buildTripRoute seam (start → stops → destination plus
 *      the activity type), so a pure manual trip is not a special case
 *      downstream. Built fresh on every save, so an edited chain is never
 *      described by a stale waypoint list — the trip's route is UPDATED, not
 *      recreated.
 */
function _tdTripRouteForSave(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.routeId) return null;
  var current = (state.route && typeof state.route === 'object') ? state.route : null;
  if (current && (current.routeFeature || current.gpx)) return current;
  var built = null;
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers
        && typeof window.RouteUiHelpers.buildTripRoute === 'function') {
      built = window.RouteUiHelpers.buildTripRoute(state, { calculated: current });
    }
  } catch (_) { built = null; }
  return built || current || null;
}

/* tdPatchDeployedDraft — the ONE seam for a NON-deploy edit to the deployed
 * trip draft blob.
 *
 * Why a seam at all: `createHandler` above is the deploy path, and it builds the
 * whole draft from the live state. But an in-place edit — the Conditions
 * card's 🛡️ Recommended start/return pills, `tdFixPastStart`'s "Start now" — is
 * NOT a deploy, and every one of them used to stop at the designer's own state
 * store. The deployed blob therefore kept the OLD window while the form, the
 * hero and the confirm dialog all showed the new one, and the Active Trip
 * (which reads the blob) went on acting as if the trip still started then
 * (user report: apply the recommended start, get a success toast, and the
 * active trip is unchanged). Writing the blob is not enough on its own:
 * `localStorage` fires `storage` in OTHER tabs only, so a same-tab write is
 * invisible to the Trip Dialer, the Trip Prep card and the Active Trip canvas
 * without the `at:draft_saved` announcement.
 *
 * Contract:
 *   - NO draft → NO write. An undeployed trip has no Active Trip to correct,
 *     and minting a stub blob would make every draft reader (Trip Dialer,
 *     companion card) believe a trip exists. The live state store stays the
 *     truth and the next deploy writes it in full.
 *   - `fields` are copied over the parsed draft as-is; the CALLER owns the
 *     field meanings (see the timing contract at `tdApplyStartISO`, which is
 *     the only writer of the trip's start window).
 *   - The write is announced so every same-tab reader rehydrates; a failed
 *     write returns false and announces nothing.
 *   - Never throws: a storage failure must not break the edit that triggered
 *     it, and the designer surfaces have already moved by this point.
 */
globalThis.tdPatchDeployedDraft = function tdPatchDeployedDraft(fields, announceDetail) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    if (!fields || typeof fields !== 'object') return false;
    // D32: the draft key is read ONLY through the tdDraftKey seam.
    var draftKey = (typeof window.tdDraftKey === 'function')
      ? window.tdDraftKey()
      : (window.AT_DRAFT_KEY || 'td_shell_designer_draft');
    if (!draftKey) return false;
    var raw = window.localStorage.getItem(draftKey);
    if (!raw) return false; // not deployed — nothing to correct
    var draft;
    try { draft = JSON.parse(raw); } catch (_) { return false; }
    if (!draft || typeof draft !== 'object') return false;
    // The blob BEFORE the patch: this seam is the only writer of the trip's
    // start window outside a deploy, and the start is part of the trip's meal
    // identity (see the carry below).
    var prevDraft = {};
    for (var pk in draft) {
      if (Object.prototype.hasOwnProperty.call(draft, pk)) prevDraft[pk] = draft[pk];
    }
    var keys = Object.keys(fields);
    for (var i = 0; i < keys.length; i++) {
      if (fields[keys[i]] === undefined) continue;
      draft[keys[i]] = fields[keys[i]];
    }
    // A START-TIME EDIT IS AN IDENTITY CHANGE (user report 2026-12-03: "if we
    // change the time of start (we edit a trip) the meals disappear!"). Meal
    // picks are filed under the trip's place + start, so moving the window —
    // the 🛡️ Recommended start pill, "Start now" — renamed the trip and left
    // the picks under the old name. The store owns both names and the move, so
    // it is asked once here rather than by every surface guessing.
    try {
      if (window.MealLibrary && typeof window.MealLibrary.carryTripIdentity === 'function') {
        window.MealLibrary.carryTripIdentity(prevDraft, draft);
      }
    } catch (_) { /* the picks stay where they were */ }
    window.localStorage.setItem(draftKey, JSON.stringify(draft));
    tdPublishGateDraft(draft);
    if (typeof window.tdAnnounceDraftSaved === 'function') {
      window.tdAnnounceDraftSaved(announceDetail || { source: 'designer-draft-patch' });
    }
    return true;
  } catch (_) { return false; }
};

/**
 * PUT THE TRIP'S ROUTE AND TIMELINE IN THE TRIP GATE.
 *
 * The designer is the owner of both: the route is its waypoint chain and the
 * timeline is its itinerary schedule. Every other surface (the map, an export,
 * an archived trip) reads them from the trip's own record instead of importing
 * the designer's state — that is the difference between "the trip has a route"
 * and "the page that happens to be open has one" (AGENTS.md §8, trip gate).
 *
 * Bounded and best-effort: no gate module, no draft, or a shape with nothing in
 * it leaves the section unstated, and a reader falls back to its own derivation.
 */
function tdPublishGateDraft(draft) {
  try {
    var G = (typeof window !== 'undefined') ? window.TripGate : null;
    if (!G || typeof G.writeGateSection !== 'function' || !draft || typeof draft !== 'object') return;
    // ── route: waypoints (with coordinates where the draft has them) ──
    var chain = null;
    if (Array.isArray(draft.waypoints) && draft.waypoints.length) chain = draft.waypoints;
    else if (Array.isArray(draft.stops) && draft.stops.length) chain = draft.stops;
    else if (Array.isArray(draft.waypointNames) && draft.waypointNames.length) chain = draft.waypointNames;
    var names = Array.isArray(draft.waypointNames) ? draft.waypointNames : [];
    var routePoints = [];
    if (chain) {
      for (var i = 0; i < chain.length; i++) {
        var p = chain[i];
        if (p && typeof p === 'object') {
          routePoints.push({ name: p.name || p.label || names[i] || '', lat: p.lat, lng: p.lng });
        } else if (p) {
          routePoints.push({ name: String(p), lat: null, lng: null });
        }
      }
    }
    var startName = String(draft.origin || (names.length ? names[0] : '') || '');
    var endName = String(draft.destination || '');
    var route = null;
    if (routePoints.length || startName || endName) {
      route = {
        start: startName ? { name: startName } : null,
        end: endName ? { name: endName } : null,
        waypoints: routePoints,
        distanceKm: (draft.distanceKm != null) ? draft.distanceKm : draft.distance,
        shape: draft.roundTrip ? 'loop' : 'point-to-point',
      };
    }
    if (route) G.writeGateSection('route', route);
    // ── timeline: the itinerary schedule, grouped by day ──
    var sched = draft.itinerarySchedule;
    if (sched && typeof sched === 'object') {
      var days = [];
      if (Array.isArray(sched.days)) {
        days = sched.days;
      } else {
        // The schedule's own entries carry a date; one day per date, in order.
        var byDate = {};
        var order = [];
        var lists = [sched.stops, sched.overnightCamps];
        for (var li = 0; li < lists.length; li++) {
          var list = Array.isArray(lists[li]) ? lists[li] : [];
          for (var si = 0; si < list.length; si++) {
            var entry = list[si];
            if (!entry || typeof entry !== 'object') continue;
            var date = String(entry.date || entry.day || '');
            if (!date) continue;
            if (!byDate[date]) { byDate[date] = []; order.push(date); }
            byDate[date].push({
              title: entry.name || entry.label || entry.title || '',
              at: entry.time || entry.at || '',
              kind: lists[li] === sched.overnightCamps ? 'camp' : 'stop',
            });
          }
        }
        for (var oi = 0; oi < order.length; oi++) {
          days.push({ date: order[oi], items: byDate[order[oi]] });
        }
      }
      if (days.length) G.writeGateSection('timeline', { days: days });
    }
  } catch (_) { /* the gate is best-effort — never block a draft write */ }
}

globalThis.tdPublishGateDraft = tdPublishGateDraft;

// ── The topbar's navigation slot ─────────────────────────────────────────
// The way out belongs in the chrome, not on a second row under it (user
// request: the Active Trip and the Trip Designer park it in the same place).
// The shell owns the slot (#topbar-crumbs — src/shell/chrome/Topbar.html) and
// this view owns the CONTENT: the head is MOVED, never re-created, so the
// click handler wired below travels with it.
//
// The WHOLE head goes — the way out, then the surface name and the journey
// band to its right, exactly the shape the Active Trip's head takes (user
// request 2026-12-14). The band describes the trip, and it used to sit on a
// second row under the chrome: one navigation row is the rule for both
// surfaces. The band's own lookup (`.canvas-head-lead [data-prep-steps]`) is
// ancestor-scoped, not position-scoped, so it keeps resolving from there.
var TD_CRUMB_OWNER = 'trip-designer';

function tdCrumbsSlot() {
  try {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
    return document.getElementById('topbar-crumbs');
  } catch (_) { return null; }
}

function tdHoistCrumbs(head) {
  const slot = tdCrumbsSlot();
  if (!slot || !head || !slot.appendChild) return;
  try {
    // One owner at a time: the slot names the surface that filled it, so a
    // surface that mounted first keeps its control until it leaves.
    if (slot.getAttribute('data-crumb-owner') !== TD_CRUMB_OWNER) {
      while (slot.firstChild) slot.removeChild(slot.firstChild);
      slot.setAttribute('data-crumb-owner', TD_CRUMB_OWNER);
    }
    slot.appendChild(head);
    slot.hidden = false;
    // The label is a [data-i18n] span translated while it sat in the canvas;
    // the shell's walk ran at boot, so re-walk for this new position.
    if (typeof window !== 'undefined' && typeof window.globalReapplyI18n === 'function') {
      window.globalReapplyI18n();
    }
  } catch (_) { /* presentation only — never block the designer's mount */ }
}

globalThis.tdWireHeader = function tdWireHeader(canvasEl) {
  // Back to Dashboard — close inspector + flip mode.
  const backBtn = canvasEl.querySelector('#td-btn-back');
  if (backBtn && typeof backBtn.addEventListener === 'function') {
    backBtn.addEventListener('click', function () {
      tdInspectorClose();
      if (typeof window !== 'undefined' && window.globalShellMode &&
          typeof window.globalShellMode.set === 'function') {
        try { window.globalShellMode.set('dashboard'); } catch (_) {}
      }
    });
  }
  // …and park the head (that button + the title + the journey band) in the
  // topbar, AFTER the wiring, so the handler travels with it.
  try { tdHoistCrumbs(canvasEl.querySelector('.canvas-head')); } catch (_) { /* presentation only */ }
  // Reset — rendered in the sticky deploy bar head (the previous hosts —
  // the ⋯ more-menu #td-more-clear slot and the canvas-header — are gone;
  // the pinned Create Trip bar is the canonical Reset entry point).
  // 2-step confirm via handleResetClick: first click arms the amber
  // confirm mode, second click within the window wipes form + draft.
  var resetBtn = canvasEl.querySelector('#td-btn-reset');
  if (resetBtn && typeof resetBtn.addEventListener === 'function') {
    resetBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (typeof handleResetClick === 'function') handleResetClick(canvasEl, resetBtn);
    });
  }
  // CREATE TRIP — P3.2: stores a trip draft + shows success toast.
  var _tdCreateBusy = false;
  var _tdSetCreateBusy = function (busy) {
    var selectors = ['#td-btn-deploy-sticky', '#td-btn-create'];
    for (var i = 0; i < selectors.length; i++) {
      var btn = null;
      try { btn = canvasEl.querySelector(selectors[i]); } catch (_) { btn = null; }
      if (!btn) continue;
      try {
        if (busy) {
          if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-busy', 'true');
        } else if (typeof btn.removeAttribute === 'function') {
          btn.removeAttribute('aria-busy');
        } else if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-busy', 'false');
        }
      } catch (_) { /* best-effort — the busy flag still blocks repeats */ }
    }
  };
  var createHandler = async function () {
    const state = tdGetState();
    if (!tdAllRequiredComplete(state) || _tdCreateBusy) return; // disabled guard
    _tdCreateBusy = true;
    _tdSetCreateBusy(true);
    // A trip created NOW starts from the conditions it will actually meet (user
    // request 2026-11: "if the user creates trips we should refresh the forecast
    // automatically, then cache it"). The card's Stale chip and the per-place
    // "No forecast cached" badge are statements about the payload's AGE, and the
    // user should never launch a trip and then discover them: this fires the
    // trip-wide refresh (the same seam the Stale chip calls), which force-fetches
    // the shown place, fetches every route cell that is missing or stale, and
    // re-derives the envelope the score and hazards read. `cachedRpc` writes each
    // answer to AppCache, so the offline pass below starts from a complete set.
    // Fire-and-forget on purpose: the trip must not wait on the network to exist,
    // and a failed refresh is reported by the card that owns that verdict.
    try {
      if (typeof window !== 'undefined'
          && typeof window.tdEnvRefreshTripForecast === 'function'
          && typeof window.tdForecastRefreshAvailable === 'function'
          && window.tdForecastRefreshAvailable(state)) {
        var _tdForecastRefreshP = window.tdEnvRefreshTripForecast(null, state);
        if (_tdForecastRefreshP && typeof _tdForecastRefreshP.catch === 'function') {
          _tdForecastRefreshP.catch(function () { /* the card owns the failure report */ });
        }
      }
    } catch (_) { /* a forecast refresh never blocks the trip */ }
    // Offline-safety: fulfill the sticky "after you tap CREATE TRIP" promise.
    // If the hint says caching is pending (or forecasts/map still need caching),
    // start caching in the background and create the trip now. Progress is
    // reported via the shared bottom-right pill, so the deploy CTA stays
    // "CREATE TRIP".
    try {
      var w = (typeof window !== 'undefined') ? window : null;
      var offlineOn = w && typeof w.isOfflineSupportAllowed === 'function' && w.isOfflineSupportAllowed();
      if (offlineOn && typeof window.tdCacheEverything === 'function') {
        var pendingHint = '';
        try {
          if (typeof window.tdGetPendingOfflineCacheHint === 'function') {
            pendingHint = String(window.tdGetPendingOfflineCacheHint(state, canvasEl) || '');
          }
        } catch (_) { pendingHint = ''; }
        // The card's own verdict decides, through its ONE helper: a cache that
        // no longer covers the trip is "Needs re-cache" even when every row
        // still reads Saved, and checking only the row states (forecast
        // 'saved' + map 'off') missed exactly that case — CREATE TRIP left a
        // stale trip uncached (user report 2026-11-17: press CREATE TRIP on a
        // card that says Needs re-cache and nothing is re-cached).
        var needsCache = false;
        try {
          needsCache = (typeof window.tdCreateNeedsCaching === 'function')
            ? !!window.tdCreateNeedsCaching(state, canvasEl)
            : false;
        } catch (_) { needsCache = false; }
        if (!needsCache && typeof window.tdOfflineCacheSummary === 'function') {
          var sum = window.tdOfflineCacheSummary(state, canvasEl) || {};
          needsCache = !!((sum.forecast && sum.forecast !== 'off' && sum.forecast !== 'saved')
            || (sum.map && sum.map !== 'off' && sum.map !== 'ready' && sum.map !== 'empty'));
        }
        // An update caches too: it changed the forecast window / map area the
        // cached copies describe, and the sticky note under the CTA promises
        // exactly this. Edit mode used to skip the pass silently, so the bar
        // said nothing and did nothing.
        var shouldCache = !!(pendingHint || needsCache);
        if (shouldCache) {
          var cacheStartLabel = (typeof tdResolveBadgeText === 'function')
            ? tdResolveBadgeText('designer.offline.cachingBeforeCreate', 'Caching for offline…')
            : 'Caching for offline…';
          try {
            if (window.DiscoveryPanel && typeof window.DiscoveryPanel.showBackgroundProgress === 'function') {
              window.DiscoveryPanel.showBackgroundProgress(cacheStartLabel);
            }
          } catch (_) { /* progress pill optional */ }
          try {
            var cacheP = window.tdCacheEverything(canvasEl, {
              manageButton: false,
              silentToast: true,
              // CREATE TRIP stores the weather the trip will actually meet, not
              // whatever happened to still be inside its TTL. The map download
              // already starts here; the forecasts are the other half of the
              // same promise ("forecast refreshes, then it & the map cache").
              forceRefresh: true,
              onProgress: function (info) {
                try {
                  if (!info || !window.DiscoveryPanel || typeof window.DiscoveryPanel.showBackgroundProgress !== 'function') return;
                  if (info.phase === 'map') {
                    var mapLabel = (typeof tdResolveBadgeText === 'function')
                      ? tdResolveBadgeText('designer.offline.cacheMapProgress', 'Caching map…')
                      : 'Caching map…';
                    window.DiscoveryPanel.showBackgroundProgress(mapLabel, { percent: 100 });
                    return;
                  }
                  if (info.phase === 'forecast' && typeof info.total === 'number' && info.total > 0) {
                    var tpl = (typeof tdResolveBadgeText === 'function')
                      ? tdResolveBadgeText('designer.offline.cacheProgress', 'Caching {done}/{total}…')
                      : 'Caching {done}/{total}…';
                    var label = String(tpl).replace('{done}', String(info.done || 0)).replace('{total}', String(info.total));
                    var pct = Math.round(((info.done || 0) / info.total) * 100);
                    window.DiscoveryPanel.showBackgroundProgress(label, { percent: pct });
                  }
                } catch (_) { /* progress is best-effort */ }
              }
            });
            if (cacheP && typeof cacheP.then === 'function') {
              cacheP.then(function (result) {
                var ok = (result && typeof result === 'object' && 'stored' in result) ? Number(result.stored) : Number(result);
                var failed = (result && typeof result === 'object' && result.failed) ? Number(result.failed) : 0;
                var mapStarted = !!(result && typeof result === 'object' && result.mapStarted);
                var mapDeferredMetered = !!(result && typeof result === 'object' && result.mapDeferredMetered);
                var success = (ok > 0 || mapStarted) && failed === 0;
                var partial = ((ok > 0 || mapStarted) && failed > 0) || mapDeferredMetered;
                try {
                  if (window.DiscoveryPanel && typeof window.DiscoveryPanel.showBackgroundProgress === 'function') {
                    if (success || partial || ok > 0 || mapStarted || mapDeferredMetered) {
                      var doneTitle = mapDeferredMetered && !mapStarted && ok === 0
                        ? ((typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText('designer.offline.cacheBgNeedsWifiTitle', 'Map download needs Wi-Fi') : 'Map download needs Wi-Fi')
                        : ((typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText('designer.offline.cacheBgDoneTitle', 'Offline data ready') : 'Offline data ready');
                      var doneSub = '';
                      if (mapDeferredMetered) {
                        doneSub = (typeof tdResolveBadgeText === 'function')
                          ? tdResolveBadgeText('designer.offline.meteredDeferred', 'Map download skipped on cellular data — download it from the Offline & freshness card when on Wi-Fi.')
                          : 'Map download skipped on cellular data — download it from the Offline & freshness card when on Wi-Fi.';
                        if (ok > 0) {
                          var savedMsg = (typeof tdResolveBadgeText === 'function')
                            ? tdResolveBadgeText('designer.offline.cacheAllDone', 'Saved {n} location(s) for offline use').replace('{n}', String(ok))
                            : ('Saved ' + String(ok) + ' location(s) for offline use');
                          doneSub = savedMsg + ' ' + doneSub;
                        }
                      } else if (failed > 0) {
                        doneSub = (typeof tdResolveBadgeText === 'function')
                          ? tdResolveBadgeText('designer.offline.cacheBgPartial', 'Some items could not be cached. You can retry from the Offline & freshness card.')
                          : 'Some items could not be cached. You can retry from the Offline & freshness card.';
                      } else if (mapStarted) {
                        doneSub = (typeof tdResolveBadgeText === 'function')
                          ? tdResolveBadgeText('designer.offline.cacheBgMapContinuing', 'Forecasts saved. Map download may continue in the background.')
                          : 'Forecasts saved. Map download may continue in the background.';
                      } else if (ok > 0) {
                        doneSub = (typeof tdResolveBadgeText === 'function')
                          ? tdResolveBadgeText('designer.offline.cacheAllDone', 'Saved {n} location(s) for offline use').replace('{n}', String(ok))
                          : ('Saved ' + String(ok) + ' location(s) for offline use');
                      } else {
                        doneSub = (typeof tdResolveBadgeText === 'function')
                          ? tdResolveBadgeText('designer.offline.cacheBgFailed', 'Offline caching did not finish. You can try caching again from the Offline & freshness card.')
                          : 'Offline caching did not finish. You can try caching again from the Offline & freshness card.';
                      }
                      var state = (failed === 0 && !mapDeferredMetered && (ok > 0 || mapStarted)) ? 'success' : ((ok > 0 || mapStarted || mapDeferredMetered) ? 'success' : 'error');
                      if (mapDeferredMetered && !mapStarted) state = 'error';
                      window.DiscoveryPanel.showBackgroundProgress(doneTitle, { state: state, sub: doneSub });
                      window.DiscoveryPanel.hideBackgroundProgress(mapDeferredMetered ? 7000 : 5000);
                    } else {
                      var failTitle = (typeof tdResolveBadgeText === 'function')
                        ? tdResolveBadgeText('designer.offline.cacheBgFailedTitle', 'Offline caching incomplete')
                        : 'Offline caching incomplete';
                      var failSub = (typeof tdResolveBadgeText === 'function')
                        ? tdResolveBadgeText('designer.offline.cacheBgFailed', 'Offline caching did not finish. You can try caching again from the Offline & freshness card.')
                        : 'Offline caching did not finish. You can try caching again from the Offline & freshness card.';
                      window.DiscoveryPanel.showBackgroundProgress(failTitle, { state: 'error', sub: failSub });
                      window.DiscoveryPanel.hideBackgroundProgress(7000);
                    }
                  } else if (window.DiscoveryPanel && typeof window.DiscoveryPanel.hideBackgroundProgress === 'function') {
                    window.DiscoveryPanel.hideBackgroundProgress(1600);
                  }
                } catch (_) {}
                try {
                  if (typeof window.globalShowToast === 'function') {
                    if (mapDeferredMetered) {
                      var deferredMsg = (typeof tdResolveBadgeText === 'function')
                        ? tdResolveBadgeText('designer.offline.meteredDeferred', 'Map download skipped on cellular data — download it from the Offline & freshness card when on Wi-Fi.')
                        : 'Map download skipped on cellular data — download it from the Offline & freshness card when on Wi-Fi.';
                      if (ok > 0) deferredMsg = ((typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText('designer.offline.cacheAllDone', 'Saved {n} location(s) for offline use').replace('{n}', String(ok)) : ('Saved ' + String(ok) + ' location(s) for offline use')) + ' ' + deferredMsg;
                      window.globalShowToast(deferredMsg, 'info');
                    } else {
                      var doneMsg = (ok > 0 || mapStarted)
                        ? ((ok > 0)
                          ? ((typeof tdResolveBadgeText === 'function')
                            ? tdResolveBadgeText('designer.offline.cacheAllDone', 'Saved {n} location(s) for offline use').replace('{n}', String(ok))
                            : ('Saved ' + String(ok) + ' location(s) for offline use'))
                          : ((typeof tdResolveBadgeText === 'function')
                            ? tdResolveBadgeText('designer.offline.cacheMapStarted', 'Map caching started in the background.')
                            : 'Map caching started in the background.'))
                        : ((typeof tdResolveBadgeText === 'function')
                          ? tdResolveBadgeText('designer.offline.cacheBgFailed', 'Offline caching did not finish. You can try caching again from the Offline & freshness card.')
                          : 'Offline caching did not finish. You can try caching again from the Offline & freshness card.');
                      window.globalShowToast(doneMsg, (ok > 0 || mapStarted) ? (failed > 0 ? 'warning' : 'success') : 'warning');
                    }
                  }
                } catch (_) {}
              }).catch(function () {
                try {
                  if (window.DiscoveryPanel && typeof window.DiscoveryPanel.showBackgroundProgress === 'function') {
                    var errTitle = (typeof tdResolveBadgeText === 'function')
                      ? tdResolveBadgeText('designer.offline.cacheBgFailedTitle', 'Offline caching incomplete')
                      : 'Offline caching incomplete';
                    var errSub = (typeof tdResolveBadgeText === 'function')
                      ? tdResolveBadgeText('designer.offline.cacheBgFailed', 'Offline caching did not finish. You can try caching again from the Offline & freshness card.')
                      : 'Offline caching did not finish. You can try caching again from the Offline & freshness card.';
                    window.DiscoveryPanel.showBackgroundProgress(errTitle, { state: 'error', sub: errSub });
                    window.DiscoveryPanel.hideBackgroundProgress(7000);
                  } else if (window.DiscoveryPanel && typeof window.DiscoveryPanel.hideBackgroundProgress === 'function') {
                    window.DiscoveryPanel.hideBackgroundProgress(1600);
                  }
                } catch (_) {}
              });
            }
          } catch (_) { /* best-effort: creation proceeds even if cache start fails */ }
        }
      }
    } catch (_) { /* best-effort */ }
    // Past-start guard (user request): a trip can never be created OR
    // updated with a start date/time before now. The quick-segment chips
    // already clamp to now+5min (tdStartISOForSegment) and the range
    // picker clamps on confirm (tdApplyInlineRange), but the edit-restore
    // of a stale deployed draft (tdHydrateEditDraft) can carry a past
    // startDate — this save-time guard is the single choke point so every
    // input path hits the same rule. Blocking (not clamping) is
    // deliberate: silently shifting the start time would hide the stale
    // trip the deprecated banner warned about.
    var startMs = Date.parse(state.startDate || '');
    if (isNaN(startMs) || startMs < Date.now()) {
      if (typeof window !== 'undefined' && window.globalShowToast &&
          typeof window.globalShowToast === 'function') {
        try {
          window.globalShowToast(tdResolveBadgeText('designer.when.pastStart',
            '\u23F0 Pick a start date and time in the future — a trip can\'t start in the past.'), 'warning');
        } catch (_) {}
      }
      _tdCreateBusy = false;
      _tdSetCreateBusy(false);
      return;
    }
    // Fresh-trip reset (user request): a NEW trip starts with nothing the
    // previous one owned — no packed checklist, no stepped plan amounts, no
    // eaten/drunk log, no camp-routine ticks, none of the Active Trip's own
    // keys. An EDIT of an existing trip preserves all of it: the pack the user
    // made is their pack.
    //
    // THE LIST IS THE GATE'S NOW (`src/stores/tripGate.mjs`, `runCreateResets`).
    // Every entry there asks the plugin's OWN bridge at the moment of the press,
    // so this file stops naming keys it does not own and a plugin added later is
    // one entry in the gate instead of a sixth block here. The result names the
    // plugins that did not answer, which is what the fallbacks below key on.
    //
    // TWO FALLBACKS SURVIVE ON PURPOSE (re-verified 2026-09-29): the gear keys
    // and the consumption key are still removed here when their plugin did not
    // answer, because `src/views/TripDesignerView.tests.js` loads neither the
    // gear pack nor the consumption store — that sandbox publishes no bridge, so
    // the owner's own reset cannot run there. In the app the bridges answer and
    // these branches never execute; the suites see exactly what they always did.
    // The ONE draft key, resolved once for this handler: the write below and the
    // `at.keys` fallback both need it, and a private literal is how a writer and
    // a reader drift apart (D32 — `tdDraftKey()` is the seam).
    var _tdDraftKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
      ? window.tdDraftKey()
      : ((typeof window !== 'undefined' && window.DESIGNER_DRAFT_KEY)
        || (typeof window !== 'undefined' && window.AT_DRAFT_KEY)
        || 'td_shell_designer_draft');
    if (typeof window !== 'undefined' && window.localStorage && !tdEditModeActive) {
      // The gate's OWN order, including `hnp.tripPlan`: the plan a previous trip
      // started with is not the next trip's, so a create that the gate cannot
      // answer must still clear it here (tripGate.js 'hnp.tripPlan').
      var _resetSilent = ['gear.pack', 'hnp.tripPlan', 'hnp.planAdjust', 'hnp.consumption', 'camp.checklist', 'at.keys'];
      try {
        var _tdGate = (typeof window.TripGate !== 'undefined') ? window.TripGate : null;
        if (_tdGate && typeof _tdGate.runCreateResets === 'function') {
          var _resetResult = _tdGate.runCreateResets() || {};
          var _resetAnswered = Array.isArray(_resetResult.ran) ? _resetResult.ran : [];
          _resetSilent = _resetSilent.filter(function (id) {
            return _resetAnswered.indexOf(id) === -1;
          });
        }
      } catch (_) { /* no gate → every fallback runs, exactly as before */ }
      try {
        if (_resetSilent.indexOf('gear.pack') !== -1) {
          window.localStorage.removeItem('td_gear_checklist');
          window.localStorage.removeItem('td_gear_used_state');
          window.localStorage.removeItem('gear_checklist_state');
          try {
            if (window.gearPackChecklistProgress
                && typeof window.gearPackChecklistProgress.clearTripScoped === 'function') {
              window.gearPackChecklistProgress.clearTripScoped();
            }
          } catch (_) {}
        }
        if (_resetSilent.indexOf('hnp.tripPlan') !== -1) {
          try {
            var _tdHscPlan = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
            if (_tdHscPlan && typeof _tdHscPlan.resetTripPlan === 'function') _tdHscPlan.resetTripPlan();
          } catch (_) { /* pre-boot: the first trip step writes a fresh snapshot */ }
        }
        if (_resetSilent.indexOf('hnp.planAdjust') !== -1) {
          try {
            var _tdHsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
            if (_tdHsc && typeof _tdHsc.resetPlanAdjust === 'function') _tdHsc.resetPlanAdjust();
          } catch (_) { /* pre-boot: the first step in the new trip rewrites the bucket */ }
        }
        if (_resetSilent.indexOf('hnp.consumption') !== -1) {
          try { window.localStorage.removeItem('td_hnp_consumption_state'); } catch (_) {}
        }
        if (_resetSilent.indexOf('camp.checklist') !== -1) {
          try { window.localStorage.removeItem('td_camp_checklist'); } catch (_) {}
        }
        if (_resetSilent.indexOf('at.keys') !== -1) {
          try {
            var _tripScoped = Array.isArray(window.AT_ACTIVE_TRIP_KEYS)
              ? window.AT_ACTIVE_TRIP_KEYS : [];
            for (var _tsi = 0; _tsi < _tripScoped.length; _tsi++) {
              // The draft is the FIRST key in that list and the one written just
              // below: a fresh-create reset must never delete the trip it is
              // creating (see `tripGate.runCreateResets`).
              if (_tripScoped[_tsi] === _tdDraftKey) continue;
              try { window.localStorage.removeItem(_tripScoped[_tsi]); } catch (_) {}
            }
          } catch (_) {}
        }
      } catch (_) {}
    }
    // Persist the trip so ActiveTripView can render it — the active-trip
    // view builds from this key (ActiveTripView AT_DRAFT_KEY). This is a
    // functional trip handoff, NOT the draft auto-save (which stays
    // disabled — the designer still always starts fresh on mount).
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        // The deploy reads STATE, but the pill is what the user SEES: a start
        // location prefilled by the home/GPS path (or a restored suggestion)
        // can be on screen without having reached the store, and the Active
        // Trip then deploys with no origin and anchors its forecast nowhere.
        // This fallback is read-only — the pill is the same field's render —
        // and it only runs when the store is genuinely empty.
        try {
          if (!state.origin) {
            var _originPillNode = (canvasEl && typeof canvasEl.querySelector === 'function')
              ? canvasEl.querySelector('#td-pill-origin-text') : null;
            var _originPillTxt = (_originPillNode && _originPillNode.textContent)
              ? String(_originPillNode.textContent).trim() : '';
            if (_originPillTxt && _originPillTxt !== '\u2014') {
              state.origin = _originPillTxt;
              if (!state.originName) state.originName = _originPillTxt;
            }
          }
          // A start stored as a coordinate pair carries its own numbers, and
          // the draft's originLat/originLon are what the Active Trip anchors
          // the forecast to. Parse them here instead of deploying a name-only
          // origin the weather lookup cannot place (user report 2026-11: start
          // right away and the Active Trip takes the wrong location/forecast).
          if (typeof state.originLat !== 'number' || typeof state.originLon !== 'number') {
            // The ONE parse of a "lat, lon" label (`RouteUiHelpers.coordinatePair`,
            // a documented bridge). This used to carry a private regex whose
            // separator was comma-only, so a start the user typed as
            // "40.4 -3.7" — the shape the canonical parser accepts — deployed
            // with no numbers at all and the Active Trip anchored its forecast
            // nowhere. `audit:coordinate-pair-ownership` keeps the second copy
            // from coming back.
            var _UH = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
            var _originPair = (_UH && typeof _UH.coordinatePair === 'function')
              ? _UH.coordinatePair(String(state.origin || ''))
              : null;
            if (_originPair) {
              state.originLat = _originPair.lat;
              state.originLon = _originPair.lon;
            }
          }
        } catch (_) { /* best-effort — deploy proceeds with what state has */ }
        // ── THE TRIP'S OWN ID ────────────────────────────────────────────────
        // Until this existed, a created trip had no identity of its own: the
        // meal buckets are filed under `mealTripKey`, which falls back to
        // `fp:origin|destination|startDate` — the SAME string for any two trips
        // started from the same place on the same day (user report 2026-12-05:
        // a brand-new trip opened with another trip's meals). `mealTripKey`
        // already prefers `tripId`; nothing was writing one.
        //
        // It is minted on CREATE and carried across an EDIT, because an edit is
        // the same trip (the same rule as `createdAt` below: an edit re-stamps
        // nothing it does not own). A draft that already has one keeps it.
        var _tdTripId = '';
        var _tdPrevCreated = null;
        try {
          if (typeof window.tdReadCreatedDraft === 'function') _tdPrevCreated = window.tdReadCreatedDraft();
        } catch (_) { _tdPrevCreated = null; }
        if (tdEditModeActive && _tdPrevCreated && typeof _tdPrevCreated.tripId === 'string') {
          _tdTripId = _tdPrevCreated.tripId;
        }
        if (!_tdTripId && state.tripId) _tdTripId = String(state.tripId);
        if (!_tdTripId) {
          try {
            _tdTripId = (window.crypto && typeof window.crypto.randomUUID === 'function')
              ? window.crypto.randomUUID()
              : ('trip-' + Date.now().toString(36) + '-'
                + Math.random().toString(36).slice(2, 10));
          } catch (_) {
            _tdTripId = 'trip-' + Date.now().toString(36);
          }
        }
        var draft = {
          // ── The created-trip marker — the ONE stamp, at the ONE writer ────
          // `created: true` is what makes this blob a TRIP: every reader that
          // asks "is there a trip?" tests it (tdDraftIsCreated /
          // tdReadCreatedDraft in draft.mjs), and nothing else in the tree
          // writes it. The prefill hand-offs (`__tdInspirationDraft`) never
          // touch this key at all, so they cannot mint a trip the user did not
          // create — see the marker contract in draft.mjs for the full
          // field/writer/reader table.
          created: true,
          // AN EDIT DOES NOT RE-STAMP THE TRIP (2026-12-05). `createdAt` is the
          // trip's creation time — the create-trip gate reads it as the trip's
          // identity (`tripGate.tripStampOf`), so minting a new one on every
          // save made an edited trip look like a different trip: its own
          // consumption log and stepped amounts were refused. A new trip has no
          // predecessor to inherit from, so the fresh stamp stays the rule.
          createdAt: (tdEditModeActive && _tdPrevCreated && _tdPrevCreated.createdAt)
            ? _tdPrevCreated.createdAt
            : new Date().toISOString(),
          // The stable per-trip identity every per-trip bucket files under
          // (`mealTripKey` → `id:<tripId>`). See the block above the literal.
          tripId: _tdTripId,
          origin: state.origin,
          originName: state.originName || '',
          originLat: (typeof state.originLat === 'number') ? state.originLat : null,
          originLon: (typeof state.originLon === 'number') ? state.originLon : null,
          tripName: state.tripName || '',
          tripNameAuto: state.tripNameAuto === true,
          // The intent this trip was started FROM (a planned calendar event /
          // a logged record). The seed has always carried it; persisting it is
          // what lets the calendar identify the running trip by id instead of
          // matching a name it may have since edited.
          sourcePlannedTripId: state.sourcePlannedTripId || '',
          sourceOccurrenceDate: state.sourceOccurrenceDate || '',
          sourceLoggedTripId: state.sourceLoggedTripId || '',
          // The Details description is the TRIP description (user request):
          // stored under `desc` — the field every description reader (journal
          // hydration, the summary header, the PDF export) already looks at —
          // and `notes` is kept for the drafts written before that contract.
          desc: state.notes || '',
          notes: state.notes || '',
          destination: state.destination || '',
          destinationName: state.destinationName || '',
          // Destination coords + route elevation: ActiveTripView reads
          // destinationLat/Lon for the map/itinerary fallback and
          // ascent/startElev/endElev for its hero, debrief and route-map
          // cards. Without these the trip's stored data disagreed with its
          // own location labels and the elevation pills stayed blank.
          destinationLat: (typeof state.destinationLat === 'number') ? state.destinationLat : null,
          destinationLon: (typeof state.destinationLon === 'number') ? state.destinationLon : null,
          destinations: state.destinations || [],
          roundTrip: !!state.roundTrip,
          // Loaded-route reference (id + name) so ActiveTripView and the
          // gear surfaces can attribute the trip to a saved route without
          // re-reading the WHERE chain (which is hidden while loaded).
          routeId: state.routeId || '',
          routeName: state.routeName || '',
          // The trip's route — ALWAYS present (user requirement 2026-09).
          // Resolution order at save time: the route the user loaded
          // (routeId above, the association), else the route the designer
          // calculated (`state.route`: ORS routeFeature + a literal GPX),
          // else a record BUILT from the manual chain (start → stops →
          // destination, activity type included) so a pure manual trip is
          // not a special case downstream. The resolver's `inline` branch
          // reads this, which makes a manual trip's route indistinguishable
          // from a loaded one. Trip-local: no library id is minted, so
          // re-editing UPDATES this record instead of creating another
          // route.
          route: _tdTripRouteForSave(state),
          // Hike is the DEFAULT activity (user contract): the What section
          // starts blank by design, but a trip never runs with an empty
          // activity — every downstream consumer (deployed view, archive,
          // Trip History) already falls back to 'hike' when the draft's
          // activity is empty. Normalize HERE so the stored draft (and the
          // archived history entry) carries the real default instead of an
          // empty string (user report: finished trip missing from history
          // because the strict draft gate rejected an empty activity).
          activity: state.activity || 'hike',
          // The effort grade, DERIVED and written through. It is the trip's
          // canonical grade (`tdIntensityFor` = the ONE resolver in
          // js/services/EffortGrade.mjs), never `state.intensity` raw: the
          // stored field is a mirror, and letting it win is how a stale 'high'
          // (a deleted custom activity) rode into the handoff and graded a walk
          // as high-output in the deployed view while the Conditions card
          // graded it low. It also can never be blank — the mirror used to ship
          // '' for a preset/deploy path that never touched it, and the deployed
          // hero's ⚡ badge (which read the field raw) rendered an empty chip.
          intensity: (typeof tdIntensityFor === 'function')
            ? tdIntensityFor(state)
            : (state.intensity || ''),
          // Custom activity sidecar fields — only meaningful when
          // activity === 'custom', but always included for shape
          // stability so consumers can check draft.customActivityName
          // without an `in` check.
          customActivityName: state.customActivityName || '',
          customIntensity: state.customIntensity || '',
          crew: state.crew,
          startDate: state.startDate,
          startTime: state.startTime || '',
          startSource: state.startSource || '',
          durationDays: state.durationDays,
          // The trip's SHAPE, alongside its stored length. 'overnight' means
          // the plan crosses the night, and its durationDays is a FRACTIONAL
          // sub-day number (the distance to tomorrow's sunrise) — every
          // `durationDays < 1` reader downstream would otherwise file the trip
          // as a quick evening loop (user report: the Active Trip chip said
          // "Quick Trip · 14h" and the timeline promised "back before full
          // dark — no camping"). Both spellings are emitted: durationSource
          // is the designer's own shape, tripType is the alias the app-wide
          // overnight readers already switch on (_atIsOvernightTrip,
          // GearPackCore, PitchWidget) — without the bridge neither could see
          // an overnight plan that started in the designer.
          durationSource: state.durationSource || '',
          tripType: (state.durationSource === 'overnight') ? 'overnight' : '',
          forecastSource: state.forecastSource,
          // Canonical forecast location (tdForecastLocForDraft): the WHERE
          // selection made on the Conditions card rides into the handoff so
          // the Forecast widget / Insights / Trip Score forecast the SAME
          // place the designer showed instead of falling back to home/origin.
          envForecastLoc: state.envForecastLoc || null,
          // Details goals: distance + pack weight ride along so ActiveTripView
          // and the gear surfaces can compare planned vs actual (schema is
          // looseObj — additive keys are safe).
          distance: state.distance || 0,
          // 0 is the deployed DEFAULT (downstream arithmetic reads a number,
          // never undefined), and `ascentSet` records whether that number is an
          // ANSWER. Without the flag a restore could not tell a fabricated 0
          // from a user-confirmed flat trip (user report 2026-11: the ⛰️ pill
          // showed "0 m" on a trip that had no elevation data).
          ascent: (typeof state.ascent === 'number') ? state.ascent : 0,
          ascentSet: (typeof state.ascent === 'number' && isFinite(state.ascent)),
          startElev: (typeof state.startElev === 'number') ? state.startElev : null,
          endElev: (typeof state.endElev === 'number') ? state.endElev : null,
          // Trip weather envelope (docs/weather-providers.md): the overall
          // weather across the trip, carried into the deployed handoff so
          // downstream cards reuse one aggregate instead of refetching per
          // waypoint.
          tripEnvelope: (typeof window !== 'undefined' && window.__tdTripEnvelope) ? window.__tdTripEnvelope : null,
          // Explicit per-stop timing + overnight/camp itinerary (additive, optional).
          // See docs/trip-itinerary-schedule-contract.md. Owned by this deploy writer;
          // readers must treat absence/malformed data as "no explicit schedule".
          itinerarySchedule: (state.itinerarySchedule && typeof state.itinerarySchedule === 'object') ? state.itinerarySchedule : null,
          packWeight: state.packWeight || 0,
          savedAt: new Date().toISOString(),
        };
        // Derive a best-effort itinerary schedule from start/duration/route when
        // no explicit schedule was provided (overnight is calculated from duration
        // and start date). Keeps surfaces consistent without requiring authoring yet.
        try {
          if (!draft.itinerarySchedule) {
            var _deriveSched = null;
            if (typeof window !== 'undefined' && window.TripItinerarySchedule && typeof window.TripItinerarySchedule.deriveItinerarySchedule === 'function') {
              _deriveSched = window.TripItinerarySchedule.deriveItinerarySchedule(draft);
            }
            if (!_deriveSched) {
              var _dToIso = function(ms){ try{ if(!(ms>0)||!isFinite(ms)) return null; var d=new Date(ms); if(isNaN(d.getTime())) return null; var p2=function(n){return (n<10?'0':'')+n;}; return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())+'T'+p2(d.getHours())+':'+p2(d.getMinutes())+':00'; }catch(_){return null;} };
              var _dStart = 0;
              try {
                var _ds = String(draft.startDate||'').trim(), _dt = String(draft.startTime||'').trim();
                if (/^\d{4}-\d{2}-\d{2}$/.test(_ds)) { var _diso=_ds+'T'+(/^\d{1,2}:\d{2}/.test(_dt)?(_dt.length===4?'0'+_dt:_dt):'00:00')+':00'; var _dms=Date.parse(_diso); if(isFinite(_dms)) _dStart=_dms; }
                if (!(_dStart>0)) { var _dms2=Date.parse(_ds); if(isFinite(_dms2)) _dStart=_dms2; }
              } catch(_){}
              if (_dStart > 0) {
                var _dOver = (draft.durationSource === 'overnight' || draft.tripType === 'overnight' || draft.duration === 'overnight');
                if (!_dOver) {
                  var _ddays = Number(draft.durationDays);
                  if (_ddays > 0 && _ddays < 1 && draft.startDate) {
                    try { var _dss=new Date(draft.startDate); if(!isNaN(_dss.getTime())) { var _dee=new Date(_dss.getTime()+Math.round(_ddays*1440)*60000); var _same=_dee.getFullYear()===_dss.getFullYear()&&_dee.getMonth()===_dss.getMonth()&&_dee.getDate()===_dss.getDate(); _dOver=!_same && _dee.getHours()>=4 && _dee.getHours()<12; } } catch(_){}
                  }
                }
                var _dDur = Number(draft.durationDays); if(!(_dDur>0)) _dDur=1;
                var _dEnd = _dStart + (_dOver ? Math.max(_dDur,1) : Math.max(1, Math.round(_dDur))) * 86400000;
                // THE WINDOW OWNS THE END, not this arithmetic: `start + round(days)`
                // lands past the trip's last walking day, which then put a camp night
                // AFTER the trip and let the window grow to that departure (user
                // report 2026-12-05: "Dec 5 · 19:55 → Dec 7 · 07:00" for a trip whose
                // correct window is "Dec 5 19:55 → Dec 6 17:26").
                if (!_dOver) {
                  try {
                    var _dCanon = (typeof window !== 'undefined' && typeof window.tdTripEndDate === 'function')
                      ? window.tdTripEndDate(draft) : null;
                    if (_dCanon && typeof _dCanon.getTime === 'function' && !isNaN(_dCanon.getTime())
                      && _dCanon.getTime() > _dStart) _dEnd = _dCanon.getTime();
                  } catch (_) { /* keep the arithmetic */ }
                }
                var _dWps = (draft.route && Array.isArray(draft.route.waypoints)) ? draft.route.waypoints : [];
                var _dStops = [];
                var _dTotalKm = Number(draft.route && draft.route.distance != null ? draft.route.distance : draft.distance);
                var _dTotalSec = Number(draft.route && draft.route.duration);
                if (!(_dTotalSec>0) && _dTotalKm>0) _dTotalSec = (_dTotalKm/4.5)*3600;
                if (_dWps.length) {
                  for (var _di=0; _di<_dWps.length; _di++) {
                    var _dwp=_dWps[_di]||{}; var _frac=_dWps.length<=1?0:(_di/(_dWps.length-1));
                    var _at=(_dTotalSec>0)?(_dStart+_frac*_dTotalSec*1000):(_di===0?_dStart:(_di===_dWps.length-1?_dEnd:0));
                    var _kind=String(_dwp.kind||(_di===0?'start':(_di===_dWps.length-1?'destination':'stop')));
                    var _wpDep=String(_dwp.plannedDepartureAt||_dwp.departureAt||_dwp.scheduledDepartureAt||_dwp.departAt||'');
                    var _wpArr=String(_dwp.plannedArrivalAt||_dwp.arrivalAt||_dwp.scheduledArrivalAt||_dwp.arriveAt||'');
                    var _wpDay=Number(_dwp.dayIndex);
                    var _e={ waypointId:String(_dwp.id||('wp-'+_di)), index:_di, name:String(_dwp.name||(_kind==='start'?'Start':(_kind==='destination'?'Destination':'Stop'))), kind:_kind, plannedDepartureAt:_wpDep||null, plannedArrivalAt:_wpArr||null, dayIndex:isFinite(_wpDay)?_wpDay:0, notes:String(_dwp.scheduleNotes||_dwp.notes||'') };
                    if (_di===0) { if(!_e.plannedDepartureAt) _e.plannedDepartureAt=_dToIso(_dStart); }
                    else if (_di===_dWps.length-1) { if(!_e.plannedArrivalAt) _e.plannedArrivalAt=_dToIso(_at||_dEnd||_dStart); }
                    else if (_at>0) { if(!_e.plannedArrivalAt) _e.plannedArrivalAt=_dToIso(_at); if(!_e.plannedDepartureAt) _e.plannedDepartureAt=_dToIso(_at); }
                    _dStops.push(_e);
                  }
                } else {
                  var _oname = String(draft.originName||draft.origin||'Start');
                  _dStops.push({ waypointId:'wp-0', index:0, name:_oname, kind:'start', plannedDepartureAt:_dToIso(_dStart), plannedArrivalAt:null, dayIndex:0, notes:'' });
                  if (draft.destination || draft.destinationName) _dStops.push({ waypointId:'wp-1', index:1, name:String(draft.destinationName||draft.destination||'Destination'), kind:'destination', plannedDepartureAt:null, plannedArrivalAt:_dToIso(_dEnd||_dStart), dayIndex:0, notes:'' });
                  else _dStops.push({ waypointId:'wp-return', index:1, name:_oname, kind:'return', plannedDepartureAt:null, plannedArrivalAt:_dToIso(_dEnd||_dStart), dayIndex:0, notes:'' });
                }
                // The window's end is the RETURN on an out-and-back plan, so
                // append the leg the route waypoints alone do not state.
                if (draft.roundTrip) {
                  var _dHasReturn = false;
                  for (var _dr=0; _dr<_dStops.length; _dr++) { if (_dStops[_dr].kind==='return') { _dHasReturn=true; break; } }
                  if (!_dHasReturn) _dStops.push({ waypointId:'wp-return', index:_dStops.length, name:String(draft.originName||draft.origin||'Start'), kind:'return', plannedDepartureAt:null, plannedArrivalAt:_dToIso(_dEnd||_dStart), dayIndex:0, notes:'Derived from the trip shape' });
                }
                var _dCamps = [];
                var _multi = _dOver || Number(draft.durationDays) > 1;
                var _dLastWp = _dWps.length ? (_dWps[_dWps.length-1] || {}) : {};
                var _dCampName = String(_dLastWp.name || draft.destinationName || draft.destination || '');
                var _dTravelMs = _dTotalSec>0 ? _dTotalSec*1000 : 0;
                if (_multi && _dStart>0 && _dEnd>_dStart) {
                  // Nights are the gaps BETWEEN the trip's walking days: a two-day
                  // trip camps once, not twice. Counting the end day as another night
                  // put a camp past the window and stretched the trip by a morning.
                  var _nights = _dOver ? 1 : Math.max(0, Math.round(_dDur) - 1);
                  for (var _n=0; _n<_nights; _n++) {
                    // Pitch on the trip day's EVENING (never 18h after the start
                    // clock), break camp at the next morning's suggested hour,
                    // and on a round trip back the last departure off the
                    // window's end by the return travel.
                    var _nMs=_dStart+_n*86400000;
                    var _nDay=new Date(_nMs); _nDay=new Date(_nDay.getFullYear(), _nDay.getMonth(), _nDay.getDate()).getTime();
                    var _arr=Math.max(_nDay+18*3600000, _dStart+30*60000);
                    var _nNext=new Date(_nDay+24*3600000); _nNext=new Date(_nNext.getFullYear(), _nNext.getMonth(), _nNext.getDate()).getTime();
                    var _dep=_nNext+7*3600000;
                    if (_n===_nights-1 && draft.roundTrip && _dTravelMs>0 && (_dEnd-_dTravelMs)>_arr) _dep=_dEnd-_dTravelMs;
                    if (_dep>_dEnd) _dep=_dEnd;
                    if (_dep<=_arr) _dep=0;
                    _dCamps.push({ nightIndex:_n, dayIndex:_n, waypointId:'', name:(_nights===1&&_dCampName)?_dCampName:(_nights===1?'Overnight camp':('Camp night '+(_n+1))), plannedArriveBy:_dToIso(_arr), plannedDepartAt:_dep?_dToIso(_dep):null, notes:'Derived from duration and start date' });
                  }
                }
                if (_dStops.length || _dCamps.length) _deriveSched = { version:1, stops:_dStops, overnightCamps:_dCamps, _derived:true };
              }
            }
            if (_deriveSched && typeof _deriveSched === 'object') draft.itinerarySchedule = _deriveSched;
          }
        } catch (_) { /* best-effort derivation */ }
        // Each intermediate stop keeps its COORDINATES, not just its label:
        // `destinations` carries display labels only, so without these keys an
        // edit round-trip (and the Active Trip's itinerary synthesis) lost
        // every middle stop and the trip's route degraded to a straight
        // start → end line. Same flat key names the location picker writes, so
        // the restored form is the form that was saved.
        var _tdStops = state.destinations || [];
        for (var _tdSi = 0; _tdSi < _tdStops.length; _tdSi++) {
          var _tdSk = 'destination-' + (_tdSi + 1);
          draft[_tdSk + 'Lat'] = (typeof state[_tdSk + 'Lat'] === 'number') ? state[_tdSk + 'Lat'] : null;
          draft[_tdSk + 'Lon'] = (typeof state[_tdSk + 'Lon'] === 'number') ? state[_tdSk + 'Lon'] : null;
          draft[_tdSk + 'Name'] = state[_tdSk + 'Name'] || '';
          draft[_tdSk + 'PointType'] = state[_tdSk + 'PointType'] || '';
        }
        // A TRIP THAT MOVES ITS START IS STILL THE SAME TRIP (user report
        // 2026-12-03: "if we change the time of start (we edit a trip) the
        // meals disappear!"). Meal picks are filed under the trip's identity,
        // and that identity is its place + its start time — so saving this edit
        // renames the trip, and every pick stayed under the old name. The
        // store owns both names (`mealTripKey`) and the move
        // (`carryTripIdentity`), so it is asked ONCE here, while the previous
        // blob is still on disk, rather than by each surface guessing.
        if (tdEditModeActive) {
          try {
            var _tdPrevTrip = (typeof window.tdReadCreatedDraft === 'function')
              ? window.tdReadCreatedDraft() : null;
            if (_tdPrevTrip && window.MealLibrary
                && typeof window.MealLibrary.carryTripIdentity === 'function') {
              window.MealLibrary.carryTripIdentity(_tdPrevTrip, draft);
            }
            // …and the STEPPED AMOUNTS move with it: they are filed under the
            // same identity rule (`planAdjustKey` → `surfaceTripKey`), so the
            // trip that just gained an id would otherwise open at the engine's
            // figure and the user's step would look lost (2026-12-05).
            var _hscCarry = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
            if (_tdPrevTrip && _hscCarry
                && typeof _hscCarry.carryPlanAdjustIdentity === 'function') {
              _hscCarry.carryPlanAdjustIdentity(_tdPrevTrip, draft);
            }
            // A RE-SAVED TRIP IS A NEW COMMITMENT OF ITS CONDITIONS, so the plan
            // is re-priced here — this is the ONE edit that is allowed to move
            // it. A repaint never can: the snapshot is a promise to whoever
            // packed for it (user instruction, and the reason `_snapshotPrices…`
            // reads the window the plan was TAKEN for). Without this the trip
            // kept quoting a plan priced for the shape it used to have — one-day
            // run figures beside a two-day walk (user report 2026-12-05: "why
            // the hydration and nutrition has such a drift?").
            if (_tdPrevTrip && _hscCarry
                && typeof _hscCarry.recalculateTripPlan === 'function') {
              var _hscRe = null;
              try { _hscRe = _hscCarry.recalculateTripPlan(draft); } catch (_) { _hscRe = null; }
              // Every surface follows the announcement, not a private cache: the
              // pack derives its rows from it, the card repaints from it.
              if (_hscRe && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
                  && typeof window.CustomEvent === 'function') {
                window.dispatchEvent(new window.CustomEvent('td:hydration-changed', { detail: { result: _hscRe, trip: true } }));
              }
            }
          } catch (_) { /* the picks stay where they were */ }
        }
        // Track local save success so we can fail honestly (TD-D1): if
        // setItem throws (quota exceeded, private mode) we must not flip
        // to deployed and must tell the user.
        var _tdLocalSaveOk = false;
        try {
          // The key is the SEAM's (see `_tdDraftKey` above). A bare
          // `DESIGNER_DRAFT_KEY` that has not been published yet resolves to
          // `undefined`, and `setItem(undefined, …)` SUCCEEDS under the key
          // "undefined": the trip saved, no reader could find it, and the dialer
          // said "No draft — open Trip Designer" next to a success toast.
          window.localStorage.setItem(_tdDraftKey, JSON.stringify(draft));
          // The trip's route + timeline belong to the TRIP, not to this page:
          // publish them with the draft that just became the trip's record.
          tdPublishGateDraft(draft);
          // A WRITE NOBODY CAN READ IS NOT A SAVE: read it back before claiming
          // the trip is deployed locally.
          _tdLocalSaveOk = window.localStorage.getItem(_tdDraftKey) !== null;
          // The creation autofill is armed AFTER the draft is written so its
          // identity is the NEW trip's own stamp; a resume/edit never arms it.
          try {
            if (_tdLocalSaveOk && !tdEditModeActive
                && window.gearPackChecklistProgress
                && typeof window.gearPackChecklistProgress.armAutofillOnCreate === 'function') {
              window.gearPackChecklistProgress.armAutofillOnCreate();
            }
          } catch (_) { /* autofill is optional — the deploy still stands */ }
          // …AND THE LEFT-BEHIND FINGERPRINT BUCKETS GO. A bucket named by
          // `origin|destination|startDate` can only be read by a trip that will
          // never be edited (and so never migrate), and the same name was shared
          // by two trips started from one place on one day — the collision ids
          // were added to end. Each owner clears its own key shape, and each
          // keeps the current trip's bucket (see `pruneLegacyBuckets` /
          // `pruneLegacyPlanAdjust`); nothing here names a key of its own.
          try {
            if (window.MealLibrary && typeof window.MealLibrary.pruneLegacyBuckets === 'function') {
              window.MealLibrary.pruneLegacyBuckets(draft);
            }
          } catch (_) { /* leftovers are harmless — never block the deploy */ }
          try {
            var _hscPrune = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
            if (_hscPrune && typeof _hscPrune.pruneLegacyPlanAdjust === 'function') {
              _hscPrune.pruneLegacyPlanAdjust(draft);
            }
          } catch (_) { /* same */ }
          // Auto-fill the meal plan once on NEW trip creation so the trip's
          // picks start from the plan's recommendations. Do not reapply on
          // edit/resume — resuming should preserve the user's existing meal
          // choices. Fail-soft: the trip is saved regardless of whether
          // auto-fill could run.
          try {
            if (!tdEditModeActive && typeof window.hnpAutoFillApply === 'function') {
              window.hnpAutoFillApply(_tdDraftKey);
            }
          } catch (_) { /* best-effort — never block the deploy */ }
        } catch (_) { /* quota / storage failure — flagged below */ }
        // Phase 136 — persist trip to MongoDB for cross-device sync. Offline
        // (offline-app proposal §3.2): queue the save in the durable outbox
        // so it uploads when the connection returns instead of silently
        // dropping it. The server upserts by { userId, draftKey: 'active' },
        // so replaying the same idempotency key can never duplicate.
        var _tdOnline = (typeof window !== 'undefined' && window.ConnectionMonitor &&
          typeof window.ConnectionMonitor.getSnapshot === 'function')
          ? window.ConnectionMonitor.getSnapshot().status !== 'offline'
          : (typeof navigator === 'undefined' || navigator.onLine !== false);
        var _tdOfflineSave = false;
        var _tdQuotaSave = false;
        var _tdServerFailed = false;
        if (_tdOnline) {
          // Surface server-RPC failure honestly (TD-D1): the .catch(function(){})
          // below used to swallow it. Track the failure so the toast can say
          // so, but never block on it — the local draft is the critical path.
          if (window.API && typeof window.API.rpc === 'function') {
            window.API.rpc('saveTripDraft', 'active', draft).catch(function () {
              _tdServerFailed = true;
            });
          }
          // Keep the per-user scoped cache's getTripDraft copy FRESH so a
          // fresh device can render the trip offline (offline-app §4.2).
          // AppCache.put embeds the active user-scope hash in the key
          // automatically; when unscoped (logged out) the put is harmless
          // (the AT offline fallback only reads under the same scope).
          try {
            if (window.AppCache && typeof window.AppCache.put === 'function'
                && typeof window.AppCache.isUserScoped === 'function'
                && window.AppCache.isUserScoped()) {
              window.AppCache.put('getTripDraft', 'active', draft, 21600);
            }
          } catch (_) { /* best-effort */ }
        } else if (typeof window !== 'undefined' && window.OfflineOutbox &&
            typeof window.OfflineOutbox.enqueue === 'function') {
          _tdOfflineSave = true;
          try {
            window.OfflineOutbox.enqueue('trip.save', ['active', draft], { idempotencyKey: 'trip.save::active' })
              .catch(function () {
                // Quota / storage failure (offline-app §9.6): the local
                // draft still saved, but the queued upload is LOST — tell
                // the user plainly instead of the false "will upload"
                // promise. Toast overrides the pending-upload copy below.
                _tdQuotaSave = true;
              });
          } catch (_) { _tdQuotaSave = true; }
        }
      } catch (_) { /* quota exceeded — non-critical */ }
    }
    // Show honest toast (TD-D1): the local save is the critical path — if
    // it failed the trip did NOT persist and we must not flip to deployed.
    if (!_tdLocalSaveOk) {
      if (typeof window !== 'undefined' && window.globalShowToast &&
          typeof window.globalShowToast === 'function') {
        try {
          window.globalShowToast(tdResolveBadgeText('designer.save.storageFailed',
            'Not saved — storage full. Free up space and try again.'), 'error');
        } catch (_) {}
      }
      _tdCreateBusy = false;
      _tdSetCreateBusy(false);
      return; // do NOT flip to deployed — nothing was saved
    }
    // Show success / status toast if available.
    if (typeof window !== 'undefined' && window.globalShowToast &&
        typeof window.globalShowToast === 'function') {
      try {
        // The toast states the trip's length in the ONE vocabulary
        // (tdFormatDuration → hours below a day, whole days above it): a draft
        // stores a fraction of a day, so this read "0.1d" for a quick loop and
        // "1.06d" for an overnight (user request: "do not say 1.06d … we need
        // a better format"). A draft with no length keeps the old "1 day".
        var durNum = Number(state.durationDays);
        var durLabel = tdFormatDuration(durNum) || tdResolveBadgeText('designer.chip.durationDay', '1 day');
        if (_tdQuotaSave) {
          window.globalShowToast(tdResolveBadgeText('designer.save.quota',
            'Saved on this device only — not enough storage to queue the upload. Free up space and save again to sync.'), 'warning');
        } else if (_tdOfflineSave) {
          window.globalShowToast(tdResolveBadgeText('designer.save.offline',
            'Saved on this device — will upload when you reconnect'), 'info');
        } else if (_tdServerFailed) {
          window.globalShowToast(tdResolveBadgeText('designer.save.serverFailed',
            'Saved locally, but your trip could not sync to the server. It will upload when you reconnect.'), 'warning');
        } else {
          var deployMsg = tdResolveBadgeText('designer.deploy.toast',
            'Trip saved! Review weather conditions and pack gear to get trail-ready — {activity} in {origin}, {duration}')
            .replace('{activity}', state.activity || tdResolveBadgeText('designer.activity.adventure', 'Adventure'))
            .replace('{origin}', tdOriginLabel(state) || state.origin || tdResolveBadgeText('designer.origin.theWild', 'the wild'))
            .replace('{duration}', durLabel);
          window.globalShowToast(deployMsg, 'success');
        }
      } catch (_) {}
      // Post-create handoff: the toast announces the trip is ready and the
      // mode flip below is the REAL navigation — deployed mode mounts
      // ActiveTripView, which reads DESIGNER_DRAFT_KEY. The "Opening your
      // trip" phrasing primes the user for the view swap so the transition
      // doesn't read as "the form vanished".
    }
    // Deploy sound (user request): a trip that clears readiness and hands the
    // user over to the Active Trip says so out loud. WHICH sound is the
    // statement: every required field green earns the 'ready' landing (a
    // four-note D-major figure no other moment uses — user request 2026-11-22:
    // "if all green when we create the trip we need a distinct sound … it must
    // be different than any others"), while anything else keeps the
    // celebratory 'fanfare'. Sounds belong to the Notifications plugin, so with
    // it switched off the trip still creates, silently.
    // `NotificationCenter.playSound` IS the sound preference (it owns
    // `td_sound_enabled` and returns false for a muted user), so a second check
    // of that key here would be a second owner of the same answer. Audio must
    // never break the handoff, hence the guard.
    try {
      var _tdAllGreen = false;
      try {
        _tdAllGreen = (typeof tdAllRequiredComplete === 'function')
          ? !!tdAllRequiredComplete(state) : false;
      } catch (_) { _tdAllGreen = false; }
      var _tdSoundOn = true;
      try {
        if (typeof tdIsPluginEnabled === 'function') _tdSoundOn = !!tdIsPluginEnabled('notifications');
      } catch (_) { _tdSoundOn = true; }
      if (_tdSoundOn && typeof window !== 'undefined' && window.NotificationCenter &&
          typeof window.NotificationCenter.playSound === 'function') {
        window.NotificationCenter.playSound(_tdAllGreen ? 'ready' : 'fanfare');
      }
    } catch (_) { /* silent when audio is unavailable */ }
    // Flip to deployed mode (cyan).
    var _tdDeployBusyStuck = true;
    if (typeof window !== 'undefined' && window.globalShellMode &&
        typeof window.globalShellMode.set === 'function') {
      try {
        // A false return means the mode did not change (or no shell exists),
        // so the button stays in the DOM — release its busy state instead of
        // leaving a spinner behind. A successful flip replaces the view.
        _tdDeployBusyStuck = (window.globalShellMode.set('deployed') === false);
      } catch (_) {}
    }
    // The create navigation just mounted Active Trip. Gear Pack mounts in that
    // same turn (priority widget). If no card is in the slot after the flip
    // (plugin off or hidden), disarm the creation autofill one-shot so it can
    // never wait and apply when this same trip is resumed later.
    try {
      var _tdGpSlot = typeof document !== 'undefined' ? document.getElementById('slot-gearpack-at') : null;
      var _tdGpMounted = !!(_tdGpSlot && _tdGpSlot.querySelector && _tdGpSlot.querySelector('.gp-card'));
      if (!_tdGpMounted && window.gearPackChecklistProgress
          && typeof window.gearPackChecklistProgress.cancelAutofillOnCreate === 'function') {
        window.gearPackChecklistProgress.cancelAutofillOnCreate();
      }
    } catch (_) { /* best-effort */ }
    // Announce the write (at:draft_saved) — the ONE seam for "the deployed
    // draft changed on THIS tab". `localStorage` fires `storage` only in OTHER
    // tabs, so without this every reader on this tab keeps the previous
    // configuration. This path is the SOLE writer of the deployed draft blob
    // and it was the one writer that never announced.
    //
    // It matters most on the EDIT path: re-deploying a trip that is already
    // deployed is a no-op for `ShellMode.set` (it returns early when the mode
    // is unchanged), so a re-save produced NO mode change, NO canvas re-mount
    // and NO announcement — the Active Trip kept the old date's hazards, score
    // and Trip Insight (user report: "I updated the trip's start date to
    // tomorrow, but the trip insight, the trip scorer etc. aren't updated").
    // The mode flip alone is why a FRESH create looked fine and an edit did
    // not.
    if (typeof window !== 'undefined' && typeof window.tdAnnounceDraftSaved === 'function') {
      try {
        window.tdAnnounceDraftSaved({
          source: 'designer-deploy',
          startDate: state.startDate,
          distance: state.distance,
          durationDays: state.durationDays
        });
      } catch (_) { /* never let the announcement break the deploy it describes */ }
    }
    if (_tdDeployBusyStuck) {
      _tdCreateBusy = false;
      _tdSetCreateBusy(false);
    }
  };

  const createBtn = canvasEl.querySelector('#td-btn-create');
  if (createBtn && typeof createBtn.addEventListener === 'function') {
    createBtn.addEventListener('click', createHandler);
  }
  // Wire sticky deploy button to the same handler.
  var stickyBtn = canvasEl.querySelector('#td-btn-deploy-sticky');
  if (stickyBtn && typeof stickyBtn.addEventListener === 'function') {
    stickyBtn.addEventListener('click', createHandler);
  }
  // ── Sticky deploy bar: pin toggle (persisted td_sticky_deploy) ──
  // Default ON (pinned to the viewport bottom). Unpinning keeps the bar
  // at the bottom of the form (it scrolls with the page) — CREATE TRIP
  // always remains reachable, so the toggle changes behavior, not
  // availability. State is re-applied on every mount.
  var stickyBar = canvasEl.querySelector('#td-sticky-deploy');
  var stickyPin = canvasEl.querySelector('#td-sticky-pin');
  function tdStickyIsPinned() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(TD_STICKY_DEPLOY_KEY);
        return raw === null ? true : raw !== 'false';
      }
    } catch (_) {}
    return true;
  }
  function tdApplyStickyPinState(bar, pin) {
    var on = tdStickyIsPinned();
    if (bar) bar.classList.toggle('td-sticky-off', !on);
    if (pin) pin.setAttribute('aria-pressed', on ? 'true' : 'false');
    return on;
  }
  tdApplyStickyPinState(stickyBar, stickyPin);
  if (stickyPin && typeof stickyPin.addEventListener === 'function') {
    stickyPin.addEventListener('click', function () {
      var on = !tdStickyIsPinned();
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(TD_STICKY_DEPLOY_KEY, on ? 'true' : 'false');
        }
      } catch (_) {}
      tdApplyStickyPinState(stickyBar, stickyPin);
      // Pin/unpin feedback is the bar's own position + the pin's
      // aria-pressed state — no toast (toasts float over this bar).
    });
  }
  // P3.3: Quick presets — select one + fill form from preset data.
  const presets = canvasEl.querySelectorAll('#td-presets .td-preset');
  for (let i = 0; i < presets.length; i++) {
    presets[i].addEventListener('click', function () {
      // Collapsed banner = no picking: the chip strip is hidden, but the
      // buttons can still receive keyboard focus, so guard the handler too.
      var banner = canvasEl.querySelector('#td-presets-banner');
      if (banner && banner.classList && banner.classList.contains('collapsed')) return;
      var presetId = presets[i].getAttribute('data-preset');
      // The 🪄 trip-idea tile's `ai` branch is gone with the tile (user
      // request: hide it); Inspiration is reached from the ideas row's
      // More-ideas chip, which owns that door now.
      // Single-select across BOTH groups: clear every main preset AND every
      // suggested chip (picking Custom must also drop a suggested pick).
      for (let j = 0; j < presets.length; j++) {
        presets[j].setAttribute('aria-pressed', 'false');
        presets[j].classList.remove('active');
      }
      tdClearSuggestedSelection(canvasEl);
      presets[i].setAttribute('aria-pressed', 'true');
      presets[i].classList.add('active');
      // Apply preset values to the form.
      tdApplyPreset(canvasEl, presetId);
  // Preset-first: choosing Custom reveals the roadmap and expands ALL
  // sections (full manual control — approved flow, A3). The presets
  // banner steps aside (collapses) so the form gets the room.
  if (presetId === 'custom') {
    tdSetStartingPoint(canvasEl, true, {
      expand: TD_FORM_SECTION_IDS.slice(),
      attention: false
    });
    tdSetPresetsBanner(canvasEl, true);
    tdShowPickedPreset(canvasEl, tdResolveBadgeText('designer.preset.custom', 'Custom'));
  }
      tdRenumberSections(canvasEl);
    });
  }

  // NOTE: the presets-banner collapse toggle is owned by ONE place —
  // presets.mjs::tdTogglePresetsBanner / tdSetPresetsBanner (wired in
  // mount.mjs, restored by tdRestorePresetsBannerState). A second wiring
  // block lived here and was removed because it could never run and, if
  // someone had "fixed" its selector, it would have fought the live one:
  //  · it targeted #td-presets-section / #td-presets-header, ids the 07-22
  //    PRESETS_BANNER_TEMPLATE replaced (#td-presets-banner/#td-presets-toggle);
  //  · it drove aria-checked on a disclosure that declares aria-expanded;
  //  · it wrote '1'/'0' into td_presets_collapsed while the live owner reads
  //    and writes 'true'/'' — two encodings of one key.
};;

globalThis.tdAddExtraDestination = function tdAddExtraDestination(canvasEl) {
  if (!canvasEl) return;
  var container = canvasEl.querySelector('#td-extra-dests');
  if (!container) return;
  // Count existing stop pills to derive the next stop number. Some hosts
  // (test sandboxes) keep the child list under ._children instead of the
  // standard .children — count whichever is present.
  var childCount = (container.children && container.children.length) || (container._children && container._children.length) || 0;
  var idx = childCount + 1;
  var destId = 'td-dest-extra-' + idx;
  var pill = document.createElement('div');
  pill.className = 'td-location-pill td-location-pill-extra';
  pill.setAttribute('data-field', 'destination-' + idx);
  pill.setAttribute('tabindex', '0');
  pill.setAttribute('role', 'button');
  var stopLabel = tdResolveBadgeText('designer.where.stop.empty', 'Stop {n}').replace('{n}', String(idx));
  var removeStopLabel = tdResolveBadgeText('designer.where.stop.remove', 'Remove stop');
  var editStopLabel = tdResolveBadgeText('designer.where.editStopAria', 'Edit stop');
  // WAYPOINT #N kicker (user request): a permanent index label at the
  // LEFT of each stop pill, ahead of the place name, so route order is
  // readable at a glance. {n} is substituted per pill + kept in sync by
  // tdRenumberExtraDestinations when a stop is removed.
  var wpLabel = tdResolveBadgeText('designer.where.waypoint', 'Waypoint {n}').replace('{n}', String(idx));
  // Reorder affordances (user request 2026-11): the stops are the part of the
  // route the user sequences, so the sequence is editable in place. Plain ↑/↓
  // per stop — the route is a list, and a list needs no drag affordance to be
  // usable by keyboard, touch or a screen reader.
  var moveUpLabel = tdResolveBadgeText('designer.where.stop.moveUp', 'Move stop up');
  var moveDownLabel = tdResolveBadgeText('designer.where.stop.moveDown', 'Move stop down');
  // These two labels land in ATTRIBUTES, so they are escaped at the boundary
  // (a translated string is untrusted input like any other).
  var escAttr = (typeof tdEscapeHtml === 'function') ? tdEscapeHtml : function (s) { return String(s == null ? '' : s); };
  var editSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m4 16-.8 4.8L8 20l11-11a2.1 2.1 0 0 0-3-3L5 17"></path><path d="m14.5 7.5 2 2"></path></svg>';
  var moveSvg = function (d) {
    return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' + d + '"></path></svg>';
  };
  pill.innerHTML =
    '<span class="td-pill-ico" aria-hidden="true">⚑</span>' +
    '<span class="td-pill-wp">' + wpLabel + '</span>' +
    '<span class="td-pill-text">' + stopLabel + '</span>' +
    '<span class="td-stop-dist" data-bind="td-stop-dist" hidden></span>' +
    '<button type="button" class="td-pill-move td-pill-move--up" aria-label="' + escAttr(moveUpLabel) + '" title="' + escAttr(moveUpLabel) + '" data-move="up">' + moveSvg('m6 15 6-6 6 6') + '</button>' +
    '<button type="button" class="td-pill-move td-pill-move--down" aria-label="' + escAttr(moveDownLabel) + '" title="' + escAttr(moveDownLabel) + '" data-move="down">' + moveSvg('m6 9 6 6 6-6') + '</button>' +
    // The row ENDS in edit → remove, both parked at the right (user request
    // 2026-11-18: the ▸ marker was decoration where an action belonged). The
    // pencil needs no handler of its own: the pill's click opens the picker,
    // exactly like the start/end pencils, and only ✕ stops propagation.
    '<button type="button" class="td-pill-edit" aria-hidden="true" tabindex="-1" aria-label="' + escAttr(editStopLabel) + '">' + editSvg + '</button>' +
    '<button type="button" class="td-pill-remove" aria-label="' + removeStopLabel + '" data-remove="' + destId + '">✕</button>' +
    '<input type="hidden" id="' + destId + '" />';
  container.appendChild(pill);

  // Wire the pill click to open picker. The handler reads data-field
  // dynamically so tdRenumberExtraDestinations doesn't need to rebind.
  pill.addEventListener('click', function (ev) {
    if (ev.target && typeof ev.target.closest === 'function' && ev.target.closest('.td-pill-remove')) return;
    var field = pill.getAttribute('data-field');
    tdOpenLocationPicker(canvasEl, field);
  });

  // Wire the remove button. Defensive: some hosts (test sandboxes) may
  // expose created elements without a full querySelector surface.
  var removeBtn = (pill && typeof pill.querySelector === 'function') ? pill.querySelector('.td-pill-remove') : null;
  if (removeBtn) {
    removeBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      pill.remove();
      // Removing a stop changes the chain an inline route was derived from,
      // so the route goes with it (one rule, shared with tdSetField and the
      // end-point clear): otherwise the map card kept drawing the old line and
      // the WHERE pair kept offering Save for a route describing a stop the
      // user just deleted. Library routes (an id) are never touched.
      if (typeof tdInvalidateInlineRoute === 'function') tdInvalidateInlineRoute(canvasEl);
      tdRenumberExtraDestinations(canvasEl);
      // Removing a stop invalidates the Conditions Preview's selected
      // forecast location (a cleared 'destination-N' key must not linger)
      // — refresh the env card so the dropdown + weather follow the new
      // stop list (user report: preview not updated after clearing a
      // destination).
      if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
    });
  }

  // Reorder wiring: ONE handler per pill, reading the button's data-move so a
  // renumbered pill keeps working (the buttons are never rebuilt by
  // tdRenumberExtraDestinations — they move with their pill).
  var moveBtns = (pill && typeof pill.querySelectorAll === 'function') ? pill.querySelectorAll('.td-pill-move') : null;
  if (moveBtns && moveBtns.length) {
    for (var mb = 0; mb < moveBtns.length; mb++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var dir = (btn.getAttribute && btn.getAttribute('data-move') === 'up') ? -1 : 1;
          if (typeof tdMoveExtraStop === 'function') tdMoveExtraStop(canvasEl, pill, dir);
        });
      })(moveBtns[mb]);
    }
  }

  // Track extra destinations in state.
  var state = tdGetState();
  if (!state.destinations) state.destinations = [];
  state.destinations.push('');

  // Render the new pill immediately so it shows the correct placeholder.
  tdRenderLocationPills(canvasEl, state);
};;

globalThis.tdRenumberExtraDestinations = function tdRenumberExtraDestinations(canvasEl) {
  if (!canvasEl) return;
  var container = canvasEl.querySelector('#td-extra-dests');
  if (!container) return;
  var pills = container.querySelectorAll('.td-location-pill-extra');
  var state = tdGetState();
  var newDests = [];
  // Coords are keyed by the stop's SLOT (destination-<n>Lat/Lon), so removing
  // a stop must renumber those keys with it. Each pill records the slot it
  // currently represents in data-field / the hidden input's id; collect the
  // moves while renumbering, then rewrite the keys AFTER the loop — a shift
  // (2→1, 3→2) would otherwise clobber a key it still has to read.
  var coordMoves = [];
  for (var i = 0; i < pills.length; i++) {
    var num = i + 1;
    var input0 = pills[i].querySelector('input[type="hidden"]');
    var prev = String(pills[i].getAttribute('data-field') || '');
    if (!/^destination-\d+$/.test(prev) && input0 && /^td-dest-extra-\d+$/.test(String(input0.id || ''))) {
      prev = 'destination-' + String(input0.id).replace('td-dest-extra-', '');
    }
    var prevNum = parseInt(prev.replace('destination-', ''), 10);
    var textEl = pills[i].querySelector('.td-pill-text');
    if (textEl) textEl.textContent = tdResolveBadgeText('designer.where.stop.empty', 'Stop {n}').replace('{n}', String(num));
    var wpEl = pills[i].querySelector('.td-pill-wp');
    if (wpEl) wpEl.textContent = tdResolveBadgeText('designer.where.waypoint', 'Waypoint {n}').replace('{n}', String(num));
    pills[i].setAttribute('data-field', 'destination-' + num);
    var input = pills[i].querySelector('input[type="hidden"]');
    if (input) {
      input.id = 'td-dest-extra-' + num;
      newDests.push(input.value || '');
    }
    var remBtn = pills[i].querySelector('.td-pill-remove');
    if (remBtn) remBtn.setAttribute('data-remove', 'td-dest-extra-' + num);
    // The click handler on the pill reads data-field dynamically,
    // so we only need to update the attribute — no onclick reassignment.
    coordMoves.push({ from: isFinite(prevNum) && prevNum > 0 ? prevNum : num, to: num });
  }
  if (state) {
    var snapshot = [];
    var maxSlot = 0;
    for (var mi = 0; mi < coordMoves.length; mi++) {
      var fromSlot = coordMoves[mi].from;
      snapshot[fromSlot] = {
        lat: state['destination-' + fromSlot + 'Lat'],
        lon: state['destination-' + fromSlot + 'Lon'],
        name: state['destination-' + fromSlot + 'Name'],
      };
      if (fromSlot > maxSlot) maxSlot = fromSlot;
      if (coordMoves[mi].to > maxSlot) maxSlot = coordMoves[mi].to;
    }
    // Rewrite the whole range: a slot with a surviving pill takes its
    // snapshot, every slot above the new stop count (the removed ones) is
    // cleared so no stale coord can describe a stop that is gone.
    for (var slot = 1; slot <= maxSlot; slot++) {
      var source = null;
      for (var mj = 0; mj < coordMoves.length; mj++) {
        if (coordMoves[mj].to === slot) source = snapshot[coordMoves[mj].from];
      }
      if (source && typeof source.lat === 'number' && typeof source.lon === 'number') {
        state['destination-' + slot + 'Lat'] = source.lat;
        state['destination-' + slot + 'Lon'] = source.lon;
      } else {
        delete state['destination-' + slot + 'Lat'];
        delete state['destination-' + slot + 'Lon'];
      }
      // The display NAME is slot-keyed too (tdRenderLocationPills reads
      // destination-<n>Name), so it travels with the coords. Left behind, a
      // reordered stop would keep the label of the place it no longer is and
      // one stop's name would sit on another stop's position.
      if (source && source.name) state['destination-' + slot + 'Name'] = source.name;
      else delete state['destination-' + slot + 'Name'];
    }
    state.destinations = newDests;
  }
  // Re-render so the surviving pills show their NAMES again (not the
  // renumber placeholders) and the route-distance strip follows the new
  // stop list (user request: straight-line distance per leg + total).
  if (typeof tdRenderLocationPills === 'function') {
    try { tdRenderLocationPills(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  // The ends of the list have no move in one direction — hide those buttons
  // rather than leave dead controls beside the stops that DO move.
  if (typeof tdSyncStopMoveButtons === 'function') {
    try { tdSyncStopMoveButtons(canvasEl); } catch (_) { /* best-effort */ }
  }
};;

/* Move a stop one place up (-1) or down (+1) its route.
 *
 * The route is an ORDER, and the stops are the only part of it the user
 * sequences — so the order is editable where it is read. The move is a swap
 * with the neighbouring stop: nothing else changes place.
 *
 * Slot-keyed data follows the pill rather than the position it left: the
 * hidden input rides the node, and tdRenumberExtraDestinations rebuilds the
 * slot-keyed names + coords from the new DOM order (that is the ONE rule
 * shared with removal, so a swap and a delete can never disagree about which
 * coordinates belong to which stop). */
globalThis.tdMoveExtraStop = function tdMoveExtraStop(canvasEl, pill, dir) {
  if (!canvasEl || !pill || typeof canvasEl.querySelector !== 'function') return;
  if (dir !== -1 && dir !== 1) return;
  var container = canvasEl.querySelector('#td-extra-dests');
  if (!container || typeof container.insertBefore !== 'function') return;
  var pills = (typeof container.querySelectorAll === 'function')
    ? container.querySelectorAll('.td-location-pill-extra') : null;
  if (!pills || !pills.length) return;
  var idx = -1;
  for (var i = 0; i < pills.length; i++) {
    if (pills[i] === pill) { idx = i; break; }
  }
  if (idx < 0) return;
  var target = idx + dir;
  if (target < 0 || target >= pills.length) return;
  // Up: insert before the stop above. Down: insert before the stop two slots
  // down (i.e. after the one below), which swaps the pair.
  var ref = dir < 0 ? pills[target] : (pills[target].nextElementSibling || null);
  container.insertBefore(pill, ref);
  // An inline route was derived from the old sequence, so it goes with it —
  // otherwise the map card goes on drawing the order the user just corrected.
  // Library routes (an id) are never touched, same as removal.
  if (typeof tdInvalidateInlineRoute === 'function') tdInvalidateInlineRoute(canvasEl);
  if (typeof tdRenumberExtraDestinations === 'function') tdRenumberExtraDestinations(canvasEl);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
};;

/* Move the START or the END one place along the chain (user request
 * 2026-11-19: the node popover should move the start/end too, not just stops).
 *
 * A stop swaps with its neighbouring stop; an endpoint has no pill controls of
 * its own, because "start" means "first". So moving an endpoint SWAPS it with
 * the stop it trades places with: the start becomes that stop and the stop
 * becomes the start. Every slot-keyed fact travels together — the value, the
 * display NAME and both coordinates — the same rule
 * tdRenumberExtraDestinations applies to a reordered stop, so a moved endpoint
 * can never carry another place's position into a route or a forecast.
 *
 * Returns true only when the move happened (no stop to swap with = nothing).
 */
globalThis.tdMoveRouteEnd = function tdMoveRouteEnd(canvasEl, which, dir) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return false;
  if (which !== 'origin' && which !== 'destination') return false;
  if (dir !== -1 && dir !== 1) return false;
  // Nothing before the start, nothing after the end.
  if (which === 'origin' && dir !== 1) return false;
  if (which === 'destination' && dir !== -1) return false;
  var container = canvasEl.querySelector('#td-extra-dests');
  var pills = (container && typeof container.querySelectorAll === 'function')
    ? container.querySelectorAll('.td-location-pill-extra') : null;
  var count = pills ? pills.length : 0;
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (!state) return false;
  if (!count) {
    // NO STOP BETWEEN THE ENDPOINTS (user request 2026-11-19: "in this case it
    // should allow me to move left (it would swap the destination and the start
    // points)"). With nothing in between, the other END is the only neighbour
    // there is, so the move swaps the two ends — the same "this place is now the
    // start" meaning a stop swap carries, and the direction of travel reverses
    // with it. Both ends must carry coordinates: swapping a located end with an
    // empty slot would leave a route with no start to measure from.
    var _coord = function (v) {
      return v !== undefined && v !== null && v !== '' && isFinite(Number(v));
    };
    // destinationLat / destinationLon are the keys draft.mjs persists; a
    // `destLat` read answers undefined and silently refuses every real move.
    if (!_coord(state.originLat) || !_coord(state.originLon)
        || !_coord(state.destinationLat) || !_coord(state.destinationLon)) return false;
    var _ends = ['', 'Name', 'Lat', 'Lon'];
    for (var e = 0; e < _ends.length; e++) {
      var keyO = 'origin' + _ends[e];
      var keyD = 'destination' + _ends[e];
      var valO = state[keyO];
      var valD = state[keyD];
      if (valD === undefined) delete state[keyO]; else state[keyO] = valD;
      if (valO === undefined) delete state[keyD]; else state[keyD] = valO;
    }
    if (typeof tdInvalidateInlineRoute === 'function') tdInvalidateInlineRoute(canvasEl);
    if (typeof tdRenderLocationPills === 'function') {
      try { tdRenderLocationPills(canvasEl, state); } catch (_) { /* best-effort */ }
    }
    if (typeof tdScheduleInspectorRefresh === 'function') {
      try { tdScheduleInspectorRefresh(canvasEl); } catch (_) { /* best-effort */ }
    }
    return true;
  }
  var slot = (which === 'origin') ? 1 : count;
  var endPrefix = (which === 'origin') ? 'origin' : 'destination';
  var slotPrefix = 'destination-' + slot;
  var suffix = ['', 'Name', 'Lat', 'Lon'];
  for (var i = 0; i < suffix.length; i++) {
    var a = endPrefix + suffix[i];
    var b = slotPrefix + suffix[i];
    var av = state[a];
    var bv = state[b];
    // Absent stays absent: writing `undefined` would persist a key that reads
    // as a position the place does not have.
    if (bv === undefined) delete state[a]; else state[a] = bv;
    if (av === undefined) delete state[b]; else state[b] = av;
  }
  // The stops' rendering list mirrors the slot values, so it follows the swap.
  if (Array.isArray(state.destinations)) {
    var arrIdx = slot - 1;
    if (arrIdx >= 0 && arrIdx < state.destinations.length) {
      state.destinations[arrIdx] = state[slotPrefix] || '';
    }
  }
  // The chain changed, so a derived (inline) route no longer describes it.
  if (typeof tdInvalidateInlineRoute === 'function') tdInvalidateInlineRoute(canvasEl);
  if (typeof tdRenderLocationPills === 'function') {
    try { tdRenderLocationPills(canvasEl, state); } catch (_) { /* best-effort */ }
  }
  if (typeof tdScheduleInspectorRefresh === 'function') {
    try { tdScheduleInspectorRefresh(canvasEl); } catch (_) { /* best-effort */ }
  }
  return true;
};;

/* Hide the move that cannot happen: up on the first stop, down on the last. */
globalThis.tdSyncStopMoveButtons = function tdSyncStopMoveButtons(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var container = canvasEl.querySelector('#td-extra-dests');
  if (!container || typeof container.querySelectorAll !== 'function') return;
  var pills = container.querySelectorAll('.td-location-pill-extra');
  for (var i = 0; i < pills.length; i++) {
    var up = (typeof pills[i].querySelector === 'function') ? pills[i].querySelector('.td-pill-move--up') : null;
    var down = (typeof pills[i].querySelector === 'function') ? pills[i].querySelector('.td-pill-move--down') : null;
    if (up) up.hidden = i === 0;
    if (down) down.hidden = i === pills.length - 1;
  }
};;

// ── Intermediate-stop cap (v13) ─────────────────────────────────────────
// Stops go BETWEEN a start and an end point, so the stop builder is only
// meaningful once a destination exists — and the ceiling is deliberately
// low: fifteen intermediate stops is already a multi-day route, and the
// router's own 50-coordinate ceiling is far too generous to protect the
// user from an accidental 40-stop chain. The counted unit is an
// intermediate slot carrying COORDINATES: a named stop with no location
// cannot participate in routing, so it does not count, and
// origin/destination are structural — they never count at all.
var TD_STOP_SOFT_CAP = 12;
var TD_STOP_HARD_CAP = 15;
// Per-draft latch: the nudge fires once, not on every later stop.
var _tdStopSoftCapNoticed = false;

// Is there a destination to hang stops off? A stop is only part of a route
// when something ends it, so the Add-stop trigger stays hidden until the
// end point is real (a typed/picked value OR stored coordinates — the two
// shapes tdSetField writes depending on which picker path ran).
function _tdDestinationSet(st) {
  if (!st) return false;
  if (st.destination && String(st.destination).trim() !== '') return true;
  return typeof st.destinationLat === 'number' && typeof st.destinationLon === 'number';
}

function _tdStopHasCoords(st, key, entry) {
  function num(v) {
    if (typeof v === 'number') return isFinite(v);
    if (typeof v === 'string' && v.trim() !== '') return isFinite(Number(v));
    return false;
  }
  if (num(st[key + 'Lat']) && num(st[key + 'Lon'])) return true;
  return !!(entry && typeof entry === 'object' && num(entry.lat) && num(entry.lon));
}

// { count, soft, hard, atSoft, canAdd } for the current draft. Reads the
// same flat destination-<n>Lat/Lon keys (with the object entry as a fallback)
// that RouteUiHelpers.orderedTripPoints builds the chain from, so the count
// and the plotted route can never disagree about what a "stop" is.
globalThis.tdStopCapState = function tdStopCapState(state) {
  var st = (state && typeof state === 'object')
    ? state
    : ((typeof tdGetState === 'function') ? tdGetState() : null);
  var count = 0;
  if (st) {
    var stops = Array.isArray(st.destinations) ? st.destinations : [];
    for (var i = 0; i < stops.length; i++) {
      if (_tdStopHasCoords(st, 'destination-' + (i + 1), stops[i])) count++;
    }
  }
  return {
    count: count,
    soft: TD_STOP_SOFT_CAP,
    hard: TD_STOP_HARD_CAP,
    atSoft: count >= TD_STOP_SOFT_CAP,
    canAdd: count < TD_STOP_HARD_CAP,
    // The destination gate travels with the cap state so every caller
    // (road node refresh, click guard, the roadmap's own visibility, tests)
    // reads ONE condition.
    destSet: _tdDestinationSet(st),
    state: st
  };
};

// Drop every intermediate stop + its coordinates. The destination is the
// stop chain's anchor: with no end point the stops describe a route that no
// longer exists, so clearing the destination clears them too (user request)
// rather than leaving orphaned waypoints counted in the route.
globalThis.tdClearExtraStops = function tdClearExtraStops(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (state && state.destinations && state.destinations.length) {
    for (var i = 0; i < state.destinations.length; i++) {
      delete state['destination-' + (i + 1) + 'Lat'];
      delete state['destination-' + (i + 1) + 'Lon'];
    }
    state.destinations = [];
  }
  var container = canvasEl.querySelector('#td-extra-dests');
  if (container) {
    if (typeof container.replaceChildren === 'function') {
      container.replaceChildren();
    } else {
      try { while (container.firstChild) container.removeChild(container.firstChild); } catch (_) {}
      if (container._children) container._children.length = 0; // test sandbox
    }
  }
  _tdStopSoftCapNoticed = false;
  if (typeof tdRefreshAddStopCap === 'function') tdRefreshAddStopCap(canvasEl);
  if (typeof tdSyncStopMoveButtons === 'function') tdSyncStopMoveButtons(canvasEl);
};

// Reflect the cap on the road's Add-stop node + its own cap hint. Runs on wire,
// after every state change (removing a stop must re-enable the button), and
// when a stop is refused — the rule is the button's disabled state, and the
// click guard is the backstop.
//
// The separate "Stops go between start and end point." sentence is retired
// (user request): the gate below IS that rule — the trigger is hidden while
// there is no end point for a stop to belong between, and its accessible name
// carries the cap when there is — so the row no longer pays a line for copy
// about a control that may not be on screen.
globalThis.tdRefreshAddStopCap = function tdRefreshAddStopCap(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var cap = globalThis.tdStopCapState();
  // Add stop is the route road's last node now (user request 2026-11-18), so
  // the cap is applied THERE — one control, one gate.
  var btn = canvasEl.querySelector('#td-roadmap-add');
  var hint = canvasEl.querySelector('#td-stop-cap-hint');
  // Gate on the destination: without an end point a stop has nowhere to
  // belong, so the trigger is hidden outright rather than disabled (a
  // disabled button would imply "you could add one, but not yet").
  // The tail add node is RETIRED (user request 2026-11-18): with an end point a
  // stop after the destination makes no sense, and with NO end point the empty
  // end node already sets it — so it has nothing left to do and must never
  // appear on hover.
  var destSet = _tdDestinationSet(cap.state);
  if (btn) {
    btn.hidden = true;
    btn.disabled = true;
    btn.setAttribute('aria-disabled', 'true');
  }
  if (hint && !destSet) {
    hint.hidden = true;
    hint.textContent = '';
  }
  if (!destSet) return;
  if (btn) {
    btn.disabled = !cap.canAdd;
    btn.setAttribute('aria-disabled', cap.canAdd ? 'false' : 'true');
    var label = cap.canAdd
      ? tdResolveBadgeText('designer.where.addStop', 'Add stop')
      : tdResolveBadgeText('designer.where.stopCapHardAria', 'Maximum stops reached');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  }
  if (hint) {
    if (!cap.canAdd) {
      hint.textContent = tdResolveBadgeText('designer.where.stopCapHard', 'Maximum {n} route stops.')
        .replace('{n}', String(cap.hard));
      hint.hidden = false;
    } else if (cap.atSoft) {
      hint.textContent = tdResolveBadgeText('designer.where.stopCapSoft',
        'Many stops — consider splitting this into two days.');
      hint.hidden = false;
    } else {
      hint.hidden = true;
      hint.textContent = '';
    }
  }
};;

function _tdStopCapToast(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    window.globalShowToast(tdResolveBadgeText(key, fallback), 'warn');
  }
}

globalThis.tdWireAddStop = function tdWireAddStop(canvasEl) {
  // The trigger is a static node of #td-route-roadmap, so it survives every
  // road re-render and is bound exactly once here.
  var addStopBtn = canvasEl.querySelector('#td-roadmap-add');
  if (addStopBtn) {
    addStopBtn.addEventListener('click', function () {
      // Gate first: no destination, no stop slot (the button is hidden in
      // that state — this is the backstop for a stale render).
      var cap = globalThis.tdStopCapState();
      // No end point yet: this tail IS the end of the road, so the place the
      // user picks becomes the destination (user request 2026-11-18).
      if (!_tdDestinationSet(cap.state)) {
        canvasEl._tdInsertStopAt = 0;
        if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
        return;
      }
      // Cap second: the picker must not open for a stop that cannot be added.
      if (!cap.canAdd) {
        _tdStopCapToast('designer.where.stopCapHardToast',
          'Maximum 15 route stops. Remove one or split the route.');
        globalThis.tdRefreshAddStopCap(canvasEl);
        return;
      }
      if (cap.atSoft && !_tdStopSoftCapNoticed) {
        _tdStopSoftCapNoticed = true;
        _tdStopCapToast('designer.where.stopCapSoft',
          'Many stops — consider splitting this into two days.');
      }
      // A direct Add stop appends: any gap the user tapped earlier is no
      // longer the target, so the pending insert is dropped here.
      canvasEl._tdInsertStopAt = 0;
      // Add-stop flow (user request): the trigger opens the Set-stop
      // location picker for the NEXT stop slot instead of appending an
      // empty pill. The pill only materializes once a valid location is
      // confirmed (tdSetField creates it on apply), so the WHERE section
      // never shows a dangling empty stop.
      var container = canvasEl.querySelector('#td-extra-dests');
      var childCount = (container && ((container.children && container.children.length) || (container._children && container._children.length) || 0)) || 0;
      tdOpenLocationPicker(canvasEl, 'destination-' + (childCount + 1));
    });
  }
  // The applied route's map shortcut (user request 2026-11-19: "we need a
  // shortcut so we can see the route in the map modal view"). The road shows the
  // ORDER; the line, tiles and elevation live in the map modal — so this opens
  // that same fullscreen surface (tdOpenRouteInMap) with the applied route
  // already in it, instead of making the user find the Map panel.
  var viewMapBtn = canvasEl.querySelector('#td-route-view-map');
  if (viewMapBtn && !viewMapBtn._tdWired) {
    viewMapBtn._tdWired = true;
    viewMapBtn.addEventListener('click', function () {
      var st = (typeof tdGetState === 'function') ? tdGetState() : null;
      // A MANUAL chain publishes NO route handle — `_tdRoute` belongs to a
      // calculated/applied line, and `st.route` is cleared on purpose — so
      // requiring one made this control a dead tap for exactly the trips that
      // draw their own chain (user report 2026-11-19: "I tap here and nothing
      // happens"). The manual record is a route too; tdOpenRouteInMap resolves
      // which source to show, so the handler just hands over what exists.
      var route = canvasEl._tdRoute || (st && st.route) || canvasEl._tdManualRoute || null;
      if (typeof tdOpenRouteInMap === 'function') {
        try { tdOpenRouteInMap(canvasEl, route, { readOnly: true }); } catch (_) { /* stays here */ }
      }
    });
  }
};;

// ADD A STOP IN A GAP (user request 2026-11-18: "allow me to add stops in
// between start and destination as well"). The picker only creates the NEXT
// slot, so the request records where the stop belongs and the pill row moves
// the newcomer into place once it materializes — the move button is the ONE
// reorder implementation, so this clicks it like the node menu does.
globalThis.tdInsertRouteStop = function tdInsertRouteStop(canvasEl, at) {
  if (!canvasEl) return;
  var cap = globalThis.tdStopCapState();
  // No end point yet: the gap the user tapped IS the end of the road, so the
  // tap sets the END location instead of refusing (user request 2026-11-18:
  // "if no end point is set ... this would become the end location when set").
  if (!cap.destSet) {
    canvasEl._tdInsertStopAt = 0;
    canvasEl._tdInsertStopBase = 0;
    if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
    globalThis.tdRefreshAddStopCap(canvasEl);
    return;
  }
  if (!cap.canAdd) {
    _tdStopCapToast('designer.where.stopCapHardToast',
      'Maximum 15 route stops. Remove one or split the route.');
    globalThis.tdRefreshAddStopCap(canvasEl);
    return;
  }
  var container = canvasEl.querySelector('#td-extra-dests');
  var childCount = (container && ((container.children && container.children.length)
    || (container._children && container._children.length) || 0)) || 0;
  // The index is a FILLED-sequence position: 0 is the start, so a stop inserted
  // at `at` becomes stop #(at-1) (0-based) once it exists.
  canvasEl._tdInsertStopAt = Number(at) || 0;
  canvasEl._tdInsertStopBase = childCount;
  tdOpenLocationPicker(canvasEl, 'destination-' + (childCount + 1));
};

globalThis.tdApplyPendingStopInsert = function tdApplyPendingStopInsert(canvasEl) {
  if (!canvasEl) return;
  var at = Number(canvasEl._tdInsertStopAt) || 0;
  if (at <= 0) return;
  // A move renumbers the row and re-renders the pills, and that render calls
  // this function again. Without a latch the moves re-enter each other and the
  // chain is shuffled until the guard runs out (user report 2026-11-18: a stop
  // added between Ciudad Real and ermita landed after ermita, and ermita's own
  // place was lost — the road then showed "Stop {n}" where it should be).
  if (canvasEl._tdInsertBusy) return;
  var container = canvasEl.querySelector('#td-extra-dests');
  if (!container || typeof container.querySelectorAll !== 'function') return;
  var pills = container.querySelectorAll('.td-location-pill');
  var base = Number(canvasEl._tdInsertStopBase) || 0;
  // Nothing new yet (the picker is still open) — keep waiting.
  if (pills.length <= base) return;
  var targetStop = Math.max(0, at - 1);
  // The NEWCOMER is the pill the picker just appended, and it is the only node
  // this function may move. The old loop compared the LIST LENGTH against the
  // target, which never went false once the newcomer reached its gap — so it
  // went on clicking move-up on whatever sat last and reordered stops the user
  // had already placed.
  var mover = pills[pills.length - 1] || null;
  canvasEl._tdInsertBusy = true;
  try {
    var guard = 0;
    while (mover && guard++ < 32) {
      pills = container.querySelectorAll('.td-location-pill');
      var idx = -1;
      for (var i = 0; i < pills.length; i++) {
        if (pills[i] === mover) { idx = i; break; }
      }
      // Already in the gap the user tapped (or the pill is gone) — stop here.
      if (idx < 0 || idx <= targetStop) break;
      var up = (typeof mover.querySelector === 'function') ? mover.querySelector('.td-pill-move--up') : null;
      if (!up) break;
      if (typeof up.click === 'function') {
        up.click();
      } else if (up._clickHandlers && up._clickHandlers.click) {
        up._clickHandlers.click.forEach(function (fn) { fn({}); });
      } else {
        break;
      }
    }
  } finally {
    canvasEl._tdInsertBusy = false;
    canvasEl._tdInsertStopAt = 0;
    canvasEl._tdInsertStopBase = 0;
  }
};

globalThis.tdWireWhere = function tdWireWhere(canvasEl) {
  if (!canvasEl) return;
  tdWireLocationPills(canvasEl);
  tdWireAddStop(canvasEl);
  // Initial cap state for a restored draft (a draft saved at the ceiling
  // must come back with the button disabled).
  if (typeof tdRefreshAddStopCap === 'function') tdRefreshAddStopCap(canvasEl);
  tdWireRouteBar(canvasEl);
  tdAutoDetectOrigin(canvasEl);
  // Offline-map cache readiness (offline-map §12.5): wire the banner's
  // Download/dismiss actions and run an initial check. Re-checks on trip
  // changes via the state-change subscriber (mount.mjs) which calls
  // tdRefreshCacheReadiness + resets the dismiss latch.
  if (typeof tdWireCacheReadiness === 'function') {
    try { tdWireCacheReadiness(canvasEl); } catch (_) { /* best-effort */ }
  }
  if (typeof tdRefreshCacheReadiness === 'function') {
    try { tdRefreshCacheReadiness(canvasEl); } catch (_) { /* best-effort */ }
  }
};;

globalThis.tdOpenCustomPackPanel = function tdOpenCustomPackPanel(canvasEl) {
  var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function') ? document : null;
  if (!root) return;
  var backdrop = root.querySelector('#td-custom-pack-backdrop');
  var panel = root.querySelector('#td-custom-pack-panel');
  if (!panel) return;
  var state = tdGetState();
  // The 🗑️ delete action only makes sense when a definition already exists.
  var deleteBtn = panel.querySelector('#td-custom-pack-delete');
  if (deleteBtn) deleteBtn.hidden = !(typeof tdHasCustomActivity === 'function' && tdHasCustomActivity());
  var nameInput = panel.querySelector('#td-custom-name-input');
  if (nameInput) nameInput.value = state.customActivityName || '';
  
  var intensity = state.customIntensity || 'mod';
  var opts = panel.querySelectorAll('#td-custom-intensity-panel .td-int-opt');
  for (var i = 0; i < opts.length; i++) {
    var isCurrent = opts[i].getAttribute('data-intensity') === intensity;
    opts[i].classList.toggle('td-active', isCurrent);
    opts[i].setAttribute('aria-checked', String(isCurrent));
  }
  
  if (backdrop) backdrop.hidden = false;
  panel.hidden = false;
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
  if (nameInput) setTimeout(function () { try { nameInput.focus(); } catch (_) {} }, 100);
};;

globalThis.tdCloseCustomPackPanel = function tdCloseCustomPackPanel(canvasEl) {
  var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function') ? document : null;
  if (!root) return;
  var backdrop = root.querySelector('#td-custom-pack-backdrop');
  var panel = root.querySelector('#td-custom-pack-panel');
  if (panel) {
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    setTimeout(function () { panel.hidden = true; }, 300);
  }
  if (backdrop) backdrop.hidden = true;
};;

globalThis.tdWireCustomPackPanel = function tdWireCustomPackPanel(canvasEl) {
  var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function') ? document : null;
  if (!root) return;
  // The header ✕ is the ONE dismiss control (the footer's Cancel button was
  // removed — two ways to cancel in one panel is a choice nobody needs).
  var closeBtn = root.querySelector('#td-custom-pack-close');
  var saveBtn = root.querySelector('#td-custom-pack-save');
  var deleteBtn = root.querySelector('#td-custom-pack-delete');
  var backdrop = root.querySelector('#td-custom-pack-backdrop');
  
  if (closeBtn) closeBtn.addEventListener('click', function () { tdCloseCustomPackPanel(canvasEl); });
  if (backdrop) backdrop.addEventListener('click', function () { tdCloseCustomPackPanel(canvasEl); });

  // 🗑️ Delete the custom-activity definition (confirm first — the dialog
  // escStr()s its message, so pass plain text, never pre-escaped HTML).
  if (deleteBtn) {
    deleteBtn.addEventListener('click', function () {
      var curState = tdGetState();
      var label = ((curState && curState.customActivityName) || '').trim() || tdResolveBadgeText('designer.what.customActivity', 'Custom activity');
      var doDelete = function () {
        tdDeleteCustomActivity(canvasEl);
        tdCloseCustomPackPanel(canvasEl);
        var stAfter = tdGetState();
        tdRefreshCompletion(canvasEl, stAfter);
        tdScheduleInspectorRefresh(canvasEl);
      };
      if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: tdResolveBadgeText('designer.what.customDeleteTitle', 'Delete custom activity?'),
          message: tdResolveBadgeText('designer.what.customDeleteMsg', 'Remove \u201C{name}\u201D? Hydration, energy, and gear calculations will fall back to the standard activity profiles.').replace('{name}', label),
          confirmLabel: tdResolveBadgeText('designer.what.customDeleteConfirm', 'Delete activity'),
          cancelLabel: tdResolveBadgeText('designer.action.cancel', 'Cancel'),
          type: 'danger',
          onConfirm: doDelete
        });
      } else {
        doDelete();
      }
    });
  }

  var intensityOpts = root.querySelectorAll('#td-custom-intensity-panel .td-int-opt');
  for (var i = 0; i < intensityOpts.length; i++) {
    (function (opt) {
      opt.addEventListener('click', function () {
        for (var j = 0; j < intensityOpts.length; j++) {
          intensityOpts[j].classList.remove('td-active');
          intensityOpts[j].setAttribute('aria-checked', 'false');
        }
        opt.classList.add('td-active');
        opt.setAttribute('aria-checked', 'true');
      });
    })(intensityOpts[i]);
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', function () {
      var nameInput = root.querySelector('#td-custom-name-input');
      var activeOpt = root.querySelector('#td-custom-intensity-panel .td-int-opt.td-active');
      var name = nameInput ? nameInput.value.trim() : '';
      var intensity = activeOpt ? activeOpt.getAttribute('data-intensity') : 'mod';
      var customNameVal = name || 'Custom activity';
      tdApplyCustomActivity(canvasEl, name, intensity);
      
      if (canvasEl && typeof canvasEl.querySelectorAll === 'function') {
        var activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
        for (var k = 0; k < activityOpts.length; k++) {
          activityOpts[k].setAttribute('aria-checked', 'false');
        }
        var customOpt = canvasEl.querySelector('.td-activity-opt-custom');
        if (customOpt) customOpt.setAttribute('aria-checked', 'true');
        
        var inlinePack = canvasEl.querySelector('#td-custom-pack');
        if (inlinePack) inlinePack.hidden = false;
        
        var inlineName = canvasEl.querySelector('#td-custom-name');
        if (inlineName) inlineName.value = customNameVal;
      }
      
      tdCloseCustomPackPanel(canvasEl);
      var curState = tdGetState();
      tdRefreshCompletion(canvasEl, curState);
      tdScheduleInspectorRefresh(canvasEl);
      // A definition now exists → surface the delete action on reopen.
      if (deleteBtn) deleteBtn.hidden = !(typeof tdHasCustomActivity === 'function' && tdHasCustomActivity());
    });
  }
};;

globalThis.tdWireWho = function tdWireWho(canvasEl) {
  tdRenderCrewMembers(canvasEl);
};;

globalThis.tdWireDetailPills = function tdWireDetailPills(canvasEl) {
  if (!canvasEl) return;
  var distPickBtn = canvasEl.querySelector('#td-distance-pick-btn');
  if (distPickBtn) {
    distPickBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      tdToggleDetailPopover(canvasEl);
    });
  } else {
    var distPill = canvasEl.querySelector('#td-distance-pill');
    if (distPill) {
      distPill.addEventListener('click', function () {
        tdToggleDetailPopover(canvasEl);
      });
    }
  }
  var distInput = canvasEl.querySelector('#td-distance-km-input');
  if (distInput && !distInput._tdDistWired) {
    distInput._tdDistWired = true;
    var commit = function () {
      var raw = String(distInput.value || '').trim().replace(',', '.');
      var km = raw === '' ? 0 : parseFloat(raw);
      if (!isFinite(km) || km < 0) return;
      var s2 = tdGetState();
      // THE FIELD IS PREFILLED WITH THE DERIVED DISTANCE, so a plain focus + blur
      // (no edit at all) must not freeze it as a manual answer: only a number
      // that differs from the route's own reading is the reader's decision.
      var derivedKm = (typeof tdTripDistanceLabel === 'function'
        && typeof tdTripDistanceLabel.km === 'function')
        ? Math.max(0, Number(tdTripDistanceLabel.km(s2)) || 0) : 0;
      s2.distance = km;
      s2.distanceSource = (km > 0 && Math.abs(km - derivedKm) > 0.05) ? 'manual' : '';
      tdRefreshDetailPillLabels(canvasEl);
      tdScheduleInspectorRefresh(canvasEl);
    };
    distInput.addEventListener('change', commit);
    distInput.addEventListener('blur', commit);
  }
  // Elevation gain (metric-pill): picker button opens popover; input commits ascent (m).
  var elevPickBtn = canvasEl.querySelector('#td-elevation-pick-btn');
  if (elevPickBtn) {
    elevPickBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      tdToggleElevationPopover(canvasEl);
    });
  } else {
    var elevPill = canvasEl.querySelector('#td-elevation-pill');
    if (elevPill) {
      elevPill.addEventListener('click', function () { tdToggleElevationPopover(canvasEl); });
    }
  }
  var elevInput = canvasEl.querySelector('#td-elevation-m-input');
  if (elevInput && !elevInput._tdElevWired) {
    elevInput._tdElevWired = true;
    var commitElev = function () {
      var raw = String(elevInput.value || '').trim().replace(',', '.');
      if (raw === '') {
        var s0 = tdGetState(); s0.ascent = 0; s0.ascentSet = false;
        tdRefreshDetailPillLabels(canvasEl); tdScheduleInspectorRefresh(canvasEl);
        return;
      }
      var m = parseFloat(raw);
      if (!isFinite(m) || m < 0) return;
      var s2 = tdGetState();
      s2.ascent = m;
      s2.ascentSet = true;
      tdRefreshDetailPillLabels(canvasEl);
      tdScheduleInspectorRefresh(canvasEl);
    };
    elevInput.addEventListener('change', commitElev);
    elevInput.addEventListener('blur', commitElev);
  }
  // The ✨ Triggers control moved into this section (user request). Its wiring
  // is the one in triggers.mjs (by id); it is called from here as well as from
  // the summary refresh so it is live the moment the section renders.
  if (typeof tdWireTriggers === 'function') tdWireTriggers(canvasEl);
};;

globalThis.tdWireDetails = function tdWireDetails(canvasEl) {
  if (!canvasEl) return;

  // Trip name input — update state.tripName on input
  var nameInput = canvasEl.querySelector('#td-trip-name');
  if (nameInput) {
    var state = tdGetState();
    if (state.tripName) nameInput.value = state.tripName;
    nameInput.addEventListener('input', function () {
      // User typed a name → auto-naming is allowed again (Reset suppression ends).
      globalThis.tdAutoNameDisabled = false;
      state.tripName = nameInput.value.trim();
      // Explicit user intent — the archive + PDF export may treat this as
      // the real trip name (unlike the auto-generated placeholder).
      state.tripNameAuto = false;
      tdScheduleInspectorRefresh(canvasEl);
    });
  }

  // Notes textarea — update state.notes on input
  var notesInput = canvasEl.querySelector('#td-notes');
  if (notesInput) {
    var state = tdGetState();
    if (state.notes) notesInput.value = state.notes;
    notesInput.addEventListener('input', function () {
      state.notes = notesInput.value.trim();
      tdScheduleInspectorRefresh(canvasEl);
    });
  }

  // Distance + Pack Weight — canonical pickers in pill + popover form
  // (mockup pattern, same as the 📐 Start & End range pill): the Details
  // section shows compact pills; tapping one opens a popover with the
  // full picker (Cancel / Confirm footer — Confirm is authoritative).
  tdWireDetailPills(canvasEl);
  tdRefreshDetailPillLabels(canvasEl);
};;

globalThis.tdWireSectionHeaders = function tdWireSectionHeaders(canvasEl) {
  if (!canvasEl) return;
  // Retire the legacy per-section collapse keys. The preset-first flow
  // requires a fresh plan to be fully collapsed; older builds restored
  // these keys on mount, which could resurrect a previous session's
  // expanded sections. Clear them once so the residue is inert.
  try {
    if (typeof localStorage !== 'undefined') {
      for (var k = 0; k < TD_FORM_SECTION_IDS.length; k++) {
        var secEl = canvasEl.querySelector(TD_FORM_SECTION_IDS[k]);
        var secId = secEl && secEl.getAttribute ? secEl.getAttribute('id') : null;
        if (secId) {
          localStorage.removeItem('td_sec_' + secId + '_collapsed');
        }
      }
    }
  } catch (_) {}
  var headers = canvasEl.querySelectorAll('.td-form-section .sec-h');
  for (var i = 0; i < headers.length; i++) {
    var section = headers[i].closest('.td-form-section');
    (function (hdr, section) {
      // Initial aria-expanded must match the card's collapsed class (the
      // templates render a default; the When section mounts expanded).
      if (typeof hdr.setAttribute === 'function') {
        hdr.setAttribute('aria-expanded', section.classList.contains('collapsed') ? 'false' : 'true');
      }
      // A real control INSIDE the header owns its own activation: the When
      // header's past-start Fix pill would otherwise toggle the section as well
      // as fix the start (mouse click AND Enter/Space, both of which bubble from
      // the focused button). Same rule the Conditions card's toggle header uses
      // (`closest('button')`), so a header may host an action instead of being
      // the only thing a user can press.
      var onHeaderControl = function (e) {
        return !!(e && e.target && typeof e.target.closest === 'function' && e.target.closest('button'));
      };
      hdr.addEventListener('click', function (e) {
        if (onHeaderControl(e)) return;
        tdToggleFormSection(canvasEl, section);
      });
      // Keyboard toggle (a11y): the header is a role=button with
      // tabindex=0, so Enter/Space must do what a click does. Same
      // pattern as the presets-banner toggle and the location pills.
      hdr.addEventListener('keydown', function (e) {
        if (onHeaderControl(e)) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          tdToggleFormSection(canvasEl, section);
        }
      });
      // Whole-card toggle (collapsed only): the entire section card is a tap
      // target to expand — clicks on its padding/gap area included, not just
      // the narrow header row. The header already handles its own row, so
      // skip clicks inside it to avoid a double toggle; expanded cards keep
      // header-only toggling (the body holds interactive controls).
      section.addEventListener('click', function (e) {
        if (!section.classList.contains('collapsed')) return;
        if (e.target && e.target.closest && e.target.closest('.sec-h')) return;
        tdToggleFormSection(canvasEl, section);
      });
    })(headers[i], section);
  }
};;
