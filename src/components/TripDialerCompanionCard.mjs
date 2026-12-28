/**
 * TripDialerCompanionCard.mjs
 * Canonical Trip Dialer Companion card for the Briefing side panel.
 * 
 * Provides:
 * - 5-Micro-Pillars status dot radar (Route, Weather, Gear, Pitch, SOS)
 * - Executive Blocker & Milestone synthesis
 * - Departs / Timeline countdown
 * - Active Crew & Packed Gear telemetry
 *
 * NO `import` HERE, AND THAT IS LOAD-BEARING. This file is an INLINED `.mjs`
 * include in `src/views/index-shell.html`, and `server/build-legacy-pipeline.js`
 * strips every `import` line out of an inlined include. The import that used to
 * sit at the top of this file (`../services/TrailProgress.mjs`) was therefore
 * removed from the built bundle while the body kept calling `buildTrailProgress`
 * / `waypointId` / `composeReturnProjection` — every on-trail progress and
 * return-projection row below silently vanished in the served app (each call is
 * inside a try/catch that answers null), while the source and its tests stayed
 * green. `TrailProgress.mjs` is now included at index-shell.html immediately
 * ABOVE this file in the same module block, so its `export function`s become
 * shared top-level functions this file closes over. Moving either line breaks
 * that: see `npm run audit:inlined-imports`.
 */

export function computeCompanionReadiness(draft, gear, env) {
  // While the trip is RUNNING the Route pillar is not a gate — it is a fact.
  // `startPassed` is true by definition for a trip in progress, so leaving the
  // pillar scored turned "Start date passed — update it" into the top blocker
  // on a trip that is happening, and that blocker is a real button wired to
  // tdFixPastStart() — which rewrites startDate to now + 5 min. One tap
  // re-anchored the window of the trip the user was standing in (audit).
  // `na` (not "done") is the honest answer: the pillar leaves the denominator
  // instead of pretending a past start is a completed check, so the demoted
  // pre-trip line counts only the pillars that still mean something.
  var onTrail = !!(env && env.onTrail);
  var isPluginEnabled = (env && env.isPluginEnabled) || (function (pid) {
    try {
      if (typeof window !== 'undefined' && typeof window._isPluginEnabled === 'function') {
        return window._isPluginEnabled(pid);
      }
    } catch (_) {}
    return true;
  });

  var startPassed = false;
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) startPassed = true;
    }
  } catch (_) {}

  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var wData = env && env.weatherData;
  var wind = env && env.peakWind;
  var contact = (env && env.emergencyContact) || {};
  var hazNeedAck = env && env.hazardsNeedAck;
  // Both fall back to the canonical AT readers when the host did not supply
  // them, so a caller that only fills the old env shape still gets the fix.
  var weatherNeedsReview = (env && typeof env.weatherNeedsReview === 'boolean') ? env.weatherNeedsReview : _weatherNeedsReview();
  var gearNeedsConfirm = (env && typeof env.gearNeedsConfirm === 'boolean') ? env.gearNeedsConfirm : _gearNeedsConfirm();
  var gearConfirmed = (env && typeof env.gearConfirmed === 'boolean') ? env.gearConfirmed : _gearPackConfirmed();
  // The PITCH pillar is overnight-only — there is no campsite on a four-hour
  // day fastpack, which is also why the rail hides the Pitch Guide for one.
  // The host may state it; otherwise it reads the canonical seam (GearPackCore
  // `_tripShapeFacts`), so the card cannot quietly disagree with the Trip
  // Dialer's own readiness over the same trip. Fails CLOSED: no bridge ⇒ not
  // an overnight trip ⇒ no pitch pillar, which is the safe direction.
  var overnightTrip = (env && typeof env.overnight === 'boolean') ? env.overnight : _overnightTrip(draft);
  var pitchApplies = isPluginEnabled('pitch') && overnightTrip;

  // Pillar order IS the blocker priority: route → weather → gear → pitch → sos,
  // matching the compact widget's readiness order and the order the radar
  // renders below. Diverging here is what made the card name a different
  // blocker than the Trip Dialer widget for the same trip (audit 2026-09).
  var pillars = [
    // Route keeps the same pillar icon as the compact widget and the Full
    // panel's rows. Use a stroke SVG (not an emoji) for consistent rendering.
    { key: 'route', icon: (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRoute || ((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgMap || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 3 3 5.5v15L9 18l6 3 6-2.5v-15L15 6 9 3z"></path><path d="M9 3v15"></path><path d="M15 6v15"></path></svg>'), label: _tdccT('dashboard.widget.tripDialerCompanion.pillarRoute', 'Start date passed — update it'), done: hasRoute && !startPassed, na: onTrail },
    { key: 'weather', icon: (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgCloudSun || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="M3 12h2"></path><path d="m4.93 19.07 1.41-1.41"></path><path d="M17 17a4 4 0 0 0 0-8 5 5 0 0 0-9.7 1.5A3.5 3.5 0 0 0 8 17z"></path></svg>'), label: hazNeedAck
        ? _tdccT('dashboard.widget.tripDialerCompanion.pillarHazards', 'Review serious hazards')
        : (weatherNeedsReview
            ? _tdccT('dashboard.widget.tripDialerCompanion.pillarWeatherReview', 'Review the weather warnings')
            : _tdccT('dashboard.widget.tripDialerCompanion.pillarWeather', 'Review the forecast')),
      // RED hazards escalate the blocker line (user request). Set on the
      // pillar so the renderer reads the verdict rather than re-deriving
      // hazardsNeedAck — the panel's fallback renderer and this card are the
      // same question and must not answer it twice.
      critical: !!hazNeedAck,
      // Forecast LOADED is not forecast REVIEWED. All three must hold: the
      // payload arrived, no red hazard is unacknowledged, and the conditions
      // step itself is satisfied (confirmed, or nothing to confirm).
      done: !!wData && !hazNeedAck && !weatherNeedsReview, na: !isPluginEnabled('weather') },
    { key: 'gear', icon: '🎒', label: (gear && gear.total > 0
        ? (gearNeedsConfirm
            ? _tdccT('dashboard.widget.tripDialerCompanion.pillarGearConfirm', '{packed} of {total} packed — confirm the pack', { packed: gear.packed, total: gear.total })
            : _tdccT('dashboard.widget.tripDialerCompanion.pillarGearPacked', '{packed} of {total} gear packed', { packed: gear.packed, total: gear.total }))
        : _tdccT('dashboard.widget.tripDialerCompanion.pillarGearPack', 'Pack your checklist')),
      // CONFIRMED settles the pillar. Packed is not confirmed — the pack's
      // Confirm bar sets packedComplete — but once the user HAS confirmed, the
      // tick count stops being a readiness question: a confirmed 16-of-18 pack
      // kept rendering as the top blocker ("16 of 18 gear packed →") over a
      // pack the user had already signed off (user report 2026-11). Any
      // checklist mutation clears packedComplete again (GearPackCore), so the
      // confirmation cannot outlive the pack it described. Before a
      // confirmation the old rule stands: every box ticked is not confirmed.
      done: !!(gear && gear.total > 0) && (gearConfirmed || (gear.packed === gear.total && !gearNeedsConfirm)), na: !isPluginEnabled('gearManager') },
    { key: 'pitch', icon: '🏕️', label: wind != null
        ? _tdccT('dashboard.widget.tripDialerCompanion.pillarPitchWind', 'Wind {wind} km/h at camp', { wind: wind })
        : _tdccT('dashboard.widget.tripDialerCompanion.pillarPitch', 'Verify camp pitch'), done: wind != null && wind <= 20, na: !pitchApplies },
    // The SOS pillar is a TRAVEL HELPER capability: the contact it reads and the
    // editor its blocker opens both belong to that plugin. With the plugin off
    // the pillar is n/a — it stops counting against readiness and stops being a
    // blocker the user can never clear (user report 2026-11).
    { key: 'sos', icon: '📡', label: _tdccT('dashboard.widget.tripDialerCompanion.pillarSos', 'Set an emergency contact'), done: !!(contact.name || contact.phone), na: !isPluginEnabled('travelHelper') }
  ];

  var done = 0, pending = 0, blocker = null, open = [];
  for (var i = 0; i < pillars.length; i++) {
    if (pillars[i].na) continue;
    // The on-trail card demotes readiness to ONE quiet line, and a bare count
    // there told the user that something was outstanding without ever saying
    // what (user report). The same pass that counts them collects their
    // labels, in blocker-priority order, so that line can NAME them from the
    // one place the count, the dots and the blocker already come from.
    if (pillars[i].done) done++; else { pending++; open.push(pillars[i]); }
  }
  var pct = (done + pending) === 0 ? 0 : Math.round((done / (done + pending)) * 100);
  for (var b = 0; b < pillars.length && !blocker; b++) {
    if (!pillars[b].na && !pillars[b].done) blocker = pillars[b];
  }

  // The radar map is DERIVED from the same `pillars` array that picks the
  // blocker, so the dots and the blocker line can never disagree.
  //
  // It used to be a second, hand-written copy of every rule above — which is
  // why fixing the `pillars` array alone changed the blocker text but left the
  // radar dots green (user report: the card showed 100% Ready with five green
  // dots while warnings and a pack confirm were still outstanding). Two
  // implementations of one rule is the defect; there is now one.
  //
  // `na` (plugin disabled) maps to true, matching the loop above: a pillar that
  // does not apply is never counted as pending.
  var pillarMap = {};
  for (var k = 0; k < pillars.length; k++) {
    pillarMap[pillars[k].key] = pillars[k].na ? true : pillars[k].done;
  }

  return {
    pct: pct,
    blocker: blocker,
    pillars: pillarMap,
    // How many applicable pillars are still outstanding. The pill needs this
    // to stop over-claiming (see below); the radar cannot: a `na` pillar is
    // neither done nor pending, so counting them would over-state the work.
    pending: pending,
    // The applicable pillars that are still outstanding, in priority order,
    // each carrying its own key/icon/label. The demoted on-trail line names
    // the checks from THIS list, so the names, the count and the blocker can
    // never disagree about what is open.
    open: open,
    total: done + pending,
    // Whether the pitch pillar counted at all. The radar is DERIVED from this
    // verdict, so the dot set has to be able to ask it here rather than
    // re-deriving the trip shape a second time (which is how a dot would end
    // up drawn for a pillar the verdict had already excluded).
    pitchApplies: pitchApplies,
    overnight: overnightTrip
  };
}

// Blockers that NAME THEIR REMEDY are controls, not sentences. The verdict's
// own copy tells the user what to do — "Start date passed — update it",
// "Set an emergency contact" — so a plain <div> made the card state a repair
// it would not perform, while the real control for the same repair sat in the
// Trip Dialer widget ("⏰ Actualizar Inicio"). Any blocker with a single
// destination renders as a real <button> that goes there; the rest keep the
// plain line, because "Add a route" / "Review the forecast" have no single
// editor and a button that opens the panel you are already inside is a
// control that lies.
//
// ONE owner for the action too. The card is rendered by TWO hosts (the
// Briefing panel and the Active Trip summary), each with its own delegated
// click handler, so a per-host switch on the action name is how the two would
// drift — and the Active Trip copy had no handler at all, so a button there
// would have bubbled to the card's own activation and opened the Trip Dialer
// over the top of the editor it promised. `runBlockerAction` is asked by both.
// The on-trail controls, for the same reason BLOCKER_ACTIONS exists: see the
// TRAIL_ACTIONS block below for what each one opens.
var TRAIL_ACTIONS = { weather: 'trail-weather', water: 'trail-water', sos: 'trail-sos', pois: 'trail-pois' };

var BLOCKER_ACTIONS = {
  // Start date has passed → the ONE canonical past-start repair. It asks with
  // the shared time-change compare dialog, so a fix never lands silently, and
  // writes startDate/startTime/startSource:'now' (+5 min) to the draft. This is
  // the same seam the Trip Dialer's own "Update Start" button and the
  // Trip Dialer FULL widget's banner already call.
  route: 'fix-start',
  sos: 'emergency',
  // "Review the weather warnings" is the Active Trip footer's warnings row, so
  // its blocker opens THAT surface: the hazards review dialog (atReviewHazards),
  // the same seam #at-footer-warn-btn calls (user request 2026-11: "this should
  // open the same as when we press #at-footer-warn-btn").
  weather: 'weather-warnings',
  // "16 of 16 packed — confirm the pack" names the surface that packs AND
  // confirms, so it opens THAT surface — the same route the Active Trip
  // footer's "Gear pack" row takes (`atWireFooterGearBtn`). User request
  // 2026-11: the blocker "should open or perform the same action as tapping"
  // that row.
  gear: 'gear-checklist'
};

function runBlockerAction(action) {
  if (action === 'fix-start') {
    if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
      try { window.tdFixPastStart(); } catch (_) {}
      return true;
    }
    // The designer's seam is absent (pre-boot / a build without it). Do NOT
    // silently no-op: open the Trip Dialer, which owns the real control.
    if (typeof window !== 'undefined') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        try { window.globalOpenWidgetFullPanel('TripDialer'); } catch (_) {}
      } else if (typeof window.globalShowPanel === 'function') {
        try { window.globalShowPanel('activetrip'); } catch (_) {}
      }
    }
    return true;
  }
  if (action === 'emergency') {
    if (typeof window !== 'undefined' && typeof window.atOpenEmergencySetup === 'function') {
      try { window.atOpenEmergencySetup(); } catch (_) {}
    }
    return true;
  }
  if (action === 'weather-warnings') {
    // The footer row's own route, then its documented fallbacks: the insights
    // panel, then the in-page insights card. A second copy of the dialog is
    // exactly what this seam exists to prevent.
    if (typeof window !== 'undefined') {
      if (typeof window.atReviewHazards === 'function') {
        try { window.atReviewHazards(); return true; } catch (_) { /* fall through */ }
      }
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        try { if (window.globalOpenWidgetFullPanel('Insights')) return true; } catch (_) { /* fall through */ }
      }
      if (typeof window.globalScrollToInsights === 'function') {
        try { window.globalScrollToInsights('med'); return true; } catch (_) { /* fall through */ }
      }
    }
    return false;
  }
  if (action === 'gear-checklist') {
    // The footer row's own route, then its documented fallback: the
    // gear-checklist panel, where the pack is packed and confirmed. The blocker
    // is the only gear door on the card, so it must not grow a destination of
    // its own beside the row's.
    if (typeof window !== 'undefined') {
      if (typeof window.globalShowPanel === 'function') {
        try { window.globalShowPanel('gear-checklist'); return true; } catch (_) { /* fall through */ }
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('gear-checklist'); return true; } catch (_) { /* fall through */ }
      }
    }
    return false;
  }
  return false;
}

// ── On-trail controls ───────────────────────────────────────────────────
// The three sections of the ON-TRAIL card are controls, not labels: weather
// opens the Weather panel, water opens the Hydration panel, and SOS opens the
// emergency-contact dialog this card already used for its own blocker. They
// name a destination, so they are real `<button>`s (Enter/Space, focus order,
// 44px target from the element) carrying `data-br-trail-action`, and the ONE
// resolver below answers for every action and both hosts — the same shape as
// BLOCKER_ACTIONS/runBlockerAction above, for the same reason: two hosts each
// growing their own switch is how they drift.
//
// Declared HERE, above the exported API object, because that object captures
// the table's value at evaluation time: a `var` further down the file would be
// hoisted as undefined and every host would receive an empty action table.

// ── Check-in ────────────────────────────────────────────────────────────
//
// The card's "Check in" is the SAME act as the route card's "Start from
// here": one store write, one stop. It used to depend on the HOST clicking the
// Active Trip's own `#atf-route-checkin`, which the Briefing host does not have
// — so there the press fell through to the card's activation and opened the Trip
// Dialer over the trip instead of advancing it (user report 2026-12-06: "tapping
// here should do the same as tapping here").
//
// ONE resolver, asked by both hosts, over the store the route pane asks:
// `WaypointCheckins.checkIn` with the same index, route key and trip start. The
// store announces the write with its own event, which every surface already
// repaints on, so the card cannot state "next stop" beside a route that moved.
function _cardTripDraft() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var key = (typeof window.tdDraftKey === 'function')
      ? window.tdDraftKey()
      : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
    var raw = window.localStorage.getItem(key);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) { return null; }
}

function runCheckin() {
  try {
    if (typeof window === 'undefined') return false;
    var WC = window.WaypointCheckins;
    if (!WC || typeof WC.checkIn !== 'function' || !window.localStorage) return false;
    // Captured AT THE PRESS: the toast's Undo runs after this call has returned,
    // and by then `window` may be gone (a host that swaps its window, a unit
    // harness that restores it). The store and the record are carried by the
    // closure; the storage is the only thing it still needs.
    var storage = window.localStorage;
    var draft = _cardTripDraft() || {};
    var loc = (typeof window.atCurrentLocation === 'function') ? window.atCurrentLocation(draft) : null;
    if (!loc || !Array.isArray(loc.waypoints) || !loc.waypoints.length) return false;
    var progress = _trailProgress(draft);
    // Nothing to advance: the chain is complete (or unreadable), so the card is
    // not offering a check-in either.
    if (!progress || progress.complete || !(progress.nextIndex >= 0)) return false;
    var wps = loc.waypoints;
    if (!wps[progress.nextIndex]) return false;
    var routeKey = 'default';
    try {
      if (window.RouteUiHelpers && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
        routeKey = window.RouteUiHelpers.activeRouteKey(draft);
      } else if (draft && draft.routeId) {
        routeKey = String(draft.routeId);
      }
    } catch (_) { routeKey = 'default'; }
    var since = null;
    try { if (typeof WC.tripStartMs === 'function') since = WC.tripStartMs(draft); } catch (_) { since = null; }
    var res = null;
    try {
      res = WC.checkIn(storage, null, {
        waypoints: wps, index: progress.nextIndex, routeKey: routeKey, since: since
      });
    } catch (_) { res = null; }
    if (!res || !res.ok) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_tdccT('widget.tripRoute.checkInFail', 'Could not record the check-in', {}), 'warning');
      }
      return false;
    }
    // The check-in sound, only when sound effects are on (same seam the route
    // card's own check-in uses).
    try {
      if (window.NotificationCenter && typeof window.NotificationCenter.playSound === 'function') {
        window.NotificationCenter.playSound('checkin');
      }
    } catch (_) { /* sound is best-effort */ }
    var name = String(progress.name || '') || ('#' + (progress.nextIndex + 1));
    if (typeof window.globalShowToast === 'function') {
      // The confirmation carries the recovery, for the record the store just
      // wrote — never a re-derived guess (same rule as the route card).
      var undoWp = (res && res.wpId) ? String(res.wpId) : '';
      window.globalShowToast(
        _tdccT('widget.tripRoute.checkInDone', 'Checked in \u00b7 {name}', { name: name }),
        'success',
        {
          action: {
            label: _tdccT('at.trail.undo', 'Undo', {}),
            ariaLabel: _tdccT('at.trail.undoAria', 'Undo this check-in', {}),
            onPress: function () {
              try {
                if (!undoWp || typeof WC.loadCheckins !== 'function'
                    || typeof WC.removeCheckin !== 'function' || typeof WC.saveCheckins !== 'function') return;
                var list = WC.loadCheckins(storage, routeKey) || [];
                var next = WC.removeCheckin(list, { wpId: undoWp, routeKey: routeKey });
                if (!next || next.length === list.length) return;
                WC.saveCheckins(next, storage);
              } catch (_) { /* nothing to undo — the toast is gone already */ }
            }
          }
        }
      );
    }
    return true;
  } catch (_) { return false; }
}

// Open a widget's own full panel through the shell seam the widget itself uses
// (`globalOpenWidgetFullPanel`), then the inspector fallback that seam resolves
// to. Deliberately the SAME sequence ForecastWidget/HydrationTrackerWidget use
// when their own cards are tapped: one route to a panel, not a third copy.
function _openWidgetPanel(widgetName, panelId, mountFn, unmountFn) {
  try {
    if (typeof window === 'undefined') return false;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { if (window.globalOpenWidgetFullPanel(widgetName)) return true; } catch (_) { /* fall through */ }
    }
    var insp = window.globalRightInspector;
    if (insp && typeof insp.mountPanel === 'function' && typeof window[mountFn] === 'function') {
      if (typeof insp.getPanel !== 'function' || !insp.getPanel(panelId)) {
        insp.registerPanel(panelId, {
          mount: function (slot, props) { window[mountFn](slot, props || {}); },
          unmount: function (slot) { if (typeof window[unmountFn] === 'function') window[unmountFn](slot); }
        });
      }
      insp.mountPanel(panelId);
      return true;
    }
  } catch (_) {}
  return false;
}

// The nearby-places cell opens the SAME full view the Nearby Trails card's ⛶
// opens: the registry's `NearbyTrailsFull` variant, reached through the one
// shell seam (`globalOpenWidgetFullPanel`). The panel fallback is the id the
// command palette already advertises. Returns false when neither exists, so
// the host can fall back to the card's own activation instead of a dead press.
function _openNearbyPoisPanel() {
  if (typeof window === 'undefined') return false;
  if (typeof window.globalOpenWidgetFullPanel === 'function') {
    try { if (window.globalOpenWidgetFullPanel('NearbyTrails')) return true; } catch (_) { /* fall through */ }
  }
  if (typeof window.globalShowPanel === 'function') {
    try { if (window.globalShowPanel('nearby-trails')) return true; } catch (_) { /* no panel */ }
  }
  return false;
}

function runTrailAction(action) {
  if (action === TRAIL_ACTIONS.pois) return _openNearbyPoisPanel();
  if (action === 'trail-weather') return _openWidgetPanel('Forecast', 'ForecastFull', 'mountForecastFull', 'unmountForecastFull');
  // The water row opens the Hydration & Nutrition PANEL: it is the surface that
  // carries the estimate AND the plan, and the full widget's dashboard body is
  // the meal plan now (a water action landing on a meal overview is the wrong
  // door). Same canonical opener the meal-plan actions use.
  if (action === 'trail-water') {
    // THE WATER CELL IS THE LOG DOOR (user request 2026-11-21: tapping it
    // should "open the same as" the hydration card's consumption row). That
    // row opens the On-trail dialog — where what was actually drunk gets logged
    // — so this cell calls the very same function from the very same module,
    // and lands on the same surface instead of a read-only panel. The panel
    // stays as the fallback for a build where the dialog cannot open (no confirm
    // seam) or is absent.
    if (typeof window !== 'undefined') {
      try {
        var _dlg = window.HydrationOnTrailDialog;
        var _onTrailApi = null;
        if (_dlg && typeof _dlg.openOnTrailDialog === 'function') _onTrailApi = _dlg.openOnTrailDialog();
        else if (typeof window.openOnTrailDialog === 'function') _onTrailApi = window.openOnTrailDialog();
        if (_onTrailApi) return true;
      } catch (_) { /* fall through to the panel */ }
      // THE SAME DOOR WITHOUT A GLOBAL. The dialog module publishes no bridge of
      // its own (it is an ESM import inside the hydration widget), so it listens
      // for this event when it loads: a classic-page module can open the one
      // logging surface without importing it or growing a new window global.
      try {
        if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function'
            && typeof CustomEvent === 'function') {
          document.dispatchEvent(new CustomEvent('td:hnp-open-ontrail'));
          return true;
        }
      } catch (_) { /* fall through to the panel */ }
      if (typeof window.globalShowPanel === 'function') {
        try { if (window.globalShowPanel('hydration-and-nutrition')) return true; } catch (_) { /* fall through */ }
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.HydrationAndNutritionTrackerPanel === 'object') {
        try { window.globalRightInspector.mountPanel('hydration-and-nutrition'); return true; } catch (_) { /* best-effort */ }
      }
    }
    return false;
  }
  if (action === 'trail-sos') {
    if (typeof window !== 'undefined' && typeof window.atOpenEmergencySetup === 'function') {
      try { window.atOpenEmergencySetup(); return true; } catch (_) {}
    }
    return false;
  }
  return false;
}

// ── On-trail facts ──────────────────────────────────────────────────────
// While the trip is running this card reports STATE, not preparation. Every
// number below is read from the seam that already owns it; a seam that is
// absent yields null and the ROW IS OMITTED, never a placeholder or a guess.
// (A card that says "—" for a row it cannot compute is honest; a card that
// invents a distance is not.)

// Where am I on the planned route — from the ONE progress projection
// (docs/active-trip-on-trail-timeline-audit.md §3.4, Phase 0).
//
// The card used to do its own arithmetic over the check-in pointer: it took the
// NEXT stop's along-route km as distance walked and divided by the last stop's,
// so a finished route read "0%" beside a check-in, and a route whose stops
// carried no `distKm` fell back to counting its own list. Both answers now come
// from `buildTrailProgress` fed by the Active Trip location seam, so this card,
// the route pane and the dashboard widget cannot disagree.
//
// The seam returns the reached SET (`visitedIds`) plus the pointer; the card
// only formats it. The return ROLE stays one extra checkpoint (§3.5) and never
// becomes a second waypoint.
function _trailProgress(draft) {
  try {
    if (typeof window === 'undefined' || typeof window.atCurrentLocation !== 'function') return null;
    var loc = window.atCurrentLocation(draft || {});
    if (!loc || !Array.isArray(loc.waypoints) || !loc.waypoints.length) return null;
    var wps = loc.waypoints;
    var last = wps[wps.length - 1] || {};
    var returnId = (last && (last._derivedReturn === true
      || last.role === 'return'
      || String(last.id) === 'wp-return')) ? String(last.id) : null;
    var stops = returnId ? wps.slice(0, -1) : wps;
    if (!stops.length) return null;
    // Leg lengths and the total come from the stops' own cumulative `distKm`,
    // and only when EVERY stop carries one — a partial chain still measures by
    // checkpoints (the projection says `distanceKnown: false`).
    var legs = [];
    var distOk = true;
    for (var i = 0; i < stops.length; i++) {
      var d = Number(stops[i] && stops[i].distKm);
      if (!isFinite(d)) { distOk = false; break; }
      if (i > 0) legs.push(Math.max(0, d - Number(stops[i - 1].distKm)));
    }
    var returnKm = null;
    if (returnId && distOk && last && isFinite(Number(last.distKm))) {
      returnKm = Math.max(0, Number(last.distKm) - Number(stops[stops.length - 1].distKm));
    }
    // The checkpoint COUNT is the seam's, not this list's. `atCurrentLocation`
    // counts the derived Return stop of a hand-built out-and-back in its
    // `total` (`0 of 2`), while `loc.waypoints` holds only the places — so
    // counting the local list alone made the card read "1 / 1 stops" at 0%
    // beside the dialer's "0 of 2 waypoints logged" (user report 2026-12-04).
    // The return is handed to the projection below, so the percent counts both
    // halves of the walk too.
    var seamTotal = Number(loc.total);
    if (!isFinite(seamTotal) || seamTotal < stops.length) seamTotal = stops.length;
    if (!returnId && seamTotal === stops.length + 1) {
      returnId = 'wp-return';
      try {
        if (window.WaypointCheckins && window.WaypointCheckins.RETURN_WP_ID) {
          returnId = String(window.WaypointCheckins.RETURN_WP_ID);
        }
      } catch (_) { /* the canonical id stands */ }
    }
    var proj = buildTrailProgress({
      waypoints: stops,
      visitedIds: Array.isArray(loc.visitedIds) ? loc.visitedIds : [],
      returnWpId: returnId,
      // A ONE-stop chain has no legs to measure: an empty array would read as
      // `distanceKnown` and the engine's 1 km default would print a distance
      // the walk never had ("0 / 2 km" on a trip with no route length).
      legsKm: (distOk && legs.length) ? legs : undefined,
      returnKm: returnKm
    });
    if (!proj || !proj.ok) return null;
    // Stops reached, for the 1-based position the card prints. Membership is
    // read off the projection's own id rule, never re-derived here.
    var reached = 0;
    var visited = {};
    for (var v = 0; v < proj.visitedIds.length; v++) visited[String(proj.visitedIds[v])] = true;
    for (var s = 0; s < stops.length; s++) {
      if (visited[waypointId(stops[s], s)]) reached++;
    }
    // Stops LOGGED — the numerator the other surfaces print. The seam's
    // `arrivedCount` includes a logged Return checkpoint, which `reached`
    // cannot see; the position of the stop ahead is NOT this number.
    var doneCount = reached;
    var seamArrived = Number(loc.arrivedCount);
    if (isFinite(seamArrived) && seamArrived > doneCount) doneCount = seamArrived;
    doneCount = Math.min(doneCount, proj.total);
    var name = proj.next ? String(proj.next.name || '') : '';
    if (name && typeof window.RouteUiHelpers === 'function'
        && typeof window.RouteUiHelpers.tripPlaceLabel === 'function' && proj.next) {
      try {
        var nicer = String(window.RouteUiHelpers.tripPlaceLabel(stops[proj.next.index], proj.next.role) || '').trim();
        if (nicer) name = nicer;
      } catch (_) { /* the projection's own name stands */ }
    }
    return {
      pos: proj.complete ? proj.total : reached,
      arrived: doneCount,
      done: doneCount,
      // The stop the row states, with its place in the chain: the meta line a
      // scheduled trip has for it is looked up by id/index/name.
      nextIndex: proj.next ? proj.next.index : -1,
      nextWp: (proj.next && stops[proj.next.index]) ? stops[proj.next.index] : null,
      total: proj.total,
      name: name,
      complete: !!proj.complete,
      doneKm: proj.doneKm,
      totalKm: proj.totalKm,
      pct: proj.percent,
      label: (!proj.complete && proj.next)
        ? _tdccT('dashboard.widget.tripDialerCompanion.trailNext', 'Next', {}) : null
    };
  } catch (_) { return null; }
}

// The next stop's OWN time, from the seam the route rows read: the trip's
// itinerary schedule when it has one, else the trip's start for its FIRST
// stop. A later stop with no schedule has no honest time, so the line is
// omitted — the card never derives an ETA of its own (the route pane owns that
// math, and a second copy of it is how two surfaces start disagreeing).
function _trailScheduleClock(v) {
  var raw = (v == null) ? '' : String(v).trim();
  if (!raw) return '';
  var ms = Date.parse(raw);
  if (isFinite(ms)) return _trailReturnClock(ms);
  var m = /^(\d{1,2}):(\d{2})/.exec(raw);
  return m ? ((m[1].length === 1 ? '0' : '') + m[1] + ':' + m[2]) : '';
}

function _trailNextStopMeta(draft, wp, index) {
  try {
    if (!draft) return '';
    var sched = null;
    try {
      var TIS = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
      if (TIS && typeof TIS.readTripItinerarySchedule === 'function') sched = TIS.readTripItinerarySchedule(draft);
      else if (draft.itinerarySchedule && typeof draft.itinerarySchedule === 'object') sched = draft.itinerarySchedule;
    } catch (_) { sched = null; }
    var stop = null;
    if (sched && Array.isArray(sched.stops) && sched.stops.length) {
      var wid = '';
      try {
        if (typeof window !== 'undefined' && window.WaypointCheckins
            && typeof window.WaypointCheckins.waypointId === 'function') {
          wid = String(window.WaypointCheckins.waypointId(wp, index) || '');
        }
      } catch (_) { wid = ''; }
      var nm = String((wp && wp.name) || '').trim().toLowerCase();
      var i;
      // Same precedence as `routeStopRows`: the id first, then the index, then
      // the name — so a schedule edited in one surface is found in both.
      for (i = 0; i < sched.stops.length && !stop; i++) {
        if (wid && String((sched.stops[i] || {}).waypointId || '') === wid) stop = sched.stops[i];
      }
      for (i = 0; i < sched.stops.length && !stop; i++) {
        var sIdx = (sched.stops[i] || {}).index;
        if (typeof sIdx === 'number' && sIdx === index) stop = sched.stops[i];
      }
      if (!stop && nm) {
        for (i = 0; i < sched.stops.length && !stop; i++) {
          if (String((sched.stops[i] || {}).name || '').trim().toLowerCase() === nm) stop = sched.stops[i];
        }
      }
    }
    var clock = (stop && stop.plannedArrivalAt) ? _trailScheduleClock(stop.plannedArrivalAt) : '';
    if (clock) return _tdccT('widget.activeTrip.route.arrival', 'Arrival', {}) + ': ' + clock;
    if (index === 0) {
      var startMs = Date.parse(String((draft && draft.startDate) || ''));
      if (isFinite(startMs)) {
        return _tdccT('widget.activeTrip.route.plannedStartShort', 'Start', {}) + ': ' + _trailReturnClock(startMs);
      }
    }
    return '';
  } catch (_) { return ''; }
}

// The places the trip passes, from the SAME rule the map, the route pane and
// the Nearby Trails card read (`routePoisNearby`, 2 km to the route LINE) and
// the SAME resolver for the trip's stops (`resolveActiveRoute`): a route that
// lives in the saved library carries no inline `draft.waypoints`, and reading
// only that list hid places the route passes (user report 2026-12-04).
function _trailNearbyPlaces(draft, stopWp) {
  try {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (!RH || typeof RH.routePoisNearby !== 'function') return [];
    var active = (typeof RH.resolveActiveRoute === 'function') ? (RH.resolveActiveRoute(draft) || {}) : (draft || {});
    var wps = Array.isArray(active && active.waypoints) ? active.waypoints : [];
    if (!wps.length) wps = Array.isArray(draft && draft.waypoints) ? draft.waypoints : [];
    var coords = [];
    for (var i = 0; i < wps.length; i++) {
      var w = wps[i] || {};
      var lat = Number(w.lat);
      var lon = Number(w.lon != null ? w.lon : w.lng);
      if (isFinite(lat) && isFinite(lon)) coords.push([lat, lon]);
    }
    var line = (typeof RH.routeLineLatLngs === 'function') ? RH.routeLineLatLngs(active, coords) : coords;
    if (!Array.isArray(line) || !line.length) return [];
    var all = RH.routePoisNearby(line) || [];
    // Scope to the CURRENT/NEXT stop (same rule as TripRouteFullWidget): a place
    // near the route but far from this stop is not "nearby" for this row.
    var sw = stopWp || null;
    var sLat = sw ? Number(sw.lat) : NaN;
    var sLon = sw ? Number(sw.lon != null ? sw.lon : sw.lng) : NaN;
    if (isFinite(sLat) && isFinite(sLon) && typeof RH.poisWithinKm === 'function') {
      var nearStop = RH.poisWithinKm(all, sLat, sLon,
        (typeof RH.POI_NEARBY_MAX_KM === 'number') ? RH.POI_NEARBY_MAX_KM : 2) || [];
      var out = [];
      for (var ni = 0; ni < nearStop.length; ni++) {
        var hit = nearStop[ni] || {};
        var poi = hit.poi || null;
        if (!poi) continue;
        out.push({
          name: poi.name,
          lat: poi.lat,
          lon: poi.lon,
          pointType: poi.pointType,
          customPointType: poi.customPointType,
          routeKm: (typeof hit.km === 'number' && isFinite(hit.km)) ? hit.km : poi.routeKm
        });
      }
      return out;
    }
    return all;
  } catch (_) { return []; }
}

// ── The on-trail clock ──────────────────────────────────────────────────
// ONE clock read for the whole on-trail card, and it is injectable:
// `params.now` (a Date, an ISO string or ms) pins the hour the card renders
// at, which is the only way the time-RELATIVE rows — the daylight deadline and
// the two sun windows — can be asserted at a stated hour instead of whenever
// the suite happens to run. A host that passes nothing gets the live clock,
// exactly as before.
function _trailNowMs(params) {
  try {
    var raw = (params && params.now != null) ? params.now : null;
    var ms = (raw == null) ? Date.now() : new Date(raw).getTime();
    return isFinite(ms) ? ms : Date.now();
  } catch (_) { return Date.now(); }
}

function _trailNowMins(nowMs) {
  var d = new Date(nowMs);
  return d.getHours() * 60 + d.getMinutes();
}

// "Nov 17, 15:34" — the same shape as the planned-return label the host prints,
// so the plan and the projection read as one comparison and not two formats.
function _trailReturnClock(ms) {
  try {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    var year = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '';
    return months[d.getMonth()] + ' ' + d.getDate() + year + ', ' + time;
  } catch (_) { return ''; }
}

// The projected return (docs §3.9): remaining route at the trip's own base pace,
// compared with the plan's end. The card computes it from the SAME progress
// numbers it prints, so the projection cannot describe a different route than
// the bar above it. `composeReturnProjection` is the one seam onto PaceEngine.
// No distances, no engine or no clock → null: the row is omitted, never guessed.
function _trailReturnProjection(draft, params, progress) {
  try {
    if (!progress || progress.totalKm == null || progress.doneKm == null) return null;
    var remaining = Math.round(Math.max(0, Number(progress.totalKm) - Number(progress.doneKm)) * 10) / 10;
    if (!isFinite(remaining)) return null;
    var baseKph = null;
    try {
      var UH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (UH && typeof UH.baseKphForActivity === 'function') {
        var b = Number(UH.baseKphForActivity(draft && draft.activity, 0));
        if (isFinite(b) && b > 0) baseKph = b;
      }
    } catch (_) { baseKph = null; }
    var plannedAtMs = NaN;
    try {
      if (typeof window !== 'undefined' && typeof window.atTripWindowEndInfo === 'function') {
        var info = window.atTripWindowEndInfo();
        if (info && info.plannedEndMs) plannedAtMs = Number(info.plannedEndMs);
      }
    } catch (_) { plannedAtMs = NaN; }
    var proj = composeReturnProjection({
      nowMs: _trailNowMs(params),
      remainingKm: remaining,
      baseKph: baseKph || undefined,
      plannedAtMs: (isFinite(plannedAtMs) && plannedAtMs > 0) ? plannedAtMs : undefined,
      deadBandMin: 5
    });
    if (!proj || !proj.ok) return null;
    var label = _trailReturnClock(proj.projectedAt);
    if (!label) return null;
    return { label: label, deltaMin: (proj.deltaMin == null ? null : proj.deltaMin) };
  } catch (_) { return null; }
}

// Is the trip still at least a day away? The on-trail card's sun rows are
// TODAY's daylight — a sunset countdown and the last of the light are facts
// about the walker's evening, so on a trip that starts next month they answer a
// question nobody asked (user report: "Sunset 17:47 — 9h 15m of light left" on
// a trip too far in the future). A start later than the render day's own end is
// the line: a trip later TODAY still shares the light that is left.
// A daylight countdown is an EVENING fact. Stated eight hours ahead ("Sunset
// 17:47 — 8h 42m of light left" at breakfast) it is a number about a moment the
// walker cannot act on yet, and it crowds the card with the afternoon's answer
// all morning (user request 2026-11-21: "don't show … if it is too far in the
// future"). The row appears inside the last six hours of light — early enough
// to plan the evening, late enough that it is about THIS day's evening.
var SUN_ROW_MAX_LEFT_MINS = 60;

function _tripStartsAfterToday(draft, nowMs) {
  try {
    var startMs = Date.parse(String((draft && draft.startDate) || ''));
    if (!isFinite(startMs)) return false;
    var now = new Date(nowMs);
    if (isNaN(now.getTime())) now = new Date();
    var dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0).getTime();
    return startMs >= dayEnd;
  } catch (_) { return false; }
}

// Daylight where the user IS, not at the trip's origin: the sun times at the
// current waypoint for today, through the ONE solar calculator
// (TripTimeAdvisor), with the shell's own `_computeSunTimes` as the fallback it
// was written to have. BOTH ends of the day come back, because the card states
// two windows: sunset (how much light is left) and sunrise (the cool hours
// before the sun is up). Polar day/night return null sunrise/sunset — those are
// answered as "no sunset to miss", never as a wrapped 00:00.
function _trailDaylight(draft, progress, nowMs) {
  try {
    if (typeof window === 'undefined') return null;
    var lat = null, lon = null;
    var wps = (progress && progress.pos != null && typeof window.atCurrentLocation === 'function')
      ? ((window.atCurrentLocation(draft || {}) || {}).waypoints || []) : [];
    var w = wps[progress ? progress.pos : 0];
    if (w && typeof w === 'object') {
      lat = Number(w.lat); lon = Number(w.lon);
    }
    if (!isFinite(lat) || !isFinite(lon)) return null;
    var now = new Date(nowMs);
    if (isNaN(now.getTime())) now = new Date();
    var nowMins = now.getHours() * 60 + now.getMinutes();
    var times = null;
    if (window.TripTimeAdvisor && typeof window.TripTimeAdvisor.sunTimesFor === 'function') {
      times = window.TripTimeAdvisor.sunTimesFor(lat, lon, now);
    } else if (typeof window._computeSunTimes === 'function') {
      times = window._computeSunTimes(lat, lon, now);
    }
    if (!times || typeof times !== 'object') return null;
    if (times.polarDay || times.polarNight) {
      return { polar: true, nowMins: nowMins, sunriseMins: null, sunsetMins: null, leftMins: null };
    }
    var sunriseMins = (typeof times.sunrise === 'number' && isFinite(times.sunrise)) ? times.sunrise : null;
    var sunsetMins = (typeof times.sunset === 'number' && isFinite(times.sunset)) ? times.sunset : null;
    if (sunsetMins == null && sunriseMins == null) return null;
    var left = (sunsetMins == null) ? null : sunsetMins - nowMins;
    return { polar: false, nowMins: nowMins, sunriseMins: sunriseMins, sunsetMins: sunsetMins, leftMins: left };
  } catch (_) { return null; }
}

// The day's own temperature extremes — the canonical read every range surface
// uses (WeatherService.tests.js + the Forecast/AT widgets): the day's real
// extremes first, then its peak/cold blocks. Null rather than a guess.
function _trailDayRange(wData) {
  try {
    var d0 = (wData && Array.isArray(wData.days)) ? wData.days[0] : null;
    if (!d0) return { high: null, low: null };
    var high = (typeof d0.actualHigh === 'number' && isFinite(d0.actualHigh)) ? d0.actualHigh
      : ((d0.peak && typeof d0.peak.temp === 'number' && isFinite(d0.peak.temp)) ? d0.peak.temp : null);
    var low = (typeof d0.actualLow === 'number' && isFinite(d0.actualLow)) ? d0.actualLow
      : ((d0.cold && typeof d0.cold.temp === 'number' && isFinite(d0.cold.temp)) ? d0.cold.temp : null);
    return { high: high, low: low };
  } catch (_) { return { high: null, low: null }; }
}

// How close a sun event has to be to be worth a line: inside the last hour and
// a half. This is a WINDOW, not the daylight row's urgency tone — the tones
// below (warn <120, crit <45) colour a deadline; this decides whether the sun
// event is the card's news at all.
var TRAIL_SUN_NEAR_MIN = 90;
// The app's heat threshold (js/trip-day-plan.mjs HOT_C / TripTimeAdvisor's heat
// buffer): at or above it, a day is one where the cool hours have to be spent
// deliberately.
var TRAIL_SUN_HEAT_C = 28;

// Is a sun event close? Sunrise only counts while the sun is still DOWN — once
// it is up, "sunrise is near" is stale news and the daylight row owns the rest
// of the day. Sunset counts for the window before it sets.
//
// Returns the event plus the temperatures it is about (now, and the day's own
// extreme on the side of the clock the event moves toward), or null when no
// event is near — in which case the card says nothing rather than something
// vague.
function _trailSunEvent(daylight, wData, nowMins) {
  if (!daylight || daylight.polar || nowMins == null) return null;
  var range = _trailDayRange(wData);
  var cur = (wData && wData.current && typeof wData.current.temp === 'number' && isFinite(wData.current.temp))
    ? Math.round(wData.current.temp) : null;
  var toRise = (daylight.sunriseMins == null) ? null : daylight.sunriseMins - nowMins;
  if (toRise != null && toRise > 0 && toRise <= TRAIL_SUN_NEAR_MIN) {
    return {
      kind: 'sunrise', mins: daylight.sunriseMins, leftMins: toRise,
      temp: cur, extreme: range.high,
      hot: (range.high != null && range.high >= TRAIL_SUN_HEAT_C)
    };
  }
  if (daylight.leftMins != null && daylight.leftMins > 0 && daylight.leftMins <= TRAIL_SUN_NEAR_MIN) {
    return {
      kind: 'sunset', mins: daylight.sunsetMins, leftMins: daylight.leftMins,
      temp: cur, extreme: range.low
    };
  }
  return null;
}

// The temperatures a sun window is ABOUT: the reading now, and the day's own
// extreme that makes the window matter — the day's HIGH at sunrise (the heat to
// spend the cool hours on) and tonight's LOW at sunset (the cold coming).
// Omitted as a whole when either number is unknown: a window is never printed
// as "—° now, —° high".
function _trailTempTail(ev, which) {
  if (!ev || ev.temp == null || ev.extreme == null) return '';
  var now = Math.round(ev.temp);
  var then = Math.round(ev.extreme);
  var isLow = which === 'low';
  var txt = isLow
    ? _tdccT('dashboard.widget.tripDialerCompanion.trailTempNowLow', '{now}° now, {low}° overnight', { now: now, low: then })
    : _tdccT('dashboard.widget.tripDialerCompanion.trailTempNowHigh', '{now}° now, {high}° high', { now: now, high: then });
  return ' \u00b7 ' + txt;
}

// Water for the trip, from the hydration planner that owns the number
// (`window.HydrationScenarioCalculator` — the bridge JournalWidget and the
// Active Trip summary already read, so there is no second water math here).
// "Left" is only stated when the trip actually records what was drunk;
// otherwise the honest figure is the plan for the whole trip.
/** The day's FOOD half of the same plan (user request 2026-11-21: "we need a
 *  third cell with the food/electrolytes related info"). Read from the ONE
 *  scenario the Water cell reads, so the two cells cannot state two plans; an
 *  absent engine or an empty plan answers null, and the cell says —. */
/** WHAT IS IN THE BAG, not what the plan asks for (user request 2026-12-08: "if
 *  ON trail mode, we need to show how many liters we have left for water and
 *  something similar for food. we don't care about what is planned but what it
 *  is packed in the gear backpack"). Read through the pack's ONE published seam
 *  (`gearPackChecklistProgress.snapshotRows()` — the PACKED rows with the weight
 *  the pack itself resolves, the derived Water Carry / Food Rations rows
 *  included), so this card states the bag the gear list shows and never opens
 *  `td_gear_checklist` a second time. Answers null when the pack cannot be read:
 *  a card that cannot see the bag says nothing rather than claiming an empty
 *  one. */
function _trailPackedLoad() {
  try {
    if (typeof window === 'undefined') return null;
    var bridge = window.gearPackChecklistProgress;
    if (!bridge || typeof bridge.snapshotRows !== 'function') return null;
    var rows = bridge.snapshotRows();
    if (!Array.isArray(rows) || !rows.length) return null;
    var waterG = 0;
    var foodG = 0;
    var tabs = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] || {};
      var sid = String(row.syncId || '');
      var g = Number(row.g) || 0;
      // The water you CARRY is one bag: the drinking carry plus the cook water.
      // The pet bottle is the animal's, and stays out of the person's figure.
      if (sid === 'hyd:water' || sid === 'hyd:cookWater') { waterG += g; continue; }
      // Food is the rations row AND the meals: both are things you can eat.
      if (sid === 'hyd:food' || sid.indexOf('meal:') === 0) { foodG += g; continue; }
      if (sid === 'hyd:electrolyte') {
        // A tab has no useful weight; the row's own name carries the count
        // ("Electrolyte Tabs x3"), which is the number the plan cell stated.
        var m = /x\s*(\d+)/i.exec(String(row.name || ''));
        if (m) tabs += Number(m[1]) || 0;
      }
    }
    return {
      waterL: waterG > 0 ? Math.round(waterG / 100) / 10 : 0,
      foodKg: foodG > 0 ? Math.round(foodG / 100) / 10 : 0,
      tabs: tabs
    };
  } catch (_) { return null; }
}

function _trailFood(draft, packed) {
  try {
    // The intake log's own reader, so a logged figure here and the Hydration &
    // Nutrition panel cannot report two different amounts.
    var loggedG = 0;
    try {
      var J = (typeof window !== 'undefined') ? window.JournalService : null;
      if (J && typeof J.readIntakeFoodGrams === 'function') loggedG = Number(J.readIntakeFoodGrams()) || 0;
    } catch (_) { loggedG = 0; }
    // The PACK answers first (user request 2026-12-08): on trail the bag is the
    // fact, and the plan is only what it was drawn against.
    if (packed) {
      var pParts = [];
      if (packed.foodKg > 0) {
        pParts.push(_tdccT('dashboard.widget.tripDialerCompanion.cellFoodKg', '{kg} kg', { kg: packed.foodKg }));
      }
      if (packed.tabs > 0) {
        pParts.push(_tdccT('dashboard.widget.tripDialerCompanion.cellFoodTabs', '{n} tabs', { n: Math.round(packed.tabs) }));
      }
      var pHint = _tdccT('dashboard.widget.tripDialerCompanion.cellFoodHintPacked', 'in your pack', {});
      if (loggedG > 0) {
        pHint += ' \u00b7 ' + _tdccT('dashboard.widget.tripDialerCompanion.cellFoodLogged', '{n} g logged', { n: Math.round(loggedG) });
      }
      return { txt: pParts.length ? pParts.join(' \u00b7 ') : '\u2014', hint: pHint };
    }
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return null;
    var calc = window.HydrationScenarioCalculator;
    if (typeof calc.tripDraftScenario !== 'function' || typeof calc.calculate !== 'function') return null;
    var scen = calc.tripDraftScenario(draft || {}, { weatherPrimary: true });
    if (!scen) return null;
    var r = calc.calculate(scen);
    if (!r) return null;
    var kg = Number(r.foodKg);
    var tabs = Number(r.electrolytes);
    var parts = [];
    if (isFinite(kg) && kg > 0) {
      parts.push(_tdccT('dashboard.widget.tripDialerCompanion.cellFoodKg', '{kg} kg', { kg: Math.round(kg * 10) / 10 }));
    }
    if (isFinite(tabs) && tabs > 0) {
      parts.push(_tdccT('dashboard.widget.tripDialerCompanion.cellFoodTabs', '{n} tabs', { n: Math.round(tabs) }));
    }
    // LOGGED grams ride beside the plan (user request 2026-11-21: "show logged
    // food grams beside the planned rations"). The total comes from the intake
    // log's own reader, so this cell and the Hydration & Nutrition panel cannot
    // report two different amounts.
    var hint = _tdccT('dashboard.widget.tripDialerCompanion.cellFoodHint', 'planned', {});
    if (loggedG > 0) {
      hint += ' \u00b7 ' + _tdccT('dashboard.widget.tripDialerCompanion.cellFoodLogged', '{n} g logged', { n: Math.round(loggedG) });
    }
    if (!parts.length) {
      // Nothing planned, but something eaten is still a fact worth stating.
      if (!(loggedG > 0)) return null;
      return { txt: '\u2014', hint: hint };
    }
    return { txt: parts.join(' \u00b7 '), hint: hint };
  } catch (e) {
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('[TripDialerCompanion] food plan unavailable:', (e && e.message) ? e.message : e);
    }
    return null;
  }
}

function _trailWater(draft) {
  try {
    // THE PLAN'S OWN WATER FIRST (user report 2026-11: this cell read "0.7 L
    // planned" — the engine's ESTIMATE — while the planner and the pack carried
    // the "1.0 L" the person had stepped to). The panel that owns the stepped
    // amount publishes it (`packWaterL` on its existing global); the estimate is
    // the fallback for a trip nobody has adjusted, not the figure this cell
    // prefers to state.
    var planned = null;
    try {
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (panel && typeof panel.packWaterL === 'function') {
        var stepped = Number(panel.packWaterL());
        if (isFinite(stepped) && stepped > 0) planned = Math.round(stepped * 10) / 10;
      }
    } catch (_) { planned = null; }
    if (planned != null) {
      var steppedDrank = Number(draft && (draft.waterConsumed != null ? draft.waterConsumed : draft.waterLiters));
      if (isFinite(steppedDrank) && steppedDrank >= 0 && steppedDrank < planned) {
        return { planned: planned, left: Math.round((planned - steppedDrank) * 10) / 10 };
      }
      return { planned: planned, left: null };
    }
    if (typeof window === 'undefined' || !window.HydrationScenarioCalculator) return null;
    var calc = window.HydrationScenarioCalculator;
    if (typeof calc.tripDraftScenario !== 'function' || typeof calc.calculate !== 'function') return null;
    var scen = calc.tripDraftScenario(draft || {}, { weatherPrimary: true });
    if (!scen) return null;
    var r = calc.calculate(scen);
    if (!r || typeof r.totalWater !== 'number' || !isFinite(r.totalWater)) return null;
    planned = Math.round(r.totalWater * 10) / 10;
    var drank = Number(draft && (draft.waterConsumed != null ? draft.waterConsumed : draft.waterLiters));
    if (isFinite(drank) && drank >= 0 && drank < planned) {
      return { planned: planned, left: Math.round((planned - drank) * 10) / 10 };
    }
    return { planned: planned, left: null };
  } catch (e) {
    // Do NOT swallow this silently. The bare `catch (_) { return null; }` that
    // stood here is what let a one-character typo (`isFinite(dranked)`, a name
    // that exists nowhere) hide for so long: in a module — i.e. strict mode —
    // that ReferenceError was caught, the Water cell fell back to its "—"
    // placeholder, and nothing anywhere said why. A placeholder that means
    // "the seam failed" must not be indistinguishable from one that means
    // "there is no data", so the failure is announced.
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('[TripDialerCompanion] water estimate unavailable:', (e && e.message) ? e.message : e);
    }
    return null;
  }
}

// Minutes → "1h 24m" / "45m", the one duration shape this card uses. The unit
// letters are written here rather than translated, exactly as the prep card's
// own countdown patterns do (`departsInHours` = "in {h}h") — Spanish reads the
// same, and two keys per locale for "h" and "m" is not a translation.
function _trailDuration(mins) {
  if (mins == null || !isFinite(mins) || mins < 0) return '';
  var h = Math.floor(mins / 60), m = Math.floor(mins % 60);
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm';
}

// Minutes-since-midnight → the clock reading the user is holding.
function _trailClock(mins) {
  if (mins == null || !isFinite(mins)) return '';
  var h = Math.floor(mins / 60) % 24, m = Math.floor(mins % 60);
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

// The deploy stamp's SHAPE is the trap. The canonical writer stores epoch ms,
// but two legacy writers still store en-GB ("07/10/2026 06:00" = 7 October),
// and a raw Date.parse reads that US-style as JULY 10 — 89 days of
// "On trail 2136h 0m" over a trip that deployed that same morning (user
// report; the hero timer beside it read the truth, "Past planned end · 1h
// 43m", because it parses through atParseDeployStamp). So every stamp is
// parsed through that ONE seam — the same rule ActiveTripView, TimerWidget
// and the completed-trip summary each already follow. The seam-less fallback
// parses only what is locale-INDEPENDENT (epoch ms, ISO): an honest " · Live"
// beats a fabricated duration for a shape this context cannot date
// unambiguously (the philosophy atCanonicalizeDeployStamps states for
// unparseable stamps).
function _trailStampMs(raw) {
  if (raw == null || raw === '') return NaN;
  try {
    if (typeof window !== 'undefined' && typeof window.atParseDeployStamp === 'function') {
      var canon = window.atParseDeployStamp(raw);
      return canon == null ? NaN : canon;
    }
  } catch (_) {}
  var s = String(raw).trim();
  if (/^\d+$/.test(s)) {
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  // Ambiguous day-first slash shape without the seam: Date.parse would
  // silently pick the US reading — the exact fabrication this fixes.
  if (/^\d{1,2}\//.test(s)) return NaN;
  return Date.parse(s);
}

// Time on trail, from the mission stamp that says the trip started and the
// card's own clock (`nowMs`). The confirm state is asked first (it is the AT
// view's own record); the stored stamp is the fallback the phase ladder already
// trusts.
function _trailElapsed(nowMs) {
  var ms = 0;
  try {
    if (typeof window === 'undefined') return null;
    if (typeof window.atLoadConfirmState === 'function') {
      var cs = window.atLoadConfirmState();
      if (cs && cs.mission_deployed_at) ms = _trailStampMs(cs.mission_deployed_at);
    }
    if (!(ms > 0) && window.localStorage) {
      var raw = window.localStorage.getItem('mission_deployed_at');
      if (raw) ms = _trailStampMs(raw);
    }
  } catch (_) {}
  if (!(ms > 0) || isNaN(ms)) return null;
  var mins = Math.floor((nowMs - ms) / 60000);
  if (mins < 0) return null;
  return mins;
}

// The recommended pace for this trip: the planner's own base speed for the
// activity (`RouteUiHelpers.baseKphForActivity` — the same table the route
// importer and duration estimates use), falling back to the plan's own
// distance ÷ hours when the activity is unknown. Empty string when neither
// seam can answer — the cell prints an honest dash.
function _trailPaceInfo(draft) {
  // `obsKph`/`obsTxt` are the walk's MEASURED pace (from check-ins). They used
  // to be consumed only to colour the hint, while the cell kept stating the
  // plan (user request 2026-11-28: once movement is detected the card should
  // show the walker's pace, not the plan's).
  var out = { paceTxt: '', rangeTxt: '', statusTxt: '', obsKph: 0, obsTxt: '' };
  try {
    var UH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var kph = null;
    // THIS TRIP's plan pace, not a generic activity table: distance ÷ planned
    // time is what the day actually costs per hour. The table said 9 km/h for a
    // 28,8 km / 6h24 day, i.e. twice the route panel's own plan (user report
    // 2026-11-21).
    var stats = null;
    try { if (UH && typeof UH.computeRouteStats === 'function') stats = UH.computeRouteStats(draft || {}); } catch (_) { stats = null; }
    var dist = Number(stats && stats.dist > 0 ? stats.dist
      : (draft && (draft.distanceKm != null ? draft.distanceKm : draft.distance)));
    var secs = Number(stats && stats.duration > 0 ? stats.duration : NaN);
    if (!(secs > 0)) {
      var hours = Number(draft && (draft.durationHours != null ? draft.durationHours
        : (draft.durationDays != null ? (Number(draft.durationDays) * 24) : NaN)));
      secs = (isFinite(hours) && hours > 0) ? hours * 3600 : NaN;
    }
    if (isFinite(dist) && dist > 0 && isFinite(secs) && secs > 0) kph = dist / (secs / 3600);
    if (!(kph > 0) && UH && typeof UH.baseKphForActivity === 'function') {
      var base = Number(UH.baseKphForActivity(draft && draft.activity, 0));
      if (isFinite(base) && base > 0) kph = base;
    }
    if (!(kph > 0) || !isFinite(kph)) return out;
    var fmt = function (v) { return (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, ''); };
    // The SAME ±15% band the Trip Route panel states, so the two surfaces name
    // one plan instead of two.
    var low = Math.max(0.5, Math.round(kph * 0.85 * 10) / 10);
    var high = Math.max(low, Math.round(kph * 1.15 * 10) / 10);
    out.paceTxt = fmt(kph) + ' km/h';
    out.rangeTxt = fmt(low) + '–' + fmt(high) + ' km/h';
    // Where the walk actually is, from the ONE pace engine the panel and the
    // dialer's suggestion read.
    var obs = 0;
    try {
      var PE = (typeof window !== 'undefined') ? window.PaceEngine : null;
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var store = (typeof window !== 'undefined') ? window.localStorage : null;
      if (PE && typeof PE.checkInPace === 'function' && WC && store
          && typeof WC.loadCheckins === 'function'
          && UH && typeof UH.activeRouteKey === 'function') {
        var recs = WC.loadCheckins(store, UH.activeRouteKey(draft)) || [];
        var pr = PE.checkInPace(recs, { baseKph: kph });
        if (pr && pr.ok && isFinite(pr.realKph) && pr.realKph > 0) obs = pr.realKph;
      }
    } catch (_) { obs = 0; }
    if (obs > 0) {
      if (obs > high * 1.1) out.statusTxt = _tdccT('dashboard.widget.tripDialerCompanion.paceAhead', 'Ahead');
      else if (obs < low * 0.9) out.statusTxt = _tdccT('dashboard.widget.tripDialerCompanion.paceBehind', 'Behind');
      else out.statusTxt = _tdccT('dashboard.widget.tripDialerCompanion.paceOnPace', 'On pace');
      out.obsKph = obs;
      out.obsTxt = fmt(obs) + ' km/h';
    }
  } catch (_) { return out; }
  return out;
}

// The ON-TRAIL card.
//
// Same shell, same tokens, same hosts, same collapse control — a different
// CARD, because the questions change when you start walking. The pre-trip
// version answers "may I go?" (a readiness score over five pillars, a blocker
// you repair, a departure window). Mid-trip none of those are live: the start
// date has passed on purpose, the pack is closed, and the forecast has been
// reviewed an hour ago. What is live is STATE — where you are, how much light
// is left, what it is doing, whether you have water, and who to call.
//
// So the readiness percentage, the pillar radar, the blocker repair and the
// Departs/Window/Gear cells are all GONE here, and the one blocker that
// survives is the only pre-trip item that is still news on trail: no
// emergency contact. Every value is read from the seam that owns it; an absent
// seam drops its ROW rather than printing a placeholder (see the _trail*
// helpers above).

function _tdccHasHeadlamp() {
  try {
    if (typeof isPluginEnabled === 'function' && !isPluginEnabled('gearManager')) return false;
    var store = (typeof window !== 'undefined') ? window.appDataStore : null;
    var g = store && typeof store.getGearList === 'function' ? store.getGearList() : null;
    if (!Array.isArray(g)) return false;
    for (var gi = 0; gi < g.length; gi++) {
      var name = String((g[gi] && g[gi].name) || '');
      if (/headlamp|flashlight|head torch|torch|lantern/i.test(name)) return true;
    }
  } catch (_) {}
  return false;
}

function _buildTrailSunRows(draft, daylight, wData, nowMins, nowMs, opts) {
  opts = opts || {};
  // Default: show the sunset countdown only in the last hour. A host may
  // override with opts.maxSunsetLeftMins.
  var maxLeft = (typeof opts.maxSunsetLeftMins === 'number' && isFinite(opts.maxSunsetLeftMins))
    ? opts.maxSunsetLeftMins : SUN_ROW_MAX_LEFT_MINS;
  var _sunRowsRelevant = !_tripStartsAfterToday(draft, nowMs);
  var sunEvent = _sunRowsRelevant ? _trailSunEvent(daylight, wData, nowMins) : null;
  var daylightHtml = '';
  var sunIsUp = !(daylight && !daylight.polar && daylight.sunriseMins != null && daylight.nowMins < daylight.sunriseMins);
  var sunNotSet = !(daylight && !daylight.polar && daylight.sunsetMins != null && typeof daylight.nowMins === 'number' && daylight.nowMins >= daylight.sunsetMins);
  var sunRowNearEnough = !!(daylight && (daylight.leftMins == null || daylight.leftMins <= maxLeft));
  if (_sunRowsRelevant && sunRowNearEnough && daylight && !daylight.polar && daylight.sunsetMins != null && sunIsUp && sunNotSet && daylight.leftMins != null && daylight.leftMins > 0) {
    var tone = 'ok', leftTxt = _trailDuration(daylight.leftMins);
    if (daylight.leftMins != null && daylight.leftMins < 45) tone = 'crit';
    else if (daylight.leftMins != null && daylight.leftMins < 120) tone = 'warn';
    var sunsetTxt = _tdccT('dashboard.widget.tripDialerCompanion.trailSunset', 'Sunset {time} · {left} left', {
      time: _trailClock(daylight.sunsetMins), left: leftTxt
    });
    // The final hour before sunset IS the golden hour. A host that asked for
    // the last-hour window can name it, so the deadline doubles as the light
    // advice (user request 2026-11-24).
    if (opts.goldenHourNote && daylight.leftMins <= 60) {
      sunsetTxt += ' \u00b7 ' + _tdccT('dashboard.widget.tripDialerCompanion.trailGoldenHour', 'golden hour');
    }
    if (sunEvent && sunEvent.kind === 'sunset') {
      var _sunTail = _trailTempTail(sunEvent, 'low');
      var _overnight = !!_overnightTrip(draft);
      var _hasHeadlamp = _tdccHasHeadlamp();
      var _hlOn = _hasHeadlamp ? _tdccT('dashboard.widget.tripDialerCompanion.trailSunsetHeadlampOn', 'turn on your headlamp') : '';
      var _sunAdvice;
      if (!_overnight) {
        _sunAdvice = _tdccT('dashboard.widget.tripDialerCompanion.trailSunsetReturn', 'try to get back as soon as you can');
        if (_hlOn) _sunAdvice += ' \u00b7 ' + _hlOn;
      } else if (tone === 'crit') {
        _sunAdvice = _tdccT('dashboard.widget.tripDialerCompanion.trailSunsetCamp', 'make camp now');
        if (_hlOn) _sunAdvice += ' \u00b7 ' + _hlOn;
      } else {
        _sunAdvice = _hlOn || _tdccT('dashboard.widget.tripDialerCompanion.trailSunsetGear', 'headlamp ready after sunset');
      }
      sunsetTxt += (_sunTail ? _sunTail : '') + ' \u00b7 ' + _sunAdvice;
    }
    var sunPct = 0;
    if (daylight.leftMins != null && isFinite(daylight.leftMins)) {
      var sunTotal = (typeof daylight.sunsetMins === 'number' && typeof daylight.sunriseMins === 'number')
        ? (daylight.sunsetMins - daylight.sunriseMins) : 0;
      if (sunTotal > 0) sunPct = Math.max(0, Math.min(100, Math.round((daylight.leftMins / sunTotal) * 100)));
      else sunPct = Math.max(0, Math.min(100, Math.round((daylight.leftMins / maxLeft) * 100)));
    }
    daylightHtml = '<div class="br-ot-sun' + (tone === 'ok' ? ' ok' : (tone === 'crit' ? ' crit' : '')) + '">'
      + '<div class="br-ot-sun-main"><span aria-hidden="true">🌇</span> '
      + '<span class="br-ot-sun-txt">' + _tdccEsc(sunsetTxt) + '</span></div>'
      + '<div class="br-ot-sun-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + sunPct + '" aria-label="' + _tdccEsc(leftTxt + ' of light left') + '">'
      + '<i style="width:' + sunPct + '%"></i></div></div>';
  }
  var sunriseHtml = '';
  if (_sunRowsRelevant && sunEvent && sunEvent.kind === 'sunrise') {
    var riseAdvice = sunEvent.hot
      ? _tdccT('dashboard.widget.tripDialerCompanion.trailSunriseHeat', 'move now — the heat builds from here')
      : _tdccT('dashboard.widget.tripDialerCompanion.trailSunriseCool', 'best window to move is first light');
    var sunriseTxt = _tdccT('dashboard.widget.tripDialerCompanion.trailSunrise', 'Sunrise {time} — in {left}', {
      time: _trailClock(sunEvent.mins), left: _trailDuration(sunEvent.leftMins)
    }) + _trailTempTail(sunEvent, 'high') + ' \u00b7 ' + riseAdvice;
    sunriseHtml = '<div class="br-ot-sunrise" data-sunrise-mins="' + Number(sunEvent.mins) + '">'
      + '<span aria-hidden="true">🌅</span> '
      + '<span>' + _tdccEsc(sunriseTxt) + '</span></div>';
  }
  return { daylightHtml: daylightHtml, sunriseHtml: sunriseHtml, sunEvent: sunEvent };
}

function _tdccNowMins() {
  var d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}
function _tdccRefreshSunriseRows() {
  try {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var now = _tdccNowMins();
    var rows = document.querySelectorAll('.br-ot-sunrise[data-sunrise-mins]');
    for (var i = 0; i < rows.length; i++) {
      var mins = Number(rows[i].getAttribute('data-sunrise-mins'));
      if (isFinite(mins) && now >= mins) rows[i].hidden = true;
    }
  } catch (_) {}
}
try {
  if (typeof window !== 'undefined') {
    if (window.__tdSunriseRefreshTimer) clearInterval(window.__tdSunriseRefreshTimer);
    window.__tdSunriseRefreshTimer = setInterval(_tdccRefreshSunriseRows, 30000);
    _tdccRefreshSunriseRows();
  }
} catch (_) {}

export function renderTrailSunWarningHtml(params) {
  params = params || {};
  var draft = params.draft || {};
  var env = params.env || {};
  var wData = env.weatherData || params.weatherData || null;
  var nowMs = _trailNowMs(params);
  var nowMins = _trailNowMins(nowMs);
  var progress = _trailProgress(draft);
  var daylight = _trailDaylight(draft, progress, nowMs);
  var rows = _buildTrailSunRows(draft, daylight, wData, nowMins, nowMs, {
    maxSunsetLeftMins: params.maxSunsetLeftMins,
    goldenHourNote: params.goldenHourNote
  });
  return (rows.sunriseHtml || '') + (rows.daylightHtml || '');
}

function _renderOnTrailCard(params, phase) {
  var draft = params.draft || {};
  var env = params.env || {};
  var isPluginEnabled = env.isPluginEnabled || _defaultPluginOn;
  // Pre-trip readiness (gear verdict) is deliberately not computed here: the
  // on-trail card never renders the pre-trip checks line — it is hidden once
  // the trip is active (user request). Readiness lives in the Trip Dialer
  // this card opens.
  var contact = env.emergencyContact || _emergencyContact();
  var sosSaved = !!(contact.name || contact.phone);
  // The on-trail SOS line is a TRAVEL HELPER capability, like the pillar it
  // mirrors: with the plugin off there is no contact to report and no editor to
  // open, so the card does not raise it at all (user report 2026-11). Declared
  // BEFORE the blocker below reads it.
  var sosOn = isPluginEnabled('travelHelper');
  var wData = env.weatherData || null;
  var cur = (wData && wData.current) ? wData.current : null;
  // ONE clock for every time-relative row on this card (the sun window, the
  // daylight deadline, the elapsed line), so they cannot disagree about what
  // time it is. `params.now` pins it; hosts pass nothing.
  var nowMs = _trailNowMs(params);
  var nowMins = _trailNowMins(nowMs);
  var progress = _trailProgress(draft);
  var returnProj = _trailReturnProjection(draft, params, progress);
  var daylight = _trailDaylight(draft, progress, nowMs);
  var water = _trailWater(draft);
  var elapsed = _trailElapsed(nowMs);
  // The sun event that is CLOSE, if any — the sunrise window before the sun is
  // up, or the last stretch of light before it sets (see _trailSunEvent).

  var headSub = _tdccT('dashboard.widget.tripDialerCompanion.live', ' · Live', {});
  if (elapsed != null) {
    headSub = _tdccT('dashboard.widget.tripDialerCompanion.trailLive', ' · On trail {t}', { t: _trailDuration(elapsed) });
  }

  // NO PROGRESS BAR ON THIS CARD (user request 2026-12-11: "remove <the
  // br-ot-prog block>"). Progress has one home on a walk — the Active Trip hero
  // footer's bar, beside the CTA — and this card's own copy stated the same
  // journey a second time, in a second shape (a percentage over a route track)
  // that disagreed with the footer's clock edge and stops. `progress` is still
  // read below: the next row, the nearby places, the back-by projection and the
  // daylight window all measure from it. Only the drawing went away.

  // Next stop + the ACTION that advances it. The card is where the walker
  // already is, so checking in belongs here — not one tab away from the thing
  // it is about. The host supplies the label (and therefore the permission):
  // a card rendered without a host (the Briefing panel's preview) shows no
  // check-in, because it has no live trip to advance.
  // The places the route passes. They ride the NEXT row (user request
  // 2026-12-04), which is the row the walker can act on right now: the stop, its
  // time, its check-in, then what is near it.
  var poiNearby = _trailNearbyPlaces(draft, progress && (progress.nextWp || null));
  var poiHtml = '';
  if (poiNearby.length) {
    var poiTitle = _tdccT('widget.tripRouteFull.poisTitle', 'Nearby places', {});
    // ONE PLACE, THE NEAREST, AND THE DOOR TO THE REST (user request
    // 2026-12-14: "here only show the nearest POI and the see all … all in 1
    // line"). Three rows made the next stop's card the tallest thing on the
    // panel for places the walker is not at yet. The order is DISTANCE, not
    // detection order — the list arrived as 0.8 / 1.6 / 0.2 km.
    var poiCap = 1;
    var poiRows = '';
    var poiSorted = poiNearby.slice().sort(function (_pa, _pb) {
      var _ka = (_pa && _pa.routeKm != null && isFinite(Number(_pa.routeKm))) ? Number(_pa.routeKm) : Infinity;
      var _kb = (_pb && _pb.routeKm != null && isFinite(Number(_pb.routeKm))) ? Number(_pb.routeKm) : Infinity;
      if (_ka === _kb) return 0;
      return _ka < _kb ? -1 : 1;
    });
    var RHpoi = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    for (var _poiI = 0; _poiI < Math.min(poiSorted.length, poiCap); _poiI++) {
      var _poi = poiSorted[_poiI] || {};
      var _poiName = String(_poi.name || '').trim() || _tdccT('widget.tripRouteFull.poiUnnamed', 'Saved place', {});
      var _poiKm = '';
      if (_poi.routeKm != null && RHpoi && typeof RHpoi.fmtRouteDist === 'function') {
        try {
          var _poiDist = RHpoi.fmtRouteDist(_poi.routeKm);
          if (_poiDist) {
            _poiKm = _tdccT('widget.tripRouteFull.poiFromRoute', '{km} from the route', { km: _poiDist });
          }
        } catch (_) { _poiKm = ''; }
      }
      poiRows += '<button type="button" class="br-ot-pois-row" data-br-trail-action="' + TRAIL_ACTIONS.pois + '"'
        + ' aria-label="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.poiOpen', 'Open {name} in Nearby POIs', { name: _poiName })) + '"'
        + (_poiKm ? ' title="' + _tdccEsc(_poiKm) + '"' : '') + '>'
        + '<span class="br-ot-pois-ico" aria-hidden="true">\uD83D\uDCCD</span>'
        + '<span class="br-ot-pois-name">' + _tdccEsc(_poiName) + '</span>'
        + (_poiKm ? '<span class="br-ot-pois-km">' + _tdccEsc(_poiKm) + '</span>' : '')
        + '<span class="br-ot-pois-go" aria-hidden="true">\u2192</span>'
        + '</button>';
    }
    if (poiNearby.length > poiCap) {
      // The door counts EVERY place, so the one shown is never read as the
      // whole list.
      poiRows += '<button type="button" class="br-ot-pois-row br-ot-pois-more" data-br-trail-action="' + TRAIL_ACTIONS.pois + '">'
        + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.poiSeeAll', 'See all {n} places', { n: poiNearby.length }))
        + '</button>';
    }
    poiHtml = '<div class="br-ot-pois">'
      + '<div class="br-ot-pois-head">' + _tdccEsc(poiTitle) + '</div>'
      + '<div class="br-ot-pois-list" role="group" aria-label="' + _tdccEsc(poiTitle) + '">' + poiRows + '</div>'
      + '</div>';
  }

  // The next stop, in the shape the route pane's own stop row uses (user
  // request 2026-12-04): the NAME, its TIME, then a foot that carries the walk's
  // state and the ONE action — and, under it, the places the stop is near.
  var nextRowHtml = '';
  if (progress && progress.name) {
    var _checkinLbl = (params.onTrail && params.onTrail.checkinLabel) ? String(params.onTrail.checkinLabel) : '';
    // NO STATE WORD (user request 2026-12-04: "we don't need 'You are here'").
    // The row already names the stop, states when the walk reaches it and
    // carries the one action, so a "You are here" / "Heading to" chip said
    // nothing the row did not — and "here" was the wrong place whenever a stop
    // was logged. The foot is the check-in and nothing else.
    var _nextMeta = _trailNextStopMeta(draft, progress.nextWp, progress.nextIndex);
    var _nextName = String(progress.name || '');
    var _isFinalStop = false;
    var _isReturnStop = false;
    // A PLACE CAN BE BOTH ENDS OF THE WALK (user report 2026-12-13: the card said
    // "Check in · Final destination · Ciudad Real" for a stop the log beside it
    // stated as "Start · Ciudad Real", on a trip that had not left yet). A
    // one-stop trip, or an out-and-back whose return is the trailhead, has one
    // place that is both the first and the last — and the last-wins reading named
    // the destination for an act that is the DEPARTURE. The departure is the
    // first stop with nothing logged, the same rule the route pane uses.
    var _isDepartureStop = (progress.nextIndex === 0 && Number(progress.done || 0) === 0);
    try {
      if (typeof window !== 'undefined' && typeof window.atCurrentLocation === 'function') {
        var _loc2 = window.atCurrentLocation(draft || {});
        var _wps2 = (_loc2 && Array.isArray(_loc2.waypoints)) ? _loc2.waypoints : [];
        _isFinalStop = (!_isDepartureStop && _wps2.length > 0 && progress.nextIndex === _wps2.length - 1);
        var _nw = (progress.nextIndex >= 0 && _wps2[progress.nextIndex]) ? _wps2[progress.nextIndex] : null;
        _isReturnStop = !!(_nw && (_nw._derivedReturn === true || _nw.role === 'return' || String(_nw.id) === 'wp-return'));
      }
    } catch (_) {}
    var _checkinFullLbl = _checkinLbl;
    var _checkinText = _checkinLbl;
    if (_checkinLbl) {
      if (_isDepartureStop) {
        // SAY WHICH END THIS IS. The label names the start for the same reason it
        // names the final destination at the far end: the reader has to know what
        // the press records, and "Check in · Ciudad Real" said neither. The word
        // is START, not "Start destination" (user direction 2026-12-14): a
        // departure is where the walk begins, so it is not a destination at all.
        _checkinFullLbl = _tdccT('widget.tripRoute.checkInStartDest', 'Check in \u00b7 Start \u00b7 {name}', { name: _nextName });
        _checkinText = _tdccT('widget.tripRoute.checkInStartDestShort', 'Check in \u00b7 Start');
      } else if (_isFinalStop) {
        var _retName = _nextName;
        if (_isReturnStop && _retName && !/^return to\s/i.test(_retName) && !/^volver a\s/i.test(_retName)) {
          _retName = _tdccT('widget.activeTrip.status.returnTo', 'Return to') + ' ' + _retName;
        }
        _checkinFullLbl = _tdccT('widget.tripRoute.checkInFinal', 'Check in \u00b7 Final destination \u00b7 {name}', { name: _retName });
        _checkinText = _tdccT('widget.tripRoute.checkInFinalShort', 'Check in \u00b7 Final destination');
      } else {
        _checkinFullLbl = _checkinLbl + ' \u00b7 ' + _nextName;
        _checkinText = _checkinLbl;
      }
    }
    nextRowHtml = '<div class="br-ot-nextrow">'
      + '<div class="br-ot-nextmain">'
      +   '<b class="br-ot-nextname" id="atf-status-next-name">' + _tdccEsc(progress.name) + '</b>'
      +   (_nextMeta ? '<div class="br-ot-nextmeta">' + _tdccEsc(_nextMeta) + '</div>' : '')
      + '</div>'
      + '<div class="br-ot-nextfoot">'
      +   (_checkinLbl ? '<button type="button" class="br-ot-checkin" data-br-checkin="1" aria-label="'
        + _tdccEsc(_checkinFullLbl) + '">'
        + _tdccEsc(_checkinText)
        + '</button>' : '')
      + '</div>'
      + poiHtml
      + '</div>';
  }

  // Sun/sunrise rows: shared with Trip Route panel so the warning can't drift.
  var _sunRows = _buildTrailSunRows(draft, daylight, wData, nowMins, nowMs);
  var daylightHtml = _sunRows.daylightHtml;
  var sunriseHtml = _sunRows.sunriseHtml;

  // The one pre-trip fact that is still news on trail. On trail a missing
  // emergency contact is not a quarter of a readiness score — it is the thing
  // that decides whether anyone can find you.
  var blockerHtml = '';
  if (!sosSaved && sosOn) {
    blockerHtml = '<button type="button" class="br-tp-blocker br-tp-blocker--action" data-br-trail-action="'
      + TRAIL_ACTIONS.sos + '"><span class="br-tp-ico" aria-hidden="true">📡</span> '
      + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.trailSosBlocker', 'No emergency contact — anyone searching for you has no number', {}))
      + '<span class="br-tp-blocker-cta" aria-hidden="true">→</span></button>';
  }

  // The control cells. Each names where it goes, so each carries an accessible
  // name beyond its label+value ("Water — open the hydration panel").
  //
  // The temperature cell is GONE (user request): on trail the question is not
  // how warm it is — the Conditions card answers that — it is how fast to walk,
  // so the first cell is the RECOMMENDED PACE for this activity.
  // WHAT IS IN THE BAG BEATS WHAT WAS PLANNED (user request 2026-12-08: "if ON
  // trail mode … we don't care about what is planned but what it is packed in the
  // gear backpack"). This body IS the on-trail card — the prep card is a
  // different render — so the bag is the figure whenever it can be read; a pack
  // that cannot be read leaves the plan in place rather than claiming an empty
  // one.
  var packedLoad = _trailPackedLoad();
  var waterVal = '—';
  if (packedLoad && water && water.planned != null) {
    waterVal = _tdccT('dashboard.widget.tripDialerCompanion.trailWaterPackedOfPlanned',
      '{packed} L packed / {planned} L planned', { packed: packedLoad.waterL, planned: water.planned });
  } else if (packedLoad) {
    waterVal = _tdccT('dashboard.widget.tripDialerCompanion.trailWaterPacked',
      '{l} L in your pack', { l: packedLoad.waterL });
  } else if (water) {
    waterVal = (water.left != null)
      ? _tdccT('dashboard.widget.tripDialerCompanion.trailWaterLeft', '{l} L left', { l: water.left })
      : _tdccT('dashboard.widget.tripDialerCompanion.trailWaterPlanned', '{l} L planned', { l: water.planned });
  }
  var sosVal = sosSaved
    ? _tdccT('dashboard.widget.tripDialerCompanion.trailSosSaved', '{name} · saved', { name: (contact.name || contact.phone) })
    : _tdccT('dashboard.widget.tripDialer.radarNotSet', 'Not set', {});

  function trailCell(action, icon, labelKey, labelFallback, value) {
    var label = _tdccT(labelKey, labelFallback, {});
    return '<button type="button" class="br-ot-cell br-ot-cell--action" data-br-trail-action="' + action + '"'
      + ' aria-label="' + _tdccEsc(label + ' · ' + _tdccT('dashboard.widget.tripDialerCompanion.trailOpen', 'Open {label}', { label: label })) + '">'
      + '<span class="br-ot-cell-lbl"><span class="br-tp-ico" aria-hidden="true">' + icon + '</span> ' + _tdccEsc(label) + '</span>'
      + '<strong class="br-ot-cell-val" title="' + _tdccEsc(value) + '">' + _tdccEsc(value) + '</strong>'
      + '</button>';
  }

  // PACE first: the recommended pace is the card's answer to "how fast should I
  // be walking", stated as a reference the walker can hold themselves to.
  var pace = _trailPaceInfo(draft);
  // The hint states the BAND and, once the walk has records, whether the walker
  // is inside it: "Ahead · plan 3.8–5.2 km/h". One line, because this cell has
  // room for one.
  var paceHint = pace.rangeTxt
    ? ((pace.statusTxt ? pace.statusTxt + ' · ' : '')
      + _tdccT('dashboard.widget.tripDialerCompanion.cellPaceRange', 'plan {range}', { range: pace.rangeTxt }))
    : (pace.statusTxt || _tdccT('dashboard.widget.tripDialerCompanion.cellPaceHint', 'plan'));
  // MOVEMENT WINS (user request 2026-11-28): once the check-ins give a real
  // pace, that is what the card states — the plan moves down to the hint, where
  // it still answers "is this fast or slow?". No movement yet keeps the plan as
  // the value, because there is nothing measured to show.
  var paceLive = !!(pace.obsKph > 0);
  var cells = '<div class="br-ot-cell br-ot-cell--pace' + (paceLive ? ' is-live' : '') + '">'
    + '<span class="br-ot-cell-lbl"><span aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgFootprints || '') + '</span> '
    + _tdccEsc(paceLive
      ? _tdccT('dashboard.widget.tripDialerCompanion.cellPaceLive', 'Live pace')
      : _tdccT('dashboard.widget.tripDialerCompanion.cellPace', 'Planned pace')) + '</span>'
    + '<strong class="br-ot-cell-val">' + _tdccEsc(paceLive ? pace.obsTxt : (pace.paceTxt || '—')) + '</strong>'
    + '<span class="br-ot-cell-hint">' + _tdccEsc(paceHint) + '</span>'
    + '</div>';
  // NO WATER OR FOOD CELL ON THIS CARD (user request 2026-12-12: remove the
  // 'Water' and 'Food & electrolytes' cells). The hydration card states both,
  // with the amounts a walker can press; repeating them here, in a cell whose
  // press only opened a panel, said the same plan twice.
  // No pre-trip checks line here (user request: hidden while the trip is
  // active). This card renders only for the active phase, so the whole
  // "N pre-trip checks still open — …" / "Pre-trip checks confirmed" family
  // never ships on trail; the Trip Dialer panel owns readiness.

  // The host's live facts (clock, planned return, the check-in action and the
  // door to the itinerary) arrive as a small OBJECT, never as a blob of markup:
  // the card owns the layout, so it can drop what it already states and the
  // two surfaces cannot render the same fact twice.
  var host = (params.onTrail && typeof params.onTrail === 'object') ? params.onTrail : null;
  var clockTxt = (host && host.clock) ? String(host.clock)
    : (elapsed != null ? _trailDuration(elapsed) : '');
  var retTxt = (host && host.returnLabel) ? String(host.returnLabel) : '';
  // A RETURN THAT HAS ALREADY HAPPENED IS NOT A PROMISE (user report
  // 2026-11-30: "if NOW is now later than the trip window (so the return
  // datetime has passed) we need to indicate it here, perhaps using some
  // tint"). The planned return keeps its clock — it is the plan — but the row
  // is tinted and says the window is over, from the ONE overdue seam
  // (`atTripWindowEndInfo`: planned end + the app's fixed grace). No seam → no
  // claim: a card that cannot date the window stays neutral rather than
  // guessing from its own clock.
  var windowPast = false;
  var windowAgo = '';
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.atTripWindowEndInfo === 'function') {
        var winEnd = window.atTripWindowEndInfo();
        // PAST THE PLANNED END, not the app's 60-minute grace: the grace delays
        // the "overdue" banner, it does not make a passed return clock true.
        windowPast = !!(winEnd && (winEnd.overdue
          || (typeof winEnd.minsLeft === 'number' && winEnd.minsLeft < 0)));
        if (winEnd && winEnd.overdue && winEnd.overdue.label) windowAgo = String(winEnd.overdue.label);
      } else if (typeof window.atDeriveTripOverdue === 'function') {
        var od = window.atDeriveTripOverdue();
        windowPast = !!od;
        if (od && od.label) windowAgo = String(od.label);
      }
    }
  } catch (_) { windowPast = false; windowAgo = ''; }
  var windowOverHtml = windowPast
    ? ' · <span class="br-ot-back-past">' + _tdccEsc(windowAgo
      ? _tdccT('dashboard.widget.tripDialerCompanion.trailWindowOver',
        'window over · {ago} past', { ago: windowAgo })
      : _tdccT('dashboard.widget.tripDialerCompanion.trailWindowPast', 'window over')) + '</span>'
    : '';
  // The projection rides the SAME row as the plan it is measured against:
  // "Back by 08:00 · proj. 15:34 (+24 min)". Under the dead band the delta is
  // omitted — schedule noise is not news (§3.9).
  var projHtml = '';
  if (returnProj && returnProj.label) {
    var projDelta = '';
    var dMin = Number(returnProj.deltaMin);
    if (isFinite(dMin) && Math.abs(dMin) > 5) {
      // The SAME delta wording as the Trail chronology (at.trail.return*), so
      // the two surfaces cannot drift apart.
      projDelta = dMin > 0
        ? _tdccT('at.trail.returnBehind', '+{n} min vs plan', { n: dMin })
        : _tdccT('at.trail.returnAhead', '−{n} min vs plan', { n: Math.abs(dMin) });
    }
    projHtml = ' · <span class="br-ot-back-proj">'
      + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.trailProj', 'proj.')) + ' <b>' + _tdccEsc(returnProj.label) + '</b>'
      + (projDelta ? ' <span class="br-ot-back-delta">(' + _tdccEsc(projDelta) + ')</span>' : '')
      + '</span>';
  }

  return ''
    + '<div class="br-card br-card--tripprep br-clickable br-ot-card" role="button" tabindex="0" data-trip-dialer-companion="1">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRocket || '') + '</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialer.title', 'Trip Dialer - Assistant', {})) + (host ? '' : '<span class="br-card-sub">' + _tdccEsc(headSub) + '</span>') + '</span>'
    // NO ⛶ IN THE HEAD (user request 2026-11-21: "hide <svg …> in the trip
    // dialer"). The card is its own door — a press opens the full view — and
    // the widget chrome already carries the expand control for the same
    // surface, so this copy was a second button for one action. Only the
    // collapse toggle stays in the head.
    +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.toggleAria', 'Toggle Trip Dialer details', {})) + '" title="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.toggleTitle', 'Collapse/Expand', {})) + '">▾</button>'
    +   '</div>'
    +   '<div class="br-card-sep"></div>'
    +   '<div class="br-ot-body">'
    +     '<div class="br-ot-top">'
    +       (clockTxt ? '<button type="button" class="br-ot-clock" id="atf-status-big" data-at-clock-toggle="1" aria-label="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.clockToggle', 'Toggle total/lap time', {})) + '"><span aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgClock || '') + '</span> <span data-at-clock-value="1">' + _tdccEsc(clockTxt.replace(/^[^\d]+/, '')) + '</span></button>' : '')
    +       (retTxt ? '<div class="br-ot-back' + (windowPast ? ' is-past' : '') + '"><span>' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.trailBackBy', 'Back by', {})) + '</span> <b>' + _tdccEsc(retTxt) + '</b>' + projHtml + windowOverHtml + '</div>' : '')
    +     '</div>'
    +     nextRowHtml
    +     sunriseHtml
    +     daylightHtml
    +     blockerHtml
    +     '<div class="br-ot-grid">' + cells + '</div>'
    +     ((host && host.routeTab) ? '<button type="button" class="br-ot-door" data-jump-tab="route">' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.trailAllStops', 'All stops', {})) + ' →</button>' : '')
    +   '</div>'
    + '</div>';
}

// Renders one card. `params` is what collectCompanionParams() returns, plus
// three host-supplied extras:
//   phase       'prep' | 'active' | 'wrap' (defaults to the draft-derived phase)
//   now         the clock the ON-TRAIL card renders at (Date | ISO | ms). Optional:
//               omitted, the card reads the live clock. Tests pin it so the
//               time-relative rows (sunrise window, daylight deadline) are asserted
//               at a stated hour rather than at whatever hour the suite runs.
//   onTrailHtml trusted markup from an on-trail host (the Active Trip's clock,
//               planned return, window bar, chips and doors). It renders inside
//               the card and replaces the header's coarse '· On trail' sub, so
//               the merged card states one clock, not two.
export function renderCompanionCardHtml(params) {
  var draft = params.draft;
  if (!draft) return '';

  var phase = params.phase || (draft ? 'prep' : 'idle');

  // The ON-TRAIL card is a different card, not a different number.
  if (phase === 'active') return _renderOnTrailCard(params, phase);

  var gear = params.gear || { packed: 0, total: 0 };
  var verdict = params.verdict || computeCompanionReadiness(draft, gear, params.env);
  var departs = params.departs || '—';
  var tripWindow = params.tripWindow || '';
  var crewTxt = params.crewTxt || '';
  var isPluginEnabled = (params.env && params.env.isPluginEnabled) || (function () { return true; });

  var gearTxt = gear.total > 0
    ? _tdccT('dashboard.widget.tripDialer.gearPkd', '{packed}/{total} pkd', { packed: gear.packed, total: gear.total })
    : (phase === 'prep' ? _tdccT('dashboard.widget.tripDialerCompanion.gearPackChecklist', 'Pack checklist') : '—');
  // HOW FAR THE TRIP IS (user request 2026-12-14: "we need a fourth element
  // (cell)" — Departs / Window / Gear left the second row half empty). The
  // distance is the trip's OWN stated figure, read the same way the pace cell
  // reads it; a trip that states none draws no cell rather than a made-up one.
  var distTxt = '';
  try {
    var _distKm = Number(draft && (draft.distanceKm != null ? draft.distanceKm
      : (draft.distance != null ? draft.distance
      : (draft.routeDistance != null ? draft.routeDistance
      : (draft.route && (draft.route.distance != null ? draft.route.distance : draft.route.totalDistance))))));
    if (isFinite(_distKm) && _distKm > 0) distTxt = (Math.round(_distKm * 10) / 10) + ' km';
  } catch (_) { distTxt = ''; }
  var paceTxt = '';
  try {
    var _paceDist = Number(draft && (draft.distanceKm != null ? draft.distanceKm
      : (draft.distance != null ? draft.distance
      : (draft.routeDistance != null ? draft.routeDistance
      : (draft.route && (draft.route.distance != null ? draft.route.distance : draft.route.totalDistance))))));
    var _paceHours = Number(draft && (draft.durationHours != null ? draft.durationHours
      : (draft.durationDays != null ? (Number(draft.durationDays) * 24) : NaN)));
    if (!(isFinite(_paceDist) && _paceDist > 0 && isFinite(_paceHours) && _paceHours > 0)) {
      var _paceStart = draft && (draft.startDate || draft.start);
      var _paceEnd = draft && (draft.endDate || draft.end);
      var _paceStartMs = _paceStart ? Date.parse(String(_paceStart)) : NaN;
      var _paceEndMs = _paceEnd ? Date.parse(String(_paceEnd)) : NaN;
      if (isFinite(_paceStartMs) && isFinite(_paceEndMs) && _paceEndMs > _paceStartMs) {
        _paceHours = (_paceEndMs - _paceStartMs) / 3600000;
      }
    }
    if (isFinite(_paceDist) && _paceDist > 0 && isFinite(_paceHours) && _paceHours > 0) {
      var _paceKph = _paceDist / _paceHours;
      if (isFinite(_paceKph) && _paceKph > 0) {
        paceTxt = (Math.round(_paceKph * 10) / 10).toFixed(1).replace(/\.0$/, '') + ' km/h';
      }
    }
  } catch (_) { paceTxt = ''; }

  // Pitch milestone (overnight trips, Pitch Guide on): the timeline's NEXT
  // pitch fact today — setting camp this evening, or breaking camp this
  // morning — and how long there is until it (user request 2026-12-11: "if
  // pitch is one for the trip (overnight) mention here how long do we have
  // until recommended camp (or camp break depending on the day)").
  //
  // The cell used to print the camp CLOCK alone, and it decided "overnight"
  // from `durationDays >= 1` — a plan that stores only a start/end window has
  // no such number, so the cell disappeared from exactly the trips that camp
  // (screenshot: Departs / Window / Gear, no pitch cell). It now asks the
  // verdict's own `pitchApplies` (the panel/card pillar rule) and states a
  // countdown, which is the question the user asked.
  var pitchCell = null;
  try {
    if (verdict.pitchApplies) pitchCell = _pitchMilestone(draft, _trailNowMs(params));
  } catch (_) { pitchCell = null; }
  var pitchCellTxt = pitchCell ? _pitchCellValue(pitchCell) : '';

  var pill = '', pillClass = '';
  if (phase === 'wrap') { pill = _tdccT('dashboard.widget.tripDialerCompanion.pillCompleted', 'Completed'); pillClass = 'success'; }
  else if (phase === 'active') { pill = _tdccT('dashboard.widget.tripDialerCompanion.pillOnTrail', '\uD83D\uDFE2 On Trail'); pillClass = 'live'; }
  else if (verdict.pending > 0) {
    // "% READY" was the defect (user report: 60% Ready with a serious hazard
    // still to acknowledge). The arithmetic was never wrong — 3 of 5 pillars
    // clear IS 60% — but the word beside it claimed something the score does
    // not mean: a percentage says how much is done, never that you may go.
    // A departure gate counted the same as "set an emergency contact", so a
    // trip that cannot legally start still read as 60% of the way there.
    //
    // The number is untouched and the outstanding count is the same set the
    // radar dots and the blocker line are drawn from, so the pill, the dots
    // and the blocker can no longer tell three different stories.
    // Same singular rule as the demoted on-trail line: one outstanding check
    // read as "1 checks to review".
    pill = verdict.pending === 1
      ? _tdccT('dashboard.widget.tripDialerCompanion.pillToReviewOne', '{pct}% · 1 check to review', { pct: verdict.pct })
      : _tdccT('dashboard.widget.tripDialerCompanion.pillToReview', '{pct}% · {n} checks to review', { pct: verdict.pct, n: verdict.pending });
    pillClass = 'warn';
  }
  else { pill = _tdccT('dashboard.widget.tripDialer.readyPct', '{pct}% Ready', { pct: verdict.pct }); pillClass = 'success'; }

  var radarLabel = function (key, fallback) {
    return '<span>' + _tdccEsc(_tdccT(key, fallback)) + '</span>';
  };
  // The label states the pillars this radar ACTUALLY draws. It used to be the literal
  // "5-pillar", which already lied whenever the pitch plugin was off and now
  // lies on every day trip (no camp ⇒ no pitch pillar) — a screen reader would
  // announce a fifth pillar that is not on screen.
  var microRadarHtml = '<div class="br-micro-radar" aria-label="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.radarAria', '{n}-pillar readiness summary', { n: verdict.total })) + '">'
    + '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.route ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarRoute', 'Route') + '</div>'
    + (isPluginEnabled('weather') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.weather ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarWeather', 'Weather') + '</div>' : '')
    + (isPluginEnabled('gearManager') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.gear ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarGear', 'Gear') + '</div>' : '')
    + (verdict.pitchApplies ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.pitch ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarPitch', 'Pitch') + '</div>' : '')
    + (isPluginEnabled('travelHelper') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.sos ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarSos', 'SOS') + '</div>' : '')
    + '</div>';

  var blockerHtml = (function () {
    // NO BLOCKER = NO LINE (user request 2026-11: "we don't need to show this
    // '<div class="br-tp-blocker ok">✅ No blockers — ready to depart</div>' we
    // already have the 100% ready badge"). The pill and the radar already say
    // the trip is clear; a second green sentence beside them restated that one
    // fact in a second vocabulary. The line now exists only to name what is
    // HOLDING the trip back.
    if (!verdict.blocker) return '';
    var action = BLOCKER_ACTIONS[verdict.blocker.key];
    var body = '<span class="br-tp-ico" aria-hidden="true">' + verdict.blocker.icon + '</span> '
        + _tdccEsc(verdict.blocker.label);
    if (!action) {
      return '<div class="br-tp-blocker' + (verdict.blocker.critical ? ' critical' : '') + '">' + body + '</div>';
    }
    // A real <button>, not role="button": Enter/Space, focus order and the
    // 44px target then come from the element. It is NESTED INSIDE a card that
    // is itself role="button", which is why every host's delegated handler must
    // stop this activation from also reaching the card.
    return '<button type="button" class="br-tp-blocker br-tp-blocker--action'
      + (verdict.blocker.critical ? ' critical' : '')
      + '" data-br-blocker-action="' + action + '">'
      + body
      + '<span class="br-tp-blocker-cta" aria-hidden="true">→</span>'
      + '</button>';
  })();


  return ''
    + '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRocket || '') + '</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialer.title', 'Trip Dialer - Assistant')) + (phase === 'active' ? '<span class="br-card-sub">' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.live', ' · Live')) + '</span>' : '') + '</span>'
    // NO ⛶ IN THE HEAD — the same rule as the live builder above (user request
    // 2026-11-21): the card press opens the full view and the widget chrome
    // carries the expand control, so the head keeps only its ▾ toggle.
    // The readiness pill sits IN the head, immediately left of the ▾ toggle
    // (user request 2026-11-23), not at the top of the card body: the pill is a
    // statement about the whole card, so it rides the row that names the card and
    // it stays readable while the body is collapsed.
    +     '<span class="br-tp-pill ' + pillClass + '">' + _tdccEsc(pill) + '</span>'
    +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.toggleAria', 'Toggle Trip Dialer details')) + '" title="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.toggleTitle', 'Collapse/Expand')) + '">▾</button>'
    +   '</div>'
    +   '<div class="br-card-sep"></div>'
    +   microRadarHtml
    +   blockerHtml
    +   '<div class="br-tp-grid">'
  // Each value carries a `title` holding the same escaped string: the value is
  // clamped to ONE line (see .br-tp-val in BriefingPanel.css), so a long window
  // like "Sep 25 23:33 – Sep 26 08:25" ellipsizes and the tooltip keeps the
  // full text reachable. A `title` is a TEXT attribute, so it carries the plain
  // escaped string — never markup (AGENTS.md §3.6).
    +     '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRocket || '') + '</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellDeparts', 'Departs')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(departs) + '">' + _tdccEsc(departs) + '</strong></div>'
    +     '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRoute || '') + '</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellDistance', 'Distance')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(distTxt || '—') + '">' + _tdccEsc(distTxt || '—') + '</strong></div>'
    +     (tripWindow ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgCalendar || '') + '</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellWindow', 'Window')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(tripWindow) + '">' + _tdccEsc(tripWindow) + '</strong></div>' : '')
    +     (paceTxt ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20a8 8 0 1 1 8-8"></path><path d="M12 12l4-2"></path><path d="M12 7v1"></path><path d="M16.5 8.5l-.7.7"></path></svg></span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellPace', 'Pace')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(paceTxt) + '">' + _tdccEsc(paceTxt) + '</strong></div>' : '')
    +     (pitchCell ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgCamp || '') + '</span> ' + _tdccEsc(pitchCell.kind === 'break'
      ? _tdccT('dashboard.widget.tripDialerCompanion.cellBreakCamp', 'Break camp')
      : _tdccT('dashboard.widget.tripDialerCompanion.cellPitchCamp', 'Pitch camp')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(pitchCellTxt) + '">' + _tdccEsc(pitchCellTxt) + '</strong></div>' : '')
    +     (isPluginEnabled('gearManager') ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgBox || '') + '</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.radarGear', 'Gear')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(gearTxt) + '">' + _tdccEsc(gearTxt) + '</strong></div>' : '')
    +   '</div>'
    + '</div>';
}

// ── Canonical param collector ───────────────────────────────────────────
// Gathers every input the card needs from the app's canonical sources so
// that EVERY surface rendering the card (Briefing side panel, Active Trip
// inspector, …) feeds it the SAME numbers instead of re-deriving them and
// drifting. opts:
//   { state, isPluginEnabled, weatherData, peakWind, hazardsNeedAck }
//   - state            'pre-deploy' | 'active' | 'complete' (optional;
//                      derived from window.atDeriveTripState / the mission
//                      stamps when omitted)
//   - isPluginEnabled  (id) => boolean (optional; falls back to
//                      window._isPluginEnabled, then the plugin_<id> key)
//   - weatherData      live weather payload (optional; read from the shared
//                      weather bridge for the draft's origin when omitted)
//   - hazardsNeedAck   boolean (optional; read from
//                      window.atHazardsNeedAcknowledgement when omitted)
export function collectCompanionParams(draft, opts) {
  opts = opts || {};
  var pluginOn = (typeof opts.isPluginEnabled === 'function') ? opts.isPluginEnabled : _defaultPluginOn;
  var phase = opts.state === 'active' ? 'active'
    : (opts.state === 'complete' ? 'wrap' : _phaseFromEnvironment());
  var gear = _gearFromChecklist();
  var wData = (opts.weatherData !== undefined)
    ? opts.weatherData : _weatherForDraft(draft, pluginOn);
  var wind = (opts.peakWind !== undefined) ? opts.peakWind : _peakWind(wData);
  var contact = _emergencyContact();
  var hazNeedAck = (typeof opts.hazardsNeedAck === 'boolean')
    ? opts.hazardsNeedAck : _hazardsNeedAck();
  return {
    draft: draft,
    phase: phase,
    gear: gear,
    departs: _departsFromDate(draft && draft.startDate),
    tripWindow: _tripWindowLabel(draft),
    crewTxt: _crewTxt(draft, pluginOn),
    env: {
      isPluginEnabled: pluginOn,
      weatherData: wData || null,
      peakWind: wind,
      emergencyContact: contact,
      hazardsNeedAck: hazNeedAck,
      weatherNeedsReview: _weatherNeedsReview(),
      gearNeedsConfirm: _gearNeedsConfirm(),
      // Stated, not re-derived: the host already knows the trip shape, and the
      // card is asked about pitch only when the trip actually camps.
      overnight: _overnightTrip(draft),
      // The readiness model needs to know the trip is RUNNING, because the
      // Route pillar stops being a gate (see computeCompanionReadiness).
      onTrail: phase === 'active'
    }
  };
}

export const TripDialerCompanionCard = {
  render: renderCompanionCardHtml,
  collect: collectCompanionParams,
  // Sun/sunrise warning for on-trail surfaces (Trip Route panel reuses this).
  renderTrailSunWarningHtml: renderTrailSunWarningHtml,
  // Perform a `data-br-blocker-action` value. Exported so BOTH hosts ask the one
  // owner instead of each growing its own switch (see BLOCKER_ACTIONS above).
  runBlockerAction: runBlockerAction,
  // Read by a host that renders its own pre-bridge fallback markup, so the
  // fallback's table cannot drift from this one.
  blockerActions: BLOCKER_ACTIONS,
  // The on-trail controls take the SAME shape, for the same reason: both hosts
  // delegate `data-br-trail-action` to this one resolver.
  runTrailAction: runTrailAction,
  trailActions: TRAIL_ACTIONS,
  // The card's check-in, for BOTH hosts (see runCheckin above): the same store
  // write the route card's "Start from here" performs.
  runCheckin: runCheckin
};

if (typeof window !== 'undefined') window.TripDialerCompanionCard = TripDialerCompanionCard;

// Private helpers (not part of the public card API).

function _defaultPluginOn(id) {
  try {
    if (typeof window !== 'undefined' && typeof window._isPluginEnabled === 'function') {
      return !!window._isPluginEnabled(id);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + id) !== 'false';
    }
  } catch (_) {}
  return true;
}

// Trip phase from the live state machine, then the mission stamps — the same
// ladder the Active Trip view and the briefing panel use.
function _phaseFromEnvironment() {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return 'active';
      if (st === 'complete') return 'wrap';
      return 'prep';
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (window.localStorage.getItem('mission_completed_at')) return 'wrap';
      if (window.localStorage.getItem('mission_deployed_at')) return 'active';
    }
  } catch (_) {}
  return 'prep';
}

// Packed / total from the PACK's own seam (`gearPackChecklistProgress`), which
// counts the list the pack DREW — plan rows included — and falls back to the
// stored checklist key (`td_gear_checklist`) only when that bridge is absent.
//
// The stored key is not the pack: it holds only rows with an entry, so this
// card said "0 of 2 packed" beside a Trip Dialer reading "0/15 pkd" for the
// same trip (user report: "this is stale again … we do need 1 source of
// truth"). The footer, the Active Trip and the Gear Pack all count through this
// seam; the card reads the same one now.
function _gearFromChecklist() {
  var out = { packed: 0, total: 0 };
  try {
    var seam = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (typeof seam === 'function') {
      var p = seam();
      if (p && typeof p.total === 'number') {
        return { packed: Number(p.packed) || 0, total: Number(p.total) || 0 };
      }
    }
  } catch (_) { /* no bridge answer: the stored checklist is the fallback */ }
  try {
    if (typeof window === 'undefined' || !window.localStorage) return out;
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return out;
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return out;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') { if (entry.packed) out.packed++; }
        else if (entry) { out.packed++; }
      }
      out.total = data.length;
      return out;
    }
    var keys = Object.keys(data);
    for (var k = 0; k < keys.length; k++) if (data[keys[k]]) out.packed++;
    out.total = keys.length;
  } catch (_) {}
  return out;
}

// Live weather for the draft's origin through the shared service bridge
// (same seam the Trip Dialer widget reads).
function _weatherForDraft(draft, pluginOn) {
  try {
    if (pluginOn && !pluginOn('weather')) return null;
    var ws = (typeof window !== 'undefined') && (window.__tdWeatherService || window.WeatherInteractor);
    if (ws && typeof ws.getWeatherData === 'function') {
      return ws.getWeatherData((draft && draft.origin) || 'Mock City', false,
        (draft && draft.forecastSource) || 'live') || null;
    }
  } catch (_) {}
  return null;
}

function _peakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') return wData.days[0].wind;
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

// Emergency contact the user stored on their profile (Crew & SOS pillar).
function _emergencyContact() {
  var out = { name: '', phone: '' };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return out;
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      out.name = String(parsed.emergencyName || '').trim();
      out.phone = String(parsed.emergencyPhone || '').trim();
    }
  } catch (_) {}
  return out;
}

// Has the user still got weather warnings to review?
//
// The pillar used to answer a DIFFERENT question — "did the weather request
// return anything?" (`done: !!wData && !hazNeedAck`). Those are not the same
// question: a forecast that loads fine can still carry HIGH/MED advisories
// the user has not confirmed, so the pillar read green and the card claimed
// 100% Ready while the review was still outstanding (user report: "I still
// have to review the weather condition warnings… the trip dialer doesn't
// detect that that is the case"). The canonical rule already existed in the
// Active Trip view — atWeatherStepSatisfied — so this READS it rather than
// re-deriving a weaker version. Degrades to `false` when that view is not
// mounted, which is the pre-existing behaviour.
function _weatherNeedsReview() {
  try {
    if (typeof window !== 'undefined' && typeof window.atWeatherStepSatisfied === 'function') {
      return !window.atWeatherStepSatisfied();
    }
  } catch (_) {}
  return false;
}

// Is the gear pack ticked but NOT confirmed?
//
// The pillar used to answer "is every box ticked?" (`packed === total`).
// Ticking is not confirming: `packedComplete` is set by the pack's own Confirm
// bar (globalFinishPacking), and the app already treats an unconfirmed pack as
// a real outstanding state — the pre-deploy hero shows a gear caution and the
// start dialog warns before proceeding. The canonical rule is
// atGearPackPending, so this reads it. It is deliberately NOT a hard gate: it
// only colours the pillar, matching that rule's documented "never a hard gate"
// stance (Start stays reachable through the soft-caution dialog).
// The canonical trip-shape answer (GearPackCore `_tripShapeFacts`), reached
// through the `window.__tdTripShapeFacts` seam because this card is loaded as
// a classic include. Fails CLOSED: no bridge ⇒ not an overnight trip.
// The next pitch milestone the plan states for TODAY, as
// `{ kind: 'camp' | 'break', clock, at, mins }` — or null when there is none.
//
// A walking day reads morning → evening, so breaking camp (the day's start
// advice) is asked FIRST and setting camp (its end advice) second. A break
// only exists after a night of the trip (day 2 onward), and a camp only while
// the trip still has a night in it — the last day breaks camp, it does not
// pitch one. Both clocks are `TripTimeAdvisor`'s own, the same engine the
// weather timeline's recommended camp / depart cells and the on-trail log
// print, so the card cannot state a different hour than the timeline it is
// summarising.
function _pitchMilestone(draft, nowMs) {
  try {
    var TTA = (typeof window !== 'undefined') ? window.TripTimeAdvisor : null;
    if (!TTA || typeof TTA.recommendedCamp !== 'function') return null;
    var now = isFinite(nowMs) ? Number(nowMs) : Date.now();
    var today = new Date(now);
    var dayMs = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    var startMs = (draft && draft.startDate) ? Date.parse(draft.startDate) : NaN;
    var startDayMs = NaN;
    if (isFinite(startMs)) {
      var sd = new Date(startMs);
      startDayMs = new Date(sd.getFullYear(), sd.getMonth(), sd.getDate()).getTime();
    }
    // A trip that has not begun has no camp to walk to yet: the Departs cell
    // already answers when it does.
    if (isFinite(startDayMs) && dayMs < startDayMs) return null;
    var endMs = NaN;
    try {
      var endRaw = draft && (draft.endDate || draft.end);
      endMs = endRaw ? Date.parse(endRaw) : NaN;
    } catch (_) { endMs = NaN; }
    var sun = (typeof TTA.computeSunTimes === 'function') ? TTA.computeSunTimes(today) : null;
    var campClock = String(TTA.recommendedCamp(today, sun) || '');
    var campMin = (typeof TTA.parseTimeToMinutes === 'function') ? TTA.parseTimeToMinutes(campClock) : null;
    var breakClock = '';
    var breakMin = null;
    if (typeof TTA.recommendedDepart === 'function') {
      var dep = TTA.recommendedDepart(draft, sun);
      if (dep) {
        breakClock = String(dep.time || dep.iso || '');
        var depIso = String(dep.iso || dep.time || '');
        breakMin = (depIso && typeof TTA.parseTimeToMinutes === 'function')
          ? TTA.parseTimeToMinutes(depIso) : null;
      }
    }
    var dayIndex = isFinite(startDayMs) ? Math.round((dayMs - startDayMs) / 86400000) : 0;
    if (dayIndex >= 1 && breakMin != null && isFinite(breakMin)) {
      var breakAt = dayMs + Number(breakMin) * 60000;
      if (now < breakAt) {
        return { kind: 'break', clock: breakClock, at: breakAt, mins: Math.round((breakAt - now) / 60000) };
      }
    }
    if (campMin != null && isFinite(campMin)) {
      var campAt = dayMs + Number(campMin) * 60000;
      // A camp that lands after the trip's window is not this trip's night.
      if (isFinite(endMs) && campAt > endMs) return null;
      if (now < campAt) {
        return { kind: 'camp', clock: campClock, at: campAt, mins: Math.round((campAt - now) / 60000) };
      }
      // The recommended hour has arrived and the trip still has this night:
      // the honest answer is "now", not a negative countdown.
      if (!isFinite(endMs) || now < endMs) {
        return { kind: 'camp', clock: campClock, at: campAt, mins: 0 };
      }
    }
  } catch (_) { /* no advisor → no cell, never a guess */ }
  return null;
}

// "8:14 PM · in 11h 14m" — the clock the timeline states, then how long until
// it. Same minute wording as the Departs cell, so the two countdowns in this
// grid read as one vocabulary.
function _pitchCellValue(m) {
  if (!m) return '';
  var mins = (typeof m.mins === 'number' && isFinite(m.mins)) ? Math.max(0, m.mins) : 0;
  var when;
  if (mins <= 0) {
    when = _tdccT('dashboard.widget.tripDialerCompanion.campNow', 'Now');
  } else if (mins < 60) {
    when = _tdccT('dashboard.widget.tripDialerCompanion.departsInMinutes', 'in {n}m', { n: mins });
  } else {
    var h = Math.floor(mins / 60);
    var rem = mins % 60;
    when = rem > 0
      ? _tdccT('dashboard.widget.tripDialerCompanion.departsInHoursMinutes', 'in {h}h {m}m', { h: h, m: rem })
      : _tdccT('dashboard.widget.tripDialerCompanion.departsInHours', 'in {h}h', { h: h });
  }
  return m.clock ? (m.clock + ' \u00b7 ' + when) : when;
}

function _overnightTrip(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.__tdTripShapeFacts === 'function') {
      var facts = window.__tdTripShapeFacts(draft || (typeof window !== 'undefined' && window.atReadTripDraft ? window.atReadTripDraft() : null));
      return !!(facts && facts.overnight);
    }
  } catch (_) {}
  return false;
}

function _gearNeedsConfirm() {
  try {
    if (typeof window !== 'undefined' && typeof window.atGearPackPending === 'function') {
      return !!window.atGearPackPending();
    }
  } catch (_) {}
  return false;
}

// Is the pack CONFIRMED (the pack's Confirm bar set packedComplete)?
//
// The pillar's other half. A confirmed pack is settled even when some rows are
// unticked, so readiness must ask this rather than treating "not every box
// ticked" as outstanding (user report 2026-11: a confirmed 16-of-18 pack was
// the top blocker with a warn dot). Absent bridge ⇒ not confirmed, which keeps
// the pre-existing rule (packed === total).
function _gearPackConfirmed() {
  try {
    if (typeof window !== 'undefined' && typeof window.atGearPackConfirmed === 'function') {
      return !!window.atGearPackConfirmed();
    }
  } catch (_) {}
  return false;
}

// Serious (red) hazards still awaiting acknowledgement — the live confirm
// state when the Active Trip view is mounted, else the DOM warn-red CTA.
function _hazardsNeedAck() {
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function') {
      return !!window.atHazardsNeedAcknowledgement();
    }
  } catch (_) {}
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      var cta = document.getElementById('at-confirm-weather-cta');
      if (cta && cta.className && String(cta.className).indexOf('warn-red') !== -1) return true;
    }
  } catch (_) {}
  return false;
}

function _departsFromDate(iso) {
  if (!iso) return '—';
  try {
    var ms = Date.parse(iso);
    if (isNaN(ms)) return '—';
    var diff = ms - Date.now();
    if (diff <= 0) return _tdccT('dashboard.widget.tripDialerCompanion.departsToday', 'Today');
    // Sub-day aware (user report): the old whole-day rounding collapsed
    // anything under half a day to a floor of 1, so a departure minutes
    // away read "1d left". Under 24h the countdown now counts hours and
    // minutes instead of lying about a whole day.
    var mins = Math.round(diff / 60000);
    if (mins < 60) return _tdccT('dashboard.widget.tripDialerCompanion.departsInMinutes', 'in {n}m', { n: Math.max(1, mins) });
    var hours = Math.floor(mins / 60);
    if (hours < 24) {
      var rem = mins % 60;
      return rem > 0
        ? _tdccT('dashboard.widget.tripDialerCompanion.departsInHoursMinutes', 'in {h}h {m}m', { h: hours, m: rem })
        : _tdccT('dashboard.widget.tripDialerCompanion.departsInHours', 'in {h}h', { h: hours });
    }
    return _tdccT('dashboard.widget.tripDialerCompanion.departsDaysLeft', '{n}d left', { n: Math.round(diff / 86400000) });
  } catch (_) { return '—'; }
}

// Planned trip window — the canonical `atTripRangeLabel` string
// ("<departure> – <return>", sub-day / multi-day aware) that the hero, the
// briefing panel and the status cards read, so the companion card can never
// disagree about the departure time or the planned return date/time. Returns
// '' when the seam is not loaded (pre-bridge boot) rather than inventing a
// window from different math.
function _tripWindowLabel(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.atTripRangeLabel === 'function') {
      var rl = window.atTripRangeLabel(draft);
      if (rl) return String(rl);
    }
  } catch (_) {}
  return '';
}

// Crew composition for the selected trip crew only (the draft's comma-
// separated id list) — counting the whole roster inflated the cell.
function _crewTxt(draft, pluginOn) {
  try {
    if (pluginOn && !pluginOn('adventureTeam')) return '';
    var members = null;
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getCrewMembers === 'function') {
        var m = window.appDataStore.getCrewMembers();
        if (Array.isArray(m)) members = m;
      }
    } catch (_) {}
    if (!members && typeof window !== 'undefined' && window.localStorage) {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        try {
          var raw = window.localStorage.getItem(key);
          var parsed = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) list = list.concat(parsed);
        } catch (_) {}
      });
      members = list;
    }
    var selected = String((draft && draft.crew) || '').split(',')
      .map(function (id) { return String(id || '').trim(); })
      .filter(function (id) { return !!id; });
    var humans = 0, pets = 0;
    if (Array.isArray(members)) {
      var byId = {};
      for (var mi = 0; mi < members.length; mi++) {
        var cm = members[mi];
        if (!cm || cm.isActive === false) continue;
        byId[String(cm.id || cm.name || '').trim()] = cm;
      }
      for (var si = 0; si < selected.length; si++) {
        var sm = byId[selected[si]];
        if (!sm) { humans++; continue; }
        if (sm.type === 'partner') pets++; else humans++;
      }
    } else if (selected.length) {
      humans = selected.length;
    }
    humans = humans > 0 ? humans : 1;
    // Pet pluralisation lives in the dict, not in hand-rolled string math.
    var petTxt = pets > 0
      ? (pets > 1
        ? _tdccT('dashboard.widget.tripDialerFull.crewPets', '{n} pets', { n: pets })
        : _tdccT('dashboard.widget.tripDialerFull.crewPet', '{n} pet', { n: pets }))
      : '';
    if (humans > 1 && petTxt) {
      return _tdccT('dashboard.widget.tripDialerCompanion.crewHumansPets', '{humans} · {pets}', { humans: humans, pets: petTxt });
    }
    if (humans > 1) return String(humans);
    return petTxt;
  } catch (_) { return ''; }
}

// ── i18n seam ──────────────────────────────────────────────────────────
// The card renders in the Briefing side panel AND the Active Trip inspector,
// so it resolves its copy the same way the widgets do: the flat bridge dict
// (window.globalT) first, then the per-locale object dict (window.i18nDict),
// then the English fallback baked into the call site. Before this the card was
// English-only on every surface for `es` users (audit 2026-09).
function _tdccLocale() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var s = window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    }
  } catch (_) {}
  try {
    // Prefer the page's navigator (window.navigator) over any host global so
    // the card follows the browser locale, not an embedder default.
    var nav = (typeof window !== 'undefined' && window.navigator)
      || (typeof navigator !== 'undefined' ? navigator : null);
    if (nav && nav.language) {
      var l = String(nav.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
  } catch (_) {}
  return 'en';
}

function _tdccT(key, fallback, vars) {
  var out = (fallback != null) ? fallback : key;
  try {
    if (typeof window !== 'undefined') {
      var resolved = false;
      if (typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (typeof g === 'string' && g && g !== key) { out = g; resolved = true; }
      }
      if (!resolved && window.i18nDict && window.i18nDict[key]) {
        var entry = window.i18nDict[key];
        var locale = _tdccLocale();
        if (entry && typeof entry === 'object') out = (entry[locale] || entry.en) || out;
        else if (typeof entry === 'string') out = entry;
      }
    }
  } catch (_) {}
  if (vars && typeof out === 'string') {
    for (var vk in vars) {
      if (vars.hasOwnProperty(vk)) out = out.split('{' + vk + '}').join(String(vars[vk]));
    }
  }
  return out;
}

function _tdccEsc(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
