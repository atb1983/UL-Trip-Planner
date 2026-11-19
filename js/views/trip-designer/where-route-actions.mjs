/* where-route-actions.mjs — the WHERE section's route lifecycle.
 *
 * Extracted from map.mjs (AGENTS §4.2: do not expand a god file). This module
 * owns exactly three things, all of them about the "Where" form section rather
 * than the map:
 *
 *   1. tdRefreshRouteBarMode — the two-way mode exclusion between a loaded
 *      library route and the manual chain.
 *   2. tdRefreshRouteActions — mirrors the map card's Calculate / Save to
 *      Routes visibility (the rule itself is owned by the card module's
 *      actionState()).
 *   3. tdCalculateRoute — the Calculate action.
 *   4. tdResetCanvasRouteState — the BOUNDARY release for the canvas-scoped
 *      applied route (mount / unmount), so a route never crosses a mount.
 *
 * Shared state lives in ./state.mjs (globalThis); these are attached to
 * globalThis so bare calls resolve in real ES modules, the same convention as
 * the rest of js/views/trip-designer/.
 */
// The trip's point chain in route order — the ONE owner (js/route-ui-helpers.mjs)
// shared with the distance strip and the Trip Map Preview card. Imported
// explicitly (same as location.mjs): the trip-designer test stack flattens
// module scopes, so a bare cross-module call would resolve there and still
// throw in a real browser ESM module.
import { orderedTripPoints } from '../../route-ui-helpers.mjs';

// ── Routing key ──────────────────────────────────────────────────────────
// Calculate is a provider call (OpenRouteService), so the key is what makes it
// work at all (user report 2026-11-10: "in order to make that calculate route
// to work it needs the api key"). Both readers are the sources the rest of the
// app already uses: the router's own hasKey() and, for a sandbox that mounts
// without that module, the status-only DTO.
function routingKeyReady() {
  var r = (typeof window !== 'undefined') ? window.MapRouter : null;
  if (r && typeof r.hasKey === 'function') {
    try { return !!r.hasKey(); } catch (_) { /* fall through to the DTO */ }
  }
  var status = (typeof window !== 'undefined' && window.__apiKeyStatus) || {};
  return !!(status.openrouteservice && status.openrouteservice.configured);
}

// The prompt is the app's existing one, not a new dialog: DemoDataDialog says
// live data needs a key and opens Preferences → API Keys focused on this
// provider, with the same Preferences fallback MapPanel uses when the dialog
// module is absent.
function openRoutingKeyPrompt() {
  var d = (typeof window !== 'undefined') ? window.DemoDataDialog : null;
  if (d && typeof d.open === 'function') {
    try {
      d.open({
        providerKey: 'openrouteservice',
        titleKey: 'widget.demoData.dialog.title',
        titleFallback: 'Demo data',
        bodyKey: 'widget.demoData.dialog.body',
        bodyFallback: 'This is a preview, not live data, because an API key isn’t connected yet. Add your free key to unlock live data.',
        actionKey: 'widget.demoData.dialog.action.apiKey',
        actionFallback: 'Add API key'
      });
      return;
    } catch (_) { /* fall through to Preferences */ }
  }
  if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
    try { window.globalOpenPreferencesModal('apikeys'); } catch (_) { /* best-effort */ }
  }
}

// The applied route lives on the canvas ELEMENT, and `canvasEl._tdRoute` IS "a
// route is loaded" for every route surface (the map card and its pins, the
// WHERE chip and its bar mode, the section peek, the offline card's bbox and
// map.mjs's cached-action singleton). `#shell-canvas` is ONE node for the whole
// session — every view mounts into it and clears its CHILDREN — so a route
// loaded by one trip kept decorating the next (user report: "I'm still seeing a
// loaded route in the trip designer when I just created a new trip"). The mount
// calls this in its fresh-entry guarantee (before every hydration and before
// `props.route`, so a route the user asked for still lands) and the unmount
// calls it too; `tdClearRoute` (Reset / the chip's ✕) keeps its own copy of the
// three fields. See AGENTS.md §8 — do not re-solve this per surface.
//
// `_tdRouteFieldBackup` is tdApplyRoute's before/after snapshot: keeping it
// would let the next trip's first tdClearRoute "restore" the PREVIOUS trip's
// distance, name and activity. `_tdResetRouteCacheAction` releases the
// offline-map controller, a module singleton bound to the DOM the route was
// loaded in (it would otherwise price and warm the old route's area).
globalThis.tdResetCanvasRouteState = function tdResetCanvasRouteState(canvasEl) {
  if (!canvasEl) return;
  canvasEl._tdRoute = null;
  canvasEl._tdSelectedRouteId = null;
  canvasEl._tdRouteFieldBackup = null;
  if (typeof globalThis._tdResetRouteCacheAction === 'function') {
    try { globalThis._tdResetRouteCacheAction(); } catch (_) { /* best-effort */ }
  }
};

// Mirror the map card's Calculate / Save actions into the WHERE chain.
//
// WHY MIRROR RATHER THAN RE-DERIVE: the two buttons below the map and the two
// in the Where section are the SAME actions, so a second copy of the visibility
// conditions would be a second thing to keep in sync. The rule lives in
// TripMapPreviewCard.actionState() (module-exported) and this function only
// feeds it the same inputs the card does — the host's readiness for each action
// plus the chain and the applied route — then applies the answer.
//
// This is also why the designer no longer hands the card either action handler:
// the actions moved to the surface that takes the input, so the card stops
// rendering its own pair and exactly one Calculate and one Save are on screen.
globalThis.tdRefreshRouteActions = function tdRefreshRouteActions(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var box = canvasEl.querySelector('#td-route-actions');
  var calcBtn = canvasEl.querySelector('#td-route-calc');
  var saveBtn = canvasEl.querySelector('#td-route-save');
  if (!box && !calcBtn && !saveBtn) return;
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  var api = (typeof window !== 'undefined') ? window.TripMapPreviewCard : null;
  var savedRoutes = (typeof window !== 'undefined') ? window.SavedRoutesPanel : null;
  var decision = (api && typeof api.actionState === 'function')
    ? api.actionState({
        // What THIS host can do — the designer's equivalents of the card's
        // host handlers (routing seam + library writer).
        calcReady: typeof api.calculateRoute === 'function' && typeof tdGetState === 'function',
        saveReady: !!(savedRoutes && typeof savedRoutes.saveRoute === 'function'),
        points: orderedTripPoints(st),
        route: canvasEl._tdRoute || null
      })
    : { canCalculate: false, canSave: false };
  if (saveBtn) saveBtn.hidden = !decision.canSave;
  // A CALCULATED route cannot be calculated again, but its steps still need a
  // way in. The same CTA becomes "View steps" and opens the step sheet the
  // Directions chip opens (user request 2026-11-19: "once the route is
  // calculated, the CTA goes but there is no indication of how to see the step
  // by step"). One button, two jobs, so the row keeps its shape and the route
  // lifecycle stays in one place.
  var appliedRoute = canvasEl._tdRoute || null;
  var stepCount = 0;
  try {
    var routeHelpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (appliedRoute && routeHelpers && typeof routeHelpers.routeSteps === 'function') {
      stepCount = (routeHelpers.routeSteps(appliedRoute) || []).length;
    }
  } catch (_) { stepCount = 0; }
  var showSteps = !decision.canCalculate && stepCount > 0;
  if (calcBtn) {
    if (typeof calcBtn.setAttribute === 'function') {
      calcBtn.setAttribute('data-mode', showSteps ? 'steps' : 'calc');
    }
    var calcLabel = (typeof calcBtn.querySelector === 'function')
      ? calcBtn.querySelector('#td-route-calc-label') : null;
    if (calcLabel) {
      var labelKey = showSteps ? 'designer.where.viewSteps' : 'designer.canvas.map.calculate';
      var labelText = showSteps ? 'View steps' : 'Calculate route';
      // The key moves WITH the text so the i18n walker and this write can never
      // disagree about which sentence the control is showing.
      if (typeof calcLabel.setAttribute === 'function') calcLabel.setAttribute('data-i18n', labelKey);
      calcLabel.textContent = (typeof tdI18nText === 'function')
        ? tdI18nText(labelKey, labelText) : labelText;
    }
    calcBtn.hidden = !(decision.canCalculate || showSteps);
  }
  // The strip holds the Calculate action; Save/Download live in the applied
  // route detail when a route is shown. It stays while it has either job.
  if (box) box.hidden = !(decision.canCalculate || showSteps);
  // Route calculation/apply state can change whether the connector distance
  // is "estimated (straight line)".
  if (typeof globalThis.tdRefreshRouteDistance === 'function' && st) {
    try { globalThis.tdRefreshRouteDistance(canvasEl, st); } catch (_) { /* best-effort */ }
  }
};

// Two-way exclusion for the WHERE section's two ways of describing a trip.
//
// Today a loaded route hides the manual chain (tdApplyRoute), but a filled
// chain left the "Load a route…" trigger in place — two competing "how do I
// define this trip" affordances on screen at once. Once the user has committed
// a starting point they are building a manual route, so the library entry point
// demotes to a quiet secondary link instead of a full call-to-action; clearing
// the chain restores it. The apply/clear hard cases stay owned by tdApplyRoute
// (trigger hidden) and tdClearRoute (trigger restored); this only styles the
// in-between state, so it can never fight them for the `hidden` flag.
globalThis.tdRefreshRouteBarMode = function tdRefreshRouteBarMode(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var bar = canvasEl.querySelector('#td-route-bar');
  if (!bar) return;
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  // A starting point is the gate every other manual field depends on: with it
  // set the chain is the section's primary form, without it the section is
  // still a choice between the two ways in.
  var manual = !!(st && (st.origin || (typeof st.originLat === 'number')));
  var applied = bar.querySelector('#td-route-applied');
  var quiet = manual && !(applied && applied.hidden === false);
  if (bar.classList && typeof bar.classList.toggle === 'function') {
    bar.classList.toggle('td-route-bar--manual', quiet);
  }
};

// The WHERE section's Calculate button. Delegates the routing itself to the
// shared card module (MapRouter seam, the same call MapView/MapPanel make) and
// keeps only the designer's side of the contract: the busy state on the button
// that was pressed, and the inline apply. The visibility rule for this button
// lives in tdRefreshRouteActions — this is the action only.
globalThis.tdCalculateRoute = function tdCalculateRoute(canvasEl, btn) {
  if (!canvasEl) return;
  var api = (typeof window !== 'undefined') ? window.TripMapPreviewCard : null;
  if (!api || typeof api.calculateRoute !== 'function') return;
  // One in-flight calculation per button: a second tap while routing would
  // race two applies and land the slower response last.
  if (btn && btn._tdBusy) return;

  if (btn) {
    btn._tdBusy = true;
    if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-busy', 'true');
  }
  var done = function () {
    if (!btn) return;
    btn._tdBusy = false;
    if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-busy');
  };
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  // Returned so a caller can wait for the settle; the button's own contract
  // stays "fire, then apply inline".
  return Promise.resolve(api.calculateRoute(state, {})).then(function (route) {
    done();
    // calculateRoute never fabricates geometry — no chain, no router or a
    // failed request all resolve null (and it has already toasted), so an
    // absent route is not an apply.
    if (route) {
      tdApplyCalculatedRoute(canvasEl, route);
      return;
    }
    // Nothing came back AND the provider has no key: that is the one failure a
    // toast cannot explain away, so ask for the key where the button was
    // pressed (user report 2026-11-10).
    if (!routingKeyReady()) openRoutingKeyPrompt();
  }, function () {
    done();
    if (!routingKeyReady()) openRoutingKeyPrompt();
  });
};
