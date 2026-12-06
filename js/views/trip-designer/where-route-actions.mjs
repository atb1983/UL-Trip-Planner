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
// The card's MODE (Save / Update / Saved) is derived from the CHAIN SIGNATURE,
// and a round-trip toggle or a new waypoint reaches the store without going
// through any route action — so without this subscription nothing re-asked and
// the button kept claiming "Saved" for a chain that had moved on (user report
// 2026-11-19: "if the route is saved but we changed some element … it should say
// update route and allow me to save it again").
//
// ONE subscription per canvas, coalesced through setTimeout because a single
// edit writes several keys and one repaint is enough.
function _tdBindRouteActionsStore(canvasEl) {
  if (!canvasEl || canvasEl._tdActionsStoreWired) return;
  var store = null;
  try {
    store = (typeof tdStateStore !== 'undefined' && tdStateStore) ? tdStateStore : null;
  } catch (_) { store = null; }
  if (!store && typeof globalThis !== 'undefined') store = globalThis.tdStateStore || null;
  if (!store || typeof store.onChange !== 'function') return;
  canvasEl._tdActionsStoreWired = true;
  store.onChange(function (next) { _tdScheduleRouteActionsRefresh(canvasEl, next); });
}

function _tdScheduleRouteActionsRefresh(canvasEl, state) {
  if (!canvasEl) return;
  var run = function () {
    canvasEl._tdActionsTimer = null;
    if (typeof tdRefreshRouteActions !== 'function') return;
    try {
      tdRefreshRouteActions(canvasEl,
        state || ((typeof tdGetState === 'function') ? tdGetState() : null));
    } catch (_) { /* best-effort */ }
  };
  if (canvasEl._tdActionsTimer && typeof clearTimeout === 'function') {
    try { clearTimeout(canvasEl._tdActionsTimer); } catch (_) { /* already fired */ }
  }
  if (typeof setTimeout === 'function') {
    canvasEl._tdActionsTimer = setTimeout(run, 0);
  } else {
    run();
  }
}

globalThis.tdRefreshRouteActions = function tdRefreshRouteActions(canvasEl, state) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  _tdBindRouteActionsStore(canvasEl);
  var box = canvasEl.querySelector('#td-route-actions');
  var calcBtn = canvasEl.querySelector('#td-route-calc');
  var saveBtn = canvasEl.querySelector('#td-route-save');
  if (!box && !calcBtn && !saveBtn) return;
  var st = state || ((typeof tdGetState === 'function') ? tdGetState() : null);
  // ONE card for both sources (user request 2026-11-19: "can we unify the look of
  // a manual route and a loaded route? a manual route also needs the view on
  // map. it should also have a save in route cta (or update if already saved)").
  // Painted FIRST: the decision below reads the card's own hidden flag to stand
  // its twin "View steps" CTA down, so the card must already be in its final
  // state when that read happens.
  if (typeof globalThis.tdPaintRouteCard === 'function') {
    try { globalThis.tdPaintRouteCard(canvasEl, st); } catch (_) { /* best-effort */ }
  }
  /* WHICH ROUTE THIS SECTION IS SHOWING, resolved BEFORE the action rule asks
     anything (user report 2026-12-05: the library row said "Directions"
     calculated while the bar still offered "Calculate directions"). The rule
     was handed `canvasEl._tdRoute` alone, which is null when the trip's route
     comes from the LIBRARY (an applied saved route selected by id) — so
     `actionState` saw no route, answered canCalculate, and the directions door
     could never replace the CTA. The same record the card and the step count
     read is what the rule reads now. */
  var appliedRoute = canvasEl._tdRoute || null;
  if (!appliedRoute) {
    try {
      var _st = (typeof tdGetState === 'function') ? tdGetState() : null;
      if (_st && _st.route) appliedRoute = _st.route;
    } catch (_) { /* ignore */ }
  }
  if (!appliedRoute) {
    try {
      var _rid = canvasEl && canvasEl._tdSelectedRouteId;
      var _routes = (typeof tdGetSavedRoutes === 'function') ? tdGetSavedRoutes() : null;
      if (_rid && Array.isArray(_routes)) {
        for (var _ri = 0; _ri < _routes.length; _ri++) {
          if (_routes[_ri] && String(_routes[_ri].id) === String(_rid)) { appliedRoute = _routes[_ri]; break; }
        }
      }
    } catch (_) { /* ignore */ }
  }

  var manualRoute = canvasEl._tdManualRoute || null;
  var api = (typeof window !== 'undefined') ? window.TripMapPreviewCard : null;
  var savedRoutes = (typeof window !== 'undefined') ? window.SavedRoutesPanel : null;
  var decision = (api && typeof api.actionState === 'function')
    ? api.actionState({
        // What THIS host can do — the designer's equivalents of the card's
        // host handlers (routing seam + library writer).
        calcReady: typeof api.calculateRoute === 'function' && typeof tdGetState === 'function',
        saveReady: !!(savedRoutes && typeof savedRoutes.saveRoute === 'function'),
        points: orderedTripPoints(st),
        route: appliedRoute
      })
    : { canCalculate: false, canSave: false };
  // Save is offered for a manual chain too, because the manual chain is now a
  // first-class route here. Its label states which of the two jobs it does: a
  // chain the trip already saved says UPDATE (the writer upserts on the id),
  // anything else says SAVE.
  var canSaveManual = !!(manualRoute && savedRoutes && typeof savedRoutes.saveRoute === 'function');
  // THREE states, not two (user request 2026-11-19: "the cta should be grey if
  // saved succesfully it becomes non tappable and with a saved checked mark"):
  //   save   — nothing saved yet (or the record was detached) → "Save to My Routes"
  //   update — a record exists but the chain moved on → "Update route"
  //   saved  — the record still describes THIS chain → greyed, CHECK, disabled
  // "In sync" is signature equality, not the mere presence of an id: a saved
  // route whose chain was edited must offer the write again, never claim Saved.
  var sigNow = (typeof globalThis.tdRouteChainSignature === 'function')
    ? globalThis.tdRouteChainSignature(st) : null;
  var sigBase = canvasEl._tdRouteChainSig || null;
  // The applied handle can carry the id before the state slot is written (a
  // trip-local route published by tdApplyRoute), and the identifier now
  // survives a chain edit on purpose — either one means the library already
  // holds this trip, which is exactly what the word Update names.
  var appliedRouteId = (canvasEl._tdRoute && canvasEl._tdRoute.id) || '';
  var hasSavedRecord = !!((st && st.routeId) || appliedRouteId);
  var savedInSync = !!(hasSavedRecord && sigNow && sigBase && sigNow === sigBase);
  var saveMode = savedInSync ? 'saved' : (hasSavedRecord ? 'update' : 'save');
  var showSave = !!(decision.canSave || canSaveManual || hasSavedRecord);
  if (saveBtn) {
    saveBtn.hidden = !showSave;
    if (typeof saveBtn.setAttribute === 'function') {
      saveBtn.setAttribute('data-save-mode', saveMode);
      // A disabled control must SAY it is disabled to assistive tech, and the
      // native attribute is also what stops the click that the handler guards.
      saveBtn.setAttribute('aria-disabled', saveMode === 'saved' ? 'true' : 'false');
    }
    saveBtn.disabled = (saveMode === 'saved');
    if (saveBtn.classList && typeof saveBtn.classList.toggle === 'function') {
      saveBtn.classList.toggle('is-saved', saveMode === 'saved');
    }
    if (showSave && typeof saveBtn.querySelector === 'function') {
      // By ID, not by `[data-i18n]`: the i18n pass owns that attribute, and a
      // label whose attribute was rewritten then failed this lookup left the
      // word "Save to My Routes" standing there while the button was DISABLED
      // in its Saved state — control and caption disagreed.
      var saveLabelEl = (typeof saveBtn.querySelector === 'function')
        ? (saveBtn.querySelector('#td-route-save-label') || saveBtn.querySelector('[data-i18n]'))
        : null;
      var saveKey = saveMode === 'saved' ? 'designer.route.savedLabel'
        : (saveMode === 'update' ? 'designer.where.updateRoute' : 'designer.canvas.map.saveRoute');
      var saveText = saveMode === 'saved' ? 'Saved'
        : (saveMode === 'update' ? 'Update route' : 'Save to My Routes');
      if (saveLabelEl) {
        if (typeof saveLabelEl.setAttribute === 'function') saveLabelEl.setAttribute('data-i18n', saveKey);
        saveLabelEl.textContent = (typeof tdI18nText === 'function')
          ? tdI18nText(saveKey, saveText) : saveText;
      }
      // The glyph carries the same state as the label: a CHECK once saved, the
      // stroke save icon while there is something to write. The markup's own
      // icon is remembered so switching back never depends on UiKit exposing it.
      var saveIco = saveBtn.querySelector('.td-route-action-ico');
      if (saveIco) {
        if (!saveBtn._tdSaveIcoHtml) saveBtn._tdSaveIcoHtml = saveIco.innerHTML;
        var icoSet = (typeof window !== 'undefined' && window.UL_ICONS) || {};
        saveIco.innerHTML = (saveMode === 'saved' && icoSet.svgCheck)
          ? icoSet.svgCheck : saveBtn._tdSaveIcoHtml;
      }
    }
  }
  // A CALCULATED route cannot be calculated again, but its steps still need a
  // way in. When directions exist we show: a saved-like "Directions calculated"
  // indicator (with step count) + the Directions button to open the step sheet.
  // When not calculated, show the Calculate directions CTA.
  var stepCount = 0;
  try {
    var routeHelpers = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (appliedRoute && routeHelpers && typeof routeHelpers.routeSteps === 'function') {
      stepCount = (routeHelpers.routeSteps(appliedRoute) || []).length;
    }
  } catch (_) { stepCount = 0; }
  // Show directions status/button when the route has calculated steps.
  var stepCountUnknown = false;
  var hasDirections = stepCount > 0;
  var showCalc = !!decision.canCalculate;
  var showSteps = !showCalc && hasDirections;

  // Saved-like directions status indicator (menu item).
  var menuForStatus = (typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-route-more-menu') : null;
  if (!menuForStatus && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    menuForStatus = document.getElementById('td-route-more-menu');
  }
  var dirsStatus = menuForStatus && typeof menuForStatus.querySelector === 'function'
    ? menuForStatus.querySelector('#td-route-dirs-status')
    : ((typeof canvasEl.querySelector === 'function') ? canvasEl.querySelector('#td-route-dirs-status') : null);
  if (showSteps) {
    if (!dirsStatus && menuForStatus && typeof document !== 'undefined' && typeof document.createElement === 'function') {
      try {
        dirsStatus = document.createElement('button');
        dirsStatus.type = 'button';
        dirsStatus.id = 'td-route-dirs-status';
        dirsStatus.className = 'td-route-action td-route-action--dirs-status is-saved';
        dirsStatus.setAttribute('role', 'menuitem');
        dirsStatus.innerHTML = '<span class="td-route-action-ico" aria-hidden="true"></span><span id="td-route-dirs-status-label"></span>';
        menuForStatus.appendChild(dirsStatus);
      } catch (_) { dirsStatus = null; }
    }
    if (dirsStatus) {
      dirsStatus.hidden = false;
      dirsStatus.disabled = false;
      if (typeof dirsStatus.removeAttribute === 'function') dirsStatus.removeAttribute('aria-disabled');
      if (!dirsStatus._tdWired) {
        dirsStatus._tdWired = true;
        dirsStatus.addEventListener('click', function () {
          if (typeof tdOpenRouteDirections === 'function') tdOpenRouteDirections(canvasEl);
          else if (typeof globalThis.tdOpenRouteDirections === 'function') globalThis.tdOpenRouteDirections(canvasEl);
        });
      }
      var dirsStatusLabel = (typeof dirsStatus.querySelector === 'function')
        ? dirsStatus.querySelector('#td-route-dirs-status-label') : null;
      var dirsStatusIco = (typeof dirsStatus.querySelector === 'function')
        ? dirsStatus.querySelector('.td-route-action-ico') : null;
      var icoSet2 = (typeof window !== 'undefined' && window.UL_ICONS) || {};
      if (dirsStatusIco && icoSet2.svgCheck) dirsStatusIco.innerHTML = icoSet2.svgCheck;
      var stepsTxt = '';
      if (!stepCountUnknown) {
        stepsTxt = (stepCount === 1)
          ? ((typeof tdI18nFmt === 'function') ? tdI18nFmt('designer.route.stepsCountOne', '1 step', { n: 1 }) : '1 step')
          : ((typeof tdI18nFmt === 'function') ? tdI18nFmt('designer.route.stepsCountMany', '{n} steps', { n: stepCount }) : (stepCount + ' steps'));
      }
      var statusTxt = ((typeof tdI18nText === 'function') ? tdI18nText('designer.route.directionsReady', 'Directions calculated') : 'Directions calculated') + (stepsTxt ? (' · ' + stepsTxt) : '');
      if (dirsStatusLabel) {
        dirsStatusLabel.textContent = statusTxt;
        dirsStatusLabel.removeAttribute('data-i18n');
      }
    }
  } else if (dirsStatus) {
    dirsStatus.hidden = true;
  }

  if (calcBtn) {
    if (typeof calcBtn.setAttribute === 'function') {
      calcBtn.setAttribute('data-mode', 'calc');
    }
    var calcLabel = (typeof calcBtn.querySelector === 'function')
      ? calcBtn.querySelector('#td-route-calc-label') : null;
    if (calcLabel) {
      var labelKey = 'designer.where.calculateDirections';
      var labelText = 'Calculate directions';
      if (typeof calcLabel.setAttribute === 'function') calcLabel.setAttribute('data-i18n', labelKey);
      calcLabel.textContent = (typeof tdI18nText === 'function')
        ? tdI18nText(labelKey, labelText) : labelText;
    }
    calcBtn.hidden = !showCalc;
  }
  // ONE VISIBLE ACTION + ⋯ (user request 2026-11-27: "make the ui ux like the
  // mockup", see proposal/route-bar-mockup.html). The bar names ONE next step —
  // routing, then the library write, then the steps door, then the map — and
  // every other action keeps its home behind ⋯. Nothing is deleted: the same
  // buttons, the same ids, the same handlers and the same hidden flags; this
  // only decides WHICH of them the row shows and re-parents the rest into the
  // menu. A SAVED record is a statement (disabled), so it is never the primary.
  (function _tdPlaceRouteActions() {
    var dirsBtn = (typeof canvasEl.querySelector === 'function')
      ? canvasEl.querySelector('#td-route-dirs') : null;
    // dirsStatus is the clickable directions indicator; keep the separate
    // Directions button hidden to avoid duplication.
    if (dirsBtn) dirsBtn.hidden = true;
    var viewBtn = (typeof canvasEl.querySelector === 'function')
      ? canvasEl.querySelector('#td-route-view-map') : null;
    var clearBtn = (typeof canvasEl.querySelector === 'function')
      ? canvasEl.querySelector('#td-route-clear') : null;
    var cacheWrap = (typeof canvasEl.querySelector === 'function')
      ? canvasEl.querySelector('.td-route-applied-actions') : null;
    var menu = (typeof canvasEl.querySelector === 'function')
      ? canvasEl.querySelector('#td-route-more-menu') : null;
    var moreBtn = (typeof canvasEl.querySelector === 'function')
      ? canvasEl.querySelector('#td-route-more-btn') : null;
    var slot = box || null;
    // Calculate directions lives in the ⋯ menu (not a primary row action).
    var candidates = [saveBtn, viewBtn];
    var primary = null;
    for (var pi = 0; pi < candidates.length; pi++) {
      var cand = candidates[pi];
      if (!cand || cand.hidden) continue;
      if (cand === saveBtn && saveMode === 'saved') continue;
      primary = cand;
      break;
    }
    function place(el, parent) {
      if (!el || !parent || !parent.appendChild) return;
      if (el.parentNode !== parent) parent.appendChild(el);
    }
    // Appending in order IS the order: a node already in the list is moved to
    // the end, so every placement settles on the same sequence no matter where
    // the buttons were before (a primary that swapped out and back used to leave
    // its old position behind). `place` only starts the list off.
    function placeAll(parent, list) {
      if (!parent || typeof parent.appendChild !== 'function') return;
      for (var i = 0; i < list.length; i++) {
        var node = list[i];
        if (!node) continue;
        try { parent.appendChild(node); } catch (_) { /* keep the rest of the list */ }
      }
    }
    // The row shows the primary in the action slot; everything else moves into
    // the menu.
    if (slot) place(primary, slot);
    // ── ONE ORDER, the route's lifecycle (user request 2026-12-04: "fix and
    // reorder") ──────────────────────────────────────────────────────────
    // What the route needs next, then what it goes to, then the map, then
    // keeping it, then its offline copy — and the destructive ✕ LAST, under a
    // rule of its own so it can never be the row beside the action the user
    // came for. This used to be APPEND order: the list read whatever order the
    // buttons happened to have been re-parented in, which put ✕ between
    // Directions and Save.
    var MENU_ORDER = [calcBtn, dirsStatus, dirsBtn, viewBtn, saveBtn, cacheWrap];
    var menuList = [];
    for (var pj = 0; pj < MENU_ORDER.length; pj++) {
      var el = MENU_ORDER[pj];
      if (!el || el === primary) continue;
      if (el.classList && typeof el.classList.remove === 'function') el.classList.remove('is-primary');
      menuList.push(el);
    }
    // The offline-copy row is a GROUP (a status estimate + the cache toggle),
    // never two more menuitems: an unlabelled span directly inside role=menu is
    // not a legal menu child, which is what the ✕ beside it inherited.
    if (cacheWrap && typeof cacheWrap.setAttribute === 'function') {
      cacheWrap.setAttribute('role', 'group');
      cacheWrap.setAttribute('aria-label', (typeof tdI18nText === 'function')
        ? tdI18nText('designer.route.offlineCache', 'Offline map cache') : 'Offline map cache');
    }
    // The rule above the destructive row exists only while that row does.
    var clearOffered = !!(clearBtn && !clearBtn.hidden);
    var canBuild = !!(menu && typeof menu.appendChild === 'function');
    if (canBuild && clearOffered) {
      var sepEl = (typeof menu.querySelector === 'function')
        ? menu.querySelector('.td-route-menu-sep') : null;
      if (!sepEl) {
        try {
          if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
            sepEl = document.createElement('span');
            sepEl.className = 'td-route-menu-sep';
            sepEl.setAttribute('role', 'separator');
            sepEl.setAttribute('aria-orientation', 'horizontal');
          }
        } catch (_) { sepEl = null; }
      }
      if (sepEl) menuList.push(sepEl);
    } else if (canBuild && typeof menu.querySelector === 'function') {
      var staleSep = menu.querySelector('.td-route-menu-sep');
      if (staleSep && staleSep.parentNode) staleSep.parentNode.removeChild(staleSep);
    }
    if (clearBtn && clearOffered) menuList.push(clearBtn);
    placeAll(menu, menuList);
    if (primary && primary.classList) primary.classList.add('is-primary');
    if (menu && typeof menu.querySelectorAll === 'function') {
      var items = menu.querySelectorAll('button');
      for (var mi = 0; mi < items.length; mi++) {
        if (typeof items[mi].setAttribute === 'function') items[mi].setAttribute('role', 'menuitem');
      }
      var anyVisible = false;
      for (var mj = 0; mj < items.length; mj++) {
        if (!items[mj].hidden) { anyVisible = true; break; }
      }
      if (moreBtn) moreBtn.hidden = !anyVisible;
      if (!anyVisible && moreBtn && typeof moreBtn.setAttribute === 'function') {
        moreBtn.setAttribute('aria-expanded', 'false');
        menu.hidden = true;
      }
    }
    if (box) box.hidden = !primary;
    // NO GHOST ROW (user report 2026-11-27): the applied row used to keep its
    // flex line whenever ANY child existed — but every child can be hidden in a
    // state that offers nothing (no route, no lifecycle action, menu empty). An
    // empty container still pays the row's gap and reads as a blank strip under
    // the facts, so it is hidden with them. A visible child keeps it alive.
    var applied = (typeof canvasEl.querySelector === 'function')
      ? canvasEl.querySelector('#td-route-applied') : null;
    if (applied) {
      var statusList = applied.querySelector('.td-route-detail-status');
      var statusShown = false;
      if (statusList && typeof statusList.querySelectorAll === 'function') {
        var badges = statusList.querySelectorAll('.td-route-status-item');
        for (var bi = 0; bi < badges.length; bi++) {
          if (!badges[bi].hidden) { statusShown = true; break; }
        }
      }
      // A hidden flag is written BOTH ways. One-way hiding was a trap: the
      // actions are re-flagged later in the same frame (Save becomes available,
      // the map door comes back), and a row hidden by an earlier, staler pass
      // stayed hidden — the bar then showed the primary, ✕ and ⋯ as "missing"
      // even though the state had them (user report 2026-11-27 against
      // proposal/route-bar-mockup.html).
      // "A route is shown" means a NEXT STEP or a state badge — never a stray
      // ✕ or a hidden secondary. `tdSyncRouteBarVisibility` reads this flag to
      // decide the manual-vs-loaded chain, so widening it would claim a route
      // that is not there.
      var hasContent = !!primary || statusShown || !!(moreBtn && !moreBtn.hidden);
      if (!hasContent) {
        applied.hidden = true;
        applied._tdHiddenByPlacement = true;
      } else if (applied._tdHiddenByPlacement) {
        // Only OUR hide is undone here: the applied row's visibility otherwise
        // belongs to tdSyncRouteBarVisibility, and a route-less chain must keep
        // reading as manual.
        applied._tdHiddenByPlacement = false;
        applied.hidden = false;
      }
    }
    // The flags this pass read can still be written later in the same frame by
    // the card that owns them. One deferred re-placement makes the layout settle
    // on the FINAL state instead of whichever pass ran first (guarded, one shot).
    if (typeof setTimeout === 'function' && !canvasEl._tdRoutePlaceAgain
        && !canvasEl._tdRoutePlaceSkip) {
      canvasEl._tdRoutePlaceAgain = true;
      setTimeout(function () {
        canvasEl._tdRoutePlaceAgain = false;
        // The deferred run must not schedule another one, or the panel would
        // re-render itself on every tick.
        canvasEl._tdRoutePlaceSkip = true;
        try { globalThis.tdRefreshRouteActions(canvasEl); } catch (_) { /* best-effort */ }
        canvasEl._tdRoutePlaceSkip = false;
      }, 0);
    }
  })();
  if (typeof globalThis.tdInitRouteMoreMenu === 'function') {
    try { globalThis.tdInitRouteMoreMenu(canvasEl); } catch (_) { /* best-effort */ }
  }
  if (typeof globalThis.tdSyncRouteMoreButton === 'function') {
    try { globalThis.tdSyncRouteMoreButton(canvasEl); } catch (_) { /* best-effort */ }
  }
  if (typeof globalThis.tdSyncRouteBarVisibility === 'function') {
    try { globalThis.tdSyncRouteBarVisibility(canvasEl); } catch (_) { /* best-effort */ }
  }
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
globalThis.tdSyncRouteBarVisibility = function tdSyncRouteBarVisibility(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var bar = canvasEl.querySelector('#td-route-bar');
  if (!bar) return;
  // Hide the whole bar when there is nothing visible/actionable inside it.
  var nodes = bar.querySelectorAll('button, [role="button"], [role="radiogroup"], .td-route-fact, .td-route-time, .td-route-dist, .td-route-detail-status, .td-route-preview');
  var hasVisible = false;
  for (var i = 0; i < nodes.length; i++) {
    var n = nodes[i];
    if (n.hidden) continue;
    var hiddenByAncestor = false;
    for (var p = n.parentElement; p && p !== bar; p = p.parentElement) {
      if (p.hidden) { hiddenByAncestor = true; break; }
    }
    if (!hiddenByAncestor) { hasVisible = true; break; }
  }
  bar.hidden = !hasVisible;
};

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
  if (typeof globalThis.tdSyncRouteBarVisibility === 'function') {
    try { globalThis.tdSyncRouteBarVisibility(canvasEl); } catch (_) { /* best-effort */ }
  }
  if (typeof globalThis.tdSyncRouteBarClickable === 'function') {
    try { globalThis.tdSyncRouteBarClickable(canvasEl); } catch (_) { /* hover is additive */ }
  }
};

// The WHERE section's Calculate button. Delegates the routing itself to the
// shared card module (MapRouter seam, the same call MapView/MapPanel make) and
// keeps only the designer's side of the contract: the busy state on the button
// that was pressed, and the inline apply. The visibility rule for this button
// lives in tdRefreshRouteActions — this is the action only.
// ── "Route by" chooser for the WHERE Calculate action ────────────────────
// The map's Calculate asks which profile to route with before spending a
// request; the designer's copy of the same action went straight to the router
// with the default profile (user report 2026-11-19: the transport dialog "is
// missing when tapping" Calculate in the trip designer). Same decision, asked
// the same way — option grid, the trip's activity preselected, Cancel — in this
// view's own primitives so the designer does not depend on a panel stylesheet.
var _tdTransportEl = null;

function _tdTransportClose() {
  if (!_tdTransportEl) return;
  var back = _tdTransportEl._tdReturnFocus || null;
  if (_tdTransportEl.parentNode) _tdTransportEl.parentNode.removeChild(_tdTransportEl);
  _tdTransportEl = null;
  if (back && typeof back.focus === 'function') { try { back.focus(); } catch (_) { /* no focus */ } }
}
globalThis.tdCloseRouteTransport = _tdTransportClose;

globalThis.tdOpenRouteTransport = function tdOpenRouteTransport(canvasEl, btn) {
  if (typeof document === 'undefined' || !document.body) return false;
  _tdTransportClose();
  var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
  var modes = ['walk', 'cycle', 'car', 'bus'];
  var emoji = (RU && RU.TRANSPORT_EMOJI) || { walk: '\uD83D\uDEB6', cycle: '\uD83D\uDEB4', car: '\uD83D\uDE97', bus: '\uD83D\uDE8C' };
  var labels = {
    walk: ['designer.transport.walk', 'Walk'],
    cycle: ['designer.transport.cycle', 'Cycle'],
    car: ['designer.transport.car', 'Drive'],
    bus: ['designer.transport.bus', 'Bus']
  };
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  var cur = (btn && typeof btn.getAttribute === 'function') ? btn.getAttribute('data-transport') : '';
  if (!cur) {
    // Preselect what the trip's activity already implies, so the common case
    // is one tap rather than a fresh decision.
    cur = (RU && typeof RU.transportForActivity === 'function')
      ? (RU.transportForActivity(state && state.activity) || 'walk') : 'walk';
  }
  var doc = document;
  var overlay = doc.createElement('div');
  overlay.className = 'td-transport-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', tdI18nText('designer.transport.title', 'Route by'));
  var card = doc.createElement('div');
  card.className = 'td-transport-dialog';
  var title = doc.createElement('div');
  title.className = 'td-transport-title';
  title.textContent = tdI18nText('designer.transport.title', 'Route by');
  card.appendChild(title);
  var grid = doc.createElement('div');
  grid.className = 'td-transport-options';
  for (var i = 0; i < modes.length; i++) {
    (function (mode) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'td-transport-opt' + (mode === cur ? ' is-active' : '');
      b.setAttribute('data-transport', mode);
      b.setAttribute('aria-pressed', mode === cur ? 'true' : 'false');
      var ico = doc.createElement('span');
      ico.className = 'td-transport-ico';
      ico.setAttribute('aria-hidden', 'true');
      ico.textContent = emoji[mode] || '';
      var lbl = doc.createElement('span');
      lbl.className = 'td-transport-label';
      lbl.textContent = tdI18nText(labels[mode][0], labels[mode][1]);
      b.appendChild(ico);
      b.appendChild(lbl);
      b.addEventListener('click', function () {
        // Remember the pick on the button so the NEXT Calculate opens with it
        // selected instead of re-deriving it from the activity.
        if (btn && typeof btn.setAttribute === 'function') btn.setAttribute('data-transport', mode);
        _tdTransportClose();
        if (typeof tdCalculateRoute === 'function') tdCalculateRoute(canvasEl, btn, mode);
      });
      grid.appendChild(b);
    })(modes[i]);
  }
  card.appendChild(grid);
  var cancel = doc.createElement('button');
  cancel.type = 'button';
  cancel.className = 'td-transport-cancel';
  cancel.textContent = tdI18nText('common.cancel', 'Cancel');
  cancel.addEventListener('click', _tdTransportClose);
  card.appendChild(cancel);
  overlay.appendChild(card);
  overlay.addEventListener('click', function (ev) { if (ev.target === overlay) _tdTransportClose(); });
  overlay._tdReturnFocus = btn || null;
  doc.body.appendChild(overlay);
  _tdTransportEl = overlay;
  var active = (typeof grid.querySelector === 'function') ? grid.querySelector('.td-transport-opt.is-active') : null;
  var first = (typeof grid.querySelector === 'function') ? grid.querySelector('.td-transport-opt') : null;
  var target = active || first || cancel;
  if (target && typeof target.focus === 'function') { try { target.focus(); } catch (_) { /* no focus */ } }
  return true;
};

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('keydown', function (ev) {
    if (!_tdTransportEl) return;
    if (ev && ev.key === 'Escape') {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      _tdTransportClose();
    }
  });
}

globalThis.tdCalculateRoute = function tdCalculateRoute(canvasEl, btn, mode) {
  if (!canvasEl) return;
  var api = (typeof window !== 'undefined') ? window.TripMapPreviewCard : null;
  if (!api || typeof api.calculateRoute !== 'function') return;
  // NO PROFILE YET → ask "Route by" first (user report 2026-11-19). The dialog's
  // choice calls back into this same function with the mode, so one calculation
  // path serves both the dialog and any caller that already knows the mode.
  if (!mode) {
    if (typeof tdOpenRouteTransport === 'function' && tdOpenRouteTransport(canvasEl, btn)) return;
    mode = 'walk';
  }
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
  return Promise.resolve(api.calculateRoute(state, { mode: mode })).then(function (route) {
    done();
    // calculateRoute never fabricates geometry — no chain, no router or a
    // failed request all resolve null (and it has already toasted), so an
    // absent route is not an apply.
    if (route) {
      tdApplyCalculatedRoute(canvasEl, route);
      return;
    }
    // Nothing came back: if the provider has no key, prompt for it where the
    // button was pressed. Other null results are handled/toasted by the card.
    if (!routingKeyReady()) openRoutingKeyPrompt();
  }, function (err) {
    done();
    if (!routingKeyReady()) {
      openRoutingKeyPrompt();
      return;
    }
    try {
      if (typeof globalShowToast === 'function') {
        var msg = (err && err.message) ? String(err.message) : '';
        globalShowToast(msg || tdI18nText('designer.where.calculateDirectionsFailed', 'Could not calculate directions. Please try again.'), 'warn');
      }
    } catch (_) { /* toast is best-effort */ }
  });
};

// ── The bar's ⋯ menu (user request 2026-11-27, see proposal/route-bar-mockup.html)
//
// ONE next step stays in the row; every other route action lives behind ⋯, so
// the bar shows two destinations instead of five equally weighted buttons.
// The items are the app's OWN buttons (same ids, same handlers) re-parented by
// tdRefreshRouteActions, so this only owns the disclosure: open/close, outside
// click, Escape, and the focus hand-off a menu owes a keyboard user. Wiring is
// idempotent — the bar is re-rendered with the panel, and a second listener on
// one button would toggle twice and appear dead.
globalThis.tdInitRouteMoreMenu = function tdInitRouteMoreMenu(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var btn = canvasEl.querySelector('#td-route-more-btn');
  var menu = canvasEl.querySelector('#td-route-more-menu');
  if (!btn || !menu || btn._tdMoreWired) return;
  btn._tdMoreWired = true;

  // ── The menu LEAVES the bar while it is open ──────────────────────────────
  // PORTAL + FIXED (user report 2026-11-28: "the popover shows behind other
  // elements of the screen"). The bar sits inside the WHERE section's own
  // stacking context and inside cards that clip their overflow, so an
  // absolutely-positioned panel was painted UNDER the map preview and the
  // sections below it — no z-index inside that context can win, which is why
  // raising the bar's z-index only ever half-fixed it. The panel is moved to
  // <body> while open (the same fix the designer's preset popover documents)
  // and put back when it closes, so its buttons keep their ids, their handlers
  // and their place in the row.
  var menuHome = { parent: menu.parentNode, next: menu.nextSibling };
  // A panel that re-rendered while its menu was open would leave the old node
  // on <body>: drop any orphan that is not THIS menu (this one is in the bar).
  try {
    var strays = document.querySelectorAll('body > #td-route-more-menu');
    for (var si = 0; si < strays.length; si++) {
      if (strays[si] !== menu && strays[si].parentNode) strays[si].parentNode.removeChild(strays[si]);
    }
  } catch (_) { /* no querySelectorAll → nothing to clean */ }

  function isOpen() {
    return menu.hidden === false;
  }

  function placeMenu() {
    if (typeof btn.getBoundingClientRect !== 'function' || !menu.style) return;
    var r = btn.getBoundingClientRect();
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
    var w = menu.offsetWidth || 220;
    var h = menu.offsetHeight || 0;
    // Right-aligned to the ⋯, like the CSS version, but clamped INTO the
    // viewport — a rail pinned to the right edge would otherwise push the panel
    // off screen.
    var left = Math.round(r.right - w);
    if (left < 8) left = 8;
    if (vw && left + w > vw - 8) left = Math.max(8, vw - w - 8);
    var top = Math.round(r.bottom + 6);
    // Flip above the opener when there is no room below it.
    if (vh && h && top + h > vh - 8) top = Math.max(8, Math.round(r.top - h - 6));
    menu.style.position = 'fixed';
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.zIndex = '100200';
  }

  function restoreMenu() {
    if (menu.style) {
      menu.style.position = '';
      menu.style.left = '';
      menu.style.top = '';
      menu.style.right = '';
      menu.style.bottom = '';
      menu.style.zIndex = '';
    }
    if (!menuHome || !menuHome.parent) return;
    try {
      if (menu.parentNode === document.body) menuHome.parent.insertBefore(menu, menuHome.next || null);
    } catch (_) { /* keep it where it is — hidden, so it cannot be seen */ }
  }

  function closeMenu(refocus) {
    if (!isOpen()) return;
    menu.hidden = true;
    restoreMenu();
    btn.setAttribute('aria-expanded', 'false');
    if (refocus && typeof btn.focus === 'function') btn.focus();
  }

  function openMenu() {
    if (btn.hidden) return;
    menu.hidden = false;
    try {
      if (menu.parentNode !== document.body && document.body) document.body.appendChild(menu);
    } catch (_) { /* keep it in the bar — hidden-by-CSS is still better than nothing */ }
    placeMenu();
    btn.setAttribute('aria-expanded', 'true');
    // Focus the first item that is actually offered, so the disclosure is a real
    // door for a keyboard user (and never lands on a hidden button).
    var items = menu.querySelectorAll('button');
    for (var i = 0; i < items.length; i++) {
      if (items[i].hidden) continue;
      if (typeof items[i].focus === 'function') items[i].focus();
      return;
    }
  }
  // The bar (and the page under it) can scroll or resize while the panel is
  // open: a fixed panel does not travel with its opener, so it is re-anchored.
  function reanchor() { if (isOpen()) placeMenu(); }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('scroll', reanchor, true);
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('resize', reanchor);
    }
  }

  btn.addEventListener('click', function (ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (isOpen()) closeMenu(true); else openMenu();
  });

  // A press on an item is the action; the menu closes so the popover dismisses
  // even when an item handler stops propagation (e.g. Clear route). Capture
  // ensures this runs before the button's own bubble handler is blocked.
  menu.addEventListener('click', function () { closeMenu(false); }, true);

  btn.addEventListener('keydown', function (ev) {
    if (!ev) return;
    if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') {
      if (isOpen()) return;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      openMenu();
    }
  });

  // A role=menu owes arrow-key travel between its items (user request
  // 2026-12-04: "fix and reorder" — a menu you can only Tab through is a list
  // of buttons wearing a menu's role). Enter/Space stay the native press.
  function offeredItems() {
    var out = [];
    if (typeof menu.querySelectorAll !== 'function') return out;
    var btns = menu.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].hidden) continue;
      out.push(btns[i]);
    }
    return out;
  }

  menu.addEventListener('keydown', function (ev) {
    if (!ev) return;
    if (ev.key === 'Escape') {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      closeMenu(true);
      return;
    }
    if (ev.key === 'Tab') {
      // Tab leaves a menu instead of walking a popover that is about to close.
      closeMenu(false);
      return;
    }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp' && ev.key !== 'Home' && ev.key !== 'End') return;
    var items = offeredItems();
    if (!items.length) return;
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
    var at = -1;
    try {
      if (typeof document !== 'undefined') at = items.indexOf(document.activeElement);
    } catch (_) { at = -1; }
    var next;
    if (ev.key === 'ArrowDown') next = (at + 1) % items.length;
    else if (ev.key === 'ArrowUp') next = (at <= 0) ? items.length - 1 : at - 1;
    else if (ev.key === 'Home') next = 0;
    else next = items.length - 1;
    if (typeof items[next].focus === 'function') items[next].focus();
  });

  // The item action CLOSES the menu after the press lands (the comment on the
  // menu's own listener explains the ordering); `_tdCloseMore` is also the seam
  // tdSyncRouteMoreButton uses, so an item-set change can never hide the menu
  // while leaving the portaled node on <body>.
  menu._tdCloseMore = closeMenu;

  // A press anywhere else dismisses it — the popover is a transient surface.
  // The MENU is part of "inside" now that it lives on <body>, not in the bar.
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', function (ev) {
      if (!isOpen()) return;
      var t = ev && ev.target;
      var wrap = btn.parentNode;
      if (wrap && t && typeof wrap.contains === 'function' && wrap.contains(t)) return;
      if (t && typeof menu.contains === 'function' && menu.contains(t)) return;
      closeMenu(false);
    });
  }
};
